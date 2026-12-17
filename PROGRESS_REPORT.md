# FableForge — Project Handover & Progress Report

> **Single Source of Truth** for human engineers and AI coding agents picking up **FableForge**. Read this document alongside [.agent/rules.md](.agent/rules.md), [DESIGN.md](DESIGN.md), and [CODEBASE_GRAPH.md](CODEBASE_GRAPH.md) before making any changes.

---

## 1. Executive Snapshot & Project Identity

- **Project Name:** FableForge
- **Core Mission:** Synthetic cinema discovery stream, serialized multi-aspect-ratio playlist theater, creator channel hub, personal vault, creator studio, and transparent USCO-ready Show Bible provenance platform.
- **Target Stack:**
  - **Framework:** Next.js `15.5.31` (App Router + Turbopack)
  - **UI & Styling:** React `19.1.0`, TypeScript `5` (`strict: true`, zero `any`), Tailwind CSS `4` (`@tailwindcss/postcss` with `@theme inline` in `src/app/globals.css`), `lucide-react` `1.93.0`
  - **Typography (`next/font/google` variable fonts):** `Newsreader` (editorial serif), `Plus_Jakarta_Sans` (UI/body sans), `JetBrains_Mono` (`tabular-nums` technical monospace)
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
  - **Last Updated:** `2026-12-17 18:27 EST`
  - **Current Git Branch:** `main` (tracking `origin/main`)
  - **Latest Commit:** `ae5a9b5` (`feat(phase2): warm gallery opengraph cards, sha256 provenance badges, and programmatic seo`)
  - **Working Tree:** Phase 2 handover documentation update (`PROGRESS_REPORT.md`, `CODEBASE_GRAPH.md`) ready for commit and push to `origin/main`.

---

## 2. Live External Infrastructure & Dashboard Configuration (No Secrets)

> **Security Rule:** Zero secret values, tokens, passwords, or OAuth client secrets are stored here.

- **Production Deployment (Vercel Free Tier):**
  - **Production URL:** `https://fableforge-gamma.vercel.app` (permanent domain)
  - `NEXT_PUBLIC_SITE_URL` is configured in Vercel Environment Variables pointing to `https://fableforge-gamma.vercel.app`.
- **Supabase Project:**
  - **Project Ref:** `olhmgkzbicwcauqzstkd` (`https://olhmgkzbicwcauqzstkd.supabase.co`)
  - **Migrations Applied:** `0001_initial_schema.sql` and `0002_mvp_feed_library_pwa.sql`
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
| `/studio` | `src/app/studio/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` + server auth redirect) | Creator Studio (10s channel onboarding, 15s Smart Intake ComfyUI/A1111 PNG dropzone, drag/button episode sorter, Show Bible drawer) |
| `/admin` | `src/app/admin/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` fail-closed + `requireAdminContext()`) | Founder Moderation Control Room (live KPIs, series `is_published`/`is_featured`/`usco_verified` toggles, creator claim ledger, token minting/rotation & DM copy) |
| `/admin/concierge` | `src/app/admin/concierge/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` fail-closed + `requireAdminContext()`) | 3-Minute Concierge Ingestion Studio (existing/new unclaimed creator, series folio, multi-episode YouTube/Vimeo/Bunny parser, client ComfyUI PNG parser, claim link launch receipt) |
| `/claim/[token]` | `src/app/claim/[token]/page.tsx` (+ `loading.tsx`, `opengraph-image.tsx`, `twitter-image.tsx`) | Public token preview; authenticated `POST /api/claim` | 1-Click Creator Claim Engine (live `<SeriesTheater />` preview, Google OAuth claim banner, empty-profile/channel merge resolution, and zero-leakage invitation OG poster) |
| `/login` | `src/app/login/page.tsx` | Public | FableForge Passport sign-in/sign-up/magic-link + Google OAuth PKCE button |
| `/auth/callback` | `src/app/auth/callback/route.ts` | Public (`GET`) | Exchanges PKCE `code` via `exchangeCodeForSession`, validates relative `next` (default `/studio`), respects `x-forwarded-host` on Vercel production, falls back to `/login?error=auth_callback_failed` |
| `/privacy` | `src/app/privacy/page.tsx` | Public | Google OAuth Consent Screen Privacy Policy (`msheen.ameen@gmail.com`) |
| `/terms` | `src/app/terms/page.tsx` | Public | Google OAuth Consent Screen Terms of Service (`msheen.ameen@gmail.com`) |
| `/manifest.webmanifest` | `src/app/manifest.ts` | Public (static) | PWA Web App Manifest |
| `/opengraph-image`, `/twitter-image` | `src/app/opengraph-image.tsx`, `src/app/twitter-image.tsx` | Public (static Satori PNG) | Sitewide `1200x630` Warm Gallery exhibition social card |
| `/sitemap.xml` | `src/app/sitemap.ts` | Public (`force-dynamic`) | Programmatic XML sitemap emitting `/`, `/explore`, `/privacy`, `/terms`, `/anthology/*`, published `/series/*`, `/series/*/certificate`, and active `/creator/*` (strictly excludes `/admin`, `/claim`, `/studio`, `/library`, `/vault`, `/login`) |
| `/robots.txt` | `src/app/robots.ts` | Public (static) | Allows `/` and `/api/badge/`; disallows `/admin`, `/claim`, `/studio`, `/library`, `/vault`, `/api/admin/`, `/api/studio/`, `/api/claim`, `/auth/`; declares `Sitemap` |
| `/icon`, `/apple-icon` | `src/app/icon.tsx`, `src/app/apple-icon.tsx` | Public (static) | `next/og` rendered Warm Alabaster `"F"` + terracotta dot PNG app icons |

### API Route Handlers

| Endpoint | File | Methods | Auth / RLS Behavior |
| --- | --- | --- | --- |
| `/api/library` | `src/app/api/library/route.ts` | `POST` | Authenticated user required (`401`); toggles `user_library_items` bookmark or follow; detects missing `0002` table (`503` `migrationRequired`) |
| `/api/out` | `src/app/api/out/route.ts` | `GET` | Public redirect (`302`); validates `tool` slug, checks creator `pro_auteur`/`studio` referral overrides, inserts `affiliate_clicks` telemetry via `createAdminClient() ?? createClient()` |
| `/api/progress` | `src/app/api/progress/route.ts` | `POST` | Upserts `watch_progress` when authenticated (`ok: true, persistedToServer: false` for guests); degrades gracefully on missing `0002` table |
| `/api/ratings` | `src/app/api/ratings/route.ts` | `POST`, `DELETE` | Authenticated user required (`401`); upserts/deletes 1–10 rating in `series_ratings` and returns live summary; handles missing `0002` table (`503`) |
| `/api/studio/creator` | `src/app/api/studio/creator/route.ts` | `POST`, `PATCH` | Authenticated user required; creates or updates caller's `creators` row (`auth_user_id = user.id`) |
| `/api/studio/series` | `src/app/api/studio/series/route.ts` | `POST` | Authenticated creator owner required; inserts `series` row |
| `/api/studio/series/[id]` | `src/app/api/studio/series/[id]/route.ts` | `PATCH`, `DELETE` | Authenticated creator owner verified via `verifyOwnedSeries`; updates or deletes owned `series` |
| `/api/studio/episodes` | `src/app/api/studio/episodes/route.ts` | `POST` | Authenticated creator owner required; parses YouTube/Vimeo links and appends episodes |
| `/api/studio/episodes/[id]` | `src/app/api/studio/episodes/[id]/route.ts` | `PATCH`, `DELETE` | Authenticated creator owner required; edits or deletes episode and re-numbers sequence |
| `/api/studio/episodes/reorder` | `src/app/api/studio/episodes/reorder/route.ts` | `POST` | Authenticated creator owner required; persists dragged/moved episode order |
| `/api/studio/show-bible` | `src/app/api/studio/show-bible/route.ts` | `PUT` | Authenticated creator owner required; upserts `show_bibles` (`episode_id IS NULL`) and updates `series.usco_human_authorship_verified` |
| `/api/admin/series/[id]` | `src/app/api/admin/series/[id]/route.ts` | `PATCH` | Founder `ADMIN_EMAILS` + `SUPABASE_SERVICE_ROLE_KEY` via `requireAdminContext()`; toggles `is_published`, `is_featured`, `usco_human_authorship_verified` (`usco_verified`) and revalidates pages |
| `/api/admin/tokens` | `src/app/api/admin/tokens/route.ts` | `POST` | Founder `requireAdminContext()`; mints/rotates UUID token in `creator_claim_tokens` (`onConflict: 'creator_id'`, 1–90 day expiry) and returns canonical `/claim/[token]` URL |
| `/api/admin/concierge` | `src/app/api/admin/concierge/route.ts` | `POST` | Founder `requireAdminContext()`; validates creator, series, zero-storage external video embeds, Show Bible, performs rollback on downstream insert failures, and optionally mints claim token |
| `/api/claim` | `src/app/api/claim/route.ts` | `POST` | Authenticated user (`getUser()`) + `createAdminClient()`; atomically redeems `creator_claim_tokens` (`direct_claim`, `replace_empty_profile`, `409 existing_creator_conflict`, `transfer_series_to_existing`) |
| `/api/badge/[slug]` | `src/app/api/badge/[slug]/route.ts` | `GET`, `HEAD` | Public archival SVG shield (`image/svg+xml`) computing `FF-PROV-1.0` SHA-256 hash & `X-FableForge-*` provenance headers (`404` fallback SVG if missing) |

### Middleware (`src/middleware.ts`)
- Refreshes Supabase SSR session cookies via `supabase.auth.getUser()`.
- **Crawler & Social Poster Bypass:** Early fast-return (plus negative lookahead in `config.matcher`) skips auth session refresh on `/sitemap.xml`, `/robots.txt`, `/api/badge/*`, `*/opengraph-image*`, and `*/twitter-image*` so social crawlers and badge embeds never stall or redirect.
- **Protected Routes:** Redirects unauthenticated visitors on `/studio`, `/library`, and `/admin` to `/login?next=<path>`. Enforces fail-closed `ADMIN_EMAILS` redirection on `/admin*` for signed-in users (including when `ADMIN_EMAILS` is unset); keeps `/claim/*` publicly inspectable with refreshed session cookies.
- **Explicit Exclusions in `config.matcher`:** `/((?!_next/static|_next/image|favicon\.ico|sw\.js|manifest\.webmanifest|sitemap\.xml|robots\.txt|api/badge/|icons/|icon|apple-icon|privacy|terms|auth/|.*(?:opengraph-image|twitter-image).*|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)` — guarantees middleware never intercepts PWA assets, sitemaps, crawlers, legal pages (`/privacy`, `/terms`), or OAuth callback routes (`/auth/*`).

### PWA Setup Inventory
- **Manifest (`src/app/manifest.ts`):** `id: '/'`, `name: 'FableForge'`, `short_name: 'FableForge'`, `start_url: '/'`, `scope: '/'`, `display: 'standalone'`, `background_color: '#F6F4EF'`, `theme_color: '#F6F4EF'`. Registers three `image/png` icons: `/icons/icon-192.png` (`192x192`, `any`), `/icons/icon-512.png` (`512x512`, `any`), and `/icons/icon-maskable-512.png` (`512x512`, `maskable`).
- **Service Worker (`public/sw.js`):** Cache name `fableforge-shell-v4`; precaches `/icons/icon-192.png`, `/icons/icon-512.png`, and `/icons/icon-maskable-512.png`. Active `fetch` handler uses **network-first** for `request.mode === 'navigate'`, ignores cross-origin requests, bypasses `/api/*`, `/auth/*`, `/login`, `/sitemap.xml`, `/robots.txt`, `*opengraph-image*`, and `*twitter-image*`, and uses cache-first for `/_next/static/` and `/icons/`.
- **Install Banner (`src/components/pwa/PwaRegistrar.tsx`):** Registers `/sw.js`, captures `beforeinstallprompt` to render a dismissible Warm Gallery mobile `"Install App"` pill above the bottom capsule, and provides an iOS Safari `"Add to Home Screen"` fallback hint.
- **Raster PNG Icons (`public/icons/`):** Verified RGBA PNG files (`icon-192.png` `192x192`, `icon-512.png` `512x512`, `icon-maskable-512.png` `512x512`), plus SVG originals (`icon-192.svg`, `icon-512.svg`).

### Shared Libraries & Core UI Modules
- **Core Libraries (`src/lib/`):**
  - `src/lib/provenance/fingerprint.ts` — Universal pure-TS FIPS 180-4 `sha256Hex()`, `canonicalizeForHash()`, `computeShowBibleProvenance()`, and `buildHeadlessProvenanceSnippets()` (`FF-PROV-1.0`).
  - `src/lib/seo/og-theme.tsx` — Canonical `getCanonicalSiteOrigin()` and Satori pure-flex Warm Gallery poster primitives (`OgGalleryCanvas`, `OgBrandHeader`, `OgPill`, `OgProvenanceSeal`, `OgFilmstripFooter`).
  - `src/lib/seo/json-ld.ts` — Escaped `serializeJsonLd()`, `buildSeriesPageJsonLd()`, `buildCreatorProfileJsonLd()`, and `buildAnthologyCollectionJsonLd()`.
  - `src/lib/auth/admin-guard.ts` — Server-only `parseAdminEmails()`, `isUserAdmin()`, `requireAdminContext()`, and `resolveCanonicalOrigin()`.
  - `src/lib/types/phase1-admin-claim.types.ts` — Shared zero-`any` contracts for Admin Control Room, Concierge Studio, and Creator Claim Engine.
  - `src/lib/data/queries.ts` — SSR data loaders (`getCurrentUserContext`, `getFeedData`, `getCreatorChannelData`, `getSeriesInteractionState`, `getLibraryData`, `getExploreDirectoryData`) with graceful `0002` migration fallback.
  - `src/lib/types/database.types.ts` — Strict domain interfaces and `normalizeShowBible()`.
  - `src/lib/comfy-png-parser.ts` — Browser-side `ArrayBuffer` PNG `tEXt`/`iTXt` parser extracting ComfyUI (`prompt`/`workflow`) and Automatic1111/Forge (`parameters`) prompts, negative prompts, seed, sampler, CFG, and model name.
  - `src/lib/video/providers.ts` — `parseVideoUrl()`, `getEpisodeThumbnailUrl()`, `getPreviewEmbedUrl()`, `slugifyTitle()`, `sanitizeHandle()`, `formatDuration()`, `isSafeExternalHttpUrl()`.
  - `src/lib/storage/vault-storage.ts` & `src/lib/storage/watch-progress.ts` — Client-side `localStorage` stores for custom Vault shelves (`Watch After Shift`), saved episodes, saved prompt stacks, craft endorsements, and continue-watching resume queues.
  - `src/lib/supabase/` (`client.ts`, `server.ts`, `admin.ts`, `errors.ts`) — SSR/browser auth clients, server-only admin client, and `42P01`/`PGRST205` error translation.
  - `src/lib/affiliate-config.ts` & `src/lib/constants/genres.ts` — Tool partner redirects and Warm Gallery genre world metadata.
- **Core Components (`src/components/`):**
  - Navigation: `layout/MobileBottomNav.tsx` (5-tab floating warm-ivory capsule), `nav/DesktopHeader.tsx` (and re-exports in `nav/MobileBottomNav.tsx`, `layout/DesktopHeader.tsx`).
  - Home Feed: `feed/InstaFeedStream.tsx`, `feed/FeedVideoCard.tsx`.
  - Theater & Show Bible: `theater/SeriesTheater.tsx`, `theater/CertificatePrintActions.tsx`, `player/SequentialPlayer.tsx`, `player/AspectRatioFrame.tsx`, `showbible/ShowBibleTabs.tsx`, `showbible/HeadlessBadgeModal.tsx`.
  - Channel & Explore: `creator/CreatorChannelView.tsx`, `explore/ExploreDirectory.tsx`.
  - Vault, Studio & Auth: `library/LibraryVault.tsx`, `studio/StudioWorkspace.tsx`, `studio/EpisodeManager.tsx`, `studio/SeriesFormModal.tsx`, `studio/ShowBibleDrawer.tsx`, `auth/LoginForm.tsx`.
  - Admin, Concierge & Claim: `admin/AdminControlRoom.tsx`, `admin/ConciergeIngestionStudio.tsx`, `claim/ClaimInvitationBanner.tsx`.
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

---

## 5. Chronological Build & Run Log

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
- Complete Warm Gallery Paper & Ink V3 UI across Home (`/`), Explore (`/explore`, `/anthology/[theme]`), Artist Channel (`/creator/[handle]`), Series Theater (`/series/[slug]`), Printable USCO & EU AI Act Art. 50 Dossier (`/series/[slug]/certificate` with `FF-PROV-1.0` SHA-256 fingerprint), Personal Vault (`/library`, `/vault`), Creator Studio (`/studio`), Founder Control Room (`/admin`), Concierge Studio (`/admin/concierge`), Creator Claim Engine (`/claim/[token]`), Auth (`/login`, `/auth/callback`), and Legal (`/privacy`, `/terms`).
- Viral OpenGraph/Twitter `1200x630` Satori PNG posters across `/`, `/series/[slug]`, `/creator/[handle]`, and zero-leak `/claim/[token]`; archivable SVG Provenance Shield (`/api/badge/[slug]`) + `<HeadlessBadgeModal />` with copy-ready YouTube/social/Markdown/HTML snippets; programmatic `/sitemap.xml`, `/robots.txt`, and escaped Schema.org JSON-LD.
- Full Supabase RLS + admin-guarded APIs for creators, series, episodes (single, batch, edit, drag-and-drop/button reorder), Show Bibles, library bookmarks/follows, watch progress, 1–10 ratings, `/api/out` telemetry, `/api/admin/*` moderation & concierge ingestion, and `/api/claim` atomic token redemption.
- Google OAuth PKCE login + production `x-forwarded-host` redirect handling.
- Android Chrome PWA installability (`manifest.ts` with 192/512/maskable PNGs, `sw.js` `v4`, `PwaRegistrar.tsx`, middleware exclusions).
- No `TODO` / `FIXME` / `PLACEHOLDER` / `XXX` markers in `src/`.

### Known Risks & Limitations
- **Local-Only Vault Extensions:** Saving individual episodes, saving prompt stacks, custom Vault shelves, and Craft Endorsement button toggles are persisted in browser `localStorage` (`src/lib/storage/vault-storage.ts`) so `0001`/`0002` SQL schemas remain unaltered; they do not yet sync across devices.
- **Node.js Version Warning:** Build logs report `@supabase/supabase-js` deprecation warning on Node.js 20 (`Upgrade to Node.js 22+` recommended in local/CI environments).
- **Remaining Unimplemented Schema Hooks:** `public.workflow_packs` + `LEMON_SQUEEZY_WEBHOOK_SECRET` remain reserved for paid blueprint packs & checkout webhooks.

### Immediate Next Steps
1. **Phase 3 — Cross-Device Cloud Vault, Saved Stacks & Atomic Endorsements (`0003` Migration):** Move `localStorage` custom shelves (`Watch After Shift`), saved episodes, saved prompt stacks, and Craft Endorsements into authenticated Supabase tables/RPCs with zero-downtime migration from existing local browser state.
2. **Phase 4 — Monetization (`workflow_packs` + Lemon Squeezy Webhooks):** Activate checkout URLs and signed `LEMON_SQUEEZY_WEBHOOK_SECRET` webhook fulfillment.
3. **Production Supply Seeding:** Use `/admin/concierge` to onboard Founding 15 creators, mint `/claim/[token]` URLs, and monitor claimed channel conversions alongside social OpenGraph cards.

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
2. **Design System Lock:** Keep **Warm Gallery Paper & Ink V3** (`#F6F4EF` / `#191817` / `#C84B31`, `Newsreader` + `Plus_Jakarta_Sans` + `JetBrains_Mono` variable fonts in `src/app/layout.tsx`). Do NOT reintroduce dark-amber `#090A0F` / `#F59E0B` tokens or add a v3 `tailwind.config.js` alongside Tailwind v4 `@theme inline`.
3. **Immutable Migrations & Secrets:** Never modify `.env.local`, `supabase/migrations/0001_initial_schema.sql`, or `supabase/migrations/0002_mvp_feed_library_pwa.sql` unless explicitly instructed. Never import `src/lib/supabase/admin.ts` in client code.
4. **Next.js 15 & Migration Resilience:** Always `await` `cookies()`, `headers()`, `params`, and `searchParams`, and preserve `42P01`/`PGRST205` missing-table handling for `0002` queries.
