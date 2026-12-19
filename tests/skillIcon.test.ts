import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { data } from '../src/app/model';
import { SkillIcon } from '../src/components/SkillIcon';
import { A, ACTION_KEYS, type ActionId } from '../src/sim/actions';

const render = (action: ActionId | 'MaterialMiracle', size?: number) =>
  renderToStaticMarkup(createElement(SkillIcon, { action, size }));

describe('助手技能圖示', () => {
  it('每個已開放技能都只對應一個圖示，包含可手動回報的機率技能', () => {
    for (const key of [...ACTION_KEYS, 'MaterialMiracle']) {
      if (key === 'StellarSteadyHand' && !data.actions[key]) continue;
      const icon = data.actionIcons[key];
      expect(Number.isInteger(icon) && icon > 0, key).toBe(true);
    }
    expect(render(A.RapidSynthesis)).toContain('001000/001988_hr1.tex');
    expect(render(A.HastyTouch)).toContain('001000/001989_hr1.tex');
    expect(render(A.DaringTouch)).toContain('001000/001998_hr1.tex');
  });

  it('統一採用木工師圖示，含共用技能與奇蹟之材', () => {
    expect(render(A.BasicSynthesis)).toContain('ui/icon/001000/001501_hr1.tex');
    expect(render(A.Groundwork)).toContain('ui/icon/001000/001518_hr1.tex');
    expect(render(A.Veneration)).toContain('ui/icon/001000/001995_hr1.tex');
    expect(render('MaterialMiracle')).toContain('ui/icon/061000/061277_hr1.tex');
  });

  it('使用不傳送來源網址的裝飾圖片，並支援自訂尺寸', () => {
    const html = render(A.BasicSynthesis);
    expect(html).toContain('class="craft-skill-icon"');
    expect(html).toContain('alt=""');
    expect(html).toContain('no-referrer');
    expect(html).toContain('width="44"');
    expect(render('MaterialMiracle', 28)).toContain('width="28"');
  });
});
