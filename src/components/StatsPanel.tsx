import { useMemo } from 'react';
import { consumableLabel, data, type AppSettings } from '../app/model';
import { actionName } from '../macro/format';
import { A, LEVEL } from '../sim/actions';
import type { CrafterStats } from '../sim/settings';

const MANIPULATION = actionName(data, A.Manipulation);
const MANIPULATION_LEVEL = LEVEL[A.Manipulation];

interface Props {
  settings: AppSettings;
  update: (p: Partial<AppSettings>) => void;
  effective: { craftsmanship: number; control: number; cp: number };
}

export function StatsPanel({ settings, update, effective }: Props) {
  const stats = settings.stats;
  const setStats = (patch: Partial<CrafterStats>) => update({ stats: { ...stats, ...patch } });

  const meals = useMemo(() => data.consumables.filter((c) => c.kind === 'meal'), []);
  const potions = useMemo(() => data.consumables.filter((c) => c.kind === 'potion'), []);

  const num = (key: 'level' | 'craftsmanship' | 'control' | 'cp', label: string, min: number, max: number) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={stats[key]}
        onChange={(e) => {
          const v = Math.round(Number(e.target.value));
          if (Number.isFinite(v)) setStats({ [key]: Math.min(max, Math.max(min, v)) } as Partial<CrafterStats>);
        }}
      />
    </label>
  );

  return (
    <div className="card stats-panel">
      <label className="field job-field">
        <span>顯示職業</span>
        <select
          value={settings.job ?? ''}
          onChange={(e) => update({ job: e.target.value === '' ? null : Number(e.target.value) })}
        >
          <option value="">全部職業</option>
          {data.jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </select>
      </label>
      <p className="muted small-text">選擇後只列出該職業的任務名稱與報酬；素質與巨集仍所有職業共用。</p>
      <h2>製作素質</h2>
      <p className="muted small-text">所有職業共用。請填套用專家之證、食物與藥水前的素質。</p>
      <div className="stat-grid">
        {num('craftsmanship', data.params.craftsmanship || '作業精度', 0, 9999)}
        {num('control', data.params.control || '加工精度', 0, 9999)}
        {num('cp', data.params.cp || 'CP', 0, 1500)}
        {num('level', '等級', 1, 100)}
      </div>
      <div className="checks">
        <label>
          <input type="checkbox" checked={stats.specialist} onChange={(e) => setStats({ specialist: e.target.checked })} />
          專家（作業 +20、加工 +20、CP +15）
        </label>
        {/* 低於 65 級本來就不能用：停用勾選框，但保留原本的選擇 */}
        <label
          className={stats.level < MANIPULATION_LEVEL ? 'disabled' : undefined}
          title={stats.level < MANIPULATION_LEVEL ? `${MANIPULATION_LEVEL} 級起才能使用` : undefined}
        >
          <input
            type="checkbox"
            checked={stats.manipulation}
            disabled={stats.level < MANIPULATION_LEVEL}
            onChange={(e) => setStats({ manipulation: e.target.checked })}
          />
          使用「{MANIPULATION}」（需完成 {MANIPULATION_LEVEL} 級職業任務學會）
        </label>
        <label>
          <input type="checkbox" checked={settings.cosmicTool} onChange={e => update({ cosmicTool: e.target.checked })} />
          使用宇宙工具（助手高品質 ×1.75）
        </label>
      </div>

      <h3>食物 / 藥水</h3>
      <ConsumableSelect label="料理" items={meals} value={settings.meal} onChange={(meal) => update({ meal })} />
      <ConsumableSelect label="藥水" items={potions} value={settings.potion} onChange={(potion) => update({ potion })} />
      <div className="effective">
        實際素質：
        <b>{effective.craftsmanship}</b> / <b>{effective.control}</b> / <b>{effective.cp}</b>
        <span className="muted">（作業 / 加工 / CP）</span>
      </div>
    </div>
  );
}

function ConsumableSelect({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: typeof data.consumables;
  value: AppSettings['meal'];
  onChange: (v: AppSettings['meal']) => void;
}) {
  const current = items.find((c) => c.id === value?.id);
  return (
    <div className="consumable">
      <span className="consumable-label">{label}</span>
      <select
        value={value?.id ?? ''}
        onChange={(e) => {
          const id = Number(e.target.value);
          onChange(id ? { id, hq: value?.hq ?? true } : null);
        }}
      >
        <option value="">不使用</option>
        {items.map((c) => (
          <option key={c.id} value={c.id}>
            {consumableLabel(c, value?.id === c.id ? (value?.hq ?? true) && c.canHq : c.canHq)}
          </option>
        ))}
      </select>
      <label className={current?.canHq ? 'hq-toggle' : 'hq-toggle disabled'}>
        <input
          type="checkbox"
          disabled={!current?.canHq}
          checked={!!value?.hq && !!current?.canHq}
          onChange={(e) => value && onChange({ ...value, hq: e.target.checked })}
        />
        HQ
      </label>
    </div>
  );
}
