# FableForge Engineering & Design Rules

## 1. Obsidian Cinema Palette
- **Background:** `#090A0F`
- **Surface:** `#12151E`
- **Elevated Card:** `#161B26`
- **Border:** `#1E2433`
- **Primary Text:** `#F8FAFC`
- **Muted Text:** `#94A3B8`
- **Accent Amber:** `#F59E0B`
- **Verified Emerald:** `#10B981`

## 2. Tri-Modal UX Philosophy
1. **Home (`/`) — Instagram-Style Vertical Discovery Stream:**
   - Sticky horizontal scrollable genre chips (`All`, `Cyberpunk`, `Sci-Fi`, `Fantasy`, `Thriller`, `Horror`, `Action`, `Drama`, `Experimental`, `Neo-Noir`).
   - Single-active-card `IntersectionObserver` viewport preview player (muted by default with explicit mute/unmute toggle). Inactive cards render crisp high-resolution thumbnails with tap-to-play.
   - Thumb-friendly action bar with 1–10 star rating control, library bookmark toggle, Show Bible quick-peek sheet, and prominent Amber "Watch Playlist →" link.
2. **Artist Page (`/creator/[handle]`) — YouTube-Style Creator Channel:**
   - Wide atmospheric channel banner, circular avatar, `@handle`, bio, external links, series/episode stats, Follow button, and owner edit CTA.
   - Tabs: *Playlists & Series*, *All Videos*, and *About & AI Stack* (with USCO human-guided verification count and `/api/out` affiliate links).
3. **Saved Library (`/library`) — Netflix-Style Personal Vault:**
   - Horizontal snap-scrolling swimlanes (`snap-x snap-mandatory`): *Continue Watching*, *Saved Series & Playlists*, *Followed Artists*, and *Top Rated*.

## 3. 4-State UI & Anti-Slop Contract
- **4-State UI:** Every route and async component must implement layout-stable **Loading** skeletons (`loading.tsx`), helpful **Empty** states with clear CTAs, human-readable **Error** recovery states, and overflow-safe **Populated** states.
- **TypeScript Strictness:** Zero `any` types. Explicitly type all API payloads, database rows, and browser events.
- **No Silent Catch Blocks:** Never write empty `catch {}` blocks—always log context (`console.error` / `console.warn`) or surface a user-friendly error message.
- **No Dead Controls:** Every interactive button, link, tab, and form control must be wired to real behavior or navigation.
- **Mobile Touch Targets:** Interactive touch targets must meet or exceed `44x44px` (`min-h-11 min-w-11` on mobile), and bottom docks must respect `env(safe-area-inset-bottom)`.

## 4. Zero-Cost Media & Security Rules
- **Zero-Cost Media Rule:** Never upload raw MP4/MOV video files to Supabase Storage. All video episodes reference external `video_provider` (`'youtube' | 'vimeo' | 'bunny_stream'`) and `video_external_id`.
- **Next.js 15 Async Discipline:** Always `await cookies()`, `await headers()`, `await params`, and `await searchParams`.
- **Server-Only Admin Credentials:** Never import `src/lib/supabase/admin.ts` or reference `SUPABASE_SERVICE_ROLE_KEY` in client components. Authenticated user mutations must run through `await createClient()` (`src/lib/supabase/server.ts`) so Postgres RLS is enforced.
- **Graceful `0002` Migration Fallback:** Data queries and mutation endpoints touching `0002` tables (`user_library_items`, `watch_progress`, `series_ratings`) must detect Postgres `42P01` and PostgREST `PGRST205` missing-table errors and degrade gracefully to empty arrays / `localStorage` fallbacks instead of crashing.
