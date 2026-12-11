import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { exportPlanetText, downloadText } from '../app/exportText';
import {
  buildGroups,
  groupSetup,
  loadHqCounts,
  PLANET_IDS,
  planetName,
  RANKS,
  rankLabel,
  saveHqCounts,
  type AppSettings,
  type RankId,
} from '../app/model';
import { cancelAllSolves, getStatus, requestSolve, solveKey, usableResult, useStoreVersion } from '../app/solveStore';
import type { MacroOptions } from '../macro/format';
import type { Buffs } from '../sim/settings';
import { GroupCard } from './GroupCard';

interface Props {
  settings: AppSettings;
  update: (p: Partial<AppSettings>) => void;
  buffs: Buffs;
  macro: MacroOptions;
  effective: { craftsmanship: number; control: number; cp: number };
}

export function PlanetView({ settings, update, buffs, macro, effective }: Props) {
  const planets = PLANET_IDS;
  const planet = planets.includes(settings.planet) ? settings.planet : planets[0];
  const [rank, setRank] = useState<RankId | 'all'>('all');
  const [query, setQuery] = useState('');
  const [hqCounts, setHqCountsState] = useState<Record<string, number[]>>(loadHqCounts);
  const setHqCounts = useCallback((key: string, counts: number[]) => setHqCountsState((s) => ({ ...s, [key]: counts })), []);
  useEffect(() => saveHqCounts(hqCounts), [hqCounts]);
  const batch = useRef<{ ctrl: AbortController; startedAt: number } | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [now, setNow] = useState(Date.now());
  useStoreVersion();

  const stats = settings.stats;
  const groups = useMemo(() => buildGroups(planet, stats, buffs), [planet, stats, buffs]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return groups.filter((g) => {
      if (rank !== 'all' && g.rank !== rank) return false;
      if (!q) return true;
      return g.members.some((m) => `${m.mission.name} ${m.recipe.name}`.toLowerCase().includes(q));
    });
  }, [groups, rank, query]);

  const jobs = visible.map((g) => {
    const { settings } = groupSetup(g, hqCounts[g.hqKey], stats, buffs);
    return { key: solveKey(settings), settings };
  });
  const counts = { done: 0, running: 0, queued: 0, error: 0, unproven: 0, usable: 0 };
  for (const j of jobs) {
    const st = getStatus(j.key);
    if (usableResult(st)) counts.usable++;
    if (st.kind === 'done') {
      counts.done++;
      if (!st.result.optimal) counts.unproven++;
    }
    else if (st.kind === 'running') counts.running++;
    else if (st.kind === 'queued') counts.queued++;
    else if (st.kind === 'error') counts.error++;
  }
  const total = jobs.length;
  const remaining = total - counts.done;

  // 批次執行中每秒更新經過時間
  useEffect(() => {
    if (!batchRunning) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [batchRunning]);

  // 配方或有效素質變更時停止用舊設定執行的工作。
  useEffect(() => () => {
    batch.current?.ctrl.abort();
    cancelAllSolves();
  }, [planet, stats, buffs]);

  const runAll = async () => {
    batch.current?.ctrl.abort();
    const ctrl = new AbortController();
    batch.current = { ctrl, startedAt: Date.now() };
    setBatchRunning(true);
    setNow(Date.now());
    await Promise.all(jobs.map((j) => requestSolve(j.key, j.settings, ctrl.signal)));
    if (batch.current?.ctrl === ctrl) {
      batch.current = null;
      setBatchRunning(false);
    }
  };
  const stopAll = () => {
    batch.current?.ctrl.abort();
    batch.current = null;
    setBatchRunning(false);
  };

  const exportAll = () => {
    const text = exportPlanetText({
      planet,
      stats,
      buffs,
      groups: visible,
      hqCounts,
      macro,
      effective,
    });
    downloadText(`宇宙探索巨集_${planetName(planet)}_${effective.craftsmanship}-${effective.control}-${effective.cp}.txt`, text);
  };

  const elapsed = batch.current ? Math.floor((now - batch.current.startedAt) / 1000) : 0;
  const ranksPresent = RANKS.filter((r) => groups.some((g) => g.rank === r.id));

  return (
    <div className="planet-view">
      <div className="card planet-head">
        <div className="planet-tabs" role="tablist">
          {planets.map((p) => (
            <button
              key={p}
              role="tab"
              aria-selected={p === planet}
              className={p === planet ? 'planet-tab active' : 'planet-tab'}
              onClick={() => update({ planet: p })}
            >
              {planetName(p)}
            </button>
          ))}
        </div>

        <div className="batch-bar">
          <div className="batch-actions">
            {batchRunning ? (
              <button className="primary" onClick={stopAll}>
                ■ 停止計算
              </button>
            ) : (
              <button className="primary" onClick={runAll} disabled={remaining === 0}>
                ▶ 一鍵計算{rank === 'all' && !query ? '整顆星球' : '顯示中的配方'}（{remaining > 0 ? `${remaining} 組未算` : '已全部完成'}）
              </button>
            )}
            <button onClick={exportAll} disabled={counts.usable === 0}>
              ⇩ 匯出巨集文字檔
            </button>
          </div>
          <div className="progress" aria-label="計算進度">
            <div className="progress-bar">
              <span style={{ width: `${total ? (100 * counts.done) / total : 0}%` }} />
            </div>
            <span className="muted">
              已完成 {counts.done} / {total} 組
              {counts.unproven > 0 && `（${counts.unproven} 組未證明最佳）`}
              {counts.running > 0 && ` · 計算中 ${counts.running}`}
              {counts.queued > 0 && ` · 排隊 ${counts.queued}`}
              {counts.error > 0 && ` · 計算失敗 ${counts.error}`}
              {batchRunning && ` · ${elapsed} 秒`}
            </span>
          </div>
        </div>

        <div className="filters-row">
          <div className="chips">
            <button className={rank === 'all' ? 'chip on' : 'chip'} onClick={() => setRank('all')}>
              全部
            </button>
            {ranksPresent.map((r) => (
              <button key={r.id} className={rank === r.id ? 'chip on' : 'chip'} onClick={() => setRank(r.id)}>
                {r.label}
              </button>
            ))}
          </div>
          <input type="search" placeholder="搜尋任務或道具名稱" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <p className="muted small-text">
          同一級別的配方要求在 8 個職業間完全相同，因此依「進展 / 品質 / 耐久」等數值分組，每組只需一個巨集。共 {groups.length} 組。
        </p>
      </div>

      {RANKS.filter((r) => visible.some((g) => g.rank === r.id)).map((r) => (
        <section key={r.id} className="rank-section">
          <h2 className="rank-title">{rankLabel(r.id)} 級{r.id === 'M' || r.id === 'R' ? '任務' : ''}</h2>
          {visible
            .filter((g) => g.rank === r.id)
            .map((g) => (
              <GroupCard
                key={g.key}
                highlight={query.trim().toLowerCase() || undefined}
                group={g}
                hqCounts={hqCounts[g.hqKey]}
                setHqCounts={setHqCounts}
                stats={stats}
                buffs={buffs}
                macro={macro}
              />
            ))}
        </section>
      ))}
      {!visible.length && <div className="card empty">沒有符合條件的配方</div>}
    </div>
  );
}
