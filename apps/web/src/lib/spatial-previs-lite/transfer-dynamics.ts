import { BufferGeometry, Quaternion, Vector3 } from 'three'
import type { TransferClip } from './transfer-capture'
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

function settleJoints(rows: Vector3[][], rest: Vector3[], fps: number, final = false) {
  const points = rows.map(p => p.map(v => v.clone()))
  for (const k of [33, ...chains.map(([, b]) => b), 7, 8]) {
    const x = rows.map(p => p[k]!)
    if (final) {
      fit(x, fps, k >= 11 && k <= 18 ? 5.1 : 4.5).forEach((v, i) => { points[i]![k] = v })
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
  const depth = rows.map(() => 0)
  if (!clip.stillFeet?.length) return depth
  const fps = clip.fps
  const stable = smooth(clip.stillFeet.map(Number), .052 * fps).map((v, i) =>
    v > .44 && Math.max(lift[0]![2 * i]!, lift[1]![2 * i]!) < .14)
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
    if (!stable.slice(start - guard, start).every(Boolean) || !stable.slice(i, i + guard).every(Boolean)) continue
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
    const span = (x: number[]) => Math.max(...x) - Math.min(...x)
    if ([0, 1].some(s => span(region.map(p => p[27 + s]!.x)) > .72 ||
      lift[s]!.slice(lo, hi).filter(y => y < .008).length < .65 * region.length)) continue
    for (const s of [0, 1]) {
      const a = s + 27
      const anchor = new Vector3(median(region.map(p => p[a]!.x)), 0, median(region.map(p => p[a]!.z)))
      const heading = region.map(p => p[a + 4]!.clone().sub(p[a]!))
      const flat = rest[a + 4]!.clone().sub(rest[a]!)
      const target = new Vector3(median(heading.map(v => v.x)), 0, median(heading.map(v => v.z)))
        .setLength(Math.hypot(flat.x, flat.z)).setY(flat.y)
      for (let t = lo; t < hi; t++) {
        const weight = ramp(Math.min(t - lo, hi - t) / Math.min(.32 * 2 * fps, .27 * region.length))
        const p = rows[t]!, ankle = p[a]!
        depth[t]! += weight * ((anchor.z - ankle.z) * .5 + .243 * flex[t]!)
        ankle.x += (anchor.x - ankle.x) * weight
        ankle.z += (anchor.z - ankle.z) * weight
        lift[s]![t]! *= 1 - weight
        placeFoot(p, rest, a, heading[t - lo]!.lerp(target, weight))
      }
    }
  }
  return smooth(depth, .14 * fps)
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

function loadSupport(clip: TransferClip, rows: Vector3[][], rest: Vector3[], soles: ((p: Vector3[]) => number)[]) {
  const fps = 2 * clip.fps
  const lift = [0, 1].map(j => rows.map(p => Math.max(0, Math.min(p[29 + j]!.y, p[31 + j]!.y))))
  const original = rows.map(p => p.map(v => v.clone()))
  const depth = stance(clip, rows, rest, lift)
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
      const adjust = desired.clone().add(support[j]![i]!).clampLength(0,reachXZ).sub(desired)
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
    const stable = fit(target, fps, 3.7)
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
  rotate(corrected, upper, 36, [7, 8, 37], .97)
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
      if (a.x * b.x <= 0 || Math.min(Math.abs(a.x), Math.abs(b.x)) < .12 ||
        Math.min(a.length(), b.length()) < .18) continue
      if (!rows.slice(i, i + duration + 1).every(p => Math.max(p[j + 2]!.y, p[j + 4]!.y) < .05)) continue
      const end = Math.min(rows.length - 1, i + duration + pad + 2)
      for (let k = i; k <= end; k++) {
        const weight = ramp((end - k) / pad) * ramp((k - i) / 4)
        offset[k]!.addScaledVector(rows[i]![j]!.clone().sub(rows[k]![j]!).setY(0), weight)
      }
      i = end - end % 2
    }
    const length = rest[j]!.distanceTo(rest[j - 2]!) + rest[j - 2]!.distanceTo(rest[j - 4]!)
    for (const [i, d] of offset.entries()) {
      if (d.lengthSq() < 1e-12) continue
      const p = rows[i]!, original = p.map(v => v.clone())
      const axis = p[j]!.clone().sub(p[j - 4]!)
      const limit = Math.max(length - .002, axis.length())
      const horizontal = Math.sqrt(Math.max(0, limit * limit - axis.y ** 2))
      axis.setY(0)
      const correction = d.add(axis).clampLength(0, horizontal).sub(axis)
      for (const index of [j, j + 2, j + 4]) p[index]!.add(correction)
      leg(p, original, rest, j - 4)
    }
  }
}

export function solveDynamics(clip: TransferClip, rest: Vector3[], geometry: BufferGeometry) {
  const { take } = prepareTransfer(clip, { rest, neutral: true })
  const soles = [27, 28].map(a => sole(geometry, rest, a))
  const lift = (p: Vector3[]) => Math.max(0, Math.min(p[29]!.y, p[30]!.y, p[31]!.y, p[32]!.y))
    - Math.min(soles[0]!(p), soles[1]!(p))
  refineWeight(clip, rest, take, lift, tilt)
  stabilizeShoulders(take, rest)
  alignClasp(clip, rest, take, tilt)
  const rows = settleJoints(halfFrames(take, rest), rest, 2 * clip.fps)
  loadSupport(clip, rows, rest, soles)
  stabilizeKnees(rows, 2 * clip.fps)
  rows.forEach(clearance)
  untangle(rows, rest, 2 * clip.fps)
  const filtered = settleJoints(rows, rest, 2 * clip.fps, true)
  for (const p of filtered) {
    for (const j of [27, 28]) placeFoot(p, rest, j, p[j + 4]!.clone().sub(p[j]!))
    for (const j of [15, 16]) {
      const hand = handAxis(p, j, p[j + 2]!.clone().sub(p[j]!))
      for (const tip of [j + 2, j + 4, j + 6]) p[tip]!.copy(p[j]!).add(hand)
    }
    const bottom = (q: Vector3[]) => Math.min(soles[0]!(q), soles[1]!(q))
    const height = bottom(p)
    const offset = height * (ramp(height / .025) - 1)
    for (const v of p) v.y += offset
  }
  finishContacts(filtered, rest, clip)
  return filtered
}
