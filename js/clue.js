// 線索產生（只在大屏執行）：部件池、選字、選部首
// 部件卡用技能「漢字部件筆畫繪圖」（hanzi-part-drawing-from-strokes）的做法：從教育部標準筆劃取出那幾筆畫成卡片。
import { shuffle, sha256, randomString } from './util.js';
import { radicalOf } from './radicals.js';
import { partsOf, makeCard, pickPartDistractors, radicalPart, pickRadicalDistractors, charData } from './strokes.js';

export const POOL_CAP = 12;

// 這一題能不能用原本的線索（缺部件資料就要改成選字）
export function clueProblem(map, q) {
  const miss = [];
  for (const t of q.targets) {
    if (q.clue === 'pool' && !partsOf(map, t)) miss.push(t);
    if (q.clue === 'radical' && !radicalPart(map, t, q.radical)) miss.push(t);
  }
  return miss;
}

// 檢查碼：學生端只拿得到雜湊，不會拿到答案
export const checkCode = (salt, list) => sha256(salt + '|' + [...list].map(String).sort().join(','));

// settings: { partDistract, pickTotal, radDistract }
// fallback: {字: 'pick'} 老師在設定頁選「改成選字」的字
export async function buildClue(map, q, settings, fallback = {}) {
  const salt = randomString(10);
  const clue = q.targets.some(t => fallback[t]) ? 'pick' : q.clue;
  const pub = { kind: clue, salt, chk: [], steps: [] };
  const sec = { kind: clue, answers: [], sources: [] };
  if (clue === 'pool') {
    const cards = [], key = new Map(); // label -> card index（同一個部件只放一張）
    const ansIdx = [];
    for (const t of q.targets) {
      const mine = [];
      for (const [label, spec] of partsOf(map, t)) {
        const k = label;
        if (!key.has(k)) {
          const c = await makeCard(t, spec);
          if (!c) continue;
          key.set(k, cards.length);
          cards.push({ ...c, label, own: true });
        }
        // 同一個部件在字裡出現兩次（例如 榮 的兩個 火）：只要選那一張卡一次
        if (!mine.includes(key.get(k))) mine.push(key.get(k));
      }
      ansIdx.push(mine);
    }
    // 干擾：先用題庫指定的、再用教材形近字的部件、再用相似部件
    const wantD = q.targets.length > 1 ? Math.max(0, POOL_CAP - cards.length) : settings.partDistract;
    const limitD = q.targets.length > 1 ? Math.min(wantD, Math.max(settings.partDistract * q.targets.length, 2)) : wantD;
    const near = [];
    for (const t of q.targets) for (const o of q.options[t] || []) for (const [label, spec] of partsOf(map, o.char) || []) near.push({ c: o.char, label, spec });
    const extra = pickPartDistractors(map, q.targets, limitD + near.length);
    const seen = new Set(cards.map(c => c.label));
    const ownSet = new Set(q.targets.flatMap(t => (partsOf(map, t) || []).map(p => p[0])));
    for (const d of [...shuffle(near), ...extra]) {
      if (cards.length - ansIdx.flat().length >= limitD || cards.length >= (q.targets.length > 1 ? POOL_CAP : 99)) break;
      if (seen.has(d.label) || ownSet.has(d.label) || /^(左|右|上|下|中|右上|左上|右下|左下)$/.test(d.label)) continue;
      const c = await makeCard(d.c, d.spec);
      if (!c) continue;
      seen.add(d.label);
      cards.push({ ...c, label: d.label, own: false });
    }
    // 洗牌後重新編號
    const order = shuffle(cards.map((_, i) => i));
    const pos = new Map(order.map((old, ni) => [old, ni]));
    pub.cards = order.map(i => ({ vb: cards[i].vb, d: cards[i].d, label: cards[i].label }));
    for (let ti = 0; ti < q.targets.length; ti++) {
      const ids = ansIdx[ti].map(i => pos.get(i));
      pub.chk.push(await checkCode(salt, ids));
      pub.steps.push({ need: ids.length });
      sec.answers.push(ids);
    }
    sec.labels = pub.cards.map(c => c.label);
    // 部件池也可以開「部首意義」：幫學生找出哪一張部件是部首（只給意義，不給部首字）
    pub.meaning = q.targets.map(t => radicalOf(t)?.meaning || '');
  } else if (clue === 'pick') {
    pub.opts = [];
    for (const t of q.targets) {
      const cands = (q.options[t] || []).slice(0, Math.max(2, settings.pickTotal - 1));
      const list = shuffle([{ char: t, from: '目標字' }, ...cands]);
      pub.opts.push(list.map(o => o.char));
      const i = list.findIndex(o => o.char === t);
      pub.chk.push(await checkCode(salt, [i]));
      pub.steps.push({ need: 1 });
      sec.answers.push([i]);
      sec.sources.push(list.map(o => o.from || ''));
    }
  } else {
    // 選部首：顯示部首以外的部件，從幾張部首卡中選一張
    pub.rest = []; pub.cards = []; pub.meaning = [];
    for (const t of q.targets) {
      const rp = radicalPart(map, t, q.radical);
      const rest = await makeCard(t, rp.rest);
      const right = await makeCard(t, rp.spec);
      const ds = pickRadicalDistractors(map, t, rp.name, settings.radDistract);
      const list = [{ ...right, label: rp.name, ok: true }];
      for (const d of ds) { const c = await makeCard(d.c, d.spec); if (c) list.push({ ...c, label: d.label }); }
      const sh = shuffle(list);
      pub.rest.push(rest);
      pub.cards.push(sh.map(c => ({ vb: c.vb, d: c.d, label: c.label })));
      pub.meaning.push(rp.meaning || '');
      const i = sh.findIndex(c => c.ok);
      pub.chk.push(await checkCode(salt, [i]));
      pub.steps.push({ need: 1 });
      sec.answers.push([i]);
      sec.radical = (sec.radical || []).concat(rp.name);
    }
  }
  return { pub, sec };
}

// 公布答案時要用的筆順資料
export async function revealData(q) {
  const strokes = [];
  for (const t of q.targets) strokes.push(await charData(t));
  return { chars: q.targets, strokes };
}
