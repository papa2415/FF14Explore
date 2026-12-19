import { useEffect, useMemo, useRef, useState } from 'react';
import { data, type GroupMember } from '../app/model';
import { actionName } from '../macro/format';
import { A, type ActionId } from '../sim/actions';
import {
  availableActions, conditionEffect, conditionName, expectedCondition, miracleConditions,
  outcome, recipeConditions, recommend,
} from '../sim/advisor';
import { craftStep, startCraft, successRate, type Condition, type CraftState } from '../sim/expert';
import { buildSettings, type Buffs, type CrafterStats } from '../sim/settings';
import { CraftCorrection } from './CraftCorrection';
import './CraftAssistant.css';

interface Props {
  member: GroupMember;
  hq: number[];
  stats: CrafterStats;
  buffs: Buffs;
  cosmicTool: boolean;
  onToolChange: (enabled: boolean) => void;
  onClose: () => void;
}

interface Frame {
  state: CraftState;
  charges: number;
  until: number;
  note?: string;
}

const effects = [
  ['mm', '堅信'], ['ven', '崇敬'], ['inn', '改革'], ['gs', '闊步'], ['wn', '儉約'], ['manip', '掌握'],
] as const;

const skill = (a: ActionId) => actionName(data, a);

function Meter({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div className="craft-meter">
      <div><span>{label}</span><b>{value.toLocaleString()} <small>/ {max.toLocaleString()}</small></b></div>
      <div aria-hidden="true"><span style={{ width: Math.min(100, 100 * value / Math.max(1, max)) + '%' }} /></div>
    </div>
  );
}

function changes(before: CraftState, after: CraftState, action: ActionId) {
  const parts = [];
  for (const [key, label] of [['prog', '進展'], ['qual', '品質'], ['dur', '耐久'], ['cp', 'CP'], ['iq', '內靜']] as const) {
    const delta = after[key] - before[key];
    if (delta) parts.push(label + ' ' + (delta > 0 ? '+' : '') + delta.toLocaleString());
  }
  for (const [key, label] of effects) {
    if (after[key] > before[key]) parts.push(label + ' ' + after[key] + ' 步');
  }
  if (action === A.TrainedPerfection) parts.push('下次耐久消耗為 0');
  if (action === A.Observe) parts.push('可接續上級加工');
  return parts.join('　') || '推進一步';
}

function useSeconds(until: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    if (!until || until <= Date.now()) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [until]);
  return Math.max(0, Math.min(45, Math.ceil((until - now) / 1000)));
}

export function CraftAssistant({ member, hq, stats, buffs, cosmicTool, onToolChange, onClose }: Props) {
  const { mission, recipe } = member;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  const setup = useMemo(() => buildSettings(data, recipe, stats, buffs, mission.ssh, hq), [recipe, stats, buffs, mission, hq]);
  const s = useMemo(() => ({ ...setup.settings, cosmicTool }), [setup, cosmicTool]);
  const initial = (): Frame => ({ state: startCraft(s), charges: mission.miracle, until: 0 });
  const [history, setHistory] = useState(() => [initial()]);
  const frame = history[history.length - 1];
  const st = frame.state;
  const [override, setOverride] = useState<ActionId | null>(null);
  const [success, setSuccess] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'play' | 'correct' | 'miracle'>('play');
  const remaining = useSeconds(frame.until);
  const result = outcome(st, s, recipe.reqQ);
  const playing = result === 'ongoing';
  const advised = useMemo(() => recommend(st, s, recipe.reqQ), [st, s, recipe.reqQ]);
  const action = override ?? advised;
  const rate = action === null ? 0 : successRate(st, action);
  const predicted = action === null ? null : craftStep(st, action, s, 'normal', success !== false);
  const end = predicted && outcome(predicted, s, recipe.reqQ);
  const normal = recipeConditions(recipe.expert, setup.record.conditionsFlag);
  const nextConditions = remaining || mode === 'miracle' ? miracleConditions :
    st.condition === 'omen' || st.condition === 'excellent' ? [expectedCondition(st.condition)] : normal;
  const correctionConditions = mission.miracle ? [...new Set([...normal, ...miracleConditions])] : normal;

  function update(frames: Frame[]) {
    setHistory(frames);
    setOverride(null);
    setSuccess(null);
    setMode('play');
  }

  function report(next: Condition) {
    if (mode === 'miracle') {
      update([...history, { state: { ...st, condition: next }, charges: frame.charges - 1, until: Date.now() + 45000, note: '已使用奇蹟之材' }]);
    } else if (predicted && action !== null && (rate === 100 || success !== null)) {
      update([...history, {
        ...frame, state: { ...predicted, condition: next },
        note: skill(action) + (success === false ? '失敗' : '成功'),
      }]);
    }
  }

  const needsResult = rate < 100 && success === null;
  const conditionButtons = (
    <div className="craft-conditions">
      {nextConditions.map(c => (
        <button key={c} className={'condition-' + c} title={conditionEffect(c, cosmicTool)} onClick={() => report(c)}>
          {conditionName[c]}
        </button>
      ))}
    </div>
  );

  return (
    <dialog ref={dialog} className="craft-helper" aria-labelledby="craft-title" onCancel={onClose}>
      <header className="craft-header">
        <h2 id="craft-title"><span aria-hidden="true">✦</span> 高難製作助手</h2>
        <button type="button" className="ghost craft-close" aria-label="關閉助手" onClick={onClose}>×</button>
      </header>
      <div className="craft-body">
        <div className="craft-identity">
          <div className="craft-options">
            <span className="muted">{data.jobs[mission.job].name} · {mission.name}</span>
            <label title="高品質狀態的品質上升量由 1.5 倍變為 1.75 倍">
              <input type="checkbox" checked={cosmicTool} onChange={e => {
                setSuccess(null);
                onToolChange(e.target.checked);
              }} />
              宇宙工具 ×1.75
            </label>
          </div>
          <strong>{recipe.name}</strong>
          {recipe.reqQ > 0 && <span className="tag warn">需品質 {recipe.reqQ.toLocaleString()}</span>}
          {setup.collectability && <span className="tag info">收藏 {Math.floor(st.qual / 10)} · 門檻 {setup.collectability.join(' / ')}</span>}
        </div>
        {mode === 'correct' ? (
          <CraftCorrection state={st} settings={s} conditions={correctionConditions}
            onCancel={() => setMode('play')}
            onSave={state => update([...history, { ...frame, state, note: '已校正' }])} />
        ) : (
          <>
            <div className="craft-meters">
              <Meter label="進展" value={st.prog} max={s.maxProgress} />
              <Meter label="品質" value={st.qual} max={s.maxQuality} />
              <Meter label="耐久" value={st.dur} max={s.maxDurability} />
              <Meter label="CP" value={st.cp} max={s.maxCp} />
            </div>
            <div className="craft-buffs">
              <span>內靜 ×{st.iq}</span>
              {effects.map(([key, label]) => st[key] > 0 && <span key={key}>{label} {st[key]}</span>)}
              {st.tp === 'active' && <span>工匠的絕技</span>}
              {st.expedience && <span>可用冒進</span>}
              {mission.miracle > 0 && playing && mode === 'play' && (
                <button disabled={!remaining && !frame.charges} onClick={() => {
                  if (remaining) update([...history, { ...frame, until: 0, note: '已結束奇蹟之材' }]);
                  else setMode('miracle');
                }}>{remaining ? '結束奇蹟之材 · ' + remaining + ' 秒' : '奇蹟之材 ×' + frame.charges}</button>
              )}
            </div>
            {mode === 'miracle' ? (
              <div className="craft-report">
                <h3>已在遊戲中使用奇蹟之材？</h3>
                <p>點選生效後的目前狀態，開始 45 秒倒數。這會消耗 1 次，不推進步數。</p>
                {conditionButtons}
                <button className="ghost small" onClick={() => setMode('play')}>取消</button>
              </div>
            ) : !playing ? (
              <div role="status" className={'craft-end ' + (result === 'complete' ? 'success' : 'error')}>
                <h3>{result === 'complete' ? '製作完成' : result === 'quality' ? '製作失敗，品質未達要求' : '製作失敗，耐久已耗盡'}</h3>
                <div>共 {st.step - 1} 步 · 最終品質 {st.qual.toLocaleString()}</div>
              </div>
            ) : (
              <>
                <div className="craft-step" aria-live="polite">
                  <b>第 {st.step} 步</b>
                  <strong className={'condition-' + st.condition}>{conditionName[st.condition]}</strong>
                  <small>{conditionEffect(st.condition, cosmicTool)}</small>
                </div>
                <section className="craft-suggestion">
                  <div className="craft-choice">
                    <span>{override !== null ? '已改用' : '推薦下一步'}</span>
                    <select aria-label="改用其他技能" value={override ?? ''} onChange={event => {
                      setOverride(event.target.value === '' ? null : Number(event.target.value) as ActionId);
                      setSuccess(null);
                    }}>
                      <option value="">{override === null ? '改用其他技能' : '回到推薦技能'}</option>
                      {availableActions(st, s).map(a => <option key={a} value={a}>{skill(a)}</option>)}
                    </select>
                  </div>
                  <div aria-live="polite">
                    {action !== null && predicted ? (
                      <>
                        <h3>{skill(action)} <small>成功率 {rate}%</small></h3>
                        <div className="craft-changes">{success === false ? '失敗後　' : rate < 100 ? '成功時　' : ''}{changes(st, predicted, action)}</div>
                        {end === 'quality' && <div className="warn-text">進展將完成，但品質不足，會製作失敗。</div>}
                        {end === 'broken' && <div className="warn-text">耐久將耗盡，會製作失敗。</div>}
                      </>
                    ) : <p className="warn-text">找不到可安全繼續的技能，請校正數值或手動選擇技能。</p>}
                  </div>
                </section>
                {action !== null && (
                  <section className="craft-report">
                    {rate < 100 && (
                      <div className="craft-outcome">
                        <span>技能結果</span>
                        <button aria-pressed={success === true} onClick={() => setSuccess(true)}>成功</button>
                        <button aria-pressed={success === false} onClick={() => setSuccess(false)}>失敗</button>
                      </div>
                    )}
                    {needsResult ? <p>請在遊戲中使用「{skill(action)}」後，先回報技能結果。</p> :
                      end === 'ongoing' ? (
                        <>
                          <p>{rate === 100 && <>在遊戲中使用「{skill(action)}」後，</>}點選新的製作狀態</p>
                          {conditionButtons}
                        </>
                      ) : <button className="primary" onClick={() => report('normal')}>確認本次製作結果</button>}
                  </section>
                )}
              </>
            )}
            {mode === 'play' && (
              <footer className="craft-controls">
                <button disabled={history.length < 2} onClick={() => update(history.slice(0, -1))}>↶ 上一步</button>
                <button onClick={() => setMode('correct')}>數值校正</button>
                <button onClick={() => update([initial()])}>重新開始</button>
              </footer>
            )}
            <div className="craft-footnote muted">
              {frame.note && <span>{frame.note} · </span>}
              試用版依回報估算，{recipe.reqQ ? '不保證達到所需品質' : '請以遊戲數值為準'}。
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
