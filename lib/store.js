'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// JSON-file store: { secret, users: {id: user}, events: {code: ev}, registrations: {id: reg} }
class Store {
  constructor(file) {
    this.file = file;
    if (fs.existsSync(file)) {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } else {
      this.data = { secret: null, events: {}, registrations: {} };
    }
    if (!this.data.secret) {
      // random secret, persisted so tokens survive restarts
      this.data.secret = crypto.randomBytes(32).toString('hex');
      this.save();
    }
    if (!this.data.users) this.data.users = {};
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  get secret() {
    return this.data.secret;
  }

  // ---- accounts (event organizers) ----
  createUser(email, password, { hashPassword }) {
    const normalized = String(email).trim().toLowerCase();
    if (this.findUserByEmail(normalized)) return null; // email taken
    const id = crypto.randomBytes(8).toString('hex');
    const { salt, hash } = hashPassword(password);
    this.data.users[id] = { id, email: normalized, salt, hash, createdAt: new Date().toISOString() };
    this.save();
    return this.data.users[id];
  }

  findUserByEmail(email) {
    const normalized = String(email).trim().toLowerCase();
    return Object.values(this.data.users).find((u) => u.email === normalized) || null;
  }

  getUser(id) {
    return this.data.users[id] || null;
  }

  createEvent(ownerId, name, date, location = '') {
    const code = crypto.randomBytes(4).toString('hex'); // 8 hex chars
    this.data.events[code] = {
      code,
      ownerId,
      name,
      date,
      location,
      reminderSentAt: null,
      createdAt: new Date().toISOString(),
    };
    this.save();
    return this.data.events[code];
  }

  getEvent(code) {
    return this.data.events[code] || null;
  }

  listEvents() {
    return Object.values(this.data.events);
  }

  createRegistration(eventCode, name, email) {
    const id = crypto.randomBytes(8).toString('hex'); // registration id
    const regCode = crypto.randomBytes(3).toString('hex'); // 6-char manual code
    const reg = {
      id,
      regCode,
      eventCode,
      name,
      email,
      checkedInAt: null,
      createdAt: new Date().toISOString(),
    };
    this.data.registrations[id] = reg;
    this.save();
    return reg;
  }

  getRegistration(id) {
    return this.data.registrations[id] || null;
  }

  eventRegistrations(eventCode) {
    return Object.values(this.data.registrations).filter((r) => r.eventCode === eventCode);
  }

  // Returns 'checked_in' (first time) or 'already' (was already in); never double-counts.
  markCheckedIn(id) {
    const reg = this.data.registrations[id];
    if (!reg) return null;
    if (reg.checkedInAt) return 'already';
    reg.checkedInAt = new Date().toISOString();
    this.save();
    return 'checked_in';
  }

  // manual fallback search: exact regCode, or name substring
  searchRegistrations(eventCode, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    const regs = this.eventRegistrations(eventCode);
    const byCode = regs.filter((r) => r.regCode.toLowerCase() === q);
    if (byCode.length) return byCode;
    return regs.filter((r) => r.name.toLowerCase().includes(q));
  }
}

module.exports = { Store };
