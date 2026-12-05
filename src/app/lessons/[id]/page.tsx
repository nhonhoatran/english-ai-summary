// path/to/src/app/lessons/[id]/page.tsx
import { db } from "@/lib/db";
import { notFound } from "next/navigation";
import { IngestStatus } from "@prisma/client";
import Link from "next/link";
import { ArrowLeft, AlertTriangle, Loader2, Languages } from "lucide-react";
import { LessonPlayerProvider } from "@/components/lesson/lesson-player-provider";
import { LessonTabs } from "@/components/lesson/lesson-tabs";
import { TabSummary } from "@/components/lesson/tab-summary";
import { TabScript } from "@/components/lesson/tab-script";
import { TabDialogue } from "@/components/lesson/tab-dialogue";
import { TabGrammar } from "@/components/lesson/tab-grammar";
import { TabQuiz } from "@/components/lesson/tab-quiz";
import { TabVocabulary } from "@/components/lesson/tab-vocabulary";
import { TabWritingPractice } from "@/components/lesson/tab-writing-practice";
import { requireAuth } from "@/lib/auth/require-auth";
import { DeleteLessonButton } from "@/components/lesson/delete-lesson-button";
import { CreateClassroomBtn } from "@/components/classroom/create-classroom-btn";
import { PointsWidget } from "@/components/points/points-widget";
import { LessonTimeTracker } from "@/components/points/lesson-time-tracker";
import { getOwnAttempts } from "@/lib/practice/practice-attempts";
import { getTodayPointsSummary } from "@/lib/points/get-today-points-summary";

interface LessonPageProps {
  params: Promise<{ id: string }>;
}

export default async function LessonPage({ params }: LessonPageProps) {
  const { id } = await params;
  const session = await requireAuth();

  const lesson = await db.lesson.findFirst({
    where: { id, userId: session.userId },
    include: {
      segments: { orderBy: { orderIndex: "asc" } },
      dialogueLines: { orderBy: { orderIndex: "asc" } },
      grammarPoints: { orderBy: { orderIndex: "asc" } },
      quizQuestions: { orderBy: { orderIndex: "asc" } },
      writingPrompts: { orderBy: { orderIndex: "asc" } },
      vocabItems: {
        orderBy: { orderIndex: "asc" },
        include: {
          flashcards: {
            where: { userId: session.userId },
            select: { id: true },
          },
        },
      },
    },
  });

  if (!lesson) {
    notFound();
  }

  // Solo practice still persists, so progress survives a refresh here too.
  const [ownAttempts, pointsSummary] = await Promise.all([
    getOwnAttempts(lesson.id, session.userId),
    getTodayPointsSummary(session.userId),
  ]);

  const vocabItemsForTab = lesson.vocabItems.map((item) => ({
    id: item.id,
    orderIndex: item.orderIndex,
    term: item.term,
    ipa: item.ipa,
    meaning: item.meaning,
    example: item.example,
    flashcard: item.flashcards[0] ? { id: item.flashcards[0].id } : null,
  }));

  const writingPromptsForTab = lesson.writingPrompts.map((wp) => ({
    id: wp.id,
    orderIndex: wp.orderIndex,
    viMeaning: wp.viMeaning,
  }));

  const isChinese = lesson.targetLanguage === "chinese";

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 p-4 sm:p-8 relative overflow-hidden">
      {/* Time tracker to award daily_lesson points after 30s */}
      <LessonTimeTracker lessonId={lesson.id} />

      {/* Ambient background glow */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-6xl h-80 pointer-events-none -z-10 overflow-hidden">
        <div className="absolute top-[-20%] left-[30%] w-[450px] h-[250px] bg-emerald-600/10 rounded-full blur-[120px]" />
        <div className="absolute top-[0%] right-[30%] w-[450px] h-[250px] bg-sky-600/10 rounded-full blur-[120px]" />
      </div>

      <div className="max-w-4xl mx-auto space-y-6 animate-fade-in">
        {/* Back navigation & Actions Header */}
        <div className="flex items-center justify-between glass-card px-4 py-3 shadow-md border-zinc-800/80">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-emerald-400" />
            <span>Quay lại trang chủ</span>
          </Link>
          <div className="flex items-center gap-3">
            {process.env.ENGLISH_SUMMARY_DESKTOP === "1" ? null : <CreateClassroomBtn lessonId={lesson.id} />}
            <PointsWidget initialData={pointsSummary} />
            <DeleteLessonButton
              lessonId={lesson.id}
              redirectOnSuccess={true}
              variant="button"
            />
          </div>
        </div>

        {/* Lesson Header Card */}
        <div className="p-6 glass-card space-y-3.5 border-zinc-800/80 shadow-xl">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full border ${
                isChinese
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                  : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
              }`}
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{isChinese ? "Tiếng Trung (Chinese)" : "Tiếng Anh (English)"}</span>
            </span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight leading-tight">
            {lesson.title}
          </h1>

          {lesson.description && (
            <p className="text-sm sm:text-base text-zinc-400 font-normal leading-relaxed">
              {lesson.description}
            </p>
          )}
        </div>

        {/* Status Panel if NOT READY */}
        {lesson.status !== IngestStatus.READY ? (
          <StatusPanel
            status={lesson.status}
            errorMessage={lesson.errorMessage}
          />
        ) : (
          /* Main Interactive Player & 7 Tabs */
          <LessonPlayerProvider videoId={lesson.videoId}>
            <LessonTabs
              voiceLessonId={lesson.id}
              voiceLanguage={lesson.targetLanguage}
              summaryTab={
                <TabSummary
                  summary={lesson.summary ?? ""}
                  description={lesson.description}
                />
              }
              scriptTab={<TabScript segments={lesson.segments} />}
              dialogueTab={
                <TabDialogue
                  dialogueLines={lesson.dialogueLines}
                  segments={lesson.segments}
                />
              }
              grammarTab={
                <TabGrammar
                  grammarTheme={lesson.grammarTheme}
                  grammarPoints={lesson.grammarPoints}
                />
              }
              quizTab={<TabQuiz questions={lesson.quizQuestions} />}
              vocabTab={
                <TabVocabulary
                  items={vocabItemsForTab}
                  targetLanguage={lesson.targetLanguage === "chinese" ? "chinese" : "english"}
                />
              }
              writingTab={
                <TabWritingPractice
                  prompts={writingPromptsForTab}
                  lessonId={lesson.id}
                  targetLanguage={lesson.targetLanguage === "chinese" ? "chinese" : "english"}
                  currentUserId={session.userId}
                  initialOwnAttempts={ownAttempts}
                />
              }
            />
          </LessonPlayerProvider>
        )}
      </div>
    </div>
  );
}

function StatusPanel({
  status,
  errorMessage,
}: {
  status: IngestStatus;
  errorMessage: string | null;
}) {
  if (status === IngestStatus.FAILED) {
    return (
      <div className="p-6 rounded-xl bg-rose-950/30 border border-rose-800/40 text-rose-300 space-y-3">
        <div className="flex items-center gap-2 font-semibold text-rose-400">
          <AlertTriangle className="w-5 h-5" />
          <span>Quá trình xử lý bài học bị lỗi</span>
        </div>
        <p className="text-sm text-rose-200/80">
          {errorMessage ||
            "Đã xảy ra lỗi không mong muốn khi trích xuất video này."}
        </p>
      </div>
    );
  }

  return (
    <div className="p-8 rounded-xl bg-zinc-900 border border-zinc-800 text-center space-y-4">
      <Loader2 className="w-8 h-8 text-emerald-500 animate-spin mx-auto" />
      <div className="space-y-1">
        <h3 className="font-semibold text-lg text-white">Đang khởi tạo bài học</h3>
        <p className="text-sm text-zinc-400">
          AI đang xử lý phụ đề YouTube và trích xuất tài liệu theo chuẩn ELLLO.
          Vui lòng tải lại sau ít giây.
        </p>
      </div>
    </div>
  );
}
