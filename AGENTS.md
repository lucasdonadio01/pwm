# AGENTS.md — read me before touching anything

This repo is worked on by several assistants (Claude Code, ChatGPT/cowork, Gemini 3.6 Flash) plus **Lucas**, the owner.
**Keep this file short.** It's read every session — if it grows, it costs everyone tokens.
These docs are in English for token efficiency. **This changes nothing about the app: all UI text stays in Rioplatense Spanish.** Lucas speaks Spanish — talk to him in Spanish.

## What this is
Two sibling apps, static vanilla site (**no build step**), one repo:
- **PWM** (movies/series) → `index.html`, `js/`
- **PRB** (books) → `prb/index.html`, `prb/js/`

Live at `lucasdonadio01.github.io/pwm/` and `/pwm/prb/` (GitHub Pages, publishes on push to `main`).
One piece of infra outside the repo: GIF search goes through the **`pwm-gif-search` Cloudflare Worker** (`workers/gif-search/`), which holds the GIPHY key as a Worker secret and only allows the live/local origins. No key ships in the frontend configs.

## Golden rules
1. **Shared code → `js/shared.js` (`APPKIT`)**, loaded by both apps: accounts + PIN, photo cropper, tier-row config, image export, toast. Don't duplicate it in either `app.js`.
2. **New data → JSON blobs in the `settings` table.** Never change the Supabase schema. Keys in use: `reading`, `watchmeta`, `tierlists`, `tierdata`, `tierrows`, `calendars`, `calevents`, `accounts`, `extra_films`, `extra_books`, `order`, `reviewgif`, `reviewlikes`, `covers` (PRB), `reviewpix:<itemId>:<userId>` and `coverimg:<bookId>` (these last two are heavy: excluded from the main pull, fetched on demand, never in localStorage).
3. **There is REAL user data in Supabase.** Never bulk-delete `reviews`/`settings`. If you write while testing, clean it up afterwards.
4. **Cache-bust:** touched JS or CSS -> bump `?v=` in **both** `index.html` files. Otherwise stale assets ship (this already broke the "Leyendo" layout once). PWM's is rewritten with a timestamp by every full pipeline run (a data refresh needs a fresh `data.js` URL); PRB's is hand-bumped and stays a plain number. Either is fine, they do not have to match.
5. **Footer version stamp:** `WM.build` / `PRB.build` in `js/data.js` and `prb/js/data.js`, bumped by hand. The pipeline **reads and preserves** the existing version and only refreshes `built` -- it used to hardcode it and quietly reset PWM on every run.
6. **Everything must stay free.** No build step, no npm at runtime, no paid services.
7. **All user-facing UI text is Rioplatense Spanish** (vos / mirá / elegí).

## Gotchas that cost someone a session
Promoted out of old Log entries so they survive the "replace, don't append" rule.
- **Never `Get-Content`/`Set-Content` these files from PowerShell 5.1** — it reads UTF-8 as ANSI and double-encodes. Four files were corrupted this way. Use the Edit tool.
- **Build stamp is local time**, `Argentina Standard Time`: `(Get-Date).ToString("yyyy-MM-ddTHH:mm:sszzz")`. Using the UTC hour with a `-03:00` suffix reads 3h ahead.
- **The headless preview pane never fires `rAF`** (no compositing) and `ResizeObserver` doesn't fire either. Anything animated has to be reasoned about or driven with a `setTimeout` shim; it cannot be observed there.
- **Verifying tier/board state in the pane:** `WM.movies` does NOT include extras and `verdictOf` merges the Letterboxd baseline. Evaluate against the board's owner (`def:<uid>`), not whoever you're logged in as — a naive localStorage check reports false positives.
- **GitHub drops most scheduled runs on this repo.** Measured: ~40 runs over 2.5 days where `*/10` alone should give ~144, and the 09:00 daily went days without firing -- which is why nobody noticed `TMDB_TOKEN` had been corrupted. Two frequent crons competing made it worse, so there is now **one** (`*/15`) plus the daily. Do not add a third.
- **A corrupted secret fails silently.** A `TMDB_TOKEN` with a stray non-ASCII character throws `Cannot convert argument to a ByteString` from `fetch`, which the per-film `catch` swallows into a warning. If films stop being created, read the Action log before anything else.
- **`PRB.supabase` in `prb/js/config.js` must never go missing.** `9562f49` dropped it and PRB ran on localStorage only from 2026-07-25 to 2026-11-30, with no error anywhere: every save "worked" and nobody saw anyone else's data. After touching that file, check that `PRB.supabase.app === 'prb'`.
- **`pull()` REPLACES local state with the cloud.** Any device whose data never synced has to be merged first. That is what `prb/js/join.js` + `joinDevice()` in PRB's store do, once per device: flag `prb.unido.v1`, copy of the previous data in `prb.antes-de-unir.v1`. Until the flag is set, `canPush()` blocks every normal push, because a half-synced device would overwrite shared blobs. Keep both for several months: old devices can still show up.
- **A failed settings request must throw, never become `{}`.** The next save would push an almost empty blob over everybody's data. Both stores check it now.
- **Unclosed quotes in template HTML don't throw.** `class="rate-box${…}>` swallowed the next tag and pushed "Lo que dijeron los demás" out of the sheet for months. Look at the rendered page, not just the console.

## Handoff protocol
**When you finish:** commit (never leave half-done work uncommitted) · mark status in `correcciones.md` (✅ / 🚧 / ⛔) · **replace** the Log entry below with yours · if Lucas must do something by hand, write it under "Needs Lucas" — the other assistant cannot see your chat.

**When you start:** read this file · run `git log --oneline -10` and `git status` · if there are uncommitted changes that aren't yours, **don't touch them** — ask first.

`correcciones.md` is Lucas's spec file and stays in Spanish.

## Needs Lucas
- ~~GIF search key~~ → GIPHY is stored as the `GIPHY_API_KEY` secret on the `pwm-gif-search` Worker. It is no longer shipped in either frontend config. Tenor stays optional.
- ~~Google Books API key~~ → your key `AIzaSyDr-xp0-Wvx0RKbV7RL6qmeKHZ5jGPqPkM` is now in `PRB.keys.googlebooks`.
- **Everyone has to open PRB once on each device where they used it** (Vicky, Nahi, Bian and Lucas's phone), without clearing browser data first. That uploads what's stored there; until then the others can't see it.

## Log — ONLY the latest entry. Replace it, don't append (history is in `git log`).

### 2026-11-30 - Claude - PRB back on the cloud + change a book's cover (PWM + PRB 1.42)
_(Previous entry: header search, 1.41 — `APPKIT.openFinder`, `keepFilm` / `keepBook`. **Any new write added to the sheet must call `keepFilm` / `keepBook` first.** Details in `correcciones.md` #45 and `git log`.)_
- **Reconnected PRB**, with a one-time merge per device. `PRB.join.missing(local, cloud, me)` is pure (no network, no DOM) and returns only what the cloud lacks; running it again returns nothing. `joinDevice()` uploads that, waits 1.5s, reads again and only then sets the flag. If anything fails it throws, local data stays untouched and the next pull retries. Rules: newest review wins but empty never replaces filled; reading keeps the furthest progress, and only for people who used that device; lists and maps are added together; `order` keeps the cloud's; accounts created offline are rescued, existing ones never overwritten.
- **Covers:** `covers` = `{ bookId: { src, by, at } }`, one per book, shared by everyone. `src` is an https URL or `'own'`; uploaded photos live in `coverimg:<bookId>` and become blob URLs in memory. **Every cover must go through `coverOf(b)` / `art(b)`, never `b.cover` directly.** UI: `openCoverPicker` in PRB, `APPKIT.pickCover` (2:3 crop, ≤90KB), candidates from `PRB.api.covers`. The sheet is updated in place, because redrawing it would drop a half-written review.
- **Fixed:** the missing quote in PRB's editor box (see Gotchas); other people's verdicts now also show in PRB's review view; `saveReviewPics` in PRB returns `false` without a cloud; the "elegí lista o portadas" wording.
- **Verified:** 9 checks of the merge against a copy of the real cloud data, plus 28 in real headless Chrome (390px touch and 1440px) against an in-memory fake Supabase: never-synced device, upload failing halfway, writes made meanwhile, empty device, real file upload, reset, offline. **Not verified:** real iPhone Safari.
- Copies of PRB's cloud rows from before this change are on Lucas's PC, in `C:\Users\CHIA\claude\pwm-resguardo\` (not in the repo).
- **The preview pane draws no frames on its own**, so view transitions never run and filters look broken. Use real headless Chrome for anything that goes through `K.motion.run`.
- Spec: `correcciones.md` #46 and #47.
