import { A, LEVEL } from '../sim/actions';
import { conditionName } from '../sim/advisor';
import type { Condition, CraftState } from '../sim/expert';
import type { Settings } from '../sim/sim';
import './CraftCorrection.css';

interface Props {
  state: CraftState;
  settings: Settings;
  conditions: Condition[];
  charges: number;
  maxCharges: number;
  onSave: (next: CraftState, charges: number) => void;
  onCancel: () => void;
}

// 長持續會延長新效果兩步，儉約與長期儉約共用同一個倒數。
const effects = [
  ['wn', '儉約', 10],
  ['manip', '掌握', 10],
  ['inn', '改革', 6],
  ['ven', '崇敬', 6],
  ['gs', '闊步', 5],
  ['mm', '堅信', 7],
] as const;

export function CraftCorrection({ state, settings, conditions, charges, maxCharges, onSave, onCancel }: Props) {
  const values = [
    ['prog', '進展', settings.maxProgress],
    ['qual', '品質', settings.maxQuality],
    ['dur', '耐久', settings.maxDurability],
    ['cp', 'CP', settings.maxCp],
    ['iq', '內靜層數', 10],
    ['step', '目前步數', Number.MAX_SAFE_INTEGER],
  ] as const;
  const perfection = settings.allowed[A.TrainedPerfection];
  const numberField = ([key, label, max]: (typeof values)[number] | (typeof effects)[number]) => (
    <label key={key} className="field">
      {label}
      <input
        name={key}
        type="number"
        inputMode="numeric"
        min={key === 'step' ? 1 : 0}
        max={max}
        required
        defaultValue={Math.min(state[key], max)}
      />
    </label>
  );

  return (
    <form
      className="craft-correction"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const next = { ...state };
        for (const [key] of [...values, ...effects]) next[key] = Number(form.get(key));
        next.condition = form.get('condition') as Condition;
        next.combo = form.get('combo') as CraftState['combo'];
        next.tp = perfection ? (form.get('tp') as CraftState['tp']) : 'used';
        next.expedience = form.has('expedience');
        onSave(next, Number(form.get('charges')));
      }}
    >
      <div className="correction-header">
        <h3>校正目前數值</h3>
        <label className="field inline">
          製作狀態
          <select name="condition" defaultValue={state.condition}>
            {[...new Set([...conditions, state.condition])].map((condition) => (
              <option key={condition} value={condition}>
                {conditionName[condition]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="correction-fields">
        {values.map(numberField)}
        {maxCharges > 0 && <label className="field">
          奇蹟之材剩餘次數
          <input name="charges" type="number" min={0} max={maxCharges} required defaultValue={charges} />
        </label>}
      </div>
      <details>
        <summary>持續效果與連擊</summary>
        <p className="muted small-text">填入剩餘步數，沒有的效果填 0。長期儉約也填在「儉約」。</p>
        <div className="correction-fields">{effects.map(numberField)}</div>
        <div className="correction-fields correction-options">
          <label className="field">
            連擊條件
            <select name="combo" defaultValue={state.combo}>
              <option value="none">無</option>
              <option value="basic">加工後</option>
              <option value="standard">中級加工連擊或觀察後</option>
            </select>
          </label>
          {perfection && (
            <label className="field">
              工匠的絕技
              <select name="tp" defaultValue={state.tp}>
                <option value="ready">可使用</option>
                <option value="active">生效中</option>
                <option value="used">已用完</option>
              </select>
            </label>
          )}
        </div>
        {settings.jobLevel >= LEVEL[A.DaringTouch] && (
          <label className="correction-expedience">
            <input type="checkbox" name="expedience" defaultChecked={state.expedience} />
            這一步可用「冒進」
          </label>
        )}
      </details>
      <div className="correction-actions">
        <button type="button" className="ghost" onClick={onCancel}>取消</button>
        <button type="submit" className="primary">套用校正</button>
      </div>
    </form>
  );
}
