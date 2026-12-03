# Gizmo AI gamification: teardown and DevNet Quest design spec

**Part 1** explains how Gizmo AI (gizmo.ai) turns studying into a game, based on a static read of its public web app (v3.2.173).
**Part 2** is the original design built into DevNet Quest: what was kept, what was changed, and the exact rules.

Evidence labels:
- **OBSERVED**: the rule or number is literally in Gizmo's shipped code.
- **INFERRED**: a reasonable reading of the code.
- **UNKNOWN**: decided on Gizmo's servers, so it can't be seen from the app.

Only the downloaded code was read. Nothing was run, and the logged-in app was never observed. Raw notes with code excerpts are in `research/`.

---

# Part 1: Teardown

## 1. The core loop

```
open app ─► see streak / due cards ─► study a round (≈20 questions)
   ▲                                               │
   │                 per answer: sound + vibration + reward chip + "+N days"
   │                                               ▼
reminder push ◄── streak / league / friend screens ◄── round summary + confetti
```

Each round of practice produces several layers of reward:
- **Instant:** a sound, a vibration and a reward chip on every answer.
- **Per round:** confetti plus the summary screen.
- **Daily:** the streak.
- **Weekly:** leagues.
- **Social:** friends overtaking you, friend streaks.
- **Collection:** monsters and eggs.

## 2. Spaced repetition: "Gizmo-SM2" (OBSERVED)

Gizmo runs a customised version of SM-2, the classic flashcard-scheduling algorithm. The scheduler code ships in the app, but the server is marked as the one that actually decides.

**Grading comes from behaviour, not self-rating.**
```
quality = inputConfidence × (0.8 if the card is new) × (1 − mistakes / (1 + 2 × answerSize))²
inputConfidence: choice 1.0, typing 1.0, ordering / matching / flashcard 0.8
skip, "reveal answer", or a wrong final answer → 0;   each hint counts as a mistake
```

**Ease and intervals.** Ease is how easy the card is for you; it multiplies the gap before the next review.
```
q = 5 × quality
ease' = max(2.3, ease + 0.22 − (5−q)(0.01 + 0.02(5−q)))       start 2.5
interval: 1 day → 6 days → previous × ease, scaled by quality;   q ≤ 1.25 → 0 (repeat)
early review: damped gain;   late but still correct: the days late count toward the interval
```
This is gentler than textbook SM-2. The ease floor is 2.3 instead of 1.3, so cards never sink into very frequent reviews.

**Mastery states:**
- `new`: never answered.
- `learning`: ease ≤ 2.7, or just missed.
- `mastered`: ease > 2.7. Because the first time you study a card caps ease at 2.69, this takes at least two strong answers.
- `forgotten`: a mastered card that has come due.

The summary screens show counts of these four states.

## 3. Learning mode: how it works (OBSERVED unless marked)

| Mechanism | Gizmo's implementation |
|---|---|
| Small batches | Rounds of 20 questions (max 100); spaced-repetition "bites" of 10. |
| Recall before recognition | Cards you've seen before hide the options until you tap "show". New cards show options right away. |
| In-session repetition | Any answer that schedules under 1 day queues a retry at a retry point at the end of the round. Only the wrong parts are retested. |
| Unlimited retries | After a mistake you try again; each mistake lowers the grade quadratically. |
| Corrective feedback | Wrong answers stay on screen until you tap Continue. "Explain" is available. |
| Lessons | An explanation step, then questions: multiple choice, then procedural and fill-in-the-blank. |
| Mixing new and review | The server decides the ratio (UNKNOWN). |

## 4. Why learning mode builds memory (learning science)

| Principle | What it says | Where Gizmo uses it |
|---|---|---|
| **Retrieval practice** (testing effect) | Pulling an answer out of memory strengthens it more than re-reading. | Every card is a question, not a page to read. |
| **Spacing** | Reviews spread over growing gaps beat cramming. | SM-2 intervals: 1, 6, 6×ease… days. |
| **Desirable difficulty** | Harder retrieval, if it succeeds, makes the memory last longer. | Hidden options (recall before recognition); quality ×0.8 for an "easier" input. |
| **Immediate corrective feedback** | Fixing an error right away stops the wrong answer from settling in. | Wrong-answer panel, explanations, retries. |
| **Relearning within a session** | A missed item should be retrieved again soon, before you forget again. | The retry queue at the end of the round. |
| **Mastery threshold** | Keep practising past the first correct answer. | Mastered needs ease > 2.7, which takes at least two strong answers. |
| **Chunking / manageable load** | Small sets keep working memory free. | Batches of 10–20. |
| **Interleaving** (INFERRED) | Mixing topics trains telling them apart. | Due and new cards from several sources in one round. |
| **Metacognition** | Seeing what you know steers effort. | The new / learning / mastered / forgotten counts, and "+N days" on every answer. |

## 5. Streaks and hearts

**Streaks:**
- A day counts when you reach a daily quota of correct answers. The quota is set by the server (UNKNOWN).
- The day follows your local time zone: every request sends the UTC offset (OBSERVED).
- Tiers can be upgraded the same day: basic → gold → sapphire → ruby → emerald → amethyst → pearl → diamond → onyx. Each tier has its own hype line and mascot animation.
- Freezes apply automatically. Repairs fix a missed day within the last 7 days.
- Both are bought with coins: freezes 200/800/1400, repairs 300/1000/1700.
- Friend streaks (max 5) and group streaks where everyone must answer. A push warns 3 hours before the deadline (copy OBSERVED, timing UNKNOWN).

**Hearts:**
- Three pools: daily (about 5, INFERRED), super (bought) and yellow (random drops, max 3).
- A heart is lost on a wrong committed answer or a timeout.
- At zero, a cooldown modal appears (length set by the server). You can skip it with coins, invites, shares, a subscription or signing up.
- A "running low" screen appears at 5 or fewer hearts, at most once every 3 days.
- Subscribers get unlimited hearts.

## 6. Feedback design: sounds and the "sense of victory"

- **Sound on correct answers:** exactly one sound plays, by priority:
  1. extra life
  2. fast + in-a-row ("unstoppable", 4 escalating versions)
  3. fast
  4. in-a-row ("accuracy bonus", 4 versions)
  5. plain correct

  Multi-step answers play a rising scale.
- **Sound on wrong answers:** one soft sound; the vibration is gentle, never an "error" buzz.
- **Combo:** the in-a-row count goes up only on first-try answers with no hints. It multiplies XP ×1.5 at 3, ×2 at 5, ×2.5 at 10, then +0.5 every 5, up to ×5 at 35. Reward chips appear only at milestone counts.
- **Reward chips:** "Correct" → "Speedy!" → "N in a row!" → "Unstoppable!". Each shows XP, coins and **"+N days" until the next review**. A badge for the card's memory strength escalates with the interval (1, 2, 5, 10 … 365 days); "Perfect!" shows at 5 days.
- **Timing:** a correct answer moves on automatically after 650 ms. A wrong answer waits for Continue.
- **Confetti:**
  - Round complete: 200 pieces, or 300 if the deck is mastered.
  - Practice exam: none below 60 %, 80–120 pieces scaled by score, and a second burst at 100 %.
- **After the round:** a queue of full-screen interstitials, with at most one "ask" (subscribe, share and so on): lesson complete → streak achieved → friend streaks → leaderboards → overtaken → inventory → unlocks → running low on hearts → share / subscribe.
- **Speed timer:** the time allowed per question adapts to the learner. It tightens ×0.9 on each correct answer and loosens ×1.5 on each miss.

## 7. Notifications and pop-ups

- About 40 push templates: streak reminders, freeze applied, friend nudges, overtaken, league zone changes, hearts back, egg waiting, daily study time.
- Push permission is asked on the social tabs. On the web, the soft prompt backs off 7 / 14 / 30 / 60 / 120 days.
- **Psychology (INFERRED):**
  - **Loss aversion:** "Don't lose your streak!", countdowns, "can't get it back", and Focus Mode, which blocks your other apps until you study.
  - **Social pressure:** nudges, overtaken alerts, shared streaks.
  - **Variable rewards:** eggs, chests, yellow hearts.
  - **Mascot voice:** a hype persona.

## 8. What to borrow, and what to leave

| Borrow (supports learning) | Leave (mostly drives engagement or revenue) |
|---|---|
| Grading from behaviour | A heart cooldown that blocks study, with paid skips |
| Recall before recognition | Coins and paid streak repairs |
| A retry queue inside the session | Blocking your apps until you've studied |
| "+N days" shown after each answer | Aggressive "can't get it back" copy |
| Combo multipliers for answers in a row | Invite or share to unlock |
| Small batches; mastery-state counts | An interstitial queue built around asks |
| A daily goal of correct answers; streak freezes | |
| Confetti scaled to the outcome; gentle wrong feedback | |

---

# Part 2: DevNet Quest design spec (as built)

Code map: `js/srs.js` (scheduling), `js/session.js` (sessions), `js/game.js` (streak, XP), `js/fx.js` (sound, vibration, confetti, toasts), `js/app.js` (screens).

## A. SM-2 for multiple choice and true/false

Textbook SM-2, with the grade worked out from the attempt:

| Attempt | Grade q | Reason |
|---|---|---|
| Wrong | 1 | A lapse. |
| Wrong first, then right later in the session | 2 | Still a lapse, but a smaller ease penalty than abandoning it. |
| True/false correct | 3 | 50 % guess rate, so weak evidence. |
| Multiple choice correct, options visible | 4 | Recognition. |
| Recall-first multiple choice, multi-select, or matching correct | 5 | Real recall; a guess is unlikely. |
| Slower than 8 s + 0.35 s per word | −1 (never below 3 if correct) | Hesitation means the memory is weaker. |

```
EF' = max(1.3, EF + 0.1 − (5−q)(0.08 + 0.02(5−q)))      EF starts at 2.5
q < 3 → reps = 0, interval = 0 (relearn), lapses++
q ≥ 3 → reps++, interval = 1 → 6 → round(interval × EF)
due   = local midnight + interval days
exam date set → interval ≤ max(1, ⌊days left / 2⌋), and 1 in the last two days
mastered = 3 strong answers (q ≥ 4) since the last lapse  →  true/false alone can never master a card
```
States shown to the learner: new, learning, reviewing, mastered.

## B. Learning mode

1. **Batch:** default 10 (5 / 10 / 15 / 20). Due cards first, oldest due first. At least 3 new cards whenever new ones are left, so progress never stalls behind reviews. The batch is shuffled across modules (interleaving).
2. **Format follows the card's state** (single-answer questions):
   - `new` → multiple choice with options showing (low-stakes first exposure).
   - `learning` → true/false check (quick re-exposure).
   - `review` / `mastered` → **recall first**: the options stay hidden until "Show options" (Space).
   - Multi-select and matching questions always use their own format.
3. **True/false generation:**
   - Single-answer: "The answer is: X". X is the correct option or a distractor, 50/50.
   - Multi-answer: "X is one of the correct answers."
   - Matching: "left matches: right".
4. **Miss → relearn:**
   - The wrong-answer panel shows the correct answer, the explanation and any answer-key image.
   - 3 items later comes a true/false **built from the option the learner picked**, which targets the misconception.
   - 3 items after that, the full question again. Getting it right closes the card with q = 2.
   - At most 3 relearn cycles. A card that's still open at the end of the session gets q = 1.
5. **Session end:** a summary, then interstitials (see D).

## C. Motivation systems

| System | Rule |
|---|---|
| Daily goal | N correct answers per local day (10 / 15 / 25 / 40, default 15). Relearned answers count. |
| Streak | +1 the first time the goal is met each day. Tiers: Spark 1 · Kindling 3 · Campfire 7 · Bonfire 14 · Wildfire 30. |
| Streak freeze | Earned at every 7-day milestone; hold up to 2. Used automatically for each missed day, with a toast when the app opens. |
| Lives | **None, in every mode** (user decision, 2026-12-03). Misses cost nothing but the combo; the relearn steps still bring a missed card back. Hearts and the recovery round were removed; old saves drop `hearts` on load. |
| XP | MCQ 10 · recall 15 · T/F 5 · multi / match 15 · relearn 2. Multiplied by the combo. |
| Combo | First-try correct answers in a row: ×1.5 at 3 · ×2 at 5 · ×2.5 at 10 · ×3 at 15 · ×4 at 25. Resets on a miss. |
| Weekly XP | Resets Monday (local). Drives the class board. |

## D. Feedback: the event → response table

| Event | Sound (synthesized) | Vibration | Visual |
|---|---|---|---|
| Hover / keyboard focus on any control | soft tick, pitched by control kind (throttled, never on touch) | none | hover state |
| Any click / tap | two-layer key press; heavier "confirm" on the primary CTA; dull "deny" on disabled controls | none | press-down |
| Multi pick / match pair | select blip | none | selected state |
| Session start | rising "power on" sweep; BGM switches to the session mood | none | — |
| Correct | a punchy two-blip **combo hit** (click + filtered square, root then a fifth) that pitch-steps one major-scale degree per consecutive correct answer (relearn answers included; any miss resets) for 2 octaves (15 steps), then holds; each combo tier layers a stem on top (octave ping @3, sub kick @5, snare crack @10, power-chord stack @15, shimmer echo @25); a fast answer (< 40 % of the reading budget) adds an upward whoosh; resets on a miss | medium | green sheet, "+XP", "Next review tomorrow · Spark memory", auto-continue 1.1 s |
| Combo milestone (3, 5, 10, 15, 25, every 5 after) | the combo hit, then a **multiplier stinger** 110 ms later: kick + crash + a rapid 3-note square run and a held chord, higher per multiplier stage | success | gold "N in a row!" headline, banner bump; no auto-continue |
| Wrong | soft falling tone | soft | red sheet, option shake, correct answer + explanation, waits for Continue |
| Card mastered | bright arpeggio | — | toast "Card mastered" (shield icon) |
| Daily goal met | — | — | toast; streak screen after the summary |
| Session complete | 5-note fanfare | heavy | XP count-up, accuracy, time, best combo, cards moved between states, missed questions; confetti 60 + 160 × accuracy if ≥ 50 % (double burst at 100 %) |
| Exam complete | fanfare | heavy | confetti only if ≥ 60 % (80 + 100 × score), second burst at 100 % |
| Streak screen | rising swell + chord | success | animated flame, tier name, last 7 days (🔥 / 🧊), freeze-earned note; confetti on a new tier |
| Zone crosses a 25 % band / changes state | two-note "link up" | — | Zone report row on the summary |

Sounds can be switched off in settings, vibration needs a real tap first, and reduced-motion turns off confetti and animation.

**Audio, art and themes (design pass, 2026-12-03).** The full spec is `design/DESIGN.md`. In short:
- SFX default to 600 % of the original mix, through a compressor and soft clip so they never clip. Music defaults to 300 %. Both have 0–600 % sliders.
- Generative background music changes mood by screen (home / learn / exam / celebrate), gets busier with the combo, and ducks under every feedback cue.
- The art is original inline SVG: icons, the Home network map (one zone per module) and the Pip mascot.
- Dark and light themes are built on a three-layer token system in `css/tokens.css`.

## E. Pop-ups and notifications

The post-session queue shows at most two screens: the streak screen (only if the goal was just met), then one reminder opt-in. In-app:
- A "streak ends at midnight" banner after 18:00 when the goal isn't met.
- An exam countdown banner.
- The number due in the tab title, e.g. `(12) DevNet Quest`.

Browser notification, one per day:
- Only after the user opts in.
- The prompt first appears after the 2nd session, with back-off 7 / 30 / 90 days, max 4 asks.
- Fires at 19:00 or later if the streak is at risk.
- Works only while a tab is open. A service worker plus a server would be needed for real push.

## F. Class features (no server; the user chose this on 2026-12-03)

- **Score card:** name, weekly XP, streak and mastered count, encoded as `DQ1.<base64 JSON>` and copied to the group chat.
- Pasting codes builds a local weekly leaderboard. The newest card per name wins, and cards from a previous week count as 0 XP.

**Upgrade path (needs the user's decision):**
- Supabase or Firebase tables `profiles(name, class_code)` and `weekly(class_code, week, name, xp, streak, mastered)`.
- Then real leaderboards, friend streaks ("both met the goal today") and nudges.

## F2. Quest Map: levels (added 2026-12-03, user-scoped)

A Candy Crush-style level map over the **whole bank**. It is a **separate arcade mode**: levels never touch SM-2 cards or the daily goal and streak. XP and combo multipliers still count.

- **Worlds:** 8, one per module. The 404 untagged (`mod: 0`) questions are auto-sorted by `tools/build_levels.js`, using a TF-IDF centroid classifier trained on the 261 module-tagged questions plus a per-module keyword boost. Leave-one-out accuracy on the tagged set is ≈ 82%. Tagged questions always stay in their own module's world.
- **Levels:** each world is sorted by a difficulty heuristic (type, number of answers, number of options, length, exhibit) and cut into chunks of about 15 questions (12–18). The hardest chunk is the world's **boss** 👑. Every question is in exactly one level, giving 45 levels in total.
- **Stars** (first-try accuracy over *all* questions in the level, so quitting early counts unanswered questions as misses):

  | Level type | ★ | ★★ | ★★★ |
  |---|---|---|---|
  | Standard | 60% | 80% | 95% |
  | Boss | 70% | 85% | 100% |
  | Grand Final | 70% | 85% | 95% |

  1★ = passed. The best result per level is kept.
- **Unlocking:** every world is open from the start. Inside a world, levels unlock in order. The **Grand Final** 🏆 unlocks when all 8 bosses are beaten.
- **Grand Final:** 100 questions sampled from the whole bank in proportion to each world's size. Questions missed in levels are weighted up to 1 + 3×min(3, misses), and each later correct answer works one miss off. Every run is a new sample.
- **No lives:** retries are free and unlimited. A failed level ends with a gentle "Level failed" screen and the questions you missed.
- **Feedback:** stars pop in one at a time, each with its own synthesized bell (`fx.sound.star(i)`). A soft falling sigh plays on a fail (`fx.sound.fail()`). Confetti scales with the number of stars, with a double burst for bosses, the Grand Final and 3★. There is a "NEW BEST" tag, plus toasts for "boss defeated" and "Grand Final unlocked".
- **In a level:** questions appear in their natural format (MCQ, multi or match, like the exam), in shuffled order, with no relearn steps.
- **Storage:** `P.levels = { best: {levelId: {stars, pct, at}}, missed: {qid: n} }`. Added through `defaults()` and `deepMerge`, so no storage key bump was needed.

## G. Explicit non-goals

- No coins, shop, paid refills, ads, or app blocking.
- No "you'll lose it forever" copy.
- No copying of Gizmo's names, mascot, art, sound files or UI text. The streak tiers, sounds and copy are original.

## H. Verification

- `node tools/test-logic.js`: 22 tests covering grading, intervals, lapses, the T/F mastery limit, local-midnight due dates, exam caps, the relearn queue, the removal of lives, streak freezes, combos, exam mode, matching with repeated labels, inclusion of the Evil Twin bank, progress migration for merged question ids, and the Quest Map (each question in exactly one level, star thresholds, unlock rules, best result kept, Grand Final sampling and weighting, level mode isolated from SM-2, hearts and the daily goal).
- `node tools/ui-smoke.js <chrome.exe> <outDir>`: drives headless Chrome through every question format and screen. The last run had 0 console errors.
