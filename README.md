# Sri Guru Granth Sahib Ji Reader

[![Next.js](https://img.shields.io/badge/Next.js-16-black)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19-61dafb)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-v4-38bdf8)](https://tailwindcss.com/)
[![Tests](https://img.shields.io/badge/Playwright-39_tests-brightgreen)](https://playwright.dev/)
[![CI](https://github.com/mithun-srinivasan/srigurugranthsahib/actions/workflows/ci.yml/badge.svg)](https://github.com/mithun-srinivasan/srigurugranthsahib/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/License-MIT-amber)](./LICENSE)

A focused, verse-by-verse web reader for Sri Guru Granth Sahib Ji — all 1,430 Angs
plus the daily Nitnem Banis, genuine translations in four languages, real
teekas with correct attribution, word-by-word meanings, a daily Hukamnama from
SGPC, reading plans and streaks, and offline PWA support.

**Live:** https://srigurugranthsahib.vercel.app/

```bash
git clone https://github.com/mithun-srinivasan/srigurugranthsahib.git
cd srigurugranthsahib && npm install && npm run dev   # → http://localhost:3000
```

No account, no API keys, no database: scripture comes from BaniDB, the daily
Hukamnama from SGPC, and everything personal stays in your browser.

## Contents

- [How the whole product works](#how-the-whole-product-works)
- [Features](#features)
- [Technology](#technology)
- [Getting started](#getting-started)
- [Project structure](#project-structure)
- [Routes](#routes)
- [Testing](#testing)
- [SGPC calendar releases](#sgpc-calendar-releases-no-code-change-years)
- [Data sources and attribution](#data-sources-and-attribution)
- [Current limitations](#current-limitations)
- [Accessibility and performance notes](#accessibility-and-performance-notes)
- [Contributing](#contributing)
- [License](#license)

## How the whole product works

Three places do work: **the build** (pre-renders a hot set from BaniDB),
**Vercel at request time** (ISR pages, Hukamnama, Shabad of the Day, search),
and **your browser** (all personal data, the offline cache). There is no
database and no account — nothing about you ever leaves your device.

### System architecture

```mermaid
flowchart LR
    subgraph UP["Upstream sources"]
        BANIDB[("BaniDB API<br/>scripture · search · banis")]
        SGPCNET[("hs.sgpc.net<br/>daily Hukamnama + audio")]
    end

    subgraph BUILD["Build — npm run build"]
        HOTSET["Hot set pre-rendered<br/>50 Angs + 8 Nitnem banis"]
    end

    subgraph EDGE["Vercel — request time"]
        ISR["Ang + print pages<br/>on-demand ISR, weekly revalidate"]
        HUK["/hukamnama<br/>6 h cache"]
        SOD["/shabad-of-day<br/>cached to IST midnight"]
        SRCH["runSearch action<br/>1 try · 12 s · uncached"]
        DATA["/data/sgpc-‹year›.json<br/>calendar releases"]
    end

    subgraph BROWSER["Your browser"]
        UI["Reader UI"]
        LS[("localStorage<br/>bookmarks · notes · highlights<br/>progress · prefs · reminders")]
        SW[["Service worker<br/>shell + runtime caches"]]
    end

    BANIDB --> HOTSET & ISR & SRCH & SOD
    SGPCNET --> HUK
    BANIDB -. enrich / fallback .-> HUK
    HOTSET --> UI
    ISR & HUK & SOD & SRCH & DATA --> UI
    UI <--> LS
    UI <--> SW
```

### Verse rendering pipeline — one `VerseCard`

Every verse flows through the same layers, each toggleable in Reader
Settings:

```mermaid
flowchart LR
    G["Gurmukhi<br/>verse.unicode"] --> T["Transliteration<br/>en · hi · ur · ipa"]
    T --> TR["Translation<br/>en · pu · hi · es"]
    TR --> C["Commentary / Teeka<br/>SGPC English · Darpan · Faridkot"]
    C --> P["Pad-arth<br/>word-by-word meanings"]
    P --> F["Actions<br/>copy · share PNG · highlight · note · bookmark"]
```

### Daily Hukamnama — sourced from hs.sgpc.net, forever

SGPC publishes each day's Hukamnama at Amrit Vela on `hs.sgpc.net` as
embedded JSON (`#hukamnamaPdfData`: date, Ang, Gurmukhi, Punjabi, English)
plus audio. That page is the single source of truth. BaniDB only enriches
verses when it carries the same Ang, and covers the pre-dawn gap or an SGPC
outage. Audio URLs are parsed tolerantly with date-derived filenames
(`SGPCNET{DDMMYY}.mp3` / `katha{DDMMYY}.mp3`) as fallback, so the players
survive markup changes. The card never throws.

```mermaid
flowchart TD
    SGPC["Fetch hs.sgpc.net<br/>browser-like headers · 6 h cache"] --> CF{"Cloudflare<br/>challenge page?"}
    CF -- No --> PARSE{"Embedded JSON<br/>+ audio parsed?"}
    CF -- Yes --> TRY
    PARSE -- Yes --> ENRICH["BaniDB enrich<br/>same Ang → richer verses"]
    ENRICH --> SHOW["Show Hukamnama<br/>text + audio, SGPC date"]
    PARSE -- No --> TRY["BaniDB hukamnamas/Y/M/D<br/>today, then yesterday (IST)"]
    TRY -- Found --> SHOW
    TRY -- Nothing --> FALLBACK["Fallback card<br/>link to hs.sgpc.net"]
```

### Search — live first, never a fake "no results"

`searchGurbani` **throws** on any upstream failure, so "No results" only
ever means BaniDB genuinely found nothing.

```mermaid
flowchart TD
    Q["Query<br/>Gurmukhi · Roman → Gurmukhi · English"] --> ON{"navigator.onLine?"}
    ON -- No --> OFF["Search on-device index<br/>of Angs you've visited"]
    ON -- Yes --> LIVE["runSearch → BaniDB<br/>one attempt, 12 s abort"]
    LIVE -- "200 + matches" --> RES["Results → /ang/N#verse"]
    LIVE -- "200, no matches" --> NONE["No results<br/>(spelling hint)"]
    LIVE -- "error · timeout · 15 s client cap" --> OFF
    OFF --> RESO["Results labelled “offline”"]
```

### Your data — how a bookmark is saved

```mermaid
sequenceDiagram
    autonumber
    participant U as You
    participant P as Provider (Bookmarks…)
    participant S as lib/persist.ts
    participant L as localStorage
    Note over S,L: On mount: read key__v1, else the pre-v1 bare key
    U->>P: Save bookmark
    P->>S: setData(next)
    S->>S: start 500 ms debounce timer
    alt timer fires
        S->>L: write sgs-reader-bookmarks__v1
    else tab hidden / page closing first
        S->>L: flush (only slices with a pending timer)
    end
    Note over U,L: Back up all → one JSON file · Restore → write keys, reload<br/>Device sync → same JSON over encrypted WebRTC
```

Flushing only *pending* slices matters: rewriting idle ones on `pagehide`
would overwrite a backup restore in the instant before its reload.

### Nanakshahi calendar — no-code yearly releases

```mermaid
flowchart LR
    D["Viewed date"] --> Y["resolveNanakshahiYear<br/>Chet 1 ≈ 14 March"]
    Y --> B["Paint bundled Samvat 558<br/>instantly"]
    B --> C{"localStorage<br/>cache for year?"}
    C -- Yes --> CU["Use cache"]
    C -- No --> N
    CU --> N["Fetch /data/sgpc-‹year›.json"]
    N -- Valid --> UP["Upgrade + cache"]
    N -- Missing --> FB["Stay on 558 tables<br/>flagged as fallback"]
```

### Offline — installed PWA without network

```mermaid
flowchart TD
    R["Request from the app"] --> K{"What kind?"}
    K -- Page navigation --> NF["Network first"]
    NF -- Online --> RC["Serve + store in runtime cache"]
    NF -- Offline --> HAS{"Cached copy?"}
    HAS -- Yes --> SERVE["Serve cached page"]
    HAS -- No --> HOME["Cached home page<br/>(shell cache, never evicted)"]
    K -- "/_next/static JS · CSS" --> CF["Cache first<br/>content-hashed, immutable"]
    K -- "Images · fonts · /data/*.json" --> SWR["Stale-while-revalidate"]
    K -- "Cross-origin (BaniDB, SGPC)" --> PASS["Untouched — never cached"]
```

Two caches: `sggs-reader-vN-shell` holds the precached entry pages
(`/`, `/search`, `/bookmarks`, `/ang/1`, `/learn`, `/nitnem`, `/calendar`)
and is never trimmed; `sggs-reader-vN-runtime` holds everything visited,
keeps the newest 100 entries, and never stores a failed response.

### Reader journey map

```mermaid
flowchart TD
    subgraph HOME["Home /"]
        TODAY["Today<br/>Hukamnama · Shabad of the Day"]
        PRACTICE["Your practice<br/>Nitnem · journey · heatmap · Go to Ang"]
        EXPLORE["Explore the Granth<br/>verse · Gurpurabs · Learn · ਤਤਕਰਾ"]
    end
    TODAY --> ANG["Ang reader /ang/N<br/>swipe · continuous · focus · memorise"]
    PRACTICE --> ANG
    PRACTICE --> NITNEM["Nitnem /nitnem/‹bani›"]
    EXPLORE --> ANG
    EXPLORE --> CAL["Calendar /calendar"]
    EXPLORE --> LEARN["Learn /learn"]
    CAL --> ANG
    ANG --> PRINT["Print / PDF /ang/N/print"]
    SEARCH["Search /search  (s)"] --> ANG
    MARKS["Bookmarks /bookmarks  (b)<br/>backup · restore"] --> ANG
    MARKS --> SYNC["Device sync /sync"]
```

Keys in brackets are global shortcuts; press `?` anywhere for the full list.

## Features

### Ang reader (`/ang/[id]`, all 1,430 Angs)

- Unicode Gurmukhi, four transliteration scripts (English / Hindi / Urdu / IPA).
- Translations in **English, Punjabi, Hindi, and Spanish** — genuine BaniDB
  sources, switchable in settings, plus parallel English + Punjabi mode.
- **Text & Commentary** — a real, attributable teeka block (not a relabelled
  translation): SGPC English rendering, Guru Granth Darpan, or Faridkot Teeka,
  switchable by language and source.
- **Word meanings** — per-verse pad-arth block where BaniDB provides it.
- Santhya pause (visraam) markers in the Gurmukhi line (`,` short, `;` long).
- Copy verse (with attribution), share as PNG card, 4-colour highlights,
  private notes, bookmarks with folders/tags.
- Lareevar mode, continuous reading (next Ang appended inline), focus mode
  (top bar edge-peeks on mouse approach so Settings stays reachable),
  memorisation mode, tap-to-transliterate.
- Swipe navigation, scroll sentinels, auto-hiding top/bottom bars.
- Print / Save-as-PDF view at `/ang/[id]/print` with all four translations,
  plus a `.txt` download.

### Nitnem (`/nitnem`)

- The daily prayers in traditional order — Japji Sahib, Jaap Sahib,
  Anand Sahib, Rehras Sahib, Kirtan Sohila — each a statically generated
  reader with the same translations, commentary, and word meanings.
- Home-page card with recitation-time chips; bani-aware bookmarks that
  deep-link back to the Nitnem page.

### Reader preferences

Light / dark / sepia themes, auto theme, OLED black, custom accent, text size
80%–160%, all reading modes and toggles. Persisted in `localStorage` under
`sgs-reader-prefs` with validation so corrupt data can never break the app.

### Daily Hukamnama

SGPC's official scan image + page link, paired with BaniDB's text mirror of
the same Sri Darbar Sahib selection; pre-dawn fallback to the previous (still
current) Hukamnama; cached six hours.

### Reading journey

Progress bar (x/1430), streaks, reading history, N-day Sehaj Paath plans with
a daily Ang range, and a **daily goal tracker** (Angs/day with today's
progress bar). Stored in `localStorage` under `sgs-reader-progress`.

### Shabad of the Day, heatmap, calendar

- A Shabad of the Day — the same Ang for everyone, chosen from the **IST** date
  (it changes at Indian midnight, not 05:30 when the UTC server day flips),
  CDN-cached until IST midnight and kept all day in a date-keyed local cache.
- A GitHub-style 20-week reading-activity heatmap built from visit history.
- A full Nanakshahi calendar (`/calendar`) with Sangrand markers and labelled
  Gurpurab chips (event kind on tablet/desktop, a dot on phones) linking to each
  event's verified Bani Ang.

### Learn Gurmukhi (`/learn`)

Full akhar chart (39 akhars in seven traditional groups plus ten
lagan-matra vowel signs, every item with English transliteration) above a
multiple-choice quiz with score and streak tracking.

### Home page extras

- Upcoming Gurpurabs (Nanakshahi) — each card links to that event's **verified
  own Bani** and shows the destination Ang chip.
- The page reads in the order of the day: **Today** (Hukamnama, Shabad of
  the Day) → **Your practice** (Nitnem, reading journey, heatmap, Go to Ang —
  paired side by side on wide screens) → **Explore the Granth** (featured
  verse, Gurpurabs, Learn, and the **ਤਤਕਰਾ** — a printed-style index of every
  Raag and major section with its starting Ang).
- Resume / random Ang and Search Gurbani in the hero.

### Search, bookmarks, shortcuts, PWA

- `/search` (live BaniDB, Gurmukhi, Roman auto-converted to Gurmukhi, or
  English) with an **offline fallback** over Angs you have already read,
  plus recent-search shortcuts. "No results" only ever means no match:
  a BaniDB outage or 12 s timeout switches to the offline index instead; `/bookmarks` (tags, print, JSON export/import).
- **Hukamnama reminders** — opt-in bell on the Hukamnama card for a once-a-day
  notification (delivered when the app is opened; no account or server).
- **Device sync** — `/sync` transfers the full backup directly between your
  devices over encrypted WebRTC (manual codes, same WiFi works best).
- Keyboard shortcuts (press `?`): `h` Home, `s` Search, `b` Bookmarks,
  `n` Nitnem, `c` Calendar, `r` a random Ang (Vak), `f` fullscreen,
  `← / →` previous/next Ang or month.
- Installable PWA: web manifest, production-only service worker with
  a precached shell cache that is never evicted, a separate size-capped
  runtime cache (100 entries, failed responses never stored), offline home
  fallback, and an offline indicator banner.

### Your data stays in your browser

Bookmarks, notes, highlights, progress, preferences and reminder choices
live only in this browser's `localStorage` — no account, no server copy.

- Slices are written to versioned keys (`sgs-reader-bookmarks__v1`, …) by
  `lib/persist.ts` with a 500 ms debounce. Data saved before versioning
  (bare keys) is still read, so long-time readers keep everything.
- Pending writes are flushed when the tab hides or closes; idle slices are
  not rewritten, so a just-restored backup is never overwritten on reload.
- **Back up all** on `/bookmarks` downloads one JSON file; **Restore** writes
  it back and reloads. Reminder prefs (`sgs-reader-notif-prefs`) are restored
  under the bare key that `lib/notifications.ts` reads.

## Technology

- Next.js 16.3.5 (App Router, Turbopack) + React 19 + TypeScript (strict).
- Tailwind CSS v4, Lucide icons, Vercel Analytics + Speed Insights (production-only,
  privacy-friendly telemetry — no personal data, no cookies).
- BaniDB v2 API (scripture, translations, teekas, pad-arth, banis).
- SGPC website scrape (daily Hukamnama image only).
- ESLint (`eslint-config-next`, zero-error policy) + Playwright (Chromium).
- Security headers (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy).

## Getting started

Requirements: Node.js 20+, npm, and internet access (BaniDB at build time;
Hukamnama/search at runtime).

```bash
npm install
npm run dev        # http://localhost:3000
```

Production build (pre-renders a 68-page hot set; all other Angs and print pages render on-demand via ISR — under half a minute):

```bash
npm run build
npm run start
```

### Available scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Local development server |
| `npm run build` | Production build + full static generation |
| `npm run start` | Serve the production build locally |
| `npm run typecheck` | TypeScript `tsc --noEmit` |
| `npm run lint` | ESLint over the repo (must report 0 errors) |
| `npm run validate:sgpc` | Validate every `public/data/sgpc-<year>.json` (months, dates, Ang range) |
| `npm run test` | Playwright suite, headless Chromium |
| `npm run test:ui` | Playwright interactive UI mode |

## Project structure

```text
sggs-reader/
├── app/                            # Routes (Next.js App Router)
│   ├── layout.tsx                  # Root layout, fonts, metadata, providers
│   ├── page.tsx                    # Home page
│   ├── globals.css                 # Theme tokens, focus/print CSS
│   ├── manifest.ts                 # PWA web-app manifest
│   ├── actions.ts                  # Server action: getTodaysHukamnama
│   ├── icon.svg / favicon.ico / apple-icon.png
│   │                               # App icons
│   ├── ang/[id]/
│   │   ├── page.tsx                # Ang reader + hot-set generation (rest on-demand ISR)
│   │   ├── actions.ts              # Server action: getAngForReader (continuous mode)
│   │   ├── ClientAngReader.tsx     # Chains Angs for continuous mode
│   │   ├── AngStartSentinel.tsx    # Scroll-edge navigation (top)
│   │   ├── AngEndSentinel.tsx      # Scroll-edge navigation (bottom)
│   │   ├── AngUnavailable.tsx      # Error card when an Ang fails to load
│   │   ├── BottomNav.tsx           # Scroll-aware bottom navigation
│   │   ├── not-found.tsx           # Custom 404 for out-of-range Angs
│   │   └── print/
│   │       ├── page.tsx            # Print / PDF layout (on-demand ISR)
│   │       └── PrintAng.tsx        # Print controls + formatting
│   ├── nitnem/
│   │   ├── page.tsx                # Nitnem index (daily prayers + Ardas)
│   │   └── [token]/page.tsx        # Bani reader (statically generated ×5)
│   ├── bookmarks/page.tsx          # Saved verses: tags, print, import/export, backup
│   ├── calendar/page.tsx           # Nanakshahi month grid + Gurpurab links
│   ├── learn/page.tsx              # Gurmukhi chart + practice quiz
│   └── search/
│       ├── page.tsx                # Search UI (Gurmukhi / Roman / English + offline fallback)
│       └── actions.ts              # Search server action (live BaniDB)
│   ├── sync/page.tsx               # Device-to-device sync (manual WebRTC codes)
├── components/                     # UI building blocks
│   ├── NavigationBar.tsx           # Top bar (scroll-aware + hover edge-peek)
│   ├── ReaderControls.tsx          # Settings panel (display, modes, languages)
│   ├── ReaderPrefsProvider.tsx     # Preferences context (localStorage)
│   ├── BookmarksProvider.tsx       # Bookmarks + tags (localStorage)
│   ├── ProgressProvider.tsx        # Progress, streaks, history, plans, goals
│   ├── NotesProvider.tsx           # Verse notes (localStorage)
│   ├── HighlightsProvider.tsx      # 4-colour highlights (localStorage)
│   ├── VerseCard.tsx               # One verse: text layers + actions
│   ├── HukamnamaCard.tsx           # Daily Hukamnama (hs.sgpc.net + BaniDB enrich)
│   ├── HukamnamaNotifyButton.tsx   # Opt-in daily reminder toggle (Notification API)
│   ├── ShabadOfDayCard.tsx         # Random daily shabad (date-keyed cache)
│   ├── ReadingHeatmap.tsx          # 20-week activity grid from visit history
│   ├── ReadingJourney.tsx          # Progress / streak / plan / goal card
│   ├── GurpurabCalendar.tsx        # Upcoming Gurpurabs card + full-calendar link
│   ├── NitnemCard.tsx              # Home-page daily-prayers card
│   ├── OfflineIndicator.tsx        # Offline banner
│   ├── ServiceWorkerRegistrar.tsx  # Registers /sw.js in production
│   ├── SwipeContainer.tsx          # Touch-swipe navigation wrapper
│   ├── PageTransition.tsx          # Route-change transition
│   ├── ShortcutHelp.tsx            # `?` keyboard-shortcut modal
│   └── SikhSymbols.tsx             # Shared SVG symbols (Ik Onkar, Khanda)
├── lib/                            # Data + domain logic (no JSX)
│   ├── data.ts                     # BaniDB fetching, mapping, Hukamnama, banis
│   ├── types.ts                    # Shared types (VerseLine, Bani, prefs, …)
│   ├── sgpc.ts                     # Year-aware SGPC loader (bundled → JSON + cache)
│   ├── nanakshahi.ts               # Nanakshahi months, conversion, Sangrand
│   ├── gurpurabs.ts                # SGPC Samvat 558 Gurpurab → Ang table
│   ├── nitnem.ts                   # Nitnem metadata table (client-safe)
│   ├── backup.ts                   # Full local-data backup/restore (6 slices)
│   ├── sync.ts                     # Serverless WebRTC sync (manual signalling)
│   ├── offline-search.ts           # Visited-Ang index + offline search fallback
│   ├── notifications.ts            # Reminder prefs + check-on-visit delivery
│   ├── gurmukhi.ts                 # Akhar + lagan-matra data for Learn page
│   ├── shortcuts.ts                # Canonical shortcut list (see `?` modal)
│   ├── downloadAng.ts              # .txt download + share-card canvas
│   ├── shareCard.ts                # Verse share-card PNG canvas rendering
│   ├── homeConstants.ts            # Sacred verses + Raag sections data
│   └── useSwipeNavigation.ts       # Swipe-nav hook
├── public/                         # Static assets + PWA
│   ├── sw.js                       # Service worker (offline cache, /data JSON, reminder taps)
│   ├── data/sgpc-558.json          # SGPC Samvat 558 months + Gurpurabs
│   ├── golden-temple-night.png     # Home hero image
│   └── icon-192.png / icon-512.png # PWA icons
├── scripts/
│   └── validate-sgpc.mjs           # Validator for public/data/sgpc-*.json
├── tests/                          # Playwright suite (Chromium)
│   ├── ang-navigation.spec.ts
│   ├── ang-range.spec.ts
│   ├── ang-advance.spec.ts
│   ├── commentary.spec.ts
│   ├── learn-gurpurab.spec.ts
│   ├── new-features.spec.ts
│   ├── more-features.spec.ts
│   ├── sgpc-calendar.spec.ts
│   └── storage-migration.spec.ts
├── .github/workflows/ci.yml        # CI: typecheck → lint → validate:sgpc → Playwright
├── eslint.config.mjs               # ESLint (eslint-config-next, zero-error policy)
├── next.config.ts                  # Next.js config
├── tsconfig.json                   # TypeScript config (strict)
├── postcss.config.mjs              # PostCSS / Tailwind v4
├── playwright.config.ts            # Playwright config (Chromium, dev-server autostart)
└── AGENTS.md                       # Agent working rules (read before changing code)
```

Where to look:

| I want to … | Start here |
| --- | --- |
| Change how a verse renders | `components/VerseCard.tsx` + `lib/types.ts` |
| Change verse share-card PNG | `lib/shareCard.ts` |
| Change reader settings / themes | `components/ReaderControls.tsx` + `components/ReaderPrefsProvider.tsx` |
| Change bookmarks, notes, highlights, progress, reminders | `components/*Provider.tsx` + `lib/backup.ts` |
| Change the Hukamnama | `app/actions.ts` + `lib/data.ts` + `components/HukamnamaCard.tsx` |
| Change Hukamnama reminders | `components/HukamnamaNotifyButton.tsx` + `lib/notifications.ts` |
| Change offline search | `app/search/page.tsx` + `lib/offline-search.ts` (live search needs explicit `searchtype` 2/3 — BaniDB's default matches first-letters only) |
| Change device sync | `app/sync/page.tsx` + `lib/sync.ts` |
| Change the calendar / Gurpurabs | `app/calendar/page.tsx` + `lib/sgpc.ts`, `lib/nanakshahi.ts`, `lib/gurpurabs.ts` |
| Change home page data | `lib/homeConstants.ts` (sacred verses, Raag sections) |
| Add a keyboard shortcut | `lib/shortcuts.ts` + `components/ShortcutHelp.tsx` |
| Change offline behaviour | `public/sw.js` + `components/ServiceWorkerRegistrar.tsx` |
| Add a new year of SGPC dates | `public/data/sgpc-*.json` + `scripts/validate-sgpc.mjs` |

## Routes

| Route | Description |
| --- | --- |
| `/` | Home: Hukamnama, Nitnem, journey, Gurpurabs, Raags |
| `/ang/1` … `/ang/1430` | Verse-by-verse Ang reader pages |
| `/ang/[id]/print` | Print / Save-as-PDF layout |
| `/nitnem` | Daily Nitnem index |
| `/nitnem/japji` · `/jaap` · `/anand` · `/rehras` · `/sohila` | Bani readers |
| `/learn` | Gurmukhi chart + quiz |
| `/search` | Gurbani search (Gurmukhi / Roman / English, offline fallback) |
| `/bookmarks` | Saved verses (localStorage) |
| `/sync` | Device-to-device data transfer (serverless WebRTC) |
| `/calendar` | Nanakshahi calendar with Gurpurabs |

Invalid Ang numbers or bani tokens show a custom not-found page.

## Testing

```bash
npm run test        # headless Playwright run (Chromium)
npm run test:ui     # interactive UI mode
```

39 tests cover Ang navigation, exact Ang-route validation, canonical verse mapping,
storage safety (pre-`__v1` keys still load, backup restore incl. reminder prefs,
pending writes flushed on reload),
theme persistence, genuine commentary sources
and switching, the Learn chart, Gurpurab Ang chips, Hindi/Spanish switching,
pad-arth display, Nitnem pages, the daily goal tracker, visraam markers,
Shabad of the Day, the heatmap, phonetic-search preview, verse share-card
download, the calendar (month grid, ←/→ keyboard nav), the SGPC year JSON,
top-bar hover reveal, and Hukamnama resolution with translation layers. CI (`.github/workflows/ci.yml`) runs typecheck,
lint, `validate:sgpc`, and the full suite on every push/PR.

## SGPC calendar releases (no-code-change years)

The calendar is year-aware. `lib/sgpc.ts` serves the bundled Samvat 558
tables instantly, then adopts `/data/sgpc-<year>.json` (cached in
localStorage) when present. To publish a new Nanakshahi year:

1. Copy `public/data/sgpc-558.json` to `public/data/sgpc-559.json`.
2. Update its month starts, day counts, and Gurpurab month/day entries from
   the new SGPC jantri (lunar events move every year — never copy them blindly).
3. Run `npm run validate:sgpc`, then redeploy. The home card, calendar page,
   and offline cache pick the file up automatically.

Set `NEXT_PUBLIC_SGPC_CALENDAR_BASE_URL` to host the JSON remotely instead
of bundling it.

> **Next release due:** Samvat 559 starts on Chet 1 (≈ 14 March 2027). Until
> `sgpc-559.json` ships, the calendar falls back to 558 tables and flags it —
> lunar Gurpurabs will be on the wrong days.

## Data sources and attribution

Scripture text, translations, teekas, and pad-arth come from the
[BaniDB API](https://github.com/KhalisFoundation/BaniDB-API) (Khalis
Foundation), whose published translation sources are:

| BaniDB key | Source | Used as |
| --- | --- | --- |
| `en.bdb` / `en.ssk` | Dr. Sant Singh Khalsa (SikhNet) | Default English translation |
| `en.ms` | Bhai Manmohan Singh (SGPC) | English commentary rendering |
| `pu.ss` / `pu.bdb` | Prof. Sahib Singh, *Guru Granth Darpan* (SGPC) | Punjabi translation + Darpan commentary |
| `pu.ft` | *Faridkot Teeka*, Sant Giani Badan Singh Ji | Faridkot commentary |
| `pu.pss` | Pad-arth (word meanings) | Word-meanings block |
| `hi.ss` / `hi.sts` | Hindi renderings | Hindi translation |
| `es.sn` | Spanish rendering | Spanish translation |

The Daily Hukamnama text and audio come from the SGPC live page
[hs.sgpc.net](https://hs.sgpc.net/) (parsed server-side with browser-like
headers, 6-hour cache); its text is BaniDB's
mirror of the same Sri Darbar Sahib selection. Review both providers' current
terms before deploying publicly.

## Current limitations

- Bookmarks, preferences, progress, notes, highlights, and reminder choices
  are browser-local with no account or cloud — use “Back up all” on the
  bookmarks page to export all six slices to one JSON file, restore it after
  clearing browser data, or move it directly between devices at `/sync`.
- Search depends on BaniDB. When it is down, slow (>12 s) or you are
  offline, results come from Angs you have already read, labelled offline.
- Reminders fire when the app is opened (no push server by design) — install
  the PWA and allow notifications for the best results.
- Hot-set Ang/bani data is fetched at build time and refreshed weekly —
  a rebuild picks up any upstream corrections immediately.
- Lunar-origin Gurpurabs move every Gregorian year, so each new Nanakshahi
  year needs its own `public/data/sgpc-<year>.json` (see above).

## Accessibility and performance notes

### Colour contrast

All text tokens meet WCAG 2.1 AA (≥4.5:1) against their theme backgrounds.
The `--accent` buttons use white text so the dark-theme accent reaches ≥4.5:1
against white. No hard-coded `text-green-400`/`text-red-400` banners remain —
all status banners use theme tokens (`--accent`, `--text-muted`, etc.).

| Theme | Background | `--text-faint` | Ratio | `--text-muted` | Ratio |
|-------|-----------|----------------|-------|----------------|-------|
| Light | `#FAFAFA` | `#373737` | ≈5.4:1 | `#404040` | ≈6.4:1 |
| Dark  | `#090A0F` | `#94A3B8` | ≈8.6:1 | `#E2E8F0` | ≈13.1:1 |
| Sepia | `#F4ECD8` | `#404040` | ≈5.4:1 | `#525252` | ≈4.8:1 |

**Accent buttons** (white text on `--accent` bg):

| Theme | `--accent` | Text | Ratio |
|-------|-----------|------|-------|
| Light | `#92400E` | `#FFFFFF` | ≈5.8:1 |
| Dark  | `#78350F` | `#FFFFFF` | ≈6.6:1 |
| Sepia | `#78350F` | `#FFFFFF` | ≈6.6:1 |

Keep it that way: new text uses these tokens, never hard-coded greys or
Tailwind palette colours, so every theme stays at AA.

### Re-renders: one verse at a time

Bookmarks, Highlights, and Notes were converted from React Context providers
that caused full-tree re-renders on every change, to `useSyncExternalStore`
stores with per-verse selectors (`lib/bookmarksStore.ts`,
`lib/highlightsStore.ts`, `lib/notesStore.ts`). `VerseCard.tsx` now subscribes
to each store with a per-verse selector (`() => store.get(line.verseId)`), so
toggling a bookmark/highlight/note on one verse re-renders only that
`VerseCard`, not the entire Ang page. This eliminates the per-keystroke
context fan-out that previously caused every VerseCard to re-render when any
single verse's bookmark/note/highlight changed.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](./CONTRIBUTING.md)
for setup, scripts, branching, and the pull-request checklist, and follow the
[Code of Conduct](./CODE_OF_CONDUCT.md). Report security issues privately per
[SECURITY.md](./SECURITY.md) — do not open a public issue.

## License

MIT — see [LICENSE](./LICENSE). The license covers this application's code;
scripture, translations, and third-party data remain under their providers'
terms (see attribution above).
