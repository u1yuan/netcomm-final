// Sanity-checks a staged GitHub Pages site directory before deploy (no npm packages needed).
// Usage: node tools/check-site.js <siteDir>
// Checks:
//  - every src/href in index.html resolves to a file with EXACT case (Pages is case-sensitive, Windows is not)
//  - every answerImg in data/bank.js exists in the site
//  - no root-absolute ("/...") asset paths in index.html, js/ or css/ (they break under /<repo>/ on Pages)
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const site = path.resolve(process.argv[2] || '.');
const problems = [];

// Case-exact existence check: walk each path segment and compare against the real directory listing.
function existsExact(rel) {
  let dir = site;
  for (const seg of rel.split('/').filter(Boolean)) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory() || !fs.readdirSync(dir).includes(seg)) return false;
    dir = path.join(dir, seg);
  }
  return fs.existsSync(dir) && fs.statSync(dir).isFile();
}

function walk(dir, exts, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, exts, out);
    else if (exts.includes(path.extname(e.name))) out.push(p);
  }
  return out;
}

// 1. index.html references
const indexPath = path.join(site, 'index.html');
if (!fs.existsSync(indexPath)) problems.push('index.html missing');
else {
  const html = fs.readFileSync(indexPath, 'utf8');
  const refs = [...html.matchAll(/\b(?:src|href)\s*=\s*["']([^"'#?]+)/g)].map((m) => m[1]).filter((r) => !/^(https?:|data:|mailto:)/.test(r));
  for (const r of refs) {
    if (r.startsWith('/')) problems.push(`index.html: root-absolute path ${r}`);
    else if (!existsExact(r)) problems.push(`index.html: missing (or wrong case) ${r}`);
  }
  console.log(`index.html: ${refs.length} local refs checked`);
}

// 2. bank answer images
const bankPath = path.join(site, 'data', 'bank.js');
if (!fs.existsSync(bankPath)) problems.push('data/bank.js missing');
else {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(bankPath, 'utf8'), ctx);
  const bank = ctx.window.REVIEWER_BANK;
  if (!bank || !Array.isArray(bank.questions)) problems.push('data/bank.js: window.REVIEWER_BANK not defined');
  else {
    const imgs = bank.questions.filter((q) => q.answerImg).map((q) => q.answerImg);
    for (const img of imgs) if (img.startsWith('/') || !existsExact(img)) problems.push(`bank: missing (or wrong case) answerImg ${img}`);
    console.log(`bank: ${bank.questions.length} questions, ${imgs.length} answer images checked`);
  }
}

// 3. root-absolute asset paths in code
const code = [indexPath, ...['js', 'css'].filter((d) => fs.existsSync(path.join(site, d))).flatMap((d) => walk(path.join(site, d), ['.js', '.css', '.html']))];
const absRe = /(?:["'`(]|url\()\/(?:data|js|css|img|assets)\//g;
for (const f of code) {
  if (!fs.existsSync(f)) continue;
  const hits = fs.readFileSync(f, 'utf8').match(absRe);
  if (hits) problems.push(`${path.relative(site, f)}: root-absolute asset path(s) ${hits.join(', ')}`);
}
console.log(`code: ${code.length} files scanned for root-absolute paths`);

if (problems.length) {
  console.error('FAIL\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log('OK: site is ready for GitHub Pages');
