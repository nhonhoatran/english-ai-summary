const path = require("node:path");
const { spawn } = require("node:child_process");

// PCM format and resource limits are shared with the renderer through capabilities.
const SPEECH_LIMITS = Object.freeze({
  sampleRate: 16000,
  maxRecordingMs: 60000,
  maxAudioBytes: 1920000,
  maxTranscriptChars: 1200,
  timeoutMs: 30000,
  maxOutputBytes: 32768,
});

// The program is fixed. Audio and locale are data on stdin, never executable text.
const WINDOWS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
  Add-Type -AssemblyName System.Speech
  $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
  $installed = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers())
  if ($request.action -eq 'capabilities') {
    $locales = @($installed | ForEach-Object { $_.Culture.Name } | Sort-Object -Unique)
    [Console]::Out.Write((@{ ok = $true; locales = $locales } | ConvertTo-Json -Compress))
    exit 0
  }
  if ($request.action -ne 'transcribe') { throw 'Invalid action' }
  $recognizer = $installed | Where-Object { $_.Culture.Name -eq $request.locale } | Select-Object -First 1
  if ($null -eq $recognizer) {
    [Console]::Out.Write('{"ok":false,"code":"unsupported-language"}')
    exit 0
  }
  if ($request.sampleRate -ne ${SPEECH_LIMITS.sampleRate} -or $request.pcm -isnot [string] -or $request.pcm.Length -gt ${Math.ceil(SPEECH_LIMITS.maxAudioBytes / 3) * 4}) { throw 'Invalid audio' }
  $pcm = [Convert]::FromBase64String($request.pcm)
  if ($pcm.Length -lt 2 -or $pcm.Length -gt ${SPEECH_LIMITS.maxAudioBytes} -or $pcm.Length % 2 -ne 0) { throw 'Invalid audio' }
  $source = @'
using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Speech.Recognition;
using System.Speech.AudioFormat;

public static class DesktopSpeechRecognizer {
  public static string Transcribe(byte[] pcm, string recognizerId) {
    using (var input = new MemoryStream(pcm, false))
    using (var recognizer = new SpeechRecognitionEngine(recognizerId))
    using (var completed = new ManualResetEvent(false)) {
      var text = new StringBuilder();
      Exception failure = null;
      bool tooLong = false;
      recognizer.LoadGrammar(new DictationGrammar());
      recognizer.SpeechRecognized += (sender, args) => {
        if (args.Result == null || String.IsNullOrWhiteSpace(args.Result.Text)) return;
        if (text.Length + args.Result.Text.Length + (text.Length > 0 ? 1 : 0) > ${SPEECH_LIMITS.maxTranscriptChars}) { tooLong = true; return; }
        if (text.Length > 0) text.Append(' ');
        text.Append(args.Result.Text);
      };
      recognizer.RecognizeCompleted += (sender, args) => {
        failure = args.Error;
        completed.Set();
      };
      recognizer.SetInputToAudioStream(input, new SpeechAudioFormatInfo(${SPEECH_LIMITS.sampleRate}, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
      recognizer.RecognizeAsync(RecognizeMode.Multiple);
      if (!completed.WaitOne(${SPEECH_LIMITS.timeoutMs - 5000})) {
        recognizer.RecognizeAsyncCancel();
        throw new TimeoutException();
      }
      if (failure != null) throw failure;
      if (tooLong) throw new InvalidDataException();
      return text.ToString();
    }
  }
}
'@
  Add-Type -TypeDefinition $source -ReferencedAssemblies @([System.Speech.Recognition.SpeechRecognitionEngine].Assembly.Location, 'System.dll')
  $text = [DesktopSpeechRecognizer]::Transcribe($pcm, $recognizer.Id)
  if ([string]::IsNullOrWhiteSpace($text)) {
    [Console]::Out.Write('{"ok":false,"code":"no-speech"}')
  } else {
    [Console]::Out.Write((@{ ok = $true; text = $text } | ConvertTo-Json -Compress))
  }
} catch {
  $failure = $_.Exception.GetBaseException()
  if ($failure -is [System.TimeoutException]) {
    [Console]::Out.Write('{"ok":false,"code":"timeout"}')
  } elseif ($failure -is [System.IO.InvalidDataException]) {
    [Console]::Out.Write('{"ok":false,"code":"transcript-too-long"}')
  } else {
    [Console]::Out.Write('{"ok":false,"code":"engine-unavailable"}')
  }
}
`;

const ERROR_MESSAGES = {
  cancelled: "Đã hủy nhận dạng giọng nói.",
  timeout: "Nhận dạng giọng nói quá thời gian. Hãy nói câu ngắn hơn rồi thử lại.",
  "unsupported-language": "Windows chưa có bộ nhận dạng cho ngôn ngữ này. Cài gói Speech tương ứng trong Windows Settings rồi mở lại ứng dụng.",
  "no-speech": "Chưa nghe rõ câu trả lời. Bạn thử nói lại nhé.",
  "engine-unavailable": "Không mở được bộ nhận dạng Windows. Kiểm tra gói Speech của ngôn ngữ đang học rồi thử lại.",
  busy: "Đang chuyển giọng nói thành chữ. Vui lòng chờ hoặc hủy lượt hiện tại.",
  "invalid-audio": "Âm thanh không hợp lệ hoặc quá dài. Hãy ghi lại một câu ngắn.",
  "transcript-too-long": "Câu trả lời quá dài. Hãy nói ngắn hơn rồi thử lại.",
};

function speechError(code) {
  return Object.assign(new Error(ERROR_MESSAGES[code] || ERROR_MESSAGES["engine-unavailable"]), { code });
}

function speechEnvironment() {
  const allowed = new Set(["systemroot", "windir", "temp", "tmp", "lang", "lc_all"]);
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.has(key.toLowerCase())));
}

class SpeechRuntime {
  constructor({ spawnProcess = spawn, platform = process.platform, timeoutMs = SPEECH_LIMITS.timeoutMs } = {}) {
    this.spawnProcess = spawnProcess;
    this.platform = platform;
    this.timeoutMs = timeoutMs;
    this.active = null;
    this.jobs = new Set();
    this.capabilityPromise = null;
    this.closed = false;
  }

  async capabilities({ refresh = false } = {}) {
    const limits = { sampleRate: SPEECH_LIMITS.sampleRate, maxRecordingMs: SPEECH_LIMITS.maxRecordingMs, maxAudioBytes: SPEECH_LIMITS.maxAudioBytes };
    if (this.closed || this.platform !== "win32") return { available: false, locales: [], ...limits };
    if (!this.capabilityPromise || refresh) {
      const pending = this.run({ action: "capabilities" }).then((result) => {
        if (!Array.isArray(result.locales) || result.locales.length > 128 ||
            result.locales.some((locale) => typeof locale !== "string" || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){1,2}$/i.test(locale))) {
          throw speechError("engine-unavailable");
        }
        return [...new Set(result.locales)];
      });
      this.capabilityPromise = pending;
      pending.catch(() => { if (this.capabilityPromise === pending) this.capabilityPromise = null; });
    }
    try {
      const locales = await this.capabilityPromise;
      return { available: locales.length > 0, locales: [...locales], ...limits };
    } catch {
      return { available: false, locales: [], ...limits };
    }
  }

  async transcribe(request) {
    if (this.closed) throw speechError("cancelled");
    if (this.active) throw speechError("busy");
    const { id, locale, pcm, sampleRate = SPEECH_LIMITS.sampleRate } = request || {};
    if (typeof id !== "string" || !/^[a-z0-9_-]{1,80}$/i.test(id) ||
        typeof locale !== "string" || !/^[a-z]{2,3}(?:-[a-z0-9]{2,8}){1,2}$/i.test(locale) ||
        sampleRate !== SPEECH_LIMITS.sampleRate ||
        !(pcm instanceof ArrayBuffer || pcm instanceof Uint8Array) ||
        pcm.byteLength < 2 || pcm.byteLength > SPEECH_LIMITS.maxAudioBytes || pcm.byteLength % 2 !== 0) {
      throw speechError("invalid-audio");
    }
    // Validate bounds before copying or expanding PCM into base64.
    const bytes = Buffer.from(pcm instanceof ArrayBuffer ? new Uint8Array(pcm) : pcm);
    const job = { id, cancelled: false, childJob: null, rejectCancellation: null };
    const cancelled = new Promise((_, reject) => { job.rejectCancellation = reject; });
    this.active = job;
    try {
      const capabilities = await Promise.race([this.capabilities(), cancelled]);
      if (job.cancelled || this.closed) throw speechError("cancelled");
      if (!capabilities.available) throw speechError("engine-unavailable");
      const installedLocale = capabilities.locales.find((value) => value.toLowerCase() === locale.toLowerCase());
      if (!installedLocale) throw speechError("unsupported-language");
      const result = await Promise.race([
        this.run({ action: "transcribe", locale: installedLocale, sampleRate, pcm: bytes.toString("base64") }, job),
        cancelled,
      ]);
      if (job.cancelled || this.closed) throw speechError("cancelled");
      if (typeof result.text === "string" && result.text.length > SPEECH_LIMITS.maxTranscriptChars) throw speechError("transcript-too-long");
      if (typeof result.text !== "string" || !result.text.trim()) {
        throw speechError("engine-unavailable");
      }
      return { text: result.text.trim() };
    } finally {
      bytes.fill(0);
      if (this.active === job) this.active = null;
    }
  }

  cancel(id) {
    const job = this.active;
    if (!job || job.id !== id) return false;
    job.cancelled = true;
    job.rejectCancellation(speechError("cancelled"));
    job.childJob?.cancel();
    if (this.active === job) this.active = null;
    return true;
  }

  close() {
    this.closed = true;
    this.cancelAll();
  }

  cancelAll() {
    if (this.active) this.cancel(this.active.id);
    for (const job of [...this.jobs]) job.cancel();
    this.capabilityPromise = null;
  }

  run(request, owner) {
    if (this.closed || this.platform !== "win32") return Promise.reject(speechError("engine-unavailable"));
    return new Promise((resolve, reject) => {
      let child;
      let timer;
      let settled = false;
      let output = "";
      let outputBytes = 0;
      const childJob = { cancel: () => finish(speechError("cancelled")) };
      const finish = (error, result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.jobs.delete(childJob);
        if (owner?.childJob === childJob) owner.childJob = null;
        if (error) {
          child?.kill();
          reject(error);
        } else resolve(result);
        output = "";
      };
      this.jobs.add(childJob);
      if (owner) owner.childJob = childJob;
      try {
        child = this.spawnProcess(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), [
          "-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(WINDOWS_SCRIPT, "utf16le").toString("base64"),
        ], { windowsHide: true, shell: false, stdio: ["pipe", "pipe", "pipe"], env: speechEnvironment() });
        child.stdout.setEncoding("utf8");
        child.stdout.on("data", (chunk) => {
          if (settled) return;
          outputBytes += Buffer.byteLength(chunk, "utf8");
          if (outputBytes > SPEECH_LIMITS.maxOutputBytes) { finish(speechError("engine-unavailable")); return; }
          output += chunk;
        });
        child.stderr.on("data", () => {});
        child.stdin.on("error", () => {});
        child.once("error", () => finish(speechError("engine-unavailable")));
        child.once("close", (code) => {
          if (settled) return;
          if (code !== 0) { finish(speechError("engine-unavailable")); return; }
          try {
            const result = JSON.parse(output.replace(/^\uFEFF/, "").trim());
            if (!result || result.ok !== true) {
              finish(speechError(["unsupported-language", "no-speech", "timeout", "transcript-too-long"].includes(result?.code) ? result.code : "engine-unavailable"));
            } else finish(null, result);
          } catch { finish(speechError("engine-unavailable")); }
        });
        timer = setTimeout(() => finish(speechError("timeout")), this.timeoutMs);
        child.stdin.end(JSON.stringify(request));
      } catch { finish(speechError("engine-unavailable")); }
    });
  }
}

module.exports = { SpeechRuntime, SPEECH_LIMITS };
