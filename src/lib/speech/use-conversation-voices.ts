"use client";

import { useMemo, useSyncExternalStore } from "react";
import { conversationVoices } from "./conversation-playback";

interface VoiceRoster { supported: boolean; ready: boolean; voices: SpeechSynthesisVoice[]; }
const EMPTY: VoiceRoster = { supported: false, ready: false, voices: [] };
const POLL_INTERVAL_MS = 250;
const MAX_POLLS = 20;
const listeners = new Set<() => void>();
let cached = EMPTY;
let cachedKey = "";
let timedOut = false;
let receivedVoices = false;
let releaseObserver: (() => void) | null = null;
let pollTimer: ReturnType<typeof setInterval> | undefined;

function snapshot(): VoiceRoster {
  if (typeof window === "undefined") return EMPTY;
  const supported = "speechSynthesis" in window;
  const voices = supported ? window.speechSynthesis.getVoices() : [];
  if (voices.length) receivedVoices = true;
  const ready = !supported || receivedVoices || timedOut;
  const key = JSON.stringify([supported, ready, voices.map((voice) => [voice.voiceURI, voice.name, voice.lang, voice.localService, voice.default])]);
  if (key !== cachedKey) { cachedKey = key; cached = { supported, ready, voices }; }
  return cached;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!releaseObserver && "speechSynthesis" in window) {
    const synthesis = window.speechSynthesis;
    const onChange = () => {
      if (snapshot().ready) clearInterval(pollTimer);
      listeners.forEach((notify) => notify());
    };
    synthesis.addEventListener("voiceschanged", onChange);
    let attempts = 0;
    if (!snapshot().ready) pollTimer = setInterval(() => {
      attempts++;
      if (attempts >= MAX_POLLS) timedOut = true;
      onChange();
    }, POLL_INTERVAL_MS);
    releaseObserver = () => {
      clearInterval(pollTimer);
      pollTimer = undefined;
      synthesis.removeEventListener("voiceschanged", onChange);
    };
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      releaseObserver?.();
      releaseObserver = null;
    }
  };
}

export const conversationVoiceRoster = { subscribe, getSnapshot: snapshot, getServerSnapshot: () => EMPTY };

export function useConversationVoices(locale: string, localOnly: boolean) {
  const roster = useSyncExternalStore(conversationVoiceRoster.subscribe, conversationVoiceRoster.getSnapshot, conversationVoiceRoster.getServerSnapshot);
  const voices = useMemo(() => conversationVoices(roster.voices, locale, localOnly), [roster.voices, locale, localOnly]);
  return { supported: roster.supported, ready: roster.ready, voices };
}
