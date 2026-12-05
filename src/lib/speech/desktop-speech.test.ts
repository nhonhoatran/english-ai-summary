import { describe, expect, it } from "vitest";
import { desktopSpeechSupportMessage, supportsDesktopLocale, type DesktopSpeechCapabilities } from "./desktop-speech";

const capabilities: DesktopSpeechCapabilities = {
  available: true, locales: ["en-US"], sampleRate: 16000, maxRecordingMs: 60000, maxAudioBytes: 1920000,
};

describe("desktop speech support", () => {
  it("requires an installed engine for the exact requested locale", () => {
    expect(supportsDesktopLocale(capabilities, "en-us")).toBe(true);
    expect(supportsDesktopLocale(capabilities, "en-GB")).toBe(false);
    expect(supportsDesktopLocale(capabilities, "zh-CN")).toBe(false);
    expect(supportsDesktopLocale({ ...capabilities, available: false }, "en-US")).toBe(false);
  });

  it("explains the missing Windows language pack instead of reporting a network failure", () => {
    const message = desktopSpeechSupportMessage(capabilities, "zh-CN");
    expect(message).toContain("zh-CN");
    expect(message).toContain("Language options");
    expect(message).not.toMatch(/mất kết nối|thử lại|trình duyệt/);
    expect(desktopSpeechSupportMessage(null, "en-US")).toContain("Windows");
    expect(desktopSpeechSupportMessage(capabilities, "en-US")).toBe("");
  });
});
