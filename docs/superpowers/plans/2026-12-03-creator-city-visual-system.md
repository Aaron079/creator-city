# Creator City Visual System Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Apply the approved Creator City visual system to the public home, shared navigation, project surfaces, marketplace, and delivery review while preserving existing workflows and canvas locks.

**Architecture:** Add a small set of site-level color and surface tokens without changing the dark canvas base. Build the homepage around the approved static glass-light-ribbon artwork, use one shared light navigation language for non-canvas pages, and restyle page shells with scoped tokens. Keep existing route destinations, auth behavior, API calls, and project/asset data flow intact.

**Tech Stack:** Next.js App Router, React, Tailwind CSS, CSS Modules, existing image and icon components.

---

## Files and ownership

- Modify `apps/web/src/app/globals.css`: declare the visual system tokens without changing global body defaults or canvas utility behavior.
- Create `apps/web/public/brand/glass-light-ribbon.png`: the approved Creator City abstract glass-light visual, generated as a static transparent art asset.
- Modify `apps/web/src/components/home/HomeLanding.tsx`: replace animated Aurora/pressure type and stacked cards with a static editorial hero and line-based capability sections; retain existing links and auth states.
- Modify `apps/web/src/components/layout/TopNavigation.tsx` and `nonCanvasShell.module.css`: align non-canvas navigation with the four primary areas and preserve every current destination through grouped links/search.
- Modify `apps/web/src/components/layout/PageTransition.tsx` and `apps/web/src/app/layout.tsx`: remove decorative route/cursor motion while preserving the `/create` full-height wrapper.
- Modify `apps/web/src/app/projects/page.tsx` and `dashboard/page.tsx`: apply shared project/workspace surfaces without changing API or local-cache behavior.
- Modify `apps/web/src/app/marketplace/page.tsx` and its existing listing presentation styles: align the market with the same editorial grid, color and interaction tokens.
- Modify `apps/web/src/app/projects/[id]/delivery/ProjectDeliveryClient.tsx` and `apps/web/src/components/delivery/DeliveryVersion*.tsx`: align delivery/review styling while retaining the approved one-player comparison behavior.

## Task 1: Establish tokens and static homepage

- [ ] Add the following tokens to `:root` in `apps/web/src/app/globals.css`; leave existing dark defaults and canvas-specific helpers unchanged.

```css
--cc-paper: #f7f8f6;
--cc-paper-raised: #ffffff;
--cc-ink: #14171b;
--cc-muted: #66717e;
--cc-line: #d8dde3;
--cc-blue: #2456d8;
--cc-red: #c85b4b;
--cc-glass: rgba(255, 255, 255, 0.78);
--cc-glass-line: rgba(39, 57, 79, 0.16);
```

- [x] Generate the approved glass-light-ribbon artwork as a transparent PNG with layered, flowing glass, silver-blue refraction, one restrained warm line, no frames, copy or UI; save it to `apps/web/public/brand/glass-light-ribbon.png`.
- [ ] In `HomeLanding.tsx`, remove `SoftAurora`, `TextPressure`, the reduced-motion branching, and the stacked-card perspective hero. Render the product title, short positioning line, existing create/BYOK links, and the new static artwork.
- [ ] Rebuild the next two homepage sections as a three-column capability grid and a provenance/rights strip separated by hairlines; keep all links and meanings intact.
- [ ] Confirm the component no longer imports motion-only homepage modules or contains looping/scroll/cursor effects.

## Task 2: Unify non-canvas navigation and remove decorative global motion

- [ ] Group existing navigation destinations under `项目`, `工作室`, `审片`, `市场`, and `更多`; keep every existing `href`, search keyword, authentication action, and canvas-entry handler reachable.
- [ ] Restyle the non-canvas header as a compact paper/ink bar with a single blue active indicator, clean dropdown panels, and focus-visible rings. Keep the existing dark canvas-route header branch unchanged.
- [ ] Update `PageTransition` to keep its pathname keying and full-screen height behavior but render children without opacity animation.
- [ ] Remove the global `NonCanvasSplashCursor` mount. Do not alter canvas pointer or node interactions.

## Task 3: Restyle project and market surfaces

- [ ] Apply the shared page background, title, section-label, border, and button tokens to `/projects` and `/dashboard` using scoped classes; preserve loading, empty, error, cache, and create-project behavior.
- [ ] Restyle `/marketplace` hero and listing cards to use a quiet image-first grid and thin rules; keep authorization/inquiry wording and disabled-payment behavior unchanged.
- [ ] Do not alter listing, project, membership, order, or payment APIs.

## Task 4: Restyle delivery and review surfaces

- [ ] Apply the approved page/title/section styling to the project delivery workspace and the version timeline, single player, and change summary.
- [ ] Keep existing snapshot, version selection, comment, rights, and token data flows unchanged.
- [ ] Preserve contrast, keyboard focus, reduced-motion support, and responsive layout.

## Task 5: Verify the redesign

- [ ] Review home, projects, dashboard, marketplace, and delivery at desktop and narrow viewport sizes.
- [ ] Run `cd apps/web && npx tsc --noEmit` and `npx next build`.
- [ ] Run `git diff --check` and confirm only listed visual-scope files changed.
- [ ] State `Confirmed experience impact: none`; no confirmed canvas-lock owner files are edited.

## Acceptance checklist

- Homepage uses the original Creator City glass-light-ribbon motif and contains no film frames, Aurora, kinetic type, cursor trail, or moving card stack.
- Non-canvas navigation and the primary public/workspace pages share one paper/ink/blue/vermillion system.
- Glass appears only in one focused inspector or featured surface; general content rests on matte backgrounds and fine rules.
- Existing route destinations, auth handling, project data, marketplace restrictions, delivery data, and canvas interactions remain intact.
- TypeScript and production build succeed; the preview has no horizontal overflow at narrow widths.
