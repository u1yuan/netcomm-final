// Mirror css/tokens.css (the source of truth) into design/tokens.json in W3C DTCG shape.
// Run after editing tokens.css:  node tools/build_tokens_json.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const css = fs.readFileSync(path.join(root, 'css/tokens.css'), 'utf8');

const vars = (body) => {
  const o = {};
  for (const [, k, v] of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) o[k] = v.trim().replace(/\s+/g, ' ');
  return o;
};
const section = (title) => {
  const i = css.indexOf(title);
  const start = css.indexOf('{', i);
  let depth = 0;
  for (let j = start; j < css.length; j++) {
    if (css[j] === '{') depth++;
    if (css[j] === '}' && --depth === 0) return css.slice(start + 1, j);
  }
  return '';
};
const ref = (v) => v.replace(/var\(--([\w-]+)\)/g, '{$1}');
const typeOf = (k, v) =>
  /^#|color-mix|^var\(--(navy|violet|cyan|green|red|amber|orange|pink|white|black)/.test(v) || /^(surface|text|brand|info|success|danger|warning|streak|xp|heart|freeze|tf|state|combo|focus|border|backdrop|scrim|confetti|shadow-color)/.test(k)
    ? 'color'
    : /^space|radius|pad|tap|page|pbar-h/.test(k)
    ? 'dimension'
    : /^dur/.test(k)
    ? 'duration'
    : /^ease/.test(k)
    ? 'cubicBezier'
    : /^font-(sans|mono)/.test(k)
    ? 'fontFamily'
    : /^fw/.test(k)
    ? 'fontWeight'
    : /^shadow|glow/.test(k)
    ? 'shadow'
    : 'string';
const group = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { $value: ref(v), $type: typeOf(k, v) }]));

const out = {
  $description: 'DevNet Quest design tokens. Generated from css/tokens.css by tools/build_tokens_json.js; do not edit by hand.',
  primitive: group(vars(section('1. PRIMITIVES'))),
  semantic: { dark: group(vars(section('2. SEMANTIC'))), light: group(vars(section(":root[data-theme='light']"))) },
  component: group(vars(section('3. COMPONENT'))),
};
fs.mkdirSync(path.join(root, 'design'), { recursive: true });
fs.writeFileSync(path.join(root, 'design/tokens.json'), JSON.stringify(out, null, 2) + '\n');
console.log('design/tokens.json:', Object.keys(out.primitive).length, 'primitive,', Object.keys(out.semantic.dark).length, 'semantic (dark),', Object.keys(out.semantic.light).length, 'light overrides,', Object.keys(out.component).length, 'component');
