/**
 * 主執行緒端：Worker 池、相同工作合併與取消。
 */
import type { Settings } from '../sim/sim';
import type { SolveProgress, SolveResult } from './solver';
import type { SolveMessage, SolveRequest } from './worker';

interface Listener {
  onStart?: () => void;
  onProgress?: (p: SolveProgress) => void;
  resolve: (r: SolveResult) => void;
  reject: (e: Error) => void;
}

interface Job {
  key: string;
  req: SolveRequest;
  listeners: Set<Listener>;
  started: boolean;
}

interface Slot {
  w: Worker;
  job: Job | null;
}

export const POOL_SIZE = Math.max(
  1,
  Math.min(4, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2) - 1),
);

export class CancelledError extends Error {
  constructor() {
    super('cancelled');
  }
}

class SolverPool {
  private slots: Slot[] = [];
  private queue: Job[] = [];
  private jobs = new Map<string, Job>();
  private nextId = 1;

  private spawn(): Slot {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    const slot: Slot = { w, job: null };
    w.onmessage = (ev: MessageEvent<SolveMessage>) => {
      const msg = ev.data;
      const job = slot.job;
      if (!job || job.req.id !== msg.id) return;
      if (msg.type === 'progress') {
        for (const l of job.listeners) l.onProgress?.(msg.progress);
        return;
      }
      slot.job = null;
      this.jobs.delete(job.key);
      if (msg.type === 'done') for (const l of job.listeners) l.resolve(msg.result);
      else for (const l of job.listeners) l.reject(new Error(msg.message));
      this.pump();
    };
    w.onerror = (e) => {
      const index = this.slots.indexOf(slot);
      if (index < 0) return;
      const job = slot.job;
      slot.job = null;
      w.terminate();
      this.slots.splice(index, 1);
      if (job) {
        this.jobs.delete(job.key);
        for (const l of job.listeners) l.reject(new Error(e.message || '求解器發生錯誤'));
      }
      this.pump();
    };
    this.slots.push(slot);
    return slot;
  }

  private pump() {
    while (this.queue.length) {
      let slot = this.slots.find((s) => !s.job);
      if (!slot && this.slots.length < POOL_SIZE) slot = this.spawn();
      if (!slot) return;
      const job = this.queue.shift()!;
      slot.job = job;
      job.started = true;
      slot.w.postMessage(job.req);
      for (const l of job.listeners) l.onStart?.();
    }
  }

  /** 移除一個等待者；沒有人等待時取消工作 */
  private detach(job: Job, l: Listener) {
    if (!job.listeners.delete(l)) return;
    l.reject(new CancelledError());
    if (job.listeners.size) return;
    this.jobs.delete(job.key);
    const qi = this.queue.indexOf(job);
    if (qi >= 0) {
      this.queue.splice(qi, 1);
    } else {
      const slot = this.slots.find((s) => s.job === job);
      if (slot) {
        slot.job = null;
        slot.w.terminate();
        this.slots.splice(this.slots.indexOf(slot), 1);
      }
    }
    this.pump();
  }

  solve(
    settings: Settings,
    handlers: { onStart?: () => void; onProgress?: (p: SolveProgress) => void } = {},
    signal?: AbortSignal,
  ): Promise<SolveResult> {
    const key = JSON.stringify(settings);
    return new Promise<SolveResult>((resolve, reject) => {
      if (signal?.aborted) return reject(new CancelledError());
      const listener: Listener = { ...handlers, resolve, reject };
      let job = this.jobs.get(key);
      if (!job) {
        job = { key, req: { id: this.nextId++, settings }, listeners: new Set(), started: false };
        this.jobs.set(key, job);
        this.queue.push(job);
      }
      job.listeners.add(listener);
      if (job.started) listener.onStart?.();
      const j = job;
      signal?.addEventListener('abort', () => this.detach(j, listener), { once: true });
      this.pump();
    });
  }
}

export const solverPool = new SolverPool();
