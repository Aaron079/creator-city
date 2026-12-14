// node --import tsx --test tests/video-reference.test.cjs
const { test, mock } = require('node:test')
const assert = require('node:assert/strict')
const { Readable } = require('node:stream')
const http = require('node:http')
const { Pool } = require('pg')

Object.assign(process.env, {
  DATABASE_URL: 'postgresql://invalid.invalid/unused',
  CREATOR_EXECUTOR_SHARED_SECRET: 'unit-test-only',
  VOLCENGINE_ARK_API_KEY: 'mock-only',
  VOLCENGINE_ARK_BASE_URL: 'https://mock.invalid',
  GENERATION_DISABLED: 'false',
})
mock.method(http.Server.prototype, 'listen', function () { return this })
const server = require('../src/server.ts').default
const { pollSeedanceTask } = require('../src/seedance.ts')
const reference = '/api/jobs/run-video-reference'
const standard = '/api/jobs/run-video'
const signed = 'https://assets.invalid/clip.mp4?signature=private-test-only'
const fields = { generationJobId: 'job', referenceVideoAssetId: 'asset', referenceVideoUrl: signed }
const job = {
  id: 'job', status: 'QUEUED', providerId: 'volcengine-seedance-video', prompt: 'follow',
  projectId: 'project', nodeId: 'node', userId: 'owner',
  input: { referenceVideoAssetId: 'asset', model: 'doubao-seedance-2-0-260128', duration: 5, aspectRatio: '16:9', imageUrl: null },
}

function dispatch(url, body = fields, authorized = true) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    method: 'POST', url, headers: authorized ? { authorization: 'Bearer unit-test-only' } : {},
  })
  return new Promise(resolve => {
    server.emit('request', req, {
      writeHead(code) { this.code = code },
      end(payload) { resolve({ code: this.code, body: JSON.parse(payload) }) },
    })
  })
}

function setup(t, record = job, claimed = 1) {
  const calls = [], traces = []
  for (const method of ['log', 'warn', 'error']) t.mock.method(console, method, (...args) => traces.push(args))
  t.mock.method(Pool.prototype, 'connect', async () => ({
    async query(sql, args) {
      traces.push([sql, args])
      if (/^SELECT/.test(sql.trim())) return { rows: [record] }
      if (/SET status = 'PROCESSING'/.test(sql) && /AND status = 'QUEUED'/.test(sql)) {
        const acquired = claimed-- > 0
        return { rowCount: acquired ? 1 : 0, rows: acquired ? [{ id: 'job' }] : [] }
      }
      return { rowCount: 1, rows: [] }
    },
    release() {},
  }))
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    calls.push(JSON.parse(init.body))
    return Response.json({ error: { message: 'echo ' + signed } }, { status: 422 })
  })
  return { calls, traces }
}

test('reference route checks auth, rejects missing ID, insecure addresses and partial payloads', async t => {
  const { calls, traces } = setup(t)
  assert.equal((await dispatch(reference, fields, false)).code, 401)
  for (const bad of [{ referenceVideoAssetId: '' }, { referenceVideoUrl: null }, { referenceVideoUrl: 'blob:local' },
    { referenceVideoUrl: 'https:invalid.invalid?signature=value' }, { referenceVideoUrl: 'https://assets.invalid/clip.mp4' },
    { referenceVideoUrl: 'http://assets.invalid/clip.mp4' }, { referenceVideoUrl: 'https://user:pass@assets.invalid/video' }]) {
    assert.equal((await dispatch(reference, { ...fields, ...bad })).code, 400)
  }
  assert.equal(traces.length, 0)
  assert.equal(calls.length, 0)
})

test('disabled generation is denied before job lookup', async t => {
  const { calls, traces } = setup(t)
  process.env.GENERATION_DISABLED = 'true'
  t.after(() => { process.env.GENERATION_DISABLED = 'false' })
  assert.equal((await dispatch(reference)).code, 403)
  assert.equal(calls.length, 0)
  assert.equal(traces.length, 0)
})

test('cannot silently degrade a reference to text or attach it to a different job', async t => {
  const { calls } = setup(t)
  for (const [url, body] of [[standard, fields], [standard, { generationJobId: 'job' }], [reference, { ...fields, referenceVideoAssetId: 'other' }]]) {
    assert.ok((await dispatch(url, body)).code >= 400)
  }
  assert.equal(calls.length, 0)
})

test('rejects unsupported model, provider, duration, aspect, image and stored reference URL', async t => {
  const record = { ...job }
  const { calls } = setup(t, record)
  for (const change of [{ model: 'ep-unknown' }, { duration: 10 }, { aspectRatio: '9:16' }, { imageUrl: 'https://assets.invalid/first.jpg' },
    { referenceVideoAssetId: undefined }, { referenceVideoUrl: signed }]) {
    record.input = { ...job.input, ...change }
    assert.ok((await dispatch(reference)).code >= 400)
  }
  record.input = job.input
  record.providerId = 'jimeng-video'
  assert.ok((await dispatch(reference)).code >= 400)
  assert.equal(calls.length, 0)
})

for (const model of ['doubao-seedance-2-0-260128', 'doubao-seedance-2-0-fast-260128']) {
  test('submits ' + model + ' once and keeps signed URLs out of storage, response and logs', async t => {
    const { calls, traces } = setup(t, { ...job, input: { ...job.input, model } })
    const results = await Promise.all([dispatch(reference), dispatch(reference)])
    assert.deepEqual(calls, [{
      model, duration: 5, ratio: '16:9',
      content: [{ type: 'text', text: 'follow' }, { type: 'video_url', video_url: { url: signed }, role: 'reference_video' }],
    }])
    assert.doesNotMatch(JSON.stringify([results, traces]), /private-test-only/)
    assert.match(JSON.stringify(traces), /SEEDANCE_TASK_CREATE_FAILED/)
  })
}

test('an unsuccessful claim never submits a paid request', async t => {
  const { calls } = setup(t, job, 0)
  const { body } = await dispatch(reference)
  assert.equal(body.skipped, true)
  assert.equal(calls.length, 0)
})

test('refuses jobs with an incompatible provider region', async t => {
  const { calls } = setup(t, { ...job, input: { ...job.input, providerRegion: 'global' } })
  assert.equal((await dispatch(reference)).code, 400)
  assert.equal(calls.length, 0)
})

test('does not redirect a signed input and does not expose transport errors', async t => {
  const { traces } = setup(t)
  const post = t.mock.method(globalThis, 'fetch', async () => { throw new Error(signed) })
  const result = await dispatch(reference)
  assert.equal(post.mock.calls[0].arguments[1].redirect, 'error')
  assert.doesNotMatch(JSON.stringify([traces, result]), /private-test-only/)
  assert.match(JSON.stringify(traces), /provider_fetch_failed/)
})

test('never sends the signed input to a plain HTTP provider', async t => {
  const { calls } = setup(t)
  process.env.VOLCENGINE_ARK_BASE_URL = 'http://mock.invalid'
  t.after(() => { process.env.VOLCENGINE_ARK_BASE_URL = 'https://mock.invalid' })
  await dispatch(reference)
  assert.equal(calls.length, 0)
})

test('standard first-frame dispatch still sends the original image contract', async t => {
  const { calls } = setup(t, { ...job, input: { imageUrl: 'https://assets.invalid/frame.jpg', model: 'original' } })
  await dispatch(standard, { generationJobId: 'job' })
  assert.deepEqual(calls[0].content, [{ type: 'text', text: 'follow' }, { type: 'image_url', image_url: { url: 'https://assets.invalid/frame.jpg' } }])
})

test('reference polling ignores input echoes and removes provider error messages', async t => {
  const content = { video_url: 'https://output.invalid/result.mp4' }
  for (const [status, value] of [['failed', undefined], ['running', undefined], ['succeeded', { video_url: signed }], ['succeeded', content]]) {
    const fake = t.mock.method(globalThis, 'fetch', async () => Response.json({
      status, input: { video_url: signed }, error: { message: signed }, content: value,
    }))
    const result = await pollSeedanceTask('task', 1, signed)
    assert.doesNotMatch(JSON.stringify(result), /private-test-only/)
    if (value === content) assert.equal(result.videoUrl, content.video_url)
    else if (status === 'running') assert.equal(result.status, 'running')
    else assert.equal(result.success, false)
    fake.mock.restore()
  }
})
