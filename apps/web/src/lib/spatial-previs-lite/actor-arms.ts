import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { ActorPose } from './actor-motion'
import type { SpatialVec3 } from './state'

// adult-male-rigged.glb in metres, after the resting shoulder adjustment.
// Solve in the left arm's frame and mirror the local rotations for the right.
const spine = new Vector3(0, 1.121087, -0.019558)
const spineBind = new Quaternion(-0.067071, 0, 0, 0.997748).normalize()
const shoulder = new Vector3(0.199704, 1.422097, 0.018701)
const elbow = new Vector3(0.35345, 1.212101, 0.017912)
const upper = elbow.clone().sub(shoulder)
const lower = new Vector3(0.480821, 1.070013, 0.215641).sub(elbow)
const upperBind = new Quaternion(0.066727, 0.021947, 0.961228, -0.266658).normalize()
const lowerBind = new Quaternion(-0.136836, 0.367399, 0.857115, -0.334139).normalize()
const wristBind = new Quaternion(-0.165396, 0.44024, 0.844918, -0.254848).normalize()
// Align the middle and ring metacarpals with +Z and the thumb side with +Y.
const palmForward = new Quaternion(-0.363323, -0.125189, -0.290477, 0.876326).normalize()

function armFrame(humerus: Vector3, forearm: Vector3) {
  const x = humerus.clone().normalize()
  const z = new Vector3().crossVectors(humerus, forearm).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z))
}
const inverseFrame = armFrame(upper, lower).invert()

export function reachPalm(pose: ActorPose, side: 'L' | 'R', target: SpatialVec3, grip: 'shake' | 'carry' | 'embrace', weight: number) {
  if (weight <= 0) return
  const sign = side === 'L' ? 1 : -1
  // Lead with the high arm, leaving a clear path below for the other actor.
  if (grip === 'embrace') weight += sign * 0.7 * weight * (1 - weight)
  const hand = grip === 'carry'
    ? new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -Math.PI / 2)
    : new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), grip === 'embrace' ? -1.42 : 0)
  if (grip === 'embrace') hand.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.39))
  if (grip === 'carry') hand.premultiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.06))
  // Undo the walk cycle's torso rotation while preserving its shoulder motion.
  const [x, y, z] = pose.joints.spine03 ?? [0, 0, 0]
  const unlean = spineBind.clone().multiply(new Quaternion().setFromEuler(new Euler(x, sign * y, sign * z)).invert()).multiply(spineBind.clone().invert())
  const axis = new Vector3((target.x - pose.rootOffset[0]) * sign, target.y - pose.rootOffset[1], target.z - pose.rootOffset[2])
    .sub(spine).applyQuaternion(unlean).add(spine).sub(shoulder)
    .sub(new Vector3(0, 0, 0.0732545).applyQuaternion(hand.premultiply(unlean)))
  const length = Math.max(0.08, Math.min(axis.length(), upper.length() + lower.length() - 0.001))
  axis.normalize()
  // The elbow stays outside the rib cage as the hand crosses the torso.
  const pole = new Vector3(grip === 'embrace' ? 2.3 : grip === 'carry' ? 0.14 : 0.55, -1, 0)
  pole.addScaledVector(axis, -pole.dot(axis)).normalize()
  const along = (upper.lengthSq() - lower.lengthSq() + length ** 2) / (2 * length)
  const toElbow = pole.multiplyScalar(Math.sqrt(upper.lengthSq() - along ** 2)).addScaledVector(axis, along)
  const toWrist = axis.multiplyScalar(length).sub(toElbow)
  const arm = armFrame(toElbow, toWrist).multiply(inverseFrame)
  const forearm = new Quaternion().setFromUnitVectors(lower.clone().applyQuaternion(arm).normalize(), toWrist.normalize()).multiply(arm)
  // Rotate the radius with the hand rather than twisting just the wrist.
  const wrist = hand.multiply(palmForward)
  const twist = wrist.clone().multiply(forearm.clone().invert())
  const projection = new Vector3(twist.x, twist.y, twist.z).projectOnVector(toWrist)
  twist.set(projection.x, projection.y, projection.z, twist.w).normalize()
  forearm.premultiply(new Quaternion().slerp(twist, 0.7))
  const joint = (name: string, bind: Quaternion, parent: Quaternion, rotation: Quaternion) => {
    const key = name + '.' + side
    const relative = bind.clone().invert().multiply(parent.clone().invert()).multiply(rotation).multiply(bind)
    const current = new Quaternion().setFromEuler(new Euler(...(pose.joints[key] ?? [0, 0, 0])))
    relative.y *= sign
    relative.z *= sign
    const euler = new Euler().setFromQuaternion(current.slerp(relative, weight))
    pose.joints[key] = [euler.x, euler.y, euler.z]
  }
  for (const segment of ['upperarm02.', 'lowerarm02.']) {
    const swing = pose.joints[segment + side]
    if (swing) pose.joints[segment + side] = [swing[0] * (1 - weight), 0, 0]
  }
  joint('upperarm01', upperBind, new Quaternion(), arm)
  joint('lowerarm01', lowerBind, arm, forearm)
  joint('wrist', wristBind, forearm, wrist)
  // Curl around the opposing palm only once the two thumbs have passed.
  const close = MathUtils.smoothstep(weight, 0.91, 1)
  if (grip === 'shake') {
    pose.joints['finger1-1.' + side] = [-0.35 * weight + 0.03 * close, 0, (0.44 * weight - 0.13 * close) * sign]
    pose.joints['finger1-2.' + side] = [0.71 * close * close, 0, 0]
    pose.joints['finger1-3.' + side] = [0.63 * close * close * close, 0, 0]
  }
  if (grip === 'carry') pose.joints['finger1-1.' + side] = [-0.6 * weight, 0, -0.4 * sign * weight]
  if (grip === 'embrace') pose.joints['finger1-1.' + side] = [-0.15 * weight, 0, -0.35 * sign * weight]
  const curl = grip === 'carry' ? -0.3 : grip === 'embrace' ? -0.21 : -0.27
  const spread = grip === 'shake' ? [-0.39, 0, 0.21, 0.39] : [-0.22, 0.02, 0.16, 0.28]
  for (let i = 2; i <= 5; i++) {
    const fan = grip === 'carry' ? 0 : spread[i - 2]! * sign
    pose.joints['finger' + i + '-1.' + side] = [curl * weight, 0, fan * weight]
    pose.joints['finger' + i + '-2.' + side] = [(grip === 'shake' ? 0.25 + (i === 5 ? 0.62 : 0.44) * close : -0.07) * weight, 0, 0]
    if (grip === 'shake') pose.joints['finger' + i + '-3.' + side] = [0.28 * close, 0, 0]
  }
}

export function embracePose(pose: ActorPose, weight: number) {
  if (weight <= 0) return
  pose.joints.spine03 = [0.385 * weight * weight, 0, 0.18 * weight * (1.8 - 0.8 * weight)]
  pose.joints.neck01 = [-0.24 * weight, -0.34 * weight, 0.32 * weight]
  pose.joints.head = [-0.07 * weight, -0.2 * weight, -0.12 * weight]
  reachPalm(pose, 'L', { x: 0.195 + 0.25 * (1 - weight), y: 1.42, z: 0.513 + 0.25 * weight * weight * (1 - weight) }, 'embrace', weight)
  reachPalm(pose, 'R', { x: -0.13 - 0.18 * (1 - weight), y: 1.215, z: 0.561 }, 'embrace', weight)
}
