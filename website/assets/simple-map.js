/* Helpers for the home map (index.html): map setup, color bands, rankings and segment cards. */
window.SimpleMap = (function () {
  'use strict';
  var D = window.SITE_DATA, SEGS = D.segments;

  var CROWD = [
    { max: 0.5, color: '#6da7ec', w: 4, word: 'Under 0.50 · light' },
    { max: 0.75, color: '#2a78d6', w: 5.5, word: '0.50–0.75 · moderate' },
    { max: 1.0, color: '#1c5cab', w: 7, word: '0.75–1.00 · near capacity' },
    { max: Infinity, color: '#0d366b', w: 9, word: 'Over 1.00 · over capacity' }
  ];
  var CRASH = [
    { max: 50, color: '#ec8a4f', w: 4, word: 'Under 50' },
    { max: 150, color: '#d0581a', w: 5.5, word: '50–150' },
    { max: 300, color: '#9a3d0d', w: 7, word: '150–300' },
    { max: Infinity, color: '#5e2408', w: 9, word: 'Over 300' }
  ];
  var PLAIN = '#7d8691', FADED = '#c3c8ce', TOP = '#8f1d23', NEXT = '#e57373';

  function band(list, x) { for (var i = 0; i < list.length; i++) if (x < list[i].max) return list[i]; }
  function crowd(s) { return s.rule.vc === null ? null : band(CROWD, s.rule.vc); }
  function crash(s) { return band(CRASH, s.rule.collisions); }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // "12th Ave NE/SE: Main St / Alameda St – Robinson St" -> road + "from ... to ..."
  function parts(s) {
    var i = s.name.indexOf(': ');
    var road = s.name.slice(0, i), span = s.name.slice(i + 2).split(' – ');
    return { road: road, span: span.length === 2 ? 'From ' + span[0] + ' to ' + span[1] : s.name.slice(i + 2) };
  }
  var LANES = { '2': '2-lane', '3': '3-lane', '4U': '4-lane undivided', '4D': '4-lane divided', '5': '5-lane w/ center turn lane', '6U': '6-lane undivided', '6D': '6-lane divided', '1W2': '2-lane one-way', '1W3': '3-lane one-way' };
  function perYear(s) { return Math.round(s.rule.collisions / 10.6); } // Jan 2016 – Aug 2026

  // ---------- rankings ----------
  function byCombined() { return SEGS.filter(function (s) { return s.rule.comb_rank; }).sort(function (a, b) { return a.rule.comb_rank - b.rule.comb_rank || b.rule.vc - a.rule.vc; }); }
  function byFull() { return SEGS.filter(function (s) { return s.rule.vc !== null; }).sort(function (a, b) { return b.rule.vc - a.rule.vc; }); }
  function byCrashes() { return SEGS.slice().sort(function (a, b) { return b.rule.collisions - a.rule.collisions; }); }
  function wardRank(s, k) { var r = s.rule.ward_ranks[k]; return r ? r.comb : null; }
  function inWard(k) {
    return SEGS.filter(function (s) { return wardRank(s, k) !== null; })
      .sort(function (a, b) { return wardRank(a, k) - wardRank(b, k) || b.rule.vc - a.rule.vc; });
  }

  // ---------- map ----------
  function makeMap(id, opts) {
    opts = opts || {};
    var map = L.map(id, { zoomControl: true, zoomSnap: 0.25, scrollWheelZoom: !opts.noScroll, tap: true });
    var ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/';
    L.tileLayer(ESRI + 'World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, attribution: 'Tiles &copy; Esri' }).addTo(map);
    L.tileLayer(ESRI + 'World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, opacity: 0.9 }).addTo(map);

    var wardShapes = {};
    var wards = L.geoJSON(D.wards, {
      style: { color: '#5b6470', weight: 1.5, dashArray: '5 5', fillOpacity: 0 },
      interactive: !!opts.wardClick,
      onEachFeature: function (f, layer) {
        wardShapes[f.properties.ward] = layer;
        if (opts.wardClick) layer.on('click', function () { opts.wardClick(f.properties.ward); });
      }
    }).addTo(map);

    var pins = {};
    if (opts.wardPins) D.wards.features.forEach(function (f) {
      var k = f.properties.ward;
      pins[k] = L.marker(f.properties.label, {
        icon: L.divIcon({ className: 'ward-pin', html: String(k), iconSize: [38, 38] }),
        title: 'Ward ' + k, keyboard: true
      }).addTo(map);
      if (opts.wardClick) pins[k].on('click', function () { opts.wardClick(k); });
    });

    var halo = L.layerGroup().addTo(map), roads = L.layerGroup().addTo(map), lines = {};
    var home = L.latLngBounds(SEGS.filter(function (s) { return window.innerWidth > 760 || s.wards.join() !== '5'; })
      .reduce(function (a, s) { return a.concat(s.path); }, []));

    // style(s) returns {color, weight} or null to hide
    function draw(style) {
      roads.clearLayers(); lines = {};
      SEGS.forEach(function (s) {
        var st = style(s); if (!st) return;
        L.polyline(s.path, { color: '#fff', weight: st.weight + 3, opacity: 0.95, interactive: false }).addTo(roads);
        var line = L.polyline(s.path, { color: st.color, weight: st.weight, opacity: 1, lineCap: 'round' }).addTo(roads);
        if (opts.onPick) line.on('click', function () { opts.onPick(s); });
        lines[s.id] = line;
      });
    }
    function highlight(list) {
      halo.clearLayers();
      (list || []).forEach(function (s) { L.polyline(s.path, { color: '#f0a73a', weight: 18, opacity: 0.7, interactive: false }).addTo(halo); });
    }
    function fit(list) {
      if (!list || !list.length) { map.fitBounds(home, { padding: [16, 16] }); return; }
      var pts = list.reduce(function (a, s) { return a.concat(s.path); }, []);
      map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
    }
    function fitWard(k) {
      if (!wardShapes[k]) return;
      var b = L.latLngBounds(wardShapes[k].getBounds().getSouthWest(), wardShapes[k].getBounds().getNorthEast());
      inWard(k).slice(0, 3).forEach(function (s) { s.path.forEach(function (p) { b.extend(p); }); }); // keep its top roads in view
      map.fitBounds(b, { padding: [16, 16] });
    }
    function setWard(k) {
      Object.keys(wardShapes).forEach(function (w) {
        wardShapes[w].setStyle(+w === k ? { color: '#9a5800', weight: 3, dashArray: null, fillColor: '#f0a73a', fillOpacity: 0.1 }
          : { color: '#5b6470', weight: 1.5, dashArray: '5 5', fillOpacity: 0 });
      });
      Object.keys(pins).forEach(function (w) { var e = pins[w].getElement(); if (e) { e.classList.toggle('on', +w === k); e.style.display = k && +w !== k ? 'none' : ''; } });
    }
    map.fitBounds(home, { padding: [16, 16] });
    return { map: map, draw: draw, highlight: highlight, fit: fit, fitWard: fitWard, setWard: setWard };
  }

  // ---------- styles ----------
  var styles = {
    plain: function () { return { color: PLAIN, weight: 4 }; },
    crowd: function (s) { var b = crowd(s); return b ? { color: b.color, weight: b.w } : { color: FADED, weight: 3 }; },
    crash: function (s) { var b = crash(s); return { color: b.color, weight: b.w }; },
    top: function (n) {
      return function (s) {
        var r = s.rule.comb_rank;
        return r === 1 ? { color: TOP, weight: 10 } : r && r <= n ? { color: NEXT, weight: 7 } : { color: FADED, weight: 3 };
      };
    },
    ward: function (k) {
      return function (s) {
        var r = wardRank(s, k);
        return r === 1 ? { color: TOP, weight: 10 } : r !== null && r <= 3 ? { color: NEXT, weight: 7 } : r !== null ? { color: PLAIN, weight: 4 } : { color: FADED, weight: 2.5 };
      };
    }
  };
  var keys = {
    crowd: CROWD.map(function (b) { return '<span><i style="background:' + b.color + '"></i>' + b.word + '</span>'; }).join(''),
    crash: CRASH.map(function (b) { return '<span><i style="background:' + b.color + '"></i>' + b.word + '</span>'; }).join('') + '<span class="small">collisions per segment</span>',
    top: '<span><i style="background:' + TOP + '"></i>#1 combined</span><span><i style="background:' + NEXT + '"></i>Top 10</span><span><i style="background:' + FADED + '"></i>Other roads</span>'
  };

  // ---------- road card ----------
  function card(s, rank, opts) {
    opts = opts || {};
    var p = parts(s), c = crowd(s);
    var facts = '';
    var r = s.rule;
    facts += '<span class="fact"><i style="background:' + (c ? c.color : FADED) + '"></i>V/C ' + (c ? r.vc.toFixed(2) : '—') + '</span>';
    facts += '<span class="fact"><i style="background:' + crash(s).color + '"></i>' + fmt(r.collisions) + ' collisions</span>';
    if (opts.top && rank !== r.comb_rank && r.comb_rank) facts += '<span class="fact">Citywide #' + r.comb_rank + '</span>';
    var yr = D.summary.count_years.filter(function (y) { return s.counts[y] === r.volume; })[0];
    var more = c ? 'Volume ' + fmt(r.volume) + ' vpd (' + yr + ') ÷ capacity ' + fmt(s.capacity) + ' vpd (' + LANES[s.lanes] + ', ACOG LOS E) = V/C ' + r.vc.toFixed(3) + '. '
                 : 'No ACOG count on this segment, so no V/C. ';
    more += fmt(r.collisions) + ' collisions, Jan 2016 – Aug 2026. ' +
      (r.comb_rank ? 'V/C rank #' + r.vc_rank + ' + collision rank #' + r.coll_rank + ' = score ' + r.score + ' → combined rank #' + r.comb_rank + ' of ' + byCombined().length + '.'
                   : 'Not in the combined ranking (no V/C).') +
      ' ' + (s.wards.length > 1 ? 'Wards ' : 'Ward ') + s.wards.join(', ') + '.';
    return '<li><button type="button" class="card" data-id="' + s.id + '" aria-pressed="false">' +
      '<span class="badge' + (rank === 1 && opts.top ? ' first' : '') + '">' + (rank || '') + '</span>' +
      '<span><b class="road">' + esc(p.road) + '</b><span class="span">' + esc(p.span) + '</span>' +
      '<span class="facts">' + facts + '</span>' +
      '<span class="more">' + esc(more) + (opts.extra || '') + '</span></span></button></li>';
  }
  // wire a list of cards to the map: tap = highlight + zoom
  function wire(container, m, onSelect) {
    container.querySelectorAll('.card').forEach(function (b) {
      b.addEventListener('click', function () {
        var on = b.getAttribute('aria-pressed') !== 'true';
        container.querySelectorAll('.card').forEach(function (o) { o.setAttribute('aria-pressed', 'false'); });
        b.setAttribute('aria-pressed', String(on));
        var s = SEGS.filter(function (x) { return x.id === +b.dataset.id; })[0];
        m.highlight(on ? [s] : []);
        if (on) { m.fit([s]); if (window.innerWidth <= 760) document.getElementById('map').scrollIntoView({ behavior: 'smooth' }); }
        if (onSelect) onSelect(on ? s : null);
      });
    });
  }
  function seg(id) { return SEGS.filter(function (s) { return s.id === id; })[0]; }

  return {
    D: D, SEGS: SEGS, parts: parts, fmt: fmt, esc: esc, crowd: crowd, crash: crash,
    byCombined: byCombined, byFull: byFull, byCrashes: byCrashes, inWard: inWard, wardRank: wardRank,
    makeMap: makeMap, styles: styles, keys: keys, card: card, wire: wire, seg: seg
  };
})();
