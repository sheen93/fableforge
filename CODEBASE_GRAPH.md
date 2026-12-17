# FableForge Codebase Knowledge Graph

Architecture overview, blast-radius index, and invariants for **FableForge** ("Warm Gallery Paper & Ink" V3).

---

## 1. Architecture & Data Flow Diagram

```mermaid
flowchart TD
  Layout["RootLayout (src/app/layout.tsx)"] --> DesktopNav["DesktopHeader (src/components/nav/DesktopHeader.tsx)"]
  Layout --> MobileNav["MobileBottomNav (src/components/layout/MobileBottomNav.tsx)"]
  Layout --> PWA["PwaRegistrar (src/components/pwa/PwaRegistrar.tsx)"]

  Home["Home Feed (/ src/app/page.tsx)"] --> FeedStream["InstaFeedStream (src/components/feed/InstaFeedStream.tsx)"]
  FeedStream --> FeedCard["FeedVideoCard (src/components/feed/FeedVideoCard.tsx)"]
  FeedStream --> ShowBible["ShowBibleTabs (src/components/showbible/ShowBibleTabs.tsx)"]

  TheaterPage["Series Theater (/series/[slug]/page.tsx)"] --> Theater["SeriesTheater (src/components/theater/SeriesTheater.tsx)"]
  Theater --> Player["SequentialPlayer (src/components/player/SequentialPlayer.tsx)"]
  Player --> RatioFrame["AspectRatioFrame (src/components/player/AspectRatioFrame.tsx)"]
  Theater --> ShowBible
  Theater --> Social["Bookmark / Rating Controls (src/components/social/*)"]
  CertPage["USCO Dossier (/series/[slug]/certificate/page.tsx)"] --> PrintBtn["CertificatePrintActions (src/components/theater/CertificatePrintActions.tsx)"]

  ExplorePage["Explore (/explore/page.tsx)"] --> ExploreDir["ExploreDirectory (src/components/explore/ExploreDirectory.tsx)"]
  AnthologyPage["Anthology (/anthology/[theme]/page.tsx)"] --> Genres["Genre Metadata (src/lib/constants/genres.ts)"]

  CreatorPage["Artist Channel (/creator/[handle]/page.tsx)"] --> ChannelView["CreatorChannelView (src/components/creator/CreatorChannelView.tsx)"]
  ChannelView --> FollowBtn["FollowCreatorButton (src/components/social/FollowCreatorButton.tsx)"]

  VaultAlias["Vault Alias (/vault/page.tsx)"] --> LibraryPage["Personal Vault (/library/page.tsx)"]
  LibraryPage --> VaultUI["LibraryVault (src/components/library/LibraryVault.tsx)"]

  StudioPage["Creator Studio (/studio/page.tsx)"] --> StudioUI["StudioWorkspace (src/components/studio/StudioWorkspace.tsx)"]
  StudioUI --> EpMgr["EpisodeManager (src/components/studio/EpisodeManager.tsx)"]
  EpMgr --> PngParser["ComfyUI PNG Parser (src/lib/comfy-png-parser.ts)"]
  StudioUI --> ShowBible
  StudioUI --> BibleDrawer["ShowBibleDrawer (src/components/studio/ShowBibleDrawer.tsx)"]
  StudioUI --> SeriesModal["SeriesFormModal (src/components/studio/SeriesFormModal.tsx)"]

  AdminPage["Founder Control Room (/admin/page.tsx)"] --> AdminUI["AdminControlRoom (src/components/admin/AdminControlRoom.tsx)"]
  ConciergePage["Concierge Studio (/admin/concierge/page.tsx)"] --> ConciergeUI["ConciergeIngestionStudio (src/components/admin/ConciergeIngestionStudio.tsx)"]
  ConciergeUI --> PngParser
  ClaimPage["Creator Claim Engine (/claim/[token]/page.tsx)"] --> ClaimBanner["ClaimInvitationBanner (src/components/claim/ClaimInvitationBanner.tsx)"]
  ClaimPage --> Theater

  LoginPage["Auth (/login/page.tsx)"] --> LoginForm["LoginForm (src/components/auth/LoginForm.tsx)"]

  Home --> Queries["Server Queries (src/lib/data/queries.ts)"]
  TheaterPage --> Queries
  ExplorePage --> Queries
  CreatorPage --> Queries
  LibraryPage --> Queries
  Queries --> SupabaseServer["Supabase SSR Client (src/lib/supabase/server.ts)"]
  Queries --> Types["Domain Types (src/lib/types/database.types.ts)"]

  Theater --> WatchStore["Watch Progress Store (src/lib/storage/watch-progress.ts)"]
  Theater --> VaultStore["Local Vault Store (src/lib/storage/vault-storage.ts)"]
  ShowBible --> VaultStore
  VaultUI --> WatchStore
  VaultUI --> VaultStore

  Social --> ApiLibrary["POST /api/library"]
  Social --> ApiRatings["POST / DELETE /api/ratings"]
  WatchStore --> ApiProgress["POST /api/progress"]
  ShowBible --> ApiOut["GET /api/out"]
  ShowBible --> BadgeModal["HeadlessBadgeModal (src/components/showbible/HeadlessBadgeModal.tsx)"]
  BadgeModal --> Provenance["SHA-256 Provenance (src/lib/provenance/fingerprint.ts)"]
  ShowBible --> ApiBadge["GET / HEAD /api/badge/[slug]"]
  CertPage --> Provenance
  ApiBadge --> Provenance
  StudioUI --> ApiStudio["/api/studio/* CRUD & Reorder"]
  AdminUI --> ApiAdminSeries["PATCH /api/admin/series/[id]"]
  AdminUI --> ApiAdminTokens["POST /api/admin/tokens"]
  ConciergeUI --> ApiAdminConcierge["POST /api/admin/concierge"]
  ClaimBanner --> ApiClaim["POST /api/claim"]

  TheaterPage --> JsonLd["JSON-LD Builders (src/lib/seo/json-ld.ts)"]
  CreatorPage --> JsonLd
  AnthologyPage --> JsonLd
  Sitemap["Programmatic Sitemap (src/app/sitemap.ts)"] --> OgTheme["OG Theme & Origin (src/lib/seo/og-theme.tsx)"]
  Robots["Crawler Rules (src/app/robots.ts)"] --> OgTheme
  OgCards["OG & Twitter Posters (*/opengraph-image.tsx)"] --> OgTheme

  AdminPage --> AdminGuard["Admin Guard (src/lib/auth/admin-guard.ts)"]
  ConciergePage --> AdminGuard
  ApiAdminSeries --> AdminGuard
  ApiAdminTokens --> AdminGuard
  ApiAdminConcierge --> AdminGuard
  AdminGuard --> AdminClient["Supabase Admin Client (src/lib/supabase/admin.ts)"]
  ClaimPage --> AdminClient
  OgCards --> AdminClient
  ApiClaim --> AdminClient
  ApiOut --> AdminClient
```

---

## 2. High-Fan-In Blast Radius File Index

| File | Fan-In / Role | Downstream Impact & Editing Rules |
| --- | --- | --- |
| `src/app/globals.css` | Global CSS & Tailwind v4 `@theme inline` tokens | Owns all Warm Gallery color/font tokens (`#F6F4EF`, `#191817`, `#C84B31`, `#3B6E5C`, `#161514`) and `@media print` rules. Never add v3 `tailwind.config.js`. |
| `src/app/layout.tsx` | Root HTML shell, `next/font/google`, global nav | Loads `Newsreader`, `Plus_Jakarta_Sans`, and `JetBrains_Mono`; resolves `metadataBase` from `getCanonicalSiteOrigin()`; computes `isAdmin` via `isUserAdmin()` and mounts `DesktopHeader`, `MobileBottomNav`, and `PwaRegistrar`. |
| `src/lib/provenance/fingerprint.ts` | Universal pure-TS FIPS 180-4 SHA-256 provenance engine | Shared across `/api/badge/[slug]`, `/series/[slug]/certificate`, `ShowBibleTabs.tsx`, and `HeadlessBadgeModal.tsx`. Keep pure JS/TS (`TextEncoder` + bit math, zero `import 'crypto'`) so browser bundles compile without Node polyfills. |
| `src/lib/seo/og-theme.tsx` | Satori `next/og` Warm Gallery primitives & canonical origin | Single source of truth for `getCanonicalSiteOrigin()`, `OG_IMAGE_SIZE`, and pure-flex exhibition cards across `/`, `/series/[slug]`, `/creator/[handle]`, and `/claim/[token]`. Never use CSS `grid`, `var(--...)`, Tailwind classes, or external `<img>` tags inside Satori. |
| `src/lib/seo/json-ld.ts` | Escaped Schema.org structured data builders | Used by `/series/[slug]`, `/creator/[handle]`, and `/anthology/[theme]`. Escapes `<` as `\u003c`; omits `aggregateRating` when `count === 0`. |
| `src/lib/auth/admin-guard.ts` | Server-only founder allow-list & canonical origin resolver | Guards `/admin`, `/admin/concierge`, and `/api/admin/*` against `ADMIN_EMAILS` (fail-closed) and supplies `createAdminClient()`. Runtime browser check throws if imported in client code. |
| `src/lib/types/phase1-admin-claim.types.ts` | Shared Phase 1 Admin, Concierge & Claim DTOs | Shared across `/admin`, `/admin/concierge`, `/claim/[token]`, and `/api/admin/*` + `/api/claim`. Keep zero-`any` contracts synchronized across all three lanes. |
| `src/lib/types/database.types.ts` | Shared TypeScript domain contracts | Defines `Creator`, `Series`, `Episode`, `ShowBible`, `FeedSeriesItem`, `LibraryVaultData`, `CreatorChannelData`, and `normalizeShowBible()`. |
| `src/lib/data/queries.ts` | Central SSR Supabase data loader | Used by `/`, `/series/[slug]`, `/creator/[handle]`, `/explore`, `/anthology/[theme]`, `/library`, and `layout.tsx`. Preserves `42P01`/`PGRST205` `0002` fallbacks. |
| `src/lib/video/providers.ts` | URL parsing, thumbnails, embeds, safe URL checks | Used across Feed, Theater, Channel, Explore, Vault, Studio, Concierge Studio, Claim API, JSON-LD, and `SafeImage`. |
| `src/lib/storage/vault-storage.ts` | Client-side Vault shelves, episodes, prompt stacks & endorsements | Bridges UI features beyond `0001`/`0002` schema without modifying SQL migrations; always read inside `useEffect` or `useSyncExternalStore`. |
| `src/components/showbible/ShowBibleTabs.tsx` | Dual-use X-Ray cockpit & provenance badge launcher | Rendered inside `InstaFeedStream` and `SeriesTheater`; syncs server `FF-PROV-1.0` digest headers via `HEAD /api/badge/[slug]` and launches `HeadlessBadgeModal`. Keep core required props backwards-compatible. |
| `src/components/layout/MobileBottomNav.tsx` | Persistent mobile capsule nav | Re-exported by `src/components/nav/MobileBottomNav.tsx`. Must remain 5 uniform tabs (`Feed`, `Explore`, `Studio`, `Vault`, `Profile`) without wrapping Studio in a dark oval. |

---

## 3. Immutable Baseline & Guardrails

1. **Protected Files (Do Not Modify):**
   - `.env.local`
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_mvp_feed_library_pwa.sql`
2. **Server-Only Credentials:** `src/lib/supabase/admin.ts` and `src/lib/auth/admin-guard.ts` are imported exclusively inside server components, route handlers, and OG routes (`/api/out`, `/api/admin/*`, `/api/claim`, `/admin/**`, `/claim/[token]/**`, `layout.tsx`).
3. **Middleware Protection (`src/middleware.ts`):** Guards `/studio` and `/library`, enforces fail-closed `ADMIN_EMAILS` redirection on `/admin*` for signed-in non-admins (and when `ADMIN_EMAILS` is unset), keeps `/claim/*` publicly previewable while refreshing cookies, and bypasses Supabase auth refresh + crawler interception on `/sitemap.xml`, `/robots.txt`, `/api/badge/*`, `*/opengraph-image*`, `*/twitter-image*`, `/manifest.webmanifest`, `/icon`, `/apple-icon`, `/sw.js`, `/privacy`, `/terms`, and `/auth/*`.
