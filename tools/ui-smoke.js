// Headless UI smoke test over the Chrome DevTools Protocol (no npm packages needed).
// Usage: node tools/ui-smoke.js <chrome.exe> <outDir> [appUrl]
//   appUrl defaults to the local index.html (file://); pass the GitHub Pages URL to smoke-test the live site.
//   Needs Node 22+ (global WebSocket). With CI set, Chrome runs with --no-sandbox (GitHub's Ubuntu runner blocks its sandbox).
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');

const [, , chromePath, outDir, urlArg] = process.argv;
const appUrl = urlArg || pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
fs.mkdirSync(outDir, { recursive: true });
const port = 9333;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'dq-prof-'));
const chromeArgs = ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--window-size=420,900', '--autoplay-policy=no-user-gesture-required'];
if (process.env.CI) chromeArgs.push('--no-sandbox');
const chrome = spawn(chromePath, [...chromeArgs, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs in the page: find the bank question on screen. Same-stem variants exist in the bank, so prefer
// the variant whose match pairs / option texts are actually rendered.
function pickQ(label) {
  const norm = (t) => String(t).replace(/\s+/g, ' ').trim();
  const L = norm(label);
  const B = window.REVIEWER_BANK.questions;
  let c = B.filter((x) => norm(x.q) === L);
  if (!c.length) c = B.filter((x) => L.startsWith(norm(x.q).slice(0, 40)));
  const rights = [...document.querySelectorAll('.mright')].map((b) => b.dataset.r);
  const shown = [...document.querySelectorAll('.opt[data-o]')].map((b) => norm(b.querySelector('span') ? b.querySelector('span').innerText : b.innerText));
  const fits = (q) => (q.pairs ? q.pairs.every((p) => rights.includes(p.right)) : shown.every((t) => q.options.some((o) => norm(o) === t)));
  return c.find(fits) || c[0];
}
const PICKQ = pickQ.toString();

(async () => {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      target = list.find((t) => t.type === 'page');
    } catch (e) {}
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(msg.params.entry.text + ' ' + (msg.params.entry.url || ''));
  });
  const send = (method, params) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(expr + ' => ' + JSON.stringify(r.result.exceptionDetails));
    return r.result.result.value;
  };
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(r.result.data, 'base64'));
  };
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 420, height: 900, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: appUrl });
  await sleep(1200);
  const log = [];
  log.push('home title: ' + (await evalJs('document.title')));
  log.push('home has Learn: ' + (await evalJs('!!document.querySelector("#learn")')));
  await shot('01-home');

  // Answer helper that clicks the right or wrong answer for the current item, through the real UI.
  const answerExpr = (right) => `(() => {
    const S = window.__S; return true; })()`;
  void answerExpr;
  // Lives are gone, so phase 1 runs through every relearn step: keep the goal out of reach until phase 2.
  await evalJs("DQ.game.P.settings.goal = 40; DQ.game.save(); window.__hits = []; const __h = DQ.fx.sound.hit; DQ.fx.sound.hit = (n, o) => (window.__hits.push(n), __h(n, o))");
  await evalJs('document.querySelector("#learn").click()');
  await sleep(300);
  await shot('02-question');
  let steps = 0;
  const seenFormats = new Set();
  let wrongDone = false;
  while (steps++ < 80) {
    const state = await evalJs(`(() => {
      if (document.querySelector('.summary')) return 'summary';
      if (document.querySelector('.streakscreen')) return 'streak';
      if (document.querySelector('.feedback.show')) return 'feedback';
      if (document.querySelector('#reveal')) return 'recall';
      if (document.querySelector('.tfbtn')) return 'tf';
      if (document.querySelector('.mleft')) return 'match';
      if (document.querySelector('.opts')) return document.querySelector('#submit') ? 'multi' : 'mcq';
      return 'unknown:' + document.body.innerText.slice(0, 80);
    })()`);
    seenFormats.add(state);
    if (state === 'summary' || state === 'streak' || state.startsWith('unknown')) break;
    if (state === 'feedback') {
      await evalJs('document.querySelector("#cont").click()');
      await sleep(150);
      continue;
    }
    if (state === 'recall') {
      await evalJs('document.querySelector("#reveal").click()');
      continue;
    }
    // Pick: first item deliberately wrong (by choosing the first option / False), the rest by trying the bank answer.
    const wrong = !wrongDone;
    wrongDone = true;
    await evalJs(`(() => {
      const label = document.querySelector('.qtext').innerText.trim();
      const B = window.REVIEWER_BANK.questions;
      const fmt = '${state}';
      if (fmt === 'tf') {
        const btns = [...document.querySelectorAll('.tfbtn')];
        // We can't see the truth from the DOM; just click True (may be right or wrong).
        btns[${wrong ? 1 : 0}].click(); return;
      }
      const q = (${PICKQ})(label);
      if (fmt === 'match') {
        const lefts = [...document.querySelectorAll('.mleft')];
        for (const l of lefts) {
          document.querySelector('.mleft[data-l="' + l.dataset.l + '"]').click();
          const want = q.pairs[+l.dataset.l].right;
          const r = [...document.querySelectorAll('.mright')].find(b => b.dataset.r === want);
          r.click();
        }
        document.querySelector('#submit').click(); return;
      }
      const opts = [...document.querySelectorAll('.opt')];
      const pickIdx = ${wrong} ? opts.findIndex(o => !q.answer.includes(+o.dataset.o)) : -1;
      if (fmt === 'multi') {
        const targets = ${wrong} ? opts.filter(o => !q.answer.includes(+o.dataset.o)).slice(0, q.answer.length) : opts.filter(o => q.answer.includes(+o.dataset.o));
        for (const t of targets) document.querySelector('.opt[data-o="' + t.dataset.o + '"]').click();
        document.querySelector('#submit').click(); return;
      }
      (pickIdx > -1 ? opts[pickIdx] : opts.find(o => q.answer.includes(+o.dataset.o))).click();
    })()`);
    await sleep(120);
    if (steps === 1) await shot('03-feedback-wrong');
    if (steps === 3) await shot('04-feedback');
  }
  log.push('formats seen: ' + [...seenFormats].join(', '));
  log.push('hit steps in a real session (run passed to hit, in answer order): ' + (await evalJs('JSON.stringify(window.__hits)')));
  await sleep(1300);
  await shot('05-summary');
  log.push('summary text: ' + (await evalJs('document.querySelector(".summary")?.innerText.replace(/\\s+/g," ").slice(0,200)')));
  await evalJs('document.querySelector("#done")?.click()');
  await sleep(400);
  log.push('after done: ' + (await evalJs('document.querySelector(".top") ? "home" : document.body.innerText.slice(0,80)')));
  await shot('06-home-after');
  log.push('profile: ' + (await evalJs('JSON.stringify({cards:Object.keys(DQ.game.P.cards).length, hearts:DQ.game.P.hearts === undefined ? "none" : "PRESENT", xp:DQ.game.P.xp.total, today:DQ.game.P.today})')));

  // Streak screen: force goal by lowering it, then run another session.
  await evalJs('DQ.game.P.settings.goal = 10; DQ.game.save(); document.querySelector("#settings").click()');
  await sleep(200);
  await shot('07-settings');
  await evalJs('document.querySelector("#back").click()');
  await evalJs('document.querySelector("#decks").click()');
  await sleep(200);
  await shot('08-topics');
  await evalJs('document.querySelector("#save").click()');
  // Lives removed: no hearts chip, Learn always enabled.
  log.push('no hearts UI: ' + (await evalJs('!document.querySelector(".chip.hearts") && !document.querySelector("#recover") && !document.querySelector("#learn").disabled')));
  if ((await evalJs('!!document.querySelector(".chip.hearts") || document.querySelector("#learn").disabled'))) errors.push('hearts UI still present');
  // Phase 2: reviews due (recall-first), goal reached mid-session -> streak screen.
  await evalJs(`(() => { const P = DQ.game.P; for (const c of Object.values(P.cards)) c.due = 0; P.settings.goal = P.today.correct + 1; DQ.game.save(); location.reload(); })()`);
  await sleep(1200);
  await evalJs('document.querySelector("#learn").click()');
  await sleep(200);
  const phase2 = new Set();
  for (let i = 0; i < 150; i++) {
    const st = await evalJs(`(() => {
      if (document.querySelector('.streakscreen')) return 'streak';
      if (document.querySelector('.summary')) return 'summary';
      if (document.querySelector('.feedback.show')) return 'feedback';
      if (document.querySelector('#reveal')) return 'recall';
      if (document.querySelector('.tfbtn')) return 'tf';
      if (document.querySelector('.mleft')) return 'match';
      if (document.querySelector('#submit')) return 'multi';
      return 'mcq'; })()`);
    phase2.add(st);
    if (st === 'recall') { await shot('11-recall'); await evalJs('document.querySelector("#reveal").click()'); continue; }
    if (st === 'feedback') { await evalJs('document.querySelector("#cont").click()'); await sleep(100); continue; }
    if (st === 'summary') { await shot('12-summary2'); await evalJs('document.querySelector("#done").click()'); await sleep(300); continue; }
    if (st === 'streak') { await sleep(600); await shot('13-streak'); break; }
    await evalJs(`(() => {
      const label = document.querySelector('.qtext').innerText.replace(/\\s+/g,' ').trim();
      const q = (${PICKQ})(label);
      if (document.querySelector('.tfbtn')) { document.querySelector('.tfbtn').click(); return; }
      if (document.querySelector('.mleft')) { for (const l of [...document.querySelectorAll('.mleft')]) { document.querySelector('.mleft[data-l="'+l.dataset.l+'"]').click(); [...document.querySelectorAll('.mright')].find(b=>b.dataset.r===q.pairs[+l.dataset.l].right).click(); } document.querySelector('#submit').click(); return; }
      const opts = [...document.querySelectorAll('.opt')];
      if (document.querySelector('#submit')) { opts.filter(o => q.answer.includes(+o.dataset.o)).forEach(o => document.querySelector('.opt[data-o="'+o.dataset.o+'"]').click()); document.querySelector('#submit').click(); return; }
      opts.find(o => q.answer.includes(+o.dataset.o)).click(); })()`);
    await sleep(100);
  }
  log.push('phase2 states: ' + [...phase2].join(', '));
  log.push('streak: ' + (await evalJs('JSON.stringify(DQ.game.P.streak)')));
  await evalJs('document.querySelector("#cont")?.click()');
  await sleep(300);
  log.push('after streak: ' + (await evalJs('document.querySelector(".ask") ? "reminder ask" : document.querySelector(".top") ? "home" : "other"')));
  await shot('13b-after-streak');
  await evalJs('document.querySelector("#no")?.click()');
  await evalJs('location.reload()');
  await sleep(1200);
  // Class board: name + import a classmate code.
  await evalJs(`(() => { DQ.game.P.name = 'Tester'; DQ.game.save(); const code = 'DQ1.' + btoa(JSON.stringify({n:'Ana', w: DQ.game.P.xp.week, x: 999, s: 4, m: 12, t: Date.now()})); DQ.game.P.friends = {}; document.querySelector('#settings').click(); document.querySelector('#back').click(); document.querySelector('#addcode').click(); document.querySelector('#codes').value = 'DevNet Quest · Ana\\n' + code; document.querySelector('#save').click(); })()`);
  await sleep(300);
  log.push('board rows: ' + (await evalJs('[...document.querySelectorAll(".board li")].map(l => l.innerText.replace(/\\s+/g," ")).join(" | ")')));
  await evalJs('document.querySelector(".board").scrollIntoView()');
  await shot('14-board');
  // Quest Map: open the map, play World 1 Level 1 through the UI (all correct), check the stars, go to Next level.
  await evalJs('location.reload()');
  await sleep(1200);
  log.push('home has Quest Map: ' + (await evalJs('!!document.querySelector("#questmap")')));
  await evalJs('document.querySelector("#questmap").click()');
  await sleep(300);
  log.push('map nodes: ' + (await evalJs('JSON.stringify({all: document.querySelectorAll(".qm-node").length, locked: document.querySelectorAll(".qm-node.locked").length, boss: document.querySelectorAll(".qm-node.boss").length, current: document.querySelector(".qm-node.current")?.dataset.level})')));
  await evalJs('window.scrollTo(0,0)');
  await shot('15-map');
  await evalJs('document.querySelector(\'.qm-node[data-level="w1-l2"]\').click()'); // locked -> toast only
  await evalJs('document.querySelector(\'.qm-node[data-level="w1-l1"]\').click()');
  await sleep(300);
  await shot('16-level-sheet');
  await evalJs('document.querySelector("#play").click()');
  await sleep(200);
  const answerCorrect = `(() => {
      const label = document.querySelector('.qtext').innerText.replace(/\\s+/g,' ').trim();
      const q = (${PICKQ})(label);
      if (document.querySelector('.mleft')) { for (const l of [...document.querySelectorAll('.mleft')]) { document.querySelector('.mleft[data-l="'+l.dataset.l+'"]').click(); [...document.querySelectorAll('.mright')].find(b=>b.dataset.r===q.pairs[+l.dataset.l].right).click(); } document.querySelector('#submit').click(); return; }
      const opts = [...document.querySelectorAll('.opt')];
      if (document.querySelector('#submit')) { opts.filter(o => q.answer.includes(+o.dataset.o)).forEach(o => document.querySelector('.opt[data-o="'+o.dataset.o+'"]').click()); document.querySelector('#submit').click(); return; }
      opts.find(o => q.answer.includes(+o.dataset.o)).click(); })()`;
  for (let i = 0; i < 60; i++) {
    const st = await evalJs(`document.querySelector('.qm-result') ? 'result' : document.querySelector('.feedback.show') ? 'feedback' : 'q'`);
    if (st === 'result') break;
    if (st === 'feedback') { await evalJs('document.querySelector("#cont").click()'); await sleep(60); continue; }
    if (i === 0) log.push('level chip: ' + (await evalJs('document.querySelector(".sesstop .chip").innerText + " · " + document.querySelector(".qmeta .muted").innerText')));
    await evalJs(answerCorrect);
    await sleep(60);
  }
  await sleep(2200);
  await shot('17-level-result');
  log.push('level result: ' + (await evalJs('document.querySelector(".qm-result h1").innerText + " · stars on: " + document.querySelectorAll(".qm-bigstar.on").length + " · next: " + (document.querySelector("#next")?.innerText || "none")')));
  log.push('level saved: ' + (await evalJs('JSON.stringify(DQ.game.P.levels.best["w1-l1"]) + " cards:" + Object.keys(DQ.game.P.cards).length')));
  await evalJs('document.querySelector("#next").click()');
  await sleep(200);
  log.push('next level label: ' + (await evalJs('document.querySelector(".qmeta .muted").innerText')));
  // Quit after one wrong answer -> failed screen (unanswered count as misses).
  await evalJs(`(() => { const o = document.querySelector('.opt'); if (o) { const q = window.REVIEWER_BANK.questions.find(x => document.querySelector('.qtext').innerText.replace(/\\s+/g,' ').trim().startsWith(x.q.replace(/\\s+/g,' ').trim().slice(0,40))); const w = [...document.querySelectorAll('.opt')].find(b => !q.answer.includes(+b.dataset.o)); (w || o).click(); if (document.querySelector('#submit')) document.querySelector('#submit').click(); } })()`);
  await sleep(150);
  await evalJs('document.querySelector("#quit").click()');
  await evalJs('document.querySelector("#end").click()');
  await sleep(1200);
  await shot('18-level-failed');
  log.push('quit level: ' + (await evalJs('document.querySelector(".qm-result h1").innerText + " · stars on: " + document.querySelectorAll(".qm-bigstar.on").length')));
  // Unlock the Grand Final by marking every boss beaten, then open it from the map.
  await evalJs(`(() => { for (const w of REVIEWER_LEVELS.worlds) for (const l of w.levels) DQ.game.P.levels.best[l.id] = { stars: 2, pct: 0.85, at: Date.now() }; DQ.game.save(); document.querySelector('#map').click(); })()`);
  await sleep(300);
  log.push('final node: ' + (await evalJs('document.querySelector(".qm-node.final").className')));
  await evalJs('document.querySelector(".qm-node.final").click()');
  await sleep(300);
  await shot('19-final-sheet');
  await evalJs('document.querySelector("#play").click()');
  await sleep(200);
  log.push('grand final chip: ' + (await evalJs('document.querySelector(".sesstop .chip").innerText')));
  await evalJs('document.querySelector("#quit").click()');
  await evalJs('document.querySelector("#back")?.click()');

  // ---- design system: themes, network map, audio ----
  await evalJs('location.reload()');
  await sleep(1200);
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await sleep(200);
  log.push('dark surface: ' + (await evalJs('getComputedStyle(document.body).backgroundColor')));
  await shot('20-home-dark');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await sleep(200);
  log.push('light surface: ' + (await evalJs('getComputedStyle(document.body).backgroundColor')));
  await shot('21-home-light');
  // Forced theme overrides the OS.
  await evalJs('document.querySelector("#settings").click()');
  await evalJs('document.querySelector("[name=theme][value=dark]").click()');
  await sleep(150);
  log.push('forced dark attr: ' + (await evalJs('document.documentElement.dataset.theme + " / saved " + DQ.game.P.settings.theme')));
  await shot('22-settings-dark-forced');
  await evalJs('document.querySelector("[name=theme][value=auto]").click(); document.querySelector("#back").click()');
  // Network map: tapping a zone routes Learn to that module.
  await evalJs('document.querySelector(".nm-node[data-mod=\\"4\\"]").dispatchEvent(new MouseEvent("click", {bubbles: true}))');
  await sleep(200);
  log.push('zone tap -> mods: ' + (await evalJs('JSON.stringify(DQ.game.P.settings.mods)')) + ', nodes: ' + (await evalJs('document.querySelectorAll(".nm-node").length')));
  await evalJs('DQ.game.P.settings.mods = []; DQ.game.save()');
  // Reduced motion: no CTA pulse animation.
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await sleep(100);
  log.push('reduced-motion CTA animation: ' + (await evalJs('getComputedStyle(document.querySelector("#learn")).animationName')));
  await send('Emulation.setEmulatedMedia', { features: [] });
  // Audio: every cue and a full BGM bar rendered offline at 600 % must stay below full scale.
  const peaks = await evalJs(`(async () => {
    const s = DQ.game.P.settings; s.sound = true; s.sfxVol = 6; s.musicVol = 6;
    const snd = DQ.fx.sound, T = DQ.fx._test, out = {};
    for (const k of ['hover', 'click', 'select', 'boot', 'correct', 'milestone', 'wrong', 'complete', 'streak', 'mastered', 'zoneOnline', 'star', 'fail'])
      out[k] = +(await T.renderPeak(() => snd[k](k === 'correct' || k === 'milestone' ? 7 : k === 'star' ? 2 : undefined), 2.5)).toFixed(3);
    for (const n of [1, 3, 5, 8, 10, 15, 19, 25, 30]) out['hit' + n] = +(await T.renderPeak(() => snd.hit(n), 2.5)).toFixed(3);
    out.hitFast30 = +(await T.renderPeak(() => snd.hit(30, { fast: true }), 2.5)).toFixed(3);
    out.hitMilestone = +(await T.renderPeak(() => { snd.hit(25, { fast: true }); snd.milestone(5); }, 2.5)).toFixed(3);
    out.allAtOnce = +(await T.renderPeak(() => { snd.complete(); snd.streak(); snd.milestone(7); snd.mastered(); }, 2.5)).toFixed(3);
    for (const m of ['home', 'learn', 'exam', 'celebrate']) out['bgm_' + m] = +(await T.renderMusicBar(m)).toFixed(3);
    s.musicVol = 3; DQ.game.save();
    return out;
  })()`);
  // Pitch stepping: the rendered root of hit(n) must climb a major scale for 15 answers, then hold.
  const pitches = await evalJs(`(async () => { const out = []; for (let n = 1; n <= 18; n++) out.push(await DQ.fx._test.renderPitch(() => DQ.fx.sound.hit(n), 0.02, 0.05)); return out; })()`);
  const want = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 24, 24, 24].map((x) => x + 3);
  const pitchOk = JSON.stringify(pitches) === JSON.stringify(want);
  log.push('hit pitch by answer (semitones from A4): ' + JSON.stringify(pitches) + (pitchOk ? ' (ok, climbs 2 octaves then holds)' : ' (WRONG, want ' + JSON.stringify(want) + ')'));
  if (!pitchOk) errors.push('hit pitch stepping wrong: ' + JSON.stringify(pitches));
  const maxPeak = Math.max(...Object.values(peaks));
  log.push('audio peaks @600%: ' + JSON.stringify(peaks));
  log.push('audio max peak: ' + maxPeak.toFixed(3) + (maxPeak <= 1 ? ' (ok, no clipping)' : ' (CLIPPING)'));
  if (!(maxPeak <= 1)) errors.push('audio peak above 1.0: ' + maxPeak);
  if (Object.values(peaks).some((p) => p < 0.01)) errors.push('a cue rendered silent: ' + JSON.stringify(peaks));
  // Hover throttle: 20 hovers over different buttons in one burst play at most 2 cues.
  const hov = await evalJs(`(() => {
    DQ.fx.sound.click();
    const btns = [...document.querySelectorAll('button')];
    const before = DQ.fx._test.stats.hover;
    for (let i = 0; i < 20; i++) btns[i % btns.length].dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    return DQ.fx._test.stats.hover - before;
  })()`);
  log.push('hover cues for 20 rapid hovers: ' + hov);
  if (hov > 2) errors.push('hover not throttled: ' + hov);
  log.push('errors: ' + JSON.stringify(errors));
  console.log(log.join('\n'));
  ws.close();
  chrome.kill();
  process.exit(errors.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  chrome.kill();
  process.exit(2);
});
