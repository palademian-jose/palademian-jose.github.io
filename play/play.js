/* The playgrounds: what a visitor sees and touches. Loaded by page.js when the first one is opened.
   The projects' own rules are in nhs.js, docs.js and gate.js, which know nothing about the page. */

const reduced = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- Small helpers ---------- */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === false || v === null) continue;
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== false));
  return el;
}
async function load(name) {
  const answer = await fetch(new URL(name, import.meta.url));
  if (!answer.ok) throw new Error(name + ': HTTP ' + answer.status);
  return answer.json();
}
const ms = (n) => (n < 10 ? n.toFixed(n < 0.1 ? 3 : 2) : Math.round(n)) + ' ms';

// Runs a stage, then repeats it for up to 2 ms: one run is too short for a browser's clock
function stopwatch() {
  const steps = [];
  return {
    steps,
    step(name, fn) {
      const start = performance.now();
      const result = fn();
      let runs = 1;
      while (performance.now() - start < 2 && runs < 500) { fn(); runs++; }
      steps.push([name, (performance.now() - start) / runs]);
      return result;
    }
  };
}

// Each run is drawn the way the projects record it: one bar per stage
function drawTrace(host, steps) {
  const total = steps.reduce((sum, s) => sum + s[1], 0) || 1;
  let at = 0;
  host.replaceChildren(
    h('p', { class: 'run-head' }, h('span', {}, 'This run'), h('span', {}, ms(total))),
    h('ol', {}, steps.map(([name, time], n) => {
      const bar = h('i', { style: `--x:${(at / total * 100).toFixed(2)};--w:${(time / total * 100).toFixed(2)};--d:${n}` });
      at += time;
      return h('li', {}, h('span', {}, name), h('span', { class: 'run-bar', 'aria-hidden': 'true' }, bar), h('span', {}, ms(time)));
    }))
  );
}

function askForm({ id, label, examples, onAsk }) {
  const input = h('input', { id, type: 'text', maxlength: 200, autocomplete: 'off', enterkeyhint: 'search', spellcheck: 'false' });
  const run = (q) => { input.value = q; onAsk(q); };
  const form = h('form', { class: 'ask', onsubmit: (e) => { e.preventDefault(); const q = input.value.trim(); if (q) onAsk(q); else input.focus(); } },
    h('label', { for: id }, label),
    h('div', { class: 'ask-line' }, input, h('button', { type: 'submit' }, 'Ask')),
    h('ul', { class: 'examples', 'aria-label': 'Questions to try' },
      examples.map((q) => h('li', {}, h('button', { type: 'button', onclick: () => run(q) }, q)))));
  return { form, input, run };
}

/* ---------- NHS Nearby: ask, and see it on a map drawn from postcodes ---------- */
async function nhs(host) {
  const [{ createNhs, LABELS }, data] = await Promise.all([import('./nhs.js'), load('nhs.json')]);
  const service = createNhs(data);
  let category = 'pharmacy';

  const answer = h('p', { class: 'answer' });
  const checked = h('p', { class: 'checked' });
  const run = h('div', { class: 'run' });
  const canvas = h('canvas', { role: 'img' });
  const map = createMap(canvas, service);

  function show(result, clock) {
    const parts = result.answer.split(/(\[\d+\])/).map((t) => (/^\[\d+\]$/.test(t) ? h('b', { class: 'cite' }, t.slice(1, -1)) : t));
    answer.replaceChildren(...parts);
    checked.textContent = result.verified ? 'Checked: every distance and source number above matches the data.'
      : result.refused ? 'Refused on purpose. It finds places and leaves advice to the NHS.' : 'No place was guessed.';
    if (result.intent.category) category = result.intent.category;
    map.show(result.from, result.rows, category);
    canvas.setAttribute('aria-label', result.rows.length
      ? `Map of Scotland drawn from postcodes, zoomed in on ${result.rows.length} of the ${LABELS[category][1]} and the place you asked about.`
      : 'Map of Scotland drawn from postcodes.');
    drawTrace(run, clock.steps);
  }
  const { form, input, run: ask } = askForm({
    id: 'ask-nhs', label: 'Ask where the nearest place is',
    examples: ['Where is the closest A&E to Partick?', '3 nearest dentists to Inverness', 'Hospitals near Stirling', 'What should I take for a headache?'],
    onAsk(q) { const clock = stopwatch(); show(service.ask(q, clock.step), clock); }
  });
  canvas.addEventListener('click', (e) => {
    const from = { ...map.at(e.offsetX, e.offsetY), label: 'that point', via: 'map' };
    const clock = stopwatch();
    input.value = '';
    show(service.search(from, { inScope: true, category, limit: 3 }, clock.step), clock);
  });

  host.append(
    h('div', { class: 'pg-main' }, form, h('div', { role: 'status' }, answer, checked), run),
    h('figure', { class: 'map' }, canvas, h('figcaption', {}, 'Every dot is a postcode with an NHS site. Tap the map to search from there.')),
    h('p', { class: 'pg-note' }, 'This is the project’s offline mode running in your browser: rules read the question, not a language model. It knows a sample of 230 places out of 3,442, so the true nearest one may be missing. ' +
      'Contains public sector information licensed under the Open Government Licence v3.0. Postcode positions from postcodes.io.')
  );
  ask('Where is the closest A&E to Partick?');
  return input;
}

function createMap(canvas, service) {
  const ctx = canvas.getContext('2d');
  const squeeze = Math.cos(56.6 * Math.PI / 180);   // a degree east is shorter than a degree north
  const whole = { lat: 57.75, lon: -4.35, span: 6.5 };
  let view = { ...whole }, from = null, rows = [], category = '', w = 0, tall = 0, frame = 0;

  const scale = () => Math.min(tall, w * 1.3) / view.span;
  const x = (lon) => w / 2 + (lon - view.lon) * squeeze * scale();
  const y = (lat) => tall / 2 - (lat - view.lat) * scale();

  function draw() {
    if (!w) return;
    ctx.clearRect(0, 0, w, tall);
    const zoom = whole.span / view.span;
    const dot = Math.min(4, 1.9 + Math.log2(zoom) * 0.3);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    for (const [lat, lon] of service.points) ctx.fillRect(x(lon) - dot / 2, y(lat) - dot / 2, dot, dot);
    ctx.fillStyle = '#ffffff';
    for (const p of service.places) if (p.category === category) ctx.fillRect(x(p.lon) - 3.5, y(p.lat) - 3.5, 7, 7);
    if (!from) return;
    const ox = x(from.lon), oy = y(from.lat);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    for (const p of rows) { ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(x(p.lon), y(p.lat)); ctx.stroke(); }
    ctx.fillStyle = '#1d3fd1';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(ox, oy, 8, 0, 7); ctx.fill(); ctx.stroke();
    ctx.font = '700 14px Archivo, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    [...rows].reverse().forEach((p, n) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(x(p.lon) - 12, y(p.lat) - 12, 24, 24);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(rows.length - n, x(p.lon), y(p.lat) + 1);
    });
  }
  function fit() {
    if (!from || !rows.length) return { ...whole };
    const all = [from, ...rows];
    const range = (k) => { const v = all.map((p) => p[k]); return [Math.min(...v), Math.max(...v)]; };
    const [s, n] = range('lat'), [a, b] = range('lon');
    return { lat: (s + n) / 2, lon: (a + b) / 2, span: Math.max(0.09, (n - s) * 1.6, (b - a) * squeeze * 1.9) };
  }
  function show(...next) {
    [from, rows, category] = next;
    cancelAnimationFrame(frame);
    const start = { ...view }, end = fit();
    if (reduced.matches || !w) { view = end; draw(); return; }
    const t0 = performance.now();
    (function tick() {
      const p = Math.min(1, (performance.now() - t0) / 700);
      const e = p < 0.5 ? 4 * p ** 3 : 1 - (2 - 2 * p) ** 3 / 2;
      const span = start.span * (end.span / start.span) ** e;
      const slide = Math.abs(start.span - end.span) < 1e-6 ? e : (start.span - span) / (start.span - end.span);
      view = { span, lat: start.lat + (end.lat - start.lat) * slide, lon: start.lon + (end.lon - start.lon) * slide };
      draw();
      if (p < 1) frame = requestAnimationFrame(tick);
    })();
  }
  new ResizeObserver(() => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    w = canvas.clientWidth; tall = canvas.clientHeight;
    if (!w) return;
    canvas.width = w * dpr; canvas.height = tall * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }).observe(canvas);
  return { show, at: (px, py) => ({ lon: view.lon + (px - w / 2) / squeeze / scale(), lat: view.lat - (py - tall / 2) / scale() }) };
}

/* ---------- Docs RAG: an answer, and the exact lines it came from ---------- */
async function docs(host) {
  const [{ createDocs }, data] = await Promise.all([import('./docs.js'), load('docs.json')]);
  const service = createDocs(data);

  const answer = h('p', { class: 'answer' });
  const checked = h('p', { class: 'checked' });
  const run = h('div', { class: 'run' });
  const found = h('ol', { class: 'found' });
  const pageName = h('p', { class: 'page-name' });
  const page = h('ol', { class: 'page-lines', tabindex: '0', 'aria-label': 'Source page' });

  // `code` in the handbook's text
  const inline = (text) => text.split(/`([^`]+)`/).map((t, n) => (n % 2 ? h('code', {}, t) : t));

  function openPage(chunk) {
    pageName.replaceChildren(h('b', {}, chunk.title), ` ${chunk.path}, lines ${chunk.start} to ${chunk.end}`);
    page.replaceChildren(...service.docs[chunk.doc].lines.map((line, n) =>
      h('li', { class: n + 1 >= chunk.start && n + 1 <= chunk.end ? 'cited' : false }, line || ' ')));
    const first = page.children[chunk.start - 1];
    page.scrollTop = first.offsetTop - 24;
    for (const b of host.querySelectorAll('[data-chunk]')) b.setAttribute('aria-pressed', String(b.dataset.chunk === chunk.id));
  }
  const opener = (chunk, props, ...children) =>
    h('button', { type: 'button', 'data-chunk': chunk.id, 'aria-pressed': 'false', onclick: () => openPage(chunk), ...props }, ...children);

  const { form, input, run: ask } = askForm({
    id: 'ask-docs', label: 'Ask the handbook',
    examples: ['How long does the canary receive traffic?', 'How much is the learning budget?', 'When is there a deploy freeze?', 'Who won the World Cup?'],
    onAsk(q) {
      const clock = stopwatch();
      const r = service.ask(q, clock.step);
      const sources = [...new Set(r.parts.map((p) => p.chunk))];
      answer.replaceChildren(...(r.refused ? [r.answer] : r.parts.flatMap((p) => {
        const n = sources.indexOf(p.chunk) + 1;
        return [...inline(p.text), ' ', opener(p.chunk, { class: 'cite', 'aria-label': `Source ${n}: ${p.chunk.title}, lines ${p.chunk.start} to ${p.chunk.end}` }, String(n)), ' '];
      })));
      checked.textContent = !r.refused ? 'Select a number to see the lines it came from.'
        : r.confidence < 0.15 ? `Refused on purpose. The best passage scored ${r.confidence.toFixed(2)}, and it needs 0.15 before it answers.`
          : 'Refused on purpose. No sentence in the best passages matched the question well enough.';
      found.replaceChildren(...r.context.map(({ chunk, score }) => h('li', {},
        opener(chunk, { style: `--w:${score.toFixed(3)}` }, h('span', {}, chunk.title), h('span', {}, score.toFixed(2))))));
      if (r.context.length) openPage(sources[0] || r.context[0].chunk);
      drawTrace(run, clock.steps);
    }
  });

  host.append(
    h('div', { class: 'pg-main' }, form, h('div', { role: 'status' }, answer, checked),
      h('div', { class: 'found-box' }, h('p', { class: 'small-head' }, 'Best passages, scored by shared words'), found), run),
    h('div', { class: 'page' }, pageName, page),
    h('p', { class: 'pg-note' }, 'This is the project’s offline mode running in your browser: search and citations are the real pipeline, and whole sentences stand in for a language model’s answer. ' +
      'The 40-page handbook describes a made-up company, Larkspur Systems.')
  );
  ask('How long does the canary receive traffic?');
  return input;
}

/* ---------- LLM EvalOps: move the scores, watch the build stop ---------- */
async function gate(host) {
  const { METRICS, CASES, judge, limit, describe } = await import('./gate.js');
  const values = METRICS.map((m) => m.candidate);
  const verdict = h('p', { class: 'verdict' });
  const meaning = h('p', { class: 'meaning' });
  const show = (n) => n.toFixed(3);

  const rows = METRICS.map((m, n) => {
    const at = (v) => (v / m.top * 100).toFixed(1) + '%';
    const value = h('output', { for: 'gate-' + n });
    const status = h('b', {});
    const reason = h('span', { class: 'reason' });
    const slider = h('input', {
      id: 'gate-' + n, type: 'range', min: 0, max: m.top, step: m.top / 1000,
      oninput: () => { values[n] = +slider.value; update(); }
    });
    const row = h('li', { style: `--base:${at(m.baseline)};--limit:${at(limit(m))}`, class: m.rule.maxIncrease ? 'low-is-good' : false },
      h('label', { for: 'gate-' + n }, m.says, h('code', {}, m.name)),
      h('span', { class: 'track' }, slider),
      h('span', { class: 'numbers' }, `${show(m.baseline)} before, `, value, ' now'),
      h('span', { class: 'rule' }, describe(m.rule)), h('span', { class: 'status' }, status, reason));
    return {
      row, update() {
        const reasons = judge(m, values[n]);
        slider.value = values[n];
        slider.style.setProperty('--v', at(values[n]));
        value.textContent = show(values[n]);
        status.textContent = reasons.length ? 'Fail' : 'Pass';
        reason.textContent = reasons.length ? reasons.join('; ') : '';
        row.classList.toggle('fails', reasons.length > 0);
        return reasons.length > 0;
      }
    };
  });
  function update() {
    const broken = rows.filter((r) => r.update()).length;
    const text = broken ? 'Gate failed' : 'Gate passed';
    if (verdict.textContent !== text) verdict.textContent = text;
    const more = broken ? `${broken} of ${METRICS.length} metrics broke a rule, so the build stops with exit code 1.` : 'Exit code 0. The change can be merged.';
    if (meaning.textContent !== more) meaning.textContent = more;
    host.classList.toggle('stopped', broken > 0);
  }
  const set = (key) => () => { METRICS.forEach((m, n) => { values[n] = m[key]; }); update(); };

  const first = h('button', { type: 'button', onclick: set('candidate') }, 'The worse version');
  host.append(
    h('div', { class: 'gate-top' }, h('div', { role: 'status' }, verdict, meaning),
      h('div', { class: 'gate-set' }, first, h('button', { type: 'button', onclick: set('baseline') }, 'Same as before'))),
    h('ul', { class: 'gate' }, rows.map((r) => r.row)),
    h('p', { class: 'pg-note' }, `The rules and starting scores are the project’s own example: ${CASES} test questions, before and after a change that made answers worse on purpose. ` +
      'Drag a score. The tall mark is where it was before, and the short one is where it starts to fail.')
  );
  update();
  return rows[0].row.querySelector('input');
}

/* ---------- Trace Explorer: the real app, in place of its screenshot ---------- */
async function trace(host) {
  const frame = h('iframe', { title: 'Trace Explorer, running with its sample file', src: '/trace-explorer/?src=/trace-explorer/samples/baseline.jsonl', allow: 'clipboard-write' });
  const wait = h('p', { class: 'wait', role: 'status' }, 'Opening Trace Explorer…');
  frame.addEventListener('load', () => wait.remove(), { once: true });
  host.append(wait, frame);
  return frame;
}

export async function open(name, host) {
  if (!document.getElementById('play-css')) {
    await new Promise((done, fail) => document.head.append(
      h('link', { id: 'play-css', rel: 'stylesheet', href: new URL('play.css', import.meta.url).href, onload: done, onerror: fail })));
  }
  return { nhs, docs, gate, trace }[name](host);
}
