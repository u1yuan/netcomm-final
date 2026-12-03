/*
 * Study sessions: building a batch, choosing a question format per card,
 * generating true/false items from MCQ/multi/match questions, in-session
 * relearning steps, and grading through SM-2.
 *
 * Modes:
 *   learn    - due reviews first, then new cards. Wrong answers
 *              come back later in the same session (T/F check, then the full question).
 *   exam     - every question in the selected topics, shuffled, one attempt each, scored at the end.
 *   level    - Quest Map arcade level: XP and combo only, no SM-2.
 */
(function (DQ) {
  'use strict';
  const { srs, game } = DQ;
  const RELEARN_GAP = 3; // re-ask a missed card after this many other items
  const MAX_RELEARN = 3;

  let BANK, byId;
  function init(bank) {
    BANK = bank;
    byId = new Map(bank.questions.map((q) => [q.id, q]));
    migrateAliases(bank.aliases || {});
  }

  /** If a rebuild merged a question into another, carry its saved progress over (keep the more-practised card). */
  function migrateAliases(aliases) {
    const cards = game.P.cards;
    let moved = false;
    for (const [oldId, newId] of Object.entries(aliases)) {
      const c = cards[oldId];
      if (!c || byId.has(oldId)) continue;
      if (!cards[newId] || cards[newId].seen < c.seen) cards[newId] = Object.assign({}, c, { id: newId });
      delete cards[oldId];
      moved = true;
    }
    if (moved) game.save();
  }
  const question = (id) => byId.get(id);

  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  /** Questions selected by the deck/module filters in settings. */
  function pool(settings) {
    const decks = settings.decks || [];
    const mods = settings.mods || [];
    return BANK.questions.filter(
      (q) => (!decks.length || q.sources.some((s) => decks.includes(s.deck))) && (!mods.length || mods.includes(q.mod))
    );
  }

  const cardOf = (id) => game.P.cards[id] || srs.newCard(id);

  function counts(qs, now) {
    const c = { new: 0, learning: 0, review: 0, mastered: 0, due: 0, total: qs.length };
    for (const q of qs) {
      const card = game.P.cards[q.id];
      c[srs.stateOf(card)]++;
      if (card && srs.isDue(card, now)) c.due++;
    }
    return c;
  }

  /* ---------- item generation ---------- */

  function tfFrom(q, preferWrong) {
    if (q.type === 'match') {
      const p = pick(q.pairs);
      const others = q.pairs.filter((x) => x !== p).map((x) => x.right).concat(q.distractors || []);
      const truth = !others.length || Math.random() < 0.5;
      return { left: p.left, right: truth ? p.right : pick(others), truth };
    }
    const correct = q.answer;
    const wrongIdx = q.options.map((_, i) => i).filter((i) => !correct.includes(i));
    let idx;
    if (preferWrong != null && wrongIdx.includes(preferWrong)) idx = preferWrong;
    else idx = Math.random() < 0.5 || !wrongIdx.length ? pick(correct) : pick(wrongIdx);
    return { option: q.options[idx], truth: correct.includes(idx), multi: q.type === 'multi' };
  }

  function firstFormat(q, card) {
    if (q.type === 'match') return 'match';
    if (q.type === 'multi') return 'multi';
    const st = srs.stateOf(card);
    if (st === 'new') return 'mcq';
    if (st === 'learning') return 'tf';
    return 'recall'; // review & mastered: think first, then reveal the options
  }

  function makeItem(id, format, extra) {
    const q = question(id);
    const item = Object.assign({ id, format, q }, extra || {});
    if (format === 'tf') item.tf = tfFrom(q, item.preferWrong);
    if (format === 'mcq' || format === 'recall' || format === 'multi') item.order = shuffle(q.options.map((_, i) => i));
    if (format === 'match') {
      item.lefts = shuffle(q.pairs.map((_, i) => i)); // pair indices (labels can repeat)
      item.rights = shuffle(q.pairs.map((p) => p.right).concat(q.distractors || []));
    }
    return item;
  }

  /* ---------- session ---------- */

  function create(mode, opts) {
    const now = Date.now();
    const s = game.P.settings;
    const qs = opts && opts.ids ? opts.ids.map(question).filter(Boolean) : pool(s);
    let ids = [];
    if (mode === 'learn') {
      const batch = s.batch;
      const due = qs.filter((q) => srs.isDue(cardOf(q.id), now)).sort((a, b) => cardOf(a.id).due - cardOf(b.id).due);
      const fresh = shuffle(qs.filter((q) => !game.P.cards[q.id]));
      ids = due.slice(0, batch).map((q) => q.id);
      // Always keep a few new cards in the mix so progress never stalls behind reviews.
      const newSlots = Math.max(Math.min(3, fresh.length), batch - ids.length);
      ids = ids.slice(0, Math.max(0, batch - Math.min(newSlots, fresh.length))).concat(fresh.slice(0, newSlots).map((q) => q.id));
      if (!ids.length) {
        // Nothing due and nothing new: practise the weakest cards early.
        ids = qs
          .slice()
          .sort((a, b) => cardOf(a.id).ef - cardOf(b.id).ef || cardOf(a.id).due - cardOf(b.id).due)
          .slice(0, batch)
          .map((q) => q.id);
      }
      ids = shuffle(ids);
    } else if (mode === 'exam') {
      ids = shuffle(qs).slice(0, (opts && opts.count) || qs.length).map((q) => q.id);
    } else if (mode === 'level') {
      ids = shuffle(qs.map((q) => q.id));
    }

    const items = ids.map((id) => {
      if (mode === 'exam' || mode === 'level') {
        const q = question(id);
        return makeItem(id, q.type === 'match' ? 'match' : q.type === 'multi' ? 'multi' : 'mcq');
      }
      return makeItem(id, firstFormat(question(id), cardOf(id)));
    });

    return {
      mode,
      levelId: (opts && opts.levelId) || null,
      items,
      pos: 0,
      startedAt: now,
      combo: 0,
      run: 0, // every correct answer in a row, relearn steps included (drives the combo-hit pitch)
      bestCombo: 0,
      xp: 0,
      firstTry: { right: 0, wrong: 0 },
      pending: new Map(), // id -> relearn attempts used (card was missed this session)
      done: new Set(),
      graded: [], // {id, before, after}
      results: [], // per item {id, correct, format}
    };
  }

  /** Is the given response correct for the item? response depends on format. */
  function check(item, response) {
    const q = item.q;
    switch (item.format) {
      case 'tf':
        return response === item.tf.truth;
      case 'mcq':
      case 'recall':
        return q.answer.length === 1 && response === q.answer[0];
      case 'multi': {
        if (!Array.isArray(response)) return false;
        const a = q.answer.slice().sort().join(',');
        return response.slice().sort().join(',') === a;
      }
      case 'match':
        return matchCorrectness(q, response).every(Boolean);
    }
    return false;
  }

  /**
   * Per-pair correctness for a match response {pairIndex: rightText}.
   * When a left label repeats (e.g. two "application layer" rows), any assignment of
   * that label's correct descriptions across its rows is accepted.
   */
  function matchCorrectness(q, response) {
    if (!response || typeof response !== 'object') return q.pairs.map(() => false);
    const remaining = new Map();
    q.pairs.forEach((p) => remaining.set(p.left, (remaining.get(p.left) || []).concat(p.right)));
    return q.pairs.map((p, i) => {
      const pool = remaining.get(p.left);
      const k = pool.indexOf(response[i]);
      if (k === -1) return false;
      pool.splice(k, 1);
      return true;
    });
  }

  /**
   * Apply an answer. Returns a feedback object for the UI:
   * {correct, xp, combo, run, multiplier, milestone, events[], nextDays, relearn}
   */
  function answer(S, response, meta) {
    const now = Date.now();
    const item = S.items[S.pos];
    const correct = check(item, response);
    const fb = { correct, xp: 0, combo: 0, multiplier: 1, events: [], nextDays: null };
    S.run = correct ? (S.run || 0) + 1 : 0;
    fb.run = S.run;
    const P = game.P;
    fb.events.push(...game.rollover(now));
    P.stats.answered++;
    S.results.push({ id: item.id, correct, format: item.format, relearn: !!item.relearn });

    if (S.mode === 'level') {
      // Arcade: XP and combo only. No SM-2, daily goal or relearn steps.
      if (correct) {
        P.stats.correct++;
        S.firstTry.right++;
        S.combo++;
        S.bestCombo = Math.max(S.bestCombo, S.combo);
        fb.combo = S.combo;
        fb.multiplier = game.comboMultiplier(S.combo);
        fb.milestone = game.isComboMilestone(S.combo);
        fb.xp = Math.round((game.RULES.xp[item.format] || 10) * fb.multiplier);
        game.addXp(fb.xp);
        S.xp += fb.xp;
      } else {
        S.firstTry.wrong++;
        S.combo = 0;
      }
      game.save();
      return fb;
    }

    const isFirst = !item.relearn;
    const card = cardOf(item.id);

    if (correct) {
      P.stats.correct++;
      if (isFirst) {
        S.firstTry.right++;
        S.combo++;
        S.bestCombo = Math.max(S.bestCombo, S.combo);
        P.stats.bestCombo = Math.max(P.stats.bestCombo, S.combo);
      }
      fb.combo = S.combo;
      fb.multiplier = isFirst ? game.comboMultiplier(S.combo) : 1;
      fb.milestone = isFirst && game.isComboMilestone(S.combo);
      const base = item.relearn ? game.RULES.xp.relearn : game.RULES.xp[item.format === 'recall' ? 'recall' : item.format] || 10;
      fb.xp = Math.round(base * fb.multiplier);
      game.addXp(fb.xp);
      S.xp += fb.xp;
      // Daily goal counts honest first-try answers and relearned ones (the effort is real).
      fb.events.push(...game.addCorrect(now));

      const finishes = isFirst || item.final;
      if (finishes && S.mode !== 'exam' && !S.done.has(item.id)) {
        const q = isFirst
          ? srs.gradeAttempt({ correct: true, format: item.format === 'recall' ? 'mcq' : item.format, recallFirst: item.format === 'recall', slow: meta && meta.slow })
          : srs.Q.RETRY_OK;
        commit(S, item.id, card, q, now, fb);
      } else if (S.mode === 'exam' && !S.done.has(item.id)) {
        commit(S, item.id, card, srs.gradeAttempt({ correct: true, format: item.format === 'mcq' ? 'mcq' : item.format }), now, fb);
      }
    } else {
      if (isFirst) {
        S.firstTry.wrong++;
        S.combo = 0;
        game.rememberMiss(item.id);
      }
      if (S.mode === 'exam') {
        commit(S, item.id, card, srs.Q.WRONG, now, fb);
      } else {
        const used = S.pending.get(item.id) || 0;
        if (used < MAX_RELEARN) {
          S.pending.set(item.id, used + 1);
          // Step 1: a quick T/F that targets the misconception (the option they picked).
          // Step 2: the full question again; finishing it closes the card for this session.
          const preferWrong = typeof response === 'number' ? response : null;
          const insertAt = Math.min(S.items.length, S.pos + 1 + RELEARN_GAP);
          const followUps = [];
          if (item.q.type !== 'match' || item.format !== 'tf') followUps.push(makeItem(item.id, 'tf', { relearn: true, preferWrong }));
          followUps.push(makeItem(item.id, item.q.type === 'match' ? 'match' : item.q.type === 'multi' ? 'multi' : 'mcq', { relearn: true, final: true }));
          S.items.splice(insertAt, 0, followUps[0]);
          if (followUps[1]) S.items.splice(Math.min(S.items.length, insertAt + 1 + RELEARN_GAP), 0, followUps[1]);
          fb.relearn = true;
        }
      }
    }
    game.save();
    return fb;
  }

  function commit(S, id, card, q, now, fb) {
    const after = srs.review(card, q, now, { examDate: game.P.settings.examDate ? new Date(game.P.settings.examDate + 'T00:00:00').getTime() : 0 });
    game.P.cards[id] = after;
    S.done.add(id);
    S.pending.delete(id);
    S.graded.push({ id, before: srs.stateOf(card), after: srs.stateOf(after), q });
    fb.nextDays = after.interval;
    fb.state = srs.stateOf(after);
    if (srs.stateOf(card) !== 'mastered' && fb.state === 'mastered') fb.events.push({ type: 'mastered' });
  }

  /** Advance; returns false when the session is over. */
  function next(S) {
    S.pos++;
    return S.pos < S.items.length;
  }

  /** Close out: cards missed and never relearned get a lapse grade. */
  function finish(S) {
    const now = Date.now();
    for (const id of S.pending.keys()) {
      if (!S.done.has(id)) commit(S, id, cardOf(id), srs.Q.WRONG, now, { events: [] });
    }
    game.P.stats.sessions++;
    game.save();
    const firstTotal = S.firstTry.right + S.firstTry.wrong;
    return {
      mode: S.mode,
      levelId: S.levelId,
      total: S.items.length,
      xp: S.xp,
      bestCombo: S.bestCombo,
      accuracy: firstTotal ? S.firstTry.right / firstTotal : 0,
      right: S.firstTry.right,
      wrong: S.firstTry.wrong,
      ms: now - S.startedAt,
      graded: S.graded,
      results: S.results,
    };
  }

  DQ.session = { init, question, pool, counts, create, answer, next, finish, check, matchCorrectness, shuffle };
})((window.DQ = window.DQ || {}));
