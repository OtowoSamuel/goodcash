(function () {
  var API = 'https://api.goodcash.xyz/stats';
  var EXPLORER = 'https://celo.blockscout.com';
  var $ = function (id) { return document.getElementById(id); };
  var nf = new Intl.NumberFormat('en-US');
  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  var naira = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 });
  var lagos = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
  var dayMonth = function (iso) { return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function plural(n, one, many) { return n === 1 ? one : many; }
  /** 6,875,317 -> 6.9M, 52,000 -> 52K: short labels for chart bars */
  function short(n) {
    if (n >= 1e6) return (Math.round(n / 1e5) / 10) + 'M';
    if (n >= 1e4) return Math.round(n / 1e3) + 'K';
    return nf.format(n);
  }
  function rows(id, items) {
    var dl = $(id);
    items.forEach(function (it) {
      if (it[1] === null || it[1] === undefined) return;
      var d = el('div');
      d.appendChild(el('dt', '', it[0]));
      d.appendChild(el('dd', '', it[1]));
      dl.appendChild(d);
    });
  }
  var SVGNS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, parent) {
    var e = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(e);
    return e;
  }
  function pill(id, text) { var p = $(id); p.textContent = text; p.hidden = false; }

  /** A 96x34 trend line of the last weeks, the current week as the end dot */
  function spark(id, values) {
    var s = $(id);
    if (!s || values.length < 2) return;
    var W = Math.round(s.getBoundingClientRect().width) || 96, H = 34, max = Math.max.apply(null, values.concat([1]));
    s.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    var pts = values.map(function (v, i) { return [4 + (i / (values.length - 1)) * (W - 8), H - 3 - (v / max) * (H - 8)]; });
    var line = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
    svg('path', { d: line + ' L' + (W - 4) + ' ' + H + ' L4 ' + H + ' Z', class: 'ar' }, s);
    svg('path', { d: line, class: 'ln' }, s);
    var last = pts[pts.length - 1];
    svg('circle', { cx: last[0], cy: last[1], r: 4, class: 'dt' }, s);
  }

  // ---------------------------------------------------------------- weekly chart
  var series = {}, current = 'cashOuts';
  function niceMax(m) {
    if (m <= 4) return 4;
    var p = Math.pow(10, Math.floor(Math.log10(m))), f = m / p;
    var n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return n * p;
  }
  function drawChart(key) {
    current = key;
    var s = series[key];
    var box = $('bars'), tip = $('tip');
    box.textContent = '';
    var W = Math.max(280, box.clientWidth || 600), H = box.clientHeight || 260;
    var L = 44, B = 26, T = 22;
    box.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    var n = s.data.length, max = niceMax(Math.max.apply(null, s.data.map(function (d) { return d.v; }).concat([1])));
    var y = function (v) { return T + (H - T - B) * (1 - v / max); };
    var g = svg('g', { class: 'grid' }, box);
    [0, 0.5, 1].forEach(function (f) {
      var v = max * f;
      if (f) svg('line', { x1: L, x2: W, y1: y(v), y2: y(v) }, g);
      var t = svg('text', { x: L - 10, y: y(v) + 4, 'text-anchor': 'end' }, box); t.textContent = short(v);
    });
    svg('line', { x1: L, x2: W, y1: y(0), y2: y(0), class: 'base' }, box);
    var slot = (W - L) / n, bw = Math.min(24, slot * 0.6);
    var top = 0; s.data.forEach(function (d, i) { if (d.v > s.data[top].v) top = i; });
    var every = slot < 48 ? Math.ceil(48 / slot) : 1;
    s.data.forEach(function (d, i) {
      var cx = L + slot * (i + 0.5), now = i === n - 1;
      var col = svg('g', { class: 'col', tabindex: '0' }, box);
      var label = (now ? 'This week so far' : 'Week of ' + dayMonth(d.date)) + ': ' + nf.format(d.v) + ' ' + s.unit;
      col.setAttribute('aria-label', label);
      svg('rect', { x: cx - slot / 2, y: T, width: slot, height: H - T - B, class: 'hit' }, col);
      if (d.v > 0) {
        var h = Math.max(3, y(0) - y(d.v)), x = cx - bw / 2, yy = y(0) - h, r = Math.min(4, h, bw / 2);
        svg('path', { class: 'b' + (now ? ' now' : ''), d: 'M' + x + ' ' + y(0) + 'V' + (yy + r) + 'Q' + x + ' ' + yy + ' ' + (x + r) + ' ' + yy + 'H' + (x + bw - r) + 'Q' + (x + bw) + ' ' + yy + ' ' + (x + bw) + ' ' + (yy + r) + 'V' + y(0) + 'Z' }, col);
      }
      if ((i === top || now) && d.v > 0) { var vt = svg('text', { x: cx, y: y(d.v) - 7, 'text-anchor': 'middle', class: 'vl' }, col); vt.textContent = short(d.v); }
      if (now || (n - 1 - i) % every === 0) { var dt = svg('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, box); dt.textContent = now ? 'Now' : dayMonth(d.date); }
      var show = function () {
        tip.textContent = '';
        tip.appendChild(el('b', '', nf.format(d.v) + ' ' + s.unit));
        tip.appendChild(document.createTextNode(now ? 'This week so far' : 'Week of ' + dayMonth(d.date)));
        var scale = box.getBoundingClientRect().width / W;
        tip.style.left = Math.min(Math.max(cx * scale, 70), box.getBoundingClientRect().width - 70) + 'px';
        tip.style.top = (y(d.v) * scale) + 'px';
        tip.style.opacity = '1';
      };
      var hide = function () { tip.style.opacity = '0'; };
      col.addEventListener('mouseenter', show); col.addEventListener('focus', show);
      col.addEventListener('mouseleave', hide); col.addEventListener('blur', hide);
    });
    box.setAttribute('aria-label', s.label + ' per week: ' + s.data.map(function (d) { return 'week of ' + dayMonth(d.date) + ', ' + nf.format(d.v); }).join('; '));
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) tabs[i].setAttribute('aria-selected', String(tabs[i].getAttribute('data-k') === key));
  }
  function setupChart(s) {
    var weeks = s.weekly.map(function (w) { return w.date; });
    var byDate = function (list, field) {
      var m = {};
      (list || []).forEach(function (w) { m[w.date] = w[field]; });
      return weeks.map(function (d) { return { date: d, v: m[d] || 0 }; });
    };
    var all = {
      cashOuts: { label: 'Cash outs', unit: 'cash outs', data: byDate(s.weekly, 'cashOuts') },
      gDollars: { label: 'G$ cashed out', unit: 'G$', data: byDate(s.weekly, 'gDollars') },
      topUps: { label: 'Top-ups', unit: 'top-ups', data: byDate(s.topUps && s.topUps.weekly, 'topUps') },
      wallets: { label: 'New wallets', unit: 'new wallets', data: byDate(s.usage && s.usage.newWeekly, 'wallets') },
    };
    // Start at the first week anything happened, so the chart is not mostly empty weeks before launch
    var first = weeks.length - 1;
    Object.keys(all).forEach(function (k) {
      all[k].data.forEach(function (d, i) { if (d.v && i < first) first = i; });
    });
    Object.keys(all).forEach(function (k) {
      all[k].data = all[k].data.slice(first);
      series[k] = all[k];
    });
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener('click', function (e) { drawChart(e.currentTarget.getAttribute('data-k')); });
    }
    $('weekly').hidden = false;
    drawChart('cashOuts');
    var t; window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(function () { drawChart(current); }, 120); });
  }

  /**
   * GoodBuilders milestones, as agreed with the programme (Dec 2026). Each goal: [date (end of day, Lagos), users, transactions, G$, partners].
   * Counted like the GoodBuilders dashboard: wallets and transactions with our contracts, so claims are left out.
   */
  var GOALS = [
    ['2026-12-15', 120, 300, 15e6, 6],
    ['2027-01-31', 450, 1200, 20e6, 9],
    ['2027-03-31', 1000, 2500, 25e6, 12],
  ];
  function goalDay(iso) { return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); }
  function bigG(n) { return n >= 1e6 ? (Math.floor(n / 1e5) / 10) + 'M' : nf.format(n); }
  function showGoals(s, now) {
    var t = s.totals, u = s.topUps, us = s.usage;
    var topUps = u ? u.topUps : 0;
    var have = [us ? us.wallets : null, t.cashOuts + topUps, t.gDollars, s.partners ? s.partners.active : null];
    var keys = ['users', 'tx', 'g', 'partners'];
    var fmt = [function (n) { return nf.format(n); }, function (n) { return nf.format(n); }, bigG, function (n) { return nf.format(n); }];
    // The next goal is the first one whose day has not ended (Lagos is UTC+1) and that is not met in full yet
    var today = new Date((now || Date.now()) + 3600e3).toISOString().slice(0, 10);
    var met = function (gl) { return have.every(function (v, i) { return v != null && v >= gl[i + 1]; }); };
    var next = 0;
    while (next < GOALS.length - 1 && (GOALS[next][0] < today || met(GOALS[next]))) next++;
    $('g-due').textContent = 'Next check: ' + goalDay(GOALS[next][0]);
    $('g-due').hidden = false;
    // The last milestone whose every goal is met (founder, 22 Dec 2026: show it as reached and move on)
    var reached = -1;
    GOALS.forEach(function (gl, j) { if (met(gl)) reached = j; });
    $('g-reached').textContent = reached >= 0 ? goalDay(GOALS[reached][0]) + ' milestone reached \u2713' : '';
    $('g-reached').hidden = reached < 0;
    keys.forEach(function (k, i) {
      var v = have[i];
      // Each box counts toward its own next goal that is not met yet, never one already passed
      var gi = next;
      while (gi < GOALS.length - 1 && v != null && v >= GOALS[gi][i + 1]) gi++;
      var goal = GOALS[gi][i + 1];
      var all = v != null && v >= GOALS[GOALS.length - 1][i + 1];
      var b = $('g-' + k);
      b.textContent = v == null ? '–' : fmt[i](v);
      var of = el('small', '', all ? 'all goals met' : 'of ' + fmt[i](goal) + ' by ' + goalDay(GOALS[gi][0])); b.appendChild(of);
      var pct = v == null ? 0 : Math.min(100, (v / goal) * 100);
      $('gb-' + k).style.width = pct + '%';
      var done = v != null && v >= goal;
      $('gbw-' + k).classList.toggle('done', done);
      var p = $('gp-' + k); p.textContent = all ? 'All met \u2713' : done ? 'Done \u2713' : Math.floor(pct) + '%'; p.classList.toggle('done', done);
      $('gs-' + k).textContent = 'Goals: ' + GOALS.map(function (gl) {
        var met1 = v != null && v >= gl[i + 1];
        return fmt[i](gl[i + 1]) + ' by ' + goalDay(gl[0]) + (met1 ? ' \u2713' : '');
      }).join(' \u00b7 ');
    });
    $('gw-tx').textContent = nf.format(t.cashOuts) + plural(t.cashOuts, ' cash out', ' cash outs') + ' and ' + nf.format(topUps) + plural(topUps, ' top-up', ' top-ups');
    $('gw-g').textContent = nf.format(t.gDollars) + ' G$ cashed out';
    $('goals').classList.remove('skel');
  }

  function show(s) {
    var updated = $('updated');
    updated.lastChild.textContent = 'Live, updated ' + lagos.format(new Date(s.updatedAt));
    if (s.excluded && s.excluded.cashOuts) {
      $('excluded').textContent = 'Not counted: ' + nf.format(s.excluded.cashOuts) + ' test ' + plural(s.excluded.cashOuts, 'cash out', 'cash outs') + ' from our own wallets.';
    }
    var pe = s.people, u = s.topUps, us = s.usage, t = s.totals;
    if (s.partners && s.partners.active > 0) { $('partners').textContent = nf.format(s.partners.active) + plural(s.partners.active, ' partner app uses', ' partner apps use') + ' GoodCash.'; $('partners').hidden = false; }

    showGoals(s);

    // Summary tiles: total, then this week and the last 8 weeks as a trend line
    $('h-people').textContent = pe ? nf.format(pe.verifiedPeople) : '–';
    $('h-g').textContent = nf.format(t.gDollars);
    $('h-usd').textContent = 'worth ' + usd.format(t.dollars);
    $('h-cashouts').textContent = nf.format(t.cashOuts);
    $('h-naira').textContent = u ? naira.format(u.naira) : '–';
    $('h-topups').textContent = u ? 'in ' + nf.format(u.topUps) + plural(u.topUps, ' top-up', ' top-ups') : '';
    var last8 = function (list, f) { return (list || []).slice(-8).map(function (x) { return x[f] || 0; }); };
    var w = s.weekly[s.weekly.length - 1];
    var uw = u && u.weekly[u.weekly.length - 1];
    var nw = us && us.newWeekly && us.newWeekly[us.newWeekly.length - 1];
    if (w.gDollars) pill('w-g', '+' + short(w.gDollars) + ' this week');
    if (w.cashOuts) pill('w-cashouts', '+' + nf.format(w.cashOuts) + ' this week');
    if (uw && uw.naira) pill('w-naira', '+' + naira.format(uw.naira) + ' this week');
    if (nw && nw.wallets) pill('w-people', '+' + nf.format(nw.wallets) + plural(nw.wallets, ' new wallet', ' new wallets') + ' this week');
    spark('s-g', last8(s.weekly, 'gDollars'));
    spark('s-cashouts', last8(s.weekly, 'cashOuts'));
    if (u) spark('s-naira', last8(u.weekly, 'naira'));
    $('hero').classList.remove('skel');
    var cl = s.claims;

    setupChart(s);

    // Detail cards
    rows('r-people', [
      ['Verified people', pe ? nf.format(pe.verifiedPeople) : null],
      ['Wallets that cashed out or added', us ? nf.format(us.wallets) : null],
      ['Used GoodCash more than once', us ? nf.format(us.cameBack) : null],
      ['Both cashed out and added', us ? nf.format(us.usedBoth) : null],
    ]);
    rows('r-cash', [
      ['Cash outs', nf.format(t.cashOuts)],
      ['G$ cashed out', nf.format(t.gDollars)],
      ['Worth in US dollars', usd.format(t.dollars)],
      ['Average cash out', t.cashOuts ? usd.format(t.dollars / t.cashOuts) : '–'],
      ['Cashed out more than once', nf.format(t.repeatWallets)],
    ]);
    if (u) {
      if (u.firstAt) $('since').textContent = 'Counted since ' + new Date(u.firstAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' }) + '.';
      rows('r-top', [
        ['Top-ups', nf.format(u.topUps)],
        ['Naira added', naira.format(u.naira)],
        ['Average top-up', u.topUps ? naira.format(u.naira / u.topUps) : '–'],
        ['Added more than once', us ? nf.format(us.topUpCameBack) : null],
      ]);
    }
    if (cl && cl.claims) {
      if (cl.firstAt) $('claims-since').textContent = 'Counted since ' + new Date(cl.firstAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' }) + '.';
      rows('r-claims', [
        ['Claims', nf.format(cl.claims)],
        ['Wallets that claimed', nf.format(cl.wallets)],
        ['G$ claimed', nf.format(Math.round(cl.gDollars))],
        ['Claims this week', cl.thisWeek ? nf.format(cl.thisWeek.claims) : null],
      ]);
      $('claims-card').hidden = false;
    }

    // Latest cash outs
    var list = $('recent');
    if (!s.recent.length) list.appendChild(el('p', 'def', 'No cash outs yet.'));
    s.recent.forEach(function (r) {
      var item = el('div', 'item');
      var left = el('div');
      left.appendChild(el('div', 'when', lagos.format(new Date(r.time))));
      left.appendChild(el('div', 'who', r.wallet));
      var amt = el('div', 'amt');
      amt.appendChild(el('b', '', nf.format(r.gDollars) + ' G$'));
      amt.appendChild(el('span', '', usd.format(r.dollars)));
      var a = el('a', '', 'Receipt ↗');
      a.href = EXPLORER + '/tx/' + r.tx; a.rel = 'noopener noreferrer'; a.target = '_blank';
      a.setAttribute('aria-label', 'Receipt for the cash out on ' + lagos.format(new Date(r.time)) + ', opens the block explorer');
      item.appendChild(left); item.appendChild(amt); item.appendChild(a);
      list.appendChild(item);
    });

    var rt = $('routers');
    s.routers.forEach(function (r) {
      var tr = el('tr'), td = el('td'), a = el('a', '', r.name);
      a.href = EXPLORER + '/address/' + r.address; a.rel = 'noopener noreferrer'; a.target = '_blank';
      td.appendChild(a); tr.appendChild(td);
      tr.appendChild(el('td', 'n', nf.format(r.cashOuts)));
      tr.appendChild(el('td', 'n', nf.format(r.gDollars)));
      rt.appendChild(tr);
    });
  }

  fetch(API).then(function (res) { if (!res.ok) throw new Error(String(res.status)); return res.json(); }).then(show).catch(function () {
    $('updated').lastChild.textContent = '';
    var e = $('error'); e.hidden = false; e.textContent = 'The numbers are not available right now. Please try again in a few minutes.';
  });
})();
