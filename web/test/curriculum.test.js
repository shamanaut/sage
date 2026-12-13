'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openStore } = require('../lib/store');
const { makeCurriculum } = require('../lib/curriculum');
const S = require('../lib/sage');

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sage-'));
  const store = openStore(path.join(dir, 'data'));
  store.db.settings = { ttcStart: '2026-12-13' };
  const calls = [];
  let n = 0;
  const sage = {
    async structured({ schema, prompt }) {
      calls.push({ schema, prompt });
      if (schema === S.PLAN_SCHEMA) return { title: `Plan ${++n}`, intent: 'Emptiness, slowly.', items: [
        { tradition: 'taoism', source: 'Tao Te Ching', passage: 'Chapter 11', theme: 'the usefulness of what is not', ttc_chapters: [11], note: '' },
        { tradition: 'buddhism', source: 'Heart Sutra', passage: 'form is emptiness', theme: 'emptiness', ttc_chapters: [], note: '' },
        { tradition: 'Christian Mystics', source: 'Eckhart', passage: 'Sermon 52', theme: 'poverty of spirit', ttc_chapters: [], note: '' },
      ] };
      return { title: 'The hub and the spokes', passage_md: '> Thirty spokes share one hub.\n\n— Sage\'s rendering', commentary_md: 'Body.', focus: 'the empty centre', question: 'Where is the empty centre now?', gist: 'Began with absence.', tags: ['emptiness'], sources: [{ citation: 'Tao Te Ching 11', kind: "Sage's rendering" }] };
    },
  };
  const excerpts = async () => ({ hits: [{ text: 'Thirty spokes', source: 'LeGuin TTC.pdf', page: 14, path: '/x' }] });
  const cur = makeCurriculum({ store, sage, excerpts, root: () => path.join(dir, 'vault'), today: () => '2026-12-13', log: () => {} });
  return { dir, store, cur, calls };
}

test('the first reading makes and settles a plan, writes the note and the ledger', async () => {
  const { dir, store, cur, calls } = setup();
  const r = await cur.nextReading('contemplative');
  assert.strictEqual(r.title, 'The hub and the spokes');
  assert.deepStrictEqual(r.ttcChapters, [11]);
  assert.strictEqual(r.arcDay, 1); assert.strictEqual(r.arcLength, 3);
  assert.ok(fs.existsSync(r.file));
  const note = fs.readFileSync(r.file, 'utf8');
  assert.match(note, /^---\ndate: "2026-12-13"/);
  assert.match(note, /## Focus\n\n\*\*the empty centre\*\*/);
  assert.ok(fs.readFileSync(path.join(dir, 'vault', 'Ledger.md'), 'utf8').includes('Tao te ching chapters read so far (1 of 81): 11'));
  assert.strictEqual(store.db.queue.contemplative.length, 2);
  assert.match(calls[0].prompt, /81 must be covered by 2027-12-13/);
  assert.match(calls[1].prompt, /LeGuin TTC\.pdf, p\. 14/);
  assert.strictEqual(store.db.plans[0].items[2].tradition, 'christian_mystics');
});

test('an unopened reading waits: skipped days never advance the path', async () => {
  const { cur, calls } = setup();
  const a = await cur.nextReading('contemplative');
  const b = await cur.nextReading('contemplative');
  assert.strictEqual(a.id, b.id);
  assert.strictEqual(calls.length, 2);
});

test('opened readings move on; a proposal comes when the queue runs low, and discussion shapes the settled plan', async () => {
  const { store, cur, calls } = setup();
  const a = await cur.nextReading('contemplative'); a.opened = new Date().toISOString();
  const b = await cur.nextReading('contemplative');
  assert.notStrictEqual(a.id, b.id);
  assert.strictEqual(b.arcDay, 2);
  assert.match(calls[2].prompt, /Earlier readings in this plan[\s\S]*The hub and the spokes/);
  b.opened = new Date().toISOString();
  cur.lookAhead('contemplative');
  await new Promise(r => setTimeout(r, 20));
  const p = cur.proposed('contemplative');
  assert.ok(p && p.status === 'proposed');
  store.db.chats['plan:' + p.id] = [{ role: 'user', text: 'More Zhuangzi please' }, { role: 'assistant', text: 'Gladly.' }];
  await cur.settlePlan(p.id);
  assert.match(calls[calls.length - 1].prompt, /Otto: More Zhuangzi please/);
  assert.strictEqual(p.status, 'settled');
  assert.strictEqual(store.db.queue.contemplative.length, 4);
});

test('the Tao Te Ching pace counts what is left', () => {
  const p = S.ttcPace([{ ttcChapters: [1, 2] }, { ttcChapters: [2, 3] }], { ttcStart: '2026-01-01' }, '2026-07-02');
  assert.deepStrictEqual(p.done, [1, 2, 3]);
  assert.strictEqual(p.left.length, 78);
  assert.strictEqual(p.days, 183);
  assert.ok(p.perWeek > 2.9 && p.perWeek < 3.1);
});
