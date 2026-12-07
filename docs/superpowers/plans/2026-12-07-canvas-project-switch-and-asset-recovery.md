# Canvas project switching and asset recovery Implementation Plan

> **For agentic workers:** Inline execution in the current worktree. Steps use checkbox syntax for tracking.

**Goal:** Make existing owner projects switchable from the canvas and restore display of an existing stored asset when its canvas URL expires.

**Architecture:** Reuse the authenticated owner-scoped projects API for a compact title-adjacent switcher. Use the authenticated asset-file route as a client-side fallback for a node already linked to an Asset; do not rewrite project or asset records.

**Tech Stack:** Next.js App Router, React, TypeScript, Prisma-backed existing APIs.

---

### Task 1: Add canvas project switcher

**Files:**
- Modify: `apps/web/src/components/create/VisualCanvasWorkspace.tsx`
- Modify: `apps/web/src/components/create/canvas.module.css` only if the existing canvas title styles cannot contain the small menu.

- [ ] Load `/api/projects?limit=50&sort=lastOpenedAt&scope=owned` when the project switch menu opens.
- [ ] Render returned project titles as buttons beside the current project title; keep the existing title rename action separate.
- [ ] Before switching, call the existing canvas navigation guard and local snapshot flush, then navigate to `/create?projectId=<selected id>`.
- [ ] Show loading, empty, and fetch-error states inside the menu without changing canvas data.

### Task 2: Recover display from linked stored media

**Files:**
- Modify: `apps/web/src/components/create/CanvasNodeCard.tsx`
- Modify: `apps/web/src/components/create/VisualCanvasWorkspace.tsx` only if its existing node props do not expose `assetId`.

- [ ] On media URL load failure, try `/api/assets/<assetId>/file` once when the node has an asset ID, then keep the existing failure UI if that request also fails.
- [ ] Do not classify an uploaded asset with an empty prompt as a missing generation input.
- [ ] Leave prompt-required diagnosis unchanged for a generation node with no linked asset.

### Task 3: Verify and deliver

**Files:**
- Verify: `apps/web/src/components/create/VisualCanvasWorkspace.tsx`
- Verify: `apps/web/src/components/create/CanvasNodeCard.tsx`
- Verify: `docs/CONFIRMED_EXPERIENCE_LOCKS.json`

- [ ] Run `cd apps/web && npx tsc --noEmit`.
- [ ] Run `cd apps/web && npx next build`.
- [ ] Run `pnpm experience:check` and its registered focused canvas checks.
- [ ] Review the diff for ownership, URL/signature exposure, persistence, and paid-generation side effects before deployment.
- [ ] Deploy the accepted commit and verify the project switcher plus recovered image in Chrome.
