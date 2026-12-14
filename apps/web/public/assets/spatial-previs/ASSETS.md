# Spatial previs assets

- `adult-male-rigged.glb` — Adult male neutral A-pose mannequin, 163-bone skeleton, skin weights, 109k triangles; redistributed from Innerscene's CC0 library asset built from MakeHuman CC0 assets.
  - Source: https://www.innerscene.com/tools/library/3d-parts/male-base-mesh-3d-person-rigged-a-pose-380e6d89
  - Source license statement: CC0; commercial use, modification, and redistribution permitted.
  - SHA-256: `86c7cdfa989924b45e2e5110c131a4e4a4e6251ceb4e71246be68e468f3a32ca86`
  - The GLB splits the complete body across `base` and `base_1` through `base_5`. Its `high-poly` mesh is only a small head detail, not a second full body. The app shows the six body sections and hides that incomplete detail mesh.

## Walk cycle

[Open Motion Project — Male1_B3_Walk](https://accad.ohio-state.edu/research/motion-lab/mocap-system-and-data) by ACCAD/The Ohio State University, licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
[Original BVH collection](https://accad.ohio-state.edu/sites/accad.osu.edu/files/Male1_bvh.zip).
The source Male1_B3_Walk.bvh has SHA-256 `5acbd06ab7f5f0dcaa5b70c1caeba3e972e1472050ab92f9b8846ac1c8cd034e`.

Creator City converted the capture to world-space curves, averaged four strides, removed drift, smoothed and resampled them to 24 phases, and adapted the arms, torso and foot lift to the mannequin. Leg placement uses a separate two-bone solver with a 1.3 m stride. The other actions are procedural. Retain the source, credit, modification notice and license link with redistributed adaptations.
