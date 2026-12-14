'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../js/core.js');

const root = path.join(__dirname, '..');
const japan = JSON.parse(fs.readFileSync(path.join(root, 'data/japan.json'), 'utf8'));
const sample = fs.readFileSync(path.join(root, 'data/sample.csv'), 'utf8');
const code = (raw) => C.resolvePrefecture(raw).prefecture?.code;
const reason = (raw) => C.resolvePrefecture(raw).reason;

test('prefecture table has 47 entries in JIS order', () => {
  assert.equal(C.PREFECTURES.length, 47);
  assert.equal(C.PREFECTURES[12].full, '東京都');
  assert.equal(C.PREFECTURES[12].name, '東京');
  assert.equal(C.PREFECTURES[0].name, '北海道');
  assert.equal(C.PREFECTURES[46].id, '47');
});

test('check digit matches published local government codes', () => {
  // 北海道 010006, 東京都 130001, 大阪府 270008, 沖縄県 470007
  for (const full of ['010006', '130001', '270008', '470007']) assert.equal(C.checkDigit(full.slice(0, 5)), +full[5]);
});

test('names, JIS codes and local government codes resolve to the same prefecture', () => {
  for (const raw of ['東京', '東京都', 'Tokyo', '13', '１３', '130001', '13000']) assert.equal(code(raw), 13, raw);
  assert.equal(code('1'), 1);
  assert.equal(code('01'), 1);
  assert.equal(code('10006'), 1, 'leading zero lost in a spreadsheet');
  assert.equal(code('010006'), 1);
});

test('codes that are not prefectures are rejected with a reason', () => {
  assert.equal(reason('48'), 'code-out-of-range');
  assert.equal(reason('0'), 'code-out-of-range');
  assert.equal(reason('131016'), 'municipality-code');
  assert.equal(reason('130002'), 'check-digit');
  assert.equal(C.resolvePrefecture('130002').expected, '130001');
  assert.equal(reason('13101'), 'not-prefecture-code');
  assert.equal(reason('990000'), 'unknown-code');
  assert.equal(reason('江戸'), 'unknown-name');
});

// Test-only reader for simple comma separated text without quotes.
const rowsOf = (text) => C.cleanRows(text.split(/\r?\n/).map((line) => line.split(',')));

test('rows are cleaned: BOM, spaces and blank rows', () => {
  assert.deepEqual(C.cleanRows([['\uFEFFa', ' b '], ['', ''], ['x', null]]), [['a', 'b'], ['x', '']]);
});

test('units are read from brackets in the header', () => {
  assert.deepEqual(C.splitUnit('コスト（円）'), { name: 'コスト', unit: '円' });
  assert.deepEqual(C.splitUnit('time (min)'), { name: 'time', unit: 'min' });
  assert.deepEqual(C.splitUnit('値'), { name: '値', unit: '' });
});

test('long table: several value columns, blanks and dashes are missing', () => {
  const t = C.parseTable([['起点', '行き先', '鉄道（分）', '航空（分）'], ['東京', '大阪', '150', '-'], ['13', '福岡', '1,200', ''], ['東京', '東京', '1', '1']]);
  assert.equal(t.matrix, false);
  assert.deepEqual(t.columns, [{ name: '鉄道', unit: '分', index: 2 }, { name: '航空', unit: '分', index: 3 }]);
  assert.deepEqual(t.od.get(13).get(27), [150, NaN]);
  assert.deepEqual(t.od.get(13).get(40), [1200, NaN]);
  assert.equal(t.od.get(13).has(13), false, 'origin to itself is dropped');
});

test('matrix table: rows are origins', () => {
  const t = C.parseTable(rowsOf(',東京,大阪,福岡\n東京,,150,300\n大阪,155,,170'));
  assert.equal(t.matrix, true);
  assert.equal(t.columns.length, 1);
  assert.deepEqual(t.od.get(13).get(40), [300]);
  assert.deepEqual(t.od.get(27).get(13), [155]);
  assert.equal(t.od.has(40), false);
});

test('table errors carry a code', () => {
  const codeOf = (text) => { try { C.parseTable(rowsOf(text)); } catch (e) { return e.code; } };
  assert.equal(codeOf('起点,行き先,値'), 'too-few-rows');
  assert.equal(codeOf('起点,行き先\n東京,大阪'), 'too-few-columns');
  assert.equal(codeOf('起点,行き先,値\n東京,江戸,3'), 'unknown-prefecture');
  assert.equal(codeOf('起点,行き先,値\n東京,東京,3'), 'no-values');
});

test('projection: distance and bearing from the origin', () => {
  const tokyo = C.PREFECTURES[12], osaka = C.PREFECTURES[26], sapporo = C.PREFECTURES[0];
  assert.deepEqual(C.project(tokyo.lat, tokyo.lon, tokyo), [0, 0]);
  const [ox, oy] = C.project(osaka.lat, osaka.lon, tokyo);
  assert.ok(Math.abs(Math.hypot(ox, oy) - 396) < 6, 'Tokyo-Osaka is about 396 km');
  assert.ok(ox < 0 && oy > 0, 'Osaka is west and south of Tokyo (y grows downward)');
  const [sx, sy] = C.project(sapporo.lat, sapporo.lon, tokyo);
  assert.ok(sy < 0 && Math.abs(Math.hypot(sx, sy) - 831) < 10, 'Sapporo is about 831 km north');
});

test('map data: closed rings, main islands first', () => {
  assert.equal(japan.coreCount, 7); // Honshu, Hokkaido, Kyushu, Shikoku, Etorofu, Kunashiri, Okinawa
  for (const ring of japan.rings) assert.deepEqual(ring[0], ring[ring.length - 1]);
  const shapes = C.prepareShapes(japan);
  assert.equal(shapes.filter((s) => s.core).length, 7);
  assert.equal(shapes.filter((s) => s.border).length, japan.borders.length);
});

const table = C.parseTable(rowsOf(sample));
const shapes = C.prepareShapes(japan);
const run = (originCode, columnIndex, smoothingKm) => C.compute({ shapes, od: table.od, originCode, columnIndex, smoothingKm });

test('sample table: 47 origins and four value columns in minutes', () => {
  assert.equal(table.od.size, 47);
  assert.deepEqual(table.columns.map((c) => c.unit), ['分', '分', '分', '分']);
});

test('without smoothing the map distance equals the value at one scale', () => {
  const r = run(13, 0, 0);
  assert.equal(r.origin.code, 13);
  let sumR = 0, sumWarped = 0;
  for (const p of r.active) {
    assert.ok(Math.abs(p.r * p.sm - r.k * p.v) < 1e-6, p.prefecture.name);
    sumR += p.r; sumWarped += p.r * p.sm;
  }
  assert.ok(Math.abs(sumR - sumWarped) < 1e-6, 'total distance is preserved');
  assert.equal(r.error.max, 0);
  // 東京と同じ大都市圏の3県は値がない
  for (const c of [11, 12, 14]) assert.equal(r.active.some((p) => p.code === c), false);
  assert.equal(r.points.length, 46);
});

test('warping keeps the bearing of every destination', () => {
  const r = run(27, 1, 0);
  for (const p of r.active) {
    const before = Math.atan2(p.y, p.x), after = Math.atan2(p.y * p.sm, p.x * p.sm);
    assert.ok(Math.abs(before - after) < 1e-12);
  }
});

test('smoothing trades exact distances for a gentler field', () => {
  const exact = run(13, 0, 0), smooth = run(13, 0, 200);
  assert.ok(smooth.error.mean > 0 && smooth.error.max >= smooth.error.mean);
  assert.ok(smooth.error.at);
  const spread = (r) => Math.max(...r.active.map((p) => p.sm)) - Math.min(...r.active.map((p) => p.sm));
  assert.ok(spread(smooth) < spread(exact));
  assert.ok(smooth.fold <= exact.fold);
});

test('the view contains every main island and destination, before and after', () => {
  for (const origin of [1, 13, 27, 47]) for (const column of [0, 3]) {
    let r;
    try { r = run(origin, column, 0); } catch (e) { assert.equal(e.code, 'no-positive-values'); continue; }
    const b = r.bounds;
    const inside = (x, y) => x >= b.x0 - 1e-9 && x <= b.x1 + 1e-9 && y >= b.y0 - 1e-9 && y <= b.y1 + 1e-9;
    for (const s of r.shapes) if (s.core) s.xy.forEach((q, i) => assert.ok(inside(q[0], q[1]) && inside(q[0] * s.s[i], q[1] * s.s[i])));
    for (const p of r.active) assert.ok(inside(p.x, p.y) && inside(p.x * p.sm, p.y * p.sm));
  }
});

test('a column without positive values is an error', () => {
  const t = C.parseTable(rowsOf('起点,行き先,値\n東京,大阪,0\n東京,福岡,-3'));
  assert.throws(() => C.compute({ shapes, od: t.od, originCode: 13, columnIndex: 0, smoothingKm: 0 }), (e) => e.code === 'no-positive-values');
  assert.throws(() => C.compute({ shapes, od: t.od, originCode: 99, columnIndex: 0, smoothingKm: 0 }), (e) => e.code === 'unknown-origin');
});

test('ring steps and number formats', () => {
  assert.equal(C.niceStep(47, '分'), 60);
  assert.equal(C.niceStep(47, ''), 50);
  assert.equal(C.niceStep(0.003, ''), 0.005);
  assert.equal(C.formatNumber(1200000, 'ja'), '1,200,000');
  assert.equal(C.formatNumber(0.004, 'ja'), '0.004');
  assert.equal(C.formatNumber(12.345, 'en'), '12.3');
});

test('colours: blue when closer, vermilion when farther, grey at the average', () => {
  assert.equal(C.colorFor(1), C.COLORS.mid);
  assert.equal(C.colorFor(0.1), C.COLORS.near);
  assert.equal(C.colorFor(10), C.COLORS.far);
});

test('settings spec is version 1 with the planned fields', () => {
  assert.equal(C.SETTINGS_SPEC.version, 1);
  assert.equal(C.SETTINGS_SPEC.chartType, 'distance-cartogram');
  assert.deepEqual(Object.keys(C.SETTINGS_SPEC.fields).sort(), ['annotateSource', 'annotateSourceUrl', 'annotateTitle', 'destinationColumn', 'legendPosition', 'origin', 'originColumn', 'showBorders', 'showDots', 'showGhost', 'showLabels', 'smoothingKm', 'units', 'valueColumn', 'view']);
  assert.deepEqual(C.MAP_SCOPES, ['japan']);
});

test('long table: origin and destination columns can be chosen', () => {
  const rows = [['値（円）', '行き先', '起点'], ['150', '大阪', '東京'], ['300', '福岡', '東京']];
  const t = C.parseTable(rows, { originIndex: 2, destinationIndex: 1 });
  assert.deepEqual(t.columns, [{ name: '値', unit: '円', index: 0 }]);
  assert.deepEqual(t.od.get(13).get(27), [150]);
  assert.equal(t.originIndex, 2);
  // Without a usable choice, the first two columns that hold prefectures are used.
  const guessed = C.parseTable(rows);
  assert.deepEqual([guessed.originIndex, guessed.destinationIndex], [2, 1]); // the header 行き先 marks the destination
  assert.deepEqual(C.parseTable([['v', 'a', 'b'], ['9', '東京', '大阪']]).originIndex, 1);
  assert.equal(C.parseTable([['起点', '行き先', '値'], ['東京', '大阪', '1']], { originIndex: 9, destinationIndex: 0 }).destinationIndex, 1);
});
