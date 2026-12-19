import { describe, expect, it } from 'vitest';
import { A, LEVEL, type ActionId } from '../src/sim/actions';
import { availableActions, expectedCondition, outcome, recommend } from '../src/sim/advisor';
import { craftStep, startCraft, successRate, type CraftState } from '../src/sim/expert';
import type { Settings } from '../src/sim/sim';

const settings: Settings = {
  maxCp: 628, maxDurability: 60, maxProgress: 5000, maxQuality: 10000,
  baseProgress: 101, baseQuality: 103, jobLevel: 100, sshCharges: 0,
  allowed: LEVEL.map(() => true),
};
const late: CraftState = { ...startCraft(settings), step: 20, tp: 'used', prog: 4999, qual: 10000 };

// 每手重新取得建議，驗證中途回報狀態後仍能走完同一條穩定路線。
function finish(st: CraftState, actions: ActionId[], required = settings.maxQuality) {
  for (const action of actions) {
    expect(recommend(st, settings, required)).toBe(action);
    expect(successRate(st, action)).toBe(100);
    st = craftStep(st, action, settings, expectedCondition(st.condition))!;
  }
  expect(outcome(st, settings, required)).toBe('complete');
  return st;
}

describe('低 CP 與耐久管理', () => {
  it('進展還差 450，三手製作只能增加 363。高速製作失敗後，即使安定也不推薦重試', () => {
    const st = { ...late, cp: 0, dur: 30, prog: 4550 };
    expect(availableActions(st, settings)).toContain(A.RapidSynthesis);
    const miss = craftStep(st, A.RapidSynthesis, settings, 'centered', false)!;
    expect(miss).toMatchObject({ dur: 20, prog: 4550 });
    expect(successRate(miss, A.RapidSynthesis)).toBe(75);
    const retry = craftStep(miss, A.RapidSynthesis, settings, 'normal', false)!;
    expect(retry).toMatchObject({ dur: 10, prog: 4550 });
    const actions = [st, miss, retry].map(state => recommend(state, settings, settings.maxQuality));
    expect(actions).toEqual([null, null, null]);
  });

  it('可直接完成時，闊步、改革與安定不會誘使助手推薦倉促或冒進，手動仍可選', () => {
    const st: CraftState = { ...late, cp: 0, dur: 20, qual: 9000, iq: 10, gs: 1, inn: 1, condition: 'centered' };
    expect(availableActions(st, settings)).toContain(A.HastyTouch);
    const hit = craftStep(st, A.HastyTouch, settings, 'centered')!;
    expect(availableActions(hit, settings)).toContain(A.DaringTouch);
    finish(st, [A.BasicSynthesis], 0);
    finish(hit, [A.BasicSynthesis], 0);
  });

  it('高品質時集中製作與坯料製作都能一步完成，選擇少花 12 CP 和 10 耐久的集中製作', () => {
    const st: CraftState = { ...late, cp: 18, dur: 20, prog: 4700, condition: 'good' };
    expect(craftStep(st, A.Groundwork, settings, 'normal')).toMatchObject({ prog: 5000, cp: 0, dur: 0 });
    expect(finish(st, [A.IntensiveSynthesis])).toMatchObject({ cp: 12, dur: 10 });
  });

  it('剩 25 CP、15 耐久且品質差 120，觀察接上級加工才能達標並保留最後一手', () => {
    const st = { ...late, cp: 25, dur: 15, qual: 9880 };
    finish(st, [A.Observe, A.AdvancedTouch, A.BasicSynthesis]);
  });

  it('預兆時用最後 7 CP 觀察，利用掌握回耐與下一手高品質的秘訣補足加工成本', () => {
    const st: CraftState = { ...late, cp: 7, dur: 10, qual: 9800, iq: 10, manip: 1, condition: 'omen' };
    finish(st, [A.Observe, A.TricksOfTheTrade, A.BasicTouch, A.BasicSynthesis]);
  });
});
