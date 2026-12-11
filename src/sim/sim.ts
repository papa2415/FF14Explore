/**
 * 製作模擬器（只模擬「通常」狀態，巨集用）。
 * 改寫自 Raphael（https://github.com/KonaeAkira/raphael-rs，Apache-2.0）的模擬器，已轉為 TypeScript 並修改。
 *
 * 狀態以 6 個整數表示，方便求解器快速複製與雜湊：
 *   cp, dur（耐久）, prog（進展）, qual（品質）, eff（效果位元欄位）, x（宇宙穩手：剩餘次數/剩餘步數）
 *
 * 執行順序與 Raphael 模擬器相同：
 *   消耗耐久 → 消耗 CP → 品質/內靜 → 進展 → (完成則結束) → 重置效果 → 掌握回復 + 效果倒數 → 技能附加效果
 */
import { A, ActionId, ACTION_COUNT, LEVEL } from './actions';

// ---- 效果位元配置 ---------------------------------------------------------
export const IQ_S = 0; // 內靜 0-10（4 bit）
export const WN_S = 4; // 儉約 0-8（4 bit）
export const INN_S = 8; // 改革 0-4（3 bit）
export const VEN_S = 11; // 崇敬 0-4（3 bit）
export const GS_S = 14; // 闊步 0-3（2 bit）
export const MM_S = 16; // 堅信（坯料製作）0-5（3 bit）
export const MANIP_S = 19; // 掌握 0-8（4 bit）
export const COMBO_S = 23; // 連擊 2 bit
export const TP_AVAIL = 1 << 25; // 工匠的絕技 可用
export const TP_ACTIVE = 1 << 26; // 工匠的絕技 生效中
export const HS_AVAIL = 1 << 27; // 專心致志 可用
export const HS_ACTIVE = 1 << 28; // 專心致志 生效中
export const QI_AVAIL = 1 << 29; // 快速改革 可用
export const EXPEDIENCE = 1 << 30; // 冒進（倉促成功後）

export const IQ_M = 0xf << IQ_S;
export const WN_M = 0xf << WN_S;
export const INN_M = 0x7 << INN_S;
export const VEN_M = 0x7 << VEN_S;
export const GS_M = 0x3 << GS_S;
export const MM_M = 0x7 << MM_S;
export const MANIP_M = 0xf << MANIP_S;
export const COMBO_M = 0x3 << COMBO_S;

export const COMBO_NONE = 0;
export const COMBO_BASIC = 1;
export const COMBO_STANDARD = 2;
export const COMBO_BEGIN = 3;

const TICK_B0 = (1 << WN_S) | (1 << INN_S) | (1 << VEN_S) | (1 << GS_S) | (1 << MM_S) | (1 << MANIP_S) | EXPEDIENCE;
const TICK_B1 = (2 << WN_S) | (2 << INN_S) | (2 << VEN_S) | (2 << GS_S) | (2 << MM_S) | (2 << MANIP_S);
const TICK_B2 = (4 << WN_S) | (4 << INN_S) | (4 << VEN_S) | (4 << MM_S) | (4 << MANIP_S);
const TICK_B3 = (8 << WN_S) | (8 << MANIP_S);

/** 所有持續型效果剩餘步數 -1 */
export function tick(e: number): number {
  return e - ((e & TICK_B0) | ((e & TICK_B1) >>> 1) | ((e & TICK_B2) >>> 2) | ((e & TICK_B3) >>> 3));
}

export const iqOf = (e: number) => (e >>> IQ_S) & 0xf;
export const wnOf = (e: number) => (e >>> WN_S) & 0xf;
export const innOf = (e: number) => (e >>> INN_S) & 0x7;
export const venOf = (e: number) => (e >>> VEN_S) & 0x7;
export const gsOf = (e: number) => (e >>> GS_S) & 0x3;
export const mmOf = (e: number) => (e >>> MM_S) & 0x7;
export const manipOf = (e: number) => (e >>> MANIP_S) & 0xf;
export const comboOf = (e: number) => (e >>> COMBO_S) & 0x3;

// x 欄位：宇宙穩手剩餘次數（低 3 bit）、生效剩餘步數（bit 3-4）
export const sshChargesOf = (x: number) => x & 7;
export const sshActiveOf = (x: number) => (x >>> 3) & 3;

// ---- 設定 ------------------------------------------------------------------
export interface Settings {
  maxCp: number;
  maxDurability: number;
  maxProgress: number;
  maxQuality: number;
  baseProgress: number;
  baseQuality: number;
  jobLevel: number;
  /** 依等級與選項可用的技能（索引為 ActionId） */
  allowed: boolean[];
  /** 宇宙穩手可用次數 */
  sshCharges: number;
  /** 初期品質（使用 HQ 材料） */
  initialQuality?: number;
}

export interface SimState {
  cp: number;
  dur: number;
  prog: number;
  qual: number;
  eff: number;
  x: number;
}

export function initialState(s: Settings): SimState {
  let eff = COMBO_BEGIN << COMBO_S;
  if (s.allowed[A.TrainedPerfection]) eff |= TP_AVAIL;
  if (s.allowed[A.HeartAndSoul]) eff |= HS_AVAIL;
  if (s.allowed[A.QuickInnovation]) eff |= QI_AVAIL;
  return {
    cp: s.maxCp,
    dur: s.maxDurability,
    prog: 0,
    qual: s.initialQuality ?? 0,
    eff,
    x: s.allowed[A.StellarSteadyHand] ? s.sshCharges : 0,
  };
}

export function isFinal(st: SimState, s: Settings): boolean {
  return st.dur <= 0 || st.prog >= s.maxProgress;
}

// ---- 每個技能的基本數值 ----------------------------------------------------
const BASE_CP = new Int32Array(ACTION_COUNT);
const BASE_DUR = new Int32Array(ACTION_COUNT);
/** 是否增加步數（專心致志、快速改革不算一步） */
const INC_STEP = new Uint8Array(ACTION_COUNT).fill(1);
/** 使用後要清除的效果（位元為 1 者保留） */
const RESET = new Int32Array(ACTION_COUNT);
/** 使用後要設定的效果 */
const SET = new Int32Array(ACTION_COUNT);

const RESET_DEFAULT = ~COMBO_M; // 預設：清除連擊

function def(a: ActionId, cp: number, dur: number, reset: number, set = 0, incStep = true) {
  BASE_CP[a] = cp;
  BASE_DUR[a] = dur;
  RESET[a] = reset;
  SET[a] = set;
  INC_STEP[a] = incStep ? 1 : 0;
}

const R_PROG = RESET_DEFAULT & ~MM_M & ~TP_ACTIVE; // 進展技能：消耗堅信、工匠的絕技
const R_QUAL = RESET_DEFAULT & ~GS_M & ~TP_ACTIVE; // 品質技能：消耗闊步、工匠的絕技

def(A.BasicSynthesis, 0, 10, R_PROG);
def(A.BasicTouch, 18, 10, R_QUAL, COMBO_BASIC << COMBO_S);
def(A.MasterMend, 88, 0, RESET_DEFAULT);
def(A.Observe, 7, 0, RESET_DEFAULT, COMBO_STANDARD << COMBO_S);
def(A.TricksOfTheTrade, 0, 0, RESET_DEFAULT);
def(A.WasteNot, 56, 0, RESET_DEFAULT & ~WN_M, 4 << WN_S);
def(A.Veneration, 18, 0, RESET_DEFAULT & ~VEN_M, 4 << VEN_S);
def(A.StandardTouch, 32, 10, ~GS_M & ~TP_ACTIVE); // 連擊狀態在 transform 處理
def(A.GreatStrides, 32, 0, RESET_DEFAULT & ~GS_M, 3 << GS_S);
def(A.Innovation, 18, 0, RESET_DEFAULT & ~INN_M, 4 << INN_S);
def(A.WasteNot2, 98, 0, RESET_DEFAULT & ~WN_M, 8 << WN_S);
def(A.ByregotsBlessing, 24, 10, R_QUAL & ~IQ_M);
def(A.PreciseTouch, 18, 10, R_QUAL);
def(A.MuscleMemory, 6, 10, R_PROG, 5 << MM_S);
def(A.CarefulSynthesis, 7, 10, R_PROG);
def(A.Manipulation, 96, 0, RESET_DEFAULT & ~MANIP_M, 8 << MANIP_S);
def(A.PrudentTouch, 25, 5, R_QUAL);
def(A.AdvancedTouch, 46, 10, R_QUAL);
def(A.Reflect, 6, 10, RESET_DEFAULT & ~TP_ACTIVE);
def(A.PreparatoryTouch, 40, 20, R_QUAL);
def(A.Groundwork, 18, 20, R_PROG);
def(A.DelicateSynthesis, 32, 10, R_PROG & ~GS_M);
def(A.IntensiveSynthesis, 6, 10, R_PROG);
def(A.TrainedEye, 250, 10, R_QUAL);
def(A.HeartAndSoul, 0, 0, RESET_DEFAULT & ~HS_AVAIL, HS_ACTIVE, false);
def(A.PrudentSynthesis, 18, 5, R_PROG);
def(A.TrainedFinesse, 32, 0, RESET_DEFAULT & ~GS_M);
def(A.RefinedTouch, 24, 10, R_QUAL);
def(A.QuickInnovation, 0, 0, RESET_DEFAULT & ~QI_AVAIL & ~INN_M, 1 << INN_S, false);
def(A.ImmaculateMend, 112, 0, RESET_DEFAULT);
def(A.TrainedPerfection, 0, 0, RESET_DEFAULT & ~TP_AVAIL, TP_ACTIVE);
def(A.StellarSteadyHand, 0, 0, RESET_DEFAULT);
def(A.RapidSynthesis, 0, 10, R_PROG);
def(A.HastyTouch, 0, 10, R_QUAL);
def(A.DaringTouch, 0, 10, R_QUAL);

export function cpCost(a: ActionId, eff: number): number {
  if (a === A.StandardTouch) return comboOf(eff) === COMBO_BASIC ? 18 : 32;
  if (a === A.AdvancedTouch) return comboOf(eff) === COMBO_STANDARD ? 18 : 46;
  return BASE_CP[a];
}

export function durCost(a: ActionId, eff: number): number {
  if (eff & TP_ACTIVE) return 0;
  const d = BASE_DUR[a];
  return (eff & WN_M) !== 0 ? (d + 1) >> 1 : d;
}

/** 進展效率（%）。0 表示不增加進展 */
export function progressEff(a: ActionId, eff: number, dur: number, level: number): number {
  switch (a) {
    case A.BasicSynthesis:
      return level < 31 ? 100 : 120;
    case A.MuscleMemory:
      return 300;
    case A.CarefulSynthesis:
      return level < 82 ? 150 : 180;
    case A.Groundwork: {
      const base = level < 86 ? 300 : 360;
      return durCost(a, eff) > dur ? base >> 1 : base;
    }
    case A.DelicateSynthesis:
      return level < 94 ? 100 : 150;
    case A.IntensiveSynthesis:
      return 400;
    case A.PrudentSynthesis:
      return 180;
    case A.RapidSynthesis:
      return level < 63 ? 250 : 500;
    default:
      return 0;
  }
}

/** 品質效率（%）。0 表示不增加品質 */
export function qualityEff(a: ActionId, eff: number): number {
  switch (a) {
    case A.BasicTouch:
    case A.PrudentTouch:
    case A.DelicateSynthesis:
    case A.TrainedFinesse:
    case A.RefinedTouch:
    case A.HastyTouch:
      return 100;
    case A.StandardTouch:
      return 125;
    case A.AdvancedTouch:
    case A.PreciseTouch:
    case A.DaringTouch:
      return 150;
    case A.Reflect:
      return 300;
    case A.PreparatoryTouch:
      return 200;
    case A.ByregotsBlessing:
      return 100 + 20 * iqOf(eff);
    default:
      return 0;
  }
}

export function progressGain(a: ActionId, eff: number, dur: number, s: Settings): number {
  const am = progressEff(a, eff, dur, s.jobLevel);
  if (am === 0) return 0;
  const em = 10 + ((eff & MM_M) !== 0 ? 10 : 0) + ((eff & VEN_M) !== 0 ? 5 : 0);
  return Math.floor((s.baseProgress * am * em) / 1000);
}

export function qualityGain(a: ActionId, eff: number, qual: number, s: Settings): number {
  if (a === A.TrainedEye) return Math.max(0, s.maxQuality - qual);
  const am = qualityEff(a, eff);
  if (am === 0) return 0;
  const em = (iqOf(eff) + 10) * (10 + ((eff & GS_M) !== 0 ? 10 : 0) + ((eff & INN_M) !== 0 ? 5 : 0));
  return Math.floor((s.baseQuality * am * em * 2) / 20000);
}

/** 檢查技能能否使用（不含 CP / 是否已完成），回傳錯誤代碼或 0 */
export function precondition(a: ActionId, eff: number, x: number, s: Settings): number {
  if (!s.allowed[a]) return ERR_DISABLED;
  const combo = comboOf(eff);
  switch (a) {
    case A.TricksOfTheTrade:
    case A.PreciseTouch:
    case A.IntensiveSynthesis:
      return eff & HS_ACTIVE ? 0 : ERR_CONDITION;
    case A.ByregotsBlessing:
      return iqOf(eff) === 0 ? ERR_CONDITION : 0;
    case A.MuscleMemory:
    case A.Reflect:
    case A.TrainedEye:
      return combo === COMBO_BEGIN ? 0 : ERR_FIRST_STEP;
    case A.PrudentTouch:
    case A.PrudentSynthesis:
      return eff & WN_M ? ERR_CONDITION : 0;
    case A.HeartAndSoul:
      return eff & HS_AVAIL ? 0 : ERR_NO_USES;
    case A.TrainedFinesse:
      return iqOf(eff) < 10 ? ERR_CONDITION : 0;
    case A.RefinedTouch:
      return combo === COMBO_BASIC ? 0 : ERR_COMBO;
    case A.QuickInnovation:
      if (eff & INN_M) return ERR_CONDITION;
      return eff & QI_AVAIL ? 0 : ERR_NO_USES;
    case A.TrainedPerfection:
      return eff & TP_AVAIL ? 0 : ERR_NO_USES;
    case A.StellarSteadyHand:
      return sshChargesOf(x) > 0 ? 0 : ERR_NO_USES;
    case A.RapidSynthesis:
      return sshActiveOf(x) > 0 ? 0 : ERR_UNRELIABLE;
    case A.HastyTouch:
      if (sshActiveOf(x) === 0) return ERR_UNRELIABLE;
      return eff & EXPEDIENCE ? ERR_CONDITION : 0;
    case A.DaringTouch:
      if (sshActiveOf(x) === 0) return ERR_UNRELIABLE;
      return eff & EXPEDIENCE ? 0 : ERR_CONDITION;
    default:
      return 0;
  }
}

export const ERR_DISABLED = 1;
export const ERR_FINAL = 2;
export const ERR_CP = 3;
export const ERR_CONDITION = 4;
export const ERR_FIRST_STEP = 5;
export const ERR_COMBO = 6;
export const ERR_NO_USES = 7;
export const ERR_UNRELIABLE = 8;

/** 求解器用的輸出暫存（避免配置物件） */
export const OUT: SimState = { cp: 0, dur: 0, prog: 0, qual: 0, eff: 0, x: 0 };

/**
 * 使用技能。成功時結果寫入 OUT 並回傳 0；失敗回傳錯誤代碼（OUT 內容不定）。
 */
export function apply(
  cp: number,
  dur: number,
  prog: number,
  qual: number,
  eff: number,
  x: number,
  a: ActionId,
  s: Settings,
): number {
  if (dur <= 0 || prog >= s.maxProgress) return ERR_FINAL;
  const pre = precondition(a, eff, x, s);
  if (pre) return pre;
  const c = cpCost(a, eff);
  if (c > cp) return ERR_CP;

  const dc = durCost(a, eff);
  const qg = qualityGain(a, eff, qual, s);
  const pg = progressGain(a, eff, dur, s);

  let nd = dur - dc;
  if (nd < 0) nd = 0;
  let ncp = cp - c;
  const nq = qual + qg;
  let ne = eff;
  if (qg > 0 && s.jobLevel >= 11) {
    const iq = iqOf(ne);
    if (iq < 10) ne += 1 << IQ_S;
  }
  const np = prog + pg;
  let nx = x;

  if (nd <= 0 || np >= s.maxProgress) {
    OUT.cp = ncp;
    OUT.dur = nd;
    OUT.prog = np;
    OUT.qual = nq;
    OUT.eff = ne;
    OUT.x = nx;
    return 0;
  }

  const wasBegin = comboOf(eff) === COMBO_BEGIN;
  ne &= RESET[a];
  if (INC_STEP[a]) {
    if (ne & MANIP_M) {
      nd += 5;
      if (nd > s.maxDurability) nd = s.maxDurability;
    }
    ne = tick(ne);
    const act = sshActiveOf(nx);
    if (act > 0) nx = (nx & 7) | ((act - 1) << 3);
  } else if (wasBegin) {
    // 專心致志/快速改革不算一步，仍可接坯料製作/坯料加工
    ne = (ne & ~COMBO_M) | (COMBO_BEGIN << COMBO_S);
  }

  // 技能附加效果
  switch (a) {
    case A.MasterMend:
      nd = Math.min(s.maxDurability, nd + 30);
      break;
    case A.ImmaculateMend:
      nd = s.maxDurability;
      break;
    case A.TricksOfTheTrade:
      ncp = Math.min(s.maxCp, ncp + 20);
      ne &= ~HS_ACTIVE;
      break;
    case A.StandardTouch:
      ne = (ne & ~COMBO_M) | ((comboOf(eff) === COMBO_BASIC ? COMBO_STANDARD : COMBO_NONE) << COMBO_S);
      break;
    case A.PreciseTouch:
      if (iqOf(ne) < 10) ne += 1 << IQ_S;
      ne &= ~HS_ACTIVE;
      break;
    case A.IntensiveSynthesis:
      ne &= ~HS_ACTIVE;
      break;
    case A.Reflect:
    case A.PreparatoryTouch:
    case A.RefinedTouch:
      if (iqOf(ne) < 10) ne += 1 << IQ_S;
      break;
    case A.StellarSteadyHand:
      nx = (sshChargesOf(nx) - 1) | (3 << 3);
      break;
    case A.HastyTouch:
      if (s.jobLevel >= LEVEL[A.DaringTouch]) ne |= EXPEDIENCE;
      break;
  }
  ne |= SET[a];

  OUT.cp = ncp;
  OUT.dur = nd;
  OUT.prog = np;
  OUT.qual = nq;
  OUT.eff = ne;
  OUT.x = nx;
  return 0;
}

/** 方便 UI 使用的版本：回傳新狀態物件或錯誤代碼 */
export function step(st: SimState, a: ActionId, s: Settings): SimState | number {
  const err = apply(st.cp, st.dur, st.prog, st.qual, st.eff, st.x, a, s);
  if (err) return err;
  return { ...OUT };
}

export interface StepRecord {
  action: ActionId;
  state: SimState;
  error: number;
}

/** 模擬整個巨集，遇到錯誤的技能會跳過（如遊戲中巨集會略過無法使用的技能） */
export function simulate(actions: ActionId[], s: Settings): { final: SimState; steps: StepRecord[] } {
  let st = initialState(s);
  const steps: StepRecord[] = [];
  for (const a of actions) {
    const r = step(st, a, s);
    if (typeof r === 'number') {
      steps.push({ action: a, state: st, error: r });
    } else {
      st = r;
      steps.push({ action: a, state: st, error: 0 });
    }
  }
  return { final: st, steps };
}
