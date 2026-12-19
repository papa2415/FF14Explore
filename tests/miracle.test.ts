import { describe, expect, it } from 'vitest';
import { data, DEFAULT_STATS } from '../src/app/model';
import { A } from '../src/sim/actions';
import { planCraft } from '../src/sim/advisor';
import { startCraft, type CraftState } from '../src/sim/expert';
import { adviseMiracle } from '../src/sim/miracle';
import { buildSettings } from '../src/sim/settings';

const recipe = data.missions.find(m => m.id === 584)!.recipes[0];
const { settings: s } = buildSettings(data, recipe, DEFAULT_STATS);
const start = startCraft(s);
const middle: CraftState = { ...start, step: 11, prog: 4000, qual: 5000, iq: 6, cp: 390 };
const last: CraftState = { ...middle, prog: 6900, qual: 19500, dur: 5, cp: 0, tp: 'used' };
const status = { charges: 1, active: false, anotherRecipe: true };
function advice(st: CraftState, changes: Partial<typeof status> = {}) {
  const plan = planCraft(st, s, recipe.reqQ);
  return adviseMiracle(st, s, recipe.reqQ, plan, { ...status, ...changes });
}

describe('奇蹟之材使用時機', () => {
  it('沒有次數、效果中或製作已結束時，不建議重複開啟', () => {
    expect(advice(middle, { charges: 0 })).toBeNull();
    expect(advice(middle, { active: true })).toBeNull();
    expect(advice({ ...middle, dur: 0 })).toBeNull();
    expect(advice({ ...last, prog: s.maxProgress })).toBeNull();
  });

  it('預留開場，依剩餘次數和內靜提早進入品質階段', () => {
    expect(advice(start)?.use).toBe(false);
    expect(advice({ ...middle, iq: 3 })?.use).toBe(false);
    expect(advice({ ...middle, iq: 3 }, { charges: 2 })?.use).toBe(true);
    expect(advice(middle)?.use).toBe(true);
    expect(advice({ ...middle, condition: 'poor' })?.use).toBe(true);
    expect(advice({ ...middle, iq: 2, dur: 10, tp: 'used' })?.use).toBe(true);
  });

  it('優先利用現有的有利狀態與高品質預兆', () => {
    for (const condition of ['good', 'excellent', 'omen', 'sturdy', 'pliant', 'malleable', 'primed'] as const) {
      expect(advice({ ...middle, condition })?.use, condition).toBe(false);
    }
  });

  it('能穩定完成時把最後一次留給下個配方，沒有可改善的收尾也不浪費次數', () => {
    expect(advice(last)?.reason).toContain('下一個配方');
    expect(advice({ ...last, qual: 0 })?.use).toBe(false);
  });

  it('若改變當前狀態可以救回製作，說明哪種狀態有機會成功', () => {
    const st = { ...last, qual: 18900, cp: 32, dur: 10, iq: 1 };
    const tool = { ...s, cosmicTool: true };
    expect(planCraft(st, tool, recipe.reqQ)).toBeNull();
    const good = planCraft({ ...st, condition: 'good' }, tool, recipe.reqQ);
    expect(good?.actions).toEqual([A.DelicateSynthesis]);
    expect(adviseMiracle(st, tool, recipe.reqQ, null, status)).toMatchObject({
      use: true, reason: expect.stringContaining('高品質'),
    });
  });
});
