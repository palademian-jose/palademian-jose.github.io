/* Docs RAG, offline mode, in the browser.
   A port of the project's pipeline: BM25 and hashed-word vectors, joined by reciprocal rank
   fusion, reranked by word overlap, then an answer made of whole sentences from the pages, each
   with its source. Checked against the project's 222 test questions: see check.mjs. */

const STOP = new Set(('a an the and or but if then else of for to in on at by with from as into through under until up ' +
  'about above after again against before below between both down during each few further off once only other out ' +
  'over own same some such than too very so nor not no ' +
  'it its this that these those there here he her hers him his i me my myself our ours she their theirs them they ' +
  'we you your yours all any most more ' +
  'is are was were be been being am do does did done doing can could should would may might must shall will had has ' +
  'have having says say said ' +
  'what which who whom whose when where why how because just s t page handbook section according').split(' '));
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const DIM = 256;
const REFUSAL = 'I could not find this in the documentation.';

export function words(text) {
  const out = [];
  for (let t of text.toLowerCase().match(/[a-z0-9]+(?:[-'][a-z0-9]+)*/g) || []) {
    if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);
    if (t.length > 1 && !STOP.has(t)) out.push(t);
  }
  return out;
}
function overlap(query, text) {   // share of distinct query words found in the text
  const q = new Set(query);
  if (!q.size) return 0;
  const d = text instanceof Set ? text : new Set(text);
  let hit = 0;
  for (const t of q) if (d.has(t)) hit++;
  return hit / q.size;
}
function sentences(text) {
  const units = [];
  let paragraph = [], fence = false, item = false;
  const flush = () => {
    if (paragraph.length) {
      units.push(...paragraph.join(' ').split(/(?<=[.!?])\s+(?=[A-Z0-9`"'(\[])/).map((s) => s.trim()).filter(Boolean));
      paragraph = [];
    }
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('```')) { fence = !fence; flush(); item = false; continue; }
    if (fence) continue;
    if (/^[-|: ]*$/.test(line)) { flush(); item = false; continue; }
    if (/^(- |\* |\|)/.test(line) || /^\d+\.\s/.test(line)) {
      flush();
      const unit = line.replace(/^\|+|\|+$/g, '').trim().replace(/^[-* ]+/, '').trim().replace(/^\d+\.\s+/, '');
      if (unit) { units.push(unit); item = true; }
      continue;
    }
    if (HEADING.test(line)) { flush(); item = false; continue; }
    if (item && /^[ \t]/.test(raw) && units.length) { units[units.length - 1] += ' ' + line; continue; }
    item = false;
    paragraph.push(line);
  }
  flush();
  return units;
}

/* BLAKE2b with an 8-byte digest: the bucket of a word the handbook does not have.
   Buckets of its own words come ready with the data. */
const MASK = (1n << 64n) - 1n;
const IV = [0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n];
const SIGMA = ['0123456789abcdef', 'ea489fd61c02b753', 'b8c052fdae367194', '7931dcbe265a40f8', '905724afe1bc683d',
  '2c6a0b834d75fe19', 'c51fed4a0763928b', 'db7ec13950f4862a', '6fe9b308c2d714a5', 'a2847615fb9e3cd0'];
const MIX = ['048c', '159d', '26ae', '37bf', '05af', '16bc', '278d', '349e'].map((s) => [...s].map((c) => parseInt(c, 16)));
const rotate = (x, n) => ((x >> n) | (x << (64n - n))) & MASK;

export function bucketOf(word) {
  const bytes = new Uint8Array(128);
  const input = new TextEncoder().encode(word.slice(0, 120));
  bytes.set(input);
  const m = [];
  for (let i = 0; i < 16; i++) {
    let x = 0n;
    for (let b = 7; b >= 0; b--) x = (x << 8n) | BigInt(bytes[i * 8 + b]);
    m.push(x);
  }
  const h0 = IV[0] ^ 0x01010008n;
  const v = [h0, ...IV.slice(1), ...IV];
  v[12] ^= BigInt(input.length);
  v[14] ^= MASK;
  for (let round = 0; round < 12; round++) {
    const order = SIGMA[round % 10];
    MIX.forEach(([a, b, c, d], n) => {
      v[a] = (v[a] + v[b] + m[parseInt(order[2 * n], 16)]) & MASK;
      v[d] = rotate(v[d] ^ v[a], 32n);
      v[c] = (v[c] + v[d]) & MASK;
      v[b] = rotate(v[b] ^ v[c], 24n);
      v[a] = (v[a] + v[b] + m[parseInt(order[2 * n + 1], 16)]) & MASK;
      v[d] = rotate(v[d] ^ v[a], 16n);
      v[c] = (v[c] + v[d]) & MASK;
      v[b] = rotate(v[b] ^ v[c], 63n);
    });
  }
  let digest = h0 ^ v[0] ^ v[8], value = 0n;
  for (let b = 0; b < 8; b++) { value = (value << 8n) | (digest & 255n); digest >>= 8n; }
  return (Number((value >> 1n) % BigInt(DIM)) + 1) * (value & 1n ? 1 : -1);
}

/* ---------- The service ---------- */
export function createDocs(data) {
  const chunks = data.chunks.map(([id, doc, start, end, heading]) => {
    const { path, title, lines } = data.docs[doc];
    const text = lines.slice(start - 1, end).join('\n');
    const indexed = (heading ? title + ' > ' + heading : title) + '\n' + text;
    return { id, doc, path, title, start, end, text, indexed, words: words(indexed) };
  });
  const byId = new Map(chunks.map((c) => [c.id, c]));

  // BM25 Okapi, as in rank_bm25: k1 1.5, b 0.75, negative weights raised to a quarter of the mean
  const average = chunks.reduce((n, c) => n + c.words.length, 0) / chunks.length;
  const seenIn = new Map();
  for (const c of chunks) {
    c.count = new Map();
    for (const w of c.words) c.count.set(w, (c.count.get(w) || 0) + 1);
    for (const w of c.count.keys()) seenIn.set(w, (seenIn.get(w) || 0) + 1);
    c.vector = embed(c.count);
  }
  const idf = new Map([...seenIn].map(([w, n]) => [w, Math.log(chunks.length - n + 0.5) - Math.log(n + 0.5)]));
  const floor = 0.25 * [...idf.values()].reduce((a, b) => a + b, 0) / idf.size;
  for (const [w, x] of idf) if (x < 0) idf.set(w, floor);

  function embed(count) {
    const v = new Float32Array(DIM);
    for (const [w, n] of count) {
      const b = Object.hasOwn(data.buckets, w) ? data.buckets[w] : bucketOf(w);
      v[Math.abs(b) - 1] += Math.sign(b) * Math.log1p(n);
    }
    const length = Math.hypot(...v) || 1;
    return v.map((x) => x / length);
  }

  const ranked = (score) => chunks.map((c, n) => [c, score(c), n]).sort((x, y) => y[1] - x[1] || x[2] - y[2]).slice(0, 50);

  function keyword(q) {
    return ranked((c) => q.reduce((sum, w) => {
      const f = c.count.get(w) || 0;
      return sum + (idf.get(w) || 0) * (f * 2.5 / (f + 1.5 * (0.25 + 0.75 * c.words.length / average)));
    }, 0)).filter((r) => r[1] > 0).map((r) => r[0]);
  }
  function vector(q) {
    const count = new Map();
    for (const w of q) count.set(w, (count.get(w) || 0) + 1);
    const v = embed(count);
    return ranked((c) => { let s = 0; for (let i = 0; i < DIM; i++) s += c.vector[i] * v[i]; return s; }).map((r) => r[0]);
  }
  function fuse(lists) {
    const score = new Map();
    for (const list of lists) list.forEach((c, n) => score.set(c.id, (score.get(c.id) || 0) + 1 / (61 + n)));
    return [...score].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 50).map(([id]) => byId.get(id));
  }
  function rerank(q, candidates) {
    return candidates.map((c) => {
      const units = sentences(c.indexed).map((s) => overlap(q, words(s)));
      return { chunk: c, score: q.length ? 0.7 * overlap(q, c.words) + 0.3 * Math.max(0, ...units) : 0 };
    }).sort((x, y) => y.score - x.score || (x.chunk.id < y.chunk.id ? -1 : 1)).slice(0, 5);
  }

  function generate(q, context) {
    if (!q.length) return null;
    const options = [];
    for (const { chunk } of context) {
      const text = chunk.text.trim();
      const whole = overlap(q, words(text));
      for (const sentence of sentences(text)) {
        options.push({ chunk, sentence, score: 0.65 * overlap(q, words(sentence)) + 0.35 * whole });
      }
    }
    const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    options.sort((x, y) => y.score - x.score || order(x.chunk.id, y.chunk.id) || order(x.sentence, y.sentence));
    if (!options.length || options[0].score < 0.34) return null;
    const least = Math.max(0.34, options[0].score * 0.8);
    const chosen = [];
    for (const o of options) {
      if (o.score < least || chosen.length === 3) break;
      if (chosen.some((c) => c.sentence === o.sentence)) continue;
      chosen.push(o);
    }
    return chosen.map(({ chunk, sentence }) => {
      const text = sentence.trimEnd().replace(/[:;,]+$/, '').replace(/[ \t]{2,}/g, ' ');
      return { chunk, text: /[.!?]$/.test(text) ? text : text + '.' };
    });
  }

  // `step(name, fn)` runs one stage; the page passes one that also times it
  function ask(question, step = (name, fn) => fn()) {
    const q = words(question);
    const byWord = step('bm25', () => (q.length ? keyword(q) : []));
    const byVector = step('vectors', () => vector(q));
    const candidates = step('fuse', () => fuse([byVector, byWord]));
    const context = step('rerank', () => rerank(q, candidates));
    const confidence = context.length ? context[0].score : 0;
    const parts = confidence < 0.15 ? null : step('answer', () => generate(q, context));
    return {
      context, confidence, refused: !parts, parts: parts || [],
      answer: parts ? parts.map((p) => `${p.text} [${p.chunk.id}]`).join(' ') : REFUSAL
    };
  }

  return { ask, docs: data.docs, chunks };
}
