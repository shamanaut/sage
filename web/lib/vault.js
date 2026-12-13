'use strict';
// Writing Sage's readings, plans, I Ching consultations and practice log as Markdown for Obsidian.
// Sage only creates its own notes and appends to them; it never rewrites a note you may have edited,
// except the Ledger, which it regenerates (say so at the top of the file).
const fs = require('fs');
const path = require('path');

const q = s => JSON.stringify(String(s ?? ''));   // a JSON string is a valid YAML scalar
const safeName = s => String(s || 'Untitled').replace(/[\\/:*?"<>|#^[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);

function frontmatter(obj) {
  const lines = ['---'];
  for (const [k, v] of Object.entries(obj)) {
    if (v == null || v === '') continue;
    if (Array.isArray(v)) lines.push(`${k}: [${v.map(x => typeof x === 'number' ? x : q(x)).join(', ')}]`);
    else lines.push(`${k}: ${typeof v === 'number' || typeof v === 'boolean' ? v : q(v)}`);
  }
  lines.push('---', '');
  return lines.join('\n');
}

/** A path inside root that doesn't exist yet: "name.md", then "name 2.md"… */
function freshPath(dir, base) {
  fs.mkdirSync(dir, { recursive: true });
  let p = path.join(dir, base + '.md'), i = 2;
  while (fs.existsSync(p)) p = path.join(dir, `${base} ${i++}.md`);
  return p;
}

const tagOf = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function readingMarkdown(r) {
  const fm = frontmatter({
    date: r.date, track: r.track, tradition: r.traditionLabel || r.tradition, source: r.source, passage: r.passage,
    arc: r.arc || null, arc_day: r.arcDay ? `${r.arcDay} of ${r.arcLength}` : null,
    tao_te_ching: r.ttcChapters && r.ttcChapters.length ? r.ttcChapters : null,
    focus: r.focus, tags: ['sage', `sage/${r.track}`, ...(r.tags || []).map(t => `sage/${tagOf(t)}`)],
  });
  const sources = (r.sources || []).map(s => `- ${s.citation}${s.kind ? ` (${s.kind})` : ''}`).join('\n');
  return `${fm}# ${r.title}

${r.passageMd.trim()}

${r.commentaryMd.trim()}

## Focus

**${r.focus}**

## For the sitting

${r.question}
${sources ? `\n## Sources\n\n${sources}\n` : ''}
## Conversation
`;
}

function writeReading(root, folder, r) {
  const dir = path.join(root, folder, r.date.slice(0, 4));
  const p = freshPath(dir, safeName(`${r.date} ${r.title}`));
  fs.writeFileSync(p, readingMarkdown(r));
  return p;
}

/** Add one turn of a conversation to the end of a note. */
function appendTurn(file, who, text) {
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const block = who === 'user' ? `\n> [!question] Otto\n${String(text).trim().split('\n').map(l => '> ' + l).join('\n')}\n` : `\n${String(text).trim()}\n`;
  fs.appendFileSync(file, block);
}

function planMarkdown(p) {
  const items = p.items.map((it, i) => `${i + 1}. **${it.tradition_label || it.tradition}: ${it.source}, ${it.passage}**. ${it.theme}${it.note ? `. _${it.note}_` : ''}`).join('\n');
  return `${frontmatter({ created: p.created.slice(0, 10), track: p.track, status: p.status, tags: ['sage', 'sage/plan'] })}# ${p.title}

${p.intent}

## The readings

${items}

## Discussion
`;
}

function writePlan(root, p) {
  const p0 = freshPath(path.join(root, 'Plans'), safeName(`${p.created.slice(0, 10)} ${p.title}`));
  fs.writeFileSync(p0, planMarkdown(p));
  return p0;
}

function appendSettledPlan(file, p) {
  if (!file) return;
  const items = p.items.map((it, i) => `${i + 1}. **${it.tradition_label || it.tradition}: ${it.source}, ${it.passage}**. ${it.theme}`).join('\n');
  fs.appendFileSync(file, `\n## Settled: ${p.title}\n\n${p.intent}\n\n${items}\n`);
}

function lineGlyph(v) { return v === 9 ? '━━━━━ ○' : v === 6 ? '━━ ━━ ×' : v === 7 ? '━━━━━' : '━━ ━━'; }

function ichingMarkdown(c) {
  const R = c.reading;
  const hex = h => `${h.char} ${h.number}. ${h.pinyin}, ${h.english} (${h.upper.image} over ${h.lower.image})`;
  const figure = [...c.lines].reverse().map(lineGlyph).join('\n');
  return `${frontmatter({ date: c.at.slice(0, 10), question: c.question, method: c.method, hexagram: R.primary.number, changing: R.changing.length ? R.changing : null, relating: R.relating ? R.relating.number : null, tags: ['sage', 'sage/i-ching'] })}# ${hex(R.primary)}

**Question:** ${c.question || '(silent)'}

\`\`\`
${figure}
\`\`\`
${R.changing.length ? `\nChanging lines: ${R.changing.join(', ')}. Relating hexagram: ${hex(R.relating)}\n` : '\nNo changing lines.\n'}
## Reading
`;
}

function writeIChing(root, c) {
  const p = freshPath(path.join(root, 'I Ching', c.at.slice(0, 4)), safeName(`${c.at.slice(0, 10)} ${c.reading.primary.number} ${c.reading.primary.english}`));
  fs.writeFileSync(p, ichingMarkdown(c));
  return p;
}

function appendPractice(root, line) {
  const p = path.join(root, 'Practice Log.md');
  fs.mkdirSync(root, { recursive: true });
  if (!fs.existsSync(p)) fs.writeFileSync(p, `${frontmatter({ tags: ['sage', 'sage/log'] })}# Practice log\n\nEach line is one sitting or one consultation of Sage, newest last.\n\n`);
  fs.appendFileSync(p, `- ${line}\n`);
}

function writeLedger(root, readings) {
  const rows = [...readings].sort((a, b) => a.at.localeCompare(b.at)).map(r =>
    `| ${r.date} | ${r.track === 'philosophy' ? 'Study' : 'Reading'} | [[${path.basename(r.file || '', '.md')}\\|${String(r.title).replace(/\|/g, '/')}]] | ${String(r.traditionLabel || r.tradition)} | ${String(r.passage || '').replace(/\|/g, '/')} | ${String(r.focus || '').replace(/\|/g, '/')} |`);
  const ttc = [...new Set(readings.flatMap(r => r.ttcChapters || []))].sort((a, b) => a - b);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'Ledger.md'), `${frontmatter({ tags: ['sage'] })}# Ledger

_Sage rewrites this note after each reading; edits here are not kept._

Tao te ching chapters read so far (${ttc.length} of 81): ${ttc.join(', ') || 'none yet'}

| Date | Kind | Reading | Tradition | Passage | Focus |
|---|---|---|---|---|---|
${rows.join('\n')}
`);
}

module.exports = { writeReading, appendTurn, writePlan, appendSettledPlan, writeIChing, appendPractice, writeLedger, readingMarkdown, safeName, frontmatter };
