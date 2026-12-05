import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ headers: vi.fn(), requireAuth: vi.fn(), assertOwner: vi.fn() }));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@/lib/auth/require-auth", () => ({ requireAuth: mocks.requireAuth }));
vi.mock("./desktop-worker-broker", () => ({ desktopWorkerBroker: { assertOwner: mocks.assertOwner } }));
const { getDesktopWorkerContext } = await import("./desktop-worker");

describe("desktop worker request context", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.headers.mockResolvedValue(new Headers());
    mocks.requireAuth.mockResolvedValue({ userId: "alice" });
  });

  it("keeps normal web requests and non-request jobs on the configured provider", async () => {
    expect(await getDesktopWorkerContext()).toBeNull();
    expect(mocks.requireAuth).not.toHaveBeenCalled();
    mocks.headers.mockRejectedValue(new Error("`headers` was called outside a request scope."));
    expect(await getDesktopWorkerContext()).toBeNull();
  });

  it("requires an authenticated owner even when an attacker supplies a worker header", async () => {
    mocks.headers.mockResolvedValue(new Headers({ "x-desktop-worker": "worker-token" }));
    expect(await getDesktopWorkerContext()).toEqual({ token: "worker-token", userId: "alice" });
    expect(mocks.assertOwner).toHaveBeenCalledWith("worker-token", "alice");
    mocks.assertOwner.mockImplementation(() => { throw new Error("disconnected"); });
    await expect(getDesktopWorkerContext()).rejects.toThrow("disconnected");
    mocks.requireAuth.mockRejectedValue(new Error("Unauthorized"));
    await expect(getDesktopWorkerContext()).rejects.toThrow("Unauthorized");
  });

  it("does not treat unrelated request-context errors as permission to fall back", async () => {
    mocks.headers.mockRejectedValue(new Error("unexpected framework error"));
    await expect(getDesktopWorkerContext()).rejects.toThrow("unexpected framework error");
  });
});
