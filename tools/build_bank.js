// Merge extracted banks into one normalized, de-duplicated bank for the reviewer app.
// Usage: node build_bank.js <raw.json> <outDir>
const fs = require('fs');
const path = require('path');
const [, , rawPath, outDir] = process.argv;
const r = JSON.parse(fs.readFileSync(rawPath, 'utf8'));

const MODULES = {
  1: 'Course Introduction',
  2: 'The DevNet Developer Environment',
  3: 'Software Development and Design',
  4: 'Understanding and Using APIs',
  5: 'Network Fundamentals',
  6: 'Application Deployment and Security',
  7: 'Infrastructure and Automation',
  8: 'Cisco Platforms and Development',
};
const PART_TO_MOD = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8 };

function moduleOf(label) {
  let m = /^Module (\d)/.exec(label);
  if (m) return +m[1];
  m = /^(?:DevNet Associate )?(\d)\.\d/.exec(label);
  if (m) return +m[1];
  return 0; // mixed (finals / assessments)
}

function deckOf(label) {
  if (label === 'Course Final') return { id: 'final', name: 'Course Final Exam' };
  if (label === 'Practice Final') return { id: 'practice', name: 'Practice Final Exam' };
  if (/^Module \d$/.test(label)) return { id: 'modexam' + moduleOf(label), name: label + ' Exam' };
  if (/Quiz/.test(label)) return { id: 'modquiz' + moduleOf(label), name: 'Module ' + moduleOf(label) + ' Quiz' };
  if (/Assessment/.test(label)) return { id: label.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: label };
  return { id: 'other', name: label };
}

const norm = (s) => String(s).toLowerCase().replace(/```/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const stripNum = (s) => String(s).replace(/^\s*\d+\.\s+/, '');

const out = [];
const seen = new Map();
const dupes = [];

const aliases = {}; // merged id -> surviving id
const byStem = new Map(); // normalized stem -> questions with that stem
const correctKey = (q) => (q.type === 'match' ? q.pairs.map((p) => norm(p.left + ' ' + p.right)) : q.answer.map((i) => norm(q.options[i]))).sort().join('|');
function optionOverlap(a, b) {
  const A = new Set((a.options || a.pairs.map((p) => p.right)).map(norm));
  const B = (b.options || b.pairs.map((p) => p.right)).map(norm);
  return B.filter((x) => A.has(x)).length / Math.max(A.size, B.length);
}

function add(q) {
  const key = norm(q.q) + '|' + (q.options || q.pairs.map((p) => p.left)).map(norm).sort().join('|');
  // Near-duplicate: same stem, same correct answer, >= 75% shared options (typo fixes, one extra distractor).
  const near =
    !seen.has(key) &&
    (byStem.get(norm(q.q)) || []).find((p) => p.type === q.type && correctKey(p) === correctKey(q) && optionOverlap(p, q) >= 0.75);
  if (seen.has(key) || near) {
    const prev = seen.get(key) || near;
    aliases[q.id] = prev.id; // lets the app move saved progress if an id gets merged in a later rebuild
    prev.sources.push(...q.sources);
    if (!prev.explanation && q.explanation) prev.explanation = q.explanation;
    if (!prev.mod && q.mod) prev.mod = q.mod;
    dupes.push(q.sources[0].deck);
    return;
  }
  seen.set(key, q);
  byStem.set(norm(q.q), (byStem.get(norm(q.q)) || []).concat(q));
  out.push(q);
}

const online = [...r.QUESTIONS, ...r.PRACTICE_QUESTIONS, ...r.MODULE_QUIZ_QUESTIONS, ...r.MODULE_EXAM_QUESTIONS];
const assess = r.ASSESSMENT.questions;
const imgOut = path.join(outDir, 'img');
fs.mkdirSync(imgOut, { recursive: true });

for (const q of [...online, ...assess]) {
  const d = deckOf(q.module);
  const item = {
    id: 'o' + q.id,
    type: q.type === 'multi' ? 'multi' : q.type === 'match' ? 'match' : 'single',
    q: stripNum(q.q).trim(),
    mod: moduleOf(q.module),
    explanation: q.explanation || '',
    sources: [{ deck: d.id, deckName: d.name }],
  };
  if (q.exhibit) item.exhibit = q.exhibit;
  if (item.type === 'match') {
    item.pairs = q.pairs;
    if (q.distractors && q.distractors.length) item.distractors = q.distractors;
  } else {
    item.options = q.options;
    item.answer = q.answer;
  }
  const img = r.EMBEDDED_IMAGES[String(q.id)];
  if (img && img.answer) {
    const m = /^data:image\/(\w+);base64,(.*)$/.exec(img.answer);
    const file = 'q' + q.id + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
    fs.writeFileSync(path.join(imgOut, file), Buffer.from(m[2], 'base64'));
    item.answerImg = 'data/img/' + file;
  }
  add(item);
}

// Local single-file reviewers. Id prefixes must stay stable: saved progress is keyed by question id.
const LOCAL_DECKS = {
  'DEVNET_FINALS.html': { prefix: 'l', deck: 'worksheet', deckName: 'Finals Worksheet (MPS)' },
  'DEVNET_FINALS_EVIL_TWIN.html': { prefix: 'e', deck: 'evil-twin', deckName: 'Practice Final (Evil Twin)' },
};
for (const local of r.LOCALS || []) {
  const meta = LOCAL_DECKS[local.file];
  if (!meta) throw new Error('Add ' + local.file + ' to LOCAL_DECKS with a new, unique id prefix');
  local.bank.forEach((q, i) => addLocal(q, i, meta));
}

function addLocal(q, i, meta) {
  const m = /^Part ([A-H])\.[^\n]*\n\n([\s\S]*)$/.exec(q.q);
  let text = m ? m[2] : q.q;
  let exhibit;
  const code = /```[\w+-]*\n?([\s\S]*?)```/.exec(text);
  if (code) {
    exhibit = code[1].replace(/\s+$/, '');
    text = text.replace(code[0], '').trim();
  }
  const item = {
    id: meta.prefix + (i + 1),
    type: Array.isArray(q.a) ? 'multi' : 'single',
    q: text.trim(),
    options: q.c,
    answer: Array.isArray(q.a) ? q.a : [q.a],
    mod: m ? PART_TO_MOD[m[1]] : 0,
    explanation: '',
    sources: [{ deck: meta.deck, deckName: meta.deckName }],
  };
  if (exhibit) item.exhibit = exhibit;
  add(item);
}

// Sanity checks.
const problems = [];
for (const q of out) {
  if (q.type !== 'match') {
    if (!q.options || q.options.length < 2) problems.push(q.id + ' few options');
    if (!q.answer.length || q.answer.some((a) => a < 0 || a >= q.options.length)) problems.push(q.id + ' bad answer');
  } else if (!q.pairs || q.pairs.length < 2) problems.push(q.id + ' few pairs');
}

const decks = {};
for (const q of out) for (const s of q.sources) decks[s.deck] = decks[s.deck] || { id: s.deck, name: s.deckName, count: 0 }, decks[s.deck].count++;
const deckOrder = Object.values(decks).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

const bank = { version: 1, builtAt: new Date().toISOString().slice(0, 10), modules: MODULES, decks: deckOrder, aliases, questions: out };
fs.writeFileSync(path.join(outDir, 'bank.js'), '/* Generated by build_bank.js. Do not edit by hand. */\nwindow.REVIEWER_BANK = ' + JSON.stringify(bank) + ';\n');

console.log('questions', out.length, 'duplicates merged', dupes.length);
console.log('by type', out.reduce((m, q) => ((m[q.type] = (m[q.type] || 0) + 1), m), {}));
console.log('by module', out.reduce((m, q) => ((m[q.mod] = (m[q.mod] || 0) + 1), m), {}));
console.log('decks', deckOrder.map((d) => d.id + ':' + d.count).join(' '));
console.log('dupes from', dupes.reduce((m, d) => ((m[d] = (m[d] || 0) + 1), m), {}));
console.log('problems', problems.length, problems.slice(0, 20));
