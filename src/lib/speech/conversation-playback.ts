export interface ConversationVoice {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

export function conversationVoices<T extends ConversationVoice>(voices: readonly T[], locale: string, localOnly: boolean): T[] {
  const language = locale.toLowerCase().split("-")[0];
  const seen = new Set<string>();
  return voices.filter((voice) => {
    const key = `${voice.voiceURI}\0${voice.lang.toLowerCase()}`;
    if (!voice.voiceURI || voice.lang.toLowerCase().split("-")[0] !== language || (localOnly && !voice.localService) || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((left, right) => {
    const exact = Number(right.lang.toLowerCase() === locale.toLowerCase()) - Number(left.lang.toLowerCase() === locale.toLowerCase());
    return exact || Number(right.default) - Number(left.default) || left.name.localeCompare(right.name);
  });
}

export function selectedConversationVoice<T extends ConversationVoice>(voices: readonly T[], voiceURI: string): T | null {
  return voices.find((voice) => voice.voiceURI === voiceURI) ?? voices[0] ?? null;
}

interface PlaybackOptions { rate: number; voice: SpeechSynthesisVoice | null; }
interface PlaybackEngine { cancel(): void; speak(utterance: SpeechSynthesisUtterance): void; }

/** Own one utterance and ignore callbacks that were queued before cancellation. */
export class ConversationPlayback {
  private current: { utterance: SpeechSynthesisUtterance; text: string; key: string } | null = null;

  constructor(
    private engine: PlaybackEngine,
    private createUtterance: (text: string) => SpeechSynthesisUtterance,
    private onSpeaking: (speaking: boolean) => void,
    private onError: () => void,
  ) {}

  private key({ rate, voice }: PlaybackOptions) {
    return `${rate}\0${voice?.voiceURI}\0${voice?.lang}`;
  }

  stop() {
    const current = this.current;
    this.current = null;
    if (!current) return;
    current.utterance.onend = null;
    current.utterance.onerror = null;
    try { this.engine.cancel(); } catch { /* The engine may already be closing. */ }
    this.onSpeaking(false);
  }

  play(text: string, options: PlaybackOptions) {
    const hadCurrent = Boolean(this.current);
    this.stop();
    if (!text.trim() || !options.voice) return;
    try {
      // Speech synthesis is shared by lesson panels. Never queue a new reply
      // behind a preview or another panel's reading.
      if (!hadCurrent) this.engine.cancel();
      const utterance = this.createUtterance(text);
      utterance.voice = options.voice;
      utterance.lang = options.voice.lang;
      utterance.rate = options.rate;
      const current = { utterance, text, key: this.key(options) };
      const complete = (failed: boolean) => {
        if (this.current !== current) return;
        this.current = null;
        utterance.onend = null;
        utterance.onerror = null;
        this.onSpeaking(false);
        if (failed) this.onError();
      };
      utterance.onend = () => complete(false);
      utterance.onerror = () => complete(true);
      this.current = current;
      this.onSpeaking(true);
      this.engine.speak(utterance);
    } catch {
      this.stop();
      this.onError();
    }
  }

  reconfigure(options: PlaybackOptions) {
    const current = this.current;
    if (!current || current.key === this.key(options)) return;
    if (!options.voice) { this.stop(); return; }
    this.play(current.text, options);
  }
}
