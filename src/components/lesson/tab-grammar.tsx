// path/to/src/components/lesson/tab-grammar.tsx
import { Sparkles } from "lucide-react";

interface GrammarPointData {
  id: string;
  orderIndex: number;
  explanation: string;
  examples: string[];
}

interface TabGrammarProps {
  grammarTheme: string | null;
  grammarPoints: GrammarPointData[];
}

export function TabGrammar({ grammarTheme, grammarPoints }: TabGrammarProps) {
  return (
    <div className="space-y-6">
      {grammarTheme && (
        <div className="p-5 glass-card bg-gradient-to-r from-teal-950/60 via-emerald-950/40 to-cyan-950/40 border-teal-500/30 shadow-xl space-y-1.5">
          <span className="text-xs font-bold uppercase tracking-wider text-teal-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-teal-400" />
            Trọng tâm ngữ pháp (Grammar Focus)
          </span>
          <h3 className="text-xl sm:text-2xl font-extrabold text-white">{grammarTheme}</h3>
        </div>
      )}

      {grammarPoints.length === 0 ? (
        <div className="p-8 text-center text-zinc-500 glass-card">
          Chưa có điểm ngữ pháp cho bài học này.
        </div>
      ) : (
        <div className="grid gap-4">
          {grammarPoints.map((point) => (
            <div
              key={point.id}
              className="p-5 glass-card glass-card-hover space-y-4 shadow-lg"
            >
              <h4 className="text-base font-semibold text-zinc-100 flex items-start gap-3">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-xl bg-teal-500/15 text-teal-300 text-xs font-extrabold border border-teal-500/30 shrink-0 shadow-inner">
                  {point.orderIndex}
                </span>
                <span className="leading-snug pt-0.5">{point.explanation}</span>
              </h4>

              {point.examples.length > 0 && (
                <ul className="space-y-2 pl-2 text-sm text-zinc-300">
                  {point.examples.map((example, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-3 bg-zinc-950/70 p-3 rounded-xl border border-zinc-800/80 font-mono text-xs text-zinc-200"
                    >
                      <span className="text-teal-400 font-bold select-none">•</span>
                      <span className="leading-relaxed font-sans">{example}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
