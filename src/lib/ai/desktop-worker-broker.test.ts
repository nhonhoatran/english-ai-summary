import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DesktopWorkerBroker, desktopBrokerConfig, type DesktopJsonRequest } from "./desktop-worker-broker";

const request = { prompt: "Lesson text", jsonSchema: { type: "object" } };
const config = {
  idleTimeoutMs: 30_000, jobTimeoutMs: 120_000, pollIntervalMs: 1000,
  maxWorkers: 4, maxWorkersPerUser: 2, maxPendingJobs: 4,
  maxPendingPerWorker: 2, maxPayloadBytes: 1000,
};

describe("desktop worker broker", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

  it("reduces only standalone polling by default and respects explicit configuration", () => {
    vi.stubEnv("DESKTOP_CODEX_POLL_INTERVAL_MS", "");
    vi.stubEnv("ENGLISH_SUMMARY_DESKTOP", "");
    expect(desktopBrokerConfig().pollIntervalMs).toBe(1000);
    vi.stubEnv("ENGLISH_SUMMARY_DESKTOP", "1");
    expect(desktopBrokerConfig().pollIntervalMs).toBe(200);
    vi.stubEnv("DESKTOP_CODEX_POLL_INTERVAL_MS", "400");
    expect(desktopBrokerConfig().pollIntervalMs).toBe(400);
  });

  it("binds workers to a user and sends jobs only to their selected worker once", async () => {
    const broker = new DesktopWorkerBroker(config);
    const a = broker.register("alice");
    const b = broker.register("bob");
    expect(a.token).toMatch(/^[a-f0-9]{64}$/);
    expect(a.token).not.toEqual(b.token);
    expect(() => broker.poll(a.token, "bob")).toThrow("does not belong");
    const result = broker.generate(a.token, "alice", request);
    expect(broker.poll(b.token, "bob")).toBeNull();
    const job = broker.poll(a.token, "alice")!;
    expect(job.prompt).toBe(request.prompt);
    expect(broker.poll(a.token, "alice")).toBeNull();
    expect(() => broker.complete(b.token, "bob", job.id, { output: "{}" })).toThrow("unavailable");
    broker.complete(a.token, "alice", job.id, { output: '{"ok":true}' });
    await expect(result).resolves.toBe('{"ok":true}');
    expect(() => broker.complete(a.token, "alice", job.id, { output: "{}" })).toThrow("unavailable");
  });

  it("rejects a disconnected worker and releases a waiting AI request", async () => {
    const broker = new DesktopWorkerBroker(config);
    const { token } = broker.register("alice");
    const result = broker.generate(token, "alice", request);
    const rejection = expect(result).rejects.toThrow("disconnected");
    await vi.advanceTimersByTimeAsync(config.idleTimeoutMs);
    await rejection;
    expect(() => broker.generate(token, "alice", request)).toThrow("disconnected");
  });

  it("renews a busy worker without claiming its next queued job", async () => {
    const broker = new DesktopWorkerBroker(config);
    const { token } = broker.register("alice");
    const firstResult = broker.generate(token, "alice", request);
    const firstJob = broker.poll(token, "alice")!;
    const secondResult = broker.generate(token, "alice", { ...request, prompt: "Next lesson" });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(broker.poll(token, "alice", true)).toBeNull();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(broker.poll(token, "alice", true)).toBeNull();
    broker.complete(token, "alice", firstJob.id, { output: '{"first":true}' });
    await expect(firstResult).resolves.toBe('{"first":true}');
    const secondJob = broker.poll(token, "alice")!;
    expect(secondJob.prompt).toBe("Next lesson");
    expect(secondJob.id).not.toBe(firstJob.id);
    broker.complete(token, "alice", secondJob.id, { output: '{"second":true}' });
    await expect(secondResult).resolves.toBe('{"second":true}');
  });

  it("keeps heartbeats alive while a long job runs but enforces its deadline", async () => {
    const broker = new DesktopWorkerBroker(config);
    const { token, jobTimeoutMs } = broker.register("alice", 10_000);
    const result = broker.generate(token, "alice", request);
    const rejection = expect(result).rejects.toThrow("timed out");
    const job = broker.poll(token, "alice")!;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(broker.poll(token, "alice")).toBeNull();
    await vi.advanceTimersByTimeAsync(jobTimeoutMs - 15_000);
    await rejection;
    expect(() => broker.complete(token, "alice", job.id, { output: "{}" })).toThrow("unavailable");
    const retry = broker.generate(token, "alice", request);
    const retryJob = broker.poll(token, "alice")!;
    broker.complete(token, "alice", retryJob.id, { output: "{}" });
    await retry;
  });

  it("bounds connections and queued jobs and frees capacity after cancellation", async () => {
    const broker = new DesktopWorkerBroker({ ...config, maxWorkersPerUser: 1, maxPendingPerWorker: 1 });
    const { token } = broker.register("alice");
    expect(() => broker.register("alice")).toThrow("Too many");
    const pending = broker.generate(token, "alice", request);
    const rejection = expect(pending).rejects.toThrow("disconnected");
    expect(() => broker.generate(token, "alice", request)).toThrow("busy");
    broker.remove(token, "alice");
    await rejection;
    expect(broker.register("alice").token).not.toBe(token);
  });

  it("rejects oversized UTF-8 payloads and invalid output without settling the job", async () => {
    const broker = new DesktopWorkerBroker({ ...config, maxPayloadBytes: 150 });
    const { token } = broker.register("alice");
    expect(() => broker.generate(token, "alice", { ...request, prompt: "ữ".repeat(60) })).toThrow("too large");
    const pending = broker.generate(token, "alice", request);
    expect(() => broker.complete(token, "alice", "not-delivered", { output: "{}" })).toThrow("unavailable");
    const job = broker.poll(token, "alice")!;
    expect(() => broker.complete(token, "alice", job.id, { output: "not JSON" })).toThrow("must be JSON");
    expect(() => broker.complete(token, "alice", job.id, { output: JSON.stringify("ữ".repeat(60)) })).toThrow("too large");
    broker.complete(token, "alice", job.id, { output: "{}" });
    await expect(pending).resolves.toBe("{}");
  });

  it("copies validated conversation generation options and rejects arbitrary runtime configuration", async () => {
    const broker = new DesktopWorkerBroker(config);
    const { token } = broker.register("alice");
    const generation = { kind: "conversation" as const, reasoningEffort: "medium" as const };
    const pending = broker.generate(token, "alice", { ...request, generation });
    const job = broker.poll(token, "alice")!;
    expect(job.generation).toEqual(generation);
    expect(job.generation).not.toBe(generation);
    broker.complete(token, "alice", job.id, { output: "{}" });
    await expect(pending).resolves.toBe("{}");
    for (const invalid of [null, { kind: "writing", reasoningEffort: "low" }, { kind: "conversation", reasoningEffort: "ultra" }, { ...generation, instructionsPath: "untrusted-path" }]) {
      expect(() => broker.generate(token, "alice", { ...request, generation: invalid } as DesktopJsonRequest)).toThrow("Invalid conversation");
      expect(broker.poll(token, "alice")).toBeNull();
    }
  });
});
