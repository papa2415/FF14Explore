/**
 * 遊戲資料與設定計算的正確性（數值對照 consolegameswiki）。
 */
import { describe, expect, it, vi } from 'vitest';
import rawData from '../src/data/gamedata.json';
import type { GameData } from '../src/data/types';
import { buildSettings, collectableScore, CrafterStats, hqPercent } from '../src/sim/settings';
import {
  buildGroups,
  categoryOf,
  chainOf,
  CATEGORIES,
  conditionText,
  DEFAULT_STATS,
  hasTicketReward,
  loadHqCounts,
  loadSettings,
  memberMatches,
  membersFor,
  missionNote,
  missionsOf,
  PLANET_IDS,
  qualityRequirementTag,
  qualityWarning,
  rewardItems,
  rewardText,
  saveSettings,
  saveHqCounts,
} from '../src/app/model';
import { exportPlanetText } from '../src/app/exportText';
import { DEFAULT_MACRO_OPTIONS } from '../src/macro/format';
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

  it('各配方等級保留製作狀態旗標，同組配方也可能有不同狀態', () => {
    for (const record of Object.values(data.rlvls)) {
      expect(Number.isInteger(record.conditionsFlag)).toBe(true);
      expect(record.conditionsFlag).toBeGreaterThan(0);
    }
    expect(mission(71).recipes.map((r) => data.rlvls[r.rlvl].conditionsFlag)).toEqual([19, 67, 35]);
    expect(mission(616).recipes.map((r) => data.rlvls[r.rlvl].conditionsFlag)).toEqual([995, 995]);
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
    expect(loadSettings().cosmicTool).toBe(false);
    saveSettings({ ...loadSettings(), cosmicTool: true });
    expect(loadSettings().cosmicTool).toBe(true);
    store.set('ff14-cosmic-macro:v2', JSON.stringify({ stats: { ...DEFAULT_STATS, manipulation: false } }));
    expect(loadSettings().stats.manipulation).toBe(false);

    // 顯示職業：沒有存過時為全部職業；0（木工師）也要保留；不合法的值改回全部
    expect(loadSettings().job).toBeNull();
    for (const [saved, expected] of [[0, 0], [7, 7], [8, null], [-1, null], ['1', null], [1.5, null]] as const) {
      store.set('ff14-cosmic-macro:v2', JSON.stringify({ job: saved }));
      expect(loadSettings().job, `job ${saved}`).toBe(expected);
    }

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

  it('渴望灣 D-1 為 4026 / 5760 / 40，並依分類編號', () => {
    const groups = buildGroups(0, lv100, {});
    expect(groups[0].label).toBe('D-1');
    const s = groups[0].setup.settings;
    expect([s.maxProgress, s.maxQuality, s.maxDurability]).toEqual([4026, 5760, 40]);
    const labels = groups.map((g) => g.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});

describe('任務分類', () => {
  const cat = (id: number) => categoryOf(mission(id));

  it('A階基礎任務含【高難】，臨時任務分時間限定與天氣限定，連續任務跟第一段同類（法恩娜鍛造師）', () => {
    expect([587, 593, 600].map(cat)).toEqual(['D', 'C', 'B']);
    for (const id of [608, 613, 614, 618, 619, 620, 621, 622]) expect(cat(id), `mission ${id}`).toBe('A');
    for (const id of [616, 623, 624, 625, 626, 627, 628]) expect(cat(id), `mission ${id}`).toBe('T');
    for (const id of [615, 617]) expect(cat(id), `mission ${id}`).toBe('W');
    expect(cat(1010)).toBe('R');
  });

  it('ET 00:00 開始的任務也算時間限定，條件文字正確', () => {
    for (const id of [40, 581, 658]) expect(cat(id), `mission ${id}`).toBe('T');
    expect(conditionText(mission(40))).toBe('ET 00:00–01:59');
    expect(conditionText(mission(658))).toBe('ET 00:00–03:59');
    expect(conditionText(mission(616))).toBe('ET 20:00–23:59');
    expect(conditionText(mission(617))).toBe('天氣：小雨');
    expect(conditionText(mission(613))).toBeNull();
  });

  it('連續任務標出前一個任務與第一段的條件', () => {
    expect(chainOf(mission(628)).head.id).toBe(626);
    expect(chainOf(mission(628)).depth).toBe(2);
    expect(missionNote(mission(627))).toBe(`接續「${mission(626).name}」（ET 12:00–13:59）`);
    expect(missionNote(mission(628))).toBe(`接續「${mission(627).name}」（第一段 ET 12:00–13:59）`);
    expect(missionNote(mission(619))).toBe(`接續「${mission(618).name}」`);
    expect(missionNote(mission(616))).toBe('ET 20:00–23:59');
  });

  it('分組不再有 EX 編號，組內任務的分類與難度一致', () => {
    const expected: Record<number, { total: number; A: number; T: number; W: number }> = {
      0: { total: 51, A: 15, T: 9, W: 4 },
      1: { total: 47, A: 12, T: 11, W: 3 },
    };
    for (const planet of PLANET_IDS) {
      const groups = buildGroups(planet, lv100, {});
      for (const g of groups) {
        expect(g.label).not.toMatch(/^EX/);
        for (const m of g.members) {
          expect(categoryOf(m.mission)).toBe(g.category);
          expect(m.mission.group).toBe(g.level);
        }
      }
      const e = expected[planet];
      if (!e) continue;
      const count = (c: string) => groups.filter((g) => g.category === c).length;
      expect([groups.length, count('A'), count('T'), count('W')]).toEqual([e.total, e.A, e.T, e.W]);
    }
  });

  it('法恩娜 619（基礎連續）與 623（時間限定）數值相同，但分在不同組', () => {
    const groups = buildGroups(1, lv100, {});
    const of = (id: number) => groups.find((g) => g.members.some((m) => m.mission.id === id))!;
    expect(of(619).category).toBe('A');
    expect(of(623).category).toBe('T');
    expect(of(619)).not.toBe(of(623));
    expect(of(619).setup.settings).toEqual(of(623).setup.settings);
  });

  it('搜尋可以比對天氣與時段', () => {
    const groups = buildGroups(1, lv100, {});
    const rain = groups.filter((g) => g.members.some((m) => memberMatches(m, '小雨')));
    expect(rain.length).toBeGreaterThan(0);
    expect(rain.every((g) => g.category === 'W')).toBe(true);
    expect(groups.some((g) => g.members.some((m) => memberMatches(m, 'et 12:00')))).toBe(true);
  });
});

describe('任務報酬與品質要求', () => {
  it('票據任務涵蓋 48 個任務的 80 個配方，包含未標為高難度的配方', () => {
    const missions = data.missions.filter(hasTicketReward);
    const matches = data.missions.filter(mission => mission.recipes.some(recipe => memberMatches({ mission, recipe }, '票據')));
    expect(matches).toEqual(missions);
    expect(missions).toHaveLength(48);
    expect(missions.flatMap((m) => m.recipes)).toHaveLength(80);
    expect(missions.filter((m) => m.recipes.every((r) => !r.expert))).toHaveLength(16);
    expect(missions.filter((m) => m.job === 1).map((m) => m.id)).toEqual([616, 617, 625, 626, 627, 628]);
  });

  it('只有發放正數探索計畫票據的任務才符合條件', () => {
    const m = mission(628);
    const withItem = (id: number, amount: number) => ({ ...m, reward: { ...m.reward!, items: [{ id, amount }] } });
    expect(hasTicketReward({ ...m, reward: null })).toBe(false);
    expect(hasTicketReward(mission(608))).toBe(false);
    expect(hasTicketReward(withItem(45690, 10))).toBe(false);
    expect(hasTicketReward(withItem(47594, 0))).toBe(false);
    expect(hasTicketReward(withItem(47594, -1))).toBe(false);
    expect(hasTicketReward(withItem(47594, 1))).toBe(true);
  });

  it('報酬與遊戲任務畫面相同：基本值，研究資料照資料順序（608 的截圖是 17、14、III 12、II 12、I 12）', () => {
    expect(rewardItems(mission(608)).map((it) => [it.kind, it.icon, it.amount])).toEqual([
      ['cosmo', '宇', 17],
      ['planet', '法', 14],
      ['research', 'III', 12],
      ['research', 'II', 12],
      ['research', 'I', 12],
    ]);
    expect(rewardText(mission(608))).toBe('報酬：宇宙信用點數 17・法恩娜信用點數 14・鍛造宇宙資料III 12・II 12・I 12');
    expect(mission(628).reward).toEqual({
      cosmo: 98,
      planet: 65,
      research: [
        { type: 5, amount: 34 },
        { type: 4, amount: 50 },
        { type: 3, amount: 50 },
      ],
      items: [{ id: 47594, amount: 115 }],
    });
    expect(rewardText(mission(628))).toBe('報酬：宇宙信用點數 98・法恩娜信用點數 65・鍛造宇宙資料V 34・IV 50・III 50・法恩娜探索計畫票據 115');
    expect(rewardItems(mission(1)).find((it) => it.kind === 'planet')).toMatchObject({ name: '月球信用點數', icon: '月' });
    // 所有任務的報酬都有繁中名稱（沒有用到備用名稱）
    for (const m of data.missions) {
      expect(m.reward, `mission ${m.id}`).not.toBeNull();
      for (const it of rewardItems(m)) expect(it.name, `mission ${m.id}`).not.toMatch(/^(宇宙資料|道具 |星球信用點數)/);
    }
  });

  it('要求滿品質的配方：標籤與未達品質的警告', () => {
    const [plating, rod] = mission(616).recipes;
    expect([plating.reqQ, rod.reqQ]).toEqual([29700, 0]);
    expect(mission(628).recipes.map((r) => r.reqQ)).toEqual([23000, 32300]);
    expect(qualityRequirementTag(29700, 29700)).toBe('需滿品質');
    expect(qualityRequirementTag(20000, 29700)).toBe('需品質 ≥ 20000');
    expect(qualityRequirementTag(0, 29700)).toBeNull();
    expect(qualityWarning(29699, 29700)).toContain('29700');
    expect(qualityWarning(29700, 29700)).toBeNull();
    expect(qualityWarning(100, 0)).toBeNull();
  });

  it('分類名稱沿用繁中服用語', () => {
    const titles = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.title]));
    expect(titles.D).toBe('D階任務');
    expect(titles.T).toBe('臨時任務・時間限定任務');
    expect(titles.W).toBe('臨時任務・天氣限定任務');
    expect(buildGroups(1, lv100, {}).some((g) => g.label === '天氣-1')).toBe(true);
  });
});

describe('顯示職業', () => {
  it('只取所選職業的任務，同一任務的多個同組配方合併成一筆', () => {
    const groups = buildGroups(0, lv100, {});
    const g71 = groups.find((g) => g.members.some((m) => m.mission.id === 71))!;
    expect(membersFor(g71, 1).every((m) => m.mission.job === 1)).toBe(true);
    expect(membersFor(g71, null)).toBe(g71.members);
    const merged = missionsOf(membersFor(g71, 1));
    expect(merged).toHaveLength(1);
    expect(merged[0].mission.id).toBe(71);
    expect(merged[0].recipes).toHaveLength(3);
    // 木工師（ID 0）也要能篩選
    expect(membersFor(g71, 0).length).toBeGreaterThan(0);
    expect(membersFor(g71, 0).every((m) => m.mission.job === 0)).toBe(true);
  });

  it('選了職業時搜尋只比對該職業的任務（法恩娜「小雨」在木工師與鍛造師命中不同組）', () => {
    const groups = buildGroups(1, lv100, {});
    const hits = (job: number) => groups.filter((g) => membersFor(g, job).some((m) => memberMatches(m, '小雨'))).map((g) => g.label);
    const crp = hits(0);
    const bsm = hits(1);
    expect(crp.length).toBeGreaterThan(0);
    expect(bsm.length).toBeGreaterThan(0);
    expect(crp.some((l) => bsm.includes(l))).toBe(false);
  });

  it('匯出：選了職業時附上該職業的任務、條件與獎勵；全部職業時不列', () => {
    const groups = buildGroups(1, lv100, {}).filter((g) => g.category === 'T');
    const opts = {
      planet: 1,
      stats: lv100,
      buffs: {},
      groups,
      hqCounts: {},
      macro: { ...DEFAULT_MACRO_OPTIONS },
      effective: { craftsmanship: lv100.craftsmanship, control: lv100.control, cp: lv100.cp },
    };
    const bsm = exportPlanetText({ ...opts, job: 1 });
    expect(bsm).toContain('職業：鍛造師');
    expect(bsm).toContain(`・${mission(628).name}`);
    expect(bsm).toContain('｜接續「');
    expect(bsm).toContain('　報酬：宇宙信用點數 98・法恩娜信用點數 65・鍛造宇宙資料V 34・IV 50・III 50・法恩娜探索計畫票據 115');
    expect(bsm).toContain('需滿品質');
    // 甲冑師的同名任務（670）做的是圓形玻璃花窗，不應出現
    expect(mission(670).name).toBe(mission(628).name);
    expect(bsm).not.toContain('異星的圓形玻璃花窗');
    const all = exportPlanetText({ ...opts, job: null });
    expect(all).not.toContain('職業：');
    expect(all).not.toContain('報酬：');
  });
});
