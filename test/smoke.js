'use strict';
// Quick smoke test: boots the server on an ephemeral port with a temp data dir,
// then walks the whole flow with real HTTP requests.

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qrcheckin-'));
const PORT = 3000 + Math.floor(Math.random() * 1000);
process.env.PORT = String(PORT);

const { app, store } = require('../server');

let failures = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`  ok  ${name}`))
    .catch((err) => {
      failures++;
      console.error(`  FAIL ${name}: ${err.message}`);
    });
}

async function main() {
  const server = await new Promise((resolve) => {
    const s = app.listen(PORT, () => resolve(s));
  });
  const base = `http://localhost:${PORT}`;
  let cookie = '';

  try {
    console.log(`Server on ${base} (data: ${process.env.DATA_DIR})`);

    await check('organizer signs up', async () => {
      const res = await fetch(`${base}/signup`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
        body: new URLSearchParams({ email: 'org@example.com', password: 'hunter22' }),
        redirect: 'manual',
      });
      assert.equal(res.status, 302);
      cookie = res.headers.get('set-cookie').split(';')[0];
      assert.match(cookie, /session=/);
    });

    await check('login with wrong password rejected', async () => {
      const res = await fetch(`${base}/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ email: 'org@example.com', password: 'nope' }),
        redirect: 'manual',
      });
      assert.equal(res.status, 401);
    });

    let eventCode;
    await check('creates event', async () => {
      const res = await fetch(`${base}/events`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
        body: new URLSearchParams({ name: 'Launch Party', date: '2026-12-24', location: 'Rooftop Bar' }),
        redirect: 'manual',
      });
      assert.equal(res.status, 302);
      eventCode = res.headers.get('location').split('/e/')[1];
      assert.match(eventCode, /^[0-9a-f]{8}$/);
    });

    await check('event creation requires login', async () => {
      const res = await fetch(`${base}/events`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ name: 'x', date: '2026-01-01' }),
        redirect: 'manual',
      });
      assert.equal(res.status, 401);
    });

    let regId, qrPageHtml;
    await check('guest registers via join link (no account)', async () => {
      const res = await fetch(`${base}/e/${eventCode}/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ name: 'Ann Guest', email: 'ann@example.com' }),
        redirect: 'manual',
      });
      assert.equal(res.status, 302);
      regId = res.headers.get('location').split('/r/')[1];
      qrPageHtml = await (await fetch(`${base}/r/${regId}`)).text();
      assert.match(qrPageHtml, /Ann Guest/);
      assert.match(qrPageHtml, /qr\.svg/);
    });

    await check('QR svg renders', async () => {
      const res = await fetch(`${base}/r/${regId}/qr.svg`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /svg/);
      assert.match(await res.text(), /<svg/);
    });

    await check('confirmation email is sent (dev fallback log)', async () => {
      const fsx = require('fs');
      const logPath = require('path').join(process.env.DATA_DIR, 'outbox.log');
      const log = fsx.readFileSync(logPath, 'utf8');
      assert.match(log, /To: ann@example\.com/);
      assert.match(log, /You are registered: Launch Party/);
      assert.match(log, new RegExp(regId));
      assert.match(log, /Rooftop Bar/);
    });

    await check('reminder email sent 24h before an event', async () => {
      const t = new Date(Date.now() + 24 * 60 * 60 * 1000); // tomorrow: local midnight is <= 24h away
      const dateStr = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      const ownerId = store.findUserByEmail('org@example.com').id;
      const ev = store.createEvent(ownerId, 'Reminded Gala', dateStr, 'Main Hall');
      const res = await fetch(`${base}/e/${ev.code}/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ name: 'Cara Mail', email: 'cara@example.com' }),
        redirect: 'manual',
      });
      assert.equal(res.status, 302);
      const { runScan } = require('../lib/reminders');
      const sendMail = require('../lib/mailer').sendMail;
      const outbox = require('fs');
      const logPath = require('path').join(process.env.DATA_DIR, 'outbox.log');
      await runScan({ store, sendMail, baseUrl: base });
      const log = outbox.readFileSync(logPath, 'utf8');
      assert.match(log, /Reminder: Reminded Gala is tomorrow/);
      assert.match(log, /To: cara@example\.com/);
      assert.match(log, new RegExp(`/e/${ev.code}`));
      assert.match(log, /Main Hall/);
      // idempotent: a second scan sends nothing new
      const before = outbox.readFileSync(logPath, 'utf8').length;
      await runScan({ store, sendMail, baseUrl: base });
      const after = outbox.readFileSync(logPath, 'utf8').length;
      assert.equal(after, before);
    });

    // tokens computed from the same secret the server uses
    const secret = store.secret;
    const { makeToken } = require('../lib/tokens');

    await check('current-window token checks in', async () => {
      const win = Math.floor(Date.now() / 1000 / 15);
      const res = await fetch(`${base}/checkin/${regId}?t=${makeToken(secret, regId, win)}`);
      assert.equal(res.status, 200);
      assert.match(await res.text(), /Checked in/);
    });

    await check('previous-window token is accepted and idempotent', async () => {
      const win = Math.floor(Date.now() / 1000 / 15);
      const res = await fetch(`${base}/checkin/${regId}?t=${makeToken(secret, regId, win - 1)}`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.match(html, /Already checked in/);
      assert.match(html, /Not counted again/);
    });

    await check('bad/foreign token rejected', async () => {
      const win = Math.floor(Date.now() / 1000 / 15);
      const res = await fetch(`${base}/checkin/${regId}?t=${makeToken('wrong-secret', regId, win)}`);
      assert.equal(res.status, 403);
      assert.match(await res.text(), /QR expired/);
    });

    const reg = store.getRegistration(regId);
    await check('manual fallback by code is idempotent', async () => {
      const res = await fetch(`${base}/e/${eventCode}/manual`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
        body: new URLSearchParams({ query: reg.regCode }),
        redirect: 'manual',
      });
      assert.equal(res.status, 200);
      assert.match(await res.text(), /Already checked in/);
    });

    await check('manual fallback by name works for a new guest', async () => {
      const res = await fetch(`${base}/e/${eventCode}/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ name: 'Bob Late', email: 'bob@example.com' }),
        redirect: 'manual',
      });
      const bobId = res.headers.get('location').split('/r/')[1];
      assert.ok(bobId);
      const res2 = await fetch(`${base}/e/${eventCode}/manual`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
        body: new URLSearchParams({ query: 'Bob' }),
        redirect: 'manual',
      });
      const html = await res2.text();
      assert.equal(res2.status, 200);
      assert.match(html, /Checked in/); // single match -> checked in directly
      assert.ok(store.getRegistration(bobId).checkedInAt);
    });

    await check('status.json counts 2 registered, 2 checked in', async () => {
      const res = await fetch(`${base}/e/${eventCode}/status.json`, { headers: { cookie } });
      assert.equal(res.status, 200);
      const s = await res.json();
      assert.equal(s.total, 2);
      assert.equal(s.checkedIn, 2); // exactly 2 despite duplicate scan attempts
      assert.ok(Array.isArray(s.regSeries.labels) && s.regSeries.data.length >= 1);
      assert.equal(s.regSeries.data[s.regSeries.data.length - 1], 2);
      assert.ok(Array.isArray(s.checkinSeries.data));
      assert.equal(s.checkinSeries.data[s.checkinSeries.data.length - 1], 2);
    });

    await check('status requires the organizer', async () => {
      const res = await fetch(`${base}/e/${eventCode}/status.json`);
      assert.equal(res.status, 401);
    });
  } finally {
    if (server.closeAllConnections) server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }

  console.log(failures ? `\n${failures} FAILED` : '\nAll smoke checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
