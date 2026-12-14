import assert from 'node:assert/strict'
import test from 'node:test'
import { previewFrameRange, previewFrameTiming, getSpatialPreviewVideoFormat, SPATIAL_PREVIEW_VIDEO } from './preview-video'

test('exports the camera preview at a standard reference-video size and rate', () => {
  assert.deepEqual(SPATIAL_PREVIEW_VIDEO, { width: 1920, height: 1080, framesPerSecond: 24 })
})

test('prefers MP4 when the browser can encode it and falls back to WebM', () => {
  assert.deepEqual(getSpatialPreviewVideoFormat((type) => type.startsWith('video/mp4')), {
    mimeType: 'video/mp4;codecs=avc1.42E01E',
    extension: 'mp4',
  })
  assert.deepEqual(getSpatialPreviewVideoFormat((type) => type === 'video/webm;codecs=vp9'), {
    mimeType: 'video/webm;codecs=vp9',
    extension: 'webm',
  })
  assert.equal(getSpatialPreviewVideoFormat(() => false), null)
})

test('timestamp and duration come from consecutive film frames even when the GPU stalls', () => {
  for (const duration of [5, 12, 20, 30]) {
    let end = 0
    for (let index = 0; index < duration * 24; index++) {
      const frame = previewFrameTiming(index)
      assert.equal(frame.timestamp, end)
      end += frame.duration
    }
    assert.equal(end, duration * 1_000_000)
  }
})

test('selected reference is 120 zero-based frames taken from the chosen part of the full preview', () => {
  const full = previewFrameRange(12)
  const shot = previewFrameRange(12, 5)
  assert.equal(full.frameCount, 288)
  assert.equal(shot.frameCount, 120)
  for (let frame = 0; frame < shot.frameCount; frame++) {
    assert.equal(shot.timeAt(frame), full.timeAt(frame + 120))
  }
  assert.equal(shot.timeAt(0), 5)
  assert.equal(shot.timeAt(119), 239 / 24)
  assert.equal(previewFrameTiming(shot.frameCount).timestamp, 5_000_000)
})

test('a short tail freezes on the last full-preview frame and never wraps to the start', () => {
  const shot = previewFrameRange(12, 10)
  assert.equal(shot.frameCount, 120)
  assert.equal(shot.timeAt(0), 10)
  assert.equal(shot.timeAt(46), 286 / 24)
  for (let frame = 47; frame < 120; frame++) assert.equal(shot.timeAt(frame), 287 / 24)
})

test('a first shot is still five seconds and out-of-range shots cannot be rendered', () => {
  assert.equal(previewFrameRange(30, 0).frameCount, 120)
  for (const start of [-1, NaN, 12, 15]) assert.throws(() => previewFrameRange(12, start), RangeError)
})
