// Pre-Token Radar's page. It reads window.RADAR (written beside dashboard/ by main.ts) and renders the
// fitted model, the ledger, the ranked board, a filter, and a per-protocol detail view with its farm
// plan. Every number it prints comes from the snapshot; nothing is fetched and nothing is invented.

(function () {
  'use strict';

  var D = window.RADAR;
  if (!D) return;

  var $ = function (id) { return document.getElementById(id); };
  var state = { q: '', lane: 'ranked', sort: 'rank', dir: 1, cat: 'all', open: null };

  // ------------------------------------------------------------------ formatting

  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(a >= 1e10 ? 1 : 2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + Math.round(n);
  }
  function exact(n) {
    if (n === null || n === undefined) return '—';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    var s = (n > 0 ? '+' : '') + n.toFixed(2) + '%';
    return s;
  }
  function days(d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 730) return (d / 365).toFixed(1) + 'y';
    if (d >= 60) return Math.round(d / 30) + 'mo';
    return Math.round(d) + 'd';
  }
  function x(n) { return '×' + (n >= 10 ? n.toFixed(1) : n.toFixed(3)); }
  function pc(n) { return (n * 100).toFixed(n < 0.1 ? 1 : 0) + '%'; }

  // ------------------------------------------------------------------ header + kpis

  $('asof').textContent = D.as_of;
  $('boardmeta').textContent = D.checks.board_rows + ' rows · ' + D.checks.watchlist_ranked + '/' + D.checks.watchlist_size + ' watchlist';
  var first = D.rows[0];
  var m = D.multiple;
  var o = D.odds;

  var kpis = [
    { label: 'Multiple at $100M', value: x(Math.pow(10, m.atReference)), cls: 'good',
      hint: 'a launch has been worth ' + x(Math.pow(10, m.atReference)) + ' of TVL at $100M, slope ' + m.slope.toFixed(2) + ' across size' },
    { label: 'Held-out miss', value: '±' + m.typicalRatio.toFixed(2) + '×',
      hint: m.terms.filter(function (t) { return t.kept; }).length + ' of ' + m.terms.length + ' candidate terms survived both tests; ' + pc(m.withinThree) + ' inside 3×' },
    { label: 'Token odds vs base', value: o.brier.toFixed(3), cls: 'blue',
      hint: 'Brier, held out, against the base rate of ' + o.brierBase.toFixed(3) + ' · ' + pc(o.accuracy) + ' called right vs ' + pc(o.accuracyBase) },
    { label: 'Protocols ranked', value: String(D.checks.board_rows), cls: 'good',
      hint: 'every record with no token: ' + D.ledger.watchlist + ' on the watchlist, ' + D.ledger.early + ' early below the floor' },
    { label: 'Top implied value', value: usd(first.implied_value_usd),
      hint: first.name + ' · ' + x(first.multiple) + ' of its TVL at ' + pc(first.odds) + ' odds' },
    { label: 'Disclosed total', value: usd(D.checks.total_implied_usd),
      hint: 'sum of the board’s own implied values, and the value of the launch pipeline it prices' }
  ];
  var kpiBox = $('kpis');
  kpis.forEach(function (k) {
    var d = document.createElement('div');
    d.className = 'kpi';
    d.innerHTML = '<span class="label"></span><span class="value ' + (k.cls || '') + '"></span><span class="hint"></span>';
    d.children[0].textContent = k.label;
    d.children[1].textContent = k.value;
    d.children[2].textContent = k.hint;
    kpiBox.appendChild(d);
  });

  // ------------------------------------------------------------------ model panel

  $('formula').innerHTML =
    'implied value = <i>TVL</i> <b>×</b> ' + Math.pow(10, m.atReference).toFixed(3) + ' <b>×</b> (<i>TVL</i> / $100M)<sup>' + m.slope.toFixed(2) + '</sup> <b>×</b> (0.35 + 0.65 <b>×</b> <i>odds</i>)' +
    '<br>odds = logistic(' + o.intercept.toFixed(2) + ' + ' + o.logSize.toFixed(2) + ' <b>·</b> size + ' + o.ageYears.toFixed(2) + ' <b>·</b> age in years + ' + o.growth.toFixed(2) + ' <b>·</b> 7d growth)';

  function evTable(el, head, rows) {
    var html = '<thead><tr><th>' + head[0] + '</th><th class="num">' + head[1] + '</th><th class="num">' + head[2] + '</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr class="' + (r.kept ? 'kept' : 'dropped') + '"><td>' + r.label + '</td><td class="num">' + r.a + '</td><td class="num">' + r.b + '</td></tr>';
    });
    el.innerHTML += html + '</tbody>';
  }

  evTable($('ev-value'), ['Value if a token launches', 'leave-one-out', 'walk-forward'], m.terms.map(function (t) {
    return { label: t.label, a: t.leaveOneOut.toFixed(2) + '×', b: t.walkForward.toFixed(2) + '×', kept: t.kept };
  }));

  evTable($('ev-odds'), ['Does it record a token', 'Brier', 'called right'], [
    { label: 'base rate of the snapshot', a: o.brierBase.toFixed(3), b: pc(o.accuracyBase), kept: false },
    { label: 'logistic: size + age + 7d growth', a: o.brier.toFixed(3), b: pc(o.accuracy), kept: true }
  ]);

  $('modelnote').textContent =
    'Fitted on ' + m.rows + ' protocols whose token trades and scored on rows held out of the fit; the odds model is fitted on all ' +
    o.rows + ' protocols (' + o.positives + ' of them record a token, a base rate of ' + pc(o.baseRate) + ') and scored leave-one-out. ' +
    'Odds in the model: age ' + o.ageYears.toFixed(2) + ' per year listed, size ' + o.logSize.toFixed(2) + ' per log10 of TVL, 7d growth ' +
    o.growth.toFixed(2) + '. A term is kept only when it beats the term above it on both held-out tests — here the growth term does not, ' +
    'so the value model runs on size alone and growth enters through the odds.';

  // ------------------------------------------------------------------ ledger

  var L = D.ledger;
  var lanes = [
    { k: 'Watchlist, ranked', n: L.watchlist, c: '#4ade9b' },
    { k: 'Early, below the floor', n: L.early, c: '#22c58b' },
    { k: 'Off-list, above the floor', n: L.off_list, c: '#7dd3fc' },
    { k: 'Token trades, priced by the market', n: L.live_cap, c: '#38bdf8' },
    { k: 'Token recorded, no usable cap', n: L.traded, c: '#5b8db8' },
    { k: 'Out: exchange / bridge / staking', n: L.out.exchange + L.out.bridge + L.out.staking, c: '#a78bfa' },
    { k: 'Out: versioned / wrapped', n: L.out.versioned + L.out.wrapped, c: '#f0a05b' }
  ];
  var sum = lanes.reduce(function (s, l) { return s + l.n; }, 0);
  var bar = $('ledgerbar');
  var legend = $('ledgerlegend');
  lanes.forEach(function (l) {
    var s = document.createElement('span');
    s.style.width = (100 * l.n / Math.max(1, sum)) + '%';
    s.style.background = l.c;
    s.textContent = l.n >= 30 ? l.n : '';
    s.title = l.k + ': ' + l.n;
    bar.appendChild(s);
    var li = document.createElement('li');
    li.innerHTML = '<i style="background:' + l.c + '"></i><b>' + l.n + '</b> ' + l.k;
    legend.appendChild(li);
  });
  $('boardline').textContent = D.checks.board_rows + ' rows, ranks 1–' + D.checks.board_rows + ' by implied value; the watchlist is the floor, not the ceiling, so the board is dominated by protocols below it.';

  // ------------------------------------------------------------------ filters

  var cats = {};
  D.rows.forEach(function (r) { var c = r.category || 'Unnamed'; cats[c] = (cats[c] || 0) + 1; });
  var topCats = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; }).slice(0, 7);
  var chips = $('chips');
  [{ k: 'all', n: D.rows.length }].concat(topCats.map(function (c) { return { k: c, n: cats[c] }; })).forEach(function (c) {
    var b = document.createElement('button');
    b.className = 'chip' + (c.k === 'all' ? ' on' : '');
    b.textContent = c.k === 'all' ? 'All categories' : c.k + ' ' + c.n;
    b.onclick = function () {
      state.cat = c.k;
      Array.prototype.forEach.call(chips.children, function (x2) { x2.classList.remove('on'); });
      b.classList.add('on');
      render();
    };
    chips.appendChild(b);
  });

  var tabs = $('tabs');
  [
    { k: 'ranked', t: 'Ranked' },
    { k: 'watchlist', t: 'Watchlist 40' },
    { k: 'early', t: 'Early radar' },
    { k: 'live', t: 'Token trades' }
  ].forEach(function (t) {
    var b = document.createElement('button');
    b.className = 'tab' + (t.k === 'ranked' ? ' on' : '');
    b.setAttribute('role', 'tab');
    b.textContent = t.t;
    b.onclick = function () {
      state.lane = t.k;
      state.open = null;
      Array.prototype.forEach.call(tabs.children, function (x2) { x2.classList.remove('on'); });
      b.classList.add('on');
      render();
    };
    tabs.appendChild(b);
  });

  $('q').addEventListener('input', function (e) { state.q = e.target.value.toLowerCase().trim(); render(); });

  Array.prototype.forEach.call(document.querySelectorAll('th[data-sort]'), function (th) {
    th.onclick = function () {
      var k = th.getAttribute('data-sort');
      if (state.sort === k) state.dir = -state.dir; else { state.sort = k; state.dir = k === 'rank' ? 1 : -1; }
      render();
    };
  });

  // ------------------------------------------------------------------ rows

  function visible() {
    var rows = D.rows;
    if (state.lane === 'watchlist') rows = rows.filter(function (r) { return r.on_watchlist; });
    if (state.lane === 'early') rows = rows.filter(function (r) { return !r.on_watchlist; });
    if (state.cat !== 'all') rows = rows.filter(function (r) { return (r.category || 'Unnamed') === state.cat; });
    if (state.q) {
      rows = rows.filter(function (r) {
        return (r.name + ' ' + r.slug + ' ' + (r.category || '') + ' ' + r.chains.join(' ')).toLowerCase().indexOf(state.q) >= 0;
      });
    }
    var k = state.sort;
    rows = rows.slice().sort(function (a, b) {
      var av = a[k], bv = b[k];
      if (av === null || av === undefined) av = -Infinity;
      if (bv === null || bv === undefined) bv = -Infinity;
      if (typeof av === 'string') return av.localeCompare(bv) * state.dir;
      return (av - bv) * state.dir;
    });
    return rows;
  }

  function render() {
    var rows = visible();
    var tbody = $('rows');
    var html = '';
    var limit = 160;
    rows.slice(0, limit).forEach(function (r) {
      html += '<tr data-slug="' + r.slug + '" class="' + (r.on_watchlist ? 'wl' : '') + '">' +
        '<td class="num"><span class="rank' + (r.rank <= 10 ? ' top' : '') + '">' + r.rank + '</span></td>' +
        '<td class="name">' + esc(r.name) + (r.on_watchlist ? '<span class="flag">watchlist</span>' : '') + '<small>' + esc(r.chains[0] || 'unnamed chain') + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') + '</small></td>' +
        '<td class="cat">' + esc(r.category || 'Unnamed') + '</td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : 'muted') + '">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + days(r.age_days) + '</td>' +
        '<td class="num">' + x(r.multiple) + '</td>' +
        '<td class="num ' + (r.odds >= 0.5 ? 'pos' : 'muted') + '">' + pc(r.odds) + '</td>' +
        '<td class="num value">' + usd(r.implied_value_usd) + '</td>' +
        '<td class="plan"><button data-plan="' + r.slug + '">Plan</button></td>' +
        '</tr>';
    });
    tbody.innerHTML = html;
    $('checksum').textContent = rows.length + ' row' + (rows.length === 1 ? '' : 's') + ' in view' +
      (rows.length > limit ? ' (first ' + limit + ' shown)' : '') + ' · checksum ' + D.checks.checksum +
      ' over ' + exact(D.checks.total_implied_usd) + ' · ranks 1–' + D.checks.board_rows + ' contiguous: ' + D.checks.ranks_contiguous +
      ' · values never rise with rank: ' + D.checks.values_monotone;
    Array.prototype.forEach.call(document.querySelectorAll('th[data-sort]'), function (th) {
      th.setAttribute('aria-sort', th.getAttribute('data-sort') === state.sort ? (state.dir === 1 ? 'ascending' : 'descending') : 'none');
    });
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; });
  }

  // ------------------------------------------------------------------ detail drawer

  function detail(slug) {
    var r = null;
    for (var i = 0; i < D.rows.length; i++) if (D.rows[i].slug === slug) { r = D.rows[i]; break; }
    if (!r) return;
    state.open = slug;
    var body = $('drawerbody');
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    body.innerHTML =
      '<button class="close" id="close">close</button>' +
      '<h3>' + esc(r.name) + '</h3>' +
      '<p class="sub2">' + esc(r.category || 'Unnamed') + ' · ' + esc(r.chains.join(', ')) + (r.on_watchlist ? ' · on the watchlist' : ' · early, below the floor') + '</p>' +
      '<div class="big">' + usd(r.implied_value_usd) + '<small>implied value at launch, rank ' + r.rank + ' of ' + D.checks.board_rows + '</small></div>' +
      '<div class="grid2">' +
      cell('TVL today', usd(r.tvl_usd)) +
      cell('Multiple × TVL', x(r.multiple)) +
      cell('Odds a token is recorded', pc(r.odds)) +
      cell('7-day TVL change', pct(r.change_7d)) +
      cell('No token for', days(r.age_days)) +
      cell('Exact implied value', exact(r.implied_value_usd)) +
      '</div>' +
      '<h4>Why this number</h4>' +
      '<p class="note">' + esc(r.name) + ' records no token, so the board prices the launch it has not had: ' + usd(r.tvl_usd) + ' of TVL, ' +
      x(r.multiple) + ' of TVL under the fitted size curve, times 0.35 + 0.65 × ' + pc(r.odds) + ' odds from the peer record.</p>' +
      '<h4>How to farm it before or after the launch</h4>' +
      '<ul class="steps">' + steps + '</ul>' +
      '<p class="note">Capital at risk: ' + usd(r.plan_cost_usd) + ' held ' + r.plan_days + ' days. Nothing here promises a token: the plan is what a reader would do if one is issued.</p>';
    $('drawer').classList.add('open');
    $('drawer').setAttribute('aria-hidden', 'false');
    $('close').onclick = close;
  }

  function cell(k, v) {
    return '<div class="cell"><div class="k">' + k + '</div><div class="v">' + v + '</div></div>';
  }

  function close() {
    $('drawer').classList.remove('open');
    $('drawer').setAttribute('aria-hidden', 'true');
    state.open = null;
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-plan')) { detail(t.getAttribute('data-plan')); return; }
    var tr = t && t.closest && t.closest('tr[data-slug]');
    if (tr) detail(tr.getAttribute('data-slug'));
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  $('foot').innerHTML =
    '<span>Snapshot <code>' + D.as_of + '</code> · ' + D.source + ' · floor ' + usd(D.floor_usd) + '</span>' +
    '<span><code>' + D.live.length + '</code> traded protocols kept in their own lane, never ranked beside a launch</span>';

  render();

  // The page's own reach for a test harness: the number of rows it drew, the lane, and the checksum.
  window.RADAR_PAGE = {
    rows: function () { return document.querySelectorAll('#rows tr').length; },
    lane: function () { return state.lane; },
    detail: function (slug) { detail(slug); return $('drawer').classList.contains('open'); },
    filter: function (q) { state.q = q; render(); return visible().length; },
    screenshot: function (which) {
      if (which === 'detail') detail(D.rows[0].slug);
      if (which === 'filtered') { state.q = 'lending'; render(); }
    }
  };
})();
