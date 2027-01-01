import { Matrix4, Quaternion, Vector3 } from 'three'

const clamp = (x: number, low = 0, high = 1) => Math.max(low, Math.min(high, x))
const mid = (a: Vector3, b: Vector3) => a.clone().lerp(b, .5)
const delta = (a: Vector3, b: Vector3) => a.clone().sub(b)
const Y = new Vector3(0, 1, 0)
const X = new Vector3(1, 0, 0)

function axes(up: Vector3, right: Vector3) {
  if (up.lengthSq() < 1e-8) up.copy(Y)
  up.normalize()
  const front = right.cross(up)
  if (front.lengthSq() < 1e-8) front.crossVectors(Math.abs(up.x) < .9 ? X : Y, up)
  return { up, right: new Vector3().crossVectors(up, front).normalize() }
}

export function headBasis(p: Vector3[]): Quaternion {
  const { up, right } = axes(delta(p[37]!, p[36]!), delta(p[7]!, p[8]!))
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, up, right.clone().cross(up)))
}

export function headTrack(frames: Vector3[][]): { up: Vector3; right: Vector3 }[] {
  const observed = frames.map(p => {
    const ear = mid(p[7]!, p[8]!), eye = mid(p[2]!, p[5]!)
    const shoulder = mid(p[11]!, p[12]!)
    return {
      ears: delta(p[7]!, p[8]!), eyes: delta(p[2]!, p[5]!),
      nose: delta(p[0]!, ear), face: delta(eye, mid(p[9]!, p[10]!)),
      neck: delta(ear, shoulder), spine: delta(shoulder, mid(p[23]!, p[24]!)),
      across: delta(p[11]!, p[12]!),
    }
  })
  const scale = (values: number[], fallback: number) => {
    const sorted = values.filter(v => v > 0).sort((a, b) => a - b)
    return clamp(sorted[Math.floor(sorted.length * .65)] ?? fallback, fallback * .8, fallback * 1.25)
  }
  const faceHeight = scale(observed.map(v => v.face.y), .13)
  const neckLength = scale(observed.map(v => v.neck.y), .4)
  const raw = observed.map(({ ears, eyes, nose, face, neck, spine, across }) => {
    const baseline = ears.clone().lerp(eyes.multiplyScalar(2), .3)
    const width = Math.hypot(baseline.x, baseline.z * .55)
    const roll = clamp(Math.atan2(baseline.y, width), -.8, .8) * clamp(width / faceHeight)
    // Nose offset gives the sine, projected ear span the signed cosine.
    // A hidden nose must not make a rear view turn into a frontal one.
    const yaw = Math.atan2(1.65 * nose.x, baseline.x)
    const torso = across.lengthSq() < 1e-8 ? yaw : Math.atan2(-across.z * .7, across.x)
    const diff = Math.atan2(Math.sin(yaw - torso), Math.cos(yaw - torso))
    const confidence = clamp(Math.max(width, 1.65 * Math.abs(nose.x)) / faceHeight) * clamp(nose.length() / faceHeight)
    const turn = torso + clamp(diff, -1.65, 1.65) * confidence
    // MediaPipe places a neutral nose slightly below the ears. Scale the
    // correction and the foreshortening estimate with observed eye/mouth separation.
    const pitch = -Math.asin(clamp((nose.y / faceHeight + .23) / 1.1, -.96, .96))
    const foreshortening = Math.acos(clamp(Math.min(face.y / faceHeight, width / (1.58 * faceHeight))))
    const lift = clamp(-pitch / .46) * clamp((Math.cos(turn) - .56) / .4)
    let tilt = pitch - lift * Math.max(0, foreshortening - Math.abs(pitch))
    if (face.lengthSq() < 1e-8) tilt = Math.atan2(-nose.y, Math.hypot(nose.x, nose.z))
    // In a deep bow the face disappears. Follow the ear-to-shoulder arc,
    // then return control to the face as soon as the eyes and mouth separate.
    const bend = clamp((.98 - Math.hypot(spine.x, spine.y)) / .24)
    const hidden = clamp((.92 - face.y / faceHeight) / .7)
    const collapsed = clamp((.85 - neck.y / neckLength) / .52)
    const reach = neck.z / neckLength
    const bow = collapsed * Math.max(hidden * clamp(1.3 - .88 * reach), bend * clamp(1.45 - 2 * reach))
    const arc = Math.acos(clamp(neck.y / neckLength, -1, 1))
    tilt += (Math.min(2.62, arc + hidden * clamp(.5 - reach)) - tilt) * bow
    if (confidence < .1) tilt = 0
    const forward = new Vector3(Math.sin(turn), 0, Math.cos(turn))
    const right = new Vector3(forward.z, 0, -forward.x).applyAxisAngle(forward, roll)
    return { right, up: forward.cross(right).applyAxisAngle(right, tilt), confidence }
  })
  // Average vectors, not angles, so a turn through +/- pi stays continuous.
  return raw.map((_, i) => {
    const up = new Vector3(), right = new Vector3()
    for (let j = Math.max(0, i - 3); j <= Math.min(i + 3, raw.length - 1); j++) {
      const w = Math.exp(-((j - i) ** 2) / 4) * Math.max(.05, raw[j]!.confidence)
      up.addScaledVector(raw[j]!.up, w)
      right.addScaledVector(raw[j]!.right, w)
    }
    return axes(up, right)
  })
}
