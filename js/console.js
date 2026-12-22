// 大屏和老師手持裝置共用：功能列、學生作答牆、紅筆協作、批改
import { $, esc } from './util.js';
import { buildCells, paintInkThumb, cellData } from './ink.js';
import { numMark } from './bank.js';

export function qrSvg(text) {
  if (!window.qrcode) return '<div class="muted">QR code 載入失敗，請用下方網址。</div>';
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

export function throttleTail(fn, ms) {
  let timer = null, last;
  return arg => { last = arg; if (timer) return; timer = setTimeout(() => { timer = null; fn(last); }, ms); };
}

export const fmtSec = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// 每個按鍵位置固定，用不到的反灰（不會跳來跳去）
export function toolbarHtml(c, { board = false, local = {} } = {}) {
  const has = !!(c && c.q);
  const ans = has && c.phase === 'answering';
  const rev = has && c.phase === 'revealed';
  const open = ans && c.open;
  const paused = ans && !c.open && c.pausedLeft != null;
  const B = (a, label, { on = false, dis = false, cls = '', title = '' } = {}) => `<button data-a="${a}" class="${cls} ${on ? 'on' : ''}" ${dis ? 'disabled' : ''} title="${esc(title || label)}">${label}</button>`;
  return `<div class="toolbar">
    <div class="tb-group">
      ${B('prev', '◀ 上一題', { dis: !c || !(c.idx > 0) })}
      ${B('next', c && c.idx + 1 >= c.total ? '🏁 看成績' : '下一題 ▶', { dis: !has, cls: 'primary' })}
      ${B('defer', '↪ 跳過', { dis: !ans || c.idx + 1 >= c.total, title: '這題先放到最後面，學生寫到一半的會保留，輪到時接著寫' })}
    </div>
    <div class="tb-group">
      ${B('open', open ? '⏸ 暫停作答' : paused ? '▶ 繼續作答' : '▶ 開放作答', { dis: !ans, cls: open ? 'warn' : 'primary' })}
      ${B('add', '＋30 秒', { dis: !ans || !(c.endsAt || c.pausedLeft) })}
      ${B('close', '⏹ 結束作答', { dis: !ans || (!c.open && c.closed) })}
      ${B('reveal', '💡 公布答案', { dis: !ans, cls: 'reveal' })}
      ${B('skip', '⏭ 略過筆順', { dis: !rev })}
      ${B('replay', '🔁 重播筆順', { dis: !rev })}
      ${B('review', c && c.review ? '📋 收起檢討' : '📋 檢討', { dis: !(rev || (ans && c.closed)), on: !!(c && c.review), title: '結束作答以後，把這一題的完整題目和線索（部件、部首、選項）再秀出來，正確的會標綠色' })}
      ${B('allOk', '✔ 全對', { dis: !(rev || (ans && c.closed)), title: '一鍵批改：全班這一題每個字都打 ✔' })}
      ${B('allBad', '✖ 全錯', { dis: !(rev || (ans && c.closed)), title: '一鍵批改：全班這一題每個字都打 ✖' })}
    </div>
    <div class="tb-group">
      ${B('zy', `注音：${c && c.zy !== false ? '開' : '關'}`, { on: c && c.zy !== false, dis: !has })}
      ${B('mean', `部首意義：${c && c.mean ? '開' : '關'}`, { on: c && c.mean, dis: !has || !['radical', 'pool'].includes(c.clue?.kind) || !(c.clue?.meaning || []).some(Boolean) })}
      ${B('speak', local.tts === 'playing' ? '⏸ 暫停唸' : local.tts === 'paused' ? '▶ 接著唸' : '🔊 讀題', { dis: !has })}
      ${B('mask', local.masked ? '👀 全開作答' : '🙈 全遮作答', { dis: !has })}
      ${B('pen', `全班畫筆：${c && c.penAll === false ? '關' : '開'}`, { dis: !has, cls: c && c.penAll === false ? 'warn' : '' })}
      ${B('sync', '🔄 同步', { dis: !c, title: '學生畫面沒跟上時按這裡：全班學生平板重新整理，顯示目前這一題' })}
      ${!board && c && c.show ? B('unshow', '📺 停止投影', { cls: 'warn' }) : ''}
    </div>
    ${board ? '' : `<div class="tb-group">${B('scores', '📊 即時成績')} ${B('roster', '👥 名單')}</div>
    <div class="tb-group tb-more ${local.moreOpen ? 'open' : ''}">${moreHtml(c, local, false)}</div>`}
  </div>`;
}

// 「☰ 更多功能」裡的按鍵（大屏放在最上面那一列，手持放在功能列最後）
export function moreHtml(c, local = {}, board = false) {
  const B = (a, label, { dis = false, cls = '' } = {}) => `<button data-a="${a}" class="${cls}" ${dis ? 'disabled' : ''}>${label}</button>`;
  if (!local.moreOpen) return B('more', '☰ 更多功能 ▾');
  return `${B('sound', local.sound !== false ? '🔔 學生音效：開' : '🔕 學生音效：關')}
    ${board ? B('teacherqr', '🔑 老師手持') : ''}
    ${B('theme', `🎨 主題：${esc(local.themeName || '')}`)}
    ${B('sheet', '📄 答案單', { dis: board && !local.sheetOk })}
    ${B('save', '💾 存檔')}
    <a class="btn" href="docs/使用說明.html" target="_blank">📖 使用說明</a>
    ${board ? '' : B('finish', '提早結束', { cls: 'danger', dis: !c || c.phase === 'finished' })}
    ${B('more', '▴ 收起')}`;
}

// 功能列最多 N 列：放不下就把按鍵一起縮小一點
export function fitRows(el, max = 2) {
  if (!el) return;
  const btns = [...el.querySelectorAll('button')];
  const rows = () => new Set(btns.map(b => Math.round(b.getBoundingClientRect().top))).size;
  let s = 1;
  el.style.setProperty('--tb-scale', s);
  while (rows() > max && s > 0.6) { s -= 0.05; el.style.setProperty('--tb-scale', s.toFixed(2)); }
}

// 學生作答狀況（選線索）
export function selChips(sel, n) {
  let h = '';
  for (let i = 0; i < n; i++) {
    const s = sel && (sel[i] || sel[String(i)]);
    let cls = 'wait', txt = '…';
    if (s && s.done) { cls = s.first ? 'ok' : s.gaveUp ? 'bad' : 'late'; txt = s.first ? '✓' : s.gaveUp ? '✗' : `✓${s.tries}`; }
    else if (s && s.tries) { cls = 'try'; txt = `試${s.tries}`; }
    h += `<span class="chip ${cls}" title="選線索">${n > 1 ? numMark(i) : ''}${txt}</span>`;
  }
  return h;
}

// 可以收折的東西：滑鼠離開一秒後自動收起（也保留手動收起鍵）
export function autoFold(el, close, ms = 1000) {
  if (!el || el.dataset.fold) return;
  el.dataset.fold = '1';
  let t = null;
  const arm = () => { clearTimeout(t); t = setTimeout(() => { if (!el.matches(':hover')) close(); }, ms); };
  el.addEventListener('pointerenter', () => clearTimeout(t));
  el.addEventListener('pointerleave', arm);
  arm();
}

// 作答牆
// opts: { students, cur, sel, ink, marks, pre, pen, masked:Set|bool, showAns:bool }
export function gridHtml(o) {
  const ids = Object.keys(o.students || {}).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!ids.length) return '<div class="empty muted">還沒有學生加入。請學生掃描 QR code。</div>';
  const n = o.cur?.clue?.steps?.length || 1;
  return ids.map(sid => {
    const st = o.students[sid] || {};
    const masked = o.masked === true || (o.masked instanceof Set && o.masked.has(sid));
    const mk = (o.marks || {})[sid] || {};
    const pre = (o.pre || {})[sid] || {};
    const conf = (o.confirm || {})[sid];
    // 學生畫面還停在別題（網路不穩）：提醒老師按「🔄 同步」
    const live = o.cur && ['answering', 'revealed'].includes(o.cur.phase);
    const lag = o.lagCheck && live && st.online !== false && st.on && st.on !== `${o.cur.phase}|${o.cur.key}`;
    const penOff = o.pen && ((o.pen.by || {})[sid] === false || ((o.pen.by || {})[sid] === undefined && o.pen.all === false));
    const marks = Array.from({ length: n }, (_, i) => {
      const v = mk[i] ?? mk[String(i)];
      const p = pre[i] ?? pre[String(i)];
      return `<span class="mk-cell">${n > 1 ? numMark(i) : ''}${p ? `<span class="pre ${p.pass ? 'ok' : 'bad'}" title="電腦初判（只是參考）">🤖${p.pass ? '○' : '×'}</span>` : ''}
        <button data-mark="1" data-sid="${esc(sid)}" data-i="${i}" class="${v === 1 ? 'on' : ''}">✓</button><button data-mark="0" data-sid="${esc(sid)}" data-i="${i}" class="${v === 0 ? 'on' : ''}">✗</button></span>`;
    }).join('');
    return `<div class="tile ${st.online === false ? 'offline' : ''} ${masked ? 'masked' : ''} ${penOff ? 'pen-off' : ''}" data-sid="${esc(sid)}">
      <div class="tile-head"><b class="sid">${esc(sid)}</b><span class="chips">${selChips((o.sel || {})[sid], n)}${conf ? '<span class="chip ok conf">✅ 確認</span>' : ''}${lag ? '<span class="chip lag">⏳ 沒跟上</span>' : ''}</span>
        <span class="tile-btns"><button data-unmask="${esc(sid)}" title="打開／遮住這位">${masked ? '👀' : '🙈'}</button></span></div>
      <div class="tile-body" data-open="${esc(sid)}"><canvas class="thumb" data-sid="${esc(sid)}"></canvas><div class="mask">🙈</div></div>
      <div class="tile-mark">${marks}</div>
    </div>`;
  }).join('');
}

export function paintThumbs(root, ink, n) {
  for (const cv of root.querySelectorAll('canvas.thumb')) {
    const v = (ink || {})[cv.dataset.sid];
    const c = v && v.c ? (Array.isArray(v.c) ? v.c : Object.values(v.c)) : [];
    paintInkThumb(cv, { n, c }, { grid: true });
  }
}

// 紅筆協作：打開某位學生的田字格
// ctx: { db, room, key, sid, n, title, penOn(sid), setPen(sid,on), onShow(sid), onKick(sid), marks, setMark(sid,i,v), pre }
export function openCollab(ctx) {
  closeCollab();
  const P = `rooms/${ctx.room}/ink/${ctx.key}/${ctx.sid}`;
  const ov = document.createElement('div');
  ov.className = 'collab';
  ov.innerHTML = `<header class="collab-head">
      <b class="collab-who">檢討 ${esc(ctx.sid)}</b><span class="muted">${esc(ctx.title || '')}</span>
      <span class="spacer"></span>
      <button data-show class="primary">📺 投影給全班（不顯示代號）</button>
      <button data-cpen></button>
      <button data-wipe="s" class="danger">清除學生全部筆劃</button>
      <button data-wipe="t">清除老師全部筆劃</button>
      <button data-kick class="danger">移出教室</button>
      <button data-close class="primary">結束檢討</button>
    </header>
    <div class="collab-cells"></div>
    <div class="collab-marks"></div>
    <p class="collab-note muted">紅色是老師的筆劃，學生擦不掉。每格下面的工具只會動到老師自己的筆劃；「清學生」會清掉那一格學生寫的字。</p>`;
  document.body.append(ov);
  const pushers = {};
  const push = (i, strokes) => {
    const f = pushers[i] || (pushers[i] = throttleTail(st => ctx.db.set(`${P}/c/${i}/t`, st.length ? st : null), 200));
    f(strokes);
  };
  const cells = buildCells($('.collab-cells', ov), ctx.n, {
    own: 't', teacher: true, grid: true,
    onChange: (i, kind) => {
      if (kind === 'wipeS') { ctx.db.set(`${P}/c/${i}/clearS`, ctx.db.now()); return; }
      push(i, cells[i].t);
    },
  });
  let first = true;
  const unsub = ctx.db.on(P, v => {
    cells.forEach((c, i) => {
      const cd = cellData(v && v.c ? v.c[i] : null);
      if (first) { c.t = cd.t; c.redraw(); }
      c.setOther(cd.s);
    });
    first = false;
  });
  const marksBox = $('.collab-marks', ov);
  const drawMarks = () => {
    const mk = ctx.marks() || {}, pre = ctx.pre() || {};
    marksBox.innerHTML = Array.from({ length: ctx.n }, (_, i) => {
      const v = mk[i] ?? mk[String(i)], p = pre[i] ?? pre[String(i)];
      return `<span class="mk-cell big">${ctx.n > 1 ? numMark(i) : ''}${p ? `<span class="pre ${p.pass ? 'ok' : 'bad'}">🤖 電腦初判：${p.pass ? '字形通過' : p.errors ? `筆畫可能有 ${p.errors} 處不對` : '字形不夠像'}</span>` : ''}
        <button data-cm="1" data-i="${i}" class="${v === 1 ? 'on' : ''}">✓ 寫對</button><button data-cm="0" data-i="${i}" class="${v === 0 ? 'on' : ''}">✗ 寫錯</button></span>`;
    }).join('');
  };
  drawMarks();
  const penBtn = $('[data-cpen]', ov);
  const showPen = () => { const on = ctx.penOn(ctx.sid); penBtn.textContent = on ? '學生畫筆：開（點一下關閉）' : '學生畫筆：關（點一下開啟）'; penBtn.className = on ? '' : 'warn'; };
  showPen();
  ov.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('[data-close]')) { closeCollab(); return; }
    if (t.closest('[data-cpen]')) { ctx.setPen(ctx.sid, !ctx.penOn(ctx.sid)); setTimeout(showPen, 50); return; }
    if (t.closest('[data-show]')) { ctx.onShow(ctx.sid); return; }
    if (t.closest('[data-kick]')) { if (confirm(`確定要把 ${ctx.sid} 移出教室嗎？`)) { ctx.onKick(ctx.sid); closeCollab(); } return; }
    const m = t.closest('[data-cm]');
    if (m) { ctx.setMark(ctx.sid, Number(m.dataset.i), Number(m.dataset.cm)); setTimeout(drawMarks, 60); return; }
    const w = t.closest('[data-wipe]');
    if (w) for (let i = 0; i < ctx.n; i++) { if (w.dataset.wipe === 's') ctx.db.set(`${P}/c/${i}/clearS`, ctx.db.now()); else cells[i].clear(); }
  });
  current = { sid: ctx.sid, refresh: drawMarks, close: () => { unsub(); ov.remove(); } };
}
let current = null;
export function closeCollab() { if (current) { current.close(); current = null; } }
export const collabRefresh = () => current && current.refresh();

// 選錯分析：哪些部件／字最常被選錯。wrong 記的是選錯那一次點的卡片編號（例如 "3+5"）
// labelOf(ti, idx) 回傳那張卡的名稱；是正確卡就回傳 null
export function wrongStats(selByStudent, labelOf) {
  const cnt = {};
  for (const sel of Object.values(selByStudent || {})) {
    for (const [ti, s] of Object.entries(sel || {})) {
      for (const w of Object.values((s && s.wrong) || {})) {
        for (const x of String(w).split('+')) {
          const l = x === '' ? null : labelOf(Number(ti), Number(x));
          if (l) cnt[l] = (cnt[l] || 0) + 1;
        }
      }
    }
  }
  return Object.entries(cnt).sort((a, b) => b[1] - a[1]);
}
