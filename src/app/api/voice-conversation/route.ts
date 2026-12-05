import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/require-auth";
import { db } from "@/lib/db";
import { generateJsonWithCodexCli } from "@/lib/ai/codex-cli-client";
import { resolvePracticeAccess } from "@/lib/practice/practice-access";
import { VOICE_CONFIG } from "@/lib/voice/conversation-config";
import { VoiceRequestSchema, VoiceResponseSchema, VOICE_RESPONSE_JSON_SCHEMA, buildVoicePrompt } from "@/lib/voice/conversation";

export const runtime = "nodejs";
const inFlightUsers = new Set<string>();

export async function POST(req: NextRequest) {
  let inFlightUser: string | undefined;
  try {
    const session = await requireAuth();
    const reader = req.body?.getReader();
    if (!reader) return NextResponse.json({ error: "Thiếu nội dung yêu cầu." }, { status: 400 });
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > VOICE_CONFIG.maxRequestBytes) {
        await reader.cancel();
        return NextResponse.json({ error: "Hội thoại quá dài." }, { status: 413 });
      }
      chunks.push(value);
    }
    let body: unknown;
    try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { return NextResponse.json({ error: "Nội dung yêu cầu không hợp lệ." }, { status: 400 }); }
    const parsed = VoiceRequestSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Lượt hội thoại không hợp lệ." }, { status: 400 });
    const request = parsed.data;
    const access = await resolvePracticeAccess(request.lessonId, session.userId);
    if (!access) return NextResponse.json({ error: "Bạn không có quyền truy cập bài học này." }, { status: 403 });
    const lesson = await db.lesson.findUnique({
      where: { id: request.lessonId },
      select: {
        title: true, summary: true, grammarTheme: true, status: true,
        vocabItems: { orderBy: { orderIndex: "asc" }, select: { term: true, meaning: true, example: true } },
        grammarPoints: { orderBy: { orderIndex: "asc" }, select: { explanation: true, examples: true } },
        dialogueLines: { orderBy: { orderIndex: "asc" }, select: { speaker: true, text: true } },
      },
    });
    if (!lesson || lesson.status !== "READY") return NextResponse.json({ error: "Bài học chưa sẵn sàng." }, { status: 409 });
    if (inFlightUsers.has(session.userId)) return NextResponse.json({ error: "Codex đang xử lý lượt trước. Vui lòng chờ rồi thử lại." }, { status: 429 });
    inFlightUsers.add(session.userId);
    inFlightUser = session.userId;
    const output = await generateJsonWithCodexCli({
      prompt: buildVoicePrompt(request, lesson, access.targetLanguage),
      jsonSchema: VOICE_RESPONSE_JSON_SCHEMA,
      generation: { kind: "conversation", reasoningEffort: VOICE_CONFIG.responseProfiles[request.responseMode].reasoningEffort },
    });
    const result = VoiceResponseSchema.parse(JSON.parse(output));
    if (request.action === "finish" ? !result.summary.trim() : !result.reply.trim()) throw new Error("Empty voice response");
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message === "Unauthorized") {
      return NextResponse.json({ error: "Vui lòng đăng nhập lại." }, { status: 401 });
    }
    // CLI diagnostics contain lesson and learner text, so never expose or log them here.
    return NextResponse.json({ error: "Chưa nhận được câu trả lời từ Codex. Kiểm tra phiên đăng nhập CLI và thử lại." }, { status: 502 });
  } finally {
    if (inFlightUser) inFlightUsers.delete(inFlightUser);
  }
}
