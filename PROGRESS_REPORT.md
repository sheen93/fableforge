# FableForge — Project Handover & Progress Report

> **Single Source of Truth** for human engineers and AI coding agents picking up **FableForge**. Read this document alongside [.agent/rules.md](.agent/rules.md), [DESIGN.md](DESIGN.md), and [CODEBASE_GRAPH.md](CODEBASE_GRAPH.md) before making any changes.

---

## 1. Executive Snapshot & Project Identity

- **Project Name:** FableForge
- **Core Mission:** Synthetic cinema discovery stream, serialized multi-aspect-ratio playlist theater, creator channel hub, personal vault, creator studio, and transparent USCO-ready Show Bible provenance platform.
- **Target Stack:**
  - **Framework:** Next.js `15.5.31` (App Router + Turbopack; `experimental.staleTimes` `dynamic: 30 / static: 180`, `optimizePackageImports: ['lucide-react']`, React `cache()` auth deduplication, cookie-free `unstable_cache` catalog layer + tag invalidation, 0ms middleware no-cookie/prefetch fast-path)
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
  - **Last Updated:** `2026-12-19 21:06 EST`
  - **Current Git Branch:** `main` (tracking `origin/main`)
  - **Latest Commit:** `2d81773` (`fix(phase11.5.1): parse live gemini steps[].content[] video output and stream raw mp4 via media proxy`)
  - **Working Tree:** Clean post-commit push to `origin/main`.

---

## 2. Live External Infrastructure & Dashboard Configuration (No Secrets)

> **Security Rule:** Zero secret values, tokens, passwords, or OAuth client secrets are stored here.

- **Production Deployment (Vercel Free Tier):**
  - **Production URL:** `https://fableforge-gamma.vercel.app` (permanent domain)
  - `NEXT_PUBLIC_SITE_URL` is configured in Vercel Environment Variables pointing to `https://fableforge-gamma.vercel.app`.
- **Supabase Project:**
  - **Project Ref:** `olhmgkzbicwcauqzstkd` (`https://olhmgkzbicwcauqzstkd.supabase.co`)
  - **Migrations Applied (`LIVE`):** **`0001`–`0010` ALL APPLIED** in Supabase Postgres (`olhmgkzbicwcauqzstkd`, `0001`–`0008` verified `24/24` tables responding `200`/`206` via PostgREST, `creators` `0003` columns `200`, `8/8` `ON DELETE CASCADE` verified with `0` leftover rows; `0009` & `0010` reported applied by owner). Graceful `isMissingSchemaError()` fallbacks remain active for local/resilience safety. (Note local `.env.local` `NEXT_PUBLIC_SUPABASE_ANON_KEY` returns `401 Invalid API key`, whereas Vercel production holds the valid anon key and local `SUPABASE_SERVICE_ROLE_KEY` is valid.)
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
| `AFFILIATE_HIGGSFIELD_CODE` | Server-only | Optional (Vercel) | Optional Higgsfield Cinema Studio partner referral code |
| `AFFILIATE_VEO_CODE` | Server-only | Optional (Vercel) | Optional Google Veo / Flow UTM partner referral code |
| `AFFILIATE_FAL_CODE` | Server-only | Optional (Vercel) | Optional fal.ai Multi-Model Cloud partner referral code |
| `AFFILIATE_CURIOUS_REFUGE_CODE` | Server-only | `.env.local`, Vercel | Optional Curious Refuge referral code (falls back to platform slug in `src/lib/affiliate-config.ts`) |
| `GEMINI_API_KEY` | Server-only | Optional (Vercel) | Optional Google AI Studio key enabling zero-config Eye of Odin LLM refinement inside `POST /api/forge/odin` (instant deterministic fallback when unset) |
| `BYOK_ENCRYPTION_SECRET` | Server-only | Optional (Vercel) | Optional `>= 32`-char secret enabling AES-256-GCM optional cloud key sync in `maker_provider_connections` (defaults strictly to Device-Only Vault when unset) |
| `RESEND_API_KEY` | Server-only | Optional (Vercel) | Optional Resend HTTPS REST key enabling live weekly *Hooked* creator digest sends inside `/api/cron/hooked-digest` (defaults to safe dry-run ledger preview when unset) |
| `CRON_SECRET` | Server-only | Optional (Vercel + GitHub Secrets) | Optional `>= 16`-char bearer token authenticating weekly `.github/workflows/hooked-digest.yml` invocations of `/api/cron/hooked-digest` (Curator session also accepted) |

---

## 3. Complete Architecture, Route & File Inventory

### App Router Pages & Auth Routes

| Route | File | Auth Protection | Purpose |
| --- | --- | --- | --- |
| `/` | `src/app/page.tsx` (+ `loading.tsx`) | Public | Home Film Festival & Living Storyboard Folio (`Storyboards` / `Worlds` / `Blueprints`, `Active Boards & Sequences`, 35mm chapter strips, `WebSite` JSON-LD) |
| `/explore` | `src/app/explore/page.tsx` (+ `loading.tsx`) | Public | Explore Worlds & Auteurs instant search across titles, `@handles`, genres, AI tools, plus Open-Canon Apprentice Bounties showcase strip |
| `/bounties` | `src/app/bounties/page.tsx` (+ `loading.tsx`) | Public directory; Lv. 4–5 / Curator launch modal | Open-Canon Bounties & Apprentice Trials arena with status/genre/aspect-ratio filters and zero-downtime starter showcase fallback |
| `/bounties/[slug]` | `src/app/bounties/[slug]/page.tsx` (+ `loading.tsx`) | Public screening; auth submission; host/Curator judging | Locked World Canon Kit, copyable character seeds, external YouTube/Vimeo scene submission form, screening room, and 1-click Canon promotion (`Append as Episode` + Artisan Badge graduation) |
| `/anthology/[theme]` | `src/app/anthology/[theme]/page.tsx` | Public | Genre anthology collection view with matted double-bezel cards, canonical metadata, and `CollectionPage` JSON-LD |
| `/creator/[handle]` | `src/app/creator/[handle]/page.tsx` (+ `loading.tsx`, `opengraph-image.tsx`, `twitter-image.tsx`) | Public | A24-style Artist Channel Hub with banner fade, Signature Toolkit, multi-playlist tabs, **`Commercial Pitch Sheet ↗` CTA for Studio Bridge-eligible directors**, `ProfilePage` JSON-LD, and dynamic Warm Gallery OG/Twitter card |
| `/creator/[handle]/pitch` | `src/app/creator/[handle]/pitch/page.tsx` (+ `loading.tsx`) | Public (eligible) / owner or Curator preview | **1-Page Commercial Director Pitch Sheet** (`@media print` agency PDF export, `#161514` flagship reel, interactive `CraftComparisonSlider`, verified tool stack, `.otio`/Resolve stems, USCO & EU AI Act Art. 50 clearance ledger, and `Send Brief` CTA; `41.5 kB` / `249 kB` First Load JS) |
| `/roster` | `src/app/roster/page.tsx` (+ `loading.tsx`) | Public | **The Studio Bridge · Verified AI Filmmaker Hiring Roster** with instant specialty/tool/turnaround/budget filters, clearance proof strips, `Post Open Studio Brief`, and direct pitch sheet links (`14.2 kB` / `213 kB` First Load JS) |
| `/series/[slug]` | `src/app/series/[slug]/page.tsx` (+ `loading.tsx`, `opengraph-image.tsx`, `twitter-image.tsx`) | Public | Series Theater with `#161514` cinema stage, terracotta chapter ticks, 35mm episode filmstrip, **Live Timestamp X-Ray Overlay Bar, Show Bible auto-highlight, and Raw Gen vs. Human Craft Slider**, `TVSeries` + `BreadcrumbList` JSON-LD, and dynamic Warm Gallery OG/Twitter poster (`26.4 kB` route / `246 kB` First Load JS) |
| `/series/[slug]/certificate` | `src/app/series/[slug]/certificate/page.tsx` | Public | Printable archival warm-paper USCO Human Authorship & EU AI Act Art. 50 Provenance Dossier with `FF-PROV-1.0` SHA-256 fingerprint and **Visual Human-Modification & Post-Production Finishing Ledger** (`872 B` / `200 kB`) |
| `/library` | `src/app/library/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` + server auth redirect) | Personal Vault (`Continue Watching` 2px terracotta progress bar, custom `localStorage` shelves, multi-ratio masonry grid) |
| `/vault` | `src/app/vault/page.tsx` | Redirects to `/library` | Alias route ensuring `/vault` never 404s |
| `/forge` | `src/app/forge/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` + server auth redirect) | Creator Forge & **5-Room Episodic Pre-Production OS, Eye of Odin, ComfyUI GPU Bridge & Endgame Finishing Suite** (`Season Arc`, `World Vault`, `Shot Sequencer` + Keyframe Blocking Canvas, `Finishing Timeline + Craft Proof Slider + .otio/.xml/.edl NLE Export`, and `Compile Show Bible & USCO`; `28 kB` route / `227 kB` First Load JS) |
| `/studio` | `src/app/studio/page.tsx` | Protected (`middleware.ts`) -> redirects `/forge` | Legacy alias redirecting cleanly to `/forge` |
| `/maker` | `src/app/maker/page.tsx` (+ `loading.tsx`) | Public Hub showcase + signed-in workspace | Maker Video & AI Toolkit Hub (`My Videos & Series`, `My AI Toolkit`, `Guild & Bounties`, and lazy-loaded **`Studio Bridge`** tab for roster availability & brief inbox; `36.3 kB` route / `235 kB` First Load JS) |
| `/curator` | `src/app/curator/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` fail-closed + `requireAdminContext()`) | Curator Console (Moderation Queue, People & Class Registry, **`Studio Briefs` Triage Desk**, `0003`–`0009` SQL copy helpers, Open-Canon Bounties KPI, Claim Ledger, Affiliate Telemetry; `59.7 kB` / `259 kB` First Load JS) |
| `/curator/concierge` | `src/app/curator/concierge/page.tsx` (+ `loading.tsx`) | Protected (`middleware.ts` fail-closed + `requireAdminContext()`) | Concierge Ingestion Studio (existing/new creator with class/level pre-assignment, 21 Fiction & Non-Fiction categories, multi-episode URL parser, ComfyUI PNG parser) |
| `/admin`, `/admin/concierge` | `src/app/admin/page.tsx`, `src/app/admin/concierge/page.tsx` | Protected (`middleware.ts`) -> redirects `/curator*` | Legacy aliases redirecting cleanly to `/curator` and `/curator/concierge` |
| `/claim/[token]` | `src/app/claim/[token]/page.tsx` (+ `loading.tsx`, `opengraph-image.tsx`, `twitter-image.tsx`) | Public token preview; authenticated `POST /api/claim` | 1-Click Creator Claim Engine (live `<SeriesTheater />` preview, Google OAuth claim banner, empty-profile/channel merge resolution, and zero-leakage invitation OG poster) |
| `/login` | `src/app/login/page.tsx` | Public | FableForge Passport sign-in/sign-up/magic-link + Google OAuth PKCE button |
| `/auth/callback` | `src/app/auth/callback/route.ts` | Public (`GET`) | Exchanges PKCE `code` via `exchangeCodeForSession`, validates relative `next` (default `/forge`), respects `x-forwarded-host` on Vercel production, falls back to `/login?error=auth_callback_failed` |
| `/privacy` | `src/app/privacy/page.tsx` | Public | Google OAuth Consent Screen Privacy Policy (`msheen.ameen@gmail.com`) |
| `/terms` | `src/app/terms/page.tsx` | Public | Google OAuth Consent Screen Terms of Service (`msheen.ameen@gmail.com`) |
| `/manifest.webmanifest` | `src/app/manifest.ts` | Public (static) | PWA Web App Manifest |
| `/opengraph-image`, `/twitter-image` | `src/app/opengraph-image.tsx`, `src/app/twitter-image.tsx` | Public (static Satori PNG) | Sitewide `1200x630` Warm Gallery exhibition social card |
| `/sitemap.xml` | `src/app/sitemap.ts` | Public (`force-dynamic`) | Programmatic XML sitemap emitting `/`, `/explore`, `/bounties`, `/bounties/*`, `/roster`, `/creator/*/pitch`, `/privacy`, `/terms`, all 21 `/anthology/*` Fiction & Non-Fiction worlds, published `/series/*`, `/series/*/certificate`, and active `/creator/*` (strictly excludes `/curator`, `/admin`, `/forge`, `/studio`, `/maker`, `/claim`, `/library`, `/vault`, `/login`) |
| `/robots.txt` | `src/app/robots.ts` | Public (static) | Allows `/` and `/api/badge/`; disallows `/curator`, `/admin`, `/claim`, `/forge`, `/studio`, `/maker`, `/library`, `/vault`, `/api/curator/`, `/api/admin/`, `/api/studio/`, `/api/studio-bridge/`, `/api/forge/`, `/api/maker/`, `/api/progression/`, `/api/claim`, `/auth/`; declares `Sitemap` |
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
| `/api/forge/workspace` | `src/app/api/forge/workspace/route.ts` | `GET` | Authenticated series owner or Curator via `authorizeForgeSeriesAccess()` (`401`/`403`/`404`); parallel `Promise.all` fetch of `forge_world_assets`, `forge_episode_plans`, `forge_shot_cards`, `episodes`, `show_bibles`; seeds pre-`0005` plans from existing `episodes` |
| `/api/forge/world-assets` | `src/app/api/forge/world-assets/route.ts` | `POST`, `PATCH`, `DELETE` | Authenticated series owner (`authorizeForgeSeriesAccess()`); enforces Lv. 1 Apprentice single-character card cap; pre-`0005` returns HTTP `200 { persistedToServer: false, migration0005Required: true }` |
| `/api/forge/episode-plans` | `src/app/api/forge/episode-plans/route.ts` | `POST`, `PUT`, `DELETE` | Authenticated series owner; supports `seed_season_arc` (6/10/12 episodes for Lv. 2+) & single episode plan upsert; pre-`0005` `localStorage` resilience |
| `/api/forge/shots` | `src/app/api/forge/shots/route.ts` | `POST`, `PUT`, `DELETE` | Authenticated series owner + cross-series IDOR `verifyEpisodePlanBelongsToSeries()` (`403`); enforces `<= 6` shot cap for Lv. 1 Guided Mode; atomic `1..N` batch replacement; pre-`0005` fallback |
| `/api/forge/compile-bible` | `src/app/api/forge/compile-bible/route.ts` | `POST` | Authenticated series owner + `canUseAdvancedForge` (`403` for Lv. 1); compiles World Vault + Beat Board + Shots + Winning Take curation notes directly into existing `public.show_bibles` (`0001`), sets `usco_human_authorship_verified`, and invalidates catalog tags |
| `/api/forge/odin` | `src/app/api/forge/odin/route.ts` | `POST` | Series-authorized (`authorizeForgeSeriesAccess()`), per-user `15/min` LLM limiter; resolves `x-ff-byok-key` -> `encrypted_cloud` -> server `GEMINI_API_KEY` -> instant deterministic fallback across `scene_expansion`, `platform_routing`, `continuity_audit`, `dialect_compile`; logs to `forge_odin_directives` pre-`0006`-safely |
| `/api/forge/takes` | `src/app/api/forge/takes/route.ts` | `GET`, `POST`, `PATCH`, `DELETE` | Series-authorized Take Bin ledger (`launchpad`, `byok_api`, `manual_embed`); handles `action: 'promote_winning_take'` (sets winning take, records human `selection_rationale`, locks shot `render_status = 'locked'`); pre-`0006` HTTP `200` local fallback |
| `/api/forge/render` | `src/app/api/forge/render/route.ts` | `POST` | Series-authorized + `canUseAdvancedForge` (`403` for Lv. 1); stateless anti-SSRF BYOK proxy forwarding exclusively via `validateAllowedUpstreamUrl()` to `gemini_veo`, `fal_ai`, `higgsfield`, `runway` with `redactSecrets()` |
| `/api/forge/render/status` | `src/app/api/forge/render/status/route.ts` | `POST` | Series-authorized + `canUseAdvancedForge`; validates poll URL against exact per-provider allowlisted HTTPS origins, updates queued take status + temporary external `preview_video_url` + 48h `preview_expires_at` without storing video bytes |
| `/api/forge/xray` | `src/app/api/forge/xray/route.ts` | `GET`, `PUT` | Public `GET ?seriesId=<uuid>` for published series (owner/curator for drafts, pre-`0007` returns `{ cues: [], schema0007Applied: false }`); fail-closed auth-first `PUT` (`401` before body parse -> `authorizeForgeSeriesAccess()`) upserting `episode_xray_cues` & revalidating `CACHE_TAGS.SERIES` |
| `/api/forge/finishing` | `src/app/api/forge/finishing/route.ts` | `GET`, `PUT` | Auth-first fail-closed (`401` before UUID/JSON parse) + series & episode plan ownership verification; clamps LUT params, bounds vector canvas annotations (`<= 32`, `0..1`), validates `room_tone_url`, upserts `forge_finishing_profiles`, and degrades gracefully pre-`0008` |
| `/api/forge/craft-comparisons` | `src/app/api/forge/craft-comparisons/route.ts` | `GET`, `POST`, `DELETE` | Public `GET` on published series (owner/curator on drafts, pre-`0008` returns `{ comparisons: [], schema0008Applied: false }`); auth-first fail-closed `POST`/`DELETE` (`401`) + Lv. 2+ Advanced Forge gating (`403` for Lv. 1), validates both image URLs via `isSafeExternalHttpUrl()`, revalidates `/series/[slug]` & `/series/[slug]/certificate` |
| `/api/maker/byok` | `src/app/api/maker/byok/route.ts` | `GET`, `POST`, `DELETE` | Authenticated user required (`401`); manages `device_only` hints or AES-256-GCM `encrypted_cloud` metadata (`BYOK_ENCRYPTION_SECRET`); never echoes ciphertext or plaintext keys |
| `/api/maker/comfy-workflows` | `src/app/api/maker/comfy-workflows/route.ts` | `GET`, `POST`, `DELETE` | Authenticated user required (`401` fail-closed); validates ComfyUI API JSON node bindings via `detectComfyApiNodeBindings()`, persists per-user templates (`maker_comfy_workflows`), and degrades cleanly pre-`0007` (`persistedToServer: false, migration0007Required: true`) |
| `/api/curator/profiles` | `src/app/api/curator/profiles/route.ts` | `GET`, `PATCH` | Curator `requireAdminContext()` required; merges `auth.users` & `public.creators`, bootstraps missing creator rows, governs `profile_class`/`maker_level`/`maker_badge_active`/`maker_criteria_exempt`/`studio_bridge_eligible`/`tier`/`curator_notes` (`503` guidance if `0003` not applied) |
| `/api/curator/briefs` | `src/app/api/curator/briefs/route.ts` | `GET`, `PATCH` | Curator `requireAdminContext()` required; lists all `studio_project_briefs` enriched with target creator handle/name, triages status/assignment/notes, and enforces director assignment on `dispatched_to_maker` (`schema0009Applied: false` pre-`0009`) |
| `/api/studio-bridge/roster` | `src/app/api/studio-bridge/roster/route.ts` | `GET`, `PUT` | Public `GET` roster snapshot (`?mine=1` requires auth); auth-first `PUT` enforces `isCurator \|\| capabilities.isStudioBridgeEligible` (`403`), IDOR-checks `flagship_series_id` / `reel_episode_id`, upserts `studio_roster_profiles`, revalidates `CACHE_TAGS.ROSTER` & pitch paths |
| `/api/studio-bridge/briefs` | `src/app/api/studio-bridge/briefs/route.ts` | `POST`, `GET`, `PATCH` | Public `POST` anti-spam brief intake (honeypot + `<1.2s` timing + `5/10m` IP limiter, `FF-BRIEF-YYYY-XXXX`); auth-first eligible-Maker `GET` (full email on direct dispatched briefs, `maskWorkEmail` on `open_guild_board`) & `PATCH` response notes |
| `/api/admin/series/[id]` | `src/app/api/admin/series/[id]/route.ts` | `PATCH` | Curator `ADMIN_EMAILS` + `SUPABASE_SERVICE_ROLE_KEY` via `requireAdminContext()`; toggles `is_published`, `is_featured`, `usco_human_authorship_verified` (`usco_verified`) and revalidates pages |
| `/api/admin/tokens` | `src/app/api/admin/tokens/route.ts` | `POST` | Curator `requireAdminContext()`; mints/rotates UUID token in `creator_claim_tokens` (`onConflict: 'creator_id'`, 1–90 day expiry) and returns canonical `/claim/[token]` URL |
| `/api/admin/concierge` | `src/app/api/admin/concierge/route.ts` | `POST` | Curator `requireAdminContext()`; validates creator (with optional `0003` class/level defaults), series, external video embeds, Show Bible, performs rollback cleanup, and optionally mints claim token |
| `/api/claim` | `src/app/api/claim/route.ts` | `POST` | Authenticated user (`getUser()`) + `createAdminClient()`; atomically redeems `creator_claim_tokens` (`direct_claim`, `replace_empty_profile`, `409 existing_creator_conflict`, `transfer_series_to_existing`) |
| `/api/bounties` | `src/app/api/bounties/route.ts` | `GET`, `POST` | Public `GET` via `getCachedOpenCanonBounties()` (status/genre/ratio filters + fallback); `POST` requires Curator or badged Maker Lv. 4–5 (`403` otherwise); `503` guidance if pre-`0004` |
| `/api/bounties/[id]/submit` | `src/app/api/bounties/[id]/submit/route.ts` | `POST` | Authenticated user required (`401`); validates external video via `parseVideoUrl()`, auto-bootstraps Lv. 1 Apprentice creator row if missing, upserts `canon_bounty_submissions` |
| `/api/bounties/[id]/review` | `src/app/api/bounties/[id]/review/route.ts` | `POST` | Curator or bounty host owner (`403` otherwise); marks `shortlisted`/`accepted_canon`/`archived`, optionally appends winning scene as Season 1 episode, and promotes submitter to Maker Lv. 2 Artisan |
| `/api/maker/toolkit` | `src/app/api/maker/toolkit/route.ts` | `GET`, `POST`, `DELETE` | Authenticated user required (`401`); manages personal `maker_toolkit_items` with safe `isMissingSchemaError()` client `localStorage` fallback pre-`0004` |
| `/api/progression/claim` | `src/app/api/progression/claim/route.ts` | `POST` | Authenticated user required (`401`); recalculates `computeGuildProgression()` strictly server-side from DB counts and promotes up to Lv. 4 Auteur (Lv. 5 Master reserved for Curator) |
| `/api/badge/[slug]` | `src/app/api/badge/[slug]/route.ts` | `GET`, `HEAD` | Public archival SVG shield (`image/svg+xml`, editorial sans typography) computing `FF-PROV-1.0` SHA-256 hash & `X-FableForge-*` provenance headers (`404` fallback SVG if missing) |

### Middleware (`src/middleware.ts`)
- **Zero-Network Fast Paths:**
  - **Fast-Path A (`!hasSupabaseCookie`):** Skips Supabase Auth network calls completely when no `sb-*` cookie exists — returns `NextResponse.next()` in `~0ms` on public routes and redirects directly to `/login?next=<path>` on protected routes.
  - **Fast-Path B (Prefetch Pass-Through):** Skips auth refresh on public router prefetch requests (`purpose: 'prefetch'` or `next-router-prefetch: '1'`) so 5-tab prefetching runs cleanly without redundant RPC traffic.
- **Crawler & Social Poster Bypass:** Early fast-return (plus negative lookahead in `config.matcher`) skips auth session refresh on `/sitemap.xml`, `/robots.txt`, `/api/badge/*`, `*/opengraph-image*`, and `*/twitter-image*`.
- **Protected Routes:** Redirects unauthenticated visitors on `/forge`, `/studio`, `/library`, `/vault`, `/curator`, and `/admin` to `/login?next=<path>`. Enforces fail-closed `ADMIN_EMAILS` redirection on `/curator*` and `/admin*` for signed-in users (including when `ADMIN_EMAILS` is unset); keeps `/maker`, `/bounties*`, and `/claim/*` publicly accessible.
- **Explicit Exclusions in `config.matcher`:** `/((?!_next/static|_next/image|favicon\.ico|sw\.js|manifest\.webmanifest|sitemap\.xml|robots\.txt|api/badge/|icons/|icon|apple-icon|privacy|terms|auth/|.*(?:opengraph-image|twitter-image).*|.*\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)` — guarantees middleware never intercepts PWA assets, sitemaps, crawlers, legal pages (`/privacy`, `/terms`), or OAuth callback routes (`/auth/*`).

### PWA Setup Inventory
- **Manifest (`src/app/manifest.ts`):** `id: '/'`, `name: 'FableForge'`, `short_name: 'FableForge'`, `start_url: '/'`, `scope: '/'`, `display: 'standalone'`, `background_color: '#F6F4EF'`, `theme_color: '#F6F4EF'`. Registers three `image/png` icons: `/icons/icon-192.png` (`192x192`, `any`), `/icons/icon-512.png` (`512x512`, `any`), and `/icons/icon-maskable-512.png` (`512x512`, `maskable`).
- **Service Worker (`public/sw.js`):** Cache name `fableforge-shell-v6`; precaches `/icons/icon-192.png`, `/icons/icon-512.png`, and `/icons/icon-maskable-512.png`. Active `fetch` handler passes straight through for Next.js `_rsc` flight/prefetch requests (`_rsc`, `RSC: 1`, `Next-Router-Prefetch: 1`), cross-origin requests, `/api/*`, `/auth/*`, `/login`, `/curator*`, `/forge*`, `/sitemap.xml`, `/robots.txt`, `*opengraph-image*`, and `*twitter-image*`; uses cache-first for `/_next/static/` and `/icons/`.
- **Install Banner (`src/components/pwa/PwaRegistrar.tsx`):** Registers `/sw.js`, captures `beforeinstallprompt` to render a dismissible Warm Gallery mobile `"Install App"` pill above the bottom capsule, and provides an iOS Safari `"Add to Home Screen"` fallback hint.
- **Raster PNG Icons (`public/icons/`):** Verified RGBA PNG files (`icon-192.png` `192x192`, `icon-512.png` `512x512`, `icon-maskable-512.png` `512x512`), plus SVG originals (`icon-192.svg`, `icon-512.svg`).

### Shared Libraries & Core UI Modules
- **Core Libraries (`src/lib/`):**
  - `src/lib/types/phase8-finishing-nle.types.ts` — Strict zero-`any` contracts for `KeyframeCanvasModal`, `FinishingTimelineRoom`, `CraftComparisonSlider`, `CraftProofManager`, `/api/forge/finishing`, and `/api/forge/craft-comparisons`.
  - `src/lib/forge/finishing-look-engine.ts` & `nle-exporter.ts` — Pure LUT/CSS filter calculator, WebAudio procedural room-tone metadata, normalized vector-to-prompt mapper (`[Blocking: ...]`), `MIGRATION_0008_SQL`, and deterministic OpenTimelineIO (`.otio` `Timeline.1`), XML-escaped FCP7/Resolve (`xmeml v4`), and CMX 3600 (`.edl`) exporters.
  - `src/lib/storage/finishing-storage.ts` — SSR-safe `localStorage` fallback backing pre-`0008` `ForgeFinishingProfile` decisions/vectors and `SeriesCraftComparison[]` sliders.
  - `src/lib/types/phase7-comfy-xray.types.ts` — Strict zero-`any` contracts & locked prop interfaces for `ComfyBridgeModal`, `ShotTakeBinDrawerExtendedProps`, `XRayStageOverlayBar`, `/api/forge/xray`, and `/api/maker/comfy-workflows`.
  - `src/lib/forge/comfy-bridge-protocol.ts` & `use-comfy-local-bridge.ts` — Loopback/`https` tunnel validator, deterministic API-graph injector (`CLIPTextEncode`/`KSampler`/`EmptyLatentImage` + `{{FF_*}}` tokens + SHA-256 workflow digest), starter graphs, and strictly browser-side `127.0.0.1:8188` HTTP/WebSocket hook (`useComfyLocalBridge`).
  - `src/lib/xray/timeline-cue-engine.ts` & `src/lib/storage/comfy-bridge-storage.ts` — 3-tier Live X-Ray resolver (`database_0007` -> `prompt_ledger_timed` -> `prompt_ledger_sliced`), binary-search cue matcher, `MIGRATION_0007_SQL`, and browser Comfy endpoint/template storage.
  - `src/lib/types/phase6-odin-bridge.types.ts` — Locked zero-`any` contracts for Eye of Odin, 7-Platform Dialects, BYOK Key Vault, Render Proxy, and Take Bin UI.
  - `src/lib/forge/odin-platform-registry.ts` & `odin-continuity-auditor.ts` — Deterministic platform recommender (`recommendPlatformForShot`), native syntax compiler (`compilePlatformDialectPacket`), 100-pt continuity watchdog (`auditWorkspaceContinuity`), heuristic beat expander, and `MIGRATION_0006_SQL`.
  - `src/lib/forge/byok-crypto.ts` & `src/lib/storage/byok-vault.ts` — Server anti-SSRF origin allowlist (`ALLOWED_UPSTREAM_HOSTS`), AES-256-GCM key cipher (`BYOK_ENCRYPTION_SECRET`), `redactSecrets()`, and browser `Device-Only Vault` + pre-`0006` local take storage.
  - `src/lib/types/phase5-episodic-forge.types.ts` — Shared zero-`any` contracts & locked sub-component props for Phase 5 Episodic Forge Production OS.
  - `src/lib/forge/script-breakdown.ts` & `bible-compiler.ts` — Pure screenplay-to-shot parser (`parseScriptToShotDrafts`), pacing estimator, multi-model prompt assembler (`assembleMasterShotPrompt`), Show Bible compiler (`compileForgeWorkspaceToShowBible`), and `MIGRATION_0005_SQL`.
  - `src/lib/forge/ownership.ts` — Server-only series/episode ownership verification & payload sanitizers for `/api/forge/*`.
  - `src/lib/storage/forge-draft-storage.ts` — SSR-safe `localStorage` draft backup (`fableforge_forge_os_v1_<seriesId>`) and Open-Canon Bounty handoff storage (`fableforge_bounty_kit_handoff_v1`).
  - `src/lib/cache/tags.ts` — Canonical server cache tags (`ff-feed`, `ff-explore`, `ff-bounties`, `ff-series`, `ff-creators`) and `revalidateCatalogTags()`.
  - `src/lib/progression/guild-progression.ts` — Deterministic 5-level Apprentice -> Master XP calculator (`computeGuildProgression()`), `FALLBACK_SHOWCASE_BOUNTIES`, and `MIGRATION_0004_SQL`.
  - `src/lib/types/phase4-bounties-maker.types.ts` — Zero-`any` contracts for Maker Hub (`/maker`), AI Toolkit Bench, Open-Canon Bounties (`/bounties*`), and Progression Engine.
  - `src/lib/constants/classes.ts` — Collector/Patron & 5-level Maker (`Apprentice`..`Master`) governance helpers, `resolveForgeCapabilities()`, `normalizeCreatorClassState()`, and `MIGRATION_0003_SQL`.
  - `src/lib/constants/genres.ts` — 21 grouped Fiction & Cinema (`10`) + Non-Fiction & Craft (`11`) taxonomy (`GENRE_GROUPS`, `GENRES`, `GENRE_BY_SLUG`).
  - `src/lib/types/phase3-class-curator.types.ts` — Zero-`any` contracts for Curator Console (`/curator`, `/api/curator/profiles`) & Maker Passport (`/maker`).
  - `src/lib/provenance/fingerprint.ts` — Universal pure-TS FIPS 180-4 `sha256Hex()`, `canonicalizeForHash()`, `computeShowBibleProvenance()`, and `buildHeadlessProvenanceSnippets()` (`FF-PROV-1.0`).
  - `src/lib/seo/og-theme.tsx` — Canonical `getCanonicalSiteOrigin()` and Satori pure-flex Warm Gallery poster primitives (`OgGalleryCanvas`, `OgBrandHeader`, `OgPill`, `OgProvenanceSeal`, `OgFilmstripFooter`).
  - `src/lib/seo/json-ld.ts` — Escaped `serializeJsonLd()`, `buildSeriesPageJsonLd()`, `buildCreatorProfileJsonLd()`, and `buildAnthologyCollectionJsonLd()`.
  - `src/lib/auth/admin-guard.ts` — Server-only `parseAdminEmails()`, `isUserAdmin()`, `requireAdminContext()`, and `resolveCanonicalOrigin()`.
  - `src/lib/types/phase1-admin-claim.types.ts` — Shared zero-`any` contracts for Control Room, Concierge Studio, and Creator Claim Engine.
  - `src/lib/data/queries.ts` — React `cache()` request-scoped `getCurrentUserContext()` + `unstable_cache` (`revalidate: 45`) cookie-free public catalog loaders (`getCachedPublicFeedCatalog`, `getCachedExploreCatalog`, `getCachedOpenCanonBounties`) with graceful `0002`, `0003`, & `0004` migration fallbacks.
  - `src/lib/types/database.types.ts` — Strict domain interfaces and `normalizeShowBible()`.
  - `src/lib/comfy-png-parser.ts` — Browser-side `ArrayBuffer` PNG `tEXt`/`iTXt` parser extracting ComfyUI (`prompt`/`workflow`) and Automatic1111/Forge (`parameters`) prompts, negative prompts, seed, sampler, CFG, and model name.
  - `src/lib/video/providers.ts` — `parseVideoUrl()`, `getEpisodeThumbnailUrl()`, `getPreviewEmbedUrl()`, `slugifyTitle()`, `sanitizeHandle()`, `formatDuration()`, `isSafeExternalHttpUrl()`.
  - `src/lib/storage/vault-storage.ts` & `src/lib/storage/watch-progress.ts` — Client-side `localStorage` stores for custom Vault shelves (`Watch After Shift`), saved episodes, saved prompt stacks, craft endorsements, and continue-watching resume queues.
  - `src/lib/supabase/` (`client.ts`, `server.ts`, `admin.ts`, `errors.ts`) — SSR/browser auth clients, server-only admin client, and `isMissingTableError()` / `isMissingColumnError()` / `isMissingSchemaError()` helpers.
  - `src/lib/affiliate-config.ts` — Tool partner redirects and slug registry.
- **Core Components (`src/components/`):**
  - Navigation: `layout/MobileBottomNav.tsx` (5-tab capsule with `<16ms` optimistic pointer highlights & GPU `translate3d` sliding pill), `nav/NavTabIcons.tsx` (5 uniform dual-state solid-fill `#191817` active / `1.75px` outline SVG icons), `nav/DesktopHeader.tsx` (desktop links + direct `Bounties` & `Curator` pills + `<TopRouteProgress />`).
  - Maker Hub & Class UI: `maker/ClassBadgePill.tsx`, `maker/MakerPassportView.tsx` (`My Videos & Series` default tab + `My AI Toolkit` + `Guild & Bounties`), `maker/MakerToolkitBench.tsx`, `maker/MakerSettingsDrawer.tsx`.
  - Open-Canon Bounties: `bounties/BountyArenaDirectory.tsx`, `bounties/BountyDetailWorkspace.tsx`.
  - Home Feed: `feed/InstaFeedStream.tsx`, `feed/FeedVideoCard.tsx`.
  - Theater & Show Bible: `theater/SeriesTheater.tsx`, `theater/XRayStageOverlayBar.tsx`, `theater/CertificatePrintActions.tsx`, `player/SequentialPlayer.tsx` (YouTube/Vimeo live timecode & click-to-seek telemetry), `player/AspectRatioFrame.tsx`, `showbible/ShowBibleTabs.tsx` (live `LIVE NOW` shot highlight, clickable timecode jump, `Auto-Follow`, and USCO Raw vs. Human Craft Comparison showcase), `showbible/CraftComparisonSlider.tsx` (pointer/touch/keyboard `role="slider"` before/after widget), `showbible/HeadlessBadgeModal.tsx`.
  - Channel & Explore: `creator/CreatorChannelView.tsx`, `explore/ExploreDirectory.tsx`.
  - Vault, Forge & Auth: `library/LibraryVault.tsx`, `studio/StudioWorkspace.tsx` (lazy-loads `studio/forge/ForgeProductionWorkbench.tsx`, `SeasonBeatBoard.tsx`, `WorldVaultPanel.tsx`, `ShotSequencerRoom.tsx`, `AnimaticPreviewModal.tsx`, `odin/{EyeOfOdinDrawer,OdinDialectInspectorModal,OdinIrisIcon}.tsx`, `bridge/{ShotPlatformBridgeBar,ShotTakeBinDrawer}.tsx`, `comfy/ComfyBridgeModal.tsx`, `finishing/{KeyframeCanvasModal,FinishingTimelineRoom,CraftProofManager}.tsx`, and `maker/ByokProviderVaultModal.tsx`), `studio/EpisodeManager.tsx`, `studio/SeriesFormModal.tsx`, `studio/ShowBibleDrawer.tsx`, `auth/LoginForm.tsx`.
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

### Migration `supabase/migrations/0003_class_system_and_curator_controls.sql` *(LIVE in Supabase Postgres)*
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

### Migration `supabase/migrations/0004_maker_hub_and_canon_bounties.sql` *(LIVE in Supabase Postgres)*
Additive, idempotent migration introducing the **Maker AI Toolkit & Open-Canon Bounty Arena**:

1. **`public.maker_toolkit_items`** — `id` (UUID PK), `user_id` (FK `auth.users`), `creator_id` (nullable FK `creators`), `tool_name`, `category` (`'video_model' | 'image_model' | 'audio_voice' | 'editing_nle' | 'lora_checkpoint' | 'prompt_preset'`), `tool_slug`, `external_url`, `preset_notes`, `is_pinned` (bool), `created_at`.
   - RLS: Public `SELECT` when `is_pinned = true`; owner `ALL` (`auth.uid() = user_id`).
2. **`public.canon_bounties`** — `id` (UUID PK), `slug` (unique `^[a-z0-9-]{3,90}$`), `host_creator_id` (FK `creators`), `series_id` (nullable FK `series`), `title`, `prompt_brief`, `world_rules_markdown`, `locked_character_seeds` (JSONB), `required_aspect_ratio`, `genre_tag`, `target_duration_seconds` (`10..600`), `xp_reward` (`25..1000`), `grants_artisan_badge` (bool), `status` (`'open' | 'judging' | 'closed'`), `deadline_at`, `created_at`.
   - RLS: Public `SELECT`; host creator `INSERT`/`UPDATE`/`DELETE`.
3. **`public.canon_bounty_submissions`** — `id` (UUID PK), `bounty_id` (FK `canon_bounties`), `submitter_user_id` (FK `auth.users`), `submitter_creator_id` (FK `creators`), `title`, `director_notes`, `video_provider` (`'youtube' | 'vimeo' | 'bunny_stream'`), `video_external_id`, `aspect_ratio`, `duration_seconds`, `tools_used` (`TEXT[]`), `status` (`'submitted' | 'shortlisted' | 'accepted_canon' | 'archived'`), `feedback_notes`, `promoted_episode_id` (nullable FK `episodes`), `created_at`, `UNIQUE(bounty_id, submitter_user_id)`.
   - RLS: Public `SELECT`; submitter `INSERT` and pending `UPDATE`/`DELETE`; bounty host creator `UPDATE`.
4. **Starter Seeds & Pre-`0004` Resilience:** Seeds `sector-9-interrogation-vignette` and `orbital-archive-micro-doc` idempotently (`ON CONFLICT (slug) DO NOTHING`); all Phase 4 routes catch `isMissingSchemaError()` cleanly so `/bounties`, `/bounties/[slug]`, `/explore`, and `/maker` fall back to `FALLBACK_SHOWCASE_BOUNTIES` and `localStorage` (`fableforge_maker_toolkit_v1`), while `/curator` surfaces a 1-click **"Copy 0004 SQL (Toolkit & Bounties)"** button.

### Migration `supabase/migrations/0005_episodic_forge_world_vault.sql` *(LIVE in Supabase Postgres)*
Additive, idempotent migration introducing the **Episodic Forge Pre-Production OS & Persistent World Vault**:

1. **`public.forge_world_assets`** — `id` (UUID PK), `series_id` (FK `series`), `creator_id` (FK `creators`), `asset_type` (`'character' | 'location' | 'prop' | 'lens_lut' | 'sound_motif'`), `name`, `role_tag`, `visual_prompt`, `negative_prompt`, `seed_lock`, `model_checkpoint`, `lora_hash`, `voice_profile`, `reference_image_url`, `state_variants` (JSONB episode/wardrobe deltas), `camera_lut_rules` (JSONB optical/grain/LUT locks), `sort_order`, timestamps. Index `idx_forge_world_assets_series`.
2. **`public.forge_episode_plans`** — `id` (UUID PK), `series_id` (FK `series`), `linked_episode_id` (nullable FK `episodes`), `season_number`, `episode_number`, `title`, `status` (`'concept' | 'scripted' | 'boarding' | 'rendering' | 'published'`), `logline_beat`, `a_plot_beat`, `b_plot_beat`, `cliffhanger_hook`, `continuity_notes`, `script_markdown`, `target_duration_seconds` (`15..3600`), `target_aspect_ratio`, timestamps, `UNIQUE(series_id, season_number, episode_number)`. Index `idx_forge_episode_plans_series`.
3. **`public.forge_shot_cards`** — `id` (UUID PK), `episode_plan_id` (FK `forge_episode_plans`), `series_id` (FK `series`), `shot_number`, `scene_slugline`, `shot_type`, `camera_motion`, `aspect_ratio`, `duration_seconds` (`0.5..120.0`), `target_model`, `visual_prompt`, `negative_prompt`, `seed_used`, `sampler_cfg`, `dialogue_line`, `speaker_name`, `sfx_ambient_note`, `first_frame_url`, `last_frame_url`, `links_from_prev_end_frame` (bool), `character_asset_ids` (`UUID[]`), `wardrobe_variant_label`, `location_asset_id` (FK `forge_world_assets`), `lens_asset_id` (FK `forge_world_assets`), `human_craft_note`, `render_status` (`'planned' | 'keyframed' | 'rendered' | 'locked'`), timestamps, `UNIQUE(episode_plan_id, shot_number)`. Indexes on `(episode_plan_id, shot_number)` and `(series_id)`.
4. **Owner RLS & Pre-`0005` Resilience:** Explicit `FOR ALL` RLS policies verify caller owns `series_id -> creators.auth_user_id = auth.uid()`. All `/api/forge/*` routes catch `isMissingSchemaError()` (`42P01`, `42703`, `PGRST204`, `PGRST205`), returning HTTP `200 { persistedToServer: false, migration0005Required: true }` while `forge-draft-storage.ts` saves locally and `/curator` renders a 1-click **"Copy 0005 SQL (Forge Production OS)"** button.

### Migration `supabase/migrations/0006_eye_of_odin_and_take_bin.sql` *(LIVE in Supabase Postgres)*
Additive, idempotent migration introducing **Eye of Odin AI Directives, Per-Shot Take Bin & BYOK Key Vault Metadata**:

1. **`public.forge_shot_takes`** — `id` (UUID PK), `shot_card_id` (nullable FK `forge_shot_cards`), `series_id` (FK `series`), `episode_plan_id` (nullable FK `forge_episode_plans`), `take_number` (`1..50`), `platform_slug`, `execution_mode` (`'launchpad' | 'byok_api' | 'manual_embed'`), `compiled_prompt`, `dialect_payload` (JSONB), `provider_job_id`, `provider_status_url`, `status` (`'awaiting_external' | 'queued' | 'rendering' | 'succeeded' | 'failed'`), `preview_video_url` (temporary external only), `preview_expires_at`, `embed_provider` (`NULL | 'youtube' | 'vimeo' | 'bunny_stream'`), `embed_external_id`, `duration_seconds`, `estimated_cost_usd`, `is_winning_take` (bool), `selection_rationale` (USCO selection proof), `error_message`, timestamps. Owner `FOR ALL` RLS via `series_id`.
2. **`public.forge_odin_directives`** — `id` (UUID PK), `series_id` (FK `series`), `episode_plan_id` (nullable FK `forge_episode_plans`), `directive_mode` (`'scene_expansion' | 'platform_routing' | 'continuity_audit' | 'dialect_compile'`), `engine_source` (`'heuristic' | 'gemini_server' | 'byok_llm'`), `summary_headline`, `directive_payload` (JSONB), `created_at`. Owner `FOR ALL` RLS via `series_id`.
3. **`public.maker_provider_connections`** — `id` (UUID PK), `user_id` (FK `auth.users`), `provider` (`'gemini_veo' | 'higgsfield' | 'fal_ai' | 'runway' | 'openrouter' | 'openai'`), `storage_mode` (`'device_only' | 'encrypted_cloud'`), `key_hint`, `encrypted_key_ciphertext` (AES-256-GCM only when `BYOK_ENCRYPTION_SECRET` set), `is_active`, `last_verified_at`, timestamps, `UNIQUE(user_id, provider)`. Owner `FOR ALL` RLS (`auth.uid() = user_id`).
4. **Zero-Downtime Resilience:** Every `/api/forge/{odin,takes,render*}` and `/api/maker/byok` query catches `isMissingSchemaError()` (`42P01`/`42703`/`PGRST204`/`PGRST205`), returning HTTP `200` pre-`0006` fallback states while `byok-vault.ts` persists takes and BYOK keys locally and `/curator` renders a 1-click **"Copy 0006 SQL (Eye of Odin & Take Bin)"** button.

### Migration `supabase/migrations/0007_comfy_bridge_and_xray_sync.sql` *(LIVE in Supabase Postgres)*
Additive, idempotent migration introducing **Local ComfyUI Workflow Templates & Live Timestamp X-Ray Cues**:

1. **`public.episode_xray_cues`** — `id` (UUID PK), `series_id` (FK `series`), `episode_id` (nullable FK `episodes`), `episode_number`, `shot_number`, `start_seconds`, `end_seconds`, `scene_slugline`, `shot_type`, `camera_motion`, `tool_slug`, `model_label`, `prompt_summary`, `negative_prompt`, `seed_lock`, `character_names` (`TEXT[]`), `human_craft_note`, `provenance_hash`, timestamps, `UNIQUE(series_id, episode_number, shot_number)`. Indexes on `(series_id, episode_number, start_seconds)` and `(episode_id, start_seconds)`. RLS: Public `SELECT` on published series; owner `FOR ALL`.
2. **`public.maker_comfy_workflows`** — `id` (UUID PK), `user_id` (FK `auth.users`), `name`, `workflow_kind` (`'txt2img_keyframe' | 'img2vid_motion' | 'custom_api_graph'`), `description`, `api_graph_json` (JSONB), `node_bindings` (JSONB), `preferred_checkpoint`, `gpu_label`, timestamps. Owner `FOR ALL` RLS (`auth.uid() = user_id`).
3. **Zero-Downtime Resilience & Read-Only Fallback:** All `episode_xray_cues` & `maker_comfy_workflows` queries catch `isMissingSchemaError()`; Show Bible compilation embeds shot timings in `public.show_bibles.prompt_ledger` (`0001`), `timeline-cue-engine.ts` falls back to timed/sliced `prompt_ledger` entries (`database_0007` -> `prompt_ledger_timed` -> `prompt_ledger_sliced`), `/api/forge/xray` & `/api/maker/comfy-workflows` return HTTP `200` pre-`0007` fallback payloads, `comfy-bridge-storage.ts` persists workflows locally, and `/curator` renders a 1-click **"Copy 0007 SQL (ComfyUI Bridge & Live X-Ray)"** button.

### Migration `supabase/migrations/0008_finishing_suite_and_craft_proof.sql` *(LIVE in Supabase Postgres)*
Additive, idempotent migration introducing the **Endgame Finishing Suite & Raw Gen vs. Human Craft Visual Authorship Proof**:

1. **`public.forge_finishing_profiles`** — `id` (UUID PK), `series_id` (FK `series`), `episode_plan_id` (FK `forge_episode_plans`), `fps` (`24 | 25 | 30`), `look_preset_slug`, `lut_parameters` (JSONB), `room_tone_preset`, `room_tone_url`, `leitmotif_notes`, `shot_edit_decisions` (JSONB holding trim in/out, `-3..+3s` J/L-cut audio offsets, transitions, and `<= 32` normalized framing/blocking vector shapes), timestamps, `UNIQUE(series_id, episode_plan_id)`. Index on `(series_id, episode_plan_id)`. Owner `FOR ALL` RLS.
2. **`public.series_craft_comparisons`** — `id` (UUID PK), `series_id` (FK `series`), `episode_number`, `shot_number`, `title`, `raw_gen_image_url`, `crafted_final_image_url`, `craft_categories` (`TEXT[]`), `human_delta_note`, `manual_minutes_logged` (`1..2000`), `model_used`, `sort_order`, `created_at`. Index on `(series_id, sort_order, created_at DESC)`. Public `SELECT` on published series; owner `FOR ALL` RLS.
3. **Zero-Downtime Resilience & Show Bible Fallback:** `/api/forge/{finishing,craft-comparisons}` catch `isMissingSchemaError()` returning HTTP `200` pre-`0008` fallback states while `finishing-storage.ts` persists locally, `compile-bible` embeds `craft_comparisons` + `finishing_look_summary` inside `public.show_bibles.human_authorship_log` JSONB (`0001`), `ShowBibleTabs.tsx` & `/series/[slug]/certificate` read from either `0008` rows or `human_authorship_log`, and `/curator` renders a 1-click **"Copy 0008 SQL (Finishing Suite & Craft Proof)"** button.

### Migration `supabase/migrations/0009_studio_bridge_and_briefs.sql` *(Committed — Pending Manual Paste in Supabase SQL Editor)*
Additive, idempotent migration introducing the **"Clearance-First" Studio Bridge Hiring Roster & Agency Project Briefs**:

1. **`public.studio_roster_profiles`** — `id` (UUID PK), `creator_id` (unique FK `creators`), `headline`, `availability_status` (`'open_for_briefs' | 'limited_availability' | 'booked' | 'hidden'`), `day_rate_min_usd` (`100..50000`), `project_min_budget_usd` (`250..500000`), `turnaround_window`, `commercial_specialties` (`TEXT[]`), `verified_tool_stack` (`TEXT[]`), `flagship_series_id` (FK `series`), `reel_episode_id` (FK `episodes`), `location_timezone`, `deliverable_formats`, `offers_nle_stems`, `likeness_ip_clean_attested`, `eu_ai_act_art50_ready`, `pitch_bio_markdown`, `notable_credits`, `is_listed`, timestamps. Index `idx_studio_roster_listed_avail`. RLS: Public `SELECT` on listed, non-hidden eligible directors; owner `FOR ALL` (`auth.uid()` + eligibility).
2. **`public.studio_project_briefs`** — `id` (UUID PK), `reference_code` (unique `FF-BRIEF-YYYY-XXXX`), `target_creator_id` (FK `creators`), `submitter_user_id` (FK `auth.users`), `company_name`, `contact_name`, `work_email`, `company_website`, `project_title`, `project_category`, `brief_summary`, `deliverables_spec`, `preferred_tools`, `budget_band`, `timeline_window`, `requires_usco_dossier`, `requires_eu_art50_manifest`, `requires_nle_otio_stems`, `status` (`'pending_curator' | 'dispatched_to_maker' | 'open_guild_board' | 'in_discussion' | 'awarded' | 'declined' | 'spam_archived'`), `curator_triage_notes`, `maker_response_note`, timestamps. Indexes on `(status, created_at DESC)` and `(target_creator_id, status, created_at DESC)`. RLS: NO anonymous public `SELECT`; submitter or dispatched target Maker only; target Maker `UPDATE` while dispatched/in discussion.
3. **Showcase Seed & Pre-`0009` Resilience:** Marks `@neon_auteur` `studio_bridge_eligible = TRUE` and seeds starter roster profile linked to `chronicles-of-synthetica`. Pre-`0009`, `/roster` and `/creator/[handle]/pitch` synthesize live dossiers from eligible `creators` + `FALLBACK_STUDIO_ROSTER`, APIs degrade cleanly via `isMissingSchemaError()`, and `/curator` renders a 1-click **"Copy 0009 SQL (Studio Bridge & Briefs)"** button.

### Migration `supabase/migrations/0010_vault_reels_lore_pilots_and_digests.sql` *(Committed — Pending Manual Paste in Supabase SQL Editor)*
Additive, idempotent migration (zero FK dependency on `0009`) introducing **Cloud Vault Sync, Public Tastemaker Reels, Atomic Craft Endorsements, Structured Lore Q&A & Plot Polls, Storyboard Pre-Release Pilots, and Weekly *Hooked* Digests**:

1. **Additive Columns & RLS:** Adds `creators.digest_opt_in`, `episodes.{is_storyboard_pilot,storyboard_pilot_frames,pilot_room_tone,pilot_greenlight_count}` (preserving `0001` `video_provider`/`video_external_id` constraints via sentinel `FFPILOT0000`), `viewer_saved_stacks.viewer_user_id` + owner RLS, and `affiliate_clicks.attribution_source`.
2. **New Tables & Triggers:** `user_vault_shelves`, `user_vault_shelf_items`, `series_endorsements` (+ `sync_series_endorsement_counters` trigger), `episode_pilot_greenlights` (+ `sync_episode_pilot_greenlights` trigger), `series_lore_posts`, `series_plot_polls`, `series_plot_poll_votes` (1 vote/user unique constraint), `series_subscriptions` (zero public `SELECT` email privacy), and `notification_digest_logs`.
3. **Zero-Downtime Resilience:** Every query catches `isMissingSchemaError()` (`42P01`, `42703`, `PGRST204`, `PGRST205`); `/reels` falls back to `FALLBACK_TASTEMAKER_REELS`, `/library` preserves `localStorage`, `/series/[slug]` degrades gracefully without `500`s, and `/curator` renders a 1-click **"Copy 0010 SQL"** button.

---

## 5. Chronological Build & Run Log

### [2026-12-19 21:06] Phase 11.5.1 — Live Gemini Omni 1.2 Flash `steps[].content[]` Parser & Binary Media Streaming Fix
- Goal: Parse the verified live Google AI Studio `GET /v1beta/interactions/{id}` payload (`steps[].content[]` containing `{ type: "video", mime_type: "video/mp4", data: "..." }`), avoid Vercel 4.5 MB JSON limits by streaming decoded raw `video/mp4` bytes through `POST /api/forge/render/media`, and add reload/reopen persistence plus 1-click **"Re-check Status"** recovery for failed BYOK takes — zero new SQL migrations and zero new npm packages.
- Files Modified (`2d81773`, `4` files, `+534 / -78`):
  - `src/lib/forge/gemini-omni-protocol.ts`: added `validateGeminiInteractionUri`, `tryValidateGeminiInteractionUri`, `buildGeminiInteractionUri`, and pathname-dispatched `validateGeminiMediaProxyTarget` (`/v1beta/files/...` & `/v1beta/interactions/<id>`); updated `isGeminiMediaProxyUri`; added `isExplicitNonVideoNode`, `getNormalizedNodeMime`, and `collectCandidatesFromStepsAndOutputs` (flattens `model_output` / non-`thought` steps, skips `thought` & non-video nodes, prioritizes explicit video nodes, supports `inline_data`/`inlineData`, keeps legacy `outputs[]` support).
  - `src/app/api/forge/render/status/route.ts`: raised `gemini_veo` upstream poll timeout from `12s` to `30s`; when `parsed.inlineVideoBase64` is returned, persists compact canonical `/v1beta/interactions/<id>` URL in `preview_video_url` with `requiresMediaProxy = true` and `inlineVideoBase64 = null` (preventing multi-MB JSON responses).
  - `src/app/api/forge/render/media/route.ts`: accepts `mediaUri` (`/v1beta/files/...` or `/v1beta/interactions/<id>`) or `interactionId`, extracts and validates targets via `validateGeminiMediaProxyTarget`, decodes inline base64 MP4 payloads into a 64 KB chunked `ReadableStream<Uint8Array>`, streams `/v1beta/files/...` URIs directly, and sets `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline; filename="fableforge-take.mp4"`, and `Content-Length`.
  - `src/components/studio/forge/bridge/ShotTakeBinDrawer.tsx`: added `resolveGeminiProxyTarget` and `needsGeminiMediaProxy`, passes `interactionId` fallback on poll, clears stale `proxyErrorByTakeId` when a take transitions to `succeeded`, guards against unexpected JSON `200` responses before `blob()`, and adds `min-h-[44px]` **"Re-check Status"** recovery buttons inside the active stage and failed take cards.
- Verification Results:
  - Immutable diff empty (`.env.local`, `package.json`, `package-lock.json`, `supabase/migrations/` untouched); `STATIC_PHASE1151_OK`.
  - Unit assertions: `UNIT_1_OK` (`steps[].content[]` inline video), `UNIT_2_OK` (`steps[].content[]` file URI), `UNIT_3_OK` (thought/image ignored & thought-only fails), `UNIT_4_OK` (legacy `outputs[]`), `UNIT_5_OK` (`11/11` hostile SSRF vectors blocked), `UNIT_6_OK` (base64 MP4 `ftypmp42` header bytes verified).
  - `node scripts/stress-test-suite.mjs`: **`passed=434, failed=0, suites=4`** (0 empty catches, 0 mono, 0 legacy hex, 0 `any`, 0 unrevoked object URLs; caught & resolved 1 empty `catch` in `validateGeminiMediaProxyTarget` before final run).
  - `npx tsc --noEmit && npm run lint && npm run build`: **Exit `0`** (`/forge` **`32 kB / 231 kB` — `0.0 kB` delta**, `/maker` `19.1 kB / 218 kB`, `/api/forge/render/media` `0 B`, shared JS `218 kB`, middleware `99.4 kB`).
  - Port `3199` probe (`PORT_3199_FREE=true`): `POST /api/forge/render` `401` (`58ms`), `POST /api/forge/render/status` `401` (`9ms`), `POST /api/forge/render/media` `401` (`7ms`), `GET /api/maker/byok` `401` (`6ms`), `GET /` `200` (`font-mono=0`), `GET /maker` `200` (`font-mono=0`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live Vercel cutover + `6/6` smoke matrix on `https://fableforge-gamma.vercel.app`.

### [2026-12-19 14:44] Phase 11.5 — Gemini Omni 1.2 Flash (`gemini-omni-1.2-flash`) & `AQ.` Auth Key BYOK Calibration
- Goal: Upgrade FableForge's BYOK Gemini video render and Eye of Odin proxy stack to the live `gemini-omni-1.2-flash` Interactions API (`POST /v1beta/interactions`), add full `AQ.` + `AIza` auth key support over `x-goog-api-key` headers (zero `?key=` query strings or `Authorization: Bearer`), ship `360p` / `720p` / `1080p` resolution selection with live cost estimates and 2-frame Match-Cut `3..10s` clamping, and add an auth-first streaming MP4 proxy (`POST /api/forge/render/media`) — zero new SQL migrations and zero new npm packages.
- Files Created / Modified (`f1f5f40`, `12` files, `+1652 / -113`):
  - Stage 0 Foundation: `src/lib/types/phase6-odin-bridge.types.ts` (`GeminiVideoResolution`, optional `resolution`/`interactionId`/`GeminiRenderMediaFields`), `src/lib/forge/byok-crypto.ts` (`AQ.` secret redaction), `src/lib/forge/gemini-omni-protocol.ts` (new pure helper for `GEMINI_OMNI_MODEL`, payload builder, response parser, `AQ.`/`AIza` validator, cost estimator, and strict `validateGeminiMediaDownloadUri` anti-SSRF guard).
  - Lane A (Backend APIs): `src/app/api/maker/byok/route.ts`, `src/app/api/forge/odin/route.ts`, `src/app/api/forge/render/route.ts` (`background: true`, `store: true`, `delivery: 'uri'`, inline negative folding, `fal_ai`/`higgsfield`/`runway` unchanged), `src/app/api/forge/render/status/route.ts` (polls `/v1beta/interactions/<id>` + checks `/v1beta/files/<name>` `state === 'ACTIVE'`), `src/app/api/forge/render/media/route.ts` (new auth-first streaming proxy with `redirect: 'error'`, 45s timeout, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`).
  - Lane B (BYOK Vault): `src/lib/storage/byok-vault.ts` (`validateProviderKeyFormat`, `AQ.••••XXXX` / `AIza••••XXXX` masking), `src/components/maker/ByokProviderVaultModal.tsx` (updated Gemini Omni 1.2 Flash copy, `AQ.`/`AIza` placeholder, 48h hosted-file window note).
  - Lane C (Take Bin & Inspector): `src/components/studio/forge/bridge/ShotTakeBinDrawer.tsx` (`360p · Draft` / `720p · Native` / `1080p · HD` selector, live cost pill, Match-Cut toggle w/ `<= 10s` clamp note, authenticated Blob `<video controls playsInline>` preview + `Download .mp4 (48h window)` + `Retry Preview`, guaranteed `URL.revokeObjectURL` cleanup), `src/components/studio/forge/FocusedShotInspector.tsx` (render-readiness pill row above Take Bin CTA).
- Verification Results:
  - Immutable diff empty (`.env.local`, `package.json`, `package-lock.json`, `supabase/migrations/` untouched); `STATIC_PHASE115_OK`, `CLIENT_ISOLATION_OK`, `SECRET_SCAN_CLEAN`.
  - Unit assertions (synthetic dummy keys): `UNIT_1_OK` (`isValidGeminiApiKeyFormat`), `UNIT_2_OK` (`buildGeminiOmniInteractionPayload`), `UNIT_3_OK` (`estimateGeminiOmniCostUsd`: `$0.115` / `$0.35` / `$0.52`), `UNIT_4_OK` (`validateGeminiMediaDownloadUri`: `8/8` hostile blocked), `UNIT_5_OK` (`parseGeminiOmniInteractionResponse`).
  - `node scripts/stress-test-suite.mjs`: **`passed=434, failed=0, suites=4`** (`engine-fuzz-360-shot` `49/49`, `Security/IDOR/SSRF` `322/322` across `48` API routes, `static-design-a11y-audit` `38/38` across `227` files & `67` client components, `live-supabase-0001-0008` `25/25`).
  - `npx tsc --noEmit && npm run lint && npm run build`: **Exit `0`** (`/forge` **`32 kB / 231 kB` — `0.0 kB` delta**, `/maker` `19.1 kB / 218 kB`, `/api/forge/render/media` `0 B`, shared JS `218 kB`, middleware `99.4 kB`).
  - Port `3199` probe (`PORT_3199_FREE=true`): unauth `POST /api/forge/render` `401` (`62ms`), `POST /api/forge/render/status` `401` (`9ms`), `POST /api/forge/render/media` `401` (`7ms`), `GET /api/maker/byok` `401` (`7ms`), `GET /` `200`, `GET /explore` `200`, `GET /maker` `200` (zero `font-mono`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live Vercel cutover on `https://fableforge-gamma.vercel.app`.

### [2026-12-19 04:05] UI Polish — `/maker` Guild Bar Mobile Fix & Unified Forge `Spark · Odin` Split Capsule
- Goal: Resolve mobile icon/count clipping on `/maker`'s `Shows & Pilots · Guild · Studio Bridge` tab bar and redesign `/forge`'s right-side `Spark` and `Odin` controls into a cohesive, height-matched split capsule.
- Files Modified (`175d558`, `2` files):
  - `src/components/maker/MakerPassportView.tsx`: switched `role="tablist"` container to `grid grid-cols-3 sm:inline-flex items-center gap-1` with crisp mobile labels (`Shows` / `Guild` / `Bridge` on `<640px`, full labels on `sm:+`), compact count/XP pills, and mobile sage dot indicator for eligible Studio Bridge profiles.
  - `src/components/studio/forge/ForgeTopCommandBar.tsx`: aligned both left (`Desk · Projects · Toolkit`) and right capsules to `44px` outer height (`p-[3px]`, `min-h-[36px]` buttons) and unified `Spark` + hairline divider + recessed `#191817` `Odin` iris segment inside a single white rounded-full pill shell (`border-[#E2DFD7] shadow-[0_1px_4px_rgba(25,24,23,0.05)]`).
- Verification Results:
  - `node scripts/stress-test-suite.mjs`: **`passed=432, failed=0, suites=4`** (0 bare-grid, 0 mono, 0 legacy hex, 0 `any`).
  - `npx tsc --noEmit && npm run lint && npm run build`: **Exit `0`** (`/maker` `19.1 kB / 218 kB`, `/forge` `32 kB / 231 kB`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live Vercel cutover on `https://fableforge-gamma.vercel.app`.

### [2026-12-19 03:23] Phase 11 — Ultimate Hybrid Forge & Decluttered Maker Hub UI Overhaul
- Goal: Deliver the Warm Gallery Paper & Ink V3 Hybrid Forge UI (`Desk · Projects · Toolkit`, `Spark`, sticky zero-clip `Odin` iris bar down to `320px`), `#161514` 35mm `AtelierFilmstripBar` + 3-tab `FocusedShotInspector`, progressive `ForgeToolkitRack` + slide-up `ToolkitStampDock`, adaptive `QuickSparkLab`, and decluttered 3-tab `/maker` hub (`Shows & Pilots · Guild · Studio Bridge`) with collapsed-by-default `Revenue Splits & Weekly Digest` accordion inside `MakerSettingsDrawer` — zero new SQL migrations and zero new npm packages.
- Files Created / Modified (`9eb11cd`, `15` files):
  - Stage 0 Foundation: `src/lib/types/phase11-ultimate-forge-ui.types.ts`, `src/lib/storage/forge-desk-session.ts`.
  - Lane A (Command Bar & Spark Lab): `src/components/studio/forge/ForgeTopCommandBar.tsx` (`sticky top-[56px] md:top-16 z-30`, `flex-wrap`, compact mobile pills, zero right-edge clip on `Odin`), `src/components/studio/forge/QuickSparkLab.tsx` (inline zero-series + slide-over drawer, PNG parser, live dialect preview, toolkit save, promote to Shot 01).
  - Lane B (Toolkit Rack & Stamp Dock): `src/components/studio/forge/ForgeToolkitRack.tsx` (class-aware `CLOUD BYOK` / `LOCAL GPU` 2-col tiles, `1-TAP QUICK-ADD` rail, category filters, 2-col preset grid with `Copy`/`Stamp`/`↗`), `src/components/studio/forge/ToolkitStampDock.tsx` (accessible slide-up bottom sheet).
  - Lane C (Filmstrip & Inspector): `src/components/studio/forge/AtelierFilmstripBar.tsx` (`#161514` sprocket filmstrip + `⇄` Match-Cut connectors), `src/components/studio/forge/FocusedShotInspector.tsx` (3-tab `Prompt & Cast` / `Frame & Dialect` / `Takes (N)` card), `src/components/studio/forge/ShotSequencerRoom.tsx` (`Focus | All Shots` toggle preserving all Phase 5–8 callbacks).
  - Lane D (`/forge` Wiring & `/maker` Declutter): `src/app/forge/page.tsx` (`?mode=desk|projects|toolkit`, parallel `maker_toolkit_items` load), `src/components/studio/StudioWorkspace.tsx` (`overflow-x-clip` preserving sticky bar, lazy `ForgeProductionWorkbench`/`QuickSparkLab`/`ForgeToolkitRack`), `src/components/studio/forge/ForgeProductionWorkbench.tsx` (compact reference header, `▶ Animatic`, single-row `Arc · World · Shots · Finish · Publish` capsule, `ToolkitStampDock` wiring), `src/app/maker/page.tsx` (`?tab=toolkit` -> `redirect('/forge?mode=toolkit')`), `src/components/maker/MakerPassportView.tsx` (3-tab single-row capsule, removed duplicate `Curator` button & `MakerToolkitBench`), `src/components/maker/MakerSettingsDrawer.tsx` (collapsed-by-default `Revenue Splits & Weekly Digest` accordion lazy-loading `MakerAffiliateOverridesCard`).
- Verification Results:
  - Immutable diff empty (`.env.local`, `package.json`, `package-lock.json`, `supabase/migrations/0001..0010` untouched); zero forbidden tokens/mono/legacy hexes/`any`/empty `catch {}`/server-only client imports.
  - `node scripts/stress-test-suite.mjs`: **`passed=432, failed=0, suites=4`** (`engine-fuzz-360-shot` `49/49`, `Security/IDOR/SSRF` `320/320`, `static-design-a11y-audit` `38/38` across `225` source files & `67` client components, `live-supabase-0001-0008` `25/25`).
  - `npx tsc --noEmit && npm run lint && npm run build`: **Exit `0`**.
    - `/maker`: **`36.4 kB / 235 kB` -> `19 kB / 218 kB`** (`-17.4 kB` / **-48%** route JS!)
    - `/forge`: `28.1 kB / 227 kB` -> `31.9 kB / 231 kB` (`+3.8 kB` for Hybrid Forge UI, Spark Lab & Toolkit Rack)
    - `/series/[slug]`: `27.9 kB / 248 kB` -> `27.2 kB / 247 kB`
    - `/curator`: `50.9 kB / 261 kB` -> `50.3 kB / 261 kB`
    - Shared First Load JS: `218 kB` · Middleware: `99.4 kB`
  - Port `3199` Live Probe (`10/10` targets, `PORT_3199_FREE=true`): `/` (`200`, `19ms`, zero `font-mono`), `/maker` (`200`, `23ms`, no `My AI Toolkit Bench`), `/maker?tab=toolkit` (`200` streamed `NEXT_REDIRECT;replace;/forge?mode=toolkit;307;` + meta refresh due to `loading.tsx`), `/forge` (`307` -> `/login?next=%2Fforge`), `/explore` (`200`), `/bounties` (`200`), `/roster` (`200`), `/reels` (`200`), `/series/chronicles-of-synthetica` (`200`), unauth `/api/maker/toolkit`, `/api/maker/affiliate-overrides`, `POST /api/forge/odin` (`401`), `/api/out?tool=higgsfield` (`302`), `/opengraph-image` (`200` PNG `89504e47`), `/manifest.webmanifest` (`200`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live on `https://fableforge-gamma.vercel.app`.

### [2026-12-19 01:27] Phase 10 — Cloud Vault Sync, Tastemaker Reels (`/reels`), Lore Q&A & Polls, Storyboard Pilots, Affiliate Splits & Hooked Digests
- Goal: Deliver cross-device Cloud Vault sync + one-time `localStorage` hydration + atomic Craft Endorsements, Letterboxd-style Public Tastemaker Reels (`/reels`, `/reels/[slug]`), structured Lore Q&A / Continuity Spots with clickable shot timestamps + 1-vote Audience Plot Polls (`/series/[slug]`), playable Storyboard Pre-Release Pilots (`/forge` -> `/series/[slug]`, sentinel `FFPILOT0000`, greenlight counter), Creator-First `/api/out` referral splits (sanitized `^[A-Za-z0-9_-]{2,64}$`), and `CRON_SECRET`-guarded Weekly *Hooked* Creator Digest previews/sends + 1-click unsubscribe.
- Files Created / Modified (`2addf52`, `38` files):
  - Stage 0 Foundation: `supabase/migrations/0010_vault_reels_lore_pilots_and_digests.sql`, `src/lib/cache/tags.ts` (`REELS`, `COMMUNITY`), `src/lib/types/database.types.ts`, `src/lib/types/phase10-community-pilots-hooks.types.ts`, `src/lib/community/reels-and-digest-engine.ts`.
  - Lane A (APIs & Cron): `src/app/api/vault/{shelves,stacks}/route.ts`, `src/app/api/endorse/route.ts`, `src/app/api/series/[slug]/community/route.ts`, `src/app/api/maker/affiliate-overrides/route.ts`, `src/app/api/out/route.ts`, `src/app/api/cron/hooked-digest/route.ts`, `src/app/api/unsubscribe/route.ts`, `.github/workflows/hooked-digest.yml`.
  - Lane B (Vault & Reels UI): `src/app/library/page.tsx`, `src/components/library/LibraryVault.tsx`, `src/app/reels/{page,loading}.tsx`, `src/app/reels/[slug]/{page,loading}.tsx`, `src/components/reels/{TastemakerReelsDirectory,TastemakerReelDetailView}.tsx`.
  - Lane C (Pilots, Endorsements, Lore Q&A & Theater): `src/components/player/StoryboardPilotStage.tsx`, `src/components/hooked/CraftEndorsementBar.tsx`, `src/components/community/SeriesLoreCommunityPanel.tsx`, `src/components/theater/SeriesTheater.tsx`, `src/app/series/[slug]/page.tsx`.
  - Lane D (Forge Pilot Publisher, Maker Splits, Explore & Curator): `src/app/api/forge/publish-pilot/route.ts`, `src/components/studio/forge/ForgeProductionWorkbench.tsx`, `src/components/maker/{MakerAffiliateOverridesCard,MakerToolkitBench}.tsx`, `src/app/explore/page.tsx`, `src/components/explore/ExploreDirectory.tsx`, `src/app/curator/page.tsx`, `src/components/admin/AdminControlRoom.tsx`.
  - Stage 2 Hardening & SEO: `src/app/robots.ts` (disallow `/api/vault/`, `/api/endorse`, `/api/cron/`, `/api/unsubscribe`), `src/app/sitemap.ts` (`/reels` + public `/reels/[slug]`), `scripts/stress/security-idor-ssrf.ts` public allowlist; inlined explicit auth guards in `GET`/`POST /api/cron/hooked-digest`, normalized camelCase/snake_case in `PATCH /api/series/[slug]/community`, added creator metadata to `GET /api/maker/affiliate-overrides`, and switched public reads in `/api/vault/shelves` & `/api/series/[slug]/community` to `createAdminClient() ?? supabase`.
- Verification Results:
  - Phase 10 Unit Assertions (`UNIT_1_OK`–`UNIT_4_OK`): `sanitizeAffiliateReferralCode`, `buildAffiliateRedirectWithOverride`, `compileShotCardsToStoryboardPilotFrames`, `renderWeeklyCreatorDigestEmail` (HTML escaping + unsubscribe URL).
  - `node scripts/stress-test-suite.mjs`: **`passed=432, failed=0, suites=4`** (`engine-fuzz-360-shot` `49/49`, `Lane B Security/IDOR/SSRF` `320/320` across `47` API routes, `static-design-a11y-audit` `38/38` across `217` files & `61` client components, `live-supabase-0001-0008` `25/25`).
  - `npx tsc --noEmit && npm run lint && npm run build`: **Exit `0`** (`/reels` `9.42 kB` / `209 kB`, `/reels/[slug]` `7.67 kB` / `207 kB`, `/library` `20.3 kB` / `219 kB`, `/series/[slug]` `27.9 kB` / `248 kB`, `/forge` `28.1 kB` / `227 kB`, `/maker` `36.4 kB` / `235 kB`, `/explore` `8.38 kB` / `207 kB`, `/curator` `50.9 kB` / `261 kB`, shared JS `217 kB`, middleware `99.4 kB`).
  - Port `3199` Live Probe: **`22/22 PASS`**, `PORT_3199_FREE=true` (zero email leaks in community GET, `401` on all unauth mutations/crons, `302` on `/api/out?tool=higgsfield`, `400` on `/api/out?tool=evil`, `/sitemap.xml` includes `/reels` & excludes `/curator`, `/robots.txt` disallows `/api/cron/`, `/opengraph-image` PNG `89504e47`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live on `https://fableforge-gamma.vercel.app`. Paste pending migrations `0009` and `0010` via `/curator` 1-click Copy buttons; optionally set `RESEND_API_KEY` & `CRON_SECRET` in Vercel (and `APP_BASE_URL` / `CRON_SECRET` in GitHub Actions) for live Monday digest delivery.

### [2026-12-19 01:10] Phase 9 — "Clearance-First" Studio Bridge (`/roster`, `/creator/[handle]/pitch`, `/maker` Bench & `/curator` Briefs Desk)
- Goal: Launch the verified AI director hiring roster (`/roster`), printable 1-page commercial pitch sheets (`/creator/[handle]/pitch`), anti-spam agency project briefs pipeline with email masking & Curator triage (`/api/studio-bridge/*`, `/api/curator/briefs`), Maker Hub `Studio Bridge` bench (`/maker`), and idempotent migration `0009_studio_bridge_and_briefs.sql` with zero-downtime pre-`0009` resilience.
- Files Created / Modified (`2f3e565`, `26` files):
  - Stage 0 Foundation & `0009`: Created `supabase/migrations/0009_studio_bridge_and_briefs.sql`, `src/lib/types/phase9-studio-bridge.types.ts`, `src/lib/studio-bridge/{roster-compiler,queries}.ts`; added `CACHE_TAGS.ROSTER` in `src/lib/cache/tags.ts`.
  - Lane A (APIs): Created `src/app/api/studio-bridge/{roster,briefs}/route.ts`, `src/app/api/curator/briefs/route.ts`.
  - Lane B (Public Roster, Pitch Sheet & Modal): Created `src/app/roster/{page,loading}.tsx`, `src/app/creator/[handle]/pitch/{page,loading}.tsx`, `src/components/studio-bridge/{StudioRosterDirectory,CommercialPitchSheet,StudioBriefModal}.tsx` (`StudioBriefModal` lazy-loaded via `next/dynamic`).
  - Lane C (Maker Hub & Channel CTA): Created `src/components/maker/MakerStudioBridgePanel.tsx` (lazy-loaded via `next/dynamic`); updated `src/app/maker/page.tsx`, `src/components/maker/MakerPassportView.tsx` (4th `Studio Bridge` tab), `src/components/creator/CreatorChannelView.tsx` (`Commercial Pitch Sheet ↗` pill).
  - Lane D (Curator Triage & Discovery): Updated `src/app/curator/page.tsx`, `src/components/admin/AdminControlRoom.tsx` (`Studio Briefs` tab + 1-click `Copy 0009 SQL`), `src/components/nav/DesktopHeader.tsx` (`Roster` pill beside `Bounties`), `src/components/explore/ExploreDirectory.tsx` (Studio Bridge callout).
  - Stage 2 Wiring: Updated `src/app/robots.ts` (`Disallow: /api/studio-bridge/`), `src/app/sitemap.ts` (`/roster` + listed `/creator/*/pitch`), and `scripts/stress/security-idor-ssrf.ts` public allowlist for the 2 public Studio Bridge handlers.
- Database / External Config Changes: Created `supabase/migrations/0009_studio_bridge_and_briefs.sql` (pending manual paste into Supabase SQL Editor via `/curator`); `.env.local`, `package.json`, `package-lock.json`, and `0001`–`0008` untouched.
- Verification Results:
  - Phase 9 Unit Assertions: `UNIT_1_OK` (`FF-BRIEF-2026-69DC` / `FF-BRIEF-2026-AB12`), `UNIT_2_OK` (`cr***@a24films.com`, `a***@studio.io`), `UNIT_3_OK` (`clearanceScore=72`, deduplicated `Kling AI,ElevenLabs`, `7.5h`, `synthesized`).
  - `node scripts/stress-test-suite.mjs`: **`passed=397, failed=0, suites=4`** (`39` API routes, `197` source files, `0` mono/legacy hex/`any`/empty catch/boundary leaks/bare grids/non-auth-first handlers).
  - `npx tsc --noEmit && npm run lint && npm run build`: **Exit `0`** (`/roster` `14.2 kB` / `213 kB`, `/creator/[handle]/pitch` `41.5 kB` / `249 kB`, `/maker` `36.3 kB` / `235 kB`, `/forge` `28.1 kB` / `227 kB`, `/curator` `59.7 kB` / `259 kB`, shared JS `216 kB`, middleware `99.4 kB`).
  - Port `3199` 12-check probe (`15/15 PASS`, `PORT_3199_FREE=true`): `/` (`200`, `49.1ms`, `font-mono=0`), `/roster` (`200`, `361.7ms`), `/creator/neon_auteur/pitch` (`200`, `48.8ms`), `/explore` (`200`, `31.3ms`), `/maker` (`200`, `25.0ms`), `GET /api/studio-bridge/roster` (`200`, `188.6ms`), `PUT /api/studio-bridge/roster` (`401`), `GET /api/studio-bridge/briefs` (`401`), `POST /api/studio-bridge/briefs` bad JSON & `{}` (`400`), `GET /api/curator/briefs` (`401`), `/sitemap.xml` (`200`, `hasRoster=true hasCurator=false`), `/robots.txt` (`200`, blocks `/api/studio-bridge/`), `/opengraph-image` (`200`, `64820 B` `89504e47`), `/manifest.webmanifest` (`200`, `627 B`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live on `https://fableforge-gamma.vercel.app`; Curator can click **Copy 0009 SQL (Studio Bridge & Briefs)** inside `/curator` and run it in Supabase SQL Editor to activate custom roster persistence and inbound agency briefs.

### [2026-12-18 18:17] Phase 8.5 — Full-Platform Adversarial Stress Test, 360-Shot Fuzzing, Live `0001`–`0008` DB Verification & Security/Engine Remediation
- Goal: Build a reusable zero-dependency stress suite (`scripts/stress-test-suite.mjs`), fuzz all Phase 1–8 engines at 12-episode / 360-shot scale, audit all 36 API routes and 183 source files for security/IDOR/SSRF/design/memory issues, verify live Supabase `0001`–`0008` tables + `ON DELETE CASCADE`, remediate every real bug discovered, and benchmark concurrent HTTP bursts on port `3199`.
- Files Created / Modified:
  - Stress Suite (`scripts/`): Created `scripts/stress-test-suite.mjs` (in-memory Node v20 `typescript.transpileModule` loader + PostgREST `24/24` health & `--with-live-cascade` runner), `scripts/stress/engine-fuzz.ts`, `scripts/stress/security-idor-ssrf.ts`, and `scripts/stress/static-design-a11y-audit.ts`.
  - Engine & Security Hardening (`67845e6`, `45` modified `src/` files):
    - `src/lib/forge/nle-exporter.ts`: Reused finite `sourceFrames` in OTIO/XML (eliminating `NaN` leaks) and added `A1_Dialogue_Overlap` track splitting for overlapping J/L-cut clips with zero cumulative drift; stripped XML 1.0 control chars & EDL newline injection; clamped `trimInFrames` inside real source clip length.
    - `src/lib/forge/comfy-bridge-protocol.ts`: Blocked `.internal`, numeric/hex IP literals, and `http://[::1]:8188` (strict `127.0.0.1`/`localhost` cleartext loopback policy); detected `{ nodes: [] }` UI graphs; switched `{{FF_*}}` template replacement to single-pass callback (preventing `$&` & nested token substitution).
    - `src/lib/forge/{odin-continuity-auditor,odin-platform-registry,script-breakdown,bible-compiler,byok-crypto}.ts`, `src/lib/xray/timeline-cue-engine.ts`, `src/lib/comfy-png-parser.ts`, `src/lib/video/providers.ts`, `src/lib/affiliate-config.ts`: Multi-episode continuity sorting + word-boundary matching, finite duration defaults, `visual_prompt` length cap, prototype-key blocking (`__proto__`/`constructor`/`prototype` via `hasOwnProperty`), `+Infinity` X-Ray clamp, `seed >= 0` UI workflow extraction, embedded URL credential rejection, `Basic` auth header redaction.
    - `src/lib/forge/ownership.ts`: Exported `requireAuthenticatedRequest()`; enforced auth-first `401` before JSON parsing across all mutating `forge/*`, `bounties/*`, `claim`, `library`, `ratings`, and `studio/*` routes (`nonAuthFirstHandlerCount: 0`).
    - API Hardening: Plain-object JSON-`null` guards + UUID checks + length caps across 12 routes (`library`, `maker/toolkit`, `progress`, `ratings`, `studio/{creator,episodes,episodes/[id],episodes/reorder,series,series/[id],show-bible}`, `admin/concierge`); `forge/takes` provider external-ID regex validation; `forge/compile-bible` ownership-scoped `existingOwnedIds` upsert; `forge/shots` & `forge/xray` safe upsert-then-prune (shifted `shot_number` offset); `bounties/[id]/submit` TOCTOU-safe `.eq('status', 'submitted')` update; `claim` best-effort rollback on `replace_empty_profile` failure; `forge/render/status` removed caller-supplied `providerStatusUrl` fallback; `forge/{xray,craft-comparisons}` explicit `series.is_published` defense-in-depth + live `ZERO_UUID` probing; `admin-guard` `resolveCanonicalOrigin` host allowlist; `MakerSettingsDrawer`, `AnimaticPreviewModal` keyboard slider, `use-comfy-local-bridge` `openTimerRef`, and `ComfyBridgeModal` `copyTimersRef` cleanups.
- Database / External Config Changes: **Zero migrations modified** (`.env.local`, `package.json`, `package-lock.json`, `0001`–`0008` untouched). Verified `0001`–`0008` LIVE in Supabase `olhmgkzbicwcauqzstkd` (`24/24` tables, `creators` `0003` columns, `8/8` ephemeral `zz_stress_*` cascade chain with `0` leftover rows). Note: local `.env.local` `NEXT_PUBLIC_SUPABASE_ANON_KEY` returns `401 Invalid API key`, skipping local anon RLS write probe (Vercel production uses the valid key).
- Verification Results:
  - `npx tsc --noEmit && npm run lint && npm run build`: **Exit `0`** (`/forge` `28 kB` / `227 kB`, `/maker` `35.7 kB` / `235 kB`, `/series/[slug]` `26.3 kB` / `246 kB`, `/series/[slug]/certificate` `872 B` / `200 kB`, shared JS `216 kB`, middleware `99.4 kB`).
  - `node scripts/stress-test-suite.mjs --with-live-cascade`: **`passed=385, failed=0, suites=4`**
    - `engine-fuzz-360-shot` (`49/49`): `12` eps / `360` shots / `25` assets / `720` takes / `11,520` vectors; `scriptParse120Ms: 6.78`, `dialectCompile360x7Ms: 28.49`, `auditFullSeason360Ms: 4.86`, `bibleCompile360Ms: 21.5`, `xrayCompile360Ms: 2.86`, `provenanceHashMs: 13.85` (`636,269 B`), `xrayBinarySearch10kMs: 2.02`, `nleFuzz3FpsMs: 2.83`.
    - `Lane B Security/IDOR/SSRF` (`271/271`): `upstreamHostileBlocked: 37/37`, `comfyHostileBlocked: 18/18`, `unsafeExternalBlocked: 12/12`, `secretsScrubbed: 10/10`, `cryptoChecksPassed: 14`, `unguardedJsonTryCatchCount: 0`, `unguardedJsonNullDerefCount: 0`, `missingAuthMutatingCount: 0`, `nonAuthFirstHandlerCount: 0`, `unsafeAffiliateBracketCount: 0`, `zeroUuidBypassCount: 0`.
    - `static-design-a11y-audit` (`38/38`): `183` files, `0` mono, `0` legacy hex, `0` `any`/`@ts-ignore`, `0` empty catch, `0` boundary violations, `9/9` lazy modules, `9/9` dialogs, `0` bare grids, `10` memory cleanup checks.
    - `live-supabase-0001-0008` (`27/27`): `tablesOk: 24/24`, `creator0003Columns: OK`, `cascadeChainInserted: 8/8`, `cascadeLeftoverRows: 0`.
  - Port `3199` 3-Wave Local Production Benchmark (`PORT_3199_FREE=true`):
    - Wave 1 (`60` concurrent reads across `15` routes): `60/60 HTTP 200`, `0 5xx`, `p50: 166.6ms`, `p95: 320.8ms`, `max: 334.5ms`.
    - Wave 2 (`/api/out`): `8/8` valid tools `302`, `4/4` invalid/prototype keys (`nonexistent_evil_tool`, `toString`, `__proto__`, `constructor`) `400`.
    - Wave 3 (`33` mutating APIs / `99` hostile probes): `0 5xx` (`96×401`, `3×200` on guest-safe `/api/progress`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live Vercel cutover (`schema0007Applied: true`, `schema0008Applied: true`). Refresh local `.env.local` `NEXT_PUBLIC_SUPABASE_ANON_KEY` manually if running local Supabase Auth/RLS write tests.

### [2026-12-18 11:28] Phase 8 (Forge Run 4 — Completing the Endgame Forge) — Finishing Suite, Keyframe Blocking Canvas, Before/After Craft Slider & Pro NLE Export
- Goal: Add an in-browser HTML5 Keyframe Framing & Blocking Canvas (`KeyframeCanvasModal`), interactive pointer/touch/keyboard "Raw Gen vs. Human Craft" Before/After Slider (`CraftComparisonSlider` + `CraftProofManager` + Show Bible & USCO Certificate proof ledger), 3-lane Multi-Track J/L-Cut & Optical LUT/Grain Finishing Room (`FinishingTimelineRoom` with lazy WebAudio room-tone preview), and deterministic Pro NLE Roundtrip exporters (`.otio`, XML-escaped `xmeml v4`, CMX 3600 `.edl`) with zero npm dependency additions and zero-downtime pre-`0008` operation.
- Files Created / Modified / Deleted:
  - Stage 0 Foundation & `0008`: Created `supabase/migrations/0008_finishing_suite_and_craft_proof.sql`, `src/lib/types/phase8-finishing-nle.types.ts`, `src/lib/forge/{finishing-look-engine,nle-exporter}.ts`, `src/lib/storage/finishing-storage.ts`; updated `src/lib/types/database.types.ts` (`EmbeddedCraftComparison`, `HumanAuthorshipLog.craft_comparisons`, `finishing_look_summary`, `normalizeShowBible`).
  - Lane A (`Finishing & Craft Proof APIs, Bible Compiler & Certificate`): Created `src/app/api/forge/{finishing,craft-comparisons}/route.ts` (auth-first `401` guards + Lv. 2+ Advanced Forge gating on public Craft Proof mutations + pre-`0008` fallbacks); updated `src/lib/forge/bible-compiler.ts`, `src/app/api/forge/compile-bible/route.ts`, `src/app/series/[slug]/certificate/page.tsx` (`Visual Human-Modification & Post-Production Finishing Ledger`).
  - Lane B (`Keyframe Blocking Canvas & Finishing Timeline UI`): Created `src/components/studio/forge/finishing/{KeyframeCanvasModal,FinishingTimelineRoom}.tsx` (`next/dynamic` lazy-loaded).
  - Lane C (`Before/After Craft Slider & Show Bible Integration`): Created `src/components/showbible/CraftComparisonSlider.tsx`, `src/components/studio/forge/finishing/CraftProofManager.tsx`; updated `src/components/showbible/ShowBibleTabs.tsx`, `src/app/series/[slug]/page.tsx`.
  - Lane D (`5-Room Forge Workbench, Shot Card Canvas & /curator 0008`): Updated `src/components/studio/forge/{ForgeProductionWorkbench,ShotSequencerRoom}.tsx`, `src/app/curator/page.tsx`, `src/components/admin/AdminControlRoom.tsx`.
- Database / External Config Changes: Created `supabase/migrations/0008_finishing_suite_and_craft_proof.sql` (pending manual paste into Supabase SQL Editor via `/curator` 1-click Copy button); `.env.local`, `package.json`, `package-lock.json`, and `0001`–`0007` untouched; Phase 8 code committed as `b4b995e` (`21` files).
- Verification Results (tsc / lint / build, NLE/LUT unit assertions & local port `3199` probe):
  - Static security & design audits: immutable diff empty; zero `JetBrains_Mono`, `font-mono` class names, dark-amber hexes, `any`, empty `catch {}`, or server-only imports in `'use client'` modules.
  - Deterministic unit assertions (`Node` TS-transpiled suite): `ASSERT_1_OK` (`OTIO Timeline.1` 3 tracks `V1_Picture`/`A1_Dialogue_JL`/`A2_RoomTone_Score`, `216` trimmed frames @ `24fps` + `-1.5s` J/L-cut offset), `ASSERT_2_OK` (`xmeml v4` `<!DOCTYPE xmeml>` escaping `Shot 1 <script>&"test"</script>` cleanly into `&lt;script&gt;&amp;&quot;test&quot;&lt;/script&gt;`), `ASSERT_3_OK` (CMX 3600 EDL `001`..`00N` non-drop `HH:MM:SS:FF` events), `ASSERT_4_OK` (`summarizeCanvasVectorsToPromptDirective` `[Blocking: ...]` & `computeLookCssFilter`).
  - `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors/warnings), `npm run build` (`next build --turbopack` exit `0`; `/forge` `28 kB` / `227 kB`, `/maker` `35.6 kB` / `235 kB`, `/series/[slug]` `26.4 kB` / `246 kB`, `/series/[slug]/certificate` `872 B` / `200 kB`, shared First Load JS `216 kB`).
  - Local port `3199` probe (`12/12` checks passed, `PORT_3199_FREE=true`): `/` (`200`, `17.7ms`, `font-mono=0`), `/series/chronicles-of-synthetica` (`200`, `214.9ms`), `/series/chronicles-of-synthetica/certificate` (`200`, `119.0ms`, `visual_craft_ledger=1`), `/explore` (`200`, `26.7ms`), `/bounties` (`200`, `24.2ms`), `/maker` (`200`, `26.4ms`), `GET /api/forge/craft-comparisons?seriesId=0000...` (`200`, `11.5ms`), `POST /api/forge/craft-comparisons` (`401`, `10.0ms`), `GET /api/forge/finishing?...` (`401`, `6.0ms`), `PUT /api/forge/finishing` (`401`, `5.3ms`), `GET /opengraph-image` (`200`, `64820 B` `89504e47`), `GET /manifest.webmanifest` (`200`, `627 B`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live on `https://fableforge-gamma.vercel.app`; Curator can paste pending SQL migrations (`0003`–`0008`) via `/curator` Copy buttons to enable Postgres persistence for `forge_finishing_profiles` and `series_craft_comparisons`.

### [2026-12-18 11:03] Mobile Responsive Polish on `/maker` (`My AI Toolkit` & Hub Panels)
- Goal: Resolve mobile right-edge horizontal clipping on `/maker` -> `My AI Toolkit` (`Connected BYOK Engines` and `Local ComfyUI Desktop GPU Bridge` cards overflowing past the parent card edge), stack card CTA buttons cleanly on narrow screens, and remove the duplicate `+ Veo` quick-add chip alongside `+ Veo / Flow`.
- Files Created / Modified / Deleted:
  - Modified `src/components/maker/MakerToolkitBench.tsx`: added explicit `grid-cols-1` + `min-w-0` + `overflow-hidden` containment across the BYOK/ComfyUI engine strip and tool/auto-detected grids, `min-w-0 flex-1` truncation on Saved ComfyUI API Template rows, `w-full sm:w-auto` stacked mobile buttons (`Manage BYOK Vault`, `Test GPU / VRAM`, `Open ComfyUI Bridge`), and removed duplicate `veo-3` quick-add chip (`Veo / Flow` retained).
  - Modified `src/components/maker/MakerPassportView.tsx`: added `min-w-0 overflow-x-clip` on signed-in/guest containers + `panel-toolkit` and explicit `grid-cols-1` across all 9 mobile-single-column CSS grids so no tab overflows narrow viewports.
- Verification Results (`tsc / lint / build` & Port `3199`):
  - Guardrail token scan clean (`0` `font-mono`, dark hexes, or `any`); `npx tsc --noEmit` (`0`), `npm run lint` (`0`), `npm run build` (`35.4 kB` / `234 kB` on `/maker`, exit `0`).
  - Local port `3199` probe: `GET /maker` -> `200` (`26.4ms`, `74081 B`, `font-mono=0`, `PORT_3199_FREE=true`).
- Notes / Follow-ups: Pushed fix to `origin/main` and verified live `/maker` (`200`) on `https://fableforge-gamma.vercel.app`.

### [2026-12-18 08:22] Phase 7 (Forge Run 3 — Option B) — Local ComfyUI Desktop GPU WebSocket Bridge & Live Timestamp "X-Ray" Theater Sync
- Goal: Deliver a zero-relay browser-direct Local ComfyUI Desktop GPU WebSocket client (`127.0.0.1:8188` / HTTPS GPU tunnels), deterministic API-format workflow injector with SHA-256 node-graph digests, Take Bin Mode 3, Live Timestamp X-Ray playback telemetry (`SequentialPlayer` YouTube/Vimeo `postMessage`), interactive `XRayStageOverlayBar` scrubber + contextual `/api/out` tool link below `#161514` cinema stages, and `ShowBibleTabs` live shot highlighting — all with zero-downtime pre-`0007` operation and strict `$0/mo` zero binary storage.
- Files Created / Modified / Deleted:
  - Stage 0 Foundation & `0007`: Created `supabase/migrations/0007_comfy_bridge_and_xray_sync.sql`, `src/lib/types/phase7-comfy-xray.types.ts`, `src/lib/forge/comfy-bridge-protocol.ts`, `src/lib/xray/timeline-cue-engine.ts`, `src/lib/storage/comfy-bridge-storage.ts`; updated `src/lib/types/database.types.ts` (`PromptLedgerItem` & `normalizeShowBible`).
  - Lane A (`X-Ray/Comfy APIs & Bible Compiler`): Created `src/app/api/forge/xray/route.ts` (`GET`/`PUT` with auth-first `401` guard), `src/app/api/maker/comfy-workflows/route.ts` (`GET`/`POST`/`DELETE`); updated `src/lib/forge/bible-compiler.ts` & `src/app/api/forge/compile-bible/route.ts`.
  - Lane B (`ComfyUI Desktop WS Bridge & Take Bin Mode 3`): Created `src/lib/forge/use-comfy-local-bridge.ts`, `src/components/studio/forge/comfy/ComfyBridgeModal.tsx` (lazy-loaded), and updated `src/components/studio/forge/bridge/ShotTakeBinDrawer.tsx`.
  - Lane C (`Live X-Ray Sync Player, Stage Bar & Show Bible Highlight`): Created `src/components/theater/XRayStageOverlayBar.tsx`; updated `src/components/player/SequentialPlayer.tsx`, `src/components/theater/SeriesTheater.tsx`, `src/components/showbible/ShowBibleTabs.tsx`.
  - Lane D (`/series/[slug]`, `/forge`, `/maker`, & `/curator` `0007`): Updated `src/app/series/[slug]/page.tsx` (parallel `episode_xray_cues` fetch + local-env `chronicles-of-synthetica` read-only showcase fallback), `src/components/studio/forge/ForgeProductionWorkbench.tsx`, `src/components/maker/MakerToolkitBench.tsx`, `src/app/curator/page.tsx`, `src/components/admin/AdminControlRoom.tsx`.
- Database / External Config Changes: Created `supabase/migrations/0007_comfy_bridge_and_xray_sync.sql` (pending manual execution in Supabase SQL Editor via 1-click Copy button in `/curator`); `.env.local`, `package.json`, `package-lock.json`, and `0001`–`0006` untouched; Phase 7 code committed as `d6bb0ac` (`22` files).
- Verification Results (tsc / lint / build, unit assertions & local port `3199` probe):
  - Static security & design audits: immutable diff empty; zero `JetBrains_Mono`, `font-mono` class names, dark-amber hexes, `any`, empty `catch {}`, server loopback calls in `src/app/api/`, or server-only imports in `'use client'` modules.
  - Deterministic unit assertions (`Node` TS-transpiled suite): `ASSERT_1_OK` (`validateComfyEndpointUrl` accepts `http://127.0.0.1:8188` -> `ws://127.0.0.1:8188` and `https://pod-8188.proxy.runpod.net` -> `wss://...`; rejects `192.168.1.50`, `169.254.169.254`, `javascript:alert(1)`), `ASSERT_2_OK` (`injectShotIntoComfyApiGraph` sets `2.35:1` -> `1344x576`, `seed: 424242`, `CLIPTextEncode`, checkpoint, valid 64-char `workflowSha256` `46c70d24ff69...`), `ASSERT_3_OK` (`resolveEpisodeXRayTimeline` slices 3 untimed items over `90s` into `[0..30]`, `[30..60]`, `[60..90]`, verified with `findActiveXRayCueAtTime` binary lookup).
  - `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors/warnings), `npm run build` (`next build --turbopack` exit `0`; `/forge` `28 kB` / `227 kB`, `/maker` `35.3 kB` / `234 kB`, `/series/[slug]` `30.7 kB` / `242 kB`, shared First Load JS `215 kB`).
  - Local port `3199` probe (`12/12` checks passed, `PORT_3199_FREE=true`): `/` (`200`, `19.3ms`, `font-mono: 0`), `/series/chronicles-of-synthetica` (`200`, `292.6ms`, `X-Ray` bar rendered), `/explore` (`200`, `34.2ms`), `/bounties` (`200`, `23.7ms`), `/maker` (`200`, `26.0ms`), `GET /api/forge/xray?seriesId=00000000-0000-0000-0000-000000000000` (`200` `{"cues":[],"schema0007Applied":false}`), `PUT /api/forge/xray` (`401`), `GET /api/maker/comfy-workflows` (`401`), `POST /api/maker/comfy-workflows` (`401`), `GET /api/out?tool=comfyui` (`302` -> `https://www.comfy.org/?utm_source=fableforge&utm_medium=show_bible`), `GET /opengraph-image` (`200` PNG `89504e47`, `64820 B`), `GET /manifest.webmanifest` (`200`, `627 B`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live on `https://fableforge-gamma.vercel.app`; Curator should run pending migrations (`0003`–`0007`) via `/curator` Copy SQL buttons and start local desktop ComfyUI with `--enable-cors-header https://fableforge-gamma.vercel.app`.

### [2026-12-18 05:11] Phase 6 (Forge Run 2) — "Eye of Odin" Cross-Platform AI Director & Tiers 1–3 Video Builder Bridge
- Goal: Add Eye of Odin omniscient showrunner & continuity auditor, Tier 1 native dialect launchpad + affiliate router (`Kling`, `Higgsfield`, `Veo / Flow`, `Runway`, `Luma`, `ComfyUI`, `ElevenLabs` via `/api/out`), Tier 2 deterministic dialect compiler + optional server `GEMINI_API_KEY` / BYOK LLM refinement (`/api/forge/odin`), and Tier 3 anti-SSRF stateless BYOK cloud render proxy (`/api/forge/render*`) + `#161514` Per-Shot Take Bin & USCO winning-take provenance logging (`/api/forge/takes`, `bible-compiler.ts`).
- Files Created / Modified / Deleted:
  - Stage 0 Foundation & `0006`: Created `supabase/migrations/0006_eye_of_odin_and_take_bin.sql`, `src/lib/types/phase6-odin-bridge.types.ts`, `src/lib/forge/{odin-platform-registry,odin-continuity-auditor}.ts`, `src/lib/storage/byok-vault.ts`; extended `src/lib/affiliate-config.ts` with `kling`, `higgsfield`, `veo`, `fal`, `comfyui`, `curious_refuge`.
  - Lane A (`Eye of Odin & Anti-SSRF BYOK APIs`): Created `src/lib/forge/byok-crypto.ts`, `src/app/api/forge/{odin,takes,render,render/status}/route.ts`, `src/app/api/maker/byok/route.ts`.
  - Lane B (`Eye of Odin UI & Dialect Inspector`): Created `src/components/studio/forge/odin/{OdinIrisIcon,EyeOfOdinDrawer,OdinDialectInspectorModal}.tsx`.
  - Lane C (`Shot Bridge Bar, Take Bin & BYOK Key Vault`): Created `src/components/studio/forge/bridge/{ShotPlatformBridgeBar,ShotTakeBinDrawer}.tsx`, `src/components/maker/ByokProviderVaultModal.tsx`.
  - Lane D (`/forge`, `/maker`, Bible Compiler & `/curator` `0006`): Updated `src/components/studio/forge/{ForgeProductionWorkbench,ShotSequencerRoom}.tsx` (`next/dynamic` code splitting), `src/lib/forge/bible-compiler.ts`, `src/components/maker/MakerToolkitBench.tsx`, `src/app/curator/page.tsx`, `src/components/admin/AdminControlRoom.tsx`.
- Database / External Config Changes: Created `supabase/migrations/0006_eye_of_odin_and_take_bin.sql` (manual paste into Supabase SQL Editor pending; app operates seamlessly via `Device-Only Vault` + `localStorage` take bin pre-`0006`); `.env.local`, `package.json`, and `0001`–`0005` untouched; Phase 6 code committed as `9edbb4b` (24 files).
- Verification Results (tsc / lint / build, unit assertions & local port `3199` probe):
  - Static audits: `STATIC_AUDIT_PASSED` across all `163` `.ts`/`.tsx` files (`0` `JetBrains_Mono`, `font-mono`, `monospace`, dark-mode/amber hexes, `any`, or client-server boundary leaks; immutable diff empty).
  - Deterministic unit assertions (`odin-platform-registry`, `odin-continuity-auditor`, `byok-crypto`): verified dialogue+SFX routing -> `veo`, dynamic rig routing -> `higgsfield`, Kling `@Element1`, Higgsfield `Lens`/`Aperture`/`Camera Move` rig params, Veo quoted dialogue + `SFX:` syntax, continuity score `79` (`2` issues, `$1.26` est. cost), and strict SSRF rejection of `http://169.254.169.254/latest/meta-data` and `https://evil.example.com`.
  - `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors/warnings), `npm run build` (`64` routes built cleanly under Next.js `15.5.31` Turbopack, exit `0`; `/forge` `28 kB` / `227 kB`, `/maker` `26.5 kB` / `225 kB`).
  - Local port `3199` probe (`12/12` checks passed, `PORT_3199_FREE=true`): `/` (`200`, `33ms`), `/explore` (`200`, `50ms`), `/bounties` (`200`, `30ms`), `/maker` (`200`, `31ms`), `/api/out?tool=higgsfield` (`302` -> `https://higgsfield.ai/...`), `/api/out?tool=veo` (`302` -> `https://labs.google/fx/tools/flow...`), `POST /api/forge/odin` (`401`, `13ms`), `GET /api/forge/takes` (`401`, `7ms`), `POST /api/forge/render` (`401`, `8ms`), `POST /api/forge/render/status` (`401`, `7ms`), `GET /api/maker/byok` (`401`, `6ms`), `/opengraph-image` (`200` PNG `89504e47`) + `/manifest.webmanifest` (`200`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live on `https://fableforge-gamma.vercel.app`; optionally add `GEMINI_API_KEY` (and `BYOK_ENCRYPTION_SECRET`) in Vercel Env Vars and run `0003`–`0006` in Supabase SQL Editor.

### [2026-12-18 04:36] Phase 5 (Forge Run 1) — Episodic Pre-Production OS, Persistent World Vault, Shot Sequencer & Animatic Player
- Goal: Upgrade `/forge` into a modular 4-room multi-episode AI filmmaking workstation (`Writers' Room & 12-Episode Season Beat Board` + Script Breakdown Parser, `Persistent World Vault` + Stateful Character/Wardrobe Variants + Virtual Lens/LUTs, `Frame-First Shot Sequencer` + Match-Cut Continuity + ComfyUI PNG Dropzones + Hardware-Accelerated Keyframe Animatic Player, and `1-Click USCO Show Bible Auto-Compiler` + Lv. 4–5 Open-Canon Bounty World Kit Export) with zero bundle bloat and zero-downtime pre-`0005` fallback.
- Files Created / Modified / Deleted:
  - Stage 0 Foundation & `0005`: Created `supabase/migrations/0005_episodic_forge_world_vault.sql`, `src/lib/types/phase5-episodic-forge.types.ts`, `src/lib/forge/{script-breakdown,bible-compiler}.ts`, `src/lib/storage/forge-draft-storage.ts`.
  - Lane A (`IDOR-Safe Forge APIs`): Created `src/lib/forge/ownership.ts`, `src/app/api/forge/{workspace,world-assets,episode-plans,shots,compile-bible}/route.ts`.
  - Lane B (`Room 1 & Room 2 UI`): Created `src/components/studio/forge/{SeasonBeatBoard,WorldVaultPanel}.tsx`.
  - Lane C (`Room 3 UI & Animatic Theater`): Created `src/components/studio/forge/{ShotSequencerRoom,AnimaticPreviewModal}.tsx`.
  - Lane D (`Workbench Shell, Lazy /forge, Bounty Handoff & /curator 0005`): Created `src/components/studio/forge/ForgeProductionWorkbench.tsx`; updated `src/components/studio/StudioWorkspace.tsx` (`next/dynamic` loader), `src/components/bounties/BountyArenaDirectory.tsx` (`?fromForge=1` handoff), `src/app/curator/page.tsx`, `src/components/admin/AdminControlRoom.tsx`.
  - Stage 2 SEO & Handover: Updated `src/app/robots.ts` (`Disallow: /api/forge/`), `CODEBASE_GRAPH.md`, `PROGRESS_REPORT.md`.
- Database / External Config Changes: Created `supabase/migrations/0005_episodic_forge_world_vault.sql` (manual paste into Supabase SQL Editor pending; live app persists drafts locally pre-`0005` and compiles directly into existing `0001` `public.show_bibles`); `.env.local`, `package.json`, and `0001`–`0004` untouched; Phase 5 code committed as `da7ff38` (21 files).
- Verification Results (tsc / lint / build, engine tests & local port `3199` probe):
  - Static audits: `STATIC_AUDIT_PASSED` across all `147` `.ts`/`.tsx` files (`0` `JetBrains_Mono`, `font-mono`, `monospace`, dark-mode/amber hexes, `any`, or client-server boundary leaks; immutable `.env.local`, `package.json`, and `0001`–`0004` diff empty).
  - Pure engine unit check (`script-breakdown` & `bible-compiler`): parsed 3-scene screenplay -> `3` auto-tagged shots (`scriptEstSec=36s`, `storyboardSec=17.4s`), assembled master prompt preserving character seed + wardrobe delta, compiled `ShowBible` (`3` stack tools, `1` character sheet, `3` prompt ledger entries, `2.4h` craft log, `uscoReady=true`).
  - `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors/warnings), `npm run build` (`59` routes built cleanly under Next.js `15.5.31` Turbopack, exit `0`; `/forge` initial route kept at `27.8 kB` / `227 kB` First Load JS via `next/dynamic`).
  - Local port `3199` probe (`10/10` checks passed, `PORT_3199_FREE=true`): `/` (`200`, `27ms`), `/explore` (`200`, `36ms`), `/bounties` (`200`, `29ms`), `/maker` (`200`, `26ms`), `/forge` (`307` -> `/login?next=%2Fforge`, `4ms`), `GET /api/forge/workspace` (`401`, `16ms`), `POST /api/forge/world-assets` (`401`, `14ms`), `POST /api/forge/episode-plans` (`401`, `8ms`), `PUT /api/forge/shots` (`401`, `9ms`), `POST /api/forge/compile-bible` (`401`, `7ms`), and `/robots.txt` (`200`, `9ms`, contains `Disallow: /api/forge/`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live on `https://fableforge-gamma.vercel.app`; copy and run `0003`, `0004`, and `0005` inside `/curator` -> Supabase SQL Editor when ready to persist Postgres class, bounty, and Production OS tables.

### [2026-12-18 04:17] Phase 4 — Instant Navigation Speed Overhaul, Solid Active Icons, Maker Video/AI Toolkit Hub, and Open-Canon Bounties
- Goal: Eliminate tab-switch lag (`staleTimes`, React `cache()`, cookie-free `unstable_cache`, mutation tag invalidation, zero-network `middleware.ts` Fast-Path A/B, and `sw.js` `v6` RSC pass-through), unify all 5 mobile/desktop navigation tabs with solid-fill active icons & GPU sliding indicator + `TopRouteProgress`, rebuild `/maker` around user videos & AI tools with slide-over settings, and ship the 5-level Apprentice -> Master progression engine & Open-Canon Bounties (`/bounties`, `/bounties/[slug]`, `/api/bounties*`, `/api/progression/claim`).
- Files Created / Modified / Deleted:
  - Stage 0 Speed Core, `0004` & Shared Contracts: Updated `next.config.ts`, `src/lib/data/queries.ts`, `src/middleware.ts`, `public/sw.js` (`v6`), and all 10 Studio/Admin/Curator mutation routes (`revalidateCatalogTags`); created `supabase/migrations/0004_maker_hub_and_canon_bounties.sql`, `src/lib/cache/tags.ts`, `src/lib/progression/guild-progression.ts`, `src/lib/types/phase4-bounties-maker.types.ts`.
  - Lane A (`Nav Icons & Tactile Motion`): Created `src/components/nav/{NavTabIcons,TopRouteProgress}.tsx`; updated `src/components/layout/MobileBottomNav.tsx`, `src/components/nav/DesktopHeader.tsx`.
  - Lane B (`/maker` Video & AI Toolkit Hub): Created `src/components/maker/{MakerSettingsDrawer,MakerToolkitBench}.tsx`, `src/app/api/maker/toolkit/route.ts`; re-architected `src/app/maker/{page,loading}.tsx`, `src/components/maker/MakerPassportView.tsx`.
  - Lane C (`Open-Canon Bounties & Progression Engine`): Created `src/app/bounties/{page,loading}.tsx`, `src/app/bounties/[slug]/{page,loading}.tsx`, `src/components/bounties/{BountyArenaDirectory,BountyDetailWorkspace}.tsx`, `src/app/api/bounties/route.ts`, `src/app/api/bounties/[id]/{submit,review}/route.ts`, `src/app/api/progression/claim/route.ts`.
  - Lane D (`Explore Strip, Forge Host & Curator 0004`): Updated `src/app/explore/page.tsx`, `src/components/explore/ExploreDirectory.tsx`, `src/components/studio/StudioWorkspace.tsx`, `src/app/curator/page.tsx`, `src/components/admin/AdminControlRoom.tsx`.
  - Stage 2 SEO & Handover: Updated `src/app/sitemap.ts`, `src/app/robots.ts`, `CODEBASE_GRAPH.md`, `PROGRESS_REPORT.md`.
- Database / External Config Changes: Created `supabase/migrations/0004_maker_hub_and_canon_bounties.sql` (manual paste into Supabase SQL Editor pending; app degrades gracefully via `isMissingSchemaError()` + `FALLBACK_SHOWCASE_BOUNTIES`); `.env.local` and migrations `0001`–`0003` untouched; Phase 4 code committed as `654f5a3` (45 files).
- Verification Results (tsc / lint / build & local port `3199` functional & latency probe):
  - Static audits: `STATIC_AUDIT_PASSED` across all `132` `.ts`/`.tsx` files (`0` `JetBrains_Mono`, `font-mono`, `monospace`, dark-mode/amber hexes, `any`, or client-admin leaks; immutable `.env.local` & `0001`–`0003` diff empty).
  - `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors/warnings), `npm run build` (`54` routes built cleanly under Next.js `15.5.31` Turbopack, exit `0`).
  - Local port `3199` probe (`11/11` checks passed, `PORT_3199_FREE=true`): `/` (`200`, `26ms`, `52,154B`, solid SVG icons + zero mono), `/explore` (`200`, `30ms`, Open-Canon strip + Documentary), `/bounties` (`200`, `26ms`), `/bounties/sector-9-interrogation-vignette` (`200`, `367ms`), `/maker` (`200`, `24ms`), `/api/bounties` (`200`, `329ms`, JSON `count=2`), `/api/maker/toolkit` (`401`, `8ms`), `POST /api/progression/claim` (`401`, `8ms`), `/forge` (`307` -> `/login?next=%2Fforge`, `5ms` zero-network fast-path), `/sitemap.xml` (`200`, `20ms`, includes `/bounties`, excludes `/curator`/`/forge`), `/opengraph-image` (`200`, `8ms`, `64,820B` PNG `89504e47`).
- Notes / Follow-ups: Pushed to `origin/main` and verified live on `https://fableforge-gamma.vercel.app`; apply `0003` and `0004` via the 1-click Copy SQL buttons in `/curator` when ready to persist Postgres class & bounty records.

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
- **Database Migrations `0001`–`0008` LIVE & Stress-Tested:** All `24/24` Supabase tables (`olhmgkzbicwcauqzstkd`), `0003` `creators` governance columns, and an 8-table `ON DELETE CASCADE` chain verified live (`0` leftover rows). Automated suite `scripts/stress-test-suite.mjs` passes **`385/385`** checks (`0` failures), and port `3199` 60-read burst / 99-probe hostile mutation fuzzing yielded `0` `5xx` responses (`p50: 166.6ms`, `p95: 320.8ms`, `max: 334.5ms`).
- Complete Warm Gallery Paper & Ink V3 two-font editorial UI (`Newsreader` + `Plus_Jakarta_Sans`, zero monospace) paired with GPU sliding navigation icons (`Fable · Explore · Forge · Vault · Maker`), router `staleTimes`, React `cache()` auth deduplication, cookie-free `unstable_cache` catalog queries, zero-network `middleware.ts` fast-paths, and `sw.js` `v6` RSC pass-through.
- **Episodic Forge Pre-Production OS, Eye of Odin, ComfyUI GPU Bridge & Endgame Finishing Suite (`/forge`, `/series/[slug]`, `/maker`, lazy-loaded via `next/dynamic`):** 5-room AI filmmaking workstation (`SeasonBeatBoard`, `WorldVaultPanel`, `ShotSequencerRoom` + `KeyframeCanvasModal`, `FinishingTimelineRoom` + `CraftProofManager`, and `Compile Show Bible & USCO`) augmented with **Eye of Odin**, Tier 1 `/api/out` Launchpad, Tier 2 Dialect Compiler + optional Gemini/BYOK LLM pass (`/api/forge/odin`), Tier 3 anti-SSRF BYOK Render Proxy + Per-Shot Take Bin Mode 3 (`/api/forge/render*`, `/api/forge/takes`), browser-direct **Local ComfyUI Desktop GPU WebSocket Bridge** (`127.0.0.1:8188`), **Live Timestamp "X-Ray" Theater Sync**, interactive **Raw Gen vs. Human Craft** USCO Comparison Slider, **Multi-Track J/L-Cut & Optical LUT/Grain Sequencer** (with WebAudio room-tone preview), and deterministic **Pro NLE Roundtrip Export** (`.otio` `Timeline.1` with `A1_Dialogue_Overlap`, XML-escaped `xmeml v4`, CMX 3600 `.edl`).
- **Local `.env.local` Anon Key Note:** Local `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local` returns `401 Invalid API key` against Supabase (local `SUPABASE_SERVICE_ROLE_KEY` and Vercel production anon key are valid). Refresh it manually only if running local authenticated/anon RLS tests.
- **Local-Only Vault Extensions:** Saving individual episodes, saving prompt stacks, custom Vault shelves, and Craft Endorsement button toggles remain persisted in browser `localStorage` (`src/lib/storage/vault-storage.ts`) until the Cloud Vault phase.
- **Node.js Version Warning:** Build logs report `@supabase/supabase-js` deprecation warning on Node.js 20 (`Upgrade to Node.js 22+` recommended).
- **Remaining Reserved Schema Hooks:** `public.workflow_packs` + `LEMON_SQUEEZY_WEBHOOK_SECRET` remain reserved for Maker Lv. 3+ paid blueprint packs & checkout webhooks.

### Immediate Next Steps
1. **Optional Server AI / Encryption / Email Config:** Add a free Google AI Studio `GEMINI_API_KEY` (zero-config server Eye of Odin passes), optional `>=32`-char `BYOK_ENCRYPTION_SECRET` (encrypted cloud key sync), and optional `RESEND_API_KEY` + `CRON_SECRET` in Vercel (plus `APP_BASE_URL` / `CRON_SECRET` in GitHub Actions) for live Monday `14:00 UTC` *Hooked* digest emails.
2. **Optional Local Dev Key Sync:** Replace the stale `NEXT_PUBLIC_SUPABASE_ANON_KEY` in local `.env.local` manually if testing anonymous RLS writes or local SSR auth against Supabase.
3. **Optional Browser Visual Spot-Check (`320px`–`1440px`):** Sign into `https://fableforge-gamma.vercel.app/forge` on mobile/desktop to visually confirm the sticky `ForgeTopCommandBar` (`Desk · Projects · Toolkit · Spark · Odin`), `#161514` 35mm `AtelierFilmstripBar`, and 2-column `ForgeToolkitRack` preset cards with live account data.
4. **Future Monetization Phase:** Activate Maker Lv. 3+ paid `workflow_packs` / Lemon Squeezy checkout webhooks (`LEMON_SQUEEZY_WEBHOOK_SECRET`) & Patron Colophon perks.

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
1. **Zero Raw Video Uploads:** Never add MP4/MOV/PNG upload endpoints or Supabase Storage media buckets; keep external video ID embeds (`youtube`, `vimeo`, `bunny_stream`) and external image/reference URLs validated via `isSafeExternalHttpUrl()`.
2. **Design System Lock:** Keep **Warm Gallery Paper & Ink V3** (`#F6F4EF` / `#191817` / `#C84B31`, two-font `Newsreader` + `Plus_Jakarta_Sans` lock in `src/app/layout.tsx`, zero monospace). Do NOT reintroduce dark-amber `#090A0F` / `#F59E0B` tokens or add a v3 `tailwind.config.js` alongside Tailwind v4 `@theme inline`.
3. **Immutable Migrations & Secrets:** Never modify `.env.local`, `package.json`, `package-lock.json`, or `supabase/migrations/0001_initial_schema.sql` through `0009_studio_bridge_and_briefs.sql` unless explicitly instructed. Never import `src/lib/supabase/admin.ts`, `src/lib/auth/admin-guard.ts`, `src/lib/forge/ownership.ts`, or `src/lib/forge/byok-crypto.ts` in client code, and never call desktop ComfyUI loopback (`127.0.0.1:8188`) from server API routes.
4. **Next.js 15 & Migration Resilience:** Always `await` `cookies()`, `headers()`, `params`, and `searchParams`, preserve `isMissingSchemaError()` (`42P01`/`PGRST205`/`42703`/`PGRST204`) handling for `0002`–`0008` queries, and strictly escape XML entities (`&`, `<`, `>`, `"`, `'`) in NLE exporters.
