# Professional Spatial Previs Phase 1 Implementation Plan

> **For agentic workers:** Execute inline in the approved phase order. Steps use checkbox (`- [ ]`) syntax; behavior changes start with a failing test.

**Goal:** Replace the coarse spatial-previs demo with a reference-image-quality director stage where actor and camera keyframes are independently selected, edited, and previewed for up to 30 seconds.

**Architecture:** Keep React Three Fiber and the current project snapshot. Add backward-compatible immutable state operations for isolated actor/camera points, then compose the panel from a 3D stage, camera/detail monitors, a compact timeline, and a selection-driven inspector. Use verified CC0 glTF assets instead of treating primitive placeholders as finished models.

**Tech Stack:** Next.js 14, React 18, TypeScript, React Three Fiber, Drei `useGLTF`/`OrbitControls`, Three.js, `tsx`/node:test, Playwright.

**Design spec:** `docs/superpowers/specs/2026-12-07-spatial-previs-professional-director-design.md`

---

## Files and responsibilities

| Path | Responsibility |
| --- | --- |
| `apps/web/src/lib/spatial-previs-lite/state.ts` | Version 2 state and v1-to-v2 normalization. |
| `apps/web/src/lib/spatial-previs-lite/editing.ts` | Immutable add, patch, and delete for one actor/camera point. |
| `apps/web/src/lib/spatial-previs-lite/state.test.ts` | Migration, 30-second ceiling, independent-track and point-operation tests. |
| `apps/web/src/components/create/spatial-previs-lite/SpatialPrevisPanel.tsx` | Modal state, selection, playhead and responsive composition. |
| `apps/web/src/components/create/spatial-previs-lite/SpatialPrevisStage.tsx` | Main room, real set props, character, camera frustum, trajectories and selectable points. |
| `apps/web/src/components/create/spatial-previs-lite/SpatialPrevisMonitor.tsx` | Synchronized camera and structural detail views. |
| `apps/web/src/components/create/spatial-previs-lite/SpatialPrevisTimeline.tsx` | Independent actor/camera timeline rows and point controls. |
| `apps/web/src/components/create/spatial-previs-lite/SpatialPrevisInspector.tsx` | Precise editing for only the selected point. |
| `apps/web/public/assets/spatial-previs/` | Optimized CC0 glTF assets and `ASSETS.md` source/license records. |
| `apps/web/tests/e2e/spatial-previs-director.spec.ts` | Browser acceptance for layout, independent edits, and time limit. |

## Task 1: Point-level state operations

**Files:** modify `state.ts`, create `editing.ts`, modify `state.test.ts`.

- [ ] **Step 1: Write failing tests.** Import operations from `./editing`, then add:

```ts
test('migrates v1 while preserving camera aim', () => {
  const current = createDefaultSpatialPrevis('p1')
  const aim = { ...current.camera.keyframes[1]!.target }
  const v1 = {
    ...current, version: 1,
    actor: { ...current.actor, keyframes: current.actor.keyframes.map(({ headingDeg, actionClipId, ...point }) => point) },
    camera: { id: current.camera.id, keyframes: current.camera.keyframes },
  }
  const result = normalizeSpatialPrevis(v1, 'p1')
  assert.equal(result.version, 2)
  assert.equal(result.camera.followActor, false)
  assert.deepEqual(result.camera.keyframes[1]?.target, aim)
  assert.equal(result.actor.keyframes[1]?.headingDeg, 0)
})

test('patching an actor point leaves camera data unchanged', () => {
  const state = createDefaultSpatialPrevis('p1')
  const camera = structuredClone(state.camera)
  const next = patchActorKeyframe(state, 'actor-1-mid', { position: { x: 4, y: 0.2, z: 3 } })
  assert.deepEqual(next.camera, camera)
  assert.deepEqual(next.actor.keyframes[1]?.position, { x: 4, y: 0.2, z: 3 })
})

test('patching a camera point leaves actor data unchanged', () => {
  const state = createDefaultSpatialPrevis('p1')
  const actor = structuredClone(state.actor)
  const next = patchCameraKeyframe(state, 'camera-1-mid', { position: { x: 1, y: 3, z: 4 } })
  assert.deepEqual(next.actor, actor)
  assert.deepEqual(next.camera.keyframes[1]?.position, { x: 1, y: 3, z: 4 })
})

test('insert and remove operations touch only the named point and track', () => {
  const state = createDefaultSpatialPrevis('p1')
  const inserted = insertActorKeyframe(state, 'actor-extra', 4)
  assert.equal(inserted.actor.keyframes.find((point) => point.id === 'actor-extra')?.timeSec, 4)
  const removed = removeActorKeyframe(inserted, 'actor-extra')
  assert.equal(removed.actor.keyframes.some((point) => point.id === 'actor-extra'), false)
  assert.deepEqual(removed.camera, state.camera)
})
```

Replace the existing test that expects the camera to follow the actor with assertions that `followActor` is false and stored camera targets remain independent. Run `cd apps/web && pnpm exec tsx --test src/lib/spatial-previs-lite/state.test.ts`; verify the new tests fail first.

- [ ] **Step 2: Implement v2 state and operations.** Add `headingDeg: number` and `actionClipId: string | null` to actor keyframes, `followActor: boolean` to camera state, and set state `version: 2`. Implement `patchActorKeyframe`, `patchCameraKeyframe`, `insertActorKeyframe`, `insertCameraKeyframe`, `removeActorKeyframe`, and `removeCameraKeyframe` in `editing.ts`. Each takes stable ids, clones only the selected track/point, clamps time to `[0, durationSec]`, sorts by time, rejects duplicate ids, and keeps at least one point. Insert samples only its own track. Do not generate ids with `Date.now()`; the panel passes a `crypto.randomUUID()` id.

Update `normalizeSpatialPrevis` to accept v1/v2, preserve all valid v1 positions/targets/times, supply actor heading 0/action null and camera follow false, and return v2. Keep the current 5–30 second bounds and duration scaling. Run the state test again; expected all state tests pass. Commit `feat: isolate spatial previs keyframe edits`.

## Task 2: Reference-quality 3D stage and assets

**Files:** create `SpatialPrevisStage.tsx`, create `apps/web/public/assets/spatial-previs/ASSETS.md` and optimized glTF assets, modify `SpatialPrevisPanel.tsx`, create `apps/web/tests/e2e/spatial-previs-director.spec.ts`.

- [ ] **Step 1: Add a failing browser visibility test.** Open an existing canvas project, click `空间预演 3D`, and assert the main `三维导演台`, actor/camera models, and distinct selectable track points are visible. Verify failure because the asset-backed stage and separate point markers do not exist yet. Camera and structural detail monitors are added and asserted in Task 3.
- [ ] **Step 2: Source assets.** Use the official [Poly Haven Sofa 02 page](https://polyhaven.com/a/sofa_02) (CC0, 3K tris; choose glTF and 1K/2K textures) and the free portion only of the official [Quaternius Universal Base Characters pack](https://quaternius.com/packs/universalbasecharacters.html) (CC0 humanoid rig). No paid asset or reconstruction call. Record selected asset URL, author, license, original size, optimized file, and checksum in `ASSETS.md`. If the needed model is not available without charge, choose another verified CC0 free model; do not buy one.
- [ ] **Step 3: Implement `SpatialPrevisStage`.** Use `Canvas`, `useGLTF`, and `OrbitControls`. Match the reference’s wide three-quarter cutaway room: two walls/windows, floor joints, detailed sofa, table/chairs, realistic scale, subtle clay material, soft key/fill lighting and contact shadows. Preserve the teal actor and brass camera markers as restrained color accents. Draw separate actor/camera paths and keyframe markers, camera body and a four-ray view frustum. Add explicit actor/camera focus selection so a drag can only move the selected track. Clone glTF scene and materials before recoloring; normalize loaded model bounds without changing persisted coordinates.
- [ ] **Step 4: Add browser assertions for track point markers.** Each actor and camera keyframe renders a selectable element with stable keyframe id and selected styling. Selecting a point changes selection only, not playhead or scene data. Run `cd apps/web && pnpm exec playwright test tests/e2e/spatial-previs-director.spec.ts --project=chromium`; expected visible regions and marker behavior pass. Commit `feat: add detailed spatial previs stage`.

## Task 3: Independent inspector and live monitors

**Files:** create `SpatialPrevisInspector.tsx`, create `SpatialPrevisMonitor.tsx`, modify `SpatialPrevisPanel.tsx`, extend the browser spec.

- [ ] **Step 1: Add failing live edit assertions.** Select actor point `actor-1-mid`, set accessible field `人物点 X 坐标` to `2.4`, verify it remains selected, and verify camera position, target, focal length and point times are unchanged. Then select a camera point, edit `摄影机点 X 坐标`, and verify actor times/positions are unchanged.
- [ ] **Step 2: Implement selection-driven precision controls.** Keep selection local: `type SpatialSelection = { track: 'actor' | 'camera'; keyframeId: string }`. Provide selected-point time and XYZ; actors also expose heading/action reference, cameras target XYZ/focal length. Route edits only through matching `patch*Keyframe`. Drag handlers receive the selected keyframe id and never infer a saved point from the interpolated playhead. Default camera aim stays independent. An explicit follow switch derives aim at render time and never overwrites stored camera targets.
- [ ] **Step 3: Implement two synchronized right-hand views.** Camera monitor uses the selected camera pose/focal length; structure-detail monitor shows a close view of room architecture/furniture. Both update from the shared scene state. Desktop layout uses the main stage at roughly 68% width with both monitors stacked at right; keep inspector and timeline compact below the view area. At tablet width, stack without horizontal clipping.
- [ ] **Step 4: Run the browser test.** Run `cd apps/web && pnpm exec playwright test tests/e2e/spatial-previs-director.spec.ts --project=chromium`; expected actor/camera edits remain isolated and both views respond live. Commit `feat: edit spatial previs points independently`.

## Task 4: Compact independent timeline

**Files:** create `SpatialPrevisTimeline.tsx`, modify `SpatialPrevisPanel.tsx`, extend browser spec.

- [ ] **Step 1: Add failing timeline assertions.** Assert exactly two tracks (`人物`, `摄影机`), stable ids on points, click selecting only that id, add-at-playhead modifying only its own track, and delete removing only the selected point. Assert duration options do not exceed 30 seconds.
- [ ] **Step 2: Implement timeline.** Props: `actorFrames`, `cameraFrames`, `durationSec`, `playhead`, `selection`, `onSelect`, `onAddActor`, `onAddCamera`, `onDeleteSelected`. Render thin separated rows, round actor markers and diamond camera markers. `onSelect` changes only selection. Add handlers pass `crypto.randomUUID()` and current playhead to a track-specific insert operation. Disable delete when the track has one point. Keep timeline and time controls visible without shrinking the stage/monitors below the reference layout.
- [ ] **Step 3: Verify tests.** Run `cd apps/web && pnpm exec tsx --test src/lib/spatial-previs-lite/state.test.ts && pnpm exec playwright test tests/e2e/spatial-previs-director.spec.ts --project=chromium`; expected all tests pass and 30 seconds is the maximum. Commit `feat: add independent spatial previs timeline`.

## Task 5: Creator City Spatial Director Agent

**Files:** modify `apps/web/src/lib/global-providers/types.ts`, `openaiText.ts`, `openaiText.test.ts`, and `apps/web/src/app/api/agents/text/route.ts`; create `apps/web/src/lib/spatial-previs-lite/director-plan.ts` and tests; create `SpatialDirectorAgent.tsx`; modify `SpatialPrevisPanel.tsx`.

- [ ] **Step 1: Add failing contract tests.** Test `spatial_director` server prompt contains the safety/output rules; test parsing a valid plan; reject non-JSON, unsupported actions, negative/over-30-second points, missing IDs/coordinates, and points outside current project room bounds; test applying an actor-only plan preserves camera byte-for-byte, applying camera-only preserves actor, and an invalid plan changes neither.
- [ ] **Step 2: Implement structured response contract.** Add the `spatial_director` text mode with a fixed server-side system prompt; this mode must ignore/reject client-provided `systemPrompt`. Request context contains only the current duration and actor/camera keyframes needed to plan. The response is JSON with schema version, concise explanation, warnings, and optional complete actor/camera tracks. Validate the JSON locally before showing it; unsupported or malformed responses are errors and never mutate state.
- [ ] **Step 3: Add a compact in-panel Agent.** Let the user describe a scene/blocking/camera request. Show “本次预计 5 积分” before explicit submit; do not call on modal open, preview playback, local edits, or plan application. Show proposal summary and track-by-track before/after diff. “应用方案” requires explicit click, and only replaces tracks present in the validated plan; unchanged tracks remain untouched. Plan can be canceled without changing state. Agent never calls image/video generation or reconstruction.
- [ ] **Step 4: Verify without a real model call.** Use unit tests and a mocked route/client response. Do not call the paid provider during tests or browser acceptance. Run focused state/director-plan/text prompt tests, type-check, and lint. Commit `feat: add spatial director agent proposals`.

## Task 6: Phase-1 verification, push, and deployment

- [ ] **Step 1: Verify behavior and types.** Run `cd apps/web && pnpm exec tsx --test src/lib/spatial-previs-lite/state.test.ts && pnpm exec playwright test tests/e2e/spatial-previs-director.spec.ts --project=chromium && npx tsc --noEmit`; expected all tests and typecheck pass.
- [ ] **Step 2: Verify experience locks and production build.** From root run `pnpm experience:check`, then `cd apps/web && npx next build`; expected all seven confirmed experience locks pass and build is successful. Do not change non-director canvas surfaces.
- [ ] **Step 3: Inspect production-size experience.** In the logged-in user project, verify the reference-like room perspective, visible independent trajectories, camera/detail views, selected-point editing, no cross-track edits, and 30-second cap. Do not save new preview positions or trigger generation.
- [ ] **Step 4: Publish phase 1.** Push the approved feature branch, deploy the web app to its existing Vercel production project, and verify READY plus the user's project URL. This phase changes only the web app; do not redeploy the Aliyun executor.

## Self-review and phase boundaries

- Phase 1 covers v1 migration, isolated point CRUD, selection/inspector, reference composition, camera/detail views, 30-second cap, Director Agent V1 proposal/review/apply, tests and live acceptance.
- Phase 2 is a separate plan for upload/reconstruction after service contract and cost boundaries; no paid processing is called in phase 1.
- Phase 3 is a separate plan for licensed motion clips; phase 1 reserves `actionClipId: null` only.
- Phase 4 is a separate plan for provider-neutral/API-specific shot packages.
- Asset downloads are CC0 and free-only; if the official free portion lacks an acceptable actor or prop, stop asset selection at that point and report the exact gap instead of buying a pack or shipping a placeholder.
