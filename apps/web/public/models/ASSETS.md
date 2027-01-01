# Spatial Previs Models

## Sofa 02

- Source: [Poly Haven — Sofa 02](https://polyhaven.com/a/sofa_02)
- Author: Kirill Sannikov
- License: CC0 1.0 Universal ([Poly Haven license](https://polyhaven.com/license))
- Format: glTF 2.0, 1K textures
- Geometry: 2,728 triangles; source dimensions 1.807 × 0.818 × 0.709 m
- Download size: 427,171 bytes total
- SHA-256:
  - `sofa_02.gltf` — `5df114209f9b956ccd4831eaeef469a81339ab371d0056eb6d5d29eee08eb431`
  - `sofa_02.bin` — `cb337e03211be0309afa1ded2b6cbb2d402c0f794aaf8828fba559d27a42d3f5`
  - `textures/sofa_02_diff_1k.jpg` — `4ff65c782578b52eee89cb96cc4e258ce1b6848e1a7655019af1f7207c749840`
  - `textures/sofa_02_arm_1k.jpg` — `f2813f32cd9ec42a9080590d0953ac9e272d9baa0b22fdb5910bf325157393c6`
  - `textures/sofa_02_nor_gl_1k.jpg` — `c97a359703a8ce1cee62cbd9dc4013b611d821afb7769810983b464ebc5d0cfe`

The Quaternius Universal Base Characters Standard archive is not included. The official itch.io page marks Standard as free with optional support and lists the separate Source archive at $19.99, but the browser download did not produce a local file that could be inspected for the exact free model subset.

## Pose Landmarker Lite

`pose-landmarker-lite.task` is an unmodified copy of Google's [MediaPipe Pose Landmarker Lite, float16, v1](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task). See the [model documentation](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker) and [maintainer's licensing note](https://github.com/google-ai-edge/mediapipe/issues/6355#issuecomment-5997480830). License text for distribution is in [pose-landmarker-LICENSE.txt](pose-landmarker-LICENSE.txt).

SHA-256 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`. The browser verifies this digest before loading the detector.

## Hand Landmarker

`hand-landmarker.task` is the unmodified [MediaPipe Hand Landmarker float16 v1](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task), distributed with the same [license text](pose-landmarker-LICENSE.txt) under the [maintainer's model licensing note](https://github.com/google-ai-edge/mediapipe/issues/6355#issuecomment-5997480830). The movement workspace uses the local copy and verifies SHA-256 `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1`.
