import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Euler, Quaternion, Vector3, type SkinnedMesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { actorMotionJointNameForRigBone, sampleActorPose, type ActorPose } from './actor-motion'
import { directGaze, gazeWeight, prepareEyes } from './actor-gaze'
import { buildActorRoute } from './actor-routing'

test('a gaze change eases into the mark and scrubbing resolves the same weight', () => {
  const mark = { position: { x: 0, y: 0, z: 0 }, headingDeg: 45, actionClipId: 'idle' }
  const route = buildActorRoute([
    { ...mark, id: 'a', timeSec: 0 },
    { ...mark, id: 'b', timeSec: 2, lookAtPartner: true },
    { ...mark, id: 'c', timeSec: 4 },
  ])
  assert.equal(gazeWeight(route, 2), 1)
  assert.equal(gazeWeight(route, 4), 0)
  assert.equal(gazeWeight(route, 0), 0)
  let previous = 0
  for (let i = 1; i <= 4 * 24; i++) {
    const weight = gazeWeight(route, i / 24)
    assert.ok(Math.abs(weight - previous) <= 0.12)
    assert.ok(i <= 48 ? weight >= previous : weight <= previous)
    previous = weight
  }
  assert.equal(gazeWeight(route, 2), 1)
})

test('gaze keeps existing performance, weight zero is inert and rear targets do not twist the neck', () => {
  const pose = sampleActorPose('nod', 0.5, 0.5)
  const original = structuredClone(pose)
  directGaze(pose, { x: 1, y: 1, z: 1 }, 0)
  directGaze(pose, { x: 0, y: 1, z: -2 }, 1)
  assert.deepEqual(pose, original)
  directGaze(pose, { x: 0, y: 1.676, z: 1 }, 1)
  // Keep the head dip even when the eyes compensate for the torso bow.
  assert.ok(pose.joints.head![0] > original.joints.head![0] * 0.85)
  for (const [joint, angles] of Object.entries(original.joints)) {
    if (joint !== 'head' && joint !== 'neck03') assert.deepEqual(pose.joints[joint], angles)
  }
  assert.deepEqual(pose.rootOffset, original.rootOffset)
  assert.equal(pose.rootLift, original.rootLift)
})

test('both skinned corneas face a shared target with independent convergence and bounded turns', async () => {
  const data = readFileSync(new URL('../../../public/assets/spatial-previs/adult-male-rigged.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '')
  const eye = scene.getObjectByName('base_male_bodyhigh-poly') as SkinnedMesh
  const body = scene.getObjectByName('base') as SkinnedMesh
  const shared = eye.geometry
  assert.ok(!prepareEyes(body))
  assert.ok(prepareEyes(eye))
  assert.notEqual(eye.geometry, shared)
  assert.equal(shared.getAttribute('color'), undefined)
  const bones = eye.skeleton.bones.map(bone => ({
    bone, name: actorMotionJointNameForRigBone(bone.name), bind: bone.quaternion.clone(), position: bone.position.clone(),
  }))
  const apply = (pose: ActorPose) => {
    for (const { bone, name, bind, position } of bones) {
      bone.quaternion.copy(bind)
      if (name === 'root') bone.position.copy(position).add(new Vector3(...pose.rootOffset))
      if (pose.joints[name]) bone.quaternion.multiply(new Quaternion().setFromEuler(new Euler(...pose.joints[name])))
    }
    scene.updateMatrixWorld(true)
  }
  const p = shared.getAttribute('position')
  const eyes = ['L', 'R'].map((side, index) => {
    const bone = bones.find(b => b.name === 'eye.' + side)!.bone
    let tip = -1
    for (let i = 0; i < p.count; i++) {
      if ((p.getX(i) > 0) !== (index === 0)) continue
      if (tip < 0 || p.getZ(i) > p.getZ(tip)) tip = i
    }
    assert.ok(eye.geometry.getAttribute('color').getX(tip) < 0.2)
    return { bone, tip }
  })
  const head = bones.find(b => b.name === 'head')!.bone
  const rest = head.getWorldQuaternion(new Quaternion()).invert()
  for (const [action, target] of [
    ['idle', new Vector3(0, 1.676, 1)], ['idle', new Vector3(-1, 1.5, 1)],
    ['idle', new Vector3(1, 1.8, 1)], ['idle', new Vector3(0, 1.12, 0.62)],
    ['gesture', new Vector3(0.3, 1.676, 1)], ['nod', new Vector3(0, 1.676, 1)],
    ['sit-down', new Vector3(0, 1.676, 1)],
  ] as const) {
    const pose = sampleActorPose(action, 0.5, 0)
    directGaze(pose, target, 1)
    apply(pose)
    for (const { bone, tip } of eyes) {
      const pivot = bone.getWorldPosition(new Vector3())
      const ray = eye.getVertexPosition(tip, new Vector3()).sub(pivot)
      const error = ray.angleTo(target.clone().sub(pivot))
      assert.ok(error < 0.025, action + ' cornea misses ' + target.toArray() + ' by ' + error)
    }
  }
  let previous = 0
  for (const weight of [0.1, 0.3, 0.6, 1]) {
    const pose = sampleActorPose('idle', 0, 0)
    directGaze(pose, { x: 10, y: 1.676, z: 0.45 }, weight)
    apply(pose)
    const turn = head.getWorldQuaternion(new Quaternion()).multiply(rest)
    const forward = new Vector3(0, 0, 1).applyQuaternion(turn)
    assert.ok(forward.x > previous && forward.x < 0.8)
    previous = forward.x
  }
})
