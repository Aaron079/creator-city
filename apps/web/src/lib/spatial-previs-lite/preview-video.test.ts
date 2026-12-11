import assert from 'node:assert/strict'
import test from 'node:test'
import { getSpatialPreviewVideoFormat, SPATIAL_PREVIEW_VIDEO } from './preview-video'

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
