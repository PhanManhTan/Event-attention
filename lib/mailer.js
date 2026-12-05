'use strict';
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const OUTBOX_LOG = path.join(DATA_DIR, 'outbox.log');

// SMTP via env vars; when EMAIL_HOST is unset we "send" to console + outbox.log
// so local dev and the smoke test work without a mail server.
function getTransport() {
  if (process.env.EMAIL_HOST) {
    return nodemailer.createTransport({
      host: process.env.EMAIL_HOST,
      port: Number(process.env.EMAIL_PORT || 587),
      secure: process.env.EMAIL_SECURE === 'true',
      auth: process.env.EMAIL_USER
        ? { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
        : undefined,
    });
  }
  return null;
}

function logFallback(message) {
  const entry = `\n===== ${new Date().toISOString()} =====\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`;
  console.log(`[mailer:dev] to=${message.to} subject="${message.subject}"`);
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.appendFileSync(OUTBOX_LOG, entry);
}

// sendMail({to, subject, text, html}) -> resolves always (logs fallback errors)
async function sendMail(message) {
  const transport = getTransport();
  if (!transport) {
    logFallback(message);
    return { devFallback: true };
  }
  try {
    const info = await transport.sendMail({
      from: process.env.EMAIL_FROM || process.env.EMAIL_USER || 'events@localhost',
      ...message,
    });
    return info;
  } catch (err) {
    console.error(`[mailer] send failed to ${message.to}: ${err.message}`);
    logFallback(message);
    return { error: err.message };
  }
}

module.exports = { sendMail };
