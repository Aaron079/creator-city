import { BufferGeometry, MathUtils, Quaternion, Vector3 } from 'three'
import type { TransferClip, TransferPoint } from './transfer-capture'
import { halfFrames, stabilizeShoulders } from './transfer-figure'
import { prepareTransfer } from './transfer-pose'
import { chains } from './transfer-template'
import { alignClasp, refineWeight, smooth } from './transfer-weight'

const tilt = .08
const cos = Math.sqrt(1 - tilt * tilt)
const median = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)]!
const unit = (x: number) => Math.max(0, Math.min(1, x))
function ramp(x: number) {
  const t = unit(x)
  return t ** 3 * (10 - 15 * t + 6 * t * t)
}

// Symmetric third-difference regularisation. Solve (W + λDᵀD)X = W·P
// in four lower diagonals, without moving the timestamps of accents.
function fit(track: Vector3[], fps: number, hz: number, weights?: number[]) {
  const n = track.length, l = new Float64Array(n * 4)
  const d = [-1, 3, -3, 1], lambda = (2 * Math.sin(Math.PI * hz / fps)) ** -6
  const out = track.map((v, i) => {
    l[i * 4] = weights?.[i] ?? 1
    return v.clone().multiplyScalar(l[i * 4]!)
  })
  for (let i = 0; i + 3 < n; i++) {
    for (let j = 0; j < 4; j++) for (let k = 0; k <= j; k++)
      l[4 * (i + j) + j - k]! += lambda * d[j]! * d[k]!
  }
  for (let i = 0; i < n; i++) {
    for (let j = Math.max(0, i - 3); j <= i; j++) {
      const ij = 4 * i + i - j
      let a = l[ij]!
      for (let k = Math.max(0, i - 3); k < j; k++) a -= l[5 * i - k]! * l[5 * j - k]!
      if (i === j) out[i]!.divideScalar(l[ij] = Math.sqrt(a))
      else out[i]!.addScaledVector(out[j]!, -(l[ij] = a / l[4 * j]!))
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j <= Math.min(n - 1, i + 3); j++)
      out[i]!.addScaledVector(out[j]!, -l[5 * j - i]!)
    out[i]!.divideScalar(l[4 * i]!)
  }
  return out
}

// Cloth edges can shift an inferred knee without moving the hip or shoe.
// Filter only the bend relative to the moving hip–ankle line. A coherent
// kick, jump or translation therefore retains its original foot timing.
function legObservations(clip: TransferClip) {
  const { frames, fps, width, height } = clip
  if (!width || !height || !frames.length || frames.some(p => p.length !== 33)) return clip
  const cleaned = frames.map(p => p.slice())
  const point = (p: TransferPoint[], j: number) =>
    new Vector3(p[j]!.x * width, p[j]!.y * height, p[j]!.z * width * .36)
  const span = median(frames.map(p => point(p, 23).distanceTo(point(p, 27))))

  // A half turn cannot reverse both shoulder and hip order in one sample
  // and reverse back a few samples later. Keep hands and feet observed.
  for (let i = 1; i < frames.length; i++) {
    const side = (k: number, j: number) => frames[k]![j]!.x - frames[k]![j + 1]!.x
    const before = side(i - 1, 11)
    if (before * side(i, 11) >= 0 || side(i - 1, 23) * side(i, 23) >= 0 ||
        Math.abs(before - side(i, 11)) * width < .32 * span) continue
    let end = i + 1
    while (end < frames.length && end - i <= .2 * fps && before * side(end, 11) <= 0) end++
    if (end === frames.length || end - i > .2 * fps || side(end, 23) * side(i - 1, 23) <= 0) continue
    for (let k = i; k < end; k++) for (const j of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 23, 24]) {
      const a = frames[i - 1]![j]!, b = frames[end]![j]!, u = (k - i + 1) / (end - i + 1)
      cleaned[k]![j] = { ...frames[k]![j]!, x: a.x + u * (b.x - a.x) }
    }
  }
  // A profile turn can reverse a detector's left/right assignment on
  // screen or in depth alone. Keep sustained crosses and travelling steps.
  for (const dim of ['x', 'z'] as const) {
    const spread = frames.map(p => (p[27]![dim] - p[28]![dim]) * width)
    const pad = Math.max(1, Math.round(.10 * fps))
    for (let i = 0; i < frames.length;) {
      const start = i++, sign = Math.sign(spread[start]!)
      while (i < frames.length && Math.sign(spread[i]!) === sign) i++
      if (!sign || i - start > .23 * fps || start < pad || i + pad > frames.length) continue
      const before = spread.slice(start - pad, start), after = spread.slice(i, i + pad)
      const enough = span * (dim === 'x' ? .10 : .15)
      if (Math.min(-sign * median(before), -sign * median(after)) < enough) continue
      const block = frames.slice(start, i)
      const peak = Math.max(...spread.slice(start, i).map(Math.abs))
      const jump = Math.max(Math.abs(spread[start]! - spread[start - 1]!), Math.abs(spread[i]! - spread[i - 1]!))
      if (dim === 'z') {
        // A genuine crossing can briefly put the shin in front of the
        // other leg. Require a sudden depth jump shared with the knee.
        const opposed = (p: TransferPoint[]) =>
          [11, 23].every(j => (p[j]!.z - p[j + 1]!.z) * sign * width < -.34 * span)
        if (peak < .55 * span || jump < .5 * span || !block.every(opposed) ||
          !block.every(p => (p[25]!.z - p[26]!.z) * sign > 0)) continue
      } else {
        if (peak < .15 * span || jump < .18 * span || block.some(p => Math.abs(p[23]!.z - p[24]!.z) * width < .32 * span)) continue
        // Two ankles at the same height can be crossing in midair.
        const level = (p: TransferPoint[]) => (p[27]!.y + p[28]!.y) * height / 2
        const ground = Math.min(level(frames[start - pad]!), level(frames[i + pad - 1]!))
        if (block.some(p => ground - level(p) > .035 * span)) continue
        const travel = (j: number) => point(frames[start - pad]!, j).sub(point(frames[i + pad - 1]!, j)).setZ(0).length()
        if (Math.max(travel(27), travel(28)) > .36 * span ||
          block.some(p => Math.abs(p[27]!.y - p[28]!.y) * height > .10 * span)) continue
      }
      for (let k = start; k < i; k++) for (let j = 25; j <= 32; j++) {
        const p = cleaned[k]![j]!
        const lo = frames[start - 1]![j]!, hi = frames[i]![j]!
        const t = (k - start + 1) / (i - start + 1)
        const other = frames[k]![j + (j % 2 ? 1 : -1)]!
        const x = lo.x + t * (hi.x - lo.x), y = lo.y + t * (hi.y - lo.y), z = lo.z + t * (hi.z - lo.z)
        cleaned[k]![j] = dim === 'z'
          ? { ...p, z: z + .5 * (other.z - z) }
          : { ...p, x: x + .5 * (other.x - x), y: y + .5 * (other.y - y) }
      }
    }
  }
  // In profile the tracker can briefly attach the hidden knee and shoe
  // to the torso. Require two abrupt vertical jumps, coincident ankle
  // projections on both sides and continuous support from the other leg.
  for (const j of [27, 28]) {
    const other = 55 - j
    const gap = frames.map(p => (p[other]!.y - p[j]!.y) * height / span)
    for (let i = 1; i < frames.length;) {
      if (gap[i]! <= .05) { i++; continue }
      const start = i++
      while (i < frames.length && gap[i]! > .05) i++
      if (start < 2 || i + 1 >= frames.length || i - start > .4 * fps) continue
      const a = start - 2, b = i + 1
      const block = frames.slice(a, b + 1)
      const paired = (k: number) => point(frames[k]!, j).sub(point(frames[k]!, other)).setZ(0).length() < .12 * span
      if (!paired(a) || !paired(b) || block.some(p =>
        point(p, other).sub(point(frames[a]!, other)).setZ(0).length() > .12 * span)) continue
      const jumps = block.slice(1).map((p, k) => (p[j]!.y - block[k]![j]!.y) * height * fps / span)
      if (Math.min(...jumps) > -9 || Math.max(...jumps) < 9 ||
          !block.some(p => point(p, j).distanceTo(point(p, j - 2)) < .3 * span)) continue
      for (let k = a + 1; k < b; k++) for (const h of [j - 2, j, j + 2, j + 4]) {
        const lo = frames[a]![h]!, hi = frames[b]![h]!, t = (k - a) / (b - a)
        cleaned[k]![h] = { x: lo.x + t * (hi.x - lo.x), y: lo.y + t * (hi.y - lo.y), z: lo.z + t * (hi.z - lo.z) }
      }
    }
  }
  // A covered ankle can follow a trouser cuff for a few frames. Measure its
  // offset in the moving shoe so a real step or jump is not averaged away.
  const radius = Math.round(.10 * fps)
  for (const j of [27, 28]) {
    const shoe = cleaned.map(p => point(p, j + 2).lerp(point(p, j + 4), .25))
    const offsets = cleaned.map((p, i) => point(p, j).sub(shoe[i]!))
    for (let i = radius; i < offsets.length - radius; i++) {
      const block = offsets.slice(i - radius, i + radius + 1)
      const centre = new Vector3(
        median(block.map(v => v.x)), median(block.map(v => v.y)), median(block.map(v => v.z)),
      )
      const delta = offsets[i]!.distanceTo(centre)
      const spread = median(block.map(v => v.distanceTo(centre)))
      const limit = Math.max(.015 * span, 2 * spread)
      if (delta <= limit) continue
      const v = offsets[i]!.clone().lerp(centre, ramp(delta / limit - 1)).add(shoe[i]!)
      cleaned[i]![j] = { x: v.x / width, y: v.y / height, z: v.z / (width * .36) }
    }
  }
  for (const j of [25, 26]) {
    const axis = cleaned.map(p => point(p, j - 2).lerp(point(p, j + 2), .46))
    const bend = cleaned.map((p, i) => point(p, j).sub(axis[i]!))
    const probe = fit(bend, fps, 2.8)
    const weights = bend.map((v, i) => 1 / (1 + (v.distanceTo(probe[i]!) / Math.max(2, .055 * span)) ** 2))
    const depth = fit(bend, fps, 2.2, weights)
    fit(bend, fps, 3.3, weights).forEach((v, i) => {
      v.z = depth[i]!.z
      v.add(axis[i]!)
      cleaned[i]![j] = { x: v.x / width, y: v.y / height, z: v.z / (width * .36) }
    })
  }
  return { ...clip, frames: cleaned }
}

function settleJoints(rows: Vector3[][], rest: Vector3[], fps: number, final = false) {
  const points = rows.map(p => p.map(v => v.clone()))
  for (const k of [33, ...chains.map(([, b]) => b), 7, 8]) {
    const x = rows.map(p => p[k]!)
    if (final) {
      fit(x, fps, k >= 11 && k <= 18 ? 5.1 : 4.0).forEach((v, i) => { points[i]![k] = v })
      continue
    }
    const hand = k === 17 || k === 18
    const hz = hand ? 4.6 : 5.6
    const probe = fit(x, fps, hz)
    const error = x.map((v, i) => v.distanceTo(probe[i]!))
    const weights = x.map((_, i) => {
      if (k >= 13 && k <= 18 && rows[i]![17]!.distanceTo(rows[i]![18]!) < .16) return 1e4
      const peak = Math.max(...error.slice(Math.max(0, i - 2), i + 3))
      return Math.max(1, peak / (hand ? .014 : .024)) ** 2
    })
    fit(x, fps, hz, weights).forEach((v, i) => { points[i]![k] = v })
  }
  for (const [i, p] of points.entries()) {
    for (const [a, b] of chains) {
      const dir = p[b]!.sub(p[a]!)
      if (dir.lengthSq() < 1e-10) dir.subVectors(rows[i]![b]!, rows[i]![a]!)
      if (dir.lengthSq() < 1e-10) dir.subVectors(rest[b]!, rest[a]!)
      dir.setLength(rest[a]!.distanceTo(rest[b]!)).add(p[a]!)
    }
    const up = p[37]!.clone().sub(p[36]!).normalize()
    const ear = p[7]!.clone().sub(p[8]!).projectOnPlane(up).normalize()
    for (const k of [7, 8]) p[k]!.copy(p[37]!).addScaledVector(ear, rest[k]!.x)
      .addScaledVector(up, rest[k]!.y - rest[37]!.y)
    for (const k of [0, 1, 2, 3, 4, 5, 6, 9, 10]) p[k]!.copy(p[37]!)
    for (const k of [19, 20, 21, 22]) p[k]!.copy(p[k - 2]!)
  }
  return points
}

// When the foot rolls, determine contact from the actual rigid sole.
// Rotation about the vertical axis does not affect its minimum height.
function sole(geometry: BufferGeometry, rest: Vector3[], ankle: number) {
  const pos = geometry.getAttribute('position'), surface = geometry.getAttribute('surface')
  const joints = geometry.getAttribute('joints')
  const yz: number[] = []
  for (let i = 0; i < pos.count; i++) {
    if (surface.getX(i) === 4 && joints.getX(i) === 15 + 4 * (ankle - 27))
      yz.push(pos.getY(i) - rest[ankle]!.y, pos.getZ(i) - rest[ankle]!.z)
  }
  if (!yz.length) throw new Error('人物模型缺少足底数据。')
  const angle = (p: Vector3[]) => {
    const a = p[ankle]!, b = p[ankle + 4]!
    return Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z))
  }
  const pitch = angle(rest)
  return (p: Vector3[]) => {
    const delta = angle(p) - pitch
    const c = Math.cos(delta), s = Math.sin(delta)
    let low = Infinity
    for (let k = 0; k < yz.length; k += 2) low = Math.min(low, c * yz[k]! + s * yz[k + 1]!)
    return p[ankle]!.y + low
  }
}

function placeFoot(p: Vector3[], rest: Vector3[], j: number, direction: Vector3) {
  const ankle = p[j]!
  const bind = rest[j + 4]!.clone().sub(rest[j]!)
  const heel = rest[j + 2]!.clone().sub(rest[j]!)
  const flat = new Vector3(direction.x, 0, direction.z).normalize()
  const pitch = Math.atan2(direction.y, Math.hypot(direction.x, direction.z)) - Math.atan2(bind.y, bind.z)
  const y = Math.cos(pitch) * heel.y + Math.sin(pitch) * heel.z
  const z = Math.cos(pitch) * heel.z - Math.sin(pitch) * heel.y
  p[j + 2]!.copy(flat).multiplyScalar(z).setY(y).add(ankle)
  p[j + 4]!.copy(direction).setLength(bind.length()).add(ankle)
}

// Keep the original bend plane through a change of reach. Reprojecting
// onto a nearly straight knee can otherwise reverse its bend direction.
function leg(p: Vector3[], original: Vector3[], rest: Vector3[], j: number) {
  const h = p[j]!, k = p[j + 2]!, a = p[j + 4]!
  const thigh = rest[j]!.distanceTo(rest[j + 2]!), shin = rest[j + 2]!.distanceTo(rest[j + 4]!)
  const prior = original[j + 4]!.clone().sub(original[j]!).normalize()
  const axis = a.clone().sub(h), span = axis.length()
  axis.normalize()
  const pole = original[j + 2]!.clone().sub(original[j]!).projectOnPlane(prior)
  if (pole.lengthSq() < 1e-10) pole.set(0, 0, 1).projectOnPlane(prior)
  if (pole.lengthSq() < 1e-10) pole.set(1, 0, 0).projectOnPlane(prior)
  pole.normalize().applyQuaternion(new Quaternion().setFromUnitVectors(prior, axis))
  const x = (span * span + thigh * thigh - shin * shin) / (2 * span)
  k.copy(h).addScaledVector(axis, x).addScaledVector(pole, Math.sqrt(Math.max(0, thigh * thigh - x * x)))
}

// A hold must be corroborated by both shoes, not merely a stationary
// camera. Do not turn an extended, elevated foot or a travelling step into
// support. Ease the anchors at each end, preserving real pivots.
function stance(clip: TransferClip, rows: Vector3[][], rest: Vector3[], lift: number[][]) {
  const depth = rows.map(() => 0), lock = rows.map(() => 0)
  if (!clip.stillFeet?.length) return { depth, lock }
  const fps = clip.fps
  const stable = smooth(clip.stillFeet.map(Number), .052 * fps).map((v, i) =>
    v > .44 && Math.max(lift[0]![2 * i]!, lift[1]![2 * i]!) < .14)
  // Fill a short hole in contact evidence only between stationary
  // runs, with both shoes still low and both observed soles in place.
  const side = Math.round(.20 * fps)
  for (let i = side; i < stable.length - side;) {
    if (stable[i]) { i++; continue }
    const start = i
    while (i < stable.length && !stable[i]) i++
    if (i - start > .14 * fps || i + side > stable.length ||
      !stable.slice(start - side, start).every(Boolean) || !stable.slice(i, i + side).every(Boolean)) continue
    const fixed = [0, 1].every(s => {
      if (Math.max(...lift[s]!.slice(2 * start, 2 * i)) > .04) return false
      const base = clip.frames[start - 1]!
      return clip.frames.slice(start, i + 1).every(p => {
        const delta = (k: number, d: 'x' | 'y') => p[k + s]![d] - base[k + s]![d]
        const length = Math.hypot((base[23+s]!.x - base[27+s]!.x) * clip.width,
          (base[23+s]!.y - base[27+s]!.y) * clip.height)
        return Math.hypot((delta(29,'x') + delta(31,'x')) * clip.width,
          (delta(29,'y') + delta(31,'y')) * clip.height) < .060 * length
      })
    })
    if (fixed) stable.fill(true, start, i)
  }
  const flex = rows.map(p => {
    const spine = p[34]!.clone().sub(p[33]!).normalize()
    const hip = (j: number) => p[j + 2]!.clone().sub(p[j]!).normalize().dot(spine)
    return ramp((Math.max(hip(23), hip(24)) - .28) / .405) * ramp((.8 - spine.y) / .45)
  })
  // An occluded shoe may briefly lose image evidence while bowing. Join
  // two sustained holds only if their observed sole centres agree and no
  // intervening lift is present.
  const guard = Math.round(.4 * fps)
  for (let i = guard; i + guard < stable.length;) {
    if (stable[i]) { i++; continue }
    const start = i
    while (i < stable.length && !stable[i]) i++
    if (i - start > .28 * fps || i + guard >= stable.length) continue
    const sustained = (at: number) => stable.slice(at, at + guard).filter(Boolean).length >= .75 * guard
    if (!sustained(start - guard) || !sustained(i)) continue
    if (Math.max(...flex.slice(2*start, 2*i)) < .12) continue
    const held = [0, 1].every(s => {
      const sole = (t: number) => {
        const p = clip.frames[t]!
        return new Vector3((p[29+s]!.x + p[31+s]!.x) * clip.width / 2,
          (p[29+s]!.y + p[31+s]!.y) * clip.height / 2,0)
      }
      return sole(start-1).distanceTo(sole(i)) < .07 * clip.height &&
        Math.max(...lift[s]!.slice(2*start, 2*i)) < .21
    })
    if (held) stable.fill(true, start, i)
  }
  for (let i = 0; i < stable.length;) {
    if (!stable[i]) { i++; continue }
    const start = i
    while (stable[i]) i++
    if (i - start < .4 * fps) continue
    const lo = start * 2, hi = i * 2
    const region = rows.slice(lo, hi)
    // A take can begin already planted. With low, quiet heels and toes
    // there is no preceding step to blend from.
    const planted = !lo && [0, 1].every(s => {
      const base = clip.frames[0]!
      const h = Math.abs(base[23+s]!.y - base[27+s]!.y)
      const pitch = clip.frames.slice(0, guard).map(p => p[29+s]!.y - p[31+s]!.y)
      const centre = median(pitch)
      return lift[s]!.slice(0, guard * 2).every(y => y < .008) &&
        pitch.filter(v => Math.abs(v - centre) < .04 * h).length >= .8 * guard
    })
    const span = (x: number[]) => Math.max(...x) - Math.min(...x)
    if ([0, 1].some(s => span(region.map(p => p[27 + s]!.x)) > .72 ||
      lift[s]!.slice(lo, hi).filter(y => y < .008).length < .65 * region.length)) continue
    // Depth separation of two level, front-facing planted shoes is
    // weakly observed. Shrink only its uncertain component.
    const half = median(region.map(p => (p[27]!.z - p[28]!.z) / 2))
    const level = median(clip.frames.slice(start, i).map(p =>
      Math.abs(p[31]!.y - p[32]!.y) / Math.max(.01, Math.abs(p[23]!.y - p[27]!.y))))
    const parallel = median(region.map(p => Math.abs(p[23]!.z - p[24]!.z)))
    const bias = planted ? half * .65 * ramp((.08 - level) / .05) * ramp((.30 - parallel) / .16) * ramp((.28 - Math.abs(half)) / .18) : 0
    for (const s of [0, 1]) {
      const a = s + 27
      const anchor = new Vector3(median(region.map(p => p[a]!.x)), 0, median(region.map(p => p[a]!.z)))
      anchor.z += s ? bias : -bias
      const heading = region.map(p => p[a + 4]!.clone().sub(p[a]!))
      const flat = rest[a + 4]!.clone().sub(rest[a]!)
      const target = new Vector3(median(heading.map(v => v.x)), 0, median(heading.map(v => v.z)))
        .setLength(Math.hypot(flat.x, flat.z)).setY(flat.y)
      for (let t = lo; t < hi; t++) {
        const weight = ramp(Math.min(planted ? hi : t - lo, hi - t) / Math.min(.32 * 2 * fps, .27 * region.length))
        const p = rows[t]!, ankle = p[a]!
        lock[t] = weight * flex[t]!
        depth[t]! += weight * ((anchor.z - ankle.z) * .5 + .243 * flex[t]!)
        ankle.x += (anchor.x - ankle.x) * weight
        ankle.z += (anchor.z - ankle.z) * weight
        lift[s]![t]! *= 1 - weight
        placeFoot(p, rest, a, heading[t - lo]!.lerp(target, weight))
      }
    }
  }
  return { depth: smooth(depth, .14 * fps), lock }
}

function response(clip: TransferClip, rows: Vector3[][]) {
  const { frames, fps, width, height } = clip
  // Remove the static framing difference. Compare departures at several
  // time scales so isolated tracking errors can't inject a new impulse.
  const span = median(frames.map(p => (p[27]!.y + p[28]!.y - p[11]!.y - p[12]!.y) * height / 2))
  const scale = median(rows.map(p => p[35]!.y - .5 * (p[27]!.y + p[28]!.y))) / Math.max(12,span)
  const signal = (axis: 'x' | 'y') => {
    const source = smooth(frames.map(p => (p[23]![axis] + p[24]![axis]) *
      (axis === 'x' ? width : -height) * .5 * scale), .045 * fps)
    const error = source.map((v, i) => {
      const pelvis = rows[2 * i]![33]!
      return v - (axis === 'x' ? pelvis.x : cos * pelvis.y - tilt * pelvis.z)
    })
    const delta = error.map(() => 0)
    if (span > 12) for (const seconds of [.17, .33, .6, 1]) {
      const radius = Math.round(fps * seconds)
      const drift = smooth(error, radius * .55)
      for (let i = 0; i < delta.length; i++) {
        const block = source.slice(Math.max(0, i - radius), i + radius + 1)
        const strength = ramp((Math.max(...block) - Math.min(...block)) / .13)
        delta[i]! += .045 * Math.tanh((error[i]! - drift[i]!) / .12) * strength
      }
    }
    const low = smooth(delta, .055 * fps)
    return rows.map((_, i) => {
      const t = i >> 1, a = low[t]!
      return i % 2 ? (a + (low[t + 1] ?? a)) / 2 : a
    })
  }
  return [signal('x'), signal('y')] as const
}

// Fit support separately per foot. The heel and toe can exchange support
// without locking the ankle. Overlapping short windows with movement in
// the source have a much weaker constraint and retain their 3D trajectory.
function anchors(clip: TransferClip, rows: Vector3[][], lift: number[][], rest: Vector3[]) {
  const { fps, frames, width, height } = clip
  const radius = Math.round(.14 * fps)
  const span = median(frames.map(p => Math.hypot(
    (p[11]!.x + p[12]!.x - p[27]!.x - p[28]!.x) * width,
    (p[11]!.y + p[12]!.y - p[27]!.y - p[28]!.y) * height,
  ))) * .66
  return [0, 1].map(s => {
    const confidence = [29 + s, 31 + s].map(j => frames.map((_, i) => {
      const part = frames.slice(Math.max(0, i - radius), i + radius + 1)
      const x = part.map(p => p[j]!.x), y = part.map(p => p[j]!.y)
      if (Math.min(...x, ...y) <= 0 || Math.max(...x, ...y) >= 1 || span < 12) return 0
      const travel = Math.hypot((Math.max(...x) - Math.min(...x)) * width, (Math.max(...y) - Math.min(...y)) * height)
      const quiet = clip.stillFeet?.slice(Math.max(0, i-radius), i+radius+1).filter(Boolean).length ?? 0
      return Math.max(ramp((.033 - travel / span) / .020), ramp((quiet/part.length - .44)/.40) * ramp((.068 - travel / span) / .04))
    })).map(values=>values.map((_,i) => Math.max(...values.slice(Math.max(0, i-radius), i+radius+1))))
    // Tridiagonal least squares on horizontal corrections. Fidelity to
    // the original pose competes with velocity of the current support.
    const length = rest[23+s]!.distanceTo(rest[25+s]!) + rest[25+s]!.distanceTo(rest[27+s]!)
    const diag = Float64Array.from(rows,p => 1 + 2 * ramp((p[23+s]!.distanceTo(p[27+s]!) / length - .90) / .10))
    const edge = new Float64Array(rows.length)
    const correction = rows.map(() => new Vector3())
    for (let i = 1; i < rows.length; i++) {
      const p = rows[i]!, prev = rows[i - 1]!
      const down = 1 - ramp((Math.max(lift[s]![i]!, lift[s]![i - 1]!) - .006) / .045)
      const compliance = (.17 * fps) ** 2
      diag[i]! += compliance
      diag[i-1]! += compliance
      edge[i] = compliance
      if (!down) continue
      const roll = ramp(.5 + (p[29+s]!.y - p[31+s]!.y) / .065)
      for (const tip of [0, 1]) {
        const j = 29 + s + 2 * tip
        const w = (3.3 * fps * down * confidence[tip]![i >> 1]!) ** 2 * (tip ? roll : 1-roll)
        const delta = p[j]!.clone().sub(prev[j]!).setY(0)
        correction[i]!.addScaledVector(delta, -w)
        correction[i-1]!.addScaledVector(delta, w)
        diag[i]! += w
        diag[i-1]! += w
        edge[i] = edge[i]! + w
      }
    }
    for (let i = 1; i < rows.length; i++) {
      const k = edge[i]! / diag[i-1]!
      diag[i]! -= k * edge[i]!
      correction[i]!.addScaledVector(correction[i-1]!, k)
    }
    for (let i = rows.length - 1; i >= 0; i--) {
      if (i + 1 < rows.length) correction[i]!.addScaledVector(correction[i+1]!, edge[i+1]!)
      correction[i]!.divideScalar(diag[i]!)
    }
    return fit(correction.map(c => c.clampLength(0, .40)), 2 * fps, 5.5)
  })
}

// A high kick can make a planted shoe appear airborne in the depth
// solve. Compare observed soles with the floor on either side of the kick.
export function preserveKickSupport(clip: TransferClip, lift: number[][]) {
  const count = lift[0]!.length, fps = 2 * clip.fps
  const planted = [new Uint8Array(count), new Uint8Array(count)]
  if (clip.frames.length * 2 !== count || !count || clip.frames.some(p => p.length !== 33)) return planted
  const span = median(clip.frames.map(p => (p[27]!.y + p[28]!.y - p[11]!.y - p[12]!.y) * clip.height / 2))
  if (span < 16) return planted
  const sole = (k: number, s: number) => {
    const p = clip.frames[k >> 1]!
    return Math.max(p[29 + s]!.y, p[31 + s]!.y) * clip.height
  }
  for (const s of [0, 1]) {
    const support = lift[1 - s]!, kick = lift[s]!
    for (let i = 0; i < count;) {
      if (kick[i]! < .82) { i++; continue }
      const a = i++
      while (kick[i]! >= .82) i++
      const b = i, hold = support.slice(a, b)
      if (b - a < .1 * fps || !hold.some(h => h > .075)) continue
      const start = Math.max(0, a - Math.round(.95 * fps)), end = Math.min(count, b + Math.round(1.2 * fps))
      const level = median(hold.map((_, k) => sole(k + a, 1 - s)))
      const floor = median(support.slice(start, end).map((_, k) => sole(k + start, 1 - s)))
      if (level <= 0 || level >= clip.height || Math.abs(level - floor) > .055 * span ||
        median(hold.map((_, k) => sole(k + a, s))) > level - .17 * span ||
        hold.some((h, k) => h > .32 || Math.abs(sole(k + a, 1 - s) - level) > .06 * span)) continue
      for (let k = start; k < end; k++) {
        const fade = ramp(Math.min(k - start, end - k) / (.2 * fps))
        const grounded = ramp((.16 - Math.abs(sole(k, 1 - s) - level) / span) / .055)
        if (fade * grounded > .95) planted[1 - s]![k] = 1
        support[k]! *= 1 - fade * grounded
      }
      // Transfer weight before toe-off only when the passing foot is
      // still observed near the floor. A visible lift takes precedence.
      let t = a
      while (t > start && kick[t]! > .02) t--
      if (t <= start || Math.abs(sole(t, s) - level) >= .05 * span) continue
      for (let k = t; k < Math.min(t + Math.round(.31 * fps), a); k++) {
        const departure = ramp((level - sole(k, s) - .09 * span) / (.06 * span))
        kick[k]! *= Math.max(departure, ramp((k - t - .16 * fps) / (.14 * fps)))
      }
    }
  }
  return planted
}

// A short gap between two different supports can be an interpolation
// artifact. Bridge the handover, leaving flights and same-foot hops alone.
export function bridgeSupport(lift: number[][], fps: number) {
  const left = lift[0]!, right = lift[1]!
  const low = (i: number) => Math.min(left[i]!, right[i]!)
  const side = (i: number) => left[i]! < right[i]! ? 0 : 1
  for (let i = 1; i < left.length;) {
    if (low(i) < .006 || low(i - 1) >= .006) { i++; continue }
    const a = i++
    while (i < left.length && low(i) >= .006) i++
    if (i === left.length || i - a > fps * .085 || side(a - 1) === side(i) ||
      left.slice(a, i).some((_, offset) => low(a + offset) > .065)) continue
    for (let k = Math.max(0, a - 3); k < Math.min(i + 3, left.length); k++) {
      for (const track of lift) track[k]! *= ramp((track[k]! - .065) / .13)
    }
  }
}

function loadSupport(clip: TransferClip, rows: Vector3[][], rest: Vector3[], soles: ((p: Vector3[]) => number)[]) {
  const fps = 2 * clip.fps
  const lift = [0, 1].map(j => rows.map(p => Math.max(0, Math.min(p[29 + j]!.y, p[31 + j]!.y))))
  const planted = preserveKickSupport(clip, lift)
  bridgeSupport(lift, fps)
  const original = rows.map(p => p.map(v => v.clone()))
  const { depth, lock } = stance(clip, rows, rest, lift)
  const [dx, dy] = response(clip, rows)
  const support = anchors(clip, rows, lift, rest)
  const push = rows.map((p, i) => {
    const gain = 1 - ramp((Math.max(lift[0]![i]!, lift[1]![i]!) - .6) / .65)
    const shift = new Vector3(gain * dx[i]!, gain * dy[i]! + depth[i]! * tilt / cos, depth[i]!)
    for (let k = 0; k < p.length; k++) if (k < 25 || k > 32) p[k]!.add(shift)
    let drop = 0
    for (const j of [0, 1]) {
      const a = 27 + j
      placeFoot(p, rest, a, p[a + 4]!.clone().sub(p[a]!))
      const offset = lift[j]![i]! - soles[j]!(p)
      const limit = rest[23+j]!.distanceTo(rest[25+j]!) + rest[25+j]!.distanceTo(rest[a]!)
      const desired = p[a]!.clone().sub(p[23+j]!)
      const span = Math.max(limit + .012, desired.length())
      const reachXZ = Math.sqrt(Math.max(0, span ** 2 - desired.y ** 2))
      desired.setY(0)
      // In a two-foot bow the stance pass already fixes both shoes.
      // Soften the independent correction instead of dragging them again.
      const adjust = desired.clone().addScaledVector(support[j]![i]!, 1 - .5 * lock[i]!)
        .clampLength(0,reachXZ).sub(desired)
      for (const k of [a, a + 2, a + 4]) p[k]!.add(adjust).y += offset
      const d = p[23 + j]!.clone().sub(p[a]!)
      const reach = rest[23 + j]!.distanceTo(rest[25 + j]!) + rest[25 + j]!.distanceTo(rest[a]!) - .003
      if (d.y > 0) drop = Math.max(drop, d.y - Math.sqrt(Math.max(0, reach ** 2 - d.x ** 2 - d.z ** 2)))
    }
    return drop
  })
  const smoothed = smooth(push, .056 * fps)
  const gap = push.map((d, i) => Math.max(0, d - smoothed[i]!))
  const pad = Math.round(fps * .2)
  const reserve = smooth(smoothed.map((v, i) =>
    v + Math.max(...gap.slice(Math.max(0, i - pad), i + pad + 1))), .053 * fps)
  for (const [i, p] of rows.entries()) {
    const drop = Math.max(push[i]!, reserve[i]!)
    for (let k = 0; k < p.length; k++) if (k < 25 || k > 32) p[k]!.y -= drop
    for (const j of [23, 24]) {
      const max = rest[j]!.distanceTo(rest[j + 2]!) + rest[j + 2]!.distanceTo(rest[j + 4]!) - .003
      const d = p[j + 4]!.clone().sub(p[j]!)
      const offset = d.clone().clampLength(.1, max).sub(d)
      for (const k of [j + 4, j + 6, j + 8]) p[k]!.add(offset)
      leg(p, original[i]!, rest, j)
    }
  }
  return planted
}

// A monocular depth sign change during a turn can spin the knee around a
// planted leg. Bound inward rotation in the moving pelvis frame and fade
// ambiguous back-facing poles into the forward bend, keeping both ends.
function stabilizeKnees(rows: Vector3[][], fps: number) {
  for (const j of [23, 24]) {
    const side = j === 23 ? 1 : -1
    const target = rows.map(p => {
      const hip = p[j]!, axis = p[j + 4]!.clone().sub(hip).normalize()
      const knee = p[j + 2]!.clone().sub(hip).projectOnPlane(axis)
      const across = p[23]!.clone().sub(p[24]!).normalize()
      const guide = axis.clone().cross(across)
      if (guide.lengthSq() < .05) return knee
      guide.normalize()
      const medial = axis.clone().cross(guide).multiplyScalar(side)
      const angle = Math.atan2(knee.dot(medial), knee.dot(guide))
      const forward = 1 - ramp((Math.abs(angle) - 1.55) / 1.46)
      const range = Math.max(-1.25, Math.min(.30, angle)) * forward
      return guide.multiplyScalar(Math.cos(range)).addScaledVector(medial, Math.sin(range))
        .multiplyScalar(knee.length())
    })
    const stable = fit(target, fps, 3.1)
    for (const [i, p] of rows.entries()) {
      const hip = p[j]!, axis = p[j + 4]!.clone().sub(hip).normalize()
      const knee = p[j + 2]!, along = knee.clone().sub(hip)
      const projection = along.dot(axis)
      const pole = stable[i]!.projectOnPlane(axis)
      if (pole.lengthSq() < 1e-8) continue
      pole.setLength(along.projectOnPlane(axis).length())
      knee.copy(hip).addScaledVector(axis, projection).add(pole)
    }
  }
}

// Limit the bend smoothly under occlusion. Recompute after moving either
// end of the forearm, or the held palm can fold back through the wrist.
function handAxis(p: Vector3[], wrist: number, direction: Vector3) {
  const axis = p[wrist]!.clone().sub(p[wrist - 2]!).normalize()
  const angle = axis.angleTo(direction)
  const extra = angle - .82
  if (extra > 0) {
    const release = (extra - .27 * Math.tanh(extra / .27)) / angle
    const turn = new Quaternion().setFromUnitVectors(direction.clone().normalize(), axis)
    direction.applyQuaternion(new Quaternion().slerp(turn, release))
  }
  return direction
}

// The head and pelvis can disappear behind a limb in profile. Keep the
// cervical chain out of the chest and preserve clearance in a deep bow.
function clearance(p: Vector3[]) {
  const upper = p[35]!.clone().sub(p[34]!).normalize()
  const neck = p[36]!.clone().sub(p[35]!).normalize()
  const rotate = (from: Vector3, to: Vector3, origin: number, indices: number[], limit: number) => {
    const angle = from.angleTo(to)
    if (angle < limit) return
    const turn = new Quaternion().setFromUnitVectors(from, to)
    const fraction = Math.min(.55, (angle - limit) / angle)
    const q = new Quaternion().slerp(turn, fraction)
    const centre = p[origin]!
    for (const k of indices) p[k]!.sub(centre).applyQuaternion(q).add(centre)
  }
  rotate(neck, upper, 35, [7, 8, 36, 37], .54)
  const corrected = p[37]!.clone().sub(p[36]!).normalize()
  const lateral = p[11]!.clone().sub(p[12]!).projectOnPlane(upper).normalize()
  const ears = p[7]!.clone().sub(p[8]!).normalize()
  const twist = ramp((Math.abs(ears.dot(upper)) - .48) / .16) * ramp((-corrected.dot(lateral.cross(upper)) - .58) / .1)
  rotate(corrected, upper, 36, [7, 8, 37], .97 - .25 * twist)
  const spine = p[34]!.clone().sub(p[33]!).normalize()
  const thigh = (j: number) => p[j]!.clone().sub(p[j + 2]!).normalize()
  const a = thigh(23), b = thigh(24)
  const leg = a.dot(spine) < b.dot(spine) ? a : b
  rotate(spine, leg, 33, [7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 34, 35, 36, 37], 2.10)
}

// Occlusion makes depth signs ambiguous. Carry the stronger entry or exit
// cue through the crossing, so two projected wrists cannot trade places
// through each other or through the face during a fast turn.
function layers(rows: Vector3[][], a: number, b: number, radius: number, fps: number) {
  const depths = rows.map(p => p[a]!.clone().sub(p[b]!))
  const sign = rows.map(() => 0)
  const reach = (i: number) => i < depths.length && Math.hypot(depths[i]!.x, depths[i]!.y) < radius
  const pad = Math.round(fps * .12)
  for (let i = 0; i < rows.length;) {
    if (!reach(i)) { i++; continue }
    const start = i
    while (reach(i)) i++
    let vote = 0
    for (let j = Math.max(0, start - pad); j < Math.min(rows.length, i + pad); j++)
      vote += Math.tanh(depths[j]!.z / .13)
    sign.fill(vote < 0 ? -1 : 1, start, i)
  }
  return sign
}

// Solve the nearest non-overlapping poses across a window. Corrected
// segment directions are projected back to bind lengths after every step.
function untangle(rows: Vector3[][], rest: Vector3[], fps: number) {
  const face = [17, 18].map(j => layers(rows, j, 37, .59, fps))
  const order = layers(rows, 17, 18, .72, fps)
  const basis = rows.map(p => {
    const lateral = p[11]!.clone().sub(p[12]!).normalize()
    const up = p[35]!.clone().sub(p[34]!).normalize()
    const front = lateral.clone().cross(up).normalize()
    const hips = p[23]!.clone().sub(p[24]!).setY(0).normalize()
    const body = [
      [p[37]!, .331], [p[36]!, .20], [p[34]!, .338], [p[33]!, .365],
      [p[35]!, .343],
      [p[35]!.clone().lerp(p[34]!, .28).addScaledVector(front, .064), .336],
      [p[34]!.clone().lerp(p[33]!, .54), .361],
      [p[35]!.clone().lerp(p[34]!, .39).addScaledVector(front, .06), .308],
    ] as const
    return { lateral, front, up, hips, body }
  })
  // Resolve thigh/leg crossings in the pelvis frame. Both feet can still
  // pass across the camera when there is sufficient separation in depth.
  const lengths = [23, 24].map(j => rest[j]!.distanceTo(rest[j + 2]!) + rest[j + 2]!.distanceTo(rest[j + 4]!))
  const poles = rows.map(p => p.map(v => v.clone()))
  // A sliding or rolling shoe can be moving at ground level. Allocate
  // corrections by observed mobility only where the shoes overlap.
  const mobility = rows.map((_, i) => {
    const m = [27, 28].map(j => {
      const lo = rows[Math.max(0, i - 2)]![j]!
      const hi = rows[Math.min(rows.length - 1, i + 2)]![j]!
      const contact = Math.min(rows[i]![j + 2]!.y, rows[i]![j + 4]!.y)
      return (.014 + lo.distanceTo(hi) + Math.max(0, contact)) ** 2
    })
    return m[0]! / (m[0]! + m[1]!)
  })
  for (let pass = 0; pass < 4; pass++) {
    const push = rows.map((p, i) => {
      const { hips } = basis[i]!
      let gap = 0
      for (const k of [25, 27, 29, 31]) {
        const dist = p[k]!.clone().sub(p[k + 1]!)
        const along = dist.dot(hips), side = dist.addScaledVector(hips, -along).length()
        const radius = k === 25 ? .506 : .275
        const weight = ramp((radius + (k === 25 ? .38 : .12) - side) / .30)
        gap = Math.max(gap, ramp((along + .52) / .20) * weight * (radius - along))
      }
      return Math.min(.11, gap * .46)
    })
    const shift = smooth(push, fps * .06)
    // A passing knee can approach the opposite shin well below the
    // opposite knee. Resolve the closest point along each calf.
    const knees = fit(rows.map(p => {
      const out = new Vector3()
      for (const s of [0, 1]) {
        const other = p[26 - s]!
        const calf = p[28 - s]!.clone().sub(other)
        const d = p[25 + s]!.clone().sub(other)
        const t = unit(d.dot(calf) / calf.lengthSq())
        const gap = d.addScaledVector(calf, -t).length()
        const overlap = .45 - .063 * t - gap
        if (overlap > 0) out.addScaledVector(d.normalize(), (s ? -1 : 1) * overlap)
      }
      return out.clampLength(0, .115)
    }), fps, 3.5)
    const shoes = fit(rows.map(p => {
      const points = [0, 1].map(s => [p[29 + s]!, p[27 + s]!, p[31 + s]!,
        p[27 + s]!.clone().lerp(p[31 + s]!, .52)])
      const delta = new Vector3(), d = new Vector3()
      for (const a of points[0]!) for (const b of points[1]!) {
        const distance = d.subVectors(a, b).length()
        if (distance < .288) delta.addScaledVector(d.setY(0).normalize(), .288 - distance)
      }
      return delta.clampLength(0, .10)
    }), fps, 3.5)
    for (const [i, p] of rows.entries()) {
      if (shift[i]! < .00001 && knees[i]!.lengthSq() + shoes[i]!.lengthSq() < 1e-9) continue
      for (const s of [0, 1]) {
        const d = basis[i]!.hips.clone().multiplyScalar(shift[i]! * (s ? -1 : 1))
        const h = p[23 + s]!, a = p[27 + s]!
        const active = ramp((Math.min(p[29 + s]!.y, p[31 + s]!.y) - .002) / .10)
        const share = s ? 1 - mobility[i]! : mobility[i]!
        const contact = ramp((shoes[i]!.length() - .02) / .060)
        const aim = a.clone().addScaledVector(d, .50 * active + share * contact).sub(h)
        aim.addScaledVector(shoes[i]!, (s ? -1 : 1) * share)
        aim.addScaledVector(knees[i]!, (s ? -1 : 1) * active)
        const height = Math.max(.002 - lengths[s]!, Math.min(lengths[s]! - .002, aim.y))
        const max = Math.sqrt(Math.max(0, (lengths[s]! - .002) ** 2 - height ** 2))
        aim.setY(0).clampLength(0, max).setY(height).add(h).sub(a)
        for (const k of [27, 29, 31]) p[k + s]!.add(aim)
        poles[i]![25 + s]!.add(d).addScaledVector(knees[i]!, s ? -.67 : .67)
        leg(p, poles[i]!, rest, 23 + s)
      }
    }
  }

  const original = rows.map(p => p.slice(11, 19).map(v => v.clone()))
  const samples = [0, .28, .56, .8, 1, 1.23, 1.58, 1.9, 2.18, 2.32]
  const radius = [.122, .13, .118, .095, .084, .09, .125, .14, .148, .145]
  for (let pass = 0; pass < 14; pass++) {
    const delta = rows.map((p, i) => {
      const { front, lateral, up, body } = basis[i]!
      const near = [0, 1].map(s => samples.map(t => t <= 1
        ? p[13 + s]!.clone().lerp(p[15 + s]!, t)
        : p[15 + s]!.clone().lerp(p[17 + s]!, t - 1)))
      const result = Array.from({ length: 4 }, () => new Vector3())
      const d = new Vector3(), v = new Vector3()
      for (const s of [0, 1]) {
        const side = s ? -1 : 1, elbow = result[s]!, wrist = result[s + 2]!
        const arm = v.subVectors(p[13 + s]!, p[11 + s]!).normalize()
        const loss = .15 - side * arm.dot(lateral) - .29 * Math.max(0, arm.dot(front)) ** 2 -
          .5 * Math.max(0, arm.dot(up) + .43)
        const gap = v.subVectors(p[13 + s]!, p[37]!)
        const out = gap.dot(lateral) * side
        const radial = gap.addScaledVector(lateral, -side * out).length()
        const above = ramp((.64 - radial) / .32) * (.518 - out)
        elbow.addScaledVector(lateral, side * Math.max(0, loss, above))
        const force = new Vector3()
        for (const [k, point] of near[s]!.entries()) {
          const r = radius[k]!
          const correction = (margin: number, share: number) => {
            const gap = d.length()
            if (gap < margin && gap > 1e-7) force.addScaledVector(d, share * (margin / gap - 1))
          }
          force.set(0, 0, 0)
          for (const [center, size] of body) {
            d.subVectors(point, center)
            correction(size + r + (pass >= 12 ? .009 : 0), .9)
          }
          for (const j of [23, 24, 12 - s]) {
            d.subVectors(point, p[j]!)
            v.subVectors(p[j + 2]!, p[j]!)
            const t = unit(d.dot(v) / v.lengthSq())
            d.addScaledVector(v, -t)
            correction((j < 23 ? .133 : .318 - .098 * t) + r, .85)
          }
          const avoid = (sign: number, margin: number) => {
            if (!sign) return
            const gap = Math.hypot(d.x, d.y)
            const depth = Math.max(0, margin - sign * d.z)
            force.z += sign * Math.min(.34, depth) * ramp((margin + .075 - gap) / .14) * .64
          }
          d.subVectors(point, p[37]!)
          if (pass < 7 && Math.abs(lateral.x) > .65) avoid(face[s]![i]!, r + .325)
          for (const [m, other] of near[1 - s]!.entries()) {
            d.subVectors(point, other)
            correction(r + radius[m]! + .026, .47)
            if (pass < 5 && Math.abs(d.z) < .28) avoid(side * order[i]!, r + radius[m]! + .022)
          }
          const t = Math.min(1, samples[k]!)
          elbow.addScaledVector(force, (.57 - .29 * t))
          wrist.addScaledVector(force, t * .58)
        }
      }
      return result
    })
    for (const j of [13, 14, 15, 16]) {
      const shifts = delta.map((row, i) => row[j - 13]!.clampLength(0, .16)
        .add(rows[i]![j]!).sub(original[i]![j - 11]!))
      const along = fit(shifts, fps, 5.85)
      for (const [i, p] of rows.entries()) {
        const aim = original[i]![j - 11]!.clone().add(along[i]!)
        const length = rest[j]!.distanceTo(rest[j - 2]!)
        p[j]!.copy(aim).sub(p[j - 2]!).setLength(length).add(p[j - 2]!)
        if (j >= 15) {
          const fx = original[i]![j - 9]!.clone().sub(original[i]![j - 11]!)
          handAxis(p, j, fx)
          for (const tip of [j + 2, j + 4, j + 6]) p[tip]!.copy(p[j]!).add(fx)
        }
      }
    }
  }
}

// Contact repair runs after the time filter. Keep the stance leg in place
// and transport only the passing shoe, then solve the knee at bind length.
export function finishContacts(rows: Vector3[][], rest: Vector3[], clip: TransferClip) {
  const pad = Math.round(.32 * clip.fps)
  const offsets = [27, 28].map(() => rows.map(() => new Vector3()))
  // Compare each toe with the opposite ankle. Evaluate both sides before
  // applying any changes so correcting one side can't retrigger the other.
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i]!
    const risk = [0, 1].some(s => {
      const toe = p[31 + s]!, oppositeAnkle = p[27 + (1 - s)]!
      return toe.y < .11 && Math.abs(oppositeAnkle.y - toe.y) < .29 &&
        Math.hypot(toe.x - oppositeAnkle.x, toe.z - oppositeAnkle.z) < .165
    })
    if (!risk) continue
    const start = Math.max(0, i - pad), stop = Math.min(rows.length - 1, i + pad)
    const travel = (k: number) => rows[start]![k]!.distanceTo(rows[stop]![k]!)
    const swing = travel(27) > travel(28) ? 0 : 1
    const stance = 1 - swing
    const sign = Math.sign(p[27 + swing]!.z - p[27 + stance]!.z) || (swing ? -1 : 1)
    // One shoe width is enough to clear the heel. Consecutive detections
    // take the largest displacement instead of adding up every frame.
    for (let k = start; k <= stop; k++) {
      const d = sign * .29 * ramp(1 - Math.abs(i - k) / pad)
      const offset = offsets[swing]![k]!
      if (Math.abs(d) > Math.abs(offset.z)) offset.z = d
    }
  }
  for (const side of [0, 1]) {
    const j = 27 + side
    const offset = offsets[side]!
    const duration = Math.round(.20 * clip.fps) * 2
    const slide = (k: number, i: number) => rows[i + duration]![k]!.clone().sub(rows[i]![k]!)
    // A planted toe or heel alone is a legitimate pivot. A whole-foot
    // hold needs sustained image evidence and both ends sliding together.
    for (let i = 0; i + duration < rows.length && clip.stillFeet; i += 2) {
      const votes = clip.stillFeet.slice(i / 2, (i + duration) / 2 + 1)
      if (votes.filter(Boolean).length < .7 * votes.length) continue
      const a = slide(j + 2, i), b = slide(j + 4, i)
      if (!rows.slice(i, i + duration + 1).every(p => Math.max(p[j + 2]!.y, p[j + 4]!.y) < .05)) continue
      // A rising heel can close the flat contact window before a full
      // slide registers. Catch that slip earlier and feather the release.
      const next = rows.slice(i + duration, i + duration + 1 + Math.round(.17 * clip.fps))
      const lift = Math.max(...next.map(p => Math.max(p[j + 2]!.y, p[j + 4]!.y)))
      const roll = ramp((lift - .025) / .025)
      if (a.x * b.x <= 0 || Math.min(Math.abs(a.x), Math.abs(b.x)) < .12 - .06 * roll ||
        Math.min(a.length(), b.length()) < .18 - .10 * roll) continue
      const release = ramp((lift - .025) / .08)
      const hold = 1 - .2 * release
      const end = Math.min(rows.length - 1, i + duration + pad + 2)
      for (let k = i; k <= end; k++) {
        const weight = hold * ramp((end - k) / pad - .25 * release) * ramp((k - i) / 4)
        offset[k]!.addScaledVector(rows[i]![j]!.clone().sub(rows[k]![j]!).setY(0), weight)
      }
      i = end - end % 2
    }
    const length = rest[j]!.distanceTo(rest[j - 2]!) + rest[j - 2]!.distanceTo(rest[j - 4]!)
    // Blend the anchor correction inside its active interval. The transfer
    // runs at 60 Hz and neither a planted nor a free foot should move early.
    for (const [i, raw] of offset.entries()) {
      if (raw.lengthSq() < 1e-12) continue
      const d = raw.clone().multiplyScalar(.5)
        .addScaledVector(offset[i - 1] ?? raw, .25).addScaledVector(offset[i + 1] ?? raw, .25)
      const p = rows[i]!, original = p.map(v => v.clone())
      const axis = p[j]!.clone().sub(p[j - 4]!)
      // Squared reach left before full extension is proportional to
      // sin²(half the knee angle). Near lockout, taper the radial edit
      // in both directions without delaying the step or moving the sole up.
      const reserve = Math.max(0, length ** 2 - axis.lengthSq())
      const zone = .06 * length ** 2
      const ease = Math.max(0, zone - reserve) ** 2 / (3 * zone)
      axis.setY(0)
      const target = d.add(axis)
      const radius = target.lengthSq()
      const change = radius - axis.lengthSq()
      const free = Math.max(0, reserve - zone)
      const extra = Math.max(0, change - free)
      const budget = reserve - free
      const loss = extra > 0
        ? extra * (1 - budget / Math.hypot(budget + ease, extra))
        : Math.min(0, change) * ease / (reserve + ease) * ramp(radius / zone)
      const correction = target.setLength(Math.sqrt(Math.max(0, radius - loss))).sub(axis)
      for (const index of [j, j + 2, j + 4]) p[index]!.add(correction)
      leg(p, original, rest, j - 4)
    }
  }
}

// The other shoe can veto a whole-frame still vote during a pass. Use
// one image endpoint bracketed by visible samples on either side.
function singleStance(rows: Vector3[][], clip: TransferClip, j: number, offsets: Vector3[], other: Vector3[], common: Vector3[]) {
  const { frames, width, height, fps } = clip
  const m = Math.round(.2 * fps), n = 2 * m
  if (!m || frames.length !== rows.length / 2 || frames.length < 3 * m + 1 || frames.some(p => p.length !== 33)) return
  const span = median(frames.map(p => (p[27]!.y + p[28]!.y - p[11]!.y - p[12]!.y) * height / 2))
  if (span <= 0) return
  const lock = new Uint8Array(rows.length)
  for (let i = n; i + 2 * n < rows.length; i += 2) {
    const range = rows.slice(i, i + n + 1)
    if (range.some(p => Math.max(p[j + 2]!.y, p[j + 4]!.y) > .046 ||
      Math.min(p[j + 2]!.y, p[j + 4]!.y) > .026)) continue
    const delta = (k: number) => rows[i + n]![k]!.clone().sub(rows[i]![k]!).setY(0)
    const heel = delta(j + 2), toe = delta(j + 4)
    if (heel.dot(toe) < .8 * heel.length() * toe.length() || Math.min(heel.length(), toe.length()) < .15) continue
    const swing = 55 - j
    const low = (p: Vector3[], k: number) => Math.min(p[k + 2]!.y, p[k + 4]!.y)
    if (low(rows[i]!, swing) > .03 || !rows.slice(i + n, i + n * 2).some(p =>
      low(p, swing) > .12 && low(p, j) < .012)) continue
    const samples = frames.slice(i / 2 - m, i / 2 + 2 * m + 1)
    const travel = (k: number) => {
      const centre = (set: TransferPoint[][]) => new Vector3(
        median(set.map(p => p[k]!.x)) * width, median(set.map(p => p[k]!.y)) * height, 0)
      return centre(samples.slice(0, m)).distanceTo(centre(samples.slice(-m))) / span
    }
    if (travel(55 - j) < .22) continue
    const point = travel(j + 2) < travel(j + 4) ? j + 2 : j + 4
    if (travel(point) > .045) continue
    const x = median(samples.map(p => p[point]!.x)), y = median(samples.map(p => p[point]!.y))
    if (x <= 0 || x >= 1 || y <= 0 || y >= 1) continue
    const close = samples.filter(p => Math.hypot((p[point]!.x - x) * width, (p[point]!.y - y) * height) < .045 * span)
    if (close.length < samples.length * .70) continue
    lock.fill(point, i, i + n + 1)
  }
  if (!lock.some(Boolean)) return
  const carry = rows.map(() => new Vector3())
  for (let i = 0; i < rows.length;) {
    if (!lock[i]) { i++; continue }
    const a = i++, point = lock[a]!
    while (lock[i]) i++
    const b = i - 1
    // Hold from the last stable sample through the pass. Ease out on
    // lift, with a time limit in case the support is lost to occlusion.
    const start = a - n
    if (rows[start]![point]!.y > .04) continue
    let end = b
    // During a deliberate grounded glide both endpoints travel together
    // in the source image. Freeze the correction before the step begins.
    const gliding = (t: number, length: number) => {
      const from = frames[t]!, to = frames[Math.min(t + length, frames.length - 1)]!
      const delta = (k: number) => new Vector3(
        (to[k]!.x - from[k]!.x) * width, (to[k]!.y - from[k]!.y) * height, 0)
      const heel = delta(j + 2), toe = delta(j + 4)
      return Math.min(heel.length(), toe.length()) > .07 * span && heel.dot(toe) > .8 * heel.length() * toe.length()
    }
    while (end < b + n * 5 && rows[end + 1] && rows[end + 1]![point]!.y < .05) {
      const t = end >> 1
      if (t + 1 < frames.length && gliding(t, m) && gliding(t + 1, m)) break
      // A slow slide needs a longer baseline. Limit that look-ahead
      // to a continuous plant so it cannot anticipate a lifted step.
      if (t + n < frames.length && gliding(t, n) && gliding(t + 1, n) &&
        rows.slice(end, end + 2 * n + 1).every(p => Math.max(p[j + 2]!.y, p[j + 4]!.y) < .046)) break
      end++
    }
    const at = (k: number) => rows[k]![point]!.clone().add(offsets[k]!)
    const anchor = at(start)
    const tail = at(end)
    for (let k = start + 1; k < Math.min(rows.length, end + n * 2); k++) {
      const d = anchor.clone().sub(k > end ? tail : at(k)).setY(0).clampLength(0, .76)
      d.multiplyScalar(ramp((k - start) / (n * .6)) * ramp((end + 2 * n - k) / (2 * n)))
      offsets[k]!.add(d)
      const distance = rows[k]![27]!.distanceTo(rows[k]![28]!)
      // In a wide stride the ankles can part before the thighs clear each other.
      const knees = rows[k]![25]!.distanceTo(rows[k]![26]!)
      carry[k]!.z = d.z * Math.max(ramp((1.1 - distance) / .6), .28 * ramp((.90 - knees) / .35))
    }
  }
  // During a crossing let the passing ankle share depth correction.
  // Split it between root translation and IK to protect knee flexion.
  for (const [k, d] of fit(carry, 2 * fps, 3.2).entries()) {
    other[k]!.addScaledVector(d, .48)
    common[k]!.addScaledVector(d, .34)
    offsets[k]!.addScaledVector(d, -.34)
  }
}

// Residual shoe drift after contact repair. Pool overlapping 0.2 s
// windows only when the image patch is still and both ends drift
// together. A short run of smaller errors can share the same stance.
export function settleSupport(rows: Vector3[][], rest: Vector3[], clip: TransferClip, planted?: Uint8Array[]) {
  const still = clip.stillFeet
  if (!still?.length) return
  const n = 2 * Math.round(.20 * clip.fps)
  const shifts = [27, 28].map(j => {
    const down = rows.map(p => Math.min(p[j + 2]!.y, p[j + 4]!.y) < .01 && Math.abs(p[j + 2]!.y - p[j + 4]!.y) < .046)
    const lock = new Uint8Array(rows.length) // 1 = quiet, 2 = visible slip
    const travel = (k: number, i: number, t: number) => rows[t]![k]!.clone().sub(rows[i]![k]!).setY(0)
    for (let i = 0; i + n < rows.length; i++) {
      if (!down.slice(i, i + n + 1).every(Boolean)) continue
      const votes = still.slice(i >> 1, ((i + n) >> 1) + 1)
      if (votes.filter(Boolean).length < .7 * votes.length) continue
      const a = travel(j + 2, i, i + n), b = travel(j + 4, i, i + n)
      const slip = Math.min(a.length(), b.length())
      if (a.dot(b) <= 0 || slip > (planted?.[j - 27]?.[i] ? .18 : .13)) continue
      lock.fill(1, i, i + n + 1)
      if (slip > .022) lock[i] = 2
    }
    const offsets = rows.map(() => new Vector3())
    for (let i = 0; i < rows.length;) {
      if (!lock[i]) { i++; continue }
      const start = i++
      while (lock[i]) i++
      if (!lock.slice(start, i).includes(2)) continue
      // Follow the lower, slower end of the sole through a heel-toe roll.
      // Centre the accumulated drift to share the adjustment across the hold.
      for (let k = start + 1; k < i; k++) {
        const a = Math.max(start, k - n), b = Math.min(i - 1, k + n)
        const heel = travel(j + 2, a, b), toe = travel(j + 4, a, b)
        const rise = rows[k]![j + 2]!.y - rows[k]![j + 4]!.y
        const tip = heel.length() + 3 * rise < toe.length() ? j + 2 : j + 4
        offsets[k]!.copy(offsets[k - 1]!).sub(travel(tip, k - 1, k))
      }
      const mean = new Vector3()
      for (let k = start; k < i; k++) mean.add(offsets[k]!)
      mean.divideScalar(i - start)
      for (let k = start; k < i; k++) offsets[k]!.sub(mean).clampLength(0, planted?.[j - 27]?.[k] ? .16 : .10)
      for (let k = 1; k < n; k++) {
        const w = ramp(1 - k / n)
        if (!lock[start - k]) offsets[start - k]?.addScaledVector(offsets[start]!, w)
        if (!lock[i - 1 + k]) offsets[i - 1 + k]?.addScaledVector(offsets[i - 1]!, w)
      }
    }
    return offsets
  })
  const common = rows.map(() => new Vector3())
  for (const s of [0, 1]) singleStance(rows, clip, 27 + s, shifts[s]!, shifts[1 - s]!, common)
  for (const [i, d] of common.entries()) if (d.lengthSq() > 0) for (const v of rows[i]!) v.add(d)
  for (const s of [0, 1]) shifts[s] = fit(shifts[s]!, 2 * clip.fps, 5)
  // Close to full extension, let the pelvis follow the support shift.
  // Both feet keep their height; the upper body moves as one rigid unit.
  const length = rest[27]!.distanceTo(rest[25]!) + rest[25]!.distanceTo(rest[23]!)
  const roots = fit(rows.map((p, i) => {
    const root = new Vector3()
    let total = 0
    for (const [s, track] of shifts.entries()) {
      const reach = p[23 + s]!.distanceTo(p[27 + s]!)
      const w = ramp((reach / length - .94) / .05)
      root.addScaledVector(track[i]!, w)
      total += w
    }
    return root.divideScalar(Math.max(1, total))
  }), 2 * clip.fps, 4)
  for (const [i, p] of rows.entries()) {
    const root = roots[i]!, moves = shifts.map(v => v[i]!)
    if (Math.max(root.lengthSq(), ...moves.map(v => v.lengthSq())) < 1e-12) continue
    const original = p.map(v => v.clone())
    for (let k = 0; k < p.length; k++) if (k < 25 || k > 32) p[k]!.add(root)
    for (const [s, shift] of moves.entries()) {
      const j = 27 + s
      shift.sub(root)
      const axis = original[j]!.clone().sub(original[j - 4]!)
      const reserve = Math.max(0, length ** 2 - axis.lengthSq())
      const correction = axis.clone().add(shift).setY(0)
      const diff = correction.lengthSq() - axis.setY(0).lengthSq()
      // Fade the radial part smoothly inside the remaining leg reach.
      const bound = .7 * reserve
      const blend = bound / Math.hypot(bound + .015, diff)
      correction.setLength(Math.sqrt(axis.lengthSq() + diff * blend))
      correction.sub(axis).add(root)
      for (const k of [j, j + 2, j + 4]) p[k]!.add(correction)
      leg(p, original, rest, j - 4)
    }
  }
}

// A final time filter can close a narrow clearance again. Ease the arm
// away from the sleeve, ribs or waist without translating the shoulder.
function protectArms(rows: Vector3[][], fps: number) {
  for (const s of [0, 1]) {
    const shoulder = 11 + s, elbow = 13 + s, wrist = 15 + s
    const axes = rows.map(p => {
      const up = p[35]!.clone().sub(p[34]!).normalize()
      const side = p[shoulder]!.clone().sub(p[12 - s]!).projectOnPlane(up).normalize()
      const front = side.clone().cross(up).multiplyScalar(s ? -1 : 1)
      const arm = p[elbow]!.clone().sub(p[shoulder]!).normalize()
      const fold = arm.angleTo(p[wrist]!.clone().sub(p[elbow]!))
      const palm = p[wrist + 2]!.clone().sub(p[34]!.clone().lerp(p[33]!, .5))
      const high = p[shoulder]!.clone().sub(p[35]!).dot(up)
      const raised = ramp((arm.dot(up) - .97) / .02) * ramp((high - .009) / .002)
      const lift = ramp((arm.dot(up) - .993) / .005) * ramp((.06 - arm.dot(side)) / .06)
      const close = Math.max(0, fold - 2.42) * ramp((-arm.dot(front) - .18) / .12) * ramp(-arm.dot(up) / .18) *
        ramp(p[wrist]!.clone().sub(p[shoulder]!).dot(front) / .14)
      const near = Math.max(0, .44 - palm.length()) * ramp(palm.dot(side) / .25)
      return { side, front, lift, close, near, raised }
    })
    const lift = smooth(axes.map(a => a.lift), fps * .04)
    const raised = smooth(axes.map(a => a.raised), fps * .09)
    const close = smooth(axes.map(a => a.close), fps * .04)
    const near = smooth(axes.map(a => a.near), fps * .065)
    for (const [i, p] of rows.entries()) {
      if (!lift[i] && !raised[i] && !close[i] && !near[i]) continue
      const { side, front } = axes[i]!
      const move = (j: number, dir: Vector3, amount: number) => {
        const origin = p[j - 2]!, bone = p[j]!.clone().sub(origin)
        const length = bone.length()
        const shift = bone.addScaledVector(dir, amount).setLength(length).add(origin).sub(p[j]!)
        for (let k = j; k <= wrist + 2; k += 2) p[k]!.add(shift)
      }
      const pass = Math.tanh(150 * near[i]!)
      if (lift[i] || raised[i]) move(elbow, side, .044 * lift[i]! + .16 * raised[i]!)
      if (raised[i]) move(wrist, side, -.16 * raised[i]!)
      if (close[i]) move(wrist, front, .48 * close[i]!)
      if (pass) {
        move(wrist, side, .10 * pass)
        move(wrist + 2, side, .10 * pass)
      }
    }
  }
}

// Ankle and knee clearances alone miss intersecting calves. Only correct a
// sustained cross with both feet low AND an actual mid-shin depth reversal.
function protectCrossing(rows: Vector3[][], rest: Vector3[], fps: number) {
  const gap = rows.map(p => p[25]!.clone().lerp(p[27]!, .5).sub(p[26]!.clone().lerp(p[28]!, .5)))
  const facing = rows.map(p => Math.sign(p[23]!.x - p[24]!.x))
  const crossed = (i: number) => facing[i]! * (rows[i]![28]!.x - rows[i]![27]!.x) > 0
  const axis = new Vector3(0, 1, 0)
  for (let i = 0; i < rows.length;) {
    if (!crossed(i)) { i++; continue }
    const start = i++
    while (i < rows.length && facing[i] === facing[start] && crossed(i)) i++
    if (i - start < .4 * fps) continue
    const segment = gap.slice(start, i)
    const entry = median(segment.slice(0, Math.ceil(.20 * fps)).map(v => v.z))
    const sign = Math.sign(entry)
    if (Math.abs(entry) < .18 || !segment.some(v => v.z * sign < -.12) ||
        !segment.some(v => v.length() < .12)) continue
    const end = Math.min(rows.length, i + Math.ceil(.5 * fps))
    const weights = smooth(rows.slice(start, end).map((p, index) => {
      const hips = sign * (p[23]!.z - p[24]!.z)
      const low = Math.max(Math.min(p[29]!.y, p[31]!.y), Math.min(p[30]!.y, p[32]!.y))
      return ramp((.35 - hips) / .4) * ramp((.34 - low) / .14) *
        ramp(index / (.2 * fps)) * ramp((i - start + fps * .22 - index) / (fps * .21))
    }), .07 * fps)
    for (const [index, w] of weights.entries()) {
      if (!w) continue
      const p = rows[start + index]!, original = p.map(v => v.clone())
      const h = p[33]!, across = p[23]!.clone().sub(p[24]!)
      const yaw = w * (Math.atan2(across.z, Math.abs(across.x)) - sign * .34) * facing[start]!
      // Keep shoulders and pelvis together. Never stretch a leg to clear
      // the other foot or change the foot's observed height.
      for (const [j, v] of p.entries()) if (j < 25 || j > 33) v.sub(h).applyAxisAngle(axis, yaw).add(h)
      for (const j of [23, 24]) {
        const hip = p[j]!, a = p[j + 4]!
        const length = rest[j]!.distanceTo(rest[j + 2]!) + rest[j + 2]!.distanceTo(rest[j + 4]!)
        const dir = sign * (j === 23 ? 1 : -1)
        const span = Math.sqrt(Math.max(0, length ** 2 - (hip.y - a.y) ** 2))
        const x = Math.max(-span, Math.min(span, a.x - hip.x))
        const reach = Math.sqrt(Math.max(0, span ** 2 - x ** 2))
        const z = a.z + w * (h.z + dir * .50 - a.z)
        const shift = new Vector3(x + hip.x - a.x, 0, Math.max(-reach, Math.min(reach, z - hip.z)) + hip.z - a.z)
        for (const b of [j + 4, j + 6, j + 8]) p[b]!.add(shift)
        leg(p, original, rest, j)
      }
    }
  }
}

// A wrist disappearing behind the ribs can reappear on the wrong side.
// Spread only deep contacts across neighbouring poses, in the rotating chest
// frame. Separate crossed arms vertically instead of opening both elbows.
export function sweepArms(rows: Vector3[][], fps: number) {
  const axes = rows.map(p => {
    const up = p[35]!.clone().sub(p[34]!).normalize()
    const side = p[11]!.clone().sub(p[12]!).projectOnPlane(up).normalize()
    return { up, side, front: side.clone().cross(up) }
  })
  const envelope = (seconds: number, risk: number[]) => {
    const span = Math.ceil(fps * seconds)
    const weights = new Float64Array(rows.length)
    for (const [i, value] of risk.entries()) {
      if (value <= 0) continue
      for (let k = Math.max(0, i - span); k <= Math.min(rows.length - 1, i + span); k++) {
        const falloff = .5 + .5 * Math.cos(Math.PI * (i - k) / span)
        weights[k] = Math.max(weights[k]!, unit(value) * falloff)
      }
    }
    return weights
  }
  const crosses = [0, 1].map(s => envelope(.44, rows.map(p =>
    (.19 - p[13 + s]!.distanceTo(p[16 - s]!)) / .08)))
  for (const s of [0, 1]) {
    const chest = envelope(.2, rows.map((p, i) => {
      const up = axes[i]!.up
      const d = p[15 + s]!.clone().sub(p[35]!)
      const height = d.dot(up)
      return height < .04 && height > -1.2 ? (.32 - d.projectOnPlane(up).length()) / .12 : 0
    }))
    const under = crosses[s]!, above = crosses[1 - s]!

    // One visible raised wrist can be assigned to both hands during a turn.
    // Only bridge the arm which just crossed the rib cage in depth.
    if (!chest.some(Boolean) && !under.some(Boolean) && !above.some(Boolean)) continue
    const pass: number[] = rows.map(() => 0)
    const bridge: number[] = rows.map(() => 0)
    for (let i = 1; i < rows.length; i++) {
      if (chest[i]! < .75 || chest[i]! < chest[i - 1]! || chest[i]! <= (chest[i + 1] ?? 0)) continue
      const joint = 15 + s
      let first = -1, last = -1
      for (let k = i; k <= Math.min(rows.length - 1, i + Math.round(fps * .36)); k++) {
        const p = rows[k]!, w = p[joint]!, other = p[31 - joint]!
        if (w.y > p[35]!.y + .25 && other.y > p[35]!.y + .25 && Math.hypot(w.x - other.x, w.y - other.y) < .24 && other.z - w.z > 1) {
          if (first < 0) first = k
          last = k
        } else if (first >= 0) break
      }
      if (first < 0 || last - first < fps * .06) continue
      const a = i - Math.round(fps * .13), b = last + Math.round(fps * .27)
      if (a < 0 || b >= rows.length) continue
      if ([a, b].some(k => rows[k]![joint]!.y >= rows[k]![35]!.y)) continue
      const local = (k: number, j: number) => {
        const d = rows[k]![j]!.clone().sub(rows[k]![j - 2]!)
        const { side, up, front } = axes[k]!
        return new Vector3(d.dot(side), d.dot(up), d.dot(front))
      }
      pass[i + Math.round(fps / 60)] = 1
      for (let k = a; k < b; k++) {
        chest[k] = 0
        bridge[k] = 1
        const { side, up, front } = axes[k]!
        const t = MathUtils.smoothstep(k, a, b)
        const p = rows[k]!
        for (const j of [joint - 2, joint, joint + 2]) {
          const dir = local(a, j).normalize()
          const turn = new Quaternion().setFromUnitVectors(dir, local(b, j).normalize())
          dir.applyQuaternion(new Quaternion().slerp(turn, t))
          const mid = j === joint - 2 ? new Vector3(s ? -.35 : .35, -1, -.3) : new Vector3(s ? .37 : -.37, -.35, .82)
          dir.lerp(mid, Math.sin(t * Math.PI) * .9)
          const aim = side.clone().multiplyScalar(dir.x).addScaledVector(up, dir.y).addScaledVector(front, dir.z)
          const bone = p[j]!.clone().sub(p[j - 2]!)
          const d = bone.clone().lerp(aim.setLength(bone.length()), MathUtils.smoothstep(b - k, 0, fps * .15)).setLength(bone.length()).sub(bone)
          for (let m = j; m <= joint + 2; m += 2) p[m]!.add(d)
        }
      }
    }
    const tuck = envelope(.2, pass)
    const hidden = envelope(.12, bridge)

    // Local elbow, wrist and palm offsets. Clear the ribs, separate the two
    // arms, then guide the obscured hand back past the waist. Preserve length.
    const over = [[-.38, .43, .55], [-.19, -.2, .72]] as const
    const below = [[.01, -.65, .5], [-.86, -.31, -.4]] as const
    const returning = [[.28, -1.08, .28], [.43, .62, -.54]] as const
    const outward = [[.85, .65, .26], [.44, -1, -.2], [-.15, -.26, .24]] as const
    for (const [part, offset] of outward.entries()) {
      const joint = 13 + s + part * 2
      const change = rows.map((p, i) => {
        if (!chest[i] && !under[i] && !above[i] && !tuck[i]) return new Vector3()
        const { side, up, front } = axes[i]!
        const dir = p[joint]!.clone().sub(p[joint - 2]!)
        const aim = new Vector3()
        const add = (v: readonly number[], weight: number) => {
          aim.addScaledVector(side, (s ? -1 : 1) * v[0]! * weight)
            .addScaledVector(up, v[1]! * weight).addScaledVector(front, v[2]! * weight)
        }
        add(offset, chest[i]!)
        if (part < 2) {
          add(over[part]!, above[i]!)
          add(below[part]!, under[i]!)
          add(returning[part]!, tuck[i]!)
        }
        return aim.add(dir).setLength(dir.length()).sub(dir)
      })
      const [dx, dy, dz] = [0, 1, 2].map(k => smooth(change.map(v => v.getComponent(k)), fps * .04))
      const filtered = hidden.some(Boolean) ? [dx!, dy!, dz!].map((d, c) =>
        smooth(rows.map((p, i) => p[joint]!.getComponent(c) - p[joint - 2]!.getComponent(c) + d[i]!), fps * .035)) : []
      for (const [i, p] of rows.entries()) {
        const d = new Vector3(dx![i], dy![i], dz![i])
        if (!d.lengthSq() && !hidden[i]) continue
        const bone = p[joint]!.clone().sub(p[joint - 2]!)
        d.add(bone)
        if (hidden[i]) d.lerp(new Vector3(filtered[0]![i], filtered[1]![i], filtered[2]![i]), hidden[i]!)
        const shift = d.setLength(bone.length()).sub(bone)
        for (let k = joint; k <= 17 + s; k += 2) p[k]!.add(shift)
      }
    }
  }
}

// A high arabesque can lose the instep when ankle depth is ambiguous.
// Follow a sustained shin-to-toe line in the image, never a planted foot.
export function pointRaisedFeet(rows: Vector3[][], rest: Vector3[], clip: TransferClip) {
  const { frames, width, height, fps } = clip
  if (rows.length !== frames.length * 2 || frames.some(p => p.length !== 33)) return
  for (const j of [27, 28]) {
    const evidence = frames.map((p, i) => {
      const axis = (k: number) => new Vector3((p[k]!.x - p[j]!.x) * width, (p[j]!.y - p[k]!.y) * height, 0).normalize()
      const toe = axis(j + 4), leg = axis(j - 2).negate()
      const pose = rows[2 * i]!
      const lower = pose[j]!.clone().sub(pose[j - 2]!).normalize()
      const forward = pose[j + 4]!.clone().sub(pose[j]!).normalize()
      return pose[j + 4]!.y > .6 && toe.y < 0 && toe.x * lower.x > .12 &&
        leg.dot(toe) > .8 && lower.dot(forward) < .5 ? 1 : 0
    })
    const curve = smooth(evidence, fps * .12)
    for (const [i, p] of rows.entries()) {
      const k = i >> 1
      const w = i % 2 ? (curve[k]! + (curve[k + 1] ?? 0)) / 2 : curve[k]!
      const blend = ramp((p[j + 4]!.y - .14) / .68) * Math.max(0, (w - .18) / .82)
      if (!blend) continue
      const shin = p[j]!.clone().sub(p[j - 2]!).normalize()
      const foot = p[j + 4]!.clone().sub(p[j]!).normalize()
      // Interpolate the shoe heading separately to avoid a half-turn
      // as the toes pass through vertical.
      const yaw = Math.atan2(foot.x, foot.z)
      const delta = Math.atan2(shin.x, foot.z * .3) - yaw
      const heading = yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * blend
      const pitch = MathUtils.lerp(Math.asin(MathUtils.clamp(foot.y, -1, 1)), Math.atan2(shin.y - .08, Math.abs(shin.x)), blend)
      placeFoot(p, rest, j, new Vector3().setFromSphericalCoords(1, Math.PI / 2 - pitch, heading))
    }
  }
}

export function solveDynamics(clip: TransferClip, rest: Vector3[], geometry: BufferGeometry) {
  clip = legObservations(clip)
  const { take } = prepareTransfer(clip, { rest, neutral: true })
  const soles = [27, 28].map(a => sole(geometry, rest, a))
  const lift = (p: Vector3[]) => Math.max(0, Math.min(p[29]!.y, p[30]!.y, p[31]!.y, p[32]!.y))
    - Math.min(soles[0]!(p), soles[1]!(p))
  refineWeight(clip, rest, take, lift, tilt)
  stabilizeShoulders(take, rest)
  alignClasp(clip, rest, take, tilt)
  const rows = settleJoints(halfFrames(take, rest), rest, 2 * clip.fps)
  const planted = loadSupport(clip, rows, rest, soles)
  stabilizeKnees(rows, 2 * clip.fps)
  rows.forEach(clearance)
  untangle(rows, rest, 2 * clip.fps)
  const filtered = settleJoints(rows, rest, 2 * clip.fps, true)
  protectArms(filtered, 2 * clip.fps)
  sweepArms(filtered, 2 * clip.fps)
  for (const p of filtered) {
    for (const j of [27, 28]) placeFoot(p, rest, j, p[j + 4]!.clone().sub(p[j]!))
    for (const j of [15, 16]) {
      const hand = handAxis(p, j, p[j + 2]!.clone().sub(p[j]!))
      for (const tip of [j + 2, j + 4, j + 6]) p[tip]!.copy(p[j]!).add(hand)
    }
    const bottom = (q: Vector3[]) => Math.min(soles[0]!(q), soles[1]!(q))
    const height = bottom(p)
    // Clamp penetration exactly and release the support continuously as
    // the shoe lifts, without a hard transition at the contact threshold.
    const offset = -height / (1 + (Math.max(0, height) / .014) ** 2)
    for (const v of p) v.y += offset
  }
  finishContacts(filtered, rest, clip)
  settleSupport(filtered, rest, clip, planted)
  protectCrossing(filtered, rest, 2 * clip.fps)
  pointRaisedFeet(filtered, rest, clip)
  return filtered
}
