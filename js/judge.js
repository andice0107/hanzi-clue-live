// 遮字猜猜看：手寫字比對（瀏覽器與 node 共用，不需要 canvas）
// 標準字資料：教育部「常用國字標準字體筆順」筆畫資料（g0v/zh-stroke-data），座標 0~2048。
(function (root) {
  'use strict';
  var N = 256;            // 比對用的格子解析度
  var EM = 2048;          // 筆畫資料座標範圍

  // ---------- 嚴謹度 1~10 對應的參數 ----------
  // d：筆跡可以偏離標準字中心線多遠（以 256 格計，字約佔 200 格寬）
  // P：學生筆跡落在標準字附近的比例下限；R：標準字被學生寫到的比例下限
  // cov：某一筆被寫到多少才算「有寫這一筆」；ratio：長寬自動校正的最大倍數
  function params(level) {
    var t = (Math.max(1, Math.min(10, level)) - 1) / 9; // 0 寬鬆 → 1 嚴格
    return {
      d: 24 - 13 * t,        // 24 → 11
      P: 0.60 + 0.28 * t,    // 0.60 → 0.88
      R: 0.60 + 0.28 * t,
      cov: 0.45 + 0.20 * t,  // 0.45 → 0.65
      ratio: 1.7 - 0.45 * t, // 1.7 → 1.25
      e: 46 - 28 * t,        // 每一筆起點、終點可以偏多遠：46 → 18
      bad: 0.5 - 0.5 * t     // 可以有多少比例的筆畫位置不對：一半 → 0
    };
  }

  // ---------- 基本工具 ----------
  function flatten(outline, s) {
    // 把 M/L/Q/C 輪廓轉成多邊形（可能多段）
    var polys = [], cur = null, px = 0, py = 0;
    outline.forEach(function (o) {
      if (o.type === 'M') { cur = [[o.x * s, o.y * s]]; polys.push(cur); px = o.x; py = o.y; }
      else if (o.type === 'L') { cur.push([o.x * s, o.y * s]); px = o.x; py = o.y; }
      else if (o.type === 'Q') {
        var c = o.begin, e = o.end;
        for (var k = 1; k <= 8; k++) {
          var t = k / 8, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, d = t * t;
          cur.push([(a * px + b * c.x + d * e.x) * s, (a * py + b * c.y + d * e.y) * s]);
        }
        px = e.x; py = e.y;
      } else if (o.type === 'C') {
        var c1 = o.begin, c2 = o.mid, e2 = o.end;
        for (var j = 1; j <= 10; j++) {
          var u = j / 10, A = Math.pow(1 - u, 3), B = 3 * u * (1 - u) * (1 - u), C = 3 * u * u * (1 - u), D = u * u * u;
          cur.push([(A * px + B * c1.x + C * c2.x + D * e2.x) * s, (A * py + B * c1.y + C * c2.y + D * e2.y) * s]);
        }
        px = e2.x; py = e2.y;
      }
    });
    return polys;
  }
  function fill(mask, polys) {
    // 掃描線填色（even-odd）
    for (var y = 0; y < N; y++) {
      var yc = y + 0.5, xs = [];
      polys.forEach(function (p) {
        for (var i = 0, n = p.length; i < n; i++) {
          var a = p[i], b = p[(i + 1) % n];
          if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) xs.push(a[0] + (yc - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
        }
      });
      xs.sort(function (p, q) { return p - q; });
      for (var k = 0; k + 1 < xs.length; k += 2) {
        var x0 = Math.max(0, Math.ceil(xs[k] - 0.5)), x1 = Math.min(N - 1, Math.floor(xs[k + 1] - 0.5));
        for (var x = x0; x <= x1; x++) mask[y * N + x] = 1;
      }
    }
  }
  // 歐幾里得距離轉換（Felzenszwalb），回傳到最近「有墨」格子的距離
  function edt(mask) {
    var INF = 1e9, f = new Float64Array(N * N), out = new Float64Array(N * N);
    for (var i = 0; i < N * N; i++) f[i] = mask[i] ? 0 : INF;
    var tmp = new Float64Array(N), v = new Int32Array(N), z = new Float64Array(N + 1), dd = new Float64Array(N);
    function pass(get, set) {
      for (var q = 0; q < N; q++) tmp[q] = get(q);
      var k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (q = 1; q < N; q++) {
        var s;
        while (true) {
          s = ((tmp[q] + q * q) - (tmp[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
          if (s <= z[k]) { k--; if (k < 0) { k = 0; break; } } else break;
        }
        k++; v[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (q = 0; q < N; q++) { while (z[k + 1] < q) k++; dd[q] = (q - v[k]) * (q - v[k]) + tmp[v[k]]; }
      for (q = 0; q < N; q++) set(q, dd[q]);
    }
    for (var x = 0; x < N; x++) pass(function (y) { return f[y * N + x]; }, function (y, val) { f[y * N + x] = val; });
    for (var y = 0; y < N; y++) pass(function (x) { return f[y * N + x]; }, function (x, val) { out[y * N + x] = Math.sqrt(val); });
    return out;
  }
  function sample(pts, step) {
    // 沿折線每 step 取一點
    var out = [];
    if (!pts.length) return out;
    out.push(pts[0].slice());
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / step));
      for (var k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
    }
    return out;
  }
  function len(pts) { var L = 0; for (var i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }
  function at(field, p) {
    var x = Math.round(p[0]), y = Math.round(p[1]);
    if (x < 0 || y < 0 || x >= N || y >= N) {
      var cx = Math.max(0, Math.min(N - 1, x)), cy = Math.max(0, Math.min(N - 1, y));
      return field[cy * N + cx] + Math.hypot(x - cx, y - cy);
    }
    return field[y * N + x];
  }
  function bbox(list) {
    var b = [1e9, 1e9, -1e9, -1e9];
    list.forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); });
    return b;
  }

  // ---------- 標準字 ----------
  // strokes：筆畫資料陣列 [{outline:[...], track:[{x,y}...]}]
  function prepareRef(strokes) {
    var s = N / EM, mask = new Uint8Array(N * N), tracks = [];
    strokes.forEach(function (st) {
      fill(mask, flatten(st.outline, s));
      var tr = st.track.map(function (p) { return [p.x * s, p.y * s]; });
      if (tr.length === 1) tr.push([tr[0][0] + 1, tr[0][1] + 1]);
      tracks.push(sample(tr, 1.5));
    });
    var tmask = new Uint8Array(N * N);
    tracks.forEach(function (t) { t.forEach(function (p) { var x = Math.round(p[0]), y = Math.round(p[1]); if (x >= 0 && y >= 0 && x < N && y < N) tmask[y * N + x] = 1; }); });
    var inkPts = [];
    for (var i = 0; i < N * N; i++) if (mask[i]) inkPts.push([i % N, Math.floor(i / N)]);
    return { n: strokes.length, mask: mask, dtInk: edt(mask), dtTrack: edt(tmask), tracks: tracks, box: bbox(inkPts) };
  }

  // 沒有標準筆畫資料的字：用字型畫出來的黑白圖（N×N，1＝有墨），只比字形、不檢查筆畫數
  function prepareFromMask(mask) {
    var pts = [], i;
    for (i = 0; i < N * N; i++) if (mask[i] && (i % 2 === 0)) pts.push([i % N, Math.floor(i / N)]);
    var tmask = new Uint8Array(N * N);
    for (i = 0; i < N * N; i++) tmask[i] = mask[i];
    return { n: null, noCount: true, mask: mask, dtInk: edt(mask), dtTrack: edt(tmask), tracks: [pts.length ? pts : [[N / 2, N / 2]]], box: bbox(pts.length ? pts : [[0, 0], [N, N]]) };
  }

  // 學生筆跡：strokes = [[[x,y],...],...]，x,y 為 0~1（佔整個田字格）
  function toGrid(sStrokes) {
    return sStrokes.map(function (st) { return st.map(function (p) { return [p[0] * N, p[1] * N]; }); }).filter(function (st) { return st.length; });
  }
  function align(stu, ref, pr) {
    var all = [].concat.apply([], stu), b = bbox(all), rb = ref.box;
    var sw = b[2] - b[0], sh = b[3] - b[1], rw = rb[2] - rb[0], rh = rb[3] - rb[1];
    var thin = 0.18 * N, sx = rw / Math.max(sw, 1), sy = rh / Math.max(sh, 1);
    var wThin = sw < thin || rw < thin, hThin = sh < thin || rh < thin;
    if (wThin && hThin) sx = sy = 1; else if (wThin) sx = sy; else if (hThin) sy = sx;
    // 長寬校正不可超過 ratio 倍（太扁太長的字不幫忙拉回來）
    var g = Math.sqrt(sx * sy), r = sx / sy, lim = pr.ratio;
    if (r > lim) { sx = g * Math.sqrt(lim); sy = g / Math.sqrt(lim); }
    else if (r < 1 / lim) { sx = g / Math.sqrt(lim); sy = g * Math.sqrt(lim); }
    var cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, rcx = (rb[0] + rb[2]) / 2, rcy = (rb[1] + rb[3]) / 2;
    return stu.map(function (st) { return st.map(function (p) { return [rcx + (p[0] - cx) * sx, rcy + (p[1] - cy) * sy]; }); });
  }
  function measure(stu, ref, pr, dtStuOverride) {
    var smask = new Uint8Array(N * N), samples = stu.map(function (st) { return sample(st, 1.5); });
    samples.forEach(function (sp) { sp.forEach(function (p) { var x = Math.round(p[0]), y = Math.round(p[1]); if (x >= 0 && y >= 0 && x < N && y < N) smask[y * N + x] = 1; }); });
    var dtS = edt(smask), d = pr.d;
    // 每一筆標準筆畫有沒有被寫到
    var cov = ref.tracks.map(function (t) { var ok = 0; t.forEach(function (p) { if (at(dtS, p) <= d) ok++; }); return ok / t.length; });
    var tl = ref.tracks.map(function (t) { return t.length; }), tot = tl.reduce(function (a, b) { return a + b; }, 0);
    var recall = cov.reduce(function (a, c, i) { return a + c * tl[i]; }, 0) / tot;
    // 學生每一筆是不是落在標準字上
    var near = samples.map(function (sp) { var ok = 0; sp.forEach(function (p) { if (at(ref.dtTrack, p) <= d) ok++; }); return ok / sp.length; });
    var sl = samples.map(function (sp) { return sp.length; }), stot = sl.reduce(function (a, b) { return a + b; }, 0);
    var precision = near.reduce(function (a, c, i) { return a + c * sl[i]; }, 0) / Math.max(1, stot);
    var missing = [], extra = [];
    cov.forEach(function (c, i) { if (c < pr.cov) missing.push(i); });
    near.forEach(function (c, i) { if (c < 0.5) extra.push(i); });
    // 筆畫對筆畫：每一筆標準筆畫找最像的學生筆畫，比起點和終點的位置（分辨 己/已、土/士 這類字）
    var owner = ref.tracks.map(function (t) {
      var best = -1, bc = 1e9;
      samples.forEach(function (sp, j) {
        if (sp.length < 2) return;
        var c = 0; t.forEach(function (p) { var m = 1e9; for (var k = 0; k < sp.length; k += 2) { var q = sp[k], dd = (q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]); if (dd < m) m = dd; } c += Math.sqrt(m); });
        c /= t.length; if (c < bc) { bc = c; best = j; }
      });
      return best;
    });
    var bad = [];
    ref.tracks.forEach(function (t, i) {
      var j = owner[i]; if (j < 0 || missing.indexOf(i) >= 0) return;
      if (owner.filter(function (o) { return o === j; }).length > 1) return; // 連筆：一筆寫了好幾筆，已另外扣分
      var sp = samples[j], a = t[0], b = t[t.length - 1], s0 = sp[0], s1 = sp[sp.length - 1];
      var e1 = Math.max(Math.hypot(a[0] - s0[0], a[1] - s0[1]), Math.hypot(b[0] - s1[0], b[1] - s1[1]));
      var e2 = Math.max(Math.hypot(a[0] - s1[0], a[1] - s1[1]), Math.hypot(b[0] - s0[0], b[1] - s0[1]));
      if (Math.min(e1, e2) > pr.e) bad.push(i);
    });
    return { recall: recall, precision: precision, cov: cov, near: near, missing: missing, extra: extra, bad: bad };
  }

  // 第一次寫：回傳 {pass, score相關資訊}
  function judge(refStrokes, sStrokes, level, opts) {
    opts = opts || {};
    var ref = refStrokes.__prep || (refStrokes.__prep = prepareRef(refStrokes));
    var pr = params(level), stu = toGrid(sStrokes);
    if (!stu.length) return { empty: true, pass: false, errors: ref.n, nStu: 0, nRef: ref.n, similarity: 0, missing: [], extra: [], aligned: [] };
    var al = align(stu, ref, pr), m = measure(al, ref, pr);
    // 多出來的筆畫可能把位置拉歪：去掉明顯多餘的筆畫再對一次位置
    if (m.extra.length && m.extra.length < stu.length) {
      var keep = stu.filter(function (_, i) { return m.extra.indexOf(i) < 0; });
      var al2Keep = align(keep, ref, pr);
      // 用同一組轉換套到全部筆畫：重新計算一次（以保留筆畫的外框為準）
      var kb = bbox([].concat.apply([], keep)), kab = bbox([].concat.apply([], al2Keep));
      var sx = (kab[2] - kab[0]) / Math.max(1, kb[2] - kb[0]), sy = (kab[3] - kab[1]) / Math.max(1, kb[3] - kb[1]);
      if (!isFinite(sx) || sx <= 0) sx = 1; if (!isFinite(sy) || sy <= 0) sy = sx;
      var al2 = stu.map(function (st) { return st.map(function (p) { return [kab[0] + (p[0] - kb[0]) * sx, kab[1] + (p[1] - kb[1]) * sy]; }); });
      var m2 = measure(al2, ref, pr);
      if (m2.precision + m2.recall > m.precision + m.recall) { m = m2; al = al2; }
    }
    if (ref.noCount) { m.missing = []; m.extra = []; m.bad = []; }
    var countDiff = ref.noCount ? 0 : Math.abs(stu.length - ref.n);
    var errors = Math.max(m.missing.length + m.extra.length, countDiff);
    var similarity = Math.round(100 * Math.min(m.precision, m.recall));
    var okStrokes = (ref.n || 1) - m.missing.length;
    var pass = m.precision >= pr.P && m.recall >= pr.R && m.bad.length <= Math.floor(pr.bad * okStrokes + 1e-9);
    return {
      pass: pass, errors: errors, nStu: stu.length, nRef: ref.n, countDiff: countDiff,
      missing: m.missing, extra: m.extra, bad: m.bad, precision: m.precision, recall: m.recall, similarity: similarity,
      needP: pr.P, needR: pr.R,
      aligned: al.map(function (st) { return st.map(function (p) { return [p[0] / N, p[1] / N]; }); })
    };
  }

  // 補寫（描淺灰色字）：不移動位置，看超出灰色範圍多少、筆畫數對不對
  function judgeTrace(refStrokes, sStrokes, opts) {
    opts = opts || {};
    var ref = refStrokes.__prep || (refStrokes.__prep = prepareRef(refStrokes));
    var stu = toGrid(sStrokes);
    if (!stu.length) return { empty: true, pass: false, outside: 1, errors: ref.n, nStu: 0, nRef: ref.n };
    var tol = opts.tol != null ? opts.tol : 4;     // 灰色筆畫外再寬 4 格（約筆寬的一半）算在範圍內
    var out = 0, tot = 0;
    stu.forEach(function (st) { sample(st, 1.5).forEach(function (p) { tot++; if (at(ref.dtInk, p) > tol) out++; }); });
    var pr = { d: 12, cov: 0.5, e: 1e9 };
    var m = measure(stu, ref, pr);
    if (ref.noCount) { m.missing = []; m.extra = []; }
    var countDiff = ref.noCount ? 0 : Math.abs(stu.length - ref.n);
    var errors = Math.max(m.missing.length + m.extra.length, countDiff);
    var outside = out / Math.max(1, tot);
    var maxErr = opts.maxErrors != null ? opts.maxErrors : 2;
    return { pass: outside < 0.30 && errors <= maxErr, outside: outside, errors: errors, nStu: stu.length, nRef: ref.n, countDiff: countDiff, missing: m.missing, extra: m.extra };
  }

  var api = { params: params, prepareRef: prepareRef, prepareFromMask: prepareFromMask, judge: judge, judgeTrace: judgeTrace, N: N, EM: EM, flatten: flatten };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ZJudge = api;
})(this);
