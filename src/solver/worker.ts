/// <reference lib="webworker" />
/**
 * 求解器 Web Worker：避免卡住畫面。
 */
import type { ActionId } from '../sim/actions';
import type { Settings } from '../sim/sim';
import { solve, SolveProgress, SolveResult } from './solver';

export interface SolveRequest {
  id: number;
  settings: Settings;
  /** 總計算時間上限；時間內無法證明時回傳目前最好的巨集（optimal = false） */
  timeLimitMs: number;
  /** 起始巨集（延長計算時沿用上次的結果） */
  seed?: ActionId[];
}

export type SolveMessage =
  | { id: number; type: 'progress'; progress: SolveProgress }
  | { id: number; type: 'done'; result: SolveResult }
  | { id: number; type: 'error'; message: string };

self.onmessage = (ev: MessageEvent<SolveRequest>) => {
  const { id, settings, timeLimitMs, seed } = ev.data;
  try {
    const result = solve(settings, {
      timeLimitMs,
      seeds: seed?.length ? [seed] : undefined,
      onProgress: (progress) => (self as unknown as Worker).postMessage({ id, type: 'progress', progress } satisfies SolveMessage),
    });
    (self as unknown as Worker).postMessage({ id, type: 'done', result } satisfies SolveMessage);
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, type: 'error', message: String(e) } satisfies SolveMessage);
  }
};
