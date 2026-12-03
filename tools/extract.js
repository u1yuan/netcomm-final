// Extract JSON array/object literals from the reviewer HTML without executing it.
const fs = require('fs');
// Usage: node extract.js <online-reviewer.html> <out.json> <local-reviewer.html>...
const [, , src, out, ...locals] = process.argv;
const html = fs.readFileSync(src, 'utf8');

function grab(name, open) {
  const re = new RegExp('(?:const|let)\\s+' + name + '\\s*=\\s*\\' + open);
  const m = re.exec(html);
  if (!m) throw new Error('missing ' + name);
  const i = m.index + m[0].length - 1;
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < html.length; j++) {
    const ch = html[j];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === '[' || ch === '{') depth++;
    else if (ch === ']' || ch === '}') {
      depth--;
      if (depth === 0) {
        const text = html.slice(i, j + 1);
        try { return JSON.parse(text); } catch (e) {
          const p = +(/position (\d+)/.exec(e.message) || [0, 0])[1];
          console.error(name, e.message, JSON.stringify(text.slice(Math.max(0, p - 300), p + 100)));
          // Tolerate trailing commas only.
          return JSON.parse(text.replace(/,(\s*[\]}])/g, '$1'));
        }
      }
    }
  }
  throw new Error('unterminated ' + name);
}

const r = {};
for (const n of ['QUESTIONS', 'PRACTICE_QUESTIONS', 'MODULE_QUIZ_QUESTIONS', 'MODULE_EXAM_QUESTIONS']) r[n] = grab(n, '[');
r.EMBEDDED_IMAGES = grab('EMBEDDED_IMAGES', '{');
const a = /id="assessment-data">([\s\S]*?)<\/script>/.exec(html);
r.ASSESSMENT = JSON.parse(a[1]);

// Local single-file reviewers: const BANK=[{q, c, a}, ...]; may contain // comments and trailing commas.
r.LOCALS = locals.map((file) => {
  const lh = fs.readFileSync(file, 'utf8');
  const lm = /const BANK=(\[[\s\S]*?\n\]);/.exec(lh);
  if (!lm) throw new Error('no BANK in ' + file);
  // Drop whole-line // comments (never inside strings, since JSON strings can't span lines) and trailing commas.
  const body = lm[1].replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[\]}])/g, '$1');
  return { file: require('path').basename(file), bank: JSON.parse(body) };
});

for (const [k, v] of Object.entries(r)) console.log(k, Array.isArray(v) ? v.length : Object.keys(v).length);
for (const l of r.LOCALS) console.log('local', l.file, l.bank.length);
const all = [...r.QUESTIONS, ...r.PRACTICE_QUESTIONS, ...r.MODULE_QUIZ_QUESTIONS, ...r.MODULE_EXAM_QUESTIONS];
const by = (f) => all.reduce((m, q) => ((m[f(q)] = (m[f(q)] || 0) + 1), m), {});
console.log('types', by((q) => q.type));
console.log('modules', by((q) => q.module));
console.log('keys', [...new Set(all.flatMap(Object.keys))]);
console.log('ids', Math.min(...all.map((q) => q.id)), Math.max(...all.map((q) => q.id)), 'unique', new Set(all.map((q) => q.id)).size);
console.log('assessment', Object.keys(r.ASSESSMENT), r.ASSESSMENT.banks.map((b) => b.module + ':' + b.questionIds.length));
const firstImg = Object.values(r.EMBEDDED_IMAGES)[0];
console.log('images', Object.keys(r.EMBEDDED_IMAGES).slice(0, 12), firstImg && Object.keys(firstImg));
const odd = all.find((q) => q.type !== 'single' && q.type !== 'multiple');
console.log('odd type sample', JSON.stringify(odd || null).slice(0, 800));
fs.writeFileSync(out, JSON.stringify(r));
