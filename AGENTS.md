# FableForge — Universal AI Agent Instructions

Welcome to **FableForge**. Whether you are running in Antigravity, Cursor, Claude Code, Codex, Cline, or another assistant, follow these steps on every session:

## 1. Mandatory Startup Context
Before planning or editing code, read:
1. [PROGRESS_REPORT.md](PROGRESS_REPORT.md) — Current architecture, external Vercel/Supabase/Google Cloud setup, database ledger, chronological run log, and immediate next steps.
2. [.agent/rules.md](.agent/rules.md) — Design rules, engineering invariants, and the mandatory auto-update protocol.
3. [DESIGN.md](DESIGN.md) & [CODEBASE_GRAPH.md](CODEBASE_GRAPH.md) — Visual tokens and high-fan-in module dependencies.

## 2. Non-Negotiable Engineering & Design Guardrails
- **Active Theme (Warm Gallery Paper & Ink V3):** `#F6F4EF` Warm Alabaster Paper canvas, `#FFFFFF` elevated cards, `#ECE9E1` soft linen surfaces, `#191817` Deep Warm Charcoal ink & primary CTA pills (`#FAF9F6` text), `#C84B31` Cinema Terracotta accent, `#3B6E5C` Sage Green provenance check, and selective `#161514` stage solely for active cinema frames. **Never revert to dark-mode `#090A0F` or amber `#F59E0B`.**
- **$0/mo Zero-Video-Storage Rule:** Never store or upload raw `.mp4`/`.mov` files to Supabase Storage; all video playback uses external provider embeds (`youtube`, `vimeo`, `bunny_stream`).
- **Strict TypeScript & Next.js 15:** Zero `any`, zero unused symbols, zero empty `catch {}` blocks, `await` all `cookies()`, `headers()`, `params`, and `searchParams`, and `min-h-[44px]` mobile touch targets.
- **Security & Immutability:** Never modify `.env.local` or existing `supabase/migrations/*.sql` unless explicitly instructed, never import `src/lib/supabase/admin.ts` in client code, and never write secrets, API keys, or OAuth client secrets into Markdown or logs.

## 3. Mandatory Verification & Auto-Update Protocol
1. After code changes, run and pass:
   ```bash
   npx tsc --noEmit && npm run lint && npm run build
   ```
2. **Before giving your final reply on every completed task/run:**
   - Update `PROGRESS_REPORT.md` (`Last Updated`, branch/commit/status, prepend a new Section 5 run log entry, and refresh Sections 3/4/6 if routes, schemas, or priorities changed).
   - Scan `PROGRESS_REPORT.md` to guarantee zero secrets or tokens were leaked.
