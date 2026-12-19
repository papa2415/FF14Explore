import { describe, expect, it } from 'vitest';
import { A, LEVEL, type ActionKey } from '../src/sim/actions';
import { craftStep, startCraft, successRate, type CraftState } from '../src/sim/expert';
import { iqOf, simulate, type Settings } from '../src/sim/sim';
import cases from './fixtures/raphael-cases.json';

const settings: Settings = {
  maxCp: 628,
  maxDurability: 60,
  maxProgress: 5000,
  maxQuality: 10000,
  baseProgress: 101,
  baseQuality: 103,
  jobLevel: 100,
  allowed: LEVEL.map(() => true),
  sshCharges: 0,
};
// 與固定巨集相同的技能限制。手動製作判斷狀態、技能成功率時仍要能使用這六招。
for (const a of [A.TricksOfTheTrade, A.PreciseTouch, A.IntensiveSynthesis, A.RapidSynthesis, A.HastyTouch, A.DaringTouch]) {
  settings.allowed[a] = false;
}
const initial = Object.freeze(startCraft(settings));

describe('逐步製作', () => {
  for (const fixture of cases.sim) {
    it('通常狀態逐步對照 Raphael ' + fixture.name, () => {
      const f = fixture.settings;
      const s: Settings = {
        maxCp: f.max_cp,
        maxDurability: f.max_durability,
        maxProgress: f.max_progress,
        maxQuality: f.max_quality,
        baseProgress: f.base_progress,
        baseQuality: f.base_quality,
        jobLevel: f.job_level,
        allowed: LEVEL.map((lv) => lv <= f.job_level),
        sshCharges: 0,
      };
      const actions = fixture.actions.map((name) => A[name as ActionKey]);
      let state = startCraft(s);
      for (const { action, state: expected } of simulate(actions, s).steps) {
        state = craftStep(state, action, s, 'normal')!;
        const { cp, dur, prog, qual, eff } = expected;
        expect(state).toMatchObject({ cp, dur, prog, qual, iq: iqOf(eff) });
      }
    });
  }

  it('初期品質、步數與技能限制沿用配方和素質，狀態回報不回寫原物件', () => {
    const s = { ...settings, initialQuality: 3500, allowed: [...settings.allowed] };
    s.allowed[A.Manipulation] = false;
    const st = Object.freeze(startCraft(s));
    expect(st).toMatchObject({ qual: 3500, condition: 'normal', step: 1 });
    expect(craftStep(st, A.Manipulation, s, 'normal')).toBeNull();
    expect(craftStep(st, A.ByregotsBlessing, s, 'normal')).toBeNull();
    expect(craftStep(st, A.TrainedFinesse, s, 'normal')).toBeNull();
    expect(craftStep(st, A.Observe, s, 'normal', false)).toBeNull();
    const next = craftStep(st, A.Reflect, s, 'omen')!;
    expect(next).toMatchObject({ qual: 3809, iq: 2, condition: 'omen', step: 2 });
    expect(craftStep(next, A.MuscleMemory, s, 'good')).toBeNull();
    expect(craftStep(next, A.Observe, s, 'primed')?.condition).toBe('primed');
  });

  it('集中技能及秘訣只限高品質、最高品質，CP 和內靜有上限', () => {
    for (const action of [A.PreciseTouch, A.IntensiveSynthesis, A.TricksOfTheTrade]) {
      expect(craftStep(initial, action, settings, 'good')).toBeNull();
    }
    const good: CraftState = { ...initial, condition: 'good', cp: 620, iq: 9 };
    expect(craftStep(good, A.TricksOfTheTrade, settings, 'normal')?.cp).toBe(628);
    expect(craftStep(good, A.IntensiveSynthesis, settings, 'normal')?.prog).toBe(404);
    expect(craftStep(good, A.PreciseTouch, settings, 'normal')).toMatchObject({ iq: 10, qual: 440 });
    const excellent: CraftState = { ...initial, condition: 'excellent' };
    const poor = craftStep(excellent, A.PreciseTouch, settings, 'poor')!;
    expect(poor).toMatchObject({ qual: 618, iq: 2 });
    expect(craftStep(poor, A.BasicTouch, settings, 'normal')?.qual).toBe(679);
  });

  it('宇宙工具只把高品質倍率從 1.5 改為 1.75，從通常的基礎品質計算，最後才取整', () => {
    const tool = { ...settings, cosmicTool: true };
    const good: CraftState = { ...initial, condition: 'good' };
    const plain = craftStep(good, A.DelicateSynthesis, settings, 'normal')!;
    expect(plain.qual).toBe(154);
    expect(craftStep(good, A.DelicateSynthesis, tool, 'normal')).toEqual({ ...plain, qual: 180 });
    const buffed = { ...good, iq: 9, inn: 3, gs: 1 };
    expect(craftStep(buffed, A.PreciseTouch, tool, 'normal')?.qual)
      .toBe(Math.floor(103 * 1.5 * 1.9 * 2.5 * 1.75));
    for (const condition of ['normal', 'excellent', 'poor', 'malleable', 'omen'] as const) {
      const before = { ...initial, condition };
      expect(craftStep(before, A.DelicateSynthesis, tool, 'good'))
        .toEqual(craftStep(before, A.DelicateSynthesis, settings, 'good'));
    }
  });

  it('長持續不溢位，加成只套用當手新開的效果', () => {
    const st: CraftState = { ...initial, condition: 'primed', mm: 2 };
    const gs = craftStep(st, A.GreatStrides, settings, 'primed')!;
    expect(gs).toMatchObject({ gs: 5, mm: 1 });
    expect(craftStep(gs, A.Innovation, settings, 'good')).toMatchObject({ gs: 4, inn: 6, mm: 0 });
    expect(craftStep(st, A.WasteNot2, settings, 'normal')?.wn).toBe(10);
    expect(craftStep(st, A.Manipulation, settings, 'normal')?.manip).toBe(10);
  });

  it('結實與儉約疊加，消耗無條件進位，坯料製作按折扣後耐久判定效率', () => {
    const st: CraftState = { ...initial, condition: 'sturdy', wn: 1, dur: 5 };
    expect(craftStep(st, A.BasicTouch, settings, 'normal')?.dur).toBe(2);
    expect(craftStep(st, A.PrudentTouch, settings, 'normal')).toBeNull();
    expect(craftStep(st, A.Groundwork, settings, 'normal')?.prog).toBe(363);
    expect(craftStep({ ...st, dur: 4 }, A.Groundwork, settings, 'normal')?.prog).toBe(181);
    expect(craftStep({ ...st, wn: 0 }, A.PrudentSynthesis, settings, 'normal')?.dur).toBe(2);
  });

  it('高效先計算連擊優惠，CP 奇數消耗無條件進位', () => {
    const st: CraftState = { ...initial, condition: 'pliant', cp: 13 };
    expect(craftStep(st, A.PrudentTouch, settings, 'normal')?.cp).toBe(0);
    expect(craftStep({ ...st, cp: 12 }, A.PrudentTouch, settings, 'normal')).toBeNull();
    const observed = craftStep(st, A.Observe, settings, 'pliant')!;
    expect(craftStep(observed, A.AdvancedTouch, settings, 'normal')?.cp).toBe(0);
    const basic = craftStep(initial, A.BasicTouch, settings, 'pliant')!;
    expect(craftStep(basic, A.StandardTouch, settings, 'normal')?.cp).toBe(601);
    expect(craftStep(basic, A.RefinedTouch, settings, 'normal')?.iq).toBe(3);
    expect(craftStep(initial, A.RefinedTouch, settings, 'normal')?.iq).toBe(1);
  });

  it('大進展、堅信與崇敬一起計算。精密製作同時消耗闊步與堅信', () => {
    const st: CraftState = { ...initial, condition: 'malleable', mm: 3, ven: 3, gs: 2, inn: 2 };
    expect(craftStep(st, A.DelicateSynthesis, settings, 'normal')).toMatchObject({
      prog: 568, qual: 257, mm: 0, ven: 2, gs: 0, inn: 1, iq: 1,
    });
  });

  it('安定只增加機率技能成功率，倉促成功才可於下一手冒進', () => {
    const st: CraftState = { ...initial, condition: 'centered', manip: 2, gs: 3 };
    expect(successRate(initial, A.RapidSynthesis)).toBe(50);
    expect(successRate(st, A.RapidSynthesis)).toBe(75);
    expect(successRate(st, A.HastyTouch)).toBe(85);
    expect(successRate(st, A.BasicTouch)).toBe(100);
    const failed = craftStep(st, A.HastyTouch, settings, 'good', false)!;
    expect(failed).toMatchObject({ step: 2, condition: 'good', dur: 55, qual: 0, iq: 0, manip: 1, gs: 2, expedience: false });
    expect(craftStep(failed, A.DaringTouch, settings, 'normal')).toBeNull();
    const hit = craftStep(st, A.HastyTouch, settings, 'normal')!;
    expect(hit).toMatchObject({ qual: 206, iq: 1, gs: 0, expedience: true });
    expect(craftStep(hit, A.HastyTouch, settings, 'normal')).toBeNull();
    expect(successRate(hit, A.DaringTouch)).toBe(60);
    expect(craftStep(hit, A.DaringTouch, settings, 'normal')).toMatchObject({ qual: 375, expedience: false });
    expect(craftStep(hit, A.Observe, settings, 'normal')?.expedience).toBe(false);
  });

  it('工匠的絕技留到下一次消耗耐久，即使落空也會用掉。高速製作落空保留堅信剩餘手數', () => {
    const active = craftStep({ ...initial, dur: 5, mm: 5 }, A.TrainedPerfection, settings, 'normal')!;
    const st = craftStep(active, A.Veneration, settings, 'normal')!;
    expect(craftStep(st, A.Groundwork, settings, 'normal')).toMatchObject({ dur: 5, prog: 909, tp: 'used', mm: 0 });
    const miss = craftStep(st, A.RapidSynthesis, settings, 'normal', false)!;
    expect(miss).toMatchObject({ dur: 5, prog: 0, tp: 'used', mm: 2 });
    expect(craftStep(miss, A.TrainedPerfection, settings, 'normal')).toBeNull();
  });

  it('耐久歸零可同手完成，進展與品質封頂，掌握不能挽回已歸零的耐久', () => {
    const st = { ...initial, dur: 5, manip: 3, prog: 4900, qual: 9999 };
    const done = craftStep(st, A.DelicateSynthesis, settings, 'normal')!;
    expect(done).toMatchObject({ dur: 0, prog: 5000, qual: 10000 });
    const broken = craftStep(st, A.BasicTouch, settings, 'normal')!;
    expect(broken).toMatchObject({ dur: 0, prog: 4900 });
    expect(craftStep(broken, A.MasterMend, settings, 'normal')).toBeNull();
    expect(craftStep({ ...done, dur: 10 }, A.BasicTouch, settings, 'normal')).toBeNull();
  });
});
