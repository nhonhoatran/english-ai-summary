import { describe, expect, it } from "vitest";
import { readVoiceResponse } from "./read-voice-response";

describe("readVoiceResponse", () => {
  it("explains expired sessions before attempting to parse redirected HTML", async () => {
    const response = new Response("<html>Login</html>");
    Object.defineProperty(response, "redirected", { value: true });
    await expect(readVoiceResponse(response)).rejects.toThrow("đăng nhập");
    await expect(readVoiceResponse(new Response("", { status: 401 }))).rejects.toThrow("đăng nhập");
  });

  it("replaces non-JSON and malformed model results with a readable error", async () => {
    await expect(readVoiceResponse(new Response("<html>Error</html>", { status: 502 }))).rejects.toThrow("Vui lòng thử lại");
    await expect(readVoiceResponse(Response.json({ reply: "Missing fields" }))).rejects.toThrow("chưa hợp lệ");
  });

  it("preserves the safe API error and validates successful results", async () => {
    await expect(readVoiceResponse(Response.json({ error: "Vui lòng chờ lượt trước." }, { status: 429 }))).rejects.toThrow("chờ lượt trước");
    const result = { reply: "How are you?", feedback: "", correction: "", hint: "I am well.", summary: "" };
    await expect(readVoiceResponse(Response.json(result))).resolves.toEqual(result);
  });
});
