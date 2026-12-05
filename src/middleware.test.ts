import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { AUTH_COOKIE_NAME, signSession } from "./lib/auth/auth-cookie";
import { middleware } from "./middleware";

const localOrigin = "http://127.0.0.1:41237";
const localToken = "fixture-private-local-access-token";
const authSecret = "fixture-desktop-auth-secret-at-least-32-characters";
let sessionToken: string;

function localRequest(pathname: string, changes: Record<string, string | null> = {}) {
  const headers = new Headers({
    host: "127.0.0.1:41237",
    "x-desktop-access": localToken,
    cookie: `${AUTH_COOKIE_NAME}=${sessionToken}`,
  });
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) headers.delete(key); else headers.set(key, value);
  }
  return new NextRequest(new URL(pathname, localOrigin), { headers });
}

beforeEach(async () => {
  vi.stubEnv("ENGLISH_SUMMARY_DESKTOP", "1");
  vi.stubEnv("DESKTOP_ACCESS_TOKEN", localToken);
  vi.stubEnv("AUTH_SECRET", authSecret);
  vi.stubEnv("PORT", "41237");
  sessionToken = await signSession({ userId: "fixture-personal-user", phone: "desktop-personal" }, authSecret);
});

afterEach(() => vi.unstubAllEnvs());

describe("independent desktop request boundary", () => {
  it.each([null, localOrigin])("accepts the local session with origin %s", async (origin) => {
    const response = await middleware(localRequest("/", { origin }));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("location")).toBeNull();
  });

  it.each([null, "incorrect-token", ""])("denies requests with access credential %s", async (access) => {
    const response = await middleware(localRequest("/api/points/today", { "x-desktop-access": access }));
    expect(response.status).toBe(403);
    expect(response.headers.get("location")).toBeNull();
  });

  it("fails closed when the local access token is not configured", async () => {
    vi.stubEnv("DESKTOP_ACCESS_TOKEN", "");
    expect((await middleware(localRequest("/"))).status).toBe(403);
  });

  it.each(["localhost:41237", "127.0.0.1:41238", "untrusted.example"])("denies a mismatched Host %s", async (host) => {
    expect((await middleware(localRequest("/", { host }))).status).toBe(403);
  });

  it.each(["https://untrusted.example", "http://127.0.0.1:41238", "null"])("denies a foreign Origin %s", async (origin) => {
    expect((await middleware(localRequest("/api/check-writing", { origin }))).status).toBe(403);
  });

  it.each([null, "auth_session=invalid"])("still requires a signed profile session with cookie %s", async (cookie) => {
    const response = await middleware(localRequest("/lessons/fixture-lesson", { cookie }));
    expect(response.status).toBe(307);
    expect(new URL(response.headers.get("location")!).pathname).toBe("/login");
  });

  it("rejects a session signed by another local launch", async () => {
    vi.stubEnv("AUTH_SECRET", `${authSecret}-another-launch`);
    expect((await middleware(localRequest("/"))).status).toBe(307);
  });

  it.each([
    "/login", "/api/login", "/api/logout", "/classroom", "/classroom/ABCDEF",
    "/api/classroom", "/api/classroom/create", "/api/classroom/ABCDEF/join", "/api/cron/cat-decay",
  ])("does not expose website-only route %s", async (pathname) => {
    expect((await middleware(localRequest(pathname))).status).toBe(404);
  });

  it.each(["/review", "/lessons/fixture-lesson", "/api/check-writing", "/api/voice-conversation", "/api/desktop-worker"])(
    "keeps learning route %s available to the desktop session", async (pathname) => {
      const response = await middleware(localRequest(pathname));
      expect(response.status).toBe(200);
      expect(response.headers.get("x-middleware-next")).toBe("1");
    },
  );
});

describe("website authentication remains independent", () => {
  beforeEach(() => vi.stubEnv("ENGLISH_SUMMARY_DESKTOP", ""));

  it.each(["/login", "/api/login"])("permits public login route %s without a desktop token", async (pathname) => {
    const response = await middleware(new NextRequest(`https://lessons.example.test${pathname}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("preserves the requested path and search when redirecting an unauthenticated browser", async () => {
    const response = await middleware(new NextRequest("https://lessons.example.test/lessons/fixture?tab=quiz"));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location")!);
    expect(location.origin).toBe("https://lessons.example.test");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/lessons/fixture?tab=quiz");
  });

  it("permits website classrooms with the website session alone", async () => {
    const request = new NextRequest("https://lessons.example.test/classroom/ABCDEF", {
      headers: { cookie: `${AUTH_COOKIE_NAME}=${sessionToken}` },
    });
    const response = await middleware(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});
