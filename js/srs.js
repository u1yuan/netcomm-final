/*
 * SM-2 scheduler adapted for multiple-choice (MCQ) and true/false (T/F) items.
 *
 * Classic SM-2 asks the learner to self-grade 0-5. Here the grade is derived from
 * what actually happened, because a correct MCQ/T-F answer can be a lucky guess:
 *
 *   wrong answer ............................ q = 1   (lapse: interval resets)
 *   correct after a wrong try in-session .... q = 2   (still a lapse)
 *   T/F correct ............................. q = 3   (50% guess rate: weak evidence)
 *   MCQ correct, options visible ............ q = 4   (recognition)
 *   MCQ correct, recall-first (options hidden
 *     until the learner commits to recalling) q = 5   (recall)
 *   multi-select / match fully correct ...... q = 5   (guessing is very unlikely)
 *   slower than the time budget ............. q - 1  (but never below 3 when correct)
 *
 * SM-2 rules kept as published: EF' = EF + (0.1 - (5-q)(0.08 + 0.02(5-q))), EF >= 1.3;
 * q < 3 resets repetitions; intervals 1, 6, then round(prev * EF).
 *
 * Additions for short exam prep:
 *   - Learning steps inside a session (re-ask a missed card after a few others).
 *   - A card is "mastered" after 3 successful reviews in a row with a recall-strength
 *     answer (q >= 4). T/F alone can never master a card.
 *   - Optional exam date: intervals are capped so every card is seen again before it.
 */
(function (DQ) {
  'use strict';

  const DAY = 864e5;
  const MIN_EF = 1.3;
  const START_EF = 2.5;
  const MASTER_STREAK = 3;

  const Q = { WRONG: 1, RETRY_OK: 2, TF_OK: 3, MCQ_OK: 4, RECALL_OK: 5 };

  function newCard(id) {
    return { id, ef: START_EF, reps: 0, interval: 0, due: 0, lapses: 0, seen: 0, strong: 0, last: 0 };
  }

  /** Grade an attempt. attempt = {correct, format: 'mcq'|'tf'|'multi'|'match', recallFirst, retried, slow} */
  function gradeAttempt(a) {
    if (!a.correct) return Q.WRONG;
    if (a.retried) return Q.RETRY_OK;
    let q;
    if (a.format === 'tf') q = Q.TF_OK;
    else if (a.format === 'multi' || a.format === 'match') q = Q.RECALL_OK;
    else q = a.recallFirst ? Q.RECALL_OK : Q.MCQ_OK;
    if (a.slow) q = Math.max(Q.TF_OK, q - 1);
    return q;
  }

  function startOfLocalDay(t) {
    const d = new Date(t);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  /** Apply SM-2 to a card. Returns a new card object; never mutates the input. */
  function review(card, q, now, opts) {
    opts = opts || {};
    const c = Object.assign({}, card);
    c.seen++;
    c.last = now;
    c.ef = Math.max(MIN_EF, c.ef + (0.1 - (5 - q) * (0.08 + 0.02 * (5 - q))));
    if (q < 3) {
      if (c.reps > 0) c.lapses++;
      c.reps = 0;
      c.interval = 0;
      c.strong = 0;
    } else {
      c.reps++;
      c.interval = c.reps === 1 ? 1 : c.reps === 2 ? 6 : Math.round(c.interval * c.ef);
      c.strong = q >= 4 ? c.strong + 1 : c.strong;
    }
    if (opts.examDate && c.interval > 0) {
      const daysLeft = Math.floor((startOfLocalDay(opts.examDate) - startOfLocalDay(now)) / DAY);
      // Keep at least one more look before the exam, and a final look the day before.
      if (daysLeft >= 2) c.interval = Math.min(c.interval, Math.max(1, Math.floor(daysLeft / 2)));
      else c.interval = Math.min(c.interval, 1);
    }
    // Due at local midnight so "due today" matches what a person expects.
    c.due = c.interval === 0 ? now : startOfLocalDay(now) + c.interval * DAY;
    return c;
  }

  /** new | learning | review | mastered (mastered cards still come back when due). */
  function stateOf(card) {
    if (!card || card.seen === 0) return 'new';
    if (card.reps === 0) return 'learning';
    if (card.strong >= MASTER_STREAK) return 'mastered';
    return 'review';
  }

  const isDue = (card, now) => card.seen > 0 && card.due <= now;

  /** Interval tiers for the "next review" badge (shown on every correct answer). */
  const TIERS = [
    { days: 1, name: 'Spark' },
    { days: 3, name: 'Ember' },
    { days: 6, name: 'Flame' },
    { days: 14, name: 'Blaze' },
    { days: 30, name: 'Star' },
    { days: 90, name: 'Nova' },
  ];
  function tierOf(days) {
    let t = null;
    for (const x of TIERS) if (days >= x.days) t = x;
    return t;
  }

  DQ.srs = { Q, DAY, newCard, gradeAttempt, review, stateOf, isDue, startOfLocalDay, tierOf, MASTER_STREAK };
})((window.DQ = window.DQ || {}));
