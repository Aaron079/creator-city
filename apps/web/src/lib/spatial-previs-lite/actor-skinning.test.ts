import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { actorMotionJointNameForRigBone, blendActorPoses, movingTransitionFloorLift, sampleActorPose } from './actor-motion'

const glb = readFileSync(new URL('../../../public/assets/spatial-previs/adult-male-rigged.glb', import.meta.url))
let json: any
let binary: Buffer | undefined
for (let offset = 12; offset < glb.length;) {
  const chunkLength = glb.readUInt32LE(offset)
  const chunkType = glb.readUInt32LE(offset + 4)
  const chunk = glb.subarray(offset + 8, offset + 8 + chunkLength)
  if (chunkType === 0x4e4f534a) json = JSON.parse(chunk.toString())
  if (chunkType === 0x004e4942) binary = chunk
  offset += chunkLength + 8
}
assert.ok(binary)

function accessor(index: number) {
  const item = json.accessors[index]
  const view = json.bufferViews[item.bufferView]
  const offset = (view.byteOffset ?? 0) + (item.byteOffset ?? 0)
  const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[item.type as 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4']
  if (item.componentType === 5126) return new Float32Array(binary!.buffer, binary!.byteOffset + offset, item.count * size)
  if (item.componentType === 5123) return new Uint16Array(binary!.buffer, binary!.byteOffset + offset, item.count * size)
  return new Uint8Array(binary!.buffer, binary!.byteOffset + offset, item.count * size)
}

const parents = new Map<number, number>()
json.nodes.forEach((node: { children?: number[] }, index: number) => node.children?.forEach((child) => parents.set(child, index)))
const skin = json.skins[0]
const inverseBindMatrices = accessor(skin.inverseBindMatrices) as Float32Array
const meshIndex = json.nodes.findIndex((node: { name: string }) => node.name === 'base_male_body')

function minSkinnedHeight(pose: ReturnType<typeof sampleActorPose>): number {
  const worldCache = new Map<number, Matrix4>()
  function worldMatrix(index: number): Matrix4 {
    const cached = worldCache.get(index)
    if (cached) return cached
    const node = json.nodes[index]
    const position = new Vector3(...(node.translation ?? [0, 0, 0]))
    const rotation = new Quaternion(...(node.rotation ?? [0, 0, 0, 1]))
    const scale = new Vector3(...(node.scale ?? [1, 1, 1]))
    if (node.name === 'root') position.add(new Vector3(...pose.rootOffset))
    const joint = pose.joints[actorMotionJointNameForRigBone(node.name)]
    if (joint) rotation.multiply(new Quaternion().setFromEuler(new Euler(...joint)))
    const local = new Matrix4().compose(position, rotation, scale)
    const parent = parents.get(index)
    const world = parent === undefined ? local : worldMatrix(parent).clone().multiply(local)
    worldCache.set(index, world)
    return world
  }

  const meshInverse = worldMatrix(meshIndex).invert()
  const jointMatrices = skin.joints.map((nodeIndex: number, index: number) =>
    meshInverse.clone().multiply(worldMatrix(nodeIndex)).multiply(new Matrix4().fromArray(Array.from(inverseBindMatrices.slice(index * 16, index * 16 + 16)))),
  )
  let minY = Number.POSITIVE_INFINITY
  for (const mesh of json.meshes.filter((item: { name: string }) => item.name === 'base')) {
    for (const primitive of mesh.primitives) {
      const positions = accessor(primitive.attributes.POSITION) as Float32Array
      const joints = accessor(primitive.attributes.JOINTS_0)
      const weights = accessor(primitive.attributes.WEIGHTS_0) as Float32Array
      for (let index = 0; index < positions.length / 3; index += 1) {
        const vertex = new Vector3(positions[index * 3]!, positions[index * 3 + 1]!, positions[index * 3 + 2]!)
        let height = 0
        for (let influence = 0; influence < 4; influence += 1) {
          const weight = weights[index * 4 + influence]!
          if (weight) height += vertex.clone().applyMatrix4(jointMatrices[joints[index * 4 + influence]!]!).y * weight
        }
        minY = Math.min(minY, height + pose.rootLift)
      }
    }
  }
  return minY
}

test('skinned body geometry stays above the floor throughout procedural actions', () => {
  const samples: Array<[string, number, number]> = [
    ...Array.from({ length: 11 }, (_, index) => ['walk-cycle', 1, index / 10] as [string, number, number]),
    ...[0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].flatMap((progress) => [
      ['sit-down', progress, progress] as [string, number, number],
      ['kneel', progress, progress] as [string, number, number],
    ]),
    ...[0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((progress) => ['takeoff', progress, progress] as [string, number, number]),
    ...Array.from({ length: 11 }, (_, index) => ['dance', 1, index / 10] as [string, number, number]),
  ]
  const penetrating = samples.flatMap(([action, progress, phase]) => {
    const minY = minSkinnedHeight(sampleActorPose(action as Parameters<typeof sampleActorPose>[0], progress, phase))
    return minY < -0.01 ? [`${action}@${progress.toFixed(1)}:${minY.toFixed(3)}m`] : []
  })

  assert.deepEqual(penetrating, [])
})

test('skinned body stays above the floor while crossfading between locomotion and grounded poses', () => {
  const transitions: Array<[string, string]> = [
    ['walk-cycle', 'combat'],
    ['combat', 'dance'],
    ['dance', 'walk-cycle'],
  ]
  const penetrating = transitions.flatMap(([fromAction, toAction]) =>
    [0, 0.25, 0.5, 0.75].flatMap((phase) => Array.from({ length: 11 }, (_, index) => {
      const amount = index / 10
      const pose = blendActorPoses(
        sampleActorPose(fromAction as Parameters<typeof sampleActorPose>[0], 0.8, phase),
        sampleActorPose(toAction as Parameters<typeof sampleActorPose>[0], 0.2, (phase + 0.4) % 1),
        amount,
      )
      pose.rootLift += movingTransitionFloorLift(fromAction as Parameters<typeof sampleActorPose>[0], toAction as Parameters<typeof sampleActorPose>[0], amount)
      const minY = minSkinnedHeight(pose)
      return minY < -0.01 ? `${fromAction}->${toAction}@${phase.toFixed(2)}/${amount.toFixed(1)}:${minY.toFixed(3)}m` : null
    })).filter((result): result is string => result !== null),
  )

  assert.deepEqual(penetrating, [])
})
