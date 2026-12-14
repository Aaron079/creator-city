import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, mock, test } from 'node:test'
import { NextRequest } from 'next/server'

// Exercise the actual route without touching real providers, accounts, storage or billing.
const load = createRequire(import.meta.url)
function stub(name: string, exports: object) {
  const id = load.resolve(name)
  load.cache[id] = { id, exports, loaded: true } as NodeModule
}

const providerId = 'volcengine-seedance-video'
const model = 'doubao-seedance-2-0-260128'
const assetId = '296b4ed7-dd51-43f3-b4e6-c4f534a7576e'
const signedUrl = 'https://media.invalid/assets/u/clip.mp4?Signature=test-only'
const request = { projectId: 'p', workflowId: 'w', nodeId: 'n', prompt: '跟拍', duration: 5, aspectRatio: '16:9', providerId }
let currentModel = model
let authenticated = true
let resolved = { source: 'storageKey', url: signedUrl }
let response = 202
let prepared = 0
const jobs: Array<{ input: Record<string, unknown> }> = []
const updates: Array<{ status: string }> = []
const calls: Array<{ url: string, init: RequestInit }> = []
const queries: Array<Record<string, unknown>> = []
stub('@/lib/auth/current-user', { getCurrentUser: async () => authenticated ? { id: 'u' } : null })
stub('@/lib/provider-management', { buildProviderManagementStatus: async () => ({
  providers: [providerId, 'custom-video-gateway'].map(id => ({ providerId: id, model: currentModel, available: true })),
}) })
stub('@/lib/db', { db: {
  asset: { findFirst: async ({ where }: { where: Record<string, unknown> }) => {
    queries.push(where)
    return where.id === assetId && where.projectId === 'p' ? { id: assetId, storageKey: 'assets/u/clip.mp4', storageProvider: 'aliyun-oss', bucket: 'test-bucket' } : null
  } },
  generationJob: {
    create: async ({ data }: { data: typeof jobs[number] }) => { jobs.push(data); return { id: 'job' } },
    update: async ({ data }: { data: typeof updates[number] }) => { updates.push(data) },
  },
} })
stub('@/lib/assets/storage-adapter', { resolveAssetUrl: async () => resolved })
stub('@/lib/generation/generation-context', {
  stringInput: (value?: string) => value?.trim() ?? '',
  missingGenerationInput: () => [],
  prepareGenerationContext: async () => { prepared++; return { ...request, ok: true } },
})
stub('@/lib/executors/executor-gateway', { getExecutorForProvider: () => ({ providerRegion: 'cn' }) })
for (const name of ['providers/generate', 'credits/billing-middleware', 'assets/persist-generated-media', 'asset-intelligence']) {
  stub('@/lib/' + name, {})
}
const { POST } = load('@/app/api/generate/video/route') as typeof import('@/app/api/generate/video/route')
afterEach(() => mock.restoreAll())
beforeEach(() => {
  Object.assign(process.env, {
    GENERATION_DISABLED: 'false', ENABLE_PLATFORM_VIDEO_GENERATION: 'true', ENABLE_SEEDANCE_VIDEO_BYOK: 'false',
    CREATOR_CN_API_BASE_URL: 'https://executor.invalid/', CREATOR_EXECUTOR_SHARED_SECRET: 'test-only',
  })
  currentModel = model
  authenticated = true
  resolved = { source: 'storageKey', url: signedUrl }
  jobs.length = updates.length = calls.length = queries.length = prepared = 0
  response = 202
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    if (response === 0) throw new Error(signedUrl)
    if (response === -1) throw new DOMException('timeout', 'TimeoutError')
    return new Response('', { status: response })
  })
})

async function submit(changes: object = {}) {
  const result = await POST(new NextRequest('https://app.invalid/api/generate/video', {
    method: 'POST', body: JSON.stringify({ ...request, referenceVideoAssetId: assetId, ...changes }),
  }))
  const payload = await result.json()
  assert.equal(JSON.stringify([payload, jobs, updates]).includes(signedUrl), false)
  return payload
}

test('sends the authorized reference only to the dedicated executor, persists only its ID', async () => {
  for (currentModel of [model, 'doubao-seedance-2-0-fast-260128']) {
    assert.equal((await submit()).success, true)
    assert.equal(jobs.at(-1)?.input.referenceVideoAssetId, assetId)
    const where = queries.at(-1)!
    assert.equal(where.ownerId, 'u')
    assert.deepEqual(where.project, { ownerId: 'u' })
    assert.equal(where.status, 'READY')
    assert.equal(where.type, 'VIDEO')
    assert.equal(where.source, 'uploaded')
    assert.equal(where.mimeType, 'video/mp4')
    assert.deepEqual(where.storageKey, { startsWith: 'assets/u/' })
    const call = calls.at(-1)!
    assert.equal(call.url, 'https://executor.invalid/api/jobs/run-video-reference')
    assert.equal(new Headers(call.init.headers).get('Authorization'), 'Bearer test-only')
    assert.equal(call.init.redirect, 'error')
    assert.deepEqual(JSON.parse(String(call.init.body)), { generationJobId: 'job', referenceVideoAssetId: assetId, referenceVideoUrl: signedUrl })
  }
})

test('upgrades the OSS signing SDK default protocol without mutating the signed path or query', async () => {
  const path = 'test-bucket.oss-cn-hangzhou.aliyuncs.com/assets/u/clip.mp4?Expires=9999999999&Signature=fixture%2F'
  resolved = { source: 'storageKey', url: 'http://' + path }
  assert.equal((await submit()).success, true)
  assert.equal(JSON.parse(String(calls[0]?.init.body)).referenceVideoUrl, 'https://' + path)
  assert.equal(JSON.stringify(jobs).includes(path), false)
})

test('rejects invalid inputs before any canvas write, job or dispatch', async () => {
  for (const changes of [
    { referenceVideoAssetId: null }, { referenceVideoAssetId: '' }, { referenceVideoAssetId: 123 },
    { referenceVideoAssetId: 'blob:clip' }, { referenceVideoAssetId: undefined, referenceVideoUrl: signedUrl },
    { referenceVideoUrl: signedUrl }, { inputAssets: [{ type: 'video', url: signedUrl }] },
    { params: { videoUrl: signedUrl } }, { params: { imageUrl: 'https://image.invalid/1.jpg' } },
    { referenceVideoAssetId: '396b4ed7-dd51-43f3-b4e6-c4f534a7576e' }, { projectId: 'elsewhere' },
    { imageUrl: 'https://image.invalid/1.jpg' }, { inputAssets: [{ type: 'image', url: 'https://image.invalid/1.jpg' }] },
    { providerId: 'custom-video-gateway' }, { model: 'other' }, { aspectRatio: '9:16' }, { duration: 10 },
  ]) assert.equal((await submit(changes)).success, false)
  currentModel = 'other'
  assert.equal((await submit()).success, false)
  assert.deepEqual([prepared, jobs.length, calls.length], [0, 0, 0])
})

test('rejects unsigned storage fallback and misconfigured executor before mutation', async () => {
  for (resolved of [
    { source: 'url', url: signedUrl }, { source: 'storageKey', url: 'http://media.invalid/clip.mp4?Signature=test' },
    { source: 'storageKey', url: 'https://media.invalid/clip.mp4' }, { source: 'missing', url: '' },
  ]) assert.equal((await submit()).success, false)
  resolved = { source: 'storageKey', url: signedUrl }
  process.env.CREATOR_EXECUTOR_SHARED_SECRET = ''
  assert.equal((await submit()).success, false)
  assert.deepEqual([prepared, jobs.length, calls.length], [0, 0, 0])
})

test('disabled features and anonymous requests never resolve a reference', async () => {
  authenticated = false
  assert.equal((await submit()).errorCode, 'UNAUTHORIZED')
  authenticated = true
  assert.equal((await submit({ billingMode: 'user_provider_account' })).errorCode, 'VIDEO_BYOK_NOT_ENABLED')
  process.env.ENABLE_PLATFORM_VIDEO_GENERATION = 'false'
  assert.equal((await submit()).errorCode, 'VIDEO_GENERATION_NOT_READY')
  process.env.GENERATION_DISABLED = 'true'
  assert.equal((await submit()).errorCode, 'GENERATION_DISABLED')
  assert.deepEqual([prepared, queries.length, calls.length], [0, 0, 0])
})

test('older executors and network errors cannot fall back to plain generation or leak URLs', async () => {
  for (response of [404, 0]) {
    assert.equal((await submit()).success, false)
    assert.equal(updates.at(-1)?.status, 'FAILED')
  }
  assert.equal(calls.length, 2)
  assert.ok(calls.every(call => call.url.endsWith('/run-video-reference')))
})

test('unacknowledged references do not claim delivery or retry a potentially active job', async () => {
  response = -1
  const result = await submit()
  assert.equal(result.executorTriggerStatus, 'executor_trigger_timeout')
  assert.match(result.message, /未确认/)
  assert.equal(updates.length, 0)
  assert.equal(calls.length, 1)
})

test('ordinary requests keep their existing executor contract', async () => {
  assert.equal((await submit({ referenceVideoAssetId: undefined })).success, true)
  assert.equal(queries.length, 0)
  assert.equal(calls[0]?.url, 'https://executor.invalid/api/jobs/run-video')
  assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), { generationJobId: 'job' })
})
