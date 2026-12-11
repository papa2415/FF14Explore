/**
 * 進展可行性檢查：只看進展與耐久相關技能，並限制每次分支定界搜尋的節點數。
 *
 * - 以鬆弛表（Bounds.relaxedMaxProgress）作為上界剪枝
 * - 記錄每個狀態「已證明做得到的需求」與「已證明做不到的需求」，避免重複搜尋
 */
import { A, ActionId } from '../sim/actions';
import {
  HS_ACTIVE,
  HS_AVAIL,
  MANIP_M,
  MM_M,
  OUT,
  Settings,
  TP_ACTIVE,
  TP_AVAIL,
  VEN_M,
  WN_M,
  tick,
} from '../sim/sim';
import type { Bounds } from './bounds';
import { applyMove } from './moves';

const PROG_MASK = VEN_M | MM_M | WN_M | MANIP_M | TP_AVAIL | TP_ACTIVE | HS_AVAIL | HS_ACTIVE | (3 << 23);
const MAX_VISITS = 512;
const MAX_CACHE_ENTRIES = 250_000;

export class FinishSolver {
  private readonly s: Settings;
  private readonly moves: ActionId[][];
  /** 已證明做得到的最大需求 */
  private readonly ok = new Map<number, number>();
  /** 已證明做不到的最小需求 */
  private readonly fail = new Map<number, number>();
  private readonly bounds: Bounds;
  private visitsRemaining = 0;

  constructor(s: Settings, bounds: Bounds) {
    // 進展上限設為極大，避免模擬器提早判定完成；完成與否由這裡自行判斷
    this.s = { ...s, maxProgress: 1 << 30 };
    this.bounds = bounds;
    const all: ActionId[][] = [
      [A.MuscleMemory],
      [A.Veneration],
      [A.Groundwork],
      [A.CarefulSynthesis],
      [A.DelicateSynthesis],
      [A.PrudentSynthesis],
      [A.BasicSynthesis],
      [A.StellarSteadyHand],
      [A.RapidSynthesis],
      [A.HeartAndSoul, A.IntensiveSynthesis],
      [A.TrainedPerfection],
      [A.WasteNot2],
      [A.WasteNot],
      [A.Manipulation],
      [A.ImmaculateMend],
      [A.MasterMend],
      [A.HeartAndSoul, A.TricksOfTheTrade],
    ];
    this.moves = all.filter((m) => m.every((a) => s.allowed[a]));
  }

  get size() {
    return this.ok.size + this.fail.size;
  }

  canFinish(cp: number, dur: number, prog: number, eff: number, x: number): boolean {
    this.visitsRemaining = MAX_VISITS;
    // 子搜尋用完預算時仍讓主搜尋展開此狀態。
    return this.reach(cp, dur, eff, x, this.bounds.maxProgress - prog) !== false;
  }

  /** 從此狀態能否再推進至少 need 的進展 */
  private reach(cp: number, dur: number, eff: number, x: number, need: number): boolean | undefined {
    if (need <= 0) return true;
    eff &= PROG_MASK;
    const key = ((cp * 128 + dur) * 33554432 + (eff >>> 4)) * 32 + x;
    const okv = this.ok.get(key);
    if (okv !== undefined && okv >= need) return true;
    const fv = this.fail.get(key);
    if (fv !== undefined && fv <= need) return false;
    if (this.visitsRemaining-- <= 0) return undefined;
    const cache = this.size < MAX_CACHE_ENTRIES;
    if (this.bounds.relaxedMaxProgress(cp, dur, eff, x) < need) {
      if (cache) this.fail.set(key, need);
      return false;
    }
    const moves = this.moves;
    for (let i = 0; i < moves.length; i++) {
      if (!applyMove(cp, dur, 0, 0, eff, x, moves[i], this.s)) continue;
      const gain = OUT.prog;
      if (gain >= need) {
        if (cache) this.ok.set(key, need);
        return true;
      }
      if (OUT.dur <= 0) continue;
      const reachable = this.reach(OUT.cp, OUT.dur, OUT.eff, OUT.x, need - gain);
      if (reachable === undefined) return undefined;
      if (reachable) {
        if (cache) this.ok.set(key, need);
        return true;
      }
    }
    // 其他技能可能讓掌握再回復一次耐久，或讓儉約消退以接儉約製作。
    // 允許免費經過一步，避免剪掉這類路徑。
    if (eff & (MANIP_M | WN_M)) {
      const nextDur = eff & MANIP_M ? Math.min(this.s.maxDurability, dur + 5) : dur;
      const reachable = this.reach(cp, nextDur, tick(eff), x, need);
      if (reachable === undefined) return undefined;
      if (reachable) {
        if (cache) this.ok.set(key, need);
        return true;
      }
    }
    if (cache) this.fail.set(key, need);
    return false;
  }
}
