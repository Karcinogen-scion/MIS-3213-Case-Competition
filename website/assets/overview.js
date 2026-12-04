/* Overview page: every number comes from data/site-data.js, so the page always matches the map and the analysis. */
(function () {
  'use strict';
  var D = window.SITE_DATA;
  if (!D) return;
  var S = D.segments;

  function fmt(n) { return n === null || n === undefined ? '—' : Number(n).toLocaleString('en-US'); }
  function vc(x) { return x === null || x === undefined ? '—' : x.toFixed(2); }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function maxBy(list, f) { return list.reduce(function (a, b) { return f(b) > f(a) ? b : a; }); }
  function setText(sel, text) { document.querySelectorAll(sel).forEach(function (n) { n.textContent = text; }); }
  function mapLink(s, label) { return '<a href="index.html#seg=' + s.id + '">' + esc(label || s.name) + '</a>'; }
  function wardRank(s, view, w) { var r = s[view].ward_ranks[w]; return r ? r.comb : null; }
  function lastCounted(s) { var ys = D.summary.count_years.filter(function (y) { return s.counts[y] !== null; }); return ys[ys.length - 1]; }

  // ---------- key numbers ----------
  document.querySelectorAll('[data-stat]').forEach(function (n) { n.textContent = fmt(D.summary[n.getAttribute('data-stat')]); });

  // ---------- findings ----------
  var busiest = maxBy(S, function (s) { return s.rule.volume || 0; });
  var fullest = maxBy(S, function (s) { return s.rule.vc || 0; });
  var crashiest = maxBy(S, function (s) { return s.rule.collisions; });
  var byComb = S.filter(function (s) { return s.rule.comb_rank; }).sort(function (a, b) { return a.rule.comb_rank - b.rule.comb_rank || b.rule.vc - a.rule.vc; });
  setText('[data-fact="busiest_name"]', busiest.name);
  setText('[data-fact="busiest_volume"]', fmt(busiest.rule.volume));
  setText('[data-fact="fullest_name"]', fullest.name);
  setText('[data-fact="fullest_vc"]', vc(fullest.rule.vc) + (fullest.rule.vc > 1 ? ', over capacity' : ''));
  setText('[data-fact="crashiest_name"]', crashiest.name);
  setText('[data-fact="crashiest_count"]', fmt(crashiest.rule.collisions));
  setText('[data-fact="comb1_name"]', byComb[0].name);
  setText('[data-fact="comb2_name"]', byComb[1].name);

  // Q5: how a citywide top 20 spreads across the wards
  var top20 = byComb.filter(function (s) { return s.rule.comb_rank <= 20; });
  var perWard = {}, segsPerWard = {};
  for (var w = 1; w <= 8; w++) { perWard[w] = 0; segsPerWard[w] = 0; }
  top20.forEach(function (s) { s.wards.forEach(function (w) { perWard[w]++; }); });
  S.forEach(function (s) { s.wards.forEach(function (w) { segsPerWard[w]++; }); });
  var biggest = Object.keys(segsPerWard).reduce(function (a, b) { return segsPerWard[b] > segsPerWard[a] ? b : a; });
  var most = Math.max.apply(null, Object.keys(perWard).map(function (k) { return perWard[k]; }));
  var mostWards = Object.keys(perWard).filter(function (k) { return perWard[k] === most; });
  var bigTop = top20.filter(function (s) { return s.wards.indexOf(Number(biggest)) >= 0; });
  var gap = 'Ward ' + biggest + ' has the most road segments (' + segsPerWard[biggest] + ') but ' +
    (bigTop.length === 0 ? 'none' : 'only ' + bigTop.length) + ' in the citywide top 20';
  if (bigTop.length === 1 && bigTop[0].wards.length > 1) {
    gap += ', and that one is shared with Ward ' + bigTop[0].wards.filter(function (x) { return x !== Number(biggest); }).join(' and ');
  }
  gap += ', while Ward' + (mostWards.length > 1 ? 's ' + mostWards.join(' and ') + ' have ' : ' ' + mostWards[0] + ' has ') + most + (mostWards.length > 1 ? ' each.' : '.');
  setText('[data-fact="ward_gap"]', gap);

  // ---------- each ward's #1 ----------
  var tbody = document.querySelector('#ward-table tbody');
  for (var k = 1; k <= 8; k++) {
    var firsts = S.filter(function (s) { return wardRank(s, 'rule', k) === 1; });
    firsts.forEach(function (s, i) {
      var tr = document.createElement('tr');
      tr.innerHTML = '<td class="ward-cell">' + (i === 0 ? '<a href="index.html#ward=' + k + '">Ward ' + k + '</a>' +
        (firsts.length > 1 ? '<span class="tie">tied for #1</span>' : '') : '') + '</td>' +
        '<td>' + mapLink(s) + '</td><td class="num">' + vc(s.rule.vc) + '</td><td class="num">' + fmt(s.rule.collisions) +
        '</td><td class="num">#' + s.rule.comb_rank + '</td>';
      tbody.appendChild(tr);
    });
  }

  // ---------- Highest vs recent ----------
  function rankText(s, view) { return s[view].comb_rank ? '#' + s[view].comb_rank : '—'; }
  var dropped = S.filter(function (s) { return s.rule.volume && s.recent.volume; })
    .map(function (s) { return { s: s, change: s.recent.volume / s.rule.volume - 1 }; })
    .sort(function (a, b) { return a.change - b.change; });

  // callout 1: the biggest drop among roads the Highest view ranks highly
  var floodCase = dropped.filter(function (d) { return d.s.rule.comb_rank && d.s.rule.comb_rank <= 20 && d.change < -0.25; })[0] || dropped[0];
  var fs = floodCase.s;
  document.getElementById('callout-flood').innerHTML =
    '<span class="big">' + vc(fs.rule.vc) + '<span class="arrow">→</span>' + vc(fs.recent.vc) + '</span>' +
    '<strong>' + esc(fs.name) + '</strong>' +
    '<span class="sub">Its V/C in the Highest view comes from its ' + fmt(fs.rule.volume) + '-vehicle count. The latest count is ' +
    fmt(fs.recent.volume) + ' (' + Math.round(-floodCase.change * 100) + '% lower). It drops from ' + rankText(fs, 'rule') +
    ' to ' + rankText(fs, 'recent') + ' in the combined ranking.</span>';

  // callout 2: highly ranked roads with no recent count
  var stale = S.filter(function (s) { return s.recent.volume === null && s.rule.comb_rank; })
    .sort(function (a, b) { return a.rule.comb_rank - b.rule.comb_rank; });
  var topStale = stale[0];
  var staleRoads = stale.filter(function (s) { return s.road === topStale.road && s.rule.comb_rank <= 30; });
  document.getElementById('callout-robinson').innerHTML =
    '<span class="big">' + lastCounted(topStale) + '</span>' +
    '<strong>' + esc(topStale.name) + ' is #' + topStale.rule.comb_rank + ' citywide</strong>' +
    '<span class="sub">…but its only count is from ' + lastCounted(topStale) + '. ' + staleRoads.length + ' busy ' +
    esc(topStale.name.split(':')[0]) + ' segments have no count since then, so today\'s traffic there is unknown.</span>';

  // callout 3: how much of the data is thin
  document.getElementById('callout-thin').innerHTML =
    '<span class="big">' + D.summary.segments_no_recent_count + ' of ' + D.summary.segments + '</span>' +
    '<strong>segments have no count in FY25 or FY26</strong>' +
    '<span class="sub">and ' + D.summary.segments_counted_once + ' were counted in only one year.</span>';

  var ct = document.querySelector('#change-table tbody');
  dropped.filter(function (d) { return d.change <= -0.15 && d.s.rule.volume >= 8000; }).slice(0, 8).forEach(function (d) {
    var s = d.s, maxYear = D.summary.count_years.filter(function (y) { return s.counts[y] === s.rule.volume; })[0];
    var tr = document.createElement('tr');
    if (s === fs) tr.className = 'highlight';
    tr.innerHTML = '<td>' + mapLink(s) + '</td><td class="num">' + fmt(s.rule.volume) + ' <small>(' + maxYear + ')</small></td>' +
      '<td class="num">' + fmt(s.recent.volume) + '</td><td class="num down">' + Math.round(d.change * 100) + '%</td>' +
      '<td class="num">' + rankText(s, 'rule') + ' → ' + rankText(s, 'recent') + '</td>';
    ct.appendChild(tr);
  });

  var st = document.querySelector('#stale-table tbody');
  stale.slice(0, 8).forEach(function (s) {
    var tr = document.createElement('tr');
    tr.innerHTML = '<td>' + mapLink(s) + '</td><td class="num">' + lastCounted(s) + '</td><td class="num">' + fmt(s.rule.volume) +
      '</td><td class="num">#' + s.rule.comb_rank + '</td>';
    st.appendChild(tr);
  });
})();
