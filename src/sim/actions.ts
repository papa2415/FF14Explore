/**
 * 製作技能定義。數值與規則對照 FFXIV 7.x（Dawntrail），
 * 改寫自開源求解器 Raphael（https://github.com/KonaeAkira/raphael-rs，Apache-2.0）的模擬器，已轉為 TypeScript 並修改。
 */

export const A = {
  BasicSynthesis: 0,
  BasicTouch: 1,
  MasterMend: 2,
  Observe: 3,
  TricksOfTheTrade: 4,
  WasteNot: 5,
  Veneration: 6,
  StandardTouch: 7,
  GreatStrides: 8,
  Innovation: 9,
  WasteNot2: 10,
  ByregotsBlessing: 11,
  PreciseTouch: 12,
  MuscleMemory: 13,
  CarefulSynthesis: 14,
  Manipulation: 15,
  PrudentTouch: 16,
  AdvancedTouch: 17,
  Reflect: 18,
  PreparatoryTouch: 19,
  Groundwork: 20,
  DelicateSynthesis: 21,
  IntensiveSynthesis: 22,
  TrainedEye: 23,
  HeartAndSoul: 24,
  PrudentSynthesis: 25,
  TrainedFinesse: 26,
  RefinedTouch: 27,
  QuickInnovation: 28,
  ImmaculateMend: 29,
  TrainedPerfection: 30,
  StellarSteadyHand: 31,
  RapidSynthesis: 32,
  HastyTouch: 33,
  DaringTouch: 34,
} as const;

export type ActionId = (typeof A)[keyof typeof A];
export type ActionKey = keyof typeof A;

export const ACTION_COUNT = 35;
export const ACTION_KEYS = Object.keys(A) as ActionKey[];

/** 需求等級 */
export const LEVEL: number[] = [
  1, 5, 7, 13, 13, 15, 15, 18, 21, 26, 47, 50, 53, 54, 62, 65, 66, 68, 69, 71, 72, 76, 78, 80, 86, 88, 90, 92, 96, 98,
  100, 90, 9, 9, 96,
];

/** 巨集等待秒數類別：buff 類技能在遊戲中只有 2 秒動畫 */
export const IS_BUFF: boolean[] = ACTION_KEYS.map((k) =>
  ['WasteNot', 'Veneration', 'GreatStrides', 'Innovation', 'WasteNot2', 'Manipulation', 'StellarSteadyHand'].includes(k),
);

/** 預設等待秒數（與 Raphael 的 time_cost 相同） */
export function defaultWait(a: ActionId): number {
  return IS_BUFF[a] ? 2 : 3;
}
