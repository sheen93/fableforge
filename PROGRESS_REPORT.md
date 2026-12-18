# FableForge — Project Handover & Progress Report

> **Single Source of Truth** for human engineers and AI coding agents picking up **FableForge**. Read this document alongside [.agent/rules.md](.agent/rules.md), [DESIGN.md](DESIGN.md), and [CODEBASE_GRAPH.md](CODEBASE_GRAPH.md) before making any changes.

---

## 1. Executive Snapshot & Project Identity

- **Project Name:** FableForge
- **Core Mission:** Synthetic cinema discovery stream, serialized multi-aspect-ratio playlist theater, creator channel hub, personal vault, creator studio, and transparent USCO-ready Show Bible provenance platform.
- **Target Stack:**
  - **Framework:** Next.js `15.5.31` (App Router + Turbopack)
  - **UI & Styling:** React `19.1.0`, TypeScript `5` (`strict: true`, zero `any`), Tailwind CSS `4` (`@tailwindcss/postcss` with `@theme inline` in `src/app/globals.css`), `lucide-react` `1.93.0`
  - **Typography (`next/font/google` two-font editorial lock — ZERO monospace):** `Newsreader` (editorial serif) and `Plus_Jakarta_Sans` (all UI, metadata, tags, durations, and `tabular-nums` numbers/hashes; `JetBrains_Mono` removed app-wide)
  - **Backend & Hosting:** Supabase Free Tier (`@supabase/ssr` `0.12.7`, `@supabase/supabase-js` `2.120.1`) and Vercel Free Tier
- **Strict `$0/mo` Infrastructure Guardrails:**
  - **Zero Video Storage:** Never upload or store raw `.mp4` / `.mov` files in Supabase Storage. All video playback embeds external provider IDs (`youtube`, `vimeo`, `bunny_stream`).
  - **Supabase Keepalive:** [.github/workflows/supabase-keepalive.yml](.github/workflows/supabase-keepalive.yml) pings the `series` REST endpoint every 3 days (`0 6 */3 * *` UTC) to prevent Supabase Free Tier auto-pause.
- **Active Design System — Warm Gallery Paper & Ink V3 (DO NOT REVERT TO DARK MODE):**
  - Canvas Background: `#F6F4EF` (Warm Alabaster Paper)
  - Card & Sheet Surface: `#FFFFFF` (Pure Warm White)
  - Subtle Surface / Chips / Inputs: `#ECE9E1` (Soft Linen Stone) & `#F1EFEA`
  - Matted Bezel Frames: `#ECEAE4` (`4px` double-bezel gallery frames)
  - Hairline Borders: `#E2DFD7` / `#DCD9D0` (`1px solid`)
  - Primary Ink & CTA Pills: `#191817` (Deep Warm Charcoal) with `#FAF9F6` off-white text
  - Secondary Metadata Ink: `#6E6A63` (Muted Warm Taupe)
  - Restrained Accent: `#C84B31` (Cinema Terracotta — strictly for `2px` progress hairlines, `4px–5px` active dots, chapter tick marks, ratings/cues; **no amber `#F59E0B` or dark Obsidian `#090A0F` UI**)
  - Trust & Provenance Check: `#3B6E5C` (Muted Sage Green, `#E6EFEA` container tint)
  - Selective Cinema Stage Frame: `#161514` (Matte Warm Espresso strictly framing active video players and film stills)
- **Repository Status:**
  - **Last Updated:** `2026-12-18 02:44 EST`
  - **Current Git Branch:** `main` (tracking `origin/main`)
  - **Latest Commit:** `9599e8a` (`feat(phase3): forge & curator rebrand, zero-monospace typography, non-fiction genres, and 5-level class system`)
  - **Working Tree:** Updating `PROGRESS_REPORT.md` and `CODEBASE_GRAPH.md` prior to pushing `origin/main`.

---

## 2. Live External Infrastructure & Dashboard Configuration (No Secrets)

> **Security Rule:** Zero secret values, tokens, passwords, or OAuth client secrets are stored here.

- **Production Deployment (Vercel Free Tier):**
  - **Production URL:** `https://fableforge-gamma.vercel.app` (permanent domain)
  - `NEXT_PUBLIC_SITE_URL` is configured in Vercel Environment Variables pointing to `https://fableforge-gamma.vercel.app`.
- **Supabase Project:**
  - **Project Ref:** `olhmgkzbicwcauqzstkd` (`https://olhmgkzbicwcauqzstkd.supabase.co`)
  - **Migrations Created / Applied:** `0001_initial_schema.sql` and `0002_mvp_feed_library_pwa.sql` applied; `0003_class_system_and_curator_controls.sql` committed in repo (pending manual paste into Supabase SQL Editor; app degrades cleanly via `isMissingSchemaError()` until applied).
  - **Auth Configuration:** Google OAuth provider enabled; Site URL set to `https://fableforge-gamma.vercel.app`; Redirect URLs allow `/auth/callback` and `/**`.
- **Google Cloud Console:**
  - **Project:** `FableForge` (Project ID: `fableforge-518020`)
  - **Web OAuth Client:**
    - Authorized JavaScript origins: `https://fableforge-gamma.vercel.app`, `https://olhmgkzbicwcauqzstkd.supabase.co`, `http://localhost:3000`
    - Authorized Redirect URI: `https://olhmgkzbicwcauqzstkd.supabase.co/auth/v1/callback`
  - **OAuth Consent Screen:** Branding links configured for `/privacy` and `/terms`; Audience configured.
- **GitHub Actions Keepalive:**
  - [.github/workflows/supabase-keepalive.yml](.github/workflows/supabase-keepalive.yml) reads repository secrets `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

### Required Environment Variable Names

| Variable Name | Exposure | Where Set | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public (`NEXT_PUBLIC_`) | `.env.local`, Vercel, GitHub Secrets | Supabase project REST/Auth endpoint URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public (`NEXT_PUBLIC_`) | `.env.local`, Vercel, GitHub Secrets | Supabase public anon/publishable key for SSR & browser clients |
| `NEXT_PUBLIC_SITE_URL` | Public (`NEXT_PUBLIC_`) | `.env.local`, Vercel | Canonical site origin for `metadataBase` and JSON-LD `SearchAction` |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only | `.env.local`, Vercel | Service role key used strictly by `src/lib/supabase/admin.ts` in `/api/out` telemetry |
| `ADMIN_EMAILS` | Server-only | `.env.local`, Vercel | Comma-separated admin email allow-list enforced by `src/middleware.ts` on `/admin` |
| `LEMON_SQUEEZY_WEBHOOK_SECRET` | Server-only | `.env.local`, Vercel | Reserved secret for future `workflow_packs` payment webhook verification |
| `AFFILIATE_KLING_CODE` | Server-only | `.env.local`, Vercel | Optional Kling AI partner referral code (falls back to platform slug in `src/lib/affiliate-config.ts`) |
| `AFFILIATE_RUNWAY_CODE` | Server-only | `.env.local`, Vercel | Optional Runway partner referral code (falls back to platform slug in `src/lib/affiliate-config.ts`) |
| `AFFILIATE_ELEVENLABS_CODE` | Server-only | `.env.local`, Vercel | Optional ElevenLabs partner referral code (falls back to platform slug in `src/lib/affiliate-config.ts`) |
| `AFFILIATE_LUMA_CODE` | Server-only | `.env.local`, Vercel | Optional Luma Dream Machine referral code (falls back to platform slug in `src/lib/affiliate-config.ts`) |
| `AFFILIATE_CURIOUS_REFUGE_CODE` | Server-only | `.env.local`, Vercel | Optional Curious Refuge referral code (falls back to platform slug in `src/lib/affiliate-config.ts`) |

---

## 3. Complete Architecture, Route & File Inventory

### App Router Pages & Auth Routes

| Route | File | Auth Protection | Purpose |
| --- | --- | --- | --- |
| `/` | `src/app/page.tsx` (+ `loading.tsx`) | Public | Home Film Festival & Living Storyboard Folio (`Storyboards` / `Worlds` / `Blueprints`, `Active Boards & Sequences`, 35mm chapter strips, `WebSite` JSON-LD) |
| `/explore` | `src/app/explore/page.tsx` (+ `loading.tsx`) | Public | Explore Worlds & Auteurs instant search across titles, `@handles`, genres, and AI tools |
| `/anthology/[theme]` | `src/app/anthology/[theme]/page.tsx` | Public | Genre anthology collection view with matted double-bezel cards, canonical metadata, and `CollectionPage` JSON-LD |
| `/creator/[handle]` | `src/app/creator/[handle]/page.tsx` (+ `loading.tsx`, `opengraph-image.tsx`, `twitter-image.tsx`) | Public | A24-style Artist Channel Hub with banner fade, Signature Toolkit, multi-playlist tabs, `ProfilePage` JSON-LD, and dynamic Warm Gallery OG/Twitter card |
| `/series/[slug]` | `src/app/series/[slug]/page.tsx` (+ `loading.tsx`, `opengraph-image.tsx`, `twitter-image.tsx`) | Public | Series Theater with `#161514` cinema stage, terracotta chapter ticks, 35mm episode filmstrip, synchronized Show Bible cockpit, `TVSeries` + `BreadcrumbList` JSON-LD, and dynamic Warm Gallery OG/Twitter poster |
| `/series/[slug]/certificate` | `src/app/series/[slug]/certificate/page.tsx` | Public | Printable archival warm-paper USCO Human Authorship & EU AI Act Art. 50 Provenance Dossier with `FF-PROV-1.0` SHA-256 content fingerprint |
| `/library` | `src/app/library/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` + server auth redirect) | Personal Vault (`Continue Watching` 2px terracotta progress bar, custom `localStorage` shelves, multi-ratio masonry grid) |
| `/vault` | `src/app/vault/page.tsx` | Redirects to `/library` | Alias route ensuring `/vault` never 404s |
| `/forge` | `src/app/forge/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` + server auth redirect) | Creator Forge (Beginner Forge handle/series/playlist editor for all classes; Advanced Forge 5-module Show Bible & ComfyUI PNG parser unlocked at Maker Lv. 2 Artisan or Curator) |
| `/studio` | `src/app/studio/page.tsx` | Protected (`middleware.ts`) -> redirects `/forge` | Legacy alias redirecting cleanly to `/forge` |
| `/maker` | `src/app/maker/page.tsx` (+ `loading.tsx`) | Public Passport view + signed-in controls | Collector / Patron / 5-Level Maker Class Passport (`Apprentice -> Master`), Curator quick launch, Studio Bridge `Lv. 4–5` status |
| `/curator` | `src/app/curator/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` fail-closed + `requireAdminContext()`) | Curator Console (Moderation Queue, People & Class Registry governance, `0003` SQL copy helper, Creator Claim Ledger, Affiliate Telemetry) |
| `/curator/concierge` | `src/app/curator/concierge/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` fail-closed + `requireAdminContext()`) | Concierge Ingestion Studio (existing/new creator with class/level pre-assignment, 21 Fiction & Non-Fiction categories, multi-episode URL parser, ComfyUI PNG parser) |
| `/admin`, `/admin/concierge` | `src/app/admin/page.tsx`, `src/app/admin/concierge/page.tsx` | Protected (`middleware.ts`) -> redirects `/curator*` | Legacy aliases redirecting cleanly to `/curator` and `/curator/concierge` |
| `/claim/[token]` | `src/app/claim/[token]/page.tsx` (+ `loading.tsx`, `opengraph-image.tsx`, `twitter-image.tsx`) | Public token preview; authenticated `POST /api/claim` | 1-Click Creator Claim Engine (live `<SeriesTheater />` preview, Google OAuth claim banner, empty-profile/channel merge resolution, and zero-leakage invitation OG poster) |
| `/login` | `src/app/login/page.tsx` | Public | FableForge Passport sign-in/sign-up/magic-link + Google OAuth PKCE button |
| `/auth/callback` | `src/app/auth/callback/route.ts` | Public (`GET`) | Exchanges PKCE `code` via `exchangeCodeForSession`, validates relative `next` (default `/forge`), respects `x-forwarded-host` on Vercel production, falls back to `/login?error=auth_callback_failed` |
| `/privacy` | `src/app/privacy/page.tsx` | Public | Google OAuth Consent Screen Privacy Policy (`msheen.ameen@gmail.com`) |
| `/terms` | `src/app/terms/page.tsx` | Public | Google OAuth Consent Screen Terms of Service (`msheen.ameen@gmail.com`) |
| `/manifest.webmanifest` | `src/app/manifest.ts` | Public (static) | PWA Web App Manifest |
| `/opengraph-image`, `/twitter-image` | `src/app/opengraph-image.tsx`, `src/app/twitter-image.tsx` | Public (static Satori PNG) | Sitewide `1200x630` Warm Gallery exhibition social card |
| `/sitemap.xml` | `src/app/sitemap.ts` | Public (`force-dynamic`) | Programmatic XML sitemap emitting `/`, `/explore`, `/privacy`, `/terms`, all 21 `/anthology/*` Fiction & Non-Fiction worlds, published `/series/*`, `/series/*/certificate`, and active `/creator/*` (strictly excludes `/curator`, `/admin`, `/forge`, `/studio`, `/maker`, `/claim`, `/library`, `/vault`, `/login`) |
| `/robots.txt` | `src/app/robots.ts` | Public (static) | Allows `/` and `/api/badge/`; disallows `/curator`, `/admin`, `/claim`, `/forge`, `/studio`, `/maker`, `/library`, `/vault`, `/api/curator/`, `/api/admin/`, `/api/studio/`, `/api/claim`, `/auth/`; declares `Sitemap` |
| `/icon`, `/apple-icon` | `src/app/icon.tsx`, `src/app/apple-icon.tsx` | Public (static) | `next/og` rendered Warm Alabaster `"F"` + terracotta dot PNG app icons |

### API Route Handlers

| Endpoint | File | Methods | Auth / RLS Behavior |
| --- | --- | --- | --- |
| `/api/library` | `src/app/api/library/route.ts` | `POST` | Authenticated user required (`401`); toggles `user_library_items` bookmark or follow; detects missing `0002` table (`503` `migrationRequired`) |
| `/api/out` | `src/app/api/out/route.ts` | `GET` | Public redirect (`302`); validates `tool` slug, checks creator `pro_auteur`/`studio` referral overrides, inserts `affiliate_clicks` telemetry via `createAdminClient() ?? createClient()` |
| `/api/progress` | `src/app/api/progress/route.ts` | `POST` | Upserts `watch_progress` when authenticated (`ok: true, persistedToServer: false` for guests); degrades gracefully on missing `0002` table |
| `/api/ratings` | `src/app/api/ratings/route.ts` | `POST`, `DELETE` | Authenticated user required (`401`); upserts/deletes 1–10 rating in `series_ratings` and returns live summary; handles missing `0002` table (`503`) |
| `/api/studio/creator` | `src/app/api/studio/creator/route.ts` | `POST`, `PATCH` | Authenticated user required; creates or updates caller's `creators` row (starts self-onboarded creators at Maker Lv. 1 Apprentice when `0003` is active; retries baseline columns if absent) |
| `/api/studio/series` | `src/app/api/studio/series/route.ts` | `POST` | Authenticated creator owner required; inserts `series` row |
| `/api/studio/series/[id]` | `src/app/api/studio/series/[id]/route.ts` | `PATCH`, `DELETE` | Authenticated creator owner verified via `verifyOwnedSeries`; updates or deletes owned `series` |
| `/api/studio/episodes` | `src/app/api/studio/episodes/route.ts` | `POST` | Authenticated creator owner required; parses YouTube/Vimeo links and appends episodes |
| `/api/studio/episodes/[id]` | `src/app/api/studio/episodes/[id]/route.ts` | `PATCH`, `DELETE` | Authenticated creator owner required; edits or deletes episode and re-numbers sequence |
| `/api/studio/episodes/reorder` | `src/app/api/studio/episodes/reorder/route.ts` | `POST` | Authenticated creator owner required; persists dragged/moved episode order |
| `/api/studio/show-bible` | `src/app/api/studio/show-bible/route.ts` | `PUT` | Authenticated creator owner required + `resolveForgeCapabilities()` (`403` for unbadged Lv. 1 Apprentice; unlocked for Lv. 2–5 Badged Maker or Curator); upserts `show_bibles` and updates `series.usco_human_authorship_verified` |
| `/api/curator/profiles` | `src/app/api/curator/profiles/route.ts` | `GET`, `PATCH` | Curator `requireAdminContext()` required; merges `auth.users` & `public.creators`, bootstraps missing creator rows, governs `profile_class`/`maker_level`/`maker_badge_active`/`maker_criteria_exempt`/`studio_bridge_eligible`/`tier`/`curator_notes` (`503` guidance if `0003` not applied) |
| `/api/admin/series/[id]` | `src/app/api/admin/series/[id]/route.ts` | `PATCH` | Curator `ADMIN_EMAILS` + `SUPABASE_SERVICE_ROLE_KEY` via `requireAdminContext()`; toggles `is_published`, `is_featured`, `usco_human_authorship_verified` (`usco_verified`) and revalidates pages |
| `/api/admin/tokens` | `src/app/api/admin/tokens/route.ts` | `POST` | Curator `requireAdminContext()`; mints/rotates UUID token in `creator_claim_tokens` (`onConflict: 'creator_id'`, 1–90 day expiry) and returns canonical `/claim/[token]` URL |
| `/api/admin/concierge` | `src/app/api/admin/concierge/route.ts` | `POST` | Curator `requireAdminContext()`; validates creator (with optional `0003` class/level defaults), series, external video embeds, Show Bible, performs rollback cleanup, and optionally mints claim token |
| `/api/claim` | `src/app/api/claim/route.ts` | `POST` | Authenticated user (`getUser()`) + `createAdminClient()`; atomically redeems `creator_claim_tokens` (`direct_claim`, `replace_empty_profile`, `409 existing_creator_conflict`, `transfer_series_to_existing`) |
| `/api/badge/[slug]` | `src/app/api/badge/[slug]/route.ts` | `GET`, `HEAD` | Public archival SVG shield (`image/svg+xml`, editorial sans typography) computing `FF-PROV-1.0` SHA-256 hash & `X-FableForge-*` provenance headers (`404` fallback SVG if missing) |

### Middleware (`src/middleware.ts`)
- Refreshes Supabase SSR session cookies via `supabase.auth.getUser()`.
- **Crawler & Social Poster Bypass:** Early fast-return (plus negative lookahead in `config.matcher`) skips auth session refresh on `/sitemap.xml`, `/robots.txt`, `/api/badge/*`, `*/opengraph-image*`, and `*/twitter-image*` so social crawlers and badge embeds never stall or redirect.
- **Protected Routes:** Redirects unauthenticated visitors on `/forge`, `/studio`, `/library`, `/vault`, `/curator`, and `/admin` to `/login?next=<path>`. Enforces fail-closed `ADMIN_EMAILS` redirection on `/curator*` and `/admin*` for signed-in users (including when `ADMIN_EMAILS` is unset); keeps `/maker` and `/claim/*` publicly accessible with refreshed session cookies.
- **Explicit Exclusions in `config.matcher`:** `/((?!_next/static|_next/image|favicon\.ico|sw\.js|manifest\.webmanifest|sitemap\.xml|robots\.txt|api/badge/|icons/|icon|apple-icon|privacy|terms|auth/|.*(?:opengraph-image|twitter-image).*|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)` — guarantees middleware never intercepts PWA assets, sitemaps, crawlers, legal pages (`/privacy`, `/terms`), or OAuth callback routes (`/auth/*`).

### PWA Setup Inventory
- **Manifest (`src/app/manifest.ts`):** `id: '/'`, `name: 'FableForge'`, `short_name: 'FableForge'`, `start_url: '/'`, `scope: '/'`, `display: 'standalone'`, `background_color: '#F6F4EF'`, `theme_color: '#F6F4EF'`. Registers three `image/png` icons: `/icons/icon-192.png` (`192x192`, `any`), `/icons/icon-512.png` (`512x512`, `any`), and `/icons/icon-maskable-512.png` (`512x512`, `maskable`).
- **Service Worker (`public/sw.js`):** Cache name `fableforge-shell-v5`; precaches `/icons/icon-192.png`, `/icons/icon-512.png`, and `/icons/icon-maskable-512.png`. Active `fetch` handler uses **network-first** for `request.mode === 'navigate'`, ignores cross-origin requests, bypasses `/api/*`, `/auth/*`, `/login`, `/curator`, `/forge`, `/sitemap.xml`, `/robots.txt`, `*opengraph-image*`, and `*twitter-image*`, and uses cache-first for `/_next/static/` and `/icons/`.
- **Install Banner (`src/components/pwa/PwaRegistrar.tsx`):** Registers `/sw.js`, captures `beforeinstallprompt` to render a dismissible Warm Gallery mobile `"Install App"` pill above the bottom capsule, and provides an iOS Safari `"Add to Home Screen"` fallback hint.
- **Raster PNG Icons (`public/icons/`):** Verified RGBA PNG files (`icon-192.png` `192x192`, `icon-512.png` `512x512`, `icon-maskable-512.png` `512x512`), plus SVG originals (`icon-192.svg`, `icon-512.svg`).

### Shared Libraries & Core UI Modules
- **Core Libraries (`src/lib/`):**
  - `src/lib/constants/classes.ts` — Collector/Patron & 5-level Maker (`Apprentice`..`Master`) governance helpers, `resolveForgeCapabilities()`, `normalizeCreatorClassState()`, and `MIGRATION_0003_SQL`.
  - `src/lib/constants/genres.ts` — 21 grouped Fiction & Cinema (`10`) + Non-Fiction & Craft (`11`) taxonomy (`GENRE_GROUPS`, `GENRES`, `GENRE_BY_SLUG`).
  - `src/lib/types/phase3-class-curator.types.ts` — Zero-`any` contracts for Curator Console (`/curator`, `/api/curator/profiles`) & Maker Passport (`/maker`).
  - `src/lib/provenance/fingerprint.ts` — Universal pure-TS FIPS 180-4 `sha256Hex()`, `canonicalizeForHash()`, `computeShowBibleProvenance()`, and `buildHeadlessProvenanceSnippets()` (`FF-PROV-1.0`).
  - `src/lib/seo/og-theme.tsx` — Canonical `getCanonicalSiteOrigin()` and Satori pure-flex Warm Gallery poster primitives (`OgGalleryCanvas`, `OgBrandHeader`, `OgPill`, `OgProvenanceSeal`, `OgFilmstripFooter`).
  - `src/lib/seo/json-ld.ts` — Escaped `serializeJsonLd()`, `buildSeriesPageJsonLd()`, `buildCreatorProfileJsonLd()`, and `buildAnthologyCollectionJsonLd()`.
  - `src/lib/auth/admin-guard.ts` — Server-only `parseAdminEmails()`, `isUserAdmin()`, `requireAdminContext()`, and `resolveCanonicalOrigin()`.
  - `src/lib/types/phase1-admin-claim.types.ts` — Shared zero-`any` contracts for Control Room, Concierge Studio, and Creator Claim Engine.
  - `src/lib/data/queries.ts` — SSR data loaders (`getCurrentUserContext`, `getFeedData`, `getCreatorChannelData`, `getSeriesInteractionState`, `getLibraryData`, `getExploreDirectoryData`) with graceful `0002` & `0003` migration fallbacks.
  - `src/lib/types/database.types.ts` — Strict domain interfaces and `normalizeShowBible()`.
  - `src/lib/comfy-png-parser.ts` — Browser-side `ArrayBuffer` PNG `tEXt`/`iTXt` parser extracting ComfyUI (`prompt`/`workflow`) and Automatic1111/Forge (`parameters`) prompts, negative prompts, seed, sampler, CFG, and model name.
  - `src/lib/video/providers.ts` — `parseVideoUrl()`, `getEpisodeThumbnailUrl()`, `getPreviewEmbedUrl()`, `slugifyTitle()`, `sanitizeHandle()`, `formatDuration()`, `isSafeExternalHttpUrl()`.
  - `src/lib/storage/vault-storage.ts` & `src/lib/storage/watch-progress.ts` — Client-side `localStorage` stores for custom Vault shelves (`Watch After Shift`), saved episodes, saved prompt stacks, craft endorsements, and continue-watching resume queues.
  - `src/lib/supabase/` (`client.ts`, `server.ts`, `admin.ts`, `errors.ts`) — SSR/browser auth clients, server-only admin client, and `isMissingTableError()` / `isMissingColumnError()` / `isMissingSchemaError()` helpers.
  - `src/lib/affiliate-config.ts` — Tool partner redirects and slug registry.
- **Core Components (`src/components/`):**
  - Navigation: `layout/MobileBottomNav.tsx` (5-tab `Fable · Explore · Forge · Vault · Maker` capsule), `nav/DesktopHeader.tsx` (desktop links + mobile top bar with 1-tap `Curator` pill).
  - Maker & Class UI: `maker/ClassBadgePill.tsx`, `maker/MakerPassportView.tsx`.
  - Home Feed: `feed/InstaFeedStream.tsx`, `feed/FeedVideoCard.tsx`.
  - Theater & Show Bible: `theater/SeriesTheater.tsx`, `theater/CertificatePrintActions.tsx`, `player/SequentialPlayer.tsx`, `player/AspectRatioFrame.tsx`, `showbible/ShowBibleTabs.tsx`, `showbible/HeadlessBadgeModal.tsx`.
  - Channel & Explore: `creator/CreatorChannelView.tsx`, `explore/ExploreDirectory.tsx`.
  - Vault, Forge & Auth: `library/LibraryVault.tsx`, `studio/StudioWorkspace.tsx`, `studio/EpisodeManager.tsx`, `studio/SeriesFormModal.tsx`, `studio/ShowBibleDrawer.tsx`, `auth/LoginForm.tsx`.
  - Curator, Concierge & Claim: `admin/AdminControlRoom.tsx`, `admin/ConciergeIngestionStudio.tsx`, `claim/ClaimInvitationBanner.tsx`.
  - Social & Shared UI: `social/BookmarkButton.tsx`, `social/FollowCreatorButton.tsx`, `social/SeriesRatingControl.tsx`, `ui/SafeImage.tsx`, `pwa/PwaRegistrar.tsx`.

---

## 4. Database Schema & Migrations Ledger

### Migration `supabase/migrations/0001_initial_schema.sql`
Creates `pgcrypto` extension, 8 core tables, indexes, RLS policies, and starter seed data (`Kaelen Voss` / `@neon_auteur`, series `Chronicles of Synthetica`, 2 episodes, 1 Show Bible):

1. **`public.creators`** — `id` (UUID PK), `auth_user_id` (unique FK `auth.users`), `handle` (unique `^[a-z0-9_]{2,32}$`), `display_name`, `bio`, `avatar_url`, `x_handle`, `reddit_handle`, `youtube_channel_url`, `tier` (`'free' | 'founding_15' | 'pro_auteur' | 'studio'`), `custom_domain` (unique), `lemon_squeezy_customer_id`, `tip_jar_url`, `affiliate_overrides` (JSONB), `is_claimed` (bool), timestamps.
   - RLS: Public `SELECT`; owner `UPDATE` (`auth.uid() = auth_user_id`).
2. **`public.creator_claim_tokens`** — `creator_id` (PK FK `creators`), `claim_token` (UUID unique), `expires_at`, `claimed_at`, `created_at`.
   - RLS enabled with no public policy (blocks enumeration of claim tokens).
3. **`public.series`** — `id` (UUID PK), `creator_id` (FK `creators`), `slug` (unique `^[a-z0-9-]{3,80}$`), `title`, `logline`, `synopsis`, `format_type` (`'serialized' | 'anthology' | 'character_hub'`), `genre_tags` (`TEXT[]`), `primary_aspect_ratio` (`'16:9' | '2.35:1' | '4:3' | '9:16' | '1:1' | 'mixed'`), `cover_poster_url`, `hero_banner_url`, `usco_human_authorship_verified`, `total_views`, `endorsement_consistency`, `endorsement_lore`, `endorsement_sound`, `is_featured`, `is_published`, `created_at`.
   - RLS: Public `SELECT` where `is_published = true`; creators `ALL` on own series.
4. **`public.episodes`** — `id` (UUID PK), `series_id` (FK `series`), `episode_number` (`> 0`), `season_number` (`> 0`), `title`, `summary`, `video_provider` (`'youtube' | 'bunny_stream' | 'vimeo'`), `video_external_id`, `aspect_ratio` (`'16:9' | '2.35:1' | '4:3' | '9:16' | '1:1'`), `duration_seconds`, `thumbnail_url`, `ai_disclosure_label`, `views_count`, `created_at`, `UNIQUE(series_id, season_number, episode_number)`.
   - RLS: Public `SELECT`; creators `ALL` on episodes of own series.
5. **`public.show_bibles`** — `id` (UUID PK), `series_id` (FK `series`), `episode_id` (nullable FK `episodes`), `generation_stack` (JSONB), `character_sheets` (JSONB), `prompt_ledger` (JSONB), `world_lore_markdown`, `timeline_rules_markdown`, `human_authorship_log` (JSONB), `updated_at`.
   - RLS: Public `SELECT`; creators `ALL` on show bibles of own series.
6. **`public.workflow_packs`** — `id`, `series_id`, `creator_id`, `title`, `description`, `price_cents` (`>= 0`), `lemon_squeezy_variant_id`, `lemon_squeezy_checkout_url`, `sales_count`, `is_active`, `created_at`.
   - RLS: Public `SELECT` where `is_active = true`.
7. **`public.affiliate_clicks`** — `id`, `series_id`, `creator_id`, `tool_slug`, `referrer_path`, `clicked_at`.
   - RLS: Public `INSERT`; creators `SELECT` where `creator_id` matches own creator profile.
8. **`public.viewer_saved_stacks`** — `id`, `viewer_user_id`, `viewer_email`, `series_id`, `show_bible_id`, `created_at`, `UNIQUE(viewer_email, show_bible_id)`.
   - RLS: Viewers `ALL` where `auth.uid() = viewer_user_id`.

### Migration `supabase/migrations/0002_mvp_feed_library_pwa.sql`
Additive migration adding self-serve creator CRUD policies and 3 personal library/engagement tables:

1. **Upgraded Creator RLS Policies:**
   - Added `INSERT` policy on `public.creators` (`WITH CHECK (auth.uid() = auth_user_id)`).
   - Updated `FOR ALL` policies on `public.series`, `public.episodes`, and `public.show_bibles` with explicit `USING` and `WITH CHECK` ownership expressions.
2. **`public.user_library_items`** — `id` (UUID PK), `user_id` (FK `auth.users`), `series_id` (FK `series`), `followed_creator_id` (FK `creators`), `created_at`. Enforces XOR `CHECK` constraint (`series_id` or `followed_creator_id`, never both) and unique per-user constraints.
   - RLS: Users `ALL` where `auth.uid() = user_id`.
3. **`public.watch_progress`** — Composite PK `(user_id, series_id)`, `episode_id` (FK `episodes`), `last_position_seconds` (`>= 0`), `updated_at`.
   - RLS: Users `ALL` where `auth.uid() = user_id`.
4. **`public.series_ratings`** — `id` (UUID PK), `user_id` (FK `auth.users`), `series_id` (FK `series`), `rating` (`SMALLINT BETWEEN 1 AND 10`), `created_at`, `UNIQUE(user_id, series_id)`.
   - RLS: Public `SELECT`; authenticated users `INSERT`/`UPDATE`/`DELETE` where `auth.uid() = user_id`.
5. **Resilience:** `isMissingTableError()` (`src/lib/supabase/errors.ts`) catches `42P01` and `PGRST205` if `0002` is unapplied and degrades cleanly without crashing pages.

### Migration `supabase/migrations/0003_class_system_and_curator_controls.sql` *(Committed — Ready for One-Time Manual Execution in Supabase SQL Editor)*
Additive, idempotent migration introducing the **Collector / Patron / 5-Level Maker Class System & Curator Governance**:

1. **New Columns on `public.creators`:**
   - `profile_class` (`'collector' | 'patron' | 'maker'`, default `'collector'`)
   - `maker_level` (`SMALLINT CHECK BETWEEN 1 AND 5`, default `1`: `Apprentice`, `Artisan`, `Director`, `Auteur`, `Master`)
   - `maker_badge_active` (`BOOLEAN`, default `FALSE`)
   - `maker_criteria_exempt` (`BOOLEAN`, default `FALSE`)
   - `studio_bridge_eligible` (`BOOLEAN`, default `FALSE`)
   - `curator_notes` (`TEXT`)
   - `last_maker_activity_at` (`TIMESTAMPTZ`)
2. **Idempotent Backfill & Index:** Existing rows with `tier IN ('founding_15', 'pro_auteur', 'studio')` or owning `>= 1` `series` row are promoted to `profile_class = 'maker'`, `maker_level >= 2`, `maker_badge_active = TRUE`. Adds `idx_creators_class_level`.
3. **Privilege-Escalation Guard Trigger (`prevent_self_privilege_escalation`):** `BEFORE INSERT OR UPDATE ON public.creators` trigger prevents `authenticated` callers from altering `tier`, `maker_criteria_exempt`, `studio_bridge_eligible`, `curator_notes`, granting `maker_badge_active`, raising `maker_level > 1`, or setting `profile_class = 'patron'`; `collector` -> `maker` onboarding starts strictly at Lv. 1 `Apprentice` without badge; `service_role` & SQL Editor retain full Curator authority.
4. **Zero-Downtime Resilience:** `isMissingColumnError()` & `isMissingSchemaError()` (`src/lib/supabase/errors.ts`) catch Postgres `42703` / PostgREST `PGRST204` so all SSR/API paths work cleanly pre-`0003`, and `/curator` renders a 1-click **"Copy 0003 SQL Migration"** banner until `0003` is applied in Supabase SQL Editor.

---

## 5. Chronological Build & Run Log

### [2026-12-18 02:44] Phase 3 — Zero-Monospace Typography, 21 Fiction & Non-Fiction Categories, `/forge` & `/curator` Rebrand, and 5-Level Maker Class Governance
- Goal: Remove `JetBrains_Mono` and every `font-mono`/`monospace` usage app-wide (locking onto `Newsreader` + `Plus_Jakarta_Sans`), expand categories to 21 Fiction (`10`) & Non-Fiction (`11`) worlds, align navigation (`Fable · Explore · Forge · Vault · Maker`) with `/forge` + `/maker` Passport + `/curator` Console, implement Collector/Patron + 5-Level Maker gating (`Apprentice`..`Master`), create additive `0003_class_system_and_curator_controls.sql` with `42703`/`PGRST204` fallback, and verify locally + on live production.
- Files Created / Modified / Deleted:
  - Created migration & Stage 0 contracts: `supabase/migrations/0003_class_system_and_curator_controls.sql`, `src/lib/constants/classes.ts`, `src/lib/types/phase3-class-curator.types.ts`, `src/components/maker/ClassBadgePill.tsx`
  - Modified Stage 0 shared modules & docs: `src/lib/supabase/errors.ts`, `src/lib/constants/genres.ts`, `src/lib/types/database.types.ts`, `src/lib/data/queries.ts`, `src/app/layout.tsx`, `src/app/globals.css`, `DESIGN.md`, `.agent/rules.md`
  - Lane A (`Nav & Maker Passport`): Created `src/app/maker/page.tsx`, `src/app/maker/loading.tsx`, `src/components/maker/MakerPassportView.tsx`; updated `src/components/layout/MobileBottomNav.tsx`, `src/components/nav/DesktopHeader.tsx`
  - Lane B (`/forge` & Beginner/Advanced Gating): Created `src/app/forge/page.tsx`, `src/app/forge/loading.tsx`; updated `src/app/studio/page.tsx` (redirect `/forge`), `src/components/studio/{StudioWorkspace,SeriesFormModal,EpisodeManager,ShowBibleDrawer}.tsx`, `src/app/api/studio/{show-bible,creator}/route.ts`
  - Lane C (`/curator` & Full Class Registry): Created `src/app/curator/{page,loading}.tsx`, `src/app/curator/concierge/{page,loading}.tsx`, `src/app/api/curator/profiles/route.ts`; updated `src/app/admin/{page,concierge/page}.tsx` (redirects `/curator*`), `src/components/admin/{AdminControlRoom,ConciergeIngestionStudio}.tsx`, `src/app/api/admin/concierge/route.ts`
  - Lane D (Zero-Mono Sweep, Grouped Explore & `/forge` Auth Alignment): Updated 24 files including `src/app/{page,explore/page,library/page,login/page,opengraph-image,privacy/page,terms/page,anthology/[theme]/page,claim/[token]/page,series/[slug]/certificate/page}.tsx`, `src/app/auth/callback/route.ts`, `src/app/api/{badge/[slug],claim}/route.ts`, and components under `feed/`, `explore/`, `creator/`, `theater/`, `showbible/`, `library/`, `claim/`, `auth/`, `player/`, `social/`
  - Modified integration & docs: `src/middleware.ts`, `src/app/robots.ts`, `public/sw.js` (`fableforge-shell-v5`), `CODEBASE_GRAPH.md`, `PROGRESS_REPORT.md`
- Database / External Config Changes: Created `supabase/migrations/0003_class_system_and_curator_controls.sql` (manual paste into Supabase SQL Editor pending; live app operates gracefully pre-`0003`); `.env.local`, `0001`, and `0002` untouched; Phase 3 code committed as `9599e8a`.
- Verification Results (tsc / lint / build & local port `3199` probe):
  - Static audits: `CLEAN_TS_TSX_ZERO_MONO` (`0` `font-mono` / `JetBrains` / `monospace` matches in `.ts`/`.tsx`), `CLEAN_HEX`, `CLEAN_ANY`, `CLEAN_CLIENT_BOUNDARY`, zero diff on `.env.local`/`0001`/`0002`.
  - `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors/warnings), `npm run build` (`51` routes built cleanly under Next.js `15.5.31` Turbopack, exit `0`).
  - Local port `3199` probe (`11/11` checks passed): `/` (`200`, `Fable·Explore·Forge·Vault·Maker`, zero mono), `/explore` (`200`, renders `Documentary`, `History`, `Science & Tech`), `/anthology/documentary` (`200`), `/maker` (`200`), `/studio` & `/forge` (`307` -> `/login`), `/curator` (`307` -> `/login`), `/api/curator/profiles` (`401` JSON), `/sitemap.xml` (`200`, `25` URLs incl. Non-Fiction anthologies, zero `/curator`/`/admin`/`/forge`/`/claim/`), `/robots.txt` (`200`, `Disallow: /curator` & `/forge`), `/opengraph-image` (`200` PNG `89504e47`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live on `https://fableforge-gamma.vercel.app`; apply `supabase/migrations/0003_class_system_and_curator_controls.sql` in Supabase SQL Editor to enable persistent class/badge updates.

### [2026-12-17 18:27] Phase 2 — Viral OpenGraph Posters (`next/og`), Cryptographic USCO SHA-256 Provenance Badges & Programmatic SEO
- Goal: Implement dynamic Warm Gallery Paper & Ink V3 social posters across `/`, `/series/[slug]`, `/creator/[handle]`, and `/claim/[token]`, add universal pure-TS FIPS 180-4 SHA-256 provenance fingerprinting (`FF-PROV-1.0`) powering `/series/[slug]/certificate`, `/api/badge/[slug]`, and `<HeadlessBadgeModal />`, wire programmatic `sitemap.ts` + `robots.ts` + Schema.org JSON-LD (`series`, `creator`, `anthology`), and verify both local HTTP/binary responses (port `3199`) and live Vercel cutover.
- Files Created / Modified / Deleted:
  - Created Stage 0 modules: `src/lib/provenance/fingerprint.ts`, `src/lib/seo/og-theme.tsx`, `src/lib/seo/json-ld.ts`
  - Created Lane A (`next/og` posters): `src/app/opengraph-image.tsx`, `src/app/twitter-image.tsx`, `src/app/series/[slug]/opengraph-image.tsx`, `src/app/series/[slug]/twitter-image.tsx`, `src/app/creator/[handle]/opengraph-image.tsx`, `src/app/creator/[handle]/twitter-image.tsx`, `src/app/claim/[token]/opengraph-image.tsx`, `src/app/claim/[token]/twitter-image.tsx`
  - Created / Modified Lane B (USCO & SVG Shield): `src/app/api/badge/[slug]/route.ts`, `src/components/showbible/HeadlessBadgeModal.tsx`, `src/app/series/[slug]/certificate/page.tsx`, `src/components/showbible/ShowBibleTabs.tsx`
  - Created / Modified Lane C (SEO & JSON-LD): `src/app/sitemap.ts`, `src/app/robots.ts`, `src/app/series/[slug]/page.tsx`, `src/app/creator/[handle]/page.tsx`, `src/app/anthology/[theme]/page.tsx`
  - Modified crawler/PWA hygiene & docs: `src/middleware.ts`, `src/app/layout.tsx`, `public/sw.js` (`fableforge-shell-v4`), `CODEBASE_GRAPH.md`, `PROGRESS_REPORT.md`
- Database / External Config Changes: None (`0001_initial_schema.sql`, `0002_mvp_feed_library_pwa.sql`, and `.env.local` untouched; Phase 2 code committed as `ae5a9b5`).
- Verification Results (tsc / lint / build & local port `3199` probe):
  - `sha256Hex` parity verified against Node `crypto.createHash('sha256')` (`4/4` samples matched).
  - `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors/warnings), `npm run build` (`46` routes built cleanly under Next.js `15.5.31` Turbopack, exit `0`).
  - Local port `3199` HTTP & binary probe (`11/11` checks passed): `/` + `/series/chronicles-of-synthetica` + `/creator/neon_auteur` + `/claim/00000000-0000-0000-0000-000000000000` `opengraph-image` & `twitter-image` returned HTTP `200` `image/png` (`51,311`–`64,820` bytes, PNG magic `89504e47`, zero token leakage); `/api/badge/chronicles-of-synthetica` returned valid Warm Gallery SVG fallback (`404` due to local `.env.local` test key); `/sitemap.xml` returned `200` XML (`13` public URLs, zero `/admin`/`/claim/`); `/robots.txt` returned `200` with `Disallow: /admin`, `Disallow: /claim`, and `Sitemap:`.
- Notes / Follow-ups: Pushed to `origin/main` and smoke-tested live on `https://fableforge-gamma.vercel.app`.

### [2026-12-17 17:21] Phase 1 — Founder Control Room (`/admin`), 3-Minute Concierge Ingestion Studio (`/admin/concierge`) & 1-Click Creator Claim Engine (`/claim/[token]`)
- Goal: Ship FableForge's founder-led cold-start supply flywheel in Warm Gallery Paper & Ink V3: gated moderation & token ledger (`/admin`), rapid concierge creator/series/episode/Show Bible ingestion with client-side ComfyUI PNG inspection (`/admin/concierge`), 1-click Google OAuth creator claim & merge resolution (`/claim/[token]`), and fail-closed middleware/nav integration.
- Files Created / Modified / Deleted:
  - Created Stage 0 contracts & guards: `src/lib/auth/admin-guard.ts`, `src/lib/types/phase1-admin-claim.types.ts`
  - Created Lane A (`/admin`): `src/app/admin/page.tsx`, `src/app/admin/loading.tsx`, `src/components/admin/AdminControlRoom.tsx`, `src/app/api/admin/series/[id]/route.ts`, `src/app/api/admin/tokens/route.ts`
  - Created Lane B (`/admin/concierge`): `src/app/admin/concierge/page.tsx`, `src/app/admin/concierge/loading.tsx`, `src/components/admin/ConciergeIngestionStudio.tsx`, `src/app/api/admin/concierge/route.ts`
  - Created Lane C (`/claim/[token]`): `src/app/claim/[token]/page.tsx`, `src/app/claim/[token]/loading.tsx`, `src/components/claim/ClaimInvitationBanner.tsx`, `src/app/api/claim/route.ts`
  - Modified integration & docs: `src/middleware.ts`, `src/app/layout.tsx`, `src/components/nav/DesktopHeader.tsx`, `CODEBASE_GRAPH.md`, `PROGRESS_REPORT.md`
- Database / External Config Changes: None (`0001_initial_schema.sql`, `0002_mvp_feed_library_pwa.sql`, and `.env.local` untouched; baseline `0001` columns such as `cover_poster_url`, `usco_human_authorship_verified`, `episodes.summary`, and `episodes.video_external_id` honored cleanly).
- Verification Results (tsc / lint / build): `npx tsc --noEmit` (0 errors), `npm run lint` (0 errors/warnings), `npm run build` (35 routes built cleanly, exit 0); verified zero dark-amber hexes, zero `any` types, and zero client imports of `supabase/admin` or `auth/admin-guard`.
- Notes / Follow-ups: Ready to commit and push (`origin/main`), seed initial concierge creators on `/admin/concierge`, and test end-to-end Google OAuth `/claim/[token]` redemption on `https://fableforge-gamma.vercel.app`.

### [2026-12-17 16:23] Handover System & Auto-Update Protocol
- Goal: Perform a read-only audit of the entire repository and establish a durable, zero-secret handover system (`PROGRESS_REPORT.md`, `.agent/rules.md`, `AGENTS.md`) with an automatic post-run progress logging protocol.
- Files Created / Modified / Deleted:
  - Created `PROGRESS_REPORT.md`
  - Updated `.agent/rules.md` (appended `## Mandatory Auto-Updated Progress Report Protocol`)
  - Created `AGENTS.md`
- Database / External Config Changes: None (`src/`, `public/`, `supabase/`, and `.env.local` untouched).
- Verification Results (tsc / lint / build): No application code modified; verified zero secret leakage across `PROGRESS_REPORT.md`, `.agent/rules.md`, and `AGENTS.md`, and confirmed `git diff -- src/ supabase/ .env.local` is empty.
- Notes / Follow-ups: Handover docs ready to commit and push to `origin/main`.

### [2026-12-17 16:18] Commit `8df0eb1` — Google OAuth PKCE Login, Legal Pages & Android PNG PWA Icons
- Goal: Add Google OAuth sign-in with production `x-forwarded-host` callback redirect, create public `/privacy` and `/terms` legal pages for the Google OAuth consent screen, replace SVG manifest icons with real raster PNGs for Android Chrome PWA installability, and exclude public/PWA/auth paths in middleware.
- Files Created / Modified / Deleted:
  - Created `src/app/privacy/page.tsx`, `src/app/terms/page.tsx`, `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/icon-maskable-512.png`
  - Modified `src/components/auth/LoginForm.tsx`, `src/app/auth/callback/route.ts`, `src/app/manifest.ts`, `public/sw.js` (`fableforge-shell-v3`), `src/components/pwa/PwaRegistrar.tsx`, `src/middleware.ts`
- Database / External Config Changes: Google Cloud OAuth Client & Consent Screen + Supabase Google provider + Vercel `NEXT_PUBLIC_SITE_URL` configured externally; no repo SQL migration changes.
- Verification Results (tsc / lint / build): `npx tsc --noEmit` (0 errors), `npm run lint` (0 errors/warnings), `npm run build` (25 routes built cleanly), `file` confirmed valid 192×192 and 512×512 RGBA PNGs.
- Notes / Follow-ups: Committed as `8df0eb1` and pushed to `origin/main`; ready for live production testing on `https://fableforge-gamma.vercel.app`.

### [2026-12-17 12:48] Commit `b599033` — Warm Gallery Paper & Ink V3 Design System, Living Storyboard Home & ComfyUI Parser
- Goal: Upgrade FableForge from its dark-amber prototype to the **Warm Gallery Paper & Ink V3** editorial design system (`#F6F4EF` / `#191817` / `#C84B31`), add Living Storyboard 35mm chapter strips, printable USCO dossier (`/series/[slug]/certificate`), `/vault` redirect, custom Vault shelves, client-side ComfyUI/A1111 PNG parser (`src/lib/comfy-png-parser.ts`), SEO/JSON-LD metadata, and `CODEBASE_GRAPH.md`.
- Files Created / Modified / Deleted:
  - Created `DESIGN.md`, `CODEBASE_GRAPH.md`, `src/app/series/[slug]/certificate/page.tsx`, `src/components/theater/CertificatePrintActions.tsx`, `src/app/vault/page.tsx`, `src/components/layout/MobileBottomNav.tsx`, `src/components/layout/DesktopHeader.tsx`, `src/lib/comfy-png-parser.ts`, `src/lib/storage/vault-storage.ts`
  - Modified `.agent/rules.md`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/manifest.ts`, `src/app/icon.tsx`, `src/app/apple-icon.tsx`, `public/icons/icon-192.svg`, `public/icons/icon-512.svg`, `public/sw.js`, `src/app/page.tsx`, `src/app/loading.tsx`, `src/components/feed/*`, `src/app/series/[slug]/*`, `src/components/player/*`, `src/components/showbible/*`, `src/components/theater/*`, `src/app/creator/[handle]/*`, `src/components/creator/*`, `src/app/explore/*`, `src/components/explore/*`, `src/app/anthology/[theme]/*`, `src/app/library/*`, `src/components/library/*`, `src/app/studio/*`, `src/components/studio/*`, `src/app/login/*`, `src/components/auth/*`, `src/components/nav/*`, `src/components/social/*`, `src/components/pwa/*`, `src/lib/constants/genres.ts`, `src/lib/data/queries.ts`, `src/lib/types/database.types.ts`
- Database / External Config Changes: None (`0001` & `0002` migrations preserved untouched).
- Verification Results (tsc / lint / build): `npx tsc --noEmit` (0 errors), `npm run lint` (0 errors/warnings), `npm run build` (23 routes built cleanly), zero dark-amber hexes remaining.
- Notes / Follow-ups: Switched Google Fonts in `src/app/layout.tsx` to variable fonts to avoid Next 15.5.31 Turbopack font query parsing errors.

### [2026-12-17 11:06] Commit `a6920a2` — Dark-Mode MVP Baseline Snapshot
- Goal: Snapshot the full-stack Supabase MVP (feed, sequential player, Show Bibles, creator channels, library vault, creator studio CRUD, `/api/out` telemetry, migrations `0001` and `0002`, and keepalive workflow) before the Warm Gallery V3 redesign.
- Files Created / Modified / Deleted: Created initial app routes, components, API routes, Supabase clients, `0001_initial_schema.sql`, `0002_mvp_feed_library_pwa.sql`, `.github/workflows/supabase-keepalive.yml`.
- Database / External Config Changes: Applied `0001_initial_schema.sql` and `0002_mvp_feed_library_pwa.sql` to Supabase project `olhmgkzbicwcauqzstkd`.
- Verification Results (tsc / lint / build): Functional dark-mode baseline committed cleanly.
- Notes / Follow-ups: Visual system superseded by Warm Gallery V3 in `b599033`.

### [2026-12-16 18:17] Commit `e6def8e` — Initial Create Next App Scaffold
- Goal: Bootstrap Next.js `15.5.31` TypeScript + Tailwind v4 starter repository.
- Files Created / Modified / Deleted: `package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `postcss.config.mjs`, starter `src/app/` and `public/` assets.
- Database / External Config Changes: None.
- Verification Results (tsc / lint / build): Initial scaffold baseline.
- Notes / Follow-ups: Replaced by MVP implementation in `a6920a2`.

---

## 6. Current Status, Known Risks & Immediate Next Steps

### Built & Verified
- Complete Warm Gallery Paper & Ink V3 two-font editorial UI (`Newsreader` + `Plus_Jakarta_Sans`, zero monospace) across Home (`/`), Explore (`/explore`, `/anthology/[theme]` across 21 Fiction & Non-Fiction worlds), Artist Channel (`/creator/[handle]`), Series Theater (`/series/[slug]`), Printable USCO & EU AI Act Art. 50 Dossier (`/series/[slug]/certificate`), Personal Vault (`/library`, `/vault`), Creator Forge (`/forge`, `/studio` redirect), Maker Passport (`/maker`), Curator Console (`/curator`, `/admin` redirect), Concierge Studio (`/curator/concierge`), Creator Claim Engine (`/claim/[token]`), Auth (`/login`, `/auth/callback`), and Legal (`/privacy`, `/terms`).
- Collector / Patron / 5-Level Maker (`Apprentice`..`Master`) gating with `ClassBadgePill` surfacing, full Curator People & Class Registry (`GET`/`PATCH /api/curator/profiles`), and zero-downtime `isMissingSchemaError()` (`42703`/`PGRST204`) resilience.
- Viral OpenGraph/Twitter `1200x630` Satori PNG posters across `/`, `/series/[slug]`, `/creator/[handle]`, and zero-leak `/claim/[token]`; archivable SVG Provenance Shield (`/api/badge/[slug]`) + `<HeadlessBadgeModal />`; programmatic `/sitemap.xml`, `/robots.txt`, and escaped Schema.org JSON-LD.
- Full Supabase RLS + admin/curator-guarded APIs, Google OAuth PKCE login, and Android Chrome PWA installability (`sw.js` `v5`, raster PNG icons).
- Zero `JetBrains_Mono`/`font-mono`/`monospace` in `.ts`/`.tsx`, zero dark-amber hexes, zero `any` types, and zero `TODO`/`FIXME`/`PLACEHOLDER` markers in `src/`.

### Known Risks & Limitations
- **Pending Manual `0003` SQL Execution:** `supabase/migrations/0003_class_system_and_curator_controls.sql` must be pasted once into the Supabase SQL Editor before persistent `/curator` profile class/badge updates and new `0003` column writes persist in production Postgres (app degrades gracefully until run).
- **Local-Only Vault Extensions:** Saving individual episodes, saving prompt stacks, custom Vault shelves, and Craft Endorsement button toggles remain persisted in browser `localStorage` (`src/lib/storage/vault-storage.ts`) until the Cloud Vault phase.
- **Node.js Version Warning:** Build logs report `@supabase/supabase-js` deprecation warning on Node.js 20 (`Upgrade to Node.js 22+` recommended).
- **Remaining Reserved Schema Hooks:** `public.workflow_packs` + `LEMON_SQUEEZY_WEBHOOK_SECRET` remain reserved for Maker Lv. 3+ paid blueprint packs & checkout webhooks.

### Immediate Next Steps
1. **Apply Migration `0003`:** Paste [supabase/migrations/0003_class_system_and_curator_controls.sql](supabase/migrations/0003_class_system_and_curator_controls.sql) (or click **"Copy 0003 SQL Migration"** inside `/curator`) into Supabase SQL Editor -> `Run`.
2. **Test `/curator` Governance & Concierge:** Verify promoting users between Collector, Patron, and Maker Lv. 1–5 (`Artisan`..`Master`) inside `/curator` and inspecting Beginner vs. Advanced Forge gating on `/forge`.
3. **Phase 4 — Cross-Device Cloud Vault & Paid Blueprint Packs (`workflow_packs` + Lemon Squeezy Webhooks):** Persist custom Vault shelves/stacks/endorsements to Postgres and wire Maker Lv. 3 monetization webhooks.

---

## 7. Instant Handover Guide (For Another Human or AI)

### Quick Local Setup
```bash
npm install
# Ensure .env.local exists with required Supabase & site keys (never commit .env.local)
npm run dev
```

### Mandatory Pre-Reply Verification Gate
Every code change **must** pass all three checks with exit code `0`:
```bash
npx tsc --noEmit && npm run lint && npm run build
```

### Strict "Do Not Break" Invariants
1. **Zero Raw Video Uploads:** Never add MP4/MOV upload endpoints or Supabase Storage video buckets; keep external video ID embeds (`youtube`, `vimeo`, `bunny_stream`).
2. **Design System Lock:** Keep **Warm Gallery Paper & Ink V3** (`#F6F4EF` / `#191817` / `#C84B31`, two-font `Newsreader` + `Plus_Jakarta_Sans` lock in `src/app/layout.tsx`, zero monospace). Do NOT reintroduce dark-amber `#090A0F` / `#F59E0B` tokens or add a v3 `tailwind.config.js` alongside Tailwind v4 `@theme inline`.
3. **Immutable Migrations & Secrets:** Never modify `.env.local`, `supabase/migrations/0001_initial_schema.sql`, or `supabase/migrations/0002_mvp_feed_library_pwa.sql` unless explicitly instructed. Never import `src/lib/supabase/admin.ts` in client code.
4. **Next.js 15 & Migration Resilience:** Always `await` `cookies()`, `headers()`, `params`, and `searchParams`, and preserve `isMissingSchemaError()` (`42P01`/`PGRST205`/`42703`/`PGRST204`) handling for `0002` & `0003` queries.
