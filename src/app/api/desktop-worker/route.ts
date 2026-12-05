import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/require-auth";
import { desktopWorkerBroker, DesktopWorkerError } from "@/lib/ai/desktop-worker-broker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 2 * 1024 * 1024;

function json(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

async function authenticate(req: NextRequest) {
  const session = await requireAuth();
  const origin = req.headers.get("origin");
  // NextRequest canonicalizes loopback IPs to localhost; the desktop binds the exact IP.
  const expectedOrigin = process.env.ENGLISH_SUMMARY_DESKTOP === "1"
    ? `http://127.0.0.1:${process.env.PORT}`
    : new URL(req.url).origin;
  if (origin && origin !== expectedOrigin) {
    throw new DesktopWorkerError("Cross-origin desktop requests are not allowed.", 403);
  }
  return session;
}

function bearer(req: NextRequest): string {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("authorization") ?? "");
  if (!match) throw new DesktopWorkerError("Desktop worker token is required.", 401);
  return match[1];
}

async function readBody(req: NextRequest): Promise<Record<string, unknown>> {
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new DesktopWorkerError("Use application/json for desktop requests.", 415);
  }
  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) {
    throw new DesktopWorkerError("Desktop request is too large.", 413);
  }
  const reader = req.body?.getReader();
  if (!reader) throw new DesktopWorkerError("Desktop request body is required.", 400);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new DesktopWorkerError("Desktop request is too large.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Never include body text in an error; it can contain learner content.
  }
  throw new DesktopWorkerError("Invalid desktop request JSON.", 400);
}

function handleError(error: unknown) {
  if (error instanceof Error && error.message === "Unauthorized") return json({ error: "Unauthorized" }, 401);
  // Next route bundles and hot reload may retain a broker from another module instance.
  if (error instanceof Error && error.name === "DesktopWorkerError" && "status" in error &&
      typeof error.status === "number" && [400, 401, 403, 409, 413, 415, 429].includes(error.status)) {
    return json({ error: error.message }, error.status);
  }
  return json({ error: "Desktop Codex connection failed. Please retry." }, 500);
}

export async function POST(req: NextRequest) {
  try {
    const session = await authenticate(req);
    const body = await readBody(req);
    if (body.action === "register") {
      if (body.timeoutMs !== undefined && typeof body.timeoutMs !== "number") {
        throw new DesktopWorkerError("Invalid desktop Codex timeout.", 400);
      }
      return json(desktopWorkerBroker.register(session.userId, body.timeoutMs as number | undefined), 201);
    }
    if (body.action === "complete") {
      const token = bearer(req);
      if (typeof body.jobId !== "string" || body.jobId.length > 100 ||
          !(body.error === true && body.output === undefined || typeof body.output === "string" && body.error === undefined)) {
        throw new DesktopWorkerError("Invalid desktop job result.", 400);
      }
      desktopWorkerBroker.complete(token, session.userId, body.jobId, {
        output: body.output as string | undefined,
        error: body.error as true | undefined,
      });
      return json({ ok: true });
    }
    throw new DesktopWorkerError("Unknown desktop action.", 400);
  } catch (error) {
    return handleError(error);
  }
}

export async function GET(req: NextRequest) {
  try {
    const session = await authenticate(req);
    return json({ job: desktopWorkerBroker.poll(bearer(req), session.userId, req.nextUrl.searchParams.get("busy") === "1") });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await authenticate(req);
    desktopWorkerBroker.remove(bearer(req), session.userId);
    return json({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
