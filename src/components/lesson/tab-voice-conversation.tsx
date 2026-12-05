"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Send, Volume2, Square, MessageCircle, Lightbulb, Loader2 } from "lucide-react";
import { VOICE_CONFIG, type VoiceLanguage, type VoiceMessage, type VoiceResponse, type VoiceResponseMode } from "@/lib/voice/conversation-config";
import { readVoiceResponse } from "@/lib/voice/read-voice-response";
import { useVoiceAudio } from "@/lib/speech/use-voice-audio";
import { useConversationPreferences } from "@/lib/speech/use-conversation-preferences";
import { usePlayer } from "./lesson-player-provider";

const buttonClass = "inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-700 px-4 py-2 text-sm font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed";
const inputClass = "rounded-lg border border-zinc-700 bg-zinc-950 p-2 text-sm text-zinc-100";

export function TabVoiceConversation({ lessonId, language, active }: { lessonId: string; language: VoiceLanguage; active: boolean }) {
  const [messages, setMessages] = useState<VoiceMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [level, setLevel] = useState<string>(VOICE_CONFIG.defaultLevel);
  const [turns, setTurns] = useState<number>(VOICE_CONFIG.defaultTurns);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState("");
  const [hint, setHint] = useState("");
  const [showHint, setShowHint] = useState(false);
  const [retryAction, setRetryAction] = useState<"start" | "reply" | "finish" | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const activeRef = useRef(active);
  const bottomRef = useRef<HTMLDivElement>(null);
  const { pause } = usePlayer();
  const locale = VOICE_CONFIG.recognitionLocales[language];
  const preferences = useConversationPreferences(locale);
  const audio = useVoiceAudio(active, locale, preferences.rate, preferences.voiceURI);
  const audioRef = useRef(audio);
  useEffect(() => { activeRef.current = active; audioRef.current = audio; });
  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => { if (active) bottomRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [messages, summary, active]);

  const completedTurns = messages.filter((message) => message.role === "user").length;
  const hasStarted = messages.length > 0;
  const canReply = hasStarted && !summary && completedTurns < turns;
  const microphoneBusy = audio.initializing || audio.listening || audio.transcribing;
  const locked = busy || microphoneBusy || audio.speaking;
  const generationLocked = locked || preferences.loading;

  async function requestTurn(action: "start" | "reply" | "finish") {
    if (!active || preferences.loading || requestRef.current || microphoneBusy || audio.speaking) return;
    const text = draft.trim();
    if (action === "reply" && !text) return;
    const history = action === "start" ? [] : action === "reply" ? [...messages, { role: "user" as const, text }] : messages;
    const controller = new AbortController();
    requestRef.current = controller;
    setBusy(true);
    setError("");
    setRetryAction(null);
    pause();
    try {
      const response = await fetch("/api/voice-conversation", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ lessonId, action, level, turns, responseMode: preferences.responseMode, messages: history.map(({ role, text }) => ({ role, text })) }),
      });
      const result: VoiceResponse = await readVoiceResponse(response);
      if (controller.signal.aborted) return;
      if (action === "finish") { setSummary(result.summary); return; }
      const updated = history.map((message, index) => index === history.length - 1 && message.role === "user"
        ? { ...message, feedback: result.feedback, correction: result.correction } : message);
      setMessages([...updated, { role: "assistant", text: result.reply }]);
      setDraft("");
      setHint(result.hint);
      setShowHint(false);
      if (activeRef.current && !document.hidden) audioRef.current.speak(result.reply);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setError(cause instanceof Error ? cause.message : "Không kết nối được. Vui lòng thử lại.");
      setRetryAction(action);
    } finally {
      if (requestRef.current === controller) { requestRef.current = null; setBusy(false); }
    }
  }

  function reset() {
    requestRef.current?.abort(); requestRef.current = null;
    audio.stopAll(); setBusy(false); setMessages([]); setDraft(""); setSummary(""); setError(""); setHint(""); setRetryAction(null);
  }

  return (
    <section className="glass-card space-y-5 p-4 sm:p-6 border-zinc-800" aria-label="Luyện hội thoại giọng nói">
      <div className="space-y-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><MessageCircle className="size-5 text-violet-300" />Luyện nói cùng AI</h2>
        <p className="text-sm text-zinc-400">Trò chuyện theo nội dung bài học. AI nói trước, bạn nghe rồi trả lời. Codex góp ý nội dung và ngữ pháp, không chấm phát âm.</p>
        <p className="text-xs text-zinc-500">{audio.desktop
          ? "Windows nhận dạng giọng nói ngay trên máy. Âm thanh không được lưu hoặc gửi tới AI; chỉ câu trả lời dạng chữ được gửi khi bạn bấm Gửi. Tải lại trang sẽ mất phiên hiện tại."
          : "Trình duyệt xử lý giọng nói và có thể gửi âm thanh tới dịch vụ nhận dạng của trình duyệt. Ứng dụng không lưu âm thanh. Tải lại trang sẽ mất phiên hiện tại."}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs text-zinc-400">Độ khó
          <select value={level} onChange={(event) => setLevel(event.target.value)} disabled={hasStarted || busy} className={inputClass}>
            {VOICE_CONFIG.levels.map((value) => <option key={value} value={value}>{({ beginner: "Cơ bản", intermediate: "Trung cấp", advanced: "Nâng cao" })[value]}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-zinc-400">Độ dài phiên
          <select value={turns} onChange={(event) => setTurns(Number(event.target.value))} disabled={hasStarted || busy} className={inputClass}>
            {VOICE_CONFIG.turnOptions.map((value) => <option key={value} value={value}>{value} lượt trả lời</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-zinc-400">Phản hồi AI
          <select value={preferences.responseMode} onChange={(event) => preferences.update({ responseMode: event.target.value as VoiceResponseMode })} disabled={busy} className={inputClass}>
            {VOICE_CONFIG.responseModes.map((value) => <option key={value} value={value}>{VOICE_CONFIG.responseProfiles[value].label}</option>)}
          </select>
        </label>
      </div>
      <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/40 p-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid min-w-0 gap-1 text-xs text-zinc-400">Giọng đọc
            <select value={audio.voices.some((voice) => voice.voiceURI === preferences.voiceURI) ? preferences.voiceURI : ""} onChange={(event) => preferences.update({ voiceURI: event.target.value })} disabled={!audio.voices.length} className={`${inputClass} max-w-full sm:max-w-[24rem]`}>
              <option value="">Tự động{audio.selectedVoice ? ` — ${audio.selectedVoice.name}` : ""}</option>
              {audio.voices.map((voice) => <option key={`${voice.voiceURI}:${voice.lang}`} value={voice.voiceURI}>{voice.name} ({voice.lang})</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-zinc-400">Tốc độ đọc
            <select value={preferences.rate} onChange={(event) => preferences.update({ rate: Number(event.target.value) })} className={inputClass}>
              {VOICE_CONFIG.speechRates.map((value) => <option key={value} value={value}>{value}×</option>)}
            </select>
          </label>
          <button type="button" className={buttonClass} disabled={!active || microphoneBusy || !audio.playbackSupported} onClick={() => { pause(); audio.speak(VOICE_CONFIG.speechPreviewTexts[language]); }}><Volume2 className="size-4" />Nghe thử giọng</button>
        </div>
        <p className="text-xs text-zinc-500">Đổi giọng hoặc tốc độ khi đang nghe sẽ đọc lại câu hiện tại. Mức AI áp dụng cho lượt gửi kế tiếp; Nhanh ưu tiên câu ngắn, Kỹ hơn dành thêm thời gian phân tích.</p>
        {audio.checkingPlayback && <p role="status" className="text-xs text-zinc-400">Đang tải giọng đọc…</p>}
        {audio.playbackMessage && <p className="text-sm text-amber-200">{audio.playbackMessage}</p>}
        {preferences.loading && <p role="status" className="text-xs text-zinc-400">Đang tải tùy chọn hội thoại…</p>}
        {preferences.saving && <p role="status" className="text-xs text-zinc-400">Đang lưu lựa chọn…</p>}
        {preferences.saved && !preferences.saving && <p className="text-xs text-emerald-300">Đã lưu lựa chọn trên máy.</p>}
        {preferences.error && <p role="alert" className="text-sm text-amber-200">{preferences.error}</p>}
        {preferences.saveFailed && <button type="button" className="text-xs text-violet-300 underline disabled:opacity-40" disabled={preferences.saving} onClick={preferences.retrySave}>Thử lưu lựa chọn</button>}
      </div>
      {audio.checkingSupport && <p role="status" className="text-sm text-zinc-400">Đang kiểm tra bộ nhận dạng giọng nói Windows…</p>}
      {!audio.supported && !audio.checkingSupport && <p className="rounded-xl border border-amber-900/60 bg-amber-950/20 p-3 text-sm text-amber-200">{audio.supportMessage}</p>}
      {!hasStarted && <button type="button" className={`${buttonClass} bg-violet-700 border-violet-600`} disabled={generationLocked} onClick={() => void requestTurn("start")}>Bắt đầu hội thoại</button>}
      {hasStarted && <div className="text-xs text-zinc-400">Đã trả lời {completedTurns}/{turns} lượt</div>}
      <div className="max-h-[28rem] space-y-4 overflow-y-auto" role="log" aria-label="Nội dung hội thoại" aria-live="polite">
        {messages.map((message, index) => <div key={index} className={`rounded-2xl border p-4 ${message.role === "assistant" ? "mr-4 border-violet-900/50 bg-violet-950/20" : "ml-4 border-zinc-700 bg-zinc-900"}`}>
          <p className="mb-1 text-xs font-semibold text-zinc-400">{message.role === "assistant" ? "AI" : "Bạn"}</p>
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-100">{message.text}</p>
          {message.role === "assistant" && <button type="button" className="mt-2 inline-flex items-center gap-1 text-xs text-violet-300 disabled:opacity-40" disabled={locked || !audio.playbackSupported} onClick={() => { pause(); audio.speak(message.text); }}><Volume2 className="size-3.5" />Nghe lại</button>}
          {message.feedback && <p className="mt-2 text-xs text-emerald-300">{message.feedback}</p>}
          {message.correction && <p className="mt-1 text-xs text-amber-200">Cách nói gợi ý: {message.correction}</p>}
        </div>)}
        <div ref={bottomRef} />
      </div>
      {busy && <p role="status" className="flex items-center gap-2 text-sm text-violet-300"><Loader2 className="size-4 animate-spin" />Codex đang chuẩn bị câu trả lời…</p>}
      {audio.speaking && <button type="button" className={buttonClass} onClick={audio.stopSpeaking}><Square className="size-4" />Dừng đọc</button>}
      {canReply && <div className="space-y-3">
        <label className="grid gap-2 text-sm text-zinc-300">Câu trả lời của bạn — có thể sửa trước khi gửi
          <textarea value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={VOICE_CONFIG.maxMessageChars} disabled={busy || microphoneBusy} rows={3} className={`${inputClass} w-full resize-y`} placeholder="Bấm mic để nói hoặc nhập câu trả lời…" />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${buttonClass} ${audio.listening ? "border-rose-500 bg-rose-950" : ""}`} disabled={busy || audio.speaking || audio.initializing || audio.transcribing || !audio.supported} onClick={() => {
            if (audio.listening) audio.stopListening();
            else { pause(); const prefix = draft.trim(); audio.startListening((text) => setDraft([prefix, text].filter(Boolean).join(" ").slice(0, VOICE_CONFIG.maxMessageChars))); }
          }}><Mic className="size-4" />{audio.listening ? "Dừng mic để kiểm tra câu" : "Bấm để nói"}</button>
          {(audio.initializing || audio.transcribing) && <button type="button" className={buttonClass} onClick={audio.stopAll}><Square className="size-4" />Hủy nhận dạng</button>}
          <button type="button" className={`${buttonClass} bg-violet-700 border-violet-600`} disabled={generationLocked || !draft.trim()} onClick={() => void requestTurn("reply")}><Send className="size-4" />Gửi câu trả lời</button>
          {hint && <button type="button" className={buttonClass} disabled={busy} onClick={() => setShowHint((value) => !value)}><Lightbulb className="size-4" />Gợi ý trả lời</button>}
        </div>
        {audio.listening && <p role="status" className="text-sm text-rose-300">Đang nghe… Bấm dừng mic, kiểm tra chữ rồi gửi.</p>}
        {audio.initializing && <p role="status" className="flex items-center gap-2 text-sm text-violet-300"><Loader2 className="size-4 animate-spin" />Đang mở micro…</p>}
        {audio.transcribing && <p role="status" className="flex items-center gap-2 text-sm text-violet-300"><Loader2 className="size-4 animate-spin" />Windows đang chuyển giọng nói thành chữ…</p>}
        {showHint && hint && <p className="rounded-xl bg-zinc-900 p-3 text-sm text-amber-200">{hint}</p>}
      </div>}
      {(error || audio.audioError) && <p role="alert" className="rounded-xl border border-rose-900 bg-rose-950/30 p-3 text-sm text-rose-200">{error || audio.audioError}</p>}
      {retryAction && <button type="button" className={buttonClass} disabled={generationLocked} onClick={() => void requestTurn(retryAction)}>Thử lại</button>}
      {hasStarted && !summary && <button type="button" className={buttonClass} disabled={generationLocked || completedTurns === 0} onClick={() => void requestTurn("finish")}>Kết thúc và xem góp ý</button>}
      {hasStarted && completedTurns >= turns && !summary && <p className="text-sm text-emerald-300">Đã hoàn thành lượt luyện. Chọn kết thúc để xem tổng kết.</p>}
      {summary && <div className="space-y-3 rounded-xl border border-emerald-900 bg-emerald-950/20 p-4"><h3 className="font-semibold text-emerald-200">Tổng kết phiên luyện</h3><p className="whitespace-pre-wrap text-sm leading-relaxed text-emerald-50">{summary}</p></div>}
      {hasStarted && <button type="button" className="block text-xs text-zinc-400 underline disabled:opacity-40" disabled={busy || microphoneBusy} onClick={reset}>Bắt đầu phiên mới (xóa hội thoại hiện tại)</button>}
    </section>
  );
}
