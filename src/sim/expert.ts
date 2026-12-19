/** 手動製作。每次只計算一手，技能成敗和下一手的製作狀態由玩家或搜尋器提供。 */
import { A, LEVEL, type ActionId } from './actions';
import {
  COMBO_BASIC,
  COMBO_STANDARD,
  COMBO_S,
  IQ_S,
  TP_ACTIVE,
  WN_M,
  cpCost,
  durCost,
  progressEff,
  qualityEff,
  type Settings,
} from './sim';

export interface CraftSettings extends Settings {
  cosmicTool?: boolean;
}

export type Condition =
  | 'normal'
  | 'good'
  | 'excellent'
  | 'poor'
  | 'centered'
  | 'sturdy'
  | 'pliant'
  | 'malleable'
  | 'primed'
  | 'omen';

export interface CraftState {
  cp: number;
  dur: number;
  prog: number;
  qual: number;
  step: number;
  condition: Condition;
  iq: number;
  // 長持續可使闊步達 5 手，超過巨集求解器為它保留的 2 位元。各效果單獨倒數。
  wn: number;
  inn: number;
  ven: number;
  gs: number;
  mm: number;
  manip: number;
  tp: 'ready' | 'active' | 'used';
  combo: 'none' | 'basic' | 'standard';
  expedience: boolean;
}

export function startCraft(s: Settings): CraftState {
  return {
    cp: s.maxCp,
    dur: s.maxDurability,
    prog: 0,
    qual: Math.min(s.initialQuality ?? 0, s.maxQuality),
    step: 1,
    condition: 'normal',
    iq: 0,
    wn: 0,
    inn: 0,
    ven: 0,
    gs: 0,
    mm: 0,
    manip: 0,
    tp: s.allowed[A.TrainedPerfection] ? 'ready' : 'used',
    combo: 'none',
    expedience: false,
  };
}

/** 回傳可施放時的成功率（百分比）。能否施放另由 craftStep 檢查。 */
export function successRate(st: CraftState, a: ActionId): number {
  const bonus = st.condition === 'centered' ? 25 : 0;
  if (a === A.RapidSynthesis) return 50 + bonus;
  if (a === A.HastyTouch || a === A.DaringTouch) return 60 + bonus;
  return 100;
}

function canUse(st: CraftState, a: ActionId, s: Settings): boolean {
  if (st.dur <= 0 || st.prog >= s.maxProgress || s.jobLevel < LEVEL[a]) return false;
  // buildSettings 為固定巨集排除的狀態限定和機率技能，在手動製作時依實際條件判斷。
  switch (a) {
    case A.TricksOfTheTrade:
    case A.PreciseTouch:
    case A.IntensiveSynthesis:
      return st.condition === 'good' || st.condition === 'excellent';
    case A.RapidSynthesis:
      return true;
    case A.HastyTouch:
      return !st.expedience;
    case A.DaringTouch:
      return st.expedience;
    case A.HeartAndSoul:
    case A.QuickInnovation:
    case A.StellarSteadyHand:
      return false;
  }
  if (!s.allowed[a]) return false;
  switch (a) {
    case A.MuscleMemory:
    case A.Reflect:
    case A.TrainedEye:
      return st.step === 1;
    case A.ByregotsBlessing:
      return st.iq > 0;
    case A.TrainedFinesse:
      return st.iq === 10;
    case A.PrudentTouch:
    case A.PrudentSynthesis:
      return st.wn === 0;
    case A.TrainedPerfection:
      return st.tp === 'ready';
    default:
      return true;
  }
}

/** 不可施放或不可能的失敗回報傳回 null。合法落空仍消耗耐久、推進步數並倒數效果。 */
export function craftStep(
  st: CraftState,
  a: ActionId,
  s: CraftSettings,
  next: Condition,
  success = true,
): CraftState | null {
  if (!canUse(st, a, s) || (!success && successRate(st, a) === 100)) return null;

  // 只把共用計算需要的連擊、內靜、耐久折扣轉成巨集模擬器的格式。
  const combo = st.combo === 'basic' ? COMBO_BASIC : st.combo === 'standard' ? COMBO_STANDARD : 0;
  const eff = (combo << COMBO_S) | (st.iq << IQ_S) | (st.wn > 0 ? WN_M : 0) | (st.tp === 'active' ? TP_ACTIVE : 0);
  const cost = cpCost(a, eff);
  const cp = st.cp - (st.condition === 'pliant' ? Math.ceil(cost / 2) : cost);
  if (cp < 0) return null;

  const sturdy = st.condition === 'sturdy' ? 2 : 1;
  let dur = Math.max(0, st.dur - Math.ceil(durCost(a, eff) / sturdy));
  // 結實時用兩倍剩餘耐久比較坯料製作的原消耗，等同先把消耗減半、無條件進位再比較。
  const p = success ? progressEff(a, eff, st.dur * sturdy, s.jobLevel) : 0;
  const q = success ? qualityEff(a, eff) : 0;
  const pBuff = 10 + (st.mm ? 10 : 0) + (st.ven ? 5 : 0);
  const qBuff = 10 + (st.gs ? 10 : 0) + (st.inn ? 5 : 0);
  // 狀態倍率和技能效果一起算完才捨去小數，宇宙工具只替換「高品質」的倍率。
  const pFactor = st.condition === 'malleable' ? 3 : 2;
  const qFactor = st.condition === 'good' ? (s.cosmicTool ? 1.75 : 1.5)
    : st.condition === 'excellent' ? 4 : st.condition === 'poor' ? 0.5 : 1;
  const prog = Math.min(s.maxProgress, st.prog + Math.floor((s.baseProgress * p * pBuff * pFactor) / 2000));
  const gain = Math.floor((s.baseQuality * q * (10 + st.iq) * qBuff * qFactor) / 10000);
  const qual = a === A.TrainedEye ? s.maxQuality : Math.min(s.maxQuality, st.qual + gain);

  let iq = st.iq;
  if (a === A.ByregotsBlessing) iq = 0;
  else if (gain > 0 && s.jobLevel >= 11) {
    const extra = a === A.PreciseTouch || a === A.Reflect || a === A.PreparatoryTouch ||
      (a === A.RefinedTouch && st.combo === 'basic');
    iq = Math.min(10, iq + (extra ? 2 : 1));
  }

  // 耐久歸零或已完成時不再觸發掌握。重放掌握的當手也不回復。
  if (dur > 0 && prog < s.maxProgress && st.manip && a !== A.Manipulation) dur += 5;
  if (a === A.MasterMend) dur += 30;
  if (a === A.ImmaculateMend) dur = s.maxDurability;

  const extraSteps = st.condition === 'primed' ? 2 : 0;
  const standard = a === A.Observe || (a === A.StandardTouch && st.combo === 'basic');
  const useTp = st.tp === 'active' && durCost(a, 0) > 0;
  return {
    cp: a === A.TricksOfTheTrade ? Math.min(s.maxCp, cp + 20) : cp,
    dur: Math.min(s.maxDurability, dur),
    prog,
    qual,
    step: st.step + 1,
    condition: next,
    iq,
    wn: a === A.WasteNot ? 4 + extraSteps : a === A.WasteNot2 ? 8 + extraSteps : Math.max(0, st.wn - 1),
    inn: a === A.Innovation ? 4 + extraSteps : Math.max(0, st.inn - 1),
    ven: a === A.Veneration ? 4 + extraSteps : Math.max(0, st.ven - 1),
    gs: a === A.GreatStrides ? 3 + extraSteps : q ? 0 : Math.max(0, st.gs - 1),
    mm: a === A.MuscleMemory ? 5 + extraSteps : p ? 0 : Math.max(0, st.mm - 1),
    manip: a === A.Manipulation ? 8 + extraSteps : Math.max(0, st.manip - 1),
    tp: a === A.TrainedPerfection ? 'active' : useTp ? 'used' : st.tp,
    combo: a === A.BasicTouch ? 'basic' : standard ? 'standard' : 'none',
    expedience: a === A.HastyTouch && success && s.jobLevel >= LEVEL[A.DaringTouch],
  };
}
