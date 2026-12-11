/**
 * 以 Raphael（https://github.com/KonaeAkira/raphael-rs，Apache-2.0）的測試案例驗證模擬器與求解器。
 * 案例由 Raphael 的 Rust 測試轉換為 tests/fixtures/raphael-cases.json，轉換時已調整格式。
 */
import { describe, expect, it } from 'vitest';
import cases from './fixtures/raphael-cases.json';
import { A, ACTION_COUNT, ActionKey, ACTION_KEYS, LEVEL } from '../src/sim/actions';
import { iqOf, Settings, simulate } from '../src/sim/sim';
import { solve } from '../src/solver/solver';

interface FixtureSettings {
  max_cp: number;
  max_durability: number;
  max_progress: number;
  max_quality: number;
  base_progress: number;
  base_quality: number;
  job_level: number;
  stellar_steady_hand_charges: number;
  adversarial: boolean;
  backload_progress: boolean;
  mask_base: string;
  mask_add: string[];
  mask_remove: string[];
  allow_non_max?: boolean;
}

const NAME_MAP: Record<string, ActionKey> = { MasterMend: 'MasterMend' };

function toSettings(f: FixtureSettings): Settings {
  const inMask = new Array(ACTION_COUNT).fill(f.mask_base !== 'none');
  if (f.mask_base === 'regular') {
    inMask[A.TrainedEye] = false;
    inMask[A.HeartAndSoul] = false;
    inMask[A.QuickInnovation] = false;
  }
  for (const n of f.mask_add) inMask[A[(NAME_MAP[n] ?? n) as ActionKey]] = true;
  for (const n of f.mask_remove) inMask[A[(NAME_MAP[n] ?? n) as ActionKey]] = false;
  inMask[A.DaringTouch] = inMask[A.HastyTouch];
  const allowed = inMask.map((v, i) => v && f.job_level >= LEVEL[i]);
  return {
    maxCp: f.max_cp,
    maxDurability: f.max_durability,
    maxProgress: f.max_progress,
    maxQuality: f.max_quality,
    baseProgress: f.base_progress,
    baseQuality: f.base_quality,
    jobLevel: f.job_level,
    allowed,
    sshCharges: f.stellar_steady_hand_charges,
  };
}

describe('模擬器（Raphael simulator_tests）', () => {
  for (const t of cases.sim) {
    it(t.name, () => {
      const s = toSettings(t.settings as FixtureSettings);
      const actions = t.actions.map((n) => A[n as ActionKey]);
      const { final, steps } = simulate(actions, s);
      expect(steps.every((x) => x.error === 0)).toBe(true);
      const e = t.expect as Record<string, number>;
      if (e.cp !== undefined) expect(final.cp).toBe(e.cp);
      if (e.durability !== undefined) expect(final.dur).toBe(e.durability);
      if (e.progress !== undefined) expect(final.prog).toBe(e.progress);
      if (e.quality !== undefined) expect(final.qual).toBe(e.quality);
      if (e.iq !== undefined) expect(iqOf(final.eff)).toBe(e.iq);
    });
  }
});

/** 預設只跑能在數秒內證明最佳的案例；設定 RAPHAEL_FULL=1 跑全部（約 5 分鐘） */
const FAST = new Set([
  'stuffed_peppers_2',
  'stuffed_peppers_2_quick_innovation',
  'black_star_4048_3997',
  'rakaznar_lapidary_hammer_4900_4800',
  'ceviche_4900_4800_no_quality',
  'unsolvable',
  'zero_quality',
  'max_quality',
  'issue_216_steplbsolver_crash',
  'issue_312_quick_innovation_reflect',
  'daring_touch_interrupted_combo',
  'low_level_steplbsolver_crash',
]);
const FULL = !!process.env.RAPHAEL_FULL;

describe('求解器（Raphael solver tests）', () => {
  for (const t of cases.solver) {
    const f = t.settings as FixtureSettings;
    if (f.adversarial || f.backload_progress) continue;
    if (!FULL && !FAST.has(t.name)) continue;
    it(
      t.name,
      () => {
        const s = toSettings(f);
        const r = FULL ? solve(s, { timeLimitMs: 15000 }) : solve(s);
        if (!FULL) expect(r.optimal).toBe(true);
        const e = t.expect as unknown as Record<string, number | string>;
        if (FULL) {
          console.log(
            `${t.name}: q=${Math.min(r.quality, s.maxQuality)} steps=${r.steps} secs=${r.seconds} optimal=${r.optimal} ${r.elapsedMs}ms`,
            r.actions.map((a) => ACTION_KEYS[a]).join(','),
          );
        }
        if (e.error) {
          // Raphael 回報無解：不是完全無法完成，就是達不到最高品質
          if (r.actions.length) expect(f.allow_non_max === false && r.quality < s.maxQuality).toBe(true);
          return;
        }
        expect(r.final.prog).toBeGreaterThanOrEqual(s.maxProgress);
        const q = Math.min(r.quality, s.maxQuality);
        // 解不可能優於 Raphael 的最佳解（否則代表模擬器有誤）
        expect(q).toBeLessThanOrEqual(e.capped_quality as number);
        if (r.optimal) {
          // 已證明最佳時必須與 Raphael 完全一致
          expect(q).toBe(e.capped_quality);
          expect(r.steps).toBe(e.steps);
          expect(r.seconds).toBe(e.duration);
        } else {
          // 未證明最佳（達時間上限）時，品質至少要達到最佳解的 95%
          expect(q).toBeGreaterThanOrEqual(0.95 * (e.capped_quality as number));
        }
      },
      60000,
    );
  }
});

it('佇列記憶體達到門檻後仍能證明最佳品質或無解', () => {
  const allowed = Array<boolean>(ACTION_COUNT).fill(false);
  allowed[A.BasicSynthesis] = allowed[A.BasicTouch] = true;
  const settings: Settings = {
    maxCp: 18,
    maxDurability: 30,
    maxProgress: 220,
    maxQuality: 500,
    baseProgress: 100,
    baseQuality: 100,
    jobLevel: 31,
    allowed,
    sshCharges: 0,
  };

  const result = solve(settings, { frontierLimit: 1 });
  expect(result).toMatchObject({ optimal: true, quality: 100, steps: 3 });
  expect(result.final.prog).toBeGreaterThanOrEqual(settings.maxProgress);

  const impossible = solve({ ...settings, maxProgress: 1000 }, { frontierLimit: 1 });
  expect(impossible).toMatchObject({ optimal: true, actions: [] });
});
