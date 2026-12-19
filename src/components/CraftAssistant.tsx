import { useEffect, useMemo, useRef, useState } from 'react';
import { data, type GroupMember } from '../app/model';
import { actionName } from '../macro/format';
import { A, type ActionId } from '../sim/actions';
import {
  availableActions, conditionEffect, conditionName, expectedCondition, miracleConditions,
  outcome, planCraft, recipeConditions, type CraftPlan,
} from '../sim/advisor';
import { craftStep, startCraft, successRate, type Condition, type CraftState } from '../sim/expert';
import { adviseMiracle } from '../sim/miracle';
import { buildSettings, type Buffs, type CrafterStats } from '../sim/settings';
import { durCost } from '../sim/sim';
import { CraftCorrection } from './CraftCorrection';
import { SkillIcon } from './SkillIcon';
import './CraftAssistant.css';

interface Props {
  member: GroupMember;
  hq: number[];
  stats: CrafterStats;
  buffs: Buffs;
  cosmicTool: boolean;
  onToolChange: (enabled: boolean) => void;
  initialCharges: number;
  onClose: (charges: number) => void;
}

interface Frame {
  state: CraftState;
  charges: number;
  until: number;
  note?: string;
  previous?: ActionId[];
}

const effects = [
  ['mm', '堅信'], ['ven', '崇敬'], ['inn', '改革'], ['gs', '闊步'], ['wn', '儉約'], ['manip', '掌握'],
] as const;

const skill = (a: ActionId) => actionName(data, a);

function reason(st: CraftState, plan: CraftPlan, required: number, active: boolean) {
  const [action, next] = plan.actions;
  if (plan.actions.length === 1) return '這一步就能完成製作。';
  if (action === A.TrainedPerfection) {
    const target = plan.actions.find(a => durCost(a, 0) > 0);
    if (target !== undefined) return '讓「' + skill(target) + '」免消耗耐久。';
  }
  if (st.tp === 'active' && durCost(action, 0)) return '利用工匠的絕技，這一步不消耗耐久。';
  if (action === A.TricksOfTheTrade) return '利用當前狀態回復 CP，保留耐久。';
  if (action === A.Manipulation) return '接下來每步可回復 5 耐久，耐久歸零時無法回復。';
  if (action === A.WasteNot || action === A.WasteNot2) return '接下來幾步的耐久消耗減半。';
  if (action === A.Observe && next === A.AdvancedTouch) return '開啟「上級加工」連擊，基礎消耗降至 18 CP。';
  if (action === A.PrudentTouch || action === A.PrudentSynthesis) return '基礎消耗只要 5 耐久，保留後續操作空間。';
  if (st.condition === 'sturdy' && durCost(action, 0)) return '利用結實，這一步的耐久消耗減半。';
  if (plan.actions.length === 2 && plan.finish.qual < required) return '仍需有利狀態才能達標，暫緩完成進展。';
  if (active) return '奇蹟之材生效中，回報新狀態後再選下一招。';
  return '若下一步為「' + conditionName[expectedCondition(st.condition)] + '」，可接「' + skill(next) + '」。';
}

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

export function CraftAssistant({ member, hq, stats, buffs, cosmicTool, onToolChange, initialCharges, onClose }: Props) {
  const { mission, recipe } = member;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  const setup = useMemo(() => buildSettings(data, recipe, stats, buffs, mission.ssh, hq), [recipe, stats, buffs, mission, hq]);
  const s = useMemo(() => ({ ...setup.settings, cosmicTool }), [setup, cosmicTool]);
  const initial = (charges: number): Frame => ({ state: startCraft(s), charges, until: 0 });
  const [history, setHistory] = useState(() => [initial(initialCharges)]);
  const frame = history[history.length - 1];
  const st = frame.state;
  const close = () => onClose(frame.charges);
  const [override, setOverride] = useState<ActionId | null>(null);
  const [success, setSuccess] = useState<boolean | null>(null);
  const [mode, setMode] = useState<'play' | 'correct' | 'miracle'>('play');
  const remaining = useSeconds(frame.until);
  const result = outcome(st, s, recipe.reqQ);
  const playing = result === 'ongoing';
  const plan = useMemo(() => planCraft(st, s, recipe.reqQ, frame.previous), [st, s, recipe.reqQ, frame.previous]);
  const advised = plan?.actions[0] ?? null;
  const active = remaining > 0;
  const anotherRecipe = mission.recipes.length > 1 && recipe.qty === 0;
  const miracle = useMemo(() => adviseMiracle(st, s, recipe.reqQ, plan, {
    charges: frame.charges, active, anotherRecipe,
  }), [st, s, recipe.reqQ, plan, frame.charges, active, anotherRecipe]);
  const useNow = miracle?.use && override === null;
  const action = override ?? advised;
  const rate = action === null ? 0 : successRate(st, action);
  const predicted = action === null ? null : craftStep(st, action, s, 'normal', success !== false);
  const end = predicted && outcome(predicted, s, recipe.reqQ);
  const minimumCollectability = setup.collectability?.[0] ?? 0;
  const estimatedCollection = plan ? Math.floor(plan.finish.qual / 10) : 0;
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
      update([...history, { state: { ...st, condition: next }, charges: frame.charges - 1, until: Date.now() + 45000,
        note: '已使用奇蹟之材', previous: plan?.actions }]);
    } else if (predicted && action !== null && (rate === 100 || success !== null)) {
      update([...history, {
        ...frame, state: { ...predicted, condition: next },
        previous: action === advised ? plan?.actions.slice(1) : undefined,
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
    <dialog ref={dialog} className="craft-helper" aria-labelledby="craft-title" onCancel={close}>
      <header className="craft-header">
        <h2 id="craft-title"><span aria-hidden="true">✦</span> 高難製作助手</h2>
        <button type="button" className="ghost craft-close" aria-label="關閉助手" onClick={close}>×</button>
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
          <CraftCorrection state={st} settings={s} conditions={correctionConditions} charges={frame.charges} maxCharges={mission.miracle}
            onCancel={() => setMode('play')}
            onSave={(state, charges) => update([...history, { state, charges, until: frame.until, note: '已校正' }])} />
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
            </div>
            {mode === 'miracle' ? (
              <div className="craft-report">
                  <h3><SkillIcon action="MaterialMiracle" size={28} /> 已在遊戲中使用奇蹟之材？</h3>
                <p>點選生效後的目前狀態，開始 45 秒倒數。這會消耗 1 次，不推進步數。</p>
                {conditionButtons}
                <button className="ghost small" onClick={() => setMode('play')}>取消</button>
              </div>
            ) : !playing ? (
              <div role="status" className={'craft-end ' + (result === 'complete' ? 'success' : 'error')}>
                <h3>{result === 'complete' ? '製作完成' : result === 'quality' ? '製作失敗，品質未達要求' : '製作失敗，耐久已耗盡'}</h3>
                <div>共 {st.step - 1} 步 · 最終品質 {st.qual.toLocaleString()}</div>
                {result === 'complete' && st.qual < minimumCollectability * 10 &&
                  <div className="warn-text">收藏價值未達第一檔門檻 {minimumCollectability}。</div>}
              </div>
            ) : (
              <>
                <div className="craft-step" aria-live="polite">
                  <b>第 {st.step} 步</b>
                  <strong className={'condition-' + st.condition}>{conditionName[st.condition]}</strong>
                  <small>{conditionEffect(st.condition, cosmicTool)}</small>
                </div>
                {mission.miracle > 0 && (
                  <section className={'craft-miracle' + (useNow ? ' use-now' : '')}>
                    <SkillIcon action="MaterialMiracle" size={32} />
                    <div>
                      <strong>{useNow ? '建議先用' : miracle && override === null ? '先保留' : ''}奇蹟之材</strong>
                      {active ? <b> · 剩 {remaining} 秒</b> : <span> ×{frame.charges}</span>}
                      {miracle && override === null && <p>{miracle.reason}</p>}
                      {!active && !frame.charges && <p>本次任務已用完，可在數值校正中調整。</p>}
                    </div>
                    {(active || frame.charges > 0) && (
                      <button className={useNow ? 'primary' : ''} onClick={() => {
                        if (active) update([...history, { ...frame, until: 0, note: '已結束奇蹟之材' }]);
                        else setMode('miracle');
                      }}>{active ? '結束效果' : '回報使用'}</button>
                    )}
                  </section>
                )}
                <section className="craft-suggestion">
                  <div className="craft-choice">
                    <span>{override !== null ? '已改用' : useNow ? '保留奇蹟之材時' : '推薦下一步'}</span>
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
                        <h3><SkillIcon action={action} /><span>{skill(action)} <small>成功率 {rate}%</small></span></h3>
                        <div className="craft-changes">{success === false ? '失敗後　' : rate < 100 ? '成功時　' : ''}{changes(st, predicted, action)}</div>
                        {override === null && plan && <>
                          <div className="craft-reason muted">{reason(st, plan, recipe.reqQ, active)}</div>
                          {plan.finish.qual < recipe.reqQ && <div className="warn-text">不計後續隨機加成，預估品質還差 {(recipe.reqQ - plan.finish.qual).toLocaleString()}。</div>}
                          {estimatedCollection < minimumCollectability && <div className="warn-text">
                            預估收藏價值 {estimatedCollection}，距第一檔還差 {minimumCollectability - estimatedCollection}。
                          </div>}
                        </>}
                        {end === 'quality' && <div className="warn-text">進展將完成，但品質不足，會製作失敗。</div>}
                        {end === 'broken' && <div className="warn-text">耐久將耗盡，會製作失敗。</div>}
                      </>
                    ) : <p className="warn-text">目前找不到能穩定收尾的路線。請確認數值或手動選擇技能。</p>}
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
                          <p>{rate === 100 && <>{useNow ? '若先不開奇蹟之材，' : ''}使用「{skill(action)}」後，</>}點選新的製作狀態</p>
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
                <button title="重置製作與任務技能次數" onClick={() => update([initial(mission.miracle)])}>重新開始</button>
              </footer>
            )}
            <div className="craft-footnote muted">
              {frame.note && <span>{frame.note} · </span>}
              {mission.miracle > 0 && mission.recipes.length > 1 && '同任務配方共用奇蹟之材次數。'}
              試用版依回報估算，{recipe.reqQ ? '不保證達到所需品質' : '請以遊戲數值為準'}。
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
