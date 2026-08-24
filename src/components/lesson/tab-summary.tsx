import { BookText, Sparkles } from "lucide-react";

interface TabSummaryProps {
  summary: string;
  description: string | null;
}

export function TabSummary({ summary, description }: TabSummaryProps) {
  if (!summary) {
    return (
      <div className="p-8 text-center text-zinc-500 rounded-xl bg-zinc-900/50 border border-zinc-800">
        Chưa có tóm tắt cho bài học này.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Summary card */}
      <div className="p-6 glass-card space-y-4 shadow-xl border-zinc-800/80">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <Sparkles className="w-5 h-5" />
          </div>
          <h3 className="font-bold text-sm uppercase tracking-wider text-emerald-300">
            Tóm tắt AI (AI Summary)
          </h3>
        </div>
        <p className="text-zinc-200 leading-relaxed text-base font-normal">{summary}</p>
      </div>

      {/* Description card (the 1-sentence elllo description) */}
      {description && (
        <div className="p-6 glass-card space-y-3 border-zinc-800/60 shadow-lg">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-500/10 border border-sky-500/20 text-sky-400">
              <BookText className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-sm uppercase tracking-wider text-sky-300">
              Giới thiệu bài học (About Lesson)
            </h3>
          </div>
          <p className="text-zinc-300 text-sm leading-relaxed">{description}</p>
        </div>
      )}
    </div>
  );
}
