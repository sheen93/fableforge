# FableForge Codebase Knowledge Graph

Architecture overview, blast-radius index, and invariants for **FableForge** ("Warm Gallery Paper & Ink" V3).

---

## 1. Architecture & Data Flow Diagram

```mermaid
flowchart TD
  Layout["RootLayout (src/app/layout.tsx)"] --> DesktopNav["DesktopHeader + TopRouteProgress (src/components/nav/DesktopHeader.tsx, TopRouteProgress.tsx)"]
  Layout --> GlobalOdin["GlobalOdinShell (next/dynamic OdinCounselChatPanel, src/components/odin/GlobalOdinShell.tsx)"]
  DesktopNav --> OdinEvents["Odin Event Bus (src/lib/odin/odin-events.ts)"]
  GlobalOdin --> OdinEvents
  ProdOS --> OdinEvents
  GlobalOdin --> WayfinderApi["POST /api/odin/wayfinder ($0 public guest)"]
  GlobalOdin --> AppOpsReg["App Operations Registry (src/lib/odin/app-operations-registry.ts)"]
  WayfinderApi --> AppOpsReg
  Layout --> MobileNav["MobileBottomNav + NavTabIcons (src/components/layout/MobileBottomNav.tsx, src/components/nav/NavTabIcons.tsx)"]
  Layout --> Brand["FableForgeBrand + Double-F SVG (src/components/shared/FableForgeBrand.tsx, public/brand/*)"]
  Layout --> Splash["PwaForgeSplash (SSR Frame-0 #ff-forge-boot-curtain, /launch static shell, forge-splash-geometry.ts)"]
  Layout --> PWA["PwaRegistrar (src/components/pwa/PwaRegistrar.tsx, public/sw.js v13.1)"]

  Home["Home Feed (/ src/app/page.tsx, inline Suspense)"] --> FeedStream["InstaFeedStream (src/components/feed/InstaFeedStream.tsx)"]
  FeedStream --> FeedCard["FeedVideoCard (src/components/feed/FeedVideoCard.tsx)"]
  FeedStream --> ShowBible["ShowBibleTabs (src/components/showbible/ShowBibleTabs.tsx)"]

  TheaterPage["Series Theater (/series/[slug]/page.tsx)"] --> Theater["SeriesTheater (src/components/theater/SeriesTheater.tsx)"]
  Theater --> Player["SequentialPlayer (src/components/player/SequentialPlayer.tsx, YT/Vimeo time telemetry)"]
  Player --> RatioFrame["AspectRatioFrame (src/components/player/AspectRatioFrame.tsx)"]
  Theater --> XRayBar["XRayStageOverlayBar (src/components/theater/XRayStageOverlayBar.tsx)"]
  XRayBar --> XRayEngine["X-Ray Timeline Engine (src/lib/xray/timeline-cue-engine.ts)"]
  Theater --> XRayEngine
  XRayBar --> ApiOut
  Theater --> ShowBible["ShowBibleTabs (src/components/showbible/ShowBibleTabs.tsx)"]
  ShowBible --> CraftSlider["CraftComparisonSlider (src/components/showbible/CraftComparisonSlider.tsx)"]
  Theater --> Social["Bookmark / Rating Controls (src/components/social/*)"]
  CertPage["USCO Dossier (/series/[slug]/certificate/page.tsx)"] --> PrintBtn["CertificatePrintActions (src/components/theater/CertificatePrintActions.tsx)"]

  ExplorePage["Explore (/explore/page.tsx)"] --> ExploreDir["ExploreDirectory (src/components/explore/ExploreDirectory.tsx)"]
  ExploreDir --> BountiesDir
  BountiesPage["Open-Canon Bounties (/bounties/page.tsx)"] --> BountiesDir["BountyArenaDirectory (src/components/bounties/BountyArenaDirectory.tsx)"]
  BountySlugPage["Bounty Detail (/bounties/[slug]/page.tsx)"] --> BountyDetail["BountyDetailWorkspace (src/components/bounties/BountyDetailWorkspace.tsx)"]
  AnthologyPage["Anthology (/anthology/[theme]/page.tsx)"] --> Genres["Genre Metadata (src/lib/constants/genres.ts)"]

  CreatorPage["Artist Channel (/creator/[handle] layout.tsx 404 guard + page.tsx)"] --> ChannelView["CreatorChannelView (src/components/creator/CreatorChannelView.tsx)"]
  ChannelView --> FollowBtn["FollowCreatorButton (src/components/social/FollowCreatorButton.tsx)"]

  VaultAlias["Vault Alias (/vault/page.tsx)"] --> LibraryPage["Personal Vault (/library/page.tsx)"]
  LibraryPage --> VaultUI["LibraryVault (src/components/library/LibraryVault.tsx)"]

  StudioPage["Creator Forge (/forge/page.tsx, /studio -> /forge)"] --> StudioUI["StudioWorkspace (src/components/studio/StudioWorkspace.tsx)"]
  StudioUI --> ForgeTopBar["ForgeTopCommandBar (sticky single-row: Projects | Desk · 👁 Medallion · Armory | Bifrost)"]
  StudioUI --> SparkLab["QuickSparkLab (next/dynamic, inline view from Projects or drawer)"]
  StudioUI --> ToolkitRack["ForgeToolkitRack (next/dynamic, split view='armory' Presets vs view='bifrost' Engines/Keys)"]
  StudioUI --> DeskSession["Session Memory: forge-desk-session (src/lib/storage/forge-desk-session.ts, normalizeForgeModeParam)"]
  StudioUI --> Classes["Class & Forge Gating (src/lib/constants/classes.ts)"]
  StudioUI --> ProdOS["ForgeProductionWorkbench (next/dynamic, src/components/studio/forge/ForgeProductionWorkbench.tsx)"]
  ProdOS --> BeatBoard["Room 1 (Arc): SeasonBeatBoard (src/components/studio/forge/SeasonBeatBoard.tsx)"]
  ProdOS --> WorldVault["Room 2 (World): WorldVaultPanel (src/components/studio/forge/WorldVaultPanel.tsx)"]
  ProdOS --> ShotSeq["Room 3 (Shots): ShotSequencerRoom + AtelierFilmstripBar + FocusedShotInspector"]
  ProdOS --> StampDock["ToolkitStampDock (next/dynamic, Armory slide-up preset stamper)"]
  ShotSeq --> StampDock
  ProdOS --> KeyframeModal["KeyframeCanvasModal (next/dynamic, src/components/studio/forge/finishing/KeyframeCanvasModal.tsx)"]
  ShotSeq --> KeyframeModal
  ProdOS --> FinishSuite["Room 4: FinishingTimelineRoom + CraftProofManager (next/dynamic, src/components/studio/forge/finishing/*)"]
  FinishSuite --> CraftSlider
  ProdOS --> EyeOdin["EyeOfOdinDrawer + OdinDialectInspectorModal (next/dynamic, src/components/studio/forge/odin/*)"]
  ProdOS --> TakeBin["ShotTakeBinDrawer (next/dynamic, src/components/studio/forge/bridge/ShotTakeBinDrawer.tsx)"]
  ProdOS --> ComfyModal["ComfyBridgeModal (next/dynamic, src/components/studio/forge/comfy/ComfyBridgeModal.tsx)"]
  TakeBin --> ComfyModal
  ProdOS --> ByokModal["ByokProviderVaultModal — The Bifrost (next/dynamic, src/components/maker/ByokProviderVaultModal.tsx)"]
  ProdOS --> ForgeEngines["Pure Engines: script-breakdown, bible-compiler, odin-platform-registry, odin-continuity-auditor, finishing-look-engine, nle-exporter (src/lib/forge/*)"]
  FinishSuite --> ForgeEngines
  ProdOS --> XRayEngine
  ProdOS --> ForgeDraft["Local Stores: forge-draft-storage, byok-vault, comfy-bridge-storage, finishing-storage (src/lib/storage/*)"]
  ComfyModal --> ComfyHook["Browser WS Client: useComfyLocalBridge (src/lib/forge/use-comfy-local-bridge.ts -> 127.0.0.1:8188)"]
  ComfyModal --> ComfyProto["ComfyUI Protocol & SHA-256 Injector (src/lib/forge/comfy-bridge-protocol.ts)"]
  ComfyModal --> PngParser
  ComfyModal --> ForgeDraft
  ToolkitRack --> ComfyModal
  ToolkitRack --> ByokModal
  ToolkitRack --> ApiMakerByok["GET/POST/DELETE /api/maker/byok"]
  ToolkitRack --> ApiComfyWf["GET/POST/DELETE /api/maker/comfy-workflows"]
  ToolkitRack --> ApiToolkit["GET/POST/DELETE /api/maker/toolkit"]
  WorldVault --> BountiesDir
  StudioUI --> EpMgr["EpisodeManager (src/components/studio/EpisodeManager.tsx)"]
  EpMgr --> PngParser["ComfyUI PNG Parser (src/lib/comfy-png-parser.ts)"]
  ShotSeq --> PngParser
  StudioUI --> ShowBible
  StudioUI --> BibleDrawer["ShowBibleDrawer (src/components/studio/ShowBibleDrawer.tsx)"]
  StudioUI --> SeriesModal["SeriesFormModal (src/components/studio/SeriesFormModal.tsx)"]

  MakerPage["Maker Hub (/maker/page.tsx)"] --> MakerUI["MakerPassportView (src/components/maker/MakerPassportView.tsx)"]
  MakerUI --> StudioBridgePanel["MakerStudioBridgePanel — Althing & Oathrings (next/dynamic, src/components/maker/MakerStudioBridgePanel.tsx)"]
  MakerUI --> SettingsDrawer["MakerSettingsDrawer (src/components/maker/MakerSettingsDrawer.tsx)"]
  RosterPage["The Althing Roster (/roster/page.tsx)"] --> RosterDir["StudioRosterDirectory (src/components/studio-bridge/StudioRosterDirectory.tsx)"]
  PitchPage["Althing Commercial Pitch Sheet (/creator/[handle]/pitch/page.tsx)"] --> PitchSheet["CommercialPitchSheet (src/components/studio-bridge/CommercialPitchSheet.tsx)"]
  RosterDir --> BriefModal["StudioBriefModal — Oathring Proposal (next/dynamic, src/components/studio-bridge/StudioBriefModal.tsx)"]
  PitchSheet --> BriefModal
  PitchSheet --> Player
  PitchSheet --> CraftSlider
  PitchSheet --> ClassBadge
  RosterDir --> ClassBadge
  RosterPage --> BridgeQueries["Studio Bridge Queries (src/lib/studio-bridge/queries.ts)"]
  PitchPage --> BridgeQueries
  BridgeQueries --> RosterComp["Roster & Clearance Compiler (src/lib/studio-bridge/roster-compiler.ts)"]
  BridgeQueries --> CacheTags
  StudioBridgePanel --> ApiBridgeRoster["GET/PUT /api/studio-bridge/roster"]
  StudioBridgePanel --> ApiBridgeBriefs["GET/POST/PATCH /api/studio-bridge/briefs"]
  BriefModal --> ApiBridgeBriefs
  AdminUI --> ApiCuratorBriefs["GET/PATCH /api/curator/briefs"]
  MakerUI --> Classes
  MakerUI --> GuildProg["Guild Progression Engine (src/lib/progression/guild-progression.ts)"]
  MakerUI --> ClassBadge["ClassBadgePill (src/components/maker/ClassBadgePill.tsx)"]
  BountiesPage --> GuildProg
  BountySlugPage --> GuildProg
  BountyDetail --> ClassBadge
  MakerUI --> ApiClaimRank["POST /api/progression/claim"]
  BountiesDir --> ApiBounties["GET/POST /api/bounties"]
  BountyDetail --> ApiBountySubmit["POST /api/bounties/[id]/submit"]
  BountyDetail --> ApiBountyReview["POST /api/bounties/[id]/review"]

  CuratorPage["Curator Console (/curator/page.tsx, /admin -> /curator)"] --> AdminUI["AdminControlRoom (src/components/admin/AdminControlRoom.tsx)"]
  ConciergePage["Concierge Studio (/curator/concierge/page.tsx, /admin/concierge -> /curator/concierge)"] --> ConciergeUI["ConciergeIngestionStudio (src/components/admin/ConciergeIngestionStudio.tsx)"]
  AdminUI --> ApiCuratorProfiles["GET / PATCH /api/curator/profiles"]
  ConciergeUI --> PngParser
  ClaimPage["Creator Claim Engine (/claim/[token]/page.tsx)"] --> ClaimBanner["ClaimInvitationBanner (src/components/claim/ClaimInvitationBanner.tsx)"]
  ClaimPage --> Theater

  LoginPage["Auth (/login/page.tsx)"] --> LoginForm["LoginForm (src/components/auth/LoginForm.tsx)"]

  Home --> Queries["Server Queries & unstable_cache (src/lib/data/queries.ts)"]
  TheaterPage --> Queries
  ExplorePage --> Queries
  BountiesPage --> Queries
  CreatorPage --> Queries
  LibraryPage --> Queries
  MakerPage --> Queries
  StudioPage --> Queries
  Queries --> CacheTags["Cache Tags (src/lib/cache/tags.ts)"]
  ApiStudio --> CacheTags
  ApiForge["/api/forge/* (workspace, world-assets, world-assets/stylize, episode-plans, shots, compile-bible, odin, takes, render, render/sequence, render/status, xray, finishing, craft-comparisons)"] --> CacheTags
  ApiForge --> ForgeOwn["Forge Ownership Guard (src/lib/forge/ownership.ts)"]
  ApiForge --> ByokCrypto["Anti-SSRF & AES-256-GCM Guard (src/lib/forge/byok-crypto.ts)"]
  ProdOS --> ApiForge
  TakeBin --> ApiForge
  EyeOdin --> ApiForge
  ApiBounties --> CacheTags
  ApiBountyReview --> CacheTags
  ApiClaimRank --> CacheTags
  Queries --> SupabaseServer["Supabase SSR Client (src/lib/supabase/server.ts)"]
  Queries --> Types["Domain Types (src/lib/types/database.types.ts)"]
  Queries --> AdminGuard["Admin Guard (src/lib/auth/admin-guard.ts)"]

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
  StudioUI --> ApiStudio["/api/studio/* CRUD, Reorder & ShowBible Gate"]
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

  CuratorPage --> AdminGuard
  ConciergePage --> AdminGuard
  ApiCuratorProfiles --> AdminGuard
  ApiBounties --> AdminGuard
  ApiBountyReview --> AdminGuard
  ForgeOwn --> AdminGuard
  ApiAdminSeries --> AdminGuard
  ApiAdminTokens --> AdminGuard
  ApiAdminConcierge --> AdminGuard
  AdminGuard --> AdminClient["Supabase Admin Client (src/lib/supabase/admin.ts)"]
  ClaimPage --> AdminClient
  OgCards --> AdminClient
  ApiClaim --> AdminClient
  ApiOut --> AdminClient
  ApiBountyReview --> AdminClient
  ApiClaimRank --> AdminClient
  ForgeOwn --> AdminClient
```

---

## 2. High-Fan-In Blast Radius File Index

| File | Fan-In / Role | Downstream Impact & Editing Rules |
| --- | --- | --- |
| `src/app/globals.css` | Global CSS & Tailwind v4 `@theme inline` tokens | Owns all Warm Gallery color tokens (`#F6F4EF`, `#191817`, `#C84B31`, `#3B6E5C`, `#161514`), Phase 24.1 AA contrast inks (`#57534E` on linen `#ECE9E1`, `#A63A22` terracotta ink), two-font rules (`Newsreader` + `Plus_Jakarta_Sans`, `--font-mono` mapped to sans), and `@media print` rules. Never add v3 `tailwind.config.js`. |
| `src/app/layout.tsx` | Root HTML shell, pre-paint boot guard & PWA splash | Exports `viewport` with `interactiveWidget: 'resizes-content'` (soft-keyboard viewport resilience); loads strictly `Newsreader` and `Plus_Jakarta_Sans` (zero monospace); resolves `metadataBase` from `getCanonicalSiteOrigin()`; links `/apple-touch-icon.png?v=13.1`; runs synchronous `FORGE_BOOT_GUARD_SCRIPT` before first paint (`ff_forge_boot_v13_1`); mounts `DesktopHeader`, `MobileBottomNav`, `GlobalOdinShell` (with `makerLevel={creator?.maker_level ?? 1}`), `PwaForgeSplash`, and `PwaRegistrar`; widens `<main>` via `has-[[data-odin-docked=true]]:max-w-[1440px]` strictly when desktop Odin Counsel is docked (all other routes stay `max-w-7xl` / `1280px`). |
| `src/components/shared/FableForgeBrand.tsx` | Phase 13 canonical Double-F brand lockup & SVG | Exports locked `DOUBLE_F_LEFT_PATH` / `DOUBLE_F_RIGHT_PATH`, `FableForgeMarkSvg`, and Server/Client-safe `<FableForgeBrand />` rendering alpha-keyed `public/brand/logo-{mark,stacked}-{dark,light}.png` across headers, Home mobile strip, Forge Desk, `/login`, `/claim/[token]`, and `/series/[slug]/certificate`. |
| `src/lib/pwa/forge-splash-geometry.ts`, `src/components/pwa/PwaForgeSplash.tsx` & `src/app/launch/page.tsx` | Phase 13–13.1 SSR Frame-0 strike morph & static PWA boot shell | Exports `INITIAL_FRAME_0_POSE`, `shouldPlayForgeSplash()`, `FORGE_SPLASH_SESSION_KEY`, and pure kinematics (`computeHammerPose`, `computeAnvilMorphFrame`, `computeSparkState`); renders `#ff-forge-boot-curtain` at Frame 0 on all web browsers (once/session) + static `○ /launch` (`start_url: '/launch'`, cache-first `sw.js` `v13.1` + `navigationPreload`). |
| `src/lib/constants/classes.ts` | Collector/Patron & 5-Level Maker governance rules | Owns `MAKER_LEVELS` (`1..5`), `PROFILE_CLASS_META`, `normalizeCreatorClassState()`, `resolveForgeCapabilities()`, `isMakerCriteriaEnforced()`, and `MIGRATION_0003_SQL`. |
| `src/lib/constants/genres.ts` | Expanded 22 Fiction & Non-Fiction categories | Defines `GENRE_GROUPS` (`Fiction & Cinema` [11, incl. `Anime & 2D Animation`] + `Non-Fiction & Craft` [11]), `GENRE_METADATA`, `DISCOVERY_GENRES`, and slug mappers feeding Home, Explore (`All Categories ({SELECTABLE_GENRES.length})`), Anthology, Forge, Concierge, and Sitemap. |
| `src/lib/types/phase3-class-curator.types.ts` | Phase 3 Curator Console & Maker Passport contracts | Shared zero-`any` DTOs between `/curator`, `/api/curator/profiles`, `AdminControlRoom`, and `/maker`. |
| `src/lib/supabase/errors.ts` | Postgres / PostgREST error detectors | Exports `isMissingTableError()`, `isMissingColumnError()` (`42703`/`PGRST204`), and `isMissingSchemaError()` enabling zero-downtime operation pre-`0003` and pre-`0004`. |
| `src/lib/cache/tags.ts` | Server cache tag registry & invalidator | Owns `CACHE_TAGS` (`ff-feed`, `ff-explore`, `ff-bounties`, `ff-series`, `ff-creators`, `ff-roster`, `ff-reels`, `ff-community`) and `revalidateCatalogTags()` shared by `queries.ts` and all mutation APIs. |
| `src/lib/types/phase11-ultimate-forge-ui.types.ts` | Phase 11 Ultimate Hybrid Forge & Decluttered Maker Hub UI contracts | Strict zero-`any` unions & locked prop interfaces for `ForgeTopCommandBar`, `QuickSparkLab`, `ForgeToolkitRack`, `ToolkitStampDock`, `AtelierFilmstripBar`, and `FocusedShotInspector`. |
| `src/lib/storage/forge-desk-session.ts` | SSR-safe Forge Desk session memory (`fableforge_forge_desk_session_v1`) | Persists last active `lastMode`/`lastSeriesId`/`lastEpisodePlanId`/`lastRoom`/`lastShotId` so returning Makers land straight back in `Desk`. |
| `src/components/studio/forge/ForgeTopCommandBar.tsx` | Sticky zero-clip Forge command bar (`360px`–`1440px`) | Pinned `sticky top-[56px] md:top-16 z-30` with symmetric `min-h-[44px] min-w-[44px]` pills (`Projects | Desk · 👁 · Armory | Bifrost`), `0px` center-axis delta across `360–412px`, and non-clipped `Odin` iris medallion. |
| `src/components/studio/forge/AtelierFilmstripBar.tsx` & `FocusedShotInspector.tsx` | Phase 11–24.2 `#161514` 35mm filmstrip & monitor-first 3-tab shot inspector | Replaces long vertical shot scrolling with sprocket filmstrip + `⇄` Match-Cut connectors and `Prompt & Cast` / `Frame & Dialect` / `Takes (N)` inspector card; mobile uses stage-first monitor order (`order-1 sm:order-2`, `299px` work fold) and `isPromptFocused` soft-keyboard collapse so prompt `<textarea>` stays above `440px`. |
| `src/components/studio/forge/ForgeToolkitRack.tsx` & `ToolkitStampDock.tsx` | Unified `/forge` AI Toolkit & slide-up preset stamper | Class-aware `CLOUD BYOK` / `LOCAL GPU` status tiles, `1-TAP QUICK-ADD` rail, category filters, 2-col preset grid (`Copy`/`Stamp`/`↗`), `<sm` preset-before-gallery order (`order-5 sm:order-2`, `223px` first preset card), and dynamic `Built-In Cinema & Anime Style Gallery ({BUILTIN_ARMORY_STYLE_GALLERY.length})` (`20`) count. |
| `src/components/studio/forge/QuickSparkLab.tsx` | Adaptive single-shot Forge entry & drawer | Inline zero-series landing lab + `Spark` slide-over drawer with PNG parser, live platform dialect preview, toolkit save, and 1-tap `Promote to Shot 01 of New Series`. |
| `src/components/maker/MakerPassportView.tsx` & `MakerSettingsDrawer.tsx` | Decluttered 3-tab Maker Hub & Settings accordion | Single-row `Shows & Pilots · Guild · Studio Bridge` pill bar (no duplicate `Curator` button or inline Toolkit bench) + collapsed-by-default `Revenue Splits & Weekly Digest` accordion mounting `MakerAffiliateOverridesCard` dynamically. |
| `src/lib/types/phase10-community-pilots-hooks.types.ts` | Phase 10 Cloud Vault, Reels, Pilots, Lore & Digest DTOs | Strict zero-`any` contracts for `VaultShelf`, `PublicTastemakerReelCard/Detail`, `StoryboardPilotFrame`, `SeriesLorePost`, `SeriesPlotPollWithTallies`, `HookedDigestRunReport`, and locked UI component props. |
| `src/lib/community/reels-and-digest-engine.ts` | Phase 10 Affiliate Override, Pilot Frame & Digest Engine | Pure `sanitizeAffiliateReferralCode()`, `buildAffiliateRedirectWithOverride()`, `slugifyTastemakerReel()`, `compileShotCardsToStoryboardPilotFrames()`, HTML-escaped `renderWeeklyCreatorDigestEmail()`, `FALLBACK_TASTEMAKER_REELS`, and `MIGRATION_0010_SQL`. |
| `src/lib/types/phase9-studio-bridge.types.ts` | Phase 9 Studio Bridge, Pitch Sheet & Brief DTOs | Strict zero-`any` contracts for `StudioRosterProfile`, `CommercialPitchPacketViewModel`, `StudioProjectBrief`, `MakerVisibleBrief`, `StudioRosterDirectoryProps`, `CommercialPitchSheetProps`, `StudioBriefModalProps`, and `MakerStudioBridgePanelProps`. |
| `src/lib/studio-bridge/roster-compiler.ts` & `src/lib/studio-bridge/queries.ts` | Studio Bridge Clearance Engine, `0009` SQL & Cached Loaders | Pure `generateBriefReferenceCode()`, `maskWorkEmail()`, `compileDirectorComplianceSummary()`, `synthesizePitchPacketFromCreatorData()`, `FALLBACK_STUDIO_ROSTER`, `MIGRATION_0009_SQL`, and `unstable_cache` / `isMissingSchemaError()`-resilient roster & pitch loaders. |
| `src/components/shared/TierUnlockCard.tsx` | Phase 11.8 reusable Warm Gallery tier gate card | Renders required tier badge (`Lv. 2–5`), benefits checklist, live XP progress bar + `secondaryChecklist` (or Curator-appointed Lv. 5 note), and `min-h-[44px]` Guild/Bounty/Forge CTAs across `ShotTakeBinDrawer`, `WorldVaultPanel`, `FinishingTimelineRoom`, `ComfyBridgeModal`, `CraftProofManager`, `ForgeProductionWorkbench`, `MakerAffiliateOverridesCard`, and `MakerStudioBridgePanel`. |
| `src/components/shared/RetryRouteButton.tsx` | Phase 11.8 client route refresh retry button | Calls `useRouter().refresh()` (`min-h-[44px]`) replacing same-URL `<Link>` retries under Next.js 15 `staleTimes` on `/`, `/explore`, `/anthology/[theme]`, `/library`, and `/curator`. |
| `src/lib/progression/guild-progression.ts` | 5-Level Apprentice -> Master engine & `0004` fallback | Pure deterministic `computeGuildProgression()` (emits `showBibleCount`, `uscoVerifiedCount`, `missingSecondaryGates`, `isCuratorAppointedOnly`, non-bonus gate pills, non-curator Lv. 4 cap), `FALLBACK_SHOWCASE_BOUNTIES` (`120 XP`), and `MIGRATION_0004_SQL` powering `/maker`, `/explore`, `/bounties*`, `/api/progression/claim`, and `/curator`. |
| `src/lib/types/phase4-bounties-maker.types.ts` | Phase 4 Maker Hub & Open-Canon Bounty DTOs | Shared zero-`any` contracts for `MakerToolkitItem`, `CanonBountyWithHost`, `CanonBountySubmission`, `GuildProgressionSnapshot`, and `MakerHubSnapshot`. |
| `src/lib/types/phase5-episodic-forge.types.ts` | Phase 5 Episodic Forge Production OS DTOs & UI Prop Contracts | Locks exact data structures and sub-component props across `SeasonBeatBoard`, `WorldVaultPanel`, `ShotSequencerRoom`, `AnimaticPreviewModal`, `ForgeProductionWorkbench`, and `/api/forge/*` (incl. `ForgeShotType` extended in Phase 22/`0020` with `'two_shot'` and `'medium_close_up'`, backed by pre-`0020` `23514` write fallback in `src/app/api/forge/shots/route.ts`). |
| `src/lib/types/phase6-odin-bridge.types.ts` | Phase 6–22.1 Eye of Odin, Dialect, Native Extras & Take Bin DTOs & Prop Contracts | Locks strict zero-`any` contracts for `EyeOfOdinDrawer`, `OdinDialectInspectorModal`, `ShotPlatformBridgeBar`, `ShotTakeBinDrawer`, `ByokProviderVaultModal`, `/api/forge/odin`, `/api/forge/takes`, `/api/forge/render*`, plus Phase 22.1 native adapter/pricing types: `CortexNativeExtras`, `HiggsfieldOpticalPackage` (`HiggsfieldCortexNativeExtras`), `LumaKeyframeSplinePoint` (`LumaCortexNativeExtras`), `RunwayAlephSurgicalDirective` (`RunwayCortexNativeExtras`), `OdinResolutionTier`, and `OdinCostEstimationOptions`. |
| `src/lib/types/phase7-comfy-xray.types.ts` | Phase 7 ComfyUI Bridge & Live X-Ray DTOs & Prop Contracts | Locks strict zero-`any` types & props for `ComfyBridgeModal`, `ShotTakeBinDrawerExtendedProps`, `XRayStageOverlayBar`, `/api/forge/xray`, and `/api/maker/comfy-workflows`. |
| `src/lib/types/phase8-finishing-nle.types.ts` | Phase 8 Finishing Suite, Keyframe Canvas, Craft Slider & NLE DTOs | Strict zero-`any` contracts for `KeyframeCanvasModal`, `FinishingTimelineRoom`, `CraftComparisonSlider`, `CraftProofManager`, `/api/forge/finishing`, and `/api/forge/craft-comparisons`. |
| `src/lib/forge/finishing-look-engine.ts` & `nle-exporter.ts` | Pure LUT/Canvas Prompt Engine (`20` presets), `0008` SQL & `.otio`/`.xml`/`.edl` Serializers | Computes CSS LUT filters (`16 -> 20` optical presets paired 1-to-1 with `armory-style-gallery.ts`), summarizes vector shapes to `[Blocking: ...]`, clamps trimmed shot durations, exports `normalizeLookPresetSlug()` (`shonen_impact_mono` -> `shonen_impact_contrast`), `MIGRATION_0008_SQL`, and serializes `OTIO Timeline.1`, XML-escaped `xmeml v4`, and CMX 3600 EDL files (incl. Phase 23 single-V1 sequence master clip + beat markers, silence gates, impact flashes, and spot-Foley cues). |
| `src/lib/storage/finishing-storage.ts` | Browser Finishing Profile & Craft Proof Store | SSR-safe `localStorage` fallback backing pre-`0008` `ForgeFinishingProfile` trims/J/L-cuts/vectors and `SeriesCraftComparison[]` sliders. |
| `src/lib/forge/comfy-bridge-protocol.ts` & `use-comfy-local-bridge.ts` | ComfyUI API Workflow Injector & Browser-Direct WS Hook | Enforces loopback/`https` tunnel allowlist, patches `CLIPTextEncode`/`KSampler`/`EmptyLatentImage` + `{{FF_*}}` tokens with SHA-256 digests (`fingerprint.ts`), and connects strictly browser-side to desktop `127.0.0.1:8188` WebSockets. |
| `src/lib/xray/timeline-cue-engine.ts` | 3-Tier Live X-Ray Timeline Engine & `0007` SQL | Compiles Forge shots to `[start_seconds, end_seconds)` cues, resolves `database_0007` -> `prompt_ledger_timed` -> `prompt_ledger_sliced`, runs O(log N) binary lookup for `XRayStageOverlayBar` + `ShowBibleTabs`, and exports `MIGRATION_0007_SQL`. |
| `src/lib/storage/comfy-bridge-storage.ts` | Browser ComfyUI Endpoint & Workflow Template Store | SSR-safe `localStorage` store (`fableforge_comfy_endpoint_v1`, `fableforge_comfy_workflows_v1`) backing pre-`0007` workflow persistence. |
| `src/lib/forge/odin-semantic-linter.ts` | Phase 16, 18.2 & 22.1 Semantic Eye of Odin Linter & Negative Collision Sanitizer | Pure client-safe engine exporting `MIGRATION_0015_SQL`, origin-tagged single-pass `sanitizeMergedNegativePrompt()` (zero self-collision, protects side-swap/cloth-clipping & canonical medium-boundary guardrails against false `sem-neg-collision`), `cleanCollidingNegativesAcrossWorkspace()`, `pruneCharacterPromptForFraming()`, `scrubPrematureClimaxFromLook()`, `detectInternalEditorialCut()`, `splitInternalCutShot()`, `buildCompactI2vMotionPrompt()` (`SFX:` dedupe + quote-safe scrubbing before trimming), `buildVocalDeliveryDirective()`, and `runSemanticOdinShotAudit()` (negation-safe `ANIME_STYLE_RE` + non-anime medium exclusion, consecutive-shot `sem-prop-chirality-*` tracking, character-asset filtered). |
| `src/lib/forge/odin-directory-guardrails.ts` | Phase 18–22.1 Stage 0.5 Eye of Odin 2.0 5-Gate Guardrail Kernel & `915`-Corpus Ranker | Pure client+server kernel exporting `MIGRATION_0016_SQL`, `ODIN_GEMINI_MODEL_CHAIN`, `ODIN_SYNTHESIS_MODEL_CHAIN`, `OdinRuneTriggerConditions`, `areEquivalentOdinVideoEngines()`, `isPostProductionOrAudioApiOnlyRune()` (widened `dojo-NNN-*` post-prod isolation), `selectPostProductionGuidanceRunes()`, `evaluateActiveLintHeuristicRunes()` (`targetEngine` override priority), `scoreRuneSpecificityForShot()` (virtual affinity + 2-vs-3-person weighting), `collectMatchingRuneSuppressTokens()` (shared suppression-first token pre-collector), `quarantineAndSanitizeUntrustedText()` (Gate 1 + XSS-proof allowlist preserving exact attribute-free 5 Gemini 3.8 TTS burst tags with zero `< >` residue), `validateOdinRuneDslAndProvenance()` (Gate 2, `two_shot`/`medium_close_up`/`mcu`), 10 `ODIN_GOLDEN_FIXTURES` + `runOdinGoldenEvalGate()` (Gate 3), `resolveOdinRuneLifecyclePlacement()` / `buildMakerPromotionDiff()` / `shouldAutoDemoteRune()` (Gate 4), `computeOdinRuneSha256()` (Gate 5), `applyActiveOdinRunesToShot()` (clause-safe tail trimming incl. `without` stop-word guard), `findMatchingLearnedRunes()`, `inferSeriesMediumTag()` (weighted `MEDIUM_CUE_TABLES` + negation-strip + strengthened `archival_documentary` cues), `canManualOverrideQuarantinedRune()`, `validateOdinBenchmarkYoutubeUrl()`, and `isSafeOdinCitationHttpsUrl()`. |
| `src/lib/forge/odin-sequence-compiler.ts` | Phase 23 Dual-Topology Sequence Compiler, Anatomy Pruning, Beat-Role VFX & `0021` SQL | Pure client+server compiler exporting byte-identical `MIGRATION_0021_SQL` (`6,298 B`), 10 `EXTREME_ACTION_ANGLE_PRESETS`, 8 `BEAT_ROLE_VFX_ENVELOPES`, `autoSplitCharacterAnatomyTiers`, `pruneCharacterAnatomyForFraming`, `applyBeatRoleVfxEnvelope`, `fitSequencePromptToCharBudget` (`4,350`/`4,900` cap retaining all beats + `AUDIO:` + `AVOID:`), 5 `evaluateSequenceLintRules` + `applySequenceLintAutoFix`, and `compileFilmstripToSequencePacket` (`atomic_shots`, `single_pass_edl`, `kling_multi_prompt`, `auto_chain_macro`). Feeds `ShotSequencerRoom.tsx`, `WorldVaultPanel.tsx`, `FinishingTimelineRoom.tsx`, `/api/forge/render/sequence`, `nle-exporter.ts`, `blueprint-io.ts`, and `curator/system`. |
| `src/app/api/forge/world-assets/stylize/route.ts` & `src/app/api/forge/render/sequence/route.ts` | Phase 23 2D Turnaround Stylizer & Dual-Topology Sequence Render Dispatcher | Auth-first (`401`), rate-limited, ownership-checked endpoints: `stylize` (`15/5m`, `10 ⚡` / BYOK `$0`, `gemini-2.5-flash-image` / `gemini-3-pro-image-preview`, `16:9` 3-panel turnaround persisted to `forge-keyframes`, paired with `slicedPanelDataUrls` in `PATCH /api/forge/world-assets`); `render/sequence` (`12/5m`, `< 200ms` stateless 2-slot `auto_chain_macro` plan, Seedance/Kling multi-prompt dispatch, `is_sequence_master_take`, `covered_shot_ids`, `beat_timecodes_json`, pre-`0021` safe, Spark hold release on error). |
| `src/components/studio/forge/{WorldVaultPanel,ShotSequencerRoom}.tsx` & `finishing/FinishingTimelineRoom.tsx` | Phase 23–24.2 Upgraded Room 2/3/4 Production UI | `WorldVaultPanel.tsx`: live `searchQuery` filter bar (focusable above `440px`), 2D turnaround stylizer, 3-panel slice upload (`slicedPanelDataUrls`), 3-tier anatomy editor, binding modes (`stylized_element_sheet`/`decoupled_image_tag`/`text_only`), dynamic `({BUILTIN_ARMORY_STYLE_GALLERY.length} Presets)`. `ShotSequencerRoom.tsx` (+ `FocusedShotInspector`, `ShotTakeBinDrawer`, `ForgeProductionWorkbench`): inspector-first mobile order (`order-2 md:order-4`), sequence topology switcher, beat roles, extreme angles, sub-second `cutRhythmSeconds`, Sequence Master take controls. `FinishingTimelineRoom.tsx` (+ `KeyframeCanvasModal`): compact mobile 4-tab `FinishingMobileDeck` (`Look & LUTs` / `V1 Timeline` / `Soundstage & A3` / `Export & Proof`), stage-first `.aspect-video` order (`275px` work fold), silence gates, 2–3f impact flashes, spot-Foley cues, `audio_policy`, static paper overlay. |
| `src/lib/forge/odin-audio-studio.ts` & `src/lib/forge/armory-style-gallery.ts` | Phase 20–23 Odin Soundstage Audio Protocols & `20`-Style Armory Gallery | Pure zero-dependency modules exporting `ODIN_TTS_MODEL_CHAIN`, 12 `ODIN_PREBUILT_VOICES`, 10 `ODIN_OST_PRESETS`, `sanitizeGeminiTtsVerbatimTranscript()`, `buildGeminiTtsGenerateContentPayload()` (`speech_metadata` isolation for `3.8`, omitted for `2.5`), `ensureRiffWavBuffer` (44-byte RIFF/WAVE), `buildLyriaInteractionPayload()` (zero forbidden keys + instrumental-only auto-guard), `parseLyriaInteractionAudioResponse`, `detectVerifiedAudioMagicBytes`, verbatim `MIGRATION_0018_SQL`, and `20` `BUILTIN_ARMORY_STYLE_GALLERY` presets (`16 -> 20` in Phase 23) paired 1-to-1 with `finishing-look-engine.ts`. |
| `src/lib/types/phase21-odin-counsel.types.ts`, `src/lib/forge/odin-capability-manifest.ts`, `src/lib/forge/odin-counsel-engine.ts` & `src/lib/storage/odin-counsel-storage.ts` | Phase 21–23 Odin Counsel Written Co-Director, 4-Gear Router & `Muninn` Memory Engine | Pure client+server modules exporting strict zero-`any` Counsel/Telemetry/9-Action/Memory contracts, `buildFableForgeLiveCapabilityManifest()` (`20` styles, `20` LUTs, `12` voices, `10` OST presets, `8` engines, `12+` rigs), `selectOdinCounselComputeGear()` (Gears 0–3), `buildOdinCounselSystemPrompt()`, `validateAndSanitizeOdinCounselResponse()`, `computeMemoryEngramSha256()`, `stageMemoryProposalsWithConsent()`, `filterRecalledMemoryEngrams()`, `runDeterministicOfflineOdinCounsel()`, byte-identical `MIGRATION_0019_SQL`, and SSR-safe `localStorage` dock/thread/memory stores. |
| `src/components/studio/forge/odin/OdinCounselChatPanel.tsx` & `src/app/api/forge/odin/{chat,memory}/route.ts` | Phase 21–22 Lazy Counsel UI, Guest Wayfinder Same-Origin Fix, Mobile `100dvh` Hardening, 4-Gear Gemini & Memory APIs | `next/dynamic`-loaded Warm Gallery V3 written chat panel inside `EyeOfOdinDrawer` & `GlobalOdinShell` (`resolveGuestAwareWayfinderHref` mapping protected guest Wayfinder destinations directly to `/login?next=...` to avoid Next.js 15 `NextURL` dev cross-origin redirects; `SafeCounselMarkdown` string guard; `VOICE_REGISTER_META` guard; `two_shot`/`medium_close_up` labels; `h-[100dvh]` mobile sheet, `visualViewport` keyboard-compact mode, single-row `tabs=50px / ctx=49px / cmp=50px`, `>=16px` zero-auto-zoom inputs, `35s` `AbortController` `Stop`/`Retry Turn`, fail-closed `!response.ok` memory saves, desktop `data-odin-docked` split-panel, Take Bin 1-tap `Ask Odin`), backed by auth-first `no-store`/`noindex` API routes (`GET`/`POST /chat` & `GET`/`POST`/`PATCH`/`DELETE /memory`). |
| `src/app/api/forge/audio/{tts,music}/route.ts` | Phase 20–20.1 Character Voice Lock TTS & A3 Lyria OST / Upload APIs | Auth-first (`401`), rate-limited, dual-rail BYOK (`$0`) / Spark (`odin_tts` `1 ⚡`, `odin_lyria` `2–3 ⚡`, `Retry-After: 5` on Spark hold & upstream `429`) endpoints persisting WAV/MP3/OGG stems to `forge-audio` (ephemeral `data:audio/*` fallback pre-`0018`) with `speakerName` + `3.8` `speech_metadata` + single `400` retry omitting metadata + `2.5` fallback, `202` async Lyria polling, `holdId` settle/release, and `<= 15 MB` magic-byte upload guard. |
| `src/lib/forge/odin-motion-blueprints.ts` | Phase 19 Visual Motion Blueprint Studio (`DoP` & `Sakuga` Rigs) | Pure zero-dependency catalog exporting 12 `BUILTIN_ODIN_MOTION_BLUEPRINTS` (`6 anime_sakuga` + `6 cinema_dop`, each with anti-tail-freeze `secondaryPhysicsRule`), `TEMPO_PACING_OPTIONS`, `getMotionBlueprintBySlug()`, `getOrderedMotionBlueprintsForMedium()`, `isAnimeMediumFromGenres()`, and `buildMotionRigKeyframePairPrompts()`. |
| `src/lib/forge/odin-cortex-adapters.ts` | Phase 19–22.1 Cross-Engine Native Multi-Ref Payload Compiler | Pure compiler exporting `compileOdinCortexNativeExecutionPlan()` (`veo` `3..10s` Veo 3.1 `<= 3` vs Omni 1.2 `<= 6` ref caps, `kling` `3–15s`/`15–45s` `@Element1..7` + `draft_task_id` isolation + Motion Control verb stripping + `multi_prompt`, `seedance` `3..30s` Flash `10/5/5` & Pro `30/10/10` `@Image1..N`/`@Video1..N`/`@Audio1..N` + `seedanceLipSyncBufferNote` + `2.5`-only `draft_id`, native `higgsfield` Cinema Studio 4.0 optical rig, `luma` Ray 3.2 keyframe splines, `runway` Aleph 2.0 `<= 1000` char surgical edits & Gen-4.5, `comfyui` rig JSON, `clampClauseSafe` trimming, `CortexNativeExtras`, `exemplarPromptTemplate` / `exemplarSourceTitle`) and deterministic `compilerSignature`. |
| `src/lib/forge/odin-foundry-cartridge.ts` | Phase 19–20.1 `.odin-pack.json` Cartridge Validator, 768-Dim Embeddings & `0017` SQL | Pure+REST module exporting verbatim `MIGRATION_0017_SQL`, `ODIN_PACK_SCHEMA_VERSION` (`odin.cortex.pack.v1`), `MAX_CARTRIDGE_BYTES` (`1_500_000`), `MAX_SHOT_DNA_PER_PACK` (`160`), `MAX_BLUEPRINTS_PER_PACK` (`120`), `MAX_RUNES_PER_PACK` (`120`), `ODIN_EMBEDDING_MODEL_CHAIN`, `normalizeEmbedding768()`, `generateOdinEmbedding768()` (`x-goog-api-key` header only, `null` when offline/unkeyed), `validateAndSanitizeOdinCartridge()` (Gates 1–3 & 5, `kebab-case`/`snake_case` slugs, enum alias normalization), and `rankShotDnaLocally()`. |
| `src/app/api/curator/odin-foundry/route.ts` & `src/app/curator/odin-foundry/page.tsx` | Phase 19–20.1 Curator-Only Odin Foundry Training Studio | Auth-first (`401`) + strict Curator RBAC (`403` `system:gpu_finops | system:migrations`) desk (`OdinFoundryDeskPanel.tsx`, 4 tabs + Tab 3 multi-file natural-sort queue) supporting `.mp4`/YouTube deconstruction, engine doc ingestion, 5-concurrency batched embeddings, `.odin-pack.json` import/export (`160`/`120`/`120`), and `.jsonl` win/loss preference dataset export. |
| `src/app/api/forge/odin/cortex/route.ts` | Phase 19–20.1 `$0` Instant Cortex Recall API | Auth-first (`401`) recall endpoint merging 12 built-in rigs with up to `250` active `odin_motion_blueprints` (medium/engine sorted via `areEquivalentOdinVideoEngines`) and returning top `odin_shot_dna_memory` matches (`match_odin_shot_dna` RPC or `rankShotDnaLocally` `.limit(160)` pre-`0017` fallback). |
| `src/app/api/forge/odin/{watch,research,directory}/route.ts` | Phase 18–18.1 Multimodal Take Autopsy, Two-Call Research & Rune Directory APIs | Auth-first (`401`), rate-limited, dual-rail BYOK (`$0`) / Spark Credits (`1 ⚡` / `2 ⚡`, guaranteed hold release on error) endpoints driving active video take critique (7-day exact `_promptHash` `$0` cache, `forceRewatch`, 5-key allowlist strip), `google_search`-grounded Two-Call synthesis (memory-first `$0` short-circuit, `forceRefresh`, Call 1 citation recovery merged onto Call 2), auto-active `series` sandbox placement, `confirmedDiffSha256`-verified `promote_to_maker`, `approve_quarantined_to_series` manual citation-only sandbox override (re-checking Gates 1–3, immutable `0016` `event_type: 'auto_activate_series'`), `revert_quarantine`, and Curator RBAC `promote_to_global` (`service_role` only). |
| `src/lib/forge/blueprint-io.ts` | Phase 17 Production Blueprint (`.ff.md` / `.json`) Engine | Pure zero-dependency parser, validator, sanitizer, roundtrip exporter, and contracts (`BLUEPRINT_SCHEMA_VERSION`, `BLUEPRINT_MAX_BYTES` `512 KB`, `isSafeBlueprintHttpsUrl()`, `extractAndParseFableForgeBlueprint()`, `previewAndSanitizeBlueprint()`, `serializeWorkspaceToBlueprintMarkdown()`, `SAMPLE_ANIME_BLUEPRINT_MD`) shared across `/api/forge/blueprint/import`, `ForgeBlueprintImportExportModal`, `StudioWorkspace`, and `ForgeProductionWorkbench`. |
| `src/app/api/forge/blueprint/import/route.ts` | Phase 17 Blueprint Relational Hydrator API | Auth-first (`401`), `15/5m` rate-limited (`429`), `512 KB` capped (`413`) endpoint idempotently hydrating `maker_toolkit_items`, `series`, `forge_episode_plans`, `forge_world_assets`, `forge_shot_cards` (in-place UUID reuse preserving `forge_shot_takes`, pre-`0015` fallback), and `forge_finishing_profiles` (preserving `canvasAnnotations`). |
| `src/components/studio/forge/ForgeBlueprintImportExportModal.tsx` | Phase 17 Lazy Blueprint Import/Export Dialog | Accessible Warm Gallery V3 modal (`next/dynamic`, `ssr: false`) mounted from `StudioWorkspace.tsx` (`Projects`, `exportAvailable={false}`) and `ForgeProductionWorkbench.tsx` (`Desk` header `Blueprint` trigger) with live dry-run preflight, sample anime Blueprint, and `.ff.md` download/copy (`URL.revokeObjectURL`, `clearTimeout`). |
| `src/app/api/forge/keyframe/route.ts` | Phase 16 1-Click Start Keyframe Generator (`Text → Still → I2V`) | Auth-first (`401`), `15/5m` rate-limited, ownership-checked (`403`) dual-rail endpoint (`$0` BYOK Gemini/fal or `1 ⚡` Spark hold `keyframe_still` with auto-refund on failure), `5 MB` magic-byte cap, `redirect: 'error'`, persisting stills to public `forge-keyframes` Supabase Storage bucket. |
| `src/lib/forge/odin-platform-registry.ts` & `odin-continuity-auditor.ts` | Eye of Odin Platform Matrix, Stage 0.5–22.1 Dialect Compiler & Continuity Watchdog | Deterministic cross-platform scorer (`seedance` `30s` + native audio / `veo` / `higgsfield` / `kling` `3–45s` / `runway` / `luma` / `hailuo` / `comfyui` / `elevenlabs`), `parseOpticalPackageFromWorldAndShot()` (exclusion-span-safe world/shot optical lock parser), resolution/mode-tiered `estimateShotCostForPlatform()`, `recommendConnectedEngineForShot()`, native dialect syntax compiler (quote-safe `suppressPositiveTokens` via `escapeRegExpLiteral`, dynamic aspect/medium/focal dialect headers via `resolveAspectRatioLabel`/`resolveDefaultOpticalFinishForMedium`, `@Img`/`@Vid`/`@Aud` + `<FIRST_FRAME>` tag hygiene, `ByteDance Seedance 2.5 / 2.6 (Pro / Lite)`, `two_shot`/`medium_close_up` labels, `character_state_map`, `dialogue_delivery_mode`, Compact I2V, negative sanitizer), semantic+continuity auditor (typed `dialogue_audio_mode` TTS mute suppression + `estimateShotCostForPlatform` cost rollups), beat expander, and `MIGRATION_0006_SQL`. |
| `src/lib/forge/ffmpeg-worker-pricing.ts` & `src/lib/forge/ffmpeg-worker-protocol.ts` | Phase 15–16 Cloud Run FFmpeg Pricing, `0014` SQL & HMAC Protocol | Pure client-safe cost calculator (`8`/`12` ⚡ + `1` ⚡ > 6 shots), `resolveWorkerLookMapping()` / `shouldEnableWorkerGrain()` (mapping `anime_cel_broadcast` → `naturalist_65mm` + `forceGrainDisabled: true`), room-tone mappers, `[Master MP4 SHA-256: ...]` helpers, and `MIGRATION_0014_SQL`; paired with server-only `node:crypto` HMAC signing (`${ts}.${body}` / `${ts}.${jobId}`), 15m scoped clip-proxy tokens, pre-`0014` hold fallback tokens, and non-localhost HTTPS origin guard backing `/api/forge/finish/{assemble,status,clip-proxy}` and `/api/webhooks/ffmpeg-worker`. |
| `src/lib/types/spark-credits.types.ts`, `src/lib/forge/spark-credit-pricing.ts`, `src/lib/forge/spark-stripe-server.ts` & `src/lib/forge/spark-credit-server.ts` | Phase 12.1–12.2 Bifrost Spark Credits Treasury, Native Stripe Checkout & Webhook Engine | Pure client-safe pack catalog (`$10`/`$25`/`$50`), `WELCOME_SPARK_GRANT = 40`, `SparkPaymentProvider`, `SparkHoldEngineSlug` (`| 'ffmpeg_assemble'`), exact integer `calculateShotSparkCost()`, `validateTrialWalletRenderPolicy()`, `MIGRATION_0013_SPARK_CREDITS_SQL`, paired with server-only zero-dependency Stripe REST Checkout/session verification (`verifyStripeWebhookSignature`, `isStripeTestEventAllowed`, `createStripeSparkCheckoutSession`, `fetchStripeCheckoutSession`, `lookupStripeSessionByPaymentIntent`), Lemon Squeezy fallback (`verifyLemonSqueezySignature`), shared `signCheckoutCustomToken()`/`verifyCheckoutCustomToken()`, `resolveManagedEngineKey()`, `getSparkEnvReadiness()` (incl. `ffmpegWorkerAvailable`), and `reserve`/`settle`/`release`/`grant`/`reap` RPC wrappers (`service_role` only). |
| `src/lib/forge/use-spark-wallet.ts` & `src/components/maker/SparkTopUpModal.tsx` | Phase 12.1–12.2 Reactive Spark Wallet Store, Return Reconciliation & Lazy Top-Up Dialog | Deduplicated client store/event bus (`fableforge:spark-wallet-updated`), StrictMode-safe `?spark=success&session_id=cs_*` / `?spark=canceled` reconciliation calling `POST /api/maker/spark-wallet/verify-session`, `Sandbox Test Mode` pill, Stripe trust copy, and Warm Gallery `z-[70]` modal (`next/dynamic`) wired into `ForgeTopCommandBar` (`sm+`), `ForgeToolkitRack` (`view="bifrost"`), `ShotTakeBinDrawer`, and `QuickSparkLab`. |
| `src/lib/forge/bifrost-engines.ts` & `src/lib/forge/bifrost-server-adapters.ts` | Phase 12.0 Bifrost 2.0 Isomorphic Catalog & Server Multi-Engine Adapters | Pure client-safe 8-engine catalog (`BIFROST_ENGINE_CATALOG`), `resolveEffectiveEngineConnections()` (1-key `fal.ai` hub unlocking Seedance/Kling/Luma/Hailuo), `estimateBifrostTakeCostUsd()`, `normalizeBifrostUpstreamError()`, and server-only submit/poll/verify adapters (`gemini_veo`, `fal_ai` queue hub, `seedance` direct BytePlus ModelArk, `kling`, `luma`, `higgsfield`, `runway`, `hailuo`) enforcing `redirect: 'error'`, header-only auth, and secret redaction. |
| `src/lib/forge/byok-crypto.ts` & `src/lib/storage/byok-vault.ts` | Server Anti-SSRF / AES-256-GCM & Client Device-Only Key Vault | Enforces hardcoded HTTPS upstream allowlist (`ALLOWED_UPSTREAM_HOSTS`), redacts secrets (including `AQ.`/`AIza` tokens), validates provider key formats (`validateProviderKeyFormat`), encrypts cloud keys via `BYOK_ENCRYPTION_SECRET` / `BYOK_ENCRYPTION_KEY` (or deterministic SHA-256 `SUPABASE_SERVICE_ROLE_KEY` fallback when both explicit env vars are unset; explicit short secrets fail closed), and syncs device keys to cloud when available. |
| `src/lib/forge/gemini-omni-protocol.ts` & `src/app/api/forge/render/media/route.ts` | Gemini Omni 1.2 Flash Protocol Helper & Auth Media Proxy | Pure `gemini-omni-1.2-flash` Interactions API builder/parser (`steps[].content[]` + legacy `outputs[]`, skipping `thought`/non-video nodes, `background: true`, `store: true`, `delivery: 'uri'`, 2-frame `3..10s` clamp, inline negative folding), `AQ.`/`AIza` validator, provider alias & poster data-URL helpers (`GEMINI_BYOK_PROVIDER_ALIASES`, `isValidPosterDataUrl`), strict `validateGeminiMediaDownloadUri` / `validateGeminiInteractionUri` / `validateGeminiMediaProxyTarget` anti-SSRF guards, and auth-first chunked binary MP4 streaming proxy (`Cache-Control: private, no-store`, `Content-Disposition: inline`). |
| `src/lib/forge/gemini-media-preview-cache.ts` & `src/lib/forge/use-forge-take-media.ts` | Client Media Proxy Cache, Poster Store & Playback Hook | Deduplicated LRU (max `12`) Blob/object-URL cache for `POST /api/forge/render/media`, `selectPrimaryTakeForShot()`, `findRecoverableGeminiTake()`, `mergeShotTakesWithPriority()`, `resolveTakeProxyCacheKey()`, Safari-safe offscreen `<video muted playsInline>` + element canvas poster capture (`localStorage` `fableforge:take-posters:v2`, max `24`, `<= 45 KB` JPEG/WebP, `dialect_payload.posterDataUrl` server persistence via `PATCH /api/forge/takes`), and `useForgeTakeMedia` / `useShotPosterUrl` powering the Persistent Main-Desk Monitor in `FocusedShotInspector`, `AtelierFilmstripBar`, `ShotSequencerRoom` warmer, `ShotTakeBinDrawer`, `AnimaticPreviewModal`, and `FinishingTimelineRoom`. |
| `src/lib/forge/script-breakdown.ts` & `bible-compiler.ts` | Pure Script-to-Shot Breakdown & USCO Show Bible Compiler | Parses screenplays into `ForgeShotDraft[]` (decimal/ratio/`2.5D`-safe `SHOT_MARKER_RE`, `parseScreenplayDialogueLine()` rejecting ratios/timecodes/metadata + supporting `V.O.`/`O.S.`/`TELEPATHY` & two-line cues, `two_shot`/`medium_close_up`/`mcu` inference, `preferredPlatform`/`connectedProviders` deterministic routing, suppression-first assembly via `collectMatchingRuneSuppressTokens()`, and `sanitizePromptControlTagsRespectingQuotes()` stripping deprecated frame tags while preserving quoted dialogue & 5 TTS burst tags), estimates runtime pacing, assembles multi-model prompts, compiles `ShowBible` payloads (including multi-take human curation logs + Phase 23 sequence beat X-Ray cues & `sanitizeShotEditDecisions`), and holds `MIGRATION_0005_SQL`. |
| `src/lib/forge/ownership.ts` | Server-only Forge IDOR, Capability Guard & `no-store` Headers | Exports `FORGE_PRIVATE_NO_STORE_HEADERS` (`Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow` applied on auth/validation/error responses here and across `src/app/api/forge/finishing/route.ts`), `requireAuthenticatedRequest()`, `VALID_SHOT_TYPES` (incl. `two_shot`, `medium_close_up`), verifies `series` and `episode_plan_id` ownership, computes `resolveForgeCapabilities()`, and enforces Curator / Apprentice caps inside `/api/forge/*`. |
| `src/lib/forge/r2-vault-contract.ts`, `r2-vault-sigv4.ts`, `r2-vault-service.ts` & `src/app/api/forge/r2-vault/route.ts` | Phase 25–26 Sovereign Cloudflare R2 Shot Vault (`fableforge-odin-vault`) | Isomorphic client-safe `r2-vault-contract.ts` exports `MIGRATION_0022_SQL` (`3,372 B`), `R2_VAULT_MAX_VIDEO_BYTES`, `formatR2VaultMegabytes()`, and `isUnexpiredR2PresignedUrl()`. Server-only `r2-vault-sigv4.ts` (`node:crypto`, runtime window guard) implements RFC-3986 AWS4-HMAC-SHA256 presigned `GET`/`PUT` (signed `content-type`), `PUT`/`HEAD`/`DELETE`, 1,000-key XML Multi-Object Delete (`Content-MD5`), `.webm` & scoped `driving-clips/`/`masks/`/`stems/`/`motion-rigs/` keys, plus `resolveVaultOrHttpsAssetUrl()`. Unified auth-first `30/5m` rate-limited `/api/forge/r2-vault` supports take replace/sync/pin/outbox plus `presign_scoped_upload`/`finalize_scoped_upload`. |
| `src/lib/forge/nidavellir-contract.ts`, `vertex-veo-jwt.ts`, `src/lib/odin/odin-llm-router.ts`, `src/app/api/forge/nidavellir/route.ts`, `src/app/api/webhooks/{nidavellir,runware}/route.ts`, `CodeCanvasPlateModal.tsx`, `DrivingMotionSlot.tsx` & `deploy/nidavellir-modal/*` | Phase 26 5-Tier Economy Waterfall, Runware/Vertex Veo 3.1 Lite, Free Multi-LLM Router & Two-Tier Modal GPU Studio | Isomorphic `nidavellir-contract.ts` holds byte-identical `MIGRATION_0023_SQL` (`11,127 B`), `NIDAVELLIR_STUDIO_PASSES`, `BUILTIN_ODIN_MOTION_RIGS`, `CODE_CANVAS_TEMPLATES`, and byte limits. Server-only `vertex-veo-jwt.ts` mints RS256 OAuth assertions (`node:crypto`) for `veo-3.1-lite-generate-001` silent HD; `odin-llm-router.ts` cascades Gemini -> Groq -> OpenRouter -> deterministic fallback; `/api/forge/nidavellir` dispatches Tier 1/4 passes to Modal (`deploy/nidavellir-modal/modal_worker.py`); `/api/webhooks/{nidavellir,runware}` fail closed **`401`** when secrets are unset/invalid; `CodeCanvasPlateModal` exports `$0` `24fps` `1080p` plates and `DrivingMotionSlot` attaches webcam/clip/rig R2 motion slots. |
| `scripts/stress-test-suite.mjs` & `scripts/stress/*` | Phase 8.5–26 Full-Platform Adversarial Stress Harness | Node v22 in-memory TS runner orchestrating `engine-fuzz.ts` (360-shot/12-ep fuzz), `security-idor-ssrf.ts` (AST route auth/JSON-null/SSRF/crypto audit across `83` API routes incl. `nidavellir`, `webhooks/{nidavellir,runware}`, `r2-vault`, `stylize` & `render/sequence`), `static-design-a11y-audit.ts` (Warm Gallery/zero-mono/lazy/a11y/cleanup, `32/32` Odin route drift gate, `MIGRATION_0020_SQL` byte-identity check `7,848 B`), and live Supabase `0001`–`0008` `24/24` (`599/0`). |
| `next.config.ts` | Router Cache & bundle tuning | Enables `experimental.staleTimes` (`dynamic: 30, static: 180`) and `experimental.optimizePackageImports: ['lucide-react']` for sub-frame tab switches. |
| `src/lib/provenance/fingerprint.ts` | Universal pure-TS FIPS 180-4 SHA-256 provenance engine | Shared across `/api/badge/[slug]`, `/series/[slug]/certificate`, `ShowBibleTabs.tsx`, and `HeadlessBadgeModal.tsx`. Keep pure JS/TS (`TextEncoder` + bit math, zero `import 'crypto'`). |
| `src/lib/seo/og-theme.tsx` | Satori `next/og` Warm Gallery primitives & canonical origin | Single source of truth for `getCanonicalSiteOrigin()`, `OG_IMAGE_SIZE`, and pure-flex exhibition cards across `/`, `/series/[slug]`, `/creator/[handle]`, and `/claim/[token]`. |
| `src/lib/seo/json-ld.ts` | Escaped Schema.org structured data builders | Used by `/series/[slug]`, `/creator/[handle]`, and `/anthology/[theme]`. Escapes `<` as `\u003c`; omits `aggregateRating` when `count === 0`. |
| `src/lib/auth/staff-capabilities.ts` & `src/lib/auth/staff-rbac.ts` | Phase 11.9–24.3 Staff RBAC capability matrix & server engine | Pure client-safe 6-role (`super_curator`, `guild_curator`, `althing_producer`, `trust_moderator`, `infra_finops`, `support_agent`) × 24-capability matrix with `#57534E` / `#A63A22` ops AA contrast tokens in `STAFF_ROLE_META` + `sanitizeAuditMetadata()` / `parseBreakGlassEmails()`, paired with server-only `getStaffSession()` (first-login `user_id` auto-bind, break-glass fallback pre-`0011`), `requireStaffCapability()`, and `logStaffAudit()`. |
| `src/components/ops/*`, `src/components/admin/ConciergeIngestionStudio.tsx` & `src/app/curator/{layout,page,guild,althing,safety,system,team,concierge}/` | Phase 11.9–24.3 Modular Operations Cockpit & Mobile Hardening | Retires monolithic `AdminControlRoom.tsx` into desk-scoped routes: slim mobile `OpsShellNav` (`~164px` total top chrome), mobile flex-order priority in `OpsTriageLanding` & `TeamRbacDeskPanel`, `GuildDeskPanel` mobile KPI card below stage, collapsible mobile `SystemFinOpsDeskPanel` migration/rune lists (default `3` runes, `27,668px -> 4,917px`), `AlthingDeskPanel` static compliance badges replacing disabled checkboxes, `SafetyDeskPanel` / `OdinFoundryDeskPanel` `>=44px` & `>=16px` mobile sweeps, stage-first mobile `ConciergeIngestionStudio` (`.aspect-video` + quick-paste card + 4-step `mobileStep` switcher, `4,716px -> 279px`), `MediaQuarantineSlot`, `OathringEscrowSlot`, `NidavellirFleetSlot`, and `0011` copy helper. |
| `src/lib/auth/admin-guard.ts` | Server-only break-glass allow-list & canonical origin resolver | Preserved for backwards compatibility alongside `staff-rbac.ts` (scrubbed env var names from error messages) and supplies `resolveCanonicalOrigin()`. |
| `src/lib/data/queries.ts` | Central SSR & `unstable_cache` data loader | Deduplicates per-request auth via React `cache()`, keeps `isCurator` strictly `super_curator` (exposing `hasOpsAccess` & `canViewSchemaNotices`), caches cookie-free catalog reads via `unstable_cache`, and degrades gracefully on `isMissingSchemaError()`. |
| `src/components/layout/MobileBottomNav.tsx` | Persistent mobile capsule nav with sliding spring pill | Renders `NavTabIcons` solid-fill active icons, `<16ms` optimistic pointer highlights, idle `router.prefetch`, slimmed `54px` floating capsule (`px-2 py-1`, `min-h-[44px]` targets), and GPU `translate3d` sliding Warm Linen + terracotta indicator across `Fable · Explore · Forge · Vault · Maker`. |
| `src/components/nav/DesktopHeader.tsx` | Global sticky header (`50px` mobile / `65px` desktop) | Mobile `< md` renders `26×26px` borderless Double-F mark, borderless `h-7` ghost `Bounties`/`Althing` chips, Option A `👁` trigger (`data-testid="global-odin-trigger"`, `44×44` hit box dispatching `GLOBAL_ODIN_TOGGLE_EVENT` from `odin-events.ts`), and `30px` Curator shield / `32px` Avatar circles (`0px` overflow down to `360px`); desktop adds `👁 Ask Odin ⌘K` pill (`data-testid="global-odin-trigger-desktop"`, `hidden lg:inline` label). |
| `src/components/odin/GlobalOdinShell.tsx` & `src/lib/odin/odin-events.ts` | Phase 22 Omnipresent Global Odin Drawer & Root-Safe Event Bus | Lightweight `odin-events.ts` (`GLOBAL_ODIN_TOGGLE_EVENT`, `FORGE_ODIN_OPEN_EVENT`) prevents Forge catalog bloat in `layout.tsx` (shared FLJS `244 kB`); `GlobalOdinShell` listens for toggle + `Cmd+K`/`Ctrl+K`, defers to `[data-forge-odin-host="true"]` on `/forge` Desk, lazy-loads `OdinCounselChatPanel` (`app_guide` default, `? Guide` flip -> `GUIDE_OPEN_EVENT`, `100dvh` mobile / `430px` desktop rail). |
| `src/lib/odin/app-operations-registry.ts` & `src/lib/odin/platform-kb-auth.ts` | Phase 22 Zero-Drift App Atlas (`32/32` routes), `0020` SQL Constant & Curator KB Auth Helper | Isomorphic operational registry importing live counts from `genres`, `armory-style-gallery`, `finishing-look-engine`, `odin-audio-studio`, `bifrost-engines`, `classes`, `guild-progression`, `spark-credit-pricing`, and `field-guide-schema`; powers `searchLocalAppOperationsKb()`, `getContextualStarterPrompts()`, `validateAndSanitizeOdinPlatformKbAtlas()`, `MIGRATION_0020_SQL` (`7,848 B`, incl. idempotent `DO $$` widening `forge_shot_cards.shot_type` for `two_shot`/`medium_close_up`, byte-identity enforced by `scripts/stress/static-design-a11y-audit.ts`), and the Route Drift Gate. `platform-kb-auth.ts` isolates `checkPlatformKbStaffPermission()` outside Next.js 15 `route.ts`. |
| `src/app/api/odin/wayfinder/route.ts`, `src/app/api/forge/odin/project-docs/route.ts` & `src/app/api/curator/odin-platform-kb/route.ts` | Phase 22 Guest Wayfinder, Project Knowledge Vault & Platform KB Delta Sync APIs | Public rate-limited (`25/5m`, `<= 16 KB` -> `413`) `$0` `POST /api/odin/wayfinder` (`private, no-store`, `noindex, nofollow`, zero LLM/DB writes); auth-first owner-checked `project-docs` CRUD (`<= 15` docs/series, pre-`0020` fallback); Curator RBAC (`403`) SHA-256 delta sync `odin-platform-kb` reading uploaded `.odin-kb.json` or `../armory/odin-platform-kb/compiled-app-atlas.odin-kb.json` (`6` manuals, `42` chunks). |
| `src/lib/guide/field-guide-schema.ts`, `src/components/guide/QuickFieldGuideModal.tsx` & `src/components/guide/FloatingGuideCueOverlay.tsx` | Phase 14 Zero-Tap Quick Field Guide, 16 Launchers & Floating Cues | Pure colon-free schema (`FIELD_GUIDE_CARDS`, 5 Forge rooms, 3 simultaneous Bifrost render rails + `360p/720p/1080p` cost strip, 16 `FIELD_GUIDE_DESTINATIONS`, `ff_field_guide_return_v14` snapshot helpers); responsive bottom sheet / `2×2` desktop modal with `Instant Lookup` + dual-rAF exact-scroll `popstate` return; non-blocking `#C84B31` pulsing `?cue=` spotlight & `#191817` coach bar reading `data-guide-anchor` hooks across Forge, Vault, and Maker. |

> **Phase 22.2 Titan Precision Invariants (`b784d81`):** `odin-cortex-adapters`, `odin-platform-registry`, and `phase6-odin-bridge.types` now enforce Kling `3.0`/`4.5` draft TTL (`7`/`14`d) + dynamic `multi_prompt`, Seedance scout clamps, Runway Aleph/Gen-4.5 reshoot pricing, Veo `2.35:1`/`16:9` audio-stem cap exemption, stepped focal optics, and abbreviation-safe clamping. `script-breakdown`, `odin-motion-blueprints`, `odin-semantic-linter`, `odin-directory-guardrails`, and `odin-continuity-auditor` preserve beat grouping (`FinOps:` skip), keyframe-pair prose sanitization, `cropped`/opposite-side chirality precision, full-rank rune suppression (`isFootwearRune` kept on `baseBlob` for `exam-013`/`exam-044` Shot 2), and out-of-focus/possessive/prefix character-mention exemptions.
>
> **Phase 24.1 Mobile Pixel & SSR 404 Invariants (`d79baf8`):** `src/app/layout.tsx` sets `viewport.interactiveWidget = 'resizes-content'`; root `src/app/loading.tsx` moved into inline `<Suspense fallback={<HomeFeedSkeleton />}>` inside `src/app/page.tsx` to eliminate soft-`200` streaming masks; `src/app/creator/[handle]/layout.tsx` enforces a true-404 guard (`notFound()` when neither `getCreatorChannelData()` nor `FALLBACK_STUDIO_ROSTER` matches); WCAG AA text contrast tokens standardized to `#57534E` on linen (`#ECE9E1`) and `#A63A22` for terracotta ink (reserving `#C84B31` for hairline accents, dots, and progress bars).
>
> **Phase 24.2 `/forge` Mobile Pixel Invariants (`e3db06f`):** `SeasonBeatBoard.tsx` collapses sibling header/beats on mobile while `isEditorFocused` is true; `FocusedShotInspector.tsx` flips monitor-first (`order-1 sm:order-2`) and collapses secondary controls under `isPromptFocused`; `ComfyBridgeModal.tsx` renders stage-first (`order-1 lg:order-none`) with collapsible `<details>` mobile sections (`143.5px` work fold); `ShowBibleDrawer.tsx` wraps prompt rows (`flex-wrap sm:flex-nowrap`) so `Remove shot prompt` never clips at `360px`; `FinishingTimelineRoom.tsx` switches mobile decks via `FinishingMobileDeck` (`look` / `timeline` / `soundstage` / `export`) with stage-first `.aspect-video` (`275px` fold); `ForgeToolkitRack.tsx` orders presets before gallery on `<sm` (`order-5 sm:order-2`) with dynamic `(20)` count; all `/forge` & Maker modal inputs enforce `>= 16px` mobile font (`text-base sm:text-*`), `>= 44px` hit zones, `#57534E` / `#A63A22` AA contrast tokens (incl. placeholders & `odin-runes`), and `0` solid `#C84B31` buttons.
>
> **Phase 24.3 `/curator/*` Ops Mobile Pixel & Forge `no-store` Invariants (`85204bc`):** `FORGE_PRIVATE_NO_STORE_HEADERS` (`Cache-Control: private, no-store`, `X-Robots-Tag: noindex, nofollow`) guards auth/error responses in `src/lib/forge/ownership.ts` and `src/app/api/forge/finishing/route.ts`; `OpsShellNav` compresses mobile top chrome to `~164px`; `ConciergeIngestionStudio` renders a stage-first mobile `.aspect-video` + quick-paste card + 4-step `mobileStep` switcher (`4,716px -> 279px`); `SystemFinOpsDeskPanel` collapses applied migrations and Odin runes on mobile (default `3` runes, `27,668px -> 4,917px`); `OpsTriageLanding` and `TeamRbacDeskPanel` prioritize primary desk/form above migration notices via mobile flex `order-*`; `GuildDeskPanel` moves mobile KPIs below the header stage; `AlthingDeskPanel` renders static compliance badges instead of disabled checkboxes; and `staff-capabilities.ts`, `curator/layout.tsx`, and all ops panels standardize on `#57534E` / `#A63A22` AA contrast, `>= 16px` mobile inputs, and `>= 44px` touch targets (closing **52/52** Mobile Pixel Audit defects).

---

## 3. Immutable Baseline & Guardrails

1. **Protected Migrations & Secrets (Do Not Modify):**
   - `.env.local`
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_mvp_feed_library_pwa.sql`
   - `supabase/migrations/0003_class_system_and_curator_controls.sql`
   - `supabase/migrations/0004_maker_hub_and_canon_bounties.sql`
   - `supabase/migrations/0005_episodic_forge_world_vault.sql`
   - `supabase/migrations/0006_eye_of_odin_and_take_bin.sql`
   - `supabase/migrations/0007_comfy_bridge_and_xray_sync.sql`
   - `supabase/migrations/0008_finishing_suite_and_craft_proof.sql`
   - `supabase/migrations/0009_studio_bridge_and_briefs.sql`
   - `supabase/migrations/0010_vault_reels_lore_pilots_and_digests.sql`
   - `supabase/migrations/0011_staff_rbac_and_audit.sql`
   - `supabase/migrations/0012_bifrost_multi_engine_mesh.sql`
   - `0013_bifrost_spark_credits.sql`
   - `0014_cloud_ffmpeg_episode_renders.sql`
   - `supabase/migrations/0015_semantic_odin_multichar_and_keyframes.sql`
   - `0016_odin_active_multimodal_directory.sql`
   - `0017_odin_cortex_pgvector_and_motion_studio.sql`
   - `0018_odin_surgical_edit_voice_and_ost.sql`
   - `0019_odin_counsel_chat_and_muninn_memory.sql`
   - `0020_odin_global_kb_and_project_vaults.sql`
   - `supabase/migrations/0021_sequence_compiler_stylizer_and_graphic_finish.sql`
   - `supabase/migrations/0022_r2_shot_vault_and_orphan_outbox.sql`
   - Additive schema changes live exclusively in `supabase/migrations/0023_finops_waterfall_and_nidavellir.sql` (and subsequent numbered migrations).
2. **Server-Only Credentials:** `src/lib/supabase/admin.ts`, `src/lib/auth/admin-guard.ts`, `src/lib/auth/staff-rbac.ts`, `src/lib/forge/ownership.ts`, `src/lib/forge/byok-crypto.ts`, `src/lib/forge/bifrost-server-adapters.ts`, `src/lib/forge/vertex-veo-jwt.ts`, `src/lib/odin/odin-llm-router.ts`, `src/lib/forge/spark-stripe-server.ts`, `src/lib/forge/spark-credit-server.ts`, `src/lib/forge/ffmpeg-worker-protocol.ts`, `src/lib/forge/r2-vault-sigv4.ts`, and `src/lib/forge/r2-vault-service.ts` are imported exclusively inside server components, route handlers, and OG routes (`/api/out`, `/api/admin/*`, `/api/curator/*`, `/api/bounties*`, `/api/forge/*`, `/api/maker/byok*`, `/api/maker/spark-wallet*`, `/api/webhooks/stripe`, `/api/webhooks/lemonsqueezy`, `/api/webhooks/ffmpeg-worker`, `/api/webhooks/nidavellir`, `/api/webhooks/runware`, `/api/progression/claim`, `/api/studio/show-bible`, `/api/claim`, `/curator/**`, `/claim/[token]/**`, `layout.tsx`, `queries.ts`).
3. **Middleware Protection (`src/middleware.ts`):** Fast-Path A skips Supabase Auth RPCs when no `sb-*` cookie is present (`0ms` public navigation, immediate redirect on protected routes); Fast-Path B skips public route prefetches; redirects `/admin*` to `/curator*`; protects `/forge`, `/studio`, `/library`, `/vault`, `/curator*`, and dormant `OPS_SUBDOMAIN_HOST` ops paths (leaving DB-assigned staff authorization to fail-closed `src/app/curator/layout.tsx` `getStaffSession()`); keeps `/maker`, `/bounties*`, and `/claim/*` accessible.
