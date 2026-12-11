/**
 * 遊戲資料與設定計算的正確性（數值對照 consolegameswiki）。
 */
import { describe, expect, it, vi } from 'vitest';
import rawData from '../src/data/gamedata.json';
import type { GameData } from '../src/data/types';
import { buildSettings, collectableScore, CrafterStats, hqPercent } from '../src/sim/settings';
import { buildGroups, DEFAULT_STATS, loadHqCounts, loadSettings, PLANET_IDS, saveHqCounts } from '../src/app/model';
import { A, ACTION_KEYS } from '../src/sim/actions';
import { simulate } from '../src/sim/sim';
import { solve } from '../src/solver/solver';

const data = rawData as unknown as GameData;
const lv100: CrafterStats = { ...DEFAULT_STATS };
const mission = (id: number) => data.missions.find((m) => m.id === id)!;
const consumable = (name: string) => data.consumables.find((c) => c.name === name)!;

describe('遊戲資料（繁中服）', () => {
  it('預設素質為 5386 / 5246 / 628', () => {
    expect([lv100.level, lv100.craftsmanship, lv100.control, lv100.cp]).toEqual([100, 5386, 5246, 628]);
  });

  it('包含八個生產職業與已開放星球的任務', () => {
    expect(data.jobs).toHaveLength(8);
    expect(data.planets.length).toBeGreaterThanOrEqual(2);
    for (const p of data.planets) {
      expect(p.name).toBeTruthy();
      expect(data.missions.some((m) => m.planet === p.id)).toBe(true);
    }
    for (let j = 0; j < 8; j++) expect(data.missions.filter((m) => m.job === j).length).toBeGreaterThan(50);
  });

  it('任務、配方與材料都有繁中名稱', () => {
    for (const m of data.missions) {
      expect(m.name, `mission ${m.id}`).toBeTruthy();
      expect(PLANET_IDS).toContain(m.planet);
      for (const r of m.recipes) {
        expect(r.name, `recipe ${r.id}`).toBeTruthy();
        for (const ing of r.ing) expect(ing.name, `ingredient ${ing.item}`).toBeTruthy();
      }
    }
  });

  it('每個配方都找得到配方等級資料（1～100 級）', () => {
    for (const m of data.missions) {
      for (const r of m.recipes) {
        for (const level of [10, 50, 90, 100]) {
          const rl = r.scale ? data.levelAdjust[Math.min(r.scale, level)] : r.rlvl;
          expect(data.rlvls[rl], `mission ${m.id} recipe ${r.id} level ${level}`).toBeDefined();
        }
      }
    }
  });

  it('巨集用到的技能都有繁中名稱（尚未開放的宇宙穩手除外）', () => {
    const usesSsh = data.missions.some((m) => m.ssh > 0);
    for (const k of ACTION_KEYS) {
      if (k === 'StellarSteadyHand' && !usesSsh) continue;
      expect(data.actions[k], k).toBeTruthy();
    }
    expect(data.actions.Groundwork).toBe('坯料製作');
    expect(data.actions.MuscleMemory).toBe('堅信');
  });
});

describe('配方設定', () => {
  it('D 級「製作通用型纖維板」Lv100：4026 / 5760 / 40', () => {
    const { settings } = buildSettings(data, mission(1).recipes[0], lv100);
    expect([settings.maxProgress, settings.maxQuality, settings.maxDurability]).toEqual([4026, 5760, 40]);
  });

  it('等級同步配方會隨等級變動', () => {
    const r = mission(1).recipes[0];
    const a = buildSettings(data, r, { ...lv100, level: 100 }).settings;
    const b = buildSettings(data, r, { ...lv100, level: 50 }).settings;
    expect(b.maxProgress).toBeLessThan(a.maxProgress);
    expect(b.jobLevel).toBe(50);
  });

  it('耐用優質紙：兩個 HQ 半成品帶來 6936 初期品質，收藏價值門檻 163/326/571', () => {
    const m = mission(10);
    const paper = m.recipes.find((r) => r.coll)!;
    const setup = buildSettings(data, paper, lv100, {}, 0, [2]);
    expect([setup.settings.maxProgress, setup.settings.maxQuality, setup.settings.maxDurability]).toEqual([8448, 8160, 25]);
    expect(setup.settings.initialQuality).toBe(6936);
    expect(setup.collectability).toEqual([163, 326, 571]);
    expect(setup.maxCollectability).toBe(816);
    expect(buildSettings(data, paper, lv100, {}, 0, [1]).settings.initialQuality).toBe(3468);
  });

  it('檢驗隕鐵材料的加工方法：收藏價值上限 1500、門檻 600/825/1050', () => {
    const r = mission(71).recipes[0];
    const setup = buildSettings(data, r, lv100);
    expect(setup.maxCollectability).toBe(1500);
    expect(setup.collectability).toEqual([600, 825, 1050]);
    expect(r.expert).toBe(true);
  });

  it('食物加成依百分比計算並有上限', () => {
    const steak = consumable('犎牛牛排');
    const setup = buildSettings(data, mission(1).recipes[0], lv100, { meal: { item: steak, hq: true } });
    expect(setup.effective.control).toBe(5246 + 97); // 5% 上限 97
    expect(setup.effective.cp).toBe(628 + 92); // 26% 上限 92
  });

  it('允許 65 級以上使用掌握，且專家之證只增加素質', () => {
    const recipe = mission(1).recipes[0];
    expect(buildSettings(data, recipe, { ...lv100, level: 64 }).settings.allowed[A.Manipulation]).toBe(false);
    expect(buildSettings(data, recipe, { ...lv100, level: 65 }).settings.allowed[A.Manipulation]).toBe(true);
    expect(buildSettings(data, recipe, { ...lv100, manipulation: false }).settings.allowed[A.Manipulation]).toBe(false);
    expect(lv100.manipulation).toBe(true);

    const { settings, effective } = buildSettings(data, recipe, { ...lv100, specialist: true });
    expect(effective).toEqual({ craftsmanship: 5406, control: 5266, cp: 643 });
    expect(settings.maxCp).toBe(643);
    expect(settings.allowed[A.HeartAndSoul]).toBe(false);
    expect(settings.allowed[A.QuickInnovation]).toBe(false);
  });
});

it('渴望灣 B 級 9504 / 1200 / 25 在預設素質下能用 13 步做滿', () => {
  const group = buildGroups(0, lv100, {}).find(({ setup: { settings } }) =>
    settings.maxProgress === 9504 && settings.maxQuality === 1200 && settings.maxDurability === 25,
  )!;
  const s = group.setup.settings;
  const result = solve(s);
  const { final, steps } = simulate(result.actions, s);
  expect(steps.every((step) => step.error === 0)).toBe(true);
  expect(final.prog).toBeGreaterThanOrEqual(s.maxProgress);
  expect(final.qual).toBeGreaterThanOrEqual(s.maxQuality);
  expect(result.steps).toBeLessThanOrEqual(13);
  expect(result.optimal).toBe(true);
}, 60000);

it('舊版存檔沒有掌握設定時預設開啟，已保存的關閉值會保留', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
  try {
    store.set('ff14-cosmic-macro:v2', JSON.stringify({ stats: { level: 90, craftsmanship: 4000, control: 4100, cp: 600, specialist: true } }));
    expect(loadSettings().stats).toEqual({ level: 90, craftsmanship: 4000, control: 4100, cp: 600, specialist: true, manipulation: true });
    store.set('ff14-cosmic-macro:v2', JSON.stringify({ stats: { ...DEFAULT_STATS, manipulation: false } }));
    expect(loadSettings().stats.manipulation).toBe(false);

    // 手動調整的 HQ 數量：只保留格式正確的項目
    saveHqCounts({ '1:2': [0, 3] });
    store.set('ff14-cosmic-macro:hq:v1', JSON.stringify({ ...JSON.parse(store.get('ff14-cosmic-macro:hq:v1')!), bad: [-1], worse: 'x' }));
    expect(loadHqCounts()).toEqual({ '1:2': [0, 3] });
  } finally {
    vi.unstubAllGlobals();
  }
});

it('關閉掌握時求解不使用掌握，仍能做滿', () => {
  const group = buildGroups(0, { ...lv100, manipulation: false }, {}).find(({ setup: { settings } }) =>
    settings.maxProgress === 4026 && settings.maxQuality === 5760 && settings.maxDurability === 40,
  )!;
  const s = group.setup.settings;
  expect(s.allowed[A.Manipulation]).toBe(false);
  const result = solve(s);
  const { final, steps } = simulate(result.actions, s);
  expect(steps.every((step) => step.error === 0)).toBe(true);
  expect(result.actions).not.toContain(A.Manipulation);
  expect(final.prog).toBeGreaterThanOrEqual(s.maxProgress);
  expect(final.qual).toBeGreaterThanOrEqual(s.maxQuality);
  expect(result.optimal).toBe(true);
}, 60000);

describe('計算時限', () => {
  // 渴望灣 EX+ 11400 / 29800 / 70：預設素質下品質上界遠高於可達，無法在合理時間內證明最佳
  const hard = () =>
    buildGroups(0, lv100, {}).find(({ setup: { settings } }) => settings.maxProgress === 11400 && settings.maxQuality === 29800)!.setup
      .settings;

  it('時限內回傳可完成但未證明最佳的巨集', () => {
    const s = hard();
    const t0 = Date.now();
    const result = solve(s, { timeLimitMs: 3000 });
    expect(Date.now() - t0).toBeLessThan(3000 + 2500);
    expect(result.optimal).toBe(false);
    const { final, steps } = simulate(result.actions, s);
    expect(steps.every((step) => step.error === 0)).toBe(true);
    expect(final.prog).toBeGreaterThanOrEqual(s.maxProgress);
    expect(final.qual).toBeGreaterThan(0);
  }, 30000);

  it('延長計算以上次的巨集為起點，無法完成的起始巨集會被略過', () => {
    const s = hard();
    const first = solve(s, { timeLimitMs: 2000 });
    // timeLimitMs 0：不搜尋，只驗證起始巨集
    const again = solve(s, { timeLimitMs: 0, seeds: [[A.BasicSynthesis], first.actions] });
    expect(again.actions).toEqual(first.actions);
    expect(again.quality).toBe(first.quality);
  }, 30000);
});

it('搜尋時間用盡時仍可使用通過模擬的起始巨集', () => {
  const group = buildGroups(0, lv100, { meal: { item: consumable('高山茶'), hq: false } }).find(({ setup }) =>
    setup.settings.maxProgress === 23400,
  )!;
  const s = group.setup.settings;
  const result = solve(s, { timeLimitMs: 0 });
  const { final, steps } = simulate(result.actions, s);
  expect(steps.every((step) => step.error === 0)).toBe(true);
  expect(final.prog).toBeGreaterThanOrEqual(s.maxProgress);
  expect(final.qual).toBeGreaterThanOrEqual(s.maxQuality);
  expect(result.steps).toBeLessThanOrEqual(25);
});

describe('評分換算', () => {
  it('收藏價值分數', () => {
    const tiers: [number, number, number] = [600, 825, 1050];
    expect(collectableScore(599, tiers, 1500)).toEqual({ tier: 0, points: 0 });
    expect(collectableScore(600, tiers, 1500).points).toBe(100);
    expect(collectableScore(825, tiers, 1500).points).toBe(300);
    expect(collectableScore(1050, tiers, 1500).points).toBe(700);
    expect(collectableScore(1500, tiers, 1500).points).toBe(1000);
  });

  it('HQ 機率', () => {
    expect(hqPercent(5760, 5760)).toBe(100);
    expect(hqPercent(0, 5760)).toBe(1);
  });
});

describe('依配方數值分組', () => {
  it('每顆星球的配方分組都是 8 個職業共用', () => {
    for (const planet of PLANET_IDS) {
      const groups = buildGroups(planet, lv100, {});
      expect(groups.length).toBeGreaterThan(20);
      expect(groups.length).toBeLessThan(80);
      for (const g of groups) expect(new Set(g.members.map((m) => m.mission.job)).size).toBe(8);
    }
  });

  it('渴望灣 D-1 為 4026 / 5760 / 40，並依級別編號', () => {
    const groups = buildGroups(0, lv100, {});
    expect(groups[0].label).toBe('D-1');
    const s = groups[0].setup.settings;
    expect([s.maxProgress, s.maxQuality, s.maxDurability]).toEqual([4026, 5760, 40]);
    const labels = groups.map((g) => g.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
