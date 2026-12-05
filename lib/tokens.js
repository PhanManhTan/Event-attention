'use strict';
const crypto = require('crypto');

const WINDOW_SECONDS = 15;

function windowAt(ms) {
  return Math.floor(ms / 1000 / WINDOW_SECONDS);
}

// token = HMAC-SHA256(secret, regId + ':' + window) truncated to 8 hex chars
function makeToken(secret, regId, win) {
  return crypto
    .createHmac('sha256', secret)
    .update(`${regId}:${win}`)
    .digest('hex')
    .slice(0, 8);
}

function currentToken(secret, regId, nowMs = Date.now()) {
  return makeToken(secret, regId, windowAt(nowMs));
}

// Accepts the current window or the previous one (scanner/server clock skew).
function verifyToken(secret, regId, token, nowMs = Date.now()) {
  if (typeof token !== 'string' || !/^[0-9a-f]{8}$/.test(token)) return false;
  const w = windowAt(nowMs);
  for (const win of [w, w - 1]) {
    const expected = Buffer.from(makeToken(secret, regId, win), 'utf8');
    const given = Buffer.from(token, 'utf8');
    if (expected.length === given.length && crypto.timingSafeEqual(expected, given)) {
      return true;
    }
  }
  return false;
}

function secondsLeftInWindow(nowMs = Date.now()) {
  const s = Math.floor(nowMs / 1000);
  return WINDOW_SECONDS - (s % WINDOW_SECONDS);
}

module.exports = { WINDOW_SECONDS, makeToken, currentToken, verifyToken, secondsLeftInWindow };
