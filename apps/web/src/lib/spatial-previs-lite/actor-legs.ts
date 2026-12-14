import { walkSample } from './actor-gait'
import { Euler, Quaternion, Vector3 } from 'three'
import type { ActorPose } from './actor-motion'

// Metres and bind orientations from adult-male-rigged.glb, mirrored around X.
// The split thigh and shin bones retain their bind transforms between pivots.
const up = new Vector3(0, 1, 0)
const hip = new Vector3(0.11101, 0.959777, -0.007328)
const knee = new Vector3(0.1522, 0.521446, 0.02767)
const ankle = new Vector3(0.202502, 0.073995, 0.013825)
const thigh = knee.clone().sub(hip)
const shin = ankle.clone().sub(knee)
const upperLength = thigh.length()
const lowerLength = shin.length()
const thighBind = new Quaternion(0.985205, 0.073253, 0.080308, 0.1325).normalize()
const shinBind = new Quaternion(0.997856, 0.061563, 0.014818, -0.016562).normalize()
const footBind = new Quaternion(0.864371, 0.000438, -0.015334, 0.502621).normalize()

function localAngles(bind: Quaternion, parent: Quaternion, rotation: Quaternion, sign: number): [number, number, number] {
  const local = bind.clone().invert().multiply(parent.clone().invert()).multiply(rotation).multiply(bind)
  const angles = new Euler().setFromQuaternion(local)
  return [angles.x, sign * angles.y, sign * angles.z]
}

// Solve in the mannequin's sagittal frame. Constrain the knee to the forward
// half-plane, including on the frame where the leg is closest to straight.
export function placeFoot(pose: ActorPose, side: 'L' | 'R', target: Vector3, pitch: number, yaw = 0) {
  const sign = side === 'L' ? 1 : -1
  const [x, y, z] = pose.rootOffset
  const toFoot = target.clone().sub(hip).sub(new Vector3(x * sign, y, z))
  const length = Math.min(upperLength + lowerLength - 0.0001, toFoot.length())
  const axis = toFoot.normalize()
  const along = (upperLength ** 2 - lowerLength ** 2 + length ** 2) / (2 * length)
  const bend = new Vector3(0.045, 0, 1).applyAxisAngle(up, yaw)
  bend.addScaledVector(axis, -bend.dot(axis)).normalize()
  const toKnee = bend.multiplyScalar(Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2))).addScaledVector(axis, along)
  const toAnkle = axis.multiplyScalar(length).sub(toKnee)
  const upper = new Quaternion().setFromUnitVectors(thigh.clone().normalize(), toKnee.normalize())
  const lower = new Quaternion().setFromUnitVectors(shin.clone().normalize(), toAnkle.normalize())
  const foot = new Quaternion().setFromEuler(new Euler(pitch, yaw, 0))
  pose.joints['upperleg01.' + side] = localAngles(thighBind, new Quaternion(), upper, sign)
  pose.joints['lowerleg01.' + side] = localAngles(shinBind, upper, lower, sign)
  pose.joints['foot.' + side] = localAngles(footBind, lower, foot, sign)
}

const smooth = (t: number) => {
  const p = Math.max(0, Math.min(1, t))
  return p * p * (3 - 2 * p)
}

function walkTarget(phase: number, lift: number, stride: number) {
  const swing = Math.max(0, (phase - 0.6) / 0.4)
  const rock = smooth((phase - 0.4) / 0.2) * (1 - smooth((swing - 0.12) / 0.68))
  const heel = 1 - smooth(phase / 0.1) + smooth((swing - 0.6) / 0.4)
  const scale = Math.sqrt(stride / 1.3)
  const pitch = scale * (0.58 * rock - 0.16 * heel)
  const z = 0.015 + stride * (0.25 - phase + smooth(swing)) + 0.075 * scale * rock
  const height = 0.09 * rock + 0.012 * heel + Math.max(0, lift - 0.09 * rock) * Math.sin(Math.PI * swing) ** 2
  return { target: new Vector3(0.096, ankle.y + scale * height, z), pitch }
}

export function plantStride(pose: ActorPose, phase: number, stride: number) {
  const left = walkTarget(phase % 1, walkSample('L.ankleY', phase), stride)
  const right = walkTarget((phase + 0.5) % 1, walkSample('R.ankleY', phase), stride)
  const reach = (foot: Vector3) => foot.y + Math.sqrt(0.884 ** 2 - (foot.z - hip.z) ** 2) - hip.y
  pose.rootOffset[1] = Math.min(-0.028 + walkSample('bob', phase), reach(left.target), reach(right.target))
  for (const [side, step, p] of [['L', left, phase], ['R', right, phase + 0.5]] as const) {
    placeFoot(pose, side, step.target, step.pitch)
    pose.joints['lowerleg02.' + side] = [step.pitch * 0.012, 0, 0]
    pose.joints['toe1-1.' + side] = [-0.35 * step.pitch + 0.012 * Math.sin(2 * Math.PI * p), 0, 0]
  }
}

// Relative yaw cancels the body's rotation for the planted shoe. The other
// foot steps between two fixed world anchors, one either side of the support.
export function plantTurn(pose: ActorPose, degrees: number, t: number) {
  const steps = 1 + Math.ceil(Math.abs(degrees) / 45)
  const step = Math.min(steps - 1, Math.floor(t * steps))
  const phase = t * steps - step
  const angle = degrees * Math.PI / 180
  const stride = angle / (steps - 1)
  const yaw = angle * smooth(t)
  const swing = (step % 2 ? -1 : 1) * Math.sign(degrees)
  // Lift before swinging and stop before touchdown. Ramp up and down over
  // 15% of the step, with a constant-speed interval in the middle.
  const p = Math.max(0, Math.min(phase, 1 - phase) - 0.05)
  const distance = (p < 0.15 ? p * p / 0.3 : p - 0.075) / 0.75
  const travel = phase < 0.5 ? distance : 1 - distance
  const lift = Math.sin(Math.PI * phase) ** 2
  pose.rootOffset[0] = -swing * 0.045 * lift
  pose.rootOffset[1] = -0.022 * smooth(t * steps) * smooth((1 - t) * steps)
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? 1 : -1
    const moving = sign === swing
    const anchor = (i: number) => sign * (i * stride - yaw)
    const from = anchor(moving ? Math.max(0, step - 1) : step)
    const to = anchor(moving ? Math.min(steps - 1, step + 1) : step)
    const target = ankle.clone().applyAxisAngle(up, from)
    target.lerp(ankle.clone().applyAxisAngle(up, to), travel)
    if (moving) target.y += 0.046 * lift
    placeFoot(pose, side, target, 0, from + (to - from) * travel)
  }
}

export function plantSeat(pose: ActorPose) {
  // The renderer grounds the soles. At full flexion the skin above the
  // cushion needs another 38 mm of compression relative to the ankles.
  const planted = ankle.clone().setY(ankle.y - 0.095 * pose.rootOffset[1])
  for (const side of ['L', 'R'] as const) placeFoot(pose, side, planted, 0)
}
