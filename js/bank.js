// 題庫格式：讀檔、檢查、整理成統一格式
//
// 一題（JSON）：
// {
//   "clue": "部件池" | "選字" | "選部首",
//   "stem": "語詞" | "短句" | "長句",        // 可省略，工具依內容判斷
//   "text": "［滑］行、［滑］梯",              // 用全形［］框出目標字；語詞用「、」分開
//   "zhuyin": "ㄏㄨㄚˊ ㄒㄧㄥˊ ㄏㄨㄚˊ ㄊㄧ",   // text 裡每個國字的注音（含目標字），依序用空白分開
//   "options": [{"char":"清","from":"教材 L8 形近字"}, ...],   // 選字的候選字（每題都建議附上，缺部件資料時可以改成選字）
//   "radical": {"name":"辶","strokes":"11-14"},                 // 選部首：可省略，工具查部件表
//   "time": 60                                                   // 可省略
// }
// 一題框出兩個以上不同的目標字＝題組（每個目標字算一題）。
//
// 部件資料也可以直接寫在題庫檔裡（和 items 同一層），優先於共用的部件筆劃對照表：
// "parts": { "榮": [["火","1-4"],["火","5-8"],["冖","9-10"],["木","11-14"]] }
// 筆劃從 1 算起、依教育部筆順；同一字只寫一個部件＝不能再拆。
import { esc } from './util.js';

export const CLUES = {
  pool:    { label: '部件池', icon: '🧩', time: 90 },
  pick:    { label: '選字',   icon: '🔤', time: 60 },
  radical: { label: '選部首', icon: '🧭', time: 60 },
};
const CLUE_ALIAS = { 部件池: 'pool', 部件: 'pool', 字根池: 'pool', pool: 'pool', 選字: 'pick', 形近字: 'pick', 同音字: 'pick', pick: 'pick', 選部首: 'radical', 部首: 'radical', radical: 'radical' };
export const STEMS = { word: '語詞', short: '短句', long: '長句' };
const STEM_ALIAS = { 語詞: 'word', 詞語: 'word', word: 'word', 短句: 'short', short: 'short', 長句: 'long', long: 'long', 句子: 'short' };

export const HAN_RE = /[㐀-鿿豈-﫿]/;
const HAN_G = /[㐀-鿿豈-﫿]/g;
const ZY_TOKEN = /^[˙]?[ㄅ-ㄯ]+[ˊˇˋ˙]?$/;

// 把 text 拆成字元，標出目標字：[{c, target:bool}]
export function splitText(text) {
  const out = [];
  let inT = false;
  for (const c of Array.from(String(text || ''))) {
    if (c === '［' || c === '[') { inT = true; continue; }
    if (c === '］' || c === ']') { inT = false; continue; }
    out.push({ c, target: inT && HAN_RE.test(c) });
  }
  return out;
}

function normOptions(raw) {
  const list = Array.isArray(raw) ? raw : raw ? String(raw).split(/[、,，\s]+/) : [];
  const out = [];
  for (const o of list) {
    const ch = typeof o === 'string' ? o : (o.char || o.字 || o.text || '');
    const from = typeof o === 'string' ? '' : (o.from || o.來源 || o.source || '');
    const c = (String(ch).match(HAN_G) || [])[0];
    if (c && !out.some(x => x.char === c)) out.push({ char: c, from: String(from) });
  }
  return out;
}

function normItem(r, i, errors, warns, tag) {
  const where = `第 ${i + 1} 題`;
  const clue = CLUE_ALIAS[String(r.clue ?? r.線索 ?? r.type ?? '').trim()];
  if (!clue) { errors.push(`${where}：看不懂線索種類「${r.clue ?? ''}」（要寫 部件池、選字 或 選部首）`); return null; }
  const text = String(r.text ?? r.題幹 ?? r.prompt ?? '').trim();
  const chars = splitText(text);
  const targets = [...new Set(chars.filter(x => x.target).map(x => x.c))];
  if (!targets.length) { errors.push(`${where}：題幹裡沒有用［］框出目標字`); return null; }
  if (targets.length > 3) { errors.push(`${where}：一題最多寫 3 個字（這題框了 ${targets.length} 個），請拆成兩題`); return null; }
  // 注音：每個國字一個
  const hanCount = chars.filter(x => HAN_RE.test(x.c)).length;
  const zyList = String(r.zhuyin ?? r.注音 ?? '').trim().split(/\s+/).filter(Boolean);
  const zy = {};
  if (zyList.length === hanCount && zyList.every(z => ZY_TOKEN.test(z))) {
    let k = 0;
    chars.forEach((x, j) => { if (HAN_RE.test(x.c)) x.z = zyList[k++]; void j; });
  } else {
    errors.push(`${where}：注音的數量（${zyList.length}）和題幹的國字數（${hanCount}）不一樣，或注音格式不對`);
    return null;
  }
  for (const x of chars) if (x.target) zy[x.c] = zy[x.c] || x.z;
  let stem = STEM_ALIAS[String(r.stem ?? r.題幹類型 ?? '').trim()];
  const words = text.split(/[、，,]/).map(w => (w.match(HAN_G) || []).length);
  if (!stem) stem = words.length >= 2 && words.every(n => n >= 2 && n <= 4) ? 'word' : hanCount <= 15 ? 'short' : 'long';
  if (stem === 'word' && (words.length < 2 || words.length > 3 || words.some(n => n < 2 || n > 4))) warns.push(`${where}：語詞題幹要 2～3 個語詞、每個 2～4 個字`);
  if (stem === 'short' && hanCount > 15) warns.push(`${where}：短句超過 15 個字`);
  if (stem === 'long' && hanCount > 30) warns.push(`${where}：長句超過 30 個字`);
  if (stem !== 'word' && (text.match(/［/g) || []).length > 2) warns.push(`${where}：句子裡含目標字的語詞最多 2 個（這題框了 ${(text.match(/［/g) || []).length} 個），建議拆成兩題`);
  if (stem === 'word') for (const w of text.split(/[、，,]/)) if (!targets.every(t => w.includes(t))) { warns.push(`${where}：每個語詞都要有同一個目標字`); break; }
  // 選字的候選：可以是陣列（單一目標字）或 {目標字: 陣列}
  let options = {};
  const rawOpt = r.options ?? r.選項 ?? r.候選字;
  if (rawOpt && !Array.isArray(rawOpt) && typeof rawOpt === 'object') for (const t of targets) options[t] = normOptions(rawOpt[t]).filter(o => o.char !== t);
  else if (targets.length === 1) options[targets[0]] = normOptions(rawOpt).filter(o => o.char !== targets[0]);
  if (clue === 'pick') for (const t of targets) if ((options[t] || []).length < 2) errors.push(`${where}：選字題「${t}」至少要有 2 個候選字`);
  const q = { id: String(r.id || `${tag}-${i + 1}`), clue, stem, text, chars, targets, zy, options };
  if (r.radical) q.radical = r.radical;
  if (r.distractors) q.distractors = Array.isArray(r.distractors) ? r.distractors : String(r.distractors).split(/[、,，\s]+/);
  if (r.time !== undefined && r.time !== null && r.time !== '') q.time = Number(r.time);
  if (r.note) q.note = String(r.note);
  return q;
}

const SPEC_RE = /^\d+(-\d+)?(,\d+(-\d+)?)*$/;
// 題庫檔自帶的部件資料：{字: [[部件, "1-4"], ...]}
function normParts(rawParts, warns) {
  const out = {};
  if (!rawParts || typeof rawParts !== 'object' || Array.isArray(rawParts)) return out;
  for (const [k, v] of Object.entries(rawParts)) {
    const ch = (String(k).match(HAN_G) || [])[0];
    const list = Array.isArray(v) ? v : [];
    const ok = list.map(e => Array.isArray(e) ? [String(e[0] ?? '').trim(), String(e[1] ?? '').replace(/\s/g, '')]
      : e && typeof e === 'object' ? [String(e.name ?? e.部件 ?? '').trim(), String(e.strokes ?? e.筆劃 ?? '').replace(/\s/g, '')] : null);
    if (!ch || !ok.length || ok.some(e => !e || !e[0] || !SPEC_RE.test(e[1]))) { warns.push(`部件資料「${k}」格式不對，這個字改查共用對照表`); continue; }
    const idx = ok.flatMap(([, sp]) => sp.split(',').flatMap(r => { const [a, b] = r.split('-').map(Number); return Array.from({ length: (b || a) - a + 1 }, (_, i) => a + i); }));
    if (new Set(idx).size !== idx.length) { warns.push(`部件資料「${ch}」有筆劃重複算到兩個部件，這個字改查共用對照表`); continue; }
    out[ch] = ok;
  }
  return out;
}

export function normalizeBank(raw, tag = 'bank') {
  const errors = [], warns = [];
  const list = Array.isArray(raw) ? raw : raw.items || raw.questions || [];
  const items = [];
  list.forEach((r, i) => { const q = normItem(r, i, errors, warns, tag); if (q) items.push(q); });
  const parts = Array.isArray(raw) ? {} : normParts(raw.parts ?? raw.部件, warns);
  return { title: raw.title || tag, items, errors, warns, raw, tag, parts };
}

export async function readBankFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  const tag = file.name.replace(/\.[^.]+$/, '');
  if (['doc', 'docx', 'pdf'].includes(ext)) throw new Error(`「${file.name}」是 ${ext.toUpperCase()} 檔，請先傳給 Claude（或其他 AI，附上「給 AI 的說明檔」）轉成 .json 題庫檔再載入。`);
  let raw;
  try { raw = JSON.parse(await file.text()); } catch { throw new Error(`「${file.name}」不是題庫檔（要 .json）`); }
  return normalizeBank(raw, tag);
}

// ---------- 題幹顯示（直式注音） ----------

export function zv(z) {
  if (!z) return '';
  const light = z.startsWith('˙') || z.endsWith('˙');
  const b = z.replace(/[˙ˊˇˋ]/g, '');
  const t = (z.match(/[ˊˇˋ]/) || [''])[0];
  return `<span class="zv"><span class="sy">${light ? '<span>˙</span>' : ''}${[...b].map(c => `<span>${c}</span>`).join('')}</span><span class="tn">${t}</span></span>`;
}
const NUM = '①②③④⑤⑥⑦⑧⑨⑩';
export const numMark = i => NUM[i] || `(${i + 1})`;

// 目標字顯示成「（注音）」框；revealed 時框裡改成國字
export function stemHtml(q, { revealed = false, active = -1 } = {}) {
  const multi = q.targets.length > 1;
  return `<div class="stem stem-${q.stem}">${q.chars.map(x => {
    if (x.target) {
      const ti = q.targets.indexOf(x.c);
      return `<span class="tg ${ti === active ? 'active' : ''}" data-ti="${ti}">${multi ? `<span class="no">${numMark(ti)}</span>` : ''}${revealed ? `<span class="kai ans">${esc(x.c)}</span>` : zv(x.z)}</span>`;
    }
    if (x.c === '、' && q.stem === 'word') return '<span class="sep">、</span>';
    if (x.z) return `<span class="cz"><span class="kai">${esc(x.c)}</span>${zv(x.z)}</span>`;
    return `<span class="kai pun">${esc(x.c)}</span>`;
  }).join('')}</div>`;
}

// 讀題用的文字（目標字照樣唸出來：學生本來就看得到注音）
export const stemSpeech = q => q.chars.map(x => x.c).join('');

// 公開給學生的題目：拿掉答案
export function publicQuestion(q) {
  return {
    id: q.id, clue: q.clue, stem: q.stem,
    chars: q.chars.map(x => (x.target ? { t: 1, z: x.z, ti: q.targets.indexOf(x.c) } : { c: x.c, z: x.z || '' })),
    n: q.targets.length,
    zy: q.targets.map(t => q.zy[t]),
  };
}
// 學生端：從公開題目還原成 stemHtml 可以用的樣子（目標字不帶國字）
export function fromPublic(p, revealChars = null) {
  const targets = Array.from({ length: p.n }, (_, i) => (revealChars ? revealChars[i] : `□${i}`));
  return { stem: p.stem, targets, chars: p.chars.map(x => (x.t ? { c: targets[x.ti], z: x.z, target: true } : { c: x.c, z: x.z })) };
}
