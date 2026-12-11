# FF14 宇宙探索 生產巨集產生器

輸入一組製作素質（作業精度、加工精度、CP、等級），**一鍵算出整顆星球所有配方的生產巨集**，產生可直接貼進遊戲的巨集文字。資料與技能名稱皆為**繁中服**版本。

各職業的宇宙探索任務不同，但同一級別配方要求的數值完全相同，所以網站把任務依「進展 / 品質 / 耐久」等數值分組：每組 8 個職業共用一個巨集，一顆星球約 46～51 組。

- 收錄繁中服已開放的星球（渴望灣、行星法恩娜）、8 個生產職業、744 個生產任務
- 全職業共用一組素質，預設為 5386 / 5246 / 628。按「一鍵計算整顆星球」後，各配方會在背景搜尋到證明最佳或確認無解。高難度配方通常需要較長時間，可手動停止單組或整批計算。
- 依級別編號（D-1、C-3、EX+-2…），每組可展開查看適用的任務；可搜尋任務或道具名稱
- 「匯出巨集文字檔」把整顆星球的結果存成一份 .txt，方便分享
- 計算結果保存在瀏覽器，重新開啟不必重算
- 等級同步任務會依你的等級換算配方；收藏品顯示收藏價值門檻與預估分數；一般道具顯示 HQ 機率
- 同任務的 HQ 半成品會帶來初期品質（預設全 HQ，可在該組調整）；「宇宙穩手」會自動使用
- 自動套用專家之證、料理與藥水的素質加成。巨集超過 15 行會自動分段，可設定等待秒數、結尾提示音與 `/mlock`。

## 使用方式

```bash
npm install
npm run dev
```

開啟 http://localhost:5173 即可使用。所有計算都在瀏覽器（Web Worker）中進行，不需要伺服器。

建置靜態網站（輸出到 `dist/`，可直接放到 GitHub Pages、Cloudflare Pages 等任何靜態主機）：

```bash
npm run build
```

建置時會把 `LICENSE` 與 `NOTICE` 以 `LICENSE.txt`、`NOTICE.txt` 一併放進 `dist/`，網站頁尾有連結。

### 部署到 GitHub Pages

`.github/workflows/deploy-pages.yml` 會在推送到 `main` 時自動測試、建置，並把 `dist/` 部署到 GitHub Pages。

第一次使用前，到 GitHub 儲存庫的 **Settings → Pages**，把 **Build and deployment** 的 **Source** 改成「**GitHub Actions**」（不要用「Deploy from a branch」，那樣會直接發布未建置的原始碼）。之後每次推送都會自動更新網站，也可以在 **Actions** 頁面手動執行「部署到 GitHub Pages」（請選 `main`；選其他分支只會建置測試，不會部署）。

## 求解器

求解器以**完成進展並取得最高可達品質**為目標。同品質時，優先選擇巨集行數最少、等待時間最短的解。

- `src/sim/`：製作模擬器，改寫自開源求解器 [Raphael](https://github.com/KonaeAkira/raphael-rs)（Apache-2.0），並以 Raphael 的測試案例驗證數值完全相同。
- `src/solver/`：先用目前配方與素質驗證起始巨集（由本專案求解器離線算出，見 `seedRotations.ts`），再用光束搜尋保留不同開場、進展安排與耐久技能的路線。最佳優先搜尋（A*）使用上下界和支配剪枝嘗試證明最佳解。
  - 品質上界：把耐久換算成 CP，將進展與品質拆成兩個背包問題計算；「儉約」以每步攤提成本處理，避免重複計算
  - 步數下界：忽略 CP 的最少行數（「精密製作」以使用次數分開計算，確保是合法下界）
  - 進展可行性：用精密製作的完整成本判斷進展上界，並限制分支定界的搜尋量。
- 最佳優先搜尋的佇列達到記憶體門檻時，改用深度優先繼續檢查剩下的路線。搜尋途中會顯示目前找到的最佳品質與行數。

### 限制

- 等級 65 起視為已習得「掌握」。專家之證只提供作業精度 +20、加工精度 +20、CP +15。
- 只模擬「通常」製作狀態。高難度配方會出現隨機狀態，實際結果可能不同。
- 「奇蹟之材」為隨機狀態效果，無法寫進固定巨集，因此不列入計算。
- 收藏品分數依 Wiki 整理（低門檻 100、中門檻 300、高門檻 700～1000 線性）；一般道具 NQ / HQ 的分數依任務而異，網站只顯示 HQ 機率。

## 更新遊戲資料

遊戲改版後重新產生 `src/data/gamedata.json`：

```bash
npm run data -- --refresh
```

資料來源：

| 用途 | 來源 |
| --- | --- |
| 繁中名稱、開放範圍、配方數值 | [thewakingsands/ffxiv-datamining-tc](https://github.com/thewakingsands/ffxiv-datamining-tc) |
| 資料表結構（欄位名稱） | [xivapi/ffxiv-datamining](https://github.com/xivapi/ffxiv-datamining) |

繁中服的 CSV 缺少多數欄位名稱，所以腳本以國際服的表格結構讀取資料，只輸出繁中服已開放的任務與繁中名稱；配方數值與繁中服不同時改用繁中服的數值。CSV 會快取在 `.cache/csv/`（不納入版本控制）。

## 測試

```bash
npm test                 # 資料、巨集格式、模擬器與求解器（快速案例）
RAPHAEL_FULL=1 npm test  # 跑全部 Raphael 求解器案例（約 5 分鐘）
```

## 授權與致謝

本專案以 [Apache License 2.0](LICENSE) 授權釋出；改寫自第三方的檔案與其他來源列在 [NOTICE](NOTICE)。

- 製作模擬器改寫自 [Raphael](https://github.com/KonaeAkira/raphael-rs)（Apache-2.0），測試案例改寫自其測試，求解器架構也參考了 Raphael 的設計。
- 任務評分資料參考 [Console Games Wiki](https://ffxiv.consolegameswiki.com/wiki/Stellar_Missions)。

FINAL FANTASY XIV © 2010 - 2026 SQUARE ENIX CO., LTD. All Rights Reserved.
本專案為非官方玩家工具，與 SQUARE ENIX 無關；遊戲資料、名稱與相關內容的著作權屬於 SQUARE ENIX，不在本專案的授權範圍內。
