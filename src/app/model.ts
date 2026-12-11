/**
 * 介面用的資料模型、預設值與本機儲存。
 *
 * 各職業的宇宙探索任務不同，但同一級別配方要求的數值完全相同，
 * 因此以「配方數值」分組：同一組（通常 8 個職業共用）只需計算一次巨集。
 */
import rawData from '../data/gamedata.json';
import type { Consumable, GameData, Mission, MissionRecipe } from '../data/types';
import { DEFAULT_MACRO_OPTIONS, MacroOptions } from '../macro/format';
import { buildSettings, type Buffs, type CrafterStats, type RecipeSetup } from '../sim/settings';

export const data = rawData as unknown as GameData;

/** 繁中服已開放的星球 */
export const PLANET_IDS = data.planets.map((p) => p.id);

export function planetName(id: number): string {
  return data.planets.find((p) => p.id === id)?.name ?? '';
}

export type RankId = 'D' | 'C' | 'B' | 'A' | 'EX' | 'EX+' | 'M' | 'R';

export const RANKS: { id: RankId; label: string; test: (m: Mission) => boolean }[] = [
  { id: 'D', label: 'D', test: (m) => !m.critical && m.group === 1 },
  { id: 'C', label: 'C', test: (m) => !m.critical && m.group === 2 },
  { id: 'B', label: 'B', test: (m) => !m.critical && m.group === 3 },
  { id: 'A', label: 'A', test: (m) => !m.critical && m.group === 4 },
  { id: 'EX', label: 'EX', test: (m) => !m.critical && m.group === 5 },
  { id: 'EX+', label: 'EX+', test: (m) => !m.critical && !m.master && m.group === 6 },
  { id: 'M', label: '大師', test: (m) => m.master },
  { id: 'R', label: '緊急', test: (m) => m.critical },
];

export function rankIdOf(m: Mission): RankId {
  return RANKS.find((r) => r.test(m))?.id ?? 'EX+';
}

export function rankLabel(id: RankId): string {
  return RANKS.find((r) => r.id === id)?.label ?? id;
}

/** 這個配方的成品是否為同任務其他配方的材料（半成品） */
export function isIntermediate(m: Mission, r: MissionRecipe): boolean {
  return m.recipes.some((o) => o !== r && o.ing.some((i) => i.item === r.item));
}

/** 預設 HQ 材料數量：同任務內做得出來的半成品預設全 HQ */
export function defaultHqCounts(m: Mission, r: MissionRecipe): number[] {
  return r.ing.map((ing) => (m.recipes.some((o) => o.item === ing.item) ? ing.amt : 0));
}

export function formatTime(sec: number): string {
  if (!sec) return '無';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s ? `${m} 分 ${s} 秒` : `${m} 分`;
}

// ---- 配方分組 ---------------------------------------------------------------

export interface GroupMember {
  mission: Mission;
  recipe: MissionRecipe;
}

export interface RecipeGroup {
  /** 分組鍵（級別 + 數值） */
  key: string;
  /** 記錄 HQ 材料數量用的鍵（代表任務與配方，不隨素質或技能設定改變） */
  hqKey: string;
  rank: RankId;
  /** 例如 D-1、EX+-3 */
  label: string;
  /** 代表配方（同組數值相同） */
  recipe: MissionRecipe;
  mission: Mission;
  /** 預設設定（半成品全 HQ） */
  setup: RecipeSetup;
  members: GroupMember[];
  expert: boolean;
  intermediate: boolean;
  ssh: number;
  miracle: number;
}

export function groupSetup(group: RecipeGroup, hq: number[] | undefined, stats: CrafterStats, buffs: Buffs): RecipeSetup {
  return hq ? buildSettings(data, group.recipe, stats, buffs, group.ssh, hq) : group.setup;
}

/** 依目前素質，把一顆星球的所有任務配方依數值分組 */
export function buildGroups(planet: number, stats: CrafterStats, buffs: Buffs): RecipeGroup[] {
  const map = new Map<string, RecipeGroup>();
  const order: RecipeGroup[] = [];
  for (const m of data.missions) {
    if (m.planet !== planet) continue;
    const rank = rankIdOf(m);
    for (const r of m.recipes) {
      const setup = buildSettings(data, r, stats, buffs, m.ssh, defaultHqCounts(m, r));
      const key = JSON.stringify([rank, setup.settings, r.coll, r.expert, r.hq, r.ing.map((i) => i.amt)]);
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          hqKey: `${m.id}:${r.id}`,
          rank,
          label: '',
          recipe: r,
          mission: m,
          setup,
          members: [],
          expert: r.expert,
          intermediate: false,
          ssh: m.ssh,
          miracle: m.miracle,
        };
        map.set(key, g);
        order.push(g);
      }
      g.members.push({ mission: m, recipe: r });
      if (isIntermediate(m, r)) g.intermediate = true;
      g.miracle = Math.max(g.miracle, m.miracle);
    }
  }
  const rankIndex = (id: RankId) => RANKS.findIndex((r) => r.id === id);
  order.sort((a, b) => rankIndex(a.rank) - rankIndex(b.rank) || a.mission.id - b.mission.id);
  const counters: Partial<Record<RankId, number>> = {};
  for (const g of order) {
    counters[g.rank] = (counters[g.rank] ?? 0) + 1;
    g.label = `${rankLabel(g.rank)}-${counters[g.rank]}`;
  }
  return order;
}

// ---- 設定與儲存 -------------------------------------------------------------

export interface MealChoice {
  id: number;
  hq: boolean;
}

export interface AppSettings {
  planet: number;
  stats: CrafterStats;
  meal: MealChoice | null;
  potion: MealChoice | null;
  macro: MacroOptions;
}

export const DEFAULT_STATS: CrafterStats = {
  level: 100,
  craftsmanship: 5386,
  control: 5246,
  cp: 628,
  specialist: false,
  manipulation: true,
};

export function defaultSettings(): AppSettings {
  return {
    planet: PLANET_IDS[0] ?? 0,
    stats: { ...DEFAULT_STATS },
    meal: null,
    potion: null,
    macro: { ...DEFAULT_MACRO_OPTIONS },
  };
}

const STORAGE_KEY = 'ff14-cosmic-macro:v2';
const OLD_STORAGE_KEY = 'ff14-cosmic-macro:v1';

function loadStats(saved?: Partial<CrafterStats>): CrafterStats {
  return {
    level: saved?.level ?? DEFAULT_STATS.level,
    craftsmanship: saved?.craftsmanship ?? DEFAULT_STATS.craftsmanship,
    control: saved?.control ?? DEFAULT_STATS.control,
    cp: saved?.cp ?? DEFAULT_STATS.cp,
    specialist: saved?.specialist ?? DEFAULT_STATS.specialist,
    // 舊版存檔沒有這個欄位：視為已學會
    manipulation: typeof saved?.manipulation === 'boolean' ? saved.manipulation : DEFAULT_STATS.manipulation,
  };
}

export function loadSettings(): AppSettings {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<AppSettings>;
      return {
        planet: s.planet !== undefined && PLANET_IDS.includes(s.planet) ? s.planet : d.planet,
        stats: loadStats(s.stats),
        meal: s.meal ?? null,
        potion: s.potion ?? null,
        macro: { ...d.macro, ...(s.macro ?? {}) },
      };
    }
    // 舊版：每個職業各一組素質 → 取當時選取的職業
    const old = localStorage.getItem(OLD_STORAGE_KEY);
    if (old) {
      const o = JSON.parse(old) as { job?: number; stats?: CrafterStats[]; meal?: MealChoice; potion?: MealChoice; macro?: MacroOptions };
      return {
        ...d,
        stats: loadStats(o.stats?.[o.job ?? 0]),
        meal: o.meal ?? null,
        potion: o.potion ?? null,
        macro: { ...d.macro, ...(o.macro ?? {}) },
      };
    }
  } catch {
    /* 讀取失敗時使用預設值 */
  }
  return d;
}

export function saveSettings(s: AppSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* 無法儲存（隱私模式等）時忽略 */
  }
}

// 各組手動調整的 HQ 材料數量（鍵為 RecipeGroup.hqKey），重新整理後才找得到用它算出的結果
const HQ_STORAGE_KEY = 'ff14-cosmic-macro:hq:v1';

export function loadHqCounts(): Record<string, number[]> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(HQ_STORAGE_KEY) : null;
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (Array.isArray(v) && v.every((n) => Number.isInteger(n) && n >= 0)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveHqCounts(counts: Record<string, number[]>) {
  try {
    localStorage.setItem(HQ_STORAGE_KEY, JSON.stringify(counts));
  } catch {
    /* 無法儲存時忽略 */
  }
}

export function findConsumable(c: MealChoice | null): { item: Consumable; hq: boolean } | null {
  if (!c) return null;
  const item = data.consumables.find((x) => x.id === c.id);
  return item ? { item, hq: c.hq && item.canHq } : null;
}

export function consumableLabel(c: Consumable, hq: boolean): string {
  const b = hq ? c.hq : c.nq;
  const parts: string[] = [];
  if (b.cms) parts.push(`作業 +${b.cms[0]}%(${b.cms[1]})`);
  if (b.ctl) parts.push(`加工 +${b.ctl[0]}%(${b.ctl[1]})`);
  if (b.cp) parts.push(`CP +${b.cp[0]}%(${b.cp[1]})`);
  return `${c.name} — ${parts.join(' ')}`;
}
