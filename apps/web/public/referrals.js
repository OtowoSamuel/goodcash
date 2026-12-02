(function () {
  var API = 'https://api.goodcash.xyz/referral/stats';
  var $ = function (id) { return document.getElementById(id); };
  var nf = new Intl.NumberFormat('en-US');
  var lagos = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
  var longDate = function (iso) { return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' }); };
  var dayMonth = function (d) { return new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function plural(n, one, many) { return n === 1 ? one : many; }
  function g(n) { return 'G$ ' + nf.format(Math.round(n)); }

  var series = {};
  function drawChart(key) {
    var s = series[key], bars = $('bars'), dates = $('dates');
    bars.textContent = ''; dates.textContent = '';
    var max = Math.max.apply(null, s.map(function (d) { return d.v; }).concat([1]));
    s.forEach(function (d, i) {
      var col = el('div', 'col');
      col.appendChild(el('span', 'v', d.v ? nf.format(d.v) : ''));
      var bar = el('div', 'bar' + (i === s.length - 1 ? ' now' : ''));
      bar.style.height = d.v ? Math.max(4, (d.v / max) * 82) + '%' : '3px';
      if (!d.v) bar.style.opacity = '.35';
      col.appendChild(bar); bars.appendChild(col);
      var every = window.innerWidth < 520 ? 7 : 3;
      var last = s.length - 1;
      dates.appendChild(el('span', '', i === last ? 'Today' : (i % every === 0 && last - i >= every ? dayMonth(d.date) : '')));
    });
    bars.setAttribute('aria-label', (key === 'joined' ? 'Friends joined' : 'Friends counted') + ' per day: ' + s.map(function (d) { return dayMonth(d.date) + ' ' + d.v; }).join('; '));
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) tabs[i].setAttribute('aria-selected', String(tabs[i].getAttribute('data-k') === key));
  }

  function step(label, note, n, of, cls) {
    var row = el('div', 'fstep');
    var lab = el('div', 'lab', label); if (note) lab.appendChild(el('small', '', note));
    var track = el('div', 'track'); var fill = el('div', 'fill' + (cls ? ' ' + cls : ''));
    fill.style.width = of ? Math.max(n ? 2 : 0, (n / of) * 100) + '%' : '0';
    track.appendChild(fill);
    row.appendChild(lab); row.appendChild(track); row.appendChild(el('b', '', nf.format(n)));
    $('funnel').appendChild(row);
  }

  function show(s) {
    $('updated').lastChild.textContent = 'Live, updated ' + lagos.format(new Date(s.updatedAt));
    var st = $('state'); st.textContent = '';
    var badge = el('span', 'status' + (s.open ? '' : ' off'), s.open ? 'Running' : 'Ended');
    st.appendChild(badge);
    st.appendChild(document.createTextNode(s.open ? '  Ends ' + longDate(s.endsAt) + ' at 11:59pm, or when the budget is used up.' : '  New friends no longer count. Rewards already earned are still paid.'));

    var f = s.funnel, left = Math.max(0, s.budgetG - s.committedG);
    $('h-counted').textContent = nf.format(f.counted);
    $('h-joined').textContent = nf.format(f.joined);
    $('h-inviters').textContent = 'from ' + nf.format(s.inviters.withJoins) + plural(s.inviters.withJoins, ' inviter', ' inviters');
    $('h-paid').textContent = nf.format(s.paidG);
    $('h-way').textContent = s.onItsWayG ? nf.format(s.onItsWayG) + ' G$ processing' : 'nothing waiting';
    $('h-left').textContent = nf.format(left);
    $('h-budget').textContent = 'of ' + nf.format(s.budgetG) + ' G$';
    $('hero').classList.remove('skel');
    var used = s.budgetG ? Math.min(100, (s.committedG / s.budgetG) * 100) : 0;
    $('meter-fill').style.width = used + '%';
    $('meter').setAttribute('aria-label', 'Budget used: ' + Math.round(used) + '%');

    step('Joined', 'opened a link and tapped Accept', f.joined, f.joined, 'gr');
    step('Not verified yet', 'still to do the GoodDollar face check', f.notVerified, f.joined, 'gr');
    step('Verified, not claimed', 'still to claim their free G$ in GoodCash', f.verifiedNotClaimed, f.joined, 'ye');
    step('Counted', 'verified and claimed in GoodCash', f.counted, f.joined, 'mi');
    var notes = [];
    if (f.notChecked) notes.push(nf.format(f.notChecked) + ' more waiting friends not checked in this update.');
    if (f.dropped) notes.push(nf.format(f.dropped) + ' did not finish within 30 days, or did not count (for example, the same person twice).');
    $('funnel-note').textContent = notes.join(' ');

    series.joined = s.daily.map(function (d) { return { date: d.date, v: d.joined }; });
    series.counted = s.daily.map(function (d) { return { date: d.date, v: d.counted }; });
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) tabs[i].addEventListener('click', function (e) { drawChart(e.currentTarget.getAttribute('data-k')); });
    drawChart('joined');
    $('weekly').hidden = false;

    var dl = $('r-money');
    [
      ['Sent', g(s.paidG)],
      ['Processing', g(s.onItsWayG)],
      ['Needs a look', s.needsCheckG ? g(s.needsCheckG) : null],
      ['Held for review', s.reviewG ? g(s.reviewG) : null],
      ['Rewards to inviters', nf.format(s.rewards.inviter.made) + ' (' + nf.format(s.rewards.inviter.paid) + ' sent)'],
      ['Welcome gifts to friends', nf.format(s.rewards.welcome.made) + ' (' + nf.format(s.rewards.welcome.paid) + ' sent)'],
      ['Promised so far', g(s.committedG)],
      ['Budget', g(s.budgetG)],
      ['Cost per counted friend', f.counted ? g(s.committedG / f.counted) : '–'],
    ].forEach(function (it) {
      if (it[1] === null) return;
      var d = el('div'); d.appendChild(el('dt', '', it[0])); d.appendChild(el('dd', '', it[1])); dl.appendChild(d);
    });

    var w = s.wallet, wl = $('r-wallet');
    if (!w) {
      wl.appendChild(el('p', 'def', 'The referral wallet is not set up, so nothing can be paid.'));
    } else {
      var row = function (k, v) { var d = el('div'); d.appendChild(el('dt', '', k)); d.appendChild(v); wl.appendChild(d); };
      var a = el('a', '', w.address.slice(0, 6) + '…' + w.address.slice(-4) + ' ↗');
      a.href = 'https://celo.blockscout.com/address/' + w.address; a.rel = 'noopener noreferrer'; a.target = '_blank';
      var dd = el('dd'); dd.appendChild(a); row('Address', dd);
      row('G$ in the wallet', el('dd', '', w.g < 0 ? 'could not read' : g(w.g)));
      row('CELO for network fees', el('dd', '', w.celo < 0 ? 'could not read' : w.celo.toFixed(2)));
      if (w.g >= 0) row('Enough for about', el('dd', '', nf.format(Math.floor(Math.max(0, w.g - s.onItsWayG) / ((s.rewardG / s.perFriends) + s.welcomeG))) + ' more friends'));
      var warn = [];
      if (w.g >= 0 && w.g < s.onItsWayG) warn.push('The wallet holds less G$ than is on its way. Payments wait until it is topped up.');
      if (w.celo >= 0 && w.celo < 0.1) warn.push('Low on CELO for network fees. Add about 0.5 CELO.');
      if (warn.length) { var e = el('div', 'err', warn.join(' ')); wl.parentNode.appendChild(e); }
    }
    if (s.partial) $('funnel-note').textContent += ' The campaign is large, so some details are read in part: totals are right, day-by-day and top inviters may miss some.';

    var list = $('top');
    if (!s.top.length) list.appendChild(el('p', 'def', 'Nobody has brought a friend yet.'));
    s.top.forEach(function (t, i) {
      var item = el('div', 'item');
      var leftCol = el('div');
      leftCol.appendChild(el('div', 'when', (i + 1) + '. ' + t.inviter));
      leftCol.appendChild(el('div', 'who', nf.format(t.joined) + plural(t.joined, ' joined', ' joined')));
      var amt = el('div', 'amt');
      amt.appendChild(el('b', '', nf.format(t.counted) + plural(t.counted, ' counted', ' counted')));
      amt.appendChild(el('span', '', t.earnedG ? g(t.earnedG) + ' earned' : 'no reward yet'));
      item.appendChild(leftCol); item.appendChild(amt); item.appendChild(el('span'));
      list.appendChild(item);
    });

    $('rules').textContent = 'For every ' + s.perFriends + ' friends who count, the inviter gets ' + g(s.rewardG) + '.' + (s.welcomeG ? ' Each friend who counts gets ' + g(s.welcomeG) + '.' : '') + ' A friend counts once they open the link in GoodCash and tap Accept, are verified with GoodDollar (already verified is fine), and claim their free G$ with the Claim button in GoodCash (claims in other apps do not count). There is no limit on friends per person. Each person counts once. Everything is checked and paid automatically.';
  }

  fetch(API).then(function (res) { if (!res.ok) throw new Error(String(res.status)); return res.json(); }).then(show).catch(function () {
    $('updated').lastChild.textContent = '';
    var e = $('error'); e.hidden = false; e.textContent = 'The numbers are not available right now. Please try again in a few minutes.';
  });
})();
