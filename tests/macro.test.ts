import { describe, expect, it } from 'vitest';
import rawData from '../src/data/gamedata.json';
import type { GameData } from '../src/data/types';
import { buildMacros, DEFAULT_MACRO_OPTIONS } from '../src/macro/format';
import { A, ActionId } from '../src/sim/actions';

const data = rawData as unknown as GameData;

describe('巨集文字', () => {
  const actions: ActionId[] = [A.MuscleMemory, A.Veneration, A.Groundwork];

  it('繁中服技能名稱與等待時間', () => {
    const [m] = buildMacros(data, actions, DEFAULT_MACRO_OPTIONS);
    expect(m.split('\n')).toEqual(['/ac 堅信 <wait.3>', '/ac 崇敬 <wait.2>', '/ac 坯料製作 <wait.3>', '/e 製作完成！ <se.1>']);
  });

  it('可選擇在技能名稱加上引號', () => {
    const [m] = buildMacros(data, [A.MuscleMemory], { ...DEFAULT_MACRO_OPTIONS, quote: 'always', echo: false });
    expect(m).toBe('/ac "堅信" <wait.3>');
  });

  it('超過 15 行時分成多個巨集，每個都有提示行', () => {
    const many = Array.from({ length: 20 }, () => A.BasicSynthesis as ActionId);
    const ms = buildMacros(data, many, DEFAULT_MACRO_OPTIONS);
    expect(ms).toHaveLength(2);
    expect(ms[0].split('\n')).toHaveLength(15);
    expect(ms[0].split('\n')[14]).toBe('/e 巨集 #1 已完成！ <se.1>');
    expect(ms[1].split('\n')).toHaveLength(7);
  });

  it('剛好 15 個技能時不拆出只有一行的第二個巨集', () => {
    const fifteen = Array.from({ length: 15 }, () => A.BasicSynthesis as ActionId);
    const ms = buildMacros(data, fifteen, DEFAULT_MACRO_OPTIONS);
    expect(ms).toHaveLength(1);
    expect(ms[0].split('\n')).toHaveLength(15);
  });

  it('/mlock 選項', () => {
    const [m] = buildMacros(data, actions, { ...DEFAULT_MACRO_OPTIONS, lock: true, sound: 0 });
    const lines = m.split('\n');
    expect(lines[0]).toBe('/mlock');
    expect(lines.at(-1)).toBe('/e 製作完成！');
  });
});
