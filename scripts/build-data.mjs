#!/usr/bin/env node
/**
 * 產生 src/data/gamedata.json（繁中服）
 *
 * 從 FFXIV 解包資料（CSV）整理出繁中服已開放的宇宙探索（Cosmic Exploration）生產任務：
 *   - 任務（WKSMissionUnit）與其配方、需求數量、任務專用技能
 *   - 配方數值（Recipe / RecipeLevelTable / GathererCrafterLvAdjustTable）
 *   - 收藏價值門檻（WKSMissionToDoEvalutionRefin）
 *   - 繁中名稱（任務、道具、職業、星球、天氣、技能）
 *
 * 資料來源：
 *   繁中服 tc  https://github.com/thewakingsands/ffxiv-datamining-tc（名稱、開放範圍、配方數值）
 *   國際服 en  https://github.com/xivapi/ffxiv-datamining（欄位名稱完整，作為資料表結構的依據）
 *
 * 繁中服的 CSV 缺少多數欄位名稱，所以表格結構以國際服為準；只輸出繁中服已開放的任務，
 * 配方數值與繁中服不同時以繁中服為準，輸出的文字只有繁中名稱。
 *
 * 用法：node scripts/build-data.mjs [--refresh]
 *   --refresh  忽略快取，重新下載 CSV
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache', 'csv');
const OUT = path.join(ROOT, 'src', 'data', 'gamedata.json');
const REFRESH = process.argv.includes('--refresh');

const SOURCES = {
  tc: { repo: 'thewakingsands/ffxiv-datamining-tc', branch: 'main', dir: '' },
  en: { repo: 'xivapi/ffxiv-datamining', branch: 'master', dir: 'csv/en/' },
};

// 宇宙探索星球的任務 ID 範圍（與 Raphael 相同的切分方式）
const PLANET_RANGES = [
  { id: 0, from: 1, to: 545 }, // Sinus Ardorum
  { id: 1, from: 545, to: 1040 }, // Phaenna
  { id: 2, from: 1040, to: 1370 }, // Oizys
  { id: 3, from: 1370, to: Infinity }, // Auxesia
];

// 任務專用技能
const ACTION_STELLAR_STEADY_HAND = 46843;
const ACTION_MATERIAL_MIRACLE = 41269;

// 巨集會用到的技能：key -> [sheet, rowId]（皆取刻木匠版本，所有職業名稱相同）
const ACTION_IDS = {
  BasicSynthesis: ['CraftAction', 100001],
  BasicTouch: ['CraftAction', 100002],
  MasterMend: ['CraftAction', 100003],
  StandardTouch: ['CraftAction', 100004],
  Observe: ['CraftAction', 100010],
  PreciseTouch: ['CraftAction', 100128],
  CarefulSynthesis: ['CraftAction', 100203],
  PrudentTouch: ['CraftAction', 100227],
  TrainedEye: ['CraftAction', 100283],
  PreparatoryTouch: ['CraftAction', 100299],
  IntensiveSynthesis: ['CraftAction', 100315],
  DelicateSynthesis: ['CraftAction', 100323],
  ByregotsBlessing: ['CraftAction', 100339],
  HastyTouch: ['CraftAction', 100355],
  RapidSynthesis: ['CraftAction', 100363],
  TricksOfTheTrade: ['CraftAction', 100371],
  MuscleMemory: ['CraftAction', 100379],
  Reflect: ['CraftAction', 100387],
  Groundwork: ['CraftAction', 100403],
  AdvancedTouch: ['CraftAction', 100411],
  HeartAndSoul: ['CraftAction', 100419],
  PrudentSynthesis: ['CraftAction', 100427],
  TrainedFinesse: ['CraftAction', 100435],
  RefinedTouch: ['CraftAction', 100443],
  DaringTouch: ['CraftAction', 100451],
  QuickInnovation: ['CraftAction', 100459],
  ImmaculateMend: ['CraftAction', 100467],
  TrainedPerfection: ['CraftAction', 100475],
  GreatStrides: ['Action', 260],
  Manipulation: ['Action', 4574],
  WasteNot: ['Action', 4631],
  WasteNot2: ['Action', 4639],
  Innovation: ['Action', 19004],
  Veneration: ['Action', 19297],
  StellarSteadyHand: ['Action', ACTION_STELLAR_STEADY_HAND],
  MaterialMiracle: ['Action', ACTION_MATERIAL_MIRACLE],
};

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

function parseCsv(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** 下載（或讀取快取）一張表，回傳 { names, rows: Map<id, string[]> } */
async function loadSheet(lang, sheet) {
  const file = path.join(CACHE, lang, `${sheet}.csv`);
  let text;
  try {
    if (REFRESH) throw new Error('refresh');
    text = await fs.readFile(file, 'utf8');
  } catch {
    const src = SOURCES[lang];
    const url = `https://raw.githubusercontent.com/${src.repo}/${src.branch}/${src.dir}${sheet}.csv`;
    process.stdout.write(`  下載 ${lang}/${sheet}.csv ... `);
    const res = await fetch(url);
    if (!res.ok) {
      console.log(`失敗 (${res.status})`);
      return null;
    }
    text = await res.text();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text);
    console.log(`${(text.length / 1024).toFixed(0)} KB`);
  }
  const all = parseCsv(text);
  // SaintCoinach 格式（cn/tc）：key 列、欄位名稱列、型別列
  const isSc = all[0][0] === 'key';
  const names = isSc ? all[1] : all[0];
  const data = all.slice(isSc ? 3 : 1);
  const rows = new Map();
  for (const r of data) {
    if (r.length < 2) continue;
    rows.set(r[0], r);
  }
  const col = (name, fallback) => {
    const i = names.indexOf(name);
    if (i >= 0) return i;
    if (fallback !== undefined) return fallback;
    throw new Error(`${lang}/${sheet}: 找不到欄位 ${name}`);
  };
  return { names, rows, col, isSc };
}

const int = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : 0;
};
const bool = (v) => v === 'True' || v === 'true' || v === '1';

/** 去掉任務名稱中的等級同步圖示（私用區字元）與多餘空白 */
function cleanName(s) {
  if (!s) return '';
  return s
    .replace(/[-]/g, '')
    .replace(/­/g, '')
    .replace(/ /g, ' ')
    .trim();
}

async function fetchCommit(repo, branch) {
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/commits/${branch}`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;
    const j = await res.json();
    return { sha: j.sha?.slice(0, 10), date: j.commit?.committer?.date, message: j.commit?.message?.split('\n')[0] };
  } catch {
    return null;
  }
}

/**
 * 快取 CSV 對應的上游提交。只在重新下載時向 GitHub 查詢，
 * 避免版本資訊比快取的資料新。
 */
async function sourceCommit(lang, src, previous) {
  const file = path.join(CACHE, lang, '_commit.json');
  let info = null;
  if (!REFRESH) {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {
      // 舊快取沒有記錄時，沿用上一次輸出的版本資訊
      if (previous?.repo === src.repo && previous.sha) info = { sha: previous.sha, date: previous.date, message: previous.message };
    }
  }
  info ??= await fetchCommit(src.repo, src.branch);
  if (info) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(info));
  }
  return info;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

async function main() {
  console.log('讀取資料表…');
  const S = {};
  const need = (lang, sheet) => (S[`${lang}/${sheet}`] ??= loadSheet(lang, sheet));

  const en = {
    unit: await need('en', 'WKSMissionUnit'),
    mrecipe: await need('en', 'WKSMissionRecipe'),
    todo: await need('en', 'WKSMissionToDo'),
    iteminfo: await need('en', 'WKSItemInfo'),
    refin: await need('en', 'WKSMissionToDoEvalutionRefin'),
    special: await need('en', 'WKSMissionLotterySpecialCond'),
    planet: await need('en', 'WKSPlanetSelect'),
    recipe: await need('en', 'Recipe'),
    rlvl: await need('en', 'RecipeLevelTable'),
    adjust: await need('en', 'GathererCrafterLvAdjustTable'),
  };

  const tc = {
    unit: await need('tc', 'WKSMissionUnit'),
    item: await need('tc', 'Item'),
    job: await need('tc', 'ClassJob'),
    place: await need('tc', 'PlaceName'),
    weather: await need('tc', 'Weather'),
    craftAction: await need('tc', 'CraftAction'),
    action: await need('tc', 'Action'),
    baseParam: await need('tc', 'BaseParam'),
    recipe: await need('tc', 'Recipe'),
  };
  for (const [key, sheet] of Object.entries(tc)) if (!sheet) throw new Error(`無法讀取繁中服資料表：${key}`);

  /** 繁中名稱（找不到時為空字串） */
  const nameOf = (key, id) => {
    const sh = tc[key];
    const row = sh.rows.get(String(id));
    return row ? cleanName(row[sh.col('Name', 1)] ?? '') : '';
  };

  // --- 職業 -------------------------------------------------------------
  const JOB_ABBR = ['CRP', 'BSM', 'ARM', 'GSM', 'LTW', 'WVR', 'ALC', 'CUL'];
  const jobs = JOB_ABBR.map((abbr, i) => ({ id: i, abbr, name: nameOf('job', 8 + i) }));

  // --- 配方等級表 -----------------------------------------------------------
  const R = en.rlvl;
  const rlvlRow = (id) => {
    const r = R.rows.get(String(id));
    if (!r) throw new Error(`RecipeLevelTable ${id} 不存在`);
    return {
      jobLevel: int(r[R.col('ClassJobLevel')]),
      progress: int(r[R.col('Difficulty')]),
      quality: int(r[R.col('Quality')]),
      durability: int(r[R.col('Durability')]),
      progressDiv: int(r[R.col('ProgressDivider')]),
      qualityDiv: int(r[R.col('QualityDivider')]),
      progressMod: int(r[R.col('ProgressModifier')]),
      qualityMod: int(r[R.col('QualityModifier')]),
      stars: int(r[R.col('Stars')]),
    };
  };
  const levelAdjust = [];
  for (let lv = 0; lv <= 100; lv++) {
    const r = en.adjust.rows.get(String(lv));
    levelAdjust.push(r ? int(r[en.adjust.col('RecipeLevel')]) : 0);
  }
  const usedRlvls = new Set(levelAdjust.filter((x) => x > 0));

  // --- 任務 -------------------------------------------------------------
  const itemRows = await need('en', 'Item');
  const U = en.unit;
  const T = en.todo;
  const RC = en.recipe;
  const missions = [];
  const warnings = [];

  for (const [idStr, r] of U.rows) {
    const id = int(idStr);
    const cjc = int(r[U.col('ClassJobCategory[0]')]);
    if (cjc < 9 || cjc > 16) continue; // 只要生產職業
    const missionName = nameOf('unit', id);
    if (!missionName) continue; // 繁中服尚未開放
    const job = cjc - 9;
    const planet = PLANET_RANGES.find((p) => id >= p.from && id < p.to)?.id ?? 0;

    const recipeIds = [];
    const mr = en.mrecipe.rows.get(r[U.col('WKSMissionRecipe')]);
    if (mr) {
      for (let i = 0; i < 5; i++) {
        const v = int(mr[en.mrecipe.col(`Recipe[${i}]`)]);
        if (v > 0) recipeIds.push(v);
      }
    }
    if (!recipeIds.length) continue;

    // 任務目標（第一個 ToDo 是製作步驟）
    const todoIds = [0, 1, 2].map((i) => int(r[U.col(`MissionToDo[${i}]`)])).filter((x) => x > 0);
    let ssh = 0;
    let miracle = 0;
    const required = new Map(); // itemId -> qty
    for (const tid of todoIds) {
      const t = T.rows.get(String(tid));
      if (!t) continue;
      const act = int(t[T.col('TemporaryAction')]);
      const cnt = int(t[T.col('TemporaryActionCount')]);
      if (act === ACTION_STELLAR_STEADY_HAND) ssh = Math.max(ssh, cnt);
      if (act === ACTION_MATERIAL_MIRACLE) miracle = Math.max(miracle, cnt);
      for (let i = 0; i < 3; i++) {
        const info = int(t[T.col(`RequiredItem[${i}]`)]);
        const qty = int(t[T.col(`RequiredItemQuantity[${i}]`)]);
        if (!info) continue;
        const ir = en.iteminfo.rows.get(String(info));
        const itemId = ir ? int(ir[en.iteminfo.col('Item')]) : 0;
        if (itemId && !required.has(itemId)) required.set(itemId, qty);
      }
    }

    const recipes = [];
    for (const rid of recipeIds) {
      const rr = RC.rows.get(String(rid));
      if (!rr) {
        warnings.push(`任務 ${id} 的配方 ${rid} 不存在`);
        continue;
      }
      const itemId = int(rr[RC.col('ItemResult')]);
      const rlvl = int(rr[RC.col('RecipeLevelTable')]);
      const scale = int(rr[RC.col('MaxAdjustableJobLevel')]);
      if (!scale) usedRlvls.add(rlvl);
      const collKey = int(rr[RC.col('CollectableMetadataKey')]);
      const collRow = int(rr[RC.col('CollectableMetadata')]);
      let coll = null;
      if (collKey === 7) {
        const ref = en.refin.rows.get(String(collRow));
        if (ref) {
          coll = [
            int(ref[en.refin.col('LowPercent')]),
            int(ref[en.refin.col('MidPercent')]),
            int(ref[en.refin.col('HighPercent')]),
          ];
        } else {
          warnings.push(`配方 ${rid} 的收藏門檻 ${collRow} 不存在`);
        }
      } else if (collKey !== 0) {
        warnings.push(`配方 ${rid} 有未知的 CollectableMetadataKey=${collKey}`);
      }
      // 可 HQ 的材料（HQ 材料會帶來初期品質）
      const ing = [];
      for (let i = 0; i < 8; i++) {
        const iid = int(rr[RC.col(`Ingredient[${i}]`)]);
        const amt = int(rr[RC.col(`AmountIngredient[${i}]`)]);
        if (iid <= 0 || amt <= 0) continue;
        const irow = itemRows.rows.get(String(iid));
        if (!irow || !bool(irow[itemRows.col('CanBeHq')])) continue;
        ing.push({ item: iid, amt, ilvl: int(irow[itemRows.col('LevelItem')]), name: nameOf('item', iid) });
      }
      recipes.push({
        id: rid,
        item: itemId,
        name: nameOf('item', itemId),
        mf: int(rr[RC.col('MaterialQualityFactor')]),
        ing,
        job: int(rr[RC.col('CraftType')]),
        rlvl,
        scale,
        pf: int(rr[RC.col('DifficultyFactor')]),
        qf: int(rr[RC.col('QualityFactor')]),
        df: int(rr[RC.col('DurabilityFactor')]),
        expert: bool(rr[RC.col('IsExpert')]),
        hq: bool(rr[RC.col('CanHq')]),
        reqCms: int(rr[RC.col('RequiredCraftsmanship')]),
        reqCtl: int(rr[RC.col('RequiredControl')]),
        coll,
        qty: required.get(itemId) ?? 0,
      });
    }

    const specialId = int(r[U.col('WKSMissionLotterySpecialCond')]);
    let cond = null;
    if (specialId) {
      const sr = en.special.rows.get(String(specialId));
      if (sr) {
        const w = int(sr[en.special.col('WeatherRequired')]);
        const s = int(sr[en.special.col('StartTimeHour')]);
        const e = int(sr[en.special.col('EndTimeHour')]);
        cond = w ? { weather: w } : { start: s, end: e };
      }
    }

    missions.push({
      id,
      job,
      planet,
      group: int(r[U.col('LevelGroup')]),
      critical: bool(r[U.col('IsSpecialQuest')]),
      master: bool(r[U.col('Unknown2')]),
      synced: int(r[U.col('IsSynced')]) === 1,
      prev: int(r[U.col('LockedBehind')]),
      time: int(r[U.col('MissionTime')]),
      silver: int(r[U.col('SilverStarRequirement')]),
      gold: int(r[U.col('GoldStarRequirement')]),
      collectable: int(r[U.col('WKSFunction')]) === 3,
      cond,
      ssh,
      miracle,
      name: missionName,
      recipes,
    });
  }
  missions.sort((a, b) => a.id - b.id);

  // --- 星球（只列出有任務的星球） -------------------------------------------
  const planets = PLANET_RANGES.filter((p) => missions.some((m) => m.planet === p.id)).map((p) => {
    const row = en.planet.rows.get(String(p.id));
    const placeId = row ? int(row[en.planet.col('Name')]) : 0;
    return { id: p.id, name: nameOf('place', placeId) };
  });

  // --- 配方數值以繁中服為準 ---------------------------------------------------
  // SaintCoinach 欄位：3=RecipeLevelTable 4=MaxAdjustableJobLevel 27..29=難度/品質/耐久係數
  const TR = tc.recipe;
  const TC_COL = {
    rlvl: 3,
    scale: 4,
    pf: TR.col('DifficultyFactor', 27),
    qf: TR.col('QualityFactor', 28),
    df: TR.col('DurabilityFactor', 29),
  };
  let overridden = 0;
  for (const m of missions) {
    for (const rc of m.recipes) {
      const row = TR.rows.get(String(rc.id));
      if (!row) {
        warnings.push(`繁中服沒有配方 ${rc.id}（任務 ${m.id}）`);
        continue;
      }
      const v = Object.fromEntries(Object.entries(TC_COL).map(([k, i]) => [k, int(row[i])]));
      if (Object.keys(v).some((k) => v[k] !== rc[k])) {
        overridden++;
        Object.assign(rc, v);
        if (v.scale === 0) usedRlvls.add(v.rlvl);
      }
    }
  }
  console.log(`  配方數值與國際服不同、改用繁中服數值：${overridden} 筆`);

  // --- 技能名稱 -----------------------------------------------------------
  const actions = {};
  const used = { StellarSteadyHand: missions.some((m) => m.ssh > 0), MaterialMiracle: missions.some((m) => m.miracle > 0) };
  for (const [key, [sheet, id]] of Object.entries(ACTION_IDS)) {
    const name = nameOf(sheet === 'CraftAction' ? 'craftAction' : 'action', id);
    if (name) actions[key] = name;
    else if (used[key] ?? true) warnings.push(`繁中服沒有技能名稱：${key}`);
  }

  // --- 屬性名稱（作業精度/加工精度/CP） ---------------------------------
  const params = {
    craftsmanship: nameOf('baseParam', 70),
    control: nameOf('baseParam', 71),
    cp: nameOf('baseParam', 11),
  };

  // --- 天氣名稱 -----------------------------------------------------------
  const weathers = {};
  for (const m of missions) {
    if (m.cond?.weather && !weathers[m.cond.weather]) weathers[m.cond.weather] = nameOf('weather', m.cond.weather);
  }

  // --- 生產用食物 / 藥水 ----------------------------------------------------
  // ItemAction 類型：844 戰鬥食物、845 生產採集食物、846 生產藥水
  const itemSheet = await need('en', 'Item');
  const itemAction = await need('en', 'ItemAction');
  const itemFood = await need('en', 'ItemFood');
  const PARAM = { 70: 'cms', 71: 'ctl', 11: 'cp' };
  const consumables = [];
  for (const [idStr, r] of itemSheet.rows) {
    const ia = itemAction.rows.get(r[itemSheet.col('ItemAction')]);
    if (!ia) continue;
    const type = int(ia[itemAction.col('Action')]);
    if (type !== 844 && type !== 845 && type !== 846) continue;
    const food = itemFood.rows.get(ia[itemAction.col('Data[1]')]);
    if (!food) continue;
    const bonus = { nq: {}, hq: {} };
    let any = false;
    for (let i = 0; i < 3; i++) {
      const p = PARAM[int(food[itemFood.col(`BaseParam[${i}]`)])];
      if (!p) continue;
      any = true;
      bonus.nq[p] = [int(food[itemFood.col(`Value[${i}]`)]), int(food[itemFood.col(`Max[${i}]`)])];
      bonus.hq[p] = [int(food[itemFood.col(`ValueHQ[${i}]`)]), int(food[itemFood.col(`MaxHQ[${i}]`)])];
    }
    if (!any) continue;
    const id = int(idStr);
    const name = nameOf('item', id);
    if (!name) continue; // 繁中服尚未推出
    consumables.push({
      id,
      kind: type === 846 ? 'potion' : 'meal',
      ilvl: int(r[itemSheet.col('LevelItem')]),
      canHq: bool(r[itemSheet.col('CanBeHq')]),
      name,
      ...bonus,
    });
  }
  consumables.sort((a, b) => b.ilvl - a.ilvl || b.id - a.id);

  const rlvls = {};
  for (const id of [...usedRlvls].sort((a, b) => a - b)) rlvls[id] = rlvlRow(id);

  const previous = await fs
    .readFile(OUT, 'utf8')
    .then((t) => JSON.parse(t).meta?.sources ?? {})
    .catch(() => ({}));
  const meta = {
    generatedAt: new Date().toISOString(),
    sources: {},
  };
  for (const [lang, src] of Object.entries(SOURCES)) {
    meta.sources[lang] = { repo: src.repo, ...(await sourceCommit(lang, src, previous[lang])) };
  }

  const out = { meta, jobs, planets, params, actions, weathers, levelAdjust, rlvls, consumables, missions };
  await fs.mkdir(path.dirname(OUT), { recursive: true });
  await fs.writeFile(OUT, JSON.stringify(out));
  const recipeCount = missions.reduce((n, m) => n + m.recipes.length, 0);
  console.log(`完成：${missions.length} 個任務、${recipeCount} 個配方 → ${path.relative(ROOT, OUT)} (${(JSON.stringify(out).length / 1024).toFixed(0)} KB)`);
  for (const w of warnings) console.warn('警告：' + w);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
