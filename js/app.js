// Distance cartogram: the chart and its viewer controls, shared by the editor
// (index.html) and the public page (share.html), plus the editor's sidebar,
// project save/load and export.
(async function () {
  'use strict';

  const C = window.DistanceCartogramCore;
  const $ = (id) => document.getElementById(id);
  const lang = window.DatavizLocale ? window.DatavizLocale.resolve() : 'ja';
  const en = lang === 'en';
  const t = (ja, english) => (en ? english : ja);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const TOOL_CONFIG = {
    appName: 'distance-cartogram',
    title: 'Distance Cartogram',
    gaId: 'G-7NYMBRBRWZ', // the editor's page views are sent by the shared auth client; share.html sends its own
    exportName: 'distance-cartogram',
    shareTable: 'distance_cartogram_shares',
    publishFunction: 'publish-distance-cartogram-share',
    publicShareOrigin: 'https://distance-cartogram.dataviz.jp',
  };
  const toolTitle = () => t('距離カルトグラム', TOOL_CONFIG.title);

  // The editor has the setting sidebar; the public page does not.
  const EDITOR = !!document.getElementById('dvz-sidebar');
  const shareShell = EDITOR ? null : window.DVZShareShell;
  const shareUi = shareShell ? shareShell.createUi({ lang, contentDisplay: 'block' }) : null;

  // Chart colours. Labels follow the shared rule: dark text over a white halo.
  const INK = '#111827', HALO = '#ffffff', MUTED = '#6b7280', RING = '#d1d5db', LAND = '#f3f4f6';

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) node.setAttribute(k, v);
    if (text != null) node.textContent = text;
    return node;
  }
  function svgEl(tag, attrs, parent) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function showError(message) {
    if (shareUi) { shareUi.showError(message); hideTooltip(); return; }
    $('dvz-loading').hidden = true;
    $('wrapper').setAttribute('hidden', ''); // SVG elements have no hidden property
    $('dvz-error').textContent = message;
    $('dvz-error').hidden = false;
    hideTooltip();
  }
  function clearError() {
    if (shareUi) { shareUi.showContent(); $('wrapper').removeAttribute('hidden'); return; }
    $('dvz-error').hidden = true;
    $('wrapper').removeAttribute('hidden');
  }

  const missing = [['DistanceCartogramCore', 'js/core.js'], ['DVZSettingsCompat', 'settings-compat.v1.js'], [EDITOR ? 'DVZSettingSidebar' : 'DVZShareShell', EDITOR ? 'dvz-setting-sidebar.v1.js' : 'dvz-share-shell.v1.js'], [EDITOR ? 'd3' : 'DVZSettingsCompat', 'd3-dsv']]
    .filter(([name]) => !window[name]);
  if (missing.length) {
    showError(t('必要なスクリプトを読み込めませんでした: ', 'Required scripts could not load: ') + missing.map((m) => m[1]).join(', '));
    return;
  }

  const prefName = (p) => (en ? p.en : p.name);
  const fmt = (v) => C.formatNumber(v, lang);

  // Messages for errors raised by the core.
  function errorMessage(error) {
    const d = error.detail || {};
    const reason = (p) => {
      const raw = p.raw;
      switch (p.reason) {
        case 'code-out-of-range': return t(`「${raw}」は都道府県コード（1〜47）の範囲の外です。`, `"${raw}" is outside the prefecture codes 1-47.`);
        case 'not-prefecture-code': return t(`「${raw}」は都道府県のコードではありません（市区町村のコードは使えません）。`, `"${raw}" is not a prefecture code (municipality codes are not supported).`);
        case 'municipality-code': return t(`「${raw}」は市区町村などのコードです。都道府県のコード（3〜5桁目が000）を使ってください。`, `"${raw}" is a municipality code. Use a prefecture code (digits 3-5 are 000).`);
        case 'unknown-code': return t(`「${raw}」に当たる都道府県がありません。`, `No prefecture has the code "${raw}".`);
        case 'check-digit': return t(`「${raw}」は検査数字が合いません（${p.prefecture.full}は ${p.expected}）。`, `"${raw}" has a wrong check digit (${p.prefecture.en} is ${p.expected}).`);
        default: return t(`「${raw}」に当たる都道府県が見つかりません。`, `No prefecture matches "${raw}".`);
      }
    };
    switch (error.code) {
      case 'too-few-rows': return t('見出しのほかに1行以上が必要です。', 'The table needs at least one row below the header.');
      case 'too-few-columns': return t('列は「起点, 行き先, 値」の3つ以上が必要です。', 'The table needs at least three columns: origin, destination, value.');
      case 'unknown-prefecture': return d.problems.map(reason).join(' ');
      case 'no-values': return t('読み取れる値がありません。', 'No values could be read.');
      case 'no-positive-values': return t('この起点と列には、0より大きい値を持つ行き先がありません。', 'This origin and column have no destination with a value above 0.');
      default: return error.message || String(error);
    }
  }

  // ---- State ---------------------------------------------------------------

  const state = {
    shapes: [],
    table: null,          // { columns, od, matrix }
    rows: [],             // raw rows as loaded (header first)
    datasetName: '',
    sourceType: 'sample', // sample | upload | url | project
    titleMode: 'auto',    // auto: the title follows the dataset name
    sourceMode: 'auto',   // auto: the source follows the sample's metadata
    projectLoadStarted: false,
    projectId: null,      // saved project this editor would overwrite
    projectName: null,
    settings: window.DVZSettingsCompat.normalize({}, C.SETTINGS_SPEC).settings,
    result: null,         // output of C.compute
    progress: 1,          // 0 = original map, 1 = warped
    selected: null,       // prefecture code pinned by a click
    positions: [],        // screen positions of the drawn destinations
  };
  let animationFrame = 0;
  let markMapReady;
  const mapReady = new Promise((resolve) => { markMapReady = resolve; }); // a project can arrive before the map

  const columnIndex = () => {
    const i = state.table.columns.findIndex((c) => c.name === state.settings.valueColumn);
    return i < 0 ? 0 : i;
  };
  const currentColumn = () => state.table.columns[columnIndex()];
  const currentUnit = () => {
    const column = currentColumn();
    const saved = state.settings.units[column.name];
    return typeof saved === 'string' ? saved : column.unit;
  };
  const columnLabel = (column) => column.name || t('値', 'Value');
  const originCode = () => +state.settings.origin;

  function getSettings() {
    return { ...state.settings, units: { ...state.settings.units } };
  }

  // Applies settings to the state and the form controls, then redraws.
  function applySettings(next) {
    state.settings = window.DVZSettingsCompat.normalize({ settings: next }, C.SETTINGS_SPEC).settings;
    if (state.table) {
      const origins = [...state.table.od.keys()].sort((a, b) => a - b);
      if (!state.table.od.has(originCode())) state.settings.origin = String(state.table.od.has(13) ? 13 : origins[0]).padStart(2, '0');
      state.settings.valueColumn = currentColumn().name;
    }
    if (!animationFrame) state.progress = state.settings.view === 'warped' ? 1 : 0;
    syncControls();
    update();
  }

  // ---- Chart ---------------------------------------------------------------

  function recompute() {
    state.result = C.compute({
      shapes: state.shapes,
      od: state.table.od,
      originCode: originCode(),
      columnIndex: columnIndex(),
      smoothingKm: state.settings.smoothingKm,
    });
  }

  function update() {
    if (!state.table) return;
    try {
      recompute();
      clearError();
      draw();
    } catch (error) {
      state.result = null;
      showError(error instanceof C.CoreError ? errorMessage(error) : String(error.message || error));
    }
    renderNotes();
    renderAnnotations();
  }

  function draw() {
    const r = state.result;
    if (!r) return;
    const svg = $('wrapper'), box = $('chart-container');
    const W = Math.max(280, box.clientWidth), H = Math.max(240, box.clientHeight);
    const progress = state.progress, s = state.settings, unit = currentUnit();
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('xmlns', SVG_NS);
    svg.setAttribute('font-family', '"Noto Sans JP", system-ui, -apple-system, "Hiragino Sans", sans-serif');
    svg.setAttribute('aria-label', t(`${prefName(r.origin)}を起点とする距離カルトグラム`, `Distance cartogram from ${prefName(r.origin)}`));
    while (svg.firstChild) svg.removeChild(svg.firstChild);

    const b = r.bounds, pad = W < 500 ? 22 : 34;
    const S = Math.min((W - 2 * pad) / (b.x1 - b.x0), (H - 2 * pad) / (b.y1 - b.y0));
    const ox = (W - (b.x1 - b.x0) * S) / 2 - b.x0 * S, oy = (H - (b.y1 - b.y0) * S) / 2 - b.y0 * S;
    const place = (x, y, scale, at) => { const f = 1 + at * (scale - 1); return [ox + x * f * S, oy + y * f * S]; };
    const pathOf = (shape, at) => {
      let d = '';
      for (let i = 0; i < shape.xy.length; i++) {
        const q = shape.xy[i], f = 1 + at * (shape.s[i] - 1);
        d += (i ? 'L' : 'M') + (ox + q[0] * f * S).toFixed(1) + ',' + (oy + q[1] * f * S).toFixed(1);
      }
      return d + (shape.closed ? 'Z' : '');
    };

    svgEl('rect', { width: W, height: H, fill: '#ffffff' }, svg);

    // Land and prefecture borders
    let land = '', borders = '';
    // An island smaller than about 2 px would vanish, so it gets a dot of a minimum size.
    const MIN_ISLAND_PX = 2, specks = [];
    const speckOf = (shape, at) => {
      if (shape.xy.length > 40) return null;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < shape.xy.length; i++) {
        const q = shape.xy[i], f = 1 + at * (shape.s[i] - 1), x = ox + q[0] * f * S, y = oy + q[1] * f * S;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      return Math.max(x1 - x0, y1 - y0) < MIN_ISLAND_PX ? [(x0 + x1) / 2, (y0 + y1) / 2] : null;
    };
    for (const shape of r.shapes) {
      if (shape.border) { borders += pathOf(shape, progress); continue; }
      const speck = speckOf(shape, progress);
      if (speck) specks.push(speck); else land += pathOf(shape, progress);
    }
    svgEl('path', { d: land, fill: LAND, stroke: MUTED, 'stroke-width': 0.8, 'stroke-linejoin': 'round' }, svg);
    if (specks.length) svgEl('path', { d: specks.map((c) => `M${c[0].toFixed(1)},${c[1].toFixed(1)}h0`).join(''), fill: 'none', stroke: MUTED, 'stroke-width': MIN_ISLAND_PX, 'stroke-linecap': 'round', class: 'map-specks' }, svg);
    if (s.showBorders && borders) svgEl('path', { d: borders, fill: 'none', stroke: MUTED, 'stroke-width': 0.7, 'stroke-linejoin': 'round', opacity: 0.6 }, svg);
    if (s.showGhost && progress > 0.02) {
      let ghost = '';
      for (const shape of r.shapes) if (!shape.border) ghost += pathOf(shape, 0);
      svgEl('path', { d: ghost, fill: 'none', stroke: MUTED, 'stroke-width': 0.7, 'stroke-dasharray': '2 3', opacity: Math.min(1, progress * 2) * 0.7 }, svg);
    }

    // Distance rings: kilometres on the original map, values on the warped one.
    const ring = (radius, label, opacity) => {
      if (opacity < 0.03 || radius < 12) return;
      svgEl('circle', { cx: ox, cy: oy, r: radius, fill: 'none', stroke: RING, 'stroke-width': 1, opacity }, svg);
      const lx = ox + radius * Math.SQRT1_2, ly = oy + radius * Math.SQRT1_2;
      if (lx < W - 30 && ly < H - 8) {
        svgEl('text', { x: lx + 3, y: ly + 11, 'font-size': 11, fill: MUTED, opacity, stroke: HALO, 'stroke-width': 3, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, svg).textContent = label;
      }
    };
    const kmStep = C.niceStep(r.maxR / 4.5, 'km'), valueStep = C.niceStep(r.maxV / 4.5, unit);
    for (let d = kmStep; d <= r.maxR * 1.3; d += kmStep) ring(d * S, fmt(d) + ' km', 1 - progress);
    for (let v = valueStep; v <= r.maxV * 1.3; v += valueStep) ring(r.k * v * S, fmt(v) + (unit ? ' ' + unit : ''), progress);

    // Destinations, with a short line from where each one started.
    const positions = r.active.map((p) => ({ p, c: place(p.x, p.y, p.sm, progress), c0: [ox + p.x * S, oy + p.y * S], color: C.colorFor(p.s) }));
    if (s.showDots && progress > 0.02) {
      for (const q of positions) {
        if (Math.hypot(q.c[0] - q.c0[0], q.c[1] - q.c0[1]) < 4) continue;
        svgEl('line', { x1: q.c0[0], y1: q.c0[1], x2: q.c[0], y2: q.c[1], stroke: q.color, 'stroke-width': 1.5, opacity: 0.55, 'stroke-linecap': 'round' }, svg);
        svgEl('circle', { cx: q.c0[0], cy: q.c0[1], r: 2, fill: HALO, stroke: q.color, 'stroke-width': 1 }, svg);
      }
    }
    if (s.showDots) {
      for (const q of positions) svgEl('circle', { cx: q.c[0], cy: q.c[1], r: q.p.code === state.selected ? 7 : 5, fill: q.color, stroke: HALO, 'stroke-width': 2 }, svg);
    }
    svgEl('rect', { x: ox - 5, y: oy - 5, width: 10, height: 10, fill: INK, stroke: HALO, 'stroke-width': 2 }, svg);

    // Labels. One that would cover a dot or another label is left out.
    if (s.showLabels) {
      const boxes = positions.map((q) => [q.c[0] - 7, q.c[1] - 7, q.c[0] + 7, q.c[1] + 7]);
      boxes.push([ox - 8, oy - 8, ox + 8, oy + 8]);
      const blocked = (B) => B[0] < 2 || B[2] > W - 2 || B[1] < 2 || B[3] > H - 2 || boxes.some((o) => B[0] < o[2] && B[2] > o[0] && B[1] < o[3] && B[3] > o[1]);
      const size = W < 500 ? 11 : 12;
      const label = (name, x, y, always) => {
        const width = [...name].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? size : size * 0.6), 0) + 2, height = size + 2;
        for (const [dx, dy, anchor] of [[9, 4, 'start'], [-9, 4, 'end'], [0, -10, 'middle'], [0, size + 8, 'middle']]) {
          const xx = x + dx, yy = y + dy, left = anchor === 'start' ? xx : anchor === 'end' ? xx - width : xx - width / 2;
          const B = [left, yy - height + 2, left + width, yy + 3];
          if (always || !blocked(B)) {
            boxes.push(B);
            svgEl('text', { x: xx, y: yy, 'font-size': size, 'text-anchor': anchor, fill: INK, stroke: HALO, 'stroke-width': 3, 'paint-order': 'stroke', 'stroke-linejoin': 'round', 'font-weight': always ? 700 : 400 }, svg).textContent = name;
            return;
          }
        }
      };
      label(prefName(r.origin), ox, oy, true);
      // The selected place first, then the places that moved the most.
      const order = positions.slice().sort((a, c) => (c.p.code === state.selected) - (a.p.code === state.selected) || Math.abs(Math.log(c.p.s)) - Math.abs(Math.log(a.p.s)));
      for (const q of order) label(prefName(q.p.prefecture), q.c[0], q.c[1], false);
    }

    // Legend: what the dot colours mean.
    if (s.legendPosition !== 'none' && s.showDots) {
      const rows = [[C.COLORS.near, t('平均より近づく', 'Closer than average')], [C.COLORS.mid, t('平均どおり', 'At the average')], [C.COLORS.far, t('平均より遠のく', 'Farther than average')]];
      const lw = (en ? 150 : 112), lh = rows.length * 16 + 10, [vert, side] = s.legendPosition.split('-');
      const lx = side === 'left' ? 10 : W - 10 - lw, ly = vert === 'top' ? 10 : H - 26 - lh;
      const g = svgEl('g', { class: 'map-legend', transform: `translate(${lx},${ly})` }, svg);
      svgEl('rect', { width: lw, height: lh, rx: 4, fill: HALO, 'fill-opacity': 0.85 }, g);
      rows.forEach(([color, label], i) => {
        svgEl('circle', { cx: 12, cy: 13 + i * 16, r: 4.5, fill: color, stroke: HALO, 'stroke-width': 1 }, g);
        svgEl('text', { x: 23, y: 17 + i * 16, 'font-size': 11, fill: INK }, g).textContent = label;
      });
    }

    // Map credit. Required by the terms of the source map, so it is part of the image.
    svgEl('text', { x: W - 10, y: H - 9, 'font-size': 10, 'text-anchor': 'end', fill: MUTED, stroke: HALO, 'stroke-width': 3, 'paint-order': 'stroke', 'stroke-linejoin': 'round', class: 'map-credit' }, svg)
      .textContent = t('地図：「地球地図日本」（国土地理院）を加工して作成', 'Map: based on Global Map Japan (Geospatial Information Authority of Japan), processed');

    // Hit targets
    for (const q of positions) svgEl('circle', { cx: q.c[0], cy: q.c[1], r: 16, fill: 'transparent', 'data-code': q.p.code, style: 'cursor:pointer' }, svg);
    state.positions = positions;
    if (state.selected !== null) showTooltip(state.selected, true);
  }

  // ---- Tooltip -------------------------------------------------------------

  function hideTooltip() {
    const tip = $('tooltip');
    tip.style.display = 'none';
    tip.classList.remove('is-pinned');
  }

  function showTooltip(code, pinned) {
    const q = state.positions.find((x) => x.p.code === code);
    if (!q) { hideTooltip(); return; }
    const tip = $('tooltip'), p = q.p, unit = currentUnit(), percent = Math.round((p.s - 1) * 100);
    tip.replaceChildren();
    tip.append(el('strong', {}, prefName(p.prefecture)));
    const line = (text) => tip.append(el('br'), document.createTextNode(text));
    line(`${columnLabel(currentColumn())}${t('：', ': ')}${fmt(p.v)}${unit ? ' ' + unit : ''}`);
    line(`${t('直線距離：', 'Straight distance: ')}${fmt(p.r)} km`);
    line(percent === 0 ? t('平均どおり', 'At the average') : percent < 0 ? t(`平均より ${-percent}% 近づく`, `${-percent}% closer than average`) : t(`平均より ${percent}% 遠のく`, `${percent}% farther than average`));
    if (pinned && state.table.od.has(code)) {
      const button = el('button', { type: 'button' }, t(`${prefName(p.prefecture)}を起点にする`, `Set ${prefName(p.prefecture)} as origin`));
      button.addEventListener('click', () => setOrigin(code));
      tip.append(button);
    }
    tip.classList.toggle('is-pinned', !!pinned);
    tip.style.display = 'block';
    const frame = $('wrapper').getBoundingClientRect();
    const scale = frame.width / ($('wrapper').viewBox.baseVal.width || frame.width);
    const cx = frame.left + q.c[0] * scale, cy = frame.top + q.c[1] * scale;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = cx + 12, y = cy - th - 10;
    if (x + tw > window.innerWidth - 8) x = cx - tw - 12;
    if (x < 8) x = 8;
    if (y < 8) y = cy + 14;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  $('wrapper').addEventListener('click', (event) => {
    const code = event.target.getAttribute && event.target.getAttribute('data-code');
    state.selected = code === null ? null : +code;
    if (state.selected === null) hideTooltip();
    draw();
  });
  $('wrapper').addEventListener('mousemove', (event) => {
    if (state.selected !== null || !window.matchMedia('(hover:hover)').matches) return;
    const code = event.target.getAttribute('data-code');
    if (code === null) hideTooltip(); else showTooltip(+code, false);
  });
  $('wrapper').addEventListener('mouseleave', () => { if (state.selected === null) hideTooltip(); });

  // ---- Viewer controls (#dvz-controls) --------------------------------------

  function setOrigin(code) {
    state.selected = null;
    hideTooltip();
    applySettings({ ...state.settings, origin: String(code).padStart(2, '0') });
  }

  // Moves between the original and the warped map. Only the two ends can be
  // chosen; the shapes in between are shown as the way there.
  function setView(view) {
    if (view !== 'warped') stopPlay();
    state.settings.view = view;
    syncControls();
    const to = view === 'warped' ? 1 : 0, from = state.progress;
    if (animationFrame) { cancelAnimationFrame(animationFrame); animationFrame = 0; }
    if (from === to) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { state.progress = to; draw(); return; }
    const duration = 3000 * Math.abs(to - from), start = performance.now();
    const step = (now) => {
      const u = Math.min(1, (now - start) / duration), eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
      state.progress = u < 1 ? from + (to - from) * eased : to;
      draw();
      animationFrame = u < 1 ? requestAnimationFrame(step) : 0;
    };
    animationFrame = requestAnimationFrame(step);
  }

  // Playback of the smoothing: sweeps it from where it is to the maximum, so a
  // viewer sees the exact map relax into the smoothed one.
  const SMOOTHING_MAX = C.SETTINGS_SPEC.fields.smoothingKm.max, PLAY_MS = 10000;
  let playFrame = 0;
  function syncPlay() {
    const button = $('control-play');
    if (!button) return;
    const playing = !!playFrame, label = playing ? t('一時停止', 'Pause') : t('なめらかさを再生', 'Play smoothing');
    button.innerHTML = playing
      ? '<svg aria-hidden="true" viewBox="0 0 16 16" width="12" height="12"><path fill="currentColor" d="M3 2h3.5v12H3zM9.5 2H13v12H9.5z"/></svg>'
      : '<svg aria-hidden="true" viewBox="0 0 16 16" width="12" height="12"><path fill="currentColor" d="M4 2l10 6-10 6z"/></svg>';
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  function stopPlay() {
    if (playFrame) { cancelAnimationFrame(playFrame); playFrame = 0; }
    syncPlay();
  }
  function togglePlay() {
    if (playFrame) { stopPlay(); return; }
    // Smoothing only shows on the warped map.
    if (state.settings.view !== 'warped') {
      if (animationFrame) { cancelAnimationFrame(animationFrame); animationFrame = 0; }
      state.settings.view = 'warped';
    }
    let value = state.settings.smoothingKm >= SMOOTHING_MAX ? 0 : state.settings.smoothingKm, last = performance.now();
    const step = (now) => {
      // A stalled frame (hidden tab, busy page) counts as 100 ms, so the sweep never jumps ahead.
      value = Math.min(SMOOTHING_MAX, value + Math.min(100, now - last) * SMOOTHING_MAX / PLAY_MS);
      last = now;
      playFrame = value < SMOOTHING_MAX ? requestAnimationFrame(step) : 0;
      applySettings({ ...state.settings, smoothingKm: Math.round(value) });
    };
    playFrame = requestAnimationFrame(step);
    applySettings({ ...state.settings, smoothingKm: Math.round(value) });
  }

  function buildControls() {
    const row = el('div', { class: 'dvz-controls-row' });
    const control = (labelText, child, tag) => {
      const wrap = el(tag || 'label', { class: 'dvz-control' });
      wrap.append(el('span', { class: 'dvz-control-label' }, labelText), child);
      return wrap;
    };
    const origin = el('select', { id: 'control-origin', class: 'dvz-control-select' });
    origin.addEventListener('change', () => setOrigin(+origin.value));

    const segment = el('div', { class: 'dvz-control-segment', role: 'group', 'aria-label': t('地図の切り替え', 'Map view') });
    for (const [view, text] of [['original', t('元の地図', 'Original')], ['warped', t('変形後', 'Warped')]]) {
      const button = el('button', { type: 'button', class: 'dvz-control-btn', 'data-view': view, 'aria-pressed': 'false' }, text);
      button.addEventListener('click', () => setView(view));
      segment.append(button);
    }

    const column = el('select', { id: 'control-column', class: 'dvz-control-select' });
    column.addEventListener('change', () => {
      state.selected = null;
      hideTooltip();
      applySettings({ ...state.settings, valueColumn: column.value });
    });
    const columnWrap = control(t('値', 'Value'), column);
    columnWrap.id = 'control-column-wrap';

    const play = el('button', { id: 'control-play', type: 'button', class: 'dvz-control-btn dvz-control-play' });
    play.addEventListener('click', togglePlay);
    const seek = el('input', { id: 'control-smoothingKm', type: 'range', class: 'dvz-control-seek', min: 0, max: SMOOTHING_MAX, step: 5, 'aria-label': t('補間のなめらかさ', 'Smoothing') });
    seek.addEventListener('input', () => { stopPlay(); applySettings({ ...state.settings, smoothingKm: +seek.value }); });
    const smoothing = el('div', { class: 'dvz-control-group' });
    smoothing.append(play, seek, el('output', { id: 'smoothing-value', for: 'control-smoothingKm', class: 'dvz-control-value' }));

    const layers = el('div', { class: 'dvz-control-group', role: 'group', 'aria-label': t('表示する要素', 'Layers') });
    for (const [key, text] of [['showDots', t('地点', 'Dots')], ['showLabels', t('地名', 'Names')], ['showBorders', t('県境', 'Borders')], ['showGhost', t('元の海岸線', 'Original coast')]]) {
      const input = el('input', { id: 'control-' + key, type: 'checkbox' });
      input.addEventListener('change', () => applySettings({ ...state.settings, [key]: input.checked }));
      const label = el('label', { class: 'dvz-control-check' });
      label.append(input, el('span', {}, text));
      layers.append(label);
    }

    row.append(control(t('起点', 'Origin'), origin), control(t('表示', 'View'), segment, 'div'), columnWrap,
      control(t('なめらかさ', 'Smoothing'), smoothing, 'div'), layers);
    $('dvz-controls').replaceChildren(row);
    syncPlay();
  }

  function setOptions(select, options, value) {
    select.replaceChildren(...options.map(([v, text]) => el('option', { value: v }, text)));
    select.value = value;
  }

  // Makes every control show the current settings.
  function syncControls() {
    if (!state.table) return;
    const s = state.settings;
    const origins = [...state.table.od.keys()].sort((a, b) => a - b);
    setOptions($('control-origin'), origins.map((c) => [String(c), prefName(C.PREFECTURES[c - 1])]), String(originCode()));
    setOptions($('control-column'), state.table.columns.map((c) => [c.name, columnLabel(c)]), currentColumn().name);
    $('control-column-wrap').hidden = state.table.columns.length < 2;
    if ($('mapping-columns')) {
      const table = state.table, headers = table.headers.map((h, i) => [String(i), h || t(`${i + 1}列目`, `Column ${i + 1}`)]);
      $('mapping-columns').hidden = table.matrix;
      $('mapping-matrix-note').hidden = !table.matrix;
      if (!table.matrix) {
        setOptions($('setting-originColumn'), headers, String(table.originIndex));
        setOptions($('setting-destinationColumn'), headers, String(table.destinationIndex));
      }
    }
    for (const button of document.querySelectorAll('#dvz-controls [data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === s.view));

    const set = (id, value) => { const node = $(id); if (node && document.activeElement !== node) node.value = value; };
    set('setting-unit', currentUnit());
    set('control-smoothingKm', s.smoothingKm);
    set('setting-annotateTitle', s.annotateTitle);
    set('setting-annotateSource', s.annotateSource);
    set('setting-annotateSourceUrl', s.annotateSourceUrl);
    set('setting-legendPosition', s.legendPosition);
    for (const key of ['showDots', 'showLabels', 'showBorders', 'showGhost']) { const node = $('control-' + key); if (node) node.checked = s[key]; }
    syncPlay();
    if ($('unit-column')) $('unit-column').textContent = t(`「${columnLabel(currentColumn())}」の単位`, `Unit of "${columnLabel(currentColumn())}"`);
  }

  // ---- Setting sidebar -----------------------------------------------------

  function section(heading) {
    const node = el('div', { class: 'panel-section' });
    if (heading) node.append(el('h3', { class: 'panel-heading' }, heading));
    return node;
  }
  function textField(key, labelText, type, onInput) {
    const input = el('input', { id: 'setting-' + key, type: type || 'text' });
    input.addEventListener('input', () => onInput(input.value));
    return [el('label', { for: input.id, class: 'panel-label panel-label--spaced' }, labelText), input];
  }
  // Tabs, their order and labels. Values, defaults and ranges live in SETTINGS_SPEC.
  const SIDEBAR_SPEC = [
    {
      id: 'tab-data', label: t('データ', 'Data'),
      render(panel) {
        const upload = section();
        upload.classList.add('common-tab-section');
        const dropzone = el('div', { id: 'dvz-dropzone', class: 'dropzone', role: 'button', tabindex: '0' });
        dropzone.innerHTML = '<svg class="dropzone-icon" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 8.25 12 3.75m0 0L7.5 8.25M12 3.75V15"></path></svg>';
        dropzone.append(el('span', { class: 'dropzone-primary' }, t('CSV / TSV をドロップ', 'Drop a CSV or TSV file')), el('span', { class: 'dropzone-secondary' }, t('またはクリックして選択', 'or click to choose')));
        upload.append(dropzone, el('input', { id: 'dvz-file-input', type: 'file', accept: '.csv,.tsv,.txt,text/csv,text/tab-separated-values', hidden: '' }),
          el('p', { class: 'panel-note' }, t('「起点, 行き先, 値…」の縦長の表か、都道府県を縦横に並べた行列の表。都道府県は名前でもコード（13、130001）でも書けます。', 'A long table (origin, destination, values…) or a matrix with prefectures on both axes. Prefectures can be names or codes (13, 130001).')));
        panel.append(upload);
        const loaded = section(t('読込済みデータ', 'Loaded data'));
        loaded.classList.add('common-tab-section');
        loaded.append(el('div', { id: 'data-summary', class: 'summary-list' }));
        const preview = section(t('データプレビュー（先頭5行）', 'Data preview (first 5 rows)'));
        preview.classList.add('common-tab-section');
        preview.append(el('div', { id: 'data-preview', class: 'data-preview' }));
        panel.classList.add('common-data-tab');
        panel.append(loaded, preview);
      },
    },
    {
      id: 'tab-mapping', label: t('マッピング', 'Mapping'),
      render(panel) {
        const columns = section(t('列の割り当て', 'Columns'));
        const pick = (key, labelText) => {
          const select = el('select', { id: 'setting-' + key });
          select.addEventListener('change', () => remap(key, +select.value));
          return [el('label', { for: select.id, class: 'panel-label panel-label--spaced' }, labelText), select];
        };
        const fields = el('div', { id: 'mapping-columns' });
        fields.append(...pick('originColumn', t('起点の列', 'Origin column')), ...pick('destinationColumn', t('行き先の列', 'Destination column')),
          el('p', { class: 'panel-note' }, t('残りの列が値になります。どの値を使うかは、地図の下の「値」で選びます。', 'The remaining columns are values. Choose which one to use with "Value" below the map.')));
        columns.append(fields, el('p', { id: 'mapping-matrix-note', class: 'panel-note', hidden: '' },
          t('行列の表です。行が起点、列が行き先です。', 'This is a matrix table. Rows are origins and columns are destinations.')));
        panel.append(columns);
        const s = section(t('単位', 'Unit'));
        const input = el('input', { id: 'setting-unit', type: 'text', placeholder: t('なし', 'None') });
        input.addEventListener('input', () => applySettings({ ...state.settings, units: { ...state.settings.units, [currentColumn().name]: input.value } }));
        s.append(el('label', { for: 'setting-unit', id: 'unit-column', class: 'panel-label' }), input,
          el('p', { class: 'panel-note' }, t('見出しを「コスト（円）」のように書くと、かっこの中を単位として読み取ります。ここで書き換えられます。', 'A header such as "Cost (yen)" sets the unit from the brackets. You can change it here.')));
        panel.append(s);
      },
    },
    {
      id: 'tab-style', label: t('スタイル', 'Style'),
      render(panel) {
        // Smoothing and the display checkboxes are viewer controls below the map.
        const fit = section(t('変形の精度', 'Fit'));
        fit.append(el('p', { id: 'fit-note', class: 'panel-note', role: 'status' }),
          el('p', { class: 'panel-note' }, t('補間のなめらかさと、地点・地名・県境・元の海岸線の表示は、地図の下で切り替えます。公開ページの閲覧者も同じ操作を使えます。保存したときの状態が、公開ページの最初の表示になります。', 'Smoothing and the dots, names, borders and original coastline are switched below the map. Viewers of the public page get the same controls. The state you save is what the public page shows first.')));
        panel.append(fit);
      },
    },
    {
      id: 'tab-annotate', label: t('注釈', 'Annotate'),
      render(panel) {
        const s = section();
        const title = textField('annotateTitle', t('タイトル', 'Title'), 'text', (value) => { state.titleMode = 'custom'; applySettings({ ...state.settings, annotateTitle: value }); });
        title[0].classList.remove('panel-label--spaced');
        s.append(...title,
          ...textField('annotateSource', t('出典', 'Source'), 'text', (value) => { state.sourceMode = 'custom'; applySettings({ ...state.settings, annotateSource: value }); }),
          ...textField('annotateSourceUrl', t('出典URL', 'Source URL'), 'url', (value) => { state.sourceMode = 'custom'; applySettings({ ...state.settings, annotateSourceUrl: value }); }));
        const legend = el('select', { id: 'setting-legendPosition' });
        legend.append(...[['top-left', t('左上', 'Top left')], ['top-right', t('右上', 'Top right')], ['bottom-left', t('左下', 'Bottom left')], ['bottom-right', t('右下', 'Bottom right')], ['none', t('なし', 'None')]].map(([v, text]) => el('option', { value: v }, text)));
        legend.addEventListener('change', () => applySettings({ ...state.settings, legendPosition: legend.value }));
        s.append(el('label', { for: legend.id, class: 'panel-label panel-label--spaced' }, t('凡例', 'Legend')), legend);
        panel.append(s);
      },
    },
    {
      id: 'tab-export', label: t('出力', 'Export'),
      render(panel) {
        panel.classList.add('common-export-tab');
        const icon = '<svg aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3"></path></svg>';
        const group = (heading, buttons) => {
          const node = el('div', { class: 'panel-section common-tab-section export-actions' });
          node.append(el('h3', { class: 'common-panel-heading' }, heading));
          for (const [id, label, run] of buttons) {
            const button = el('button', { id, type: 'button', class: 'dvz-btn common-export-button' });
            button.innerHTML = icon;
            button.append(label);
            button.addEventListener('click', () => exportWith(run));
            node.append(button);
          }
          return node;
        };
        panel.append(group(t('画像', 'Image'), [['export-svg-btn', 'SVG', exportSvg], ['export-png-btn', 'PNG (2x)', exportPng]]),
          group(t('データ', 'Data'), [['export-csv-btn', 'CSV', exportCsv], ['export-json-btn', 'JSON', exportJson]]));
      },
    },
  ];

  // Smoothing and scale notes under the slider.
  function renderNotes() {
    const r = state.result, note = $('fit-note'), out = $('smoothing-value');
    if (out) out.textContent = Math.round(state.settings.smoothingKm) + ' km';
    if (!note) return;
    if (!r) { note.textContent = ''; return; }
    const percent = (v) => (v < 0.005 ? '0' : (v * 100).toFixed(v < 0.1 ? 1 : 0));
    const unit = currentUnit();
    const fit = state.settings.smoothingKm > 0
      ? t(`値と地図上の距離のずれは平均 ${percent(r.error.mean)}%、最大 ${percent(r.error.max)}%（${prefName(r.error.at)}）。`, `Map distance differs from the value by ${percent(r.error.mean)}% on average, ${percent(r.error.max)}% at most (${prefName(r.error.at)}).`)
      : t('値どおりの距離で描いています。', 'Distances match the values exactly.');
    note.textContent = fit
      + t(`折り重なりは海岸線の約 ${percent(r.fold)}%。`, ` About ${percent(r.fold)}% of the coastline folds over.`)
      + t(`変形後の縮尺は、1${unit || '単位'}あたり ${fmt(r.k)} km です。`, ` On the warped map, 1 ${unit || 'unit'} is ${fmt(r.k)} km.`);
  }

  // Title above the chart, source below the controls. Empty ones are hidden.
  function renderAnnotations() {
    const s = state.settings;
    $('chart-title').textContent = s.annotateTitle;
    const source = $('chart-source');
    source.replaceChildren();
    const text = s.annotateSource.trim();
    if (!text) return;
    const prefix = t('出典: ', 'Source: ');
    const body = text.replace(/^(出典|Source)\s*[:：]\s*/i, '');
    source.append(document.createTextNode(prefix));
    if (/^https?:\/\//i.test(s.annotateSourceUrl.trim())) source.append(el('a', { href: s.annotateSourceUrl.trim(), target: '_blank', rel: 'noopener' }, body));
    else source.append(document.createTextNode(body));
  }

  function renderDataTab() {
    const summary = $('data-summary'), preview = $('data-preview');
    if (!summary || !state.table) return;
    const line = el('div', { class: 'data-source-line' });
    line.append(el('span', { class: 'data-source-badge', 'data-source-type': state.sourceType === 'sample' ? 'sample' : 'upload' }, { sample: t('サンプル', 'Sample'), upload: t('アップロード', 'Upload'), url: 'URL', project: t('プロジェクト', 'Project') }[state.sourceType]), el('span', { class: 'data-source-name' }, state.datasetName));
    const pairs = [...state.table.od.values()].reduce((sum, m) => sum + m.size, 0);
    summary.replaceChildren(line,
      el('p', { class: 'data-meta-summary' }, t(`${state.rows.length - 1}行 · 起点 ${state.table.od.size} · 起点と行き先の組 ${pairs}`, `${state.rows.length - 1} rows · ${state.table.od.size} origins · ${pairs} origin-destination pairs`)),
      el('p', { class: 'data-meta-columns', title: state.rows[0].join(', ') }, state.rows[0].join(', ')));
    const table = el('table');
    state.rows.slice(0, 6).forEach((cells, i) => {
      const tr = el('tr');
      cells.forEach((cell) => tr.append(el(i ? 'td' : 'th', {}, cell)));
      table.append(tr);
    });
    preview.replaceChildren(table);
  }

  // ---- Data ----------------------------------------------------------------

  const header = () => document.querySelector('dataviz-tool-header');
  function toast(message, type, duration) {
    const h = header();
    if (h && typeof h.showMessage === 'function') h.showMessage(message, type || 'success', duration);
  }
  const failureMessage = (error) => (error instanceof C.CoreError ? errorMessage(error) : (error && error.message) || String(error));

  // Text of a CSV or TSV file -> rows of cells. Parsing is d3-dsv's.
  function parseText(text, name) {
    const source = String(text || '');
    const firstLine = source.split(/\r?\n/, 1)[0] || '';
    const tabs = /\.tsv$/i.test(name || '') || (firstLine.includes('\t') && !firstLine.includes(','));
    return C.cleanRows(tabs ? window.d3.tsvParseRows(source) : window.d3.csvParseRows(source));
  }

  // Replaces the dataset. Throws (and keeps the current one) when the table cannot be read.
  // meta: { sourceType, source, sourceUrl }
  function loadRows(rows, name, meta) {
    const info = meta || {};
    const indexOf = (headerName) => (headerName == null ? -1 : rows[0] ? rows[0].indexOf(headerName) : -1);
    const table = C.parseTable(rows, { originIndex: indexOf(state.settings.originColumn), destinationIndex: indexOf(state.settings.destinationColumn) });
    state.table = table;
    state.rows = rows;
    state.datasetName = name;
    state.sourceType = info.sourceType || 'sample';
    state.selected = null;
    const next = { ...state.settings, ...mappingOf(table), valueColumn: table.columns.some((c) => c.name === state.settings.valueColumn) ? state.settings.valueColumn : table.columns[0].name };
    if (state.titleMode === 'auto') next.annotateTitle = name;
    if (state.sourceMode === 'auto') { next.annotateSource = info.source || ''; next.annotateSourceUrl = info.sourceUrl || ''; }
    $('dvz-loading').hidden = true;
    clearError(); // on the public page this shows the chart area, so the first draw can measure it
    applySettings(next);
    renderDataTab();
  }
  const mappingOf = (table) => ({
    originColumn: table.matrix ? null : table.headers[table.originIndex],
    destinationColumn: table.matrix ? null : table.headers[table.destinationIndex],
  });

  // Mapping tab: a new origin or destination column. Picking the other one's column swaps them.
  function remap(key, index) {
    const table = state.table;
    let originIndex = table.originIndex, destinationIndex = table.destinationIndex;
    if (key === 'originColumn') { if (index === destinationIndex) destinationIndex = originIndex; originIndex = index; }
    else { if (index === originIndex) originIndex = destinationIndex; destinationIndex = index; }
    try {
      const next = C.parseTable(state.rows, { originIndex, destinationIndex });
      state.table = next;
      state.selected = null;
      applySettings({ ...state.settings, ...mappingOf(next) });
    } catch (error) {
      toast(failureMessage(error), 'error', 6000);
      syncControls();
    }
  }

  function initUpload() {
    const dropzone = $('dvz-dropzone'), input = $('dvz-file-input');
    if (!dropzone || !input) return;
    const read = (file) => {
      toast(t('ファイルを読み込み中です', 'Loading the file'), 'info', 5000);
      const reader = new FileReader();
      reader.onload = () => {
        try {
          loadRows(parseText(reader.result, file.name), file.name.replace(/\.[^.]+$/, ''), { sourceType: 'upload' });
          toast(t('ファイルを読み込みました', 'File loaded'), 'success');
        } catch (error) { toast(failureMessage(error), 'error', 8000); }
      };
      reader.onerror = () => toast(t('ファイルを読み込めませんでした', 'The file could not be read'), 'error', 6000);
      reader.readAsText(file);
    };
    dropzone.addEventListener('click', () => input.click());
    dropzone.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); input.click(); } });
    input.addEventListener('change', () => { if (input.files[0]) read(input.files[0]); input.value = ''; });
    dropzone.addEventListener('dragover', (event) => { event.preventDefault(); dropzone.classList.add('is-dragover'); });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
    dropzone.addEventListener('drop', (event) => {
      event.preventDefault();
      dropzone.classList.remove('is-dragover');
      if (event.dataTransfer.files[0]) read(event.dataTransfer.files[0]);
    });
  }

  // ---- Samples: ?projectId= > ?data_url= > catalog.json > local copy --------

  const params = new URLSearchParams(location.search);
  const hasProjectRoute = () => !!params.get('projectId');
  // Background loads must not replace a project that is being restored.
  const shouldSkipAutoLoad = () => hasProjectRoute() || state.projectLoadStarted;
  const sampleLocale = () => {
    const resolved = window.DatavizLocale && window.DatavizLocale.resolve ? window.DatavizLocale.resolve() : (typeof window.dvzResolveLocale === 'function' ? window.dvzResolveLocale() : null);
    return resolved === 'en' ? 'en' : 'ja';
  };
  const pickLocale = (record, jaKey, enKey) => {
    const ja = record && record[jaKey], english = record && record[enKey];
    return sampleLocale() === 'en' ? (english || ja || '') : (ja || english || '');
  };
  // The copy kept in this repository, for when the catalog has no entry or cannot be reached.
  const LOCAL_SAMPLE = {
    fileUrl: 'data/sample.csv',
    name: '都道府県間の所要時間（2015年）',
    nameEn: 'Travel time between prefectures (2015)',
    source: '国土交通省「第6回（2015年）全国幹線旅客純流動調査」を加工して作成',
    sourceEn: 'Ministry of Land, Infrastructure, Transport and Tourism, 6th Inter-Regional Travel Survey (2015), processed',
    sourceUrl: 'https://www.mlit.go.jp/sogoseisaku/soukou/sogoseisaku_soukou_fr_000018.html',
  };

  async function loadFromUrl(url, name, meta, options) {
    const background = !!(options && options.background);
    if (background && shouldSkipAutoLoad()) return false;
    if (!background) toast(t('サンプルデータを読み込み中です', 'Loading the sample data'), 'info', 5000);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    const text = await response.text();
    if (background && shouldSkipAutoLoad()) return false;
    const fallbackName = decodeURIComponent(url.split(/[?#]/)[0].split('/').pop() || '').replace(/\.[^.]+$/, '');
    loadRows(parseText(text, url.split(/[?#]/)[0]), name || fallbackName, meta);
    return true;
  }
  const loadLocalSample = () => loadFromUrl(LOCAL_SAMPLE.fileUrl, pickLocale(LOCAL_SAMPLE, 'name', 'nameEn'),
    { sourceType: 'sample', source: pickLocale(LOCAL_SAMPLE, 'source', 'sourceEn'), sourceUrl: LOCAL_SAMPLE.sourceUrl }, { background: true });

  async function loadFromCatalog() {
    if (shouldSkipAutoLoad()) return false;
    const response = await fetch((window.datavizAuthUrl || 'https://app.dataviz.jp') + '/catalog.json');
    if (!response.ok) return false;
    const catalog = await response.json();
    const entry = (catalog.entries || []).find((e) => (e.compatibleTools || []).includes(TOOL_CONFIG.appName) && (e.format || 'csv') === 'csv');
    const url = entry && pickLocale(entry, 'fileUrl', 'fileUrlEn');
    if (!url) return false;
    return loadFromUrl(url, pickLocale(entry, 'name', 'nameEn'),
      { sourceType: 'sample', source: pickLocale(entry, 'source', 'sourceEn'), sourceUrl: entry.sourceUrl || '' }, { background: true });
  }

  // First data on screen. A failed step falls through to the next one.
  async function loadInitialData() {
    if (hasProjectRoute()) { // restored by the header setup below
      $('dvz-loading').textContent = t('プロジェクトを読み込んでいます…', 'Loading the project…');
      return;
    }
    const dataUrl = params.get('data_url');
    if (dataUrl) {
      try { if (await loadFromUrl(dataUrl, null, { sourceType: 'url' }, { background: true })) return; }
      catch (error) { toast(t('指定されたデータを読み込めませんでした。サンプルを表示します。', 'The requested data could not be loaded. Showing the sample instead.') + ' ' + failureMessage(error), 'error', 8000); }
    } else {
      try { if (await loadFromCatalog()) return; } catch (error) { console.warn('[distance-cartogram] catalog sample failed:', error); }
    }
    if (shouldSkipAutoLoad()) return;
    await loadLocalSample();
  }

  // "Sample data" in the tool header.
  function onSampleSelect(detail) {
    if (!detail || !detail.url) return;
    loadFromUrl(detail.url, detail.name, { sourceType: 'sample', source: pickLocale(detail, 'source', 'sourceEn'), sourceUrl: detail.sourceUrl || '' })
      .then(() => toast(t('サンプルデータを読み込みました', 'Sample data loaded'), 'success'))
      .catch((error) => toast(failureMessage(error), 'error', 8000));
  }

  // ---- Start ---------------------------------------------------------------

  if (EDITOR) {
    window.DVZSettingSidebar.mount({
      root: '#dvz-sidebar',
      tabs: SIDEBAR_SPEC.map((tab) => ({ ...tab, render(panel) { panel.classList.add('sidebar-panel'); tab.render(panel); } })),
      defaultTabId: 'tab-data',
      labels: { select: t('タブを選択', 'Select a settings tab') },
      tabListLabel: t('チャート設定', 'Chart settings'),
    });
    $('dvz-sidebar').setAttribute('aria-label', t('チャート設定', 'Chart settings'));
  }
  document.documentElement.lang = lang;
  $('dvz-loading').textContent = t('地図を読み込んでいます…', 'Loading the map…');
  buildControls();
  if (EDITOR) {
    initUpload();
    if (window.DVZEditorShell) window.DVZEditorShell.mount({ appSelector: '.dvz-app' });
  }

  // Tool adapter: the one place other code reads and writes chart settings.
  window.DistanceCartogram = { TOOL_CONFIG, SIDEBAR_SPEC, SETTINGS_SPEC: C.SETTINGS_SPEC, getSettings, applySettings, render: draw };

  // Redraw when the chart area changes size.
  let lastSize = '';
  new ResizeObserver(() => {
    const box = $('chart-container'), size = box.clientWidth + 'x' + box.clientHeight;
    if (size !== lastSize) { lastSize = size; if (state.result) draw(); }
  }).observe($('chart-container'));

  // ---- Project save and load ----------------------------------------------

  const ANNOTATION_KEYS = ['annotateTitle', 'annotateSource', 'annotateSourceUrl', 'legendPosition'];
  const MAP_SCOPE = C.MAP_SCOPES[0];

  // The chart as saved: { version, chartType, data: { rows }, settings, dataName, meta }.
  function getChartData() {
    if (!state.table) return null;
    const payload = window.DVZSettingsCompat.build(C.SETTINGS_SPEC, { data: { rows: state.rows }, settings: getSettings() });
    payload.dataName = state.datasetName;
    payload.meta = { mapScope: MAP_SCOPE };
    for (const key of ANNOTATION_KEYS) payload[key] = payload.settings[key]; // mirrored at the top level, as other tools do
    return payload;
  }
  function getProjectData() {
    const chartData = getChartData();
    return chartData && { version: 1, chartType: C.SETTINGS_SPEC.chartType, meta: { mapScope: MAP_SCOPE }, chartData };
  }

  // Restores a saved chart. Used for projects now and for shared pages later.
  function loadChartData(raw, fallbackName) {
    const normalized = window.DVZSettingsCompat.normalize(raw, C.SETTINGS_SPEC);
    const rows = normalized.data && normalized.data.rows;
    if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new Error(t('保存されたデータを読み取れませんでした。', 'The saved data could not be read.'));
    const settings = { ...normalized.settings };
    // An empty top-level annotation must not hide a filled one under settings, and the other way round.
    const stored = (raw && raw.settings) || {};
    for (const key of ANNOTATION_KEYS) {
      const candidates = [raw && raw[key], stored[key]].filter((v) => typeof v === 'string');
      const filled = candidates.find((v) => v.trim() !== '');
      if (filled !== undefined) settings[key] = filled;
    }
    const before = { settings: state.settings, titleMode: state.titleMode, sourceMode: state.sourceMode };
    state.settings = window.DVZSettingsCompat.normalize({ settings }, C.SETTINGS_SPEC).settings;
    state.titleMode = 'custom';
    state.sourceMode = 'custom';
    try {
      loadRows(C.cleanRows(rows), (raw && raw.dataName) || fallbackName || '', { sourceType: 'project' });
    } catch (error) {
      Object.assign(state, before);
      throw error;
    }
  }

  async function onProjectLoad(projectData, meta) {
    state.projectLoadStarted = true;
    await mapReady;
    const m = meta || {};
    const group = m.isGroupProject === true; // a group project is saved as a new copy, never overwritten
    const id = m.id || (m.project && m.project.id) || null, name = m.name || (m.project && m.project.name) || null;
    try {
      loadChartData(projectData && projectData.chartData ? projectData.chartData : projectData, name);
      state.projectId = group ? null : id;
      state.projectName = group ? null : name;
      return true;
    } catch (error) {
      if (state.table) toast(failureMessage(error), 'error', 8000); else showError(failureMessage(error));
      return false;
    }
  }

  async function restoreProjectFromRoute(h, projectId) {
    state.projectLoadStarted = true;
    const fail = (message) => { $('dvz-loading').hidden = true; showError(message); };
    if (typeof h.loadProject !== 'function') { fail(t('プロジェクトを読み込めませんでした。', 'The project could not be loaded.')); return; }
    try {
      const data = await h.loadProject(projectId); // returns the saved data and does not call onProjectLoad
      if (!data) { fail(t('プロジェクトが見つかりません。', 'The project was not found.')); return; }
      const context = typeof h.getProjectContext === 'function' ? (h.getProjectContext() || {}) : {};
      await onProjectLoad(data, { id: projectId, name: context.projectName || null, isGroupProject: context.sourceType === 'group-project' });
    } catch (error) {
      console.error('[distance-cartogram] project route restore failed', error);
      fail(t('プロジェクトを読み込めませんでした。', 'The project could not be loaded.'));
    }
  }

  async function buildSavePayload() {
    const data = getProjectData();
    if (!data) return null;
    let thumbnailDataUri = null;
    try { thumbnailDataUri = (await rasterize(640, 1)).toDataURL('image/png'); } catch (_) { thumbnailDataUri = null; }
    return { name: state.projectName || state.settings.annotateTitle || state.datasetName || t('距離カルトグラム', 'Distance Cartogram'), data, thumbnailDataUri, existingProjectId: state.projectId };
  }

  // ---- Export ----------------------------------------------------------------

  // Copy of the chart for files. A label drawn as one outlined text becomes two
  // texts, white edge behind and dark fill in front, so every viewer shows it alike.
  function cloneChartSvg() {
    const clone = $('wrapper').cloneNode(true);
    clone.removeAttribute('id');
    clone.removeAttribute('hidden');
    clone.setAttribute('xmlns', SVG_NS);
    for (const text of [...clone.querySelectorAll('text[paint-order]')]) {
      const edge = text.cloneNode(true);
      edge.removeAttribute('paint-order');
      edge.setAttribute('fill', 'none');
      for (const name of ['paint-order', 'stroke', 'stroke-width', 'stroke-linejoin']) text.removeAttribute(name);
      text.before(edge);
    }
    for (const node of clone.querySelectorAll('[data-code]')) node.remove(); // hit targets
    return clone;
  }
  function download(blob, extension) {
    const url = URL.createObjectURL(blob), link = el('a', { href: url, download: `${TOOL_CONFIG.exportName}.${extension}` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function rasterize(targetWidth, scale) {
    const svg = $('wrapper'), clone = cloneChartSvg();
    const width = svg.viewBox.baseVal.width, height = svg.viewBox.baseVal.height;
    if (!state.result || !width || !height) throw new Error('No chart');
    clone.setAttribute('width', width);
    clone.setAttribute('height', height);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const image = new Image();
      await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = url; });
      const canvas = el('canvas');
      canvas.width = targetWidth || width * scale;
      canvas.height = targetWidth ? Math.round(targetWidth * height / width) : height * scale;
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return canvas;
    } finally { URL.revokeObjectURL(url); }
  }
  function exportSvg() {
    download(new Blob([new XMLSerializer().serializeToString(cloneChartSvg())], { type: 'image/svg+xml;charset=utf-8' }), 'svg');
  }
  async function exportPng() {
    const canvas = await rasterize(null, 2);
    download(await new Promise((resolve) => canvas.toBlob(resolve, 'image/png')), 'png');
  }
  // What the map shows for the current origin and value column, one row per destination.
  function exportCsv() {
    const r = state.result, unit = currentUnit(), value = columnLabel(currentColumn()) + (unit ? `（${unit}）` : '');
    const rows = [[t('起点', 'Origin'), t('行き先', 'Destination'), value, t('直線距離（km）', 'Straight-line distance (km)'), t('地図上の距離（km）', 'Distance on the map (km)'), t('平均との比', 'Ratio to the average')]];
    for (const p of r.active) rows.push([prefName(r.origin), prefName(p.prefecture), p.v, +p.r.toFixed(1), +(p.r * p.sm).toFixed(1), +p.s.toFixed(3)]);
    download(new Blob(['\uFEFF' + window.d3.csvFormatRows(rows)], { type: 'text/csv;charset=utf-8' }), 'csv');
  }
  function exportJson() {
    download(new Blob([JSON.stringify(getChartData(), null, 2)], { type: 'application/json' }), 'json');
  }
  async function exportWith(run) {
    if (!state.result) { toast(t('書き出すチャートがありません', 'There is no chart to export'), 'error'); return; }
    toast(t('書き出し中です', 'Exporting'), 'info', 3000);
    try { await run(); } catch (error) { toast(t('書き出せませんでした', 'The export failed') + ': ' + failureMessage(error), 'error', 6000); }
  }

  Object.assign(window.DistanceCartogram, { getChartData, loadChartData });

  // ---- Public page (share.html) ----------------------------------------------

  // Read-only access to the public share rows. The key is the publishable one.
  const SUPABASE_URL = 'https://vebhoeiltxspsurqoxvl.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_sAjwbAhC0jnIRjNa34QuTA_CcksMYQG';
  const sharePageUrl = (shareId) => `${TOOL_CONFIG.publicShareOrigin}/share.html?id=${encodeURIComponent(shareId)}`;

  async function loadShare() {
    const embed = params.get('embed') === '1';
    shareShell.initEmbedMode(embed);
    if ($('dvz-cta-link')) $('dvz-cta-link').textContent = t('自分も距離カルトグラムを作る', 'Make your own distance cartogram');
    if ($('dvz-tool-link')) $('dvz-tool-link').textContent = toolTitle();
    if (embed) {
      for (const a of document.querySelectorAll('.dvz-cta a, .dvz-site-links a')) { a.target = '_blank'; a.rel = 'noopener'; }
    } else if (typeof window.gtag !== 'function') { // page views of embeds are not counted
      const script = el('script', { async: '', src: `https://www.googletagmanager.com/gtag/js?id=${TOOL_CONFIG.gaId}` });
      document.head.append(script);
      window.dataLayer = window.dataLayer || [];
      window.gtag = function gtag() { window.dataLayer.push(arguments); };
      window.gtag('js', new Date());
      window.gtag('config', TOOL_CONFIG.gaId);
    }
    const shareId = (params.get('id') || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(shareId)) {
      showError(shareId ? t('URLが正しくありません。', 'This link is not valid.') : t('シェアのIDがありません。', 'This link has no share ID.'));
      return;
    }
    shareUi.showLoading(t('読み込み中...', 'Loading...'));
    try {
      const fetchShare = shareShell.createShareDataFetcher({ supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, shareTable: TOOL_CONFIG.shareTable, logPrefix: '[distance-cartogram share]' });
      const share = await fetchShare(shareId);
      if (!share) throw new Error(t('シェアされたチャートが見つかりません。', 'The shared chart was not found.'));
      let config = shareShell.normalizeSharedConfig(share.chart_config);
      if (config && config.chartData && typeof config.chartData === 'object') config = config.chartData;
      if (config && config.chartType && config.chartType !== C.SETTINGS_SPEC.chartType) throw new Error(t('このページでは表示できないチャートです。', 'This page cannot show this chart.'));
      loadChartData(config, share.title || '');
      if (!state.settings.annotateTitle.trim() && share.title) applySettings({ ...state.settings, annotateTitle: share.title });
      const title = state.settings.annotateTitle || toolTitle(), description = state.settings.annotateSource || toolTitle();
      document.title = `${title} | ${toolTitle()}`;
      const meta = (selector, value) => { const node = document.querySelector(selector); if (node) node.setAttribute('content', value); };
      meta('meta[property="og:title"]', title);
      meta('meta[name="twitter:title"]', title);
      meta('meta[name="description"]', description);
      meta('meta[property="og:description"]', description);
    } catch (error) {
      console.error('[distance-cartogram share] failed', error);
      showError(failureMessage(error) || t('読み込みに失敗しました。', 'The chart could not be loaded.'));
    }
  }

  // Editor: publishes the saved project through the shared client (window.DVZSharePublish).
  async function publishShare({ projectId, title } = {}) {
    const savedId = String(projectId || state.projectId || '').trim();
    if (!savedId) throw new Error(t('シェアする前にプロジェクトを保存してください', 'Save the project before sharing.'));
    const client = window.DVZSharePublish;
    if (!client || typeof client.publish !== 'function') {
      throw new Error(t('シェアの機能を読み込めませんでした。通信環境を確認し、ページを読み込み直してから、もう一度シェアしてください。', 'The share feature could not be loaded. Check your connection, reload the page, then share again.'));
    }
    toast(t('シェアを作成中です', 'Creating the share'), 'info', 5000);
    const shareTitle = title || state.settings.annotateTitle || state.projectName || toolTitle();
    const result = await client.publish({ functionName: TOOL_CONFIG.publishFunction, projectId: savedId, fallbackTitle: shareTitle, lang });
    const shareId = result && (result.shareId || result.id);
    if (!shareId) throw new Error('No share ID returned');
    const attr = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const frameTitle = attr(shareTitle.trim() ? `${shareTitle.trim()} - ${toolTitle()}` : toolTitle());
    const style = 'display:block;width:100%;max-width:100%;height:auto;aspect-ratio:16/10;border:0;margin:0 auto;padding:0;overflow:hidden;max-height:calc(100vh - 24px);max-height:calc(100dvh - 24px)';
    return {
      shareId,
      shareUrl: sharePageUrl(shareId),
      iframeCode: `<iframe title="${frameTitle}" src="${sharePageUrl(shareId)}&embed=1" frameborder="0" scrolling="auto" allow="fullscreen; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" loading="lazy" allowfullscreen="true" style="${style}"></iframe>`,
    };
  }

  // ---- Shared tool header: sample data, load, save, share ---------------------

  customElements.whenDefined('dataviz-tool-header').then(() => {
    const h = header();
    if (!h || !h.setConfig) return;
    const applyButtons = () => {
      const compact = window.matchMedia('(max-width: 640px)').matches;
      h.setConfig({
        logo: { type: 'text', text: t('距離カルトグラム', 'Distance Cartogram') },
        buttons: [
          { label: compact ? t('読込', 'Load') : t('プロジェクトの読込', 'Load'), action: () => h.showLoadModal(), align: 'right' },
          {
            label: compact ? t('保存', 'Save') : t('プロジェクトの保存', 'Save'),
            action: async () => {
              toast(t('保存準備中です', 'Preparing to save'), 'info', 5000);
              const payload = await buildSavePayload();
              if (!payload) { toast(t('保存するデータがありません', 'There is no data to save'), 'error'); return; }
              h.showSaveModal(payload);
            },
            align: 'right',
          },
          { label: t('シェア', 'Share'), action: () => h.shareProject && h.shareProject(), align: 'right' },
        ],
      });
    };
    applyButtons();
    window.addEventListener('resize', applyButtons);
    if (h.setProjectConfig) h.setProjectConfig({
      appName: TOOL_CONFIG.appName,
      toolName: '距離カルトグラム',
      toolNameEn: TOOL_CONFIG.title,
      onProjectLoad,
      onProjectSave: (meta) => {
        const m = meta || {};
        state.projectId = m.id || (m.project && m.project.id) || state.projectId;
        state.projectName = m.name || (m.project && m.project.name) || state.projectName;
      },
      onProjectDelete: () => { state.projectId = null; state.projectName = null; },
    });
    if (h.setShareConfig) h.setShareConfig({
      getSavePayload: () => buildSavePayload(),
      getShareTitle: () => state.settings.annotateTitle || state.projectName || toolTitle(),
      publishShare,
    });
    if (h.setSampleConfig) h.setSampleConfig({ toolId: TOOL_CONFIG.appName, onSampleSelect });
    const projectId = params.get('projectId');
    if (projectId) restoreProjectFromRoute(h, projectId);
  });

  // ---- Start: the map, then the data -----------------------------------------

  try {
    const fetchOk = async (url) => { const response = await fetch(url); if (!response.ok) throw new Error(url + ': ' + response.status); return response; };
    state.shapes = C.prepareShapes(await fetchOk('data/japan.json').then((r) => r.json()));
    markMapReady();
    $('dvz-loading').textContent = t('データを読み込んでいます…', 'Loading the data…');
    if (EDITOR) await loadInitialData(); else await loadShare();
  } catch (error) {
    showError(error instanceof C.CoreError ? errorMessage(error) : t('地図またはデータを読み込めませんでした。', 'The map or the data could not be loaded.') + ' ' + (error.message || ''));
  }
})();
