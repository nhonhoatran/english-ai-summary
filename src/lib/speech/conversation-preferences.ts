import { VOICE_CONFIG, type VoiceResponseMode } from "@/lib/voice/conversation-config";

export interface ConversationPreferences {
  rate: number;
  voiceURI: string;
  responseMode: VoiceResponseMode;
}

export interface ConversationPreferencesBridge {
  get(locale: string): Promise<ConversationPreferences | null>;
  set(locale: string, preferences: ConversationPreferences): Promise<void>;
}

declare global {
  interface Window {
    desktopConversationPreferences?: ConversationPreferencesBridge;
  }
}

const STORAGE_PREFIX = "english-summary:conversation-preferences:";
const MAX_VOICE_URI_CHARS = 1024;
const DEFAULT_PREFERENCES: ConversationPreferences = Object.freeze({
  rate: VOICE_CONFIG.defaultSpeechRate, voiceURI: "", responseMode: VOICE_CONFIG.defaultResponseMode,
});

export function normalizeConversationPreferences(value: unknown): ConversationPreferences {
  const candidate = value && typeof value === "object" ? value as Partial<ConversationPreferences> : {};
  return {
    rate: VOICE_CONFIG.speechRates.some((rate) => rate === candidate.rate) ? candidate.rate! : DEFAULT_PREFERENCES.rate,
    voiceURI: typeof candidate.voiceURI === "string" && candidate.voiceURI.length <= MAX_VOICE_URI_CHARS ? candidate.voiceURI : "",
    responseMode: VOICE_CONFIG.responseModes.some((mode) => mode === candidate.responseMode) ? candidate.responseMode! : DEFAULT_PREFERENCES.responseMode,
  };
}

export function conversationPreferencesStorage(): ConversationPreferencesBridge {
  if (window.desktopConversationPreferences) return window.desktopConversationPreferences;
  return {
    async get(locale) {
      const raw = window.localStorage.getItem(STORAGE_PREFIX + locale.toLowerCase());
      if (!raw) return null;
      try { return normalizeConversationPreferences(JSON.parse(raw)); }
      catch { return null; }
    },
    async set(locale, preferences) {
      window.localStorage.setItem(STORAGE_PREFIX + locale.toLowerCase(), JSON.stringify(preferences));
    },
  };
}

export interface ConversationPreferencesSnapshot {
  preferences: ConversationPreferences;
  loading: boolean;
  saving: boolean;
  saved: boolean;
  error: string;
  saveFailed: boolean;
}

const INITIAL_SNAPSHOT: ConversationPreferencesSnapshot = Object.freeze({
  preferences: DEFAULT_PREFERENCES, loading: true, saving: false, saved: false, error: "", saveFailed: false,
});

/** One store per locale keeps late reads and sequential writes away from other lessons. */
export class ConversationPreferencesStore {
  private snapshot = INITIAL_SNAPSHOT;
  private listeners = new Set<() => void>();
  private backend: ConversationPreferencesBridge | null = null;
  private started = false;
  private writing = false;
  private scheduled = false;
  private pendingWrite = false;
  private revision = 0;
  private localEdits: Partial<ConversationPreferences> = {};

  constructor(readonly locale: string, private storage = conversationPreferencesStorage) {}

  getSnapshot = () => this.snapshot;
  getServerSnapshot = () => INITIAL_SNAPSHOT;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    this.start();
    return () => { this.listeners.delete(listener); };
  };

  private publish(change: Partial<ConversationPreferencesSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    this.listeners.forEach((listener) => listener());
  }

  private start() {
    if (this.started) return;
    this.started = true;
    void this.load();
  }

  private async load() {
    let preferences = DEFAULT_PREFERENCES;
    let error = "";
    try {
      this.backend = this.storage();
      preferences = normalizeConversationPreferences(await this.backend.get(this.locale));
    } catch {
      error = "Không đọc được lựa chọn đã lưu. Bạn vẫn có thể đổi thiết lập trong phiên này.";
    }
    // A user can edit while the IPC read is pending. Preserve those fields and
    // load the untouched fields before writing the complete preference record.
    this.publish({ preferences: { ...preferences, ...this.localEdits }, loading: false, error });
    this.localEdits = {};
    if (this.pendingWrite) this.scheduleWrite();
  }

  update = (patch: Partial<ConversationPreferences>) => {
    const preferences = normalizeConversationPreferences({ ...this.snapshot.preferences, ...patch });
    if (this.snapshot.loading) {
      for (const key of Object.keys(patch) as Array<keyof ConversationPreferences>) {
        Object.assign(this.localEdits, { [key]: preferences[key] });
      }
    }
    this.revision++;
    this.pendingWrite = true;
    this.publish({ preferences, saving: true, saved: false, error: "", saveFailed: false });
    this.start();
    if (!this.snapshot.loading) this.scheduleWrite();
  };

  retrySave = () => this.update({});

  private scheduleWrite() {
    if (this.scheduled || this.writing) return;
    this.scheduled = true;
    queueMicrotask(() => { this.scheduled = false; void this.flush(); });
  }

  private async flush() {
    if (this.writing || this.snapshot.loading) return;
    this.writing = true;
    try {
      while (this.pendingWrite) {
        this.pendingWrite = false;
        const revision = this.revision;
        const preferences = { ...this.snapshot.preferences };
        try {
          this.backend ??= this.storage();
          await this.backend.set(this.locale, preferences);
          if (revision === this.revision) this.publish({ saving: false, saved: true, error: "", saveFailed: false });
        } catch {
          if (revision === this.revision) this.publish({
            saving: false, saved: false, saveFailed: true,
            error: "Chưa lưu được lựa chọn. Thiết lập hiện tại vẫn dùng trong phiên này.",
          });
        }
      }
    } finally { this.writing = false; }
  }
}
