# 部件線索同步書寫（hanzi-clue-live）

老師用大螢幕出題，學生用平板看線索（部件池、選字、選部首）組出字，再寫進田字格。每一題都有線索，不會出空白的田字格。

- `index.html`：首頁
- `board.html`：大屏＝完整的老師操作台（公布答案前不顯示答案、選項來源）
- `student.html`：學生端（掃大屏 QR code 加入）
- `teacher.html`：老師手持裝置（掃大屏「🔑 老師手持」的 QR code；看答案、遙控、批改、紅筆）
- `docs/使用說明.html`：給老師的使用說明
- `docs/給AI的使用與轉檔說明.md`：給 AI 的轉檔規則
- `samples/sample-bank.json`：範例題庫

## 技術
- 靜態網站（GitHub Pages）＋ Firebase Realtime Database 即時同步；`js/config.js` 設成 `null` 會變成單機測試模式（同一台電腦的分頁互相同步）。
- 部件卡、筆順動畫：技能「漢字部件筆畫繪圖」（`hanzi-part-drawing-from-strokes`）的做法，從 g0v/zh-stroke-data 的教育部筆劃畫出來；拆法在 `andice0107/hanzi-component-detective/hanzi_parts_strokes.json`。
- 手寫電腦初判：`js/judge.js`（沿用 word-games「遮字猜猜看」）。
- 田字格、紅筆、主題、部首意義沿用 `live-class-quiz`。

## 資料
- 兩個教室路徑：公開教室（學生用）和老師教室（只有老師手持裝置知道，存答案和選項來源）。
- 學生只用英數代號，不收集個資。題庫只在老師電腦載入，不上傳。
