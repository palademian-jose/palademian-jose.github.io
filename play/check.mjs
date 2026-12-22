/* Do the browser versions still answer like the projects themselves?
     node play/check.mjs path/to/scotland-nhs-nearby path/to/docs-rag                     */
import { readFileSync } from 'node:fs';
import { createNhs } from './nhs.js';
import { createDocs, bucketOf } from './docs.js';
import { METRICS, judge } from './gate.js';

const [nhsRepo, docsRepo] = process.argv.slice(2);
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const lines = (path) => readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const here = (name) => new URL(name, import.meta.url);
let bad = 0;
const fail = (...what) => { bad++; console.log('DIFFERENT', ...what); };

// NHS Nearby: same score as the project's report on every one of its test questions
const nhs = createNhs(json(here('nhs.json')));
const report = new Map(json(nhsRepo + '/reports/eval.json').cases.map((c) => [c.id, c.scores]));
const golden = lines(nhsRepo + '/evals/golden/queries.jsonl');
for (const { id, input, expected } of golden) {
  const r = nhs.ask(input.question, undefined,
    input.lat === undefined ? null : { lat: input.lat, lon: input.lon, label: 'your location' });
  const same = (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase();
  const intent = expected.in_scope
    ? r.intent.inScope && r.intent.category === expected.category && same(r.intent.place, expected.place) && r.intent.limit === expected.limit
    : !r.intent.inScope;
  const scores = { intent: +intent, refusal: +(r.refused === !expected.in_scope) };
  if (expected.top1_id) scores.top1 = +(r.rows[0]?.id === expected.top1_id);
  if (expected.in_scope && !r.refused && r.rows.length) scores.grounded = +r.verified;
  for (const k of Object.keys(scores)) if (scores[k] !== report.get(id)[k]) fail('nhs', id, k, input.question, r.answer);
}
console.log('NHS Nearby:', golden.length, 'questions');

// Docs RAG: the same words, sources and refusals as the project's recorded run
const docs = createDocs(json(here('docs.json')));
const questions = new Map([...lines(docsRepo + '/evals/golden/questions.jsonl'), ...lines(docsRepo + '/evals/golden/handwritten.jsonl')]
  .map((q) => [q.id, q.input.question]));
const recorded = json(docsRepo + '/reports/baseline.json').cases;
for (const c of recorded) {
  const r = docs.ask(questions.get(c.id));
  if (r.answer !== c.answer || r.refused !== c.refused) fail('docs', c.id, '\n  theirs:', c.answer, '\n  ours:  ', r.answer);
}
console.log('Docs RAG:', recorded.length, 'questions');
for (const [w, b] of Object.entries(json(here('docs.json')).buckets)) if (bucketOf(w) !== b) { fail('bucket', w); break; }

// The gate: two violations for the README's candidate, none for its baseline
const failing = METRICS.filter((m) => judge(m, m.candidate).length).map((m) => m.name).join();
if (failing !== 'faithfulness,exact_match' || METRICS.some((m) => judge(m, m.baseline).length)) fail('gate', failing);

console.log(bad ? bad + ' differences' : 'all the same');
process.exit(bad ? 1 : 0);
