# DevNet Quest design system

The look, sound and story of DevNet Quest, and the rules for changing them. The mechanics live in `../SPEC.md`.

## 1. Direction: "Bring the network online"

- **Story.** You're the new engineer on a lab network whose **8 zones (Modules 1–8) are offline**. Studying a module brings its zone online. The story maps one-to-one onto mastery states, so it never conflicts with the mechanics:

  | Card state | Zone word | Token |
  |---|---|---|
  | new | offline | `--state-offline` |
  | learning | booting | `--state-booting` |
  | review | online | `--state-online` |
  | mastered | hardened | `--state-hardened` |

  A zone's state comes from its counts (`DQ.art.zoneState`):
  - hardened: ≥ 80 % mastered
  - online: ≥ 50 % reviewing or mastered
  - booting: anything started
  - offline: otherwise

  Its "power" % is `(mastered + 0.6·review + 0.2·learning) / total`.

  The story appears only in short lines: the Home headline ("3 of 8 zones online"), the network map, the summary's *Zone report* and toasts. Mechanic names (Learn, streak, XP) stay literal for clarity.
- **Mood.**
  - Dark is "NOC at night": deep navy, a faint 28 px network grid, glowing signal colors, and monospace numerals.
  - Light is "lab daylight": paper-white surfaces, the same hues one or two steps darker, and **no glow** (`--glow-strength: 0`).

## 2. Hierarchy rules

1. **One hero and one primary action per screen.** The primary CTA (`.btn.primary`) is the *only* glowing element and the only one with an idle pulse (`@keyframes cta`).
2. Secondary actions use `.btn` or `.btn.ghost`. Tertiary actions use `.link`. The HUD chips are status, not actions.
3. Color carries meaning, never decoration:
   - violet = act
   - green = right / online
   - red = wrong
   - amber = XP / hardened
   - orange = streak / booting
   - cyan = info / freeze
   - pink = true/false
4. Numbers that change (XP, streak, %, timers) are set in `--font-mono` with tabular numerals, so they don't jitter.
5. Motion is tied to meaning: spring for rewards, shake for errors, a gentle bob for idle. Everything stops under `prefers-reduced-motion`.

| Screen | Hero | Primary action |
|---|---|---|
| Home | Network map + daily goal | Learn |
| Question | The question card | The answer itself (Check for multi/match) |
| Feedback sheet | Verdict line + XP chip | Continue |
| Summary | Pip + headline + XP count-up | Continue |
| Streak | Flame + day count | Continue |
| Quest Map | The current level node | Play (in the level sheet) |

## 3. Tokens (three layers)

The source of truth is `css/tokens.css`, the **only** file allowed to contain raw color values. `design/tokens.json` is a generated W3C-DTCG mirror; rebuild it with `node tools/build_tokens_json.js`.

1. **Primitives:**
   - color ramps (`--navy-*`, `--violet-*`, `--cyan-*`, `--green-*`, `--red-*`, `--amber-*`, `--orange-*`, `--pink-*`)
   - spacing on a 4 px base (`--space-*`)
   - type scale (`--fs-*`, `--fw-*`), radii, motion durations and easings, z-layers, `--tap-min: 48px`
2. **Semantic** (dark default, light override):
   - `--surface-0..3`, `--text`, `--text-muted`, `--brand*`
   - status pairs (`--success`/`--success-bg`, …), `--state-*`, `--combo-0..4`
   - `--focus-ring`, `--glow-*`, backdrop, confetti palette
3. **Component:** `--btn-*`, `--chip-*`, `--card-*`, `--hero-*`, `--opt-*`, `--sheet-*`, `--toast-*`, `--pbar-*`, `--ring-*`, `--node-*`, `--code-*`.

**Themes.**
- `html[data-theme=light|dark]` forces a theme. With no attribute, it follows `prefers-color-scheme`.
- The setting is `settings.theme` (`auto | dark | light`), applied before first paint by the inline script in `index.html`.
- The light semantic block appears twice in `tokens.css` (media query + attribute). **Edit both.**

**Legacy aliases.** The old names (`--bg`, `--bg2`, `--card`, `--line`, `--ink`, `--soft`, `--accent`, `--accent2`, `--ok`, `--no`, `--warn`, `--fire`, `--m-*`, `--r`) map to semantic tokens at the top of `app.css`, so older markup and `css/map.css` keep working. Don't use them in new code.

**Contrast** (checked 2026-12-03): every text/surface pair is ≥ 4.5:1 in both themes, except white on dark-theme `--brand` (3.9:1). That pair is reserved for large bold numerals (Quest Map node faces), where 3:1 is the AA bar. Button text sits on `--violet-600/700` (≥ 5.7:1).

## 4. Components

| Component | Default | Hover | Active | Disabled | Focus |
|---|---|---|---|---|---|
| `.btn.primary` | violet-600→700 gradient, white, glow | lighter top | moves down 2 px, edge 1 px | 45 % opacity, no glow/pulse | cyan 2 px ring |
| `.btn` (secondary) | `--surface-2`, 3 px bottom edge | `--surface-3` | moves down 2 px | 45 % | ring |
| `.btn.ghost` | transparent, 1 px border | `--surface-2` | moves down 2 px | 45 % | ring |
| `.opt` (answer) | `--opt-bg`, ≥ 48 px tall | brand border | moves down 2 px | dims to 70 % unless marked | ring |
| `.opt.sel / .right / .wrong` | brand tint / success-bg + glow / danger-bg + shake | – | – | – | – |
| `.chip` (HUD) | pill, mono numerals; `.streak.lit` glows orange | – | – | – | – |
| `.nm-node` (map zone) | ring = power %, color = state | halo + 6 % scale | 96 % scale | – | halo + cyan ring |

**Art** (`js/art.js`, original inline SVG, no image files):
- `icon(name)`: flame, heart, bolt, shield, freeze, calendar, check, x, signal, gear, book, map, lock, star, crown, trophy, music, musicOff, play, exam, filter, users, chart, retry. Icons use `currentColor`.
- `netmap(zones)`: 8 zone nodes around a core router. Links turn solid as zones come online, and packets travel along live links. Nodes are focusable buttons; tapping one routes Learn to that module.
- `pip(mood)`: **Pip**, an original router-bot mascot. Moods are `idle`, `cheer`, `oops` and `sleepy`. It appears on the summary and reminder screens, **never during questions**.

UI chrome uses no emoji. Emoji remain only in plain text that leaves the app (the share-card text and the browser notification).

## 5. Sound

All sound is synthesized in `js/fx.js` (Web Audio, no files).

**Signal chain:** cues → SFX bus → shared reverb (generated impulse) → compressor (−16 dB, 8:1) → tanh soft clip → out. Music → music bus → duck → the same chain.

**Volume.**
- `settings.sfxVol` / `musicVol` are 0–6 (shown as 0–600 %). The defaults are **600 % SFX** (6× the original mix) and 300 % music.
- The limiter keeps the summed peak below 1.0. The smoke test renders every cue and a bar of each BGM mood offline and asserts this; the worst case was 0.83, with four big cues stacked.

**UI layer**, delegated on `document` for every interactive element:

| Event | Cue | Notes |
|---|---|---|
| hover (mouse/pen) or keyboard focus | `hover(kind)`: soft tick, pitched by kind (primary > option > secondary > quiet) | once per element entry, at most 1 per 60 ms; never on touch; never creates audio before the first gesture |
| click | `click(kind)`: noise transient + tone; primary adds a sub "confirm" | duplicates within 70 ms are dropped (delegated click plus explicit `tap()`) |
| press on a disabled control | `click('deny')`: dull two-step blip | |
| multi pick / match pair | `select()` | |
| session start | `boot()`: rising sweep | about `--dur-slow` |

**Feedback cues:**
- `hit(n, {fast})` is the correct-answer cue (`n` = `S.run`, every correct answer in a row including relearn steps; the XP combo only drives the multiplier stinger). Three ideas combined:
  - **Pitch stepping:** a short click + filtered-square two-blip (root, then a fifth) rises one major-scale degree per answer in a row, for 2 octaves (15 steps), then holds the top while a crackle layer builds. A miss resets the combo and so the pitch.
  - **Dynamic layering:** each combo tier (the XP multiplier thresholds 3/5/10/15/25) adds a stem: octave ping, sub kick, snare crack, power-chord stack, shimmer echo.
  - **Speed reward:** `fast` (answered in < 40 % of the reading budget) adds an upward noise whoosh.
  - Volume eases off as the pitch rises so the top never pierces.
- `milestone(stage)` is the **combo multiplier stinger**: kick + crash + a rapid 3-note square run into a held chord, higher per stage. It plays 110 ms after the hit when a new multiplier kicks in.
- `correct(stage)` (the old stage-based chime) is kept but no longer used by the session.
- Also: `wrong`, `complete`, `streak`, `mastered`, `zoneOnline` (the summary plays it when a zone crosses a 25 % band or changes state), `star(i)` and `fail()` (Quest Map).
- Every feedback cue **ducks** the music for 0.5–1.5 s.

**BGM**: generative and original. A look-ahead scheduler plays 4 bars of 16ths: sawtooth pads through a low-pass filter, a triangle+sub bass, high-passed noise hats, and a square-wave "data blip" arpeggio.

| Mood | Used on | Feel |
|---|---|---|
| `home` | Home, map | 76 bpm, minor i–VI–III–VII, pads + half-note bass |
| `learn` | Learn, levels | 92 bpm, hats + arpeggio; the arpeggio doubles at combo ≥ 3 and runs in 16ths at ≥ 5 |
| `exam` | Exam simulation | 104 bpm, tense progression, dark filter, driving 8th bass |
| `celebrate` | Summary, streak, level result | 84 bpm, major progression, bright filter |

Music starts on the first user gesture (autoplay rules) and suspends while the tab is hidden. The 🎵 button in the HUD toggles it, and Settings has separate toggles and volume sliders.

## 6. Do / don't

- **Do** add new colors as a primitive, then a semantic, then (if needed) a component token. **Don't** put a hex value in `app.css`, `map.css` or JS.
- **Do** give every new screen exactly one `.btn.primary`. **Don't** add glow to anything else.
- **Do** use `DQ.art.icon` for symbols. **Don't** add emoji to the UI.
- **Do** keep cues short and route them through `tone()` / `noise()` so they pass through the limiter. **Don't** connect nodes straight to `ctx.destination`.
- **Do** check both themes and reduced motion (`tools/ui-smoke.js` saves `20-home-dark`, `21-home-light` and `22-settings-dark-forced`).
- Everything here is original. Don't borrow another app's name, mascot, art, sounds or UI copy.
