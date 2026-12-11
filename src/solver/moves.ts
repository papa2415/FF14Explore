/**
 * 求解器的「招式」：單一技能或固定連擊（例如 加工→中級加工→上級加工）。
 * 連擊以整體為單位搜尋，搜尋狀態不需要記錄連擊，可大幅縮小狀態空間。
 * 改寫自 Raphael（https://github.com/KonaeAkira/raphael-rs，Apache-2.0）的連擊招式，已轉為 TypeScript 並修改。
 */
import { A, ActionId } from '../sim/actions';
import {
  apply,
  COMBO_BEGIN,
  COMBO_M,
  COMBO_S,
  comboOf,
  EXPEDIENCE,
  OUT,
  Settings,
  sshActiveOf,
} from '../sim/sim';

export const ALL_MOVES: ActionId[][] = [
  [A.BasicTouch, A.StandardTouch, A.AdvancedTouch],
  [A.HeartAndSoul, A.TricksOfTheTrade],
  [A.HeartAndSoul, A.IntensiveSynthesis],
  [A.HeartAndSoul, A.PreciseTouch],
  [A.BasicTouch, A.StandardTouch],
  [A.Observe, A.AdvancedTouch],
  [A.BasicTouch, A.RefinedTouch],
  [A.Observe],
  // 進展
  [A.BasicSynthesis],
  [A.Veneration],
  [A.MuscleMemory],
  [A.CarefulSynthesis],
  [A.Groundwork],
  [A.PrudentSynthesis],
  [A.RapidSynthesis],
  // 品質
  [A.BasicTouch],
  [A.StandardTouch],
  [A.GreatStrides],
  [A.Innovation],
  [A.ByregotsBlessing],
  [A.PrudentTouch],
  [A.Reflect],
  [A.PreparatoryTouch],
  [A.AdvancedTouch],
  [A.TrainedFinesse],
  [A.TrainedEye],
  [A.QuickInnovation],
  [A.HastyTouch],
  [A.DaringTouch],
  // 耐久
  [A.MasterMend],
  [A.WasteNot],
  [A.WasteNot2],
  [A.Manipulation],
  [A.ImmaculateMend],
  [A.TrainedPerfection],
  // 其他
  [A.DelicateSynthesis],
  [A.StellarSteadyHand],
];

export function movesFor(s: Settings): ActionId[][] {
  return ALL_MOVES.filter((m) => m.every((a) => s.allowed[a]));
}

/** 招式的巨集行數與等待秒數 */
export function moveLines(m: ActionId[]): number {
  return m.length;
}

/**
 * 套用整個招式。成功時結果在 OUT 並回傳 true。
 * 招式結束後清除連擊狀態（開場狀態除外），宇宙穩手結束時清除「冒進」。
 */
export function applyMove(
  cp: number,
  dur: number,
  prog: number,
  qual: number,
  eff: number,
  x: number,
  move: ActionId[],
  s: Settings,
): boolean {
  for (let i = 0; i < move.length; i++) {
    if (i > 0) {
      cp = OUT.cp;
      dur = OUT.dur;
      prog = OUT.prog;
      qual = OUT.qual;
      eff = OUT.eff;
      x = OUT.x;
    }
    if (apply(cp, dur, prog, qual, eff, x, move[i], s) !== 0) return false;
  }
  let e = OUT.eff;
  if (comboOf(e) !== COMBO_BEGIN) e &= ~COMBO_M;
  if (sshActiveOf(OUT.x) === 0) e &= ~EXPEDIENCE;
  OUT.eff = e;
  return true;
}

export { COMBO_S };
