import { useEffect, useMemo, useState } from 'react';
import { data, findConsumable, loadSettings, saveSettings, type AppSettings } from './app/model';
import { clearSavedResults } from './app/solveStore';
import { MacroSettings } from './components/MacroSettings';
import { PlanetView } from './components/PlanetView';
import { StatsPanel } from './components/StatsPanel';
import { effectiveStats, type Buffs } from './sim/settings';

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [showAbout, setShowAbout] = useState(false);

  useEffect(() => saveSettings(settings), [settings]);

  const update = (patch: Partial<AppSettings>) => setSettings((s) => ({ ...s, ...patch }));

  const macro = settings.macro;
  const buffs: Buffs = useMemo(
    () => ({ meal: findConsumable(settings.meal), potion: findConsumable(settings.potion) }),
    [settings.meal, settings.potion],
  );
  const effective = useMemo(() => effectiveStats(settings.stats, buffs), [settings.stats, buffs]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden>
            ✦
          </span>
          <div>
            <h1>宇宙探索 生產巨集產生器</h1>
            <p className="subtitle">輸入素質，一鍵算出整顆星球所有配方的巨集</p>
          </div>
        </div>
        <div className="topbar-actions">
          <button className="ghost" onClick={() => setShowAbout((v) => !v)}>
            {showAbout ? '關閉說明' : '使用說明'}
          </button>
        </div>
      </header>

      {showAbout && <About />}

      <main className="layout">
        <aside className="sidebar">
          <StatsPanel settings={settings} update={update} effective={effective} />
          <MacroSettings settings={settings} update={update} />
        </aside>
        <section className="main">
          <PlanetView settings={settings} update={update} buffs={buffs} macro={macro} effective={effective} />
        </section>
      </main>

      <footer className="footer">
        <span>遊戲資料：繁中服 {data.meta.sources.tc?.message ?? ''}</span>
        <span>
          製作模擬器改寫自{' '}
          <a href="https://github.com/KonaeAkira/raphael-rs" target="_blank" rel="noreferrer">
            Raphael
          </a>
          ，本站以{' '}
          <a href="./LICENSE.txt" target="_blank" rel="noreferrer">
            Apache-2.0
          </a>{' '}
          授權釋出（
          <a href="./NOTICE.txt" target="_blank" rel="noreferrer">
            來源與著作權說明
          </a>
          ）。本站為非官方玩家工具。
        </span>
        <span>FINAL FANTASY XIV © 2010 - {new Date().getFullYear()} SQUARE ENIX CO., LTD. All Rights Reserved.</span>
        <span>
          <button className="link" onClick={() => confirm('清除瀏覽器中保存的所有計算結果？') && clearSavedResults()}>
            清除已保存的計算結果
          </button>
        </span>
      </footer>
    </div>
  );
}

function About() {
  return (
    <div className="about card">
      <h2>使用說明</h2>
      <ol>
        <li>左側填入製作素質（所有職業共用）。專家之證、食物與藥水的素質加成會自動套用。</li>
        <li>選擇星球，按「一鍵計算整顆星球」。各職業的任務不同，但同分類、同難度任務的配方數值相同，所以依任務分類、難度與配方數值分組，每組算一次即可套用到 8 個職業。</li>
        <li>
          任務分成 D／C／B／A階（A階含【高難】【高難+】）、臨時任務（時間限定、天氣限定）與緊急任務。連續任務歸在第一段任務的分類，並標出接續哪個任務。
        </li>
        <li>可展開每組查看適用的任務、各職業的開放時段或天氣，以及每個任務的報酬；也可用搜尋找到自己正在做的任務。左側「顯示職業」可只列出某個職業的任務。</li>
        <li>在行星法恩娜搜尋「票據」，點報酬旁的「高難製作助手」。在遊戲中施放推薦技能後，點選新狀態。若使用其他技能，先從下拉選單改選。機率技能需回報成功或失敗。</li>
        <li>有高品質加成的宇宙工具可在素質面板或助手內勾選。助手會將高品質狀態的品質上升量由通常的 1.5 倍改為 1.75 倍，已回報的步驟保持不變。</li>
        <li>「匯出巨集文字檔」會把目前顯示的配方（可先用分類或搜尋篩選）結果存成一份文字檔，方便分享。</li>
      </ol>
      <h3>注意事項</h3>
      <ul>
        <li>只收錄繁中服已開放的星球與任務，巨集使用繁中服的技能名稱。</li>
        <li>巨集以「通常」製作狀態計算。高難度配方在遊戲中會出現隨機狀態，結果可能比預估好或差。</li>
        <li>「奇蹟之材」的效果是隨機狀態，無法寫進固定巨集，因此不列入計算；「宇宙穩手」會在可用的任務中自動使用。</li>
        <li>
          報酬為任務選擇畫面顯示的基本值；能拿到哪些研究資料取決於宇宙工具的研究進度。
        </li>
        <li>標示「需滿品質」的配方（高難+的半成品等）沒有達到品質會製作失敗；模擬品質不足時會顯示警告。</li>
        <li>半成品若為 HQ，成品會有初期品質；預設假設同任務做出的半成品皆為 HQ，可在該組調整數量。</li>
        <li>等級 65 起可使用「掌握」，但需要先完成職業任務學會；還沒學會時，請在左側取消勾選。專家之證只提供素質加成。</li>
        <li>目標依序為品質最高、行數最少、等待時間最短。每組的搜尋時間上限為 30 秒（之後通常一兩秒內整理出結果），時限內證明為最佳的結果標示「已證明最佳」。</li>
        <li>高難度配方或素質不足時，常無法在時限內證明最佳，會顯示目前找到最好的巨集並標示「未證明最佳」；可按「延長計算」以這份巨集為起點再搜尋，上限 5 分鐘。搜尋中可手動停止。</li>
        <li>計算結果會保存在瀏覽器中，下次開啟時不必重算。</li>
      </ul>
    </div>
  );
}
