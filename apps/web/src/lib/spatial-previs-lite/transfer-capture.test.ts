import assert from 'node:assert/strict'
import test from 'node:test'
import { captureTransfer, locateTemplate, reviewRanges, transferFrames } from './transfer-capture'

function actor(x = .5) {
  return Array.from({ length: 33 }, (_, i) => ({
    x, y: i < 11 ? .15 : i < 23 ? .34 : i < 25 ? .56 : .9, z: i < 23 ? -.16 : .05, visibility: 1,
  }))
}

test('a short covered interval interpolates all joints without changing the sample count or depth sign', () => {
  const frames = transferFrames([[actor(.45)], [], [], [actor(.51)]], 1280, 720)
  assert.equal(frames.length, 4)
  for (const [i, row] of frames.entries()) {
    assert.equal(row.length, 33)
    assert.ok(Math.abs(row[15]!.x - (.45 + .02 * i)) < 1e-6)
    assert.deepEqual(row[15], { x: row[15]!.x, y: .34, z: -.16 })
  }
})

test('reject a bystander, a jump cut and an unbridgeable occlusion', () => {
  const single = [actor()]
  assert.throws(() => transferFrames([single, [actor(), actor(.8)]], 1280, 720), /多人/)
  assert.throws(() => transferFrames([single, [], [actor(.86)]], 1280, 720), /同一位/)
  assert.throws(() => transferFrames([single, ...Array(8).fill([]), single], 1280, 720), /遮挡/)
  assert.throws(() => transferFrames([[], []], 1280, 720), /识别/)
})

test('remove an isolated bad wrist without smearing it into neighbouring samples', () => {
  const samples = Array.from({ length: 7 }, () => [actor()])
  samples[3]![0]![15]!.x = .91
  const frames = transferFrames(samples, 1280, 720)
  assert.ok(frames.every(row => row[15]!.x === .5))
})

test('short partial occlusions bridge only the affected joint', () => {
  const samples = Array.from({ length: 7 }, () => [actor()])
  for (const i of [2, 3, 4]) Object.assign(samples[i]![0]![16]!, { x: .9, visibility: .08 })
  const frames = transferFrames(samples, 1280, 720)
  assert.ok(frames.every(row => row[16]!.x === .5))
})

test('pre-cancelled transfer never opens the file or looks up the model', async () => {
  const signal = AbortSignal.abort()
  await assert.rejects(captureTransfer({} as File, signal, () => assert.fail(), 'test'), { name: 'AbortError' })
  await assert.rejects(locateTemplate({} as HTMLImageElement, signal, 'test'), { name: 'AbortError' })
})

test('bridge a brief left/right torso inversion but retain a sustained turn', () => {
  const frames = transferFrames([1, 1, -1, -1, 1, 1, 1, -1, -1, -1, -1].map(sign => {
    const row = actor()
    for (const j of [11, 23]) {
      row[j]!.x += sign * .05
      row[j + 1]!.x -= sign * .05
    }
    return [row]
  }), 1280, 720)
  for (const j of [11, 23]) {
    assert.ok(frames[2]![j]!.x > frames[2]![j + 1]!.x)
    assert.ok(frames[9]![j]!.x < frames[9]![j + 1]!.x)
  }
})

test('a brief ankle label jump is corrected while a real crossover and knee lift survive', () => {
  const walk = (steps: number[], lift = false) => transferFrames(steps.map((x, i) => {
    const row = actor()
    row[27]!.x += x
    row[28]!.x -= x
    if (lift && i >= 2 && i <= 4) {
      row[25]!.y = .54
      row[27]!.y = .71
    }
    return [row]
  }), 1280, 720)
  const jump = [.06, .06, -.06, -.06, -.06, .06, .06]
  assert.ok(walk(jump)[3]![27]!.x > .5)
  assert.ok(walk([.06, .04, .01, -.01, -.04, -.06, -.06])[5]![27]!.x < .5)
  const lifted = walk(jump, true)
  assert.ok(lifted[3]![27]!.x < .5)
  assert.equal(lifted[3]![25]!.y, .54)
})

test('a low-confidence hidden hand cannot copy the other raised hand while the dancer travels', () => {
  const samples = Array.from({ length: 16 }, (_, i) => {
    const row = actor(.4 + .01 * i)
    row[15]!.y = .12
    row[16]!.y = .61
    if (i >= 2 && i < 13) Object.assign(row[16]!, { y: .13, visibility: .48 })
    return [row]
  })
  const result = transferFrames(samples, 1280, 720)
  assert.ok(Math.abs(result[8]![16]!.x - .48) < 1e-6)
  assert.ok(Math.abs(result[8]![16]!.y - .61) < 1e-6)
  assert.equal(result[8]![15]!.y, .12)
})

test('only the stock dancer requests the same-origin pose asset and never sends video bytes', async t => {
  const { location, document, VideoFrame } = globalThis
  t.after(() => { Object.assign(globalThis, { location, document, VideoFrame }) })
  class Source extends EventTarget {
    videoWidth = 1280
    videoHeight = 720
    duration = 1
    set src(_: string) { queueMicrotask(() => this.dispatchEvent(new Event('loadeddata'))) }
    removeAttribute() {}
    load() {}
  }
  Object.assign(globalThis, {
    location: { hostname: 'studio.invalid' }, document: { createElement: () => new Source() }, VideoFrame: undefined,
  })
  const calls = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }))
  const signal = new AbortController().signal
  const video = new Blob() as File
  await assert.rejects(captureTransfer(video, signal, () => assert.fail(), 'project'), /本机工作台/)
  assert.equal(calls.mock.callCount(), 0)
  await assert.rejects(captureTransfer(video, signal, () => assert.fail(), 'project', 'studio'), /白模动捕模型/)
  assert.equal(calls.mock.callCount(), 1)
  assert.deepEqual(calls.mock.calls[0]!.arguments, [
    '/models/pose-landmarker-lite.task', { signal, redirect: 'error', credentials: 'omit' },
  ])
})

test('studio fills repeated exposure intervals without overshooting a turn or changing the template path', () => {
  const positions = [.4, .43, .46, .49, .46, .43, .4]
  const samples = positions.flatMap(x => Array.from({ length: 6 }, () => [actor(x)]))
  const studio = transferFrames(samples, 1280, 720, 'studio')
  const template = transferFrames(samples, 1280, 720)
  assert.deepEqual(template, transferFrames(samples, 1280, 720, 'template'))
  assert.equal(template[9]![23]!.x, .43)
  assert.equal(studio.length, samples.length)
  assert.ok(Math.abs(studio[9]![23]!.x - .445) < 1e-8)
  assert.ok(Math.abs(studio[12]![23]!.x - .46) < 1e-8)
  const x = studio.map(row => row[23]!.x)
  assert.ok(x.every(v => v >= .4 && v <= .49))
  assert.equal(x.indexOf(Math.max(...x)), 18)
  assert.equal(x.at(-1), .4)
})

test('studio preserves a deliberate hold, ordinary movement and identity checks', () => {
  const movement = Array.from({ length: 40 }, (_, i) => [actor(.4 + .003 * i)])
  assert.deepEqual(transferFrames(movement, 1280, 720, 'studio'), transferFrames(movement, 1280, 720))
  const samples = [.4, .43, .46, .46, .46, .46, .49, .52, .55].flatMap(x =>
    Array.from({ length: 5 }, () => [actor(x)]))
  const studio = transferFrames(samples, 1280, 720, 'studio')
  assert.ok(studio.slice(11, 29).every(row => row[23]!.x === .46))
  assert.throws(() => transferFrames([...samples, [actor(), actor(.7)]], 1280, 720, 'studio'), /多人/)
  assert.throws(() => transferFrames([...samples, [actor(.9)]], 1280, 720, 'studio'), /同一位/)
  assert.throws(() => transferFrames([...samples, ...Array(8).fill([]), [actor(.55)]], 1280, 720, 'studio'), /遮挡/)
})

test('a rejected upload identifies the problem time for trimming',()=>{
  const valid=Array.from({length:30},()=>[actor()])
  assert.throws(()=>transferFrames([...valid,[actor(),actor(.7)]],1280,720,'studio'),/1\.00 秒.*多人/)
  assert.throws(()=>transferFrames([...valid,...Array(8).fill([]),[actor()]],1280,720,'studio'),/1\.00 秒.*遮挡/)
})

test('flag sustained unreliable limbs at capture time and ignore brief occlusions', () => {
  const samples = Array.from({ length: 90 }, () => [actor()])
  for (const [i, [row]] of samples.entries()) {
    if (i < 7) row![16]!.visibility = .1
    if (i >= 15 && i < 30) row![15]!.visibility = .15
    if (i >= 45) row![27]!.y = 1.1
  }
  assert.deepEqual(reviewRanges(samples), [
    { part: '手腕', start: .5, end: 1 },
    { part: '脚部', start: 1.5, end: 3 },
  ])
  assert.deepEqual(reviewRanges(samples.slice(0, 14)), [])
})
