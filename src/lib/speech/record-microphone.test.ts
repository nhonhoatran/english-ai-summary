import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { encodePcm16, recordMicrophone } from "./record-microphone";

const limits = { available: true, locales: ["en-US"], sampleRate: 16000, maxRecordingMs: 60000, maxAudioBytes: 1920000 };

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("microphone PCM conversion", () => {
  it("resamples a known-duration 48 kHz signal to 16 kHz without changing its duration or frequency", () => {
    const source = Float32Array.from({ length: 48000 }, (_, index) => 0.5 * Math.sin(2 * Math.PI * 400 * index / 48000));
    const pcm = encodePcm16(source, 48000, 16000, limits.maxAudioBytes);
    expect(pcm.byteLength).toBe(32000);
    const view = new DataView(pcm.buffer);
    let crossings = 0;
    for (let index = 1; index < 16000; index++) {
      if (view.getInt16((index - 1) * 2, true) < 0 && view.getInt16(index * 2, true) >= 0) crossings++;
    }
    expect(crossings).toBeGreaterThanOrEqual(399);
    expect(crossings).toBeLessThanOrEqual(400);
  });

  it("writes little-endian PCM, clamps clipping/nonfinite samples, and respects the output bound", () => {
    const pcm = encodePcm16(new Float32Array([2, -2, NaN, Infinity, 0.5]), 16000, 16000, 8);
    const view = new DataView(pcm.buffer);
    expect(pcm.byteLength).toBe(8);
    expect(Array.from({ length: 4 }, (_, index) => view.getInt16(index * 2, true))).toEqual([32767, -32768, 0, 0]);
    expect(Array.from(pcm.subarray(0, 4))).toEqual([255, 127, 0, 128]);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function captureEnvironment(moduleReady: Promise<void> = Promise.resolve()) {
  const track = { stop: vi.fn(), onended: null as (() => void) | null };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream;
  const mediaReady = deferred<MediaStream>();
  const contexts: FakeContext[] = [];
  const processors: FakeProcessor[] = [];
  const source = { connect: vi.fn(), disconnect: vi.fn() };
  class FakeContext {
    sampleRate = 16000;
    state = "running";
    destination = {};
    audioWorklet = { addModule: vi.fn(() => moduleReady) };
    resume = vi.fn(() => Promise.resolve());
    close = vi.fn(() => { this.state = "closed"; return Promise.resolve(); });
    createMediaStreamSource = vi.fn(() => source);
    constructor() { contexts.push(this); }
  }
  class FakeProcessor {
    onprocessorerror: (() => void) | null = null;
    port = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage: vi.fn((data: { type: string }) => {
        if (data.type === "stop") queueMicrotask(() => this.port.onmessage?.({ data: { type: "stopped" } }));
      }),
      close: vi.fn(),
    };
    connect = vi.fn();
    disconnect = vi.fn();
    constructor() { processors.push(this); }
  }
  const getUserMedia = vi.fn(() => mediaReady.promise);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("AudioWorkletNode", FakeProcessor);
  return { track, stream, mediaReady, contexts, processors, getUserMedia };
}

describe("microphone recording cleanup", () => {
  it("releases a microphone granted after cancellation without initializing an audio context", async () => {
    const environment = captureEnvironment();
    const controller = new AbortController();
    const recording = recordMicrophone({ capabilities: limits, signal: controller.signal, onLimit: vi.fn(), onError: vi.fn() });
    controller.abort();
    await expect(recording).rejects.toMatchObject({ name: "AbortError" });
    environment.mediaReady.resolve(environment.stream);
    await Promise.resolve();
    expect(environment.track.stop).toHaveBeenCalledOnce();
    expect(environment.contexts).toHaveLength(0);
  });

  it("releases a granted microphone when cancellation precedes the await continuation", async () => {
    const environment = captureEnvironment();
    const controller = new AbortController();
    const recording = recordMicrophone({ capabilities: limits, signal: controller.signal, onLimit: vi.fn(), onError: vi.fn() });
    environment.mediaReady.resolve(environment.stream);
    queueMicrotask(() => controller.abort());
    await expect(recording).rejects.toMatchObject({ name: "AbortError" });
    expect(environment.track.stop).toHaveBeenCalledOnce();
    expect(environment.contexts).toHaveLength(0);
  });

  it("closes capture when cancelled while its worklet module is loading", async () => {
    const moduleReady = deferred<void>();
    const environment = captureEnvironment(moduleReady.promise);
    const controller = new AbortController();
    const recording = recordMicrophone({ capabilities: limits, signal: controller.signal, onLimit: vi.fn(), onError: vi.fn() });
    environment.mediaReady.resolve(environment.stream);
    await vi.waitFor(() => expect(environment.contexts).toHaveLength(1));
    controller.abort();
    expect(environment.track.stop).toHaveBeenCalled();
    expect(environment.contexts[0].close).toHaveBeenCalledOnce();
    moduleReady.resolve();
    await expect(recording).rejects.toMatchObject({ name: "AbortError" });
    expect(environment.processors).toHaveLength(0);
  });

  it("flushes captured samples once and releases microphone/audio resources on manual stop", async () => {
    const environment = captureEnvironment();
    const controller = new AbortController();
    const pending = recordMicrophone({ capabilities: limits, signal: controller.signal, onLimit: vi.fn(), onError: vi.fn() });
    environment.mediaReady.resolve(environment.stream);
    const recording = await pending;
    environment.processors[0].port.onmessage?.({ data: { type: "samples", samples: new Float32Array([0, 0.5, -0.5]) } });
    const stopped = recording.stop();
    expect(recording.stop()).toBe(stopped);
    expect((await stopped).byteLength).toBe(6);
    expect(environment.track.stop).toHaveBeenCalled();
    expect(environment.contexts[0].close).toHaveBeenCalledOnce();
    expect(environment.processors[0].disconnect).toHaveBeenCalledOnce();
  });

  it("bounds samples and reports the duration limit only once", async () => {
    vi.useFakeTimers();
    const environment = captureEnvironment();
    const onLimit = vi.fn();
    const pending = recordMicrophone({ capabilities: { ...limits, maxAudioBytes: 4, maxRecordingMs: 100 }, signal: new AbortController().signal, onLimit, onError: vi.fn() });
    environment.mediaReady.resolve(environment.stream);
    const recording = await pending;
    environment.processors[0].port.onmessage?.({ data: { type: "samples", samples: new Float32Array(100) } });
    environment.processors[0].port.onmessage?.({ data: { type: "limit" } });
    await vi.advanceTimersByTimeAsync(100);
    expect(onLimit).toHaveBeenCalledOnce();
    expect((await recording.stop()).byteLength).toBe(4);
  });
});

describe("audio worklet", () => {
  it("mixes channels to mono, stops exactly at its frame bound and never emits more audio after stop", () => {
    let Processor!: new (options: { processorOptions: { maxFrames: number } }) => {
      process(inputs: Float32Array[][]): boolean;
      port: { onmessage: (event: { data: { type: string } }) => void; postMessage: ReturnType<typeof vi.fn> };
    };
    class BaseProcessor { port = { onmessage: null, postMessage: vi.fn() }; }
    runInNewContext(readFileSync(new URL("../../../public/speech-recorder-worklet.js", import.meta.url), "utf8"), {
      AudioWorkletProcessor: BaseProcessor,
      Float32Array,
      registerProcessor: (_name: string, constructor: typeof Processor) => { Processor = constructor; },
    });
    const processor = new Processor({ processorOptions: { maxFrames: 3 } });
    expect(processor.process([[new Float32Array([1, 0.5, -1, 1]), new Float32Array([-1, 0.5, 1, 1])]])).toBe(false);
    const samples = processor.port.postMessage.mock.calls[0][0].samples;
    expect(Array.from(samples)).toEqual([0, 0.5, 0]);
    expect(processor.port.postMessage.mock.calls[1][0]).toEqual({ type: "limit" });
    expect(processor.process([[new Float32Array([1])]])).toBe(false);
    expect(processor.port.postMessage).toHaveBeenCalledTimes(2);
    processor.port.onmessage({ data: { type: "stop" } });
    expect(processor.port.postMessage.mock.lastCall?.[0]).toEqual({ type: "stopped" });
  });
});
