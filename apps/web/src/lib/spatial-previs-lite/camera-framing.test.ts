import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraVerticalFovDegrees } from './camera-framing'

test('camera preview preserves a 36mm horizontal film gate at 16:9', () => {
  const fov = cameraVerticalFovDegrees(35, 16 / 9)
  assert.ok(Math.abs(fov - 32.267) < 0.01)
})

test('camera preview narrows its vertical field for a taller frame', () => {
  const widescreenFov = cameraVerticalFovDegrees(35, 16 / 9)
  const squareFov = cameraVerticalFovDegrees(35, 1)
  assert.ok(squareFov > widescreenFov)
})
