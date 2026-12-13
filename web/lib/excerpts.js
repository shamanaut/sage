'use strict';
// Passages from Otto's own PDFs, found in Mentat's ChromaDB (the same index and embeddings Mentat uses).
// Runs lib/excerpts.py with the ingest venv's Python. If anything is missing, Sage reads without excerpts.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const HOME = os.homedir();
const DEFAULTS = {
  python: path.join(HOME, 'chroma-library', 'venv', 'bin', 'python'),
  db: path.join(HOME, 'chroma-library', 'chroma_db'),
  collection: 'research_pdfs',
  ollama: 'http://localhost:11434/api/embeddings',
};

const MAX_CHARS = 1800;   // per passage sent to Claude

function find(cfg, query, { n = 8, sources = [] } = {}) {
  const c = { ...DEFAULTS, ...(cfg || {}) };
  if (c.enabled === false) return Promise.resolve({ hits: [], note: 'off' });
  if (!fs.existsSync(c.python) || !fs.existsSync(c.db)) return Promise.resolve({ hits: [], note: 'ChromaDB or its Python not found' });
  return new Promise(resolve => {
    const p = spawn(c.python, ['-I', path.join(__dirname, 'excerpts.py')], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => { p.kill(); }, 60000);
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('error', e => { clearTimeout(t); resolve({ hits: [], note: e.message }); });
    p.on('close', code => {
      clearTimeout(t);
      if (code !== 0) return resolve({ hits: [], note: (err.trim().split('\n').pop() || `exit ${code}`).slice(0, 300) });
      try {
        const r = JSON.parse(out);
        resolve({ hits: r.hits.filter(h => h.text).map(h => ({ ...h, text: clip(h.text) })) });
      } catch (e) { resolve({ hits: [], note: 'bad output: ' + e.message }); }
    });
    p.stdin.end(JSON.stringify({ db: c.db, collection: c.collection, ollama: c.ollama, query, n, sources }));
  });
}

function clip(s) {
  s = String(s).replace(/\s+\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
  return s.length > MAX_CHARS ? s.slice(0, MAX_CHARS) + ' …' : s;
}

module.exports = { find, DEFAULTS };
