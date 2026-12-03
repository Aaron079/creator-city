# Delivery Version Comparison Implementation Plan

> **For agentic workers:** Use `superpowers:executing-plans` to implement this plan task-by-task. Keep the changes scoped to the delivery version feature.

**Goal:** Add a polished, timeline-led delivery version comparison with immutable submission snapshots and a calm, responsive single-player review surface.

**Architecture:** Each explicit customer submission receives a per-project revision number and a frozen, versioned JSON snapshot on its `DeliveryShare`. A read-only project API returns sanitized snapshots and deterministic differences; project delivery UI renders the timeline, one selected-media player, and grouped changes. Public token pages continue to expose only the share bound to that token.

**Tech Stack:** Next.js 14 App Router, React, Tailwind CSS, Prisma/PostgreSQL, existing delivery and review components.

---

## Files and ownership

- Modify `apps/server/prisma/schema.prisma`: add a transactional per-project delivery revision counter and formal revision/snapshot fields on `DeliveryShare`.
- Create `apps/server/prisma/migrations/20261204000000_delivery_version_snapshots/migration.sql`: add nullable revision/snapshot fields, counter default, and the composite uniqueness/index constraints.
- Modify `apps/web/src/app/api/projects/[projectId]/delivery/submit/route.ts`: create the formal version and item snapshot atomically.
- Modify `apps/web/src/app/api/projects/[projectId]/delivery/route.ts`: create/reuse only a draft share, never reopen a submitted revision as a draft.
- Modify `apps/web/src/app/api/projects/[projectId]/delivery/items/route.ts`: reject mutations of a submitted revision; leave ordinary draft links editable.
- Modify `apps/web/src/lib/delivery/service.ts`: return draft separately from formal history and serialize frozen snapshots for internal history and token-specific public delivery.
- Create `apps/web/src/lib/delivery/version-diff.ts`: normalize snapshots and calculate stable-identity item, provenance, rights, and comment-count differences.
- Create `apps/web/src/app/api/projects/[projectId]/delivery/revisions/route.ts`: read project revisions only after `getProjectAccess(...).canRead` succeeds; never return other projects' snapshots.
- Modify `apps/web/src/app/projects/[id]/delivery/page.tsx` and `apps/web/src/app/projects/[id]/delivery/ProjectDeliveryClient.tsx`: pass and render revision data in the creator's delivery workspace.
- Create `apps/web/src/components/delivery/DeliveryVersionTimeline.tsx`, `DeliveryVersionPlayer.tsx`, and `DeliveryVersionChanges.tsx`: keep timeline, media rendering, and diff groups focused.
- Do not change the generic project version store, payment, team, chat, or canvas modules.

## Visual and interaction direction

- Keep the existing dark professional review environment. Use graphite surfaces, soft white typography, and restrained cool-cyan for the active revision. Use semantic green/amber/red only for status changes.
- Create hierarchy with generous spacing, fine borders, precise type sizes, and stable alignment. Avoid decorative gradients, heavy shadows, and visual noise.
- Timeline nodes and actionable rows use a short 150–180 ms ease-out transition. Hover only lifts by 1 px and gently brightens the border/surface; it never changes layout. The selected revision remains clearly selected when not hovered.
- Make the whole timeline node the target. Give controls comfortable hit areas, a visible `focus-visible` treatment, and `motion-reduce:transition-none` behavior.
- Keep the layout responsive: horizontal scrolling timeline on narrow screens, player above the change summary, and no clipped controls.

## Task 1: Add explicit revision storage

**Files:**
- Modify `apps/server/prisma/schema.prisma`
- Create `apps/server/prisma/migrations/20261204000000_delivery_version_snapshots/migration.sql`

- [ ] Add `Project.deliveryRevisionCounter Int @default(0)`.
- [ ] Add nullable `DeliveryShare.revisionNo Int?` and `snapshotJson Json?`; add `@@unique([projectId, revisionNo])` and `@@index([projectId, revisionNo])`.
- [ ] Add a migration that gives existing projects a zero counter and leaves old shares without a revision or snapshot. Do not infer revisions for old rows.
- [ ] Run `cd apps/web && pnpm prisma:generate` to update the shared Prisma client.

## Task 2: Freeze each explicit customer submission

**Files:**
- Modify `apps/web/src/app/api/projects/[projectId]/delivery/submit/route.ts`
- Modify `apps/web/src/app/api/projects/[projectId]/delivery/items/route.ts`

- [ ] Keep current project write-access and item ownership checks.
- [ ] In one Prisma transaction, increment `Project.deliveryRevisionCounter`, create `DeliveryShare` with the returned `revisionNo`, create ordered `DeliveryItem` rows, and write snapshot JSON to that share. The atomic project counter update serializes concurrent submissions and rolls back if any later write fails.
- [ ] Snapshot each item's delivery-item id, stable asset/canvas ids, type, title, URL/content reference, order, source/provider, source asset ids, and the whitelisted rights fields used by public delivery. Use the submitted asset/node values inside the same transaction; never backfill snapshots from future reads.
- [ ] Keep ordinary `POST /delivery` shares as drafts without a revision number. Reuse only the latest `revisionNo: null` share; create a new draft when none exists.
- [ ] In the add-item route, reject a share with non-null `revisionNo` using the existing JSON error format. Draft shares remain editable.

## Task 3: Add deterministic read and diff services

**Files:**
- Create `apps/web/src/lib/delivery/version-diff.ts`
- Modify `apps/web/src/lib/delivery/service.ts`
- Create `apps/web/src/app/api/projects/[projectId]/delivery/revisions/route.ts`

- [ ] Define the snapshot's `schemaVersion: 1` shape in the helper and ignore fields not in the snapshot contract.
- [ ] Compare items by `assetId`, then `canvasNodeId`; classify only unmatched items as added/removed. Classify a replacement only for the same stable canvas node whose media reference changed. Do not pair unrelated new assets by title or text similarity.
- [ ] Compare only the snapshotted source and rights fields. Render absent values as `未记录`; omit unchanged fields.
- [ ] Return comment counts and each revision's recorded status counts. Do not infer that comments across shares are the same issue without an explicit relationship.
- [ ] Add an authenticated GET route. Return 401 when signed out, 404 for a missing project, 403 without read access, and a sanitized revision list plus the requested comparison. Reject revision ids that are absent or belong to another project.
- [ ] Update the public delivery loader to read the frozen snapshot for formal revisions; leave legacy draft shares on the existing relation-based serializer and do not expose sibling revisions by token.
- [ ] Change `loadProjectDelivery` to return the latest editable draft as `share` and formal revisions as a separate ordered list. Keep old revision-less links readable by token, but never label them as confirmed historical versions.

## Task 4: Build the timeline and single-player review surface

**Files:**
- Create `apps/web/src/components/delivery/DeliveryVersionTimeline.tsx`
- Create `apps/web/src/components/delivery/DeliveryVersionPlayer.tsx`
- Create `apps/web/src/components/delivery/DeliveryVersionChanges.tsx`
- Modify `apps/web/src/app/projects/[id]/delivery/page.tsx`
- Modify `apps/web/src/app/projects/[id]/delivery/ProjectDeliveryClient.tsx`

- [ ] Load formal revisions for the authorized project and pass only serialized version data to the client component.
- [ ] Keep the mutable draft share state separate from the newest formal submission. After submission, retain the editable draft or create a fresh draft on the next edit; do not point add-item operations at a frozen revision.
- [ ] Render the timeline in the delivery workspace. Select newest and previous by default; allow choosing any two revision buttons. For one revision show the no-previous-version state; for no revisions show a concise prompt to submit a delivery.
- [ ] Render one selected revision at a time. Support the existing image/video/audio/text/file delivery types, show an explicit unavailable state for missing media URLs, and switch between the compared versions without mounting two players.
- [ ] Render grouped item, rights/provenance, and comment-count differences from the server helper. Clearly distinguish added, removed, changed, and unchanged groups.
- [ ] Apply the visual direction above using existing Tailwind conventions. Use semantic buttons, `aria-pressed` on version selection, persistent selected-state styling, `focus-visible` rings, 150–180 ms ease-out hover feedback, and reduced-motion classes.
- [ ] Keep the public delivery page scoped to one token-bound revision; add only minimal revision label metadata where needed.

## Task 5: Build and review the implementation

**Files:**
- No additional file changes unless the build points to a feature-scoped issue.

- [ ] Run `cd apps/web && npx tsc --noEmit`.
- [ ] Run `cd apps/web && npx next build`.
- [ ] Review the rendered timeline, selection feedback, focus state, responsive layout, and reduced-motion behavior in the existing local web app before describing the work as complete.
- [ ] Confirm `git status` contains only this feature's intended changes; preserve `.superpowers/` and `docs/superpowers/plans/2026-09-08-canvas-node-and-editor-resize.md`.

## Acceptance checklist

- Formal version numbers are sequential per project and assigned in the same transaction as the immutable snapshot.
- Draft links are excluded from history and stay editable; submitted versions reject item mutation.
- Source asset edits after submission do not change historical media references, provenance, rights, or comparison output.
- The creator can select any two versions, sees the newest/previous pair by default, and reviews one player at a time.
- Public tokens expose only their own version and retain existing disabled/expired behavior.
- Changes are deterministic and never use AI or text-similarity guesses.
- Visual feedback feels restrained and immediate under pointer and keyboard use, with no layout shift and reduced-motion support.
- `tsc --noEmit` and `next build` both complete successfully.
