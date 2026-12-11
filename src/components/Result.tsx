import { useState } from 'react';
import { data } from '../app/model';
import type { SolveStatus } from '../app/solveStore';
import type { MissionRecipe } from '../data/types';
import { actionName, buildMacros, macroSeconds, type MacroOptions } from '../macro/format';
import type { ActionId } from '../sim/actions';
import { collectableScore, hqPercent, type RecipeSetup } from '../sim/settings';
import { gsOf, innOf, iqOf, manipOf, mmOf, simulate, venOf, wnOf } from '../sim/sim';
import { MacroBox } from './MacroBox';

/** 計算中的簡短狀態列 */
export function StatusLine({ status, onSolve, onCancel }: { status: SolveStatus; onSolve: () => void; onCancel: () => void }) {
  if (status.kind === 'queued') {
    return (
      <div className="solving muted">
        排隊中…
        <button className="small" onClick={onCancel}>取消這組</button>
      </div>
    );
  }
  if (status.kind === 'running') {
    const p = status.progress;
    return (
      <div className="solving">
        <span className="spinner" aria-hidden />
        計算中…
        {p && (
          <span className="muted">
            {' '}
            {(p.elapsedMs / 1000).toFixed(1)} 秒
            {` · 已檢查 ${p.nodes.toLocaleString()} 個狀態`}
            {p.bestSteps > 0 && ` · 目前最佳：品質 ${p.bestQuality}、${p.bestSteps} 行`}
          </span>
        )}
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

/** 結果摘要 + 巨集 + 逐步模擬 */
export function ResultView({
  status,
  setup,
  recipe,
  macro,
}: {
  status: Extract<SolveStatus, { kind: 'done' }>;
  setup: RecipeSetup;
  recipe: MissionRecipe;
  macro: MacroOptions;
}) {
  const [showSteps, setShowSteps] = useState(false);
  const s = setup.settings;
  const r = status.result;
  if (!r.actions.length) {
    return <div className="error">以目前素質無法完成這個配方。</div>;
  }
  // 遊戲中品質不會超過上限
  const q = Math.min(r.final.qual, s.maxQuality);
  const coll = Math.floor(q / 10);
  const score = setup.collectability ? collectableScore(coll, setup.collectability, setup.maxCollectability) : null;
  const macros = buildMacros(data, r.actions, macro);
  const secs = macroSeconds(r.actions, macro);
  const hqp = recipe.hq ? hqPercent(q, s.maxQuality) : null;

  return (
    <div className="result">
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
        <div className="muted" title={`耗時 ${(r.elapsedMs / 1000).toFixed(1)} 秒`}>
          ✓ 已證明最佳
        </div>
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
