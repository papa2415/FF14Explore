import { memo } from 'react';
import {
  data,
  defaultHqCounts,
  difficultyLabel,
  groupSetup,
  hasTicketReward,
  memberMatches,
  membersFor,
  missionNote,
  missionsOf,
  qualityRequirementTag,
  rewardItems,
  type GroupMember,
  type RecipeGroup,
} from '../app/model';
import { cancelSolve, requestSolve, solveKey, usableResult, useSolveStatus } from '../app/solveStore';
import type { MacroOptions } from '../macro/format';
import type { Buffs, CrafterStats } from '../sim/settings';
import { ResultView, StatusLine } from './Result';

interface Props {
  /** 搜尋字串（小寫）；有值時展開並標示符合的任務 */
  highlight?: string;
  group: RecipeGroup;
  /** 只列出這個職業的任務（null = 全部職業） */
  job: number | null;
  hqCounts: number[] | undefined;
  setHqCounts: (key: string, counts: number[]) => void;
  stats: CrafterStats;
  buffs: Buffs;
  macro: MacroOptions;
  onAssist: (selection: GroupMember & { hq: number[] }) => void;
}

export const GroupCard = memo(function GroupCard({ highlight, group, job, hqCounts, setHqCounts, stats, buffs, macro, onAssist }: Props) {
  const setup = groupSetup(group, hqCounts, stats, buffs);
  const s = setup.settings;
  const key = solveKey(s);
  const status = useSolveStatus(key);
  // 延長計算期間繼續顯示上一份結果
  const result = usableResult(status);
  const busy = status.kind === 'queued' || status.kind === 'running';

  const solveWithHq = (counts: number[]) => {
    setHqCounts(group.hqKey, counts);
    const { settings } = groupSetup(group, counts, stats, buffs);
    const newKey = solveKey(settings);
    if (newKey !== key) cancelSolve(key);
    void requestSolve(newKey, settings);
  };
  const solveNow = () => void requestSolve(key, s);
  const extend = () => void requestSolve(key, s, undefined, { extend: true });

  const hq = hqCounts ?? defaultHqCounts(group.mission, group.recipe);
  const jobsCount = new Set(group.members.map((m) => m.mission.job)).size;
  // 選了職業時，道具名稱、HQ 材料名稱與任務清單都只看該職業（HQ 鍵與巨集仍是整組共用）
  const shown = membersFor(group, job);
  const missions = missionsOf(shown);
  const itemNames = [...new Set(shown.map((m) => m.recipe.name))];
  const ingNames = (shown[0]?.recipe ?? group.recipe).ing.map((ing) => ing.name);
  const difficulty = difficultyLabel(group.level);
  const reqTag = qualityRequirementTag(group.recipe.reqQ, s.maxQuality);

  return (
    <article className="card group-card" id={`g-${group.label}`}>
      <header className="group-head">
        <span className={`rank rank-${group.category}`}>{group.label}</span>
        <div className="group-title">
          <div className="group-stats">
            進展 <b>{s.maxProgress}</b> · 品質 <b>{s.maxQuality}</b> · 耐久 <b>{s.maxDurability}</b>
            {difficulty && <span className={`tag ${group.level === 6 ? 'exp' : 'ex'}`}>{difficulty}</span>}
            {group.sequential && <span className="tag">連續任務</span>}
            {group.expert && <span className="tag warn">高難度配方</span>}
            {reqTag && <span className="tag warn">{reqTag}</span>}
            {setup.collectability && <span className="tag info">收藏品 {setup.collectability.join('/')}</span>}
            {(s.initialQuality ?? 0) > 0 && <span className="tag gold-tag">初期品質 {s.initialQuality}</span>}
            {group.ssh > 0 && <span className="tag info">宇宙穩手×{group.ssh}</span>}
            {group.intermediate && <span className="tag">半成品</span>}
          </div>
          <details className="members" open={highlight || job != null ? true : undefined}>
            <summary>
              {itemNames.slice(0, 2).join('、')}
              {itemNames.length > 2 && ` 等 ${itemNames.length} 種`}
              <span className="muted">
                {job != null
                  ? `（${data.jobs[job]?.name ?? ''} ${missions.length} 個任務，巨集 ${jobsCount} 職業共用）`
                  : `（${jobsCount} 職業共用，${missions.length} 個任務）`}
              </span>
              {missions.some(({ mission }) => hasTicketReward(mission)) && (
                <span className="ticket-hint">展開使用高難製作助手</span>
              )}
            </summary>
            <ul className={job != null ? 'single-job' : undefined}>
              {missions.map(({ mission, recipes }) => {
                const note = missionNote(mission);
                const rewards = rewardItems(mission);
                const hit = highlight && recipes.some((recipe) => memberMatches({ mission, recipe }, highlight));
                return (
                  <li key={mission.id} className={hit ? 'hit' : undefined}>
                    <span className="job-chip">{data.jobs[mission.job]?.name}</span>
                    <div className="member-body">
                      <div>
                        {mission.name}
                        <span className="muted">
                          {' → '}
                          {recipes.map((r) => r.name + (r.qty > 0 ? ` ×${r.qty}` : '')).join('、')}
                        </span>
                      </div>
                      {note && <div className="member-note">{note}</div>}
                      {rewards.length > 0 && (
                        <div className="member-reward">
                          <span className="reward-label">報酬</span>
                          {rewards.map((it, i) => (
                            <span key={i} className="reward" title={`${it.name} ${it.amount}`}>
                              <span className={`reward-icon ${it.kind} v${it.variant}`} aria-hidden="true">
                                {it.icon}
                              </span>
                              <span className="sr-only">{it.name}</span>
                              <b className="reward-amount">{it.amount}</b>
                            </span>
                          ))}
                          {hasTicketReward(mission) && (
                            <button
                              type="button"
                              className="open-assistant"
                              aria-haspopup="dialog"
                              aria-label={`高難製作助手 · ${data.jobs[mission.job]?.name} · ${mission.name} · ${recipes[0].name}`}
                              onClick={() => onAssist({ mission, recipe: recipes[0], hq })}
                            >
                              <span aria-hidden="true">✦</span> 高難製作助手
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </details>
        </div>
      </header>

      {(group.recipe.ing.length > 0 || group.expert) && (
        <div className="recipe-controls">
          {group.recipe.ing.map((ing, i) => (
            <label className="field inline" key={ing.item}>
              <span>HQ {ingNames[i] ?? ing.name}</span>
              <input
                type="number"
                min={0}
                max={ing.amt}
                value={hq[i] ?? 0}
                onChange={(e) => {
                  const v = Math.max(0, Math.min(ing.amt, Math.round(Number(e.target.value) || 0)));
                  solveWithHq(hq.map((x, j) => (j === i ? v : x)));
                }}
              />
              <span className="muted">/ {ing.amt}</span>
            </label>
          ))}
          {group.expert && <span className="muted small-text">高難度配方有隨機狀態，巨集以「通常」狀態計算</span>}
        </div>
      )}

      {(!result || busy) && <StatusLine status={status} onSolve={solveNow} onCancel={() => cancelSolve(key)} />}
      {status.kind === 'done' && status.note && <div className="solving warn-text">{status.note}</div>}
      {result && (
        <ResultView result={result} setup={setup} recipe={group.recipe} macro={macro} onExtend={busy ? undefined : extend} />
      )}
    </article>
  );
});
