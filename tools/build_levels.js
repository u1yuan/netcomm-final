/*
 * Build the Quest Map: split the bank into 8 worlds (one per module) of ~15-question levels.
 *
 *   node tools/build_levels.js [bank.js] [out levels.js]
 *   defaults: data/bank.js -> data/levels.js
 *
 * Questions tagged mod 0 (finals, practice, assessments) are auto-sorted into a module with a
 * TF-IDF centroid classifier trained on the module-tagged questions plus a keyword boost list.
 * Within a world, questions are ordered by a difficulty heuristic and chunked; the hardest chunk is the boss.
 * Run again after every bank rebuild. Never hand-edit data/levels.js.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const bankPath = path.resolve(process.argv[2] || path.join(root, 'data/bank.js'));
const outPath = path.resolve(process.argv[3] || path.join(root, 'data/levels.js'));

global.window = {};
require(bankPath);
const BANK = global.window.REVIEWER_BANK;
if (!BANK) throw new Error('No REVIEWER_BANK in ' + bankPath);

const TARGET = 15;
const MIN = 12;
const MAX = 18;
const MODS = [1, 2, 3, 4, 5, 6, 7, 8];

/* ---------- text features ---------- */

const STOP = new Set(
  ('a an the of to in on for and or is are be been was were it its this that these those which what when where who why how with by as at from ' +
    'into than then there their they them can will would should could may might must not no yes do does did done use used using ' +
    'following true false statement statements choose two three option options correct best describes describe answer ' +
    'one each other more most some any all only also such about if so but has have had his her you your we our i')
    .split(/\s+/)
);

// Hand-written hints per module (Cisco DevNet Associate v1.0 course outline). Each hit adds weight.
const KEYWORDS = {
  1: ['devnet', 'associate', 'certification', 'course', 'learning', 'lab', 'sandbox', 'community', 'exchange', 'code exchange', 'learning lab'],
  2: ['python', 'virtual environment', 'venv', 'pip', 'linux', 'bash', 'shell', 'ide', 'vs code', 'interpreter', 'module', 'variable', 'function', 'loop', 'pyenv', 'chmod', 'directory', 'file system'],
  3: ['git', 'commit', 'branch', 'merge', 'repository', 'agile', 'scrum', 'waterfall', 'lean', 'sdlc', 'tdd', 'test-driven', 'unit test', 'mvc', 'observer', 'design pattern', 'json', 'xml', 'yaml', 'parse', 'version control', 'clone', 'stage', 'diff'],
  4: ['api', 'rest', 'restful', 'http', 'get', 'post', 'put', 'patch', 'delete', 'status code', 'header', 'oauth', 'token', 'basic auth', 'webhook', 'rpc', 'soap', 'endpoint', 'postman', 'curl', 'rate limit', 'pagination', 'synchronous', 'asynchronous', 'uri', 'payload', 'requests'],
  5: ['subnet', 'vlan', 'osi', 'tcp', 'udp', 'ip address', 'ipv4', 'ipv6', 'mac', 'nat', 'dhcp', 'dns', 'router', 'switch', 'layer', 'port', 'arp', 'gateway', 'firewall', 'ntp', 'snmp', 'ssh', 'telnet', 'packet', 'frame', 'routing', 'broadcast', 'mask'],
  6: ['docker', 'container', 'kubernetes', 'ci/cd', 'continuous', 'pipeline', 'jenkins', 'deployment', 'cloud', 'iaas', 'paas', 'saas', 'bare metal', 'virtual machine', 'serverless', 'owasp', 'xss', 'sql injection', 'csrf', 'security', 'encryption', 'devops', 'dockerfile', 'image', 'microservice', 'load balancer', 'reverse proxy', 'edge computing'],
  7: ['ansible', 'puppet', 'chef', 'saltstack', 'playbook', 'netconf', 'restconf', 'yang', 'infrastructure as code', 'automation', 'sdn', 'controller', 'control plane', 'data plane', 'orchestration', 'cml', 'pyats', 'genie', 'model-driven', 'idempotent', 'manifest', 'recipe', 'cookbook'],
  8: ['meraki', 'webex', 'dna center', 'aci', 'apic', 'nx-os', 'ios xe', 'ucs', 'intersight', 'umbrella', 'amp', 'firepower', 'ise', 'threat grid', 'secure endpoint', 'sd-wan', 'vmanage', 'finesse', 'unified communications', 'collaboration', 'cisco dna', 'catalyst center', 'xdr', 'secure x'],
};

function textOf(q) {
  const parts = [q.q];
  if (q.options) parts.push(...q.options);
  if (q.pairs) for (const p of q.pairs) parts.push(p.left, p.right);
  if (q.exhibit) parts.push(q.exhibit);
  return parts.join(' ').toLowerCase();
}
function tokens(s) {
  return s
    .replace(/[^a-z0-9/+\-.#]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.\-/]+|[.\-/]+$/g, ''))
    .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w));
}

const docs = BANK.questions.map((q) => ({ q, text: textOf(q), toks: tokens(textOf(q)) }));
const df = new Map();
for (const d of docs) for (const w of new Set(d.toks)) df.set(w, (df.get(w) || 0) + 1);
const N = docs.length;
const idf = (w) => Math.log((N + 1) / ((df.get(w) || 0) + 1)) + 1;

function vec(toks) {
  const v = new Map();
  for (const w of toks) v.set(w, (v.get(w) || 0) + 1);
  for (const [w, c] of v) v.set(w, (1 + Math.log(c)) * idf(w));
  return normalize(v);
}
function normalize(v) {
  let n = 0;
  for (const x of v.values()) n += x * x;
  n = Math.sqrt(n) || 1;
  for (const [w, x] of v) v.set(w, x / n);
  return v;
}
function dot(a, b) {
  let s = 0;
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  for (const [w, x] of small) {
    const y = big.get(w);
    if (y) s += x * y;
  }
  return s;
}
for (const d of docs) d.v = vec(d.toks);

function keywordScore(text, mod) {
  let s = 0;
  for (const k of KEYWORDS[mod]) {
    const re = new RegExp('(^|[^a-z])' + k.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '([^a-z]|$)');
    if (re.test(text)) s += k.includes(' ') ? 2 : 1;
  }
  return s;
}

function centroids(train) {
  const c = {};
  for (const m of MODS) c[m] = new Map();
  for (const d of train) for (const [w, x] of d.v) c[d.q.mod].set(w, (c[d.q.mod].get(w) || 0) + x);
  for (const m of MODS) normalize(c[m]);
  return c;
}
const KW_WEIGHT = 0.04;
function classify(d, cents) {
  let best = 1;
  let bestS = -1;
  for (const m of MODS) {
    const s = dot(d.v, cents[m]) + KW_WEIGHT * keywordScore(d.text, m);
    if (s > bestS) (bestS = s), (best = m);
  }
  return best;
}

const tagged = docs.filter((d) => d.q.mod >= 1 && d.q.mod <= 8);
const mixed = docs.filter((d) => !(d.q.mod >= 1 && d.q.mod <= 8));

// Leave-one-out check on the tagged questions (centroid minus the held-out doc).
const full = centroids(tagged);
const raw = {};
for (const m of MODS) raw[m] = new Map();
for (const d of tagged) for (const [w, x] of d.v) raw[d.q.mod].set(w, (raw[d.q.mod].get(w) || 0) + x);
let hit = 0;
for (const d of tagged) {
  const cents = {};
  for (const m of MODS) {
    if (m !== d.q.mod) cents[m] = full[m];
    else {
      const v = new Map(raw[m]);
      for (const [w, x] of d.v) v.set(w, v.get(w) - x);
      cents[m] = normalize(v);
    }
  }
  if (classify(d, cents) === d.q.mod) hit++;
}

const assigned = new Map();
for (const d of tagged) assigned.set(d.q.id, d.q.mod);
for (const d of mixed) assigned.set(d.q.id, classify(d, full));

/* ---------- difficulty + chunking ---------- */

function difficulty(q) {
  const typeW = { single: 0, multi: 2, match: 3 }[q.type] || 0;
  const nAns = q.type === 'match' ? q.pairs.length : q.answer.length;
  const nOpt = q.type === 'match' ? q.pairs.length + (q.distractors || []).length : q.options.length;
  const words = textOf(q).split(/\s+/).length;
  const lenB = words < 25 ? 0 : words < 45 ? 1 : words < 70 ? 2 : 3;
  return typeW + (nAns - 1) * 0.75 + Math.max(0, nOpt - 4) * 0.5 + lenB * 0.8 + (q.exhibit ? 1.5 : 0) + (q.answerImg ? 0.5 : 0);
}

function chunkSizes(n) {
  let k = Math.max(1, Math.round(n / TARGET));
  while (n / k > MAX) k++;
  while (k > 1 && n / k < MIN) k--;
  const base = Math.floor(n / k);
  const extra = n % k;
  return Array.from({ length: k }, (_, i) => base + (i < extra ? 1 : 0));
}

const idNum = (id) => [id[0], parseInt(id.slice(1), 10)];
const cmpId = (a, b) => {
  const [pa, na] = idNum(a);
  const [pb, nb] = idNum(b);
  return pa < pb ? -1 : pa > pb ? 1 : na - nb;
};

const worlds = MODS.map((m) => {
  const qs = BANK.questions
    .filter((q) => assigned.get(q.id) === m)
    .map((q) => ({ id: q.id, d: difficulty(q) }))
    .sort((a, b) => a.d - b.d || cmpId(a.id, b.id));
  const sizes = chunkSizes(qs.length);
  const levels = [];
  let at = 0;
  sizes.forEach((sz, i) => {
    levels.push({ id: `w${m}-l${i + 1}`, ids: qs.slice(at, at + sz).map((x) => x.id), boss: i === sizes.length - 1 });
    at += sz;
  });
  return { mod: m, name: BANK.modules[m], levels };
});

const out = {
  version: 1,
  builtAt: new Date().toISOString(),
  bankVersion: BANK.version,
  bankBuiltAt: BANK.builtAt,
  worlds,
  grandFinal: { id: 'final', size: 100 },
};

fs.writeFileSync(
  outPath,
  '/* Generated by tools/build_levels.js. Do not edit by hand. */\nwindow.REVIEWER_LEVELS = ' + JSON.stringify(out) + ';\n'
);

console.log(`Leave-one-out accuracy on ${tagged.length} module-tagged questions: ${((100 * hit) / tagged.length).toFixed(1)}%`);
console.log(`Auto-sorted ${mixed.length} mixed questions.`);
for (const w of worlds) {
  const n = w.levels.reduce((s, l) => s + l.ids.length, 0);
  const fromMixed = w.levels.reduce((s, l) => s + l.ids.filter((id) => mixed.some((d) => d.q.id === id)).length, 0);
  console.log(`World ${w.mod} ${w.name}: ${n} questions (${fromMixed} auto-sorted), levels [${w.levels.map((l) => l.ids.length + (l.boss ? 'B' : '')).join(', ')}]`);
}
console.log('Wrote ' + outPath);
