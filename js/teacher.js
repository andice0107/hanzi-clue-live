// 老師手持裝置：遙控器＋看答案（答案、選項來源只出現在這裡）
import { openDb } from './db.js';
import { $, esc, showModal } from './util.js';
import { applyTheme, THEMES } from './theme.js';
import { CLUES, stemHtml, fromPublic, numMark } from './bank.js';
import { cardSvg } from './strokes.js';
import { autoFold, toolbarHtml, gridHtml, paintThumbs, openCollab, collabRefresh, fmtSec } from './console.js';

const app = $('#app');
const troom = new URLSearchParams(location.search).get('t');
const S = { db: null, room: null, code: null, cur: null, students: {}, sel: {}, ink: {}, marks: {}, pre: {}, pen: {}, sec: {}, plan: [], subs: [], key: null, meta: {} };

const cmd = (a, v = null) => S.db.set(`rooms/${troom}/cmd`, { a, v, at: S.db.now() });

function render() {
  app.className = 't-app';
  const c = S.cur;
  app.innerHTML = `<header class="b-top"><b class="title">🔑 老師手持</b><span class="prog">${c?.no ? `第 ${c.no} / ${c.total} 題${c.back ? "（跳過的）" : ""}` : ''}</span>
    <span id="tTimer" class="b-timer"></span><span class="spacer"></span><span class="muted">學生 ${Object.keys(S.students).length} 人・認證碼 ${esc(S.code || '')}</span></header>
    <div id="tools">${toolbarHtml(c, { board: false, local: { moreOpen: S.moreOpen, sound: S.meta.sound, themeName: THEMES[S.meta.theme] || '' } })}</div>
    <section id="next" class="t-next"></section>
    <section id="answer" class="t-answer"></section>
    <section class="wall-wrap"><div id="wall" class="grid"></div></section>`;
  renderAnswer(); renderWall();
  if (S.moreOpen) autoFold($('.tb-more'), () => { S.moreOpen = false; render(); });
}
// 下一題預覽＋重選（只在老師手持上看得到）
function renderNext() {
  const el = $('#next'); if (!el) return;
  const c = S.cur;
  if (!c || c.phase === 'finished' || !S.plan.length) { el.innerHTML = ''; el.hidden = true; return; }
  el.hidden = false;
  const nx = (c.idx != null ? c.idx : -1) + 1;
  const p = S.plan[nx];
  if (!p) { el.innerHTML = '<b>這是最後一題了。</b>'; return; }
  const others = S.plan.slice(nx + 1).some(q => !q.given);
  const text = esc(String(p.text || '')).replace(/［(.+?)］/g, '<b>$1</b>');
  el.innerHTML = `<b>下一題（第 ${nx + 1} 題）</b><span class="badge type-badge">${esc(CLUES[p.clue]?.label || '')}</span>
    <span class="kai nx-text">${text}</span><span class="muted">答案：<b class="kai">${esc((p.targets || []).join('、'))}</b></span>
    <button data-a="reroll" class="primary" ${p.given || !others ? 'disabled' : ''}>🔀 重選下一題</button>
    ${p.given ? '<span class="muted">這題已經出過了</span>' : !others ? '<span class="muted">沒有其他還沒出的題目了</span>' : ''}`;
}
function renderAnswer() {
  renderNext();
  const el = $('#answer'); if (!el) return;
  const c = S.cur;
  if (!c || !c.q) { el.innerHTML = `<div class="muted">等大屏開始出題。${c && c.phase === 'waiting' ? '<button class="primary" data-a="start">開始第一題 ▶</button>' : ''}</div>`; return; }
  const sec = S.sec[c.key] || {};
  const plan = S.plan.find(p => p.key === c.key) || {};
  const chars = plan.targets || [];
  const cl = c.clue;
  let detail = '';
  if (cl.kind === 'pool') detail = (sec.answers || []).map((ids, ti) => `<div class="ans-row">${chars.length > 1 ? numMark(ti) : ''}<span class="kai">${esc(chars[ti] || '')}</span> ＝ ${ids.map(i => `<span class="card mini">${cardSvg(cl.cards[i])}</span>`).join('＋')}</div>`).join('') +
    `<div class="muted">干擾卡：${cl.cards.map((cd, i) => ((sec.answers || []).flat().includes(i) ? '' : esc(cd.label))).filter(Boolean).join('、')}</div>`;
  else if (cl.kind === 'pick') detail = cl.opts.map((o, ti) => `<div class="ans-row">${chars.length > 1 ? numMark(ti) : ''}${o.map((ch, i) => `<span class="src-opt ${(sec.answers[ti] || []).includes(i) ? 'right' : ''}"><span class="kai">${esc(ch)}</span><small>${esc((sec.sources?.[ti] || [])[i] || '')}</small></span>`).join('')}</div>`).join('');
  else detail = (sec.radical || []).map((r, ti) => `<div class="ans-row">${chars.length > 1 ? numMark(ti) : ''}<span class="kai">${esc(chars[ti] || '')}</span> 的部首：<b class="kai">${esc(r)}</b>　<span class="muted">（意義：${esc(cl.meaning?.[ti] || '')}）</span></div>`).join('');
  el.innerHTML = `<div class="t-stem">${stemHtml(fromPublic(c.q, chars), { revealed: true })}</div>
    <div class="t-ans"><span class="badge type-badge">${CLUES[cl.kind].label}</span> 答案：<b class="kai ans-big">${esc(chars.join('、'))}</b></div>${detail}`;
}
function renderWall() {
  const el = $('#wall'); if (!el) return;
  if (!S.cur || !S.cur.q) { el.innerHTML = ''; return; }
  el.innerHTML = gridHtml({ students: S.students, cur: S.cur, sel: S.sel, marks: S.marks, pre: S.pre, pen: S.pen, confirm: S.confirm, masked: false, lagCheck: Date.now() - (S.curAt || 0) > 4000 });
  paintThumbs(el, S.ink, S.cur.clue.steps.length);
}
function watch(key) {
  if (key === S.key) return;
  S.key = key;
  S.subs.forEach(f => f && f()); S.subs = [];
  const R = `rooms/${S.room}`;
  S.subs.push(S.db.on(`${R}/sel/${key}`, v => { S.sel = v || {}; renderWall(); }));
  S.subs.push(S.db.on(`${R}/ink/${key}`, v => { S.ink = v || {}; paintThumbs($('#wall'), S.ink, S.cur?.clue?.steps?.length || 1); }));
  S.subs.push(S.db.on(`${R}/confirm/${key}`, v => { S.confirm = v || {}; renderWall(); }));
  S.subs.push(S.db.on(`${R}/marks/${key}`, v => { S.marks = v || {}; renderWall(); collabRefresh(); }));
  S.subs.push(S.db.on(`rooms/${troom}/pre/${key}`, v => { S.pre = v || {}; renderWall(); collabRefresh(); }));
}
const penOn = sid => { const by = S.pen.by || {}; return by[sid] ?? S.pen.all ?? true; };
function setMark(sid, i, v) {
  const cur = (S.marks[sid] || {})[i];
  S.db.set(`rooms/${S.room}/marks/${S.cur.key}/${sid}/${i}`, cur === v ? null : v);
}

app.addEventListener('click', e => {
  const t = e.target;
  const a = t.closest('[data-a]');
  if (a) {
    const act = a.dataset.a;
    if (act === 'sheet') return showSheet();
    if (act === 'scores') return showScoresLite();
    if (act === 'roster') return showRosterLite();
    if (act === 'more') { S.moreOpen = !S.moreOpen; render(); return; }
    if (act === 'finish' && !confirm('確定要提早結束嗎？')) return;
    if ((act === 'allOk' || act === 'allBad') && !confirm(`確定要把全班這一題都打 ${act === 'allOk' ? '✔' : '✖'} 嗎？（之後還是可以一個一個改）`)) return;
    return cmd(act);
  }
  const mk = t.closest('[data-mark]');
  if (mk) return setMark(mk.dataset.sid, Number(mk.dataset.i), Number(mk.dataset.mark));
  const op = t.closest('[data-open]');
  if (op && S.cur?.key) openCollab({
    db: S.db, room: S.room, key: S.cur.key, sid: op.dataset.open, n: S.cur.clue.steps.length, title: `第 ${S.cur.no} 題`,
    penOn, setPen: (s, on) => cmd('penOne', { sid: s, on }), onShow: s => cmd('show', s), onKick: s => cmd('kick', s),
    marks: () => S.marks[op.dataset.open], pre: () => S.pre[op.dataset.open], setMark,
  });
});

function showSheet() {
  showModal(`<h2>答案單</h2><table class="sheet"><tr><th>#</th><th>線索</th><th>題幹</th><th>答案</th></tr>
    ${S.plan.map(p => `<tr class="${p.key === S.cur?.key ? 'now' : ''}"><td>${p.no}</td><td>${CLUES[p.clue].label}</td><td>${esc(String(p.text).replace(/[［］]/g, ''))}</td><td class="kai big">${esc(p.targets.join('、'))}</td></tr>`).join('')}</table>`);
}
async function showScoresLite() {
  const R = `rooms/${S.room}`;
  const sel = (await S.db.get(`${R}/sel`)) || {}, marks = (await S.db.get(`${R}/marks`)) || {};
  const ids = Object.keys(S.students).sort();
  const upto = S.plan.slice(0, (S.cur?.idx ?? 0) + 1);
  showModal(`<h2>即時成績</h2><table class="sheet"><tr><th>代號</th><th>第一次就選對</th><th>寫對</th></tr>${ids.map(sid => {
    let n = 0, a = 0, b = 0;
    for (const p of upto) p.targets.forEach((_, i) => { n++; if (((sel[p.key] || {})[sid] || {})[i]?.first) a++; if (((marks[p.key] || {})[sid] || {})[i] === 1) b++; });
    return `<tr><td>${esc(sid)}</td><td>${a}/${n}</td><td>${b}/${n}</td></tr>`;
  }).join('')}</table>`);
}
function showRosterLite() {
  const ids = Object.keys(S.students).sort();
  const m = showModal(`<h2>學生名單</h2><table class="sheet">${ids.map(sid => `<tr><td><b>${esc(sid)}</b></td><td>${S.students[sid].online === false ? '離線' : '在線'}</td><td><button data-rp="${esc(sid)}">${penOn(sid) ? '畫筆：開' : '畫筆：關'}</button></td><td><button class="danger" data-rk="${esc(sid)}">移出</button></td></tr>`).join('')}</table>
    <p><button data-sound>${S.meta.sound !== false ? '🔕 關閉學生音效' : '🔔 開啟學生音效'}</button></p>`);
  m.addEventListener('click', e => {
    const p = e.target.closest('[data-rp]'), k = e.target.closest('[data-rk]');
    if (p) { cmd('penOne', { sid: p.dataset.rp, on: !penOn(p.dataset.rp) }); m.remove(); }
    if (k && confirm(`確定要把 ${k.dataset.rk} 移出教室嗎？`)) { cmd('kick', k.dataset.rk); m.remove(); }
    if (e.target.closest('[data-sound]')) { cmd('sound'); m.remove(); }
  });
}

setInterval(() => {
  const el = $('#tTimer'), c = S.cur;
  if (!el || !c) return;
  if (c.phase !== 'answering') { el.textContent = ''; return; }
  if (!c.open) { el.textContent = c.pausedLeft != null ? `⏸ ${fmtSec(c.pausedLeft / 1000)}` : c.closed ? '作答結束' : '等待開放'; return; }
  el.textContent = c.endsAt ? fmtSec((c.endsAt - S.db.now()) / 1000) : '不限時';
}, 250);

async function init() {
  applyTheme('dark');
  if (!troom) { app.innerHTML = '<div class="s-msg">請掃描大屏「🔑 老師手持」的 QR code。</div>'; return; }
  S.db = await openDb();
  const link = await S.db.get(`rooms/${troom}/link`);
  if (!link) { app.innerHTML = '<div class="s-msg">找不到這堂課，請在大屏重新按「🔑 老師手持」再掃一次。</div>'; return; }
  S.room = link.room; S.code = link.code;
  const R = `rooms/${S.room}`;
  S.db.on(`rooms/${troom}/sec`, v => { S.sec = v || {}; renderAnswer(); });
  S.db.on(`rooms/${troom}/plan`, v => { S.plan = v ? (Array.isArray(v) ? v : Object.values(v)) : []; renderAnswer(); });
  S.db.on(`${R}/meta`, v => { S.meta = v || {}; applyTheme(S.meta.theme || 'dark'); render(); });
  S.db.on(`${R}/students`, v => { S.students = v || {}; renderWall(); });
  S.db.on(`${R}/pen`, v => { S.pen = v || {}; renderWall(); });
  S.db.on(`${R}/cur`, v => { if (!S.cur || !v || S.cur.key !== v.key || S.cur.phase !== v.phase) { S.curAt = Date.now(); clearTimeout(S.lagT); S.lagT = setTimeout(renderWall, 4500); } S.cur = v; if (v?.key) watch(v.key); render(); });
}
init();
