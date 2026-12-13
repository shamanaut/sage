'use strict';
const test = require('node:test');
const assert = require('node:assert');
const I = require('../lib/iching');

test('the King Wen table holds each of the 64 hexagrams once', () => {
  const all = Object.values(I.KING_WEN).flat();
  assert.strictEqual(all.length, 64);
  assert.deepStrictEqual([...new Set(all)].sort((a, b) => a - b), Array.from({ length: 64 }, (_, i) => i + 1));
});

test('well-known hexagrams come out right', () => {
  const h = bits => I.hexagramFromBits(bits).number;
  assert.strictEqual(h('111111'), 1);
  assert.strictEqual(h('000000'), 2);
  assert.strictEqual(h('111000'), 11);   // Heaven below, Earth above: Peace
  assert.strictEqual(h('000111'), 12);   // Standstill
  assert.strictEqual(h('101010'), 63);   // Fire below, Water above: After Completion
  assert.strictEqual(h('010101'), 64);
  assert.strictEqual(h('100000'), 24);   // Return: one yang line at the bottom
  assert.strictEqual(h('000001'), 23);   // Splitting Apart
  assert.strictEqual(h('100010'), 3);    // Thunder below, Water above
  assert.strictEqual(I.hexagramFromBits('100000').char, '䷗');
});

test('changing lines give the relating hexagram', () => {
  const r = I.read([9, 8, 8, 8, 8, 8]);   // Return, with the first line changing → Kun
  assert.strictEqual(r.primary.number, 24);
  assert.deepStrictEqual(r.changing, [1]);
  assert.strictEqual(r.relating.number, 2);
  const s = I.read([7, 7, 7, 7, 7, 7]);
  assert.strictEqual(s.relating, null);
  assert.strictEqual(I.read([6, 6, 6, 6, 6, 6]).relating.number, 1);
});

test('casting gives six valid lines with sensible odds', () => {
  const counts = { 6: 0, 7: 0, 8: 0, 9: 0 };
  for (let i = 0; i < 4000; i++) for (const v of I.cast('yarrow')) counts[v]++;
  const n = 24000;
  assert.ok(Math.abs(counts[6] / n - 1 / 16) < 0.015);
  assert.ok(Math.abs(counts[8] / n - 7 / 16) < 0.02);
  for (const v of I.cast('coins')) assert.ok([6, 7, 8, 9].includes(v));
  assert.deepStrictEqual(I.fromHeads([0, 1, 2, 3, 0, 3]), [6, 7, 8, 9, 6, 9]);
  assert.throws(() => I.fromHeads([1, 2]));
});
