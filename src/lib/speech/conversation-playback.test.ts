import { describe, expect, it, vi } from "vitest";
import { ConversationPlayback, conversationVoices, selectedConversationVoice } from "./conversation-playback";

function voice(name: string, lang = "en-US", localService = true, defaultVoice = false): SpeechSynthesisVoice {
  return { voiceURI: name, name, lang, localService, default: defaultVoice } as SpeechSynthesisVoice;
}

function fixture() {
  const utterances: SpeechSynthesisUtterance[] = [];
  const create = (text: string) => {
    const next = { text, voice: null, lang: "", rate: 1, onend: null, onerror: null } as SpeechSynthesisUtterance;
    utterances.push(next);
    return next;
  };
  const engine = { cancel: vi.fn(), speak: vi.fn() };
  const speaking = vi.fn();
  const error = vi.fn();
  const player = new ConversationPlayback(engine, create, speaking, error);
  return { player, utterances, engine, speaking, error };
}

describe("conversation voice selection", () => {
  it("offers only matching local voices on desktop, keeps exact locale first and removes duplicate entries", () => {
    const david = voice("David", "en-US", true, true);
    const mark = voice("Mark");
    const voices = conversationVoices([
      voice("UK", "en-GB", true, true), mark, david, david,
      voice("Remote natural", "en-US", false), voice("Chinese", "zh-CN"),
    ], "en-US", true);
    expect(voices.map((item) => item.name)).toEqual(["David", "Mark", "UK"]);
    expect(selectedConversationVoice(voices, "Mark")).toBe(mark);
    expect(selectedConversationVoice(voices, "removed voice")).toBe(david);
  });

  it("does not fall back to another language, and website users can choose their browser's remote voices", () => {
    const remote = voice("Remote", "en-US", false);
    expect(conversationVoices([remote], "en-US", false)).toEqual([remote]);
    expect(selectedConversationVoice(conversationVoices([voice("David")], "zh-CN", true), "")).toBeNull();
    expect(conversationVoices([voice("Case voice", "EN-us")], "en-US", true)).toHaveLength(1);
  });
});

describe("conversation playback ownership", () => {
  it("uses the chosen installed voice and speed while clearing a shared synthesis queue", () => {
    const test = fixture();
    const zira = voice("Zira");
    test.player.play("Hello there.", { rate: 0.65, voice: zira });
    expect(test.engine.cancel).toHaveBeenCalledOnce();
    expect(test.engine.speak).toHaveBeenCalledExactlyOnceWith(test.utterances[0]);
    expect(test.utterances[0]).toMatchObject({ text: "Hello there.", rate: 0.65, voice: zira, lang: "en-US" });
    expect(test.speaking).toHaveBeenLastCalledWith(true);
  });

  it("replays an active sentence once after changing both voice and rate and ignores stale callbacks", () => {
    const test = fixture();
    test.player.play("Keep this sentence.", { rate: 1, voice: voice("David") });
    const staleEnd = test.utterances[0].onend;
    const staleError = test.utterances[0].onerror;
    const zira = voice("Zira");
    test.player.reconfigure({ rate: 0.75, voice: zira });
    expect(test.engine.speak).toHaveBeenCalledTimes(2);
    expect(test.utterances[1]).toMatchObject({ text: "Keep this sentence.", rate: 0.75, voice: zira });
    test.speaking.mockClear();
    staleEnd?.call(test.utterances[0], {} as SpeechSynthesisEvent);
    staleError?.call(test.utterances[0], {} as SpeechSynthesisErrorEvent);
    expect(test.speaking).not.toHaveBeenCalled();
    expect(test.error).not.toHaveBeenCalled();
    test.utterances[1].onend?.call(test.utterances[1], {} as SpeechSynthesisEvent);
    expect(test.speaking).toHaveBeenLastCalledWith(false);
  });

  it("does not replay unchanged settings or revive reading after stop or completion", () => {
    const test = fixture();
    test.player.play("A short reply.", { rate: 1, voice: voice("David") });
    test.player.reconfigure({ rate: 1, voice: voice("David") });
    expect(test.engine.speak).toHaveBeenCalledTimes(1);
    test.player.stop();
    test.player.reconfigure({ rate: 0.65, voice: voice("Zira") });
    expect(test.engine.speak).toHaveBeenCalledTimes(1);
    test.player.play("Another reply.", { rate: 0.75, voice: voice("Mark") });
    test.utterances[1].onend?.call(test.utterances[1], {} as SpeechSynthesisEvent);
    test.player.reconfigure({ rate: 1, voice: voice("David") });
    expect(test.engine.speak).toHaveBeenCalledTimes(2);
  });

  it("stops when a matching voice disappears and never uses a null voice with the OS default", () => {
    const test = fixture();
    test.player.play("English reply.", { rate: 1, voice: voice("David") });
    test.player.reconfigure({ rate: 1, voice: null });
    test.player.reconfigure({ rate: 1, voice: voice("David") });
    test.player.play("中文回复。", { rate: 1, voice: null });
    expect(test.engine.speak).toHaveBeenCalledTimes(1);
    expect(test.speaking).toHaveBeenLastCalledWith(false);
  });

  it("cleans failed engine starts so the next preview remains usable", () => {
    const test = fixture();
    test.engine.speak.mockImplementationOnce(() => { throw new Error("Engine unavailable"); });
    test.player.play("Failed preview.", { rate: 1, voice: voice("David") });
    expect(test.error).toHaveBeenCalledOnce();
    expect(test.speaking).toHaveBeenLastCalledWith(false);
    test.player.reconfigure({ rate: 0.5, voice: voice("Zira") });
    expect(test.engine.speak).toHaveBeenCalledTimes(1);
    test.player.play("New preview.", { rate: 0.75, voice: voice("Zira") });
    expect(test.engine.speak).toHaveBeenCalledTimes(2);
    expect(test.speaking).toHaveBeenLastCalledWith(true);
  });
});
