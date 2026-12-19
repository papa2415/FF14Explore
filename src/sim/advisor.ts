import { A, type ActionId } from './actions';
import { craftStep, successRate, type Condition, type CraftSettings, type CraftState } from './expert';
import type { Settings } from './sim';

export const conditionName: Record<Condition, string> = {
  normal: '通常', good: '高品質', excellent: '最高品質', poor: '低品質',
  centered: '安定', sturdy: '結實', pliant: '高效', malleable: '大進展', primed: '長持續', omen: '高品質預兆',
};

const effects: Record<Condition, string> = {
  normal: '無額外加成', good: '品質提升 50%', excellent: '品質變為 4 倍', poor: '品質減半',
  centered: '成功率提高 25 個百分點', sturdy: '耐久消耗減半', pliant: 'CP 消耗減半',
  malleable: '進展提升 50%', primed: '新效果延長 2 步', omen: '下一步為高品質',
};

export function conditionEffect(condition: Condition, cosmicTool: boolean) {
  return cosmicTool && condition === 'good' ? '品質提升 75%' : effects[condition];
}

// RecipeLevelTable.ConditionsFlag 的位元順序。一般配方即使與高難配方共用旗標也使用一般狀態。
const bits: Condition[] = ['normal', 'good', 'excellent', 'poor', 'centered', 'sturdy', 'pliant', 'malleable', 'primed', 'omen'];
export const miracleConditions: Condition[] = ['good', 'centered', 'sturdy', 'pliant', 'malleable', 'primed'];

export function recipeConditions(expert: boolean, flag: number): Condition[] {
  return bits.filter((_, bit) => (expert ? flag : 15) & (1 << bit));
}

export function expectedCondition(current: Condition): Condition {
  if (current === 'omen') return 'good';
  if (current === 'excellent') return 'poor';
  return 'normal';
}

export function outcome(st: CraftState, s: Settings, required: number) {
  if (st.prog >= s.maxProgress) return st.qual >= required ? 'complete' : 'quality';
  return st.dur <= 0 ? 'broken' : 'ongoing';
}

const actions = Object.values(A);
export function availableActions(st: CraftState, s: CraftSettings) {
  return actions.filter(a => craftStep(st, a, s, 'normal') !== null);
}

export interface CraftPlan {
  actions: ActionId[];
  finish: CraftState;
}

type Route = { state: CraftState; actions: ActionId[]; rank: number; comboOnly: boolean };

// 按進展分組，保留不同進展安排的候選。分數只用來縮小搜尋範圍，終局用實際品質評選。
function value(st: CraftState, s: Settings) {
  const durability = st.dur + st.manip * 5 + st.wn * 4 + (st.tp === 'used' ? 0 : 18);
  const progress = st.prog / Math.max(1, s.baseProgress);
  const quality = st.qual / Math.max(1, s.baseQuality);
  const progressBuffs = Math.min((s.maxProgress - st.prog) / Math.max(1, s.baseProgress) * 14,
    (st.mm ? 42 : 0) + st.ven * 7);
  // CP 快用完時要及時消耗內靜，避免把沒有資源可用的層數當成品質。
  const innerQuiet = st.iq * Math.min(10, st.cp / 7);
  const combo = st.combo === 'none' ? 0 : 6;
  return st.cp + 2.5 * durability + 13 * progress + 16 * quality + progressBuffs
    + innerQuiet + st.inn * 5 + (st.gs ? 32 : 0) + combo;
}

// 機率技能只供手動選擇，失手後也不自動重試。
function candidates(st: CraftState, s: Settings) {
  const list: ActionId[] = [A.BasicSynthesis, A.CarefulSynthesis, A.Groundwork, A.PrudentSynthesis];
  if (st.step === 1) list.push(A.MuscleMemory, A.Reflect, A.TrainedEye);
  if (!st.ven && s.maxProgress - st.prog > s.baseProgress * 1.8) list.push(A.Veneration);
  if (st.tp === 'ready') list.push(A.TrainedPerfection);
  if (!st.manip && (st.dur < s.maxDurability || st.condition === 'pliant' || st.condition === 'primed')) {
    list.push(A.Manipulation);
  }
  if (st.dur < s.maxDurability) {
    if (st.dur <= 20 || s.maxDurability - st.dur >= 30) list.push(A.MasterMend, A.ImmaculateMend);
  }
  if (!st.wn) list.push(A.WasteNot, A.WasteNot2);
  if (st.condition === 'good' || st.condition === 'excellent') {
    list.push(A.IntensiveSynthesis, A.PreciseTouch, A.TricksOfTheTrade);
  }
  // 觀察接上級加工只需 25 CP，亦可等待預兆轉高品質或掌握回耐。
  if (st.condition === 'omen' || st.condition === 'poor' || (st.manip && st.dur <= 10)
    || (st.qual < s.maxQuality && st.combo !== 'standard' && st.cp >= 25)) list.push(A.Observe);
  if (st.qual < s.maxQuality) {
    list.push(A.BasicTouch, A.PrudentTouch, A.PreparatoryTouch, A.DelicateSynthesis);
    if (st.combo === 'basic') list.push(A.StandardTouch, A.RefinedTouch);
    if (st.combo === 'standard' || st.condition === 'good' || st.condition === 'excellent' || st.gs === 1) {
      list.push(A.AdvancedTouch);
    }
    if (st.iq === 10) list.push(A.TrainedFinesse);
    if (!st.inn) list.push(A.Innovation);
    if (st.iq) {
      if (!st.gs) list.push(A.GreatStrides);
      list.push(A.ByregotsBlessing);
    }
  }
  return list;
}

// 同樣的進展與效果下，保留品質、CP、耐久都不輸的路線。不同連擊不可合併。
function dominates(a: CraftState, b: CraftState) {
  return a.prog === b.prog && a.cp >= b.cp && a.dur >= b.dur && a.qual >= b.qual &&
    a.iq === b.iq && a.combo === b.combo && a.tp === b.tp && a.wn === b.wn &&
    a.inn === b.inn && a.gs === b.gs && a.ven === b.ven && a.mm === b.mm && a.manip === b.manip;
}

// 同品質再比較資源。掌握用 96 CP 換最多 40 耐久，作為兩者之間的折算基準。
function reserve(st: CraftState) {
  return st.cp + 2.4 * st.dur - 5 * st.step;
}

function betterFinish(after: CraftState, best: CraftPlan | null) {
  return !best || after.qual > best.finish.qual ||
    (after.qual === best.finish.qual && reserve(after) > reserve(best.finish));
}

// 路線若只剩一手必定失敗的純進展，不能再以「等待有利狀態」推薦前一手。
function canSuggest(st: CraftState, before: CraftState, after: CraftState, required: number, depth: number) {
  return after.qual >= required ||
    (depth > 0 && after.qual > st.qual && (depth > 1 || after.qual > before.qual));
}

/** 重新驗算上一手的剩餘路線，避免有限寬度的搜尋遺失已找到的好解。 */
function replay(st: CraftState, s: CraftSettings, required: number, actions: ActionId[]): CraftPlan | null {
  let state = st;
  for (let i = 0; i < actions.length; i++) {
    if (successRate(state, actions[i]) !== 100) return null;
    const after = craftStep(state, actions[i], s, expectedCondition(state.condition));
    if (!after) return null;
    const result = outcome(after, s, required);
    if (result === 'broken') return null;
    if (result !== 'ongoing') {
      if (!canSuggest(st, state, after, required, i)) return null;
      return { actions: actions.slice(0, i + 1), finish: after };
    }
    state = after;
  }
  return null;
}

/** 後續未知狀態按通常估算。每一輪都要預留能完成進展的消耗。 */
export function planCraft(st: CraftState, s: CraftSettings, required: number, previous: ActionId[] = []): CraftPlan | null {
  if (outcome(st, s, required) !== 'ongoing') return null;
  let frontier: Route[] = [{ state: st, actions: [], rank: 0, comboOnly: false }];
  let best = replay(st, s, required, previous);
  const width = 24;
  for (let depth = 0; depth < 42 && frontier.length; depth++) {
    const groups: Route[][] = Array.from({ length: 10 }, () => []);
    for (const route of frontier) {
      const before = route.state;
      const next = expectedCondition(before.condition);
      // 未換狀態、未回耐的觀察只為了開啟連擊，不能拿來空耗 CP。
      for (const a of route.comboOnly ? [A.AdvancedTouch] : candidates(before, s)) {
        if (successRate(before, a) !== 100) continue;
        const after = craftStep(before, a, s, next);
        if (!after) continue;
        const result = outcome(after, s, required);
        if (result === 'broken') continue;
        if (result !== 'ongoing') {
          // 未達硬門檻時，只能先累積品質等有利狀態，絕不推薦直接失敗的收尾。
          if (!canSuggest(st, before, after, required, depth)) continue;
          if (betterFinish(after, best)) {
            best = { actions: [...route.actions, a], finish: after };
          }
          continue;
        }
        const rank = value(after, s);
        const remaining = s.maxProgress - after.prog;
        // 為只需一手製作、模範製作或坯料製作的收尾分開留位置，避免高 CP 路線擠掉省耐路線。
        const bucket = remaining <= Math.floor(s.baseProgress * 1.2) ? 9 :
          remaining <= Math.floor(s.baseProgress * 1.8) ? 8 : remaining <= Math.floor(s.baseProgress * 3.6) ? 7 :
          Math.floor(7 * after.prog / s.maxProgress);
        const rows = groups[bucket];
        if (rows.length === width && rank <= rows[width - 1].rank) continue;
        const comboOnly = a === A.Observe && before.dur === after.dur && before.condition === 'normal';
        if (rows.some(r => (!r.comboOnly || comboOnly) && dominates(r.state, after))) continue;
        let i = rows.length;
        while (i > 0 && rows[i - 1].rank < rank) i--;
        rows.splice(i, 0, { state: after, actions: [...route.actions, a], rank, comboOnly });
        if (rows.length > width) rows.pop();
      }
    }
    // 比完同一步數所有收尾再停止，避免先碰到耗耐較高的技能就選定。
    if (best?.finish.qual === s.maxQuality && best.actions.length <= depth + 1) break;
    frontier = groups.flat();
  }
  if (!best || best.actions.length === 1) return best;

  // 每步回報時，試著省掉不再需要的技能，或將後面的技能提前利用當前狀態。
  // 逐手重算，確保不破壞連擊、增益倒數、耐久或品質門檻。
  const route = best.actions;
  function compare(actions: ActionId[]) {
    const alt = replay(st, s, required, actions);
    if (alt && betterFinish(alt.finish, best)) best = alt;
  }
  for (let i = 0; i < route.length; i++) {
    compare([...route.slice(0, i), ...route.slice(i + 1)]);
    if (i && st.condition !== 'normal' && route[i] !== route[0]) {
      compare([route[i], ...route.slice(0, i), ...route.slice(i + 1)]);
    }
  }
  // 搜尋可能較早淘汰便宜的替代技能，例如高品質限定的集中製作，套用同一段後續再比一次。
  for (const a of candidates(st, s)) {
    if (a !== route[0]) compare([a, ...route.slice(1)]);
  }
  if ((st.condition === 'good' || st.condition === 'excellent') && st.cp < s.maxCp) {
    compare([A.TricksOfTheTrade, ...route]);
  }
  return best;
}

export function recommend(st: CraftState, s: CraftSettings, required: number): ActionId | null {
  return planCraft(st, s, required)?.actions[0] ?? null;
}
