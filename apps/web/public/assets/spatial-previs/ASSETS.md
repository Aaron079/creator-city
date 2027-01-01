# Spatial previs assets

- `adult-male-rigged.glb` — Adult male neutral A-pose mannequin, 163-bone skeleton, skin weights, 109k triangles; redistributed from Innerscene's CC0 library asset built from MakeHuman CC0 assets.
  - Source: https://www.innerscene.com/tools/library/3d-parts/male-base-mesh-3d-person-rigged-a-pose-380e6d89
  - Source license statement: CC0; commercial use, modification, and redistribution permitted.
  - SHA-256: `86c7cdfa989924b45e2e5110c131a4e4a4e6251ceb4e71246be68e468f3a32ca86`
  - The GLB splits the complete body across `base` and `base_1` through `base_5`. Its `high-poly` mesh is only a small head detail, not a second full body. The app shows the six body sections and hides that incomplete detail mesh.

## Studio dancer

Creator City neutral dressed dance rig, derived from the approved white studio character geometry. The CCD2 file contains the rest surface, joint weights, material groups, sleeve coordinates and triangles. It contains no video, motion sequence or per-clip adjustments. The bind pivots live in `transfer-figure.ts`.

`studio-dancer-v1.bin` SHA-256 `2ff0c977a2c0f5373446dc20c73bb6086d298bbd47eab190e160ccd3f215dcfd`

## Studio yoga dancer

The approved Creator City nine-view character is paired with the CCY2 bind in `transfer-yoga.ts`. The compressed binary contains the neutral vertices, continuous wrist and ankle topology, skinning and finger weights, fabric lattice and links. Neither asset contains tracking data, a time sequence or uploaded footage. The transfer tool reconstructs movement and simulates the garment locally for each upload.

- `studio-yoga-v2.bin.gz` SHA-256 `bcf1ca9e5d9d0555f2dc5e82491921a472efdc99d67fdb62dea25b99378a5f9f`
- `studio-yoga-v2.png` SHA-256 `b62825210340580943fdbe5b788f2e92c33b2d50caafafeae1481e1c31f23d37`
