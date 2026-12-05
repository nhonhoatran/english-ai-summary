import type { DesktopSpeechCapabilities } from "./desktop-speech";

export interface MicrophoneRecording {
  stop(): Promise<Uint8Array>;
  cancel(): void;
}

interface RecordingOptions {
  capabilities: DesktopSpeechCapabilities;
  signal: AbortSignal;
  onLimit(): void;
  onError(): void;
}

function aborted(): DOMException {
  return new DOMException("Recording was cancelled.", "AbortError");
}

/** Convert microphone samples to bounded, mono, little-endian PCM16. */
export function encodePcm16(samples: Float32Array, inputRate: number, outputRate: number, maxBytes: number): Uint8Array {
  if (!Number.isFinite(inputRate) || !Number.isFinite(outputRate) || inputRate <= 0 || outputRate <= 0 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new Error("Invalid PCM format.");
  const length = Math.min(Math.floor(samples.length * outputRate / inputRate), Math.floor(maxBytes / 2));
  const bytes = new Uint8Array(length * 2);
  const view = new DataView(bytes.buffer);
  const ratio = inputRate / outputRate;
  for (let index = 0; index < length; index++) {
    const start = index * ratio;
    const end = Math.min((index + 1) * ratio, samples.length);
    let sum = 0;
    for (let source = Math.floor(start); source < Math.ceil(end); source++) {
      const weight = Math.max(0, Math.min(end, source + 1) - Math.max(start, source));
      sum += (Number.isFinite(samples[source]) ? samples[source] : 0) * weight;
    }
    const value = Math.max(-1, Math.min(1, sum / (end - start)));
    view.setInt16(index * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
  }
  return bytes;
}

export async function recordMicrophone({ capabilities, signal, onLimit, onError }: RecordingOptions): Promise<MicrophoneRecording> {
  if (!Number.isSafeInteger(capabilities.sampleRate) || capabilities.sampleRate < 8000 || capabilities.sampleRate > 48000 ||
      !Number.isSafeInteger(capabilities.maxRecordingMs) || capabilities.maxRecordingMs <= 0 || capabilities.maxRecordingMs > 60000 ||
      !Number.isSafeInteger(capabilities.maxAudioBytes) || capabilities.maxAudioBytes < 2 || capabilities.maxAudioBytes > 1920000) {
    throw new Error("Invalid recording limits.");
  }
  if (signal.aborted) throw aborted();

  let stream: MediaStream | null = null;
  let context: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let processor: AudioWorkletNode | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let cancelled = false;
  let limitReached = false;
  let frames = 0;
  const chunks: Float32Array[] = [];
  let finishFlush: () => void = () => {};
  const flushed = new Promise<void>((resolve) => { finishFlush = resolve; });
  let stopResult: Promise<Uint8Array> | null = null;

  const stopTracks = () => {
    const current = stream;
    stream = null;
    for (const track of current?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
  };
  const release = () => {
    clearTimeout(timer);
    clearTimeout(flushTimer);
    stopTracks();
    const currentSource = source;
    source = null;
    currentSource?.disconnect();
    const currentProcessor = processor;
    processor = null;
    if (currentProcessor) {
      currentProcessor.onprocessorerror = null;
      currentProcessor.port.onmessage = null;
      currentProcessor.port.close();
      currentProcessor.disconnect();
    }
    const currentContext = context;
    context = null;
    if (currentContext && currentContext.state !== "closed") void currentContext.close().catch(() => {});
    signal.removeEventListener("abort", cancel);
  };
  const cancel = () => {
    cancelled = true;
    stopped = true;
    chunks.length = 0;
    finishFlush();
    release();
  };
  const reachLimit = () => {
    if (limitReached || stopped || cancelled) return;
    limitReached = true;
    onLimit();
  };
  const fail = () => {
    if (stopped || cancelled) return;
    cancel();
    onError();
  };
  signal.addEventListener("abort", cancel, { once: true });

  try {
    // getUserMedia cannot be aborted; release any stream granted after cancellation.
    stream = await new Promise<MediaStream>((resolve, reject) => {
      const rejectAborted = () => reject(aborted());
      signal.addEventListener("abort", rejectAborted, { once: true });
      navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false,
      }).then((granted) => {
        signal.removeEventListener("abort", rejectAborted);
        if (signal.aborted) {
          granted.getTracks().forEach((track) => track.stop());
          reject(aborted());
        } else resolve(granted);
      }, (error: unknown) => {
        signal.removeEventListener("abort", rejectAborted);
        reject(error);
      });
    });
    if (signal.aborted) throw aborted();
    for (const track of stream.getAudioTracks()) track.onended = fail;
    context = new AudioContext({ sampleRate: capabilities.sampleRate });
    await context.audioWorklet.addModule("/speech-recorder-worklet.js");
    if (signal.aborted) throw aborted();
    const inputRate = context.sampleRate;
    const maxFrames = Math.min(
      Math.floor(inputRate * capabilities.maxRecordingMs / 1000),
      Math.floor(capabilities.maxAudioBytes / 2 * inputRate / capabilities.sampleRate),
    );
    processor = new AudioWorkletNode(context, "speech-recorder", { processorOptions: { maxFrames }, channelCount: 1 });
    processor.onprocessorerror = fail;
    processor.port.onmessage = ({ data }: MessageEvent<{ type: string; samples?: Float32Array }>) => {
      if (cancelled) return;
      if (data.type === "stopped" || data.type === "limit") {
        finishFlush();
        if (data.type === "limit") reachLimit();
      } else if (data.type === "samples" && data.samples instanceof Float32Array && frames < maxFrames) {
        const samples = data.samples.subarray(0, maxFrames - frames);
        chunks.push(samples);
        frames += samples.length;
      }
    };
    source = context.createMediaStreamSource(stream);
    source.connect(processor);
    // The worklet leaves its output silent; microphone audio is never played back.
    processor.connect(context.destination);
    await context.resume();
    if (signal.aborted) throw aborted();
    timer = setTimeout(reachLimit, capabilities.maxRecordingMs);

    return {
      stop() {
        if (stopResult) return stopResult;
        stopped = true;
        clearTimeout(timer);
        stopTracks();
        processor?.port.postMessage({ type: "stop" });
        flushTimer = setTimeout(finishFlush, 1000);
        stopResult = flushed.then(() => {
          release();
          if (cancelled) throw aborted();
          const samples = new Float32Array(frames);
          let offset = 0;
          for (const chunk of chunks) {
            samples.set(chunk, offset);
            offset += chunk.length;
          }
          chunks.length = 0;
          return encodePcm16(samples, inputRate, capabilities.sampleRate, capabilities.maxAudioBytes);
        });
        return stopResult;
      },
      cancel,
    };
  } catch (error) {
    cancel();
    throw error;
  }
}
