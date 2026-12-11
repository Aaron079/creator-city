# Spatial Previs Motion and Camera Language Design

## Goal

Make actor blocking semantically available to video-generation requests and add editable cinematic camera-move presets to the spatial-previs director panel.

## Current evidence

- `SpatialPrevisState` stores actor keyframes with `actionClipId` and camera keyframes with position, target, and focal length.
- `SpatialPrevisPanel` consumes actor actions for local rig preview and camera keyframes for local camera preview.
- `VisualCanvasWorkspace` persists the state under workflow metadata key `spatialPrevisLite` and reloads it for the panel.
- Repository search found no generation request reading `spatialPrevisLite`; current actor action IDs do not reach third-party providers.
- `camera.followActor` is stored in state but is not used by the spatial-previs renderer.

## Design

### Actor motion semantics

Keep editable actor keyframes as the source of truth. Add a provider-neutral compiler that turns selected action clips, time ranges, headings, and path direction into concise director instructions. Include those instructions in the shared video-generation prompt context without replacing the creator's prompt. Keep the existing local white-model preview as a separate aid; do not present its procedural pose as motion-capture or as a provider-native rig animation.

Each supported action has a natural-language description for ordinary human movement: grounded walking, sitting with weight transfer and feet placed on the floor, kneeling, jumping, a guarded combat stance, and dance movement. Unsupported provider-native motion formats are not fabricated. The request may state that provider execution is model-dependent.

### Camera language presets

Expose a compact `镜头运动` control inside the selected camera-point inspector. It applies to the interval from that point to the next camera point and changes only camera keyframes; actor blocking remains untouched. Presets are:

- Push in / pull out: move the camera along its view axis while preserving the target.
- Pan / tilt: rotate the target while keeping camera position fixed.
- Truck: translate camera and target together sideways.
- Follow: set the existing `followActor` intent and make the preview target follow the actor while preserving the selected camera offset.
- Raise / lower: translate camera and target vertically together.

Applying a preset updates the next camera point for the selected interval, preserving point IDs, times, and the actor track. Creators can continue editing camera position, target, and focal length numerically or by dragging points.

### User control and compatibility

- A preset is an editable starting move, not an automatic director decision.
- The camera control stays inside the selected-point inspector so the primary canvas stays uncluttered.
- Existing saved V2 spatial-previs data remains readable; new optional fields must have backward-compatible defaults.
- Provider-neutral movement text is included in video generation context; no provider-specific structured-motion capability is claimed unless that provider documents it.
- No real paid generation is needed for local acceptance.

## Acceptance criteria

1. A selected actor action and its keyframe timing produce a deterministic, provider-neutral instruction string.
2. The shared video-generation request builder includes that instruction alongside the creator prompt, and a focused test proves it reaches the request payload.
3. Applying each camera preset changes only the selected camera interval and produces the expected position/target relationship.
4. Follow preview behavior uses actor motion without mutating actor keyframes or camera point identities.
5. The local director panel visibly previews the selected camera move and actor blocking; creators can still edit each generated camera point.
6. Existing spatial-previs tests, focused generation-payload tests, type checking, production build, and confirmed-experience checks pass.
7. No paid provider call, cloud write, or deployment is required for this acceptance stage.

## Trade-offs

The generic semantic-prompt approach makes the action available to third-party text-to-video APIs without assuming they accept keyframe or rig data. It does not guarantee that a video model will follow the instruction. Provider-specific structured motion support can be added later when a concrete provider contract demonstrates that capability.
