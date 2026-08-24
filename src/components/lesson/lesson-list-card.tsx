// path/to/src/components/lesson/lesson-list-card.tsx
import Link from "next/link";
import { IngestStatus } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Clock, AlertCircle, Loader2, Play, Languages, ArrowRight } from "lucide-react";
import { formatTimestamp } from "@/lib/format-timestamp";
import { DeleteLessonButton } from "./delete-lesson-button";

interface LessonListCardProps {
  lesson: {
    id: string;
    videoId: string;
    title: string;
    description: string | null;
    durationSec: number | null;
    targetLanguage?: string;
    status: IngestStatus;
    createdAt: Date;
  };
}

export function LessonListCard({ lesson }: LessonListCardProps) {
  const thumbnailUrl = `https://i.ytimg.com/vi/${lesson.videoId}/mqdefault.jpg`;
  const isChinese = lesson.targetLanguage === "chinese";

  return (
    <Link
      href={`/lessons/${lesson.id}`}
      className="group block p-4 glass-card glass-card-hover shadow-md relative overflow-hidden cursor-pointer"
    >
      {/* Accent left border indicator */}
      <div
        className={`absolute left-0 top-0 bottom-0 w-1 transition-colors ${
          isChinese ? "bg-amber-500" : "bg-emerald-500"
        }`}
      />

      <div className="flex flex-col sm:flex-row gap-4 items-start pl-1">
        {/* Thumbnail Container */}
        <div className="relative w-full sm:w-48 aspect-video rounded-xl overflow-hidden bg-zinc-950 shrink-0 border border-zinc-800/80 group-hover:border-emerald-500/40 transition-colors shadow-inner">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={thumbnailUrl}
            alt={lesson.title}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          />

          {/* Hover Play Overlay */}
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-[2px]">
            <div className="w-9 h-9 rounded-full bg-emerald-500/90 text-zinc-950 flex items-center justify-center shadow-lg transform scale-90 group-hover:scale-100 transition-transform">
              <Play className="w-4 h-4 fill-zinc-950 ml-0.5" />
            </div>
          </div>

          {lesson.durationSec && (
            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-sm text-zinc-200 text-[10px] font-mono font-medium border border-white/10">
              {formatTimestamp(lesson.durationSec)}
            </span>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 space-y-2.5 w-full">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${
                  isChinese
                    ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                    : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                }`}
              >
                <Languages className="w-3 h-3" />
                <span>{isChinese ? "Chinese" : "English"}</span>
              </span>

              <h3 className="font-semibold text-sm sm:text-base text-zinc-100 group-hover:text-emerald-300 transition-colors line-clamp-1">
                {lesson.title}
              </h3>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {lesson.status !== IngestStatus.READY && (
                <StatusBadge status={lesson.status} />
              )}
              <DeleteLessonButton lessonId={lesson.id} variant="icon" />
            </div>
          </div>

          {lesson.description && (
            <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed font-normal">
              {lesson.description}
            </p>
          )}

          <div className="flex items-center justify-between text-[11px] text-zinc-500 pt-2 border-t border-zinc-800/60">
            <span className="flex items-center gap-1.5 font-medium">
              <Clock className="w-3 h-3 text-zinc-400" />
              {new Date(lesson.createdAt).toLocaleDateString("vi-VN")}
            </span>
            <span className="text-emerald-400 font-semibold inline-flex items-center gap-1 group-hover:translate-x-1 transition-transform">
              Vào Học Ngay
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

function StatusBadge({ status }: { status: IngestStatus }) {
  if (status === IngestStatus.PENDING || status === IngestStatus.GENERATING) {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/40 text-amber-400 bg-amber-950/20 text-[10px] gap-1 shrink-0"
      >
        <Loader2 className="w-3 h-3 animate-spin" />
        Đang xử lý
      </Badge>
    );
  }

  if (status === IngestStatus.FAILED) {
    return (
      <Badge
        variant="outline"
        className="border-rose-500/40 text-rose-400 bg-rose-950/20 text-[10px] gap-1 shrink-0"
      >
        <AlertCircle className="w-3 h-3" />
        Lỗi tạo
      </Badge>
    );
  }

  return null;
}
