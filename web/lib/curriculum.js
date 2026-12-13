'use strict';
// The path: plans (proposed, discussed, settled), the queue of readings they make, and the readings themselves.
// A reading waits until it is opened; skipped days never advance the path.
const path = require('path');
const S = require('./sage');
const V = require('./vault');
const { TRADITIONS, TRACKS } = require('./traditions');

function makeCurriculum(ctx) {
  // ctx: { store, sage, excerpts: (query, opts) => Promise<{hits}>, root(track), today(), log(msg) }
  const db = () => ctx.store.db;
  const locks = new Map();
  const once = (key, fn) => {
    if (locks.has(key)) return locks.get(key);
    const p = Promise.resolve().then(fn).finally(() => locks.delete(key));
    locks.set(key, p);
    return p;
  };

  const readingsOf = track => db().readings.filter(r => r.track === track).sort((a, b) => a.at.localeCompare(b.at));
  const proposed = track => db().plans.filter(p => p.track === track && p.status === 'proposed').pop() || null;
  const current = track => db().plans.filter(p => p.track === track && p.status === 'settled').pop() || null;
  const unopened = track => readingsOf(track).find(r => !r.opened) || null;
  const label = k => (TRADITIONS[k] ? TRADITIONS[k].label : k === 'philosophy' ? 'Philosophy' : k);

  function normItems(items, track) {
    return items.map(it => ({ ...it, tradition: track === 'philosophy' ? 'philosophy' : (TRADITIONS[it.tradition] ? it.tradition : it.tradition.toLowerCase().replace(/[^a-z]+/g, '_')), tradition_label: label(it.tradition), ttc_chapters: (it.ttc_chapters || []).filter(n => n >= 1 && n <= 81) }));
  }

  function proposePlan(track, request) {
    return once('plan:' + track, async () => {
      const settings = db().settings, today = ctx.today();
      const out = await ctx.sage.structured({
        system: S.planSystem(track),
        prompt: S.planPrompt({ track, readings: readingsOf(track), settings, today, request, queueLeft: db().queue[track] }),
        schema: S.PLAN_SCHEMA, effort: 'high',
      });
      // a newer proposal replaces one that was never settled
      for (const p of db().plans) if (p.track === track && p.status === 'proposed') p.status = 'set aside';
      const plan = { id: ctx.store.id(), track, created: new Date().toISOString(), status: 'proposed', title: out.title, intent: out.intent, items: normItems(out.items, track), discussion: [], request: request || null, file: null };
      try { plan.file = V.writePlan(ctx.root(track), plan); } catch (e) { ctx.log('vault: ' + e.message); }
      db().plans.push(plan); ctx.store.save();
      return plan;
    });
  }

  function settlePlan(planId) {
    const plan = db().plans.find(p => p.id === planId);
    if (!plan) throw new Error('No such plan');
    if (plan.status !== 'proposed') return Promise.resolve(plan);
    return once('settle:' + planId, async () => {
      const chats = db().chats['plan:' + plan.id] || [];
      if (chats.length) {
        const out = await ctx.sage.structured({ system: S.planSystem(plan.track), prompt: S.settlePrompt({ plan, discussion: chats }), schema: S.PLAN_SCHEMA, effort: 'high' });
        Object.assign(plan, { title: out.title, intent: out.intent, items: normItems(out.items, plan.track) });
      }
      plan.status = 'settled'; plan.settled = new Date().toISOString();
      db().queue[plan.track].push(...plan.items.map((it, i) => ({ ...it, planId: plan.id, index: i })));
      try { V.appendSettledPlan(plan.file, plan); } catch (e) { ctx.log('vault: ' + e.message); }
      ctx.store.save();
      return plan;
    });
  }

  /** The reading waiting to be read, or a new one from the head of the queue (settling or making a plan if the queue is empty). */
  function nextReading(track) {
    const waiting = unopened(track);
    if (waiting) return Promise.resolve(waiting);
    return once('reading:' + track, async () => {
      if (!db().queue[track].length) {
        const p = proposed(track) || await proposePlan(track);
        await settlePlan(p.id);
      }
      const item = db().queue[track][0];
      const plan = db().plans.find(p => p.id === item.planId) || null;
      const r = await writeReading(track, item, plan);
      db().queue[track].shift();
      ctx.store.save();
      return r;
    });
  }

  async function writeReading(track, item, plan) {
    const settings = db().settings, today = ctx.today();
    const preferred = String((settings.preferredTexts || {})[item.tradition] || '').split('\n').map(s => s.trim()).filter(Boolean);
    const query = `${item.source} ${item.passage} ${item.theme}`;
    const hits = [];
    if (preferred.length) hits.push(...(await ctx.excerpts(query, { n: 4, sources: preferred })).hits);
    const general = await ctx.excerpts(query, { n: 6 });
    if (general.note) ctx.log('excerpts: ' + general.note);
    for (const h of general.hits) if (!hits.some(x => x.source === h.source && x.page === h.page)) hits.push(h);
    const arcSoFar = plan ? readingsOf(track).filter(r => r.planId === plan.id) : [];
    const out = await ctx.sage.structured({
      system: S.readingSystem(track),
      prompt: S.readingPrompt({ track, item, plan, arcSoFar, readings: readingsOf(track), excerpts: hits, today }),
      schema: S.READING_SCHEMA, effort: 'high',
    });
    const r = {
      id: ctx.store.id(), track, date: today, at: new Date().toISOString(), opened: null,
      title: out.title, tradition: item.tradition, traditionLabel: label(item.tradition), source: item.source, passage: item.passage, theme: item.theme,
      ttcChapters: item.ttc_chapters || [], planId: plan ? plan.id : null, arc: plan ? plan.title : null,
      arcDay: plan ? item.index + 1 : null, arcLength: plan ? plan.items.length : null,
      passageMd: out.passage_md, commentaryMd: out.commentary_md, focus: out.focus, question: out.question, gist: out.gist,
      tags: out.tags, sources: out.sources, excerptsUsed: hits.map(h => ({ source: h.source, page: h.page, path: h.path })), file: null,
    };
    try {
      r.file = V.writeReading(ctx.root(track), TRACKS[track].folder, r);
      db().readings.push(r);
      V.writeLedger(ctx.root(track), readingsOf(track));
    } catch (e) {
      ctx.log('vault: ' + e.message);
      if (!db().readings.includes(r)) db().readings.push(r);
    }
    ctx.store.save();
    return r;
  }

  /** After a reading is opened: if the queue is nearly done, propose the next plan for discussion. */
  function lookAhead(track) {
    if (db().queue[track].length <= 2 && !proposed(track)) proposePlan(track).catch(e => ctx.log('plan: ' + e.message));
  }

  return { proposePlan, settlePlan, nextReading, lookAhead, readingsOf, proposed, current, unopened };
}

module.exports = { makeCurriculum };
