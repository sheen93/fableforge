# FableForge Engineering & Design Rules (V3)

## 1. Warm Gallery Paper & Ink Palette
- **Canvas Background:** `#F6F4EF` (Warm Alabaster Paper)
- **Card & Sheet Surface:** `#FFFFFF` (Pure Warm White)
- **Subtle Surface / Chips / Inputs:** `#ECE9E1` (Soft Linen Stone) & `#F1EFEA`
- **Matted Bezel Surface:** `#ECEAE4` (`4px` double-bezel gallery frames)
- **Hairline Borders:** `#E2DFD7` / `#DCD9D0` (`1px solid`)
- **Primary Ink & Primary Pill CTA:** `#191817` (Deep Warm Charcoal) with `#FAF9F6` off-white text
- **Secondary Metadata Ink:** `#6E6A63` (Muted Warm Taupe — >= 4.5:1 WCAG AA contrast)
- **Single Restrained Accent:** `#C84B31` (Cinema Terracotta — strictly `2px` progress hairlines, `4px–5px` active dots, chapter tick marks, and micro cues; NO yellow/amber `#F59E0B` buttons anywhere)
- **Trust & Provenance Check:** `#3B6E5C` (Muted Sage Green with `#E6EFEA` container tint)
- **Selective Cinema Stage Frame:** `#161514` (Matte Warm Espresso strictly framing active video players and film stills)

## 2. Editorial UX Architecture
1. **Home (`/`) — Film Festival & Living Storyboard Folio:**
   - Compact editorial header with `FableForge` serif wordmark and `Storyboards` / `Worlds` / `Blueprints` view tabs + search trigger.
   - `ACTIVE BOARDS & SEQUENCES` horizontal strip (`+ New Board` dashed card + `#1.1` dynamic episode cards).
   - `LIVING STORYBOARD` unified white folio card (`16:10` hero frame + attached 7-sprocket 35mm chapter strip with bottom micro-timeline/waveform track) + `Behind the Shot Blueprint` bar below.
   - `CURATED STORYBOARDS` matted double-bezel grid filterable by genre chip.
2. **Series Theater (`/series/[slug]`) & USCO Dossier (`/series/[slug]/certificate`):**
   - Selective `#161514` cinema stage wrapping `SequentialPlayer` and `AspectRatioFrame` with terracotta chapter tick-marks and non-blocking bottom-right `Up next` chip.
   - Pinned Director's Note card, 1–10 star rating, Save to Vault split control (Series + Episode), 3 tactile Craft Endorsement pills, 35mm horizontal episode selector, synchronized `Behind the Shot` (`ShowBibleTabs`) panel, and printable warm-paper USCO Human Authorship Dossier (`/series/[slug]/certificate`).
3. **Artist Channel Hub (`/creator/[handle]`) & Explore (`/explore`, `/anthology/[theme]`):**
   - A24-style cinema banner fading into `#F6F4EF`, overlapping circular portrait, sage verified check, `Signature Toolkit` strip, scalable multi-playlist navigator (`Playlists`, `All Episodes`, `Blueprints`, `About`) with search/category/sort controls, and 3-image collage playlist cards.
4. **Personal Vault (`/library` + `/vault`) & Creator Forge (`/forge` + `/maker` + `/curator` + `/login`):**
   - `/vault` redirects cleanly to `/library`; `/studio` redirects to `/forge`; `/admin` redirects to `/curator`. `Continue Watching` shelf uses a `2px` `#C84B31` progress hairline alongside two-tier `My Saved Worlds & Stacks` and asymmetric multi-ratio grids.
   - **Typography Lock (Zero Monospace):** Strictly `Newsreader` (serif headings) + `Plus Jakarta Sans` (all UI, metadata, tags, timestamps, and `tabular-nums` numbers); never use `font-mono` or `JetBrains_Mono`.
   - **Navigation Standard:** Primary tabs are `Fable` (`/`), `Explore` (`/explore`), `Forge` (`/forge`), `Vault` (`/library`), and `Maker` (`/maker`), plus a 1-tap `Curator` pill (`/curator`) on desktop and mobile when `isCurator === true`.
   - **5-Level Maker & Collector/Patron Governance:** Collector -> Maker Lv. 1 Apprentice (Beginner Forge) -> Maker Lv. 2–5 Badged Artisan/Director/Auteur/Master (Advanced Show Bible Forge, Monetization, Studio Bridge), governed via `/curator` with `0003` missing-column fallback.
5. **Navigation:**
   - Mobile floating warm-ivory 5-tab capsule (`Fable`, `Explore`, `Forge`, `Vault`, `Maker`) with `44px+` hit areas and `env(safe-area-inset-bottom)`.
   - Desktop sticky editorial header on `#F6F4EF` with `1px solid #E2DFD7` bottom hairline.

## 3. 4-State UI & Anti-Slop Contract
- **4-State UI:** Every route and async component must implement layout-stable warm `#ECE9E1` **Loading** skeletons (`loading.tsx`), helpful **Empty** states with clear CTAs, human-readable **Error** recovery states, and overflow-safe **Populated** states with zero unintended `...` truncation.
- **TypeScript Strictness:** Zero `any` types. Explicitly type all API payloads, database rows, and browser events.
- **No Silent Catch Blocks:** Never write empty `catch {}` blocks—always log context (`console.error` / `console.warn`) or surface a user-friendly error message.
- **No Dead Controls:** Every interactive button, link, tab, and form control must be wired to real behavior or navigation.
- **Mobile Touch Targets:** Interactive touch targets must meet or exceed `44x44px` (`min-h-[44px] min-w-[44px]`), and bottom docks must respect `env(safe-area-inset-bottom)`.

## 4. Zero-Cost Media & Security Rules
- **Zero-Cost Media Rule:** Never upload raw MP4/MOV video files to Supabase Storage. All video episodes reference external `video_provider` (`'youtube' | 'vimeo' | 'bunny_stream'`) and `video_external_id`.
- **Next.js 15 Async Discipline:** Always `await cookies()`, `await headers()`, `await params`, and `await searchParams`.
- **Server-Only Admin Credentials:** Never import `src/lib/supabase/admin.ts` or reference `SUPABASE_SERVICE_ROLE_KEY` in client components. Authenticated user mutations must run through `await createClient()` (`src/lib/supabase/server.ts`) so Postgres RLS is enforced.
- **Graceful `0002` Migration Fallback:** Data queries and mutation endpoints touching `0002` tables (`user_library_items`, `watch_progress`, `series_ratings`) must detect Postgres `42P01` and PostgREST `PGRST205` missing-table errors and degrade gracefully to empty arrays / `localStorage` fallbacks instead of crashing.

## Mandatory Auto-Updated Progress Report Protocol
- **Before starting any non-trivial task:** Read `PROGRESS_REPORT.md` to restore full project context.
- **After EVERY completed task/run (before giving your final reply):** Automatically update `PROGRESS_REPORT.md`:
  1. Update the `Last Updated` timestamp, git branch, and latest commit/working-tree status.
  2. Append a new structured entry to the top of **Section 5 (Chronological Build & Run Log)** listing the goal, every file created/modified/deleted, any DB/env/external config changes, and exact `tsc`/`lint`/`build` verification results.
  3. Update **Section 3 (Route & File Inventory)**, **Section 4 (Database Ledger)**, and **Section 6 (Current Status & Next Steps)** if anything changed.
  4. Run a secret-leak check to guarantee ZERO API keys, passwords, client secrets, or tokens were written to `PROGRESS_REPORT.md`.
  5. **Zero-Drift Odin App Atlas Rule:** Every future phase that adds or modifies routes, UI controls, rank gates, or studio capabilities MUST update `src/lib/odin/app-operations-registry.ts` (and `../armory/odin-platform-kb/` manuals + re-run `build-platform-kb.mts` when accessible) alongside `PROGRESS_REPORT.md` and `CODEBASE_GRAPH.md`, keeping the stress-suite Odin Route Coverage Gate green.
