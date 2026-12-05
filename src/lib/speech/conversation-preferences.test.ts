import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ConversationPreferencesStore, conversationPreferencesStorage, normalizeConversationPreferences,
  type ConversationPreferences, type ConversationPreferencesBridge,
} from "./conversation-preferences";
import { VOICE_CONFIG } from "@/lib/voice/conversation-config";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
const defaults = { rate: VOICE_CONFIG.defaultSpeechRate, voiceURI: "", responseMode: VOICE_CONFIG.defaultResponseMode };
afterEach(() => vi.unstubAllGlobals());

describe("conversation preference persistence", () => {
  it("validates corrupted records against the configured choices", () => {
    expect(normalizeConversationPreferences(null)).toEqual(defaults);
    expect(normalizeConversationPreferences({ rate: Infinity, voiceURI: "x".repeat(1025), responseMode: "arbitrary" })).toEqual(defaults);
    expect(normalizeConversationPreferences({ rate: 0.65, voiceURI: "Windows voice", responseMode: "balanced" })).toEqual({
      rate: 0.65, voiceURI: "Windows voice", responseMode: "balanced",
    });
  });

  it("merges edits made during a delayed read without losing untouched saved fields", async () => {
    const read = deferred<ConversationPreferences | null>();
    const backend = { get: vi.fn(() => read.promise), set: vi.fn(async () => {}) };
    const store = new ConversationPreferencesStore("en-US", () => backend);
    const unsubscribe = store.subscribe(vi.fn());
    store.update({ rate: 0.65 });
    store.update({ responseMode: "fast" });
    await nextTurn();
    expect(backend.set).not.toHaveBeenCalled();
    read.resolve({ rate: 1, voiceURI: "Zira", responseMode: "balanced" });
    await nextTurn();
    expect(backend.set).toHaveBeenCalledExactlyOnceWith("en-US", { rate: 0.65, voiceURI: "Zira", responseMode: "fast" });
    expect(store.getSnapshot()).toMatchObject({ loading: false, saving: false, saved: true, preferences: { rate: 0.65, voiceURI: "Zira", responseMode: "fast" } });
    unsubscribe();
  });

  it("keeps late reads and pending edits isolated by locale", async () => {
    const englishRead = deferred<ConversationPreferences | null>();
    const chineseRead = deferred<ConversationPreferences | null>();
    const backend: ConversationPreferencesBridge = {
      get: vi.fn((locale) => locale === "en-US" ? englishRead.promise : chineseRead.promise),
      set: vi.fn(async () => {}),
    };
    const english = new ConversationPreferencesStore("en-US", () => backend);
    const chinese = new ConversationPreferencesStore("zh-CN", () => backend);
    const offEnglish = english.subscribe(vi.fn());
    const offChinese = chinese.subscribe(vi.fn());
    english.update({ voiceURI: "Mark" });
    offEnglish();
    chineseRead.resolve({ rate: 0.75, voiceURI: "Chinese voice", responseMode: "detailed" });
    englishRead.resolve({ rate: 1, voiceURI: "David", responseMode: "balanced" });
    await nextTurn();
    expect(english.getSnapshot().preferences).toEqual({ rate: 1, voiceURI: "Mark", responseMode: "balanced" });
    expect(chinese.getSnapshot().preferences).toEqual({ rate: 0.75, voiceURI: "Chinese voice", responseMode: "detailed" });
    expect(backend.set).toHaveBeenCalledExactlyOnceWith("en-US", { rate: 1, voiceURI: "Mark", responseMode: "balanced" });
    offChinese();
  });

  it("serializes writes and coalesces pending changes to the latest full record", async () => {
    const firstWrite = deferred<void>();
    const write = vi.fn().mockImplementationOnce(() => firstWrite.promise).mockResolvedValue(undefined);
    const backend = { get: vi.fn(async () => null), set: write };
    const store = new ConversationPreferencesStore("en-US", () => backend);
    const off = store.subscribe(vi.fn());
    await nextTurn();
    store.update({ rate: 0.65 });
    await nextTurn();
    store.update({ voiceURI: "Mark" });
    store.update({ rate: 0.75 });
    await nextTurn();
    expect(write).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().saving).toBe(true);
    firstWrite.resolve();
    await nextTurn();
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenLastCalledWith("en-US", { ...defaults, rate: 0.75, voiceURI: "Mark" });
    expect(store.getSnapshot()).toMatchObject({ saved: true, saving: false, error: "" });
    off();
  });

  it("keeps a failed save usable in memory and reports success only after a retry is acknowledged", async () => {
    const write = vi.fn().mockRejectedValueOnce(new Error("private filesystem diagnostics")).mockResolvedValue(undefined);
    const store = new ConversationPreferencesStore("en-US", () => ({ get: async () => null, set: write }));
    const off = store.subscribe(vi.fn());
    await nextTurn();
    store.update({ rate: 0.5, responseMode: "detailed" });
    await nextTurn();
    expect(store.getSnapshot()).toMatchObject({ saved: false, saving: false, saveFailed: true, preferences: { rate: 0.5, responseMode: "detailed" } });
    expect(store.getSnapshot().error).toContain("trong phiên này");
    expect(store.getSnapshot().error).not.toMatch(/private|filesystem/);
    store.retrySave();
    expect(store.getSnapshot().saved).toBe(false);
    await nextTurn();
    expect(store.getSnapshot()).toMatchObject({ saved: true, saving: false, saveFailed: false, error: "" });
    off();
  });

  it("uses the native bridge instead of origin-scoped storage on desktop", async () => {
    const bridge = { get: vi.fn(async () => defaults), set: vi.fn(async () => {}) };
    const localStorage = { getItem: vi.fn(() => { throw new Error("Storage must not be read"); }) };
    vi.stubGlobal("window", { desktopConversationPreferences: bridge, localStorage });
    expect(conversationPreferencesStorage()).toBe(bridge);
    await conversationPreferencesStorage().get("en-US");
    expect(localStorage.getItem).not.toHaveBeenCalled();
  });

  it("falls back safely for malformed website storage and keeps edits when storage is blocked", async () => {
    const getItem = vi.fn(() => "invalid JSON");
    const setItem = vi.fn(() => { throw new Error("Storage is disabled"); });
    vi.stubGlobal("window", { localStorage: { getItem, setItem } });
    expect(await conversationPreferencesStorage().get("en-US")).toBeNull();
    getItem.mockImplementation(() => { throw new Error("Storage is disabled"); });
    const store = new ConversationPreferencesStore("en-US");
    const off = store.subscribe(vi.fn());
    await nextTurn();
    expect(store.getSnapshot().loading).toBe(false);
    store.update({ voiceURI: "Local preview voice" });
    await nextTurn();
    expect(store.getSnapshot()).toMatchObject({ saved: false, saveFailed: true, preferences: { voiceURI: "Local preview voice" } });
    off();
  });
});
