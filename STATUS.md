# DevNet Quest: work status (saved 2026-12-03)

## Goal
1. Reverse-engineer how Gizmo AI (gizmo.ai web app) gamifies studying, covering spaced repetition, streaks and lives, sounds, celebrations, pop-ups and notifications, and **why learning mode helps memorization and mastery**.
2. Write a **teardown and an original design spec**, then build those mechanics into a DevNet Associate reviewer that a class (classmates / group) can use.
3. User direction: **use SM-2, applied to MCQ and True/False.**

## Done

### Research (static analysis of Gizmo's public web bundle v3.2.173; no login, nothing executed)
- Findings, each labelled OBSERVED / INFERRED / UNKNOWN, are in `research/`:
  - `findings_learning.md`: Gizmo-SM2 formula, quality-from-behaviour grading, mastery states, round structure, retry queue, recall-first gate.
  - `findings_feedback.md`: sound map and priority, haptics, confetti rules, combo multipliers, summary screens, correct-vs-wrong timing.
  - `findings_streaks_notifs.md`: streak quota and tiers, freezes and repairs, hearts and cooldown, leagues, push templates, psychology, monsters.
- Claude in Chrome was not connected, so the live, logged-in UI was **not** observed. Server-side values are still UNKNOWN: the heart cap, cooldown length, streak quota per tier, and when pushes are sent.

### Question bank
- Sources:
  - https://itsriffchan.github.io/devnet-finals-reviewer/ (course final, practice final, module exams 1–8, module quizzes, assessments).
  - `../DEVNET_FINALS.html` (151 worksheet questions, Parts A–H).
  - `../DEVNET_FINALS_EVIL_TWIN.html` (135 questions, deck `evil-twin` "Practice Final (Evil Twin)"). Added 2026-12-03 at the user's request.
- The merged, de-duplicated bank in `data/bank.js` has **665 questions**: 549 single, 78 multi, 38 match, with 199 duplicates merged (57 of them are Evil Twin questions not found elsewhere). 25 answer-key images are in `data/img/`.
- To rebuild it (run from `devnet-quest/`; the snapshot of the online reviewer as of 2026-12-03 is in `tools/source/online-reviewer.html`, ):
  ```
  node tools/extract.js tools/source/online-reviewer.html <tmp>/raw.json ../DEVNET_FINALS.html ../DEVNET_FINALS_EVIL_TWIN.html
  node tools/build_bank.js <tmp>/raw.json <outDir>      # writes bank.js + img/ ; copy them into data/
  node tools/build_levels.js                             # ALWAYS after a bank rebuild: data/bank.js -> data/levels.js (Quest Map)
  ```
  Level ids are positional (`w<mod>-l<n>`, `final`). A rebuild can change which questions a level holds, but saved stars stay attached to the level id.
  The extractor parses the embedded JSON arrays (`QUESTIONS`, `PRACTICE_QUESTIONS`, `MODULE_QUIZ_QUESTIONS`, `MODULE_EXAM_QUESTIONS`, `EMBEDDED_IMAGES`, the `#assessment-data` script) without running the page. It tolerates trailing commas. To refresh from the live site, download `https://itsriffchan.github.io/devnet-finals-reviewer/` (drop the fbclid tracking parameter) over the snapshot. In that site, `REMOVED_QUESTION_IDS` (222–293) only resets old saved state; those questions are still live and are included here.
- Local reviewer files need an entry in `LOCAL_DECKS` in `tools/build_bank.js` (file name → id prefix, deck id, deck name). Never reuse or change a prefix, because saved progress is keyed by question id.
- Dedup:
  - **Exact:** normalized question text + sorted normalized options (or left labels for matching).
  - **Near-duplicate:** same normalized stem, same type, same correct-answer text and ≥ 75 % shared options (catches typo fixes and an extra distractor). Same-stem questions with different options or answers are kept as separate variants.
  - The first copy wins (online, then worksheet, then Evil Twin). Sources are merged, and an explanation or module is filled in from the other copy if missing.
  - Every merged id is recorded in `aliases`. On load, `session.init` moves saved progress from a merged id to the surviving id.

### Bank schema (`window.REVIEWER_BANK`)
```
{ version, builtAt, modules: {1..8: name}, decks: [{id, name, count}], aliases: {mergedId: survivingId}, questions: [Q] }
Q = { id: 'o<n>' (online) | 'l<n>' (worksheet) | 'e<n>' (Evil Twin), type: 'single'|'multi'|'match',
      q, options?, answer?: [indices], pairs?: [{left,right}], distractors?: [text],
      mod: 0..8 (0 = mixed/final/assessment), explanation, exhibit?: code text,
      answerImg?: 'data/img/qN.jpg', sources: [{deck, deckName}] }
```
Deck ids:
- `final`, `practice`, `worksheet`, `evil-twin`
- `modexam1..8`, `modquiz1..8`
- `summative-assessment-2|3|4`, `midterm-assessment`, `formative-assessment-5`

Local `DEVNET_FINALS.html` "Part A..H" maps to modules 1..8.

### Saved profile schema (localStorage `devnetQuest.v1`, see `defaults()` in `js/game.js`)
- `cards[id]`: `{ef, reps, interval, due, lapses, seen, strong, last}`
- `settings`: `{goal, batch, sound, haptics, autoAdvance, examDate, decks[], mods[], notifAsked, notifAskedCount, theme:'auto'|'dark'|'light', music, sfxVol 0–6, musicVol 0–6}`. New keys fill in from `defaults()` via deepMerge, so there's no key bump (covered by a test).
- `streak`: `{count, best, lastDay, freezes, history{day:'goal'|'freeze'}}`
- `today`, `xp{total, week, weekXp}`, `stats`, `misses[]`, `friends{name: card}`
- `hearts` was removed 2026-12-03; `game.load()` deletes it from old saves (no key bump).
- `levels`: `{best: {levelId: {stars, pct, at}}, missed: {qid: n}}` (Quest Map; added via `defaults()`, so no key bump)

### Levels schema (`window.REVIEWER_LEVELS`, generated by `tools/build_levels.js`)
```
{ version, builtAt, bankVersion, bankBuiltAt, worlds: [{mod, name, levels: [{id:'w3-l1', ids:[qid], boss}]}], grandFinal: {id:'final', size:100} }
```

### App: `devnet-quest/` (static HTML/CSS/JS, no build step, works from file:// or GitHub Pages)
Open `index.html`. All progress is stored in localStorage under the key `devnetQuest.v1`.

| File | What it does |
|---|---|
| `js/srs.js` | SM-2 adapted for MCQ/T-F. The grade comes from behaviour: wrong=1, relearned-in-session=2, T/F correct=3, MCQ correct=4, recall-first MCQ / multi / match correct=5, too slow = −1 (never below 3 when correct). Standard SM-2 EF update (min 1.3); intervals 1, 6, then ×EF. Due dates land at local midnight. An exam date caps intervals. **Mastered** = 3 strong (q≥4) answers in a row; T/F alone can never master a card. |
| `js/game.js` | Streak: a daily goal of N correct answers (10/15/25/40). Every 7-day streak earns a freeze (max 2), used automatically for a missed day. **No lives/hearts** (removed 2026-12-03). XP with combo ×1.5@3, ×2@5, ×2.5@10, ×3@15, ×4@25. Weekly XP resets Monday. Streak tiers: Spark 1, Kindling 3, Campfire 7, Bonfire 14, Wildfire 30. |
| `js/session.js` | Modes: **learn**, **exam** and **level** (Quest Map). Learn puts due cards first, always adds some new cards, and shuffles across modules. Format by state: new → MCQ, learning → T/F, review/mastered → recall-first MCQ (options hidden until "Show options"). After a miss, the card comes back after 3 more items as a T/F that targets the option the learner picked, then as the full question again (at most 3 relearns). True/false items are generated from single, multi and match questions. Matching handles repeated left labels (o246, o250). |
| `js/fx.js` | All sound is synthesized with Web Audio (no files). Correct answers play `hit(run, {fast})`: a punchy combo hit that pitch-steps one major-scale degree per correct answer in a row (`S.run` in session.js counts every correct answer, relearn steps included; any miss resets it) (2 octaves, then hold), layers a stem per combo tier (3/5/10/15/25), and adds a whoosh for fast answers; `milestone()` is the multiplier stinger. The chain is SFX and music buses → shared reverb → compressor → soft clip, so the **600 % default** never clips (checked by the smoke test). Hover and click cues are delegated for every control, and there are boot/select/zoneOnline cues. The **generative BGM** has home/learn/exam/celebrate moods, gets busier with the combo and ducks under feedback. Also vibration, confetti that takes its colors from tokens, and toasts. `fx.applySettings()` re-reads volumes. See `design/DESIGN.md` §5. |
| `js/art.js` | Original inline-SVG art: an icon set (it replaces emoji in the UI), the Home **network map** (`netmap`, one zone per module, state from mastery) and the mascot **Pip** (`pip(mood)`). |
| `js/app.js` | **Home**: streak and weekly XP chips; daily-goal ring; streak-at-risk banner after 18:00; exam countdown; Learn, Exam simulation and topic picker; mastery bars per module; class board. **Session**: progress bar, combo banner, feedback sheet that auto-continues after a correct answer (shows +XP and the next review date), wrong-answer panel with a "Correct answer" label, the answer, explanation, answer-key image and relearn note. Continue and its `Enter` hint sit on one row (`.btn.cont`); the hint is hidden on touch screens. **Summary**: count-up XP, first-try accuracy, time, best streak, cards moved between states, missed questions; confetti scaled by accuracy (exam: none below 60%, double burst at 100%). After the summary, interstitials run in order: streak screen (week row, tier, freeze earned), then a reminder opt-in (after the 2nd session, backing off 7/30/90 days). **Class board** has no server: "Copy my score card" puts a `DQ1.<base64>` code in the group chat, and classmates paste codes to update their board. Settings: name, goal, batch size, exam date, sound, haptics, auto-continue, reminders, export/import JSON, reset. Keyboard: 1–9, T/F, Space, Enter. |
| `js/levels.js` | **Quest Map** (arcade mode; see SPEC.md §F2). 8 worlds, one per module, split into 45 levels of about 15 questions, with the hardest chunk of each world as its 👑 boss. Stars: standard 60/80/95%, boss 70/85/100%, Grand Final 70/85/95%. All worlds open; levels inside a world unlock in order; the Grand Final (100 sampled questions, weighted toward level misses) unlocks after all 8 bosses. No SM-2, no daily goal: XP only. Session mode `level` in `session.js`; screens `renderMap`, `openLevelSheet` and `renderLevelResult` in `app.js`; styles in `css/map.css`. |
| `tools/build_levels.js` | Generates `data/levels.js`. It auto-sorts the 404 `mod: 0` questions into modules (TF-IDF centroid + keyword boost; leave-one-out ≈ 82% on tagged questions) and orders each world by a difficulty heuristic. |
| `css/tokens.css` | **Design tokens**, the only file with raw colors. Three layers (primitive → semantic → component). Dark is the default; light comes from the OS or from `settings.theme`, applied before paint in `index.html`. Mirror: `design/tokens.json` (`node tools/build_tokens_json.js`). Guide: `design/DESIGN.md`. |
| `css/app.css` | Mobile-first styles built only on tokens. Legacy variable aliases (`--bg`, `--accent`, …) at the top keep `css/map.css` working. |
| `tools/test-logic.js` | `node tools/test-logic.js` runs 24 logic tests (6 for the Quest Map, 1 for the theme/audio settings defaults, 1 for loading old saves without hearts, 1 for the hit pitch run). All pass. |
| `tools/ui-smoke.js` | `node tools/ui-smoke.js "C:/Program Files/Google/Chrome/Application/chrome.exe" <outDir> [appUrl]` (Node 22+; `appUrl` defaults to the local file, pass the Pages URL to test the live site) drives headless Chrome over CDP and saves screenshots. The last run passed with 0 console errors and covered MCQ, T/F, multi, match, recall, summary, streak screen, reminder ask, a no-hearts-UI check and class-board import, plus the Quest Map: map, locked-node toast, level sheet, a full level through the UI (3★ result, Next level), quitting into a failed result, and Grand Final unlock and start. It also covers the design pass: dark and light screenshots (`20-home-dark`, `21-home-light`), a forced theme, a network-map zone tap, a reduced-motion check, offline-rendered audio peaks for every cue (including `hit` at combo 1–30, a fast hit, and hit + milestone; it also measures the rendered pitch of `hit(1..18)` and fails unless it climbs a major scale for 2 octaves then holds) and BGM mood at 600 % (must be ≤ 1.0), and hover throttling. |
| `tools/check-site.js` | `node tools/check-site.js <siteDir>`: pre-deploy check of the staged Pages site (exact-case refs, answer images, no root-absolute paths). Runs in CI. |

## Decisions and reasons
- **No lives in any mode (user decision, 2026-12-03).** Hearts, heart regen, the out-of-hearts screen and the recovery round were removed. A miss only resets the combo; relearn steps still bring the card back.
- **Combo hit (user decision, 2026-12-03; replaced the first "ascending chime" version).** Pitch stepping per answer in a row (major scale, 2 octaves, then hold), dynamic layering per combo tier, a speed whoosh for fast answers, and a punchy multiplier stinger at milestones.
- **True/false generated from MCQ.** The banks have no native T/F, so statements are built from each question's options. T/F is graded q=3 (weak evidence, 50% guess rate) and can never master a card on its own.
- **Recall-first MCQ** for review cards copies Gizmo's "show options" gate. It's the strongest grade (q=5).
- **Daily goal counts correct answers**, as Gizmo's does. Gizmo's per-tier quota is server-side and unknown, so ours is user-configurable.
- **No backend (user decision, 2026-12-03: keep the codes).** The class board uses copy-paste score-card codes. A real shared leaderboard would need Supabase or Firebase; SPEC.md §F has the upgrade path if the user changes their mind.
- **Design pass (2026-12-03, user: "make it look like an actual game"; dark + light following the OS; hover + click sounds on every button; BGM; "make it 600%").**
  - "600%" was read as 6× the original SFX loudness, so a limiter was added and the volume is adjustable from 0 to 600 %.
  - The story is "bring the network online": modules are zones, and the mastery states read offline/booting/online/hardened. It's used only as flavor; mechanic names are unchanged.
- **One evening reminder** while a tab is open; no aggressive loss-aversion messaging.
- **Quest Map scope (user decisions, 2026-12-03):**
  - Group levels by module, with the mixed questions auto-sorted into modules.
  - Level types: standard plus a boss per world.
  - **No lives in levels.** (Later, lives were removed everywhere.)
  - **Separate arcade mode**, so levels don't touch SM-2.
  - Worlds are open, levels unlock linearly.
  - About 15 questions per level.
  - The final level is a **sampled Grand Final**, not a 665-question marathon.

## Deployment (GitHub Pages, set up 2026-12-03)
- Live at **https://u1yuan.github.io/netcomm-final/**. The repo is `u1yuan/netcomm-final` (public); its root is this `devnet-quest/` folder.
- `.github/workflows/pages.yml` runs on every push to `main` (or manually):
  - The **test** job runs `node tools/test-logic.js` and `node tools/ui-smoke.js` (headless Chrome on Ubuntu, Node 22, `CI=true` → `--no-sandbox`). Screenshots are uploaded if it fails.
  - The **deploy** job runs only if tests pass. It stages **only** `index.html css js data` into `_site/`, runs `node tools/check-site.js _site`, and publishes with `actions/deploy-pages`. It has no build step, so the served files are the same ones you open from `file://`.
- `tools/check-site.js <siteDir>` checks that every `index.html` ref and every bank `answerImg` exists with **exact case** (Pages is case-sensitive, Windows isn't), and that no root-absolute (`/...`) asset paths appear.
- To smoke-test the live site: `node tools/ui-smoke.js <chrome> <outDir> https://u1yuan.github.io/netcomm-final/`.
- Pages settings: Source = **GitHub Actions** (Settings → Pages).
- **Local-only, not in git** (`.gitignore`; removed from history before the repo went public): `research/` and `tools/source/online-reviewer.html`. A bank rebuild needs that local snapshot. If it's lost, re-download the online reviewer (see "Question bank").
- localStorage is per origin, so progress made from `file://` doesn't appear on the site (and vice versa). Use Settings → Export / Import to move it. The key `devnetQuest.v1` is unchanged.

## Research sources (if more Gizmo detail is needed)
- Gizmo web app: `https://app.gizmo.ai/` is an Expo/React Native Web build. The entry bundle `/_expo/static/js/web/entry-<hash>.js` links about 235 chunks; the list of chunks analyzed is in `research/gizmo-bundle-chunklist.txt`. The most useful chunks were:
  - `quiz-engine-runtime-*` (SM-2 and session engine)
  - `__common-*` (streaks and combo)
  - `__shared-c7051232*` and `__shared-9d80c84d*` (hearts and interstitials)
  - `entry.js` (sounds, push copy, and the English UI string catalog)
- Hashes change with each Gizmo release; that analysis was of v3.2.173. Only static reads were done; the logged-in app was never observed (Claude in Chrome wasn't connected).

## Not done yet (next steps)
1. ✅ The teardown and design spec are written in `SPEC.md` (2026-12-03). Keep it in sync when you change the mechanics.
2. ✅ Resolved 2026-12-03: the Evil Twin bank is included, and the class board keeps the share codes (no backend).
3. Optional polish:
   - PWA (manifest + service worker) for offline use and real push reminders;
   - explanations for worksheet-only questions (they have none);
   - manual check of sounds on a real device (headless tests can't hear audio).
   - listen to the new hover/click cues, the 600 % default and the BGM moods on a real device and tune `SFX_BASE` / `MUSIC_BASE` in `js/fx.js` if needed.
4. Known limitations:
   - Reminders fire only while a tab is open; true push needs a service worker and a server.
   - Progress lives in one browser; use export/import to move it.

## Temporary files (may be deleted)
Session scratchpad: `C:\Users\Yuan\AppData\Local\Temp\claude\abac8542a3ad82d9\31f4fb4d-5f56-4aeb-91c1-12a9620b341d\scratchpad\`. It holds the Gizmo bundles (`gizmo/app`), the saved online reviewer (`devnet_src/index.html`), `extracted/raw.json` and screenshots. Everything needed to continue is already copied into this folder, including the source snapshot used to rebuild the bank. The only thing not copied is the roughly 40 MB of Gizmo bundles; re-download those (see "Research sources") if deeper analysis is needed.
