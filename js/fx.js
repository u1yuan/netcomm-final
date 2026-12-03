/*
 * Feedback effects: synthesized sound (Web Audio, no audio files), generative background music,
 * haptics, confetti (canvas) and toasts. Everything respects the sound / music / haptics settings.
 *
 * Audio graph (one per AudioContext):
 *   cues  -> sfxBus  --+--> reverb send (generated impulse) --+
 *                      |                                       v
 *   music -> musicBus -> duck --------------------------------> preGain -> compressor -> softClip -> out
 *
 * Volume: settings.sfxVol / musicVol are multipliers 0..6 (shown as 0–600 %). The default SFX level is
 * 6× the original mix; the compressor + tanh soft-clip keep the output peak below 1.0 (no clipping).
 * Hover / click sounds are wired once by event delegation on the document, for every interactive element.
 */
(function (DQ) {
  'use strict';
  const settings = () => (DQ.game && DQ.game.P ? DQ.game.P.settings : { sound: true, music: false, sfxVol: 6, musicVol: 3 });

  const SFX_BASE = 0.5; // the original master gain; sfxVol multiplies it
  const MUSIC_BASE = 0.1;

  let ctx = null; // live AudioContext
  let G = null; // live graph
  let cur = null; // graph cues render into (live, or an offline test graph)

  function buildGraph(c) {
    const out = c.createGain();
    out.gain.value = 0.92;
    const clip = c.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.tanh(1.6 * x) / Math.tanh(1.6);
    }
    clip.curve = curve;
    clip.oversample = '2x';
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 10;
    comp.ratio.value = 8;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    const pre = c.createGain();
    pre.gain.value = 0.8;
    pre.connect(comp);
    comp.connect(clip);
    clip.connect(out);
    out.connect(c.destination);

    const sfx = c.createGain();
    sfx.connect(pre);
    const duck = c.createGain();
    duck.connect(pre);
    const music = c.createGain();
    music.connect(duck);

    // Short "room" reverb from a generated decaying-noise impulse.
    const verb = c.createConvolver();
    const len = Math.floor(c.sampleRate * 1.1);
    const ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    verb.buffer = ir;
    const send = c.createGain();
    send.gain.value = 0.22;
    sfx.connect(send);
    send.connect(verb);
    const musicSend = c.createGain();
    musicSend.gain.value = 0.35;
    music.connect(musicSend);
    musicSend.connect(verb);
    verb.connect(pre);

    const noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    const g = { c, out, sfx, music, duck, noise };
    applyVolumes(g);
    return g;
  }

  function applyVolumes(g) {
    if (!g) return;
    const s = settings();
    const on = s.sound !== false;
    const sv = s.sfxVol == null ? 6 : +s.sfxVol;
    const mv = s.musicVol == null ? 3 : +s.musicVol;
    const t = g.c.currentTime;
    g.sfx.gain.setTargetAtTime(on ? SFX_BASE * sv : 0, t, 0.02);
    g.music.gain.setTargetAtTime(on && s.music !== false ? MUSIC_BASE * mv : 0, t, 0.08);
  }

  function audio() {
    if (settings().sound === false) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      G = buildGraph(ctx);
      cur = G;
    }
    if (ctx.state === 'suspended' && !document.hidden) ctx.resume();
    return ctx;
  }
  const ready = () => (cur && cur !== G ? cur : audio() ? G : null);

  const hz = (semitonesFromA4) => 440 * Math.pow(2, semitonesFromA4 / 12);

  /*
   * One voice. opts: type, vol, slideTo, layers (cents of detune for a 3-osc unison), sub (adds an
   * octave-down sine at that level), attack, bus ('sfx'|'music'), filter (lowpass Hz).
   */
  function tone(freq, start, dur, opts) {
    const g = ready();
    if (!g) return;
    const c = g.c;
    opts = opts || {};
    const t0 = c.currentTime + start;
    const vol = opts.vol == null ? 0.35 : opts.vol;
    const env = c.createGain();
    const atk = opts.attack || Math.min(0.012, dur / 4);
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(vol, t0 + atk);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node = env;
    if (opts.filter) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = opts.filter;
      env.connect(f);
      node = f;
    }
    node.connect(opts.bus === 'music' ? g.music : g.sfx);
    const detunes = opts.layers ? [-opts.layers, 0, opts.layers] : [0];
    const oscs = detunes.map((dt) => {
      const o = c.createOscillator();
      o.type = opts.type || 'triangle';
      o.frequency.setValueAtTime(freq, t0);
      o.detune.value = dt;
      if (opts.slideTo) o.frequency.exponentialRampToValueAtTime(opts.slideTo, t0 + dur);
      const og = c.createGain();
      og.gain.value = 1 / detunes.length;
      o.connect(og);
      og.connect(env);
      return o;
    });
    if (opts.sub) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(freq / 2, t0);
      if (opts.slideTo) o.frequency.exponentialRampToValueAtTime(opts.slideTo / 2, t0 + dur);
      const og = c.createGain();
      og.gain.value = opts.sub;
      o.connect(og);
      og.connect(env);
      oscs.push(o);
    }
    for (const o of oscs) {
      o.start(t0);
      o.stop(t0 + dur + 0.05);
    }
  }

  // Filtered noise burst: clicks, hats, swooshes.
  function noise(start, dur, opts) {
    const g = ready();
    if (!g) return;
    const c = g.c;
    opts = opts || {};
    const t0 = c.currentTime + start;
    const src = c.createBufferSource();
    src.buffer = g.noise;
    const f = c.createBiquadFilter();
    f.type = opts.filterType || 'bandpass';
    f.frequency.setValueAtTime(opts.freq || 3000, t0);
    if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t0 + dur);
    f.Q.value = opts.q || 1.2;
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(opts.vol || 0.2, t0 + Math.min(0.004, dur / 3));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(env);
    env.connect(opts.bus === 'music' ? g.music : g.sfx);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.02);
  }

  // Music ducks under important feedback so it always cuts through.
  function duck(ms) {
    const g = ready();
    if (!g) return;
    const t = g.c.currentTime;
    g.duck.gain.cancelScheduledValues(t);
    g.duck.gain.setTargetAtTime(0.4, t, 0.03);
    g.duck.gain.setTargetAtTime(1, t + (ms || 700) / 1000, 0.25);
  }

  // Major pentatonic ladder: each combo stage lifts the correct chime a step higher.
  const LADDER = [0, 2, 4, 7, 9, 12, 14, 16];
  const step = (stage) => LADDER[Math.min(LADDER.length - 1, stage || 0)];

  // Combo hit: pitch-steps one major-scale degree per consecutive correct answer, two octaves
  // (15 steps), then holds the top while layers keep stacking. Layer tiers match the XP combo
  // multipliers in game.RULES.combo (x1.5 @3, x2 @5, x2.5 @10, x3 @15, x4 @25).
  const MAJOR = [0, 2, 4, 5, 7, 9, 11];
  const HIT_STEPS = 15;
  const COMBO_TIERS = [3, 5, 10, 15, 25];
  const hitSemis = (n) => {
    const k = Math.min(Math.max(1, n || 1), HIT_STEPS) - 1;
    return 12 * Math.floor(k / 7) + MAJOR[k % 7];
  };
  const comboTier = (n) => COMBO_TIERS.filter((x) => n >= x).length;

  const stats = { hover: 0, click: 0 };
  let lastUi = 0;
  const sound = {
    /* ---- UI layer ---- */
    // Hover: tiny, soft tick. kind: 'primary' | 'opt' | 'quiet' | 'secondary'
    hover(kind) {
      const n = kind === 'primary' ? 26 : kind === 'opt' ? 21 : kind === 'quiet' ? 14 : 17;
      tone(hz(n), 0, 0.045, { type: 'sine', vol: 0.07 });
      noise(0, 0.02, { freq: 7000, vol: 0.025, q: 3 });
      stats.hover++;
    },
    // Click: crisp two-layer key press. kind: 'primary' | 'deny' | 'quiet' | undefined
    click(kind) {
      const t = performance.now();
      if (t - lastUi < 70) return; // de-dupe the delegated click and an explicit tap()
      lastUi = t;
      stats.click++;
      if (kind === 'deny') {
        tone(hz(-14), 0, 0.09, { type: 'square', vol: 0.09, filter: 900 });
        tone(hz(-15), 0.09, 0.12, { type: 'square', vol: 0.08, filter: 800 });
        return;
      }
      noise(0, 0.025, { freq: kind === 'primary' ? 2600 : 4200, vol: 0.16, q: 0.9 });
      if (kind === 'primary') {
        tone(hz(7), 0, 0.09, { type: 'triangle', vol: 0.22, sub: 0.5 });
        tone(hz(14), 0.04, 0.14, { type: 'sine', vol: 0.14 });
      } else {
        tone(hz(kind === 'quiet' ? 10 : 14), 0, 0.06, { type: 'triangle', vol: 0.14 });
      }
    },
    ui() {
      sound.click();
    },
    tap() {
      sound.click();
    },
    // Picking an option (multi) or pairing a match.
    select() {
      tone(hz(16), 0, 0.07, { type: 'triangle', vol: 0.16 });
      tone(hz(23), 0.03, 0.08, { type: 'sine', vol: 0.08 });
    },
    // Session start: rising "power on" sweep (about --dur-slow).
    boot() {
      noise(0, 0.45, { freq: 400, sweepTo: 6000, vol: 0.12, q: 2 });
      tone(hz(-12), 0, 0.42, { type: 'sawtooth', slideTo: hz(12), vol: 0.07, filter: 2400 });
      [0, 7, 12].forEach((n, i) => tone(hz(n), 0.3 + i * 0.06, 0.28, { vol: 0.2, layers: 6 }));
    },

    /* ---- answer feedback ---- */
    correct(stage) {
      duck(500);
      const s = step(stage);
      tone(hz(7 + s), 0, 0.14, { vol: 0.32, layers: 5, sub: 0.35 });
      tone(hz(12 + s), 0.08, 0.3, { vol: 0.32, layers: 5 });
      tone(hz(24 + s), 0.08, 0.2, { type: 'sine', vol: 0.06 });
    },
    /*
     * Combo hit, played on every correct answer. n = current combo (1 = first in a row).
     * - Pitch stepping: a punchy two-blip "hit" (root, then a fifth up) rises one scale degree per answer.
     * - Dynamic layering: each combo tier adds a stem on top: octave ping (3), sub kick (5),
     *   snare/hat crack (10), power-chord stack (15), shimmer echo (25).
     * - opts.fast adds a quick upward whoosh to reward speed.
     */
    hit(n, opts) {
      duck(450);
      n = Math.max(1, n || 1);
      const s = hitSemis(n);
      const tier = comboTier(n);
      const k = s / 24; // 0..1 through the climb
      const root = 3 + s; // C5 up to C7
      const v = 0.34 - k * 0.08; // ease off as it rises so the top doesn't pierce
      const bright = 2600 + k * 3200 + tier * 400;
      // Base: transient click + square body, two quick blips (root then fifth).
      noise(0, 0.018, { freq: 5200, vol: 0.2, q: 0.8 });
      tone(hz(root), 0, 0.06, { type: 'square', vol: v, filter: bright, attack: 0.002 });
      tone(hz(root + 7), 0.055, 0.17, { type: 'square', vol: v * 0.9, filter: bright, attack: 0.002, layers: 4 });
      tone(hz(root - 12), 0, 0.08, { type: 'triangle', vol: v * 0.45, attack: 0.002 });
      // Layers, one per combo tier.
      if (tier >= 1) tone(hz(root + 19), 0.055, 0.14, { type: 'sine', vol: 0.09 });
      if (tier >= 2) tone(hz(-21), 0, 0.13, { type: 'sine', slideTo: hz(-33), vol: 0.32, attack: 0.002 });
      if (tier >= 3) noise(0.055, 0.07, { freq: 3200, vol: 0.1, q: 0.6 });
      if (tier >= 4) [4, 12].forEach((d) => tone(hz(root + 7 + d), 0.055, 0.16, { type: 'triangle', vol: v * 0.32, layers: 6 }));
      if (tier >= 5) {
        tone(hz(root + 24), 0.14, 0.12, { type: 'sine', vol: 0.05 });
        tone(hz(root + 31), 0.23, 0.12, { type: 'sine', vol: 0.035 });
      }
      // Holding at the top: extra crackle builds with every answer past step 15.
      const extra = Math.min(n - HIT_STEPS, 4);
      if (extra > 0) noise(0.06, 0.12, { freq: 8000, vol: 0.02 + extra * 0.01, q: 0.7 });
      // Speed reward.
      if (opts && opts.fast) noise(0, 0.09, { freq: 1500, sweepTo: 9000, vol: 0.07, q: 1.4 });
    },
    // Combo multiplier stinger (x1.5, x2, x2.5, x3, x4...): kick + crash + a rapid three-note run, higher per stage.
    milestone(stage) {
      duck(900);
      const s = step(stage);
      tone(hz(-21), 0, 0.16, { type: 'sine', slideTo: hz(-35), vol: 0.38, attack: 0.002 });
      noise(0, 0.03, { freq: 4000, vol: 0.2, q: 0.7 });
      [0, 4, 7].forEach((d, i) => tone(hz(15 + s + d), 0.03 + i * 0.045, 0.09, { type: 'square', vol: 0.16, filter: 5000, attack: 0.002 }));
      tone(hz(27 + s), 0.165, 0.32, { type: 'square', vol: 0.15, filter: 4200, layers: 8 });
      tone(hz(15 + s), 0.165, 0.32, { type: 'triangle', vol: 0.18, layers: 6 });
      noise(0.165, 0.45, { freq: 7000, vol: 0.07, q: 0.5 });
    },
    wrong() {
      duck(700);
      tone(hz(-12), 0, 0.26, { type: 'sine', slideTo: hz(-17), vol: 0.34, sub: 0.6 });
      tone(hz(-6), 0, 0.16, { type: 'triangle', slideTo: hz(-9), vol: 0.1, filter: 1200 });
    },
    complete() {
      duck(1500);
      [0, 4, 7, 12, 16].forEach((n, i) => tone(hz(3 + n), i * 0.09, 0.34, { vol: 0.3, layers: 7, sub: i === 0 ? 0.5 : 0 }));
      tone(hz(3 + 24), 0.5, 0.7, { type: 'sine', vol: 0.12 });
      noise(0.45, 0.6, { freq: 9000, vol: 0.05, q: 0.6 });
    },
    streak() {
      duck(1500);
      noise(0, 0.5, { freq: 300, sweepTo: 3000, vol: 0.12, q: 1.5, filterType: 'lowpass' });
      tone(hz(-5), 0, 0.5, { type: 'sawtooth', slideTo: hz(7), vol: 0.08, filter: 3000 });
      [7, 11, 14, 19].forEach((n, i) => tone(hz(n), 0.35 + i * 0.07, 0.5, { vol: 0.24, layers: 6 }));
    },
    mastered() {
      duck(900);
      [12, 16, 19, 24].forEach((n, i) => tone(hz(n), i * 0.05, 0.26, { type: 'sine', vol: 0.2 }));
      noise(0.15, 0.35, { freq: 10000, vol: 0.04, q: 0.5 });
    },
    // A zone crossed a milestone on the network map: two-note "link up".
    zoneOnline() {
      duck(800);
      tone(hz(0), 0, 0.12, { type: 'square', vol: 0.1, filter: 2600 });
      tone(hz(7), 0.1, 0.12, { type: 'square', vol: 0.1, filter: 2600 });
      tone(hz(12), 0.2, 0.35, { vol: 0.22, layers: 6 });
    },
    // Level stars (Quest Map): each star (0, 1, 2) rings a fifth-stacked bell a little higher.
    star(i) {
      duck(600);
      const base = [3, 10, 15][Math.min(2, i || 0)];
      tone(hz(base), 0, 0.2, { type: 'sine', vol: 0.3, sub: 0.3 });
      tone(hz(base + 12), 0.03, 0.4, { type: 'triangle', vol: 0.14 });
      tone(hz(base + 19), 0.06, 0.3, { type: 'sine', vol: 0.06 });
    },
    // Level failed: a gentle falling two-note sigh (not a punishment).
    fail() {
      duck(900);
      tone(hz(-2), 0, 0.28, { type: 'triangle', vol: 0.22 });
      tone(hz(-7), 0.2, 0.45, { type: 'triangle', vol: 0.2, sub: 0.3 });
    },
  };

  /* ---------- generative background music ---------- */
  // Original loop: minor i–VI–III–VII pads, pulse bass, hat ticks, data-blip arpeggio. Mood follows the screen.
  const CHORDS = {
    minor: [
      [0, 3, 7],
      [-4, 0, 3],
      [3, 7, 10],
      [-2, 2, 5],
    ],
    major: [
      [3, 7, 10],
      [-2, 2, 5],
      [0, 3, 7],
      [-4, 0, 3],
    ],
    tense: [
      [0, 3, 7],
      [0, 3, 8],
      [-1, 3, 6],
      [0, 3, 7],
    ],
  };
  const MOODS = {
    home: { bpm: 76, chords: 'minor', pad: 1, bass: 'half', hat: 'off', arp: 0, cutoff: 1400 },
    learn: { bpm: 92, chords: 'minor', pad: 0.8, bass: 'beat', hat: 'eighth', arp: 1, cutoff: 1800 },
    exam: { bpm: 104, chords: 'tense', pad: 0.5, bass: 'eighth', hat: 'eighth', arp: 0, cutoff: 900 },
    celebrate: { bpm: 84, chords: 'major', pad: 1.1, bass: 'half', hat: 'off', arp: 1, cutoff: 2600 },
  };
  let unlocked = false;
  const music = {
    mood: 'home',
    layer: 0,
    playing: false,
    timer: null,
    next: 0,
    step: 0,
    start() {
      const c = audio();
      if (!c || this.playing || settings().music === false) return;
      this.playing = true;
      this.next = c.currentTime + 0.1;
      this.step = 0;
      this.timer = setInterval(() => this.tick(), 60);
    },
    stop() {
      clearInterval(this.timer);
      this.timer = null;
      this.playing = false;
    },
    setMood(m) {
      if (MOODS[m]) this.mood = m;
      if (m !== 'learn') this.layer = 0;
    },
    // Combo layer: 0 normal, 1 at combo ≥ 3, 2 at combo ≥ 5 (busier arpeggio).
    setLayer(n) {
      this.layer = n;
    },
    sync() {
      if (settings().sound !== false && settings().music !== false && unlocked) this.start();
      else this.stop();
      applyVolumes(G);
    },
    tick() {
      if (!ctx || cur !== G) return;
      const M = MOODS[this.mood];
      const sixteenth = 60 / M.bpm / 4;
      if (this.next < ctx.currentTime - 1) this.next = ctx.currentTime + 0.05; // resumed after a pause
      while (this.next < ctx.currentTime + 0.25) {
        this.play(this.step, this.next - ctx.currentTime, M, sixteenth);
        this.next += sixteenth;
        this.step = (this.step + 1) % 64; // 4 bars of 16ths
      }
    },
    play(s, at, M, sx) {
      const bar = (s / 16) | 0;
      const pos = s % 16;
      const ch = CHORDS[M.chords][bar % 4];
      const bus = 'music';
      if (pos === 0) ch.forEach((n) => tone(hz(n - 12), at, sx * 16 * 1.05, { type: 'sawtooth', vol: 0.11 * M.pad, layers: 9, attack: 0.5, filter: M.cutoff, bus }));
      const bassHit = M.bass === 'half' ? pos % 8 === 0 : M.bass === 'beat' ? pos % 4 === 0 : pos % 2 === 0;
      if (bassHit) tone(hz(ch[0] - 24), at, sx * (M.bass === 'eighth' ? 1.6 : 3), { type: 'triangle', vol: 0.3, sub: 0.6, bus });
      if (M.hat === 'eighth' && pos % 2 === 0) noise(at, 0.035, { freq: 9000, filterType: 'highpass', vol: pos % 4 === 2 ? 0.07 : 0.035, bus });
      if (M.arp) {
        const every = this.layer >= 2 ? 1 : this.layer >= 1 ? 2 : 4;
        if (pos % every === 0) {
          const pent = [ch[0], ch[1], ch[2], ch[0] + 12, ch[1] + 12];
          const n = pent[((s / every) | 0) % pent.length];
          tone(hz(n + 12), at, sx * 0.9, { type: 'square', vol: 0.045 + 0.01 * this.layer, filter: 3200, bus });
        }
      }
    },
  };

  /* ---------- delegation: hover + click sounds on every interactive element ---------- */
  const INTERACTIVE = 'button, a[href], summary, select, label.pick, label.toggle, input[type=checkbox], input[type=range], .opt, [role=button], .qm-node, .nm-node';
  const kindOf = (el) => (el.matches('.primary') ? 'primary' : el.matches('.opt') ? 'opt' : el.matches('.link, .icon, summary') ? 'quiet' : 'secondary');
  let hoverEl = null;
  let lastHover = 0;
  let keyboardNav = false;

  function hoverCue(el) {
    if (!el || el === hoverEl) return;
    hoverEl = el;
    if (el.disabled) return;
    const t = performance.now();
    if (t - lastHover < 60) return;
    lastHover = t;
    if (ctx) sound.hover(kindOf(el)); // hovering alone never creates audio (browser autoplay rules)
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    audio();
    music.sync();
  }

  function wire() {
    document.addEventListener(
      'pointerover',
      (e) => {
        if (e.pointerType === 'touch') return;
        const el = e.target.closest && e.target.closest(INTERACTIVE);
        if (!el) {
          hoverEl = null;
          return;
        }
        hoverCue(el);
      },
      true
    );
    document.addEventListener(
      'pointerdown',
      (e) => {
        keyboardNav = false;
        unlock();
        const el = e.target.closest && e.target.closest(INTERACTIVE);
        if (el && (el.disabled || el.getAttribute('aria-disabled') === 'true')) sound.click('deny');
      },
      true
    );
    document.addEventListener(
      'click',
      (e) => {
        const el = e.target.closest && e.target.closest(INTERACTIVE);
        if (!el || el.disabled) return;
        const k = kindOf(el);
        sound.click(k === 'primary' || k === 'quiet' ? k : undefined);
      },
      true
    );
    document.addEventListener(
      'keydown',
      (e) => {
        unlock();
        if (e.key === 'Tab' || e.key.startsWith('Arrow')) keyboardNav = true;
      },
      true
    );
    document.addEventListener('focusin', (e) => {
      if (!keyboardNav) return;
      const el = e.target.closest && e.target.closest(INTERACTIVE);
      if (el) {
        hoverEl = null;
        hoverCue(el);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) ctx.suspend();
      else ctx.resume();
    });
  }
  if (typeof document !== 'undefined' && document.addEventListener) wire();

  /* ---------- test hooks: render cues offline through the same chain and report the peak ---------- */
  async function renderPeak(fn, seconds) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const oc = new OAC(2, Math.ceil(44100 * (seconds || 2)), 44100);
    const g = buildGraph(oc);
    g.music.gain.value = MUSIC_BASE * (settings().musicVol == null ? 3 : +settings().musicVol);
    const prev = cur;
    cur = g;
    try {
      fn();
    } finally {
      cur = prev;
    }
    const buf = await oc.startRendering();
    let peak = 0;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    }
    return peak;
  }
  // Test helper: render a cue offline and return the strongest note (semitones from A4) in a time window.
  async function renderPitch(fn, from, to) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const rate = 44100;
    const oc = new OAC(1, Math.ceil(rate * 0.5), rate);
    const g = buildGraph(oc);
    const prev = cur;
    cur = g;
    try {
      fn();
    } finally {
      cur = prev;
    }
    const d = (await oc.startRendering()).getChannelData(0);
    const a = Math.floor((from || 0.02) * rate), b = Math.floor((to || 0.05) * rate);
    let best = null, bestP = -1;
    for (let n = -9; n <= 33; n++) {
      const f = hz(n);
      let re = 0, im = 0;
      for (let i = a; i < b; i++) {
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a)); // Hann window
        re += d[i] * w * Math.cos((2 * Math.PI * f * i) / rate);
        im += d[i] * w * Math.sin((2 * Math.PI * f * i) / rate);
      }
      const p = re * re + im * im;
      if (p > bestP) (bestP = p), (best = n);
    }
    return best;
  }

  function renderMusicBar(mood) {
    return renderPeak(() => {
      const M = MOODS[mood || 'learn'];
      const sx = 60 / M.bpm / 4;
      const saved = music.layer;
      music.layer = 2;
      for (let s = 0; s < 16; s++) music.play(s, s * sx, M, sx);
      music.layer = saved;
    }, 3);
  }

  function haptic(kind) {
    if (!settings().haptics || !navigator.vibrate) return;
    // Browsers only allow vibration after a real tap; skip quietly before that.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    const map = { light: 8, medium: 18, soft: [6, 40, 6], heavy: [30, 60, 40], success: [12, 50, 12, 50, 30] };
    try {
      navigator.vibrate(map[kind] || 10);
    } catch (e) {
      /* ignore */
    }
  }

  /* ---------- confetti (palette comes from the design tokens) ---------- */
  function confettiColors() {
    const cs = getComputedStyle(document.documentElement);
    const list = [1, 2, 3, 4, 5, 6].map((i) => cs.getPropertyValue('--confetti-' + i).trim()).filter(Boolean);
    return list.length ? list : [cs.color];
  }
  function confetti(count, opts) {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    opts = opts || {};
    const COLORS = confettiColors();
    const cv = document.createElement('canvas');
    cv.className = 'confetti';
    document.body.appendChild(cv);
    const dpr = window.devicePixelRatio || 1;
    const W = (cv.width = innerWidth * dpr);
    const H = (cv.height = innerHeight * dpr);
    const g = cv.getContext('2d');
    const origins = opts.origins || ['center'];
    const parts = [];
    origins.forEach((o, oi) => {
      for (let i = 0; i < count / origins.length; i++) {
        const x = o === 'left' ? 0 : o === 'right' ? W : W / 2;
        const ang = o === 'left' ? -Math.PI / 3 : o === 'right' ? (-2 * Math.PI) / 3 : -Math.PI / 2;
        const spread = o === 'center' ? 1.2 : 0.6;
        const a = ang + (Math.random() - 0.5) * spread;
        const v = (10 + Math.random() * 14) * dpr;
        parts.push({
          x,
          y: o === 'center' ? H * 0.55 : H * 0.75,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          w: (5 + Math.random() * 6) * dpr,
          h: (8 + Math.random() * 8) * dpr,
          r: Math.random() * 6,
          vr: (Math.random() - 0.5) * 0.4,
          c: COLORS[(Math.random() * COLORS.length) | 0],
          delay: oi * (opts.stagger || 0),
        });
      }
    });
    const dur = opts.duration || 2600;
    const t0 = performance.now();
    function frame(t) {
      const el = t - t0;
      g.clearRect(0, 0, W, H);
      for (const p of parts) {
        if (el < p.delay) continue;
        p.vy += 0.42 * dpr;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        g.save();
        g.globalAlpha = Math.max(0, 1 - el / dur);
        g.translate(p.x, p.y);
        g.rotate(p.r);
        g.fillStyle = p.c;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
        g.restore();
      }
      if (el < dur + (opts.stagger || 0) * origins.length) requestAnimationFrame(frame);
      else cv.remove();
    }
    requestAnimationFrame(frame);
  }

  /* ---------- toasts ---------- */
  function toast(html, kind, ms) {
    let host = document.getElementById('toasts');
    if (!host) {
      host = document.createElement('div');
      host.id = 'toasts';
      host.setAttribute('aria-live', 'polite');
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.innerHTML = html;
    host.appendChild(el);
    requestAnimationFrame(() => el.classList.add('in'));
    setTimeout(() => {
      el.classList.remove('in');
      setTimeout(() => el.remove(), 300);
    }, ms || 2600);
  }

  // Call after settings change (volume sliders, sound / music toggles).
  function applySettings() {
    if (settings().sound !== false && unlocked) audio();
    applyVolumes(G);
    music.sync();
  }

  DQ.fx = { sound, music, haptic, confetti, toast, applySettings, _test: { stats, renderPeak, renderPitch, renderMusicBar } };
})((window.DQ = window.DQ || {}));
