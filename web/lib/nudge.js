'use strict';
// The daily nudge: at the chosen time, make sure the next reading is ready, then send a quiet notification
// (Web Push to the iPhone, iPad or Mac that turned notifications on, and/or a webhook such as n8n or ntfy).
// If days pass without a reading, it keeps nudging each day and says how long it has been.
const webpush = require('web-push');

function localDate(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const localHM = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5);

function vapid(store) {
  const db = store.db;
  if (!db.push.vapid) { db.push.vapid = webpush.generateVAPIDKeys(); store.save(); }
  return db.push.vapid;
}

async function send(store, payload, log = () => {}) {
  const db = store.db, keys = vapid(store), results = [];
  const subject = /^https:\/\//.test(db.settings.publicUrl || '') ? db.settings.publicUrl : 'mailto:sage@localhost';
  for (const sub of [...db.push.subs]) {
    try {
      await webpush.sendNotification(sub, JSON.stringify(payload), { vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey }, TTL: 12 * 3600 });
      results.push({ ok: true, endpoint: sub.endpoint.slice(0, 40) });
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { db.push.subs = db.push.subs.filter(s => s.endpoint !== sub.endpoint); store.save(); }
      results.push({ ok: false, error: e.statusCode ? `HTTP ${e.statusCode}` : e.message });
      log('push: ' + (e.statusCode || e.message));
    }
  }
  if (db.settings.webhookUrl) {
    try {
      const r = await fetch(db.settings.webhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ app: 'sage', ...payload }) });
      results.push({ ok: r.ok, webhook: true });
    } catch (e) { results.push({ ok: false, webhook: true, error: e.message }); log('webhook: ' + e.message); }
  }
  return results;
}

/** The words of today's nudge. */
function compose(db, reading, proposal) {
  const opened = db.readings.filter(r => r.track === 'contemplative' && r.opened).map(r => r.opened.slice(0, 10)).sort();
  const sits = db.log.filter(l => l.type === 'sit').map(l => l.at.slice(0, 10)).sort();
  const last = [opened.pop(), sits.pop()].filter(Boolean).sort().pop();
  const gap = last ? daysBetween(last, localDate()) : null;
  let title, body;
  if (gap != null && gap >= 2) {
    title = `${gap} days since you last sat with Sage`;
    body = reading ? `“${reading.title}” is still waiting. Focus: ${reading.focus}` : 'A short sitting is enough to begin again.';
  } else {
    title = reading ? reading.title : 'Sage';
    body = reading ? `Focus: ${reading.focus}` : "Today's reading is ready when you are.";
  }
  if (proposal) body += ` · A plan for the coming days waits for your thoughts.`;
  return { title, body, url: '/#today', tag: 'sage-daily' };
}

function startNudges({ store, curriculum, log }) {
  async function tick(force = false) {
    const db = store.db, s = db.settings, today = localDate();
    if (!force && (s.nudges === false || !s.nudgeTime || localHM() < s.nudgeTime || db.nudges.lastSent === today)) return null;
    db.nudges.lastSent = today; store.save();
    let reading = null;
    // Prepare the next reading only if the last one has been opened (or there is none): skipped days don't advance the path.
    try { reading = await curriculum.nextReading('contemplative'); } catch (e) { log('nudge: reading not ready: ' + e.message); }
    if (reading && reading.opened) reading = null;
    db.nudges.lastReading = reading ? reading.id : null; store.save();
    return send(store, compose(db, reading, curriculum.proposed('contemplative')), log);
  }
  const t = setInterval(() => tick().catch(e => log('nudge: ' + e.message)), 60 * 1000);
  t.unref();
  return { tick, stop: () => clearInterval(t) };
}

module.exports = { startNudges, send, vapid, compose, localDate, localHM, daysBetween };
