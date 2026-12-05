export interface DesktopSpeechCapabilities {
  available: boolean;
  locales: string[];
  sampleRate: number;
  maxRecordingMs: number;
  maxAudioBytes: number;
}

export interface DesktopSpeechBridge {
  capabilities(): Promise<DesktopSpeechCapabilities>;
  transcribe(request: { id: string; locale: string; pcm: Uint8Array }): Promise<{ text: string }>;
  cancel(id: string): Promise<void>;
}

declare global {
  interface Window {
    desktopSpeech?: DesktopSpeechBridge;
  }
}

export function supportsDesktopLocale(capabilities: DesktopSpeechCapabilities | null, locale: string): boolean {
  return Boolean(capabilities?.available && capabilities.locales.some((installed) => installed.toLowerCase() === locale.toLowerCase()));
}

export function desktopSpeechSupportMessage(capabilities: DesktopSpeechCapabilities | null, locale: string): string {
  if (!capabilities?.available) {
    return "Bộ nhận dạng giọng nói của Windows chưa khả dụng. Kiểm tra gói Speech trong Settings → Time & language → Language & region rồi mở lại ứng dụng. Bạn vẫn có thể gõ câu trả lời.";
  }
  if (!supportsDesktopLocale(capabilities, locale)) {
    return `Windows chưa có gói nhận dạng giọng nói ${locale}. Vào Settings → Time & language → Language & region → Language options, tải Speech recognition cho ngôn ngữ này rồi mở lại ứng dụng. Bạn vẫn có thể gõ câu trả lời.`;
  }
  return "";
}
