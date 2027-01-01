import { loadDetector, localPoseModel } from './pose-video'
import { handCapture, type FingerSample } from './transfer-fingers'
import { seek } from './reference-video'

export type TransferPoint = { x: number; y: number; z: number }
type ReviewRange = { part: string; start: number; end: number }
export type TransferClip = { fps: number; width: number; height: number; frames: TransferPoint[][]; review?: ReviewRange[]; stillFeet?: boolean[]; hands?: FingerSample[][] }
type TransferTarget = 'template' | 'studio'
type Mark = TransferPoint & { visibility: number }
const fps = 30
const maxGap = 7

// Surface the longest uncertain interval per limb pair before interpolation.
export function reviewRanges(samples: Mark[][][]) {
  const ranges: ReviewRange[] = []
  for (const [part, first] of [['手腕', 15], ['脚部', 27]] as const) {
    let start = 0, longest = 0, end = 0
    for (const [i, [row]] of samples.entries()) {
      const clear = [first, first + 1].every(j => {
        const p = row?.[j]
        return p && p.visibility >= .35 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
      })
      if (clear) start = i + 1
      if (i + 1 - start > longest) {
        end = i + 1
        longest = end - start
      }
    }
    if (longest >= .4 * fps) ranges.push({ part, start: (end - longest) / fps, end: end / fps })
  }
  return ranges.sort((a, b) => a.start - b.start)
}

async function detectorFor(projectId: string, signal: AbortSignal, mode: 'IMAGE' | 'VIDEO', target: TransferTarget = 'template') {
  signal.throwIfAborted()
  let model = await localPoseModel(projectId, signal)
  if (!model && target === 'studio') {
    // The stock rig uses a public, same-origin model. loadDetector verifies its pinned digest.
    const response = await fetch('/models/pose-landmarker-lite.task', { signal, redirect: 'error', credentials: 'omit' })
    if (!response.ok) throw new Error('无法读取白模动捕模型，请稍后重试。')
    model = await response.arrayBuffer()
  }
  signal.throwIfAborted()
  // Never enter loadDetector's public download fallback.
  if (!model) throw new Error('请在本机工作台打开项目，并检查离线动捕模型。')
  return loadDetector(signal, model, mode)
}

function single(poses: Mark[][], index?: number) {
  if (poses.length > 1) throw new Error((index === undefined ? '' : `第 ${(index / fps).toFixed(2)} 秒`) + '检测到多人，请使用画面中只有一位演员的素材。')
  const points = poses[0]
  if (points?.length === 33 && points.every(p => Number.isFinite(p.x + p.y + p.z))) return points
}

export async function locateTemplate(image: HTMLImageElement, signal: AbortSignal, projectId: string): Promise<TransferPoint[]> {
  const detector = await detectorFor(projectId, signal, 'IMAGE')
  try {
    signal.throwIfAborted()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法读取白模图。')
    // White-on-white silhouettes need more contrast at the bright end of the image.
    ctx.filter = 'grayscale(1) brightness(.62) contrast(3)'
    ctx.drawImage(image, 0, 0)
    for (const source of [canvas, image]) {
      const result = detector.detect(source)
      try {
        const points = single(result.landmarks)
        if (points) return points.map(({ x, y, z }) => ({ x, y, z }))
      } finally { result.close() }
    }
    throw new Error('无法识别白模关节，请使用清晰的单人全身图。')
  } finally { detector.close() }
}

function interpolate(a: TransferPoint, b: TransferPoint, w: number) {
  return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w, z: a.z + (b.z - a.z) * w }
}

// A brief collapse and reversal of the torso axis during a bow is not a full turn.
// Only bridge a reversal when the same broadside orientation returns promptly.
function repairSides(frames: TransferPoint[][], short: number, width: number) {
  for (const root of [11, 23]) {
    const span = (i: number) => (frames[i]![root]!.x - frames[i]![root + 1]!.x) * width
    for (let i = 0; i + 2 < frames.length; i++) {
      const base = span(i)
      if (Math.abs(base) < .036 * short || span(i + 1) / base > .7) continue
      let reversed = false
      for (let end = i + 1; end < frames.length && end <= i + maxGap + 1; end++) {
        const ratio = span(end) / base
        if (ratio < -.2) reversed = true
        if (ratio < .8) continue
        if (reversed) {
          for (let k = i + 1; k < end; k++) {
            for (let j = root === 11 ? 0 : 23; j < (root === 11 ? 23 : 33); j++)
              frames[k]![j] = interpolate(frames[i]![j]!, frames[end]![j]!, (k - i) / (end - i))
          }
          i = end - 1
        }
        break
      }
    }
  }
  // Follow the planted foot through an abrupt label jump. A gradual crossover,
  // a raised foot or a persistent change of side must keep its own trajectory.
  const spread = (i: number) => (frames[i]![27]!.x - frames[i]![28]!.x) * width
  for (let i = 1; i < frames.length; i++) {
    const before = spread(i - 1), after = spread(i)
    if (before * after >= 0 || Math.abs(before - after) < short * .14 || Math.abs(before) < .03 * short) continue
    let end = i
    while (end < frames.length && end - i <= maxGap && spread(end) * before < 0 && Math.abs(spread(end)) > .024 * short) end++
    if (end === frames.length || end === i || end - i > maxGap) continue
    for (let k = i; k < end; k++) {
      const row = frames[k]!
      if (Math.abs(row[27]!.y - row[28]!.y) > .068) continue
      for (let j = 25; j <= 31; j += 2) [row[j], row[j + 1]] = [row[j + 1]!, row[j]!]
    }
    i = end - 1
  }
}

// Low-rate footage repeats an entire observation across consecutive seeks.
// Replace only regular holds, after all visibility and identity checks.
function resampleHolds(frames: TransferPoint[][], out: TransferPoint[][]) {
  const keys = [0]
  for (let i = 1; i < frames.length; i++) {
    const same = frames[i]!.every(({ x, y, z }, k) => {
      const p = frames[i - 1]![k]!
      return x === p.x && y === p.y && z === p.z
    })
    if (!same) keys.push(i)
  }
  if (keys.length < 5 || keys.length > frames.length * .6) return
  // A monotone cubic keeps the original observation times and stops at reversals.
  const slope = (a: number, b: number, c: number, m: number, n: number) => {
    const u = (b - a) / m, v = (c - b) / n
    return u * v > 0 ? 2 * u * v / (u + v) : 0
  }
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i - 1], b = keys[i]!, c = keys[i + 1]!, d = keys[i + 2]
    const gap = c - b
    const matches = (n: number) => n >= 2 && Math.abs(gap - n) <= 1
    if (gap < 2 || gap > maxGap + 1 || (a !== undefined && !matches(b - a)) || (d !== undefined && !matches(d - c))) continue
    out[b] = frames[b]!
    out[c] = frames[c]!
    for (let j = b + 1; j < c; j++) {
      const t = (j - b) / gap, s = 1 - t
      out[j] = frames[b]!.map((p, k) => {
        const q = frames[c]![k]!
        const value = (axis: keyof TransferPoint) => {
          const x = p[axis], y = q[axis]
          const start = a === undefined ? 0 : slope(frames[a]![k]![axis], x, y, b - a, gap)
          const end = d === undefined ? 0 : slope(x, y, frames[d]![k]![axis], gap, d - c)
          return x + t * t * (1 + 2 * s) * (y - x) + gap * t * s * (s * start - t * end)
        }
        return { x: value('x'), y: value('y'), z: value('z') }
      })
    }
  }
}

export function transferFrames(samples: Mark[][][], width: number, height: number, target: TransferTarget = 'template'): TransferPoint[][] {
  const frames: TransferPoint[][] = []
  let last: { i: number; x: number; y: number; size: number } | undefined
  for (const [i, poses] of samples.entries()) {
    const p = single(poses, i)
    const gap = i - (last?.i ?? -1) - 1
    if (gap > maxGap) throw new Error(`第 ${((i - gap) / fps).toFixed(2)} 秒起人物遮挡或出画过久，请截取全身清晰的连续片段。`)
    if (!p || [11, 12, 23, 24].some(k => p[k]!.visibility < .45)) continue
    const hip = interpolate(p[23]!, p[24]!, .5)
    const x = hip.x * width, y = hip.y * height
    // Use hip travel and the whole figure span. The projected torso can vanish during a deep bow.
    const ys = p.map(v => v.y * height)
    const xs = p.map(v => v.x * width)
    const size = Math.max(Math.max(...ys) - Math.min(...ys), Math.max(...xs) - Math.min(...xs))
    if (size < Math.min(width, height) * .15 || hip.x < 0 || hip.x > 1 || hip.y < 0 || hip.y > 1) continue
    if (last) {
      const span = (last.size + size) / 2
      if (Math.hypot(x - last.x, y - last.y) > span * (.18 + gap * .035) || size < last.size * .47 || size > last.size * 2.1)
        throw new Error(`原片 ${(i / fps).toFixed(2)} 秒人物位置或大小突变，无法确认同一位演员。`)
    }
    const next = p.map(({ x, y, z }) => ({ x, y, z }))
    const prev = frames.at(-1) ?? next
    for (let j = 1; j <= gap; j++) frames.push(next.map((b, k) => interpolate(prev[k]!, b, j / (gap + 1))))
    frames.push(next)
    last = { i, x, y, size }
  }
  if (!last || samples.length - frames.length > maxGap) throw new Error('无法持续识别单人全身动作。')
  while (frames.length < samples.length) frames.push(frames.at(-1)!)
  // Only bridge short losses bounded by reliable observations of the same joint.
  for (let j = 0; j < 33; j++) {
    let from = -1
    for (const [i, poses] of samples.entries()) {
      if ((poses[0]?.[j]?.visibility ?? 0) < .35) continue
      if (from >= 0 && i - from <= maxGap + 1) {
        for (let k = from + 1; k < i; k++) {
          frames[k]![j] = interpolate(frames[from]![j]!, frames[i]![j]!, (k - from) / (i - from))
        }
      }
      from = i
    }
  }
  const distance = (u: TransferPoint, v: TransferPoint) =>
    Math.hypot((u.x - v.x) * width, (u.y - v.y) * height, (u.z - v.z) * width * .35)
  const short = Math.min(width, height)
  repairSides(frames, short, width)
  // A low-confidence wrist can latch onto the visible hand. Recover the hidden
  // chain relative to the moving hip, only when both ends are clearly separated.
  for (const wrist of [15, 16]) {
    const apart = (i: number) => Math.hypot((frames[i]![15]!.x - frames[i]![16]!.x) * width,
      (frames[i]![15]!.y - frames[i]![16]!.y) * height)
    for (let i = 1; i + 3 < frames.length; i++) {
      const gap = apart(i - 1)
      if (gap < short * .22 || (samples[i]?.[0]?.[wrist]?.visibility ?? 1) > .6 ||
        distance(frames[i - 1]![wrist]!, frames[i]![wrist]!) < short * .093 || apart(i + 3) > gap * .28) continue
      let end = i + 4
      while (end < frames.length && end - i < fps && (apart(end) < gap * .34 ||
        (samples[end]?.[0]?.[wrist]?.visibility ?? 0) < .7)) end++
      if (end === frames.length || end - i >= fps) continue
      const hip = wrist + 8
      for (let k = i; k < end; k++) {
        const at = (j: number) => interpolate(frames[i - 1]![j]!, frames[end]![j]!, (k - i + 1) / (end - i + 1))
        const a = at(hip), b = frames[k]![hip]!
        for (let j = wrist - 2; j <= 22; j += 2) {
          const p = at(j)
          frames[k]![j] = { x: p.x + b.x - a.x, y: p.y + b.y - a.y, z: p.z + b.z - a.z }
        }
      }
      i = end
    }
  }
  const clean = frames.map((points, i) => {
    if (!i || i === frames.length - 1) return points
    return points.map((p, j) => {
      const a = frames[i - 1]![j]!, b = frames[i + 1]![j]!
      const mid = interpolate(a, b, .5)
      return distance(mid, p) > Math.max(.034 * Math.min(width, height), distance(a, b) * .9) ? mid : p
    })
  })
  const smoothed = clean.map((points, i) => {
    if (!i || i === clean.length - 1) return points
    return points.map((p, j) => interpolate(p, interpolate(clean[i - 1]![j]!, clean[i + 1]![j]!, .5), .33))
  })
  if (target === 'studio') resampleHolds(clean, smoothed)
  return smoothed
}

function ready(video: HTMLVideoElement, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const events = new AbortController()
    const timeout = setTimeout(fail, 10000)
    function finish() { clearTimeout(timeout); events.abort() }
    function fail() { finish(); reject(new Error('无法读取视频，请使用浏览器可播放的 MP4。')) }
    const options = { signal: events.signal }
    signal.addEventListener('abort', () => { finish(); reject(signal.reason) }, options)
    video.addEventListener('error', fail, options)
    video.addEventListener('loadeddata', () => { finish(); resolve() }, options)
  })
}

// A stationary pair of soles can move in the detector when the hips
// descend. Compare the two local patches at identical image coordinates.
// Only keep a vote per frame. Low contrast or hidden feet supply no vote.
function footEvidence(video: HTMLVideoElement) {
  const canvas = document.createElement('canvas')
  const h = canvas.height = 360
  const w = canvas.width = Math.round(h * video.videoWidth / video.videoHeight)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  let previous: Uint8ClampedArray | undefined
  return (p: Mark[] | undefined) => {
    if (!ctx || !p) { previous = undefined; return false }
    ctx.drawImage(video, 0, 0, w, h)
    const pixels = ctx.getImageData(0, 0, w, h).data
    const before = previous
    previous = pixels
    if (!before) return false
    return [0, 1].every(j => {
      const a = p[29 + j]!, b = p[31 + j]!
      if (Math.min(a.visibility, b.visibility) < .35) return false
      const x = Math.round((a.x + b.x) * w / 2), y = Math.round((a.y + b.y) * h / 2)
      if (x < 12 || y < 9 || x >= w - 12 || y >= h - 9) return false
      let movement = 0, edges = 0
      for (let v = y - 8; v <= y + 8; v++) for (let u = x - 11; u <= x + 11; u++) {
        const k = 4 * (v * w + u) + 1
        const grad = Math.abs(before[k + 4]! - before[k - 4]!) + Math.abs(before[k + w * 4]! - before[k - w * 4]!)
        if (grad < 16) continue
        edges++
        movement += Math.min(1, Math.max(0, Math.abs(before[k]! - pixels[k]!) - 3) * 2 / grad)
      }
      return edges > 14 && movement < .27 * edges
    })
  }
}

export async function captureTransfer(file: File, signal: AbortSignal, onProgress: (fraction: number) => void, projectId: string, target: TransferTarget = 'template'): Promise<TransferClip> {
  signal.throwIfAborted()
  const video = document.createElement('video')
  const url = URL.createObjectURL(file)
  try {
    video.muted = true
    video.preload = 'auto'
    video.src = url
    await ready(video, signal)
    const width = video.videoWidth, height = video.videoHeight
    let duration = video.duration
    if (!Number.isFinite(duration) || duration <= 0 || !width || !height) throw new Error('视频时长或画幅无效。')
    // The audio track can extend past the final picture in an MP4 container.
    if (typeof VideoFrame !== 'undefined') {
      await seek(video, Math.max(0, duration - .001), signal)
      const tail = new VideoFrame(video)
      if (tail.duration) duration = Math.min(duration, (tail.timestamp + tail.duration) / 1e6)
      tail.close()
    }
    if (duration > 60.00001) throw new Error('请选择不超过 60 秒的单人动作视频。')
    const count = Math.max(1, Math.round(duration * fps))
    const samples: Mark[][][] = []
    let evidence: ReturnType<typeof footEvidence> | undefined
    const stillFeet: boolean[] = []
    const detector = await detectorFor(projectId, signal, 'VIDEO', target)
    const hands:FingerSample[][]=[]
    let fingers:Awaited<ReturnType<typeof handCapture>>|undefined
    try {
      if (target==='studio') {
        evidence=footEvidence(video)
        fingers=await handCapture(video,signal)
      }
      for (let i = 0; i < count; i++) {
        await seek(video, Math.min(duration - .0001, (i + .5) / fps), signal)
        signal.throwIfAborted()
        const result = detector.detectForVideo(video, Math.round(i * 1000 / fps))
        try {
          single(result.landmarks, i)
          samples.push(result.landmarks)
          if (fingers) hands.push(fingers.capture(result.landmarks[0]))
          if (evidence) stillFeet.push(evidence(result.landmarks[0]))
        } finally { result.close() }
        onProgress((i + 1) / (count + 1))
      }
    } finally { fingers?.close(); detector.close() }
    signal.throwIfAborted()
    const frames = transferFrames(samples, width, height, target)
    onProgress(1)
    return { width, height, fps, frames, review: reviewRanges(samples), ...(evidence ? { stillFeet, hands } : {}) }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
