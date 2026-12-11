/**
 * 匯出整顆星球的巨集為純文字（方便貼到文件或分享）。
 */
import { actionName, buildMacros, macroSeconds, type MacroOptions } from '../macro/format';
import { A, LEVEL } from '../sim/actions';
import type { Buffs, CrafterStats } from '../sim/settings';
import { data, groupSetup, planetName, type RecipeGroup } from './model';
import { getStatus, solveKey, usableResult } from './solveStore';

export function exportPlanetText(opts: {
  planet: number;
  stats: CrafterStats;
  buffs: Buffs;
  groups: RecipeGroup[];
  hqCounts: Record<string, number[]>;
  macro: MacroOptions;
  effective: { craftsmanship: number; control: number; cp: number };
}): string {
  const { stats, buffs, groups, hqCounts, macro, effective } = opts;
  const out: string[] = [];
  out.push(`FF14 宇宙探索 生產巨集 — ${planetName(opts.planet)}（繁中服）`);
  const food = [buffs.meal && buffs.meal.item.name + (buffs.meal.hq ? ' HQ' : ''), buffs.potion && buffs.potion.item.name + (buffs.potion.hq ? ' HQ' : '')]
    .filter(Boolean)
    .join('、');
  out.push(
    `素質：Lv${stats.level} 作業精度 ${effective.craftsmanship} / 加工精度 ${effective.control} / CP ${effective.cp}` +
      (food ? `（含 ${food}）` : '') +
      (stats.specialist ? '・專家' : '') +
      (stats.manipulation === false && stats.level >= LEVEL[A.Manipulation] ? `・不使用${actionName(data, A.Manipulation)}` : ''),
  );
  out.push(`產生時間：${new Date().toLocaleString('zh-TW')}`);
  out.push('');

  for (const g of groups) {
    const setup = groupSetup(g, hqCounts[g.hqKey], stats, buffs);
    const s = setup.settings;
    const status = getStatus(solveKey(s));
    out.push('────────────────────────────────');
    const tags = [
      g.expert && '高難度配方',
      setup.collectability && `收藏價值門檻 ${setup.collectability.join('/')}`,
      s.initialQuality && `初期品質 ${s.initialQuality}`,
      g.ssh && `宇宙穩手×${g.ssh}`,
    ].filter(Boolean);
    out.push(`【${g.label}】進展 ${s.maxProgress} / 品質 ${s.maxQuality} / 耐久 ${s.maxDurability}${tags.length ? '（' + tags.join('，') + '）' : ''}`);
    const names = [...new Set(g.members.map((m) => m.recipe.name))];
    out.push(`適用：${names.join('、')}`);
    // 延長計算中的組別匯出上一份結果
    const r = usableResult(status);
    if (!r) {
      const message = status.kind === 'running' ? '計算中' : status.kind === 'queued' ? '排隊中' : status.kind === 'error' ? '計算失敗' : '尚未計算';
      out.push(`（${message}）`);
      out.push('');
      continue;
    }
    if (!r.actions.length) {
      out.push(r.optimal ? '以此素質無法完成。' : '計算時限內找不到能完成的巨集（不代表無法完成）。');
      out.push('');
      continue;
    }
    const q = Math.min(r.final.qual, s.maxQuality);
    out.push(
      `結果：品質 ${q}/${s.maxQuality}${setup.collectability ? `（收藏價值 ${Math.floor(q / 10)}）` : ''}・${r.steps} 行・約 ${macroSeconds(r.actions, macro)} 秒` +
        (r.optimal ? '' : '・未證明最佳'),
    );
    buildMacros(data, r.actions, macro).forEach((m, i, all) => {
      if (all.length > 1) out.push(`〔巨集 ${i + 1}/${all.length}〕`);
      out.push(m);
    });
    out.push('');
  }
  return out.join('\n');
}

export function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
