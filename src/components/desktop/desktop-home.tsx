import Link from "next/link";
import { BookMarked, BookOpen, Database, Flame, HardDrive, PlayCircle, Video } from "lucide-react";
import { AddLessonForm } from "@/components/add-lesson-form";
import { LessonListCard } from "@/components/lesson/lesson-list-card";
import { PointsWidget } from "@/components/points/points-widget";
import { db } from "@/lib/db";
import { getTodayPointsSummary } from "@/lib/points/get-today-points-summary";

interface DesktopHomeProps {
  userId: string;
}

export async function DesktopHome({ userId }: DesktopHomeProps) {
  const [lessons, dueCount, totalVocabCount, pointsSummary] = await Promise.all([
    db.lesson.findMany({
      where: { userId, classroomId: null },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        videoId: true,
        title: true,
        description: true,
        durationSec: true,
        targetLanguage: true,
        status: true,
        createdAt: true,
      },
    }),
    db.flashcard.count({ where: { userId, due: { lte: new Date() } } }),
    db.vocabItem.count({ where: { lesson: { userId, classroomId: null } } }),
    getTodayPointsSummary(userId),
  ]);
  const usesPostgres = process.env.DESKTOP_STORAGE_MODE === "postgres";
  const StorageIcon = usesPostgres ? Database : HardDrive;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 sm:p-8">
      <main className="max-w-4xl mx-auto space-y-8 animate-fade-in">
        <header className="glass-card px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-zinc-800/80">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold tracking-widest text-emerald-400">ENGLISH AI SUMMARY</p>
            <p className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
              <StorageIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Nơi lưu: {usesPostgres ? "PostgreSQL" : "Trên máy này"}</span>
            </p>
          </div>
          <PointsWidget initialData={pointsSummary} />
        </header>

        <section className="space-y-5" aria-labelledby="desktop-heading">
          <div className="space-y-3">
            <h1 id="desktop-heading" className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              Góc học của bạn
            </h1>
            <p className="max-w-2xl text-sm sm:text-base text-zinc-400 leading-relaxed">
              Học tiếng Anh và tiếng Trung qua video YouTube. Tạo bài học, luyện viết,
              hội thoại và ôn từ vựng theo nhịp riêng.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/review"
              className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 font-semibold text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-300"
            >
              <Flame className="w-4 h-4" aria-hidden="true" />
              <span>Ôn flashcard</span>
              <span className="px-2 py-0.5 text-xs font-bold bg-black/10 rounded-full">{dueCount}</span>
            </Link>
            <dl className="inline-flex flex-wrap items-center gap-5 px-4 py-2.5 rounded-xl glass-card text-xs text-zinc-400">
              <div className="flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
                <dt>Bài học</dt>
                <dd className="font-semibold text-white">{lessons.length}</dd>
              </div>
              <div className="flex items-center gap-1.5">
                <BookMarked className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <dt>Từ vựng</dt>
                <dd className="font-semibold text-white">{totalVocabCount}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section className="space-y-4" aria-labelledby="new-lesson-heading">
          <h2 id="new-lesson-heading" className="flex items-center gap-2 text-lg font-semibold text-white">
            <Video className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            Tạo bài học từ YouTube
          </h2>
          <div className="glass-card p-5 sm:p-6 border-zinc-800/80">
            <AddLessonForm />
          </div>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Chọn video có phụ đề để tạo bài học bằng AI. Video và tính năng AI cần kết nối Internet.
          </p>
        </section>

        <section className="space-y-4 border-t border-zinc-800/80 pt-6" aria-labelledby="saved-lessons-heading">
          <h2 id="saved-lessons-heading" className="flex items-center gap-2 text-lg font-semibold text-white">
            <PlayCircle className="w-5 h-5 text-sky-400" aria-hidden="true" />
            Bài học đã lưu
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 font-normal">
              {lessons.length}
            </span>
          </h2>
          {lessons.length === 0 ? (
            <div className="glass-card p-8 text-center space-y-2 border-dashed border-zinc-800">
              <BookOpen className="w-8 h-8 text-zinc-600 mx-auto" aria-hidden="true" />
              <p className="text-sm font-medium text-zinc-300">Chưa có bài học nào.</p>
              <p className="text-xs text-zinc-500">Dán link video ở trên để tạo bài học đầu tiên.</p>
            </div>
          ) : (
            <div className="grid gap-3.5">
              {lessons.map((lesson) => <LessonListCard key={lesson.id} lesson={lesson} />)}
            </div>
          )}
          <p className="text-xs text-zinc-500 leading-relaxed">
            {usesPostgres
              ? "Bài học được lưu vào PostgreSQL đã chọn."
              : "Bài học được lưu trên máy tính này."}{" "}
            Đổi nơi lưu và cấu hình AI tại App → Settings.
          </p>
        </section>
      </main>
    </div>
  );
}
