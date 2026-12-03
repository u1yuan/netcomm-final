/* DevNet Quest: screens and flow. */
(function (DQ) {
  'use strict';
  const { srs, game, session, fx, levels, art } = DQ;
  const I = art.icon;
  const BANK = window.REVIEWER_BANK;
  const root = document.getElementById('app');
  const now = () => Date.now();
  const esc = (s) => String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
  const text = (s) => esc(s).replace(/\n/g, '<br>');
  const KEYS = '123456789';

  let S = null; // active session
  let fbOpen = null; // current feedback (after answering)
  let itemStart = 0;
  let pendingEvents = [];
  let tempPicks = [];
  let matchPicks = {};
  let matchLeft = null;
  let revealed = false;
  let autoTimer = null;

  /* ---------------- helpers ---------------- */

  function fmtMs(ms) {
    const s = Math.round(ms / 1000);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  function fmtDays(d) {
    if (d <= 0) return 'later today';
    if (d === 1) return 'tomorrow';
    return 'in ' + d + ' days';
  }
  function streakHtml() {
    const P = game.P;
    const met = game.goalMetToday();
    return `<span class="chip streak ${met ? 'lit' : ''}" title="Day streak. Freezes held: ${P.streak.freezes}">${I('flame')} ${P.streak.count}${P.streak.freezes ? `<small>${I('freeze')}${P.streak.freezes}</small>` : ''}</span>`;
  }
  function ring(frac, label, sub) {
    const r = 42;
    const c = 2 * Math.PI * r;
    return `<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${r}" class="ring-bg"/><circle cx="50" cy="50" r="${r}" class="ring-fg" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - Math.min(1, frac))}"/></svg><div class="ring-label"><b>${label}</b><span>${sub}</span></div>`;
  }
  function masteryBar(c) {
    const t = Math.max(1, c.total);
    const seg = (k) => `<i class="m-${k}" style="width:${(100 * c[k]) / t}%"></i>`;
    return `<div class="mbar">${seg('mastered')}${seg('review')}${seg('learning')}${seg('new')}</div>`;
  }
  const filterLabel = () => {
    const s = game.P.settings;
    const parts = [];
    if (s.mods.length) parts.push(s.mods.map((m) => 'M' + m).join(', '));
    if (s.decks.length) parts.push(s.decks.length + ' bank' + (s.decks.length > 1 ? 's' : ''));
    return parts.length ? parts.join(' · ') : 'All questions';
  };

  /* ---------------- home ---------------- */

  function renderHome() {
    S = null;
    fbOpen = null;
    const P = game.P;
    const t = now();
    game.rollover(t);
    const pool = session.pool(P.settings);
    const c = session.counts(pool, t);
    const goal = P.settings.goal;
    const met = game.goalMetToday();
    const toGo = Math.max(0, goal - P.today.correct);
    const risk = game.streakAtRisk(t);
    const zones = zoneSnapshot(t);
    const onlineN = zones.filter((z) => z.state === 'online' || z.state === 'hardened').length;
    const modules = zones.map((z) => `<div class="modrow"><span class="modname"><b>M${z.m}</b> ${esc(z.name)}</span>${masteryBar(z.counts)}<span class="modpct">${Math.round(z.power * 100)}%</span></div>`);
    const examDays = P.settings.examDate ? Math.ceil((new Date(P.settings.examDate + 'T00:00:00') - srs.startOfLocalDay(t)) / srs.DAY) : null;
    const headline = onlineN === 0 ? 'The lab network is dark' : onlineN === zones.length ? 'Every zone is online' : `${onlineN} of ${zones.length} zones online`;
    fx.music.setMood('home');

    root.innerHTML = `
      <header class="top">
        <div class="brand"><span class="logo">${I('signal')}</span> DevNet Quest</div>
        <div class="chips">${streakHtml()}${xpChipHtml()}${musicBtnHtml()}</div>
      </header>
      ${risk ? `<div class="banner risk">${I('flame')}<span>Your ${P.streak.count}-day streak ends at midnight. ${toGo} more correct answer${toGo === 1 ? '' : 's'} to keep it.</span></div>` : ''}
      ${examDays != null && examDays >= 0 ? `<div class="banner exam">${I('calendar')}<span>Exam ${examDays === 0 ? 'is today. Good luck!' : 'in ' + examDays + ' day' + (examDays === 1 ? '' : 's') + '. Reviews are scheduled to land before it.'}</span></div>` : ''}
      <section class="card hero">
        <div class="hero-head">
          <div>
            <div class="eyebrow">Network status</div>
            <h2>${headline}</h2>
            <p class="hero-sub">Master a module to bring its zone online. <b>${c.due}</b> due · <b>${c.new}</b> new</p>
          </div>
        </div>
        ${art.netmap(zones)}
        <div class="zone-legend"><span><i class="m-new"></i>offline</span><span><i class="m-learning"></i>booting</span><span><i class="m-review"></i>online</span><span><i class="m-mastered"></i>hardened</span></div>
        <div class="goal hero-goal">
          <div class="ringwrap">${ring(P.today.correct / goal, P.today.correct + '/' + goal, 'today')}</div>
          <div class="goaltext">
            <h2>${met ? 'Daily goal done' : P.streak.count ? 'Keep your streak going' : 'Start a streak today'}</h2>
            <p class="muted">${met ? `Streak is safe for today. Extra practice still counts toward XP and mastery.` : `${toGo} more correct answer${toGo === 1 ? '' : 's'} to ${P.streak.count ? 'extend your ' + P.streak.count + '-day streak' : 'light day 1'}.`}</p>
          </div>
        </div>
      </section>
      <button class="btn primary big" id="learn">
        <span>${I('play')} Learn</span><small>${Math.min(P.settings.batch, c.due + c.new || P.settings.batch)} cards · ${esc(filterLabel())} · reviews first</small>
      </button>
      ${questMapButtonHtml()}
      <div class="row2">
        <button class="btn ghost" id="exam"><span>${I('exam')} Exam simulation</span><small>All ${pool.length} question${pool.length === 1 ? '' : 's'} · scored at the end</small></button>
        <button class="btn ghost" id="decks"><span>${I('filter')} Choose topics</span><small>${esc(filterLabel())}</small></button>
      </div>
      <div class="divider eyebrow">Progress</div>
      <section class="card">
        <div class="cardhead"><h3>${I('chart')} Zones</h3><span class="legend"><i class="m-mastered"></i>mastered <i class="m-review"></i>reviewing <i class="m-learning"></i>learning <i class="m-new"></i>new</span></div>
        ${masteryBar(session.counts(BANK.questions, t))}
        <div class="mods">${modules.join('')}</div>
      </section>
      ${classBoardHtml()}
      <nav class="foot">
        <button class="link" id="settings">${I('gear')} Settings</button>
        <button class="link" id="how">${I('book')} How it works</button>
      </nav>`;
    on('#learn', () => start('learn'));
    on('#exam', () => start('exam'));
    on('#decks', renderDecks);
    on('#music', toggleMusic);
    root.querySelectorAll('.nm-node').forEach((n) => {
      const go = () => focusZone(+n.dataset.mod);
      n.addEventListener('click', go);
      n.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          go();
        }
      });
    });
    on('#questmap', () => (fx.sound.tap(), renderMap()));
    on('#settings', renderSettings);
    on('#how', renderHow);
    on('#copycard', copyCard);
    on('#addcode', addCode);
    document.title = (c.due ? `(${c.due}) ` : '') + 'DevNet Quest';
  }

  // Per-module mastery, narrated as network zones.
  function zoneSnapshot(t) {
    return Object.entries(BANK.modules).map(([m, name]) => {
      const counts = session.counts(BANK.questions.filter((q) => q.mod === +m), t);
      return { m: +m, name, counts, state: art.zoneState(counts), power: art.zonePower(counts) };
    });
  }
  function focusZone(m) {
    const s = game.P.settings;
    s.mods = [m];
    s.decks = [];
    game.save();
    renderHome();
    fx.toast(`${I('signal')} Routing Learn to Module ${m}: ${esc(BANK.modules[m])}`, 'good', 2600);
    const b = root.querySelector('#learn');
    if (b && !b.disabled) b.focus({ preventScroll: true });
  }
  function xpChipHtml() {
    return `<span class="chip xp" title="XP this week">${I('bolt')} ${game.P.xp.weekXp}</span>`;
  }
  function musicBtnHtml() {
    const on = game.P.settings.music !== false && game.P.settings.sound !== false;
    return `<button class="icon ${on ? 'on' : ''}" id="music" aria-pressed="${on}" aria-label="Background music" title="Background music">${I(on ? 'music' : 'musicOff')}</button>`;
  }
  function toggleMusic() {
    const s = game.P.settings;
    const wasOn = s.music !== false && s.sound !== false;
    s.music = !wasOn;
    if (s.music) s.sound = true;
    game.save();
    fx.applySettings();
    const b = root.querySelector('#music');
    if (b) b.outerHTML = musicBtnHtml();
    on('#music', toggleMusic);
  }

  function questMapButtonHtml() {
    const next = levels.frontier();
    return `<button class="btn big qm-homebtn" id="questmap"><span>${I('map')} Quest Map</span><small>${I('star')} ${levels.totalStars()}/${levels.maxStars()}${next ? ' · next: ' + esc(levels.label(next)) : ' · every level cleared'}</small></button>`;
  }

  function on(sel, fn) {
    const el = root.querySelector(sel);
    if (el) el.addEventListener('click', fn);
  }

  /* ---------------- session ---------------- */

  function start(mode) {
    fx.sound.tap();
    const P = game.P;
    if (!session.pool(P.settings).length) {
      fx.toast('No questions match your topic filter.', 'warn');
      return;
    }
    S = session.create(mode);
    S.events = [];
    S.zonesBefore = zoneSnapshot(now());
    if (!S.items.length) {
      fx.toast('Nothing to study here yet.', 'warn');
      return renderHome();
    }
    renderItem();
  }

  function formatLabel(item) {
    if (item.relearn && item.format === 'tf') return 'Quick check: true or false?';
    if (item.relearn) return 'Try it again';
    switch (item.format) {
      case 'mcq':
        return srs.stateOf(game.P.cards[item.id]) === 'new' ? 'New question' : 'Multiple choice';
      case 'recall':
        return 'Review: recall first';
      case 'tf':
        return 'True or false?';
      case 'multi':
        return 'Choose ' + item.q.answer.length;
      case 'match':
        return 'Match each item';
    }
    return '';
  }

  function renderItem() {
    clearTimeout(autoTimer);
    fbOpen = null;
    tempPicks = [];
    matchPicks = {};
    matchLeft = null;
    revealed = false;
    itemStart = now();
    const item = S.items[S.pos];
    const q = item.q;
    const progress = S.pos / S.items.length;
    if (!S.booted) {
      S.booted = true;
      fx.sound.boot();
      fx.music.setMood(S.mode === 'exam' ? 'exam' : 'learn');
    }
    fx.music.setLayer(S.combo >= 5 ? 2 : S.combo >= 3 ? 1 : 0);
    const modName = S.mode === 'level' ? levels.label(S.levelId) : q.mod ? 'M' + q.mod + ' · ' + BANK.modules[q.mod] : q.sources[0].deckName;
    root.innerHTML = `
      <header class="sesstop">
        <button class="icon" id="quit" aria-label="End session">${I('x')}</button>
        <div class="pbar" data-stage="${comboStage()}"><i style="width:${progress * 100}%"></i></div>
        <span class="chip">${S.pos + 1}/${S.items.length}</span>
      </header>
      <div class="combo ${S.combo >= 3 ? 'on' : ''}" id="combo">${S.combo >= 3 ? comboText() : ''}</div>
      <article class="card qcard">
        <div class="qmeta"><span class="fmt fmt-${item.format}">${formatLabel(item)}</span><span class="muted">${esc(modName)}</span></div>
        ${item.format === 'tf' ? tfStem(item) : `<p class="qtext">${text(q.q)}</p>`}
        ${q.exhibit && item.format !== 'tf' ? `<pre class="exhibit">${esc(q.exhibit)}</pre>` : ''}
        <div id="answers">${answersHtml(item)}</div>
      </article>
      <div id="feedback" class="feedback"></div>`;
    on('#quit', quit);
    bindAnswers(item);
  }

  function comboStage() {
    const x = game.comboMultiplier(S.combo);
    return x > 1 ? game.RULES.combo.findIndex((c) => c.x === x) + 1 : 0;
  }
  function comboText() {
    return `${I('flame')} ${S.combo} in a row · ×${game.comboMultiplier(S.combo)} XP`;
  }

  function tfStem(item) {
    const q = item.q;
    const tf = item.tf;
    let claim;
    if (q.type === 'match') claim = `<b>${esc(tf.left)}</b> matches: “${esc(tf.right)}”`;
    else if (tf.multi) claim = `“${esc(tf.option)}” is one of the correct answers.`;
    else claim = `The answer is: “${esc(tf.option)}”`;
    return `<p class="qtext small">${text(q.q)}</p>${q.exhibit ? `<pre class="exhibit">${esc(q.exhibit)}</pre>` : ''}<p class="claim">${claim}</p>`;
  }

  function answersHtml(item) {
    const q = item.q;
    if (item.format === 'tf')
      return `<div class="tf"><button class="opt tfbtn" data-v="1"><kbd>T</kbd>True</button><button class="opt tfbtn" data-v="0"><kbd>F</kbd>False</button></div>`;
    if (item.format === 'recall' && !revealed)
      return `<div class="recall"><p class="muted">Recall the answer in your head first. Committing to an answer before you see the options builds stronger memory.</p><button class="btn primary" id="reveal">Show options <kbd>Space</kbd></button></div>`;
    if (item.format === 'match') {
      return `<div class="match"><div class="mcol" id="lefts">${item.lefts
        .map((i) => `<button class="opt mleft ${matchLeft === i ? 'sel' : ''} ${matchPicks[i] ? 'paired' : ''}" data-l="${i}">${esc(q.pairs[i].left)}${matchPicks[i] ? `<small>→ ${esc(matchPicks[i])}</small>` : ''}</button>`)
        .join('')}</div><div class="mcol" id="rights">${item.rights
        .map((r) => `<button class="opt mright ${Object.values(matchPicks).includes(r) ? 'used' : ''}" data-r="${esc(r)}">${esc(r)}</button>`)
        .join('')}</div></div><p class="muted">Tap an item on the left, then its match on the right.</p><button class="btn primary" id="submit" ${Object.keys(matchPicks).length === item.lefts.length ? '' : 'disabled'}>Check</button>`;
    }
    const multi = item.format === 'multi';
    return `<div class="opts">${item.order
      .map((orig, pos) => `<button class="opt ${tempPicks.includes(orig) ? 'sel' : ''}" data-o="${orig}"><kbd>${KEYS[pos]}</kbd><span>${text(q.options[orig])}</span></button>`)
      .join('')}</div>${multi ? `<button class="btn primary" id="submit" ${tempPicks.length === q.answer.length ? '' : 'disabled'}>Check (${tempPicks.length}/${q.answer.length})</button>` : ''}`;
  }

  function rerenderAnswers() {
    const item = S.items[S.pos];
    root.querySelector('#answers').innerHTML = answersHtml(item);
    bindAnswers(item);
  }

  function bindAnswers(item) {
    const box = root.querySelector('#answers');
    if (item.format === 'tf') box.querySelectorAll('.tfbtn').forEach((b) => b.addEventListener('click', () => submit(b.dataset.v === '1')));
    else if (item.format === 'recall' && !revealed) box.querySelector('#reveal').addEventListener('click', reveal);
    else if (item.format === 'match') {
      box.querySelectorAll('.mleft').forEach((b) =>
        b.addEventListener('click', () => {
          matchLeft = +b.dataset.l;
          fx.sound.select();
          rerenderAnswers();
        })
      );
      box.querySelectorAll('.mright').forEach((b) =>
        b.addEventListener('click', () => {
          if (matchLeft == null) return;
          for (const k of Object.keys(matchPicks)) if (matchPicks[k] === b.dataset.r) delete matchPicks[k];
          matchPicks[matchLeft] = b.dataset.r;
          const nextLeft = item.lefts.find((l) => !matchPicks[l]);
          matchLeft = nextLeft === undefined ? null : nextLeft;
          fx.sound.select();
          rerenderAnswers();
        })
      );
      box.querySelector('#submit').addEventListener('click', () => submit(Object.assign({}, matchPicks)));
    } else {
      box.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => pickOption(+b.dataset.o)));
      const sm = box.querySelector('#submit');
      if (sm) sm.addEventListener('click', () => submit(tempPicks.slice()));
    }
  }

  function reveal() {
    revealed = true;
    fx.sound.tap();
    rerenderAnswers();
  }

  function pickOption(orig) {
    if (fbOpen) return;
    const item = S.items[S.pos];
    if (item.format === 'multi') {
      const i = tempPicks.indexOf(orig);
      if (i > -1) tempPicks.splice(i, 1);
      else if (tempPicks.length < item.q.answer.length) tempPicks.push(orig);
      fx.sound.select();
      rerenderAnswers();
      return;
    }
    submit(orig);
  }

  function timeBudgetMs(item) {
    const q = item.q;
    const words = (q.q + ' ' + (q.options || []).join(' ')).split(/\s+/).length;
    return (8 + words * 0.35) * 1000;
  }

  function submit(response) {
    if (fbOpen) return;
    const item = S.items[S.pos];
    const elapsed = now() - itemStart;
    const slow = elapsed > timeBudgetMs(item);
    const fb = session.answer(S, response, { slow });
    fb.fast = elapsed < timeBudgetMs(item) * 0.4; // quick answers get an extra whoosh on the combo hit
    fbOpen = fb;
    S.events.push(...fb.events);
    markAnswers(item, response, fb.correct);
    showFeedback(item, fb);
  }

  function markAnswers(item, response, correct) {
    const box = root.querySelector('#answers');
    box.querySelectorAll('button').forEach((b) => (b.disabled = true));
    const q = item.q;
    if (item.format === 'tf') {
      box.querySelectorAll('.tfbtn').forEach((b) => {
        const v = b.dataset.v === '1';
        if (v === item.tf.truth) b.classList.add('right');
        else if (v === response) b.classList.add('wrong');
      });
    } else if (item.format === 'match') {
      const ok = session.matchCorrectness(q, response);
      box.querySelectorAll('.mleft').forEach((b) => b.classList.add(ok[+b.dataset.l] ? 'right' : 'wrong'));
    } else {
      const picked = Array.isArray(response) ? response : [response];
      box.querySelectorAll('.opt').forEach((b) => {
        const o = +b.dataset.o;
        if (q.answer.includes(o)) b.classList.add('right');
        else if (picked.includes(o)) b.classList.add('wrong');
      });
    }
  }

  function correctAnswerHtml(item) {
    const q = item.q;
    if (q.type === 'match') return `<p class="fblabel">Correct pairs</p><ul class="pairs fbans">${q.pairs.map((p) => `<li><b>${esc(p.left)}</b> → ${esc(p.right)}</li>`).join('')}</ul>`;
    const ans = q.answer.map((i) => `<li>${text(q.options[i])}</li>`).join('');
    const label = `<p class="fblabel">Correct answer${q.answer.length > 1 ? 's' : ''}</p>`;
    if (item.format === 'tf') return `<p>The statement was <b>${item.tf.truth ? 'true' : 'false'}</b>.</p>${label}<ul class="fbans">${ans}</ul>`;
    return `${label}<ul class="fbans">${ans}</ul>`;
  }

  function showFeedback(item, fb) {
    const el = root.querySelector('#feedback');
    const q = item.q;
    const stage = fb.multiplier > 1 ? game.RULES.combo.findIndex((c) => c.x === fb.multiplier) + 1 : 0;
    if (fb.correct) {
      // Combo hit: pitch steps up on every correct answer in a row (relearn steps included), with a
      // layer per tier; a new XP multiplier fires the stinger right after the hit.
      fx.sound.hit(fb.run, { fast: fb.fast });
      if (fb.milestone) {
        setTimeout(() => fx.sound.milestone(stage), 110);
        fx.haptic('success');
      } else {
        fx.haptic('medium');
      }
      const tier = fb.nextDays ? srs.tierOf(fb.nextDays) : null;
      const head = fb.milestone ? `${fb.combo} in a row!` : item.relearn ? 'Got it now' : item.format === 'recall' ? 'Recalled!' : 'Correct!';
      el.className = 'feedback show ok' + (fb.milestone ? ' milestone' : '');
      const pbar = root.querySelector('.pbar');
      if (pbar) {
        pbar.querySelector('i').style.width = ((S.pos + 1) / S.items.length) * 100 + '%';
        pbar.classList.add('delivered');
      }
      el.innerHTML = `
        <div class="fbhead">${I('check')}${head}<span class="xpchip">${I('bolt')}+${fb.xp} XP${fb.multiplier > 1 ? ` · ×${fb.multiplier}` : ''}</span></div>
        ${fb.nextDays != null && S.mode === 'learn' ? `<div class="next">Next review ${fmtDays(fb.nextDays)}${tier ? ` · <b>${tier.name}</b> memory` : ''}${fb.state === 'mastered' ? ` · <b>Mastered</b> ${I('shield')}` : ''}</div>` : ''}
        ${q.explanation ? `<details><summary>Why?</summary><p class="expl">${text(q.explanation)}</p></details>` : ''}
        <button class="btn primary cont" id="cont"><span>Continue</span><kbd>Enter</kbd></button>`;
      if (fb.events.some((e) => e.type === 'mastered')) {
        fx.sound.mastered();
        fx.toast(`${I('shield')} Card mastered`, 'good');
      }
      if (fb.events.some((e) => e.type === 'goal')) fx.toast(`${I('flame')} Daily goal reached. Streak extended!`, 'good', 3200);
      if (game.P.settings.autoAdvance !== false && !fb.milestone) autoTimer = setTimeout(advance, 1100);
      el.addEventListener('pointerdown', () => clearTimeout(autoTimer), { once: true });
    } else {
      fx.sound.wrong();
      fx.haptic('soft');
      el.className = 'feedback show no';
      el.innerHTML = `
        <div class="fbhead">${I('x')}Not quite</div>
        ${correctAnswerHtml(item)}
        ${q.explanation ? `<p class="expl">${text(q.explanation)}</p>` : ''}
        ${q.answerImg ? `<details><summary>Answer key image</summary><img src="${esc(q.answerImg)}" alt="Answer key" loading="lazy"></details>` : ''}
        ${fb.relearn ? `<p class="fbnote">${I('retry')}<span>This one comes back in a few questions. Retrieving it again soon is what makes it stick.</span></p>` : ''}
        <button class="btn primary cont" id="cont"><span>Continue</span><kbd>Enter</kbd></button>`;
    }
    on('#cont', advance);
    const c = root.querySelector('#combo');
    if (c) {
      c.className = 'combo ' + (S.combo >= 3 ? 'on bump' : '');
      c.innerHTML = S.combo >= 3 ? comboText() : '';
      const pb = root.querySelector('.pbar');
      if (pb) pb.dataset.stage = comboStage();
      fx.music.setLayer(S.combo >= 5 ? 2 : S.combo >= 3 ? 1 : 0);
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function advance() {
    clearTimeout(autoTimer);
    if (!S) return;
    if (session.next(S)) renderItem();
    else finishSession();
  }

  function quit() {
    if (S && S.results.length && !confirmQuit()) return;
    if (S && S.results.length) finishSession();
    else renderHome();
  }
  function confirmQuit() {
    // Use an inline confirmation instead of window.confirm (which blocks the page).
    const el = root.querySelector('#feedback');
    if (el.dataset.quit) return true;
    el.dataset.quit = '1';
    el.className = 'feedback show warn';
    el.innerHTML = `<div class="fbhead">End this session?</div><p>${S.mode === 'level' ? 'Stars are based on every question in the level, so unanswered ones count as misses. Retrying is free.' : "Your progress so far is saved. Missed cards that weren't relearned will count as misses."}</p><div class="row2"><button class="btn" id="stay">Keep going</button><button class="btn primary" id="end">End session</button></div>`;
    on('#stay', () => {
      delete el.dataset.quit;
      el.className = 'feedback';
      el.innerHTML = '';
      if (fbOpen) showFeedback(S.items[S.pos], fbOpen);
    });
    on('#end', () => finishSession());
    return false;
  }

  /* ---------------- summary + celebrations ---------------- */

  function finishSession() {
    clearTimeout(autoTimer);
    const r = session.finish(S);
    const events = S.events || [];
    const mode = S.mode;
    const zonesBefore = S.zonesBefore;
    S = null;
    fx.music.setMood('celebrate');
    fx.music.setLayer(0);
    if (mode === 'level') return renderLevelResult(r);
    const zonesAfter = zoneSnapshot(now());
    const zoneUps = zonesBefore
      ? zonesAfter
          .map((z, i) => ({ z, before: zonesBefore[i] }))
          .filter((x) => Math.round(x.z.power * 100) > Math.round(x.before.power * 100))
      : [];
    const crossed = zoneUps.some((x) => Math.floor(x.z.power * 4) > Math.floor(x.before.power * 4) || x.z.state !== x.before.state);
    const moved = { mastered: 0, review: 0, learning: 0 };
    for (const g of r.graded) if (g.after !== g.before && moved[g.after] != null) moved[g.after]++;
    const pct = Math.round(r.accuracy * 100);
    const head =
      pct === 100
        ? 'Flawless!'
        : pct >= 85
        ? 'Outstanding!'
        : pct >= 70
        ? 'Great round!'
        : pct >= 50
        ? 'Solid progress'
        : 'Every miss is a lesson';
    const missed = [...new Set(r.results.filter((x) => !x.correct && !x.relearn).map((x) => x.id))];
    root.innerHTML = `
      <section class="summary">
        ${art.pip(pct >= 50 ? 'cheer' : 'oops')}
        <h1>${head}</h1>
        <p class="muted">${mode === 'exam' ? 'Exam simulation' : 'Learn session'} complete</p>
        <div class="tiles">
          <div class="tile"><b id="xpcount">0</b><span>XP</span></div>
          <div class="tile"><b>${pct}%</b><span>first-try accuracy</span></div>
          <div class="tile"><b>${fmtMs(r.ms)}</b><span>time</span></div>
          <div class="tile"><b>${r.bestCombo}</b><span>best streak</span></div>
        </div>
        <div class="moved">${moved.mastered ? `<span class="m-mastered">${I('shield')} ${moved.mastered} newly mastered</span>` : ''}${moved.review ? `<span class="m-review">${I('chart')} ${moved.review} moved to reviewing</span>` : ''}${moved.learning ? `<span class="m-learning">${I('retry')} ${moved.learning} need more practice</span>` : ''}</div>
        ${zoneUps.length ? `<div class="eyebrow">Zone report</div><div class="zonereport">${zoneUps.map((x) => `<span class="zr ${x.z.state}" title="${esc(x.z.name)}"><i></i>M${x.z.m} <span class="up">+${Math.round((x.z.power - x.before.power) * 100)}%</span> ${Math.round(x.z.power * 100)}%</span>`).join('')}</div>` : ''}
        ${missed.length ? `<details class="card misses"><summary>Review your ${missed.length} miss${missed.length > 1 ? 'es' : ''}</summary>${missed
          .map((id) => {
            const q = session.question(id);
            return `<div class="miss"><p>${text(q.q)}</p>${q.type === 'match' ? q.pairs.map((p) => `<div class="ans">✓ ${esc(p.left)} → ${esc(p.right)}</div>`).join('') : q.answer.map((i) => `<div class="ans">✓ ${text(q.options[i])}</div>`).join('')}</div>`;
          })
          .join('')}</details>` : ''}
        <button class="btn primary big" id="done"><span>Continue</span></button>
      </section>`;
    countUp(root.querySelector('#xpcount'), r.xp);
    fx.sound.complete();
    if (crossed) setTimeout(() => fx.sound.zoneOnline(), 900);
    fx.haptic('heavy');
    if (mode === 'exam') {
      if (r.accuracy >= 0.6) fx.confetti(Math.round(80 + 100 * r.accuracy), { origins: r.accuracy >= 1 ? ['left', 'right'] : ['left'], stagger: 900 });
    } else if (mode === 'learn' && r.accuracy >= 0.5) {
      fx.confetti(Math.round(60 + 160 * r.accuracy), { origins: r.accuracy >= 1 ? ['left', 'right'] : ['center'], stagger: 700 });
    }
    // Queue of interstitials shown after the summary, one at a time (one "ask" max).
    const queue = [];
    const goalEv = events.find((e) => e.type === 'goal');
    if (goalEv) queue.push((next) => renderStreak(goalEv, events, next));
    if (mode === 'learn' && game.P.stats.sessions >= 2) queue.push(maybeAskNotifications);
    on('#done', () => runQueue(queue));
  }

  function countUp(el, to) {
    const t0 = performance.now();
    const dur = 900;
    (function f(t) {
      const k = Math.min(1, (t - t0) / dur);
      el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(f);
    })(t0);
  }

  function runQueue(queue) {
    while (queue.length) {
      const step = queue.shift();
      if (step(() => runQueue(queue)) !== false) return;
    }
    renderHome();
  }

  function renderStreak(ev, events, next) {
    const P = game.P;
    const tier = game.tierOf(ev.streak);
    const newTier = events.find((e) => e.type === 'tier');
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now() - i * srs.DAY);
      const k = game.dayKey(d.getTime());
      const st = P.streak.history[k];
      days.push(`<div class="day ${st || ''}"><span>${'MTWTFSS'[(d.getDay() + 6) % 7]}</span><i>${st === 'goal' ? I('flame') : st === 'freeze' ? I('freeze') : ''}</i></div>`);
    }
    root.innerHTML = `
      <section class="streakscreen">
        <div class="flame ${newTier ? 'big' : ''}">${I('flame')}</div>
        <h1>${ev.streak} day streak!</h1>
        <p class="tiername">${tier ? tier.name : ''}</p>
        <p>${newTier ? esc(newTier.tier.msg) : 'Daily goal complete. See you tomorrow!'}</p>
        <div class="week">${days.join('')}</div>
        ${events.some((e) => e.type === 'freezeEarned') ? `<p class="freeze">${I('freeze')} You earned a streak freeze. It protects your streak automatically if you miss a day.</p>` : ''}
        <button class="btn primary big" id="cont"><span>Continue</span></button>
      </section>`;
    fx.music.setMood('celebrate');
    fx.sound.streak();
    fx.haptic('success');
    if (newTier) fx.confetti(160, { origins: ['center'] });
    on('#cont', next);
    return true;
  }

  /* ---------------- reminders (browser notifications) ---------------- */

  function maybeAskNotifications() {
    const s = game.P.settings;
    if (!('Notification' in window) || Notification.permission !== 'default') return false;
    const backoff = [0, 7, 30, 90];
    const asked = s.notifAskedCount || 0;
    if (asked >= backoff.length || now() - (s.notifAsked || 0) < backoff[asked] * srs.DAY) return false;
    root.innerHTML = `
      <section class="card ask">
        ${art.pip('idle')}
        <h2>Want a nudge before your streak ends?</h2>
        <p>While DevNet Quest is open in a tab, it can remind you in the evening if today's goal isn't done yet. No accounts, no emails.</p>
        <div class="row2"><button class="btn" id="no">Not now</button><button class="btn primary" id="yes">Turn on reminders</button></div>
      </section>`;
    const done = () => {
      s.notifAsked = now();
      s.notifAskedCount = asked + 1;
      game.save();
      renderHome();
    };
    on('#no', done);
    on('#yes', () => Notification.requestPermission().then(done, done));
    return true;
  }

  let reminded = '';
  function reminderTick() {
    const t = now();
    const P = game.P;
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const h = new Date(t).getHours();
    const today = game.dayKey(t);
    if (h >= 19 && P.streak.count > 0 && !game.goalMetToday() && reminded !== today) {
      reminded = today;
      try {
        new Notification('Your streak is waiting 🔥', { body: `${Math.max(0, P.settings.goal - P.today.correct)} more correct answers keep your ${P.streak.count}-day streak alive.`, tag: 'dq-streak' });
      } catch (e) {
        /* some browsers require a service worker; ignore */
      }
    }
  }

  /* ---------------- class board (no server: share codes) ---------------- */

  function myCard() {
    const P = game.P;
    const mastered = Object.values(P.cards).filter((c) => srs.stateOf(c) === 'mastered').length;
    return { n: P.name || 'Me', w: P.xp.week, x: P.xp.weekXp, s: P.streak.count, m: mastered, t: now() };
  }
  const encode = (o) => 'DQ1.' + btoa(unescape(encodeURIComponent(JSON.stringify(o))));
  function decode(code) {
    const m = /DQ1\.([A-Za-z0-9+/=]+)/.exec(code || '');
    if (!m) return null;
    try {
      const o = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
      if (typeof o.n !== 'string' || typeof o.x !== 'number') return null;
      o.n = o.n.slice(0, 24);
      return o;
    } catch (e) {
      return null;
    }
  }

  function classBoardHtml() {
    const P = game.P;
    const me = myCard();
    const week = P.xp.week;
    const rows = [Object.assign({ me: true }, me), ...Object.values(P.friends)]
      .map((f) => Object.assign({}, f, { x: f.w === week ? f.x : 0 }))
      .sort((a, b) => b.x - a.x);
    return `<section class="card board">
      <div class="cardhead"><h3>Class board · this week</h3><span class="muted">resets Monday</span></div>
      ${P.name ? '' : `<p class="muted">Set your name in Settings so classmates can see who you are.</p>`}
      <ol>${rows
        .map((f, i) => `<li class="${f.me ? 'me' : ''}"><span class="rank">${i + 1}</span><span class="who">${esc(f.n)}${f.me ? ' (you)' : ''}</span><span class="s">${I('flame')}${f.s}</span><span class="m">${I('shield')}${f.m}</span><b>${f.x} XP</b></li>`)
        .join('')}</ol>
      <div class="row2"><button class="btn" id="copycard">Copy my score card</button><button class="btn" id="addcode">Add a classmate's code</button></div>
      <p class="muted small">Paste your card in the group chat. Classmates paste it here to update the board. Codes only hold your name, weekly XP, streak and mastered count.</p>
    </section>`;
  }

  function copyCard() {
    const me = myCard();
    const msg = `DevNet Quest · ${me.n}: ${me.x} XP this week · 🔥${me.s}-day streak · 🏆${me.m} mastered\n${encode(me)}`;
    (navigator.clipboard ? navigator.clipboard.writeText(msg) : Promise.reject())
      .then(() => fx.toast('Score card copied. Paste it in your group chat.', 'good'))
      .catch(() => {
        const ta = document.createElement('textarea');
        ta.value = msg;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        fx.toast('Score card copied.', 'good');
      });
  }

  function addCode() {
    root.innerHTML = `<section class="card">
      <h2>Add classmates</h2>
      <p>Paste one or more score cards from your group chat (the lines starting with DQ1.).</p>
      <textarea id="codes" rows="6" placeholder="DevNet Quest · Ana: 420 XP …&#10;DQ1.eyJu…"></textarea>
      <div class="row2"><button class="btn" id="back">Back</button><button class="btn primary" id="save">Add to board</button></div>
      ${Object.keys(game.P.friends).length ? `<h3>On your board</h3><ul class="friendlist">${Object.keys(game.P.friends)
        .map((n) => `<li>${esc(n)} <button class="link" data-rm="${esc(n)}">remove</button></li>`)
        .join('')}</ul>` : ''}
    </section>`;
    on('#back', renderHome);
    root.querySelectorAll('[data-rm]').forEach((b) =>
      b.addEventListener('click', () => {
        delete game.P.friends[b.dataset.rm];
        game.save();
        addCode();
      })
    );
    on('#save', () => {
      const raw = root.querySelector('#codes').value;
      const found = (raw.match(/DQ1\.[A-Za-z0-9+/=]+/g) || []).map(decode).filter(Boolean);
      let added = 0;
      for (const f of found) {
        if (f.n === (game.P.name || 'Me')) continue;
        const prev = game.P.friends[f.n];
        if (!prev || prev.t <= f.t) {
          game.P.friends[f.n] = f;
          added++;
        }
      }
      game.save();
      fx.toast(added ? `Updated ${added} classmate${added > 1 ? 's' : ''}` : 'No new codes found', added ? 'good' : 'warn');
      renderHome();
    });
  }

  /* ---------------- quest map (levels) ---------------- */

  const ROW_H = 92; // px between level nodes on the winding path
  const nodeX = (i) => 50 + 28 * Math.sin(i * 1.1); // % across the column
  const starsRow = (n, cls) => `<span class="${cls || 'qm-stars'}">${[0, 1, 2].map((i) => `<i class="qm-star ${i < n ? 'on' : ''}">★</i>`).join('')}</span>`;
  const pctTxt = (x) => Math.round(x * 100) + '%';

  function nodeHtml(lv, i) {
    const b = levels.best(lv.id);
    const open = levels.isUnlocked(lv.id);
    const current = lv.id === levels.frontier();
    const cls = ['qm-node', open ? (b && b.stars ? 'passed' : 'open') : 'locked', lv.boss ? 'boss' : '', current ? 'current' : ''].join(' ');
    const face = !open ? I('lock') : lv.boss ? I('crown') : lv.li + 1;
    return `<button class="${cls}" data-level="${lv.id}" style="left:${nodeX(i)}%;top:${i * ROW_H + 10}px" aria-label="${esc(levels.label(lv.id))}${open ? '' : ' (locked)'}">
      <span class="qm-face">${face}</span>${b && b.stars ? starsRow(b.stars) : ''}</button>`;
  }

  function renderMap() {
    S = null;
    const D = levels.DATA;
    const worlds = D.worlds
      .map((w) => {
        const lvs = w.levels.map((l) => levels.level(l.id));
        const h = (lvs.length - 1) * ROW_H + 20 + 64;
        const pts = lvs.map((_, i) => `${nodeX(i)},${i * ROW_H + 42}`).join(' ');
        const qn = w.levels.reduce((s, l) => s + l.ids.length, 0);
        return `<section class="qm-world" data-mod="${w.mod}">
          <div class="qm-worldhead"><div><b>World ${w.mod}</b><span>${esc(w.name)}</span></div><small>${I('star')} ${levels.worldStars(w)}/${3 * w.levels.length} · ${qn} questions</small></div>
          <div class="qm-path" style="height:${h}px">
            <svg viewBox="0 0 100 ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>
            ${lvs.map(nodeHtml).join('')}
          </div>
        </section>`;
      })
      .join('');
    const F = levels.FINAL;
    const fOpen = levels.isUnlocked(F.id);
    const fb = levels.best(F.id);
    const bossesLeft = D.worlds.filter((w) => !levels.passed(w.levels[w.levels.length - 1].id)).length;
    root.innerHTML = `
      <header class="sesstop qm-top">
        <button class="icon" id="back" aria-label="Back">←</button>
        <h2>Quest Map</h2>
        <span class="chip">${I('star')} ${levels.totalStars()}/${levels.maxStars()}</span>
      </header>
      <section class="qm-map">
        <p class="muted qm-intro">Every question in the bank, in ${D.worlds.reduce((s, w) => s + w.levels.length, 0)} short levels. Clear a level (1★) to open the next one, and beat each world's ${I('crown')} boss. All worlds are open from the start. Retry as often as you like.</p>
        ${worlds}
        <section class="qm-world qm-finalworld">
          <div class="qm-worldhead"><div><b>Grand Final</b><span>${F.size} questions from the whole bank</span></div><small>${fOpen ? 'Unlocked' : bossesLeft + ' boss' + (bossesLeft === 1 ? '' : 'es') + ' to go'}</small></div>
          <div class="qm-path" style="height:120px">
            <button class="qm-node final ${fOpen ? (fb && fb.stars ? 'passed' : 'open') : 'locked'} ${levels.frontier() === F.id ? 'current' : ''}" data-level="${F.id}" style="left:50%;top:10px" aria-label="Grand Final${fOpen ? '' : ' (locked)'}"><span class="qm-face">${fOpen ? I('trophy') : I('lock')}</span>${fb && fb.stars ? starsRow(fb.stars) : ''}</button>
          </div>
        </section>
      </section>
      <div id="sheet"></div>`;
    on('#back', renderHome);
    root.querySelectorAll('.qm-node').forEach((n) => n.addEventListener('click', () => openLevelSheet(n.dataset.level)));
    const cur = root.querySelector('.qm-node.current');
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'center' });
    document.title = 'Quest Map · DevNet Quest';
  }

  function openLevelSheet(id) {
    const lv = levels.level(id);
    const el = root.querySelector('#sheet');
    fx.sound.tap();
    if (!levels.isUnlocked(id)) {
      const why = lv.kind === 'final' ? 'Beat every world boss to unlock the Grand Final.' : `Clear ${levels.label(lv.world.levels[lv.li - 1].id)} first.`;
      fx.toast(I('lock') + ' ' + esc(why), 'warn');
      return;
    }
    const t = levels.thresholds(lv);
    const b = levels.best(id);
    const n = lv.kind === 'final' ? lv.size : lv.ids.length;
    const blurb =
      lv.kind === 'final'
        ? 'A fresh mix every run, drawn from every world. Questions you missed in levels show up more often.'
        : lv.kind === 'boss'
        ? `The hardest questions in World ${lv.world.mod}. Higher bar to pass.`
        : `${esc(lv.world.name)}: questions get harder as the world goes on.`;
    el.innerHTML = `<div class="qm-backdrop" id="sheetbg"></div>
      <div class="qm-sheet ${lv.kind}" role="dialog" aria-label="${esc(levels.label(id))}">
        <h2>${lv.kind === 'boss' ? I('crown') + ' ' : lv.kind === 'final' ? I('trophy') + ' ' : ''}${esc(levels.label(id))}</h2>
        <p class="muted">${blurb}</p>
        <div class="qm-targets">${t.map((x, i) => `<div>${starsRow(i + 1)}<b>${pctTxt(x)}</b></div>`).join('')}</div>
        <p class="muted">${n} questions · first-try accuracy decides the stars${b ? ` · best ${starsRow(b.stars)} ${pctTxt(b.pct)}` : ''}</p>
        <button class="btn primary big" id="play"><span>${b ? 'Play again' : 'Play'}</span></button>
      </div>`;
    root.querySelector('#sheetbg').addEventListener('click', () => (el.innerHTML = ''));
    root.querySelector('#play').addEventListener('click', () => startLevel(id));
  }

  function startLevel(id) {
    fx.sound.tap();
    const ids = levels.idsFor(id);
    if (!ids.length) return fx.toast('This level has no questions.', 'warn');
    S = session.create('level', { ids, levelId: id });
    S.events = [];
    renderItem();
  }

  function renderLevelResult(r) {
    const id = r.levelId;
    const lv = levels.level(id);
    const pct = r.total ? r.right / r.total : 0; // unanswered questions count as misses
    const rec = levels.record(id, { accuracy: pct, results: r.results });
    const need = levels.thresholds(lv)[0];
    const next = rec.stars ? levels.nextOf(id) : null;
    const nextOpen = next && levels.isUnlocked(next);
    const missed = [...new Set(r.results.filter((x) => !x.correct).map((x) => x.id))];
    const head = rec.stars === 3 ? (pct >= 1 ? 'Flawless!' : 'Perfect clear!') : rec.stars === 2 ? 'Great clear!' : rec.stars === 1 ? 'Level cleared!' : 'Level failed';
    root.innerHTML = `
      <section class="summary qm-result ${rec.stars ? 'win' : 'fail'} ${lv.kind}">
        <p class="muted">${esc(levels.label(id))}</p>
        <h1>${head}</h1>
        <div class="qm-bigstars">${[0, 1, 2].map((i) => `<i class="qm-bigstar" data-i="${i}">★</i>`).join('')}</div>
        ${rec.newBest && rec.stars ? '<div class="qm-newbest">NEW BEST</div>' : ''}
        ${rec.stars ? '' : `<p>${pctTxt(pct)} correct. You need ${pctTxt(need)} for the first star. Retrying is free, and the misses below are worth a look first.</p>`}
        <div class="tiles">
          <div class="tile"><b id="xpcount">0</b><span>XP</span></div>
          <div class="tile"><b>${r.right}/${r.total}</b><span>correct</span></div>
          <div class="tile"><b>${fmtMs(r.ms)}</b><span>time</span></div>
          <div class="tile"><b>${r.bestCombo}</b><span>best streak</span></div>
        </div>
        ${missed.length ? `<details class="card misses"><summary>Review your ${missed.length} miss${missed.length > 1 ? 'es' : ''}</summary>${missed
          .map((qid) => {
            const q = session.question(qid);
            return `<div class="miss"><p>${text(q.q)}</p>${q.type === 'match' ? q.pairs.map((p) => `<div class="ans">✓ ${esc(p.left)} → ${esc(p.right)}</div>`).join('') : q.answer.map((i) => `<div class="ans">✓ ${text(q.options[i])}</div>`).join('')}</div>`;
          })
          .join('')}</details>` : ''}
        ${nextOpen ? `<button class="btn primary big" id="next"><span>Next: ${esc(levels.label(next))}</span></button>` : ''}
        <div class="row2">
          <button class="btn ${nextOpen ? '' : 'primary'}" id="retry"><span>${rec.stars ? 'Replay' : 'Retry'}</span></button>
          <button class="btn" id="map"><span>Map</span></button>
        </div>
      </section>`;
    countUp(root.querySelector('#xpcount'), r.xp);
    const stars = [...root.querySelectorAll('.qm-bigstar')];
    if (rec.stars) {
      fx.sound.complete();
      fx.haptic('heavy');
      stars.slice(0, rec.stars).forEach((s, i) =>
        setTimeout(() => {
          s.classList.add('on');
          fx.sound.star(i);
          fx.haptic('light');
        }, 450 + i * 380)
      );
      const big = lv.kind !== 'standard';
      setTimeout(() => fx.confetti(60 + 60 * rec.stars + (big ? 120 : 0), { origins: big || rec.stars === 3 ? ['left', 'right'] : ['center'], stagger: 700 }), 450 + rec.stars * 380);
    } else {
      fx.sound.fail();
      fx.haptic('soft');
    }
    if (rec.bossDown) setTimeout(() => fx.toast(`${I('crown')} World ${lv.world.mod} boss defeated!`, 'good', 3200), 1600);
    if (rec.finalUnlocked) setTimeout(() => fx.toast(I('trophy') + ' Grand Final unlocked! It is waiting at the bottom of the map.', 'good', 4500), 2600);
    on('#next', () => startLevel(next));
    on('#retry', () => startLevel(id));
    on('#map', renderMap);
  }

  /* ---------------- topics ---------------- */

  function renderDecks() {
    const s = game.P.settings;
    const t = now();
    const modRows = Object.entries(BANK.modules)
      .map(([m, name]) => {
        const n = BANK.questions.filter((q) => q.mod === +m).length;
        return `<label class="pick"><input type="checkbox" name="mod" value="${m}" ${s.mods.includes(+m) ? 'checked' : ''}><span><b>Module ${m}</b> ${esc(name)}</span><small>${n}</small></label>`;
      })
      .join('');
    const deckRows = BANK.decks
      .map((d) => `<label class="pick"><input type="checkbox" name="deck" value="${d.id}" ${s.decks.includes(d.id) ? 'checked' : ''}><span>${esc(d.name)}</span><small>${d.count}</small></label>`)
      .join('');
    root.innerHTML = `<section class="card">
      <h2>Choose topics</h2>
      <p class="muted">Leave everything unchecked to study all ${BANK.questions.length} questions. Module filters and source filters combine. Questions from the finals and assessments that aren't tied to one module only show up when you pick their source.</p>
      <h3>By module</h3><div class="picks">${modRows}</div>
      <h3>By source</h3><div class="picks">${deckRows}</div>
      <div class="row2"><button class="btn" id="clear">Clear all</button><button class="btn primary" id="save">Save</button></div>
      <p class="muted" id="cnt"></p>
    </section>`;
    const update = () => {
      const tmp = { mods: [...root.querySelectorAll('[name=mod]:checked')].map((x) => +x.value), decks: [...root.querySelectorAll('[name=deck]:checked')].map((x) => x.value) };
      const c = session.counts(session.pool(tmp), t);
      root.querySelector('#cnt').textContent = `${c.total} questions selected · ${c.due} due · ${c.new} new`;
      return tmp;
    };
    root.querySelectorAll('input').forEach((i) => i.addEventListener('change', update));
    update();
    on('#clear', () => {
      root.querySelectorAll('input').forEach((i) => (i.checked = false));
      update();
    });
    on('#save', () => {
      const tmp = update();
      s.mods = tmp.mods;
      s.decks = tmp.decks;
      game.save();
      renderHome();
    });
  }

  /* ---------------- settings ---------------- */

  const pctVol = (v) => Math.round(v * 100) + ' %';
  function applyTheme() {
    const t = game.P.settings.theme;
    if (t === 'dark' || t === 'light') document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
  }

  function renderSettings() {
    const P = game.P;
    const s = P.settings;
    const sel = (name, vals, cur, fmt) => `<select name="${name}">${vals.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${fmt ? fmt(v) : v}</option>`).join('')}</select>`;
    root.innerHTML = `<section class="card settings">
      <h2>Settings</h2>
      <label>Your name (shown on the class board)<input name="name" maxlength="24" value="${esc(P.name)}"></label>
      <label>Daily goal ${sel('goal', game.RULES.goals, s.goal, (v) => v + ' correct answers')}</label>
      <label>Cards per Learn session ${sel('batch', [5, 10, 15, 20], s.batch)}</label>
      <label>Exam date (keeps every review before it)<input type="date" name="examDate" value="${esc(s.examDate)}"></label>
      <fieldset><legend class="eyebrow">Look</legend>
        <div class="seg" role="radiogroup" aria-label="Theme">${['auto', 'dark', 'light'].map((v) => `<label><input type="radio" name="theme" value="${v}" ${(s.theme || 'auto') === v ? 'checked' : ''}>${v === 'auto' ? 'Auto' : v === 'dark' ? 'Dark' : 'Light'}</label>`).join('')}</div>
      </fieldset>
      <fieldset><legend class="eyebrow">Sound</legend>
        <label class="toggle"><input type="checkbox" name="sound" ${s.sound !== false ? 'checked' : ''}> Sound effects</label>
        <label>Effects volume<span class="range"><input type="range" name="sfxVol" min="0" max="6" step="0.25" value="${s.sfxVol == null ? 6 : s.sfxVol}"><output>${pctVol(s.sfxVol == null ? 6 : s.sfxVol)}</output></span></label>
        <label class="toggle"><input type="checkbox" name="music" ${s.music !== false ? 'checked' : ''}> Background music</label>
        <label>Music volume<span class="range"><input type="range" name="musicVol" min="0" max="6" step="0.25" value="${s.musicVol == null ? 3 : s.musicVol}"><output>${pctVol(s.musicVol == null ? 3 : s.musicVol)}</output></span></label>
      </fieldset>
      <label class="toggle"><input type="checkbox" name="haptics" ${s.haptics ? 'checked' : ''}> Vibration (phones)</label>
      <label class="toggle"><input type="checkbox" name="autoAdvance" ${s.autoAdvance !== false ? 'checked' : ''}> Auto-continue after correct answers</label>
      <label class="toggle"><input type="checkbox" name="notif" ${'Notification' in window && Notification.permission === 'granted' ? 'checked' : ''} ${'Notification' in window ? '' : 'disabled'}> Evening streak reminder (while a tab is open)</label>
      <div class="row2"><button class="btn" id="export">Export progress</button><button class="btn" id="import">Import progress</button></div>
      <input type="file" id="file" accept="application/json" hidden>
      <div class="row2"><button class="btn" id="back">Back</button><button class="btn primary" id="save">Save</button></div>
      <button class="link danger" id="reset">Reset all progress…</button>
    </section>`;
    on('#back', renderHome);
    // Look + sound apply live (and persist) so they can be previewed.
    root.querySelectorAll('[name=theme]').forEach((r) =>
      r.addEventListener('change', () => {
        s.theme = r.value;
        applyTheme();
        game.save();
      })
    );
    root.querySelectorAll('[type=range]').forEach((r) => {
      const out = r.parentNode.querySelector('output');
      r.addEventListener('input', () => {
        s[r.name] = +r.value;
        out.textContent = pctVol(+r.value);
        fx.applySettings();
      });
      r.addEventListener('change', () => {
        game.save();
        if (r.name === 'sfxVol') fx.sound.hit(1);
      });
    });
    ['sound', 'music'].forEach((n) =>
      root.querySelector(`[name=${n}]`).addEventListener('change', (e) => {
        s[n] = e.target.checked;
        game.save();
        fx.applySettings();
      })
    );
    on('#save', () => {
      const f = (n) => root.querySelector(`[name=${n}]`);
      P.name = f('name').value.trim().slice(0, 24);
      s.goal = +f('goal').value;
      s.batch = +f('batch').value;
      s.examDate = f('examDate').value;
      s.sound = f('sound').checked;
      s.music = f('music').checked;
      s.haptics = f('haptics').checked;
      s.autoAdvance = f('autoAdvance').checked;
      game.save();
      if (f('notif').checked && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
      fx.toast('Saved', 'good');
      renderHome();
    });
    on('#export', () => {
      const blob = new Blob([JSON.stringify(P)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'devnet-quest-progress.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
    on('#import', () => root.querySelector('#file').click());
    root.querySelector('#file').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      file.text().then((t) => {
        try {
          const data = JSON.parse(t);
          if (!data || typeof data.cards !== 'object') throw new Error('bad');
          localStorage.setItem('devnetQuest.v1', JSON.stringify(data));
          game.load();
          applyTheme();
          fx.applySettings();
          fx.toast('Progress imported', 'good');
          renderHome();
        } catch (err) {
          fx.toast('That file is not a DevNet Quest export.', 'warn');
        }
      });
    });
    on('#reset', () => {
      const b = root.querySelector('#reset');
      if (b.dataset.armed) {
        game.reset();
        fx.toast('Progress reset');
        renderHome();
      } else {
        b.dataset.armed = '1';
        b.textContent = 'Tap again to permanently erase all progress';
      }
    });
  }

  function renderHow() {
    root.innerHTML = `<section class="card how">
      <h2>How DevNet Quest works</h2>
      <h3>Spaced repetition (SM-2)</h3>
      <p>Every question is a card with its own schedule. Get it right and it comes back later: tomorrow, then in 6 days, then further out each time. Miss it and it starts over. Cards you find hard return more often.</p>
      <p>You never grade yourself. The app decides how strong your answer was:</p>
      <ul>
        <li><b>Recall-first review</b> (options hidden until you've thought of the answer): strongest.</li>
        <li><b>Multiple choice</b> with options visible: good, but you might have recognised it rather than recalled it.</li>
        <li><b>True/false</b>: weakest, since you have a 50% chance of guessing. It still moves a card forward, but true/false alone can never master a card.</li>
        <li><b>Too slow</b> (well over the reading time): counts one step weaker.</li>
      </ul>
      <p>A card is <b>mastered</b> after 3 strong answers in a row across separate days.</p>
      <h3>Learn sessions</h3>
      <p>Due reviews come first, then a few new cards, mixed across modules. If you miss one, it returns a few questions later as a quick true/false about the option you picked, and then as the full question again.</p>
      <h3>Streak and XP</h3>
      <ul>
        <li><b>Streak:</b> reach your daily goal of correct answers. Every 7-day milestone earns a streak freeze (hold up to 2), and it's used automatically if you miss a day.</li>
        <li><b>XP:</b> answering several in a row multiplies your XP (×1.5 at 3, ×2 at 5, ×2.5 at 10…).</li>
      </ul>
      <h3>Quest Map</h3>
      <p>The whole bank is split into 8 worlds, one per module, made of short levels of about 15 questions that get harder as you go. Questions from the finals and assessments are sorted into the module they fit best. Score 60% / 80% / 95% for 1 / 2 / 3 stars. Clearing a level opens the next one, and each world ends with a ${I('crown')} boss with a higher bar. Beat all 8 bosses to unlock the ${I('trophy')} Grand Final: 100 questions from the whole bank, weighted toward the ones you've missed. Levels are an arcade mode, so they don't change your spaced-repetition schedule, but they do earn XP.</p>
      <button class="btn primary" id="back">Back</button>
    </section>`;
    on('#back', renderHome);
  }

  /* ---------------- keyboard ---------------- */

  document.addEventListener('keydown', (e) => {
    if (!S || e.target.matches('input, textarea, select')) return;
    const item = S.items[S.pos];
    if (fbOpen) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        advance();
      }
      return;
    }
    if (item.format === 'tf') {
      if (/^[t1]$/i.test(e.key)) submit(true);
      else if (/^[f2]$/i.test(e.key)) submit(false);
      return;
    }
    if (item.format === 'recall' && !revealed) {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        reveal();
      }
      return;
    }
    if (item.format === 'match') return;
    const k = KEYS.indexOf(e.key);
    if (k > -1 && k < item.order.length) pickOption(item.order[k]);
    else if (e.key === 'Enter' && item.format === 'multi' && tempPicks.length === item.q.answer.length) submit(tempPicks.slice());
  });

  /* ---------------- boot ---------------- */

  function boot() {
    if (!BANK) {
      root.innerHTML = '<p>Question bank failed to load (data/bank.js).</p>';
      return;
    }
    game.load();
    applyTheme();
    session.init(BANK);
    const ev = game.rollover(now());
    game.save();
    renderHome();
    for (const e of ev) {
      if (e.type === 'freezeUsed') fx.toast(`${I('freeze')} A streak freeze saved your streak (${e.n} day${e.n > 1 ? 's' : ''} missed).`, 'good', 4500);
      if (e.type === 'streakLost') fx.toast(`Your ${e.was}-day streak ended. Start a new one today!`, 'warn', 4500);
    }
    setInterval(() => {
      reminderTick();
      if (!S && root.querySelector('.top')) {
        const chips = root.querySelector('.chips');
        if (chips) {
          chips.innerHTML = `${streakHtml()}${xpChipHtml()}${musicBtnHtml()}`;
          on('#music', toggleMusic);
        }
      }
    }, 30e3);
  }
  boot();
})(window.DQ);
