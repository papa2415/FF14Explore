/**
 * 由配方與職業素質建立模擬設定。
 * 改寫自 Raphael（https://github.com/KonaeAkira/raphael-rs，Apache-2.0）的 get_game_settings，已轉為 TypeScript 並修改。
 */
import type { Consumable, GameData, MissionRecipe, RecipeLevel } from '../data/types';
import { A, ACTION_COUNT, LEVEL } from './actions';
import type { Settings } from './sim';

export interface CrafterStats {
  level: number;
  craftsmanship: number;
  control: number;
  cp: number;
  /** 是否套用專家之證的素質加成 */
  specialist: boolean;
  /** 是否已學會「掌握」（65 級職業任務）；false 時求解不使用掌握 */
  manipulation: boolean;
}

export interface Buffs {
  meal?: { item: Consumable; hq: boolean } | null;
  potion?: { item: Consumable; hq: boolean } | null;
}

export interface RecipeSetup {
  settings: Settings;
  rlvl: number;
  record: RecipeLevel;
  /** 加上專家之證、食物與藥水後的實際素質 */
  effective: { craftsmanship: number; control: number; cp: number };
  maxCollectability: number;
  /** 收藏價值門檻（實際數值） */
  collectability: [number, number, number] | null;
}

function bonus(base: number, c: { item: Consumable; hq: boolean } | null | undefined, key: 'cms' | 'ctl' | 'cp'): number {
  if (!c) return 0;
  const v = (c.hq ? c.item.hq : c.item.nq)[key];
  if (!v) return 0;
  return Math.min(v[1], Math.floor((base * v[0]) / 100));
}

export function effectiveStats(stats: CrafterStats, buffs: Buffs) {
  const craftsmanship = stats.craftsmanship + (stats.specialist ? 20 : 0);
  const control = stats.control + (stats.specialist ? 20 : 0);
  const cp = stats.cp + (stats.specialist ? 15 : 0);
  return {
    craftsmanship: craftsmanship + bonus(craftsmanship, buffs.meal, 'cms') + bonus(craftsmanship, buffs.potion, 'cms'),
    control: control + bonus(control, buffs.meal, 'ctl') + bonus(control, buffs.potion, 'ctl'),
    cp: cp + bonus(cp, buffs.meal, 'cp') + bonus(cp, buffs.potion, 'cp'),
  };
}

export function recipeLevelFor(data: GameData, recipe: MissionRecipe, level: number): number {
  return recipe.scale ? data.levelAdjust[Math.min(recipe.scale, level)] : recipe.rlvl;
}

/** 初期品質：可 HQ 材料中使用 HQ 的比例（依物品等級加權）× 材料品質係數 */
export function initialQuality(recipe: MissionRecipe, maxQuality: number, hqCounts: number[]): number {
  let total = 0;
  let provided = 0;
  recipe.ing.forEach((ing, i) => {
    total += ing.amt * ing.ilvl;
    provided += Math.min(ing.amt, Math.max(0, hqCounts[i] ?? 0)) * ing.ilvl;
  });
  if (!total || !recipe.mf) return 0;
  return Math.floor((maxQuality * recipe.mf * provided) / total / 100);
}

export function buildSettings(
  data: GameData,
  recipe: MissionRecipe,
  stats: CrafterStats,
  buffs: Buffs = {},
  sshCharges = 0,
  hqCounts: number[] = [],
): RecipeSetup {
  const rlvl = recipeLevelFor(data, recipe, stats.level);
  const record = data.rlvls[rlvl];
  if (!record) throw new Error(`找不到配方等級 ${rlvl}`);
  const baseDurability = recipe.scale ? 80 : record.durability;
  const eff = effectiveStats(stats, buffs);

  const f = Math.fround;
  let bp = f(f(f(eff.craftsmanship * 10) / record.progressDiv) + 2);
  let bq = f(f(f(eff.control * 10) / record.qualityDiv) + 35);
  if (stats.level <= record.jobLevel) {
    bp = f(f(bp * record.progressMod) / 100);
    bq = f(f(bq * record.qualityMod) / 100);
  }

  const allowed: boolean[] = [];
  for (let a = 0; a < ACTION_COUNT; a++) allowed[a] = stats.level >= LEVEL[a];
  if (recipe.expert || stats.level < record.jobLevel + 10) allowed[A.TrainedEye] = false;
  if (stats.manipulation === false) allowed[A.Manipulation] = false;
  allowed[A.HeartAndSoul] = false;
  allowed[A.QuickInnovation] = false;
  allowed[A.TricksOfTheTrade] = false;
  allowed[A.PreciseTouch] = false;
  allowed[A.IntensiveSynthesis] = false;
  if (!(sshCharges > 0)) allowed[A.StellarSteadyHand] = false;
  // 倉促/高速製作/冒進只有在宇宙穩手下才 100% 成功
  if (!allowed[A.StellarSteadyHand]) {
    allowed[A.RapidSynthesis] = false;
    allowed[A.HastyTouch] = false;
    allowed[A.DaringTouch] = false;
  }
  allowed[A.DaringTouch] = allowed[A.DaringTouch] && allowed[A.HastyTouch];

  const maxQuality = Math.floor((record.quality * recipe.qf) / 100);
  const settings: Settings = {
    maxCp: eff.cp,
    maxDurability: Math.floor((baseDurability * recipe.df) / 100),
    maxProgress: Math.floor((record.progress * recipe.pf) / 100),
    maxQuality,
    baseProgress: Math.trunc(bp),
    baseQuality: Math.trunc(bq),
    jobLevel: stats.level,
    allowed,
    sshCharges: allowed[A.StellarSteadyHand] ? sshCharges : 0,
    initialQuality: 0,
  };
  settings.initialQuality = initialQuality(recipe, maxQuality, hqCounts);

  const maxCollectability = Math.floor(maxQuality / 10);
  const collectability = recipe.coll
    ? (recipe.coll.map((p) => Math.floor((maxCollectability * p) / 100)) as [number, number, number])
    : null;

  return { settings, rlvl, record, effective: eff, maxCollectability, collectability };
}

/** HQ 機率表（品質百分比 → HQ%） */
const HQ_LOOKUP = [
  1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11,
  11, 12, 12, 12, 13, 13, 13, 14, 14, 14, 15, 15, 15, 16, 16, 17, 17, 17, 18, 18, 18, 19, 19, 20, 20, 21, 22, 23, 24, 26, 28,
  31, 34, 38, 42, 47, 52, 58, 64, 68, 71, 74, 76, 78, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91, 92, 94, 96, 98, 100,
];

export function hqPercent(quality: number, maxQuality: number): number {
  if (maxQuality <= 0) return 0;
  const ratio = Math.floor((quality * 100) / maxQuality);
  return HQ_LOOKUP[Math.min(100, Math.max(0, ratio))];
}

/** 收藏價值對應的任務分數（依 Wiki：低 100、中 300、高 700～1000 線性） */
export function collectableScore(coll: number, tiers: [number, number, number], maxColl: number): { tier: number; points: number } {
  const [lo, mid, hi] = tiers;
  if (coll >= hi) {
    const span = Math.max(1, maxColl - hi);
    return { tier: 3, points: Math.min(1000, 700 + Math.floor((300 * (coll - hi)) / span)) };
  }
  if (coll >= mid) return { tier: 2, points: 300 };
  if (coll >= lo) return { tier: 1, points: 100 };
  return { tier: 0, points: 0 };
}
