import { Quaternion, Vector3 } from 'three'
import type { TransferClip } from './transfer-capture'

const unit = (x: number) => Math.min(1, Math.max(0, x))
const median = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)]!

// Symmetric windows preserve the timing of the original accents.
export function smooth(values: number[], sigma: number) {
  const radius = Math.ceil(3 * sigma)
  const weights = Array.from({ length: radius + 1 }, (_, k) => Math.exp(-.5 * (k / sigma) ** 2))
  return values.map((_, i) => {
    let sum = 0, total = 0
    for (let k = Math.max(0, i - radius); k <= Math.min(i + radius, values.length - 1); k++) {
      const weight = weights[Math.abs(i - k)]!
      sum += weight * values[k]!
      total += weight
    }
    return sum / total
  })
}

// Filter heading on the unwrapped circle. A turn past the back view should
// never pull the pelvis through zero width or flip a knee to the opposite side.
function headings(angles: number[], sigma: number) {
  for (let i = 1; i < angles.length; i++) {
    const prev = angles[i - 1]!, diff = angles[i]! - prev
    angles[i] = prev + Math.atan2(Math.sin(diff), Math.cos(diff))
  }
  return smooth(angles, sigma)
}

// A local rise in both soles needs a simultaneous rise in the trunk. This
// rejects toe flicks and perspective drift without gluing jumps to the ground.
function flight(soles: number[][], floor: number[], torso: number[], fps: number, leg: number) {
  const radius = Math.round(fps * .36)
  const valley = floor.map((_, i) => Math.min(...floor.slice(Math.max(0, i - radius), i + radius + 1)))
  const height = floor.map((y, i) => {
    const lo = Math.max(0, i - radius), hi = Math.min(floor.length, i + radius + 1)
    return y - Math.max(...valley.slice(lo, hi))
  })
  const peak = height.map((v, i) => {
    const lo = Math.max(0, i - radius), hi = Math.min(floor.length, i + radius + 1)
    const trunk = torso[i]! - Math.max(Math.min(...torso.slice(lo, i + 1)), Math.min(...torso.slice(i, hi)))
    // In a passing step the lower sole can move up while the higher sole
    // remains planted. Check both feet for elevation above their own minima.
    const lift = Math.min(...soles.map(y => y[i]! - Math.min(...y.slice(lo, hi))))
    return unit((lift / leg - .035) / .025) * unit((v / leg - .05) / .025) * unit((trunk / leg - .025) / .04)
  })
  const spread = Math.round(.18 * fps)
  return height.map((v, i) => v * Math.max(...peak.slice(Math.max(0, i - spread), i + spread + 1)))
}

function bend(hip: Vector3, knee: Vector3, ankle: Vector3, pole: Vector3, a: number, b: number) {
  const axis = ankle.clone().sub(hip)
  const span = axis.length()
  axis.normalize()
  const along = (span * span + a * a - b * b) / (2 * span)
  pole.addScaledVector(axis, -axis.dot(pole))
  if (pole.lengthSq() < 1e-9) pole.set(Math.abs(axis.z) > .8 ? 1 : 0, 0, 1).cross(axis)
  knee.copy(hip).addScaledVector(axis, along).addScaledVector(pole.normalize(), Math.sqrt(Math.max(0, a * a - along * along)))
}

/** Recover support and weight changes before skinning the upright 3D dancer. */
export function refineWeight(clip: TransferClip, rest: Vector3[], take: Vector3[][],
  soleLift: (p: Vector3[]) => number = () => 0, viewTilt = .16): void {
  const { fps, frames, width, height } = clip
  const bone = (i: number, k: number) => rest[i]!.distanceTo(rest[k]!)
  const leg = bone(23, 25) + bone(25, 27)
  const seconds = (t: number) => Math.max(.5, t * fps)
  const scale = median(frames.map(p => Math.hypot(
    (p[11]!.x + p[12]!.x - p[27]!.x - p[28]!.x) * width,
    (p[11]!.y + p[12]!.y - p[27]!.y - p[28]!.y) * height,
  ) / (2 * (bone(33, 35) + leg)))) || 1
  const y = (joint: number) => smooth(frames.map(p => -p[joint]!.y * height / scale), seconds(.045))
  const core = smooth(frames.map(p => -(p[11]!.y + p[12]!.y + p[23]!.y + p[24]!.y) * .25 * height / scale), seconds(.04))
  const heels = [y(29), y(30)]
  const soles = heels.map((track, j) => {
    const toe = y(31 + j)
    return track.map((heel, i) => Math.min(heel, toe[i]!))
  })
  const floor = soles[0]!.map((v, i) => Math.min(v, soles[1]![i]!))
  const air = flight(soles, floor, core, fps, leg)
  const top = take.map(() => Infinity)
  const preferred = take.map(() => Infinity)
  const left = y(27), right = y(28)
  const tracks = [27, 28].map(id => smooth(frames.map(p => p[id]!.x * width / scale), seconds(.05)))
  const radius = Math.round(.09 * fps)
  // Perspective can separate two grounded shoes. Require both ankles to stay
  // quiet for a full interval and leave clearly elevated holds alone.
  const half = Math.round(.6 * fps)
  const count = 2 * half + 1
  const steadiness = tracks.map((x, j) => x.map((_, i) => {
    if (left.length < count) return 0
    const start = Math.max(0, Math.min(i - half, left.length - count))
    const span = (v: number[]) => {
      const block = v.slice(start, start + count)
      return Math.max(...block) - Math.min(...block)
    }
    const travel = Math.hypot(span(x), span(j ? right : left))
    return unit((.08 - travel / leg) / .035)
  }))
  const quiet = left.map((_, i) => Math.min(steadiness[0]![i]!, steadiness[1]![i]!))
  // In an oblique seated view the far shoe can project much higher even
  // with both feet down. Require a bent pair of legs, downward shins and
  // a stable far ankle. Release it as soon as it begins to travel.
  const seated = smooth(frames.map((p, i) => {
    const j = left[i]! > right[i]! ? 0 : 1
    const depth = (p[27 + j]!.z - p[28 - j]!.z) * .36 * width / scale
    const thigh = (k: number) => (p[25 + k]!.y - p[23 + k]!.y) * height / scale
    const shin = (k: number) => (p[27 + k]!.y - p[25 + k]!.y) * height / scale
    return Number(Math.abs(soles[0]![i]! - soles[1]![i]!) > .12 * leg &&
      depth > .12 * leg && Math.abs(thigh(j)) < .2 * leg &&
      Math.abs(thigh(1 - j)) < .46 * leg && Math.min(shin(0), shin(1)) > .28 * leg)
  }), seconds(.13))
  // A far foot can stay higher on screen throughout a staggered stance.
  // Require persistent depth separation and little lateral or vertical travel.
  const staggered = take.map(() => 0)
  for (const j of [0, 1]) {
    const x = tracks[j]!, y = soles[j]!
    const holds = y.map((v, i) => {
      const gap = (v - floor[i]!) / leg
      const a = Math.max(0, i - radius), b = Math.min(y.length - 1, i + radius)
      return gap > .012 && gap < .21 && Math.abs(x[b]! - x[a]!) < .065 * leg && Math.abs(y[b]! - y[a]!) < .07 * leg
    })
    for (let i = 0; i < holds.length;) {
      if (!holds[i]) { i++; continue }
      const start = i
      while (holds[i]) i++
      if (i - start < fps) continue
      // A foot that lifted into a hold should remain up.
      const before = Math.max(0, start - half)
      const entered = Math.min(i - 1, start + Math.round(.25 * fps))
      if (start && y[entered]! - Math.max(floor[entered]!, Math.min(...y.slice(before, start))) > .08 * leg) continue
      const depth = frames.slice(start, i).map(p => (p[27 + j]!.z - p[28 - j]!.z) * .36 * width / scale)
      if (median(depth) > .08 * leg) staggered.fill(1, start, i)
    }
  }
  // A future step should not unlock the previous stance half a second early.
  const release = Math.round(.25 * fps)
  const still = smooth(quiet.map((_, i) => {
    const gap = Math.abs(soles[0]![i]! - soles[1]![i]!)
    const j = left[i]! > right[i]! ? 0 : 1
    const held = Math.max(...quiet.slice(Math.max(0, i - release), i + 1))
    // Keep the stationary support shoe down while the other one lands.
    const settling = Math.min(steadiness[j]![i]!, Math.max(...quiet.slice(i, i + half + 1)))
    const standing = Math.min(Math.max(held, settling), unit((.12 - gap / leg) / .04))
    const x = tracks[j]!, y = j ? right : left
    const a = Math.max(0, i - radius), b = Math.min(left.length - 1, i + radius)
    const travel = Math.hypot(.5 * (x[b]! - x[a]!), y[b]! - y[a]!)
    const bent = Math.max(...seated.slice(Math.max(0, i - release), i + release + 1))
    return Math.max(standing, staggered[i]!, unit((bent - .45) / .3) * unit((.2 - travel / leg) / .09))
  }), seconds(.06))
  // During staggered support a quick step by the nearer shoe can stay
  // below the far shoe in projection. Look for a local rise in that shoe
  // together with its ankle, discounting any common heel movement.
  const nearLift = soles.map((foot, j) => smooth(foot.map((v, i) => {
    const span = Math.round(.25 * fps)
    if (!staggered[i] || v !== floor[i] || i < span || i + span >= foot.length) return 0
    const rise = (signal: number[]) => signal[i]! - .5 * (signal[i - span]! + signal[i + span]!)
    const tap = Math.min(rise(foot), rise(j ? right : left), rise(heels[j]!) - rise(heels[1-j]!))
    return tap * unit((tap / leg - .02) / .02)
  }), seconds(.04)))
  // A far shoe can slide on its toe at a rapid change of support.
  // Look for the opposite ankle passing it and lifting a moment later.
  const sliding = tracks.map((x, j) => {
    const foot = soles[j]!, near = tracks[1 - j]!
    const transfer = x.map((_, i) => {
      const lo = Math.max(0, i - radius), hi = Math.min(x.length - 1, i + radius)
      const ahead = Math.min(x.length - 1, i + release)
      return Math.abs(x[hi]! - x[lo]!) < .085 * leg && Math.abs(near[hi]! - near[lo]!) > .22 * leg &&
        soles[1 - j]![ahead]! - foot[ahead]! > .075 * leg
    })
    const votes = foot.map((v, i) => {
      const depth = (frames[i]![27 + j]!.z - frames[i]![28 - j]!.z) * .36 * width / scale
      const travel = Math.abs(x[Math.min(i + radius, foot.length - 1)]! - x[Math.max(0, i - radius)]!)
      return travel < .23 * leg && depth > .28 * leg && v > floor[i]! &&
        v - floor[i]! < .23 * depth && heels[j]![i]! - v > .1 * leg &&
        transfer.slice(Math.max(0, i - radius), i + 2 * release).some(Boolean)
    })
    for (let i = 0; i < votes.length;) {
      if (!votes[i]) { i++; continue }
      const start = i
      while (votes[i]) i++
      if (i - start < .15 * fps) votes.fill(false, start, i)
      else {
        const end = Math.min(i + release, foot.length)
        while (i < end && foot[i]! > floor[i]! && foot[i]! - floor[i]! < .09 * leg) votes[i++] = true
      }
    }
    return votes
  })
  const clearance = soles[0]!.map((v, i) => {
    const d = v - soles[1]![i]!
    if (sliding[d > 0 ? 0 : 1]![i]) return 0
    // Require a matching ankle cue on low lifts. A planted toe can move
    // vertically on screen during a turn even if the heel stays down.
    const ankle = Math.sign(d) * (left[i]! - right[i]!)
    const swing = Math.max(ankle, Math.abs(d) - .075 * leg)
    const confidence = unit((Math.abs(d) / leg - .02) / .03) * unit((swing / leg - .005) / .03)
    // While the airborne foot is still travelling, avoid calling a low sweep a landing.
    const x = tracks[d > 0 ? 0 : 1]!
    const travel = Math.abs(x[Math.min(x.length - 1, i + radius)]! - x[Math.max(0, i - radius)]!) / leg
    const sweep = unit((travel - .01) / .02) * unit((Math.abs(d) / leg - .02) / .014)
    const raised = unit(ankle / (.01 * leg) - 2 + unit(travel / .25))
    // A rolling support shoe can separate the projected toes while the heels
    // cross. Ease off only when the ankle also loses its lift cue.
    const heel = Math.sign(d) * (heels[0]![i]! - heels[1]![i]!)
    const pivot = unit((.01 - heel / leg) / .02) * unit((.035 - swing / leg) / .015)
    return d * Math.max(confidence, sweep * raised) * (1 - pivot)
  })

  // A stable single-foot support can carry part of the lateral correction.
  // Ease out of it on a travelling step or when both shoes are in the air.
  const balance = smooth(take.map((p, i) => {
    const foot = clearance[i]! > 0 ? 28 : 27
    const speed = Math.abs(p[foot]!.x - (take[i - 1] ?? p)[foot]!.x) * fps / leg
    const shift = Math.abs(clearance[i]!) * (1 - still[i]!)
    const support = unit((shift - air[i]!) / (.2 * leg)) / (1 + 4 * speed ** 2)
    const centre = .65 * p[33]!.x + .35 * p[35]!.x
    return .037 * leg * Math.tanh((p[foot]!.x - centre) / (.2 * leg)) * support
  }), seconds(.15))
  const sx = smooth(take.map(row => row[33]!.x), seconds(.045))
  const sz = smooth(take.map(row => row[33]!.z), seconds(.085))
  for (const [i, row] of take.entries()) {
    const dx = sx[i]! + balance[i]! - row[33]!.x, dz = sz[i]! - row[33]!.z
    for (const [k, joint] of row.entries()) if (k < 25 || k > 32) {
      joint.x += dx
      joint.z += dz
    }
  }
  const pelvis = take.map(p => p[23]!.clone().sub(p[24]!).normalize())
  const facing = headings(pelvis.map(v => Math.atan2(-v.z, v.x)), seconds(.095))
  const tilt = smooth(pelvis.map(v => Math.max(-.32, Math.min(.32, v.y))), seconds(.074))
  for (const [i, p] of take.entries()) {
    const y = tilt[i]!, r = Math.sqrt(1 - y * y)
    const axis = new Vector3(r * Math.cos(facing[i]!), y, -r * Math.sin(facing[i]!))
    p[23]!.copy(p[33]!).addScaledVector(axis, bone(33, 23))
    p[24]!.copy(p[33]!).addScaledVector(axis, -bone(33, 24))
  }

  const legs = [0, 1].map(j => {
    const hip = 23 + j, knee = 25 + j, ankle = 27 + j, heel = 29 + j, toe = 31 + j
    const a = bone(hip, knee), b = bone(knee, ankle)
    const gap = soles[j]!.map((v, i) => v - floor[i]!)
    // Ease each swing independently. Filtering a signed height first
    // gives both knees a sharp corner when the leading foot switches.
    const riseTrack = smooth(clearance.map(v => Math.max(0, j ? -v : v)), seconds(.045))
      .map(h => h * Math.tanh(h / (.012 * leg)))
    // Lock a quiet shoe to its own stance interval. A moving average that
    // includes the next stride starts sliding before the foot even lifts.
    const observed = tracks[j]!
    const vertical = j ? right : left
    // A foreshortened shin can make the near ankle flicker sideways
    // while seated. Filter within that contact only, leaving slides free.
    const resting = seated.map((v, i) => v > .6 && still[i]! > .85)
    const planted = riseTrack.map((h, i) => {
      const l = Math.max(0, i - radius), r = Math.min(take.length - 1, i + radius)
      const distance = Math.hypot(observed[r]! - observed[l]!, vertical[r]! - vertical[l]!)
      return resting[i] || h + air[i]! < .012 * leg && distance < .2 * leg * (r - l) / fps
    })
    const anchor = (values: number[], sigma: number, cue: number[]) => {
      const base = smooth(values, seconds(sigma))
      const adjust = base.map(() => 0)
      for (let i = 0; i < base.length;) {
        if (!planted[i]) { i++; continue }
        const start = i
        while (planted[i] && resting[i] === resting[start]) i++
        if (i - start < .12 * fps) continue
        // A slow slide can look stationary in a short velocity window.
        const span = cue.slice(start, i)
        const travel = Math.max(...span) - Math.min(...span)
        const track = smooth(base.slice(start, i), seconds(resting[start] ? .42 : travel > .08 * leg ? .1 : 1))
        for (let k = start; k < i; k++) adjust[k] = track[k - start]! - base[k]!
      }
      return smooth(adjust, seconds(.065)).map((delta, i) => base[i]! + delta)
    }
    const x = anchor(take.map(p => p[ankle]!.x), .05, observed)
    const depth = anchor(take.map(p => p[ankle]!.z), .18, vertical)
    // Maintain independent support anchors through a change of leading foot.
    for (const [i, lift] of riseTrack.entries()) riseTrack[i] = lift * (1 - still[i]!) + nearLift[j]![i]!
    const heading = headings(take.map(p => Math.atan2(
      p[toe]!.x - p[ankle]!.x, p[toe]!.z - p[ankle]!.z,
    )), seconds(.104))
    const heelY = y(heel)
    const pitch = smooth(y(toe).map((v, i) => {
      const delta = (v - heelY[i]!) / bone(toe, heel)
      const flat = unit((.47 - Math.abs(delta)) / .23) * (1 - unit(gap[i]! / (.26 * leg)))
      return Math.asin(Math.max(-.83, Math.min(.78, delta))) * (1 - flat)
    }), seconds(.05))

    const ankleY = smooth(take.map(p => p[ankle]!.y - p[33]!.y), seconds(.061))
    const poles = take.map((p, i) => {
      const base = p[hip]!, foot = p[ankle]!
      const dir = new Vector3(Math.sin(heading[i]!), 0, Math.cos(heading[i]!))
      const axis = new Vector3(dir.z, 0, -dir.x)
      const local = (k: number) => dir.clone().multiplyScalar(rest[k]!.z - rest[ankle]!.z)
        .setY(rest[k]!.y - rest[ankle]!.y).applyAxisAngle(axis, -pitch[i]!)
      const front = local(toe), back = local(heel)
      const lift = riseTrack[i]!
      const old = p[knee]!.clone().sub(base.clone().lerp(foot, .5))
      old.x += dir.x * .018 * leg
      old.z += (dir.z + Math.cos(facing[i]!)) * .11 * leg
      foot.x = x[i]!
      foot.z = depth[i]!
      foot.y = air[i]! + lift - Math.min(front.y, back.y)
      preferred[i] = Math.min(preferred[i]!, foot.y - ankleY[i]!)
      p[toe]!.copy(foot).add(front)
      p[heel]!.copy(foot).add(back)
      const radius = Math.hypot(foot.x - base.x, foot.z - base.z)
      const rise = Math.sqrt(Math.max(0, ((a + b) * .999) ** 2 - radius ** 2))
      top[i] = Math.min(top[i]!, foot.y + rise - base.y + p[33]!.y)
      return old
    })
    const turn = headings(poles.map(v => Math.atan2(v.x, v.z)), seconds(.145))
    for (const [i, v] of poles.entries()) {
      const r = Math.max(.005 * leg, Math.hypot(v.x, v.z))
      v.set(Math.sin(turn[i]!), v.y / r, Math.cos(turn[i]!))
    }
    return { hip, knee, ankle, heel, toe, a, b, poles, ankleY, riseTrack }
  })

  // Match the film's vertical shoulder/hip travel. Remove the slowly varying
  // camera offset while retaining the filmed timing of compressions and lifts.
  const error = take.map((row, i) => core[i]! - (row[35]!.y - row[33]!.y) * .5 - preferred[i]!)
  const drift = smooth(error, seconds(4))
  const target = preferred.map((v, i) => v + (error[i]! - drift[i]!))
  // Anticipate a straightening leg without snapping the hips to its limit.
  function reserve(margin: number[], rate: number, lookahead: number) {
    const reach = Math.round(lookahead * fps)
    return margin.map((_, i) => {
      let spare = 0
      for (let k = Math.max(0, i - reach); k < Math.min(i + reach + 1, take.length); k++)
        spare = Math.min(spare, margin[k]! + leg * rate * ((i - k) / fps) ** 2)
      return spare
    })
  }
  const room = reserve(target.map((v, i) => top[i]! - v), .075, 1.8)
  const desired = target.map((v, i) => v + room[i]!)
  // A descending foot absorbs the impact just after contact. Weight this by
  // approach speed and proximity, so a toe brush won't trigger a deep dip.
  const lift = clearance.map((d, i) => air[i]! + Math.abs(d))
  const load = smooth(lift.map((_, i) => {
    const k = Math.max(0, i - Math.round(fps * .05))
    const speed = ((lift[Math.max(0, k - 1)]! - lift[k]!) * fps) / leg
    return unit(speed / 1.1) * unit(1 - lift[k]! / (.17 * leg))
  }), seconds(.068))
  const heightTrack = smooth(desired.map((v, i) => v - .018 * leg * load[i]!), seconds(.048))
  for (const [i, p] of take.entries()) {
    const shift = Math.min(top[i]!, heightTrack[i]!) - p[33]!.y
    for (let k = 0; k < p.length; k++) if (k < 25 || k > 32) p[k]!.y += shift
    for (const { hip, knee, ankle, heel, toe, a, b, poles, ankleY, riseTrack } of legs) {
      // Project an overestimated kick to the reachable sphere. Move the
      // whole shoe by the same offset so the heel, arch and toe stay rigid.
      const delta = p[ankle]!.clone().sub(p[hip]!)
      const excess = Math.min(riseTrack[i]!, Math.max(0, p[ankle]!.y - p[33]!.y - ankleY[i]!))
      // Preserve most of the measured step even when the source shin
      // appears foreshortened. The reach clamp below still enforces length.
      delta.y -= .16 * excess * unit(riseTrack[i]! / (.1 * leg))
      const minSpan = Math.max(.08 * leg, Math.abs(a - b))
      if (delta.length() < minSpan) delta.z = (Math.sign(delta.z) || 1) *
        Math.sqrt(Math.max(0, minSpan * minSpan - delta.x * delta.x - delta.y * delta.y))
      delta.clampLength(minSpan, (a + b) * .999)
      delta.add(p[hip]!).sub(p[ankle]!)
      delta.y = Math.max(-riseTrack[i]!, delta.y)
      for (const k of [ankle, heel, toe]) p[k]!.add(delta)
      bend(p[hip]!, p[knee]!, p[ankle]!, poles[i]!, a, b)
    }
    // Remove only the overlap of the eased swings, keeping real jumps.
    const overlap = Math.min(p[29]!.y, p[30]!.y, p[31]!.y, p[32]!.y) - air[i]!
    if (overlap > 0) for (const v of p) v.y -= overlap
  }

  // Estimate the filmed weight change after retargeting. In the tilted
  // studio view a step in depth can otherwise read as a lift or a dip.
  const view = (v: Vector3) => Math.sqrt(1 - viewTilt ** 2) * v.y - viewTilt * v.z
  const extent = (y: (k: number) => number) => (y(11) + y(12) - y(27) - y(28)) * .5
  const filmed = median(frames.map(p => extent(k => -p[k]!.y)))
  const rendered = median(take.map(p => extent(k => view(p[k]!))))
  if (filmed <= .01 || rendered < .25 * leg) return

  // Bilateral shoulder, elbow, wrist, hip, knee and ankle contributions
  // from the segment mass model. This is a visual proxy, not a force reading.
  const pairs = [[11, .413064], [13, .038408], [15, .030008], [23, .30992], [25, .134668], [27, .073932]] as const
  const centre = (y: (k: number) => number) =>
    pairs.reduce((s, [k, weight]) => s + .5 * weight * (y(k) + y(k + 1)), 0)
  const raw = frames.map(p => centre(k => -p[k]!.y) * rendered / filmed)
  // Suppress sub-frame detection noise and account for the final vertical
  // mesh adjustment before solving knee angles. Rolling onto the toes should
  // not create an extra impulse when the shoes are grounded after retiming.
  // Repeated observations create abrupt changes in acceleration. Smooth
  // those more than a continuous compression or a push off the floor.
  const acceleration = raw.map((v, i) => (raw[i + 1] ?? v) - 2 * v + (raw[i - 1] ?? v))
  const jitter = smooth(acceleration.map((a, i) => Math.abs(a - (acceleration[i - 1] ?? a)) / leg * (fps / 30) ** 3), seconds(.08))
  const steady = smooth(raw, seconds(.05))
  const source = smooth(raw, seconds(.032)).map((v, i) =>
    v + unit((jitter[i]! - .005) / .01) * (steady[i]! - v))
  const residual = take.map((p, i) => source[i]! - Math.sqrt(1 - viewTilt ** 2) * soleLift(p) - centre(k => view(p[k]!)))
  const offset = smooth(residual, seconds(2.5))
  // With the soles fixed, pelvis height moves the upper body and roughly
  // half the knees' weight. Cap the correction in proportion to leg length.
  const limit = .08 * leg
  const wanted = smooth(residual.map((v, i) => limit * Math.tanh((v - offset[i]!) / (.85 * limit))), seconds(.024))
  // A high kick reverses the reach constraint. Intersect the feasible
  // hip heights for both fixed shoes, including nearly folded knees.
  const bounds = take.map(p => {
    let lo = -limit, hi = limit
    for (const { hip, ankle, a, b } of legs) {
      const d = p[hip]!.clone().sub(p[ankle]!)
      const vertical = (span: number) => Math.sqrt(Math.max(0, span ** 2 - d.x ** 2 - d.z ** 2))
      const reach = vertical((a + b) * .998)
      const fold = vertical(Math.max(.08 * leg, Math.abs(a - b)))
      lo = Math.max(lo, (fold > 0 && d.y > 0 ? fold : -reach) - d.y)
      hi = Math.min(hi, (fold > 0 && d.y < 0 ? -fold : reach) - d.y)
    }
    return { lo: Math.min(0, lo), hi: Math.max(0, hi) }
  })
  const clamp = (i: number, v: number) => Math.max(bounds[i]!.lo, Math.min(bounds[i]!.hi, v))
  const buffer = smooth(reserve(bounds.map(({ hi }, i) => hi - wanted[i]!), .005, 2.6), seconds(.085))
  const changes = wanted.map((v, i) => clamp(i, v + buffer[i]!))

  // Near extension a tiny change in pelvis height can cause a visible
  // knee pop. Fit both smoothed flexion angles with one common hip shift.
  const push = take.map(() => 0), cost = take.map(() => 1 / leg ** 2)
  for (const { hip, ankle, a, b } of legs) {
    const slopes: number[] = []
    const flex = take.map((p, i) => {
      const d = p[hip]!.clone().sub(p[ankle]!)
      d.y += changes[i]!
      const angle = Math.acos(Math.max(-.9999, Math.min(.9999, (d.lengthSq() - a * a - b * b) / (2 * a * b))))
      slopes.push(-d.y / (a * b * Math.sin(angle)))
      return angle
    })
    // A flexed knee can follow a fast accent. Ease more near extension
    // where a small change in reach would cause a large angle change.
    const quick = smooth(flex, seconds(.023))
    const eased = smooth(flex, seconds(.04)).map((v, i) => v + unit((v - .18) / .48) * (quick[i]! - v))
    for (const [i, slope] of slopes.entries()) {
      push[i]! += slope * (eased[i]! - flex[i]!)
      cost[i]! += slope * slope
    }
  }
  const support = smooth(air.map(v => 1 - unit(v / (.04 * leg))), seconds(.04))
  for (const [i, p] of take.entries()) {
    const shift = clamp(i, changes[i]! + push[i]! / cost[i]!) * support[i]!
    if (!shift) continue
    residual[i]! -= .85 * shift
    for (let k = 0; k < p.length; k++) if (k < 25 || k > 32) p[k]!.y += shift
    for (const { hip, knee, ankle, a, b, poles } of legs)
      bend(p[hip]!, p[knee]!, p[ankle]!, poles[i]!, a, b)
  }
  // Between contacts move the body as a unit. Match the filmed impulse
  // relative to the two grounded poses, preserving the solved leg lengths.
  for (let i = 1; i < take.length;) {
    if (air[i]! <= .005 * leg) { i++; continue }
    const start = i - 1
    while (i < take.length && air[i]! > .005 * leg) i++
    if (i === take.length) break
    for (let j = start + 1; j < i; j++) {
      const w = (j - start) / (i - start)
      const diff = residual[j]! - ((1 - w) * residual[start]! + w * residual[i]!)
      const bound = air[j]! * .65
      const shift = bound * Math.tanh(diff / bound)
      for (const v of take[j]!) v.y += shift
    }
  }
}

// A wrist crossing needs a sustained exchange in front of the chest.
// Use their relative height to choose the passing arm. Ignore a
// brief touch, a held clasp, or a crossing projected from separate hands.
export function chestPass(take: Vector3[][], fps: number) {
  const half = Math.max(1, Math.round(.2 * fps))
  const gap = take.map(p => p[15]!.clone().sub(p[16]!))
  const passes = take.map(() => 0)
  for (let i = half; i + half < take.length; i++) {
    const p = take[i]!, up = p[35]!.clone().sub(p[34]!).normalize()
    const right = p[11]!.clone().sub(p[12]!).normalize()
    const order = (k: number) => gap[k]!.dot(right)
    const before = order(i - half), after = order(i + half)
    if (order(i - 1) * order(i) > 0 || Math.max(before, after) < .2 || Math.min(before, after) > -.2) continue
    const front = right.clone().cross(up).normalize()
    const high = gap[i]!.dot(up)
    const centre = p[15]!.clone().lerp(p[16]!, .5).sub(p[35]!)
    if (Math.abs(centre.dot(up) + .3) >= .35 || centre.dot(front) <= .25) continue
    if (Math.abs(high) > .25 || Math.abs(gap[i]!.dot(front)) > .32) continue
    for (let k = i - half * 3; k <= i + half * 2; k++) {
      const row = take[k]
      if (!row) continue
      const mid = row[15]!.clone().lerp(row[16]!, .5).sub(row[35]!)
      if (Math.abs(mid.dot(up) + .3) < .35 && mid.dot(front) > .25 &&
          Math.abs(gap[k]!.dot(up)) < .28 && Math.abs(gap[k]!.dot(front)) < .36) passes[k] = Math.sign(high)
    }
  }
  return smooth(passes, fps * .13)
}

export function alignClasp(clip: TransferClip, rest: Vector3[], take: Vector3[][], viewTilt = .16) {
  const { frames, width, height, fps } = clip
  const torso = median(frames.map(p => Math.hypot(
    (p[11]!.x - p[23]!.x) * width, (p[11]!.y - p[23]!.y) * height,
  )))
  // Resolve near-side palm contacts before clasping. An image-space hand
  // on the thigh can otherwise disappear into the thicker studio trousers.
  const view = new Vector3(0, viewTilt, Math.sqrt(1 - viewTilt ** 2))
  for (const side of [0, 1]) {
    const radius = rest[23 + side]!.distanceTo(rest[25 + side]!) * .31
    const pressure = take.map((p, i) => {
      const hip = p[23 + side]!, thigh = p[25 + side]!.clone().sub(hip)
      const frame = frames[i]!
      const depth = (frame[23 + side]!.z - frame[15 + side]!.z) * width
      const front = unit((depth / torso - .08) / .28)
      if (!front) return 0
      const correction = (joint: number) => {
        const radial = p[joint + side]!.clone().sub(hip)
        radial.addScaledVector(thigh, -unit(radial.dot(thigh) / thigh.lengthSq()))
        const d = radial.dot(view), margin = radius ** 2 - radial.lengthSq()
        return margin > 0 ? Math.sqrt(d * d + margin) - d : 0
      }
      return front * Math.min(radius * 1.3, Math.max(correction(15), correction(17)))
    })
    const shifts = smooth(pressure, fps * .055)
    for (const [i, p] of take.entries()) {
      const shift = shifts[i]!
      if (shift < .001) continue
      const shoulder = p[11 + side]!, wrist = p[15 + side]!
      const axis = wrist.clone().sub(shoulder)
      const goal = axis.clone().addScaledVector(view, shift)
      const turn = new Quaternion().setFromUnitVectors(axis.normalize(), goal.normalize())
      for (const joint of [13, 15, 17])
        p[joint + side]!.sub(shoulder).applyQuaternion(turn).add(shoulder)
    }
  }
  // Hold a clasp only when fingers and wrists stay together in depth as well.
  const close = frames.map(p => {
    const gap = (k: number) => new Vector3().subVectors(
      new Vector3(p[k]!.x, p[k]!.y, p[k]!.z), new Vector3(p[k + 1]!.x, p[k + 1]!.y, p[k + 1]!.z),
    ).multiply(new Vector3(width, height, width))
    const fingers = gap(17).lerp(gap(19), .5), wrists = gap(15)
    return Number(Math.hypot(fingers.x, fingers.y) < torso * .22 &&
      Math.hypot(wrists.x, wrists.y) < torso * .34 && Math.abs(fingers.z) < torso * 1.1)
  })
  const contact = smooth(close, fps * .14).map(v => unit((v - .58) / .25))
  const blend = smooth(contact, fps * .075)
  for (const [i,p] of take.entries()) {
    if (blend[i]! < .001) continue
    const left = p[15]!.clone().lerp(p[17]!, .5), right = p[16]!.clone().lerp(p[18]!, .5)
    const pull = left.sub(right)
    if (pull.length() <= .125) continue
    pull.setLength(Math.min(.38, (pull.length() - .125) * .5) * blend[i]!)
    for (const s of [0, 1]) {
      const shoulder = p[11 + s]!, elbow = p[13 + s]!, wrist = p[15 + s]!, hand = p[17 + s]!
      const a = rest[11 + s]!.distanceTo(rest[13 + s]!), b = rest[13 + s]!.distanceTo(rest[15 + s]!)
      const pole = elbow.clone().sub(shoulder)
      hand.sub(wrist)
      wrist.addScaledVector(pull, s ? 1 : -1).sub(shoulder)
        .clampLength(Math.abs(a - b) + .01, a + b - .002).add(shoulder)
      bend(shoulder, elbow, wrist, pole, a, b)
      hand.add(wrist)
    }
  }
  // If a raised knee is projected over two hands that are visible above
  // it in the source, lift them together and solve the two arms again.
  const up = new Vector3(0, view.z, -view.y)
  const crossing = chestPass(take, fps)
  const rise = smooth(take.map((p, i) => {
    const row = frames[i]!, a = row[15]!, b = row[16]!
    if (Math.hypot((a.x - b.x) * width, (a.y - b.y) * height) > torso * .32) return 0
    let lift = 0
    for (const k of [25, 26]) {
      const knee = p[k]!
      if (knee.y < p[k - 2]!.y - .36 || (row[k]!.y - Math.max(a.y, b.y)) * height < .04 * torso ||
          Math.abs(row[k]!.x - (a.x + b.x) * .5) * width > .32 * torso) continue
      const gap = Math.min(...p.slice(15, 19).map(q => q.clone().sub(knee).dot(up)))
      lift = Math.max(lift, Math.min(.4, .29 - gap))
    }
    return lift
  }), fps * .08)
  for (const [i, p] of take.entries()) {
    if (rise[i]! < .001 && Math.abs(crossing[i]!) < .001) continue
    const depth = p[15]!.clone().sub(p[16]!).dot(view)
    const offset = Math.max(0, Math.min(.17, (.225 - Math.sign(crossing[i]!) * depth) * .5))
    for (const s of [0, 1]) {
      const shoulder = p[11 + s]!, elbow = p[13 + s]!, wrist = p[15 + s]!, hand = p[17 + s]!
      const a = shoulder.distanceTo(elbow), b = elbow.distanceTo(wrist)
      const pole = elbow.clone().sub(shoulder), dir = hand.clone().sub(wrist)
      const pass = (s ? 1 : -1) * crossing[i]!
      wrist.addScaledVector(up, rise[i]! + pass * .06).addScaledVector(view, -pass * offset)
      wrist.sub(shoulder).clampLength(Math.abs(a - b) + .01, a + b - .002).add(shoulder)
      bend(shoulder, elbow, wrist, pole, a, b)
      hand.copy(wrist).add(dir)
    }
  }
}
