import { data } from '../app/model';
import { ACTION_KEYS, type ActionId } from '../sim/actions';

interface Props {
  action: ActionId | 'MaterialMiracle';
  size?: number;
}

/** 技能名稱由旁邊的文字提供。圖示換成另一個編號時重建圖片，避免顯示上一招。 */
export function SkillIcon({ action, size = 44 }: Props) {
  const key = action === 'MaterialMiracle' ? action : ACTION_KEYS[action];
  const icon = data.actionIcons[key];
  if (!icon) return null;
  const id = String(icon).padStart(6, '0');
  const folder = id.slice(0, -3) + '000';
  return (
    <img
      key={icon}
      className="craft-skill-icon"
      width={size}
      height={size}
      alt=""
      referrerPolicy="no-referrer"
      src={`https://v2.xivapi.com/api/asset?path=ui/icon/${folder}/${id}_hr1.tex&format=png`}
      onError={event => { event.currentTarget.style.display = 'none'; }}
    />
  );
}
