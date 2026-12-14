// Builds data/japan.json (land outlines + prefecture borders) from the
// boundary layer of Global Map Japan 2.1 (Geospatial Information Authority of
// Japan), data/source/gm-jpn-bnd_u_2_1.zip.
// Usage: node scripts/build-map.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'data/source/gm-jpn-bnd_u_2_1.zip');
const OUT = path.join(ROOT, 'data/japan.json');
const SRC_URL = 'https://www1.gsi.go.jp/geowww/globalmap-gsi/download/data/gm-japan/gm-jpn-bnd_u_2_1.zip';
const SRC_SHA256 = '826a2b54630f2d15376bc1831aafe77f72f107e1c39ef0034bb41b184330faaa';
const MIN_ISLAND_KM2 = 0;    // 0 keeps every island in the source (Takeshima, Senkaku, ...)
const CORE_KM2 = 1000;       // islands that must always stay inside the view
const TOLERANCE_KM = 0.3;    // Douglas-Peucker tolerance
const PRECISION = 4;         // decimal degrees kept in the output (about 11 m)

const zip = fs.readFileSync(SRC);
const sha = crypto.createHash('sha256').update(zip).digest('hex');
if (sha !== SRC_SHA256) throw new Error('Unexpected source archive: ' + sha);

// Minimal ZIP reader (central directory, stored or deflated entries).
function unzip(buf, suffix) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip archive');
  let o = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    const method = buf.readUInt16LE(o + 10), size = buf.readUInt32LE(o + 20);
    const nameLen = buf.readUInt16LE(o + 28), extra = buf.readUInt16LE(o + 30), comment = buf.readUInt16LE(o + 32);
    const local = buf.readUInt32LE(o + 42), name = buf.toString('utf8', o + 46, o + 46 + nameLen);
    if (name.endsWith(suffix)) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const body = buf.subarray(start, start + size);
      return method === 0 ? body : zlib.inflateRawSync(body);
    }
    o += 46 + nameLen + extra + comment;
  }
  throw new Error('Missing in archive: ' + suffix);
}
// Polygon shapefile -> one array of rings per record.
function readPolygons(buf) {
  const out = [];
  for (let o = 100; o < buf.length;) {
    const len = buf.readInt32BE(o + 4) * 2, r = o + 8;
    o = r + len;
    if (buf.readInt32LE(r) !== 5) { out.push([]); continue; }
    const parts = buf.readInt32LE(r + 36), total = buf.readInt32LE(r + 40), base = r + 44 + parts * 4, rings = [];
    for (let i = 0; i < parts; i++) {
      const from = buf.readInt32LE(r + 44 + i * 4), to = i + 1 < parts ? buf.readInt32LE(r + 48 + i * 4) : total, ring = [];
      for (let j = from; j < to; j++) ring.push([buf.readDoubleLE(base + j * 16), buf.readDoubleLE(base + j * 16 + 8)]);
      rings.push(ring);
    }
    out.push(rings);
  }
  return out;
}
// One dBASE column as trimmed strings.
function readColumn(buf, column) {
  const count = buf.readUInt32LE(4), headerLen = buf.readUInt16LE(8), recordLen = buf.readUInt16LE(10);
  let offset = 1, width = 0;
  for (let o = 32; buf[o] !== 0x0d; o += 32) {
    const name = buf.toString('latin1', o, o + 11).replace(/\0.*$/, '');
    if (name === column) { width = buf[o + 16]; break; }
    offset += buf[o + 16];
  }
  if (!width) throw new Error('Missing column: ' + column);
  const out = [];
  for (let i = 0; i < count; i++) out.push(buf.toString('latin1', headerLen + i * recordLen + offset, headerLen + i * recordLen + offset + width).trim());
  return out;
}

const key = (p) => p[0] + ',' + p[1];

// Directed edges of every municipality ring, labelled with the prefecture
// (column "nam"). An edge whose reverse belongs to another prefecture is a
// prefecture border, one whose reverse is in the same prefecture is dropped,
// and an edge without a reverse is coastline.
const records = readPolygons(unzip(zip, 'polbnda_jpn.shp'));
const names = readColumn(unzip(zip, 'polbnda_jpn.dbf'), 'nam');
if (records.length !== names.length) throw new Error('Shape and attribute counts differ');
if (new Set(names).size !== 47) throw new Error('Expected 47 prefectures');
const edges = new Map();
records.forEach((rings, n) => {
  for (const ring of rings) for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1];
    if (a[0] === b[0] && a[1] === b[1]) continue;
    edges.set(key(a) + '>' + key(b), { a, b, id: names[n] });
  }
});
const coast = [], border = [];
for (const [k, e] of edges) {
  const reverse = edges.get(key(e.b) + '>' + key(e.a));
  if (!reverse) coast.push(e);
  else if (reverse.id !== e.id && e.id < reverse.id) border.push(e);
}

// Chain edges into polylines. Coast edges are directed and close into loops.
function chain(list, directed) {
  const from = new Map();
  const add = (k, v) => { if (!from.has(k)) from.set(k, []); from.get(k).push(v); };
  list.forEach((e, i) => { add(key(e.a), { i, to: e.b }); if (!directed) add(key(e.b), { i, to: e.a }); });
  const used = new Uint8Array(list.length), lines = [];
  const next = (p) => (from.get(key(p)) || []).find((c) => !used[c.i]);
  const degree = (p) => (from.get(key(p)) || []).length;
  const walk = (start) => {
    const line = [start];
    let step;
    while ((step = next(line[line.length - 1]))) {
      used[step.i] = 1; line.push(step.to);
      if (!directed && degree(step.to) !== 2) break;
    }
    return line;
  };
  if (!directed) {
    // Start at junctions and line ends first so borders are not cut mid-way.
    for (const e of list) for (const p of [e.a, e.b]) if (degree(p) !== 2) while (next(p)) lines.push(walk(p));
  }
  list.forEach((e, i) => { if (!used[i]) lines.push(walk(e.a)); });
  return lines;
}
const loops = chain(coast, true);
for (const l of loops) if (key(l[0]) !== key(l[l.length - 1])) throw new Error('Open coastline loop');
const borders = chain(border, false);

// Spherical polygon area in km2 (absolute value).
function areaKm2(ring) {
  const R = 6371, rad = Math.PI / 180;
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i], b = ring[i + 1];
    sum += (b[0] - a[0]) * rad * (2 + Math.sin(a[1] * rad) + Math.sin(b[1] * rad));
  }
  return Math.abs(sum * R * R / 2);
}
const round = (line) => {
  const out = [];
  for (const p of line) {
    const q = [+p[0].toFixed(PRECISION), +p[1].toFixed(PRECISION)];
    const last = out[out.length - 1];
    if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
  }
  return out;
};
// Douglas-Peucker on an open line, distances in km on a local flat grid.
function simplify(line) {
  if (line.length < 3) return line;
  const rad = Math.PI / 180, kx = 111.32 * Math.cos(line[0][1] * rad), ky = 110.57;
  const keep = new Uint8Array(line.length), stack = [[0, line.length - 1]];
  keep[0] = keep[line.length - 1] = 1;
  while (stack.length) {
    const [i, j] = stack.pop();
    const ax = line[i][0] * kx, ay = line[i][1] * ky, dx = line[j][0] * kx - ax, dy = line[j][1] * ky - ay;
    const len2 = dx * dx + dy * dy;
    let worst = 0, at = -1;
    for (let m = i + 1; m < j; m++) {
      const px = line[m][0] * kx - ax, py = line[m][1] * ky - ay;
      const t = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > worst) { worst = d; at = m; }
    }
    if (worst > TOLERANCE_KM) { keep[at] = 1; stack.push([i, at], [at, j]); }
  }
  return line.filter((_, i) => keep[i]);
}
// Closed loop: cut at the points where prefecture borders meet the coast (so
// borders still end on the coastline) and simplify each piece.
const anchors = new Set();
for (const l of borders) { anchors.add(key(l[0])); anchors.add(key(l[l.length - 1])); }
function simplifyLoop(loop) {
  const ring = loop.slice(0, -1), cuts = [];
  ring.forEach((p, i) => { if (anchors.has(key(p))) cuts.push(i); });
  if (cuts.length < 2) {
    const first = cuts.length ? cuts[0] : 0;
    let far = first, best = -1;
    ring.forEach((p, i) => { const d = Math.hypot(p[0] - ring[first][0], p[1] - ring[first][1]); if (d > best) { best = d; far = i; } });
    cuts.length = 0; cuts.push(Math.min(first, far), Math.max(first, far));
  }
  const out = [];
  cuts.forEach((from, n) => {
    const to = cuts[(n + 1) % cuts.length], piece = [];
    for (let i = from; ; i = (i + 1) % ring.length) { piece.push(ring[i]); if (i === to && piece.length > 1) break; }
    simplify(piece).forEach((p, j) => { if (j > 0) out.push(p); });
  });
  out.unshift(out[out.length - 1]);
  return out;
}
const land = loops.map((l) => ({ ring: l, area: areaKm2(l) }))
  .filter((l) => l.area >= MIN_ISLAND_KM2)
  .sort((a, b) => b.area - a.area);
const result = {
  source: 'Global Map Japan version 2.1, boundary layer (Geospatial Information Authority of Japan), processed',
  sourceUrl: SRC_URL,
  sourceSha256: SRC_SHA256,
  minIslandKm2: MIN_ISLAND_KM2,
  toleranceKm: TOLERANCE_KM,
  coreCount: land.filter((l) => l.area >= CORE_KM2).length,
  rings: land.map((l) => round(simplifyLoop(l.ring))),
  borders: borders.map((l) => round(simplify(l))).filter((l) => l.length > 1),
};
fs.writeFileSync(OUT, JSON.stringify(result));
const points = (lines) => lines.reduce((s, l) => s + l.length, 0);
console.log(JSON.stringify({
  loops: loops.length, kept: result.rings.length, core: result.coreCount,
  landPoints: points(result.rings), borders: result.borders.length, borderPoints: points(result.borders),
  largestKm2: land.slice(0, 6).map((l) => Math.round(l.area)), bytes: fs.statSync(OUT).size,
}));
