// Who is inviting (board "goodcash.xyz/referrals", 1 Jan 2027): each inviter, their friends, how far each got, and the
// G$ earned and still to come. This page holds nothing by itself: the server answers only the founder, either with
// Telegram's own sign-in data (the button under /invites) or with the private link from "/invites link".
(function () {
  'use strict';
  var API = 'https://api.goodcash.xyz/invite/founder';
  var CHEVRON = 'M13.1717 12.0007L8.22192 7.05093L9.63614 5.63672L16.0001 12.0007L9.63614 18.3646L8.22192 16.9504L13.1717 12.0007Z';
  var WIDE = window.matchMedia('(min-width:960px)');
  var top = document.querySelector('.top');
  var main = document.querySelector('main');
  var hash = new URLSearchParams(location.hash.slice(1));
  var tg = hash.get('tgWebAppData') || '';
  var code = hash.get('k') || '';
  // Kept on this device, and taken out of the address so it is not shared by accident
  try {
    if (tg) sessionStorage.setItem('tg', tg); else tg = sessionStorage.getItem('tg') || '';
    if (code) localStorage.setItem('goodcash_founder_link', code); else code = localStorage.getItem('goodcash_founder_link') || '';
  } catch (e) { /* storage can be blocked */ }
  if (location.hash) history.replaceState(null, '', location.pathname);
  var auth = tg ? 'tma ' + tg : code ? 'link ' + code : '';
  var S = { data: null, open: null, who: null, back: 0 };
  var asked = 0;

  var nf = function (x) { return Math.round(x).toLocaleString('en-US'); };
  var g = function (x) { return nf(x) + ' G$'; };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var icon = function (s) { return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" aria-hidden="true"><path d="' + CHEVRON + '" fill="currentColor"/></svg>'; };
  var inviterName = function (p) { return p.name ? '@' + esc(p.name) : esc(p.w.slice(0, 6) + '…' + p.w.slice(-4)); };
  var friendName = function (p) { return p.name ? '@' + esc(p.name) : 'No name yet'; };
  var face = function (p, s) { return '<img alt="" width="' + s + '" height="' + s + '" src="/avatars/' + (Number(p.avatar) || 0) + '.png">'; };
  var date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
  var days = function (at) { var d = Math.floor((Date.now() - at) / 86400000); return d + (d === 1 ? ' day' : ' days'); };
  var tiles = function (a) { return '<div class="tiles">' + a.map(function (x) { return '<div><b>' + x[0] + '</b><span>' + x[1] + '</span></div>'; }).join('') + '</div>'; };

  function ask(body) {
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: auth }, body: JSON.stringify(body) }).then(function (r) {
      if (r.ok) return r.json();
      throw new Error(r.status === 404 ? 'closed' : 'down');
    });
  }
  function failed(e) {
    var closed = e.message === 'closed';
    top.hidden = true;
    main.className = '';
    main.innerHTML = '<div class="msg"><b>' + (closed ? 'This page is private' : 'That did not load') + '</b>' +
      (closed ? 'Send /invites to the GoodCash bot in Telegram, then tap See who is inviting.<br><a href="/referrals-last">See the last round</a>' : 'Check your connection and try again.<br><button type="button" data-go="again">Try again</button>') + '</div>';
  }

  function header() {
    var d = S.data;
    var person = S.open && !WIDE.matches;
    var state = d.state === 'open' ? '<span class="pill ok">On</span>' : '<span class="pill">' + (d.state === 'off' ? 'Not launched' : d.stoppedByYou ? 'Stopped' : 'Run out') + '</span>';
    top.hidden = false;
    top.innerHTML = '<div class="hold"><div class="bar">' + (person ? '<button type="button" class="back" data-go="back" aria-label="Back">' + icon(24) + '</button>' : '') + '<h1>' + (person ? inviterName(S.who) : 'Referrals') + '</h1>' + (person ? '' : state) + '</div>' +
      (person ? '' : '<nav class="tabs" aria-label="Rounds"><a aria-current="page" href="/referrals">This round</a><a href="/referrals-last">Last round</a></nav>') + '</div>';
  }
  function list() {
    var d = S.data;
    return '<section class="card list"><h2>Who is inviting</h2>' + (d.rows.length ? d.rows.map(function (p, i) {
      return '<button type="button" class="inv' + (WIDE.matches && S.open === p.w ? ' on' : '') + '" data-inviter="' + i + '">' + face(p, 46) + '<span class="w"><b>' + inviterName(p) + '</b><span>' + nf(p.friends) + (p.friends === 1 ? ' friend, ' : ' friends, ') + nf(p.finished) + ' finished</span></span><span class="g"><b>' + g(p.earned) + '</b><span>' + (p.toCome ? g(p.toCome) + ' to come' : 'nothing to come') + '</span></span>' + icon(20) + '</button>';
    }).join('') : '<p class="m none">Nobody has brought a friend yet.</p>') + (d.rows.length < d.total ? '<button type="button" class="more" data-go="more">Show more (' + nf(d.total - d.rows.length) + ')</button>' : '') + '</section>';
  }
  function money() {
    var m = S.data.money;
    return '<section class="card mon"><h2>Reward money</h2>' + [['Sent', m.sent], ['To send', m.toSend], ['Set aside for friends still going', m.aside], ['Left in the pot', m.left], ['In the wallet, which also pays bonuses', S.data.wallet]].map(function (r) {
      return '<div class="mr"><span>' + r[0] + '</span><b>' + (r[1] === null ? 'Could not read' : g(r[1])) + '</b></div>';
    }).join('') + '</section>';
  }
  function friend(p, need) {
    var text = p.note || (p.step === 6 ? 'Got the bonus' : p.step === 5 ? 'Added a bank' : p.step === 4 ? 'Joined us' : p.step === 3 ? 'Claimed ' + need + ' days' : p.step === 2 ? (p.days ? 'Claimed ' + p.days + ' of ' + need + ' days' : 'No claim yet') : p.step === 1 ? 'Not verified yet' : 'Not accepted yet');
    var pill = { sent: ['ok', 'Sent'], due: ['wait', 'To send'], look: ['wait', 'To look at'], done: ['q', 'Being checked'], lost: ['', 'Lost their place'], going: ['q', 'Still going'], stopped: ['', 'Stopped ' + days(p.lastAt)] }[p.state];
    var paid = p.state === 'sent' || p.state === 'due' || p.state === 'look';
    var bar = '';
    for (var i = 1; i <= 6; i++) bar += '<u class="' + (i <= p.step ? (p.step === 6 ? 'd' : 'f') : '') + '"></u>';
    return '<div class="fr">' + face(p, 42) + '<div class="w"><div class="l"><b>' + friendName(p) + '</b><i class="pill ' + pill[0] + '">' + pill[1] + '</i></div><div class="six" role="img" aria-label="' + p.step + ' of 6 steps">' + bar + '</div><div class="l s"><span>' + esc(text) + '</span><span>' + (paid ? g(p.g) + ' earned' : !p.counts ? (p.state === 'lost' ? '0 G$' : 'Not counted yet') : p.step === 6 ? g(p.g) + ' to come' : g(p.g) + ' if they finish') + '</span></div></div></div>';
  }
  function detail() {
    var p = S.who;
    if (!p || !p.rows) return '<section class="card m">Loading…</section>';
    return '<section class="card">' + (WIDE.matches ? '<div class="head">' + face(p, 56) + '<div><h2>' + inviterName(p) + '</h2><span class="m">Started inviting ' + date.format(p.since) + '</span></div></div>' : '') + tiles([[g(p.earned), 'Earned'], [g(p.sent), 'Sent'], [g(p.toCome), 'Still to come']]) + '</section>' +
      '<section class="card frs"><h2>' + (WIDE.matches ? 'Their friends' : 'Friends') + '</h2><p class="m">6 steps: accept, verify, claim ' + p.need + ' days, join us, add a bank, get the bonus</p>' + p.rows.map(function (f) { return friend(f, p.need); }).join('') +
      (p.rows.length < p.total ? '<button type="button" class="more" data-go="friends">Show more (' + nf(p.total - p.rows.length) + ')</button>' : '') + '</section>';
  }
  function draw() {
    var d = S.data;
    if (!d) return;
    header();
    if (S.open && !WIDE.matches) { main.className = 'in d'; main.innerHTML = detail(); return; }
    main.className = 'in';
    var sums = '<section class="card sums">' + tiles([[nf(d.total), 'Inviters'], [nf(d.friends), 'Friends'], [g(d.money.earned), 'Earned'], [g(d.toCome), 'Still to come']]) + '</section>';
    var look = d.look ? '<div class="note"><b>' + nf(d.look) + ' to look at.</b> A reward may not have gone out.</div>' : '';
    main.innerHTML = sums + look + (WIDE.matches ? '<div class="two"><div class="col">' + list() + money() + '</div><div class="col d">' + (S.open ? detail() : '') + '</div></div>' : list() + money());
  }

  function load() {
    var mine = ++asked;
    return ask({ view: 'inviters' }).then(function (d) {
      if (mine !== asked) return;
      S.data = d; S.open = S.who = null;
      draw();
      // A laptop shows the first inviter beside the list from the start
      if (WIDE.matches && d.rows.length) open(d.rows[0]);
    }).catch(failed);
  }
  function open(row) {
    var mine = ++asked;
    S.open = row.w;
    S.who = { w: row.w, name: row.name, avatar: row.avatar };
    draw();
    ask({ inviter: row.w }).then(function (p) { if (mine === asked) { S.who = p; draw(); } }).catch(failed);
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var t = b.dataset;
    if (t.inviter) { if (!WIDE.matches) { S.back = scrollY; } open(S.data.rows[Number(t.inviter)]); if (!WIDE.matches) scrollTo(0, 0); }
    else if (t.go === 'back') { asked++; S.open = S.who = null; draw(); scrollTo(0, S.back); }
    else if (t.go === 'again') load();
    else if (t.go === 'more') { b.disabled = true; ask({ view: 'inviters', from: S.data.rows.length }).then(function (d) { S.data.rows = S.data.rows.concat(d.rows); draw(); }).catch(failed); }
    else if (t.go === 'friends') { var w = S.open; b.disabled = true; ask({ inviter: w, from: S.who.rows.length }).then(function (p) { if (S.open === w) { S.who.rows = S.who.rows.concat(p.rows); draw(); } }).catch(failed); }
  });
  WIDE.addEventListener('change', function () { draw(); if (WIDE.matches && S.data && !S.open && S.data.rows.length) open(S.data.rows[0]); });

  if (!auth) failed(new Error('closed'));
  else { main.innerHTML = '<div class="msg">Loading…</div>'; load(); }
})();
