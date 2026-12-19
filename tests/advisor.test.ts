import { describe, expect, it } from 'vitest';
import { buildGroups, data, DEFAULT_STATS, hasTicketReward, missionsOf } from '../src/app/model';
import { A } from '../src/sim/actions';
import { availableActions, expectedCondition, outcome, recipeConditions, recommend } from '../src/sim/advisor';
import { craftStep, startCraft, type CraftState } from '../src/sim/expert';
import { buildSettings } from '../src/sim/settings';

const recipe = data.missions.find(m => m.id === 584)!.recipes[0];
const { settings } = buildSettings(data, recipe, DEFAULT_STATS);

describe('票據任務的逐步推薦', () => {
  it('每個按鈕都對應實際任務中的一個配方，開場技能可施放', () => {
    const rows = buildGroups(1, DEFAULT_STATS, {}).flatMap(g => missionsOf(g.members))
      .filter(row => hasTicketReward(row.mission));
    const ids = new Set<number>();
    for (const { mission, recipes } of rows) {
      expect(recipes).toHaveLength(1);
      const r = recipes[0];
      ids.add(r.id);
      const { settings: s } = buildSettings(data, r, DEFAULT_STATS, {}, mission.ssh);
      const st = startCraft(s);
      const action = recommend(st, s, r.reqQ);
      expect(availableActions(st, s)).toContain(action);
      expect(outcome(craftStep(st, action!, s, 'normal')!, s, r.reqQ)).toBe('ongoing');
    }
    expect(ids.size).toBe(80);
  });

  it('一般配方和高難配方依不同規則列出狀態，預兆與最高品質的下一步確定', () => {
    expect(recipeConditions(false, 995)).toEqual(['normal', 'good', 'excellent', 'poor']);
    expect(recipeConditions(true, 995)).toEqual(['normal', 'good', 'sturdy', 'pliant', 'malleable', 'primed', 'omen']);
    expect(recipeConditions(true, 243)).toEqual(['normal', 'good', 'centered', 'sturdy', 'pliant', 'malleable']);
    expect(recipeConditions(true, 435)).toEqual(['normal', 'good', 'centered', 'sturdy', 'malleable', 'primed']);
    expect(expectedCondition('omen')).toBe('good');
    expect(expectedCondition('excellent')).toBe('poor');
  });

  it('相同局面只有啟用宇宙工具時才推薦用精密製作一次達標', () => {
    const st: CraftState = {
      ...startCraft(settings), step: 3, condition: 'good', cp: 32, dur: 10,
      prog: 6800, qual: 18900, iq: 1, mm: 4,
    };
    const tool = { ...settings, cosmicTool: true };
    const end = craftStep(st, A.DelicateSynthesis, settings, 'normal')!;
    expect(end.qual).toBe(19437);
    expect(outcome(end, settings, recipe.reqQ)).toBe('quality');
    expect(recommend(st, settings, recipe.reqQ)).not.toBe(A.DelicateSynthesis);
    expect(recommend(st, tool, recipe.reqQ)).toBe(A.DelicateSynthesis);
    const done = craftStep(st, A.DelicateSynthesis, tool, 'normal')!;
    expect(done).toMatchObject({ prog: 7000, qual: 19500, dur: 0, cp: 0 });
    expect(outcome(done, tool, recipe.reqQ)).toBe('complete');
    expect(recommend(done, tool, recipe.reqQ)).toBeNull();
  });

  it('不建議確定會因耐久或最低品質失敗的最後一手', () => {
    const st: CraftState = { ...startCraft(settings), step: 20, tp: 'used', cp: 0, dur: 5, prog: 6999, qual: 19499 };
    expect(recommend(st, settings, recipe.reqQ)).toBeNull();
    expect(recommend({ ...st, qual: 19500 }, settings, recipe.reqQ)).toBe(A.BasicSynthesis);
    expect(outcome({ ...st, dur: 0 }, settings, 0)).toBe('broken');
  });
});
