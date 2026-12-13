'use strict';
// The parts of the server that don't call Claude: state, settings, I Ching casting, sitting, the log, push sign-up, static files.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sage-srv-'));
process.env.SAGE_DATA = path.join(dir, 'data');
process.env.SAGE_NO_NUDGES = '1';
const { server } = require('../server');
let base;
test.before(() => new Promise(r => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; r(); })));
test.after(() => server.close());
const j = async (p, body, headers = {}) => { const r = await fetch(base + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) } : {}); return { status: r.status, body: await r.json() }; };

test('state, settings and the vault path', async () => {
  const vault = path.join(dir, 'vault');
  const s = await j('/api/settings', { vaultPath: vault, showSitNotes: true, bogus: 1 });
  assert.strictEqual(s.body.settings.vaultPath, vault);
  assert.strictEqual(s.body.settings.bogus, undefined);
  const st = await j('/api/state?track=contemplative');
  assert.strictEqual(st.status, 200);
  assert.ok(st.body.vapidPublicKey.length > 40);
  assert.strictEqual(st.body.waiting, null);
});

test('changes from another site are refused', async () => {
  const r = await j('/api/sit', { minutes: 5 }, { Origin: 'https://evil.example' });
  assert.strictEqual(r.status, 403);
});

test('casting the I Ching writes a note and logs it', async () => {
  const r = await j('/api/iching/cast', { question: 'What now?', method: 'manual', heads: [3, 2, 2, 2, 2, 2] });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.reading.primary.number, 24);
  assert.strictEqual(r.body.reading.relating.number, 2);
  assert.ok(fs.readFileSync(r.body.file, 'utf8').includes('**Question:** What now?'));
  const list = await j('/api/iching');
  assert.strictEqual(list.body.length, 1);
  assert.strictEqual((await j('/api/iching/cast', { method: 'manual', heads: [1] })).status, 400);
});

test('sitting is logged, counted and written to the practice log', async () => {
  const r = await j('/api/sit', { minutes: 20, notes: 'breath at the nostrils' });
  assert.strictEqual(r.body.stats.month.sittings, 1);
  assert.strictEqual(r.body.stats.streak, 1);
  const logMd = fs.readFileSync(path.join(dir, 'vault', 'Practice Log.md'), 'utf8');
  assert.match(logMd, /sat 20 min: breath at the nostrils/);
  assert.match(logMd, /cast the I Ching: 24 Return → 2 The Receptive/);
  const lg = await j('/api/log');
  assert.strictEqual(lg.body.recent.length, 2);
  const day = Object.values(lg.body.stats.days)[0];
  assert.strictEqual(day.castings.length, 1);
  assert.strictEqual(day.castings[0].number, 24);
  assert.deepStrictEqual(day.readings, []);
});

test('push sign-up and static files', async () => {
  const r = await j('/api/push/subscribe', { subscription: { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'x', auth: 'y' } } });
  assert.strictEqual(r.body.subs, 1);
  const page = await fetch(base + '/');
  assert.match(await page.text(), /<title>Sage<\/title>/);
  assert.strictEqual((await fetch(base + '/../server.js')).status, 404);
  assert.strictEqual((await fetch(base + '/%2e%2e/server.js')).status, 404);
});
