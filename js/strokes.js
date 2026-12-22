// 教育部標準筆劃（g0v/zh-stroke-data）：畫部件卡、整字、筆順動畫
//
// 部件卡不用字型，而是從這個字本身的筆劃取出那幾筆畫出來（技能「漢字部件筆畫繪圖」的做法）。
// 哪幾筆屬於哪個部件，記在共用的「部件筆劃對照表」hanzi-component-detective/hanzi_parts_strokes.json。

import { shuffle } from './util.js';
import { radicalOf } from './radicals.js';

const MAP_URL = 'https://raw.githubusercontent.com/andice0107/hanzi-component-detective/main/hanzi_parts_strokes.json';
const STROKE_URL = hex => `https://raw.githubusercontent.com/g0v/zh-stroke-data/master/json/${hex}.json`;
export const HAN = /^[㐀-鿿豈-﫿]$/;

// 用位置命名的部件，形狀其實等於某個有名字的部件；挑干擾時要避開「看起來一樣」的卡片
const LOOKS_LIKE = { '遙:右上': '夕', '氧:下': '羊', '朗:左': '良', '響:中': '良', '響:左': '乡', '盡:上': '聿', '拋:右上': '九', '姿:冫': '二' };

// 康熙部首 → 在字裡的寫法（部件表裡的名稱）
const RADICAL_FORMS = {
  水: ['氵', '水'], 心: ['忄', '心', '⺗'], 手: ['扌', '手'], 人: ['亻', '人'], 艸: ['艹'], 阜: ['阝'], 邑: ['阝'],
  辵: ['辶'], 糸: ['糹', '糸'], 足: ['足旁', '足'], 刀: ['刂', '刀'], 火: ['灬', '火'], 肉: ['月'], 玉: ['王', '玉'],
  犬: ['犭', '犬'], 衣: ['衤', '衣'], 示: ['礻', '示'], 竹: ['竹', '⺮'], 言: ['言', '訁'], 金: ['金', '釒'], 食: ['食', '飠'],
  網: ['罒'], 网: ['罒', '⺲'], 爪: ['爫', '爪'], 老: ['耂'], 攴: ['攵'], 牛: ['牛形', '牛'], 冫: ['冫'],
};

let mapPromise = null;
const strokeCache = new Map();

export function loadPartsMap() {
  if (!mapPromise) {
    mapPromise = fetch(MAP_URL + '?t=' + Date.now(), { cache: 'no-store' })
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch(err => { mapPromise = null; throw err; });
  }
  return mapPromise;
}

// 題庫檔自帶的部件資料蓋過共用對照表（只影響這次上課，不會改到共用表）
export function mergeParts(base, parts) {
  if (!base) return base;
  if (!parts || !Object.keys(parts).length) return base;
  return { ...base, '字': { ...(base['字'] || {}), ...parts } };
}

// 檢查題庫自帶部件的筆劃有沒有超過這個字的總筆劃數
export async function checkParts(parts) {
  const bad = [];
  for (const [ch, list] of Object.entries(parts || {})) {
    const s = await loadStrokes(ch);
    if (!s) { bad.push(`${ch}（找不到筆劃資料）`); continue; }
    const max = Math.max(...list.flatMap(([, sp]) => strokeIdx(sp))) + 1;
    if (max > s.length) bad.push(`${ch}（寫到第 ${max} 筆，但這個字只有 ${s.length} 筆）`);
  }
  return bad;
}

export function loadStrokes(ch) {
  if (!strokeCache.has(ch)) {
    const hex = ch.codePointAt(0).toString(16);
    strokeCache.set(ch, fetch(STROKE_URL(hex)).then(r => (r.ok ? r.json() : null)).catch(() => null));
  }
  return strokeCache.get(ch);
}

// "1-4" 或 "1,7" → 從 0 起算的筆劃索引
export function strokeIdx(spec) {
  const out = [];
  for (const r of String(spec).split(',')) {
    const [a, b] = r.split('-').map(Number);
    for (let i = a; i <= (b || a); i++) out.push(i - 1);
  }
  return out;
}

const n = v => Math.round(v);
export function strokePath(st) {
  let d = '';
  for (const c of st.outline) {
    if (c.type === 'M') d += `M${n(c.x)} ${n(c.y)}`;
    else if (c.type === 'L') d += `L${n(c.x)} ${n(c.y)}`;
    else if (c.type === 'Q') d += `Q${n(c.begin.x)} ${n(c.begin.y)} ${n(c.end.x)} ${n(c.end.y)}`;
    else if (c.type === 'C') d += `C${n(c.begin.x)} ${n(c.begin.y)} ${n(c.mid.x)} ${n(c.mid.y)} ${n(c.end.x)} ${n(c.end.y)}`;
  }
  return d + 'Z';
}

// 一張部件卡：只含那幾筆，放大置中到同樣大小
export function partCard(strokes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const st of strokes) for (const c of st.outline) for (const p of [c, c.begin, c.mid, c.end]) {
    if (!p || p.x === undefined) continue;
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  const w = x1 - x0, h = y1 - y0, side = Math.max(w, h) * 1.25;
  const vb = [x0 - (side - w) / 2, y0 - (side - h) / 2, side, side].map(Math.round).join(' ');
  return { vb, d: strokes.map(strokePath).join('') };
}

export const cardSvg = c => `<svg viewBox="${c.vb}" aria-hidden="true"><path d="${c.d}"/></svg>`;

// 整個字（筆順動畫、遮字用）：每一筆的輪廓和中心線
export async function charData(ch) {
  const s = await loadStrokes(ch);
  if (!s) return null;
  return s.map(st => ({ d: strokePath(st), t: (st.track || []).map(p => `${n(p.x)},${n(p.y)}`).join(' ') }));
}

// 部件表裡這個字的拆法：[[名稱, 筆劃], ...]；拆不開（只有一塊）或沒有就回 null
export function partsOf(map, ch) {
  const p = (map['字'] || {})[ch];
  return p && p.length >= 2 ? p : null;
}

export async function makeCard(ch, spec) {
  const s = await loadStrokes(ch);
  if (!s) return null;
  const picked = strokeIdx(spec).map(i => s[i]).filter(Boolean);
  return picked.length ? partCard(picked) : null;
}

// 干擾部件：優先「相似部件」同一組的，其次其他部件；不可和答案字的部件同名或同形
export function pickPartDistractors(map, targets, want, { avoidExtra = [] } = {}) {
  const own = [];
  for (const ch of targets) for (const [l] of partsOf(map, ch) || []) own.push(l, LOOKS_LIKE[`${ch}:${l}`]);
  const avoid = new Set([...own, ...avoidExtra].filter(Boolean));
  const similar = new Set();
  for (const g of map['相似部件'] || []) if (g.some(x => avoid.has(x))) g.forEach(x => similar.add(x));
  const pool = [];
  for (const [c, parts] of Object.entries(map['字'] || {})) {
    if (targets.includes(c)) continue;
    if (parts.length === 1 && strokeIdx(parts[0][1]).length > 5) continue;
    for (const [label, spec] of parts) {
      if (/^(左|右|上|下|中|右上|左上|右下|左下)$/.test(label) && !LOOKS_LIKE[`${c}:${label}`]) continue;
      const look = LOOKS_LIKE[`${c}:${label}`] || label;
      if (avoid.has(label) || avoid.has(look)) continue;
      pool.push({ c, label: look, spec });
    }
  }
  const picked = [], used = new Set();
  const take = list => { for (const p of shuffle(list)) { if (picked.length >= want) return; if (used.has(p.label)) continue; used.add(p.label); picked.push(p); } };
  take(pool.filter(p => similar.has(p.label)));
  take(pool);
  return picked;
}

// 選部首：找出部件表裡哪一塊是部首。override = {name, strokes}（題庫可以直接指定）
export function radicalPart(map, ch, override) {
  const parts = (map['字'] || {})[ch];
  if (override && override.strokes) return { name: override.name || '', spec: String(override.strokes), rest: restSpec(parts, override.strokes, ch) };
  if (!parts || parts.length < 2) return null;
  const r = radicalOf(ch);
  if (!r) return null;
  const forms = [r.radical, ...(RADICAL_FORMS[r.radical] || [])];
  const hit = parts.find(([l]) => forms.includes(l));
  if (!hit) return null;
  return { name: hit[0], spec: hit[1], rest: parts.filter(p => p !== hit).map(p => p[1]).join(','), radical: r.radical, meaning: r.meaning };
}
function restSpec(parts, spec, ch) {
  const used = new Set(strokeIdx(spec));
  const total = parts ? Math.max(...parts.flatMap(p => strokeIdx(p[1]))) + 1 : 0;
  const out = [];
  for (let i = 0; i < total; i++) if (!used.has(i)) out.push(i + 1);
  return out.join(',');
}

// 選部首的干擾：其他字的部首。答案是偏旁寫法（辶、氵、扌…）時，干擾也只用偏旁寫法（扌 不用 手），
// 順序：相似部件 → 偏旁 → 其他
const FULL_FORMS = new Set(['手', '水', '心', '人', '刀', '火', '犬', '衣', '示', '玉', '糸', '言', '金', '食', '足', '肉', '艸', '辵', '阜', '邑', '网', '爪', '老', '攴', '牛']);
const SIDE_FORMS = new Set(['氵', '忄', '扌', '亻', '艹', '阝', '辶', '廴', '糹', '刂', '灬', '犭', '衤', '礻', '訁', '釒', '飠', '罒', '爫', '耂', '攵', '冫', '彳', '足旁', '王', '月', '牜', '⺮', '宀', '广', '疒', '尸', '囗', '冖', '亠']);
export function pickRadicalDistractors(map, ch, radName, want) {
  const similar = new Set();
  for (const g of map['相似部件'] || []) if (g.includes(radName)) g.forEach(x => similar.add(x));
  const side = SIDE_FORMS.has(radName);
  const pool = [];
  for (const [c, parts] of Object.entries(map['字'] || {})) {
    if (c === ch || parts.length < 2) continue;
    const r = radicalPart(map, c);
    if (r && r.name !== radName) pool.push({ c, label: r.name, spec: r.spec });
    // 偏旁也可以從一般部件拿（例如 招 的 扌）
    if (side) for (const [l, spec] of parts) if (SIDE_FORMS.has(l) && l !== radName) pool.push({ c, label: l, spec });
  }
  const ok = p => !(side && FULL_FORMS.has(p.label));
  const picked = [], used = new Set();
  const take = list => { for (const p of shuffle(list)) { if (picked.length >= want) return; if (used.has(p.label) || !ok(p)) continue; used.add(p.label); picked.push(p); } };
  take(pool.filter(p => similar.has(p.label)));
  if (side) take(pool.filter(p => SIDE_FORMS.has(p.label)));
  take(pool);
  return picked;
}

// ===== 筆順動畫 =====
// chars: [[{d,t}...], ...]（每個字一組）。回傳 { skip(), replay(), stop() }
export function strokeAnimation(container, chars, { onDone = () => {} } = {}) {
  // 有些字（例如 鎚）沒有教育部筆順資料：傳進來的是字本身，直接用楷書顯示，不播筆順
  const still = chars.filter(S => typeof S === 'string');
  chars = chars.filter(S => S && typeof S !== 'string');
  let timers = [];
  const uid = Math.random().toString(36).slice(2, 7);
  const draw = skip => {
    timers.forEach(clearTimeout); timers = [];
    container.innerHTML = chars.map((S, ci) => `<svg class="ani" viewBox="0 0 2048 2048">
      <path class="ani-grid" d="M1024 0V2048M0 1024H2048"/>
      ${S.map(s => `<path class="ani-ghost" d="${s.d}"/>`).join('')}
      <defs>${S.map((s, i) => `<clipPath id="c${uid}_${ci}_${i}"><path d="${s.d}"/></clipPath>`).join('')}</defs>
      ${S.map((s, i) => s.t ? `<polyline clip-path="url(#c${uid}_${ci}_${i})" points="${s.t}"/>` : `<path class="ani-fill" d="${s.d}"/>`).join('')}
    </svg>`).join('') + still.map(ch => `<svg class="ani" viewBox="0 0 2048 2048"><path class="ani-grid" d="M1024 0V2048M0 1024H2048"/><text class="kai ani-fill" x="1024" y="1510" font-size="1750" text-anchor="middle">${ch}</text></svg>`).join('');
    const lines = [...container.querySelectorAll('polyline, path.ani-fill')];
    const reduce = false; // 老師要看筆順：就算裝置設定「減少動態效果」也照樣播放
    lines.forEach(l => {
      if (l.tagName === 'path') { l.style.opacity = skip || reduce ? 1 : 0; return; }
      const len = Math.max(l.getTotalLength(), 1) + 300;
      l.style.strokeDasharray = len; l.style.strokeDashoffset = skip || reduce ? 0 : len;
    });
    if (skip || reduce) { onDone(); return; }
    let t = 300;
    for (const l of lines) {
      const len = l.tagName === 'path' ? 600 : +l.style.strokeDasharray;
      const d = Math.min(900, 250 + len / 4);
      timers.push(setTimeout(() => {
        if (l.tagName === 'path') { l.style.transition = `opacity ${d}ms`; l.style.opacity = 1; }
        else { l.style.transition = `stroke-dashoffset ${d}ms linear`; l.style.strokeDashoffset = 0; }
      }, t));
      t += d + 180;
    }
    timers.push(setTimeout(onDone, t));
  };
  draw(false);
  return { skip: () => draw(true), replay: () => draw(false), stop: () => { timers.forEach(clearTimeout); timers = []; } };
}

// 整字的靜態 SVG（遮字用）
export function charSvg(S, cls = '') {
  return `<svg class="${cls}" viewBox="0 0 2048 2048"><path d="${S.map(s => s.d).join('')}"/></svg>`;
}

// 公布答案用：每個字的筆順，沒有筆順資料的就給字本身
export const revealGlyphs = r => (r.chars || []).map((ch, i) => (r.strokes || [])[i] || ch);
