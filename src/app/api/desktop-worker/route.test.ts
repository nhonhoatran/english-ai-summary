import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { desktopWorkerBroker } from "@/lib/ai/desktop-worker-broker";

const mocks = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@/lib/auth/require-auth", () => ({ requireAuth: mocks.auth }));
const { GET, POST, DELETE } = await import("./route");
const workerTokens: string[] = [];
const request = (method: string, body?: unknown, token?: string, extraHeaders: Record<string, string> = {}) => new NextRequest("https://lessons.example/api/desktop-worker", {
  method,
  headers: {
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extraHeaders,
  },
  ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
});

async function register() {
  const response = await POST(request("POST", { action: "register" }));
  expect(response.status).toBe(201);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.json();
  workerTokens.push(body.token);
  return body as { token: string; jobTimeoutMs: number; pollIntervalMs: number };
}

describe("desktop worker HTTP handlers", () => {
  beforeEach(() => mocks.auth.mockResolvedValue({ userId: "alice" }));
  afterEach(() => {
    for (const token of workerTokens.splice(0)) {
      try { desktopWorkerBroker.remove(token, "alice"); } catch { /* Already deleted. */ }
    }
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("accepts the actual desktop origin when NextRequest canonicalizes its loopback IP", async () => {
    vi.stubEnv("ENGLISH_SUMMARY_DESKTOP", "1");
    vi.stubEnv("PORT", "48123");
    const req = new NextRequest("http://127.0.0.1:48123/api/desktop-worker", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:48123" },
      body: JSON.stringify({ action: "register" }),
    });
    expect(new URL(req.url).hostname).toBe("localhost");
    const response = await POST(req);
    expect(response.status).toBe(201);
    workerTokens.push((await response.json()).token);
  });

  it("rejects other hosts and ports in desktop worker origins", async () => {
    vi.stubEnv("ENGLISH_SUMMARY_DESKTOP", "1");
    vi.stubEnv("PORT", "48123");
    for (const origin of ["http://localhost:48123", "http://127.0.0.1:48124", "https://outside.invalid"]) {
      const req = new NextRequest("http://127.0.0.1:48123/api/desktop-worker", {
        method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
        body: JSON.stringify({ action: "register" }),
      });
      expect((await POST(req)).status).toBe(403);
    }
  });

  it("rejects unauthenticated and cross-origin registration", async () => {
    mocks.auth.mockRejectedValueOnce(new Error("Unauthorized"));
    expect((await POST(request("POST", { action: "register" }))).status).toBe(401);
    const response = await POST(request("POST", { action: "register" }, undefined, { Origin: "https://attacker.example" }));
    expect(response.status).toBe(403);
    expect((await GET(request("GET"))).status).toBe(401);
  });

  it("rejects cross-user polling and completion while routing the result to the right request", async () => {
    const { token } = await register();
    mocks.auth.mockResolvedValue({ userId: "bob" });
    expect((await GET(request("GET", undefined, token))).status).toBe(403);
    expect((await DELETE(request("DELETE", undefined, token))).status).toBe(403);
    mocks.auth.mockResolvedValue({ userId: "alice" });
    const output = desktopWorkerBroker.generate(token, "alice", { prompt: "Private lesson", jsonSchema: { type: "object" } });
    const polled = await (await GET(request("GET", undefined, token))).json();
    expect(polled.job.prompt).toBe("Private lesson");
    expect(await (await GET(request("GET", undefined, token))).json()).toEqual({ job: null });
    mocks.auth.mockResolvedValue({ userId: "bob" });
    const completion = { action: "complete", jobId: polled.job.id, output: '{"reply":"Hello"}' };
    expect((await POST(request("POST", completion, token))).status).toBe(403);
    mocks.auth.mockResolvedValue({ userId: "alice" });
    expect((await POST(request("POST", completion, token))).status).toBe(200);
    await expect(output).resolves.toBe('{"reply":"Hello"}');
    expect((await POST(request("POST", completion, token))).status).toBe(409);
  });

  it("accepts CLI failure without relaying diagnostic text and cancels pending work on DELETE", async () => {
    const { token } = await register();
    const output = desktopWorkerBroker.generate(token, "alice", { prompt: "Lesson", jsonSchema: {} });
    const rejection = expect(output).rejects.toThrow("Check the app settings");
    const { job } = await (await GET(request("GET", undefined, token))).json();
    const completion = await POST(request("POST", { action: "complete", jobId: job.id, error: true, diagnostic: "SECRET" }, token));
    expect(await completion.json()).toEqual({ ok: true });
    await rejection;
    const pending = desktopWorkerBroker.generate(token, "alice", { prompt: "Lesson", jsonSchema: {} });
    const disconnected = expect(pending).rejects.toThrow("disconnected");
    expect((await DELETE(request("DELETE", undefined, token))).status).toBe(200);
    await disconnected;
    expect((await GET(request("GET", undefined, token))).status).toBe(409);
  });

  it("keeps queued work available when GET is only a busy heartbeat", async () => {
    const { token } = await register();
    const first = desktopWorkerBroker.generate(token, "alice", { prompt: "First", jsonSchema: {} });
    const { job: firstJob } = await (await GET(request("GET", undefined, token))).json();
    const second = desktopWorkerBroker.generate(token, "alice", { prompt: "Second", jsonSchema: {} });
    const heartbeat = new NextRequest("https://lessons.example/api/desktop-worker?busy=1", { headers: { Authorization: `Bearer ${token}` } });
    expect(await (await GET(heartbeat)).json()).toEqual({ job: null });
    desktopWorkerBroker.complete(token, "alice", firstJob.id, { output: "{}" });
    await expect(first).resolves.toBe("{}");
    const { job: secondJob } = await (await GET(request("GET", undefined, token))).json();
    expect(secondJob.prompt).toBe("Second");
    desktopWorkerBroker.complete(token, "alice", secondJob.id, { output: "{}" });
    await expect(second).resolves.toBe("{}");
  });

  it("enforces JSON, timeout bounds and both advertised and streamed body limits", async () => {
    expect((await POST(new NextRequest("https://lessons.example/api/desktop-worker", { method: "POST", body: "not-json" }))).status).toBe(415);
    expect((await POST(request("POST", []))).status).toBe(400);
    expect((await POST(request("POST", { action: "register", timeoutMs: 1 }))).status).toBe(400);
    expect((await POST(request("POST", { action: "register" }, undefined, { "Content-Length": "2097153" }))).status).toBe(413);
    const streamed = request("POST", { action: "register", padding: "ữ".repeat(700000) });
    expect((await POST(streamed)).status).toBe(413);
  });

  it("returns a generic internal error without exposing private exception details", async () => {
    mocks.auth.mockRejectedValueOnce(new Error("PRIVATE KEY AND PROMPT"));
    const response = await GET(request("GET"));
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("PRIVATE");
  });
});
