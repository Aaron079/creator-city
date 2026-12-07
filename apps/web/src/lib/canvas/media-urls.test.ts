import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getNodeImageUrlSources } from './media-urls'

test('linked image assets provide a local file fallback', () => {
  const sources = getNodeImageUrlSources({
    assetId: 'asset-123',
    resultImageUrl: 'https://expired.example/image.png',
  })

  assert.deepEqual(sources.at(-1), {
    source: 'asset.file',
    url: '/api/assets/asset-123/file',
  })
})
