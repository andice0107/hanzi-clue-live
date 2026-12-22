// 共用小工具
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// 題目文字保留換行
export function textHtml(s) {
  return esc(s).replace(/\n/g, '<br>');
}

export function randomString(n, alphabet = 'abcdefghjkmnpqrstuvwxyz23456789') {
  const buf = new Uint32Array(n);
  crypto.getRandomValues(buf);
  return [...buf].map(x => alphabet[x % alphabet.length]).join('');
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export async function sha256(s) {
  const data = new TextEncoder().encode(s);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function throttle(fn, ms) {
  let last = 0, timer = null, pending = null;
  return (...args) => {
    pending = args;
    const wait = ms - (Date.now() - last);
    if (wait <= 0) {
      last = Date.now();
      fn(...pending);
    } else if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        fn(...pending);
      }, wait);
    }
  };
}

// 學生代號只允許英文與數字
export const ID_PATTERN = /^[A-Za-z0-9]{1,12}$/;
export const stripNonAlnum = s => s.replace(/[^A-Za-z0-9]/g, '').slice(0, 12);

export function showModal(html) {
  const wrap = document.createElement('div');
  wrap.className = 'modal';
  wrap.innerHTML = `<div class="modal-box"><button class="modal-close" aria-label="關閉">✕</button><div class="modal-body">${html}</div></div>`;
  wrap.addEventListener('click', e => {
    if (e.target === wrap || e.target.classList.contains('modal-close')) wrap.remove();
  });
  document.body.append(wrap);
  return wrap;
}

// 點圖片放大
export function enableImageZoom(root) {
  root.addEventListener('click', e => {
    const img = e.target.closest('img.q-img');
    if (img) showModal(`<img class="zoom-img" src="${img.src}" alt="">`);
  });
}

// 題目（題幹）自動縮字：不管語詞、短句、長句，題目只佔「一行語詞」那麼高，
// 句子長就把字縮小，不會擠到下面的線索區和田字格。
export function fitStem(el, retry = 0) {
  if (!el) return;
  el.style.fontSize = '';
  const base = parseFloat(getComputedStyle(el).fontSize);
  el.dataset.base = base;
  el.style.flexWrap = 'nowrap';
  const budget = el.getBoundingClientRect().height * 1.05;
  el.style.flexWrap = '';
  const W = el.parentElement ? el.parentElement.clientWidth : innerWidth;
  let f = base, guard = 0;
  while ((el.getBoundingClientRect().height > budget || el.scrollWidth > W + 1) && f > 14 && guard++ < 80) {
    f *= 0.95;
    el.style.fontSize = f.toFixed(1) + 'px';
  }
  // 楷書字型還沒載完時量到的寬度不準，載完再算一次
  // 注意：iPad Safari 的 fonts.ready 有時已經完成、status 卻還是 loading，直接接著呼叫會變成無限迴圈把整頁卡死。
  // 所以最多重算 3 次，而且用 setTimeout 隔開。
  if (retry < 3 && document.fonts && document.fonts.status !== 'loaded') {
    document.fonts.ready.then(() => setTimeout(() => { if (el.isConnected) fitStem(el, retry + 1); }, 120));
  }
}

// 安全的「大小改變就重排」：
// 1) 等到下一個畫面才重排（不會在同一個畫面裡一直觸發，Safari 就不會報 ResizeObserver loop）
// 2) 重排後記下大小；只有「外面」真的改變大小（差 2px 以上）才再排，不會被自己的重排觸發
// 3) 一秒內排太多次（兩個區塊互相推擠）就先停一下，畫面不會一直閃
export function observeSize(targets, fn) {
  const els = (Array.isArray(targets) ? targets : [targets]).filter(Boolean);
  const size = el => [el.clientWidth, el.clientHeight];
  let last = null, raf = 0, runs = [], pausedUntil = 0;
  const changed = () => !last || els.some((el, i) => Math.abs(size(el)[0] - last[i][0]) > 2 || Math.abs(size(el)[1] - last[i][1]) > 2);
  const run = () => {
    raf = 0;
    if (!els[0].isConnected) { ro.disconnect(); return; }
    if (!changed()) return;
    const now = performance.now();
    if (now < pausedUntil) { raf = 0; setTimeout(() => { if (!raf) raf = requestAnimationFrame(run); }, pausedUntil - now); return; }
    runs = runs.filter(t => now - t < 1000); runs.push(now);
    if (runs.length > 6) { pausedUntil = now + 1000; runs = []; }
    fn();
    last = els.map(size);
  };
  const ro = new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(run); });
  els.forEach(el => ro.observe(el));
  return { done() { last = els.map(size); }, stop() { ro.disconnect(); } };
}
