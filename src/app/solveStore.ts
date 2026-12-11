/**
 * 求解狀態中心：每組配方的計算狀態、訂閱（只重繪有變動的卡片）、結果保存在瀏覽器。
 */
import { useSyncExternalStore } from 'react';
import type { Settings } from '../sim/sim';
import { CancelledError, solverPool } from '../solver/client';
import type { SolveProgress, SolveResult } from '../solver/solver';

export type SolveStatus =
  | { kind: 'idle' }
  | { kind: 'queued' }
  | { kind: 'running'; progress?: SolveProgress; startedAt: number }
  | { kind: 'done'; result: SolveResult }
  | { kind: 'error'; message: string };

const IDLE: SolveStatus = { kind: 'idle' };
const statuses = new Map<string, SolveStatus>();
const active = new Map<string, { controller: AbortController; promise: Promise<void> }>();
const keyListeners = new Map<string, Set<() => void>>();
const anyListeners = new Set<() => void>();
let version = 0;

// ---- 保存結果（localStorage） ------------------------------------------------
const RESULTS_KEY = 'ff14-cosmic-macro:results:v3';
const OLD_RESULTS_KEYS = ['ff14-cosmic-macro:results:v1', 'ff14-cosmic-macro:results:v2'];
const MAX_SAVED = 600;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function loadSaved() {
  try {
    const raw = localStorage.getItem(RESULTS_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as [string, SolveResult][];
    for (const [k, result] of saved) {
      if (result.optimal) statuses.set(k, { kind: 'done', result });
    }
  } catch {
    /* 忽略損毀的快取 */
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const done: [string, SolveResult][] = [];
    for (const [k, s] of statuses) if (s.kind === 'done') done.push([k, s.result]);
    try {
      localStorage.setItem(RESULTS_KEY, JSON.stringify(done.slice(-MAX_SAVED)));
    } catch {
      /* 空間不足時忽略 */
    }
  }, 1000);
}

if (typeof localStorage !== 'undefined') loadSaved();

export function clearSavedResults() {
  for (const [k, s] of statuses) if (s.kind === 'done' || s.kind === 'error') statuses.set(k, IDLE);
  try {
    localStorage.removeItem(RESULTS_KEY);
    for (const key of OLD_RESULTS_KEYS) localStorage.removeItem(key);
  } catch {
    /* 忽略 */
  }
  version++;
  for (const set of keyListeners.values()) for (const l of set) l();
  for (const l of anyListeners) l();
}

// ---- 狀態與訂閱 ----------------------------------------------------------------

export function solveKey(settings: Settings): string {
  return JSON.stringify(settings);
}

export function getStatus(key: string): SolveStatus {
  return statuses.get(key) ?? IDLE;
}

function setStatus(key: string, s: SolveStatus) {
  statuses.set(key, s);
  version++;
  keyListeners.get(key)?.forEach((l) => l());
  anyListeners.forEach((l) => l());
}

function subscribeKey(key: string, l: () => void) {
  let set = keyListeners.get(key);
  if (!set) keyListeners.set(key, (set = new Set()));
  set.add(l);
  return () => set!.delete(l);
}

export function useSolveStatus(key: string): SolveStatus {
  return useSyncExternalStore(
    (l) => subscribeKey(key, l),
    () => getStatus(key),
  );
}

/** 任何狀態變動時重繪（用於整體進度） */
export function useStoreVersion(): number {
  return useSyncExternalStore(
    (l) => {
      anyListeners.add(l);
      return () => anyListeners.delete(l);
    },
    () => version,
  );
}

export function cancelSolve(key: string) {
  const job = active.get(key);
  if (!job) return;
  active.delete(key);
  job.controller.abort();
  setStatus(key, IDLE);
}

export function cancelAllSolves() {
  for (const key of active.keys()) cancelSolve(key);
}

/**
 * 要求完整計算，並共用相同配方與素質正在執行的工作。
 */
export function requestSolve(
  key: string,
  settings: Settings,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted || getStatus(key).kind === 'done') return Promise.resolve();
  const existing = active.get(key);
  if (existing) return existing.promise;

  const controller = new AbortController();
  const cancel = () => {
    if (active.get(key)?.controller === controller) cancelSolve(key);
  };
  signal?.addEventListener('abort', cancel, { once: true });
  const promise = Promise.resolve().then(async () => {
    let lastProgress = 0;
    try {
      const result = await solverPool.solve(
        settings,
        {
          onStart: () => setStatus(key, { kind: 'running', startedAt: Date.now() }),
          onProgress: (progress) => {
            const now = Date.now();
            if (now - lastProgress < 250) return;
            lastProgress = now;
            const cur = getStatus(key);
            setStatus(key, { kind: 'running', progress, startedAt: cur.kind === 'running' ? cur.startedAt : now });
          },
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        setStatus(key, { kind: 'done', result });
        scheduleSave();
      }
    } catch (e) {
      if (!(e instanceof CancelledError) && !controller.signal.aborted) {
        setStatus(key, { kind: 'error', message: String((e as Error)?.message ?? e) });
      }
    } finally {
      if (active.get(key)?.controller === controller) active.delete(key);
      signal?.removeEventListener('abort', cancel);
    }
  });
  active.set(key, { controller, promise });
  setStatus(key, { kind: 'queued' });
  return promise;
}
