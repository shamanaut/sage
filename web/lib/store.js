'use strict';
// Sage's own data: one JSON file, written atomically, with a daily backup kept for 30 days.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULTS = () => ({
  version: 1,
  settings: {},
  readings: [],
  plans: [],
  queue: { contemplative: [], philosophy: [] },
  chats: {},
  iching: [],
  log: [],
  push: { vapid: null, subs: [] },
  nudges: { lastSent: null },
});

function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'sage.json');
  let db = DEFAULTS();
  if (fs.existsSync(file)) {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    db = { ...DEFAULTS(), ...raw, queue: { ...DEFAULTS().queue, ...(raw.queue || {}) }, push: { ...DEFAULTS().push, ...(raw.push || {}) } };
  }
  let timer = null;
  function saveNow() {
    clearTimeout(timer); timer = null;
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, file);
    const day = new Date().toISOString().slice(0, 10);
    const bdir = path.join(dir, 'backups'), b = path.join(bdir, `sage-${day}.json`);
    try {
      if (!fs.existsSync(b)) {
        fs.mkdirSync(bdir, { recursive: true });
        fs.copyFileSync(file, b);
        const old = fs.readdirSync(bdir).filter(f => /^sage-\d{4}-\d\d-\d\d\.json$/.test(f)).sort();
        for (const f of old.slice(0, Math.max(0, old.length - 30))) fs.unlinkSync(path.join(bdir, f));
      }
    } catch { /* a backup that fails never blocks a save */ }
  }
  return {
    get db() { return db; },
    save() { if (!timer) timer = setTimeout(saveNow, 200); },
    saveNow,
    id: () => crypto.randomBytes(6).toString('hex'),
  };
}

module.exports = { openStore };
