// src/app/review/page.tsx
import { db } from "@/lib/db";
import { ReviewSession } from "@/components/review/review-session";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Flame } from "lucide-react";
import { requireAuth } from "@/lib/auth/require-auth";

export const dynamic = "force-dynamic";

export default async function ReviewPage() {
  const session = await requireAuth();

  const dueCards = await db.flashcard.findMany({
    where: {
      userId: session.userId,
      due: { lte: new Date() },
    },
    orderBy: { due: "asc" },
    include: {
      vocabItem: {
        include: {
          lesson: {
            select: { id: true, title: true },
          },
        },
      },
    },
  });

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 sm:p-8 relative overflow-hidden">
      {/* Background Ambient Glow */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-5xl h-80 pointer-events-none -z-10 overflow-hidden">
        <div className="absolute top-[-20%] left-[30%] w-[450px] h-[250px] bg-amber-500/10 rounded-full blur-[140px]" />
      </div>

      <div className="max-w-4xl mx-auto space-y-8 animate-fade-in">
        <div className="flex items-center justify-between glass-card px-4 py-3 shadow-md border-zinc-800/80">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-emerald-400" />
            <span>Quay lại trang chủ</span>
          </Link>
          <div className="flex items-center gap-2 text-xs font-semibold px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            <span>Thuật toán lặp lại ngắt quãng FSRS</span>
          </div>
        </div>

        {dueCards.length === 0 ? (
          <div className="max-w-lg mx-auto glass-card border border-zinc-800/80 rounded-3xl p-8 text-center space-y-5 shadow-2xl animate-scale-in">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h2 className="text-xl font-bold text-white">Đã hoàn thành toàn bộ Flashcards!</h2>
              <p className="text-xs sm:text-sm text-zinc-400 max-w-sm mx-auto leading-relaxed">
                Tất cả các từ vựng đã được ôn tập đúng hạn. Hãy quay lại sau khi tới thời điểm ôn tập tiếp theo nghen!
              </p>
            </div>
            <div className="pt-2">
              <Link
                href="/"
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-emerald-600/20 active:scale-95 transition-all"
              >
                <span>Về danh sách bài học</span>
              </Link>
            </div>
          </div>
        ) : (
          <ReviewSession initialCards={dueCards} />
        )}
      </div>
    </div>
  );
}
