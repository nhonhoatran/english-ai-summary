// path/to/src/components/lesson/tab-vocabulary.tsx
"use client";

import { useState, useTransition } from "react";
import { saveVocabToDeckAction } from "@/app/actions/save-vocab-to-deck-action";
import { Button } from "@/components/ui/button";
import { BookmarkCheck, Bookmark, Loader2 } from "lucide-react";

interface VocabItemData {
  id: string;
  orderIndex: number;
  term: string;
  ipa?: string | null;
  meaning: string;
  example: string;
  flashcard: { id: string } | null;
}

interface TabVocabularyProps {
  items: VocabItemData[];
  targetLanguage?: "english" | "chinese";
}

export function TabVocabulary({ items, targetLanguage = "english" }: TabVocabularyProps) {
  const [savedIds, setSavedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    items.forEach((item) => {
      if (item.flashcard) {
        initial.add(item.id);
      }
    });
    return initial;
  });

  const [savingId, setSavingId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSave = (vocabItemId: string) => {
    if (savedIds.has(vocabItemId) || isPending) return;

    setSavingId(vocabItemId);
    startTransition(async () => {
      try {
        const res = await saveVocabToDeckAction(vocabItemId);
        if (res.success) {
          setSavedIds((prev) => new Set(prev).add(vocabItemId));
        }
      } catch (err) {
        console.error("Failed to save flashcard:", err);
      } finally {
        setSavingId(null);
      }
    });
  };

  if (items.length === 0) {
    return (
      <div className="p-8 text-center text-zinc-500 rounded-xl bg-zinc-900/50 border border-zinc-800">
        Chưa có từ vựng cho bài học này.
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      {items.map((item) => {
        const isSaved = savedIds.has(item.id);
        const isCurrentlySaving = isPending && savingId === item.id;

        return (
          <div
            key={item.id}
            className="p-5 glass-card glass-card-hover space-y-3 flex flex-col sm:flex-row sm:items-start justify-between gap-4 shadow-lg border-zinc-800/80"
          >
            <div className="space-y-2 flex-1 min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h4 className="text-lg font-extrabold text-white tracking-wide">
                  {item.term}
                </h4>
                {item.ipa && (
                  <span
                    className="text-xs text-emerald-300 font-mono bg-emerald-950/40 px-2.5 py-1 rounded-lg border border-emerald-800/60 shadow-inner"
                    title={targetLanguage === "chinese" ? "Pinyin" : "IPA"}
                  >
                    {item.ipa}
                  </span>
                )}
              </div>
              <p className="text-sm text-zinc-300 font-medium leading-relaxed">
                {item.meaning}
              </p>
              {item.example && (
                <blockquote className="text-xs text-zinc-400 italic bg-zinc-950/70 p-3 rounded-xl border-l-2 border-emerald-500/60 border-t border-r border-b border-zinc-800/80 shadow-inner">
                  &ldquo;{item.example}&rdquo;
                </blockquote>
              )}
            </div>

            <div className="shrink-0 self-start sm:self-auto">
              <Button
                onClick={() => handleSave(item.id)}
                disabled={isSaved || isPending}
                size="sm"
                variant={isSaved ? "outline" : "default"}
                className={
                  isSaved
                    ? "border-emerald-500/40 text-emerald-400 bg-emerald-950/30 hover:bg-emerald-950/40 shadow-inner text-xs font-semibold cursor-default"
                    : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/20 text-xs font-semibold cursor-pointer"
                }
              >
                {isCurrentlySaving ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                    <span>Đang lưu...</span>
                  </>
                ) : isSaved ? (
                  <>
                    <BookmarkCheck className="w-4 h-4 mr-1.5 text-emerald-400" />
                    <span>Đã lưu Deck</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-4 h-4 mr-1.5" />
                    <span>Lưu vào Deck</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
