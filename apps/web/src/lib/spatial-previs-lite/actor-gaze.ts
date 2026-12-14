import { Euler, Float32BufferAttribute, MathUtils, Quaternion, Vector3, type SkinnedMesh } from 'three'
import type { ActorPose } from './actor-motion'
import type { ActorRoute } from './actor-routing'
import type { SpatialVec3 } from './state'

// Metre-scale bind pivots and rotations from adult-male-rigged.glb.
// The corneal apex differs from the bone's local +Y axis.
const eyeCentre = new Vector3(0, 1.676077, 0.129288)
const spine = [
  { name: 'spine04', pivot: new Vector3(0, 1.053491, -0.029035), bind: new Quaternion(0.069592, 0, 0, 0.997576).normalize() },
  { name: 'spine03', pivot: new Vector3(0, 1.121087, -0.019558), bind: new Quaternion(-0.067071, 0, 0, 0.997748).normalize() },
]
const neck = new Vector3(0.002305, 1.597842, 0.031524)
const head = new Vector3(0, 1.63427, 0.047558)
const neckBind = new Quaternion(0.204295, 0.037392, 0.037393, 0.97748).normalize()
const headBind = new Quaternion(-0.020515, 0, 0, 0.99979).normalize()
const eyes = [1, -1].map(sign => ({
  name: sign === 1 ? 'eye.L' : 'eye.R',
  centre: eyeCentre.clone().setX(sign * 0.030038),
  axis: new Vector3(sign * 0.0302, -0.0615, 0.9977).normalize(),
  bind: new Quaternion(sign * 0.130744, 0.65135, 0.74361, sign * 0.075454).normalize(),
}))

// Only the two eyeballs share this mesh. Leave the loader cache and other actors untouched.
export function prepareEyes(mesh: SkinnedMesh): boolean {
  if (mesh.name !== 'base_male_bodyhigh-poly') return false
  mesh.geometry = mesh.geometry.clone()
  const p = mesh.geometry.getAttribute('position')
  const color = new Float32BufferAttribute(new Float32Array(p.count * 3), 3)
  const ray = new Vector3()
  for (let i = 0; i < p.count; i++) {
    const eye = eyes[p.getX(i) > 0 ? 0 : 1]!
    const angle = ray.fromBufferAttribute(p, i).sub(eye.centre).angleTo(eye.axis)
    const shade = 0.08 + 0.29 * MathUtils.smoothstep(angle, 0.11, 0.17) + 0.63 * MathUtils.smoothstep(angle, 0.30, 0.36)
    color.setXYZ(i, shade, shade, shade)
  }
  mesh.geometry.setAttribute('color', color)
  return true
}

// Arrive at the authored eyeline on the mark, including on a direct seek.
export function gazeWeight({ frames }: ActorRoute, time: number): number {
  const next = frames.findIndex(frame => frame.timeSec > time)
  if (next <= 0) return frames.at(next)?.lookAtPartner ? 1 : 0
  const from = frames[next - 1]!, to = frames[next]!
  if (from.lookAtPartner === to.lookAtPartner) return from.lookAtPartner ? 1 : 0
  const progress = MathUtils.smoothstep(time, Math.max(from.timeSec, to.timeSec - 0.55), to.timeSec)
  return to.lookAtPartner ? progress : 1 - progress
}

export function directGaze(pose: ActorPose, target: SpatialVec3, weight: number): void {
  if (weight <= 0) return
  const aim = new Vector3(target.x, target.y, target.z).sub(new Vector3(...pose.rootOffset))
  aim.y -= pose.rootLift
  // Undo the chest lean and twist (e.g. while sitting down) in the target only.
  for (const { name, pivot, bind } of spine) {
    const joint = pose.joints[name]
    if (!joint) continue
    const inverse = new Quaternion().setFromEuler(new Euler(...joint)).invert()
    aim.sub(pivot).applyQuaternion(inverse.premultiply(bind).multiply(bind.clone().invert())).add(pivot)
  }
  const direction = aim.clone().sub(eyeCentre)
  const strength = Math.min(1, weight) * MathUtils.smoothstep(direction.z, -0.1, 0.14)
  if (!strength) return

  // Compose with any nod already on the neck and head. Solve the eye rays in
  // the resulting head frame so each eye converges independently at close range.
  const rotate = (name: string, bind: Quaternion, delta: Quaternion) => {
    const current = new Quaternion()
    if (pose.joints[name]) current.setFromEuler(new Euler(...pose.joints[name]))
    const local = bind.clone().invert().multiply(delta).multiply(bind)
    const { x, y, z } = new Euler().setFromQuaternion(new Quaternion().slerp(local, strength).multiply(current))
    pose.joints[name] = [x, y, z]
    return delta.multiply(bind).multiply(current).multiply(bind.clone().invert()).invert()
  }
  const yaw = Math.atan2(direction.x, direction.z)
  const pitch = Math.atan2(-direction.y, Math.hypot(direction.x, direction.z))
  const turn = new Quaternion().setFromEuler(new Euler(
    MathUtils.clamp(pitch * 0.75, -0.42, 0.69), MathUtils.clamp(yaw * 0.74, -0.84, 0.84), 0, 'YXZ',
  ))
  aim.sub(neck).applyQuaternion(rotate('neck03', neckBind, new Quaternion().slerp(turn, 0.32))).add(neck)
  aim.sub(head).applyQuaternion(rotate('head', headBind, new Quaternion().slerp(turn, 0.68))).add(head)
  for (const eye of eyes) {
    const ray = aim.clone().sub(eye.centre).normalize()
    const look = new Quaternion().setFromUnitVectors(eye.axis, ray)
    rotate(eye.name, eye.bind, new Quaternion().rotateTowards(look, 0.44))
  }
}
