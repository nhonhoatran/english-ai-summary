// path/to/src/components/lesson/tab-quiz.tsx
"use client";

import { useState } from "react";
import { CheckCircle2, XCircle, RotateCcw, Eye, Check, HelpCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

interface QuizQuestionData {
  id: string;
  orderIndex: number;
  prompt: string;
  options: string[];
  correctIndex: number;
}

interface TabQuizProps {
  questions: QuizQuestionData[];
}

export function TabQuiz({ questions }: TabQuizProps) {
  const [userSelections, setUserSelections] = useState<Record<string, number>>({});
  const [isChecked, setIsChecked] = useState(false);
  const [isRevealed, setIsRevealed] = useState(false);

  const totalQuestions = questions.length;
  const answeredCount = Object.keys(userSelections).length;

  const correctCount = questions.reduce((acc, q) => {
    return userSelections[q.id] === q.correctIndex ? acc + 1 : acc;
  }, 0);

  const handleSelect = (questionId: string, optionIndex: number) => {
    if (isChecked || isRevealed) return;
    setUserSelections((prev) => ({
      ...prev,
      [questionId]: optionIndex,
    }));
  };

  const handleCheck = () => {
    setIsChecked(true);
    fetch("/api/points/award", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        source: "quiz_complete",
        meta: { score: correctCount },
      }),
    }).catch((err) => console.error("Failed to award quiz points:", err));
  };

  const handleReset = () => {
    setUserSelections({});
    setIsChecked(false);
    setIsRevealed(false);
  };

  const handleShowAnswers = () => {
    setIsRevealed(true);
  };

  if (totalQuestions === 0) {
    return (
      <div className="p-8 text-center text-zinc-500 rounded-xl bg-zinc-900/50 border border-zinc-800">
        Chưa có câu hỏi trắc nghiệm cho bài học này.
      </div>
    );
  }

  const optionLabels = ["A", "B", "C", "D"];

  return (
    <div className="space-y-6">
      {/* Quiz Controls & Score Bar */}
      <div className="p-5 glass-card shadow-xl flex flex-wrap items-center justify-between gap-4 border-zinc-800/80">
        <div>
          <h3 className="font-extrabold text-base text-white flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-amber-400" />
            <span>Trắc nghiệm kiểm tra (Interactive Quiz)</span>
          </h3>
          <p className="text-xs text-zinc-400 font-medium mt-0.5">
            {isChecked
              ? `Điểm đạt được: ${correctCount} / ${totalQuestions} câu đúng (${Math.round(
                  (correctCount / totalQuestions) * 100
                )}%)`
              : `Đã trả lời ${answeredCount} / ${totalQuestions} câu`}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!isChecked && !isRevealed && (
            <Button
              onClick={handleCheck}
              disabled={answeredCount === 0}
              size="sm"
              className="bg-amber-600 hover:bg-amber-500 text-white font-semibold shadow-md shadow-amber-600/20 cursor-pointer gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Chấm điểm</span>
            </Button>
          )}

          <Button
            onClick={handleShowAnswers}
            variant="outline"
            size="sm"
            className="border-zinc-700/80 text-zinc-300 hover:bg-zinc-800 cursor-pointer gap-1.5"
          >
            <Eye className="w-4 h-4" />
            <span>Hiện đáp án</span>
          </Button>

          {(isChecked || isRevealed || answeredCount > 0) && (
            <Button
              onClick={handleReset}
              variant="outline"
              size="sm"
              className="border-zinc-700/80 text-zinc-300 hover:bg-zinc-800 cursor-pointer gap-1.5"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Làm lại</span>
            </Button>
          )}
        </div>
      </div>

      {/* Question List */}
      <div className="space-y-4">
        {questions.map((q) => {
          const selectedIdx = userSelections[q.id];
          const isCorrect = selectedIdx === q.correctIndex;

          return (
            <div
              key={q.id}
              className="p-5 glass-card glass-card-hover space-y-4 shadow-lg border-zinc-800/80"
            >
              <div className="flex items-start justify-between gap-3">
                <h4 className="text-base font-semibold text-zinc-100 flex items-start gap-2.5">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-extrabold shrink-0 shadow-inner">
                    {q.orderIndex}
                  </span>
                  <span className="leading-snug pt-0.5">{q.prompt}</span>
                </h4>

                {isChecked && (
                  <div className="shrink-0">
                    {isCorrect ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-3 py-1 rounded-full shadow-inner">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Đúng
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-400 bg-rose-500/15 border border-rose-500/30 px-3 py-1 rounded-full shadow-inner">
                        <XCircle className="w-3.5 h-3.5" /> Chưa đúng
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Options */}
              <div className="grid gap-2.5 pl-2">
                {q.options.map((opt, idx) => {
                  const label = optionLabels[idx] ?? `${idx + 1}`;
                  const isThisSelected = selectedIdx === idx;
                  const isThisCorrectOption = idx === q.correctIndex;

                  let optionStyle =
                    "border-zinc-800/80 bg-zinc-950/60 text-zinc-300 hover:bg-zinc-850 hover:border-zinc-700";

                  if (isChecked) {
                    if (isThisSelected && isThisCorrectOption) {
                      optionStyle =
                        "border-emerald-500/60 bg-emerald-950/40 text-emerald-200 font-semibold shadow-inner";
                    } else if (isThisSelected && !isThisCorrectOption) {
                      optionStyle =
                        "border-rose-500/60 bg-rose-950/40 text-rose-300 line-through opacity-80";
                    } else if (isRevealed && isThisCorrectOption) {
                      optionStyle =
                        "border-emerald-500/50 bg-emerald-950/30 text-emerald-300 font-semibold";
                    }
                  } else if (isRevealed) {
                    if (isThisCorrectOption) {
                      optionStyle =
                        "border-emerald-500/60 bg-emerald-950/40 text-emerald-300 font-semibold";
                    }
                  } else if (isThisSelected) {
                    optionStyle =
                      "border-amber-500/60 bg-amber-950/40 text-amber-100 font-semibold shadow-md shadow-amber-500/10";
                  }

                  return (
                    <label
                      key={idx}
                      onClick={() => handleSelect(q.id, idx)}
                      className={`p-3.5 rounded-xl border flex items-center gap-3 transition-all cursor-pointer select-none text-sm ${optionStyle}`}
                    >
                      <input
                        type="radio"
                        name={`question-${q.id}`}
                        checked={isThisSelected}
                        onChange={() => handleSelect(q.id, idx)}
                        disabled={isChecked || isRevealed}
                        className="sr-only"
                      />
                      <span
                        className={`w-6 h-6 rounded-lg border flex items-center justify-center text-xs font-mono font-bold uppercase shrink-0 transition-colors ${
                          isThisSelected
                            ? "bg-amber-600 border-amber-500 text-white shadow-sm"
                            : "bg-zinc-900 border-zinc-750 text-zinc-400"
                        }`}
                      >
                        {label}
                      </span>
                      <span className="flex-1">{opt}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
