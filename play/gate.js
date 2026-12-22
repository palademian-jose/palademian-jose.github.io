/* LLM EvalOps, the CI gate (evalkit/gate.py), with the RAG example from the project's README. */

export const CASES = 36;
export const METRICS = [
  { name: 'faithfulness', says: 'Answers supported by the documents', baseline: 1, candidate: 0.714, rule: { min: 0.85, maxDrop: 0.05 }, top: 1 },
  { name: 'recall_at_5', says: 'Right page among the first five', baseline: 1, candidate: 1, rule: { min: 0.8, maxDrop: 0.05 }, top: 1 },
  { name: 'answer_relevance', says: 'Answers that address the question', baseline: 0.944, candidate: 0.944, rule: { min: 0.8, maxDrop: 0.1 }, top: 1 },
  { name: 'exact_match', says: 'Answers identical to the expected one', baseline: 0.861, candidate: 0.667, rule: { maxDrop: 0.1 }, top: 1 },
  { name: 'cost_usd_per_case', says: 'Cost of one question, in dollars', baseline: 0.001, candidate: 0.001, rule: { maxIncrease: 0.002 }, top: 0.005 }
];

const EPS = 1e-9;

export function describe({ min, maxDrop, maxIncrease }) {
  return [min !== undefined && `at least ${min}`, maxDrop !== undefined && `may drop ${maxDrop}`,
    maxIncrease !== undefined && `may rise ${maxIncrease}`].filter(Boolean).join(', ');
}

// Where the metric starts to fail: below this value, or above it for cost
export function limit({ baseline, rule }) {
  if (rule.maxIncrease !== undefined) return baseline + rule.maxIncrease;
  return Math.max(rule.min ?? 0, baseline - rule.maxDrop);
}

export function judge({ baseline, rule }, value) {
  const reasons = [];
  if (rule.min !== undefined && value + EPS < rule.min) reasons.push(`${value.toFixed(3)} is under the minimum of ${rule.min}`);
  if (rule.maxDrop !== undefined && baseline - value - EPS > rule.maxDrop) reasons.push(`dropped ${(baseline - value).toFixed(3)}, ${rule.maxDrop} is allowed`);
  if (rule.maxIncrease !== undefined && value - baseline - EPS > rule.maxIncrease) reasons.push(`rose ${(value - baseline).toFixed(3)}, ${rule.maxIncrease} is allowed`);
  return reasons;
}
