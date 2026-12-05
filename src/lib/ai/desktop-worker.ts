import "server-only";
import { headers } from "next/headers";
import { requireAuth } from "@/lib/auth/require-auth";
import { desktopWorkerBroker } from "./desktop-worker-broker";

export async function getDesktopWorkerContext(): Promise<{ token: string; userId: string } | null> {
  let requestHeaders: Awaited<ReturnType<typeof headers>>;
  try {
    requestHeaders = await headers();
  } catch (error) {
    // CLI jobs, build-time work and unit tests may run outside an HTTP request.
    if (error instanceof Error && error.message.includes("was called outside a request scope")) return null;
    throw error;
  }
  const token = requestHeaders.get("x-desktop-worker");
  if (token === null) return null;
  const session = await requireAuth();
  desktopWorkerBroker.assertOwner(token, session.userId);
  return { token, userId: session.userId };
}
