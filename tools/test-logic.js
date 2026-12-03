// Logic tests for srs.js, game.js and session.js. Run: node tools/test-logic.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '..');
const store = {};
const ctx = {
  console,
  Date,
  Math,
  JSON,
  Map,
  Set,
  localStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => (store[k] = String(v)) },
};
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['data/bank.js', 'data/levels.js', 'js/srs.js', 'js/game.js', 'js/session.js', 'js/levels.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
const { srs, game, session, levels } = ctx.DQ;
const LEVELS = ctx.REVIEWER_LEVELS;
const BANK = ctx.REVIEWER_BANK;
let pass = 0;
const t = (name, fn) => {
  fn();
  pass++;
  console.log('ok -', name);
};

t('bank is well formed', () => {
  assert.ok(BANK.questions.length > 500);
  for (const q of BANK.questions) {
    if (q.type === 'match') assert.ok(q.pairs.length >= 2, q.id);
    else {
      assert.ok(q.options.length >= 2, q.id);
      assert.ok(q.answer.length >= 1 && q.answer.every((a) => a >= 0 && a < q.options.length), q.id);
      if (q.type === 'single') assert.strictEqual(q.answer.length, 1, q.id);
    }
  }
});

t('grading: wrong/TF/MCQ/recall/slow', () => {
  const g = srs.gradeAttempt;
  assert.strictEqual(g({ correct: false, format: 'mcq' }), 1);
  assert.strictEqual(g({ correct: true, format: 'tf' }), 3);
  assert.strictEqual(g({ correct: true, format: 'mcq' }), 4);
  assert.strictEqual(g({ correct: true, format: 'mcq', recallFirst: true }), 5);
  assert.strictEqual(g({ correct: true, format: 'mcq', recallFirst: true, slow: true }), 4);
  assert.strictEqual(g({ correct: true, format: 'tf', slow: true }), 3);
  assert.strictEqual(g({ correct: true, format: 'mcq', retried: true }), 2);
});

t('SM-2 intervals 1, 6, then x EF; lapse resets', () => {
  const now = new Date(2026, 11, 3, 10).getTime();
  let c = srs.newCard('x');
  c = srs.review(c, 5, now);
  assert.strictEqual(c.interval, 1);
  c = srs.review(c, 5, now);
  assert.strictEqual(c.interval, 6);
  const ef = c.ef;
  c = srs.review(c, 5, now);
  assert.strictEqual(c.interval, Math.round(6 * (ef + 0.1)));
  assert.strictEqual(srs.stateOf(c), 'mastered');
  c = srs.review(c, 1, now);
  assert.strictEqual(c.interval, 0);
  assert.strictEqual(c.reps, 0);
  assert.strictEqual(c.lapses, 1);
  assert.strictEqual(srs.stateOf(c), 'learning');
  assert.ok(c.ef >= 1.3);
});

t('T/F alone never masters a card', () => {
  const now = Date.now();
  let c = srs.newCard('y');
  for (let i = 0; i < 6; i++) c = srs.review(c, 3, now);
  assert.notStrictEqual(srs.stateOf(c), 'mastered');
  assert.ok(c.ef >= 1.3);
});

t('due date lands on local midnight', () => {
  const now = new Date(2026, 11, 3, 23, 30).getTime();
  const c = srs.review(srs.newCard('z'), 4, now);
  assert.strictEqual(c.due, new Date(2026, 11, 4).getTime());
});

t('exam date caps intervals', () => {
  const now = new Date(2026, 11, 3, 9).getTime();
  const exam = new Date(2026, 11, 9).getTime();
  let c = srs.newCard('e');
  c = srs.review(c, 5, now, { examDate: exam });
  c = srs.review(c, 5, now, { examDate: exam });
  assert.ok(c.interval <= 3, 'interval ' + c.interval);
});

t('learn session: miss queues T/F then full question; no lives', () => {
  game.reset();
  game.load();
  session.init(BANK);
  const S = session.create('learn');
  assert.strictEqual(S.items.length, game.P.settings.batch);
  assert.ok(S.items.every((i) => i.format !== 'recall'), 'new cards are not recall-first');
  const first = S.items[0];
  const wrong = first.format === 'tf' ? !first.tf.truth : first.format === 'match' ? {} : first.format === 'multi' ? [] : first.order.find((o) => !first.q.answer.includes(o));
  const before = S.items.length;
  const fb = session.answer(S, wrong, {});
  assert.strictEqual(fb.correct, false);
  assert.strictEqual(game.P.hearts, undefined, 'lives were removed');
  assert.strictEqual(fb.heartsLeft, undefined);
  assert.strictEqual(S.items.length, before + 2);
  const relearn = S.items.filter((i) => i.id === first.id && i.relearn);
  assert.deepStrictEqual(relearn.map((i) => i.format)[0], 'tf');
  assert.ok(relearn[1].final);
  // Answer everything else correctly.
  while (session.next(S)) {
    const it = S.items[S.pos];
    const right =
      it.format === 'tf' ? it.tf.truth : it.format === 'match' ? Object.fromEntries(it.q.pairs.map((p, i) => [i, p.right])) : it.format === 'multi' ? it.q.answer.slice() : it.q.answer[0];
    const f = session.answer(S, right, {});
    assert.ok(f.correct, 'should be correct: ' + it.id + ' ' + it.format);
  }
  const r = session.finish(S);
  assert.strictEqual(r.wrong, 1);
  const missed = game.P.cards[first.id];
  assert.strictEqual(missed.reps, 0, 'relearned card still resets');
  assert.ok(missed.ef < 2.5);
  const others = Object.values(game.P.cards).filter((c) => c.id !== first.id);
  assert.ok(others.every((c) => c.reps === 1 && c.interval === 1));
  assert.ok(game.P.xp.total > 0);
});

t('second session reviews learning cards with T/F first', () => {
  const ids = Object.keys(game.P.cards);
  for (const id of ids) game.P.cards[id].due = 0;
  const S = session.create('learn');
  const learning = S.items.filter((i) => srs.stateOf(game.P.cards[i.id]) === 'learning');
  for (const i of learning) if (i.q.type === 'single') assert.strictEqual(i.format, 'tf');
  const reviewing = S.items.filter((i) => srs.stateOf(game.P.cards[i.id]) === 'review' && i.q.type === 'single');
  for (const i of reviewing) assert.strictEqual(i.format, 'recall');
});

t('daily goal extends streak; freeze earned at day 7; freeze auto-used', () => {
  game.reset();
  game.load();
  const P = game.P;
  const day0 = new Date(2026, 11, 1, 12).getTime();
  for (let d = 0; d < 7; d++) {
    const now = day0 + d * srs.DAY;
    game.rollover(now);
    let ev = [];
    for (let i = 0; i < P.settings.goal; i++) ev = ev.concat(game.addCorrect(now));
    assert.ok(ev.some((e) => e.type === 'goal'));
  }
  assert.strictEqual(P.streak.count, 7);
  assert.strictEqual(P.streak.freezes, 1);
  // Skip one day.
  const ev = game.rollover(day0 + 8 * srs.DAY);
  assert.ok(ev.some((e) => e.type === 'freezeUsed'));
  assert.strictEqual(P.streak.freezes, 0);
  assert.strictEqual(P.streak.count, 7);
  // Skip two more days with no freezes.
  const ev2 = game.rollover(day0 + 11 * srs.DAY);
  assert.ok(ev2.some((e) => e.type === 'streakLost'));
  assert.strictEqual(P.streak.count, 0);
});

t('combo multipliers', () => {
  assert.strictEqual(game.comboMultiplier(2), 1);
  assert.strictEqual(game.comboMultiplier(3), 1.5);
  assert.strictEqual(game.comboMultiplier(5), 2);
  assert.strictEqual(game.comboMultiplier(12), 2.5);
  assert.strictEqual(game.comboMultiplier(40), 4);
});

t('hit pitch run: every correct answer in a row steps up, relearn included; any miss resets', () => {
  game.reset();
  game.load();
  session.init(BANK);
  const S = session.create('learn');
  const answerOf = (it, right) =>
    it.format === 'tf' ? (right ? it.tf.truth : !it.tf.truth)
    : it.format === 'match' ? (right ? Object.fromEntries(it.q.pairs.map((p, i) => [i, p.right])) : {})
    : it.format === 'multi' ? (right ? it.q.answer.slice() : [])
    : right ? it.q.answer[0] : it.order.find((o) => !it.q.answer.includes(o));
  const runs = [];
  let k = 0;
  do {
    const it = S.items[S.pos];
    const fb = session.answer(S, answerOf(it, k++ !== 0), {});
    runs.push(fb.run);
  } while (session.next(S));
  assert.strictEqual(runs[0], 0, 'a miss resets the run');
  for (let i = 1; i < runs.length; i++) assert.strictEqual(runs[i], i, 'run climbs on every correct answer: ' + runs.join(','));
  assert.ok(S.items.some((i) => i.relearn), 'relearn steps were part of the run');
});

t('T/F relearn items for match questions are answerable', () => {
  game.reset();
  game.load();
  const ids = BANK.questions.filter((q) => q.type === 'match').slice(0, 5).map((q) => q.id);
  for (const id of ids) {
    const S = session.create('learn', { ids: [id] });
    assert.strictEqual(S.items[0].format, 'match');
    session.answer(S, {}, {});
    const tf = S.items.find((i) => i.relearn && i.format === 'tf');
    assert.ok(tf, 'match miss queues a T/F relearn');
    assert.ok(typeof tf.tf.truth === 'boolean');
  }
});

t('old saves with hearts load without them; many misses never end a session', () => {
  game.reset();
  ctx.localStorage.setItem('devnetQuest.v1', JSON.stringify({ hearts: { n: 0, at: 1 }, xp: { total: 42 } }));
  game.load();
  assert.strictEqual(game.P.hearts, undefined);
  assert.strictEqual(game.P.xp.total, 42);
  assert.strictEqual(game.RULES.heartsMax, undefined);
  assert.strictEqual(game.loseHeart, undefined);
  const S = session.create('learn');
  let n = 0;
  do {
    const it = S.items[S.pos];
    const wrong = it.format === 'tf' ? !it.tf.truth : it.format === 'match' ? {} : it.format === 'multi' ? [] : it.order.find((o) => !it.q.answer.includes(o));
    session.answer(S, wrong, {});
    n++;
  } while (session.next(S) && n < 200);
  assert.ok(n > game.P.settings.batch, 'session runs through every relearn step: ' + n);
});

t('exam mode: every card graded once', () => {
  game.reset();
  game.load();
  const S = session.create('exam', { count: 10 });
  assert.strictEqual(S.items.length, 10);
  do {
    session.answer(S, S.items[S.pos].format === 'tf' ? null : -1, {});
  } while (session.next(S));
  const r = session.finish(S);
  assert.strictEqual(r.graded.length, 10);
  assert.strictEqual(S.items.length, 10);
});

t('exam mode: covers every question in the selected topics', () => {
  game.reset();
  game.load();
  game.P.settings.mods = [1];
  const pool = session.pool(game.P.settings);
  const S = session.create('exam');
  assert.ok(pool.length > 30, 'module 1 pool should exceed the old 30 cap: ' + pool.length);
  assert.strictEqual(S.items.length, pool.length);
  assert.strictEqual(new Set(S.items.map((i) => i.id)).size, pool.length);
  game.P.settings.mods = [];
  assert.strictEqual(session.create('exam').items.length, session.pool(game.P.settings).length);
});

t('match with repeated left labels accepts either assignment', () => {
  const q = session.question('o246');
  const same = q.pairs.map((p, i) => i).filter((i) => q.pairs[i].left === q.pairs[0].left);
  assert.ok(same.length >= 2);
  const resp = Object.fromEntries(q.pairs.map((p, i) => [i, p.right]));
  [resp[same[0]], resp[same[1]]] = [resp[same[1]], resp[same[0]]];
  assert.ok(session.check({ format: 'match', q }, resp));
  const bad = Object.assign({}, resp, { [same[0]]: q.pairs.find((p) => p.left !== q.pairs[0].left).right });
  assert.ok(!session.check({ format: 'match', q }, bad));
});

t('Evil Twin bank is included as its own deck', () => {
  const d = BANK.decks.find((x) => x.id === 'evil-twin');
  assert.ok(d && d.count >= 130, 'evil-twin deck');
  assert.ok(BANK.questions.some((q) => q.id.startsWith('e')));
  assert.ok(!BANK.questions.some((q) => /```/.test(q.q)), 'code fences moved to exhibits');
});

t('progress on a merged question id moves to the surviving id', () => {
  game.reset();
  game.load();
  const [oldId, newId] = Object.entries(BANK.aliases).find(([o]) => o.startsWith('l'));
  game.P.cards[oldId] = Object.assign(srs.newCard(oldId), { seen: 3, reps: 2, interval: 6 });
  session.init(BANK);
  assert.ok(!game.P.cards[oldId]);
  assert.strictEqual(game.P.cards[newId].reps, 2);
  assert.strictEqual(game.P.cards[newId].id, newId);
});

/* ---------- Quest Map ---------- */

const allLevels = () => LEVELS.worlds.flatMap((w) => w.levels);
const pass1 = (id, pct) => levels.record(id, { accuracy: pct == null ? 1 : pct, results: [] });

t('levels: every bank question is in exactly one level; sizes 12-18; one boss per world', () => {
  const seen = new Map();
  for (const l of allLevels()) {
    assert.ok(l.ids.length >= 12 && l.ids.length <= 18, l.id + ' size ' + l.ids.length);
    for (const id of l.ids) {
      assert.ok(!seen.has(id), id + ' in ' + seen.get(id) + ' and ' + l.id);
      seen.set(id, l.id);
    }
  }
  assert.strictEqual(seen.size, BANK.questions.length);
  for (const q of BANK.questions) assert.ok(seen.has(q.id), q.id);
  assert.strictEqual(LEVELS.worlds.length, 8);
  for (const w of LEVELS.worlds) {
    assert.strictEqual(w.levels.filter((l) => l.boss).length, 1, 'world ' + w.mod);
    assert.ok(w.levels[w.levels.length - 1].boss);
    // Module-tagged questions stay in their own world.
    for (const l of w.levels) for (const id of l.ids) if (session.question(id).mod) assert.strictEqual(session.question(id).mod, w.mod, id);
  }
});

t('levels: star thresholds', () => {
  const std = levels.level('w1-l1');
  const boss = levels.level(LEVELS.worlds[0].levels.slice(-1)[0].id);
  assert.deepStrictEqual([0.59, 0.6, 0.8, 0.94, 0.95, 1].map((p) => levels.starsFor(std, p)), [0, 1, 2, 2, 3, 3]);
  assert.deepStrictEqual([0.69, 0.7, 0.85, 0.99, 1].map((p) => levels.starsFor(boss, p)), [0, 1, 2, 2, 3]);
  assert.strictEqual(levels.starsFor(levels.FINAL, 0.95), 3);
});

t('levels: unlock rules (worlds open, linear inside, final gated on bosses)', () => {
  game.reset();
  game.load();
  for (const w of LEVELS.worlds) {
    assert.ok(levels.isUnlocked(w.levels[0].id), w.levels[0].id);
    assert.ok(!levels.isUnlocked(w.levels[1].id), w.levels[1].id);
  }
  assert.ok(!levels.isUnlocked('final'));
  pass1('w3-l1', 0.5); // fail: no unlock
  assert.ok(!levels.isUnlocked('w3-l2'));
  pass1('w3-l1', 0.6);
  assert.ok(levels.isUnlocked('w3-l2'));
  assert.strictEqual(levels.nextOf('w3-l1'), 'w3-l2');
  let last;
  for (const w of LEVELS.worlds) for (const l of w.levels) last = pass1(l.id);
  assert.ok(last.finalUnlocked && last.bossDown);
  assert.ok(levels.isUnlocked('final'));
  assert.strictEqual(levels.totalStars(), 3 * allLevels().length);
  assert.strictEqual(levels.frontier(), 'final');
});

t('levels: record keeps the best result', () => {
  game.reset();
  game.load();
  assert.ok(pass1('w2-l1', 0.85).newBest);
  const worse = pass1('w2-l1', 0.65);
  assert.ok(!worse.newBest);
  assert.strictEqual(worse.stars, 1);
  assert.strictEqual(levels.best('w2-l1').stars, 2);
  assert.strictEqual(levels.best('w2-l1').pct, 0.85);
  assert.ok(pass1('w2-l1', 0.9).newBest);
});

t('levels: grand final sample is ~100 unique ids, spread over worlds, weighted to misses', () => {
  game.reset();
  game.load();
  const ids = levels.sampleFinal();
  assert.strictEqual(ids.length, 100);
  assert.strictEqual(new Set(ids).size, 100);
  for (const id of ids) assert.ok(session.question(id), id);
  const worldOf = new Map(LEVELS.worlds.flatMap((w) => w.levels.flatMap((l) => l.ids.map((id) => [id, w.mod]))));
  assert.strictEqual(new Set(ids.map((id) => worldOf.get(id))).size, 8);
  // Mark 50 questions of world 4 as missed: they should be over-represented.
  const w4 = LEVELS.worlds.find((w) => w.mod === 4).levels.flatMap((l) => l.ids);
  const missed = w4.slice(0, 50);
  levels.record('w4-l1', { accuracy: 0, results: missed.map((id) => ({ id, correct: false })) });
  let hits = 0;
  const runs = 40;
  for (let i = 0; i < runs; i++) hits += levels.sampleFinal().filter((id) => missed.includes(id)).length;
  const quota = levels.sampleFinal().filter((id) => worldOf.get(id) === 4).length;
  const uniform = (quota * missed.length) / w4.length;
  assert.ok(hits / runs > uniform * 1.6, `missed avg ${hits / runs} vs uniform ${uniform}`);
  // A later correct answer works a miss off.
  levels.record('w4-l1', { accuracy: 1, results: [{ id: missed[0], correct: true }] });
  assert.ok(!game.P.levels.missed[missed[0]]);
});

t('level mode: XP only, no SM-2 / daily goal', () => {
  game.reset();
  game.load();
  const lv = levels.level('w5-l1');
  const before = { today: game.P.today.correct };
  const S = session.create('level', { ids: levels.idsFor(lv.id), levelId: lv.id });
  assert.strictEqual(S.items.length, lv.ids.length);
  assert.deepStrictEqual(S.items.map((i) => i.id).sort(), lv.ids.slice().sort());
  let k = 0;
  do {
    const it = S.items[S.pos];
    const right = k++ % 2 === 0;
    let resp;
    if (it.format === 'match') resp = right ? Object.fromEntries(it.q.pairs.map((p, i) => [i, p.right])) : {};
    else if (it.format === 'multi') resp = right ? it.q.answer.slice() : [];
    else resp = right ? it.q.answer[0] : it.q.options.findIndex((_, i) => !it.q.answer.includes(i));
    const fb = session.answer(S, resp, {});
    assert.strictEqual(fb.correct, right, it.id);
  } while (session.next(S));
  const r = session.finish(S);
  assert.strictEqual(S.items.length, lv.ids.length, 'no relearn items added');
  assert.strictEqual(Object.keys(game.P.cards).length, 0);
  assert.strictEqual(game.P.today.correct, before.today);
  assert.ok(r.xp > 0 && game.P.xp.total === r.xp);
  assert.strictEqual(r.total, lv.ids.length);
  assert.strictEqual(r.levelId, lv.id);
  assert.strictEqual(r.right, Math.ceil(lv.ids.length / 2));
});

t('old profile gains theme + audio defaults without losing data', () => {
  const saved = store['devnetQuest.v1'];
  store['devnetQuest.v1'] = JSON.stringify({ name: 'Old', settings: { goal: 25, sound: false }, cards: { o1: { ef: 2.5, reps: 1, interval: 1, due: 0, lapses: 0 } } });
  game.load();
  const st = game.P.settings;
  assert.strictEqual(st.theme, 'auto');
  assert.strictEqual(st.music, true);
  assert.strictEqual(st.sfxVol, 6);
  assert.strictEqual(st.musicVol, 3);
  assert.strictEqual(st.goal, 25);
  assert.strictEqual(st.sound, false);
  assert.strictEqual(game.P.name, 'Old');
  assert.ok(game.P.cards.o1);
  if (saved == null) delete store['devnetQuest.v1'];
  else store['devnetQuest.v1'] = saved;
  game.load();
});

console.log(`\n${pass} passed`);
