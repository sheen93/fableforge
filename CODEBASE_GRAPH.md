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
  StudioUI --> BibleDrawer["ShowBibleDrawer (src/components/studio/ShowBibleDrawer.tsx)"]
  StudioUI --> SeriesModal["SeriesFormModal (src/components/studio/SeriesFormModal.tsx)"]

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
  StudioUI --> ApiStudio["/api/studio/* CRUD & Reorder"]
  ApiOut --> AdminClient["Supabase Admin Client (src/lib/supabase/admin.ts)"]
```

---

## 2. High-Fan-In Blast Radius File Index

| File | Fan-In / Role | Downstream Impact & Editing Rules |
| --- | --- | --- |
| `src/app/globals.css` | Global CSS & Tailwind v4 `@theme inline` tokens | Owns all Warm Gallery color/font tokens (`#F6F4EF`, `#191817`, `#C84B31`, `#3B6E5C`, `#161514`) and `@media print` rules. Never add v3 `tailwind.config.js`. |
| `src/app/layout.tsx` | Root HTML shell, `next/font/google`, global nav | Loads `Newsreader`, `Plus_Jakarta_Sans`, and `JetBrains_Mono`; mounts `DesktopHeader`, `MobileBottomNav`, and `PwaRegistrar`. |
| `src/lib/types/database.types.ts` | Shared TypeScript domain contracts | Defines `Creator`, `Series`, `Episode`, `ShowBible`, `FeedSeriesItem`, `LibraryVaultData`, `CreatorChannelData`, and `normalizeShowBible()`. |
| `src/lib/data/queries.ts` | Central SSR Supabase data loader | Used by `/`, `/series/[slug]`, `/creator/[handle]`, `/explore`, `/anthology/[theme]`, `/library`, and `layout.tsx`. Preserves `42P01`/`PGRST205` `0002` fallbacks. |
| `src/lib/video/providers.ts` | URL parsing, thumbnails, embeds, safe URL checks | Used across Feed, Theater, Channel, Explore, Vault, Studio, and `SafeImage`. |
| `src/lib/storage/vault-storage.ts` | Client-side Vault shelves, episodes, prompt stacks & endorsements | Bridges UI features beyond `0001`/`0002` schema without modifying SQL migrations; always read inside `useEffect` or `useSyncExternalStore`. |
| `src/components/showbible/ShowBibleTabs.tsx` | Dual-use X-Ray cockpit | Rendered inside both `InstaFeedStream` (Home Quick-Peek sheet) and `SeriesTheater` (`Behind the Shot` panel). Keep core 5 props stable. |
| `src/components/layout/MobileBottomNav.tsx` | Persistent mobile capsule nav | Re-exported by `src/components/nav/MobileBottomNav.tsx`. Must remain 5 uniform tabs (`Feed`, `Explore`, `Studio`, `Vault`, `Profile`) without wrapping Studio in a dark oval. |

---

## 3. Immutable Baseline & Guardrails

1. **Protected Files (Do Not Modify):**
   - `.env.local`
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_mvp_feed_library_pwa.sql`
2. **Server-Only Credentials:** `src/lib/supabase/admin.ts` is imported exclusively inside server route handlers (such as `src/app/api/out/route.ts`).
3. **Middleware Protection (`src/middleware.ts`):** Guards `/studio`, `/library`, and `/admin` routes while allowing static/PWA assets (`/manifest.webmanifest`, `/icon`, `/apple-icon`, `/sw.js`).
