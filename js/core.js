// Distance cartogram core: prefecture matching, table parsing and the warp.
// No DOM access here, so the same file runs in the browser and in node tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.DistanceCartogramCore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const RAD = Math.PI / 180;
  const EARTH_KM = 6371;

  // Prefectural government offices: [Japanese name, English name, latitude, longitude].
  // Checked against GSI Maps search on 2026-12-24; see data/provenance/README.md.
  const PREFECTURES = [
    ['北海道', 'Hokkaido', 43.064, 141.347], ['青森県', 'Aomori', 40.824, 140.740], ['岩手県', 'Iwate', 39.704, 141.153],
    ['宮城県', 'Miyagi', 38.269, 140.872], ['秋田県', 'Akita', 39.719, 140.102], ['山形県', 'Yamagata', 38.240, 140.364],
    ['福島県', 'Fukushima', 37.750, 140.468], ['茨城県', 'Ibaraki', 36.342, 140.447], ['栃木県', 'Tochigi', 36.566, 139.884],
    ['群馬県', 'Gunma', 36.391, 139.061], ['埼玉県', 'Saitama', 35.857, 139.649], ['千葉県', 'Chiba', 35.605, 140.123],
    ['東京都', 'Tokyo', 35.690, 139.692], ['神奈川県', 'Kanagawa', 35.448, 139.642], ['新潟県', 'Niigata', 37.902, 139.023],
    ['富山県', 'Toyama', 36.695, 137.211], ['石川県', 'Ishikawa', 36.594, 136.626], ['福井県', 'Fukui', 36.065, 136.222],
    ['山梨県', 'Yamanashi', 35.664, 138.568], ['長野県', 'Nagano', 36.651, 138.181], ['岐阜県', 'Gifu', 35.391, 136.724],
    ['静岡県', 'Shizuoka', 34.977, 138.383], ['愛知県', 'Aichi', 35.180, 136.907], ['三重県', 'Mie', 34.730, 136.509],
    ['滋賀県', 'Shiga', 35.005, 135.869], ['京都府', 'Kyoto', 35.021, 135.756], ['大阪府', 'Osaka', 34.686, 135.520],
    ['兵庫県', 'Hyogo', 34.691, 135.183], ['奈良県', 'Nara', 34.685, 135.833], ['和歌山県', 'Wakayama', 34.226, 135.168],
    ['鳥取県', 'Tottori', 35.504, 134.238], ['島根県', 'Shimane', 35.472, 133.051], ['岡山県', 'Okayama', 34.662, 133.935],
    ['広島県', 'Hiroshima', 34.397, 132.460], ['山口県', 'Yamaguchi', 34.186, 131.471], ['徳島県', 'Tokushima', 34.066, 134.559],
    ['香川県', 'Kagawa', 34.340, 134.043], ['愛媛県', 'Ehime', 33.842, 132.766], ['高知県', 'Kochi', 33.560, 133.531],
    ['福岡県', 'Fukuoka', 33.607, 130.418], ['佐賀県', 'Saga', 33.249, 130.299], ['長崎県', 'Nagasaki', 32.750, 129.867],
    ['熊本県', 'Kumamoto', 32.790, 130.742], ['大分県', 'Oita', 33.238, 131.613], ['宮崎県', 'Miyazaki', 31.911, 131.424],
    ['鹿児島県', 'Kagoshima', 31.560, 130.558], ['沖縄県', 'Okinawa', 26.212, 127.681],
  ].map((row, i) => ({
    code: i + 1,
    id: String(i + 1).padStart(2, '0'),
    full: row[0],
    name: row[0] === '北海道' ? row[0] : row[0].slice(0, -1),
    en: row[1],
    lat: row[2],
    lon: row[3],
  }));

  const BY_NAME = new Map();
  for (const p of PREFECTURES) {
    BY_NAME.set(p.full, p);
    BY_NAME.set(p.name, p);
    BY_NAME.set(p.en.toLowerCase(), p);
  }

  const SETTINGS_SPEC = {
    version: 1,
    chartType: 'distance-cartogram',
    fields: {
      // Region code of the origin. A string so that municipality codes fit later.
      origin: { type: 'string', default: '13' },
      valueColumn: { type: 'string', nullable: true, default: null },
      originColumn: { type: 'string', nullable: true, default: null },
      destinationColumn: { type: 'string', nullable: true, default: null },
      // Unit per value column name, e.g. { "鉄道": "分" }.
      units: { type: 'object', default: {} },
      view: { type: 'enum', values: ['original', 'warped'], default: 'warped' },
      smoothingKm: { type: 'number', min: 0, max: 500, default: 0 },
      showDots: { type: 'boolean', default: true },
      showLabels: { type: 'boolean', default: true },
      showBorders: { type: 'boolean', default: true },
      showGhost: { type: 'boolean', default: true },
      annotateTitle: { type: 'string', default: '' },
      annotateSource: { type: 'string', default: '' },
      annotateSourceUrl: { type: 'string', default: '' },
      legendPosition: { type: 'enum', default: 'top-left', values: ['none', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] },
    },
  };

  // The map the saved project was made for. Only Japan (47 prefectures) for now.
  const MAP_SCOPES = ['japan'];

  class CoreError extends Error {
    constructor(code, detail) {
      super(code);
      this.name = 'CoreError';
      this.code = code;
      this.detail = detail || {};
    }
  }

  // ---- Prefecture matching -------------------------------------------------

  // Check digit of a local government code: weights 6..2 on the first five digits.
  function checkDigit(code5) {
    let sum = 0;
    [6, 5, 4, 3, 2].forEach((w, i) => { sum += w * +code5[i]; });
    return (11 - (sum % 11)) % 10;
  }

  // Accepts a name, a JIS prefecture code (1-47) or a local government code
  // (6 digits, 5 digits without the check digit, or with the leading 0 lost).
  // Returns { prefecture } or { reason, raw, ... }.
  function resolvePrefecture(raw) {
    const text = String(raw == null ? '' : raw)
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/\s/g, '');
    if (/^\d{1,2}$/.test(text)) {
      const n = +text;
      return n >= 1 && n <= 47 ? { prefecture: PREFECTURES[n - 1] } : { reason: 'code-out-of-range', raw };
    }
    if (/^\d{5,6}$/.test(text)) {
      let code = text;
      if (text.length === 5 && !text.endsWith('000')) {
        // Five digits that are not "PP000": a six-digit code whose leading 0 was dropped.
        code = '0' + text;
        if (!(code.slice(2, 5) === '000' && checkDigit(code) === +code[5])) return { reason: 'not-prefecture-code', raw };
      }
      const n = +code.slice(0, 2);
      if (code.slice(2, 5) !== '000') return { reason: 'municipality-code', raw };
      if (n < 1 || n > 47) return { reason: 'unknown-code', raw };
      if (code.length === 6 && checkDigit(code) !== +code[5]) {
        return { reason: 'check-digit', raw, prefecture: PREFECTURES[n - 1], expected: code.slice(0, 5) + checkDigit(code) };
      }
      return { prefecture: PREFECTURES[n - 1] };
    }
    const found = BY_NAME.get(text) || BY_NAME.get(text.toLowerCase());
    return found ? { prefecture: found } : { reason: 'unknown-name', raw };
  }

  // ---- Table parsing -------------------------------------------------------

  // Rows from a CSV/TSV reader (arrays of cells): trims cells, drops the BOM and blank rows.
  function cleanRows(rows) {
    const out = [];
    for (const cells of rows || []) {
      const row = Array.from(cells, (c) => String(c == null ? '' : c).trim());
      if (!out.length && row.length) row[0] = row[0].replace(/^\uFEFF/, '').trim();
      if (row.some((c) => c !== '')) out.push(row);
    }
    return out;
  }

  function parseNumber(cell) {
    if (cell === undefined || cell === null) return NaN;
    const text = String(cell).trim();
    if (text === '' || text === '-' || text === '－') return NaN;
    return +text.replace(/,/g, '');
  }

  // "コスト（円）" -> { name: "コスト", unit: "円" }. Full- and half-width brackets.
  function splitUnit(header) {
    const m = String(header).match(/^(.+?)\s*[（(]([^（()）]+)[)）]$/);
    return m ? { name: m[1].trim(), unit: m[2].trim() } : { name: String(header), unit: '' };
  }

  // rows: array of string arrays, first row is the header.
  // Long form: an origin column, a destination column and one or more value
  // columns (options.originIndex / destinationIndex, default 0 and 1).
  // Matrix form: prefectures on both axes, rows are origins.
  // Returns { columns: [{ name, unit, index }], od: Map(origin -> Map(destination -> number[])),
  //           matrix, headers, originIndex, destinationIndex }.
  function parseTable(rows, options) {
    if (!Array.isArray(rows) || rows.length < 2) throw new CoreError('too-few-rows');
    const head = rows[0];
    const od = new Map();
    const problems = [];
    const codeOf = (raw) => {
      const r = resolvePrefecture(raw);
      if (r.reason) {
        if (problems.length < 3 && !problems.some((p) => p.raw === r.raw)) problems.push(r);
        return null;
      }
      return r.prefecture.code;
    };
    const put = (o, d, values) => {
      if (o === null || d === null || o === d) return;
      if (!od.has(o)) od.set(o, new Map());
      od.get(o).set(d, values);
    };
    const matrix = head.length >= 3 && head.slice(1).every((c) => !resolvePrefecture(c).reason);
    let columns, originIndex = 0, destinationIndex = 1;
    if (matrix) {
      columns = [{ name: '', unit: '', index: -1 }];
      destinationIndex = -1;
      const destinations = head.slice(1).map(codeOf);
      for (const cells of rows.slice(1)) {
        const o = codeOf(cells[0]);
        destinations.forEach((d, j) => {
          const v = parseNumber(cells[1 + j]);
          if (Number.isFinite(v)) put(o, d, [v]);
        });
      }
    } else {
      if (head.length < 3) throw new CoreError('too-few-columns');
      const valid = (i) => Number.isInteger(i) && i >= 0 && i < head.length;
      const opt = options || {};
      if (valid(opt.originIndex) && valid(opt.destinationIndex) && opt.originIndex !== opt.destinationIndex) {
        originIndex = opt.originIndex; destinationIndex = opt.destinationIndex;
      } else {
        // No usable choice: take the first two columns whose cells are prefectures.
        // A column of bare numbers up to 47 could be values, so it does not count.
        const sample = rows.slice(1, 21);
        const places = head.map((_, i) => i).filter((i) => sample.every((cells) => !resolvePrefecture(cells[i]).reason)
          && !sample.every((cells) => /^\d{1,2}$/.test(String(cells[i]).trim())));
        if (places.length >= 2) {
          // A header that names the destination ("to", "行き先") puts that column second.
          const toLike = (i) => /^(to|dest|destination)$|行き先|行先|到着|目的地|着地/i.test(String(head[i]).trim());
          const swap = toLike(places[0]) && !toLike(places[1]);
          originIndex = places[swap ? 1 : 0]; destinationIndex = places[swap ? 0 : 1];
        }
      }
      columns = [];
      head.forEach((h, i) => { if (i !== originIndex && i !== destinationIndex) columns.push({ ...splitUnit(h), index: i }); });
      for (const cells of rows.slice(1)) put(codeOf(cells[originIndex]), codeOf(cells[destinationIndex]), columns.map((c) => parseNumber(cells[c.index])));
    }
    if (problems.length) throw new CoreError('unknown-prefecture', { problems });
    if (!od.size) throw new CoreError('no-values');
    return { columns, od, matrix, headers: head.slice(), originIndex, destinationIndex };
  }

  // ---- Geometry ------------------------------------------------------------

  // Azimuthal equidistant projection centred on the origin. Kilometres, y down.
  function project(lat, lon, origin) {
    const p1 = origin.lat * RAD, p2 = lat * RAD, dl = (lon - origin.lon) * RAD;
    const cosC = Math.max(-1, Math.min(1, Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl)));
    const c = Math.acos(cosC);
    if (c < 1e-9) return [0, 0];
    const k = c / Math.sin(c);
    return [
      EARTH_KM * k * Math.cos(p2) * Math.sin(dl),
      -EARTH_KM * k * (Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)),
    ];
  }

  // Adds points on long edges so that straight coast segments can bend.
  function densify(line, stepDeg) {
    const step = stepDeg || 0.08;
    const out = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i];
      const n = Math.min(40, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) / step));
      for (let j = 1; j <= n; j++) out.push([a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n]);
    }
    return out;
  }

  // japan: { rings, borders, coreCount } from data/japan.json (lon, lat pairs).
  function prepareShapes(japan) {
    const rings = japan.rings.map((ring, i) => ({ ll: densify(ring), closed: true, border: false, core: i < japan.coreCount }));
    const borders = japan.borders.map((line) => ({ ll: densify(line), closed: false, border: true, core: false }));
    return rings.concat(borders);
  }

  // Scale factor at (x, y): destinations' factors averaged with weight 1 / (d^2 + h^2).
  function scaleAt(x, y, points, h) {
    const h2 = h * h;
    let weightSum = 0, sum = 0;
    for (const p of points) {
      const dx = x - p.x, dy = y - p.y, d2 = dx * dx + dy * dy + h2;
      if (d2 < 1e-6) return p.s;
      const w = 1 / d2;
      weightSum += w;
      sum += w * p.s;
    }
    return weightSum ? sum / weightSum : 1;
  }

  // Computes the warp for one origin and one value column.
  // options: { shapes, od, originCode, columnIndex, smoothingKm }
  function compute(options) {
    const origin = PREFECTURES[options.originCode - 1];
    if (!origin) throw new CoreError('unknown-origin');
    const h = Math.max(0, +options.smoothingKm || 0);
    const values = options.od.get(origin.code) || new Map();
    const points = PREFECTURES.filter((p) => p !== origin).map((p) => {
      const [x, y] = project(p.lat, p.lon, origin);
      const row = values.get(p.code);
      const v = row ? row[options.columnIndex] : NaN;
      return { code: p.code, prefecture: p, x, y, r: Math.hypot(x, y), v };
    });
    // Destinations that are drawn: a positive value and not on top of the origin.
    const active = points.filter((p) => Number.isFinite(p.v) && p.v > 0 && p.r > 0.5);
    if (!active.length) throw new CoreError('no-positive-values', { origin });

    // One scale for the whole map: kilometres per unit of value.
    let sumR = 0, sumV = 0;
    for (const p of active) { sumR += p.r; sumV += p.v; }
    const k = sumR / sumV;
    for (const p of active) p.s = k * p.v / p.r;
    // With smoothing the destinations themselves follow the smoothed field.
    for (const p of active) p.sm = h > 0 ? scaleAt(p.x, p.y, active, h) : p.s;

    const shapes = options.shapes.map((shape) => {
      const xy = shape.ll.map((c) => project(c[1], c[0], origin));
      return { closed: shape.closed, border: shape.border, core: shape.core, xy, s: xy.map((q) => scaleAt(q[0], q[1], active, h)) };
    });

    // View box in km: every destination and every main island, before and after.
    let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    const extend = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    for (const p of active) { extend(p.x, p.y); extend(p.x * p.sm, p.y * p.sm); }
    for (const shape of shapes) {
      if (!shape.core) continue;
      shape.xy.forEach((q, i) => { extend(q[0], q[1]); extend(q[0] * shape.s[i], q[1] * shape.s[i]); });
    }

    // Folding: share of coast points where moving outward ends up closer to the origin.
    let folded = 0, total = 0;
    for (const shape of shapes) {
      if (!shape.core) continue;
      shape.xy.forEach((q, i) => {
        if (Math.hypot(q[0], q[1]) < 1) return;
        total++;
        if (1.03 * scaleAt(q[0] * 1.03, q[1] * 1.03, active, h) < shape.s[i]) folded++;
      });
    }

    // How far smoothing moves destinations away from their exact distance.
    let errorSum = 0, errorMax = 0, errorAt = null;
    for (const p of active) {
      const e = Math.abs(p.sm / p.s - 1);
      errorSum += e;
      if (e > errorMax) { errorMax = e; errorAt = p.prefecture; }
    }

    return {
      origin, points, active, k, shapes,
      bounds: { x0, x1, y0, y1 },
      fold: total ? folded / total : 0,
      error: { mean: errorSum / active.length, max: errorMax, at: errorAt },
      maxR: Math.max(...active.map((p) => p.r)),
      maxV: Math.max(...active.map((p) => p.v)),
    };
  }

  // ---- Presentation helpers ------------------------------------------------

  // Round step for the distance rings. Minutes use clock-friendly steps.
  function niceStep(x, unit) {
    if (unit === '分' || unit === 'min') {
      for (const s of [5, 10, 15, 30, 60, 120, 180, 240, 360]) if (s >= x) return s;
    }
    const p = Math.pow(10, Math.floor(Math.log10(x)));
    for (const m of [1, 2, 5, 10]) if (m * p >= x) return m * p;
    return 10 * p;
  }

  function formatNumber(v, locale) {
    const tag = locale === 'en' ? 'en-US' : 'ja-JP';
    if (v === 0) return '0';
    if (Math.abs(v) >= 100) return Math.round(v).toLocaleString(tag);
    return (+v.toPrecision(3)).toLocaleString(tag, { maximumSignificantDigits: 3 });
  }

  // Colour of a destination: blue when it comes closer, vermilion when it moves
  // away, grey in between. The scale saturates at 1.6 times (or 1/1.6).
  const COLORS = { near: '#0072b2', far: '#d55e00', mid: '#9ca3af' };
  function mixHex(a, b, u) {
    const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const A = rgb(a), B = rgb(b);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * u).toString(16).padStart(2, '0')).join('');
  }
  function colorFor(s) {
    const u = Math.max(-1, Math.min(1, Math.log2(s) / Math.log2(1.6)));
    return u < 0 ? mixHex(COLORS.mid, COLORS.near, -u) : mixHex(COLORS.mid, COLORS.far, u);
  }

  return {
    PREFECTURES, SETTINGS_SPEC, MAP_SCOPES, COLORS, CoreError,
    checkDigit, resolvePrefecture, cleanRows, parseNumber, splitUnit, parseTable,
    project, densify, prepareShapes, scaleAt, compute, niceStep, formatNumber, colorFor,
  };
});
