/* Interactive map for the Group 101 Norman road analysis. Data: data/site-data.js (window.SITE_DATA). */
(function () {
  'use strict';

  var D = window.SITE_DATA;
  var SEGS = D.segments;
  var COUNT_YEARS = D.summary.count_years;

  // ---------- colors (validated for a light map; darker = more) ----------
  var VC_BANDS = [
    { max: 0.5, color: '#6da7ec', label: 'Under 0.50 · light' },
    { max: 0.75, color: '#2a78d6', label: '0.50–0.75 · moderate' },
    { max: 1.0, color: '#1c5cab', label: '0.75–1.00 · near capacity' },
    { max: Infinity, color: '#0d366b', label: 'Over 1.00 · over capacity' }
  ];
  var COLL_COLORS = ['#ec8a4f', '#d0581a', '#9a3d0d', '#5e2408'];
  var COLL_BREAKS = { rule: [50, 150, 300], recent: [10, 30, 60] };
  var PRIORITY = { first: '#8f1d23', top3: '#e57373', other: '#a3a8ae' };
  var NO_DATA = '#8a9099';
  var CASING = '#ffffff';
  var HEAT_GRADIENT = { 0.2: '#fdd2b0', 0.4: '#f59e5b', 0.6: '#e0631f', 0.8: '#a8430f', 1.0: '#5e2408' };

  var VIEW_NAMES = { rule: 'Highest', recent: 'Recent' };
  var VIEW_LONG = {
    rule: 'Highest: each road\'s highest count in any year (FY19–FY26) and all crashes, Jan 2016 – Aug 2026.',
    recent: 'Recent: counts from FY25–FY26 only and crashes since July 2024. Roads with no count in those years are shown dashed and are not ranked.'
  };
  var METRICS = { comb: 'Combined', vc: 'V/C', coll: 'Crashes' };

  var state = {
    view: 'rule', color: 'vc', heat: false, wardLines: true, satellite: false,
    ward: null, selected: null, wardMetric: 'comb', topMetric: 'comb', tab: 'wards'
  };

  // ---------- helpers ----------
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'html') n.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function fmt(n) { return n === null || n === undefined ? '—' : Number(n).toLocaleString('en-US'); }
  function fmtVC(v) { return v === null || v === undefined ? '—' : v.toFixed(2); }
  function v(s) { return s[state.view]; }
  function rankKey(metric) { return metric === 'comb' ? 'comb_rank' : metric === 'vc' ? 'vc_rank' : 'coll_rank'; }
  function wardRank(s, ward, metric, view) {
    var wr = s[view || state.view].ward_ranks[ward];
    return wr ? wr[metric] : null;
  }
  function bestWardRank(s, view) {
    var best = null;
    s.wards.forEach(function (w) {
      var r = wardRank(s, w, 'comb', view);
      if (r !== null && (best === null || r < best)) best = r;
    });
    return best;
  }
  function wardsText(s) { return (s.wards.length > 1 ? 'Wards ' : 'Ward ') + s.wards.join(', '); }
  function metricValue(s, metric) {
    var d = v(s);
    if (metric === 'vc') return d.vc === null ? '—' : '<b>' + fmtVC(d.vc) + '</b> V/C';
    if (metric === 'coll') return '<b>' + fmt(d.collisions) + '</b> crashes';
    return '<b>' + fmtVC(d.vc) + '</b> V/C · ' + fmt(d.collisions);
  }

  function segColor(s) {
    var d = v(s);
    if (state.color === 'vc') {
      if (d.vc === null) return NO_DATA;
      for (var i = 0; i < VC_BANDS.length; i++) if (d.vc < VC_BANDS[i].max) return VC_BANDS[i].color;
    }
    if (state.color === 'coll') {
      var b = COLL_BREAKS[state.view], c = d.collisions;
      return c < b[0] ? COLL_COLORS[0] : c < b[1] ? COLL_COLORS[1] : c < b[2] ? COLL_COLORS[2] : COLL_COLORS[3];
    }
    var r = bestWardRank(s);
    if (r === null) return NO_DATA;
    return r === 1 ? PRIORITY.first : r <= 3 ? PRIORITY.top3 : PRIORITY.other;
  }
  var VC_WEIGHTS = [3.5, 5, 6.5, 8];
  function segWeight(s) {
    if (state.color === 'vc') {
      var d = v(s);
      if (d.vc === null) return 4;
      for (var i = 0; i < VC_BANDS.length; i++) if (d.vc < VC_BANDS[i].max) return VC_WEIGHTS[i];
    }
    if (state.color === 'priority') {
      var r = bestWardRank(s);
      return r === 1 ? 8 : r !== null && r <= 3 ? 6 : 3.5;
    }
    return 5;
  }
  function isMissing(s) { return v(s).volume === null && (state.color !== 'coll'); }

  // ---------- map ----------
  var map = L.map('map', { zoomControl: false, preferCanvas: false, attributionControl: true, zoomSnap: 0.25, zoomDelta: 0.5 })
    .setView([35.225, -97.42], 12);
  L.control.zoom({ position: 'topright' }).addTo(map);
  // Esri basemaps need no API key, so they also work when the page is opened straight from disk
  var ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
  var ESRI_CREDIT = 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors';
  var baseTiles = L.layerGroup([
    L.tileLayer(ESRI + 'Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, attribution: ESRI_CREDIT }),
    L.tileLayer(ESRI + 'Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, opacity: 0.9 })
  ]).addTo(map);
  var satTiles = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics'
  });

  // ward boundaries and labels
  var wardLayer = L.geoJSON(D.wards, {
    style: function () { return { color: '#5b6470', weight: 1.5, dashArray: '5 5', fillColor: '#5b6470', fillOpacity: 0.03 }; },
    interactive: false
  }).addTo(map);
  var wardBounds = {};
  wardLayer.eachLayer(function (l) { wardBounds[l.feature.properties.ward] = l.getBounds(); });
  // home view: the whole city on wide screens; the central wards on phones (Ward 5 is very wide)
  var isPhone = window.matchMedia('(max-width: 899px)').matches;
  function fitHome() {
    var b = L.latLngBounds([]);
    Object.keys(wardBounds).forEach(function (w) { if (!isPhone || Number(w) !== 5) b.extend(wardBounds[w]); });
    map.fitBounds(b, { paddingTopLeft: [10, 10], paddingBottomRight: [10, isPhone ? 110 : 10] });
  }
  map.on('zoomend', function () { document.getElementById('map').classList.toggle('far', map.getZoom() < 11.5); });
  var wardLabels = L.layerGroup(D.wards.features.map(function (f) {
    return L.marker(f.properties.label, {
      interactive: false, keyboard: false,
      icon: L.divIcon({ className: '', html: '<div class="ward-label" data-ward="' + f.properties.ward + '">Ward ' + f.properties.ward + '</div>', iconSize: null })
    });
  })).addTo(map);

  // heat map
  var heatLayer = null;
  function heatPoints() {
    return D.heat.filter(function (h) { return state.view === 'rule' || h[2] === 1; })
      .map(function (h) { return [h[0], h[1], 1]; });
  }

  // segments: dark casing, colored line, and a wide invisible line that is easy to tap
  var segLayers = {};
  var segGroup = L.layerGroup().addTo(map);
  var isTouch = window.matchMedia('(hover: none)').matches;
  SEGS.forEach(function (s) {
    var casing = L.polyline(s.path, { color: CASING, weight: 9, opacity: 0.95, lineCap: 'round', interactive: false });
    var line = L.polyline(s.path, { color: '#888', weight: 5, opacity: 1, lineCap: 'round', interactive: false });
    var hit = L.polyline(s.path, { color: '#000', weight: isTouch ? 26 : 16, opacity: 0, interactive: true });
    hit.on('click', function () { select(s.id, { zoom: false, openDetails: true }); });
    if (!isTouch) {
      hit.bindTooltip(function () { return tooltipHtml(s); }, { sticky: true, className: 'seg-tip', direction: 'top', offset: [0, -8] });
      hit.on('mouseover', function () { line.setStyle({ weight: segWeight(s) + 2 }); });
      hit.on('mouseout', function () { line.setStyle({ weight: segWeight(s) }); });
    }
    segGroup.addLayer(casing); segGroup.addLayer(line); segGroup.addLayer(hit);
    segLayers[s.id] = { casing: casing, line: line, hit: hit };
  });
  var highlight = L.polyline([], { color: '#f0a73a', weight: 15, opacity: 0.75, lineCap: 'round', interactive: false });

  function tooltipHtml(s) {
    var d = v(s);
    var r = bestWardRank(s);
    return '<strong>' + s.name + '</strong><br>' + wardsText(s) +
      '<br>V/C ' + fmtVC(d.vc) + ' · ' + fmt(d.collisions) + ' crashes' +
      (r !== null ? '<br>Ward priority #' + r : '');
  }

  function restyle() {
    SEGS.forEach(function (s) {
      var L_ = segLayers[s.id];
      var missing = isMissing(s);
      L_.line.setStyle({ color: segColor(s), weight: segWeight(s), dashArray: missing ? '6 8' : null, opacity: missing ? 0.85 : 1 });
      L_.casing.setStyle({ weight: segWeight(s) + 4 });
    });
    // draw priority order: top segments on top
    if (state.color === 'priority') {
      SEGS.slice().sort(function (a, b) { return (bestWardRank(b) || 999) - (bestWardRank(a) || 999); })
        .forEach(function (s) { segLayers[s.id].casing.bringToFront(); segLayers[s.id].line.bringToFront(); });
    }
    SEGS.forEach(function (s) { segLayers[s.id].hit.bringToFront(); });
  }

  function updateLayers() {
    if (state.satellite) { if (map.hasLayer(baseTiles)) map.removeLayer(baseTiles); satTiles.addTo(map); }
    else { if (map.hasLayer(satTiles)) map.removeLayer(satTiles); baseTiles.addTo(map); }
    if (state.wardLines) { wardLayer.addTo(map); wardLabels.addTo(map); }
    else { map.removeLayer(wardLayer); map.removeLayer(wardLabels); }
    if (heatLayer) { map.removeLayer(heatLayer); heatLayer = null; }
    if (state.heat) {
      heatLayer = L.heatLayer(heatPoints(), { radius: 9, blur: 11, minOpacity: 0.4, maxZoom: 15, gradient: HEAT_GRADIENT });
      heatLayer.addTo(map);
      segGroup.eachLayer(function (l) { if (l.bringToFront) l.bringToFront(); });
    }
    styleWards();
  }

  function styleWards() {
    wardLayer.setStyle(function (f) {
      var active = state.ward === f.properties.ward;
      return active ? { color: '#c47a00', weight: 3, dashArray: null, fillColor: '#f0a73a', fillOpacity: 0.08 }
        : { color: '#5b6470', weight: 1.5, dashArray: '5 5', fillColor: '#5b6470', fillOpacity: 0.03 };
    });
    document.querySelectorAll('.ward-label').forEach(function (n) {
      n.classList.toggle('is-active', Number(n.getAttribute('data-ward')) === state.ward);
    });
  }

  // ---------- legend ----------
  var legendOpen = !window.matchMedia('(max-width: 899px)').matches;
  function renderLegend() {
    var box = document.getElementById('legend');
    box.innerHTML = '';
    box.classList.toggle('collapsed', !legendOpen);
    var title, items = [], note = '';
    if (state.color === 'vc') {
      title = 'Congestion (V/C)';
      items = VC_BANDS.map(function (b) { return [b.color, b.label]; });
    } else if (state.color === 'coll') {
      var b = COLL_BREAKS[state.view];
      title = state.view === 'rule' ? 'Crashes, 2016 – Aug 2026' : 'Crashes since July 2024';
      items = [[COLL_COLORS[0], 'Under ' + b[0]], [COLL_COLORS[1], b[0] + '–' + (b[1] - 1)],
        [COLL_COLORS[2], b[1] + '–' + (b[2] - 1)], [COLL_COLORS[3], b[2] + ' or more']];
    } else {
      title = 'Priority inside each ward';
      items = [[PRIORITY.first, '#1 in its ward'], [PRIORITY.top3, '#2 or #3 in its ward'], [PRIORITY.other, 'Other ranked roads']];
      note = 'V/C rank + crash rank, ranked inside each ward.';
    }
    var missing = SEGS.filter(isMissing).length;
    if (missing) items.push(['dashed', 'No count in FY25–26 (' + missing + ' roads)']);
    box.appendChild(el('button', { type: 'button', 'class': 'legend-head', 'aria-expanded': String(legendOpen),
      onclick: function () { legendOpen = !legendOpen; renderLegend(); } },
      [el('span', { text: title + ' · ' + VIEW_NAMES[state.view] }), el('span', { 'class': 'legend-caret', 'aria-hidden': 'true', text: legendOpen ? '▾' : '▸' })]));
    var body = el('div', { 'class': 'legend-body' });
    box.appendChild(body);
    box = body;
    var ul = el('ul');
    items.forEach(function (it) {
      var sw = el('span', { 'class': 'swatch' + (it[0] === 'dashed' ? ' dashed' : '') });
      if (it[0] !== 'dashed') sw.style.background = it[0];
      ul.appendChild(el('li', null, [sw, it[1]]));
    });
    box.appendChild(ul);
    if (note) box.appendChild(el('p', { 'class': 'note', text: note }));
    if (state.heat) {
      box.appendChild(el('p', { 'class': 'note', text: 'Heat map: ' + (state.view === 'rule' ? 'all located crashes' : 'crashes since July 2024') }));
      box.appendChild(el('div', { 'class': 'heat-bar' }));
      box.appendChild(el('div', { 'class': 'heat-scale' }, [el('span', { text: 'fewer' }), el('span', { text: 'more crashes' })]));
    }
  }

  // ---------- panel: tabs and bottom sheet ----------
  var panel = document.getElementById('panel');
  var tabs = ['wards', 'top', 'search', 'details'];
  function showTab(name) {
    state.tab = name;
    tabs.forEach(function (t) {
      document.getElementById('tab-' + t).setAttribute('aria-selected', String(t === name));
      document.getElementById('pane-' + t).hidden = t !== name;
    });
  }
  tabs.forEach(function (t) {
    document.getElementById('tab-' + t).addEventListener('click', function () {
      showTab(t);
      if (panel.getAttribute('data-state') === 'peek') setSheet('half');
    });
  });
  function setSheet(st) { panel.setAttribute('data-state', st); }

  // drag the sheet on phones
  (function () {
    var handle = document.getElementById('panel-handle');
    var startY = null, startState = null, moved = false;
    function onDown(e) { startY = e.clientY; startState = panel.getAttribute('data-state'); moved = false; panel.classList.add('dragging'); handle.setPointerCapture(e.pointerId); }
    function onMove(e) {
      if (startY === null) return;
      var dy = e.clientY - startY;
      if (Math.abs(dy) > 6) moved = true;
      var h = panel.offsetHeight;
      var base = { peek: h - 104, half: h * 0.45, full: 0 }[startState];
      panel.style.transform = 'translateY(' + Math.min(h - 104, Math.max(0, base + dy)) + 'px)';
    }
    function onUp(e) {
      if (startY === null) return;
      var dy = e.clientY - startY;
      panel.classList.remove('dragging');
      panel.style.transform = '';
      var order = ['full', 'half', 'peek'];
      var i = order.indexOf(startState);
      if (!moved) { setSheet(startState === 'peek' ? 'half' : startState === 'half' ? 'full' : 'peek'); }
      else if (dy < -40) setSheet(order[Math.max(0, i - 1)]);
      else if (dy > 40) setSheet(order[Math.min(2, i + 1)]);
      startY = null;
    }
    handle.addEventListener('pointerdown', onDown);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  })();

  // ---------- lists ----------
  function row(s, rank, metric, extra) {
    var r = el('button', { type: 'button', 'data-id': String(s.id), 'class': 'row' + (state.selected === s.id ? ' is-selected' : ''),
      onclick: function () { select(s.id, { zoom: true, openDetails: true }); } });
    r.appendChild(el('span', { 'class': 'rank' + (rank === 1 ? ' top1' : ''), text: rank === null ? '–' : '#' + rank }));
    r.appendChild(el('span', { 'class': 'name' }, [s.name, el('small', { text: extra || wardsText(s) })]));
    r.appendChild(el('span', { 'class': 'val', html: metricValue(s, metric) }));
    return el('li', null, [r]);
  }

  function metricSwitch(current, onPick) {
    var g = el('div', { 'class': 'segmented segmented--small metric-switch', role: 'group', 'aria-label': 'Rank by' });
    Object.keys(METRICS).forEach(function (m) {
      g.appendChild(el('button', { type: 'button', 'aria-pressed': String(m === current), text: METRICS[m],
        onclick: function () { onPick(m); } }));
    });
    return g;
  }

  function renderWards() {
    var pane = document.getElementById('pane-wards');
    pane.innerHTML = '';
    pane.appendChild(el('h2', null, ['Rank inside each ward', el('span', { 'class': 'view-badge', text: VIEW_NAMES[state.view] })]));
    pane.appendChild(el('p', { 'class': 'hint', text: 'Pick a ward to zoom to it and see its ranked roads. Roads on a ward boundary appear in both wards.' }));
    var chips = el('div', { 'class': 'ward-chips', role: 'group', 'aria-label': 'Ward' });
    chips.appendChild(el('button', { type: 'button', 'aria-pressed': String(state.ward === null), text: 'All',
      onclick: function () { pickWard(null); } }));
    for (var w = 1; w <= 8; w++) (function (w) {
      chips.appendChild(el('button', { type: 'button', 'aria-pressed': String(state.ward === w), text: String(w),
        'aria-label': 'Ward ' + w, onclick: function () { pickWard(w); } }));
    })(w);
    pane.appendChild(chips);

    if (state.ward === null) {
      pane.appendChild(el('h3', { text: 'Each ward\'s #1 priority' }));
      var ul = el('ul', { 'class': 'list' });
      for (var k = 1; k <= 8; k++) {
        var firsts = SEGS.filter(function (s) { return wardRank(s, k, 'comb') === 1; });
        firsts.forEach(function (first) {
          ul.appendChild(row(first, 1, 'comb', 'Ward ' + k + (firsts.length > 1 ? ' (tied)' : '') + ' · citywide #' + fmt(v(first).comb_rank)));
        });
        if (!firsts.length) ul.appendChild(el('li', { 'class': 'empty', text: 'Ward ' + k + ': no ranked road in this view' }));
      }
      pane.appendChild(ul);
      return;
    }
    pane.appendChild(metricSwitch(state.wardMetric, function (m) { state.wardMetric = m; renderWards(); }));
    var inWard = SEGS.filter(function (s) { return s.wards.indexOf(state.ward) >= 0; });
    var ranked = inWard.filter(function (s) { return wardRank(s, state.ward, state.wardMetric) !== null; })
      .sort(function (a, b) { return wardRank(a, state.ward, state.wardMetric) - wardRank(b, state.ward, state.wardMetric); });
    var unranked = inWard.filter(function (s) { return wardRank(s, state.ward, state.wardMetric) === null; });
    pane.appendChild(el('h3', { text: 'Ward ' + state.ward + ' · ' + ranked.length + ' ranked roads by ' + METRICS[state.wardMetric].toLowerCase() }));
    var list = el('ul', { 'class': 'list' });
    ranked.forEach(function (s) { list.appendChild(row(s, wardRank(s, state.ward, state.wardMetric), state.wardMetric)); });
    pane.appendChild(list);
    if (unranked.length) {
      pane.appendChild(el('h3', { text: 'Not ranked in this view (' + unranked.length + ')' }));
      pane.appendChild(el('p', { 'class': 'hint', text: state.view === 'recent'
        ? 'No traffic count in FY25–26' + (state.wardMetric === 'vc' ? '' : ', or no recent crashes') + '.'
        : 'No crashes on record for this road.' }));
      var ul2 = el('ul', { 'class': 'list' });
      unranked.forEach(function (s) { ul2.appendChild(row(s, null, state.wardMetric)); });
      pane.appendChild(ul2);
    }
  }

  function pickWard(w) {
    state.ward = w;
    styleWards();
    renderWards();
    if (w !== null) map.fitBounds(wardBounds[w], { padding: [20, 20] });
    else fitHome();
  }

  function renderTop() {
    var pane = document.getElementById('pane-top');
    pane.innerHTML = '';
    pane.appendChild(el('h2', null, ['Citywide top 20', el('span', { 'class': 'view-badge', text: VIEW_NAMES[state.view] })]));
    pane.appendChild(metricSwitch(state.topMetric, function (m) { state.topMetric = m; renderTop(); }));
    var key = rankKey(state.topMetric);
    var top = SEGS.filter(function (s) { return v(s)[key] !== null && v(s)[key] <= 20; })
      .sort(function (a, b) { return v(a)[key] - v(b)[key] || (v(b).vc || 0) - (v(a).vc || 0); });
    var ul = el('ul', { 'class': 'list' });
    top.forEach(function (s) { ul.appendChild(row(s, v(s)[key], state.topMetric)); });
    pane.appendChild(ul);
    pane.appendChild(el('p', { 'class': 'hint', text: VIEW_LONG[state.view] }));
  }

  // ---------- search ----------
  var searchInput = document.getElementById('search-input');
  function norm(t) { return t.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function renderSearch() {
    var q = norm(searchInput.value);
    var out = document.getElementById('search-results');
    out.innerHTML = '';
    if (!q) { out.appendChild(el('li', { 'class': 'empty', text: 'Type part of a road name.' })); return; }
    var words = q.split(' ');
    var hits = SEGS.filter(function (s) {
      var n = norm(s.name + ' ' + s.road);
      return words.every(function (w) { return n.indexOf(w) >= 0; });
    }).sort(function (a, b) { return (v(a).comb_rank || 999) - (v(b).comb_rank || 999); });
    if (!hits.length) { out.appendChild(el('li', { 'class': 'empty', text: 'No road matches "' + searchInput.value + '".' })); return; }
    hits.slice(0, 40).forEach(function (s) { out.appendChild(row(s, v(s).comb_rank, 'comb', wardsText(s) + ' · citywide combined rank')); });
  }
  searchInput.addEventListener('input', renderSearch);

  // ---------- details ----------
  function barChart(values, labels, opts) {
    var W = 340, H = 140, padL = 8, padR = 8, padT = 22, padB = 22;
    var max = Math.max.apply(null, values.map(function (x) { return x || 0; })) || 1;
    var n = values.length, gap = 6, bw = (W - padL - padR - gap * (n - 1)) / n;
    var svg = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + opts.aria + '">';
    values.forEach(function (val, i) {
      var x = padL + i * (bw + gap);
      var hgt = val ? (H - padT - padB) * val / max : 0;
      var y = H - padB - hgt;
      var color = val === null ? 'none' : (opts.colorFor ? opts.colorFor(i, val) : '#4f95e6');
      if (val === null) {
        svg += '<rect x="' + x + '" y="' + (H - padB - 2) + '" width="' + bw + '" height="2" fill="#c9cdd2"/>';
        svg += '<text x="' + (x + bw / 2) + '" y="' + (H - padB - 8) + '" text-anchor="middle">none</text>';
      } else {
        svg += '<rect x="' + x + '" y="' + y + '" width="' + bw + '" height="' + Math.max(hgt, 1) + '" rx="3" fill="' + color + '"/>';
        svg += '<text class="val-label" x="' + (x + bw / 2) + '" y="' + (y - 5) + '" text-anchor="middle">' + opts.fmt(val) + '</text>';
      }
      svg += '<text x="' + (x + bw / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + labels[i] + '</text>';
    });
    return svg + '</svg>';
  }

  function renderDetails() {
    var pane = document.getElementById('pane-details');
    pane.innerHTML = '';
    var s = SEGS[state.selected];
    if (!s) {
      pane.appendChild(el('h2', { text: 'Road details' }));
      pane.appendChild(el('p', { 'class': 'hint', text: 'Tap a road on the map, or pick one from a list, to see its numbers and its traffic year by year.' }));
      return;
    }
    pane.appendChild(el('p', { 'class': 'eyebrow', text: 'One-mile segment' }));
    pane.appendChild(el('h2', { text: s.name }));
    var pills = el('div', { 'class': 'detail-wards' });
    s.wards.forEach(function (w) {
      var r = wardRank(s, w, 'comb');
      pills.appendChild(el('span', { 'class': 'pill' + (r === 1 ? ' hot' : ''),
        text: 'Ward ' + w + (r !== null ? ' · #' + r : ' · not ranked') }));
    });
    pane.appendChild(pills);

    // flags about the counts
    var counted = COUNT_YEARS.filter(function (y) { return s.counts[y] !== null; });
    var flags = [];
    if (s.recent.volume === null) flags.push('No traffic count in FY25 or FY26: its most recent count is from ' + counted[counted.length - 1] +
      '. The Recent view cannot rank it, and the Highest number may not reflect today.');
    if (counted.length === 1) flags.push('Counted in only one year (' + counted[0] + ').');
    if (s.rule.volume && s.recent.volume && s.recent.volume < 0.85 * s.rule.volume)
      flags.push('Recent traffic is ' + Math.round(100 * (1 - s.recent.volume / s.rule.volume)) + '% below its highest count, so the Highest view overstates it today.');
    flags.forEach(function (f) { pane.appendChild(el('p', { 'class': 'flag', text: f })); });

    // Highest vs recent
    var t = el('table', { 'class': 'compare' });
    var cur = state.view;
    t.innerHTML = '<thead><tr><th></th><th class="' + (cur === 'rule' ? 'is-current' : '') + '">Highest</th><th class="' +
      (cur === 'recent' ? 'is-current' : '') + '">Recent</th></tr></thead>';
    var body = el('tbody');
    function tr(label, a, b) {
      body.appendChild(el('tr', { html: '<td>' + label + '</td><td class="' + (cur === 'rule' ? 'is-current' : '') + '">' + a +
        '</td><td class="' + (cur === 'recent' ? 'is-current' : '') + '">' + b + '</td>' }));
    }
    tr('Vehicles per day', fmt(s.rule.volume), fmt(s.recent.volume));
    tr('Capacity (' + s.lanes + ' lanes)', fmt(s.capacity), fmt(s.capacity));
    tr('V/C ratio', fmtVC(s.rule.vc), fmtVC(s.recent.vc));
    tr('Crashes', fmt(s.rule.collisions) + '<br><small>2016–Aug 2026</small>', fmt(s.recent.collisions) + '<br><small>since Jul 2024</small>');
    tr('Citywide combined rank', s.rule.comb_rank ? '#' + s.rule.comb_rank : '—', s.recent.comb_rank ? '#' + s.recent.comb_rank : '—');
    s.wards.forEach(function (w) {
      var a = wardRank(s, w, 'comb', 'rule'), b = wardRank(s, w, 'comb', 'recent');
      tr('Rank in Ward ' + w, a ? '#' + a : '—', b ? '#' + b : '—');
    });
    t.appendChild(body);
    pane.appendChild(t);

    // year by year
    pane.appendChild(el('h3', { text: 'Traffic count by count year (vehicles per day)' }));
    var maxCount = Math.max.apply(null, COUNT_YEARS.map(function (y) { return s.counts[y] || 0; }));
    var chart = el('div', { html: barChart(COUNT_YEARS.map(function (y) { return s.counts[y]; }), COUNT_YEARS, {
      aria: 'Traffic count by year', fmt: function (x) { return x >= 10000 ? Math.round(x / 1000) + 'k' : (x / 1000).toFixed(1) + 'k'; },
      colorFor: function (i, val) { return val === maxCount ? '#f0a73a' : (i >= 3 ? '#1c5cab' : '#9ec5f4'); }
    }) });
    pane.appendChild(chart);
    pane.appendChild(el('p', { 'class': 'chart-note', text: 'Orange = the highest count (what the Highest view uses). Dark blue = FY25–26 (what the Recent view uses).' }));

    pane.appendChild(el('h3', { text: 'Crashes per year' }));
    var years = Object.keys(s.crashes_by_year);
    pane.appendChild(el('div', { html: barChart(years.map(function (y) { return s.crashes_by_year[y]; }),
      years.map(function (y) { return "'" + y.slice(2) + (y === '2026' ? '*' : ''); }), {
        aria: 'Crashes per year', fmt: function (x) { return String(x); }, colorFor: function () { return '#d0581a'; }
      }) }));
    pane.appendChild(el('p', { 'class': 'chart-note', text: '*2026 runs through August only.' }));
  }

  function select(id, opts) {
    state.selected = id;
    var s = SEGS[id];
    highlight.setLatLngs(s.path);
    if (!map.hasLayer(highlight)) highlight.addTo(map);
    highlight.bringToBack();
    if (opts && opts.zoom) map.fitBounds(L.latLngBounds(s.path), { padding: [60, 60], maxZoom: 15 });
    renderDetails();
    if (opts && opts.openDetails) {
      showTab('details');
      if (panel.getAttribute('data-state') === 'peek') setSheet('half');
    }
    document.querySelectorAll('.row').forEach(function (r) { r.classList.toggle('is-selected', Number(r.getAttribute('data-id')) === id); });
  }

  // ---------- controls ----------
  function pressGroup(attr, value) {
    document.querySelectorAll('[' + attr + ']').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute(attr) === value));
    });
  }
  document.querySelectorAll('[data-view]').forEach(function (b) {
    b.addEventListener('click', function () {
      state.view = b.getAttribute('data-view'); pressGroup('data-view', state.view); refresh();
      try { localStorage.setItem('nrp.view', state.view); } catch (e) { /* not saved */ }
    });
  });
  document.querySelectorAll('[data-color]').forEach(function (b) {
    b.addEventListener('click', function () { state.color = b.getAttribute('data-color'); pressGroup('data-color', state.color); refresh(); });
  });
  document.querySelectorAll('[data-toggle]').forEach(function (b) {
    b.addEventListener('click', function () {
      var k = b.getAttribute('data-toggle');
      var key = k === 'wards' ? 'wardLines' : k;
      state[key] = !state[key];
      b.setAttribute('aria-pressed', String(state[key]));
      refresh();
    });
  });

  function refresh() {
    restyle();
    updateLayers();
    renderLegend();
    renderWards();
    renderTop();
    renderSearch();
    renderDetails();
  }

  // open a ward or road from the address, e.g. advanced.html#ward=5 or #road=Flood
  function fromHash() {
    var h = decodeURIComponent(location.hash.slice(1));
    var m = /^ward=(\d)$/.exec(h);
    if (m) { showTab('wards'); pickWard(Number(m[1])); return; }
    m = /^seg=(\d+)$/.exec(h);
    if (m && SEGS[Number(m[1])]) { select(Number(m[1]), { zoom: true, openDetails: true }); return; }
    m = /^road=(.+)$/.exec(h);
    if (m) { showTab('search'); searchInput.value = m[1]; renderSearch(); setSheet('half'); }
  }

  // start on the Highest/Recent choice made on either map
  try { if (localStorage.getItem('nrp.view') === 'recent') { state.view = 'recent'; pressGroup('data-view', 'recent'); } } catch (e) { /* storage blocked */ }
  fitHome();
  refresh();
  fromHash();
  window.addEventListener('hashchange', fromHash);
})();
