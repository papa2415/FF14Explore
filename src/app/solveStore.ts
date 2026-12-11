/**
 * 求解狀態中心：每組配方的計算狀態、訂閱（只重繪有變動的卡片）、結果保存在瀏覽器。
 */
import { useSyncExternalStore } from 'react';
import type { Settings } from '../sim/sim';
import { CancelledError, solverPool } from '../solver/client';
import type { SolveProgress, SolveResult } from '../solver/solver';

/** 每組的搜尋時間上限（之後通常一兩秒內整理出結果）。時限內無法證明最佳時，保留目前找到最好的巨集。 */
export const SOLVE_TIME_LIMIT_MS = 30_000;
/** 「延長計算」的搜尋時間上限（以上次的巨集為起點繼續找） */
export const EXTENDED_TIME_LIMIT_MS = 300_000;

export type SolveStatus =
  | { kind: 'idle' }
  | { kind: 'queued'; timeLimitMs: number; previous?: SolveResult }
  | { kind: 'running'; timeLimitMs: number; startedAt: number; progress?: SolveProgress; previous?: SolveResult }
  /** note：延長計算失敗、保留上一份結果時的說明（不保存） */
  | { kind: 'done'; result: SolveResult; note?: string }
  | { kind: 'error'; message: string };

/** 目前可顯示、匯出與保存的結果：已完成的結果，或延長計算期間的上一份結果 */
export function usableResult(status: SolveStatus): SolveResult | null {
  if (status.kind === 'done') return status.result;
  if (status.kind === 'queued' || status.kind === 'running') return status.previous ?? null;
  return null;
}

/** 依求解器的目標比較兩個結果：能完成 > 品質（以配方上限計）> 行數少 > 等待秒數少 */
export function isBetterResult(a: SolveResult, b: SolveResult, maxQuality: number): boolean {
  const ca = a.actions.length > 0;
  const cb = b.actions.length > 0;
  if (ca !== cb) return ca;
  const qa = Math.min(a.quality, maxQuality);
  const qb = Math.min(b.quality, maxQuality);
  if (qa !== qb) return qa > qb;
  if (a.steps !== b.steps) return a.steps < b.steps;
  return a.seconds < b.seconds;
}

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
      // 未證明最佳的結果也保留，卡片上會標示並可延長計算
      if (typeof k === 'string' && Array.isArray(result?.actions)) statuses.set(k, { kind: 'done', result });
    }
  } catch {
    /* 忽略損毀的快取 */
  }
}

function writeSaved() {
  const saved: [string, SolveResult][] = [];
  for (const [k, s] of statuses) {
    const result = usableResult(s);
    if (result) saved.push([k, result]);
  }
  try {
    localStorage.setItem(RESULTS_KEY, JSON.stringify(saved.slice(-MAX_SAVED)));
  } catch {
    /* 空間不足時忽略 */
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    writeSaved();
  }, 1000);
}

/** 重新整理或離開頁面前，立刻寫入還沒保存的結果 */
function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  writeSaved();
}

if (typeof localStorage !== 'undefined') loadSaved();
if (typeof window !== 'undefined') window.addEventListener('pagehide', flushSave);

export function clearSavedResults() {
  for (const [k, s] of statuses) {
    if (s.kind === 'done' || s.kind === 'error') statuses.set(k, IDLE);
    // 延長計算中的工作也丟掉上一份結果，取消或失敗時才不會又出現
    else if ((s.kind === 'queued' || s.kind === 'running') && s.previous) statuses.set(k, { ...s, previous: undefined });
  }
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

/** 延長計算期間保留的上一份結果（以目前狀態為準，清除快取後就不再還原） */
function previousOf(key: string): SolveResult | undefined {
  const s = getStatus(key);
  return s.kind === 'queued' || s.kind === 'running' ? s.previous : undefined;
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

/** 停止計算；延長計算時還原上一份結果 */
export function cancelSolve(key: string) {
  const job = active.get(key);
  if (!job) return;
  active.delete(key);
  const previous = previousOf(key);
  job.controller.abort();
  setStatus(key, previous ? { kind: 'done', result: previous } : IDLE);
}

export function cancelAllSolves() {
  for (const key of active.keys()) cancelSolve(key);
}

/**
 * 要求計算，並共用相同配方與素質正在執行的工作。
 * extend：已有未證明最佳的結果時，以較長的時限、從該結果繼續找。
 */
export function requestSolve(
  key: string,
  settings: Settings,
  signal?: AbortSignal,
  opts: { extend?: boolean } = {},
): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  const existing = active.get(key);
  if (existing) return existing.promise;
  const current = getStatus(key);
  let previous: SolveResult | undefined;
  if (current.kind === 'done') {
    if (!opts.extend || current.result.optimal) return Promise.resolve();
    previous = current.result;
  }
  const timeLimitMs = previous ? EXTENDED_TIME_LIMIT_MS : SOLVE_TIME_LIMIT_MS;
  // 求解器會先用相同設定模擬驗證，能完成才當作初始解
  const seed = previous?.actions.length ? previous.actions : undefined;

  const controller = new AbortController();
  const cancel = () => {
    if (active.get(key)?.controller === controller) cancelSolve(key);
  };
  signal?.addEventListener('abort', cancel, { once: true });
  const promise = Promise.resolve().then(async () => {
    let lastProgress = 0;
    try {
      const fresh = await solverPool.solve(
        settings,
        { timeLimitMs, seed },
        {
          onStart: () => setStatus(key, { kind: 'running', timeLimitMs, startedAt: Date.now(), previous: previousOf(key) }),
          onProgress: (progress) => {
            const now = Date.now();
            if (now - lastProgress < 250) return;
            lastProgress = now;
            const cur = getStatus(key);
            if (cur.kind === 'running') setStatus(key, { ...cur, progress });
          },
        },
        controller.signal,
      );
      if (!controller.signal.aborted) {
        const prev = previousOf(key);
        const result = !fresh.optimal && prev && isBetterResult(prev, fresh, settings.maxQuality) ? prev : fresh;
        setStatus(key, { kind: 'done', result });
        scheduleSave();
      }
    } catch (e) {
      if (!(e instanceof CancelledError) && !controller.signal.aborted) {
        const prev = previousOf(key);
        const message = String((e as Error)?.message ?? e);
        // 延長計算失敗時保留上一份結果，並說明原因
        setStatus(key, prev ? { kind: 'done', result: prev, note: `延長計算失敗（${message}），保留上次的結果。` } : { kind: 'error', message });
      }
    } finally {
      if (active.get(key)?.controller === controller) active.delete(key);
      signal?.removeEventListener('abort', cancel);
    }
  });
  active.set(key, { controller, promise });
  setStatus(key, { kind: 'queued', timeLimitMs, previous });
  return promise;
}
