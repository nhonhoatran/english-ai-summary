"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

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
const getSupport = () => {
  const browser = window as SpeechWindow;
  return Boolean(window.isSecureContext && (browser.SpeechRecognition || browser.webkitSpeechRecognition));
};

export function useVoiceAudio(active: boolean, lang: string, rate: number) {
  const supported = useSyncExternalStore(subscribe, getSupport, () => false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [audioError, setAudioError] = useState("");
  const recognition = useRef<Recognition | null>(null);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);

  const stopSpeaking = useCallback(() => {
    if (utterance.current) {
      utterance.current.onend = null;
      utterance.current.onerror = null;
      utterance.current = null;
      window.speechSynthesis?.cancel();
    }
    setSpeaking(false);
  }, []);

  const stopAll = useCallback(() => {
    const current = recognition.current;
    recognition.current = null;
    if (current) {
      current.onresult = null;
      current.onerror = null;
      current.onend = null;
      try { current.abort(); } catch { /* Recognition may already have ended. */ }
    }
    setListening(false);
    stopSpeaking();
  }, [stopSpeaking]);

  useEffect(() => {
    const onHidden = () => { if (document.hidden) stopAll(); };
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      stopAll();
    };
  }, [active, stopAll]);

  const speak = useCallback((text: string) => {
    if (!active || !text || recognition.current) return;
    stopSpeaking();
    if (!("speechSynthesis" in window)) {
      setAudioError("Trình duyệt chưa hỗ trợ đọc giọng nói. Bạn vẫn có thể đọc câu trên màn hình.");
      return;
    }
    setAudioError("");
    const next = new SpeechSynthesisUtterance(text);
    next.lang = lang;
    next.rate = rate;
    const voices = window.speechSynthesis.getVoices();
    next.voice = voices.find((voice) => voice.lang === lang) ?? voices.find((voice) => voice.lang.split("-")[0] === lang.split("-")[0]) ?? null;
    next.onend = () => {
      if (utterance.current === next) {
        utterance.current = null;
        setSpeaking(false);
      }
    };
    next.onerror = () => {
      if (utterance.current === next) {
        utterance.current = null;
        setSpeaking(false);
        setAudioError("Chưa phát được giọng nói. Bấm Nghe lại để thử hoặc đọc câu trên màn hình.");
      }
    };
    utterance.current = next;
    setSpeaking(true);
    try { window.speechSynthesis.speak(next); }
    catch {
      utterance.current = null;
      setSpeaking(false);
      setAudioError("Không phát được giọng nói. Bấm Nghe lại để thử.");
    }
  }, [active, lang, rate, stopSpeaking]);

  const startListening = useCallback((onTranscript: (text: string) => void) => {
    if (!active || recognition.current) return;
    stopSpeaking();
    // Prevent another lesson panel's TTS from being recorded as the learner's answer.
    window.speechSynthesis?.cancel();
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
  }, [active, lang, stopSpeaking]);

  const stopListening = useCallback(() => {
    try { recognition.current?.stop(); }
    catch { stopAll(); }
  }, [stopAll]);

  return { supported, listening, speaking, audioError, speak, stopSpeaking, startListening, stopListening, stopAll };
}
