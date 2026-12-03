/*
 * Persistent profile + motivation systems: streaks, XP, combo, weekly XP.
 * Everything is stored locally in the browser (localStorage).
 */
(function (DQ) {
  'use strict';
  const { DAY, startOfLocalDay } = DQ.srs;
  const KEY = 'devnetQuest.v1';

  const RULES = {
    freezeEvery: 7, // earn a streak freeze every 7-day streak milestone
    freezeMax: 2,
    goals: [10, 15, 25, 40], // correct answers per day
    combo: [
      { at: 3, x: 1.5 },
      { at: 5, x: 2 },
      { at: 10, x: 2.5 },
      { at: 15, x: 3 },
      { at: 25, x: 4 },
    ],
    xp: { mcq: 10, recall: 15, tf: 5, multi: 15, match: 15, relearn: 2 },
  };

  const STREAK_TIERS = [
    { days: 1, name: 'Spark', msg: 'You started a streak!' },
    { days: 3, name: 'Kindling', msg: 'Three days in. It is becoming a habit.' },
    { days: 7, name: 'Campfire', msg: 'A full week. You earned a streak freeze.' },
    { days: 14, name: 'Bonfire', msg: 'Two weeks of steady practice.' },
    { days: 30, name: 'Wildfire', msg: 'A month. This is who you are now.' },
  ];

  const dayKey = (t) => {
    const d = new Date(t);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  const weekKey = (t) => {
    const d = new Date(startOfLocalDay(t));
    const dow = (d.getDay() + 6) % 7; // Monday = 0
    return dayKey(d.getTime() - dow * DAY);
  };

  function defaults() {
    return {
      name: '',
      cards: {}, // id -> srs card
      settings: { goal: 15, batch: 10, sound: true, haptics: true, examDate: '', decks: [], mods: [], notifAsked: 0, theme: 'auto', music: true, sfxVol: 6, musicVol: 3 },
      streak: { count: 0, best: 0, lastDay: '', freezes: 0, history: {} }, // history: day -> 'goal'|'freeze'
      today: { day: '', correct: 0, xp: 0 },
      xp: { total: 0, week: '', weekXp: 0 },
      stats: { sessions: 0, answered: 0, correct: 0, bestCombo: 0 },
      misses: [], // recent missed card ids
      friends: {}, // name -> last imported share card
      levels: { best: {}, missed: {} }, // Quest Map: levelId -> {stars, pct, at}; qid -> miss count
      seenTiers: 0,
    };
  }

  function deepMerge(base, saved) {
    for (const k of Object.keys(saved || {})) {
      if (saved[k] && typeof saved[k] === 'object' && !Array.isArray(saved[k]) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) deepMerge(base[k], saved[k]);
      else base[k] = saved[k];
    }
    return base;
  }

  let P;
  function load() {
    try {
      P = deepMerge(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}'));
    } catch (e) {
      P = defaults();
    }
    delete P.hearts; // lives were removed (2026-12-03); drop the old field from saved profiles
    rollover(Date.now());
    return P;
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(P));
    } catch (e) {
      /* storage full or blocked: keep running in memory */
    }
  }

  /** Called on load and before every answer: handles day changes, missed days, freezes. */
  function rollover(now) {
    const today = dayKey(now);
    const events = [];
    if (P.today.day !== today) {
      P.today = { day: today, correct: 0, xp: 0 };
    }
    // Streak: if yesterday wasn't completed, use freezes for each missed day, else reset.
    const s = P.streak;
    if (s.count > 0 && s.lastDay) {
      const gap = Math.round((startOfLocalDay(now) - startOfLocalDay(new Date(s.lastDay + 'T00:00:00').getTime())) / DAY);
      if (gap > 1) {
        const missed = gap - 1;
        if (s.freezes >= missed) {
          for (let i = 1; i <= missed; i++) s.history[dayKey(now - i * DAY)] = 'freeze';
          s.freezes -= missed;
          s.lastDay = dayKey(now - DAY);
          events.push({ type: 'freezeUsed', n: missed });
        } else {
          events.push({ type: 'streakLost', was: s.count });
          s.count = 0;
        }
      }
    }
    if (P.xp.week !== weekKey(now)) {
      P.xp.week = weekKey(now);
      P.xp.weekXp = 0;
    }
    return events;
  }

  function comboMultiplier(combo) {
    let x = 1;
    for (const c of RULES.combo) if (combo >= c.at) x = c.x;
    return x;
  }
  const isComboMilestone = (combo) => RULES.combo.some((c) => c.at === combo) || (combo > 25 && combo % 5 === 0);

  /** Record a counted correct answer toward the daily goal. Returns events (goal reached, streak tier...). */
  function addCorrect(now) {
    const events = [];
    P.today.correct++;
    const s = P.streak;
    const today = dayKey(now);
    if (P.today.correct >= P.settings.goal && s.lastDay !== today) {
      s.count++;
      s.best = Math.max(s.best, s.count);
      s.lastDay = today;
      s.history[today] = 'goal';
      events.push({ type: 'goal', streak: s.count });
      if (s.count % RULES.freezeEvery === 0 && s.freezes < RULES.freezeMax) {
        s.freezes++;
        events.push({ type: 'freezeEarned' });
      }
      const tier = tierOf(s.count);
      if (tier && tier.days === s.count) events.push({ type: 'tier', tier });
    }
    if (P.today.correct === P.settings.goal * 2) events.push({ type: 'doubleGoal' });
    return events;
  }

  function addXp(n) {
    P.xp.total += n;
    P.xp.weekXp += n;
    P.today.xp += n;
  }

  function tierOf(days) {
    let t = null;
    for (const x of STREAK_TIERS) if (days >= x.days) t = x;
    return t;
  }

  const goalMetToday = () => P.streak.lastDay === dayKey(Date.now());
  const streakAtRisk = (now) => P.streak.count > 0 && !goalMetToday() && new Date(now).getHours() >= 18;

  function rememberMiss(id) {
    P.misses = [id, ...P.misses.filter((x) => x !== id)].slice(0, 40);
  }

  function reset() {
    P = defaults();
    save();
  }

  DQ.game = {
    RULES,
    STREAK_TIERS,
    load,
    save,
    get P() {
      return P;
    },
    rollover,
    comboMultiplier,
    isComboMilestone,
    addCorrect,
    addXp,
    tierOf,
    goalMetToday,
    streakAtRisk,
    rememberMiss,
    dayKey,
    weekKey,
    reset,
  };
})((window.DQ = window.DQ || {}));
