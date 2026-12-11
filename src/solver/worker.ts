/// <reference lib="webworker" />
/**
 * 求解器 Web Worker：避免卡住畫面。
 */
import type { Settings } from '../sim/sim';
import { solve, SolveProgress, SolveResult } from './solver';

export interface SolveRequest {
  id: number;
  settings: Settings;
}

export type SolveMessage =
  | { id: number; type: 'progress'; progress: SolveProgress }
  | { id: number; type: 'done'; result: SolveResult }
  | { id: number; type: 'error'; message: string };

self.onmessage = (ev: MessageEvent<SolveRequest>) => {
  const { id, settings } = ev.data;
  try {
    const result = solve(settings, {
      onProgress: (progress) => (self as unknown as Worker).postMessage({ id, type: 'progress', progress } satisfies SolveMessage),
    });
    if (!result.optimal) throw new Error('搜尋尚未完成');
    (self as unknown as Worker).postMessage({ id, type: 'done', result } satisfies SolveMessage);
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, type: 'error', message: String(e) } satisfies SolveMessage);
  }
};
