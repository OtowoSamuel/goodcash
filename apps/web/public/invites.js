// The founder's view of invites (board draft 1, 1 Jan 2027). Opened from the button under /invites in the Telegram bot.
// This page holds nothing by itself: the server answers only when Telegram's own sign-in data is the founder's.
(function () {
  'use strict';
  var API = 'https://api.goodcash.xyz/invite/founder';
  var IC = {
    "external": "M10 6V8H5V19H16V14H18V20C18 20.5523 17.5523 21 17 21H4C3.44772 21 3 20.5523 3 20V7C3 6.44772 3.44772 6 4 6H10ZM21 3V11H19L18.9999 6.413L11.2071 14.2071L9.79289 12.7929L17.5849 5H13V3H21Z",
    "user": "M4 22C4 17.5817 7.58172 14 12 14C16.4183 14 20 17.5817 20 22H18C18 18.6863 15.3137 16 12 16C8.68629 16 6 18.6863 6 22H4ZM12 13C8.685 13 6 10.315 6 7C6 3.685 8.685 1 12 1C15.315 1 18 3.685 18 7C18 10.315 15.315 13 12 13ZM12 11C14.21 11 16 9.21 16 7C16 4.79 14.21 3 12 3C9.79 3 8 4.79 8 7C8 9.21 9.79 11 12 11Z",
    "check": "M9.9997 15.1709L19.1921 5.97852L20.6063 7.39273L9.9997 17.9993L3.63574 11.6354L5.04996 10.2212L9.9997 15.1709Z",
    "shield": "M12 1L20.2169 2.82598C20.6745 2.92766 21 3.33347 21 3.80217V13.7889C21 15.795 19.9974 17.6684 18.3282 18.7812L12 23L5.6718 18.7812C4.00261 17.6684 3 15.795 3 13.7889V3.80217C3 3.33347 3.32553 2.92766 3.78307 2.82598L12 1ZM12 3.04879L5 4.60434V13.7889C5 15.1263 5.6684 16.3752 6.7812 17.1171L12 20.5963L17.2188 17.1171C18.3316 16.3752 19 15.1263 19 13.7889V4.60434L12 3.04879ZM16.4524 8.22183L17.8666 9.63604L11.5026 16L7.25999 11.7574L8.67421 10.3431L11.5019 13.1709L16.4524 8.22183Z",
    "coins": "M14.0049 2.00281C18.4232 2.00281 22.0049 5.58453 22.0049 10.0028C22.0049 13.2474 20.0733 16.0409 17.2973 17.296C16.0422 20.0718 13.249 22.0028 10.0049 22.0028C5.5866 22.0028 2.00488 18.4211 2.00488 14.0028C2.00488 10.7587 3.9359 7.96554 6.71122 6.71012C7.96681 3.93438 10.7603 2.00281 14.0049 2.00281ZM10.0049 8.00281C6.69117 8.00281 4.00488 10.6891 4.00488 14.0028C4.00488 17.3165 6.69117 20.0028 10.0049 20.0028C13.3186 20.0028 16.0049 17.3165 16.0049 14.0028C16.0049 10.6891 13.3186 8.00281 10.0049 8.00281ZM11.0049 9.00281V10.0028H13.0049V12.0028H9.00488C8.72874 12.0028 8.50488 12.2267 8.50488 12.5028C8.50488 12.7483 8.68176 12.9524 8.91501 12.9948L9.00488 13.0028H11.0049C12.3856 13.0028 13.5049 14.1221 13.5049 15.5028C13.5049 16.8835 12.3856 18.0028 11.0049 18.0028V19.0028H9.00488V18.0028H7.00488V16.0028H11.0049C11.281 16.0028 11.5049 15.7789 11.5049 15.5028C11.5049 15.2573 11.328 15.0532 11.0948 15.0109L11.0049 15.0028H9.00488C7.62417 15.0028 6.50488 13.8835 6.50488 12.5028C6.50488 11.1221 7.62417 10.0028 9.00488 10.0028V9.00281H11.0049ZM14.0049 4.00281C12.2214 4.00281 10.6196 4.78097 9.52064 6.01629C9.68133 6.00764 9.84254 6.00281 10.0049 6.00281C14.4232 6.00281 18.0049 9.58453 18.0049 14.0028C18.0049 14.1655 18 14.327 17.9905 14.4873C19.2265 13.3885 20.0049 11.7866 20.0049 10.0028C20.0049 6.6891 17.3186 4.00281 14.0049 4.00281Z",
    "users": "M12 11C14.7614 11 17 13.2386 17 16V22H15V16C15 14.4023 13.7511 13.0963 12.1763 13.0051L12 13C10.4023 13 9.09634 14.2489 9.00509 15.8237L9 16V22H7V16C7 13.2386 9.23858 11 12 11ZM5.5 14C5.77885 14 6.05009 14.0326 6.3101 14.0942C6.14202 14.594 6.03873 15.122 6.00896 15.6693L6 16L6.0007 16.0856C5.88757 16.0456 5.76821 16.0187 5.64446 16.0069L5.5 16C4.7203 16 4.07955 16.5949 4.00687 17.3555L4 17.5V22H2V17.5C2 15.567 3.567 14 5.5 14ZM18.5 14C20.433 14 22 15.567 22 17.5V22H20V17.5C20 16.7203 19.4051 16.0796 18.6445 16.0069L18.5 16C18.3248 16 18.1566 16.03 18.0003 16.0852L18 16C18 15.3343 17.8916 14.694 17.6915 14.0956C17.9499 14.0326 18.2211 14 18.5 14ZM5.5 8C6.88071 8 8 9.11929 8 10.5C8 11.8807 6.88071 13 5.5 13C4.11929 13 3 11.8807 3 10.5C3 9.11929 4.11929 8 5.5 8ZM18.5 8C19.8807 8 21 9.11929 21 10.5C21 11.8807 19.8807 13 18.5 13C17.1193 13 16 11.8807 16 10.5C16 9.11929 17.1193 8 18.5 8ZM5.5 10C5.22386 10 5 10.2239 5 10.5C5 10.7761 5.22386 11 5.5 11C5.77614 11 6 10.7761 6 10.5C6 10.2239 5.77614 10 5.5 10ZM18.5 10C18.2239 10 18 10.2239 18 10.5C18 10.7761 18.2239 11 18.5 11C18.7761 11 19 10.7761 19 10.5C19 10.2239 18.7761 10 18.5 10ZM12 2C14.2091 2 16 3.79086 16 6C16 8.20914 14.2091 10 12 10C9.79086 10 8 8.20914 8 6C8 3.79086 9.79086 2 12 2ZM12 4C10.8954 4 10 4.89543 10 6C10 7.10457 10.8954 8 12 8C13.1046 8 14 7.10457 14 6C14 4.89543 13.1046 4 12 4Z",
    "bank": "M2 20H22V22H2V20ZM4 12H6V19H4V12ZM9 12H11V19H9V12ZM13 12H15V19H13V12ZM18 12H20V19H18V12ZM2 7L12 2L22 7V11H2V7ZM4 8.23607V9H20V8.23607L12 4.23607L4 8.23607ZM12 8C11.4477 8 11 7.55228 11 7C11 6.44772 11.4477 6 12 6C12.5523 6 13 6.44772 13 7C13 7.55228 12.5523 8 12 8Z",
    "gift": "M15.0049 2.00281C17.214 2.00281 19.0049 3.79367 19.0049 6.00281C19.0049 6.73184 18.8098 7.41532 18.4691 8.00392L23.0049 8.00281V10.0028H21.0049V20.0028C21.0049 20.5551 20.5572 21.0028 20.0049 21.0028H4.00488C3.4526 21.0028 3.00488 20.5551 3.00488 20.0028V10.0028H1.00488V8.00281L5.54065 8.00392C5.19992 7.41532 5.00488 6.73184 5.00488 6.00281C5.00488 3.79367 6.79574 2.00281 9.00488 2.00281C10.2001 2.00281 11.2729 2.52702 12.0058 3.35807C12.7369 2.52702 13.8097 2.00281 15.0049 2.00281ZM11.0049 10.0028H5.00488V19.0028H11.0049V10.0028ZM19.0049 10.0028H13.0049V19.0028H19.0049V10.0028ZM9.00488 4.00281C7.90031 4.00281 7.00488 4.89824 7.00488 6.00281C7.00488 7.05717 7.82076 7.92097 8.85562 7.99732L9.00488 8.00281H11.0049V6.00281C11.0049 5.00116 10.2686 4.1715 9.30766 4.02558L9.15415 4.00829L9.00488 4.00281ZM15.0049 4.00281C13.9505 4.00281 13.0867 4.81869 13.0104 5.85355L13.0049 6.00281V8.00281H15.0049C16.0592 8.00281 16.923 7.18693 16.9994 6.15207L17.0049 6.00281C17.0049 4.89824 16.1095 4.00281 15.0049 4.00281Z",
    "chevronRight": "M13.1717 12.0007L8.22192 7.05093L9.63614 5.63672L16.0001 12.0007L9.63614 18.3646L8.22192 16.9504L13.1717 12.0007Z",
    "close": "M11.9997 10.5865L16.9495 5.63672L18.3637 7.05093L13.4139 12.0007L18.3637 16.9504L16.9495 18.3646L11.9997 13.4149L7.04996 18.3646L5.63574 16.9504L10.5855 12.0007L5.63574 7.05093L7.04996 5.63672L11.9997 10.5865Z"
  };
  var STEP_ICON = { link: 'external', in: 'user', acc: 'check', ver: 'shield', join: 'users', bank: 'bank', bonus: 'gift', bad: 'close' };
  var DAY = 86400000;
  var WIDE = window.matchMedia('(min-width:960px)');
  var top = document.querySelector('.top');
  var main = document.querySelector('main');
  var auth = new URLSearchParams(location.hash.slice(1)).get('tgWebAppData') || '';
  // Kept for a reload inside Telegram, and taken out of the address
  try {
    if (auth) { sessionStorage.setItem('tg', auth); history.replaceState(null, '', location.pathname); } else auth = sessionStorage.getItem('tg') || '';
  } catch (e) { /* storage can be blocked */ }
  var S = { range: 'all', data: null, step: null, list: null, person: null };
  var asked = 0;

  var nf = function (x) { return Math.round(x).toLocaleString('en-US'); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var icon = function (k, s) { return '<svg width="' + (s || 18) + '" height="' + (s || 18) + '" viewBox="0 0 24 24" aria-hidden="true"><path d="' + IC[k] + '" fill="currentColor"/></svg>'; };
  var stepIcon = function (k) { return icon(STEP_ICON[k] || 'coins'); };
  var name = function (p) { return p.name ? '@' + esc(p.name) : 'No name yet'; };
  var face = function (p) { return '<img alt="" width="42" height="42" src="/avatars/' + (Number(p.avatar) || 0) + '.png">'; };
  var when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
  var days = function (at) { var d = Math.floor((Date.now() - at) / DAY); return d + (d === 1 ? ' day' : ' days'); };
  var status = function (p, word) { return p.done ? '<span class="pill on">Bonus</span>' : p.stopped ? '<span class="pill">' + (word ? 'Stopped ' : '') + days(p.lastAt) + '</span>' : '<span class="pill q">Still going</span>'; };
  var tiles = function (a, cls) { return '<div class="k ' + (cls || '') + '">' + a.map(function (x) { return '<div><b>' + x[0] + '</b><span>' + x[1] + '</span></div>'; }).join('') + '</div>'; };

  function ask(body) {
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'tma ' + auth }, body: JSON.stringify(body) }).then(function (r) {
      if (r.ok) return r.json();
      throw new Error(r.status === 404 ? 'closed' : 'down');
    });
  }
  function message(title, text, again) {
    top.hidden = true;
    main.className = '';
    main.innerHTML = '<div class="msg"><b>' + title + '</b>' + text + (again ? '<br><button type="button" data-go="again">Try again</button>' : '') + '</div>';
  }
  function failed(e) {
    if (e.message === 'closed') message('This page is private', 'Send /invites to the GoodCash bot in Telegram, then tap See everyone.');
    else message('That did not load', 'Check your connection and try again.', true);
  }

  function header(title, back) {
    var d = S.data;
    var state = d.state === 'open' ? '<span class="pill on">On</span>' : '<span class="pill">' + (d.state === 'off' ? 'Not launched' : d.stoppedByYou ? 'Stopped' : 'Run out') + '</span>';
    top.hidden = false;
    top.innerHTML = '<div class="bar"><div class="ttl">' + (back ? '<button type="button" class="back" data-go="back" aria-label="Back">' + icon('chevronRight', 24) + '</button>' : '') + '<h1 style="font:inherit">' + title + '</h1>' + (back ? '' : state) + '</div>' +
      (back ? '' : '<div class="seg">' + [['all', 'All'], ['7d', '7 days'], ['today', 'Today']].map(function (r) { return '<button type="button" data-range="' + r[0] + '" aria-pressed="' + (S.range === r[0]) + '">' + r[1] + '</button>'; }).join('') + '</div>') + '</div>';
  }
  function callout() {
    var d = S.data;
    var s = d.steps.filter(function (x) { return x.key === d.worst; })[0];
    var left = d.steps[0].stopped;
    return (d.look ? '<div class="note y"><b>' + nf(d.look) + ' to look at</b><br>A reward may not have gone out.</div>' : '') +
      '<div class="note">' + (s ? '<b>After joining, most stop ' + s.before + '.</b><br><span class="m">' + nf(s.stopped) + ' of ' + nf(d.joined) + (d.joined === 1 ? ' friend.' : ' friends.') : '<b>Nobody has stopped after joining.</b><br><span class="m">') +
      (left ? ' ' + nf(left) + ' opened a link and did not sign in.' : '') + '</span></div>';
  }
  function funnel() {
    var d = S.data;
    var max = Math.max(1, d.steps[0].reached);
    return '<div class="card"><h2>Every step</h2>' + d.steps.map(function (s, i) {
      var tap = i > 0 && s.reached > 0;
      var sub = i === 0 ? nf(s.stopped) + ' did not sign in' : s.key === 'bonus' ? '2,000 G$ each to the friend who invited them' : nf(s.stopped) + ' stopped here, ' + nf(s.going) + ' still going';
      var tag = tap ? 'button' : 'div';
      return '<' + tag + (tap ? ' type="button" data-step="' + s.key + '"' : '') + ' class="st' + (s.key === (WIDE.matches && S.step ? S.step : d.worst) ? ' big' : '') + '"><i>' + stepIcon(s.key) + '</i><span><span class="n"><span>' + s.name + '</span><b>' + nf(s.reached) + '</b></span><span class="tr" style="display:block"><u style="width:' + (s.reached / max * 100) + '%"></u></span><span class="m">' + sub + '</span></span><span class="c">' + (tap ? icon('chevronRight', 20) : '') + '</span></' + tag + '>';
    }).join('') + '</div>';
  }
  function reasons() {
    var d = S.data;
    if (!d.why.length && !d.noError) return '';
    var row = function (a, b, c) { return '<div class="e"><div><b>' + esc(a) + '</b><span class="m">' + esc(b) + '</span></div><strong>' + nf(c) + '</strong></div>'; };
    return '<div class="card"><h2>Why people stopped after signing in</h2><div class="m">People, not tries</div>' + d.why.map(function (w) { return row(w.text, w.where, w.count); }).join('') + (d.noError ? row('No error seen', 'They just did not come back', d.noError) : '') + '</div>';
  }
  function stepTitle() {
    var s = S.data.steps.filter(function (x) { return x.key === S.step; })[0];
    return s.key === 'bonus' ? 'Got the bonus' : s.before.charAt(0).toUpperCase() + s.before.slice(1);
  }
  function people() {
    var l = S.list;
    if (!l) return '<div class="card m">Loading…</div>';
    return '<div class="card"><h2>' + (WIDE.matches ? stepTitle() : 'Who') + '</h2>' + (WIDE.matches && S.step !== 'bonus' ? '<div class="m">' + nf(l.stopped) + ' stopped, ' + nf(l.going) + ' still going</div>' : '') +
      (l.rows.length ? (S.all ? l.rows : l.rows.slice(0, 5)).map(function (p, i) { return '<button type="button" class="p" data-person="' + i + '">' + face(p) + '<span><b>' + name(p) + '</b><span class="m">' + esc(p.note) + '</span></span>' + status(p) + '</button>'; }).join('') : '<div class="m">Nobody is here now.</div>') +
      (!S.all && l.total > 5 ? '<button type="button" class="more" data-go="all">See all ' + nf(l.total) + '</button>' : l.rows.length < l.total ? '<button type="button" class="more" data-go="more">Show more (' + nf(l.total - l.rows.length) + ')</button>' : '') + '</div>';
  }
  function person() {
    var p = S.person;
    return '<div class="card"><div class="p">' + face(p) + '<span><b>' + name(p) + '</b><span class="m">Invited by ' + (p.inviter.name ? '@' + esc(p.inviter.name) : 'someone with no name yet') + '</span></span>' + status(p, true) + '</div>' +
      (p.reason ? '<div class="note"><b>' + esc(p.reason.text) + '</b><br><span class="m">' + esc(p.reason.detail) + (p.reason.tries > 1 ? ' They tried ' + nf(p.reason.tries) + ' times.' : '') + '</span></div>' : p.done ? '' : '<div class="note"><b>No error seen</b><br><span class="m">' + (p.stopped ? 'They just did not come back.' : 'They moved on a step less than 2 days ago.') + '</span></div>') +
      '</div><div class="card"><ul class="tl">' + p.rows.map(function (r) { return '<li class="' + (r.bad ? 'x' : r.at ? '' : 'f') + '"><i>' + stepIcon(r.key) + '</i>' + esc(r.name) + '<span class="m">' + (r.at ? when.format(r.at) : 'Not yet') + '</span></li>'; }).join('') + '</ul></div>';
  }
  function draw() {
    var d = S.data;
    if (!d) return;
    if (S.person) {
      header(name(S.person), true);
      main.className = 'in';
      main.innerHTML = person();
    } else if (S.step && !WIDE.matches) {
      header(stepTitle(), true);
      main.className = 'in';
      main.innerHTML = (S.list && S.step !== 'bonus' ? '<div class="card">' + tiles([[nf(S.list.stopped), 'Stopped'], [nf(S.list.going), 'Still going']]) + '</div>' : '') + people() + reasons();
    } else {
      header('Invites', false);
      main.className = 'in two';
      var g = function (x) { return nf(x) + ' G$'; };
      main.innerHTML = '<div class="card wide">' + tiles([[nf(d.joined), 'Joined'], [nf(d.bonus), 'Bonus'], [nf(d.going), 'Still going'], [nf(d.stopped), 'Stopped']]) + tiles([[g(d.money.earned), 'Earned'], [g(d.money.sent), 'Sent'], [g(d.money.aside), 'Set aside'], [g(d.money.left), 'Left in the pot']], 'money') + '</div>' +
        '<div class="phone">' + callout() + '</div>' + funnel() + '<div class="col">' + (WIDE.matches ? callout() + (S.step ? people() : '') + reasons() : '') + '</div>';
    }
  }

  function load() {
    var mine = ++asked;
    return ask({ range: S.range }).then(function (d) {
      if (mine !== asked) return;
      S.data = d;
      S.step = S.list = S.person = null;
      var first = d.worst || 'acc';
      draw();
      // A laptop shows the people beside the steps from the start
      if (WIDE.matches && d.joined) openStep(first);
    }).catch(failed);
  }
  function openStep(key) {
    var mine = ++asked;
    S.step = key;
    S.list = null;
    S.all = false;
    draw();
    if (!WIDE.matches) scrollTo(0, 0);
    ask({ range: S.range, step: key }).then(function (l) { if (mine === asked) { S.list = l; draw(); } }).catch(failed);
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var t = b.dataset;
    if (t.range) { S.range = t.range; load(); }
    else if (t.step) openStep(t.step);
    else if (t.person) {
      var mine = ++asked;
      b.style.opacity = '.5';
      ask({ person: S.list.rows[Number(t.person)].w }).then(function (p) { if (mine === asked) { S.back = scrollY; S.person = p; draw(); scrollTo(0, 0); } }).catch(failed);
    } else if (t.go === 'back') {
      asked++;
      if (S.person) { S.person = null; draw(); scrollTo(0, S.back || 0); } else { S.step = S.list = null; draw(); scrollTo(0, 0); }
    } else if (t.go === 'all') { S.all = true; draw(); } else if (t.go === 'more') {
      var now = ++asked;
      b.disabled = true;
      ask({ range: S.range, step: S.step, from: S.list.rows.length }).then(function (l) { if (now === asked) { S.list.rows = S.list.rows.concat(l.rows); draw(); } }).catch(failed);
    } else if (t.go === 'again') load();
  });
  WIDE.addEventListener('change', draw);

  if (!auth) failed(new Error('closed'));
  else { main.innerHTML = '<div class="msg">Loading…</div>'; load(); }
})();
