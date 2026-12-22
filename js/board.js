// 大屏＝完整的老師操作台（公布答案前不會出現答案和選項來源）
import { openDb } from './db.js';
import { $, $$, esc, randomString, shuffle, sha256, showModal, fitStem } from './util.js';
import { applyTheme, THEMES } from './theme.js';
import { CLUES, STEMS, normalizeBank, readBankFile, stemHtml, stemSpeech, publicQuestion, numMark } from './bank.js';
import { loadPartsMap, mergeParts, checkParts, loadStrokes, cardSvg, strokeAnimation, revealGlyphs } from './strokes.js';
import { buildClue, clueProblem, revealData } from './clue.js';
import { autoFold, fitRows, moreHtml, toolbarHtml, gridHtml, paintThumbs, openCollab, closeCollab, collabRefresh, qrSvg, fmtSec, wrongStats } from './console.js';
import * as TTS from './tts.js';

const app = $('#app');
const SET_KEY = 'hcl-settings';
const FB_KEY = 'hcl-fallback';
export const DEFAULTS = {
  countMode: 'each', counts: { pool: 0, pick: 0, radical: 0 }, total: 10,
  order: 'random', noRepeat: true,
  partDistract: 3, pickTotal: 4, radDistract: 3,
  time: { pool: 90, pick: 60, radical: 60 },
  theme: 'dark', zy: true, mean: false, sound: true,
  precheck: false, level: 5,
};
const loadSettings = () => { try { const s = JSON.parse(localStorage.getItem(SET_KEY) || '{}'); return { ...DEFAULTS, ...s, counts: { ...DEFAULTS.counts, ...(s.counts || {}) }, time: { ...DEFAULTS.time, ...(s.time || {}) } }; } catch { return structuredClone(DEFAULTS); } };
const saveSettings = () => { try { localStorage.setItem(SET_KEY, JSON.stringify(S.set)); } catch { /* */ } };
const loadFallback = () => { try { return JSON.parse(localStorage.getItem(FB_KEY) || '{}'); } catch { return {}; } };
const saveFallback = () => { try { localStorage.setItem(FB_KEY, JSON.stringify(S.fallback)); } catch { /* */ } };

const S = {
  db: null, set: loadSettings(), fallback: loadFallback(), bank: null, map: null, mapErr: null,
  room: null, troom: null, code: null, plan: [], built: {}, idx: -1,
  cur: null, students: {}, sel: {}, ink: {}, marks: {}, pre: {}, pen: {}, meta: {},
  masked: true, unmasked: new Set(), joinOpen: false, moreOpen: false, theme: 'dark', confirm: {}, subs: [], ani: null, tts: 'stopped', resume: null,
};
window.__hcl = S; // 測試用

// =========================================================
// 設定頁
// =========================================================
function counts(bank) {
  const c = { pool: 0, pick: 0, radical: 0 };
  for (const q of bank?.items || []) c[q.clue]++;
  return c;
}
function missingChars() {
  if (!S.bank || !S.map) return [];
  const out = [];
  for (const q of S.bank.items) for (const ch of clueProblem(S.map, q)) if (!out.some(x => x.ch === ch)) out.push({ ch, clue: q.clue, hasOpts: (q.options[ch] || []).length >= 2 });
  return out;
}

function renderSetup() {
  closeCollab();
  app.className = 'b-setup';
  const s = S.set, b = S.bank, cnt = counts(b);
  const miss = missingChars();
  app.innerHTML = `<header class="b-top"><h1>部件線索同步書寫・大屏</h1><span class="spacer"></span><a class="btn" href="docs/使用說明.html" target="_blank">📖 使用說明</a><a class="btn" href="./">回首頁</a></header>
  <main class="setup-grid">
    <section class="pcard wide">
      <h2>① 題庫</h2>
      <div class="row">
        <label class="btn primary">📂 選擇題庫檔<input type="file" id="bankFile" accept=".json" hidden></label>
        <button id="sampleBank">載入範例題庫</button>
        <button id="preview" ${b ? '' : 'disabled'}>👀 預覽全部題目</button>
        <a class="btn" href="samples/sample-bank.json" download>⬇ 下載範例題庫檔</a>
        <a class="btn" href="docs/給AI的使用與轉檔說明.md" download>⬇ 下載給 AI 的說明檔</a>
      </div>
      <div id="drop" class="drop">${b ? `<b>${esc(b.title)}</b>：共 ${b.items.length} 題（${Object.entries(CLUES).map(([k, v]) => `${v.label} ${cnt[k]}`).join('、')}）` : '把題庫檔拖拉到這裡，或按上面的「選擇題庫檔」。考卷或課本（Word、PDF）請先交給 AI 轉成題庫檔。'}</div>
      ${b && b.errors.length ? `<div class="errs"><b>這些題目讀不進來：</b><ul>${b.errors.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
      ${b && b.warns.length ? `<div class="warns"><b>提醒：</b><ul>${b.warns.map(e => `<li>${esc(e)}</li>`).join('')}</ul></div>` : ''}
      ${S.mapErr ? `<div class="errs">讀不到部件筆劃對照表（${esc(S.mapErr)}）。請確認網路可以連到 raw.githubusercontent.com。</div>` : ''}
    </section>

    ${miss.length ? `<section class="pcard wide">
      <h2>② 缺部件資料的字（共 ${miss.length} 個）</h2>
      <p class="muted">這些字在共用的部件對照表裡還沒有拆法，沒辦法做成部件池或選部首。每個字請選一種做法，或用下面的按鍵一次全部設定：</p>
      <div class="row fb-all"><b>一鍵全部：</b><button type="button" data-fb-all="pick" ${miss.some(m => m.hasOpts) ? '' : 'disabled'}>🔤 全部改成「選字」</button><button type="button" data-fb-all="ai">🤖 全部請 AI 補部件池</button></div>
      <table class="miss"><tr><th>字</th><th>原本的線索</th><th>這次的做法</th></tr>
      ${miss.map(m => `<tr><td class="kai big-ch">${esc(m.ch)}</td><td>${CLUES[m.clue].label}</td><td>
        <label><input type="radio" name="fb-${esc(m.ch)}" value="pick" ${S.fallback[m.ch] !== 'ai' ? 'checked' : ''} ${m.hasOpts ? '' : 'disabled'}> 改成「選字」${m.hasOpts ? '' : '（題庫沒有候選字，不能用）'}</label>
        <label><input type="radio" name="fb-${esc(m.ch)}" value="ai" ${S.fallback[m.ch] === 'ai' || !m.hasOpts ? 'checked' : ''}> 請 AI 用「漢字部件筆畫繪圖」補部件池</label></td></tr>`).join('')}</table>
      <div class="ai-req ${miss.some(m => S.fallback[m.ch] === 'ai' || !m.hasOpts) ? '' : 'hidden'}">
        <p>把下面這段文字貼給 AI → AI 先給你部件檢查圖，你確認 → AI 把部件檔合併到 GitHub 的部件對照表（那個 AI 不能上傳的話，把 json 檔交給 Claude 合併）→ 回來<b>重新整理這個網頁</b>、再載入題庫，就能用部件池出題。補好之前，這些字這次會先跳過（有候選字的會先用選字）。<a href="docs/使用說明.html#parts" target="_blank">詳細步驟</a></p>
        <textarea id="aiReq" readonly rows="5"></textarea><button id="copyReq">📋 複製</button>
      </div>
    </section>` : ''}

    <section class="pcard">
      <h2>③ 出題設定</h2>
      <div class="row"><label><input type="radio" name="countMode" value="each" ${s.countMode === 'each' ? 'checked' : ''}> 依線索種類指定題數</label>
        <label><input type="radio" name="countMode" value="total" ${s.countMode === 'total' ? 'checked' : ''}> 只指定總題數</label></div>
      <table class="counts ${s.countMode === 'each' ? '' : 'hidden'}"><tr><th>線索</th><th>題庫裡有</th><th>這次出幾題（0＝全部）</th><th>作答秒數（0＝不限時）</th></tr>
        ${Object.entries(CLUES).map(([k, v]) => `<tr><td>${v.icon} ${v.label}</td><td>${cnt[k]}</td><td><input type="number" min="0" max="${cnt[k]}" data-count="${k}" value="${s.counts[k]}"></td><td><input type="number" min="0" step="10" data-time="${k}" value="${s.time[k]}"></td></tr>`).join('')}</table>
      <div class="row ${s.countMode === 'total' ? '' : 'hidden'}" id="totalRow">這次一共出 <input type="number" id="total" min="1" value="${s.total}"> 題，工具從題庫裡隨機抓</div>
      <div class="row"><label><input type="radio" name="order" value="seq" ${s.order === 'seq' ? 'checked' : ''}> 依序出題（照題庫檔的順序）</label>
        <label><input type="radio" name="order" value="random" ${s.order === 'random' ? 'checked' : ''}> 亂序出題</label></div>
      <label class="row"><input type="checkbox" id="noRepeat" ${s.noRepeat ? 'checked' : ''}> 出過的題目先不再出（關掉這個工具就重新算）</label>
      <div class="row"><button id="clearUsed">清除「出過的題目」紀錄</button><span class="muted" id="usedInfo"></span></div>
    </section>

    <section class="pcard">
      <h2>④ 線索與干擾</h2>
      <label class="row">部件池：每題干擾部件 <input type="number" id="partDistract" min="1" max="6" value="${s.partDistract}"> 張（題組最多一共 12 張卡）</label>
      <label class="row">選字：含目標字一共 <input type="number" id="pickTotal" min="3" max="6" value="${s.pickTotal}"> 個字（3～6）</label>
      <label class="row">選部首：干擾部首 <input type="number" id="radDistract" min="1" max="5" value="${s.radDistract}"> 張</label>
      <p class="muted">干擾的順序：教材的形近字部件 → 長得像的部件（例如 辶／廴、夕／夂）。不會用到答案字本身有的部件。選字的候選字先用教材的字音字形，不夠才用同部件的字或常用同音字。</p>
    </section>

    <section class="pcard">
      <h2>⑤ 畫面與聲音</h2>
      <label class="row">學生畫面主題 <select id="theme">${Object.entries(THEMES).map(([k, v]) => `<option value="${k}" ${s.theme === k ? 'selected' : ''}>${v}</option>`).join('')}</select>（大屏一開始是護眼深色；上課中按「☰ 更多功能 → 🎨 主題」可以隨時換，大屏和學生畫面一起換）</label>
      <label class="row"><input type="checkbox" id="zy" ${s.zy ? 'checked' : ''}> 題幹一開始就顯示注音（上課時可以隨時開關）</label>
      <label class="row"><input type="checkbox" id="mean" ${s.mean ? 'checked' : ''}> 選部首、部件池一開始就顯示部首意義</label>
      <label class="row"><input type="checkbox" id="sound" ${s.sound ? 'checked' : ''}> 學生平板播放音效（選對、選錯的提示聲）</label>
      <div class="row tts">${TTS.voiceControlsHtml()}</div>
    </section>

    <section class="pcard">
      <h2>⑥ 書寫電腦初判（選用）</h2>
      <label class="row"><input type="checkbox" id="precheck" ${s.precheck ? 'checked' : ''}> 學生寫完，電腦先用教育部標準筆畫比對，標出「字形通過」或「筆畫可能不對」</label>
      <label class="row">嚴謹度 寬鬆 <input type="range" id="level" min="1" max="10" value="${s.level}"> 嚴格 <b id="levelV">第 ${s.level} 級</b></label>
      <p class="muted">只是參考，對錯一律由老師按 ✓／✗ 決定。用的是「遮字猜猜看」的比對方法。</p>
    </section>

    <section class="pcard">
      <h2>⑦ 接著上次的課</h2>
      <p class="muted">上課時按「💾 存檔」會把進度存成檔案（在這台電腦的「下載」資料夾）。下次把檔案拖到這裡或按下面的按鈕，就能接著上。</p>
      <label class="btn">📜 讀取存檔<input type="file" id="saveFile" accept=".json" hidden></label>
      ${S.resume ? `<div class="mode-note">已讀取存檔：${esc(S.resume.bankTitle)}，上到第 ${S.resume.idx + 1} / ${S.resume.plan.length} 題。按「建立教室」就會接著上（會開新的教室代碼，學生用原本的代號加入就能接回作答）。 <button id="dropResume">不要接續</button></div>` : ''}
    </section>
  </main>
  <footer class="setup-foot">
    <button id="resetAll">全部還原預設</button><span class="spacer"></span>
    <span class="muted" id="planInfo"></span>
    <button id="go" class="primary big" ${b || S.resume ? '' : 'disabled'}>建立教室 ▶</button>
  </footer>`;
  TTS.bindVoiceControls($('.tts'));
  updateAiReq();
  updatePlanInfo();
}

function updateAiReq() {
  const ta = $('#aiReq');
  if (!ta) return;
  const list = missingChars().filter(m => S.fallback[m.ch] === 'ai' || !m.hasOpts).map(m => m.ch);
  $('.ai-req').classList.toggle('hidden', !list.length);
  ta.value = `請用技能「漢字部件筆畫繪圖」（hanzi-part-drawing-from-strokes），幫我把這些字補進 hanzi-component-detective 的 hanzi_parts_strokes.json：${list.join('、')}。照「部件提示原則.md」用教育部筆劃拆到最細且有意義的部件，並標出部首。先給我部件檢查圖，我確認後，請把拆法寫進我的題庫檔最外層的「parts」欄（格式見「給 AI 的使用與轉檔說明」），把改好的題庫檔給我；我重新載入題庫，就能用部件池（字根組字）出這些字。如果我說也要給其他工具用，再把這些字「加」進 GitHub（andice0107/hanzi-component-detective）的 hanzi_parts_strokes.json，不可以整份覆蓋。`;
}
function usedSet() { try { return new Set(JSON.parse(sessionStorage.getItem('hcl-used-' + (S.bank?.title || '')) || '[]')); } catch { return new Set(); } }
function updatePlanInfo() {
  const el = $('#planInfo'); if (!el || !S.bank) return;
  const p = makePlan(true);
  const t = p.reduce((a, q) => a + q.targets.length, 0);
  const skip = S.map ? S.bank.items.filter(q => !usable(q)).length : 0;
  el.textContent = `這次會出 ${p.length} 題（${t} 個目標字）${skip ? `｜另有 ${skip} 題缺部件資料，這次先跳過` : ''}`;
  const u = $('#usedInfo'); if (u) u.textContent = `已出過 ${usedSet().size} 題`;
}

function usable(q) {
  // 缺部件資料：選「改成選字」且有候選字就改用選字；否則這次跳過
  const miss = S.map ? clueProblem(S.map, q) : [];
  if (!miss.length) return true;
  return miss.every(ch => S.fallback[ch] !== 'ai' && (q.options[ch] || []).length >= 2) && q.targets.every(t => (q.options[t] || []).length >= 2);
}
function makePlan(dry = false) {
  const s = S.set, used = s.noRepeat ? usedSet() : new Set();
  let pool = S.bank.items.filter(usable);
  const fresh = pool.filter(q => !used.has(q.id));
  if (s.noRepeat && !dry && fresh.length === 0) { sessionStorage.removeItem('hcl-used-' + S.bank.title); }
  if (s.noRepeat && fresh.length) pool = fresh;
  let picked = [];
  if (s.countMode === 'total') picked = shuffle(pool).slice(0, Math.max(1, s.total));
  else for (const k of Object.keys(CLUES)) { const list = pool.filter(q => q.clue === k); const n = Number(s.counts[k]) || list.length; picked.push(...shuffle(list).slice(0, n)); }
  if (s.order === 'seq') { const order = new Map(S.bank.items.map((q, i) => [q.id, i])); picked.sort((a, b) => order.get(a.id) - order.get(b.id)); }
  else picked = shuffle(picked);
  return picked;
}

app.addEventListener('change', async e => {
  if (!app.classList.contains('b-setup')) return;
  const t = e.target, s = S.set;
  if (t.id === 'bankFile' && t.files[0]) return loadBank(t.files[0]);
  if (t.id === 'saveFile' && t.files[0]) return loadSave(t.files[0]);
  if (t.name === 'countMode') s.countMode = t.value;
  else if (t.name === 'order') s.order = t.value;
  else if (t.name?.startsWith('fb-')) { S.fallback[t.name.slice(3)] = t.value; saveFallback(); updateAiReq(); updatePlanInfo(); return; }
  else if (t.dataset.count) s.counts[t.dataset.count] = Number(t.value) || 0;
  else if (t.dataset.time) s.time[t.dataset.time] = Math.max(0, Number(t.value) || 0);
  else if (['total', 'partDistract', 'pickTotal', 'radDistract', 'level'].includes(t.id)) s[t.id] = Number(t.value);
  else if (['noRepeat', 'zy', 'mean', 'sound', 'precheck'].includes(t.id)) s[t.id] = t.checked;
  else if (t.id === 'theme') s.theme = t.value;
  s.pickTotal = Math.min(6, Math.max(3, s.pickTotal));
  saveSettings();
  if (t.name === 'countMode') renderSetup(); else updatePlanInfo();
});
app.addEventListener('input', e => { if (e.target.id === 'level') { const v = $('#levelV'); if (v) v.textContent = `第 ${e.target.value} 級`; } });

app.addEventListener('click', async e => {
  if (!app.classList.contains('b-setup')) return;
  const t = e.target;
  if (t.id === 'sampleBank') { const raw = await (await fetch('samples/sample-bank.json')).json(); setBank(normalizeBank(raw, 'sample-bank')); }
  else if (t.dataset.fbAll) {
    // 一鍵全部：沒有候選字的字不能改成選字，維持「請 AI 補部件池」
    const v = t.dataset.fbAll;
    for (const m of missingChars()) {
      const val = v === 'pick' && !m.hasOpts ? 'ai' : v;
      S.fallback[m.ch] = val;
      const r = app.querySelector(`input[name="fb-${CSS.escape(m.ch)}"][value="${val}"]`);
      if (r) r.checked = true;
    }
    saveFallback(); updateAiReq(); updatePlanInfo();
  }
  else if (t.id === 'preview') previewAll();
  else if (t.id === 'copyReq') { navigator.clipboard?.writeText($('#aiReq').value); t.textContent = '✓ 已複製'; }
  else if (t.id === 'clearUsed') { sessionStorage.removeItem('hcl-used-' + (S.bank?.title || '')); updatePlanInfo(); }
  else if (t.id === 'resetAll') { if (confirm('確定把所有設定還原成預設值嗎？')) { S.set = structuredClone(DEFAULTS); S.fallback = {}; saveSettings(); saveFallback(); TTS.savePrefs({ voice: '', rate: 1 }); renderSetup(); } }
  else if (t.id === 'dropResume') { S.resume = null; renderSetup(); }
  else if (t.id === 'go') startClass();
});
app.addEventListener('dragover', e => { if (app.classList.contains('b-setup')) { e.preventDefault(); $('#drop')?.classList.add('over'); } });
app.addEventListener('drop', e => {
  if (!app.classList.contains('b-setup')) return;
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) f.text().then(tx => (tx.includes('"hcl-save"') ? loadSave(f) : loadBank(f)));
});

async function loadBank(file) {
  try { setBank(await readBankFile(file)); } catch (err) { alert(err.message); }
}
function setBank(b) { S.bank = b; S.resume = null; useBankParts(); renderSetup(); }
// 題庫檔自帶部件 → 和共用對照表合併；筆劃數不對的字丟掉並提醒
async function useBankParts() {
  S.map = mergeParts(S.baseMap, S.bank && S.bank.parts);
  const b = S.bank;
  if (!b || !S.baseMap || !Object.keys(b.parts || {}).length || b.partsChecked) return;
  b.partsChecked = true;
  const bad = await checkParts(b.parts);
  if (!bad.length) return;
  for (const x of bad) { delete b.parts[Array.from(x)[0]]; b.warns.push(`部件資料「${x}」，這個字改查共用對照表`); }
  if (S.bank === b) { S.map = mergeParts(S.baseMap, b.parts); renderSetup(); }
}
async function loadSave(file) {
  try {
    const d = JSON.parse(await file.text());
    if (d.kind !== 'hcl-save') throw new Error('不是這個工具的存檔');
    S.bank = normalizeBank(d.bankRaw, d.bankTag);
    S.set = { ...DEFAULTS, ...d.settings }; S.fallback = d.fallback || {};
    S.resume = d;
    useBankParts();
    renderSetup();
  } catch (err) { alert('讀不到存檔：' + err.message); }
}

function previewAll() {
  const b = S.bank;
  showModal(`<h2>${esc(b.title)}：全部題目</h2><table class="sheet"><tr><th>#</th><th>線索</th><th>題幹</th><th>目標字</th></tr>
    ${b.items.map((q, i) => `<tr><td>${i + 1}</td><td>${CLUES[q.clue].label}${usable(q) ? '' : '（這次跳過）'}</td><td class="pv-stem">${stemHtml(q)}</td><td class="kai">${q.targets.join('、')}</td></tr>`).join('')}</table>
    <p class="muted">這個視窗只有老師在設定時看；上課時大屏不會出現答案。</p>`);
}

// =========================================================
// 開教室
// =========================================================
async function startClass() {
  const go = $('#go');
  go.disabled = true; go.textContent = '準備中…';
  try {
    if (!S.map) throw new Error('還沒讀到部件筆劃對照表');
    const R = S.resume;
    const items = R ? R.plan.map(id => S.bank.items.find(q => q.id === id)).filter(Boolean) : makePlan();
    if (!items.length) throw new Error('沒有可以出的題目');
    S.plan = items.map((q, i) => ({ q, key: `q${i + 1}` }));
    S.built = {};
    for (let i = 0; i < S.plan.length; i++) {
      go.textContent = `準備線索 ${i + 1}/${S.plan.length}…`;
      const p = S.plan[i];
      const saved = R && R.built && R.built[p.key];
      const { pub, sec } = saved || await buildClue(S.map, p.q, S.set, Object.fromEntries(missingChars().filter(m => S.fallback[m.ch] !== 'ai' && m.hasOpts).map(m => [m.ch, 'pick'])));
      S.built[p.key] = { pub, sec };
    }
    if (!R && S.set.noRepeat) { const u = usedSet(); items.forEach(q => u.add(q.id)); sessionStorage.setItem('hcl-used-' + S.bank.title, JSON.stringify([...u])); }
    await createRoom();
    if (R) await restoreData(R);
    renderClass();
    if (R) await goTo(R.idx); else setCur({ phase: 'waiting', idx: -1, total: S.plan.length, zy: S.set.zy, mean: S.set.mean });
  } catch (err) {
    alert('沒辦法開始：' + err.message);
    go.disabled = false; go.textContent = '建立教室 ▶';
  }
}

async function createRoom() {
  S.room = randomString(20);
  S.troom = randomString(24);
  S.code = String(Math.floor(1000 + Math.random() * 9000));
  const salt = randomString(8);
  const R = `rooms/${S.room}`, T = `rooms/${S.troom}`;
  S.theme = S.set.theme || 'dark';
  applyTheme(S.theme);
  S.meta = { codeHash: await sha256(salt + S.code), salt, created: S.db.now(), theme: S.set.theme, sound: S.set.sound };
  await S.db.set(`${R}/meta`, S.meta);
  await S.db.set(`${R}/pen`, { all: true });
  await S.db.set(`${T}/link`, { room: S.room, code: S.code, created: S.db.now() });
  S.given = new Set();
  await publishPlan();
  await S.db.set(`${T}/sec`, Object.fromEntries(S.plan.map(p => [p.key, S.built[p.key].sec])));
  S.db.onDisconnectRemove(R);
  S.db.onDisconnectRemove(T);
  S.roomSubs = [];
  const on = (path, fn) => S.roomSubs.push(S.db.on(path, fn));
  on(`${R}/students`, v => { S.students = v || {}; renderWall(); renderTop(); });
  // 主題只認雲端教室裡的 meta/theme：大屏、手持、學生一起換
  on(`${R}/meta/theme`, v => { if (!v) return; S.theme = v; S.meta.theme = v; applyTheme(v); if (!$('#wall')) return; renderTop(); paintThumbs($('#wall'), S.ink, stepsN()); renderStage(); });
  on(`${R}/pen`, v => { S.pen = v || {}; renderWall(); });
  on(`${T}/cmd`, v => { if (v && v.a) { S.db.remove(`${T}/cmd`); exec(v.a, v.v, true); } });
}

// 老師手持要看的題目清單（含下一題預覽、哪些出過了）
function publishPlan() {
  return S.db.set(`rooms/${S.troom}/plan`, S.plan.map((p, i) => ({ key: p.key, no: i + 1, clue: S.built[p.key].pub.kind, text: p.q.text, targets: p.q.targets, given: !!S.given?.has(p.key) })));
}

async function restoreData(R) {
  S.plan.slice(0, (R.idx ?? -1) + 1).forEach(p => S.given.add(p.key));
  publishPlan();
  const base = `rooms/${S.room}`;
  for (const [sid, st] of Object.entries(R.data.students || {})) await S.db.set(`${base}/students/${sid}`, { ...st, online: false });
  for (const part of ['sel', 'ink', 'marks', 'done']) if (R.data[part]) await S.db.set(`${base}/${part}`, R.data[part]);
}

function setCur(c) {
  if (!S.cur || S.cur.key !== c.key || S.cur.phase !== c.phase) { S.curAt = Date.now(); clearTimeout(S.lagT); S.lagT = setTimeout(renderWall, 4500); }
  S.cur = c;
  S.db.set(`rooms/${S.room}/cur`, c);
  renderStage(); renderTools(); renderTop();
}
const patchCur = obj => setCur({ ...S.cur, ...obj });

// 換題：訂閱這一題的作答、筆跡、批改
function watchKey(key) {
  S.subs.forEach(f => f && f()); S.subs = [];
  S.sel = {}; S.ink = {}; S.marks = {}; S.pre = {};
  const R = `rooms/${S.room}`;
  S.subs.push(S.db.on(`${R}/sel/${key}`, v => { S.sel = v || {}; renderWall(); if (S.cur?.phase === 'revealed') renderWrong(); }));
  S.subs.push(S.db.on(`${R}/ink/${key}`, v => { S.ink = v || {}; paintThumbs($('#wall'), S.ink, stepsN()); precheck(); }));
  S.confirm = {};
  S.subs.push(S.db.on(`${R}/confirm/${key}`, v => { S.confirm = v || {}; renderWall(); renderTop(); }));
  S.subs.push(S.db.on(`${R}/marks/${key}`, v => { S.marks = v || {}; renderWall(); collabRefresh(); }));
  S.subs.push(S.db.on(`rooms/${S.troom}/pre/${key}`, v => { S.pre = v || {}; renderWall(); collabRefresh(); }));
}
const stepsN = () => S.cur?.clue?.steps?.length || 1;
const curPlan = () => S.plan[S.cur?.idx];

async function goTo(idx, { review = false } = {}) {
  if (idx < 0 || idx >= S.plan.length) return;
  closeCollab();
  TTS.stop();
  const p = S.plan[idx], b = S.built[p.key];
  const R = `rooms/${S.room}`;
  const done = review || (await S.db.get(`${R}/done/${p.key}`));
  const base = { idx, no: idx + 1, total: S.plan.length, key: p.key, q: publicQuestion(p.q), clue: b.pub, zy: S.cur?.zy ?? S.set.zy, mean: S.cur?.mean ?? S.set.mean, penAll: S.cur?.penAll ?? true, show: null, back: !!S.deferred?.has(p.key) };
  S.masked = true; S.unmasked = new Set();
  if (!S.given.has(p.key)) { S.given.add(p.key); publishPlan(); }
  watchKey(p.key);
  if (done) setCur({ ...base, phase: 'revealed', reveal: await revealOf(p), ani: { replay: S.db.now() } });
  else setCur({ ...base, phase: 'answering', open: false, endsAt: null, pausedLeft: null, closed: false });
}
async function revealOf(p) {
  const r = await revealData(p.q);
  return { ...r, ans: S.built[p.key].sec.answers };
}

// =========================================================
// 動作（大屏按鍵和老師手持裝置都走這裡）
// =========================================================
async function exec(a, v, fromRemote = false) {
  const c = S.cur || {};
  const R = `rooms/${S.room}`;
  const now = S.db.now();
  switch (a) {
    case 'next': {
      if (c.phase === 'answering' && !(await confirmLeave())) return;
      if (c.phase === 'answering') await S.db.set(`${R}/done/${c.key}`, true);
      if (c.idx + 1 >= S.plan.length) return finish();
      return goTo((c.idx ?? -1) + 1);
    }
    case 'defer': {
      // 先跳過這題：移到最後面，學生已經寫的保留，輪到它時接著作答
      if (c.phase !== 'answering' || c.idx == null || c.idx + 1 >= S.plan.length) return;
      const [p] = S.plan.splice(c.idx, 1);
      S.plan.push(p);
      S.given.delete(p.key);
      S.deferred = S.deferred || new Set(); S.deferred.add(p.key);
      await publishPlan();
      return goTo(c.idx);
    }
    case 'prev': return goTo(c.idx - 1, { review: false });
    case 'goto': return goTo(Number(v));
    case 'start': return goTo(0);
    case 'reroll': {
      // 下一題重選：從這次挑出來、還沒出過的題目裡換一題當下一題
      const nx = (c && c.idx != null ? c.idx : -1) + 1;
      if (nx >= S.plan.length || S.given.has(S.plan[nx].key)) return;
      const cands = [];
      for (let j = nx + 1; j < S.plan.length; j++) if (!S.given.has(S.plan[j].key)) cands.push(j);
      if (!cands.length) return;
      const j = cands[Math.floor(Math.random() * cands.length)];
      [S.plan[nx], S.plan[j]] = [S.plan[j], S.plan[nx]];
      return publishPlan();
    }
    case 'open': {
      if (c.phase !== 'answering') return;
      if (c.open) return patchCur({ open: false, pausedLeft: c.endsAt ? Math.max(0, c.endsAt - now) : null, endsAt: null });
      const sec = c.pausedLeft != null ? c.pausedLeft : (curPlan().q.time ?? S.set.time[curPlan().q.clue] ?? 0) * 1000;
      return patchCur({ open: true, closed: false, endsAt: sec ? now + sec : null, pausedLeft: null });
    }
    case 'add':
      if (c.open && c.endsAt) return patchCur({ endsAt: Math.max(c.endsAt, now) + 30000 });
      if (c.pausedLeft != null) return patchCur({ pausedLeft: c.pausedLeft + 30000 });
      return;
    case 'close': return patchCur({ open: false, endsAt: null, pausedLeft: null, closed: true });
    case 'reveal': {
      if (c.phase !== 'answering') return;
      await S.db.set(`${R}/done/${c.key}`, true);
      S.masked = false;
      return setCur({ ...c, phase: 'revealed', open: false, endsAt: null, pausedLeft: null, reveal: await revealOf(curPlan()), ani: { replay: now } });
    }
    case 'review': if (c.phase === 'revealed' || c.closed) return patchCur({ review: !c.review }); return;
    case 'allOk': case 'allBad': {
      if (!(c.phase === 'revealed' || c.closed)) return;
      const v = a === 'allOk' ? 1 : 0, n = stepsN(), ids = Object.keys(S.students);
      if (!ids.length) return;
      if (!fromRemote && !confirm(`確定要把全班 ${ids.length} 位學生這一題都打 ${v ? '✔' : '✖'} 嗎？（之後還是可以一個一個改）`)) return;
      return S.db.set(`${R}/marks/${c.key}`, Object.fromEntries(ids.map(sid => [sid, Object.fromEntries(Array.from({ length: n }, (_, i) => [i, v]))])));
    }
    case 'skip': if (c.phase === 'revealed') { S.ani?.skip(); patchCur({ ani: { ...(c.ani || {}), skip: now } }); } return;
    case 'replay': if (c.phase === 'revealed') { S.ani?.replay(); patchCur({ ani: { ...(c.ani || {}), replay: now } }); } return;
    case 'zy': return patchCur({ zy: c.zy === false });
    case 'mean': return patchCur({ mean: !c.mean });
    case 'sync': S.curAt = Date.now(); clearTimeout(S.lagT); S.lagT = setTimeout(renderWall, 4500); await S.db.set(`${R}/cur`, S.cur); return S.db.set(`${R}/sync`, now);
    case 'speak': {
      if (S.tts !== 'stopped') { TTS.togglePause(); return; }
      if (curPlan()) TTS.speak(stemSpeech(curPlan().q), st => { S.tts = st; renderTools(); });
      return;
    }
    case 'mask': S.masked = !S.masked; S.unmasked = new Set(); renderWall(); renderTools(); return;
    case 'unmask': { if (S.unmasked.has(v)) S.unmasked.delete(v); else S.unmasked.add(v); renderWall(); return; }
    case 'pen': { const all = c.penAll === false; await S.db.set(`${R}/pen`, { all }); return patchCur({ penAll: all }); }
    case 'penOne': return S.db.set(`${R}/pen/by/${v.sid}`, v.on);
    case 'show': return patchCur({ show: { sid: v, key: c.key } });
    case 'unshow': return patchCur({ show: null });
    case 'kick': await S.db.set(`${R}/kicked/${v}`, true); await S.db.remove(`${R}/students/${v}`); return;
    case 'sound': S.meta.sound = !(S.meta.sound !== false); await S.db.set(`${R}/meta/sound`, S.meta.sound); renderTop(); return;
    case 'scores': return fromRemote ? null : showScores();
    case 'roster': return fromRemote ? null : showRoster();
    case 'join': return showJoin();
    case 'more': if (fromRemote) return; S.moreOpen = !S.moreOpen; renderTop(); return;
    case 'theme': {
      const keys = Object.keys(THEMES);
      S.theme = keys[(keys.indexOf(S.theme) + 1) % keys.length];
      applyTheme(S.theme);
      S.meta.theme = S.theme;
      await S.db.set(`${R}/meta/theme`, S.theme);
      renderTop(); paintThumbs($('#wall'), S.ink, stepsN()); renderStage();
      return;
    }
    case 'joinFold': S.joinOpen = !S.joinOpen; renderTop(); return;
    case 'teacherqr': return showTeacherQr();
    case 'sheet': return fromRemote ? null : openSheet();
    case 'save': return saveProgress();
    case 'finish': if (fromRemote || confirm('確定要提早結束嗎？成績只算已經出過的題目。')) return finish(); return;
  }
}

async function confirmLeave() {
  const n = stepsN();
  const ids = Object.keys(S.students);
  const ungraded = ids.filter(sid => Array.from({ length: n }, (_, i) => (S.marks[sid] || {})[i]).some(m => m === undefined) && S.ink[sid]);
  if (!ungraded.length) return true;
  return confirm(`還有 ${ungraded.length} 位學生的字沒有批改（${ungraded.join('、')}），確定要到下一題嗎？`);
}

// =========================================================
// 上課畫面
// =========================================================
function renderClass() {
  app.className = 'b-class';
  app.innerHTML = `<header class="b-top" id="top"></header><div id="tools"></div>
    <main class="b-main"><section id="stage" class="stage"></section><section class="wall-wrap"><div id="wall" class="grid"></div></section></main>`;
  app.onclick = onClassClick;
  renderTop(); renderTools(); renderStage(); renderWall();
}
function renderTop() {
  const el = $('#top'); if (!el) return;
  const c = S.cur || {};
  const n = Object.keys(S.students).length, on = Object.values(S.students).filter(s => s.online !== false).length;
  el.innerHTML = `<b class="title">部件線索同步書寫</b>
    <span class="badge type-badge">${c.clue ? `${CLUES[c.clue.kind === 'pick' ? 'pick' : c.clue.kind].icon} ${CLUES[c.clue.kind].label}` : '準備中'}</span>
    <span class="prog">${c.no ? `第 ${c.no} / ${c.total} 題${c.back ? "（跳過的）" : ""}` : `共 ${S.plan.length} 題`}</span>
    <span id="bTimer" class="b-timer"></span><span class="spacer"></span>
    <span class="muted">學生 ${on}/${n} 人${c.phase === 'answering' ? `・<b class="conf-count">已確認 ${Object.keys(S.confirm || {}).filter(k => S.students[k]).length}/${n}</b>` : ''}</span>
    ${c.show ? '<button data-a="unshow" class="warn">📺 投影中：停止投影</button>' : ''}
    <button data-a="scores">📊 即時成績</button><button data-a="roster">👥 名單</button>
    <span class="more-wrap ${S.moreOpen ? 'open' : ''}">${moreHtml(c.q ? c : null, { moreOpen: S.moreOpen, sound: S.meta.sound, themeName: THEMES[S.theme], sheetOk: true }, true)}</span>
    ${S.joinOpen ? `<span class="mini-join"><button data-a="join" title="點一下放大">${qrSvg(studentUrl())}</button><span>掃我加入<br>認證碼 <b>${S.code}</b></span><span class="mj-btns"><button data-a="joinFold" title="收起">▴ 收起</button><button data-copy="student" title="複製學生加入的網址，貼到班級群組或 Google Classroom">📋 複製連結</button><button data-a="finish" class="danger" ${!c || c.phase === 'finished' || !c.q ? 'disabled' : ''}>提早結束</button></span></span>`
      : `<button data-a="joinFold" class="join-fold">📱 加入　認證碼 <b>${S.code}</b> ▾</button>`}`;
  if (S.joinOpen) autoFold($('.mini-join'), () => { S.joinOpen = false; renderTop(); });
  if (S.moreOpen) autoFold($('.more-wrap'), () => { S.moreOpen = false; renderTop(); });
}
function renderTools() {
  const el = $('#tools'); if (!el) return;
  el.innerHTML = toolbarHtml(S.cur, { board: true, local: { masked: S.masked, tts: S.tts } });
  fitRows(el.firstElementChild, 2);
}

function renderStage() {
  const el = $('#stage'); if (!el) return;
  const c = S.cur;
  if (S.ani) { S.ani.stop(); S.ani = null; }
  $('.b-main')?.classList.toggle('waiting', !c || c.phase === 'waiting' || c.phase === 'finished');
  if (!c || c.phase === 'waiting') {
    el.innerHTML = `<div class="join-big">${joinHtml()}<div class="join-side"><p>學生用平板掃 QR code，輸入認證碼和自己的代號就能加入。</p>
      <button class="primary big" data-a="start">開始第一題 ▶</button></div></div>`;
    return;
  }
  if (c.phase === 'finished') { el.innerHTML = '<div class="done-msg">這一回練習結束了 🎉<div class="row" style="justify-content:center"><button class="primary big" id="againScores">📊 看成績</button><button class="big" id="toSetup2">⚙ 回到設定頁</button></div></div>'; $('#againScores').onclick = showScores; $('#toSetup2').onclick = backToSetup; return; }
  const p = curPlan();
  const revealed = c.phase === 'revealed';
  // 檢討題目：結束作答或公布答案以後，再把完整的線索秀出來（正確的標綠色）
  const review = !!c.review && (revealed || c.closed);
  const stemLen = String(p.q.text || '').replace(/[［］]/g, '').length;
  el.innerHTML = `<div class="stage-stem ${c.zy === false ? 'nozy' : ''} ${stemLen > 15 ? 'long' : stemLen > 8 ? 'mid' : ''} ${(c.clue?.cards?.length || 0) > 8 ? 'many' : ''}">${stemHtml(p.q, { revealed })}</div>
    <div class="stage-body">${review ? `<div class="stage-clue review">${clueBoardHtml(c, S.built[c.key]?.sec.answers)}</div>${revealed ? '<div class="wrong-box" id="wrongBox"></div>' : ''}` : revealed ? `<div class="ani-box" id="bAni"></div><div class="wrong-box" id="wrongBox"></div>` : `<div class="stage-clue">${clueBoardHtml(c)}</div>`}</div>`;
  fitStem($('.stage-stem .stem'));
  if (review) renderWrong();
  else if (revealed) {
    S.ani = strokeAnimation($('#bAni'), revealGlyphs(c.reveal));
    renderWrong();
  }
}
// 大屏上的線索：和學生看到的一樣，不標答案；檢討時（ans）把正確的標綠色
function clueBoardHtml(c, ans = null) {
  const cl = c.clue, n = cl.steps.length;
  const ok = (ti, i) => (ans && (ans[ti] || []).includes(i) ? ' ok' : '');
  const okAny = i => (ans && ans.some(a => (a || []).includes(i)) ? ' ok' : '');
  if (cl.kind === 'pool') return `<div class="cards board">${cl.cards.map((cd, i) => `<div class="card${okAny(i)}">${cardSvg(cd)}</div>`).join('')}</div>${c.mean && (cl.meaning || []).some(Boolean) ? `<div class="meaning-list">${cl.meaning.map((m, ti) => m ? `<div class="meaning">${n > 1 ? `<b>${numMark(ti)}</b> ` : ''}💡 部首${esc(m)}</div>` : '').join('')}</div>` : ''}`;
  if (cl.kind === 'pick') return cl.opts.map((o, ti) => `<div class="opts board">${n > 1 ? `<b>${numMark(ti)}</b>` : ''}${o.map((ch, i) => `<div class="opt kai${ok(ti, i)}">${esc(ch)}</div>`).join('')}</div>`).join('');
  return cl.cards.map((cards, ti) => `<div class="rad-row board">${n > 1 ? `<b>${numMark(ti)}</b>` : ''}<div class="card rest">${cardSvg(cl.rest[ti])}</div><span class="plus">＋</span><div class="cards">${cards.map((cd, i) => `<div class="card${ok(ti, i)}">${cardSvg(cd)}</div>`).join('')}</div>${c.mean ? `<div class="meaning">💡 部首${esc(cl.meaning[ti] || '')}</div>` : ''}</div>`).join('');
}
function labelOf(ti, idx) {
  const c = S.cur, sec = S.built[c.key].sec;
  if ((sec.answers[ti] || []).includes(idx)) return null;
  if (c.clue.kind === 'pool') return sec.labels[idx];
  if (c.clue.kind === 'pick') return c.clue.opts[ti][idx];
  return c.clue.cards[ti][idx]?.label;
}
function renderWrong() {
  const el = $('#wrongBox'); if (!el || S.cur?.phase !== 'revealed') return;
  const st = wrongStats(S.sel, labelOf);
  const firstOk = Object.values(S.sel).filter(s => Object.values(s || {}).every(x => x && x.first)).length;
  el.innerHTML = `<h3>選錯分析</h3><div class="muted">第一次就全部選對：${firstOk} / ${Object.keys(S.students).length} 人</div>
    ${st.length ? `<ol class="wrong-list">${st.slice(0, 6).map(([l, n]) => `<li><span class="kai">${esc(l)}</span>　被選錯 ${n} 次</li>`).join('')}</ol>` : '<div class="muted">沒有人選錯 👍</div>'}`;
}

function renderWall() {
  const el = $('#wall'); if (!el || !S.cur || S.cur.phase === 'waiting') { if (el) el.innerHTML = S.cur?.phase === 'waiting' ? '' : el.innerHTML; return; }
  const masked = S.masked ? new Set(Object.keys(S.students).filter(s => !S.unmasked.has(s))) : new Set([...S.unmasked]);
  const html = gridHtml({ students: S.students, cur: S.cur, sel: S.sel, marks: S.marks, pre: S.pre, pen: S.pen, confirm: S.confirm, masked, lagCheck: Date.now() - (S.curAt || 0) > 4000 });
  // 內容沒變就不重畫（學生每 15 秒回報一次連線，重畫會讓縮圖一直閃）
  if (html === el._html && el.firstChild) return;
  el._html = html;
  const top = el.scrollTop;
  el.innerHTML = html;
  el.scrollTop = top;
  paintThumbs(el, S.ink, stepsN());
}

function onClassClick(e) {
  const t = e.target;
  const a = t.closest('[data-a]');
  if (a) return exec(a.dataset.a);
  const un = t.closest('[data-unmask]');
  if (un) return exec('unmask', un.dataset.unmask);
  const mk = t.closest('[data-mark]');
  if (mk) return setMark(mk.dataset.sid, Number(mk.dataset.i), Number(mk.dataset.mark));
  const op = t.closest('[data-open]');
  if (op && S.cur?.key) return collab(op.dataset.open);
}
function setMark(sid, i, v) {
  const cur = (S.marks[sid] || {})[i];
  S.db.set(`rooms/${S.room}/marks/${S.cur.key}/${sid}/${i}`, cur === v ? null : v);
}
const penOn = sid => { const by = S.pen.by || {}; return by[sid] ?? S.pen.all ?? true; };
function collab(sid) {
  const p = curPlan();
  openCollab({
    db: S.db, room: S.room, key: S.cur.key, sid, n: stepsN(), title: `第 ${S.cur.no} 題`,
    penOn, setPen: (s, on) => exec('penOne', { sid: s, on }),
    onShow: s => exec('show', s), onKick: s => exec('kick', s),
    marks: () => S.marks[sid], pre: () => S.pre[sid], setMark: (s, i, v) => setMark(s, i, v),
  });
  void p;
}

// 計時
setInterval(() => {
  const el = $('#bTimer'), c = S.cur;
  if (!el || !c) return;
  if (c.phase !== 'answering') { el.textContent = ''; return; }
  if (!c.open) { el.textContent = c.pausedLeft != null ? `⏸ ${fmtSec(c.pausedLeft / 1000)}` : c.closed ? '作答結束' : '等待開放作答'; el.className = 'b-timer paused'; return; }
  if (!c.endsAt) { el.textContent = '不限時作答中'; el.className = 'b-timer'; return; }
  const left = (c.endsAt - S.db.now()) / 1000;
  el.textContent = fmtSec(left);
  el.className = 'b-timer' + (left <= 10 ? ' urgent' : '');
  if (left <= 0 && c.open) patchCur({ open: false, endsAt: null, closed: true });
}, 250);

// =========================================================
// 書寫電腦初判
// =========================================================
let preTimer = null;
const preSeen = {};
function precheck() {
  if (!S.set.precheck || !window.ZJudge || S.cur?.phase !== 'answering') return;
  clearTimeout(preTimer);
  preTimer = setTimeout(async () => {
    const c = S.cur, p = curPlan();
    for (const [sid, v] of Object.entries(S.ink)) {
      for (let i = 0; i < p.q.targets.length; i++) {
        const cell = v && v.c ? v.c[i] : null;
        const s = cell && cell.s ? (Array.isArray(cell.s) ? cell.s : Object.values(cell.s)).map(x => (Array.isArray(x) ? x : Object.values(x))) : [];
        const sig = `${c.key}|${sid}|${i}|${JSON.stringify(s).length}`;
        if (preSeen[`${sid}|${i}`] === sig) continue;
        preSeen[`${sid}|${i}`] = sig;
        if (!s.length) { S.db.remove(`rooms/${S.troom}/pre/${c.key}/${sid}/${i}`); continue; }
        const ref = await loadStrokes(p.q.targets[i]);
        if (!ref) continue;
        const r = window.ZJudge.judge(ref, s, S.set.level);
        S.db.set(`rooms/${S.troom}/pre/${c.key}/${sid}/${i}`, { pass: !!r.pass, errors: r.errors || 0 });
      }
    }
  }, 1500);
}

// =========================================================
// 成績、名單、答案單、存檔
// =========================================================
async function collectAll() {
  const R = `rooms/${S.room}`;
  return { sel: (await S.db.get(`${R}/sel`)) || {}, marks: (await S.db.get(`${R}/marks`)) || {}, ink: (await S.db.get(`${R}/ink`)) || {}, done: (await S.db.get(`${R}/done`)) || {} };
}
function scoreOf(all, sid, upto) {
  let n = 0, sel = 0, wr = 0;
  S.plan.slice(0, upto).forEach(p => {
    const k = p.key, m = p.q.targets.length;
    for (let i = 0; i < m; i++) {
      n++;
      const s = ((all.sel[k] || {})[sid] || {})[i];
      if (s && s.first) sel++;
      if (((all.marks[k] || {})[sid] || {})[i] === 1) wr++;
    }
  });
  return { n, sel: n ? Math.round(sel * 100 / n) : 0, write: n ? Math.round(wr * 100 / n) : 0, selN: sel, wrN: wr };
}
async function showScores() {
  const all = await collectAll();
  const upto = Math.max(1, (S.cur?.idx ?? 0) + 1);
  const ids = Object.keys(S.students).sort();
  const cols = S.plan.slice(0, upto).flatMap((p, qi) => p.q.targets.map((t, i) => ({ k: p.key, i, label: `${qi + 1}${p.q.targets.length > 1 ? numMark(i) : ''}` })));
  showModal(`<h2>即時成績（到第 ${upto} 題）</h2>
    <div class="table-wrap"><table class="score-table"><tr><th>代號</th>${cols.map(c => `<th>${c.label}</th>`).join('')}<th>選線索</th><th>寫字</th></tr>
    ${ids.map(sid => { const sc = scoreOf(all, sid, upto); return `<tr><td>${esc(sid)}</td>${cols.map(c => { const s = ((all.sel[c.k] || {})[sid] || {})[c.i]; const m = ((all.marks[c.k] || {})[sid] || {})[c.i]; return `<td>${s ? (s.first ? '○' : s.gaveUp ? '✗' : `△${s.tries}`) : '－'}/${m === 1 ? '✓' : m === 0 ? '✗' : '－'}</td>`; }).join('')}<td>${sc.sel}</td><td>${sc.write}</td></tr>`; }).join('')}</table></div>
    <p class="muted">每格「選線索／寫字」：○ 第一次就選對、△n 試了 n 次才選對、✗ 放棄；✓／✗ 是老師批改。這個視窗不顯示答案。</p>
    <div class="row"><button id="xlsx" class="primary">⬇ 下載 Excel 成績表</button>${S.cur?.phase === 'finished' ? '<button id="toSetup" class="big">⚙ 回到設定頁</button>' : ''}</div>`);
  $('#xlsx').onclick = () => exportXlsx(all, upto);
  const ts = $('#toSetup'); if (ts) ts.onclick = backToSetup;
}
function exportXlsx(all, upto) {
  if (!window.XLSX) return alert('Excel 元件沒有載入，請確認網路。');
  const ids = Object.keys(S.students).sort();
  const rows = [['代號', '題號', '目標字', '線索', '題幹', '選線索', '試的次數', '選錯的內容', '寫字（老師批改）', '電腦初判']];
  S.plan.slice(0, upto).forEach((p, qi) => p.q.targets.forEach((t, i) => {
    const b = S.built[p.key];
    for (const sid of ids) {
      const s = ((all.sel[p.key] || {})[sid] || {})[i] || {};
      const m = ((all.marks[p.key] || {})[sid] || {})[i];
      const wrong = Object.values(s.wrong || {}).map(w => String(w).split('+').map(x => (b.pub.kind === 'pool' ? b.sec.labels[x] : b.pub.kind === 'pick' ? b.pub.opts[i][x] : b.pub.cards[i][x]?.label)).join('')).join('、');
      rows.push([sid, qi + 1, t, CLUES[b.pub.kind].label, p.q.text.replace(/[［］]/g, ''), s.first ? '第一次就對' : s.gaveUp ? '放棄' : s.done ? '對' : '沒作答', s.tries || 0, wrong, m === 1 ? '對' : m === 0 ? '錯' : '未批改', '']);
    }
  }));
  const sum = [['代號', '選線索分數', '寫字分數', '目標字數']].concat(ids.map(sid => { const sc = scoreOf(all, sid, upto); return [sid, sc.sel, sc.write, sc.n]; }));
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(sum), '總分');
  window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(rows), '每題明細');
  window.XLSX.writeFile(wb, `部件線索同步書寫成績_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
function showRoster() {
  const ids = Object.keys(S.students).sort();
  const m = showModal(`<h2>學生名單（${ids.length} 人）</h2>
    <table class="sheet">${ids.map(sid => `<tr><td><b>${esc(sid)}</b></td><td>${S.students[sid].online === false ? '離線' : '在線'}</td><td>${S.students[sid].hand === 'left' ? '🤚 左手' : '✋ 右手'}</td>
      <td><button data-rp="${esc(sid)}">${penOn(sid) ? '畫筆：開' : '畫筆：關'}</button></td><td><button class="danger" data-rk="${esc(sid)}">移出教室</button></td></tr>`).join('')}</table>
    <p class="muted">上課中隨時都能加入：遲到的學生掃大屏右上角的 QR code 就能進來，從目前這一題開始作答。</p>`);
  m.addEventListener('click', async e => {
    const p = e.target.closest('[data-rp]'), k = e.target.closest('[data-rk]');
    if (p) { await exec('penOne', { sid: p.dataset.rp, on: !penOn(p.dataset.rp) }); m.remove(); setTimeout(showRoster, 80); }
    if (k && confirm(`確定要把 ${k.dataset.rk} 移出教室嗎？`)) { await exec('kick', k.dataset.rk); m.remove(); setTimeout(showRoster, 80); }
  });
}
const studentUrl = () => new URL(`student.html?r=${S.room}`, location.href).href;
const teacherUrl = () => new URL(`teacher.html?t=${S.troom}`, location.href).href;
function joinHtml() {
  return `<div class="join-qr">${qrSvg(studentUrl())}</div><div class="join-info"><div class="code-big">認證碼 <b>${S.code}</b></div>
    <button data-copy="student">📋 複製加入連結（不能掃 QR 的學生用）</button></div>`;
}
function showJoin() {
  const m = showModal(`<div class="join-big">${joinHtml()}</div>`);
  m.addEventListener('click', e => { if (e.target.closest('[data-copy]')) { navigator.clipboard?.writeText(studentUrl()); e.target.textContent = '✓ 已複製'; } });
}
app.addEventListener('click', e => { const b = e.target.closest('[data-copy]'); if (b && app.classList.contains('b-class')) { navigator.clipboard?.writeText(studentUrl()); b.textContent = '✓ 已複製'; } });
function showTeacherQr() {
  showModal(`<h2>🔑 老師手持裝置</h2><div class="join-qr small">${qrSvg(teacherUrl())}</div>
    <p>用老師自己的手機或平板掃描，就能看到答案和選項來源，也能遙控、批改、用紅筆。</p>
    <p class="warn-text">⚠ 掃完請馬上關掉這個視窗，不要讓學生掃到。</p>`);
}
function openSheet() {
  const rows = S.plan.map((p, i) => {
    const b = S.built[p.key];
    const opts = b.pub.kind === 'pick' ? b.pub.opts.map((o, ti) => o.map((ch, j) => `${ch}${b.sec.sources[ti][j] ? `（${b.sec.sources[ti][j]}）` : ''}`).join('、')).join('<br>') : b.pub.kind === 'radical' ? `部首：${b.sec.radical.join('、')}` : `部件：${b.sec.answers.map(ids => ids.map(x => b.sec.labels[x]).join('＋')).join('；')}`;
    return `<tr><td>${i + 1}</td><td>${CLUES[b.pub.kind].label}</td><td>${esc(p.q.text.replace(/[［］]/g, ''))}</td><td class="kai big">${p.q.targets.join('、')}</td><td>${opts}</td></tr>`;
  }).join('');
  const w = window.open('', '_blank');
  if (!w) return alert('瀏覽器擋住了新視窗，請允許彈出視窗。');
  w.document.write(`<!doctype html><meta charset="utf-8"><title>答案單</title><link rel="stylesheet" href="${new URL('fonts/tw-kai/tw-kai.css', location.href).href}">
    <style>body{font-family:"Noto Sans TC",sans-serif;margin:16px;font-size:18px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:6px 8px;text-align:left;vertical-align:top}.kai{font-family:"TW-Kai","BiauKai",serif}.big{font-size:28px}button{font-size:18px;padding:6px 16px}@media print{button{display:none}}</style>
    <h1>答案單（共 ${S.plan.length} 題）</h1><button onclick="print()">🖨 列印</button><table><tr><th>#</th><th>線索</th><th>題幹</th><th>答案</th><th>答案內容／選項（來源）</th></tr>${rows}</table>`);
  w.document.close();
}
async function saveProgress() {
  const all = await collectAll();
  const data = {
    kind: 'hcl-save', v: 1, savedAt: new Date().toISOString(), bankTitle: S.bank.title, bankTag: S.bank.tag, bankRaw: S.bank.raw,
    settings: S.set, fallback: S.fallback, plan: S.plan.map(p => p.q.id), built: S.built, idx: Math.max(0, S.cur?.idx ?? 0),
    data: { students: Object.fromEntries(Object.entries(S.students).map(([k, v]) => [k, { joinedAt: v.joinedAt, hand: v.hand }])), sel: all.sel, ink: all.ink, marks: all.marks, done: all.done },
  };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `部件線索存檔_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
  document.body.append(a); a.click(); a.remove();
}
// 結束後回到設定頁：學生畫面停在成績頁，可以換題庫或設定再開新的教室
function backToSetup() {
  if (S.cur?.phase !== 'finished') return;
  document.querySelectorAll('.modal').forEach(m => m.remove());
  closeCollab(); TTS.stop();
  if (S.ani) { S.ani.stop(); S.ani = null; }
  (S.roomSubs || []).forEach(f => f && f()); S.roomSubs = [];
  S.subs.forEach(f => f && f()); S.subs = [];
  if (S.troom) S.db.remove(`rooms/${S.troom}`);
  Object.assign(S, { room: null, troom: null, code: null, plan: [], built: {}, cur: null, students: {}, sel: {}, ink: {}, marks: {}, pre: {}, pen: {}, confirm: {}, given: new Set(), deferred: new Set(), joinOpen: false, moreOpen: false, resume: null });
  app.onclick = null;
  applyTheme('dark');
  renderSetup();
  scrollTo(0, 0);
}

async function finish() {
  closeCollab();
  const all = await collectAll();
  const c = S.cur || {};
  const given = c.phase === 'revealed' || c.open || c.closed || c.pausedLeft != null;
  const upto = c.idx >= 0 ? Math.max(1, c.idx + (given ? 1 : 0)) : 0;
  for (const sid of Object.keys(S.students)) { const sc = scoreOf(all, sid, upto); await S.db.set(`rooms/${S.room}/scores/${sid}`, { sel: sc.sel, write: sc.write, n: sc.n }); }
  setCur({ ...S.cur, phase: 'finished', show: null });
  showScores();
}

// =========================================================
async function init() {
  applyTheme('dark');
  S.db = await openDb();
  if (S.db.mode === 'local') document.body.insertAdjacentHTML('afterbegin', '<div class="mode-note local-note">單機測試模式：只有這台電腦的分頁能互相連線。</div>');
  renderSetup();
  try { S.baseMap = await loadPartsMap(); await useBankParts(); } catch (err) { S.mapErr = String(err.message || err); }
  renderSetup();
}
init();

window.addEventListener('resize', () => { fitRows($('#tools .toolbar'), 2); fitStem($('.stage-stem .stem')); });
