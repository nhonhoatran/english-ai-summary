import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetModules(); });

async function fixture() {
  vi.resetModules();
  vi.useFakeTimers();
  let voices: SpeechSynthesisVoice[] = [];
  const synthesis = new EventTarget();
  const add = vi.spyOn(synthesis, "addEventListener");
  const remove = vi.spyOn(synthesis, "removeEventListener");
  const getVoices = vi.fn(() => voices);
  vi.stubGlobal("window", { speechSynthesis: Object.assign(synthesis, { getVoices }) });
  const { conversationVoiceRoster } = await import("./use-conversation-voices");
  return { roster: conversationVoiceRoster, add, remove, getVoices, setVoices: (next: SpeechSynthesisVoice[]) => { voices = next; }, changed: () => synthesis.dispatchEvent(new Event("voiceschanged")) };
}

const david = { name: "David", voiceURI: "David", lang: "en-US", localService: true, default: true } as SpeechSynthesisVoice;

describe("conversation voice roster updates", () => {
  it("handles a late voice list, keeps stable snapshots, and reports disappeared voices without returning to loading", async () => {
    const test = await fixture();
    const changed = vi.fn();
    const off = test.roster.subscribe(changed);
    expect(test.roster.getSnapshot()).toMatchObject({ ready: false, voices: [] });
    test.setVoices([david]);
    test.changed();
    expect(test.roster.getSnapshot()).toMatchObject({ ready: true, voices: [david] });
    const previous = test.roster.getSnapshot();
    test.setVoices([{ ...david }]);
    expect(test.roster.getSnapshot()).toBe(previous);
    test.setVoices([]);
    test.changed();
    expect(test.roster.getSnapshot()).toMatchObject({ ready: true, voices: [] });
    expect(changed).toHaveBeenCalledTimes(2);
    off();
    expect(test.remove).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shares one observer and stops bounded polling even when the engine never supplies a voice", async () => {
    const test = await fixture();
    const first = test.roster.subscribe(vi.fn());
    const second = test.roster.subscribe(vi.fn());
    expect(test.add).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    expect(test.roster.getSnapshot()).toMatchObject({ supported: true, ready: true, voices: [] });
    expect(vi.getTimerCount()).toBe(0);
    first();
    expect(test.remove).not.toHaveBeenCalled();
    second();
    expect(test.remove).toHaveBeenCalledOnce();
  });
});
