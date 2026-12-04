/* Home map (index.html): pick a question, the map answers it.
   Each screen has its own address (#top, #crowd, #crash, #ward=5, #search, #seg=12, #road=Flood),
   so the phone's Back button steps back through screens and links can open a screen directly. */
(function () {
  'use strict';
  var M = window.SimpleMap, panel = document.getElementById('panel');
  var m = M.makeMap('map', { onPick: function (s) { go('seg=' + s.id); } });
  var phone = function () { return window.innerWidth <= 760; };

  var ICONS = {
    top: ['#fbe3e4', '#8f1d23', '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>'],
    crowd: ['#dceafb', '#1c5cab', '<rect x="3" y="10" width="18" height="6" rx="2"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/><path d="M6 10l2-4h8l2 4z"/>'],
    crash: ['#fde4d3', '#9a3d0d', '<path d="M12 3l10 18H2z"/><rect x="11" y="9" width="2" height="6" fill="#fde4d3"/><rect x="11" y="16.5" width="2" height="2" fill="#fde4d3"/>'],
    ward: ['#fdf1dc', '#9a5800', '<path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"/>'],
    search: ['#eef0f2', '#464c55', '<circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M15 15l6 6" stroke="currentColor" stroke-width="2.5"/>']
  };
  function icon(k) { var i = ICONS[k]; return '<span class="icon" style="background:' + i[0] + ';color:' + i[1] + '"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + i[2] + '</svg></span>'; }
  function q(k, title, sub) { return '<button type="button" class="big-btn" data-go="' + k + '">' + icon(k) + '<span>' + title + '<small>' + sub + '</small></span><span class="chev" aria-hidden="true">›</span></button>'; }
  var back = '<button type="button" class="back-btn" data-go="">‹ All questions</button>';

  function list(segs, n, rank) { return '<ul class="cards">' + segs.slice(0, n).map(function (s, i) { return M.card(s, rank ? rank(s) : i + 1, { top: !!rank }); }).join('') + '</ul>'; }
  function city(s) { return s.rule.comb_rank; }
  function inW(k) { return function (s) { return M.wardRank(s, k); }; }

  // ---------- screens ----------
  function show(view, arg) {
    m.highlight([]); m.setWard(null);
    var h = '';
    if (view === 'top') {
      var top = M.byCombined(); m.draw(M.styles.top(10)); m.fit();
      h = back + '<h2>Top combined rank</h2><p>Each segment\'s V/C rank plus its collision rank; the lowest score is #1. <b>' + M.esc(M.parts(top[0]).road) + '</b> is #1. Tap a segment for its numbers.</p>' +
        '<div class="key">' + M.keys.top + '</div>' + list(top, 10, city);
    } else if (view === 'crowd') {
      m.draw(M.styles.crowd); m.fit();
      h = back + '<h2>Highest V/C ratio</h2><p>Daily volume divided by the ACOG LOS E capacity for the segment\'s lane type. Above 1.00 is over capacity.</p>' +
        '<div class="key">' + M.keys.crowd + '</div>' + list(M.byFull(), 5);
    } else if (view === 'crash') {
      m.draw(M.styles.crash); m.fit();
      h = back + '<h2>Most collisions</h2><p>Collisions placed on each one-mile segment, Jan 2016 – Aug 2026.</p>' +
        '<div class="key">' + M.keys.crash + '</div>' + list(M.byCrashes(), 5);
    } else if (view === 'ward') {
      h = back + '<h2>Top priority in each ward</h2><p>Combined rank recomputed within each ward. Pick a ward.</p><div class="ward-grid">' +
        [1, 2, 3, 4, 5, 6, 7, 8].map(function (k) { return '<button type="button" data-go="ward=' + k + '" aria-pressed="' + (k === arg) + '">Ward<b>' + k + '</b></button>'; }).join('') + '</div>';
      if (arg) {
        var w = M.inWard(arg); m.draw(M.styles.ward(arg)); m.setWard(arg); m.fitWard(arg);
        h += '<p>Ward ' + arg + '\'s top 3 by combined rank:</p>' + list(w, 3, inW(arg)) +
          '<p class="small">Segments on a ward boundary count for both wards (≥10% overlap). The <a href="advanced.html#ward=' + arg + '">advanced map</a> lists all ' + w.length + '.</p>';
      } else { m.draw(M.styles.plain); m.fit(); }
    } else if (view === 'search') {
      m.draw(M.styles.crowd); m.fit();
      h = back + '<h2>Look up a segment</h2><label class="visually-hidden" for="find">Street name</label>' +
        '<input id="find" class="search" type="search" placeholder="Type a street, like Robinson" autocomplete="off"><ul class="cards" id="found"></ul>';
    } else if (view === 'seg') {
      m.draw(M.styles.crowd); m.highlight([arg]); m.fit([arg]);
      h = back + '<h2>' + M.esc(M.parts(arg).road) + '</h2>' +
        list([arg], 1).replace('aria-pressed="false"', 'aria-pressed="true"')
          .replace(/<span class="badge[^<]*<\/span>/, '<span class="badge">' + (arg.rule.comb_rank ? '#' + arg.rule.comb_rank : '–') + '</span>') +
        '<p class="small">Year-by-year counts and the Recent (FY25–26) numbers are on the <a href="advanced.html#seg=' + arg.id + '">advanced map</a>.</p>';
    } else {
      m.draw(M.styles.plain); m.fit();
      h = '<h1>What would you like to see?</h1><p>Pick a ranking. The map changes to show it. Uses each segment\'s highest ACOG count (FY19–FY26).</p>' +
        q('top', 'Top combined rank', 'V/C rank + collision rank: the City\'s method') +
        q('crowd', 'Highest V/C ratio', 'Volume ÷ capacity (ACOG LOS E)') +
        q('crash', 'Most collisions', 'Crash reports, Jan 2016 – Aug 2026') +
        q('ward', 'Top priority in each ward', 'Combined rank within each City Council ward') +
        q('search', 'Look up a segment', 'Type a street name') +
        '<a class="advanced-link" href="advanced.html"><b>Advanced map ›</b><br>Recent counts (FY25–26), crash heat map, satellite view, full ranked lists and year-by-year detail.</a>';
    }
    panel.innerHTML = h; panel.scrollTop = 0;
    panel.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { go(b.dataset.go); }; });
    if (view !== 'seg') M.wire(panel, m);
    var find = document.getElementById('find');
    if (find) {
      find.oninput = function () { search(find.value); try { history.replaceState(null, '', find.value.trim() ? '#road=' + encodeURIComponent(find.value.trim()) : '#search'); } catch (e) { /* address bar just won't update */ } };
      if (arg) { find.value = arg; search(arg); }
      if (!phone()) find.focus();
    }
  }

  function search(text) {
    var t = text.trim().toLowerCase(), out = document.getElementById('found');
    var hits = t.length < 2 ? [] : M.SEGS.filter(function (s) { return s.name.toLowerCase().indexOf(t) >= 0; })
      .sort(function (a, b) { return (a.rule.comb_rank || 999) - (b.rule.comb_rank || 999); }).slice(0, 8);
    out.innerHTML = hits.map(function (s) { return M.card(s, s.rule.comb_rank ? '#' + s.rule.comb_rank : '–'); }).join('') ||
      (t.length >= 2 ? '<li class="small">No segments match "' + M.esc(text) + '".</li>' : '');
    m.highlight(hits); if (hits.length) m.fit(hits); else m.fit();
    M.wire(out, m);
  }

  // ---------- addresses ----------
  var shown = null;
  function route() {
    var hash = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (hash === shown) return;
    shown = hash;
    var kv = hash.split('='), k = kv[0], v = kv.slice(1).join('=');
    if (k === 'ward' && +v >= 1 && +v <= 8) show('ward', +v);
    else if (k === 'seg' && M.seg(+v)) show('seg', M.seg(+v));
    else if (k === 'road') show('search', v);
    else if (k === 'top' || k === 'crowd' || k === 'crash' || k === 'ward' || k === 'search') show(k);
    else show('home');
  }
  function go(hash) {
    try { history.pushState(null, '', hash ? '#' + hash : location.pathname + location.search); route(); }
    catch (e) { location.hash = hash; route(); } // some browsers block pushState on pages opened from disk
    if (phone()) window.scrollTo(0, 0);
  }
  window.addEventListener('popstate', route);
  window.addEventListener('hashchange', route);
  route();
})();
