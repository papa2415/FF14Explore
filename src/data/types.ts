/** gamedata.json 的型別（由 scripts/build-data.mjs 產生，名稱皆為繁中服） */

export interface RecipeLevel {
  jobLevel: number;
  progress: number;
  quality: number;
  durability: number;
  progressDiv: number;
  qualityDiv: number;
  progressMod: number;
  qualityMod: number;
  stars: number;
  /** 製作中可能出現的狀態位元遮罩，不代表出現機率 */
  conditionsFlag: number;
}

export interface MissionRecipe {
  id: number;
  item: number;
  name: string;
  job: number;
  /** 固定配方等級（scale = 0 時使用） */
  rlvl: number;
  /** 等級同步上限：> 0 表示配方依玩家等級調整（最多到此等級） */
  scale: number;
  pf: number;
  qf: number;
  df: number;
  expert: boolean;
  hq: boolean;
  reqCms: number;
  reqCtl: number;
  /** 最低品質要求（0 = 無）：未達到時製作失敗 */
  reqQ: number;
  /** 收藏價值門檻（最高收藏價值的百分比）：[低, 中, 高] */
  coll: [number, number, number] | null;
  /** 任務需求數量（0 = 非必要，例如半成品或可額外製作） */
  qty: number;
  /** 材料品質係數（HQ 材料帶來的初期品質比例） */
  mf: number;
  /** 可 HQ 的材料 */
  ing: { item: number; amt: number; ilvl: number; name: string }[];
}

export interface Mission {
  id: number;
  job: number;
  planet: number;
  /** 1=D 2=C 3=B 4=A 5=EX 6=EX+ */
  group: number;
  critical: boolean;
  master: boolean;
  synced: boolean;
  prev: number;
  time: number;
  silver: number;
  gold: number;
  collectable: boolean;
  cond: { weather?: number; start?: number; end?: number } | null;
  /** 宇宙穩手次數 */
  ssh: number;
  /** 奇蹟之材次數 */
  miracle: number;
  name: string;
  recipes: MissionRecipe[];
  reward: MissionReward | null;
}

/** 任務報酬（任務選擇畫面顯示的基本值） */
export interface MissionReward {
  /** 宇宙信用點數 */
  cosmo: number;
  /** 星球信用點數（月球、法恩娜…） */
  planet: number;
  /** 宇宙研究資料：type 1–7 對應各職業的 I–VII；維持遊戲畫面的順序 */
  research: { type: number; amount: number }[];
  /** 道具（探索計畫票據） */
  items: { id: number; amount: number }[];
}

export interface Consumable {
  id: number;
  kind: 'meal' | 'potion';
  ilvl: number;
  canHq: boolean;
  name: string;
  /** 屬性 → [百分比, 上限] */
  nq: Partial<Record<'cms' | 'ctl' | 'cp', [number, number]>>;
  hq: Partial<Record<'cms' | 'ctl' | 'cp', [number, number]>>;
}

export interface GameData {
  meta: { generatedAt: string; sources: Record<string, { repo: string; sha?: string; date?: string; message?: string }> };
  jobs: { id: number; abbr: string; name: string }[];
  /** 繁中服已開放的星球 */
  planets: { id: number; name: string }[];
  params: Record<'craftsmanship' | 'control' | 'cp', string>;
  /** 技能 key → 繁中名稱（繁中服尚未推出的技能沒有名稱） */
  actions: Record<string, string>;
  /** 技能 key → 所有職業共用的圖示編號 */
  actionIcons: Record<string, number>;
  weathers: Record<string, string>;
  /** 報酬的繁中名稱：planet 以星球 ID、items 以道具 ID、research 以職業 ID 為鍵（research[職業][type - 1]） */
  rewardNames: {
    cosmo: string;
    planet: Record<string, string>;
    items: Record<string, string>;
    research: Record<string, string[]>;
  };
  levelAdjust: number[];
  rlvls: Record<string, RecipeLevel>;
  consumables: Consumable[];
  missions: Mission[];
}
