import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TabVoiceConversation } from "./tab-voice-conversation";
import { useConversationPreferences } from "@/lib/speech/use-conversation-preferences";
import { ConversationPreferencesStore, type ConversationPreferences } from "@/lib/speech/conversation-preferences";

vi.mock("@/lib/speech/use-conversation-preferences", () => ({ useConversationPreferences: vi.fn() }));
vi.mock("./lesson-player-provider", () => ({ usePlayer: () => ({ pause: vi.fn() }) }));
vi.mock("@/lib/speech/use-voice-audio", () => ({
  useVoiceAudio: () => ({
    desktop: true, supported: true, playbackSupported: true,
    voices: [{ voiceURI: "Local voice", name: "Local voice", lang: "en-US" }],
    selectedVoice: { voiceURI: "Local voice", name: "Local voice", lang: "en-US" },
  }),
}));

afterEach(() => vi.clearAllMocks());

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

function buttonAttributes(html: string, text: string) {
  const button = new RegExp(`<button\\b([^>]*)>${text}</button>`).exec(html);
  expect(button, `Missing button ${text}`).not.toBeNull();
  return button![1];
}

function selectMarkup(html: string, label: string) {
  const select = new RegExp(`<label\\b[^>]*>${label}<select\\b([^>]*)>(.*?)</select></label>`).exec(html);
  expect(select, `Missing select ${label}`).not.toBeNull();
  return { attributes: select![1], options: select![2] };
}

describe("conversation preference readiness", () => {
  it("waits for a delayed preference read before enabling AI generation and keeps the controls editable", async () => {
    let resolveRead!: (value: ConversationPreferences) => void;
    const read = new Promise<ConversationPreferences>((resolve) => { resolveRead = resolve; });
    const store = new ConversationPreferencesStore("en-US", () => ({ get: () => read, set: async () => {} }));
    const unsubscribe = store.subscribe(vi.fn());
    vi.mocked(useConversationPreferences).mockImplementation(() => {
      const snapshot = store.getSnapshot();
      return { ...snapshot, ...snapshot.preferences, update: store.update, retrySave: store.retrySave };
    });
    const render = () => renderToStaticMarkup(createElement(TabVoiceConversation, { lessonId: "waiting-preferences", language: "english", active: true }));

    try {
      const waiting = render();
      expect(buttonAttributes(waiting, "Bắt đầu hội thoại")).toMatch(/\sdisabled(?:=|\s|$)/);
      for (const label of ["Tốc độ đọc", "Giọng đọc", "Phản hồi AI"]) {
        expect(selectMarkup(waiting, label).attributes).not.toMatch(/\sdisabled(?:=|\s|$)/);
      }

      store.update({ rate: 0.65, responseMode: "detailed" });
      expect(buttonAttributes(render(), "Bắt đầu hội thoại")).toMatch(/\sdisabled(?:=|\s|$)/);
      resolveRead({ rate: 1, voiceURI: "Local voice", responseMode: "balanced" });
      await nextTurn();

      const loaded = render();
      expect(buttonAttributes(loaded, "Bắt đầu hội thoại")).not.toMatch(/\sdisabled(?:=|\s|$)/);
      expect(selectMarkup(loaded, "Tốc độ đọc").options).toMatch(/value="0\.65" selected=""/);
      expect(selectMarkup(loaded, "Phản hồi AI").options).toMatch(/value="detailed" selected=""/);
      expect(store.getSnapshot().preferences.voiceURI).toBe("Local voice");
    } finally { unsubscribe(); }
  });
});
