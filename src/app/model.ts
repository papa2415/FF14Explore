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

// ---- 任務分類 ---------------------------------------------------------------

/**
 * D/C/B/A：基礎任務（A 階含【高難】【高難+】）；T/W：臨時任務的時間限定、天氣限定；R：緊急；M：大師。
 * 名稱沿用繁中服介面用語（D階任務、臨時任務、時間限定任務、天氣限定任務、連續任務、緊急任務）。
 */
export type CategoryId = 'D' | 'C' | 'B' | 'A' | 'T' | 'W' | 'R' | 'M';

export interface Category {
  id: CategoryId;
  /** 篩選按鈕文字 */
  chip: string;
  /** 區段標題 */
  title: string;
  /** 編號前綴（A-1、時間-3） */
  prefix: string;
}

export const CATEGORIES: Category[] = [
  { id: 'D', chip: 'D', title: 'D階任務', prefix: 'D' },
  { id: 'C', chip: 'C', title: 'C階任務', prefix: 'C' },
  { id: 'B', chip: 'B', title: 'B階任務', prefix: 'B' },
  { id: 'A', chip: 'A', title: 'A階基礎任務（含高難、高難+）', prefix: 'A' },
  { id: 'T', chip: '時間限定', title: '臨時任務・時間限定任務', prefix: '時間' },
  { id: 'W', chip: '天氣限定', title: '臨時任務・天氣限定任務', prefix: '天氣' },
  { id: 'R', chip: '緊急', title: '緊急任務', prefix: '緊急' },
  { id: 'M', chip: '大師', title: '大師任務', prefix: '大師' },
];

export function categoryInfo(id: CategoryId): Category {
  return CATEGORIES.find((c) => c.id === id)!;
}

const missionById = new Map(data.missions.map((m) => [m.id, m]));

/** 連續任務的第一段任務與這個任務在系列中的位置（沒有前置任務時是自己、0） */
export function chainOf(m: Mission): { head: Mission; depth: number } {
  let head = m;
  let depth = 0;
  const seen = new Set<number>([m.id]);
  while (head.prev) {
    const p = missionById.get(head.prev);
    if (!p || seen.has(p.id)) break;
    seen.add(p.id);
    head = p;
    depth++;
  }
  return { head, depth };
}

/** 連續任務歸在第一段任務的分類（例如時間限定任務接下去的任務也算時間限定） */
export function categoryOf(m: Mission): CategoryId {
  if (m.critical) return 'R';
  if (m.master) return 'M';
  const { head } = chainOf(m);
  if (head.cond?.weather != null) return 'W';
  if (head.cond?.start != null) return 'T';
  return m.group <= 1 ? 'D' : m.group === 2 ? 'C' : m.group === 3 ? 'B' : 'A';
}

/** 任務難度（任務名稱的【高難】【高難+】）；與配方本身是否為「高難度配方」無關 */
export function difficultyLabel(level: number): string | null {
  return level === 5 ? '高難' : level === 6 ? '高難+' : null;
}

const hh = (h: number) => String(((h % 24) + 24) % 24).padStart(2, '0');

/** 任務本身的開放條件：ET 時段 [start, end) 或天氣 */
export function conditionText(m: Mission): string | null {
  const c = m.cond;
  if (!c) return null;
  if (c.weather != null) return `天氣：${data.weathers[c.weather] ?? c.weather}`;
  if (c.start != null && c.end != null) return `ET ${hh(c.start)}:00–${hh(c.end - 1)}:59`;
  return null;
}

/** 成員清單上的條件說明；連續任務列出前一個任務，以及第一段任務的時段或天候 */
export function missionNote(m: Mission): string | null {
  if (!m.prev) return conditionText(m);
  const prev = missionById.get(m.prev);
  if (!prev) return null;
  const { head } = chainOf(m);
  const headCond = conditionText(head);
  return `接續「${prev.name}」` + (headCond ? `（${head === prev ? '' : '第一段 '}${headCond}）` : '');
}

/** 搜尋比對：任務名稱、道具名稱、條件說明與票據任務（小寫字串） */
export function memberMatches(member: GroupMember, q: string): boolean {
  const { mission, recipe } = member;
  if (q === '票據') return hasTicketReward(mission);
  return `${mission.name} ${recipe.name} ${missionNote(mission) ?? ''}`.toLowerCase().includes(q);
}

/** 職業 ID（0 = 木工師，所以不能用真假值判斷） */
export function isJobId(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < data.jobs.length;
}

/** 指定職業時只取該職業的成員（null = 全部職業） */
export function membersFor(group: RecipeGroup, job: number | null): GroupMember[] {
  return job == null ? group.members : group.members.filter((m) => m.mission.job === job);
}

/** 依任務合併成員：同一任務有多個同組配方時只列一次（條件與報酬也只列一次） */
export function missionsOf(members: GroupMember[]): { mission: Mission; recipes: MissionRecipe[] }[] {
  const map = new Map<number, { mission: Mission; recipes: MissionRecipe[] }>();
  for (const m of members) {
    let e = map.get(m.mission.id);
    if (!e) map.set(m.mission.id, (e = { mission: m.mission, recipes: [] }));
    e.recipes.push(m.recipe);
  }
  return [...map.values()];
}

// ---- 報酬與品質要求 -----------------------------------------------------------

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

const PHAENNA_TICKET_ID = 47594;

export function hasTicketReward(mission: Mission): boolean {
  return mission.reward?.items.some((item) => item.id === PHAENNA_TICKET_ID && item.amount > 0) ?? false;
}

export interface RewardItem {
  kind: 'cosmo' | 'planet' | 'research' | 'item';
  /** 完整繁中名稱（例如 鍛造宇宙資料III） */
  name: string;
  /** 圖示上的文字：宇／月／法／I–VII／票 */
  icon: string;
  /** 星球 ID（planet）或研究資料種類 1–7（research），用來配色 */
  variant: number;
  /** 任務畫面顯示的基本值 */
  amount: number;
}

/** 任務報酬，順序同遊戲任務畫面：宇宙信用點數、星球信用點數、研究資料（資料順序），最後是票據 */
export function rewardItems(m: Mission): RewardItem[] {
  const r = m.reward;
  if (!r) return [];
  const names = data.rewardNames;
  const out: RewardItem[] = [];
  if (r.cosmo) out.push({ kind: 'cosmo', name: names.cosmo || '宇宙信用點數', icon: '宇', variant: 0, amount: r.cosmo });
  if (r.planet) {
    const name = names.planet[m.planet] || '星球信用點數';
    out.push({ kind: 'planet', name, icon: name.charAt(0), variant: m.planet, amount: r.planet });
  }
  for (const rs of r.research) {
    const numeral = ROMAN[rs.type - 1] ?? String(rs.type);
    const name = names.research[m.job]?.[rs.type - 1] || `宇宙資料${numeral}`;
    out.push({ kind: 'research', name, icon: numeral, variant: rs.type, amount: rs.amount });
  }
  for (const it of r.items) out.push({ kind: 'item', name: names.items[it.id] || `道具 ${it.id}`, icon: '票', variant: 0, amount: it.amount });
  return out;
}

/** 匯出用的一行文字：「報酬：宇宙信用點數 17・法恩娜信用點數 14・鍛造宇宙資料III 12・II 12・I 12」 */
export function rewardText(m: Mission): string | null {
  const items = rewardItems(m);
  if (!items.length) return null;
  // 研究資料從第二種起省略相同的名稱前綴
  let prefix: string | null = null;
  const parts = items.map((it) => {
    if (it.kind !== 'research') return `${it.name} ${it.amount}`;
    const base = it.name.endsWith(it.icon) ? it.name.slice(0, -it.icon.length) : null;
    const label = prefix !== null && base === prefix ? it.icon : it.name;
    if (base !== null) prefix = base;
    return `${label} ${it.amount}`;
  });
  return `報酬：${parts.join('・')}`;
}

/** 配方最低品質要求的標籤（沒有要求時為 null） */
export function qualityRequirementTag(reqQ: number, maxQuality: number): string | null {
  if (!(reqQ > 0)) return null;
  return reqQ >= maxQuality ? '需滿品質' : `需品質 ≥ ${reqQ}`;
}

/** 模擬品質未達最低要求時的警告（高難度配方有隨機狀態，實際結果可能不同） */
export function qualityWarning(quality: number, reqQ: number): string | null {
  if (!(reqQ > 0) || quality >= reqQ) return null;
  return `⚠ 模擬品質未達最低要求 ${reqQ}，依目前模擬結果將製作失敗。`;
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
  /** 分組鍵（分類 + 任務難度 + 數值） */
  key: string;
  /** 記錄 HQ 材料數量用的鍵（代表任務與配方，不隨素質或技能設定改變） */
  hqKey: string;
  category: CategoryId;
  /** 任務等級 1–6（D/C/B/A/高難/高難+），同組相同 */
  level: number;
  /** 組內任務全都是連續任務 */
  sequential: boolean;
  /** 例如 D-1、A-12、時間-3 */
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
    const category = categoryOf(m);
    for (const r of m.recipes) {
      const setup = buildSettings(data, r, stats, buffs, m.ssh, defaultHqCounts(m, r));
      const key = JSON.stringify([category, m.group, setup.settings, r.coll, r.expert, r.hq, r.reqQ, r.ing.map((i) => i.amt)]);
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          hqKey: `${m.id}:${r.id}`,
          category,
          level: m.group,
          sequential: true,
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
      if (!m.prev) g.sequential = false;
      if (isIntermediate(m, r)) g.intermediate = true;
      g.miracle = Math.max(g.miracle, m.miracle);
    }
  }
  // 同分類內依第一段任務的難度與順序排列，讓一系列連續任務排在一起
  const categoryIndex = (id: CategoryId) => CATEGORIES.findIndex((c) => c.id === id);
  const sortKey = (g: RecipeGroup) => {
    const { head, depth } = chainOf(g.mission);
    return [categoryIndex(g.category), head.group, head.id, depth, g.mission.id];
  };
  const keys = new Map(order.map((g) => [g, sortKey(g)]));
  order.sort((a, b) => {
    const ka = keys.get(a)!;
    const kb = keys.get(b)!;
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  });
  const counters: Partial<Record<CategoryId, number>> = {};
  for (const g of order) {
    counters[g.category] = (counters[g.category] ?? 0) + 1;
    g.label = `${categoryInfo(g.category).prefix}-${counters[g.category]}`;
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
  /** 僅影響逐步助手的高品質倍率，不影響通常狀態的巨集或其快取。 */
  cosmicTool: boolean;
  meal: MealChoice | null;
  potion: MealChoice | null;
  macro: MacroOptions;
  /** 只顯示這個職業的任務（null = 全部職業）；只影響顯示、搜尋與匯出，素質與巨集仍共用 */
  job: number | null;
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
    cosmicTool: false,
    meal: null,
    potion: null,
    macro: { ...DEFAULT_MACRO_OPTIONS },
    job: null,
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
        cosmicTool: s.cosmicTool === true,
        meal: s.meal ?? null,
        potion: s.potion ?? null,
        macro: { ...d.macro, ...(s.macro ?? {}) },
        job: isJobId(s.job) ? s.job : null,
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
