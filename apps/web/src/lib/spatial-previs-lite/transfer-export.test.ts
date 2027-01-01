import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import test, { type TestContext } from 'node:test'
import { exportTransfer } from './transfer-export'

const canvas = { width: 1920, height: 1080 } as HTMLCanvasElement
const noop = () => {}

function mockEncoder(t: TestContext, bytes = 1, legacy = false) {
  const { VideoFrame, VideoEncoder, EncodedVideoChunk } = globalThis
  t.after(() => { Object.assign(globalThis, { VideoFrame, VideoEncoder, EncodedVideoChunk }) })
  const frames: VideoFrameInit[] = []
  const closed = { frames: 0, encoder: false }
  class Frame {
    constructor(_: HTMLCanvasElement, readonly timing: VideoFrameInit) { frames.push(timing) }
    close() { closed.frames++ }
  }
  class Chunk {
    type = 'key'
    byteLength = bytes
    constructor(frame: Frame) { Object.assign(this, frame.timing) }
    copyTo() {}
  }
  class Encoder extends EventTarget {
    static current: Encoder
    static async isConfigSupported() { return { supported: true } }
    encodeQueueSize = 0
    ondequeue = null
    constructor(readonly init: VideoEncoderInit) {
      super()
      Encoder.current = this
      if (legacy) Reflect.deleteProperty(this, 'ondequeue')
    }
    configure() {}
    encode(frame: Frame) {
      this.init.output(new Chunk(frame) as unknown as EncodedVideoChunk, { decoderConfig: { codec: 'avc1.420028' } })
    }
    async flush() {}
    close() { closed.encoder = true }
  }
  Object.assign(globalThis, { VideoFrame: Frame, EncodedVideoChunk: Chunk, VideoEncoder: Encoder })
  return { frames, closed, Encoder }
}

test('one minute at 30 fps seeks every frame once and uses consecutive microsecond boundaries', async t => {
  const { frames, closed } = mockEncoder(t)
  let progress = 0
  const file = await exportTransfer(canvas, 1800, 30, i => assert.equal(i, frames.length),
    new AbortController().signal, value => { progress = value })
  assert.equal(file.type, 'video/mp4')
  assert.equal(progress, 1)
  assert.deepEqual(closed, { frames: 1800, encoder: true })
  let end = 0
  for (const frame of frames) {
    assert.equal(frame.timestamp, end)
    end += frame.duration!
  }
  assert.equal(end, 60_000_000)
})

test('cancel closes both frame and encoder and never proceeds to the next pose', async t => {
  const { closed } = mockEncoder(t)
  const controller = new AbortController()
  await assert.rejects(exportTransfer(canvas, 10, 30000 / 1001, noop, controller.signal, progress => {
    if (progress > 0) controller.abort()
  }), { name: 'AbortError' })
  assert.deepEqual(closed, { frames: 1, encoder: true })
})

test('oversized output fails before the muxer copies the offending chunk', async t => {
  const { closed } = mockEncoder(t, 1024 ** 3)
  await assert.rejects(exportTransfer(canvas, 1, 30, noop, new AbortController().signal, noop), /内存/)
  assert.deepEqual(closed, { frames: 1, encoder: true })
})

test('missing encoded frames cannot produce a shorter file or report completion', async t => {
  const { closed } = mockEncoder(t)
  t.mock.method(VideoEncoder.prototype, 'encode', noop)
  let progress = 0
  await assert.rejects(exportTransfer(canvas, 2, 30, noop, new AbortController().signal, value => {
    progress = value
  }), /帧数不完整/)
  assert.ok(progress < 1)
  assert.deepEqual(closed, { frames: 2, encoder: true })
})

test('invalid timing, wrong canvas size and prior cancellation never start the renderer', async () => {
  const c = new AbortController()
  const unexpected = () => assert.fail('unexpected seek')
  for (const [count, fps] of [[0, 24], [0.5, 30], [10, NaN], [10, 0]] as const) {
    await assert.rejects(exportTransfer(canvas, count, fps, unexpected, c.signal, noop), RangeError)
  }
  await assert.rejects(exportTransfer({ width: 960, height: 540 } as HTMLCanvasElement, 1, 24, unexpected, c.signal, noop), RangeError)
  c.abort()
  await assert.rejects(exportTransfer(canvas, 1, 24, unexpected, c.signal, noop), { name: 'AbortError' })
})

test('the studio renders every frame at native UHD and restores the preview on cancellation', async t => {
  mockEncoder(t)
  const controller = new AbortController()
  const resize = (width: number, height: number) => Object.assign(canvas, {width,height})
  const seek = () => assert.deepEqual([canvas.width,canvas.height],[3840,2160])
  await exportTransfer(canvas,2,60,seek,controller.signal,noop,resize)
  assert.equal(canvas.width,1920)
  await assert.rejects(exportTransfer(canvas,2,60,seek,controller.signal,()=>controller.abort(),resize),{name:'AbortError'})
  assert.deepEqual([canvas.width,canvas.height],[1920,1080])
})

test('a 1080p encoder still exports all studio frames',async t=>{
  const { frames }=mockEncoder(t)
  t.mock.method(VideoEncoder,'isConfigSupported',async (cfg:VideoEncoderConfig)=>({supported:cfg.width===1920}))
  await exportTransfer(canvas,3,60,noop,new AbortController().signal,noop,()=>assert.fail('unexpected resize'))
  assert.equal(frames.length,3)
})

for (const outcome of ['dequeue', 'abort', 'error', 'legacy']) {
  test(`a full encoder queue resumes on ${outcome} and cleans up its listeners`, async t => {
    const mock = mockEncoder(t, 1, outcome === 'legacy')
    const timer = t.mock.method(globalThis, 'setTimeout')
    const controller = new AbortController()
    const file = exportTransfer(canvas, 6, 60, noop, controller.signal, () => {
      const encoder = mock.Encoder.current
      if (mock.frames.length !== 4) return
      encoder.encodeQueueSize = 4
      queueMicrotask(() => {
        if (outcome === 'abort') return controller.abort()
        if (outcome === 'error') return encoder.init.error(new DOMException('encoder failed'))
        encoder.encodeQueueSize = 0
        if (outcome === 'dequeue') encoder.dispatchEvent(new Event('dequeue'))
      })
    })
    if (outcome === 'abort') await assert.rejects(file, { name: 'AbortError' })
    else if (outcome === 'error') await assert.rejects(file, /encoder failed/)
    else assert.equal((await file).type, 'video/mp4')
    assert.equal(mock.closed.frames, outcome === 'abort' || outcome === 'error' ? 4 : 6)
    assert.equal(mock.closed.encoder, true)
    assert.equal(getEventListeners(mock.Encoder.current, 'dequeue').length, 0)
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
    assert.equal(timer.mock.callCount(), outcome === 'legacy' ? 1 : 0)
  })
}
