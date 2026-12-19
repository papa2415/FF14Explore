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

type Route = { state: CraftState; first: ActionId; rank: number; risk: number };

// 按進展分組，保留不同進展安排的候選。分數只用來縮小搜尋範圍，終局用實際品質評選。
function value(st: CraftState, s: Settings) {
  const durability = st.dur + st.manip * 5 + st.wn * 4 + (st.tp === 'used' ? 0 : 16);
  const progress = st.prog / Math.max(1, s.baseProgress);
  const quality = st.qual / Math.max(1, s.baseQuality);
  const progressBuffs = Math.min((s.maxProgress - st.prog) / Math.max(1, s.baseProgress) * 12,
    (st.mm ? 38 : 0) + st.ven * 6);
  // CP 快用完時要及時消耗內靜，避免把沒有資源可用的層數當成品質。
  const innerQuiet = st.iq * Math.min(16, st.cp / 10);
  return st.cp + 2.3 * durability + 12 * progress + 13 * quality + progressBuffs
    + innerQuiet + st.inn * 7 + (st.gs ? 33 : 0) + (st.combo === 'standard' ? 12 : 0);
}

// 後續只預演成功率 100% 的技能。當前這一手可考慮機率技能，依落空風險折減預估收益。
function candidates(st: CraftState, s: Settings, first: boolean) {
  const list: ActionId[] = [A.BasicSynthesis, A.CarefulSynthesis, A.Groundwork, A.PrudentSynthesis];
  if (st.step === 1) list.push(A.MuscleMemory, A.Reflect);
  if (!st.ven && s.maxProgress - st.prog > s.baseProgress * 1.8) list.push(A.Veneration);
  if (st.tp === 'ready') list.push(A.TrainedPerfection);
  if (st.dur < s.maxDurability) {
    if (!st.manip) list.push(A.Manipulation);
    if (st.dur <= 20 || s.maxDurability - st.dur >= 30) list.push(A.MasterMend, A.ImmaculateMend);
  }
  if (!st.wn) list.push(A.WasteNot, A.WasteNot2);
  if (st.condition === 'good' || st.condition === 'excellent') {
    list.push(A.IntensiveSynthesis, A.PreciseTouch, A.TricksOfTheTrade);
  }
  if (first) list.push(A.RapidSynthesis, A.HastyTouch, A.DaringTouch);
  if (st.qual < s.maxQuality) {
    list.push(A.BasicTouch, A.PrudentTouch, A.PreparatoryTouch, A.DelicateSynthesis);
    if (st.combo === 'basic') list.push(A.StandardTouch, A.RefinedTouch);
    if (st.combo === 'standard') list.push(A.AdvancedTouch);
    if (st.iq === 10) list.push(A.TrainedFinesse);
    if (!st.inn) list.push(A.Innovation);
    if (st.iq) {
      if (!st.gs) list.push(A.GreatStrides);
      list.push(A.ByregotsBlessing);
    }
  }
  return list;
}

/**
 * 每次回報後重新搜尋，未確定的後續狀態按通常估算。只回傳第一手。
 * 最低品質屬硬性門檻。若整條路線尚無法達標，仍可累積品質等有利狀態，
 * 但不推薦會在當下直接失敗的技能。
 */
export function recommend(st: CraftState, s: CraftSettings, required: number): ActionId | null {
  if (outcome(st, s, required) !== 'ongoing') return null;
  let frontier: Route[] = [{ state: st, first: A.BasicSynthesis, rank: 0, risk: 0 }];
  let best: ActionId | null = null;
  let bestScore = -Infinity;
  let fallback: ActionId | null = null;
  let fallbackRank = -Infinity;
  const width = 12;
  for (let depth = 0; depth < 42 && frontier.length; depth++) {
    const groups: Route[][] = Array.from({ length: 7 }, () => []);
    for (const route of frontier) {
      const before = route.state;
      const next = expectedCondition(before.condition);
      for (const a of candidates(before, s, depth === 0)) {
        const after = craftStep(before, a, s, next);
        if (!after) continue;
        const result = outcome(after, s, required);
        if (result === 'broken' || (!depth && result === 'quality')) continue;
        const first = depth ? route.first : a;
        const risk = depth ? route.risk : (100 - successRate(st, a)) / 100;
        if (result !== 'ongoing') {
          // 保留達到最低品質的路線優先權，並偏好無需賭成功率的收尾。
          const score = after.qual - risk * s.baseQuality * 10 + (result === 'complete' ? s.maxQuality : 0);
          if (score > bestScore) {
            bestScore = score;
            best = first;
          }
          if (after.qual === s.maxQuality && !risk) return best;
          continue;
        }
        const rank = value(after, s) - risk * 100;
        if (!depth && rank > fallbackRank) {
          fallback = first;
          fallbackRank = rank;
        }
        const remaining = s.maxProgress - after.prog;
        const bucket = remaining <= s.baseProgress * 1.8 ? 6 : Math.floor(6 * after.prog / s.maxProgress);
        const rows = groups[bucket];
        if (rows.length === width && rank <= rows[width - 1].rank) continue;
        if (rows.some(r => r.rank === rank && r.state.prog === after.prog && r.state.qual === after.qual)) continue;
        rows.push({ state: after, first, rank, risk });
        rows.sort((x, y) => y.rank - x.rank);
        if (rows.length > width) rows.pop();
      }
    }
    frontier = groups.flat();
  }
  return best ?? fallback;
}
