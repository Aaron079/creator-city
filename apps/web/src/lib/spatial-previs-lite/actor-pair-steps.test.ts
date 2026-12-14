import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Euler, Quaternion, Vector3, type SkinnedMesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { actorMotionJointNameForRigBone } from './actor-motion'
import { buildActorRoute } from './actor-routing'
import { interactionRehearsal, sampleEnsemble } from './interaction'
import { createDefaultSpatialPrevis } from './state'

test('paired approaches and retreats keep a planted foot including the first and last step', async () => {
  const data = readFileSync(new URL('../../../public/assets/spatial-previs/adult-male-rigged.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '')
  const body = scene.getObjectByName('base') as SkinnedMesh
  const bones = body.skeleton.bones.map(bone => ({
    bone, name: actorMotionJointNameForRigBone(bone.name), rotation: bone.quaternion.clone(), position: bone.position.clone(),
  }))
  const feet = bones.filter(({ name }) => name === 'foot.L' || name === 'foot.R')
  assert.equal(feet.length, 2)
  for (const kind of ['shake', 'carry', 'embrace'] as const) {
    const take = interactionRehearsal(createDefaultSpatialPrevis('pair'), kind)
    const a = buildActorRoute(take.actor.keyframes), b = buildActorRoute(take.partner!.keyframes)
    const lifted = new Set<number>()
    let previous: Vector3[] = []
    for (let f = 0; f <= 240; f++) {
      const { actor: { pose, frame } } = sampleEnsemble(a, b, f / 24, take.interaction)
      for (const { bone, name, rotation, position } of bones) {
        bone.quaternion.copy(rotation)
        if (name === 'root') bone.position.copy(position).add(new Vector3(...pose.rootOffset))
        if (pose.joints[name]) bone.quaternion.multiply(new Quaternion().setFromEuler(new Euler(...pose.joints[name])))
      }
      scene.updateMatrixWorld(true)
      const current = feet.map(({ bone }) => bone.getWorldPosition(new Vector3())
        .applyAxisAngle(new Vector3(0, 1, 0), frame.headingDeg * Math.PI / 180).add(frame.position))
      const support = current[0]!.y < current[1]!.y ? 0 : 1
      if (current[1 - support]!.y - current[support]!.y > 0.035) lifted.add(1 - support)
      if (f) {
        const drift = current.map((p, i) => Math.hypot(p.x - previous[i]!.x, p.z - previous[i]!.z))
        assert.ok(Math.min(...drift) < 0.004, kind + ' both feet skid at frame ' + f)
      }
      previous = current
    }
    assert.equal(lifted.size, 2)
  }
})

test('an intermediate collinear routing point does not disable foot planting', () => {
  const state = interactionRehearsal(createDefaultSpatialPrevis('pair'), 'shake')
  const a = buildActorRoute(state.actor.keyframes), b = buildActorRoute(state.partner!.keyframes)
  const before = sampleEnsemble(a, b, 1.1, state.interaction)
  const points = a.segments[0]!.points
  const half = a.segments[0]!.totalLength / 2
  a.segments[0]!.lengths = [half, half]
  points.splice(1, 0, new Vector3().copy(points[0]!).lerp(points[1]!, 0.5))
  assert.deepEqual(sampleEnsemble(a, b, 1.1, state.interaction), before)
})
