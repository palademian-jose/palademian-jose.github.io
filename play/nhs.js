/* NHS Nearby Scotland, offline mode, in the browser.
   A port of the project's own rules (intent.py, places.py, answer.py and the distance query),
   checked against its 40 test questions: see check.mjs. No language model is involved. */

export const LABELS = {
  gp: ['GP practice', 'GP practices'],
  pharmacy: ['pharmacy', 'pharmacies'],
  dentist: ['dental practice', 'dental practices'],
  hospital: ['hospital', 'hospitals'],
  ae: ['A&E department', 'A&E departments']
};

const REFUSAL = 'I can only help you find NHS GP practices, pharmacies, dental practices, hospitals and A&E ' +
  'departments in Scotland, and I cannot give medical advice. For urgent medical help call ' +
  'NHS 24 on 111, or 999 in an emergency.';
const NEED_LOCATION = 'Tell me where to search from: add a postcode or a town to your question.';

/* ---------- Reading the question ---------- */
const POSTCODE = /\b([A-Z]{1,2}[0-9][A-Z0-9]?)\s*([0-9][A-Z]{2})\b/i;
const ADVICE = new RegExp('\\b(medication|medicine|medicines|drug|drugs|pill|pills|tablet|tablets|dose|dosage|' +
  'symptom|symptoms|diagnos\\w*|treat|treatment|cure|prescri\\w*|side effects?|' +
  'should i take|can i take|how (?:do|can) i (?:treat|cure|stop|get rid)|' +
  'opening hours|open on|open at|waiting times?|how long)\\b', 'i');
const CATEGORIES = [
  ['ae', /(\ba\s*&\s*e\b|\ba and e\b|accident\s*(?:and|&)\s*emergency|emergency (?:department|room)|\bcasualty\b|\ber\b)/i],
  ['pharmacy', /\b(pharmac\w*|chemists?|dispensar\w*)\b/i],
  ['dentist', /\b(dentists?|dental|dentistry)\b/i],
  ['gp', /\b(gps?|doctors?|general practi\w*|surgery|surgeries|medical (?:centre|center)|health (?:centre|center))\b/i],
  ['hospital', /\b(hospitals?|infirmary|infirmaries)\b/i]
];
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10 };
const PREPOSITION = /\b(?:near|nearest to|closest to|close to|next to|around|in|to|from|at|by)\s+([^?.!,;]+)/gi;
const TRAILING = /\s+(?:please|now|tonight|today|tomorrow|thanks|thank you|open|that|which|with|for)\b.*$/i;
const HERE = new Set(['me', 'here', 'my location', 'my position', 'my house', 'my home', 'where i am', 'us']);
const PLURAL = /\b(gps|pharmacies|chemists|dentists|hospitals|doctors|surgeries)\b/i;

function findPostcode(text) {
  const m = POSTCODE.exec(text);
  return m ? m[1].toUpperCase() + ' ' + m[2].toUpperCase() : null;
}
function norm(text) {
  return text.toLowerCase().replace(/[^a-z0-9&' ]+/g, ' ').trim().replace(/^the /, '').replace(/\s+/g, ' ').trim();
}
function title(text) {
  return text.replace(/[a-z]+/gi, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}
const upTo10 = (n) => Math.max(1, Math.min(10, n));

function limitOf(text) {
  let m = /\b(\d{1,2})\s+(?:nearest|closest|best)\b|\b(?:nearest|closest|top)\s+(\d{1,2})\b/i.exec(text);
  if (m) return upTo10(parseInt(m[1] || m[2], 10));
  m = /\b(one|two|three|four|five|six|ten)\s+(?:nearest|closest)\b/i.exec(text);
  if (m) return WORDS[m[1].toLowerCase()];
  m = /\b(\d{1,2})\s+(?:gps|pharmacies|dentists|hospitals|chemists|a\s*&\s*e)/i.exec(text);
  if (m) return upTo10(parseInt(m[1], 10));
  if (PLURAL.test(text)) return 3;
  return /\b(?:nearest|closest)\b/i.test(text) ? 1 : 3;
}

/* ---------- The service ---------- */
export function createNhs(data) {
  const places = data.places.map(([id, category, name, address, postcode, lat, lon]) =>
    ({ id, category, name, address, postcode, lat, lon }));
  const gazetteer = new Map(Object.entries(data.gazetteer).map(([k, v]) => [norm(k), v]));
  const districts = new Map();
  for (const [postcode, at] of Object.entries(data.postcodes)) {
    const d = postcode.split(' ')[0];
    if (!districts.has(d)) districts.set(d, []);
    districts.get(d).push(at);
  }

  function townIn(text) {   // the longest known name that appears as whole words
    const t = ' ' + norm(text) + ' ';
    let best = null;
    for (const name of gazetteer.keys()) {
      if (t.includes(' ' + name + ' ') && (best === null || name.length > best.length)) best = name;
    }
    return best;
  }

  function placeIn(text) {
    const postcode = findPostcode(text);
    if (postcode) return postcode;
    const town = townIn(text);
    if (town) return title(town);
    let last = null;
    for (const m of text.matchAll(PREPOSITION)) {
      const candidate = m[1].replace(TRAILING, '').replace(/^[ '"]+|[ '"]+$/g, '');
      if (candidate && !HERE.has(candidate.toLowerCase())) last = candidate;
    }
    return last;
  }

  function parse(question) {
    const hit = ADVICE.test(question) ? null : CATEGORIES.find(([, pattern]) => pattern.test(question));
    if (!hit) return { inScope: false, category: null, place: null, limit: 1 };
    return { inScope: true, category: hit[0], place: placeIn(question), limit: limitOf(question) };
  }

  function resolve(place) {
    const postcode = findPostcode(place);
    if (postcode) {
      const at = data.postcodes[postcode];
      if (at) return { lat: at[0], lon: at[1], label: postcode, via: 'postcode' };
      const near = districts.get(postcode.split(' ')[0]);
      if (!near) return null;
      const mean = (n) => near.reduce((sum, p) => sum + p[n], 0) / near.length;
      return { lat: mean(0), lon: mean(1), label: postcode + ' (approximate)', via: 'postcode district' };
    }
    const town = gazetteer.has(norm(place)) ? norm(place) : townIn(place);
    if (!town) return null;
    const at = gazetteer.get(town);
    return { lat: at[0], lon: at[1], label: title(town), via: 'place name' };
  }

  function nearby(lat, lon, category, limit) {
    const rad = Math.PI / 180;
    return places.filter((p) => p.category === category).map((p) => {
      const a = Math.sin((p.lat - lat) * rad / 2) ** 2 +
        Math.cos(lat * rad) * Math.cos(p.lat * rad) * Math.sin((p.lon - lon) * rad / 2) ** 2;
      return { ...p, exact: 2 * 6371.0088 * Math.asin(Math.sqrt(a)) };
    }).sort((x, y) => x.exact - y.exact || (x.id < y.id ? -1 : 1)).slice(0, limit)
      .map(({ exact, ...p }) => ({ ...p, km: Math.round(exact * 1000) / 1000 }));
  }

  function compose(category, label, rows) {
    const [one, many] = LABELS[category];
    if (!rows.length) return `I found no ${many} near ${label} in the NHS Scotland data.`;
    const at = (r) => `${r.name} (${r.postcode}), ${r.km.toFixed(1)} km`;
    if (rows.length === 1) return `The nearest ${one} to ${label} is ${at(rows[0])} away [1].`;
    return `The ${rows.length} nearest ${many} to ${label} are: ` + rows.map((r, i) => `${at(r)} [${i + 1}]`).join('; ') + '.';
  }

  // Every citation must point at a row, and every distance must be one of the rows' distances
  function verify(answer, rows) {
    const cites = [...answer.matchAll(/\[(\d+)\]/g)].map((m) => +m[1]);
    if (!rows.length) return !cites.length;
    const allowed = new Set(rows.map((r) => r.km.toFixed(1)));
    return cites.length > 0 && cites.every((c) => c >= 1 && c <= rows.length) &&
      [...answer.matchAll(/(\d+(?:\.\d+)?)\s*km/g)].every((m) => allowed.has(m[1]));
  }

  // `step(name, fn)` runs one stage; the page passes one that also times it
  function ask(question, step = (name, fn) => fn(), here = null) {
    const intent = step('parse_intent', () => parse(question));
    const out = { intent, refused: false, from: null, rows: [], verified: null };
    if (!intent.inScope) return { ...out, refused: true, answer: REFUSAL };
    const from = step('resolve_place', () => (intent.place ? resolve(intent.place) : here));
    if (!from) {
      return {
        ...out, answer: intent.place
          ? `I could not find '${intent.place}'. Try a full postcode such as EH8 9YL, or the name of a Scottish town or area.`
          : NEED_LOCATION
      };
    }
    return search(from, intent, step, out);
  }
  function search(from, intent, step = (name, fn) => fn(), out = { refused: false, intent }) {
    const rows = step('nearby_query', () => nearby(from.lat, from.lon, intent.category, intent.limit));
    const answer = step('compose_answer', () => compose(intent.category, from.label, rows));
    const verified = step('verify', () => verify(answer, rows));
    return { ...out, from, rows, answer, verified };
  }

  return { ask, search, places, points: Object.values(data.postcodes) };
}
