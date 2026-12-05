"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { desktopSpeechSupportMessage, supportsDesktopLocale, type DesktopSpeechBridge, type DesktopSpeechCapabilities } from "./desktop-speech";
import { recordMicrophone, type MicrophoneRecording } from "./record-microphone";
import { ConversationPlayback, selectedConversationVoice } from "./conversation-playback";
import { useConversationVoices } from "./use-conversation-voices";

interface RecognitionResult { isFinal: boolean; 0: { transcript: string }; }
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
const subscribe = () => () => {};
const getBrowserSupport = () => {
  const browser = window as SpeechWindow;
  return Boolean(!window.desktopSpeech && window.isSecureContext && (browser.SpeechRecognition || browser.webkitSpeechRecognition));
};
const getDesktop = () => Boolean(window.desktopSpeech);
const getCaptureSupport = () => Boolean(window.isSecureContext && typeof navigator.mediaDevices?.getUserMedia === "function" &&
  typeof window.AudioContext === "function" && typeof window.AudioWorkletNode === "function");

interface DesktopSession {
  id: string;
  controller: AbortController;
  bridge: DesktopSpeechBridge;
  recording: MicrophoneRecording | null;
  onTranscript(text: string): void;
  finishing: boolean;
  stopRequested: boolean;
}

function recordingError(cause: unknown): string {
  const name = cause instanceof DOMException ? cause.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "Chưa được cấp quyền mic. Hãy cho phép ứng dụng dùng micro trong cài đặt Windows rồi thử lại.";
  if (name === "NotFoundError" || name === "NotReadableError") return "Không tìm thấy mic hoạt động hoặc mic đang được ứng dụng khác sử dụng.";
  return "Không mở được mic. Kiểm tra thiết bị và quyền micro rồi thử lại.";
}

function transcriptionError(cause: unknown): string {
  const message = cause && typeof cause === "object" && "message" in cause && typeof cause.message === "string" ? cause.message : "";
  const code = /^SPEECH_([a-z-]+)$/.exec(message)?.[1] ?? "";
  const messages: Record<string, string> = {
    "no-speech": "Chưa nghe rõ câu trả lời. Bạn thử nói lại nhé.",
    "unsupported-language": "Windows chưa có gói nhận dạng cho ngôn ngữ này. Kiểm tra gói Speech trong Windows Settings rồi mở lại ứng dụng.",
    timeout: "Nhận dạng giọng nói quá thời gian. Thử nói câu ngắn hơn nhé.",
    busy: "Một lượt nhận dạng khác đang chạy. Chờ hoàn tất rồi thử lại.",
    "engine-unavailable": "Bộ nhận dạng Windows chưa khả dụng. Kiểm tra gói Speech trong Windows Settings rồi mở lại ứng dụng.",
    "transcript-too-long": "Câu trả lời quá dài. Thử nói câu ngắn hơn hoặc gõ phần cần gửi nhé.",
    "invalid-audio": "Âm thanh chưa hợp lệ. Bấm mic và ghi lại câu trả lời nhé.",
  };
  return typeof code === "string" && messages[code] ? messages[code] : "Windows chưa chuyển được giọng nói thành chữ. Bạn thử nói lại hoặc gõ câu trả lời.";
}

export function useVoiceAudio(active: boolean, lang: string, rate: number, voiceURI = "") {
  const desktop = useSyncExternalStore(subscribe, getDesktop, () => false);
  const browserSupported = useSyncExternalStore(subscribe, getBrowserSupport, () => false);
  const captureSupported = useSyncExternalStore(subscribe, getCaptureSupport, () => false);
  const [capabilities, setCapabilities] = useState<DesktopSpeechCapabilities | null>(null);
  const [supportFailed, setSupportFailed] = useState(false);
  const [listening, setListening] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [audioError, setAudioError] = useState("");
  const recognition = useRef<Recognition | null>(null);
  const desktopSession = useRef<DesktopSession | null>(null);
  const playback = useRef<ConversationPlayback | null>(null);
  const voiceRoster = useConversationVoices(lang, desktop);
  const selectedVoice = selectedConversationVoice(voiceRoster.voices, voiceURI);
  const playbackSupported = voiceRoster.ready && Boolean(selectedVoice);
  const playbackMessage = !voiceRoster.ready || selectedVoice ? "" : !voiceRoster.supported
    ? "Thiết bị chưa hỗ trợ đọc giọng nói. Bạn vẫn có thể đọc câu trả lời trên màn hình."
    : desktop
      ? `Windows chưa có giọng đọc ${lang} trên máy. Vào Settings → Time & language → Language & region để thêm giọng đọc đúng ngôn ngữ. Bạn vẫn có thể trò chuyện bằng chữ.`
      : `Chưa có giọng đọc ${lang} trên thiết bị. Bạn vẫn có thể trò chuyện bằng chữ hoặc thêm giọng đọc đúng ngôn ngữ trong cài đặt thiết bị.`;
  const checkingSupport = desktop && !capabilities && !supportFailed;
  const supported = desktop ? captureSupported && supportsDesktopLocale(capabilities, lang) : browserSupported;
  const supportMessage = desktop
    ? captureSupported ? desktopSpeechSupportMessage(capabilities, lang) : "Micro chưa khả dụng trong ứng dụng này. Kiểm tra thiết bị và quyền micro trong Windows Settings. Bạn vẫn có thể gõ câu trả lời."
    : "Nhận dạng giọng nói chưa khả dụng. Cần trình duyệt hỗ trợ và HTTPS hoặc localhost; bạn vẫn có thể gõ để luyện hội thoại.";

  useEffect(() => {
    if (!desktop || !window.desktopSpeech) return;
    let cancelled = false;
    void window.desktopSpeech.capabilities().then((result) => {
      if (!cancelled) setCapabilities(result);
    }, () => { if (!cancelled) setSupportFailed(true); });
    return () => { cancelled = true; };
  }, [desktop]);

  const stopSpeaking = useCallback(() => {
    playback.current?.stop();
    setSpeaking(false);
  }, []);

  const stopAll = useCallback(() => {
    const local = desktopSession.current;
    desktopSession.current = null;
    if (local) {
      local.controller.abort();
      local.recording?.cancel();
      void local.bridge.cancel(local.id).catch(() => {});
    }
    const current = recognition.current;
    recognition.current = null;
    if (current) {
      current.onresult = null;
      current.onerror = null;
      current.onend = null;
      try { current.abort(); } catch { /* Recognition may already have ended. */ }
    }
    setListening(false);
    setInitializing(false);
    setTranscribing(false);
    stopSpeaking();
  }, [stopSpeaking]);

  useEffect(() => {
    const onHidden = () => { if (document.hidden) stopAll(); };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", stopAll);
    window.addEventListener("desktop-speech-stop", stopAll);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", stopAll);
      window.removeEventListener("desktop-speech-stop", stopAll);
      stopAll();
    };
  }, [active, lang, stopAll]);

  const speak = useCallback((text: string) => {
    if (!active || document.hidden || !text || recognition.current || desktopSession.current) return;
    if (!selectedVoice) {
      stopSpeaking();
      setAudioError(playbackMessage || "Giọng đọc đang được tải. Bạn thử lại sau giây lát nhé.");
      return;
    }
    setAudioError("");
    if (!playback.current) {
      playback.current = new ConversationPlayback(
        window.speechSynthesis, (value) => new SpeechSynthesisUtterance(value), setSpeaking,
        () => setAudioError("Chưa phát được giọng nói. Bấm Nghe lại để thử hoặc đọc câu trên màn hình."),
      );
    }
    playback.current.play(text, { rate, voice: selectedVoice });
  }, [active, rate, selectedVoice, playbackMessage, stopSpeaking]);

  useEffect(() => {
    if (!active || document.hidden || recognition.current || desktopSession.current) { playback.current?.stop(); return; }
    playback.current?.reconfigure({ rate, voice: selectedVoice });
  }, [active, rate, selectedVoice]);

  const finishDesktopRecording = useCallback(async (current: DesktopSession) => {
    if (desktopSession.current !== current || current.finishing) return;
    if (!current.recording) { current.stopRequested = true; return; }
    current.finishing = true;
    setListening(false);
    setInitializing(false);
    setTranscribing(true);
    try {
      const pcm = await current.recording.stop();
      if (desktopSession.current !== current || current.controller.signal.aborted) return;
      if (!pcm.byteLength) { setAudioError("Chưa nghe rõ câu trả lời. Bạn thử nói lại nhé."); return; }
      const result = await current.bridge.transcribe({ id: current.id, locale: lang, pcm });
      if (desktopSession.current !== current || current.controller.signal.aborted) return;
      const text = result.text.trim();
      if (text) current.onTranscript(text);
      else setAudioError("Chưa nghe rõ câu trả lời. Bạn thử nói lại nhé.");
    } catch (cause) {
      if (desktopSession.current === current && !current.controller.signal.aborted) setAudioError(transcriptionError(cause));
    } finally {
      if (desktopSession.current === current) {
        desktopSession.current = null;
        setTranscribing(false);
      }
    }
  }, [lang]);

  const startListening = useCallback((onTranscript: (text: string) => void) => {
    if (!active || document.hidden || recognition.current || desktopSession.current) return;
    stopSpeaking();
    // Prevent another lesson panel's TTS from being recorded as the learner's answer.
    window.speechSynthesis?.cancel();
    if (window.desktopSpeech) {
      if (!supported || !capabilities) { setAudioError(supportMessage); return; }
      const current: DesktopSession = {
        id: window.crypto.randomUUID(), controller: new AbortController(), bridge: window.desktopSpeech,
        recording: null, onTranscript, finishing: false, stopRequested: false,
      };
      desktopSession.current = current;
      setAudioError("");
      setInitializing(true);
      void recordMicrophone({
        capabilities, signal: current.controller.signal,
        onLimit: () => { void finishDesktopRecording(current); },
        onError: () => {
          if (desktopSession.current !== current) return;
          stopAll();
          setAudioError("Micro đã ngắt kết nối. Kiểm tra thiết bị rồi thử lại.");
        },
      }).then((recording) => {
        if (desktopSession.current !== current || current.controller.signal.aborted) { recording.cancel(); return; }
        current.recording = recording;
        setInitializing(false);
        setListening(true);
        if (current.stopRequested) void finishDesktopRecording(current);
      }, (cause: unknown) => {
        if (desktopSession.current !== current || current.controller.signal.aborted) return;
        desktopSession.current = null;
        setInitializing(false);
        setAudioError(recordingError(cause));
      });
      return;
    }
    const browser = window as SpeechWindow;
    const Constructor = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Constructor || !window.isSecureContext) {
      setAudioError("Mic cần trình duyệt hỗ trợ nhận dạng giọng nói và HTTPS hoặc localhost. Bạn có thể gõ câu trả lời.");
      return;
    }
    setAudioError("");
    const next = new Constructor();
    next.lang = lang;
    next.continuous = true;
    next.interimResults = true;
    next.onresult = (event) => {
      if (recognition.current !== next) return;
      onTranscript(Array.from(event.results).map((result) => result[0].transcript).join(" ").trim());
    };
    next.onerror = (event) => {
      if (recognition.current !== next) return;
      const messages: Record<string, string> = {
        "not-allowed": "Chưa được cấp quyền mic. Hãy cho phép mic trong cài đặt trang.",
        "audio-capture": "Không tìm thấy mic hoạt động.",
        "no-speech": "Chưa nghe rõ câu trả lời. Bạn thử nói lại nhé.",
        network: "Dịch vụ nhận dạng mất kết nối. Bạn có thể thử lại hoặc gõ câu trả lời.",
      };
      if (event.error !== "aborted") setAudioError(messages[event.error] ?? "Nhận dạng giọng nói bị gián đoạn. Vui lòng thử lại.");
    };
    next.onend = () => {
      if (recognition.current === next) {
        recognition.current = null;
        setListening(false);
      }
    };
    recognition.current = next;
    setListening(true);
    try { next.start(); }
    catch { recognition.current = null; setListening(false); setAudioError("Không mở được mic. Vui lòng thử lại."); }
  }, [active, lang, supported, capabilities, supportMessage, stopSpeaking, stopAll, finishDesktopRecording]);

  const stopListening = useCallback(() => {
    if (desktopSession.current) { void finishDesktopRecording(desktopSession.current); return; }
    try { recognition.current?.stop(); }
    catch { stopAll(); }
  }, [stopAll, finishDesktopRecording]);

  return {
    desktop, supported, checkingSupport, supportMessage, initializing, transcribing, listening, speaking, audioError,
    playbackSupported, checkingPlayback: !voiceRoster.ready, playbackMessage, voices: voiceRoster.voices, selectedVoice,
    speak, stopSpeaking, startListening, stopListening, stopAll,
  };
}
