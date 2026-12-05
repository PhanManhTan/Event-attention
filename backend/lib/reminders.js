'use strict';

// 24h-before reminder: a simple in-app scanner. Call startReminderScanner()
// once at boot; it checks every minute and sends the reminder to every
// registrant of events starting within the next 24h, once per event.

function eventStartMs(event) {
  // event.date is YYYY-MM-DD; treat as local midnight
  const d = new Date(`${event.date}T00:00:00`);
  return isNaN(d) ? null : d.getTime();
}

async function runScan({ store, sendMail, baseUrl }) {
  const now = Date.now();
  for (const ev of store.listEvents()) {
    if (ev.reminderSentAt) continue;
    const start = eventStartMs(ev);
    if (start == null) continue;
    if (start - now <= 0) continue; // already started/past: never send late
    if (start - now > 24 * 60 * 60 * 1000) continue; // not yet within 24h
    ev.reminderSentAt = new Date().toISOString();
    store.save();
    const joinLink = `${baseUrl}/e/${ev.code}`;
    const location = ev.location ? `Location: ${ev.location}\n` : '';
    const regs = store.eventRegistrations(ev.code);
    for (const reg of regs) {
      const qrLink = `${baseUrl}/r/${reg.id}`;
      await sendMail({
        to: reg.email,
        subject: `Reminder: ${ev.name} is tomorrow`,
        text: `Hi ${reg.name},\n\nThis is a reminder for:\n\n${ev.name}\nDate: ${ev.date}\n${location}Join link: ${joinLink}\n\nYour check-in QR page (bring it, refreshed): ${qrLink}\n\nSee you there!`,
      });
    }
    console.log(`[reminders] sent ${regs.length} reminder(s) for event ${ev.code}`);
  }
}

function startReminderScanner(opts, intervalMs = 60 * 1000) {
  const tick = () => {
    runScan(opts).catch((err) => console.error(`[reminders] scan failed: ${err.message}`));
  };
  tick();
  const handle = setInterval(tick, intervalMs);
  handle.unref();
  return handle;
}

module.exports = { startReminderScanner, runScan, eventStartMs };
