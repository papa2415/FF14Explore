/**
 * 求解器用的上下界（鬆弛問題的動態規劃表）。
 *
 * 品質上界（quality upper bound）
 *   把耐久換算成 CP（每 5 耐久 = r CP，r 取 精修/掌握/巧奪天工 中最便宜者），
 *   再把「進展」與「品質」拆成兩個獨立的背包問題：
 *     P[h][進展狀態] = 用 h 單位預算最多能推多少進展
 *     Q[h][品質狀態] = 用 h 單位預算最多能加多少品質
 *   品質上界 = 目前品質 + Q[總預算 − 完成進展所需的最少預算]
 *   拆開後兩邊都可能高估（例如儉約同時用在兩邊），因此一定是合法的上界。
 *   「儉約」不放進狀態，而是讓每個消耗耐久的技能可選擇「在儉約下使用」：耐久減半，
 *   另外攤提儉約的成本（長期儉約 98 CP / 8 步 = 每步 12.25 CP）。如此兩邊不會重複計算儉約。
 *   精密製作同時推進展與品質，品質取六成成本，進展取四成。
 *
 * 步數下界（step lower bound）
 *   忽略 CP 與耐久，計算達成剩餘品質/進展最少還要幾個技能（巨集行數）。
 *
 * 預算以 2 CP 為一單位（向下取整仍為合法上界）。
 */
import { A, ActionId } from '../sim/actions';
import {
  apply,
  durCost,
  COMBO_BEGIN,
  COMBO_S,
  comboOf,
  EXPEDIENCE,
  GS_S,
  gsOf,
  HS_ACTIVE,
  HS_AVAIL,
  INN_S,
  innOf,
  IQ_S,
  iqOf,
  manipOf,
  MM_S,
  mmOf,
  OUT,
  QI_AVAIL,
  Settings,
  sshActiveOf,
  sshChargesOf,
  TP_ACTIVE,
  TP_AVAIL,
  VEN_S,
  venOf,
  WN_S,
  wnOf,
} from '../sim/sim';

const SHARE_Q = 0.6;
const SHARE_P = 0.4;
export const SMAX = 60;
const DCAP = 12;

/** 恢復 5 點耐久的最低 CP 成本（與 Raphael 相同的估算） */
export function durabilityUnitCost(s: Settings): number {
  let cost = 100;
  const units = Math.floor(s.maxDurability / 5) - 1;
  if (s.allowed[A.MasterMend] && units > 0) cost = Math.min(cost, Math.floor(88 / Math.min(6, units)));
  if (s.allowed[A.Manipulation]) cost = Math.min(cost, Math.floor(96 / 8));
  if (s.allowed[A.ImmaculateMend] && units > 0) cost = Math.min(cost, Math.floor(112 / units));
  return cost;
}

interface Trans {
  cost: Int32Array; // 預算單位（-1 = 無法使用）
  gain: Int32Array;
  next: Int32Array;
}

export class Bounds {
  readonly r: number;
  readonly H: number;
  readonly T: number;
  private readonly s: Settings;
  private readonly qiN: number;
  private readonly hsN: number;
  private readonly sshN: number;
  private readonly tricks: boolean;
  private readonly delicate: boolean;
  private readonly delicateCost: number;
  /** 在儉約下使用一個技能所攤提的成本（CP） */
  private readonly sigma: number;

  private readonly NP: number;
  private readonly NQ: number;
  private readonly P: Int32Array; // [e * (H+1) + h]
  // 判斷進展可行性時，將精密製作的完整成本算在進展側。
  private readonly fullCostProgress: Int32Array;
  /** 依進展狀態與所需進展快取反查結果；0 表示尚未計算。 */
  private readonly progressCosts: (Uint16Array | undefined)[] = [];
  private readonly Q: Uint16Array; // [h * NQ + e]
  private readonly NQS: number;
  private readonly NPS: number;
  /** QS[(d * (SMAX+1) + s) * NQS + e]：品質側最多 s 行、恰好 d 個精密製作時的最高品質（-1 = 不可能） */
  private readonly QS: Int32Array;
  /** PS[(d * (SMAX+1) + s) * NPS + e]：進展側最多 s 行、恰好 d 個精密製作時的最高進展（-1 = 不可能） */
  private readonly PS: Int32Array;
  /** 精密製作次數的維度（0..DCAP） */
  private readonly D: number;

  constructor(s: Settings, target: number) {
    this.s = s;
    this.T = Math.min(target, s.maxQuality, 65535);
    this.r = durabilityUnitCost(s);
    this.qiN = s.allowed[A.QuickInnovation] ? 2 : 1;
    this.hsN = s.allowed[A.HeartAndSoul] ? 2 : 1;
    this.sshN = s.allowed[A.StellarSteadyHand] ? s.sshCharges * 3 + 1 : 1;
    this.tricks = s.allowed[A.HeartAndSoul] && s.allowed[A.TricksOfTheTrade];
    this.delicate = s.allowed[A.DelicateSynthesis];
    this.sigma = s.allowed[A.WasteNot2] ? 98 / 8 : s.allowed[A.WasteNot] ? 56 / 4 : Infinity;
    this.delicateCost = 32 + Math.min(2 * this.r, this.r + this.sigma);

    const maxBudget = s.maxCp + this.r * (Math.floor(s.maxDurability / 5) + 1 + 4) + (this.tricks ? 20 : 0) + 100;
    this.H = Math.floor(maxBudget / 2) + 1;

    this.NP = this.hsN * this.sshN * 5 * 6;
    this.NQ = this.qiN * this.hsN * this.sshN * 11 * 5 * 2;
    this.P = this.buildP(SHARE_P);
    this.fullCostProgress = this.delicate ? this.buildP(1) : this.P;
    this.Q = new Uint16Array(this.NQ * (this.H + 1));
    this.NQS = this.qiN * this.hsN * this.sshN * 11 * 5 * 4;
    this.NPS = this.hsN * this.sshN * 5 * 6;
    this.D = this.delicate ? DCAP + 1 : 1;
    this.QS = new Int32Array(this.D * this.NQS * (SMAX + 1));
    this.PS = new Int32Array(this.D * this.NPS * (SMAX + 1));

    this.buildQ();
    this.buildQS();
    this.buildPS();
  }

  // ---- 索引 -----------------------------------------------------------------
  private idxP(hs: number, ssh: number, ven: number, mm: number): number {
    return ((hs * this.sshN + ssh) * 5 + ven) * 6 + mm;
  }
  private idxQ(qi: number, hs: number, ssh: number, iq: number, inn: number, gs: number): number {
    return ((((qi * this.hsN + hs) * this.sshN + ssh) * 11 + iq) * 5 + inn) * 2 + gs;
  }
  private idxQS(qi: number, hs: number, ssh: number, iq: number, inn: number, gs: number): number {
    return ((((qi * this.hsN + hs) * this.sshN + ssh) * 11 + iq) * 5 + inn) * 4 + gs;
  }
  private idxPS(hs: number, ssh: number, ven: number, mm: number): number {
    return ((hs * this.sshN + ssh) * 5 + ven) * 6 + mm;
  }

  /** 鬆弛模擬用設定：CP、耐久充足、進展不會完成 */
  private relaxedSettings(): Settings {
    return { ...this.s, maxProgress: 1 << 30, maxDurability: 100, maxCp: 5000, maxQuality: 65535 };
  }

  private runMove(rs: Settings, eff: number, ssh: number, move: ActionId[]): boolean {
    const first = move[0];
    const usesSsh = first === A.RapidSynthesis || first === A.HastyTouch || first === A.DaringTouch;
    if (usesSsh && ssh === 0) return false;
    // 每次穩手最多支援三個技能。鬆弛表可自由分配剩餘次數，並略去啟動及冒進前置。
    if (first === A.DaringTouch) eff |= EXPEDIENCE;
    let cp = 5000,
      dur = 100,
      prog = 0,
      qual = 0,
      x = usesSsh ? 1 << 3 : 0;
    for (const a of move) {
      if (apply(cp, dur, prog, qual, eff, x, a, rs) !== 0) return false;
      cp = OUT.cp;
      dur = OUT.dur;
      prog = OUT.prog;
      qual = OUT.qual;
      eff = OUT.eff;
      x = OUT.x;
    }
    OUT.x = ssh - Number(usesSsh);
    return true;
  }

  private filterMoves(moves: ActionId[][]): ActionId[][] {
    return moves.filter((m) => m.every((a) => this.s.allowed[a]));
  }

  private qualityMoves(forSteps: boolean): ActionId[][] {
    const m: ActionId[][] = [
      [A.BasicTouch, A.StandardTouch, A.AdvancedTouch],
      [A.BasicTouch, A.StandardTouch],
      [A.Observe, A.AdvancedTouch],
      [A.BasicTouch, A.RefinedTouch],
      [A.HeartAndSoul, A.PreciseTouch],
      [A.BasicTouch],
      [A.StandardTouch],
      [A.AdvancedTouch],
      [A.PrudentTouch],
      [A.PreparatoryTouch],
      [A.ByregotsBlessing],
      [A.TrainedFinesse],
      [A.Innovation],
      [A.GreatStrides],
      [A.QuickInnovation],
      ...(forSteps ? [] : [[A.DelicateSynthesis]]),
      [A.HastyTouch],
      [A.DaringTouch],
    ];
    return this.filterMoves(m);
  }

  private progressMoves(forSteps: boolean): ActionId[][] {
    const m: ActionId[][] = [
      [A.BasicSynthesis],
      [A.CarefulSynthesis],
      [A.Groundwork],
      [A.PrudentSynthesis],
      [A.Veneration],
      [A.HeartAndSoul, A.IntensiveSynthesis],
      ...(forSteps ? [] : [[A.DelicateSynthesis]]),
      [A.RapidSynthesis],
    ];
    return this.filterMoves(m);
  }

  /**
   * 招式在鬆弛問題中的成本（預算單位，2 CP = 1）：
   *   min(一般使用, 在儉約下使用 + 攤提的儉約成本)；精密製作再乘上分攤比例。
   * 回傳 -1 表示無法使用。
   */
  private moveCost(rs: Settings, eff: number, x: number, move: ActionId[], share: number): number {
    if (!this.runMove(rs, eff, x, move)) return -1;
    const cpUsed = 5000 - OUT.cp;
    let best = cpUsed + this.r * Math.ceil((100 - OUT.dur) / 5);
    const durActions = move.filter((a) => durCost(a, 0) > 0).length;
    if (durActions > 0 && Number.isFinite(this.sigma) && this.runMove(rs, eff | (8 << WN_S), x, move)) {
      const wn = 5000 - OUT.cp + this.r * Math.ceil((100 - OUT.dur) / 5) + this.sigma * durActions;
      if (wn < best) best = wn;
    }
    if (move.length === 1 && move[0] === A.DelicateSynthesis) best *= share;
    return Math.floor(best / 2);
  }

  // ---- 進展背包 -------------------------------------------------------------
  private buildP(share: number): Int32Array {
    const rs = this.relaxedSettings();
    const moves = this.progressMoves(false);
    const M = moves.length;
    const NP = this.NP;
    const cost = new Int32Array(NP * M).fill(-1);
    const gain = new Int32Array(NP * M);
    const next = new Int32Array(NP * M);
    for (let hs = 0; hs < this.hsN; hs++)
      for (let ssh = 0; ssh < this.sshN; ssh++)
        for (let ven = 0; ven < 5; ven++)
          for (let mm = 0; mm < 6; mm++) {
            const e = this.idxP(hs, ssh, ven, mm);
            const eff = (ven << VEN_S) | (mm << MM_S) | (hs ? HS_AVAIL : 0);
            for (let m = 0; m < M; m++) {
              const c = this.moveCost(rs, eff, ssh, moves[m], share);
              if (c < 0) continue;
              this.runMove(rs, eff, ssh, moves[m]);
              const ne = OUT.eff;
              cost[e * M + m] = c;
              gain[e * M + m] = OUT.prog;
              next[e * M + m] = this.idxP(ne & HS_AVAIL ? 1 : 0, OUT.x, venOf(ne), mmOf(ne));
            }
          }
    const H1 = this.H + 1;
    const P = new Int32Array(NP * H1);
    const cap = this.s.maxProgress;
    for (let h = 0; h <= this.H; h++) {
      for (let e = 0; e < NP; e++) {
        let best = 0;
        const base = e * M;
        for (let m = 0; m < M; m++) {
          const c = cost[base + m];
          if (c < 0 || c > h) continue;
          const v = gain[base + m] + P[next[base + m] * H1 + h - c];
          if (v > best) best = v;
        }
        P[e * H1 + h] = best > cap ? cap : best;
      }
    }
    return P;
  }

  // ---- 品質背包 -------------------------------------------------------------
  private buildQ() {
    const rs = this.relaxedSettings();
    const moves = this.qualityMoves(false);
    const M = moves.length;
    const NQ = this.NQ;
    const tr: Trans = {
      cost: new Int32Array(NQ * M).fill(-1),
      gain: new Int32Array(NQ * M),
      next: new Int32Array(NQ * M),
    };
    for (let qi = 0; qi < this.qiN; qi++)
      for (let hs = 0; hs < this.hsN; hs++)
        for (let ssh = 0; ssh < this.sshN; ssh++)
          for (let iq = 0; iq <= 10; iq++)
            for (let inn = 0; inn < 5; inn++)
              for (let gs = 0; gs < 2; gs++) {
                const e = this.idxQ(qi, hs, ssh, iq, inn, gs);
                const eff = (iq << IQ_S) | (inn << INN_S) | ((gs ? 3 : 0) << GS_S) | (qi ? QI_AVAIL : 0) | (hs ? HS_AVAIL : 0);
                for (let m = 0; m < M; m++) {
                  const c = this.moveCost(rs, eff, ssh, moves[m], SHARE_Q);
                  if (c < 0) continue;
                  this.runMove(rs, eff, ssh, moves[m]);
                  const ne = OUT.eff;
                  tr.cost[e * M + m] = c;
                  tr.gain[e * M + m] = OUT.qual;
                  tr.next[e * M + m] = this.idxQ(
                    ne & QI_AVAIL ? 1 : 0,
                    ne & HS_AVAIL ? 1 : 0,
                    OUT.x,
                    iqOf(ne),
                    innOf(ne),
                    gsOf(ne) > 0 ? 1 : 0,
                  );
                }
              }
    const Q = this.Q;
    const cap = this.T;
    const { cost, gain, next } = tr;
    // 快速改革不花費預算，且會使 qi 變 0；qi 為最外層維度，因此依序計算即可
    for (let h = 0; h <= this.H; h++) {
      const row = h * NQ;
      for (let e = 0; e < NQ; e++) {
        let best = 0;
        const base = e * M;
        for (let m = 0; m < M; m++) {
          const c = cost[base + m];
          if (c < 0 || c > h) continue;
          const v = gain[base + m] + Q[(h - c) * NQ + next[base + m]];
          if (v > best) best = v;
        }
        Q[row + e] = best > cap ? cap : best;
      }
    }
  }

  // ---- 步數下界 -------------------------------------------------------------
  // 精密製作同時增加品質與進展，因此另外以「恰好使用 d 次」為維度：
  // 總行數 ≥ 品質側行數 + 進展側行數 − d（精密製作在兩側各算一次）。

  private stepTables(
    N: number,
    moves: ActionId[][],
    encode: (e: number) => { eff: number; x: number },
    decode: (eff: number, x: number) => number,
    value: 'qual' | 'prog',
    linesOf: (m: ActionId[]) => number,
    table: Int32Array,
    cap: number,
  ) {
    const rs = this.relaxedSettings();
    const allMoves = this.delicate ? [...moves, [A.DelicateSynthesis] as ActionId[]] : moves;
    const M = allMoves.length;
    const lines = new Int32Array(N * M).fill(-1);
    const gain = new Int32Array(N * M);
    const next = new Int32Array(N * M);
    for (let e = 0; e < N; e++) {
      const { eff, x } = encode(e);
      for (let m = 0; m < M; m++) {
        if (!this.runMove(rs, eff, x, allMoves[m])) continue;
        lines[e * M + m] = linesOf(allMoves[m]);
        gain[e * M + m] = OUT[value];
        next[e * M + m] = decode(OUT.eff, OUT.x);
      }
    }
    const S1 = SMAX + 1;
    const delM = this.delicate ? M - 1 : -1;
    for (let d = 0; d < this.D; d++) {
      const layer = d * S1;
      // s = 0：只有 d = 0 可行
      for (let e = 0; e < N; e++) table[layer * N + e] = d === 0 ? 0 : -1;
      for (let st = 1; st <= SMAX; st++) {
        for (let e = 0; e < N; e++) {
          let best = table[(layer + st - 1) * N + e];
          const base = e * M;
          for (let m = 0; m < M; m++) {
            const l = lines[base + m];
            if (l < 0 || l > st) continue;
            let prev: number;
            if (m === delM) {
              if (d === 0) continue;
              prev = table[((d - 1) * S1 + st - l) * N + next[base + m]];
            } else {
              prev = table[(layer + st - l) * N + next[base + m]];
            }
            if (prev < 0) continue;
            const v = gain[base + m] + prev;
            if (v > best) best = v;
          }
          table[(layer + st) * N + e] = best > cap ? cap : best;
        }
      }
    }
  }

  private buildQS() {
    const qsDims = this;
    this.stepTables(
      this.NQS,
      this.qualityMoves(true),
      (e) => {
        let r = e;
        const gs = r % 4;
        r = (r - gs) / 4;
        const inn = r % 5;
        r = (r - inn) / 5;
        const iq = r % 11;
        r = (r - iq) / 11;
        const ssh = r % qsDims.sshN;
        r = (r - ssh) / qsDims.sshN;
        const hs = r % qsDims.hsN;
        const qi = (r - hs) / qsDims.hsN;
        return {
          eff: (iq << IQ_S) | (inn << INN_S) | (gs << GS_S) | (qi ? QI_AVAIL : 0) | (hs ? HS_AVAIL : 0),
          x: ssh,
        };
      },
      (ne, x) =>
        this.idxQS(ne & QI_AVAIL ? 1 : 0, ne & HS_AVAIL ? 1 : 0, x, iqOf(ne), innOf(ne), gsOf(ne)),
      'qual',
      (m) => m.length,
      this.QS,
      this.T,
    );
  }

  private buildPS() {
    const dims = this;
    this.stepTables(
      this.NPS,
      this.progressMoves(true),
      (e) => {
        let r = e;
        const mm = r % 6;
        r = (r - mm) / 6;
        const ven = r % 5;
        r = (r - ven) / 5;
        const ssh = r % dims.sshN;
        const hs = (r - ssh) / dims.sshN;
        return { eff: (ven << VEN_S) | (mm << MM_S) | (hs ? HS_AVAIL : 0), x: ssh };
      },
      (ne, x) => this.idxPS(ne & HS_AVAIL ? 1 : 0, x, venOf(ne), mmOf(ne)),
      'prog',
      (m) => m.length,
      this.PS,
      this.s.maxProgress,
    );
  }

  // ---- 查詢 -----------------------------------------------------------------

  /** 狀態的等效預算（CP + 換算成 CP 的耐久） */
  budget(cp: number, dur: number, eff: number): number {
    let units = Math.floor(dur / 5) + 1 + manipOf(eff);
    if (eff & (TP_AVAIL | TP_ACTIVE)) units += 4;
    let b = cp + this.r * units;
    if (this.tricks && eff & (HS_AVAIL | HS_ACTIVE)) b += 20;
    // 已生效的儉約：剩餘步數的攤提成本已付過
    const wn = wnOf(eff);
    if (wn && Number.isFinite(this.sigma)) b += wn * this.sigma;
    return Math.floor(b);
  }

  private sshUnits(x: number): number {
    const v = sshChargesOf(x) * 3 + sshActiveOf(x);
    return v < this.sshN ? v : this.sshN - 1;
  }

  get maxProgress(): number {
    return this.s.maxProgress;
  }

  /** 鬆弛問題下此狀態最多還能推多少進展（上界） */
  relaxedMaxProgress(cp: number, dur: number, eff: number, x: number): number {
    const B = this.budget(cp, dur, eff);
    const h = Math.min(this.H, Math.floor(B / 2));
    const hs = this.hsN > 1 && eff & (HS_AVAIL | HS_ACTIVE) ? 1 : 0;
    const e = this.idxP(hs, this.sshUnits(x), venOf(eff), mmOf(eff));
    return this.fullCostProgress[e * (this.H + 1) + h];
  }

  /** 完成剩餘進展所需最少預算單位；-1 = 無法完成 */
  private minProgressBudget(need: number, e: number): number {
    if (need <= 0) return 0;
    const costs = (this.progressCosts[e] ??= new Uint16Array(this.s.maxProgress + 1));
    const cached = costs[need];
    if (cached) return cached - 2;
    const H1 = this.H + 1;
    const base = e * H1;
    const P = this.P;
    if (P[base + this.H] < need) {
      costs[need] = 1;
      return -1;
    }
    let lo = 0,
      hi = this.H;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (P[base + mid] >= need) hi = mid;
      else lo = mid + 1;
    }
    costs[need] = lo + 2;
    return lo;
  }

  /**
   * 品質上界（已封頂於目標品質）。回傳 -1 表示無法完成進展。
   */
  /** 上一次 qualityUB 計算時，完成進展後剩餘的預算（CP），用來判斷是否需要進一步檢查 */
  lastMargin = 0;

  qualityUB(cp: number, dur: number, prog: number, qual: number, eff: number, x: number): number {
    const T = this.T;
    if (comboOf(eff) === COMBO_BEGIN) {
      this.lastMargin = 1 << 20;
      return T; // 開場狀態不剪枝（還能用 坯料製作/閒靜）
    }
    const B = this.budget(cp, dur, eff);
    const hTot = Math.floor(B / 2);
    const hs = this.hsN > 1 && eff & (HS_AVAIL | HS_ACTIVE) ? 1 : 0;
    const ssh = this.sshUnits(x);
    const ep = this.idxP(hs, ssh, venOf(eff), mmOf(eff));
    const need = this.s.maxProgress - prog;
    const maxProgress = this.fullCostProgress[ep * (this.H + 1) + Math.min(this.H, hTot)];
    if (maxProgress < need) return -1;
    const hp = this.minProgressBudget(need, ep);
    if (hp < 0 || hp > hTot) return -1;
    this.lastMargin = (hTot - hp) * 2;
    if (qual >= T) return T;
    const hq = hTot - hp > this.H ? this.H : hTot - hp;
    const qi = this.qiN > 1 && eff & QI_AVAIL ? 1 : 0;
    const e = this.idxQ(qi, hs, ssh, iqOf(eff), innOf(eff), gsOf(eff) > 0 ? 1 : 0);
    const q = qual + this.Q[hq * this.NQ + e];
    return q > T ? T : q;
  }

  /** 在第 d 層表中找出達到 need 所需的最少行數（找不到回傳 SMAX+1） */
  private minLines(table: Int32Array, N: number, d: number, e: number, need: number): number {
    const S1 = SMAX + 1;
    const base = d * S1;
    if (need < 0) need = 0;
    if (table[(base + SMAX) * N + e] < need) return SMAX + 1;
    let lo = 0,
      hi = SMAX;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (table[(base + mid) * N + e] >= need) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  /** 從此狀態起，達成 needQ 品質並完成進展最少還需要幾行巨集 */
  stepLB(cp: number, dur: number, prog: number, _qual: number, eff: number, x: number, needQ: number): number {
    if (comboOf(eff) === COMBO_BEGIN) return 1;
    const qi = this.qiN > 1 && eff & QI_AVAIL ? 1 : 0;
    const hs = this.hsN > 1 && eff & (HS_AVAIL | HS_ACTIVE) ? 1 : 0;
    const ssh = this.sshUnits(x);
    const eq = this.idxQS(qi, hs, ssh, iqOf(eff), innOf(eff), gsOf(eff));
    const ep = this.idxPS(hs, ssh, venOf(eff), mmOf(eff));
    const needP = this.s.maxProgress - prog;
    let best = this.minLines(this.QS, this.NQS, 0, eq, needQ) + this.minLines(this.PS, this.NPS, 0, ep, needP);
    if (this.delicate) {
      const dmax = Math.floor(this.budget(cp, dur, eff) / this.delicateCost);
      const top = Math.min(dmax, DCAP);
      for (let d = 1; d <= top && d < best; d++) {
        const progressLines = this.minLines(this.PS, this.NPS, d, ep, needP);
        if (progressLines >= best) continue;
        const v = this.minLines(this.QS, this.NQS, d, eq, needQ) + progressLines - d;
        if (v < best) best = v;
      }
      // 精密製作超過 DCAP 次時，光是這些行數就至少 DCAP+1 行
      if (dmax > DCAP && DCAP + 1 < best) best = DCAP + 1;
    }
    return best < 1 ? 1 : best;
  }

  /** 供除錯：表格大小 */
  get stats() {
    return { r: this.r, H: this.H, NP: this.NP, NQ: this.NQ, cells: this.NQ * (this.H + 1) };
  }
}

export { COMBO_S };
