import { openDb } from './db.js';
import { $, esc, sha256, ID_PATTERN, stripNonAlnum, fitStem, observeSize } from './util.js';
import { buildCells, cellData, paintInkThumb } from './ink.js';
import { applyTheme } from './theme.js';
import { stemHtml, fromPublic, numMark, zv } from './bank.js';
import { cardSvg, strokeAnimation, revealGlyphs } from './strokes.js';
import { checkCode } from './clue.js';
import { fmtSec, throttleTail } from './console.js';

const app = $('#app');
const room = new URLSearchParams(location.search).get('r');
const JOIN_KEY = 'hcl-join';
const VER = '1222b'; // 版本：顯示在學生畫面右上角，確認平板拿到的是新版
const S = { db: null, sid: null, hand: 'right', cur: null, meta: {}, pen: null, sel: {}, picks: [], sig: '', cells: null, unsubs: [], ani: null, aniSeen: 0, showSig: '' };
window.__hcls = S; // 測試用

// ---------- 音效（老師可以統一關掉） ----------
let actx = null;
function beep(ok) {
  if (S.meta.sound === false) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.connect(g); g.connect(actx.destination);
    const t = actx.currentTime;
    o.type = ok ? 'sine' : 'triangle';
    o.frequency.setValueAtTime(ok ? 660 : 220, t);
    if (ok) o.frequency.setValueAtTime(880, t + 0.12);
    g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.start(t); o.stop(t + 0.36);
  } catch { /* 沒有音效也沒關係 */ }
}

// ---------- 加入 ----------
function renderJoin(msg = '') {
  app.className = 's-app center';
  app.innerHTML = `<form id="joinForm" class="join-form">
    <h1>加入練習</h1>
      ${/iPad|iPhone|Macintosh/.test(navigator.userAgent) ? '<div class="safari-tip">📱 請用 iPad 的「<b>相機</b>」App 掃 QR code。如果是用控制中心的「掃描碼」打開的，請先點畫面上的 <b>🧭 Safari 圖示</b>（在 Safari 中打開），再加入，換題才不會跟不上。</div>' : ''}
    <label>認證碼<input id="code" type="text" inputmode="numeric" autocomplete="off" maxlength="4" placeholder="看老師的大螢幕"></label>
    <label>你的學號（4 個數字）<input id="sid" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="4" placeholder="例如 0312"></label>
    <div class="hand-pick"><span>你用哪一隻手寫字？</span>
      <label><input type="radio" name="hand" value="right" checked> ✋ 右手</label>
      <label><input type="radio" name="hand" value="left"> 🤚 左手</label></div>
    <div class="err">${esc(msg)}</div>
    <button class="primary big" type="submit">加入</button>
  </form>`;
  const sidIn = $('#sid');
  const clean = () => { const v = stripNonAlnum(sidIn.value).replace(/\D/g, '').slice(0, 4); if (v !== sidIn.value) sidIn.value = v; };
  sidIn.addEventListener('input', e => { if (!e.isComposing) clean(); });
  sidIn.addEventListener('compositionend', clean);
  $('#code').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
  $('#joinForm').addEventListener('submit', async e => {
    e.preventDefault();
    clean();
    const code = $('#code').value.trim(), sid = sidIn.value.trim();
    const hand = app.querySelector('input[name=hand]:checked').value;
    if (!/^\d{4}$/.test(sid) || !ID_PATTERN.test(sid)) return renderJoin('學號要輸入 4 個數字。');
    const meta = await S.db.get(`rooms/${room}/meta`);
    if (!meta) return renderJoin('找不到這個教室，請重新掃描 QR code。');
    if (await sha256(meta.salt + code) !== meta.codeHash) return renderJoin('認證碼不對，請再看一次老師的大螢幕。');
    if (await S.db.get(`rooms/${room}/kicked/${sid}`)) return renderJoin('這個代號不能加入，請問老師。');
    const existing = await S.db.get(`rooms/${room}/students/${sid}`);
    if (existing && existing.online !== false && S.db.mode === 'firebase') return renderJoin('這個代號已經有人在用了，請換一個。');
    await join(sid, hand, existing);
  });
}

async function join(sid, hand, existing) {
  S.sid = sid; S.hand = hand || existing?.hand || 'right';
  sessionStorage.setItem(JOIN_KEY, JSON.stringify({ room, sid, hand: S.hand }));
  const P = `rooms/${room}/students/${sid}`;
  const joinedAt = existing?.joinedAt || S.db.now();
  S.db.onConnected(async ok => {
    if (!ok) return;
    await S.db.set(P, { joinedAt, online: true, hand: S.hand, ...(S.shown ? { on: S.shown } : {}) });
    S.db.onDisconnectSet(`${P}/online`, false);
  });
  S.db.on(`rooms/${room}/meta`, v => {
    if (!v) { S.cur = { phase: 'closed' }; render(true); return; }
    S.meta = v;
    applyTheme(v.theme || 'dark');
  });
  S.db.on(`rooms/${room}/kicked/${sid}`, v => { if (v) { sessionStorage.removeItem(JOIN_KEY); S.cur = { phase: 'kicked' }; render(true); } });
  S.db.on(`rooms/${room}/pen`, v => { S.pen = v; lockState(); });
  S.db.on(`rooms/${room}/cur`, v => { if (S.cur?.phase === 'kicked') return; S.cur = v; render(); });
  // 老師按「🔄 同步」：重新連線，畫面和老師不同題就重畫
  let firstSync = true;
  // 直接重新整理整個頁面：拿到最新版程式、乾淨地重畫目前這一題（寫過的字和選過的線索都存在雲端，不會不見）
  S.db.on(`rooms/${room}/sync`, () => {
    if (firstSync) { firstSync = false; return; }
    app.insertAdjacentHTML('beforeend', '<div class="sync-ov">🔄 和老師同步中…</div>');
    setTimeout(() => location.reload(), 400);
  });
  startWatchdog();
}

// ---------- 斷線保護（iPad 休眠、切到別的 App、Wi-Fi 不穩） ----------
// 讀資料最多等 ms 毫秒，等不到就回傳 undefined，畫面先畫出來
function getT(p, ms = 2500) {
  return Promise.race([S.db.get(p), new Promise(r => setTimeout(() => r(undefined), ms))]).catch(() => undefined);
}
const sigOf = c => `${c?.phase || 'waiting'}|${c?.key}`;
let syncing = false;
async function resync(hard) {
  if (syncing || !S.sid || S.cur?.phase === 'kicked') return;
  syncing = true;
  try {
    if (hard) { S.db.reconnect(); await new Promise(r => setTimeout(r, 900)); }
    const v = await getT(`rooms/${room}/cur`, 4000);
    if (v === undefined || S.cur?.phase === 'kicked') return;
    S.cur = v;
    render(sigOf(v) !== S.shown);
  } finally { syncing = false; }
}
function startWatchdog() {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resync(true); });
  window.addEventListener('online', () => resync(true));
  window.addEventListener('pageshow', e => { if (e.persisted) resync(true); });
  if (S.db.mode !== 'firebase') return;
  // 每 15 秒送一次心跳；伺服器 6 秒內沒回應，就當作連線卡住，重新連線
  const P = `rooms/${room}/students/${S.sid}/beat`;
  setInterval(async () => {
    if (document.visibilityState !== 'visible' || S.cur?.phase === 'kicked') return;
    const ok = await Promise.race([S.db.set(P, S.db.now()).then(() => true), new Promise(r => setTimeout(() => r(false), 6000))]).catch(() => false);
    if (!ok) resync(true);
    else if (S.cur && sigOf(S.cur) !== S.shown && !S.rendering) render(true);
  }, 15000);
}
// 畫好了：告訴老師「我現在顯示的是哪一題」
function shown(sig) {
  S.shown = sig;
  if (S.sid) S.db.set(`rooms/${room}/students/${S.sid}/on`, sig).catch(() => {});
}

// ---------- 狀態 ----------
const penAllowed = () => { const p = S.pen || {}; const mine = p.by ? p.by[S.sid] : undefined; return mine ?? p.all ?? true; };
const timeUp = () => { const c = S.cur; return !!(c && c.endsAt && S.db.now() >= c.endsAt); };
const canAnswer = () => { const c = S.cur; return !!(c && c.phase === 'answering' && c.open && !timeUp() && penAllowed()); };
const key = () => S.cur.key;
const stepOf = ti => S.sel[ti] || S.sel[String(ti)] || {};
const activeTi = () => { const n = S.cur.clue.steps.length; if (S.focus != null && S.focus < n && !stepOf(S.focus).done) return S.focus; for (let i = 0; i < n; i++) if (!stepOf(i).done) return i; return -1; };

function header() {
  const c = S.cur || {};
  return `<header class="s-top"><span class="who">${esc(S.sid || '')}</span>
    <span class="prog">${c.no ? `第 ${c.no} / ${c.total} 題${c.back ? "（跳過的）" : ""}` : ''}</span><span id="sTimer" class="s-timer"></span><small class="ver">${VER}</small></header>`;
}

function render(force = false) {
  const c = S.cur;
  const phase = c?.phase || 'waiting';
  const sig = `${phase}|${c?.key}|${phase === 'revealed' ? c.reveal?.chars?.join('') : ''}`;
  showOverlay();
  document.body.classList.toggle('nozy', c && c.zy === false);
  if (!force && sig === S.sig) { lockState(); syncMeaning(); followAni(); return; }
  S.sig = sig;
  S.unsubs.forEach(f => f()); S.unsubs = [];
  if (S.ani) { S.ani.stop(); S.ani = null; }
  S.cells = null;
  const mySig = sigOf(c);
  const job = phase === 'answering' ? renderAnswer : phase === 'revealed' ? renderReveal : phase === 'finished' ? renderFinal
    : () => msg(phase === 'closed' ? '老師已經關閉這個教室。' : phase === 'kicked' ? '老師請你先離開這個教室。' : '等老師出題…');
  S.rendering = true;
  Promise.resolve().then(job).then(() => { if (sigOf(S.cur) === mySig) shown(mySig); })
    .catch(err => { console.error(err); window.dispatchEvent(new ErrorEvent('error', { message: String(err && (err.stack || err.message) || err) })); S.sig = ''; setTimeout(() => render(true), 1500); })
    .finally(() => { S.rendering = false; });
}
function msg(t) { app.className = 's-app'; app.innerHTML = `${header()}<main class="s-msg"><div>${esc(t)}</div></main>`; }

// ---------- 作答 ----------
async function renderAnswer() {
  const c = S.cur, k = c.key;
  const selP = `rooms/${room}/sel/${k}/${S.sid}`;
  const sel0 = await getT(selP);
  if (S.cur.key !== k) return;
  S.sel = sel0 || {};
  // 網路慢、等不到：先畫出這一題，之後拿到資料再補上
  if (sel0 === undefined) S.db.get(selP).then(v => { if (v && S.cur?.key === k && S.cells) { S.sel = v; drawClue(); lockState(); } }).catch(() => {});
  S.picks = []; S.focus = null; S.view = 0;
  const q = fromPublic(c.q);
  const n = c.clue.steps.length;
  app.className = `s-app answering ${S.hand === 'left' ? 'lefty' : ''} ${n > 1 ? 'multi' : ''}`;
  app.innerHTML = `${header()}
    <section class="s-stem">${stemHtml(q, { active: activeTi() })}</section>
    <section class="s-work hug k-${c.clue.kind}">
      <div class="s-clue" id="clue"></div>
      <div class="s-write"><div id="cells"></div></div>
      <button id="confCover" class="conf-cover">🙈 你已經按了確認，答案遮起來了<br><span>想修改的話點這裡打開（改完要再按一次「確認」）</span></button>
    </section>
    <div id="lockMsg" class="pen-off hidden"></div>
    <footer class="s-actions"><span id="confState" class="send-state"></span><b id="clueDone" class="clue-done-note hidden"></b><span class="spacer"></span><button id="confirmBtn" class="primary big">✅ 確認（我答好了）</button></footer>`;
  fitStem($('.s-stem .stem'));
  // 田字格：選對線索以後那一格才能寫
  const P = `rooms/${room}/ink/${k}/${S.sid}`;
  const mine = Array.from({ length: n }, () => ({ s: [], t: [] }));
  const pushers = {};
  $('#cells').dataset.side = '0.45';
  S.cells = buildCells($('#cells'), n, {
    own: 's', grid: true,
    onChange: i => {
      mine[i].s = S.cells[i].s;
      const f = pushers[i] || (pushers[i] = throttleTail(st => S.db.set(`${P}/c/${i}/s`, st.length ? st : null), 250));
      f(mine[i].s);
    },
  });
  // 注音放在每一格田字格的右邊
  $('#cells').querySelectorAll('.cell-box').forEach((box, i) => box.insertAdjacentHTML('beforeend', `<span class="cell-zy">${n > 1 ? `<b>${numMark(i)}</b>` : ''}${zv(c.q.zy[i])}</span>`));
  S.db.set(`${P}/n`, n);
  S.confirmed = !!(await getT(`rooms/${room}/confirm/${k}/${S.sid}`));
  if (S.cur?.key !== k) return;
  showConfirm();
  let seen = [];
  S.unsubs.push(S.db.on(`${P}/c`, v => {
    for (let i = 0; i < n; i++) {
      const raw = v ? v[i] : null, cd = cellData(raw);
      if (!S.cells) return;
      if (!mine[i].loaded) { mine[i].loaded = true; S.cells[i].s = cd.s; mine[i].s = cd.s; }
      S.cells[i].setOther(cd.t);
      if (raw && raw.clearS && raw.clearS > (seen[i] || 0)) { if (seen[i] !== undefined) { S.cells[i].wipeMine(); } seen[i] = raw.clearS; }
      else if (seen[i] === undefined) seen[i] = (raw && raw.clearS) || 0;
      S.cells[i].redraw();
    }
  }));
  drawClue();
  lockState();
}

function drawClue() {
  const c = S.cur, box = $('#clue');
  if (!box) return;
  const n = c.clue.steps.length, cl = c.clue;
  // 全部選對以後：線索池留著讓學生看著寫，選對的卡片標亮；提示文字放在下面框外
  const allDone = activeTi() < 0;
  const ti = allDone ? Math.min(n - 1, Math.max(0, S.view ?? 0)) : activeTi();
  const st = stepOf(ti);
  const okSet = allDone ? (st.ok || []) : [];
  const cls = i => (allDone ? (okSet.includes(i) ? 'on ok' : 'ro') : (S.picks.includes(i) ? 'on' : ''));
  const dp = i => (allDone ? '' : `data-pick="${i}"`);
  const dn = $('#clueDone');
  if (dn) { dn.textContent = allDone ? '✓ 線索都選對了，看著線索把字寫在田字格裡' : ''; dn.classList.toggle('hidden', !allDone); }
  // 多字題：學生可以自己選先做哪一個字
  const tabs = n > 1 ? `<div class="ti-tabs">${Array.from({ length: n }, (_, i) => `<button data-ti-go="${i}" class="${i === ti ? 'on' : ''} ${stepOf(i).done ? 'done' : ''}">${numMark(i)}${stepOf(i).done ? '✓' : ''}</button>`).join('')}</div>` : '';
  const head = `${tabs}<div class="clue-head">${n > 1 ? `<b>${numMark(ti)}</b> ` : ''}${allDone ? (cl.kind === 'pool' ? '這個字用到的部件（亮起來的）' : cl.kind === 'pick' ? '你選的字' : '你選的部首') : cl.kind === 'pool' ? `點出這個字用到的部件（共 ${cl.steps[ti].need} 個）` : cl.kind === 'pick' ? '點出正確的字' : '這個字少了部首，點出正確的部首'}</div>`;
  let body = '';
  if (cl.kind === 'pool') {
    body = `<div class="cards">${cl.cards.map((cd, i) => `<button class="card ${cls(i)}" ${dp(i)}>${cardSvg(cd)}</button>`).join('')}</div>
      ${cl.meaning?.[ti] ? `<div class="meaning ${c.mean ? '' : 'hidden'}">💡 部首${esc(cl.meaning[ti])}</div>` : ''}`;
  } else if (cl.kind === 'pick') {
    body = `<div class="opts">${cl.opts[ti].map((ch, i) => `<button class="opt kai ${cls(i)}" ${dp(i)}>${esc(ch)}</button>`).join('')}</div>`;
  } else {
    body = `<div class="rad-row"><div class="card rest">${cardSvg(cl.rest[ti])}</div><span class="plus">＋</span><div class="cards">${cl.cards[ti].map((cd, i) => `<button class="card ${cls(i)}" ${dp(i)}>${cardSvg(cd)}</button>`).join('')}</div></div>
      <div class="meaning ${c.mean ? '' : 'hidden'}">💡 部首${esc(cl.meaning[ti] || '')}</div>`;
  }
  const html = allDone ? `${head}${body}` : `${head}${body}<div class="clue-act"><button class="primary big" id="chk">確定</button>
    <span id="clueMsg" class="clue-msg">${st.tries ? `再想想看（已經試 ${st.tries} 次）` : ''}</span>
    ${st.tries >= 3 ? '<button id="giveUp">先寫寫看</button>' : ''}</div>`;
  // 只是點卡片（選／取消）時，版面結構一樣：只換樣式，不重畫整個線索區（避免閃動、卡片跳來跳去）
  if (patchSame(box, html)) {
    app.querySelectorAll('.s-stem .tg').forEach(el => el.classList.toggle('active', Number(el.dataset.ti) === ti));
    app.querySelectorAll('#cells .cell-box').forEach((el, i) => el.classList.toggle('focus', !allDone && i === ti));
    return;
  }
  box.innerHTML = html;
  app.querySelectorAll('.s-stem .tg').forEach(el => el.classList.toggle('active', Number(el.dataset.ti) === ti));
  app.querySelectorAll('#cells .cell-box').forEach((el, i) => el.classList.toggle('focus', !allDone && i === ti));
  fitCards(box);
  // 版面還在排的時候量到的大小可能不準：排好後再算一次（字型晚到也再算一次）；畫面大小改變（轉向、縮放）也重算
  const again = () => { if (box.isConnected) { fitCards(box); box._obs?.done(); } };
  requestAnimationFrame(() => requestAnimationFrame(again));
  setTimeout(again, 400);
  // 只看整個作答區的大小（不看線索區自己）：線索區寬度是自己算出來的，看它會自己推自己、一直閃
  if (!box._obs && box.parentElement) box._obs = observeSize(box.parentElement, () => fitCards(box));
  box._obs?.done();
}

// 新舊內容只有 class／文字不同時，直接改那些地方就好
function patchSame(box, html) {
  const strip = h => h.replace(/ class="[^"]*"/g, '').replace(/>[^<]*</g, '><');
  if (!box.firstChild || box._html === undefined || strip(box._html) !== strip(html)) { box._html = html; return false; }
  box._html = html;
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const walk = (a, b) => {
    if (a.nodeType !== b.nodeType || a.childNodes.length !== b.childNodes.length) return false;
    if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return true; }
    if (a.nodeType === 1 && a.getAttribute('class') !== b.getAttribute('class')) {
      // 保留 fitCards 設的大小（style），只換 class
      if (b.getAttribute('class') == null) a.removeAttribute('class'); else a.setAttribute('class', b.getAttribute('class'));
    }
    for (let i = 0; i < a.childNodes.length; i++) if (!walk(a.childNodes[i], b.childNodes[i])) return false;
    return true;
  };
  if (box.childNodes.length !== tmp.childNodes.length) return false;
  for (let i = 0; i < box.childNodes.length; i++) if (!walk(box.childNodes[i], tmp.childNodes[i])) return false;
  return true;
}

// 線索區（部件池／選部首／選字）：直式排列，卡片上的字大約和題目字一樣大，
// 線索區只拿需要的寬度，其餘全部給田字格
function fitCards(box) {
  const items = [...box.querySelectorAll('.cards > .card, .opts > .opt')];
  const rest = box.querySelector('.card.rest');
  const N = items.length;
  if (!N) { box.style.width = ''; return; }
  const gap = 8;
  const stacked = matchMedia('(max-width: 760px), (orientation: portrait)').matches;
  const stemEl = app.querySelector('.s-stem .stem');
  const stemPx = stemEl ? (parseFloat(stemEl.dataset.base) || parseFloat(getComputedStyle(stemEl).fontSize)) : 48;
  let s = Math.round(stemPx * 1.3);
  const cs = getComputedStyle(box);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight), padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  if (stacked) {
    box.style.width = '';
    const W = box.clientWidth - padX, per = Math.min(N + (rest ? 1 : 0), Math.max(1, Math.floor((W + gap) / (s + gap))));
    s = Math.min(s, Math.floor((W - gap * (per - 1)) / per));
  } else {
    // 田字格受高度限制時能有多大 → 寫字區需要的寬度；剩下的寬度才給線索區
    const work = box.parentElement, write = work.querySelector('.s-write');
    const nCells = work.querySelectorAll('.cell-box').length || 1;
    const cellMax = Math.max(120, (write ? write.clientHeight : 400) - 52 - 30);
    const budget = Math.max(220, work.clientWidth - nCells * cellMax * 1.5 - 40) - padX - 2;
    const head = box.querySelector('.clue-head'), act = box.querySelector('.clue-act'), mean = box.querySelector('.meaning:not(.hidden)');
    const extra = (head ? head.offsetHeight : 0) + (act ? act.offsetHeight : 0) + (mean ? mean.offsetHeight + 8 : 0) + 24;
    const H = box.clientHeight - padY - extra;
    // 選部首：「剩下的部分＋」和選項排在一起，剩下的部分算一格，＋號算半格
    const all = N + (rest ? 1 : 0), half = rest ? 0.5 : 0;
    const cap = s;
    let best = { s: 0, cols: 1 };
    // 欄數從少試到多：能做到「和題目字一樣大」就用最少欄（直式）；螢幕太矮才多排幾欄
    for (let cols = 1; cols <= all; cols++) {
      const nRows = Math.ceil(all / cols);
      const sz = Math.min(cap, (budget - gap * (cols - 1 + (rest ? 1 : 0))) / (cols + half), H > 0 ? (H - gap * (nRows - 1)) / nRows : cap);
      if (sz > best.s + 0.5) best = { s: sz, cols };
    }
    s = Math.max(28, Math.floor(best.s));
    box.style.width = Math.max(220, best.cols * s + gap * (best.cols - 1) + (rest ? s * half + gap : 0) + padX + 2) + 'px';
    const pl = box.querySelector('.plus');
    if (pl) { pl.style.width = Math.round(s * half) + 'px'; pl.style.fontSize = Math.round(s * .4) + 'px'; pl.style.textAlign = 'center'; }
  }
  for (const c of box.querySelectorAll('.cards, .opts')) c.style.gap = gap + 'px';
  const apply = sz => {
    for (const el of [...items, ...(rest ? [rest] : [])]) {
      el.style.width = el.style.height = sz + 'px';
      if (el.classList.contains('opt')) el.style.fontSize = Math.round(sz * .64) + 'px';
      else el.style.padding = Math.round(sz * .08) + 'px';
    }
  };
  apply(s);
  // 保證不會出現捲軸：還是放不下就再縮小一點
  while (box.scrollHeight > box.clientHeight + 1 && s > 28) { s -= 3; apply(s); }
}

// 確認：通知老師已經答好，並且把自己的答案遮起來（選線索和田字格都遮）
function showConfirm() {
  app.classList.toggle('confirmed', !!S.confirmed);
  const st = $('#confState');
  if (st) st.textContent = S.confirmed ? '✅ 已經通知老師你答好了' : '';
  const b = $('#confirmBtn');
  if (b) b.disabled = !!S.confirmed;
}
function setConfirm(on) {
  S.confirmed = on;
  const path = `rooms/${room}/confirm/${S.cur.key}/${S.sid}`;
  if (on) S.db.set(path, S.db.now()); else S.db.remove(path);
  showConfirm();
}

function syncMeaning() { const m = $('.meaning'); if (m) m.classList.toggle('hidden', !S.cur?.mean); const box = $('#clue'); if (box) fitCards(box); }

app.addEventListener('click', async e => {
  // 多字題換字：點上面的編號、題目裡的框框、或還不能寫的田字格
  const go = e.target.closest('[data-ti-go], .s-stem .tg, .cell-box.waiting');
  if (go && S.cur?.phase === 'answering' && S.cur.clue.steps.length > 1) {
    const i = go.dataset.tiGo != null ? Number(go.dataset.tiGo) : go.classList.contains('tg') ? Number(go.dataset.ti) : [...$('#cells').querySelectorAll('.cell-box')].indexOf(go);
    if (i >= 0 && activeTi() < 0) { S.view = i; drawClue(); }
    else if (i >= 0 && !stepOf(i).done && i !== activeTi()) { S.focus = i; S.picks = []; drawClue(); }
    return;
  }
  const c = S.cur;
  if (!c || c.phase !== 'answering') return;
  if (e.target.closest('#confirmBtn')) { setConfirm(true); return; }
  if (e.target.closest('#confCover')) { setConfirm(false); return; }
  const p = e.target.closest('[data-pick]');
  if (p) {
    if (!canAnswer()) return;
    const i = Number(p.dataset.pick);
    if (c.clue.kind === 'pool') { const at = S.picks.indexOf(i); if (at >= 0) S.picks.splice(at, 1); else S.picks.push(i); }
    else S.picks = [i];
    drawClue();
    return;
  }
  if (e.target.closest('#chk')) {
    if (!canAnswer() || !S.picks.length) return;
    const ti = activeTi();
    const st = { ...stepOf(ti) };
    const ok = (await checkCode(c.clue.salt, S.picks)) === c.clue.chk[ti];
    if (ok) { st.done = true; st.first = !st.tries; st.tries = st.tries || 0; st.ok = [...S.picks].sort((a, b) => a - b); S.view = ti; beep(true); }
    else { st.tries = (st.tries || 0) + 1; st.wrong = { ...(st.wrong || {}), [st.tries]: [...S.picks].sort((a, b) => a - b).join('+') }; beep(false); }
    S.sel[ti] = st;
    S.picks = [];
    if (ok) S.focus = null;
    S.db.set(`rooms/${room}/sel/${c.key}/${S.sid}/${ti}`, st);
    drawClue();
    lockState();
    if (!ok) { const m = $('#clueMsg'); if (m) { m.classList.add('shake'); } }
    return;
  }
  if (e.target.closest('#giveUp')) {
    const ti = activeTi(); S.view = ti;
    const st = { ...stepOf(ti), done: true, first: false, gaveUp: true };
    S.sel[ti] = st;
    S.db.set(`rooms/${room}/sel/${c.key}/${S.sid}/${ti}`, st);
    S.picks = [];
    drawClue();
    lockState();
  }
});

function lockState() {
  const c = S.cur;
  if (!c || c.phase !== 'answering' || !S.cells) return;
  const can = canAnswer();
  S.cells.forEach((cell, i) => {
    const ok = can && !!stepOf(i).done;
    cell.setEnabled(ok);
    cell.canvas.closest('.cell-box').classList.toggle('waiting', !stepOf(i).done);
  });
  const lm = $('#lockMsg');
  const why = !c.open ? (c.pausedLeft != null ? '老師暫停了作答，請看大螢幕' : c.closed ? '作答時間結束了' : '請先看大螢幕，等老師開放作答') : timeUp() ? '時間到了' : !penAllowed() ? '老師暫停了你的作答，請看老師的說明' : '';
  if (lm) { lm.textContent = why; lm.classList.toggle('hidden', !why); }
  app.classList.toggle('locked', !can);
}

function tick() {
  const el = $('#sTimer'), c = S.cur;
  if (!el || !c) return;
  if (c.phase !== 'answering') { el.textContent = ''; return; }
  if (c.pausedLeft != null && !c.open) { el.textContent = '⏸ ' + fmtSec(c.pausedLeft / 1000); el.className = 's-timer paused'; return; }
  if (!c.open) { el.textContent = ''; return; }
  if (!c.endsAt) { el.textContent = '不限時'; el.className = 's-timer'; return; }
  const left = (c.endsAt - S.db.now()) / 1000;
  el.textContent = fmtSec(left);
  el.className = 's-timer' + (left <= 10 ? ' urgent' : '');
  if (left <= 0) lockState();
}
setInterval(tick, 250);

// ---------- 公布答案 ----------
async function renderReveal() {
  const c = S.cur, r = c.reveal || {};
  const q = fromPublic(c.q, r.chars);
  const n = (r.chars || []).length;
  app.className = 's-app revealed';
  app.innerHTML = `${header()}
    <section class="s-stem">${stemHtml(q, { revealed: true })}</section>
    <section class="s-ani"><div id="ani" class="ani-box"></div><div class="ani-btns"><button id="aniSkip">⏭ 略過筆順</button><button id="aniReplay">🔁 再看一次</button></div></section>
    <section class="s-mine"><div class="muted">你寫的字</div><div class="mine-cells">${Array.from({ length: n }, (_, i) => `<div class="mine-cell"><canvas data-i="${i}"></canvas><span class="mk" data-mk="${i}"></span></div>`).join('')}</div></section>`;
  fitStem($('.s-stem .stem'));
  S.ani = strokeAnimation($('#ani'), revealGlyphs(r));
  S.aniSeen = Math.max(c.ani?.skip || 0, c.ani?.replay || 0);
  $('#aniSkip').onclick = () => S.ani && S.ani.skip();
  $('#aniReplay').onclick = () => S.ani && S.ani.replay();
  const ink = (await S.db.get(`rooms/${room}/ink/${c.key}/${S.sid}`)) || {};
  for (const cv of app.querySelectorAll('.mine-cell canvas')) {
    const i = Number(cv.dataset.i);
    paintInkThumb(cv, { n: 1, c: [ink.c ? ink.c[i] : null] }, { grid: true });
  }
  S.unsubs.push(S.db.on(`rooms/${room}/marks/${c.key}/${S.sid}`, v => {
    for (const el of app.querySelectorAll('[data-mk]')) {
      const m = v ? v[el.dataset.mk] : undefined;
      el.textContent = m === 1 ? '✓' : m === 0 ? '✗' : '';
      el.className = 'mk ' + (m === 1 ? 'ok' : m === 0 ? 'bad' : '');
    }
  }));
}
function followAni() {
  const a = S.cur?.ani;
  if (!a || !S.ani) return;
  if ((a.skip || 0) > S.aniSeen && (a.skip || 0) >= (a.replay || 0)) { S.aniSeen = a.skip; S.ani.skip(); }
  else if ((a.replay || 0) > S.aniSeen) { S.aniSeen = a.replay; S.ani.replay(); }
}

// ---------- 老師投影某位同學的作答（不顯示代號） ----------
async function showOverlay() {
  const sh = S.cur?.show;
  const sig = sh ? `${sh.key}|${sh.sid}` : '';
  if (sig === S.showSig) return;
  S.showSig = sig;
  $('.show-ov')?.remove();
  if (S.showUnsub) { S.showUnsub(); S.showUnsub = null; }
  if (!sh) return;
  const ov = document.createElement('div');
  ov.className = 'show-ov';
  ov.innerHTML = `<div class="show-title">📺 老師正在說明一位同學的作答</div><div class="show-cells"></div>`;
  document.body.append(ov);
  S.showUnsub = S.db.on(`rooms/${room}/ink/${sh.key}/${sh.sid}`, v => {
    const n = (v && v.n) || 1, box = ov.querySelector('.show-cells');
    if (box.children.length !== n) box.innerHTML = Array.from({ length: n }, () => '<canvas></canvas>').join('');
    [...box.children].forEach((cv, i) => paintInkThumb(cv, { n: 1, c: [v && v.c ? v.c[i] : null] }, { grid: true }));
  });
}

async function renderFinal() {
  const s = await getT(`rooms/${room}/scores/${S.sid}`, 4000);
  app.className = 's-app';
  app.innerHTML = `${header()}<main class="s-final">${s ? `<div class="muted">這次的成績</div>
    <div class="final-row"><div><div class="final-score">${s.sel}</div><div class="muted">選線索</div></div><div><div class="final-score">${s.write}</div><div class="muted">寫字</div></div></div>
    <div class="final-detail">一共 ${s.n} 個字</div>` : '<div>老師正在計算成績…</div>'}</main>`;
}

async function init() {
  if (!room) { app.className = 's-app center'; app.innerHTML = '<div class="s-msg">請用平板掃描老師大螢幕上的 QR code。</div>'; return; }
  S.db = await openDb();
  const saved = JSON.parse(sessionStorage.getItem(JOIN_KEY) || 'null');
  if (saved && saved.room === room && await S.db.get(`rooms/${room}/meta`)) {
    const existing = await S.db.get(`rooms/${room}/students/${saved.sid}`);
    if (existing && !(await S.db.get(`rooms/${room}/kicked/${saved.sid}`))) return join(saved.sid, saved.hand, existing);
  }
  renderJoin();
}
init();

window.addEventListener('resize', () => { fitStem($('.s-stem .stem')); const b = $('#clue'); if (b) fitCards(b); });
