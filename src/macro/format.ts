/**
 * 產生遊戲內巨集文字（繁中服技能名稱）。
 */
import type { GameData } from '../data/types';
import { ACTION_KEYS, ActionId, IS_BUFF } from '../sim/actions';

export interface MacroOptions {
  /** 技能名稱加引號：auto = 名稱有空白時才加 */
  quote: 'auto' | 'always' | 'never';
  /** 一般技能等待秒數 */
  actionWait: number;
  /** 狀態類技能（改革、崇敬、掌握…）等待秒數 */
  buffWait: number;
  /** 每個巨集結尾加上 /echo 提示 */
  echo: boolean;
  /** 提示音效 <se.N>，0 = 不加 */
  sound: number;
  /** 第一行加上 /mlock */
  lock: boolean;
}

export const DEFAULT_MACRO_OPTIONS: MacroOptions = {
  quote: 'auto',
  actionWait: 3,
  buffWait: 2,
  echo: true,
  sound: 1,
  lock: false,
};

const echoDone = (n: number) => `巨集 #${n} 已完成！`;
const ECHO_FINISH = '製作完成！';

export function actionName(data: GameData, a: ActionId): string {
  const key = ACTION_KEYS[a];
  return data.actions[key] ?? key;
}

export function actionLine(data: GameData, a: ActionId, o: MacroOptions): string {
  const name = actionName(data, a);
  const quoted = o.quote === 'always' || (o.quote === 'auto' && /\s/.test(name)) ? `"${name}"` : name;
  const wait = IS_BUFF[a] ? o.buffWait : o.actionWait;
  return `/ac ${quoted} <wait.${wait}>`;
}

/** 依 15 行上限切成多個巨集 */
export function buildMacros(data: GameData, actions: ActionId[], o: MacroOptions): string[] {
  // 剛好塞得進一個巨集、只差結尾提示那一行時，省略提示以免多拆出一個巨集
  if (o.echo && actions.length + (o.lock ? 1 : 0) === 15) o = { ...o, echo: false };
  const reserved = (o.echo ? 1 : 0) + (o.lock ? 1 : 0);
  const perMacro = Math.max(1, 15 - reserved);
  const chunks: ActionId[][] = [];
  for (let i = 0; i < actions.length; i += perMacro) chunks.push(actions.slice(i, i + perMacro));
  return chunks.map((chunk, i) => {
    const lines: string[] = [];
    if (o.lock) lines.push('/mlock');
    for (const a of chunk) lines.push(actionLine(data, a, o));
    if (o.echo) {
      const msg = i === chunks.length - 1 ? ECHO_FINISH : echoDone(i + 1);
      lines.push(`/e ${msg}${o.sound > 0 ? ` <se.${o.sound}>` : ''}`);
    }
    return lines.join('\n');
  });
}

export function macroSeconds(actions: ActionId[], o: MacroOptions): number {
  return actions.reduce<number>((t, a) => t + (IS_BUFF[a] ? o.buffWait : o.actionWait), 0);
}
