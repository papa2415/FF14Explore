import { useEffect, useState } from 'react';
import { data, qualityWarning } from '../app/model';
import { EXTENDED_TIME_LIMIT_MS, type SolveStatus } from '../app/solveStore';
import type { MissionRecipe } from '../data/types';
import { actionName, buildMacros, macroSeconds, type MacroOptions } from '../macro/format';
import type { ActionId } from '../sim/actions';
import { collectableScore, hqPercent, type RecipeSetup } from '../sim/settings';
import { gsOf, innOf, iqOf, manipOf, mmOf, simulate, venOf, wnOf } from '../sim/sim';
import type { SolveResult } from '../solver/solver';
import { MacroBox } from './MacroBox';

function durationText(ms: number): string {
  return ms >= 60_000 && ms % 60_000 === 0 ? `${ms / 60_000} 分鐘` : `${Math.round(ms / 1000)} 秒`;
}

const EXTEND_LABEL = `延長計算（上限 ${durationText(EXTENDED_TIME_LIMIT_MS)}）`;
const UNPROVEN_HINT = '計算時限內無法證明沒有更好的巨集，可能還有品質更高或行數更少的做法。';

/** 計算中每 0.5 秒更新一次經過時間（光束搜尋期間可能好幾秒沒有進度訊息） */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** 計算中的簡短狀態列 */
export function StatusLine({ status, onSolve, onCancel }: { status: SolveStatus; onSolve: () => void; onCancel: () => void }) {
  const now = useNow(status.kind === 'running');
  if (status.kind === 'queued') {
    return (
      <div className="solving muted">
        {status.previous ? '延長計算排隊中…' : '排隊中…'}
        <button className="small" onClick={onCancel}>取消這組</button>
      </div>
    );
  }
  if (status.kind === 'running') {
    const p = status.progress;
    const elapsed = Math.max(0, now - status.startedAt);
    // 搜尋到時限後還要一兩秒整理結果，不讓秒數看起來超過上限
    const wrapping = elapsed >= status.timeLimitMs;
    return (
      <div className="solving">
        <span className="spinner" aria-hidden />
        {status.previous ? '延長計算中…' : '計算中…'}
        <span className="muted">
          {' '}
          {wrapping
            ? `已達搜尋上限 ${durationText(status.timeLimitMs)}，整理結果中`
            : `${Math.floor(elapsed / 1000)} 秒 / 搜尋上限 ${durationText(status.timeLimitMs)}`}
          {p && ` · 已檢查 ${p.nodes.toLocaleString()} 個狀態`}
          {p && p.bestSteps > 0 && ` · 目前最佳：品質 ${p.bestQuality}、${p.bestSteps} 行`}
        </span>
        <button className="small" onClick={onCancel}>停止這組</button>
      </div>
    );
  }
  if (status.kind === 'error') {
    return (
      <div className="solving error">
        求解失敗：{status.message}
        <button className="small" onClick={onSolve}>重算這組</button>
      </div>
    );
  }
  return (
    <div className="solving muted">
      尚未計算
      <button className="small" onClick={onSolve}>
        只算這組
      </button>
    </div>
  );
}

/** 結果摘要 + 巨集 + 逐步模擬。onExtend：未證明最佳時可延長計算（延長中不顯示按鈕） */
export function ResultView({
  result: r,
  setup,
  recipe,
  macro,
  onExtend,
}: {
  result: SolveResult;
  setup: RecipeSetup;
  recipe: MissionRecipe;
  macro: MacroOptions;
  onExtend?: () => void;
}) {
  const [showSteps, setShowSteps] = useState(false);
  const s = setup.settings;
  if (!r.actions.length) {
    if (r.optimal) return <div className="error">以目前素質無法完成這個配方。</div>;
    return (
      <div className="solving warn-text">
        計算時限內找不到能完成的巨集（不代表無法完成）。
        {onExtend && (
          <button className="small" onClick={onExtend}>
            {EXTEND_LABEL}
          </button>
        )}
      </div>
    );
  }
  // 遊戲中品質不會超過上限
  const q = Math.min(r.final.qual, s.maxQuality);
  const coll = Math.floor(q / 10);
  const score = setup.collectability ? collectableScore(coll, setup.collectability, setup.maxCollectability) : null;
  const macros = buildMacros(data, r.actions, macro);
  const secs = macroSeconds(r.actions, macro);
  const hqp = recipe.hq ? hqPercent(q, s.maxQuality) : null;
  const qWarn = qualityWarning(q, recipe.reqQ);

  return (
    <div className="result">
      {qWarn && <div className="error quality-warning">{qWarn}</div>}
      <div className="result-summary">
        {q >= s.maxQuality && <div className="badge ok">品質全滿</div>}
        <div>
          品質 <b>{q.toLocaleString()}</b> / {s.maxQuality.toLocaleString()}
          <span className="muted">（{Math.floor((q * 100) / Math.max(1, s.maxQuality))}%）</span>
        </div>
        {score && (
          <div>
            收藏價值 <b>{coll}</b>
            <span className="muted">（{score.tier ? `約 ${score.points} 分` : '未達最低門檻'}）</span>
          </div>
        )}
        {!score && hqp !== null && (
          <div>
            HQ 機率 <b>{hqp}%</b>
          </div>
        )}
        <div>
          <b>{r.steps}</b> 行 · 約 <b>{secs}</b> 秒
        </div>
        {r.optimal ? (
          <div className="muted" title={`耗時 ${(r.elapsedMs / 1000).toFixed(1)} 秒`}>
            ✓ 已證明最佳
          </div>
        ) : (
          <div className="warn-text" title={UNPROVEN_HINT}>
            ⚠ 未證明最佳
          </div>
        )}
        {!r.optimal && onExtend && (
          <button className="small" onClick={onExtend} title={UNPROVEN_HINT}>
            {EXTEND_LABEL}
          </button>
        )}
      </div>
      <div className="macros">
        {macros.map((m, i) => (
          <MacroBox key={i} index={i} total={macros.length} text={m} />
        ))}
      </div>
      <button className="ghost small" onClick={() => setShowSteps(!showSteps)}>
        {showSteps ? '隱藏逐步模擬' : '顯示逐步模擬'}
      </button>
      {showSteps && <StepTable actions={r.actions} setup={setup} />}
    </div>
  );
}

function StepTable({ actions, setup }: { actions: ActionId[]; setup: RecipeSetup }) {
  const s = setup.settings;
  const sim = simulate(actions, s);
  return (
    <div className="table-wrap">
      <table className="steps">
        <thead>
          <tr>
            <th>#</th>
            <th>技能</th>
            <th>進展</th>
            <th>品質</th>
            <th>耐久</th>
            <th>CP</th>
            <th>內靜</th>
            <th>效果</th>
          </tr>
        </thead>
        <tbody>
          {sim.steps.map((st, i) => {
            const e = st.state.eff;
            const buffs = [
              innOf(e) && `改革${innOf(e)}`,
              gsOf(e) && `闊步${gsOf(e)}`,
              venOf(e) && `崇敬${venOf(e)}`,
              wnOf(e) && `儉約${wnOf(e)}`,
              manipOf(e) && `掌握${manipOf(e)}`,
              mmOf(e) && `堅信${mmOf(e)}`,
            ].filter(Boolean);
            return (
              <tr key={i} className={st.error ? 'err' : ''}>
                <td>{i + 1}</td>
                <td>{actionName(data, st.action)}</td>
                <td>
                  {st.state.prog}/{s.maxProgress}
                </td>
                <td>{Math.min(st.state.qual, s.maxQuality)}</td>
                <td>{st.state.dur}</td>
                <td>{st.state.cp}</td>
                <td>{iqOf(e)}</td>
                <td className="muted">{buffs.join(' ')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
