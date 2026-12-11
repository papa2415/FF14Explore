/**
 * 巨集求解器：最佳優先搜尋（best-first / A*）＋上下界剪枝＋支配剪枝。
 *
 * 目標（依序）：
 *   1. 完成進展並最大化配方上限內的品質
 *   2. 巨集行數最少
 *   3. 總等待秒數最少
 *
 * 搜尋順序依 (品質上界, −步數下界, −秒數下界, 已走步數)；
 * 當彈出的節點分數不可能優於目前最佳解時，即證明最佳解為最佳。
 * 佇列的記憶體用量到達門檻時，以深度優先繼續檢查尚未展開的節點。
 */
import { A, ActionId, defaultWait } from '../sim/actions';
import {
  COMBO_BEGIN,
  comboOf,
  initialState,
  manipOf,
  OUT,
  Settings,
  simulate,
  SimState,
  TP_ACTIVE,
  TP_AVAIL,
  wnOf,
} from '../sim/sim';
import { Bounds } from './bounds';
import { FinishSolver } from './finish';
import { applyMove, movesFor } from './moves';
import { seedRotations } from './seedRotations';

/** 鬆弛後的剩餘預算低於此值時，再做一次進展可行性檢查 */
const EXACT_FINISH_MARGIN = 160;
/** 最佳優先搜尋可使用的時間比例（初始解尚未滿品質 / 已滿品質） */
const EXACT_TIME_SHARE = 0.35;
const EXACT_TIME_SHARE_REACHABLE = 0.7;
const FRONTIER_LIMIT = 2_097_088;
const DEPTH_CACHE_LIMIT = 131_072;

type BeamProfile = 'quality' | 'durability' | 'diverse' | 'combos';

export interface SolveOptions {
  /**
   * 總計算時間上限。省略時持續搜尋，直到證明最佳或無解。
   * 時間內無法證明時，回傳目前找到最好的巨集（optimal = false）。
   */
  timeLimitMs?: number;
  /** 額外的起始巨集（例如上次未證明最佳的結果），驗證可完成後當作初始解 */
  seeds?: readonly ActionId[][];
  /** 最佳優先搜尋可儲存的節點數，使用完後以深度優先繼續。 */
  frontierLimit?: number;
  /** 進度回報（大約每 100ms 一次） */
  onProgress?: (p: SolveProgress) => void;
}

export interface SolveProgress {
  nodes: number;
  elapsedMs: number;
  bestQuality: number;
  bestSteps: number;
  upperBound: number;
}

export interface SolveResult {
  actions: ActionId[];
  final: SimState;
  quality: number;
  steps: number;
  seconds: number;
  /** 是否已完成證明，包含確定無解的情況。 */
  optimal: boolean;
  nodes: number;
  elapsedMs: number;
  /** 初始狀態的品質上界（達不到目標時可參考） */
  upperBound: number;
}

interface Incumbent {
  q: number;
  steps: number;
  secs: number;
  actions: ActionId[];
}

interface SearchNode extends SimState {
  g: number;
  secs: number;
}

interface SearchChild extends SearchNode {
  priority: number;
  move: number;
}

interface DepthNode extends SearchChild {
  parent: DepthNode | null;
}

type PathCost = Pick<SearchNode, 'g' | 'secs'>;
type DepthCacheEntry = Pick<SearchNode, 'cp' | 'dur' | 'qual'> & PathCost;

function dominates(a: DepthCacheEntry, b: DepthCacheEntry): boolean {
  return a.cp >= b.cp && a.dur >= b.dur && a.qual >= b.qual &&
    (a.g < b.g || (a.g === b.g && a.secs <= b.secs));
}

class NodeStore {
  cap = 0;
  size = 0;
  cp = new Uint16Array(0);
  dur = new Uint8Array(0);
  prog = new Uint16Array(0);
  qual = new Uint16Array(0);
  eff = new Int32Array(0);
  x = new Uint8Array(0);
  g = new Uint32Array(0);
  secs = new Uint32Array(0);
  parent = new Int32Array(0);
  move = new Uint8Array(0);
  dead = new Uint8Array(0);

  constructor(initial = 1 << 16) {
    this.grow(initial);
  }

  private grow(n: number) {
    const g = <T extends Uint8Array | Uint16Array | Uint32Array | Int32Array>(a: T, C: new (n: number) => T): T => {
      const b = new C(n);
      b.set(a);
      return b;
    };
    this.cp = g(this.cp, Uint16Array);
    this.dur = g(this.dur, Uint8Array);
    this.prog = g(this.prog, Uint16Array);
    this.qual = g(this.qual, Uint16Array);
    this.eff = g(this.eff, Int32Array);
    this.x = g(this.x, Uint8Array);
    this.g = g(this.g, Uint32Array);
    this.secs = g(this.secs, Uint32Array);
    this.parent = g(this.parent, Int32Array);
    this.move = g(this.move, Uint8Array);
    this.dead = g(this.dead, Uint8Array);
    this.cap = n;
  }

  add(cp: number, dur: number, prog: number, qual: number, eff: number, x: number, g: number, secs: number, parent: number, move: number): number {
    if (this.size === this.cap) this.grow(this.cap * 2);
    const i = this.size++;
    this.cp[i] = cp;
    this.dur[i] = dur;
    this.prog[i] = prog;
    this.qual[i] = qual;
    this.eff[i] = eff;
    this.x[i] = x;
    this.g[i] = g;
    this.secs[i] = secs;
    this.parent[i] = parent;
    this.move[i] = move;
    return i;
  }

  get(id: number): SearchNode {
    return {
      cp: this.cp[id],
      dur: this.dur[id],
      prog: this.prog[id],
      qual: this.qual[id],
      eff: this.eff[id],
      x: this.x[id],
      g: this.g[id],
      secs: this.secs[id],
    };
  }
}

/** 以 Float64 為鍵的二元最大堆積 */
class MaxHeap {
  keys = new Float64Array(1 << 16);
  ids = new Int32Array(1 << 16);
  size = 0;

  push(key: number, id: number) {
    if (this.size === this.keys.length) {
      const k = new Float64Array(this.size * 2);
      k.set(this.keys);
      this.keys = k;
      const d = new Int32Array(this.size * 2);
      d.set(this.ids);
      this.ids = d;
    }
    let i = this.size++;
    const keys = this.keys,
      ids = this.ids;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] >= key) break;
      keys[i] = keys[p];
      ids[i] = ids[p];
      i = p;
    }
    keys[i] = key;
    ids[i] = id;
  }

  topKey(): number {
    return this.keys[0];
  }

  pop(): number {
    const keys = this.keys,
      ids = this.ids;
    const top = ids[0];
    const n = --this.size;
    if (n > 0) {
      const key = keys[n],
        id = ids[n];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] > keys[c]) c++;
        if (keys[c] <= key) break;
        keys[i] = keys[c];
        ids[i] = ids[c];
        i = c;
      }
      keys[i] = key;
      ids[i] = id;
    }
    return top;
  }
}

const P_UB = 2 ** 24; // 品質上界（16 bit）→ 乘數
const P_F = 2 ** 16; // 255 − 步數下界（8 bit）
const P_T = 2 ** 6; // 1023 − 秒數下界（10 bit）；最低 6 bit 為已走步數

function scoreKey(ub: number, f: number, tlb: number, g: number): number {
  return ub * P_UB + (255 - Math.min(f, 255)) * P_F + (1023 - Math.min(tlb, 1023)) * P_T + Math.min(g, 63);
}

function better(q1: number, s1: number, t1: number, q2: number, s2: number, t2: number): boolean {
  if (q1 !== q2) return q1 > q2;
  if (s1 !== s2) return s1 < s2;
  return t1 < t2;
}

export function solve(settings: Settings, opts: SolveOptions = {}): SolveResult {
  const t0 = Date.now();
  const timeLimit = opts.timeLimitMs ?? Infinity;
  const frontierLimit = opts.frontierLimit ?? FRONTIER_LIMIT;
  const bounds = new Bounds(settings, settings.maxQuality);
  const finish = new FinishSolver(settings, bounds);
  const T = bounds.T;
  const moves = movesFor(settings);
  const M = moves.length;
  const mLines = moves.map((m) => m.length);
  const mSecs = moves.map((m) => m.reduce<number>((t, a) => t + defaultWait(a), 0));

  const root = initialState(settings);
  const maxProg = settings.maxProgress;

  // ---- 驗證起始巨集，再用光束搜尋改進初始解 --------------------------------
  const deadline = t0 + timeLimit;
  const seedDeadline = Math.min(deadline, Date.now() + Math.min(1500, timeLimit * 0.15));
  let best: Incumbent | null = null;
  for (const rotation of [...seedRotations, ...(opts.seeds ?? [])]) {
    const { steps } = simulate(rotation, settings);
    const end = steps.findIndex(({ error, state }) => error !== 0 || state.prog >= maxProg);
    if (end < 0 || steps[end].error) continue;
    const actions = rotation.slice(0, end + 1);
    const secs = actions.reduce<number>((total, action) => total + defaultWait(action), 0);
    const q = Math.min(steps[end].state.qual, T);
    if (!best || better(q, actions.length, secs, best.q, best.steps, best.secs)) {
      best = { q, steps: actions.length, secs, actions };
    }
  }
  best = beamSearch(settings, bounds, moves, 256, seedDeadline, 'durability', best);
  best = beamSearch(settings, bounds, moves, 256, seedDeadline, 'quality', best);
  // 根節點的品質上界
  let rootUB = 0;
  for (let m = 0; m < M; m++) {
    if (!applyMove(root.cp, root.dur, root.prog, root.qual, root.eff, root.x, moves[m], settings)) continue;
    const q = OUT.qual > T ? T : OUT.qual;
    const ub = OUT.prog >= maxProg ? q : bounds.qualityUB(OUT.cp, OUT.dur, OUT.prog, q, OUT.eff, OUT.x);
    if (ub > rootUB) rootUB = ub;
  }
  // 最佳優先搜尋只用一部分時間；若無法在時限內證明最佳，剩下時間改跑較寬的光束搜尋。
  // 品質已到上限時，給精確搜尋較多時間尋找或證明最短的巨集。
  const exactDeadline = t0 + timeLimit * (best?.q === T ? EXACT_TIME_SHARE_REACHABLE : EXACT_TIME_SHARE);

  // ---- 最佳優先搜尋 -----------------------------------------------------------
  const nodes = new NodeStore();
  const heap = new MaxHeap();
  const dom = new Map<number, number[]>();

  const rootId = nodes.add(root.cp, root.dur, root.prog, root.qual, root.eff, root.x, 0, 0, -1, 255);
  heap.push(scoreKey(T, 1, 0, 0), rootId);

  let expanded = 0;
  let optimal = true;
  let lastReport = t0;
  const pathTo = (id: number): ActionId[] => {
    const ms: number[] = [];
    while (id > 0) {
      ms.push(nodes.move[id]);
      id = nodes.parent[id];
    }
    ms.reverse();
    return ms.flatMap((m) => moves[m]);
  };

  // 進展與效果相同時，資源至少一樣多且路徑較短的節點可取代另一節點。
  const domKey = (prog: number, eff: number, x: number) => (prog * 2147483648 + (eff & 0x7fffffff)) * 32 + x;
  const dominated = (cp: number, dur: number, prog: number, qual: number, eff: number, x: number, g: number, secs: number): boolean => {
    const list = dom.get(domKey(prog, eff, x));
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (
        nodes.cp[o] >= cp &&
        nodes.dur[o] >= dur &&
        nodes.qual[o] >= qual &&
        (nodes.g[o] < g || (nodes.g[o] === g && nodes.secs[o] <= secs))
      )
        return true;
    }
    return false;
  };
  const register = (id: number) => {
    const key = domKey(nodes.prog[id], nodes.eff[id], nodes.x[id]);
    const list = dom.get(key);
    if (!list) {
      dom.set(key, [id]);
      return;
    }
    const cp = nodes.cp[id],
      dur = nodes.dur[id],
      qual = nodes.qual[id],
      g = nodes.g[id],
      secs = nodes.secs[id];
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (
        nodes.cp[o] <= cp &&
        nodes.dur[o] <= dur &&
        nodes.qual[o] <= qual &&
        (nodes.g[o] > g || (nodes.g[o] === g && nodes.secs[o] >= secs))
      ) {
        nodes.dead[o] = 1;
      } else {
        list[w++] = o;
      }
    }
    list.length = w;
    list.push(id);
  };

  const canImprove = (priority: number): boolean => {
    if (!best) return true;
    const ub = Math.floor(priority / P_UB);
    const f = 255 - Math.floor((priority % P_UB) / P_F);
    const tlb = 1023 - Math.floor((priority % P_F) / P_T);
    return better(ub, f, tlb, best.q, best.steps, best.secs);
  };

  const reportAndCheckDeadline = (priority: number): boolean => {
    expanded++;
    if ((expanded & 255) !== 1) return true;
    const now = Date.now();
    if (now > exactDeadline) return false;
    if (opts.onProgress && now - lastReport > 100) {
      lastReport = now;
      opts.onProgress({
        nodes: expanded,
        elapsedMs: now - t0,
        bestQuality: best?.q ?? 0,
        bestSteps: best?.steps ?? 0,
        upperBound: Math.floor(priority / P_UB),
      });
    }
    return true;
  };

  const expand = (node: SearchNode, getPath: () => ActionId[], addChild: (child: SearchChild) => void) => {
    const { cp, dur, prog, qual, eff, x, g, secs } = node;
    for (let m = 0; m < M; m++) {
      if (!applyMove(cp, dur, prog, qual, eff, x, moves[m], settings)) continue;
      const ng = g + mLines[m];
      const ns = secs + mSecs[m];
      const nq = Math.min(OUT.qual, T);
      if (OUT.prog >= maxProg) {
        if (!best || better(nq, ng, ns, best.q, best.steps, best.secs)) {
          best = { q: nq, steps: ng, secs: ns, actions: [...getPath(), ...moves[m]] };
        }
        continue;
      }
      if (OUT.dur <= 0) continue;
      const ncp = OUT.cp;
      const nd = OUT.dur;
      const np = OUT.prog;
      const ne = OUT.eff;
      const nx = OUT.x;
      const ub = bounds.qualityUB(ncp, nd, np, nq, ne, nx);
      if (ub < 0 || (best && ub < best.q)) continue;
      const h = bounds.stepLB(ncp, nd, np, nq, ne, nx, ub - nq);
      const f = ng + h;
      const tlb = ns + 2 * h;
      if (best && !better(ub, f, tlb, best.q, best.steps, best.secs)) continue;
      if (dominated(ncp, nd, np, nq, ne, nx, ng, ns)) continue;
      if (bounds.lastMargin < EXACT_FINISH_MARGIN && !finish.canFinish(ncp, nd, np, ne, nx)) continue;
      addChild({ cp: ncp, dur: nd, prog: np, qual: nq, eff: ne, x: nx, g: ng, secs: ns, priority: scoreKey(ub, f, tlb, ng), move: m });
    }
  };

  // 深度優先只保留正在走的路徑、兄弟節點和可清除的去重快取。
  // 原本佇列裡的候選會逐一展開，因此切換時保留完整的搜尋範圍。
  const depthCache = new Map<number, DepthCacheEntry[]>();
  let depthCacheSize = 0;

  const alreadyExplored = (node: SearchNode): boolean => {
    const { cp, dur, prog, qual, eff, x, g, secs } = node;
    const key = domKey(prog, eff, x);
    let bucket = depthCache.get(key);
    if (bucket?.some((entry) => dominates(entry, node))) return true;
    if (depthCacheSize >= DEPTH_CACHE_LIMIT) {
      depthCache.clear();
      depthCacheSize = 0;
      bucket = undefined;
    }
    const entry = { cp, dur, qual, g, secs };
    const remaining = bucket?.filter((existing) => !dominates(entry, existing)) ?? [];
    depthCacheSize += remaining.length + 1 - (bucket?.length ?? 0);
    remaining.push(entry);
    depthCache.set(key, remaining);
    return false;
  };

  const searchDepthFirst = (id: number, priority: number): boolean => {
    const stack: DepthNode[] = [{ ...nodes.get(id), priority, move: -1, parent: null }];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (!canImprove(node.priority) || alreadyExplored(node)) continue;
      if (!reportAndCheckDeadline(priority)) return false;

      const children: DepthNode[] = [];
      expand(node, () => {
        const suffix: number[] = [];
        for (let n = node; n.parent; n = n.parent) suffix.push(n.move);
        return [...pathTo(id), ...suffix.reverse().flatMap((m) => moves[m])];
      }, (child) => children.push({ ...child, parent: node }));
      children.sort((a, b) => a.priority - b.priority);
      for (const child of children) stack.push(child);
    }
    return true;
  };

  while (heap.size > 0) {
    const priority = heap.topKey();
    if (!canImprove(priority)) break;
    const id = heap.pop();
    if (nodes.dead[id]) continue;

    if (nodes.size >= frontierLimit) {
      if (searchDepthFirst(id, priority)) continue;
      optimal = false;
      break;
    }
    if (!reportAndCheckDeadline(priority)) {
      optimal = false;
      break;
    }

    expand(nodes.get(id), () => pathTo(id), (child) => {
      const { cp, dur, prog, qual, eff, x, g, secs, move, priority } = child;
      const cid = nodes.add(cp, dur, prog, qual, eff, x, g, secs, id, move);
      register(cid);
      heap.push(priority, cid);
    });
  }

  // ---- 未證明最佳：用剩餘時間跑不同設定的光束搜尋，取最好的結果 ---------------
  if (!optimal) {
    const portfolio: [number, BeamProfile][] = [
      [1024, 'durability'],
      [1024, 'combos'],
      [4096, 'diverse'],
      [4096, 'quality'],
      [4096, 'durability'],
      [12000, 'diverse'],
      [12000, 'quality'],
    ];
    for (const [w, profile] of portfolio) {
      if (Date.now() > deadline) break;
      best = beamSearch(settings, bounds, moves, w, deadline, profile, best);
      opts.onProgress?.({
        nodes: expanded,
        elapsedMs: Date.now() - t0,
        bestQuality: best?.q ?? 0,
        bestSteps: best?.steps ?? 0,
        upperBound: rootUB,
      });
    }
  }

  if (!best) {
    return {
      actions: [],
      final: root,
      quality: 0,
      steps: 0,
      seconds: 0,
      optimal,
      nodes: expanded,
      elapsedMs: Date.now() - t0,
      upperBound: rootUB,
    };
  }
  const sim = simulate(best.actions, settings);
  return {
    actions: best.actions,
    final: sim.final,
    quality: sim.final.qual,
    steps: best.actions.length,
    seconds: best.actions.reduce<number>((t, a) => t + defaultWait(a), 0),
    optimal,
    nodes: expanded,
    elapsedMs: Date.now() - t0,
    upperBound: Math.max(rootUB, sim.final.qual),
  };
}

/**
 * 光束搜尋：依「已用行數」分層，每層只保留評分最高的 width 個狀態（同狀態去重、支配者優先）。
 * 用來快速取得不錯的解，作為最佳優先搜尋的下界，或在困難配方上作為主要結果。
 */
function beamSearch(
  settings: Settings,
  bounds: Bounds,
  moves: ActionId[][],
  width: number,
  deadline: number,
  profile: BeamProfile,
  best: Incumbent | null = null,
): Incumbent | null {
  const T = bounds.T;
  const maxProg = settings.maxProgress;
  interface B {
    cp: number;
    dur: number;
    prog: number;
    qual: number;
    eff: number;
    x: number;
    g: number;
    secs: number;
    parent: B | null;
    move: number;
    opener: number;
    key: number;
  }
  const root = initialState(settings);
  const prioritizeDurability = profile === 'durability';
  const diversify = profile === 'diverse';
  const layers: B[][] = [];
  layers[0] = [{ ...root, g: 0, secs: 0, parent: null, move: -1, opener: 0, key: 0 }];
  const mSecs = moves.map((m) => m.reduce<number>((t, a) => t + defaultWait(a), 0));
  const MAX_LINES = 90;
  for (let g = 0; g <= MAX_LINES; g++) {
    const cand = layers[g];
    if (!cand || !cand.length) continue;
    if (Date.now() > deadline) break;
    layers[g] = [];
    // 去重與支配：同 (進展, 效果, 穩手) 下保留 CP/耐久/品質不被支配者
    cand.sort((a, b) => b.key - a.key);
    const groups = new Map<number, B[]>();
    const beam: B[] = [];
    // 每個開場與進展區間都有名額，避免所有保留路線同時把進展留到最後。
    const progressBuckets = diversify ? new Uint16Array(30) : null;
    for (const c of cand) {
      if (beam.length >= width) break;
      const bucket = c.opener * 10 + Math.floor((10 * c.prog) / maxProg);
      if (progressBuckets && progressBuckets[bucket] >= width / 5) continue;
      const k = (c.prog * 2147483648 + (c.eff & 0x7fffffff)) * 32 + c.x;
      const list = groups.get(k);
      if (list) {
        if (list.some((o) => o.cp >= c.cp && o.dur >= c.dur && o.qual >= c.qual &&
          (o.g < c.g || (o.g === c.g && o.secs <= c.secs)))) continue;
        list.push(c);
      } else groups.set(k, [c]);
      beam.push(c);
      if (progressBuckets) progressBuckets[bucket]++;
    }
    for (const b of beam) {
      if (Date.now() > deadline) return best;
      for (let m = 0; m < moves.length; m++) {
        if (!applyMove(b.cp, b.dur, b.prog, b.qual, b.eff, b.x, moves[m], settings)) continue;
        const move = moves[m];
        const ng = b.g + move.length;
        const secs = b.secs + mSecs[m];
        const q = OUT.qual > T ? T : OUT.qual;
        if (OUT.prog >= maxProg) {
          if (!best || better(q, ng, secs, best.q, best.steps, best.secs)) {
            const path = [m];
            for (let node = b; node.parent; node = node.parent) path.push(node.move);
            best = { q, steps: ng, secs, actions: path.reverse().flatMap((i) => moves[i]) };
          }
          continue;
        }
        if (OUT.dur <= 0 || ng > MAX_LINES) continue;
        const layer = profile === 'combos' ? g + 1 : ng;
        const { cp, dur, prog, eff, x } = OUT;
        const ub = bounds.qualityUB(cp, dur, prog, q, eff, x);
        if (ub < 0) continue;
        if (best && (ub < best.q || (ub === best.q && ng >= best.steps))) continue;
        const h = bounds.stepLB(cp, dur, prog, q, eff, x, ub - q);
        if (best && !better(ub, ng + h, secs + 2 * h, best.q, best.steps, best.secs)) continue;
        const begin = comboOf(eff) === COMBO_BEGIN ? 1 : 0;
        let f = ng + h;
        let tie = q;
        if (prioritizeDurability) {
          // 光束排序也估算維持耐久所需的額外行數，保留先開掌握／儉約再集中輸出的路線。
          const available = dur + Math.min(h, manipOf(eff)) * 5 + Math.min(h, wnOf(eff)) * 8 +
            (eff & (TP_ACTIVE | TP_AVAIL) ? 20 : 0);
          const shortage = Math.max(0, h * 15 - available);
          f += Math.ceil(shortage / Math.max(30, settings.maxDurability - 5));
          tie = Math.min(65535, available * 8 + cp);
        }
        (layers[layer] ??= []).push({
          cp,
          dur,
          prog,
          qual: q,
          eff,
          x,
          g: ng,
          secs,
          parent: b,
          move: m,
          opener: b.g ? b.opener : move[0] === A.MuscleMemory ? 1 : move[0] === A.Reflect ? 2 : 0,
          key: ((ub * 256 + (255 - Math.min(f, 255))) * 65536 + tie) * 2 + begin,
        });
      }
    }
  }
  return best;
}
