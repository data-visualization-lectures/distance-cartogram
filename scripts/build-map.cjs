// Builds data/japan.json (land outlines + prefecture borders) from the
// Natural Earth topology in data/source/japan.topojson.
// Usage: node scripts/build-map.cjs
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'data/source/japan.topojson');
const OUT = path.join(ROOT, 'data/japan.json');
const SRC_SHA256 = '74c3921769f0071d02848c31ed42c25aa86cae52d85ec9d354c054fa11171866';
const MIN_ISLAND_KM2 = 20;   // smaller islands are not drawn
const CORE_KM2 = 1000;       // islands that must always stay inside the view
const PRECISION = 4;         // decimal degrees kept in the output (about 11 m)

const raw = fs.readFileSync(SRC);
const sha = crypto.createHash('sha256').update(raw).digest('hex');
if (sha !== SRC_SHA256) throw new Error('Unexpected source topology: ' + sha);
const topo = JSON.parse(raw);
if (topo.transform) throw new Error('Quantized topology is not supported');

const key = (p) => p[0] + ',' + p[1];
const arcOf = (i) => (i >= 0 ? topo.arcs[i] : topo.arcs[~i].slice().reverse());
const ringOf = (arcs) => {
  const out = [];
  arcs.forEach((a, n) => arcOf(a).forEach((p, j) => { if (n === 0 || j > 0) out.push(p); }));
  return out;
};

// Directed edges of every prefecture ring. An edge whose reverse belongs to
// another prefecture is an inland border; the rest is coastline.
const edges = new Map();
const geometries = topo.objects.japan.geometries;
if (geometries.length !== 47) throw new Error('Expected 47 prefectures');
for (const g of geometries) {
  const polygons = g.type === 'MultiPolygon' ? g.arcs : [g.arcs];
  for (const polygon of polygons) for (const arcs of polygon) {
    const ring = ringOf(arcs);
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i], b = ring[i + 1];
      if (a[0] === b[0] && a[1] === b[1]) continue;
      edges.set(key(a) + '>' + key(b), { a, b, id: g.properties.id });
    }
  }
}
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
const land = loops.map((l) => ({ ring: l, area: areaKm2(l) }))
  .filter((l) => l.area >= MIN_ISLAND_KM2)
  .sort((a, b) => b.area - a.area);
const result = {
  source: 'Natural Earth 1:10m Admin 1 States/Provinces 5.1.1 (public domain)',
  sourceSha256: SRC_SHA256,
  minIslandKm2: MIN_ISLAND_KM2,
  coreCount: land.filter((l) => l.area >= CORE_KM2).length,
  rings: land.map((l) => round(l.ring)),
  borders: borders.map(round).filter((l) => l.length > 1),
};
fs.writeFileSync(OUT, JSON.stringify(result));
const points = (lines) => lines.reduce((s, l) => s + l.length, 0);
console.log(JSON.stringify({
  loops: loops.length, kept: result.rings.length, core: result.coreCount,
  landPoints: points(result.rings), borders: result.borders.length, borderPoints: points(result.borders),
  largestKm2: land.slice(0, 6).map((l) => Math.round(l.area)), bytes: fs.statSync(OUT).size,
}));
