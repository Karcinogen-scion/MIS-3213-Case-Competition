/* Helpers for the home map (index.html): map setup, color bands, rankings and segment cards.
   Everything reads the current view: 'rule' (Highest: each segment's highest count, all crashes)
   or 'recent' (FY25–26 counts, crashes since July 2024), the same two views as the advanced map. */
window.SimpleMap = (function () {
  'use strict';
  var D = window.SITE_DATA, SEGS = D.segments;

  var CROWD = [
    { max: 0.5, color: '#6da7ec', w: 4, word: 'Under 0.50 · light' },
    { max: 0.75, color: '#2a78d6', w: 5.5, word: '0.50–0.75 · moderate' },
    { max: 1.0, color: '#1c5cab', w: 7, word: '0.75–1.00 · near capacity' },
    { max: Infinity, color: '#0d366b', w: 9, word: 'Over 1.00 · over capacity' }
  ];
  var CRASH_COLORS = ['#ec8a4f', '#d0581a', '#9a3d0d', '#5e2408'], CRASH_W = [4, 5.5, 7, 9];
  var CRASH_BREAKS = { rule: [50, 150, 300], recent: [10, 30, 60] }; // same breaks as the advanced map
  var PLAIN = '#7d8691', FADED = '#c3c8ce', TOP = '#8f1d23', NEXT = '#e57373';

  // ---------- view: Highest or Recent (shared with the advanced map) ----------
  var VIEW = {
    rule: { name: 'Highest', counts: 'each segment\'s highest ACOG count (FY19–FY26)', crashes: 'Jan 2016 – Aug 2026', crashesShort: 'since 2016' },
    recent: { name: 'Recent', counts: 'FY25–FY26 ACOG counts only', crashes: 'since July 2024', crashesShort: 'since Jul 2024' }
  };
  var view = 'rule';
  try { if (localStorage.getItem('nrp.view') === 'recent') view = 'recent'; } catch (e) { /* storage blocked: start on Highest */ }
  function getView() { return view; }
  function setView(v) { view = v === 'recent' ? 'recent' : 'rule'; try { localStorage.setItem('nrp.view', view); } catch (e) { /* not saved */ } }
  function viewInfo() { return VIEW[view]; }
  function d(s) { return s[view]; }

  function band(list, x) { for (var i = 0; i < list.length; i++) if (x < list[i].max) return list[i]; }
  function crowd(s) { return d(s).vc === null ? null : band(CROWD, d(s).vc); }
  function crashBands() {
    var b = CRASH_BREAKS[view];
    return [
      { max: b[0], word: 'Under ' + b[0] }, { max: b[1], word: b[0] + '–' + b[1] },
      { max: b[2], word: b[1] + '–' + b[2] }, { max: Infinity, word: 'Over ' + b[2] }
    ].map(function (x, i) { x.color = CRASH_COLORS[i]; x.w = CRASH_W[i]; return x; });
  }
  function crash(s) { return band(crashBands(), d(s).collisions); }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  // "12th Ave NE/SE: Main St / Alameda St – Robinson St" -> road + "from ... to ..."
  function parts(s) {
    var i = s.name.indexOf(': ');
    var road = s.name.slice(0, i), span = s.name.slice(i + 2).split(' – ');
    return { road: road, span: span.length === 2 ? 'From ' + span[0] + ' to ' + span[1] : s.name.slice(i + 2) };
  }
  var LANES = { '2': '2-lane', '3': '3-lane', '4U': '4-lane undivided', '4D': '4-lane divided', '5': '5-lane w/ center turn lane', '6U': '6-lane undivided', '6D': '6-lane divided', '1W2': '2-lane one-way', '1W3': '3-lane one-way' };
  function countYear(s, volume, years) { return years.filter(function (y) { return s.counts[y] === volume; })[0]; }

  // ---------- rankings ----------
  function byCombined() { return SEGS.filter(function (s) { return d(s).comb_rank; }).sort(function (a, b) { return d(a).comb_rank - d(b).comb_rank || d(b).vc - d(a).vc; }); }
  function byFull() { return SEGS.filter(function (s) { return d(s).vc !== null; }).sort(function (a, b) { return d(b).vc - d(a).vc; }); }
  function byCrashes() { return SEGS.slice().sort(function (a, b) { return d(b).collisions - d(a).collisions; }); }
  function wardRank(s, k) { var r = d(s).ward_ranks[k]; return r ? r.comb : null; }
  function inWard(k) {
    return SEGS.filter(function (s) { return wardRank(s, k) !== null; })
      .sort(function (a, b) { return wardRank(a, k) - wardRank(b, k) || d(b).vc - d(a).vc; });
  }
  function noCount() { return SEGS.filter(function (s) { return d(s).vc === null; }).length; }

  // ---------- map ----------
  function makeMap(id, opts) {
    opts = opts || {};
    var map = L.map(id, { zoomControl: true, zoomSnap: 0.25, tap: true });
    var ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/';
    L.tileLayer(ESRI + 'World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, attribution: 'Tiles &copy; Esri' }).addTo(map);
    L.tileLayer(ESRI + 'World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 16, opacity: 0.9 }).addTo(map);

    var wardShapes = {};
    L.geoJSON(D.wards, {
      style: { color: '#5b6470', weight: 1.5, dashArray: '5 5', fillOpacity: 0 },
      interactive: false,
      onEachFeature: function (f, layer) { wardShapes[f.properties.ward] = layer; }
    }).addTo(map);

    var halo = L.layerGroup().addTo(map), roads = L.layerGroup().addTo(map);
    var phone = function () { return window.innerWidth < 900; };
    function home() {
      return L.latLngBounds(SEGS.filter(function (s) { return !phone() || s.wards.join() !== '5'; })
        .reduce(function (a, s) { return a.concat(s.path); }, []));
    }
    // keep fitted things out from under the phone drawer
    function pad(p) {
      var below = opts.coveredBottom ? opts.coveredBottom() : 0;
      return { paddingTopLeft: [p, p], paddingBottomRight: [p, p + below] };
    }

    // style(s) returns {color, weight, dash} or null to hide
    function draw(style) {
      roads.clearLayers();
      SEGS.forEach(function (s) {
        var st = style(s); if (!st) return;
        L.polyline(s.path, { color: '#fff', weight: st.weight + 3, opacity: 0.95, interactive: false }).addTo(roads);
        var line = L.polyline(s.path, { color: st.color, weight: st.weight, opacity: 1, lineCap: 'round', dashArray: st.dash || null }).addTo(roads);
        if (opts.onPick) line.on('click', function () { opts.onPick(s); });
      });
    }
    function highlight(list) {
      halo.clearLayers();
      (list || []).forEach(function (s) { L.polyline(s.path, { color: '#f0a73a', weight: 18, opacity: 0.7, interactive: false }).addTo(halo); });
    }
    function fit(list) {
      if (!list || !list.length) { map.fitBounds(home(), pad(16)); return; }
      var pts = list.reduce(function (a, s) { return a.concat(s.path); }, []);
      var o = pad(40); o.maxZoom = 15;
      map.fitBounds(L.latLngBounds(pts), o);
    }
    function fitWard(k) {
      if (!wardShapes[k]) return;
      var b = L.latLngBounds(wardShapes[k].getBounds().getSouthWest(), wardShapes[k].getBounds().getNorthEast());
      inWard(k).slice(0, 3).forEach(function (s) { s.path.forEach(function (p) { b.extend(p); }); }); // keep its top roads in view
      map.fitBounds(b, pad(16));
    }
    function setWard(k) {
      Object.keys(wardShapes).forEach(function (w) {
        wardShapes[w].setStyle(+w === k ? { color: '#9a5800', weight: 3, dashArray: null, fillColor: '#f0a73a', fillOpacity: 0.1 }
          : { color: '#5b6470', weight: 1.5, dashArray: '5 5', fillOpacity: 0 });
      });
    }
    return { map: map, draw: draw, highlight: highlight, fit: fit, fitWard: fitWard, setWard: setWard };
  }

  // ---------- styles ----------
  var NONE = { color: FADED, weight: 3, dash: '4 7' }; // no count in this view
  var styles = {
    plain: function () { return { color: PLAIN, weight: 4 }; },
    crowd: function (s) { var b = crowd(s); return b ? { color: b.color, weight: b.w } : NONE; },
    crash: function (s) { var b = crash(s); return { color: b.color, weight: b.w }; },
    top: function (n) {
      return function (s) {
        var r = d(s).comb_rank;
        return r === 1 ? { color: TOP, weight: 10 } : r && r <= n ? { color: NEXT, weight: 7 } : d(s).vc === null ? NONE : { color: FADED, weight: 3 };
      };
    },
    ward: function (k) {
      return function (s) {
        var r = wardRank(s, k);
        if (r === 1) return { color: TOP, weight: 10 };
        if (r !== null && r <= 3) return { color: NEXT, weight: 7 };
        if (s.wards.indexOf(k) < 0) return { color: FADED, weight: 2.5 };          // outside this ward
        return d(s).vc === null ? { color: PLAIN, weight: 3, dash: '4 7' } : { color: PLAIN, weight: 4 }; // in the ward
      };
    }
  };
  function swatch(color, word, dash) {
    return '<span><i style="background:' + (dash ? 'repeating-linear-gradient(90deg,' + color + ' 0 6px,transparent 6px 10px)' : color) + '"></i>' + word + '</span>';
  }
  var noneKey = function (c) { return view === 'recent' ? swatch(c || FADED, 'No FY25–26 count', true) : ''; };
  var keys = {
    crowd: function () { return CROWD.map(function (b) { return swatch(b.color, b.word); }).join('') + noneKey(); },
    crash: function () { return crashBands().map(function (b) { return swatch(b.color, b.word); }).join('') + '<span class="small">collisions per segment, ' + VIEW[view].crashes + '</span>'; },
    top: function (n, labels) {
      labels = labels || ['#1 combined', 'Top ' + n, 'Other roads'];
      return swatch(TOP, labels[0]) + swatch(NEXT, labels[1]) + (labels[3] ? swatch(PLAIN, labels[3]) : '') + swatch(FADED, labels[2]) + noneKey(labels[3] ? PLAIN : FADED);
    }
  };

  // ---------- segment card ----------
  function card(s, rank, opts) {
    opts = opts || {};
    var p = parts(s), c = crowd(s), r = d(s), info = VIEW[view];
    var facts = '<span class="fact"><i style="background:' + (c ? c.color : FADED) + '"></i>V/C ' + (c ? r.vc.toFixed(2) : '—') + '</span>' +
      '<span class="fact"><i style="background:' + crash(s).color + '"></i>' + fmt(r.collisions) + ' collisions</span>';
    if (opts.top && rank !== r.comb_rank && r.comb_rank) facts += '<span class="fact">Citywide #' + r.comb_rank + '</span>';
    var more;
    if (c) {
      var years = view === 'rule' ? D.summary.count_years : D.summary.recent_years;
      more = 'Volume ' + fmt(r.volume) + ' vpd (' + countYear(s, r.volume, years) + ') ÷ capacity ' + fmt(s.capacity) + ' vpd (' + LANES[s.lanes] + ', ACOG LOS E) = V/C ' + r.vc.toFixed(3) + '. ';
    } else if (view === 'recent' && s.rule.volume) {
      more = 'No FY25–26 count, so no V/C in the Recent view. Its last count was ' + fmt(s.rule.volume) + ' vpd (' + countYear(s, s.rule.volume, D.summary.count_years) + '). ';
    } else {
      more = 'No ACOG count on this segment, so no V/C. ';
    }
    more += fmt(r.collisions) + ' collisions, ' + info.crashes + '. ';
    if (r.comb_rank) more += 'V/C rank #' + r.vc_rank + ' + collision rank #' + r.coll_rank + ' = score ' + r.score + ' → combined rank #' + r.comb_rank + ' of ' + byCombined().length + '.';
    else more += 'Not in the combined ranking (' + (r.vc === null ? 'no V/C' : 'no collisions') + ' in this view).';
    more += ' ' + (s.wards.length > 1 ? 'Wards ' : 'Ward ') + s.wards.join(', ') + '.';
    return '<li><button type="button" class="card" data-id="' + s.id + '" aria-pressed="' + (opts.open ? 'true' : 'false') + '">' +
      '<span class="badge' + (rank === 1 && opts.top ? ' first' : '') + '">' + (rank || '–') + '</span>' +
      '<span><b class="road">' + esc(p.road) + '</b><span class="span">' + esc(p.span) + '</span>' +
      '<span class="facts">' + facts + '</span>' +
      '<span class="more">' + esc(more) + '</span></span></button></li>';
  }
  // wire a list of cards to the map: tap = highlight + zoom
  function wire(container, m, onSelect) {
    container.querySelectorAll('.card').forEach(function (b) {
      b.addEventListener('click', function () {
        var on = b.getAttribute('aria-pressed') !== 'true';
        container.querySelectorAll('.card').forEach(function (o) { o.setAttribute('aria-pressed', 'false'); });
        b.setAttribute('aria-pressed', String(on));
        var s = seg(+b.dataset.id);
        m.highlight(on ? [s] : []);
        if (on) m.fit([s]);
        if (onSelect) onSelect(on ? s : null);
      });
    });
  }
  function seg(id) { return SEGS.filter(function (s) { return s.id === id; })[0]; }

  return {
    D: D, SEGS: SEGS, parts: parts, fmt: fmt, esc: esc, crowd: crowd, crash: crash,
    getView: getView, setView: setView, viewInfo: viewInfo, noCount: noCount,
    byCombined: byCombined, byFull: byFull, byCrashes: byCrashes, inWard: inWard, wardRank: wardRank,
    makeMap: makeMap, styles: styles, keys: keys, card: card, wire: wire, seg: seg
  };
})();
