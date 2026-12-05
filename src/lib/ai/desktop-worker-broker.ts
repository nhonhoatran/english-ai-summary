import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { normalizeGenerationOptions, type ConversationGenerationOptions } from "../../../desktop/codex-generation.cjs";

export interface DesktopJsonRequest {
  prompt: string;
  jsonSchema: Record<string, unknown>;
  generation?: ConversationGenerationOptions;
}

export interface DesktopJob extends DesktopJsonRequest {
  id: string;
}

export class DesktopWorkerError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
    this.name = "DesktopWorkerError";
  }
}

interface BrokerConfig {
  idleTimeoutMs: number;
  jobTimeoutMs: number;
  pollIntervalMs: number;
  maxWorkers: number;
  maxWorkersPerUser: number;
  maxPendingJobs: number;
  maxPendingPerWorker: number;
  maxPayloadBytes: number;
}

interface PendingJob {
  job: DesktopJob;
  delivered: boolean;
  timer: ReturnType<typeof setTimeout>;
  resolve: (output: string) => void;
  reject: (error: Error) => void;
}

interface Worker {
  userId: string;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
  jobTimeoutMs: number;
  jobs: Map<string, PendingJob>;
}

function positiveEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 && value <= 2_147_000_000 ? value : fallback;
}

export function desktopBrokerConfig(): BrokerConfig {
  return {
    idleTimeoutMs: positiveEnv("DESKTOP_CODEX_IDLE_TIMEOUT_MS", 30_000),
    jobTimeoutMs: positiveEnv("DESKTOP_CODEX_JOB_TIMEOUT_MS", 120_000),
    pollIntervalMs: positiveEnv("DESKTOP_CODEX_POLL_INTERVAL_MS", process.env.ENGLISH_SUMMARY_DESKTOP === "1" ? 200 : 1000),
    maxWorkers: positiveEnv("DESKTOP_CODEX_MAX_WORKERS", 256),
    maxWorkersPerUser: positiveEnv("DESKTOP_CODEX_MAX_WORKERS_PER_USER", 4),
    maxPendingJobs: positiveEnv("DESKTOP_CODEX_MAX_PENDING_JOBS", 64),
    maxPendingPerWorker: positiveEnv("DESKTOP_CODEX_MAX_PENDING_PER_WORKER", 2),
    maxPayloadBytes: positiveEnv("DESKTOP_CODEX_MAX_PAYLOAD_BYTES", 2 * 1024 * 1024),
  };
}

/** The queue is deliberately process-local; deployments must route a worker to one process. */
export class DesktopWorkerBroker {
  private readonly workers = new Map<string, Worker>();

  constructor(private readonly config: BrokerConfig = desktopBrokerConfig()) {}

  register(userId: string, timeoutMs?: number) {
    this.pruneExpired();
    if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 10_000 || timeoutMs > 600_000)) {
      throw new DesktopWorkerError("Invalid desktop Codex timeout.", 400);
    }
    const userWorkers = [...this.workers.values()].filter((worker) => worker.userId === userId).length;
    if (this.workers.size >= this.config.maxWorkers || userWorkers >= this.config.maxWorkersPerUser) {
      throw new DesktopWorkerError("Too many desktop Codex connections. Close another app and retry.", 429);
    }
    const token = randomBytes(32).toString("hex");
    const jobTimeoutMs = (timeoutMs ?? this.config.jobTimeoutMs) + 10_000;
    const worker: Worker = {
      userId,
      expiresAt: Date.now() + this.config.idleTimeoutMs,
      timer: setTimeout(() => this.disconnect(token), this.config.idleTimeoutMs),
      jobTimeoutMs,
      jobs: new Map(),
    };
    worker.timer.unref?.();
    this.workers.set(token, worker);
    return { token, pollIntervalMs: this.config.pollIntervalMs, jobTimeoutMs };
  }

  assertOwner(token: string, userId: string): void {
    this.worker(token, userId);
  }

  poll(token: string, userId: string, busy = false): DesktopJob | null {
    const worker = this.worker(token, userId);
    this.touch(token, worker);
    if (busy) return null;
    for (const pending of worker.jobs.values()) {
      if (!pending.delivered) {
        pending.delivered = true;
        return pending.job;
      }
    }
    return null;
  }

  generate(token: string, userId: string, request: DesktopJsonRequest): Promise<string> {
    const worker = this.worker(token, userId);
    let payload: string;
    try {
      payload = JSON.stringify(request);
    } catch {
      throw new DesktopWorkerError("Invalid desktop Codex job.", 400);
    }
    if (typeof request.prompt !== "string" || !request.jsonSchema || typeof request.jsonSchema !== "object" || Array.isArray(request.jsonSchema)) {
      throw new DesktopWorkerError("Invalid desktop Codex job.", 400);
    }
    if (Buffer.byteLength(payload, "utf8") > this.config.maxPayloadBytes) {
      throw new DesktopWorkerError("Desktop Codex job is too large.", 413);
    }
    const totalPending = [...this.workers.values()].reduce((total, current) => total + current.jobs.size, 0);
    if (worker.jobs.size >= this.config.maxPendingPerWorker || totalPending >= this.config.maxPendingJobs) {
      throw new DesktopWorkerError("Desktop Codex is busy. Wait for the current request and retry.", 429);
    }
    const parsed = JSON.parse(payload) as DesktopJsonRequest;
    let generation: ConversationGenerationOptions | undefined;
    try { generation = normalizeGenerationOptions(parsed.generation); }
    catch { throw new DesktopWorkerError("Invalid conversation generation options.", 400); }
    const job = { prompt: parsed.prompt, jsonSchema: parsed.jsonSchema, ...(generation ? { generation } : {}), id: randomUUID() };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        worker.jobs.delete(job.id);
        reject(new DesktopWorkerError("Desktop Codex timed out. Check the app and retry."));
      }, worker.jobTimeoutMs);
      timer.unref?.();
      worker.jobs.set(job.id, { job, delivered: false, timer, resolve, reject });
    });
  }

  complete(token: string, userId: string, jobId: string, result: { output?: string; error?: true }): void {
    const worker = this.worker(token, userId);
    const pending = worker.jobs.get(jobId);
    if (!pending?.delivered) throw new DesktopWorkerError("Desktop Codex job is unavailable.");
    if (result.error !== true) {
      if (typeof result.output !== "string" || !result.output.trim()) {
        throw new DesktopWorkerError("Desktop Codex output is required.", 400);
      }
      if (Buffer.byteLength(result.output, "utf8") > this.config.maxPayloadBytes) {
        throw new DesktopWorkerError("Desktop Codex output is too large.", 413);
      }
      try { JSON.parse(result.output); }
      catch { throw new DesktopWorkerError("Desktop Codex output must be JSON.", 400); }
    }
    clearTimeout(pending.timer);
    worker.jobs.delete(jobId);
    this.touch(token, worker);
    if (result.error) pending.reject(new DesktopWorkerError("Desktop Codex could not complete the request. Check the app settings and retry."));
    else pending.resolve(result.output!);
  }

  remove(token: string, userId: string): void {
    this.worker(token, userId);
    this.disconnect(token);
  }

  private worker(token: string, userId: string): Worker {
    const worker = this.workers.get(token);
    if (!worker || worker.expiresAt <= Date.now()) {
      if (worker) this.disconnect(token);
      throw new DesktopWorkerError("Desktop Codex is disconnected. Reopen the app and retry.");
    }
    if (worker.userId !== userId) throw new DesktopWorkerError("Desktop Codex connection does not belong to this user.", 403);
    return worker;
  }

  private touch(token: string, worker: Worker): void {
    clearTimeout(worker.timer);
    worker.expiresAt = Date.now() + this.config.idleTimeoutMs;
    worker.timer = setTimeout(() => this.disconnect(token), this.config.idleTimeoutMs);
    worker.timer.unref?.();
  }

  private pruneExpired(): void {
    for (const [token, worker] of this.workers) {
      if (worker.expiresAt <= Date.now()) this.disconnect(token);
    }
  }

  private disconnect(token: string): void {
    const worker = this.workers.get(token);
    if (!worker) return;
    this.workers.delete(token);
    clearTimeout(worker.timer);
    for (const pending of worker.jobs.values()) {
      clearTimeout(pending.timer);
      pending.reject(new DesktopWorkerError("Desktop Codex disconnected before completing the request."));
    }
    worker.jobs.clear();
  }
}

const brokerGlobal = globalThis as typeof globalThis & { englishSummaryDesktopBroker?: DesktopWorkerBroker };
export const desktopWorkerBroker = brokerGlobal.englishSummaryDesktopBroker ??= new DesktopWorkerBroker();
