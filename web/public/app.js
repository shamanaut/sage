/* Sage: the page. Plain JavaScript, no build step. */
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ENSO = '<svg class="enso" viewBox="0 0 100 100" aria-hidden="true"><path d="M71 26c-8-6-19-8-29-4-14 6-21 22-16 37 5 14 21 22 36 18 12-3 20-14 21-26 0-6-2-12-6-16"/></svg>';
let track = localStorage.getItem('sage.track') || 'contemplative';
let S = null;   // last /api/state

async function api(path, opts = {}) {
  const r = await fetch('/api/' + path, { method: opts.body ? 'POST' : (opts.method || 'GET'), headers: opts.body ? { 'Content-Type': 'application/json' } : {}, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}
/** POST and read a Server-Sent Events stream of text deltas. */
async function streamText(path, body, onDelta) {
  const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `HTTP ${r.status}`); }
  const rd = r.body.getReader(), dec = new TextDecoder();
  let buf = '', text = '';
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let k;
    while ((k = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, k); buf = buf.slice(k + 2);
      const ev = (chunk.match(/^event: (.*)$/m) || [])[1], data = JSON.parse((chunk.match(/^data: (.*)$/m) || [])[1] || 'null');
      if (ev === 'delta') { text += data; onDelta(text); }
      if (ev === 'error') throw new Error(data.message);
      if (ev === 'done') return data.text;
    }
  }
  return text;
}
function toast(msg) {
  let t = $('.toast'); if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2600);
}
const fmtDate = d => new Date(d + (d.length === 10 ? 'T12:00:00' : '')).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const shortDate = d => new Date(d + (d.length === 10 ? 'T12:00:00' : '')).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const trackSwitch = here => `<div class="track">${Object.entries({ contemplative: 'contemplative', philosophy: 'philosophers' }).map(([k, l]) => `<a href="#${here}" data-track="${k}" class="${k === track ? 'on' : ''}">${l}</a>`).join('')}</div>`;
function bindTrack() {
  view.querySelectorAll('[data-track]').forEach(a => a.onclick = e => { e.preventDefault(); track = a.dataset.track; localStorage.setItem('sage.track', track); route(); });
}
const errBox = e => `<p class="err">${esc(e.message || e)}</p>`;

/* ---------- conversation ---------- */
function chatBlock(kind, id, turns, placeholder) {
  const wrap = document.createElement('section'); wrap.className = 'chat';
  wrap.innerHTML = `<div class="turns">${turns.map(t => turnHtml(t)).join('')}</div>
    <form><textarea rows="1" placeholder="${esc(placeholder || 'Ask, or think aloud…')}"></textarea><button>say</button></form>`;
  const form = $('form', wrap), ta = $('textarea', wrap), list = $('.turns', wrap);
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) form.requestSubmit(); });
  form.onsubmit = async e => {
    e.preventDefault();
    const text = ta.value.trim(); if (!text) return;
    ta.value = ''; ta.style.height = 'auto';
    list.insertAdjacentHTML('beforeend', turnHtml({ role: 'user', text }));
    const out = document.createElement('div'); out.className = 'turn'; out.innerHTML = '<p class="quiet">…</p>'; list.appendChild(out);
    $('button', form).disabled = true;
    try { await streamText(`chat/${kind}/${id}`, { text }, t => { out.innerHTML = md(t); }); }
    catch (err) { out.innerHTML = errBox(err); }
    $('button', form).disabled = false;
  };
  return wrap;
}
const turnHtml = t => t.role === 'user' ? `<div class="turn you">${md(t.text)}</div>` : `<div class="turn">${md(t.text)}</div>`;

/* ---------- today ---------- */
async function today() {
  view.innerHTML = '';
  S = await api('state?track=' + track);
  if (!S.hasKey) { view.innerHTML = `<div class="empty">${ENSO}<p>Sage needs a Claude API key before the first reading.</p><p><a class="btn" href="#settings">add it in settings</a></p></div>`; return; }
  const id = S.waiting ? S.waiting.id : (S.latest && S.latest.date === S.today ? S.latest.id : null);
  if (id) return showReading(id, true);
  const noun = track === 'philosophy' ? 'study' : 'reading';
  view.innerHTML = `${trackSwitch('today')}<div class="empty">${ENSO}
    <p class="meta">${esc(fmtDate(S.today))}</p>
    <p class="quiet">${track === 'philosophy' ? 'The next study, when you are ready.' : 'Sit for a moment first.'}</p>
    <p><button id="receive">receive the ${noun}</button></p>
    ${S.latest ? `<p class="small quiet">last: <a href="#reading/${S.latest.id}">${esc(S.latest.title)}</a></p>` : ''}</div>`;
  bindTrack();
  $('#receive').onclick = async () => {
    const box = $('.empty'); box.classList.add('breathing');
    box.innerHTML = `${ENSO}<p class="quiet">Sage is reading and writing. This can take a minute.</p>`;
    try { const r = await api('reading/next', { body: { track } }); showReading(r.id, true); }
    catch (e) { box.classList.remove('breathing'); box.innerHTML = ENSO + errBox(e) + '<p><button onclick="route()">try again</button></p>'; }
  };
}

async function showReading(id, isToday) {
  const r = await api('reading/' + id);
  if (!r.opened) api(`reading/${id}/open`, { body: {} }).catch(() => {});
  const where = [r.traditionLabel, [r.source, r.passage].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  view.innerHTML = `${isToday ? trackSwitch('today') : ''}<article>
    <p class="meta">${esc(fmtDate(r.date))}${r.arc ? ` · ${esc(r.arc)}, ${r.arcDay} of ${r.arcLength}` : ''}</p>
    <h1>${esc(r.title)}</h1>
    <p class="meta">${esc(where)}</p>
    <div class="passage">${md(r.passageMd)}</div>
    <div class="body">${md(r.commentaryMd)}</div>
    <div class="focus"><div class="label">focus</div><div class="phrase">${esc(r.focus)}</div></div>
    <p class="question">${esc(r.question)}</p>
    ${r.sources && r.sources.length ? `<p class="small quiet" style="margin-top:2.4rem">${r.sources.map(s => esc(s.citation) + (s.kind ? ` <span style="color:var(--faint)">(${esc(s.kind)})</span>` : '')).join('<br>')}</p>` : ''}
    <div class="actions"><a class="btn" href="#sit/${r.id}">sit with this</a><button class="plain" id="talk">talk it over</button></div>
  </article>`;
  bindTrack();
  const chat = chatBlock('reading', r.id, r.chat, 'Ask about the reading…');
  view.appendChild(chat);
  $('#talk').onclick = () => { $('textarea', chat).focus(); chat.scrollIntoView({ behavior: 'smooth' }); };
}

/* ---------- opening ---------- */
// A mostly empty page: the ensō draws itself, then three ways in.
function opening() {
  document.body.classList.add('bare');
  view.innerHTML = `<div class="opening">
    <svg class="draw" viewBox="0 0 100 100" aria-hidden="true"><path pathLength="1000" d="M71 26c-8-6-19-8-29-4-14 6-21 22-16 37 5 14 21 22 36 18 12-3 20-14 21-26 0-6-2-12-6-16"/></svg>
    <div class="ways">
      <a href="#today" data-go="contemplative">contemplative</a>
      <a href="#today" data-go="philosophy">philosophical</a>
      <a href="#iching">casting</a>
    </div></div>`;
  view.querySelectorAll('[data-go]').forEach(a => a.onclick = () => { track = a.dataset.go; localStorage.setItem('sage.track', track); });
}

/* ---------- path ---------- */
async function pathView() {
  view.innerHTML = '';
  const [st, plans, readings] = await Promise.all([api('state?track=' + track), api('plans?track=' + track), api('readings?track=' + track)]);
  S = st;
  const cur = st.current, prop = st.proposed;
  const items = p => `<ol class="list">${p.items.map((it, i) => {
    const r = readings.find(x => x.arc === p.title && x.passage === it.passage);
    return `<li class="${r ? 'done' : ''}">${r ? `<a href="#reading/${r.id}">` : ''}<span class="when">${esc(it.tradition_label || it.tradition)}</span><span class="t">${esc(it.source)}, ${esc(it.passage)}</span><span class="f">${esc(it.theme)}</span>${r ? '</a>' : ''}</li>`;
  }).join('')}</ol>`;
  let h = `${trackSwitch('path')}`;
  if (prop) {
    h += `<p class="meta">proposed for the coming days</p><h1>${esc(prop.title)}</h1><p>${esc(prop.intent)}</p>${items(prop)}
      <p class="hint">Talk it over below; Sage then settles the plan. If you say nothing, it is settled as proposed when the current readings run out.</p>
      <div class="actions"><button id="settle">let Sage settle it</button></div><div id="pchat"></div>`;
  }
  if (cur) h += `<p class="meta" style="margin-top:3rem">the current plan</p><h2>${esc(cur.title)}</h2><p class="quiet">${esc(cur.intent)}</p>${items(cur)}`;
  if (!prop) h += `<label>what should come next? (optional)</label><textarea id="req" rows="2" placeholder="${track === 'philosophy' ? 'e.g. Hegel\'s Phenomenology, the master–slave dialectic, over six sessions' : 'e.g. a week on emptiness across traditions'}"></textarea>
    <div class="actions"><button id="propose">propose what comes next</button></div>`;
  h += `<h2 style="margin-top:4rem">The path so far</h2>${readings.length ? `<ul class="list">${readings.map(r => `<li><a href="#reading/${r.id}"><span class="when">${esc(shortDate(r.date))} · ${esc(r.traditionLabel)}</span><span class="t">${esc(r.title)}</span><span class="f">${esc(r.focus)}</span></a></li>`).join('')}</ul>` : '<p class="quiet">Nothing yet.</p>'}`;
  view.innerHTML = h;
  bindTrack();
  if (prop) {
    const full = await api('plan/' + prop.id);
    $('#pchat').appendChild(chatBlock('plan', prop.id, full.chat, 'Say what you think of this plan…'));
    $('#settle').onclick = async () => {
      $('#settle').disabled = true; $('#settle').textContent = 'settling…';
      try { await api(`plan/${prop.id}/settle`, { body: {} }); toast('Settled.'); route(); } catch (e) { toast(e.message); $('#settle').disabled = false; }
    };
  } else {
    $('#propose').onclick = async () => {
      const b = $('#propose'); b.disabled = true; b.textContent = 'Sage is thinking…';
      try { await api('plan/propose', { body: { track, request: $('#req').value } }); route(); } catch (e) { toast(e.message); b.disabled = false; b.textContent = 'propose what comes next'; }
    };
  }
}

/* ---------- I Ching ---------- */
const lineHtml = (v, i) => `<div class="ln ${v === 6 || v === 9 ? 'chg' : ''}" style="animation-delay:${i * 0.55}s">${v === 7 || v === 9 ? '<i></i>' : '<i></i><i></i>'}</div>`;
const changed = v => v === 9 ? 8 : v === 6 ? 7 : v;
function hexHtml(c, slow = true) {
  const R = c.reading, d = slow ? 1 : 0;
  const fig = (lines, h, delay) => `<div><div class="fig">${lines.map((v, i) => lineHtml(v, d * i + delay)).join('')}</div><div class="cap"><b>${h.char} ${h.number}. ${esc(h.english)}</b>${esc(h.pinyin)} · ${esc(h.upper.image)} over ${esc(h.lower.image)}</div></div>`;
  return `<div class="hex">${fig(R.lines, R.primary, 0)}${R.relating ? fig(R.lines.map(changed), R.relating, slow ? 7 : 0) : ''}</div>`;
}
async function ichingView(id) {
  if (id) return showCasting(id);
  const past = await api('iching');
  view.innerHTML = `<p class="meta">the book of changes</p><h1>Ask the I Ching</h1>
    <label>your question (or leave it silent)</label><textarea id="q" rows="2"></textarea>
    <label>how to cast</label><select id="method"><option value="coins">three coins</option><option value="yarrow">yarrow-stalk odds</option><option value="manual">my own coins</option></select>
    <div id="manual" hidden><p class="hint">Throw three coins six times, from the bottom line up, and count the heads each time.</p>
      <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:.6rem">${[1, 2, 3, 4, 5, 6].map(n => `<span class="hint" style="margin:0">line ${n}${n === 1 ? ' (bottom)' : ''}</span>`).join('')}${[1, 2, 3, 4, 5, 6].map(n => `<select data-n="${n}" aria-label="heads on line ${n}"><option value="">–</option><option value="0">0</option><option value="1">1</option><option value="2">2</option><option value="3">3</option></select>`).join('')}</div></div>
    <div class="actions"><button id="cast">cast</button></div>
    ${past.length ? `<h2 style="margin-top:4rem">Earlier</h2><ul class="list">${past.map(c => `<li><a href="#iching/${c.id}"><span class="when">${esc(shortDate(c.at.slice(0, 10)))}</span><span class="t">${c.primary.char} ${c.primary.number}. ${esc(c.primary.english)}${c.relating ? ` → ${c.relating.number}. ${esc(c.relating.english)}` : ''}</span><span class="f">${esc(c.question || '(silent)')}</span></a></li>`).join('')}</ul>` : ''}`;
  $('#method').onchange = () => { $('#manual').hidden = $('#method').value !== 'manual'; };
  $('#cast').onclick = async () => {
    const method = $('#method').value, body = { question: $('#q').value, method };
    if (method === 'manual') {
      body.heads = [...view.querySelectorAll('#manual select')].map(s => s.value);
      if (body.heads.some(h => h === '')) return toast('Six throws are needed.');
      body.heads = body.heads.map(Number);
    }
    try { const c = await api('iching/cast', { body }); history.replaceState(null, '', '#iching/' + c.id); showCasting(c.id, c); } catch (e) { toast(e.message); }
  };
}
async function showCasting(id, fresh) {
  const c = fresh || await api('iching/' + id);
  const R = c.reading;
  view.innerHTML = `<p class="meta">${esc(fmtDate(c.at.slice(0, 10)))}</p><h1>${esc(c.question || 'A silent question')}</h1>${hexHtml(c, !!fresh)}
    ${R.changing.length ? `<p class="quiet small" style="text-align:center">changing lines: ${R.changing.join(', ')}</p>` : '<p class="quiet small" style="text-align:center">no changing lines</p>'}
    <div id="reading" class="${c.text ? '' : 'breathing'}">${c.text ? md(c.text) : ''}</div>`;
  if (!c.text) {
    const box = $('#reading');
    await new Promise(r => setTimeout(r, fresh ? (R.relating ? 11000 : 4000) : 0));
    box.innerHTML = '<p class="quiet" style="text-align:center">…</p>';
    try { c.text = await streamText(`iching/${c.id}/interpret`, {}, t => { box.innerHTML = md(t); }); box.classList.remove('breathing'); }
    catch (e) { box.innerHTML = errBox(e) + '<p style="text-align:center"><button onclick="route()">try again</button></p>'; return; }
  }
  view.appendChild(chatBlock('iching', c.id, c.chat || [], 'Ask about the hexagram…'));
}

/* ---------- sitting ---------- */
let audio = null;
/** A bowl. The minor bell is smaller, higher and softer, for the intervals. */
function bell(at = 0, minor = false) {
  if (!audio) return;
  const t0 = audio.currentTime + at, out = audio.createGain(), len = minor ? 0.55 : 1, base = minor ? 330 : 196;
  out.gain.value = minor ? 0.13 : 0.32; out.connect(audio.destination);
  for (const [ratio, amp, d] of [[1, 1, 7], [2.76, .45, 4.5], [5.4, .22, 2.6], [8.93, .1, 1.4], [1.006, .5, 8]]) {
    const o = audio.createOscillator(), g = audio.createGain(), decay = d * len;
    o.frequency.value = base * ratio; o.type = 'sine';
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(amp, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
    o.connect(g); g.connect(out); o.start(t0); o.stop(t0 + decay + 0.1);
  }
}
async function sitView(readingId) {
  S = S || await api('state?track=contemplative');
  let focus = null;
  if (readingId) { try { const r = await api('reading/' + readingId); focus = r.focus; } catch { /* sit without it */ } }
  else if (S.latest) { try { const r = await api('reading/' + S.latest.id); focus = r.focus; readingId = r.id; } catch { } }
  let minutes = Number(localStorage.getItem('sage.minutes')) || S.settings.sitMinutes || 20;
  const choices = [5, 10, 15, 20, 25, 30, 45, 60];
  view.innerHTML = `<p class="meta">sit</p><h1>${focus ? esc(focus) : 'Sit'}</h1>
    <div class="mins">${choices.map(n => `<button data-m="${n}" class="${n === minutes ? 'on' : ''}">${n}</button>`).join('')}</div>
    <label class="check" style="justify-content:center"><input id="intervals" type="checkbox" ${localStorage.getItem('sage.intervals') === '1' ? 'checked' : ''}> five soft bells along the way</label>
    <div class="actions"><button id="begin">begin</button></div>
    <h2 style="margin-top:4rem">Or note a sitting</h2>
    <label>minutes</label><input id="mm" type="number" min="1" max="600" inputmode="numeric" placeholder="20">
    ${S.settings.showSitNotes ? '<label>notes</label><textarea id="mnotes" rows="2"></textarea>' : ''}
    <div class="actions"><button id="noted">I sat</button></div>`;
  view.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { minutes = +b.dataset.m; localStorage.setItem('sage.minutes', minutes); view.querySelectorAll('[data-m]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#noted').onclick = async () => {
    const m = Number($('#mm').value); if (!m) return toast('How many minutes?');
    await api('sit', { body: { minutes: m, notes: $('#mnotes') ? $('#mnotes').value : '', readingId } }); toast('Noted.'); $('#mm').value = ''; if ($('#mnotes')) $('#mnotes').value = '';
  };
  $('#intervals').onchange = e => localStorage.setItem('sage.intervals', e.target.checked ? '1' : '0');
  $('#begin').onclick = () => sit(minutes, focus, readingId, $('#intervals').checked);
}
// The ensō draws itself as the sitting goes on and closes at the bell.
const RING = '<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><circle class="track" cx="50" cy="50" r="44"/><circle class="ink" cx="50" cy="50" r="44" pathLength="1000" stroke-dasharray="1000" stroke-dashoffset="1000"/></svg>';
async function sit(minutes, focus, readingId, intervals = false) {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  await audio.resume();
  let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch { }
  const el = document.createElement('div'); el.className = 'sitting';
  el.innerHTML = `${RING}${focus ? `<div class="phrase">${esc(focus)}</div>` : ''}<div class="time"></div><button class="plain">end</button>`;
  document.body.appendChild(el);
  const start = Date.now(), total = minutes * 60000, timeEl = $('.time', el), ink = $('.ink', el);
  bell(0.3);
  let finished = false, rung = 0;
  const tick = () => {
    const left = Math.max(0, total - (Date.now() - start)), done = 1 - left / total;
    ink.setAttribute('stroke-dashoffset', String(Math.round(1000 * (1 - done))));
    // five minor bells, evenly spaced: at 1/6 … 5/6 of the sitting
    if (intervals && rung < 5 && done >= (rung + 1) / 6) { rung++; bell(0, true); }
    timeEl.textContent = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
    if (!left && !finished) { finished = true; bell(0); bell(2.4); bell(4.8); end(true); }
  };
  const h = setInterval(tick, 500); tick();
  async function end(complete) {
    clearInterval(h);
    const sat = Math.round((Date.now() - start) / 60000);
    try { lock && lock.release(); } catch { }
    const showNotes = S && S.settings.showSitNotes;
    el.innerHTML = `${complete ? RING.replace('stroke-dashoffset="1000"', 'stroke-dashoffset="0"') : ENSO}<p class="phrase">${complete ? 'The bell.' : 'Ended.'}</p><p class="quiet">${sat} minute${sat === 1 ? '' : 's'}</p>
      ${showNotes ? '<textarea placeholder="a note, if you like" rows="2" style="max-width:24rem"></textarea>' : ''}
      <div class="actions">${sat >= 1 ? '<button id="keep">log it</button>' : ''}<button class="plain" id="close">close</button></div>`;
    const close = () => { el.remove(); route(); };
    $('#close', el).onclick = close;
    if ($('#keep', el)) $('#keep', el).onclick = async () => { await api('sit', { body: { minutes: sat, notes: showNotes ? $('textarea', el).value : '', readingId } }).catch(e => toast(e.message)); close(); };
    if (complete && !showNotes && sat >= 1) { await api('sit', { body: { minutes: sat, readingId } }).catch(() => {}); $('#keep', el)?.remove(); $('.quiet', el).textContent += ' · logged'; }
  }
  $('button', el).onclick = () => { if (!finished) { finished = true; end(false); } };
}

/* ---------- log ---------- */
let logWeeksBack = 0;   // the calendar shows twelve weeks; ‹ and › move it by twelve
const shortTitle = (t, n = 34) => { t = String(t || ''); if (t.length <= n) return t; const cut = t.slice(0, n); return cut.slice(0, cut.lastIndexOf(' ') > 12 ? cut.lastIndexOf(' ') : n) + '…'; };
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
async function logView() {
  const { stats, recent } = await api('log');
  const today = new Date(); today.setHours(12);
  const end = new Date(today); end.setDate(end.getDate() - 7 * 12 * logWeeksBack + (logWeeksBack ? 6 - ((today.getDay() + 6) % 7) : 0));
  // twelve weeks, Monday first
  const first = new Date(end); first.setDate(end.getDate() - ((end.getDay() + 6) % 7) - 7 * 11);
  const cells = [];
  for (let d = new Date(first); d <= end; d.setDate(d.getDate() + 1)) {
    const k = isoDay(d), x = stats.days[k], has = x && (x.readings.length || x.castings.length);
    cells.push(`<button type="button" data-day="${k}" class="${x && x.sat ? 's' : x && (x.consulted || has) ? 'c' : ''} ${k === isoDay(today) ? 't' : ''}" title="${k}" aria-label="${k}"></button>`);
  }
  const oldest = Object.keys(stats.days).sort()[0];
  const range = `${first.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
  const line = l => l.type === 'sit' ? `sat ${l.minutes} min${l.notes ? ` · <em>${esc(l.notes)}</em>` : ''}` : l.type === 'reading' ? 'opened a reading' : l.type === 'iching' ? 'cast the I Ching' : esc(l.type);
  view.innerHTML = `<p class="meta">practice</p><h1>Log</h1>
    <div class="nums"><div><b>${stats.streak}</b><span>day streak</span></div><div><b>${stats.month.sittings}</b><span>sittings this month</span></div><div><b>${stats.month.minutes}</b><span>minutes</span></div></div>
    <div class="calnav"><button class="plain" id="older" ${oldest && oldest < isoDay(first) ? '' : 'disabled'} aria-label="older">‹</button><span class="small quiet">${range}</span><button class="plain" id="newer" ${logWeeksBack ? '' : 'disabled'} aria-label="newer">›</button></div>
    <div class="cal">${cells.join('')}</div>
    <p class="hint" style="text-align:center">● sat &nbsp; ○ consulted Sage &nbsp; tap a day to see it</p>
    <p class="quiet small" style="text-align:center">${stats.total.readings} readings opened · ${stats.total.sittings} sittings · ${stats.total.castings} castings</p>
    <div id="dayinfo"></div>
    <ul class="list" style="margin-top:2.6rem">${recent.map(l => `<li><span class="when">${esc(new Date(l.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span><span class="t">${line(l)}</span></li>`).join('')}</ul>`;
  $('#older').onclick = () => { logWeeksBack++; logView(); };
  $('#newer').onclick = () => { logWeeksBack = Math.max(0, logWeeksBack - 1); logView(); };
  const showDay = k => {
    view.querySelectorAll('[data-day]').forEach(b => b.classList.toggle('sel', b.dataset.day === k));
    const x = stats.days[k], box = $('#dayinfo');
    const items = x ? [
      ...x.readings.map(r => `<li><a href="#reading/${r.id}"><span class="when">${esc(r.track === 'philosophy' ? 'study' : r.tradition || 'reading')}</span><span class="t">${esc(shortTitle(r.title))}</span></a></li>`),
      ...x.castings.map(c => `<li><a href="#iching/${c.id}"><span class="when">i ching</span><span class="t">${c.char} ${c.number}. ${esc(c.name)}</span>${c.question ? `<span class="f">${esc(shortTitle(c.question, 48))}</span>` : ''}</a></li>`),
    ] : [];
    box.innerHTML = `<p class="meta" style="text-align:center;margin-top:1.6rem">${esc(fmtDate(k))}${x && x.sat ? ` · sat ${x.minutes} min` : ''}</p>
      ${items.length ? `<ul class="list">${items.join('')}</ul>` : '<p class="quiet small" style="text-align:center">Nothing read or cast this day.</p>'}`;
  };
  view.querySelectorAll('[data-day]').forEach(b => b.onclick = () => showDay(b.dataset.day));
}

/* ---------- settings ---------- */
async function settingsView() {
  S = await api('state?track=' + track);
  const s = S.settings, pt = s.preferredTexts || {};
  view.innerHTML = `<p class="meta">settings</p><h1>Settings</h1>
    <label>Claude API key ${S.hasKey ? '(saved in the Keychain)' : ''}</label><input id="key" type="password" placeholder="${S.hasKey ? '••••••••  (enter a new one to replace it)' : 'sk-ant-…'}" autocomplete="off">
    <label>Sage vault (iCloud folder Obsidian opens)</label><input id="vaultPath" value="${esc(s.vaultPath)}">
    <p class="hint">Readings, I Ching castings, plans, the ledger and the practice log go here.</p>
    <label>Research vault for the philosophers track</label><input id="philosophyVaultPath" value="${esc(s.philosophyVaultPath)}" placeholder="e.g. ~/Library/Mobile Documents/iCloud~md~obsidian/Documents/MEMENTO">
    <label>Folder in it</label><input id="philosophyFolder" value="${esc(s.philosophyFolder)}">
    <label>What the philosophers track should work through</label><textarea id="philosophyInterests" rows="2">${esc(s.philosophyInterests)}</textarea>
    <label>Daily nudge at</label><input id="nudgeTime" type="time" value="${esc(s.nudgeTime)}">
    <label class="check"><input id="nudges" type="checkbox" ${s.nudges !== false ? 'checked' : ''}> nudge me each day</label>
    <div class="actions" style="justify-content:flex-start"><button id="notify">turn on notifications on this device</button><button class="plain" id="test">send a test</button></div>
    <p class="hint">${S.subs} device${S.subs === 1 ? '' : 's'} will be nudged. On an iPhone or iPad, first add Sage to the Home Screen (Share → Add to Home Screen) and open it from there.</p>
    <label>Webhook for nudges (n8n, ntfy; optional)</label><input id="webhookUrl" value="${esc(s.webhookUrl)}" placeholder="https://…">
    <label class="check"><input id="showSitNotes" type="checkbox" ${s.showSitNotes ? 'checked' : ''}> ask for a note after sitting</label>
    <label>Tao Te Ching year began</label><input id="ttcStart" type="date" value="${esc(s.ttcStart || '')}">
    <p class="hint">All 81 chapters are read within a year of this date.</p>
    <label>Preferred translations in your library (PDF file names as Mentat indexed them, one per line)</label>
    <p class="hint">Tao Te Ching (e.g. the Le Guin and Mitchell PDFs):</p><textarea id="pt-taoism" rows="2">${esc(pt.taoism || '')}</textarea>
    <p class="hint">Other traditions, as "key: file name" lines (keys: ${Object.keys(S.traditions).join(', ')}):</p><textarea id="pt-other" rows="3">${esc(Object.entries(pt).filter(([k]) => k !== 'taoism').flatMap(([k, v]) => String(v).split('\n').filter(Boolean).map(f => `${k}: ${f}`)).join('\n'))}</textarea>
    <label class="check"><input id="chromaOn" type="checkbox" ${s.chroma.enabled !== false ? 'checked' : ''}> draw excerpts from Mentat's ChromaDB</label>
    <label>ChromaDB folder</label><input id="chromaDb" value="${esc(s.chroma.db)}">
    <label>Its Python</label><input id="chromaPy" value="${esc(s.chroma.python)}">
    <label>Address of Sage over Tailscale</label><input id="publicUrl" value="${esc(s.publicUrl)}">
    <div class="actions"><button id="save">save</button></div>`;
  $('#save').onclick = async () => {
    const other = {};
    for (const l of $('#pt-other').value.split('\n')) { const m = l.match(/^\s*([a-z_]+)\s*:\s*(.+)$/); if (m) other[m[1]] = (other[m[1]] ? other[m[1]] + '\n' : '') + m[2].trim(); }
    const body = {
      vaultPath: $('#vaultPath').value.trim(), philosophyVaultPath: $('#philosophyVaultPath').value.trim(), philosophyFolder: $('#philosophyFolder').value.trim() || 'Sage Studies',
      philosophyInterests: $('#philosophyInterests').value.trim(), nudgeTime: $('#nudgeTime').value || '07:00', nudges: $('#nudges').checked, webhookUrl: $('#webhookUrl').value.trim(),
      showSitNotes: $('#showSitNotes').checked, ttcStart: $('#ttcStart').value || null, publicUrl: $('#publicUrl').value.trim(),
      preferredTexts: { ...other, taoism: $('#pt-taoism').value.trim() },
      chroma: { enabled: $('#chromaOn').checked, db: $('#chromaDb').value.trim(), python: $('#chromaPy').value.trim() },
    };
    try {
      if ($('#key').value.trim()) await api('key', { body: { key: $('#key').value.trim() } });
      await api('settings', { body }); toast('Saved.'); settingsView();
    } catch (e) { toast(e.message); }
  };
  $('#notify').onclick = enablePush;
  $('#test').onclick = async () => { const r = await api('push/test', { body: {} }); toast(r.results.length ? r.results.map(x => x.ok ? 'sent' : x.error).join(', ') : 'No devices or webhook yet.'); };
}
async function enablePush() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('This browser can’t receive notifications here. On iPhone or iPad, open Sage from the Home Screen.');
    const reg = await navigator.serviceWorker.ready;
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications were not allowed.');
    const key = Uint8Array.from(atob(S.vapidPublicKey.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - S.vapidPublicKey.length % 4) % 4)), c => c.charCodeAt(0));
    const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await api('push/subscribe', { body: { subscription: sub.toJSON(), device: navigator.platform } });
    toast('This device will be nudged.'); settingsView();
  } catch (e) { toast(e.message); }
}

/* ---------- routing ---------- */
async function route() {
  const [v, arg] = (location.hash.slice(1) || 'opening').split('/');
  document.body.classList.remove('bare');
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.v === (v === 'reading' ? 'path' : v)));
  window.scrollTo(0, 0);
  try {
    if (v === 'reading') await showReading(arg, false);
    else if (v === 'path') await pathView();
    else if (v === 'iching') await ichingView(arg);
    else if (v === 'sit') await sitView(arg);
    else if (v === 'log') await logView();
    else if (v === 'settings') await settingsView();
    else if (v === 'opening') opening();
    else await today();
  } catch (e) { view.innerHTML = `<div class="empty">${ENSO}${errBox(e)}<p class="quiet small">Is Sage running on HAL?</p></div>`; }
}
window.addEventListener('hashchange', route);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
route();
