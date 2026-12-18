# FableForge V3 Design System — "Warm Gallery Paper & Ink"

> Museum-grade editorial cinema design system pairing soft warm alabaster paper (`#F6F4EF`) and pure warm white folios (`#FFFFFF`) with deep charcoal ink (`#191817`), Newsreader editorial serifs, and restrained terracotta (`#C84B31`) cues.

---

## 1. Color Tokens

| Role | Token | Hex | Usage |
| --- | --- | --- | --- |
| Canvas Background | `surface` | `#F6F4EF` | Warm Alabaster Paper app canvas |
| Card & Sheet Surface | `surface-container` | `#FFFFFF` | Elevated Living Storyboard folios, playlist cards, drawers |
| Subtle Surface / Chips | `surface-container-high` | `#ECE9E1` | Soft Linen Stone chips, search pills, Director's Note cards |
| Dashed / Sketch Surface | `surface-subtle` | `#F1EFEA` | `+ New Board` intake card, 35mm perforation wells |
| Matted Bezel Frame | `surface-mat` | `#ECEAE4` | `4px` double-bezel gallery mat around Curated Storyboards |
| Hairline Borders | `outline` / `outline-variant` | `#E2DFD7` / `#DCD9D0` | `1px solid` gallery hairlines, dividers, input strokes |
| Primary Ink & Primary CTA | `primary` / `on-surface` | `#191817` | Headings, active nav icons, solid charcoal CTA pills (`#FAF9F6` text) |
| Primary Pill Text | `on-primary` | `#FAF9F6` | Crisp warm off-white text on `#191817` or `#161514` surfaces |
| Secondary Metadata Ink | `on-surface-variant` | `#6E6A63` | Muted Warm Taupe metadata (WCAG AA >= 4.5:1 on `#F6F4EF` & `#FFFFFF`) |
| Restrained Accent | `accent` | `#C84B31` | Cinema Terracotta — strictly for `2px` progress hairlines, `4px–5px` active indicator dots, chapter ticks, and star/NEW cues. **Zero yellow/amber buttons.** |
| Trust & Provenance | `secondary` | `#3B6E5C` | Muted Sage Green verified checkmarks & USCO provenance badges (`#E6EFEA` tint) |
| Selective Cinema Stage | `cinema-stage` | `#161514` | Matte Warm Espresso framing active video players & film stills |

---

## 2. Typography (`next/font/google`) — Two-Font Editorial Lock (Zero Monospace)

1. **Editorial Serif — `Newsreader`** (`--font-newsreader`)
   - Wordmark (`FableForge`), series titles, hero overlays, creator display names, and section headers.
   - Tight tracking (`-0.02em` to `-0.01em`), weights `400`, `500`, `600`, `700`.
2. **Humanist Sans — `Plus Jakarta Sans`** (`--font-plus-jakarta`)
   - All UI controls, filter pills, descriptions, navigation labels (`Fable`, `Explore`, `Forge`, `Vault`, `Maker`, `Curator`), metadata tags, durations (`02:14`), aspect ratios (`2.35:1`), SHA-256 hashes, and numeric counters using `tabular-nums` (zero monospace typefaces).

---

## 3. Spacing, Elevation & Shapes

- **Page Gutters:** `16px–20px` mobile horizontal margins, `24px` desktop gallery container (`max-w-7xl`).
- **Elevation:** Diffused warm ambient shadows (`0 6px 24px rgba(25,24,23,0.06)`, `0 8px 30px rgba(25,24,23,0.10)`) paired with `1px solid #E2DFD7` hairlines—never heavy dark borders.
- **Radii:**
  - `rounded-full` (`9999px`): Floating bottom capsule nav, primary `#191817` CTA pills, genre/filter chips, creator avatars.
  - `rounded-2xl` (`16px`): Living Storyboard outer folio, Artist Collage cards, Show Bible drawer, modals.
  - `rounded-xl` (`12px`): Active Board mini-cards, matted bezel frames, Director's Note, Episode sorter rows.
  - `rounded-lg` (`8px`) / `rounded-md` (`6px`): 35mm chapter cards and inner cinema thumbnails.
- **Touch Targets & Safe Area:** All interactive controls maintain `min-h-[44px]` (`min-w-[44px]` for icon buttons); bottom capsule respects `env(safe-area-inset-bottom)`.

---

## 4. Selective Cinema Stage & 35mm Motif

- **Cinema Stage (`#161514`):** Used solely to frame active `<SequentialPlayer />` viewports and cinema thumbnails so video stills pop against `#F6F4EF` paper.
- **35mm Filmstrip Perforations:** Rendered with clean HTML/CSS/SVG using **7 vertical rounded-rectangle sprocket cutouts** (`4px × 5px`) inside `#ECE9E1` header bands and bottom `16px` micro-timeline ruler/waveform SVG tracks.

---

## 5. 4-State UI Contract

Every route and asynchronous workspace implements:
1. **Loading:** Warm `#ECE9E1` shimmer skeletons matching final layout geometry (`loading.tsx`).
2. **Empty:** Calm gallery message with a `#191817` primary CTA (`Open Creator Studio`, `Reset Filter`, `Browse Discovery Stream`).
3. **Error:** Human-readable explanation with `#C84B31` accent and 1-tap retry link/button.
4. **Populated:** Responsive mobile-first & desktop editorial layout with overflow protection and zero unintended `...` truncation on key provenance and director lines.
