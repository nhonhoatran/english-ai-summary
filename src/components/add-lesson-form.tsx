// path/to/src/components/add-lesson-form.tsx
"use client";

import { useState, useTransition, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ingestLessonAction } from "@/app/actions/ingest-lesson-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Video,
  Languages,
  HelpCircle,
  BookMarked,
  Lightbulb,
  PenLine,
  MessageSquare,
  Loader2,
  AlertCircle,
} from "lucide-react";

interface AddLessonFormProps {
  classroomCode?: string;
  onLessonCreated?: () => void;
}

export function AddLessonForm({ classroomCode, onLessonCreated }: AddLessonFormProps = {}) {
  const [url, setUrl] = useState("");
  const [targetLanguage, setTargetLanguage] = useState<"english" | "chinese">("english");
  const [quizCount, setQuizCount] = useState<number>(5);
  const [vocabCount, setVocabCount] = useState<number>(10);
  const [grammarCount, setGrammarCount] = useState<number>(4);
  const [dialogueCount, setDialogueCount] = useState<number>(20);
  const [writingPromptCount, setWritingPromptCount] = useState<number>(8);
  const [showOptions, setShowOptions] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmed = url.trim();
    if (!trimmed) {
      setError("Vui lòng dán đường dẫn video YouTube.");
      return;
    }

    startTransition(async () => {
      try {
        const res = await ingestLessonAction(
          trimmed,
          {
            quizCount,
            vocabCount,
            grammarCount,
            dialogueCount,
            writingPromptCount,
            targetLanguage,
          },
          classroomCode
        );

        if (!res.success) {
          setError(res.error);
          return;
        }

        setUrl("");
        if (onLessonCreated) {
          onLessonCreated();
        } else if (classroomCode) {
          router.refresh();
        } else {
          router.push(`/lessons/${res.lessonId}`);
        }
      } catch (err: unknown) {
        setError(
          err instanceof Error ? err.message : "Đã xảy ra lỗi không mong muốn."
        );
      }
    });
  }

  return (
    <div className="w-full max-w-2xl mx-auto space-y-4">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Language Selection Bar */}
        <div className="flex items-center justify-between flex-wrap gap-2 pb-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
            <Languages className="w-3.5 h-3.5 text-emerald-400" />
            <span>Ngôn ngữ mục tiêu:</span>
          </div>

          <div className="inline-flex p-1 rounded-xl bg-zinc-950/80 border border-zinc-800/80 gap-1">
            <button
              type="button"
              onClick={() => setTargetLanguage("english")}
              disabled={isPending}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                targetLanguage === "english"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>Tiếng Anh (English)</span>
            </button>

            <button
              type="button"
              onClick={() => setTargetLanguage("chinese")}
              disabled={isPending}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                targetLanguage === "chinese"
                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/30 font-semibold shadow-sm"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              <span>Tiếng Trung (Chinese)</span>
            </button>
          </div>
        </div>

        {/* Input & Action Button */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Video className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="text"
              placeholder="Dán link video YouTube (VD: https://www.youtube.com/watch?v=...)"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={isPending}
              className="w-full bg-zinc-950/90 border-zinc-800/90 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 text-sm py-2.5 pl-10 pr-3 h-auto rounded-xl placeholder:text-zinc-500"
            />
          </div>

          <Button
            type="submit"
            disabled={isPending || !url.trim()}
            className="bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold px-6 py-2.5 h-auto rounded-xl shadow-lg shadow-emerald-600/20 transition-all hover:scale-[1.01] active:scale-95 disabled:opacity-50 shrink-0 cursor-pointer gap-2"
          >
            {isPending ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Đang xử lý AI...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-emerald-200" />
                <span>Tạo Bài Học</span>
              </>
            )}
          </Button>
        </div>

        {/* Options toggle button */}
        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={() => setShowOptions(!showOptions)}
            disabled={isPending}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-emerald-400 font-medium transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-500" />
            <span>Tùy chỉnh số lượng chi tiết</span>
            {showOptions ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Collapsible custom generation options */}
        {showOptions && (
          <div className="p-4 rounded-xl bg-zinc-950/60 border border-zinc-800/80 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-xs animate-scale-in">
            <div className="space-y-1.5">
              <label className="text-zinc-300 font-semibold flex items-center gap-1.5">
                <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
                <span>Số câu Quiz</span>
              </label>
              <select
                value={quizCount}
                onChange={(e) => setQuizCount(Number(e.target.value))}
                disabled={isPending}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-zinc-200 focus:outline-none focus:border-emerald-500 text-xs"
              >
                <option value={5}>5 câu (Mặc định)</option>
                <option value={10}>10 câu</option>
                <option value={15}>15 câu</option>
                <option value={20}>20 câu</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-zinc-300 font-semibold flex items-center gap-1.5">
                <BookMarked className="w-3.5 h-3.5 text-emerald-400" />
                <span>Số từ vựng (Vocab)</span>
              </label>
              <select
                value={vocabCount}
                onChange={(e) => setVocabCount(Number(e.target.value))}
                disabled={isPending}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-zinc-200 focus:outline-none focus:border-emerald-500 text-xs"
              >
                <option value={5}>5 từ</option>
                <option value={10}>10 từ (Mặc định)</option>
                <option value={15}>15 từ</option>
                <option value={20}>20 từ</option>
                <option value={25}>25 từ</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-zinc-300 font-semibold flex items-center gap-1.5">
                <Lightbulb className="w-3.5 h-3.5 text-sky-400" />
                <span>Điểm ngữ pháp (Grammar)</span>
              </label>
              <select
                value={grammarCount}
                onChange={(e) => setGrammarCount(Number(e.target.value))}
                disabled={isPending}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-zinc-200 focus:outline-none focus:border-emerald-500 text-xs"
              >
                <option value={4}>4 điểm (Mặc định)</option>
                <option value={6}>6 điểm</option>
                <option value={8}>8 điểm</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-zinc-300 font-semibold flex items-center gap-1.5">
                <PenLine className="w-3.5 h-3.5 text-teal-400" />
                <span>Số câu Luyện viết (Practice)</span>
              </label>
              <select
                value={writingPromptCount}
                onChange={(e) => setWritingPromptCount(Number(e.target.value))}
                disabled={isPending}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-zinc-200 focus:outline-none focus:border-emerald-500 text-xs"
              >
                <option value={5}>5 câu</option>
                <option value={8}>8 câu (Mặc định)</option>
                <option value={10}>10 câu</option>
                <option value={12}>12 câu</option>
                <option value={15}>15 câu</option>
                <option value={20}>20 câu</option>
              </select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label className="text-zinc-300 font-semibold flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />
                <span>Số lượt thoại (Dialogue)</span>
              </label>
              <select
                value={dialogueCount}
                onChange={(e) => setDialogueCount(Number(e.target.value))}
                disabled={isPending}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-3 py-2 text-zinc-200 focus:outline-none focus:border-emerald-500 text-xs"
              >
                <option value={10}>10 lượt</option>
                <option value={15}>15 lượt</option>
                <option value={20}>20 lượt (Mặc định)</option>
                <option value={25}>25 lượt</option>
                <option value={30}>30 lượt</option>
                <option value={40}>40 lượt</option>
                <option value={50}>50 lượt</option>
              </select>
            </div>
          </div>
        )}
      </form>

      {isPending && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-xs sm:text-sm flex items-center gap-3 animate-pulse">
          <div className="h-2 w-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
          <span>
            AI đang phân tích phụ đề & tạo cấu trúc bài học ELLLO. Quá trình có thể mất từ 10 - 30 giây...
          </span>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs sm:text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
