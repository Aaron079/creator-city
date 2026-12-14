import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Euler, Quaternion, Vector3, type Object3D, type SkinnedMesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { actorMotionJointNameForRigBone, sampleActorPose } from './actor-motion'
import { embracePose, reachPalm } from './actor-arms'

test('the skinned adult rig reaches its palm targets without sliding the feet or dislocating an elbow', async () => {
  const bytes = readFileSync(new URL('../../../public/assets/spatial-previs/adult-male-rigged.glb', import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  const bones = new Map<string, { node: Object3D; bind: Quaternion }>()
  const meshes: SkinnedMesh[] = []
  scene.traverse(node => {
    bones.set(actorMotionJointNameForRigBone(node.name), { node, bind: node.quaternion.clone() })
    if ((node as SkinnedMesh).isSkinnedMesh) meshes.push(node as SkinnedMesh)
  })
  const body = meshes.find(mesh => mesh.geometry.getAttribute('position').count > 10000)!
  const at = (key: string) => bones.get(key)!.node.getWorldPosition(new Vector3())
  const idle = sampleActorPose('idle', 0, 0)
  for (const [grip, x, y, z] of [
    ['shake', 0.031, 1.196, 0.48], ['shake', 0.031, 1.144, 0.48],
    ['carry', 0.14, 1.07, 0.36], ['carry', 0.14, 0.98, 0.275],
    ['embrace', 0.195, 1.42, 0.513],
  ] as const) {
    for (const side of ['L', 'R'] as const) {
      const target = grip === 'embrace' && side === 'R' ? new Vector3(-0.13, 1.215, 0.561) : new Vector3(side === 'L' ? x : -x, y, z)
      const joint = (name: string) => at(name + '.' + side)
      let last: Vector3 | undefined
      for (let step = 0; step <= 24; step++) {
        const pose = structuredClone(idle)
        if (grip === 'embrace') embracePose(pose, step / 24)
        else reachPalm(pose, side, target, grip, step / 24)
        if (!step) assert.deepEqual(pose, idle)
        for (const [key, { node, bind }] of bones) {
          node.quaternion.copy(bind)
          if (pose.joints[key]) node.quaternion.multiply(new Quaternion().setFromEuler(new Euler(...pose.joints[key])))
        }
        scene.updateMatrixWorld(true)
        const elbow = joint('lowerarm01'), wrist = joint('wrist')
        const palm = joint('finger3-1').lerp(joint('finger4-1'), 0.5).lerp(wrist, 0.35)
        assert.ok(Math.abs(elbow.distanceTo(joint('upperarm01')) - 0.26) < 0.001)
        assert.ok(Math.abs(wrist.distanceTo(elbow) - 0.275) < 0.001)
        assert.ok(!last || palm.distanceTo(last) < 0.09)
        assert.ok(Math.abs(joint('foot').y - 0.074) < 0.001)
        last = palm
      }
      assert.ok(last && last.distanceTo(target) < 0.001, grip + ' ' + side + ' missed the target')
      if (grip === 'shake') {
        const thumb = bones.get('finger1-3.' + side)!.node
        assert.ok(joint('finger1-3').y > joint('finger2-1').y)
        assert.ok(thumb.localToWorld(new Vector3(0, 0.019, 0)).y < joint('finger1-3').y, 'thumb tip must curl down')
        assert.ok(joint('finger2-3').y - joint('finger5-3').y < 0.066, 'close fingers before gripping')
      }
      if (grip === 'embrace') assert.ok(Math.abs(at('head').x) > 0.1)
      if (grip === 'carry') {
        // Include the fleshy base of the thumb and fingertips, not just the joints.
        const centre = new Vector3(target.x, target.y + 0.09, z === 0.275 ? 0.34 : 0.5)
        const v = new Vector3()
        let clearance = Infinity
        for (let i = 0; i < body.geometry.getAttribute('position').count; i++) {
          body.getVertexPosition(i, v).sub(centre)
          clearance = Math.min(clearance, Math.max(Math.abs(v.x) - 0.08, Math.abs(v.y) - 0.06, Math.abs(v.z) - 0.11))
        }
        assert.ok(clearance >= 0 && clearance < 0.002, side + ' hand must support the box without entering it')
      }
    }
  }
})
