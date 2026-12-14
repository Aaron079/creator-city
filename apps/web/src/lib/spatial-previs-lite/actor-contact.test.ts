import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Euler, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { actorMotionJointNameForRigBone, sampleActorPose } from './actor-motion'
import { buildActorRoute } from './actor-routing'
import { sampleActorPerformance } from './actor-performance'
import { createDefaultSpatialPrevis } from './state'
import { createGroundSampler } from './actor-contact'
import { SOFA, ACTOR_SOFA_SEAT_POSITION } from './room-layout'

test('ground probes match the rendered skin and seated body clears the cushion', async () => {
  const bytes = readFileSync(new URL('../../../public/assets/spatial-previs/adult-male-rigged.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  const meshes: SkinnedMesh[] = []
  scene.traverse(node => { if ((node as SkinnedMesh).isSkinnedMesh) meshes.push(node as SkinnedMesh) })
  const mesh = meshes.find(node => node.geometry.getAttribute('position').count > 10000)!
  const bones = mesh.skeleton.bones.map((bone: Bone) => ({
    bone, name: actorMotionJointNameForRigBone(bone.name), position: bone.position.clone(), rotation: bone.quaternion.clone(),
  }))
  const ground = createGroundSampler(mesh)
  const vertex = new Vector3()
  const frames = createDefaultSpatialPrevis('contact').actor.keyframes
  const route = buildActorRoute([frames[0]!, { ...frames[1]!, actionClipId: 'sit-down', position: ACTOR_SOFA_SEAT_POSITION }, frames[2]!])
  for (const action of ['idle', 'sit-down', 'kneel', 'walk-cycle', 'dance', 'combat', 'takeoff', 'approach'] as const) {
    for (let step = 0; step <= 12; step++) {
      // Heel contact during the slow approach previously exceeded the 1 mm rendering offset.
      const pose = action === 'approach'
        ? sampleActorPerformance(route, (72 + step) / 24).pose
        : sampleActorPose(action, step / 12, step / 12)
      for (const { bone, name, position, rotation } of bones) {
        bone.quaternion.copy(rotation)
        if (name === 'root') bone.position.copy(position).add(new Vector3(...pose.rootOffset))
        if (pose.joints[name]) bone.quaternion.multiply(new Quaternion().setFromEuler(new Euler(...pose.joints[name])))
      }
      scene.updateMatrixWorld(true)
      const base = ground()
      let floor = Infinity, seat = Infinity
      for (let i = 0; i < mesh.geometry.attributes.position!.count; ++i) {
        mesh.getVertexPosition(i, vertex)
        floor = Math.min(floor, vertex.y - base)
        if (action === 'sit-down' && vertex.z + ACTOR_SOFA_SEAT_POSITION.z < SOFA.frontZ) seat = Math.min(seat, vertex.y - base)
      }
      if (action === 'approach') assert.ok(floor >= -0.001, 'heel under floor at frame ' + (72 + step))
      assert.ok(Math.abs(floor) <= 0.004, `${action} step ${step} ground error ${floor}m`)
      assert.ok(seat >= SOFA.seatHeight - 0.005, `${action} step ${step} sinks into the seat at ${seat}m`)
      if (action === 'sit-down' && step === 12) assert.ok(seat <= SOFA.seatHeight + 0.008)
    }
  }
})
