"use client";

import { useMemo, useSyncExternalStore } from "react";
import { ConversationPreferencesStore } from "./conversation-preferences";

const stores = new Map<string, ConversationPreferencesStore>();

function preferencesForLocale(locale: string) {
  const key = locale.toLowerCase();
  let store = stores.get(key);
  if (!store) {
    store = new ConversationPreferencesStore(locale);
    stores.set(key, store);
  }
  return store;
}

export function useConversationPreferences(locale: string) {
  const store = useMemo(() => preferencesForLocale(locale), [locale]);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  return { ...snapshot, ...snapshot.preferences, update: store.update, retrySave: store.retrySave };
}
