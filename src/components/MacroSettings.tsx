import type { AppSettings } from '../app/model';
import type { MacroOptions } from '../macro/format';

export function MacroSettings({ settings, update }: { settings: AppSettings; update: (p: Partial<AppSettings>) => void }) {
  const m = settings.macro;
  const set = (patch: Partial<MacroOptions>) => update({ macro: { ...m, ...patch } });
  return (
    <div className="card macro-settings">
      <h2>巨集設定</h2>
      <div className="stat-grid">
        <label className="field">
          <span>一般技能等待</span>
          <select value={m.actionWait} onChange={(e) => set({ actionWait: Number(e.target.value) })}>
            {[2, 3, 4].map((v) => (
              <option key={v} value={v}>
                &lt;wait.{v}&gt;
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>狀態技能等待</span>
          <select value={m.buffWait} onChange={(e) => set({ buffWait: Number(e.target.value) })}>
            {[1, 2, 3].map((v) => (
              <option key={v} value={v}>
                &lt;wait.{v}&gt;
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>結尾提示音</span>
          <select value={m.echo ? m.sound : -1} onChange={(e) => {
            const v = Number(e.target.value);
            set(v < 0 ? { echo: false } : { echo: true, sound: v });
          }}>
            <option value={-1}>不加提示</option>
            <option value={0}>只顯示文字</option>
            {Array.from({ length: 16 }, (_, i) => i + 1).map((v) => (
              <option key={v} value={v}>
                &lt;se.{v}&gt;
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="checks">
        <label>
          <input type="checkbox" checked={m.lock} onChange={(e) => set({ lock: e.target.checked })} />
          第一行加上 /mlock
        </label>
        <label>
          <input type="checkbox" checked={m.quote === 'always'} onChange={(e) => set({ quote: e.target.checked ? 'always' : 'auto' })} />
          技能名稱一律加引號
        </label>
      </div>
      <p className="muted small-text">狀態技能：改革、崇敬、闊步、儉約、長期儉約、掌握、宇宙穩手。</p>
    </div>
  );
}
