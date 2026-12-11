/**
 * 求解結果的比較與「目前可用結果」判斷。
 */
import { describe, expect, it } from 'vitest';
import { isBetterResult, usableResult } from '../src/app/solveStore';
import type { ActionId } from '../src/sim/actions';
import type { SolveResult } from '../src/solver/solver';

const result = (steps: number, quality: number, seconds = steps * 3, optimal = false): SolveResult => ({
  actions: Array<ActionId>(steps).fill(0),
  final: { cp: 0, dur: 0, prog: 0, qual: quality, eff: 0, x: 0 },
  quality,
  steps,
  seconds,
  optimal,
  nodes: 0,
  elapsedMs: 0,
  upperBound: 0,
});

describe('isBetterResult', () => {
  it('能完成的巨集勝過找不到巨集，即使品質為 0', () => {
    expect(isBetterResult(result(5, 0), result(0, 0), 100)).toBe(true);
    expect(isBetterResult(result(0, 0), result(5, 0), 100)).toBe(false);
  });

  it('品質以配方上限計，再比行數與秒數', () => {
    expect(isBetterResult(result(10, 120), result(20, 150), 100)).toBe(true);
    expect(isBetterResult(result(20, 99), result(10, 98), 100)).toBe(true);
    expect(isBetterResult(result(10, 100, 28), result(10, 100, 30), 100)).toBe(true);
    expect(isBetterResult(result(10, 100, 30), result(10, 100, 30), 100)).toBe(false);
  });
});

describe('usableResult', () => {
  it('完成時用結果，延長計算期間用上一份結果', () => {
    const prev = result(10, 50);
    expect(usableResult({ kind: 'done', result: prev })).toBe(prev);
    expect(usableResult({ kind: 'running', timeLimitMs: 1, startedAt: 0, previous: prev })).toBe(prev);
    expect(usableResult({ kind: 'queued', timeLimitMs: 1, previous: prev })).toBe(prev);
    expect(usableResult({ kind: 'running', timeLimitMs: 1, startedAt: 0 })).toBeNull();
    expect(usableResult({ kind: 'idle' })).toBeNull();
    expect(usableResult({ kind: 'error', message: 'x' })).toBeNull();
  });
});
