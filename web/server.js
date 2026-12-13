'use strict';
// Sage: a small local server and a quiet web page. Listens only on this Mac (127.0.0.1);
// the iPhone and iPad reach it through Tailscale serve (HTTPS), as with Otto's other apps.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const { openStore } = require('./lib/store');
const { makeSage, chatSystem, ichingPrompt } = require('./lib/sage');
const { makeCurriculum } = require('./lib/curriculum');
const excerpts = require('./lib/excerpts');
const I = require('./lib/iching');
const V = require('./lib/vault');
const N = require('./lib/nudge');
const { TRACKS, TRADITIONS } = require('./lib/traditions');

const PORT = Number(process.env.SAGE_PORT) || 4753;
const HOST = process.env.SAGE_HOST || '127.0.0.1';
const DATA = process.env.SAGE_DATA || path.join(os.homedir(), 'Library', 'Application Support', 'Sage');
const PUBLIC = path.join(__dirname, 'public');
const KEYCHAIN_SERVICE = 'Sage Claude API key';
const log = m => console.log(`${new Date().toISOString()} ${m}`);

const store = openStore(DATA);
const db = store.db;
const HOME = os.homedir();
db.settings = {
  vaultPath: path.join(HOME, 'Library', 'Mobile Documents', 'iCloud~md~obsidian', 'Documents', 'Sage'),
  philosophyVaultPath: path.join(HOME, 'Library', 'Mobile Documents', 'iCloud~md~obsidian', 'Documents', 'MEMENTO'),
  philosophyFolder: 'Sage Studies',
  philosophyInterests: '',
  nudges: true,
  nudgeTime: '07:00',
  showSitNotes: false,
  sitMinutes: 20,
  publicUrl: 'https://hals-mac-mini.tail100c35.ts.net:8447',
  webhookUrl: '',
  preferredTexts: {},
  chroma: { ...excerpts.DEFAULTS, enabled: true },
  ttcStart: null,
  ...db.settings,
};
store.save();

/* ---------- the API key: macOS Keychain, or ANTHROPIC_API_KEY off the Mac ---------- */
function keyGet() {
  if (process.platform !== 'darwin') return Promise.resolve(process.env.ANTHROPIC_API_KEY || null);
  return new Promise(res => execFile('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w'], (e, out) => res(e ? (process.env.ANTHROPIC_API_KEY || null) : out.trim())));
}
function keySet(key) {
  if (process.platform !== 'darwin') { process.env.ANTHROPIC_API_KEY = key; return Promise.resolve(); }
  return new Promise((res, rej) => execFile('security', ['add-generic-password', '-U', '-s', KEYCHAIN_SERVICE, '-a', 'sage', '-w', key], e => e ? rej(e) : res()));
}

const expand = p => String(p || '').replace(/^~(?=\/|$)/, HOME);
function root(track) {
  const s = db.settings;
  if (track === 'philosophy' && s.philosophyVaultPath) return path.join(expand(s.philosophyVaultPath), s.philosophyFolder || 'Sage Studies');
  if (track === 'philosophy') return path.join(expand(s.vaultPath), 'Philosophers');
  return expand(s.vaultPath);
}

const sage = makeSage(keyGet);
const curriculum = makeCurriculum({
  store, sage, root, log, today: () => N.localDate(),
  excerpts: (query, opts) => excerpts.find(db.settings.chroma, query, opts),
});
if (!db.settings.ttcStart) { db.settings.ttcStart = N.localDate(); store.save(); }
const nudges = process.env.SAGE_NO_NUDGES ? null : N.startNudges({ store, curriculum, log });

/* ---------- practice log ---------- */
function addLog(entry, line) {
  const e = { id: store.id(), at: new Date().toISOString(), ...entry };
  db.log.push(e); store.save();
  const t = new Date(e.at), hm = N.localHM(t);
  try { V.appendPractice(root('contemplative'), `${N.localDate(t)} ${hm} · ${line}`); } catch (err) { log('vault: ' + err.message); }
  return e;
}

function stats() {
  const today = N.localDate(), days = {};
  for (const l of db.log) {
    const d = N.localDate(new Date(l.at));
    const x = days[d] || (days[d] = { sat: 0, minutes: 0, consulted: 0, readings: [], castings: [] });
    if (l.type === 'sit') { x.sat++; x.minutes += l.minutes || 0; } else x.consulted++;
  }
  // what was read or cast each day, so the calendar can open it
  const day = d => days[d] || (days[d] = { sat: 0, minutes: 0, consulted: 0, readings: [], castings: [] });
  for (const r of db.readings) day(r.date).readings.push({ id: r.id, title: r.title, track: r.track, tradition: r.traditionLabel });
  for (const c of db.iching) day(N.localDate(new Date(c.at))).castings.push({ id: c.id, number: c.reading.primary.number, name: c.reading.primary.english, char: c.reading.primary.char, question: c.question });
  let streak = 0;
  for (let i = 0; ; i++) {
    const d = N.localDate(new Date(Date.now() - i * 864e5));
    if (days[d] && days[d].sat) streak++;
    else if (i === 0) continue;   // today not yet sat doesn't break the streak
    else break;
  }
  const month = today.slice(0, 7), inMonth = Object.entries(days).filter(([d]) => d.startsWith(month)).map(([, v]) => v);
  return {
    days, streak,
    month: { sittings: inMonth.reduce((a, v) => a + v.sat, 0), minutes: inMonth.reduce((a, v) => a + v.minutes, 0), consulted: inMonth.reduce((a, v) => a + v.consulted, 0) },
    total: { sittings: db.log.filter(l => l.type === 'sit').length, readings: db.readings.filter(r => r.opened).length, castings: db.iching.length },
  };
}

/* ---------- helpers ---------- */
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); };
function readBody(req) {
  return new Promise((ok, bad) => {
    let s = '';
    req.on('data', d => { s += d; if (s.length > 2e6) { bad(new Error('too large')); req.destroy(); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
  });
}
const claudeError = e => e.code === 'NO_KEY' ? e.message : e.status === 401 ? 'The Claude API key was refused. Check it in Settings.' : e.status === 429 ? 'Claude is busy (rate limit). Try again in a minute.' : (e.message || String(e)).slice(0, 300);
const publicReading = r => r && ({ ...r, excerptsUsed: undefined });
const trackOf = t => (TRACKS[t] ? t : 'contemplative');

function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}

/** Stream a reply over Server-Sent Events, then save both turns. */
async function streamChat(res, { key, system, context, ask, file }) {
  const history = db.chats[key] || [];
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  try {
    const text = await sage.chat({ system, context, history, ask }, d => ev('delta', d));
    const now = Date.now();
    (db.chats[key] = db.chats[key] || []).push({ role: 'user', text: ask, at: new Date(now).toISOString() }, { role: 'assistant', text, at: new Date(now + 1).toISOString() });
    store.save();
    try { V.appendTurn(file, 'user', ask); V.appendTurn(file, 'assistant', text); } catch (e) { log('vault: ' + e.message); }
    ev('done', { text });
  } catch (e) { ev('error', { message: claudeError(e) }); }
  res.end();
}

function readingContext(r) {
  return `The reading (${r.date}, ${r.traditionLabel}: ${r.source}, ${r.passage}${r.arc ? `; plan "${r.arc}", ${r.arcDay} of ${r.arcLength}` : ''}):

# ${r.title}

${r.passageMd}

${r.commentaryMd}

Focus: ${r.focus}
For the sitting: ${r.question}`;
}
function planContext(p) {
  return `The plan you proposed (${p.track}):\n\n# ${p.title}\n\n${p.intent}\n\n${p.items.map((it, i) => `${i + 1}. ${it.tradition_label}: ${it.source}, ${it.passage}. ${it.theme}. ${it.note}`).join('\n')}`;
}
function ichingContext(c) {
  const R = c.reading, h = x => `${x.number} ${x.pinyin} (${x.english})`;
  return `Otto's consultation (${c.at.slice(0, 10)}). Question: ${c.question || '(silent)'}. Lines from the bottom: ${c.lines.join(', ')}. Primary: ${h(R.primary)}${R.changing.length ? `; changing lines ${R.changing.join(', ')}; relating: ${h(R.relating)}` : ''}.\n\nYour reading:\n\n${c.text || '(not yet written)'}`;
}

/* ---------- API ---------- */
async function api(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean).slice(1), m = req.method;
  if (m !== 'GET' && !sameOrigin(req)) return send(res, 403, { error: 'Changes come only from Sage\'s own page.' });
  const body = m === 'POST' || m === 'PUT' ? await readBody(req) : {};

  if (parts[0] === 'state' && m === 'GET') {
    const track = trackOf(url.searchParams.get('track'));
    const next = curriculum.unopened(track), latest = curriculum.readingsOf(track).pop() || null;
    return send(res, 200, {
      settings: db.settings, hasKey: !!(await keyGet()), vapidPublicKey: N.vapid(store).publicKey, subs: db.push.subs.length,
      tracks: Object.fromEntries(Object.entries(TRACKS).map(([k, t]) => [k, { label: t.label }])), traditions: TRADITIONS,
      track, waiting: next ? { id: next.id, title: next.title, date: next.date } : null, latest: latest && { id: latest.id, title: latest.title, date: latest.date, opened: latest.opened },
      queue: db.queue[track].length, proposed: curriculum.proposed(track), current: curriculum.current(track),
      stats: stats(), today: N.localDate(),
    });
  }
  if (parts[0] === 'settings' && m === 'POST') {
    const allowed = ['vaultPath', 'philosophyVaultPath', 'philosophyFolder', 'philosophyInterests', 'nudges', 'nudgeTime', 'showSitNotes', 'sitMinutes', 'publicUrl', 'webhookUrl', 'preferredTexts', 'chroma', 'ttcStart'];
    for (const k of allowed) if (k in body) db.settings[k] = k === 'chroma' ? { ...db.settings.chroma, ...body.chroma } : body[k];
    store.save();
    return send(res, 200, { settings: db.settings });
  }
  if (parts[0] === 'key' && m === 'POST') {
    if (!body.key || !/^sk-ant-/.test(String(body.key).trim())) return send(res, 400, { error: 'That doesn\'t look like a Claude API key (sk-ant-…).' });
    await keySet(String(body.key).trim());
    return send(res, 200, { ok: true });
  }

  /* readings */
  if (parts[0] === 'reading' && parts[1] === 'next' && m === 'POST') {
    const track = trackOf(body.track);
    try { return send(res, 200, publicReading(await curriculum.nextReading(track))); } catch (e) { log('reading: ' + (e.stack || e.message)); return send(res, 500, { error: claudeError(e) }); }
  }
  if (parts[0] === 'readings' && m === 'GET') {
    const track = trackOf(url.searchParams.get('track'));
    return send(res, 200, curriculum.readingsOf(track).map(r => ({ id: r.id, date: r.date, title: r.title, traditionLabel: r.traditionLabel, source: r.source, passage: r.passage, focus: r.focus, opened: r.opened, arc: r.arc })).reverse());
  }
  if (parts[0] === 'reading' && parts[1] && m === 'GET') {
    const r = db.readings.find(x => x.id === parts[1]);
    if (!r) return send(res, 404, { error: 'No such reading' });
    return send(res, 200, { ...publicReading(r), chat: db.chats['reading:' + r.id] || [] });
  }
  if (parts[0] === 'reading' && parts[1] && parts[2] === 'open' && m === 'POST') {
    const r = db.readings.find(x => x.id === parts[1]);
    if (!r) return send(res, 404, { error: 'No such reading' });
    if (!r.opened) {
      r.opened = new Date().toISOString(); store.save();
      addLog({ type: 'reading', ref: r.id, track: r.track }, `read “${r.title}”${r.file ? ` ([[${path.basename(r.file, '.md')}]])` : ''}`);
      curriculum.lookAhead(r.track);
    }
    return send(res, 200, { ok: true, opened: r.opened });
  }

  /* plans */
  if (parts[0] === 'plans' && m === 'GET') {
    const track = trackOf(url.searchParams.get('track'));
    return send(res, 200, { plans: db.plans.filter(p => p.track === track).slice().reverse(), queue: db.queue[track] });
  }
  if (parts[0] === 'plan' && parts[1] === 'propose' && m === 'POST') {
    try { return send(res, 200, await curriculum.proposePlan(trackOf(body.track), body.request ? String(body.request).slice(0, 2000) : null)); } catch (e) { log('plan: ' + (e.stack || e.message)); return send(res, 500, { error: claudeError(e) }); }
  }
  if (parts[0] === 'plan' && parts[1] && parts[2] === 'settle' && m === 'POST') {
    try { return send(res, 200, await curriculum.settlePlan(parts[1])); } catch (e) { return send(res, 500, { error: claudeError(e) }); }
  }
  if (parts[0] === 'plan' && parts[1] && m === 'GET') {
    const p = db.plans.find(x => x.id === parts[1]);
    return p ? send(res, 200, { ...p, chat: db.chats['plan:' + p.id] || [] }) : send(res, 404, { error: 'No such plan' });
  }

  /* conversations: reading, plan or I Ching */
  if (parts[0] === 'chat' && parts[1] && parts[2] && m === 'POST') {
    const ask = String(body.text || '').trim();
    if (!ask) return send(res, 400, { error: 'Nothing to say?' });
    const [kind, id] = [parts[1], parts[2]];
    if (kind === 'reading') {
      const r = db.readings.find(x => x.id === id); if (!r) return send(res, 404, { error: 'No such reading' });
      return streamChat(res, { key: 'reading:' + id, system: chatSystem('reading'), context: readingContext(r), ask, file: r.file });
    }
    if (kind === 'plan') {
      const p = db.plans.find(x => x.id === id); if (!p) return send(res, 404, { error: 'No such plan' });
      return streamChat(res, { key: 'plan:' + id, system: chatSystem('plan'), context: planContext(p), ask, file: p.file });
    }
    if (kind === 'iching') {
      const c = db.iching.find(x => x.id === id); if (!c) return send(res, 404, { error: 'No such consultation' });
      return streamChat(res, { key: 'iching:' + id, system: chatSystem('iching'), context: ichingContext(c), ask, file: c.file });
    }
    return send(res, 404, { error: 'Unknown conversation' });
  }

  /* I Ching */
  if (parts[0] === 'iching' && parts[1] === 'cast' && m === 'POST') {
    let lines;
    try { lines = body.method === 'manual' ? I.fromHeads(body.heads) : I.cast(body.method === 'yarrow' ? 'yarrow' : 'coins'); } catch (e) { return send(res, 400, { error: e.message }); }
    const c = { id: store.id(), at: new Date().toISOString(), question: String(body.question || '').trim().slice(0, 1000), method: body.method || 'coins', lines, reading: I.read(lines), text: null, file: null };
    try { c.file = V.writeIChing(root('contemplative'), c); } catch (e) { log('vault: ' + e.message); }
    db.iching.push(c); store.save();
    addLog({ type: 'iching', ref: c.id }, `cast the I Ching: ${c.reading.primary.number} ${c.reading.primary.english}${c.reading.relating ? ` → ${c.reading.relating.number} ${c.reading.relating.english}` : ''}${c.file ? ` ([[${path.basename(c.file, '.md')}]])` : ''}`);
    return send(res, 200, c);
  }
  if (parts[0] === 'iching' && parts[1] && parts[2] === 'interpret' && m === 'POST') {
    const c = db.iching.find(x => x.id === parts[1]); if (!c) return send(res, 404, { error: 'No such consultation' });
    const recent = db.iching.filter(x => x.id !== c.id).slice(-5).map(x => ({ at: x.at, question: x.question, primary: `${x.reading.primary.number} ${x.reading.primary.english}`, relating: x.reading.relating && `${x.reading.relating.number} ${x.reading.relating.english}` }));
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    const ev = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    try {
      const text = await sage.chat({ system: chatSystem('iching'), context: 'Read this casting for Otto.', ask: ichingPrompt({ question: c.question, reading: c.reading, recent }), effort: 'high' }, d => ev('delta', d));
      c.text = text; store.save();
      try { if (c.file) fs.appendFileSync(c.file, `\n${text.trim()}\n\n## Conversation\n`); } catch (e) { log('vault: ' + e.message); }
      ev('done', { text });
    } catch (e) { ev('error', { message: claudeError(e) }); }
    return res.end();
  }
  if (parts[0] === 'iching' && m === 'GET' && !parts[1]) return send(res, 200, db.iching.slice().reverse().map(c => ({ id: c.id, at: c.at, question: c.question, primary: c.reading.primary, relating: c.reading.relating })));
  if (parts[0] === 'iching' && parts[1] && m === 'GET') {
    const c = db.iching.find(x => x.id === parts[1]);
    return c ? send(res, 200, { ...c, chat: db.chats['iching:' + c.id] || [] }) : send(res, 404, { error: 'No such consultation' });
  }

  /* practice */
  if (parts[0] === 'sit' && m === 'POST') {
    const minutes = Math.max(1, Math.min(600, Math.round(Number(body.minutes) || 0)));
    const notes = String(body.notes || '').trim().slice(0, 4000);
    const r = body.readingId ? db.readings.find(x => x.id === body.readingId) : null;
    const e = addLog({ type: 'sit', minutes, notes: notes || undefined, ref: r ? r.id : undefined }, `sat ${minutes} min${r ? ` with “${r.focus}”` : ''}${notes ? `: ${notes.replace(/\n+/g, ' ')}` : ''}`);
    return send(res, 200, { entry: e, stats: stats() });
  }
  if (parts[0] === 'log' && m === 'GET') return send(res, 200, { stats: stats(), recent: db.log.slice(-60).reverse() });

  /* notifications */
  if (parts[0] === 'push' && parts[1] === 'subscribe' && m === 'POST') {
    const sub = body.subscription;
    if (!sub || !sub.endpoint || !/^https:\/\//.test(sub.endpoint)) return send(res, 400, { error: 'No subscription' });
    db.push.subs = db.push.subs.filter(s => s.endpoint !== sub.endpoint).concat([{ ...sub, device: String(body.device || '').slice(0, 80), added: new Date().toISOString() }]);
    store.save();
    return send(res, 200, { ok: true, subs: db.push.subs.length });
  }
  if (parts[0] === 'push' && parts[1] === 'test' && m === 'POST') {
    return send(res, 200, { results: await N.send(store, { title: 'Sage', body: 'Notifications reach this device.', url: '/', tag: 'sage-test' }, log) });
  }
  if (parts[0] === 'nudge' && m === 'POST') {
    if (!nudges) return send(res, 400, { error: 'Nudges are off in this run.' });
    try { return send(res, 200, { results: await nudges.tick(true) }); } catch (e) { return send(res, 500, { error: claudeError(e) }); }
  }
  return send(res, 404, { error: 'Not found' });
}

/* ---------- static files ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg' };
function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const f = path.resolve(PUBLIC, rel);
  if (!f.startsWith(PUBLIC + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(res, 404, { error: 'Not found' });
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });
    return serveStatic(res, url.pathname);
  } catch (e) {
    log('error: ' + (e.stack || e.message));
    if (!res.headersSent) send(res, 500, { error: e.message }); else res.end();
  }
});

if (require.main === module) {
  server.on('error', e => {
    if (e.code === 'EADDRINUSE') { console.error(`Port ${PORT} is already in use. Sage's port is set by SAGE_PORT (see hal-registry ports.json); run "halport check" on HAL.`); process.exit(1); }
    throw e;
  });
  server.listen(PORT, HOST, () => log(`Sage at http://${HOST}:${PORT}  (data: ${DATA})`));
}

module.exports = { server, store, curriculum, stats };
