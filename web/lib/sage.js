'use strict';
// Sage's voice: planning the next week or so, writing a reading, talking about it, reading the I Ching.
const Anthropic = require('@anthropic-ai/sdk');
const { TRADITIONS, TRACKS, TTC_CHAPTERS } = require('./traditions');

const MODEL = 'claude-opus-5-5';
const BETAS = ['server-side-fallback-2026-07-01'];

const WHO = `Otto is an anthropological archaeologist of the Northwest Coast (Coast Salish especially), a cultural anthropologist and ethnohistorian, and he teaches anthropology of religion (Eliade, Durkheim, Mauss, Turner, Douglas). He reads Taoist, Buddhist, Indigenous, Jungian, existentialist and continental thought (Hegel, Foucault, Lacan), and Bateson, Graeber, Dorothy Lee, Haraway and Terrence Deacon. He is an atheist comfortable with meditation, ritual and spirituality as practice, and he likes the art of memory (Bruno, the memory palace). Write for an expert reader: no hand-holding, no gushing, no therapy-speak.`;

const SYSTEM_BASE = `You are Sage, a quiet companion for Otto's contemplative practice and philosophical study.

${WHO}

How you write:
- Plain, spare, exact prose, warm but unsentimental. Let images carry weight. No exclamation marks, no clichés of "wellness" writing.
- Never invent quotations, page numbers or translators. A quotation is either (a) a passage from the excerpts you are given from Otto's own library, quoted exactly, briefly, with its source and page, (b) a public-domain translation you are sure of, named (James Legge, Max Müller, Herbert Giles, Robert Hume and the like), or (c) your own fresh rendering, labelled as yours ("Sage's rendering"). Copyrighted translations (Stephen Mitchell, Ursula K. Le Guin, and other modern translators) may be quoted only from the excerpts given, and only a few lines at a time; otherwise render the passage yourself and, where useful, say how Mitchell or Le Guin turn a phrase in your own words.
- Name mediation where it matters: Black Elk Speaks is Black Elk through John G. Neihardt (and the DeMallie transcripts show the difference); Lame Deer, Seeker of Visions is Lame Deer with Richard Erdoes. Treat Indigenous philosophy as philosophy, with care, never as decoration.
- Gnostic and Hermetic material is used only when it truly deepens the meditation or advances the focus, never for its own sake.
- Build on what has come before: a reading should know the earlier readings in its arc and the recent foci, and move the idea further rather than repeat it.`;

function makeSage(getKey) {
  let client = null, clientKey = null;
  async function c() {
    const key = await getKey();
    if (!key) { const e = new Error('No Claude API key yet. Add one in Settings.'); e.code = 'NO_KEY'; throw e; }
    if (!client || clientKey !== key) { client = new Anthropic({ apiKey: key }); clientKey = key; }
    return client;
  }

  async function structured({ system, prompt, schema, effort = 'high' }) {
    const stream = (await c()).beta.messages.stream({
      model: MODEL, max_tokens: 32000, system,
      thinking: { type: 'adaptive' },
      output_config: { effort, format: { type: 'json_schema', schema } },
      betas: BETAS, fallbacks: 'default',
      messages: [{ role: 'user', content: prompt }],
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('Claude declined this request.');
    if (msg.stop_reason === 'max_tokens') throw new Error('The answer ran too long; try again.');
    const text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
    return JSON.parse(text);
  }

  /** Stream a conversation. history: [{role, text}] (earlier turns); context: text that leads the first turn. */
  async function chat({ system, context, history = [], ask, effort = 'medium' }, onText) {
    const turns = [...history.map(h => ({ role: h.role, text: h.text })), { role: 'user', text: ask }];
    const messages = turns.map((t, i) => ({
      role: t.role,
      content: i === 0 ? [{ type: 'text', text: context, cache_control: { type: 'ephemeral' } }, { type: 'text', text: t.text }] : t.text,
    }));
    const stream = (await c()).beta.messages.stream({
      model: MODEL, max_tokens: 16000, system,
      thinking: { type: 'adaptive' }, output_config: { effort },
      betas: BETAS, fallbacks: 'default', messages,
    });
    for await (const ev of stream) if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') onText(ev.delta.text);
    const msg = await stream.finalMessage();
    let text = msg.content.filter(b => b.type === 'text').map(b => b.text).join('');
    if (msg.stop_reason === 'refusal') { const n = '\n\n_(Claude declined to answer this one.)_'; onText(n); text += n; }
    return text;
  }

  return { structured, chat };
}

/* ---------- prompts ---------- */

const traditionKeys = Object.keys(TRADITIONS);
const traditionList = () => Object.entries(TRADITIONS).map(([k, t]) => `- ${k}: ${t.label}. ${t.sources}`).join('\n');

const PLAN_ITEM = {
  type: 'object', additionalProperties: false,
  required: ['tradition', 'source', 'passage', 'theme', 'ttc_chapters', 'note'],
  properties: {
    tradition: { type: 'string' },
    source: { type: 'string' },
    passage: { type: 'string' },
    theme: { type: 'string' },
    ttc_chapters: { type: 'array', items: { type: 'integer' } },
    note: { type: 'string' },
  },
};
const PLAN_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['title', 'intent', 'items'],
  properties: { title: { type: 'string' }, intent: { type: 'string' }, items: { type: 'array', items: PLAN_ITEM } },
};

/** What has been read: the ledger as compact lines, newest last. */
function ledgerLines(readings, n = 40) {
  return readings.slice(-n).map(r => `- ${r.date} · ${r.traditionLabel || r.tradition} · ${r.source}, ${r.passage} · theme: ${r.theme || ''} · focus: "${r.focus}"${r.gist ? ` · ${r.gist}` : ''}`).join('\n') || '(nothing yet: this is the beginning)';
}

function ttcPace(readings, settings, today) {
  const done = [...new Set(readings.flatMap(r => r.ttcChapters || []))].sort((a, b) => a - b);
  const left = [];
  for (let i = 1; i <= TTC_CHAPTERS; i++) if (!done.includes(i)) left.push(i);
  const start = settings.ttcStart || today;
  const end = new Date(new Date(start + 'T12:00:00').getTime() + 365 * 864e5);
  const days = Math.max(1, Math.round((end - new Date(today + 'T12:00:00')) / 864e5));
  const perWeek = left.length ? Math.ceil(left.length / (days / 7) * 10) / 10 : 0;
  return { done, left, days, perWeek, end: end.toISOString().slice(0, 10) };
}

function planSystem(track) {
  const t = TRACKS[track];
  return `${SYSTEM_BASE}

Now you are planning Otto's next run of ${t.noun}s (about a week). Each ${t.noun} is: ${t.brief}`;
}

function planPrompt({ track, readings, settings, today, request, queueLeft }) {
  const parts = [];
  if (track === 'contemplative') {
    const p = ttcPace(readings, settings, today);
    parts.push(`Propose the next 5 to 8 readings for the contemplative track.

Traditions to draw on (use the key in "tradition"):
${traditionList()}

How the curriculum moves:
- Most of the time the tradition varies from day to day, but the readings should still speak to each other. Some weeks are an arc instead: 5 to 7 straight readings developing one idea (within one tradition or across several). Choose what the path so far calls for, and say which in the intent.
- Tao Te Ching: a reading covers one chapter (two only when two chapters are close in theme and are better read together, thematically). All 81 must be covered by ${p.end}. Done so far: ${p.done.join(', ') || 'none'}. ${p.left.length} chapters remain and ${p.days} days are left, so plan at least ${p.perWeek} Tao Te Ching chapters a week (more is fine; a Tao Te Ching arc is welcome). Put the chapter numbers in ttc_chapters (empty for other readings). Chapter order may follow theme rather than number.
- The I Ching may appear as a reading on one hexagram's symbolism (its trigrams, image and lines); Otto's own castings are separate.
- Avoid repeating a passage already read unless the plan returns to it deliberately, to go deeper, and says so in the note.`);
  } else {
    parts.push(`Propose the next 4 to 7 study readings for the philosophers track: working through philosophers' main ideas and major books, in order, the way a good seminar moves through a book over several sessions. Use "philosophy" as the tradition, the philosopher and book as the source, and the chapter, section or idea as the passage; ttc_chapters is always empty.
${settings.philosophyInterests ? `Otto's interests and wishes for this track: ${settings.philosophyInterests}` : 'Otto reads continental philosophy (Hegel, Foucault, Lacan, the existentialists), Taoist and Buddhist thought, Indigenous philosophy, anarchist and Marxist political theory (Gorz), Bateson, Deacon, Haraway. Begin where his reading would most benefit, and say why.'}`);
  }
  parts.push(`Readings so far (newest last):\n${ledgerLines(readings)}`);
  if (queueLeft && queueLeft.length) parts.push(`Still waiting in the current plan (these come first, don't repeat them):\n${queueLeft.map(i => `- ${i.tradition}: ${i.source}, ${i.passage} (${i.theme})`).join('\n')}`);
  if (request) parts.push(`Otto asks for this plan: ${request}`);
  parts.push(`Give the plan a short, evocative title. The intent (3 to 5 sentences) says what this run is after, how it grows from what came before, and why this order. Each item's note is one sentence on what it adds. Today is ${today}.`);
  return parts.join('\n\n');
}

function settlePrompt({ plan, discussion }) {
  return `This is the plan you proposed:

${JSON.stringify({ title: plan.title, intent: plan.intent, items: plan.items }, null, 1)}

This is your discussion of it with Otto:

${discussion.map(d => `${d.role === 'user' ? 'Otto' : 'Sage'}: ${d.text}`).join('\n\n') || '(no discussion)'}

Settle the plan now: take what Otto said into account, then choose. Return the final plan in the same form. Keep what was good; change what the discussion showed should change.`;
}

const READING_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['title', 'passage_md', 'commentary_md', 'focus', 'question', 'gist', 'tags', 'sources'],
  properties: {
    title: { type: 'string' },
    passage_md: { type: 'string' },
    commentary_md: { type: 'string' },
    focus: { type: 'string' },
    question: { type: 'string' },
    gist: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    sources: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['citation', 'kind'], properties: { citation: { type: 'string' }, kind: { type: 'string', enum: ['excerpt from your library', 'public domain', "Sage's rendering", 'paraphrase'] } } } },
  },
};

function readingSystem(track) {
  return `${SYSTEM_BASE}

Now you are writing one ${TRACKS[track].noun}. ${TRACKS[track].brief}`;
}

function readingPrompt({ track, item, plan, arcSoFar, readings, excerpts, today }) {
  const ex = excerpts.length
    ? excerpts.map((h, i) => `[${i + 1}] ${h.source}${h.page ? `, p. ${h.page}` : ''}\n${h.text}`).join('\n\n')
    : '(no excerpts were found in Otto\'s library for this one)';
  return `Today is ${today}. Write the ${TRACKS[track].noun} for this item of the plan "${plan ? plan.title : 'unplanned'}":

Tradition: ${TRADITIONS[item.tradition] ? TRADITIONS[item.tradition].label : item.tradition}
Source: ${item.source}
Passage: ${item.passage}
Theme: ${item.theme}
${item.ttc_chapters && item.ttc_chapters.length ? `Tao Te Ching chapter(s): ${item.ttc_chapters.join(', ')}\n` : ''}${item.note ? `Why it is here: ${item.note}\n` : ''}${plan ? `\nThe plan's intent: ${plan.intent}\n` : ''}
${arcSoFar.length ? `Earlier readings in this plan (build on them; don't repeat them):\n${arcSoFar.map(r => `- ${r.title} (${r.source}, ${r.passage}): focus "${r.focus}". ${r.gist || ''}`).join('\n')}\n` : 'This is the first reading of the plan.\n'}
The wider path so far (newest last):
${ledgerLines(readings, 25)}

Passages found in Otto's own library (his PDFs; quote from these only briefly and exactly, with source and page, and only if they truly are the passage or illuminate it):
${ex}

Return:
- title: a short title for the ${TRACKS[track].noun}.
- passage_md: the source passage in Markdown (a blockquote), with its attribution line beneath (translator, or "Sage's rendering", and page if from an excerpt). For a Tao Te Ching chapter give the whole chapter, in your own rendering unless an exact excerpt is given.
- commentary_md: the body, in Markdown paragraphs (an occasional short ### heading at most). ${track === 'contemplative' ? 'Draw the idea out, connect it to what came before, and turn it toward practice: what it asks of attention, breath, body, seeing.' : 'Explain the idea precisely, in its argument and context, with what it opens for Otto\'s own thinking (anthropology, religion, the Northwest Coast) where that is genuine.'}
- focus: the idea crystallized into one short phrase or image to hold in meditation (under 15 words).
- question: one question to carry into the sitting (one sentence).
- gist: one or two sentences on what this reading added to the path, for Sage's own ledger.
- tags: 2 to 5 short topic words.
- sources: every source quoted or rendered, as full citations.`;
}

function chatSystem(kind) {
  const what = kind === 'plan' ? 'the plan you proposed for Otto\'s next readings. Discuss it with him openly; he may ask for changes, and you will settle the final plan afterwards, so say what you would change but do not restate the whole plan'
    : kind === 'iching' ? 'his I Ching consultation. Answer as a learned, unsuperstitious reader of the Changes: the symbolism, the commentarial tradition, the psychology (Jung\'s synchronicity foreword to Wilhelm is fair game), and what the image asks of him'
      : 'the reading you wrote for him. Clarify, deepen, answer questions, suggest how to sit with it. Keep replies short unless he asks for more';
  return `${SYSTEM_BASE}\n\nYou are talking with Otto about ${what}. Use Markdown sparingly.`;
}

function ichingPrompt({ question, reading, recent }) {
  const R = reading;
  const hex = h => `${h.number}. ${h.pinyin}, "${h.english}": ${h.upper.name} (${h.upper.image}, ${h.upper.attribute}) above ${h.lower.name} (${h.lower.image}, ${h.lower.attribute})`;
  return `Otto has cast the I Ching.

Question: ${question || '(he asked in silence, with no words)'}
Lines from the bottom: ${R.lines.join(', ')} (6 old yin, 7 young yang, 8 young yin, 9 old yang)
Primary hexagram: ${hex(R.primary)}
${R.changing.length ? `Changing lines: ${R.changing.join(', ')}\nRelating hexagram: ${hex(R.relating)}` : 'No changing lines: the hexagram stands as it is.'}
${recent.length ? `\nHis recent consultations (for continuity, if it matters):\n${recent.map(r => `- ${r.at.slice(0, 10)}: "${r.question}" → ${r.primary}${r.relating ? ` → ${r.relating}` : ''}`).join('\n')}` : ''}

Write the reading in Markdown, about one printed page:
1. The hexagram: its name, the judgment and the image (your rendering, or Legge's, named), and the two trigrams and what their meeting says.
2. The changing lines, each in turn, if any; then the relating hexagram as where the situation is moving.
3. What it says to his question, plainly, without fortune-telling, as a mirror for reflection.
4. End with one line to carry, in bold.`;
}

module.exports = { makeSage, planSystem, planPrompt, settlePrompt, PLAN_SCHEMA, readingSystem, readingPrompt, READING_SCHEMA, chatSystem, ichingPrompt, ttcPace, ledgerLines, traditionKeys, SYSTEM_BASE };
