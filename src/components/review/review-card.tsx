// src/components/review/review-card.tsx
"use client";

import Link from "next/link";
import { ExternalLink, Eye, Sparkles } from "lucide-react";

export interface ReviewCardItem {
  id: string;
  vocabItem: {
    term: string;
    meaning: string;
    example: string;
    lesson: {
      id: string;
      title: string;
    };
  };
}

interface ReviewCardProps {
  card: ReviewCardItem;
  isRevealed: boolean;
  onReveal: () => void;
}

export function ReviewCard({ card, isRevealed, onReveal }: ReviewCardProps) {
  const { vocabItem } = card;

  return (
    <div className="w-full max-w-lg mx-auto glass-card border border-zinc-800/90 rounded-3xl p-6 sm:p-8 flex flex-col items-center justify-between min-h-[320px] shadow-2xl transition-all">
      {/* Front: Word */}
      <div className="w-full text-center space-y-3 my-auto">
        <span className="text-[11px] uppercase tracking-widest text-emerald-400 font-bold flex items-center justify-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5" />
          Từ vựng Flashcard
        </span>

        <h2 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
          {vocabItem.term}
        </h2>

        {/* Revealed details */}
        {isRevealed ? (
          <div className="pt-6 border-t border-zinc-800/80 space-y-4 animate-scale-in">
            <div className="space-y-1">
              <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                Định nghĩa & Nghĩa
              </h3>
              <p className="text-lg text-emerald-300 font-medium">
                {vocabItem.meaning}
              </p>
            </div>

            {vocabItem.example && (
              <div className="space-y-1 bg-zinc-950/70 p-3.5 rounded-xl border border-zinc-800/80 text-left">
                <h4 className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
                  Ví dụ câu
                </h4>
                <p className="text-sm text-zinc-300 italic">
                  &ldquo;{vocabItem.example}&rdquo;
                </p>
              </div>
            )}

            <div className="pt-2 flex justify-center">
              <Link
                href={`/lessons/${vocabItem.lesson.id}`}
                target="_blank"
                className="inline-flex items-center gap-1.5 text-xs text-sky-400 hover:text-sky-300 underline-offset-4 hover:underline transition-colors"
              >
                Bài học gốc: {vocabItem.lesson.title}
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="pt-8">
            <button
              type="button"
              onClick={onReveal}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-95 text-sm font-semibold text-white transition-all shadow-lg shadow-emerald-600/20 cursor-pointer"
            >
              <Eye className="w-4 h-4" />
              <span>Lật thẻ xem đáp án (Phím Space)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
