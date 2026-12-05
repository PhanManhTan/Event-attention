'use strict';
const path = require('path');
const express = require('express');
const QRCode = require('qrcode');

const { Store } = require('./lib/store');
const tokens = require('./lib/tokens');
const auth = require('./lib/auth');
const { sendMail } = require('./lib/mailer');
const { startReminderScanner } = require('./lib/reminders');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;

const store = new Store(path.join(DATA_DIR, 'db.json'));
const app = express();

app.use(express.urlencoded({ extended: false }));

// ---------- helpers ----------

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function page(title, body, opts = {}) {
  const nav = opts.user
    ? `<p>Signed in as ${esc(opts.user.email)} · <a href="/logout">Log out</a></p>`
    : `<p><a href="/login">Log in</a> or <a href="/signup">create an account</a> to run events.</p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 720px; margin: 2rem auto; padding: 0 1rem; color: #222; }
  h1, h2 { font-weight: 600; }
  a { color: #06c; }
  table { border-collapse: collapse; width: 100%; margin: 1rem 0; }
  th, td { border: 1px solid #ccc; padding: 0.4rem 0.6rem; text-align: left; }
  th { background: #f5f5f5; }
  form p { margin: 0.5rem 0; }
  input, button { font-size: 1rem; padding: 0.3rem 0.5rem; }
  .ok { color: #070; } .warn { color: #a00; } .muted { color: #777; }
  .qr { margin: 1rem 0; }
  .pill { display: inline-block; padding: 0.1rem 0.6rem; border-radius: 1rem; font-size: 0.85rem; }
  .pill.in { background: #d4f5d4; } .pill.out { background: #f0f0f0; }
</style>
</head>
<body>
<nav>${nav}<hr></nav>
${body}
</body>
</html>`;
}

// current user from signed cookie (organizer only)
function currentUser(req) {
  const userId = auth.parseSession(store.secret, auth.getCookie(req, auth.COOKIE_NAME));
  return userId ? store.getUser(userId) : null;
}

function requireUser(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).send(page('Log in', '<h1>Log in required</h1><p><a href="/login">Log in</a> first.</p>'));
  req.user = user;
  next();
}

function requireEvent(req, res) {
  const ev = store.getEvent(req.params.code);
  if (!ev) {
    res.status(404).send(page('Not found', '<h1>Event not found</h1>'));
    return null;
  }
  return ev;
}

function baseUrl(req) {
  return `${req.protocol}://${req.get('host')}`;
}

// ---------- accounts ----------

app.get('/signup', (req, res) => {
  res.send(page('Create account', `
<h1>Create an account</h1>
<p class="muted">Only event organizers need an account. Guests just open the join link.</p>
<form method="post" action="/signup">
  <p><label>Email <input type="email" name="email" required size="40"></label></p>
  <p><label>Password <input type="password" name="password" required minlength="6" size="40"></label></p>
  <button type="submit">Sign up</button>
</form>`));
});

app.post('/signup', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password || String(password).length < 6) {
    return res.status(400).send(page('Create account', '<h1>Create account</h1><p class="warn">Email and a password of 6+ characters are required.</p>'));
  }
  const user = store.createUser(email, password, auth);
  if (!user) {
    return res.status(409).send(page('Create account', '<h1>Create account</h1><p class="warn">That email is already registered. <a href="/login">Log in</a> instead?</p>'));
  }
  auth.setSessionCookie(res, store.secret, user.id);
  res.redirect('/');
});

app.get('/login', (req, res) => {
  res.send(page('Log in', `
<h1>Log in</h1>
<form method="post" action="/login">
  <p><label>Email <input type="email" name="email" required size="40"></label></p>
  <p><label>Password <input type="password" name="password" required size="40"></label></p>
  <button type="submit">Log in</button>
</form>
<p class="muted">No account yet? <a href="/signup">Sign up</a>.</p>`));
});

app.post('/login', (req, res) => {
  const { email, password } = req.body;
  const user = email ? store.findUserByEmail(email) : null;
  if (!user || !auth.verifyPassword(password || '', user.salt, user.hash)) {
    return res.status(401).send(page('Log in', '<h1>Log in</h1><p class="warn">Wrong email or password.</p>'));
  }
  auth.setSessionCookie(res, store.secret, user.id);
  res.redirect('/');
});

app.post('/logout', (req, res) => {
  auth.clearSessionCookie(res);
  res.redirect('/');
});
app.get('/logout', (req, res) => res.redirect('/'));

// ---------- home / events ----------

app.get('/', (req, res) => {
  const user = currentUser(req);
  const events = user
    ? store.listEvents().filter((ev) => ev.ownerId === user.id)
    : [];
  const list = events.length
    ? `<table><tr><th>Name</th><th>Date</th><th>Location</th><th>Join link</th><th></th></tr>${events
        .map(
          (ev) =>
            `<tr><td>${esc(ev.name)}</td><td>${esc(ev.date)}</td><td>${esc(ev.location || '')}</td><td><code>${esc(baseUrl(req) + '/e/' + ev.code)}</code></td>
             <td><a href="/e/${ev.code}">open</a> · <a href="/e/${ev.code}/status">status</a> · <a href="/e/${ev.code}/checkin">check-in desk</a></td></tr>`
        )
        .join('')}</table>`
    : '<p class="muted">No events yet.</p>';
  res.send(
    page(
      'Event QR check-in',
      `<h1>Event QR check-in</h1>
${user ? `
<h2>New event</h2>
<form method="post" action="/events">
  <p><label>Name <input name="name" required size="40"></label></p>
  <p><label>Date <input type="date" name="date" required></label></p>
  <p><label>Location <input name="location" size="40" placeholder="optional"></label></p>
  <button type="submit">Create event</button>
</form>
<h2>Your events</h2>
${list}` : `<p>Create an event in two steps: sign up, then add the event. Guests need no account.</p>`}`,
      { user }
    )
  );
});

app.post('/events', requireUser, (req, res) => {
  const { name, date, location } = req.body;
  if (!name || !date) {
    return res.status(400).send(page('New event', '<h1>New event</h1><p class="warn">Name and date are required. <a href="/">Back</a></p>'));
  }
  const ev = store.createEvent(req.user.id, name, date, String(location || '').trim());
  res.redirect(`/e/${ev.code}`);
});

// ---------- join + register (guest, no account) ----------

app.get('/e/:code', (req, res) => {
  const ev = requireEvent(req, res);
  if (!ev) return;
  const user = currentUser(req);
  const join = `${baseUrl(req)}/e/${ev.code}`;
  const ownerLinks = user && ev.ownerId === user.id
    ? `<p><a href="/e/${ev.code}/status">Live status</a> · <a href="/e/${ev.code}/checkin">Check-in desk</a></p>`
    : '';
  res.send(
    page(ev.name, `
<h1>${esc(ev.name)}</h1>
<p>Date: <strong>${esc(ev.date)}</strong>${ev.location ? ` · Location: <strong>${esc(ev.location)}</strong>` : ''}</p>
${ownerLinks}
<h2>Register</h2>
<p class="muted">Enter your name and email, and you get your personal QR code.</p>
<form method="post" action="/e/${ev.code}/register">
  <p><label>Name <input name="name" required size="40"></label></p>
  <p><label>Email <input type="email" name="email" required size="40"></label></p>
  <button type="submit">Get my QR</button>
</form>
<p class="muted">Join link for this event: <code>${esc(join)}</code></p>`,
      { user }
    )
  );
});

app.post('/e/:code/register', (req, res) => {
  const ev = requireEvent(req, res);
  if (!ev) return;
  const { name, email } = req.body;
  if (!name || !email || !String(email).includes('@')) {
    return res.status(400).send(page('Register', '<h1>Register</h1><p class="warn">A name and a valid email are required. <a href="/e/' + esc(ev.code) + '">Back</a></p>'));
  }
  const reg = store.createRegistration(ev.code, name.trim(), email.trim());
  // confirmation email (dev-fallback: logged to console + data/outbox.log)
  const qrLink = `${baseUrl(req)}/r/${reg.id}`;
  const location = ev.location ? `Location: ${ev.location}\n` : '';
  sendMail({
    to: reg.email,
    subject: `You are registered: ${ev.name}`,
    text: `Hi ${reg.name},\n\nYou are registered for:\n\n${ev.name}\nDate: ${ev.date}\n${location}Join link: ${baseUrl(req)}/e/${ev.code}\n\nOpen your personal check-in QR page (keep it open, it refreshes every 15s):\n${qrLink}\n\nYour manual code: ${reg.regCode}\n\nSee you there!`,
  }).catch((err) => console.error(`[mailer] confirmation failed for ${reg.email}: ${err.message}`));
  res.redirect(`/r/${reg.id}`);
});

// ---------- QR page (guest) ----------

app.get('/r/:regid', (req, res) => {
  const reg = store.getRegistration(req.params.regid);
  if (!reg) return res.status(404).send(page('Not found', '<h1>Registration not found</h1>'));
  const ev = store.getEvent(reg.eventCode);
  res.send(
    page('My QR', `
<h1>${esc(reg.name)}</h1>
<p>Event: <strong>${esc(ev ? ev.name : reg.eventCode)}</strong></p>
<p class="muted">Your QR code refreshes every 15 seconds — keep this page open when you check in.</p>
<div class="qr"><img id="qr" src="/r/${reg.id}/qr.svg" alt="Your rotating check-in QR code" width="260" height="260"></div>
<p>Token refreshes in <strong id="countdown">…</strong>s</p>
<p>Your manual code: <code>${esc(reg.regCode)}</code> <span class="muted">(if the QR fails, staff can look you up)</span></p>
<p id="state" class="muted">Not checked in yet.</p>
<script>
function tick() {
  fetch('/r/${reg.id}/state.json', { cache: 'no-store' })
    .then(r => r.json())
    .then(s => {
      document.getElementById('countdown').textContent = s.secondsLeft;
      const el = document.getElementById('state');
      el.textContent = s.checkedIn ? 'Checked in ✓' : 'Not checked in yet.';
      el.className = s.checkedIn ? 'ok' : 'muted';
      if (s.secondsLeft === ${tokens.WINDOW_SECONDS}) {
        document.getElementById('qr').src = '/r/${reg.id}/qr.svg?v=' + Date.now();
      }
    })
    .catch(() => {});
}
tick();
setInterval(tick, 1000);
</script>`)
  );
});

app.get('/r/:regid/qr.svg', async (req, res) => {
  const reg = store.getRegistration(req.params.regid);
  if (!reg) return res.status(404).send('not found');
  const token = tokens.currentToken(store.secret, reg.id);
  const url = `${baseUrl(req)}/checkin/${reg.id}?t=${token}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 260 });
  res.set('Content-Type', 'image/svg+xml');
  res.set('Cache-Control', 'no-store');
  res.send(svg);
});

app.get('/r/:regid/state.json', (req, res) => {
  const reg = store.getRegistration(req.params.regid);
  if (!reg) return res.status(404).json({ error: 'not found' });
  res.json({ checkedIn: !!reg.checkedInAt, secondsLeft: tokens.secondsLeftInWindow() });
});

// ---------- scanned check-in (idempotent, rotating token) ----------

app.get('/checkin/:regid', (req, res) => {
  const reg = store.getRegistration(req.params.regid);
  if (!reg) return res.status(404).send(page('Check-in', '<h1>Unknown registration</h1><p class="warn">This QR code points at a registration that does not exist.</p>'));
  const ev = store.getEvent(reg.eventCode);
  const ok = tokens.verifyToken(store.secret, reg.id, req.query.t);
  if (!ok) {
    return res.status(403).send(page('Check-in', `
<h1 class="warn">QR expired</h1>
<p>That QR code is from an old 15-second window. Ask the guest to refresh their page and scan again.</p>
<p><a href="/r/${reg.id}">Open guest's QR page</a></p>`));
  }
  const result = store.markCheckedIn(reg.id);
  const body = result === 'already'
    ? `<h1>Already checked in</h1><p>${esc(reg.name)} was checked in at ${esc(reg.checkedInAt)}. Not counted again.</p>`
    : `<h1 class="ok">Checked in ✓</h1><p>${esc(reg.name)} — welcome to ${esc(ev ? ev.name : reg.eventCode)}!</p><p class="muted">Checked in at ${esc(reg.checkedInAt)}.</p>`;
  res.send(page('Check-in', body));
});

// ---------- manual fallback (organizer) ----------

function manualPage(ev, rows, user) {
  return page('Check-in desk', `
<h1>Check-in desk — ${esc(ev.name)}</h1>
<p><a href="/e/${ev.code}/status">Live status</a> · <a href="/e/${ev.code}">Event page</a></p>
<form method="post" action="/e/${ev.code}/manual">
  <p><label>Manual code or name <input name="query" required size="30" autofocus></label>
  <button type="submit">Find</button></p>
</form>
${rows || ''}`);
}

app.get('/e/:code/checkin', requireUser, (req, res) => {
  const ev = requireEvent(req, res);
  if (!ev) return;
  if (ev.ownerId !== req.user.id) return res.status(403).send(page('Check-in desk', '<h1>Not your event</h1>'));
  res.send(manualPage(ev, '', req.user));
});

app.post('/e/:code/manual', requireUser, (req, res) => {
  const ev = requireEvent(req, res);
  if (!ev) return;
  if (ev.ownerId !== req.user.id) return res.status(403).send(page('Check-in desk', '<h1>Not your event</h1>'));
  const matches = store.searchRegistrations(ev.code, req.body.query);
  let rows;
  if (matches.length === 0) {
    rows = '<p class="warn">No registration matches that code or name.</p>';
  } else if (matches.length === 1) {
    rows = renderCheckinResult(matches[0]);
  } else {
    rows =
      '<table><tr><th>Name</th><th>Email</th><th>Code</th><th>Status</th><th></th></tr>' +
      matches
        .map(
          (m) =>
            `<tr><td>${esc(m.name)}</td><td>${esc(m.email)}</td><td><code>${esc(m.regCode)}</code></td>
             <td>${m.checkedInAt ? '<span class="pill in">in</span>' : '<span class="pill out">not in</span>'}</td>
             <td><form method="post" action="/e/${ev.code}/manual-checkin"><input type="hidden" name="regId" value="${esc(m.id)}"><button>Check in</button></form></td></tr>`
        )
        .join('') +
      '</table>';
  }
  res.send(manualPage(ev, rows, req.user));
});

function renderCheckinResult(reg) {
  const result = store.markCheckedIn(reg.id);
  return result === 'already'
    ? `<p class="warn">Already checked in.</p><p>${esc(reg.name)} — checked in at ${esc(reg.checkedInAt)}. Not counted again.</p>`
    : `<p class="ok">Checked in ✓</p><p>${esc(reg.name)} (manual code <code>${esc(reg.regCode)}</code>) — welcome!</p>`;
}

app.post('/e/:code/manual-checkin', requireUser, (req, res) => {
  const ev = requireEvent(req, res);
  if (!ev) return;
  if (ev.ownerId !== req.user.id) return res.status(403).send(page('Check-in desk', '<h1>Not your event</h1>'));
  const reg = store.getRegistration(req.body.regId);
  if (!reg || reg.eventCode !== ev.code) {
    return res.send(manualPage(ev, '<p class="warn">Unknown registration.</p>', req.user));
  }
  res.send(manualPage(ev, renderCheckinResult(reg), req.user));
});

// ---------- live status (organizer) ----------

app.get('/e/:code/status', requireUser, (req, res) => {
  const ev = requireEvent(req, res);
  if (!ev) return;
  if (ev.ownerId !== req.user.id) return res.status(403).send(page('Status', '<h1>Not your event</h1>'));
  res.send(
    page(`Status — ${ev.name}`, `
<h1>Live status — ${esc(ev.name)}</h1>
<p><span id="counts">…</span> <span class="muted">(refreshes every 5s)</span></p>
<div style="display:flex; flex-wrap:wrap; gap:1rem;">
  <div style="flex:1 1 320px;"><canvas id="regChart" height="180"></canvas></div>
  <div style="flex:1 1 320px;"><canvas id="checkinChart" height="180"></canvas></div>
  <div style="flex:0 1 220px;"><canvas id="splitChart" height="180"></canvas></div>
</div>
<div id="list">…</div>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4"></script>
<script>
let regChart, checkinChart, splitChart;
function makeCharts() {
  regChart = new Chart(document.getElementById('regChart'), { type: 'line',
    data: { labels: [], datasets: [{ label: 'Registered (cumulative)', data: [], borderColor: '#36a2eb', backgroundColor: '#36a23322', tension: 0.2, fill: true }] },
    options: { plugins: { title: { display: true, text: 'Registrations over time' } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1, precision: 0 } } } } });
  checkinChart = new Chart(document.getElementById('checkinChart'), { type: 'line',
    data: { labels: [], datasets: [{ label: 'Checked in (cumulative)', data: [], borderColor: '#2ca02c', backgroundColor: '#2ca02c22', tension: 0.2, fill: true }] },
    options: { plugins: { title: { display: true, text: 'Check-ins over time' } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1, precision: 0 } } } } });
  splitChart = new Chart(document.getElementById('splitChart'), { type: 'doughnut',
    data: { labels: ['Checked in', 'Not yet'], datasets: [{ data: [0, 0], backgroundColor: ['#2ca02c', '#ccc'] }] },
    options: { plugins: { title: { display: true, text: 'Checked-in vs not' } } } });
}
function refresh() {
  fetch('/e/${ev.code}/status.json', { cache: 'no-store' })
    .then(r => r.json())
    .then(s => {
      document.getElementById('counts').textContent =
        'Registered: ' + s.total + ' · Checked in: ' + s.checkedIn;
      document.getElementById('list').innerHTML = s.rows;
      if (!regChart) makeCharts();
      regChart.data.labels = s.regSeries.labels;
      regChart.data.datasets[0].data = s.regSeries.data;
      regChart.update('none');
      checkinChart.data.labels = s.checkinSeries.labels;
      checkinChart.data.datasets[0].data = s.checkinSeries.data;
      checkinChart.update('none');
      splitChart.data.datasets[0].data = [s.checkedIn, s.total - s.checkedIn];
      splitChart.update('none');
    })
    .catch(() => {});
}
refresh();
setInterval(refresh, 5000);
</script>`)
  );
});

// bucket timestamps into a per-hour series since the event was created
function timeSeries(regs, tsKey, startMs) {
  const points = regs
    .map((r) => (r[tsKey] ? new Date(r[tsKey]).getTime() : null))
    .filter(Boolean)
    .sort((a, b) => a - b);
  if (!points.length) return { labels: [], data: [] };
  const first = Math.max(startMs, points[0]);
  const last = Date.now();
  const labels = [];
  const data = [];
  let running = 0;
  const hour = 60 * 60 * 1000;
  for (let t = Math.floor(first / hour) * hour; t <= last + hour; t += hour) {
    const d = new Date(t);
    labels.push(
      `${String(d.getHours()).padStart(2, '0')}:00`
    );
    running += points.filter((p) => p > t - hour && p <= t).length;
    data.push(running);
  }
  return { labels, data };
}

app.get('/e/:code/status.json', requireUser, (req, res) => {
  const ev = requireEvent(req, res);
  if (!ev) return;
  if (ev.ownerId !== req.user.id) return res.status(403).json({ error: 'not your event' });
  const regs = store.eventRegistrations(ev.code);
  const startMs = new Date(ev.createdAt).getTime();
  const rows =
    '<table><tr><th>Name</th><th>Email</th><th>Manual code</th><th>Status</th><th>Checked in at</th></tr>' +
    regs
      .map(
        (r) =>
          `<tr><td>${esc(r.name)}</td><td>${esc(r.email)}</td><td><code>${esc(r.regCode)}</code></td>
           <td>${r.checkedInAt ? '<span class="pill in">in</span>' : '<span class="pill out">not in</span>'}</td>
           <td>${r.checkedInAt ? esc(r.checkedInAt) : ''}</td></tr>`
      )
      .join('') +
    '</table>';
  res.json({
    total: regs.length,
    checkedIn: regs.filter((r) => r.checkedInAt).length,
    rows,
    regSeries: timeSeries(regs, 'createdAt', startMs),
    checkinSeries: timeSeries(regs, 'checkedInAt', startMs),
  });
});

module.exports = { app, store, tokens, auth, startReminderScanner, sendMail, BASE_URL };

if (require.main === module) {
  startReminderScanner({ store, sendMail, baseUrl: BASE_URL });
  app.listen(PORT, () => {
    console.log(`Event QR check-in listening on ${BASE_URL} (data: ${DATA_DIR})`);
  });
}
