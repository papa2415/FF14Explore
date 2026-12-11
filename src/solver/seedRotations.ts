import { A, type ActionId } from '../sim/actions';

/**
 * 求解前先以目前素質與配方模擬的起始巨集，用來補強一般搜尋不易找到的路線。
 *
 * 一般搜尋的步數下界不考慮耐久，前段難以分辨進展安排的好壞，
 * 「閒靜開場＋全部進展」這類短巨集容易在光束中被擠掉。
 * 下列巨集由本專案求解器離線計算：渴望灣 A 級 23400 / 700 / 80，
 * 素質 5386 / 5246 / 628 加高山茶（實際 5386 / 5322 / 706），
 * 品質技能只開放「閒靜」時證明為最短（25 行）。
 */
export const seedRotations: readonly ActionId[][] = [
  [
    A.Reflect, A.Veneration, A.PrudentSynthesis, A.Groundwork, A.Groundwork, A.Groundwork,
    A.ImmaculateMend, A.Veneration, A.WasteNot2, A.Groundwork, A.Groundwork, A.Groundwork,
    A.Veneration, A.Groundwork, A.Groundwork, A.Groundwork, A.Groundwork, A.ImmaculateMend,
    A.TrainedPerfection, A.Veneration, A.Groundwork, A.Groundwork, A.Groundwork, A.Groundwork, A.Groundwork,
  ],
];
