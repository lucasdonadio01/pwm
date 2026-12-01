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
2. **New data → JSON blobs in the `settings` table.** Never change the Supabase schema. Keys in use: `reading`, `watchmeta`, `tierlists`, `tierdata`, `tierrows`, `calendars`, `calevents`, `accounts`, `extra_films`, `extra_books`, `order`, `reviewgif`, `reviewlikes`, `reviewpix:<itemId>:<userId>` (this last one is heavy + lazy — see the Log).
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
- **PRB has been cut off from Supabase since `9562f49` (2026-07-25)**: that commit dropped the `PRB.supabase = {…}` block from `prb/js/config.js`, so `sb()` is null and PRB runs on localStorage only. **Do NOT just paste it back**: `init()` → `pull()` replaces `state`/`settings` with the cloud's July rows and then `saveLocal()` overwrites the device copy, wiping months of local-only reviews. It needs a one-time merge (local → cloud, newest wins, blobs merged per item/user) before the first pull, on every device. While it is off, review photos live only in memory: `saveReviewPics` returns `true`, so the UI says they were saved, and a reload loses them.

## Handoff protocol
**When you finish:** commit (never leave half-done work uncommitted) · mark status in `correcciones.md` (✅ / 🚧 / ⛔) · **replace** the Log entry below with yours · if Lucas must do something by hand, write it under "Needs Lucas" — the other assistant cannot see your chat.

**When you start:** read this file · run `git log --oneline -10` and `git status` · if there are uncommitted changes that aren't yours, **don't touch them** — ask first.

`correcciones.md` is Lucas's spec file and stays in Spanish.

## Needs Lucas
- ~~GIF search key~~ → GIPHY is stored as the `GIPHY_API_KEY` secret on the `pwm-gif-search` Worker. It is no longer shipped in either frontend config. Tenor stays optional.
- ~~Google Books API key~~ → your key `AIzaSyDr-xp0-Wvx0RKbV7RL6qmeKHZ5jGPqPkM` is now in `PRB.keys.googlebooks`.
- **Decide on reconnecting PRB to the cloud** (`correcciones.md` #46, and the gotcha above). Nothing was changed there; until it's done each device keeps its own PRB data.

## Log — ONLY the latest entry. Replace it, don't append (history is in `git log`).

### 2026-11-30 - Claude - Header search (PWM + PRB 1.41)
- **One shared overlay, `APPKIT.openFinder` in `js/shared.js`**; each app only passes data: `openFilmFinder` (PWM: movies + series) and `openBookFinder` (PRB: books). Desktop: `#hdr-search` icon, left of the bolt (PRB: of the bell). ≤900px that icon hides and `#nav-search` ("Buscador") shows in the menu, above the cross-link. Reuses the `.addfilm` / `.af-res` styles; the extras are `.finder__*` in both CSS files.
- `APPKIT.matchScore(query, title, also)` ranks local matches (accents, punctuation and hyphens ignored). Remote results show up dimmed and unpickable while a newer search is in flight; typing or closing cancels a sheet that is still loading.
- **Results open the sheet without adding anything.** `keepFilm` / `keepBook` persist the item on the first real write (rating, review, like, date/place or reading, GIF, photos). **Any new write added to the sheet has to call it first**, or the review hangs off an id nobody knows. Blurring an unchanged review no longer writes.
- **Identity:** films by TMDB number (`tmdbKey`: own id, `x-…` and `t-…` can be the same film — 8 are duplicated today), books by title + author surname (`bookKey`). Among duplicates it opens the copy you used, then one somebody else used. The duplicates themselves were NOT merged.
- `WM.api.search` and `PRB.api.search` now throw when the network/API fails, instead of returning "no results".
- Header 901–1120px: tighter spacing and no username, so the logo stops collapsing to 0px.
- **Verified** on a local server that blocks every Supabase write (0 real writes): desktop, 390px, 901/1024/1121px, duplicates, offline, slow and failing sheet loads, and a review with no stars in both apps. **Not verified:** a real iPhone (focus is synchronous so the keyboard should open).
- **In the hidden preview pane, the entry view transition freezes and swallows the first click** (`elementFromPoint` returns `<html>`). Take a screenshot first to force a frame; it is not an app bug.
- Spec: `correcciones.md` #45 (this) and **#46 (PRB is not syncing — found here, untouched)**.
