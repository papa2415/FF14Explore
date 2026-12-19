import { conditionName, miracleConditions, outcome, planCraft, type CraftPlan } from './advisor';
import type { CraftSettings, CraftState } from './expert';

interface MiracleStatus {
  charges: number;
  active: boolean;
  anotherRecipe: boolean;
}

export interface MiracleAdvice {
  use: boolean;
  reason: string;
}

/** 45 秒內的狀態由玩家回報。只提示時機，不預扣次數或假設必定抽到高品質。 */
export function adviseMiracle(
  st: CraftState, s: CraftSettings, required: number, plan: CraftPlan | null,
  { charges, active, anotherRecipe }: MiracleStatus,
): MiracleAdvice | null {
  if (charges <= 0 || active || outcome(st, s, required) !== 'ongoing') return null;
  const goal = required || s.maxQuality;
  if (plan && plan.finish.qual >= goal) {
    return { use: false, reason: anotherRecipe && charges === 1
      ? '目前試算能達標，最後一次可留給下一個配方。'
      : '按通常狀態試算就能達到品質目標。' };
  }
  if (plan && st.condition === 'omen') return { use: false, reason: '下一步必定高品質，先利用預兆。' };
  if (plan && (st.condition === 'good' || st.condition === 'excellent' || st.condition === 'pliant' ||
      st.condition === 'sturdy' || st.condition === 'primed' || st.condition === 'malleable')) {
    return { use: false, reason: '先利用「' + conditionName[st.condition] + '」，回到通常再評估。' };
  }

  if (!plan || plan.actions.length <= 2) {
    // 瀕臨失敗時，先驗證至少一種可能狀態確實有路線可改善，避免白白用掉最後一次。
    for (const condition of miracleConditions) {
      const alt = planCraft({ ...st, condition }, s, required);
      if (alt && alt.finish.qual >= required && (!plan || alt.finish.qual > plan.finish.qual)) {
        return { use: true, reason: '若出現「' + conditionName[condition] + '」可改善收尾，實際狀態隨機。' };
      }
    }
    return { use: false, reason: '試算各種狀態後，未找到更好的收尾。' };
  }
  if (st.step === 1) return { use: false, reason: '先用開場技能，等累積內靜再用。' };
  if (st.condition === 'poor') return { use: true, reason: '目前是低品質，可先改變狀態再加工。' };
  if ((st.dur <= 10 && !st.manip && st.tp === 'used') || st.cp < 100) {
    return { use: true, reason: '資源快用完了，趁還能行動爭取結實或高效。' };
  }
  // 兩次以上可提早用，只有一次時留到加工階段，讓多手加工都有機會受益。
  const threshold = charges > 1 ? 3 : 6;
  if (st.iq >= threshold || (st.iq > 0 && (st.gs || st.inn) && plan.actions.length <= 8)) {
    return { use: true, reason: '內靜已有 ' + st.iq + ' 層，趁接下來幾步加工，爭取高品質或省耐久。' };
  }
  return { use: false, reason: '建議先累積到內靜 ' + threshold + ' 層，讓 45 秒效果涵蓋後續加工。' };
}
