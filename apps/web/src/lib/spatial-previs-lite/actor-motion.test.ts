import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Euler, Quaternion, Vector3 } from 'three'
import { buildActorRoute } from './actor-routing'
import { sampleActorPerformance } from './actor-performance'
import { createDefaultSpatialPrevis } from './state'
import { actorMotionJointNameForRigBone, blendActorPoses, isActorRenderableMesh, sampleActorAction, sampleActorPose } from './actor-motion'
import { ACTOR_SOFA_SEAT_POSITION } from './room-layout'

const glb = readFileSync(new URL('../../../public/assets/spatial-previs/adult-male-rigged.glb', import.meta.url))
let glbJsonOffset = 12
let rigNodes: Array<{ name: string; translation?: number[]; rotation?: number[]; children?: number[] }> = []
while (glbJsonOffset < glb.length) {
  const chunkLength = glb.readUInt32LE(glbJsonOffset)
  const chunkType = glb.readUInt32LE(glbJsonOffset + 4)
  if (chunkType === 0x4e4f534a) {
    rigNodes = (JSON.parse(glb.subarray(glbJsonOffset + 8, glbJsonOffset + 8 + chunkLength).toString()) as { nodes: typeof rigNodes }).nodes
    break
  }
  glbJsonOffset += chunkLength + 8
}
const parentByName = Object.fromEntries(rigNodes.flatMap((node) => (node.children ?? []).map((child) => [rigNodes[child]!.name, node.name])))

function worldBonePosition(name: string, pose: ReturnType<typeof sampleActorPose>): Vector3 {
  const chain = []
  for (let current: string | undefined = name; current; current = parentByName[current]) {
    const node = rigNodes.find((item) => item.name === current)
    if (node) chain.unshift(node)
  }
  const position = new Vector3()
  const rotation = new Quaternion()
  for (const node of chain) {
    const localPosition = new Vector3(...(node.translation ?? [0, 0, 0]))
    if (node.name === 'root') localPosition.add(new Vector3(...pose.rootOffset))
    position.add(localPosition.applyQuaternion(rotation))
    const localRotation = new Quaternion(...(node.rotation ?? [0, 0, 0, 1]))
    const joint = pose.joints[node.name]
    if (joint) localRotation.multiply(new Quaternion().setFromEuler(new Euler(...joint)))
    rotation.multiply(localRotation)
  }
  return position
}

test('samples the action attached to the active actor segment only', () => {
  const state = createDefaultSpatialPrevis('project-1')
  const frames = state.actor.keyframes.map((frame) => ({ ...frame }))
  frames[0]!.actionClipId = 'walk-cycle'
  frames[1]!.actionClipId = 'sit-down'

  assert.deepEqual(sampleActorAction(frames, 0), { action: 'walk-cycle', progress: 0, phase: 0.25 })
  assert.deepEqual(sampleActorAction(frames, 3), { action: 'walk-cycle', progress: 0.5, phase: 0.25 })
  assert.deepEqual(sampleActorAction(frames, 9), { action: 'sit-down', progress: 1, phase: 1 })
})

test('maps runtime rig bone side suffixes to procedural pose joint names', () => {
  assert.equal(actorMotionJointNameForRigBone('upperleg01L'), 'upperleg01.L')
  assert.equal(actorMotionJointNameForRigBone('shoulder01R'), 'shoulder01.R')
  assert.equal(actorMotionJointNameForRigBone('upperleg01.L'), 'upperleg01.L')
  assert.equal(actorMotionJointNameForRigBone('root'), 'root')
})

test('every procedural walk joint resolves to an actual rig bone', () => {
  const rigBoneNames = new Set(rigNodes.map((node) => node.name))
  for (const name of Object.keys(sampleActorPose('walk-cycle', 0.5, 0.25).joints)) {
    assert.ok(rigBoneNames.has(name), `missing rig bone ${name}`)
    assert.equal(actorMotionJointNameForRigBone(name), name)
  }
})

test('keeps all non-high-poly character meshes visible', () => {
  assert.equal(isActorRenderableMesh('base_male_body'), true)
  assert.equal(isActorRenderableMesh('male_hair'), true)
  assert.equal(isActorRenderableMesh('base_male_body.high-poly'), false)
})

test('static sitting and kneeling poses reach their full pose at the keyframe time', () => {
  const frames = [
    { id: 'stand', timeSec: 0, position: { x: 0, y: 0, z: 0 }, headingDeg: 0, actionClipId: null },
    { id: 'sit', timeSec: 6, position: { x: -2.75, y: 0, z: -0.15 }, headingDeg: 0, actionClipId: 'sit-down' },
    { id: 'kneel', timeSec: 12, position: { x: 1, y: 0, z: 1 }, headingDeg: 0, actionClipId: 'kneel' },
  ]

  assert.deepEqual(sampleActorAction(frames, 6), { action: 'sit-down', progress: 1, phase: 1 })
  assert.deepEqual(sampleActorAction(frames, 12), { action: 'kneel', progress: 1, phase: 1 })
})

test('transitions into a sitting pose during the final 1.4 seconds before its keyframe', () => {
  const frames = [
    { id: 'stand', timeSec: 0, position: { x: 0, y: 0, z: 0 }, headingDeg: 0, actionClipId: 'walk-cycle' },
    { id: 'sit', timeSec: 6, position: { x: -2.75, y: 0, z: -0.15 }, headingDeg: 0, actionClipId: 'sit-down' },
  ]

  assert.deepEqual(sampleActorAction(frames, 4.6), { action: 'sit-down', progress: 0, phase: 0 })
  assert.deepEqual(sampleActorAction(frames, 5.3), { action: 'sit-down', progress: 0.5, phase: 0.5 })
  assert.deepEqual(sampleActorAction(frames, 6), { action: 'sit-down', progress: 1, phase: 1 })
})

test('crossfades between moving actions during the final 1.4 seconds before a keyframe', () => {
  const frames = [
    { id: 'walk', timeSec: 0, position: { x: 0, y: 0, z: 0 }, headingDeg: 0, actionClipId: 'walk-cycle' },
    { id: 'combat', timeSec: 6, position: { x: 2, y: 0, z: 0 }, headingDeg: 0, actionClipId: 'combat' },
  ]

  const transition = sampleActorAction(frames, 5.3, 1.1)

  assert.ok(transition.transition)
  assert.equal(transition.transition.fromAction, 'walk-cycle')
  assert.equal(transition.transition.amount, 0.5)
  assert.equal(transition.transition.fromProgress, 5.3 / 6)
  assert.ok(Math.abs(transition.transition.fromPhase - 0.096153846) < 1e-8)
  const blended = blendActorPoses(
    sampleActorPose(transition.transition.fromAction, transition.transition.fromProgress, transition.transition.fromPhase),
    sampleActorPose(transition.action, transition.progress, transition.phase),
    transition.transition.amount,
  )
  const walkingArm = sampleActorPose('walk-cycle', 5.3 / 6, 0.09615384615384615).joints['upperarm01.L']
  const combatArm = sampleActorPose('combat', 0, 1 - 0.7 * 0.35).joints['upperarm01.L']
  assert.ok(Math.abs(blended.joints['upperarm01.L']![0] - (walkingArm![0] + combatArm![0]) / 2) < 1e-8)
})

test('moving action crossfades land on the exact pose at the destination keyframe', () => {
  for (const action of ['walk-cycle', 'combat', 'dance', 'takeoff'] as const) {
    const sourceAction = action === 'walk-cycle' ? 'combat' : 'walk-cycle'
    const frames = [
      { id: 'source', timeSec: 0, position: { x: 0, y: 0, z: 0 }, headingDeg: 0, actionClipId: sourceAction },
      { id: 'destination', timeSec: 6, position: { x: 2, y: 0, z: 0 }, headingDeg: 0, actionClipId: action },
    ]
    const justBefore = sampleActorAction(frames, 5.99999, 1.3)
    const atKeyframe = sampleActorAction(frames, 6, 1.3)
    assert.equal(justBefore.action, action)
    assert.ok(justBefore.transition)
    const blended = blendActorPoses(
      sampleActorPose(justBefore.transition.fromAction, justBefore.transition.fromProgress, justBefore.transition.fromPhase),
      sampleActorPose(justBefore.action, justBefore.progress, justBefore.phase),
      justBefore.transition.amount,
    )
    const expected = sampleActorPose(atKeyframe.action, atKeyframe.progress, atKeyframe.phase)
    assert.ok(Math.abs(blended.rootLift - expected.rootLift) < 0.001, `${action} root lift`)
    assert.ok(Math.abs(blended.joints['upperleg01.L']![0] - expected.joints['upperleg01.L']![0]) < 0.001, `${action} hip angle`)
  }
})

test('locomotion phase advances continuously while pose transitions stay clamped', () => {
  const walking = [{ id: 'walk', timeSec: 0, position: { x: 0, y: 0, z: 0 }, headingDeg: 0, actionClipId: 'walk-cycle' }]
  const sitting = [{ ...walking[0]!, actionClipId: 'sit-down' }]

  assert.ok(sampleActorAction(walking, 0.5).phase > 0.4)
  assert.ok(sampleActorAction(walking, 1.1).phase < 0.4)
  assert.equal(sampleActorAction(sitting, 5).progress, 1)
})

test('walking phase follows route distance and cycles in place when the route is stationary', () => {
  const walking = [{ id: 'walk', timeSec: 0, position: { x: 0, y: 0, z: 0 }, headingDeg: 0, actionClipId: 'walk-cycle' }]

  assert.equal(sampleActorAction(walking, 0, 0).phase, 0.25)
  assert.equal(sampleActorAction(walking, 0.5, 0).phase, 0.75)
  assert.equal(sampleActorAction(walking, 3, 0.65).phase, 0.75)
  assert.equal(sampleActorAction(walking, 3, 1.3).phase, 0.25)
})

test('walking uses alternating 60 percent ground support and 40 percent swing phases', () => {
  const stance = sampleActorPose('walk-cycle', 0, 0.3)
  const swing = sampleActorPose('walk-cycle', 0, 0.8)

  assert.ok(Math.abs(stance.joints["lowerleg01.L"]?.[0] ?? 0) < Math.abs(swing.joints["lowerleg01.L"]?.[0] ?? 0))
  assert.notEqual(stance.joints["upperleg01.L"]?.[0], stance.joints["upperleg01.R"]?.[0])
})

test('walking keeps feet near the floor while adding visible weight transfer', () => {
  for (let phase = 0; phase < 1; phase += 0.05) {
    const pose = sampleActorPose('walk-cycle', 1, phase)
    for (const side of ['L', 'R']) {
      const footHeight = worldBonePosition(`foot.${side}`, pose).y + pose.rootLift
      assert.ok(footHeight >= -0.02 && footHeight <= 0.25, `${side} foot left the floor range at phase ${phase.toFixed(2)}: ${footHeight.toFixed(2)}m`)
    }
  }
  assert.ok(sampleActorPose('walk-cycle', 1, 0.25).rootLift > 0.015)
  assert.notEqual(sampleActorPose('walk-cycle', 1, 0.25).rootOffset[0], 0)
  const contact = worldBonePosition('foot.L', sampleActorPose('walk-cycle', 1, 0))
  const toeOff = worldBonePosition('foot.L', sampleActorPose('walk-cycle', 1, 0.6))
  assert.ok(contact.z - toeOff.z >= 0.65, 'support foot should travel back under the body before toe-off')
})

test('walking visibly swings both arms and alternates the knee bend', () => {
  const pose = sampleActorPose('walk-cycle', 1, 0)
  const opposite = sampleActorPose('walk-cycle', 1, 0.5)
  for (const side of ['L', 'R']) {
    const dz = (bone: string) => worldBonePosition(bone + '.' + side, pose).z - worldBonePosition(bone + '.' + side, opposite).z
    assert.ok(Math.abs(dz('wrist')) > 0.3 && dz('wrist') * dz('foot') < 0)
  }
  assert.notEqual(pose.joints['lowerleg01.L']?.[0], pose.joints['lowerleg01.R']?.[0])
})

test('walk cycle articulates the full limb chain and counters head motion', () => {
  const leftStep = sampleActorPose('walk-cycle', 1, 0.48)
  const oppositeStep = sampleActorPose('walk-cycle', 1, 0.98)
  const articulatedBones = ['upperarm02.L', 'lowerarm02.L', 'wrist.L', 'lowerleg02.L', 'foot.L', 'toe1-1.L']

  for (const bone of articulatedBones) {
    assert.ok(leftStep.joints[bone], `${bone} should be driven during a walk`)
    assert.notDeepEqual(leftStep.joints[bone], oppositeStep.joints[bone], `${bone} should change over the gait cycle`)
  }
  assert.ok(Math.abs((leftStep.joints.head?.[1] ?? 0) + (leftStep.joints.neck03?.[1] ?? 0)) < 0.02)
})

test('falls back to a safe standing pose for unsupported or absent action ids', () => {
  const state = createDefaultSpatialPrevis('project-1')
  assert.equal(sampleActorAction(state.actor.keyframes, 2).action, 'walk-cycle')
  assert.equal(sampleActorAction([{ ...state.actor.keyframes[0]!, actionClipId: 'unknown' }], 0).action, 'idle')
})

test('neutral standing lowers both wrists without extreme shoulder rotations', () => {
  const standing = sampleActorPose('idle', 1, 0)

  for (const side of ['L', 'R']) {
    const shoulder = worldBonePosition(`shoulder01.${side}`, standing)
    const wrist = worldBonePosition(`wrist.${side}`, standing)
    const arm = wrist.sub(shoulder)
    const angleFromDown = Math.acos(Math.max(-1, Math.min(1, -arm.y / arm.length()))) * 180 / Math.PI
    assert.ok(angleFromDown < 25, `${side} wrist should hang beside the torso, got ${angleFromDown.toFixed(1)} degrees from down`)
    assert.ok(Math.abs(standing.joints[`shoulder01.${side}`]?.[2] ?? 0) < 1.5, `${side} shoulder rotation should avoid extreme twisting`)
  }
})

test('sitting pose raises the pelvis onto the cushion and bends legs toward floor contact', () => {
  const sitting = sampleActorPose('sit-down', 1, 0)

  assert.ok((sitting.joints["upperleg01.L"]?.[0] ?? 0) < -0.8)
  assert.ok((sitting.joints["upperleg01.R"]?.[0] ?? 0) < -0.8)
  assert.ok((sitting.joints["lowerleg01.L"]?.[0] ?? 0) > 0.7)
  assert.ok((sitting.joints["lowerleg01.R"]?.[0] ?? 0) > 0.7)
  assert.equal(sitting.rootLift, 0)
  assert.equal(sitting.rootOffset[1], -0.4)
  assert.equal(sitting.rootOffset[2], -0.5)
  assert.ok(worldBonePosition('wrist.L', sitting).z > worldBonePosition('lowerarm01.L', sitting).z)
  assert.ok(worldBonePosition('wrist.R', sitting).z > worldBonePosition('lowerarm01.R', sitting).z)
  assert.ok(Object.hasOwn(sitting.joints, 'upperleg01.L'))
})

test('sitting pose root offset keeps the actor on the front half of the cushion', () => {
  const sitting = sampleActorPose('sit-down', 1, 0)
  const finalZ = ACTOR_SOFA_SEAT_POSITION.z + sitting.rootOffset[2]

  assert.ok(finalZ >= -0.55 && finalZ <= -0.3)
})

test('sitting pose places the rig pelvis at seat height and both feet close to the floor', () => {
  const sitting = sampleActorPose('sit-down', 1, 0)

  const pelvisHeight = worldBonePosition('pelvis.L', sitting).y
  const kneeHeight = worldBonePosition('lowerleg01.L', sitting).y
  const footHeight = worldBonePosition('foot.L', sitting).y
  const pelvis = worldBonePosition('pelvis.L', sitting)
  const knee = worldBonePosition('lowerleg01.L', sitting)
  const foot = worldBonePosition('foot.L', sitting)
  assert.ok(pelvisHeight >= 0.52 && pelvisHeight <= 0.64)
  assert.ok(kneeHeight >= 0.4 && kneeHeight <= 0.55)
  assert.ok(footHeight >= 0 && footHeight <= 0.14)
  assert.ok(ACTOR_SOFA_SEAT_POSITION.z + foot.z > -0.15, 'foot should clear the sofa front instead of being hidden inside its body')
  assert.ok(Math.abs(knee.y - pelvis.y) <= 0.12, 'thigh should stay nearly level with the seat instead of pointing down like a standing pose')
  assert.ok(Math.abs(knee.z - pelvis.z) > Math.abs(knee.y - pelvis.y) * 2.5, 'thigh should extend forward toward the knee')
})

test('kneeling pose uses one bent knee and one supporting leg', () => {
  const kneeling = sampleActorPose('kneel', 1, 0)
  const kneelingKneeHeight = worldBonePosition('lowerleg01.L', kneeling).y + kneeling.rootLift
  const supportKneeHeight = worldBonePosition('lowerleg01.R', kneeling).y + kneeling.rootLift

  assert.ok(kneelingKneeHeight <= 0.16, `one knee should remain near the floor, got ${kneelingKneeHeight.toFixed(2)}m`)
  assert.ok(supportKneeHeight >= 0.34, `the supporting leg should remain raised, got ${supportKneeHeight.toFixed(2)}m`)
  assert.ok(supportKneeHeight - kneelingKneeHeight >= 0.22, 'the pose should read as a half-kneel, not a squat')
})

test('half-kneeling pose keeps one knee near the floor while the opposite foot supports the body', () => {
  const kneeling = sampleActorPose('kneel', 1, 0)

  const kneelingKneeHeight = worldBonePosition('lowerleg01.L', kneeling).y + kneeling.rootLift
  const kneelingFootHeight = worldBonePosition('foot.L', kneeling).y + kneeling.rootLift
  const supportKneeHeight = worldBonePosition('lowerleg01.R', kneeling).y + kneeling.rootLift
  const supportFootHeight = worldBonePosition('foot.R', kneeling).y + kneeling.rootLift
  const kneelingKnee = worldBonePosition('lowerleg01.L', kneeling)
  const kneelingFoot = worldBonePosition('foot.L', kneeling)
  const supportKnee = worldBonePosition('lowerleg01.R', kneeling)
  const supportFoot = worldBonePosition('foot.R', kneeling)
  assert.ok(kneelingKneeHeight >= 0 && kneelingKneeHeight <= 0.16, `kneeling knee should remain near the floor, got ${kneelingKneeHeight.toFixed(2)}m`)
  assert.ok(kneelingFootHeight >= 0 && kneelingFootHeight <= 0.25, `kneeling ankle should remain above floor while the sole contacts, got ${kneelingFootHeight.toFixed(2)}m`)
  assert.ok(supportKneeHeight >= 0.34)
  assert.ok(supportFootHeight >= 0 && supportFootHeight <= 0.25, `support ankle should remain above floor while the sole contacts, got ${supportFootHeight.toFixed(2)}m`)
  assert.ok(kneelingFoot.z < kneelingKnee.z - 0.2, 'kneeling shin should fold behind the grounded knee')
  assert.ok(Math.abs(supportFoot.z - supportKnee.z) < 0.09, 'support shin should stay close to vertical')
  assert.ok(Math.abs(kneelingFootHeight - kneelingKneeHeight) < 0.07, 'back shin should rest along the floor')
})

test('takeoff has crouch, flight and landing phases', () => {
  const anticipation = sampleActorPose('takeoff', 0.2, 0)
  const flight = sampleActorPose('takeoff', 0.5, 0)
  const landing = sampleActorPose('takeoff', 0.9, 0)

  assert.equal(anticipation.rootLift, 0)
  assert.ok((anticipation.joints["upperleg01.L"]?.[0] ?? 0) < -0.4)
  assert.ok((anticipation.joints["lowerleg01.L"]?.[0] ?? 0) > 0.6)
  assert.ok(flight.rootLift > 0.25)
  assert.ok((flight.joints["lowerleg01.L"]?.[0] ?? 0) > 1.5)
  assert.equal(landing.rootLift, 0)
})

test('combat guard and dance motion stay grounded in natural arm ranges', () => {
  const guard = sampleActorPose('combat', 1, 0)
  const danceBeat = sampleActorPose('dance', 0.125, 0.125)

  assert.ok(Math.abs(guard.joints["upperarm01.L"]?.[1] ?? 0) > 0.3)
  assert.ok(Math.abs(guard.joints["upperarm01.R"]?.[1] ?? 0) > 0.3)
  assert.ok(Math.abs(guard.joints["upperarm01.L"]?.[2] ?? 0) > 0.3)
  assert.ok(Math.abs(guard.joints["upperarm01.R"]?.[2] ?? 0) > 0.3)
  assert.ok(Math.abs(guard.joints["shoulder01.L"]?.[2] ?? 0) < 1.8)
  assert.ok(Math.abs(guard.joints["shoulder01.R"]?.[2] ?? 0) < 1.8)
  assert.ok(Math.abs(guard.joints["upperarm01.L"]?.[2] ?? 0) < 1.5)
  assert.ok(Math.abs(guard.joints["upperarm01.R"]?.[2] ?? 0) < 1.5)
  assert.notEqual(danceBeat.joints["upperarm01.L"]?.[1], danceBeat.joints["upperarm01.R"]?.[1])
  assert.ok(Math.abs(guard.joints["lowerarm01.L"]?.[0] ?? 0) > 0.9)
  assert.ok(Math.abs(guard.joints["lowerarm01.R"]?.[0] ?? 0) > 0.9)
  assert.ok(Math.abs(danceBeat.joints["shoulder01.L"]?.[2] ?? 0) < 1.8)
  assert.ok(Math.abs(danceBeat.joints["shoulder01.R"]?.[2] ?? 0) < 1.8)
  assert.ok(Math.abs(danceBeat.joints["upperarm01.L"]?.[2] ?? 0) < 1.5)
  assert.ok(Math.abs(danceBeat.joints["upperarm01.R"]?.[2] ?? 0) < 1.5)
})

test('procedural actor actions keep shoulder and upper-arm deltas within rig-safe bounds', () => {
  for (const action of ['idle', 'walk-cycle', 'sit-down', 'kneel', 'takeoff', 'combat', 'dance'] as const) {
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const pose = sampleActorPose(action, progress, progress)
      for (const bone of ['shoulder01.L', 'shoulder01.R', 'upperarm01.L', 'upperarm01.R']) {
        for (const angle of pose.joints[bone] ?? [0, 0, 0]) {
          assert.ok(Math.abs(angle) <= 1.8, `${action} ${bone} exceeds rig-safe rotation: ${angle}`)
        }
      }
    }
  }
})

test('walk, dance and jump animate independent lower and upper body joints', () => {
  const walking = sampleActorPose('walk-cycle', 0.125, 0.125)
  const dancing = sampleActorPose('dance', 0.125, 0.125)
  const jumping = sampleActorPose('takeoff', 0.5, 0)

  assert.notDeepEqual(walking.joints["upperleg01.L"], walking.joints["upperleg01.R"])
  assert.notDeepEqual(dancing.joints["upperarm01.L"], dancing.joints["upperarm01.R"])
  assert.ok(jumping.rootLift > 0.25)
})

test('lead-in to a takeoff or walk never extrapolates a future pose', () => {
  for (const target of ['takeoff', 'walk-cycle']) {
    const { keyframes } = createDefaultSpatialPrevis('lead-in').actor
    keyframes[0]!.actionClipId = target === 'takeoff' ? 'walk-cycle' : 'idle'
    keyframes[1]!.actionClipId = target
    for (let i = -21; i <= 42; i++) {
      const sample = sampleActorAction(keyframes, 5.3 + i / 30)
      assert.ok(sample.progress >= 0 && sample.progress <= 1, `${target} progress ${sample.progress}`)
      assert.ok(sample.phase >= 0 && sample.phase <= 1, `${target} phase ${sample.phase}`)
      const pose = sampleActorPose(sample.action, sample.progress, sample.phase)
      for (const angles of Object.values(pose.joints)) assert.ok(angles.every(angle => Math.abs(angle) <= 2.5))
    }
  }
})

test('grounded gestures start with hanging arms and never reverse the knee', () => {
  for (const action of ['sit-down', 'kneel'] as const) {
    const pose = sampleActorPose(action, 0, 0)
    assert.deepEqual(pose.joints['shoulder01.L'], sampleActorPose('idle', 0, 0).joints['shoulder01.L'])
  }
  for (const action of ['dance', 'combat'] as const) {
    for (let i = 0; i < 24; ++i) {
      const pose = sampleActorPose(action, 1, i / 24)
      for (const side of ['L', 'R']) assert.ok(pose.joints[`lowerleg01.${side}`]![0] >= 0)
    }
  }
})

test('both shoulders stay outside the chest and hands stay above the cushion', () => {
  for (const action of ['idle', 'walk-cycle', 'sit-down', 'kneel', 'dance', 'combat', 'takeoff'] as const) {
    for (const side of ['L', 'R']) {
      for (let i = 0; i <= 12; i++) {
        const pose = sampleActorPose(action, i / 12, i / 12)
        const shoulder = worldBonePosition(`upperarm01.${side}`, pose)
        assert.ok(Math.abs(shoulder.x - pose.rootOffset[0]) > 0.155, `${action} collapsed shoulder ${side}`)
        if (action === 'sit-down') {
          const hand = worldBonePosition(`finger3-3.${side}`, pose)
          assert.ok(hand.y > 0.53 && Math.abs(hand.x) >= 0.06, 'hand touches cushion or crosses midline')
        }
      }
    }
  }
})

test('stance anchors each foot instead of skating laterally or along the direction of travel', () => {
  for (const side of ['L', 'R']) {
    const positions = Array.from({ length: 31 }, (_, i) => {
      const progress = 0.1 + i / 100
      const phase = progress + (side === 'R' ? 0.5 : 0)
      const ankle = worldBonePosition('foot.' + side, sampleActorPose('walk-cycle', 1, phase))
      ankle.z += progress * 1.3
      return ankle
    })
    const drift = Math.max(...positions.map(p => p.distanceTo(positions[0]!)))
    assert.ok(drift < 0.005, side + ' planted ankle drift ' + drift)
  }
})

test('feet stay apart and on their marks throughout sitting down', () => {
  for (let i = 0; i <= 48; ++i) {
    const pose = sampleActorPose('sit-down', i / 48, i / 48)
    for (const sign of [-1, 1]) {
      const side = sign === 1 ? 'L' : 'R'
      const foot = worldBonePosition('foot.' + side, pose)
      assert.ok(Math.abs(foot.z - 0.014) < 0.012 && Math.abs(foot.x - sign * 0.2025) < 0.015, 'ankle slid at frame ' + i)
      assert.ok(sign * worldBonePosition('toe1-1.' + side, pose).x > 0.07)
    }
  }
})

test('captured steps retain distinct left and right arm swings and close their loop without a snap', () => {
  const poses = Array.from({ length: 25 }, (_, i) => sampleActorPose('walk-cycle', 1, i / 24))
  const right = poses.slice(0, 24).map(p => p.joints['upperarm01.R']![0])
  const left = poses.slice(0, 24).map(p => p.joints['upperarm01.L']![0])
  assert.ok(Math.abs((Math.max(...right) - Math.min(...right)) - (Math.max(...left) - Math.min(...left))) > 0.03)
  for (const joint of ['upperarm01.L', 'lowerarm01.R', 'foot.L', 'foot.R', 'spine03', 'head']) {
    assert.ok(worldBonePosition(joint, poses[0]!).distanceTo(worldBonePosition(joint, poses[24]!)) < 0.00001)
  }
})

test('neutral pauses finish walking at the final mark without restarting the step', () => {
  const state = createDefaultSpatialPrevis('end')
  const a = state.actor.keyframes[0]!
  const b = { ...state.actor.keyframes[1]!, actionClipId: 'walk-cycle' }
  const route = buildActorRoute([a, b])
  const before = sampleActorPerformance(route, 5.999)
  const end = sampleActorPerformance(route, 6)
  assert.ok(worldBonePosition('wrist.L', before.pose).distanceTo(worldBonePosition('wrist.L', end.pose)) < 0.01)
})

test('seated fingers settle near the knees instead of hovering above them', () => {
  const pose = sampleActorPose('sit-down', 1, 1)
  for (const side of ['L', 'R']) {
    const hand = worldBonePosition('finger3-3.' + side, pose)
    const knee = worldBonePosition('lowerleg01.' + side, pose)
    assert.ok(hand.y - knee.y < 0.155 && hand.y - knee.y > 0.1)
    assert.ok(Math.abs(hand.x - knee.x) < 0.045)
  }
})

test('rest marks preserve travel direction, then turn smoothly before a change of course', () => {
  const [a, b, c] = createDefaultSpatialPrevis('pause').actor.keyframes
  for (const x of [2, -2]) {
    const stop = { ...b!, timeSec: 4, position: { x: 0, y: 0, z: 1 }, actionClipId: 'idle' }
    const route = buildActorRoute([a!, stop, { ...stop, id: 'resume', timeSec: 6 }, { ...c!, position: { x, y: 0, z: 1 } }])
    const points = (time: number) => {
      const { frame, pose } = sampleActorPerformance(route, time)
      const { x, y, z } = frame.position
      return ['foot.L', 'foot.R', 'wrist.L'].map(name => worldBonePosition(name, pose)
        .applyAxisAngle(new Vector3(0, 1, 0), frame.headingDeg * Math.PI / 180).add(new Vector3(x, y, z)))
    }
    let previous = points(4 - 1 / 24)
    for (let i = 96; i <= 145; i++) {
      const current = points(i / 24)
      current.forEach((point, index) => {
        const delta = point.distanceTo(previous[index]!)
        assert.ok(delta < 0.06, 'joint snapped ' + delta + ' m at ' + i / 24)
      })
      previous = current
    }
    assert.equal(sampleActorPerformance(route, 4.5).frame.headingDeg, 90)
    assert.equal(sampleActorPerformance(route, 6).frame.headingDeg, x > 0 ? 90 : -90)
  }
})

test('a turn at rest alternates weight and anchors both ankle and toe of the supporting foot', () => {
  const [a, b, c] = createDefaultSpatialPrevis('pivot').actor.keyframes
  const still = { ...b!, position: { x: 0, y: 0, z: 1 }, timeSec: 4, actionClipId: 'idle' }
  const resume = { ...still, timeSec: 6, id: 'resume' }
  for (const marks of [
    [a!, still, resume, { ...c!, position: a!.position }],
    [a!, still, resume, { ...c!, position: { x: 0, y: 0, z: -1 } }],
    [a!, still, resume, { ...c!, position: { x: 0, y: 0, z: 2 } }],
    [{ ...still, manualHeading: true }, { ...resume, manualHeading: true, headingDeg: 180 }],
  ]) {
    const route = buildActorRoute(marks)
    const feet = (i: number) => {
      const { pose, frame } = sampleActorPerformance(route, i / 24)
      const joint = (name: string) => worldBonePosition(name, pose).applyAxisAngle(new Vector3(0, 1, 0), frame.headingDeg * Math.PI / 180)
      return ['L', 'R'].map(side => ({ ankle: joint('foot.' + side), toe: joint('toe1-1.' + side) }))
    }
    let previous = feet(96)
    const lifted = new Set<number>()
    for (let i = 97; i <= 144; i++) {
      const current = feet(i)
      const drift = current.map(({ ankle, toe }, j) => {
        if (ankle.y - current[1 - j]!.ankle.y > 0.025) lifted.add(j)
        const slip = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z)
        return Math.max(slip(ankle, previous[j]!.ankle), slip(toe, previous[j]!.toe))
      })
      assert.ok(Math.min(...drift) < 0.004, 'both feet sliding at frame ' + i)
      previous = current
    }
    assert.equal(lifted.size, 2)
  }
})

test('one-shot cues complete before idle or another cue, including tightly spaced dialogue', () => {
  const base = createDefaultSpatialPrevis('scene').actor.keyframes[0]!
  for (const [action, next, start, end, peak] of [
    ['gesture', 'idle', 6.2, 8.4, 7.05],
    ['nod', 'gesture', 7.9, 9.6, 8.4],
    ['gesture', 'nod', 1, 1.8, 1.4],
  ] as const) {
    const frames = [
      { ...base, actionClipId: action, timeSec: start },
      { ...base, actionClipId: next, timeSec: end },
    ]
    const middle = sampleActorAction(frames, peak)
    assert.equal(middle.action, action)
    assert.equal(middle.transition, undefined)
    assert.ok(Math.abs(middle.progress - 0.5) < 1e-6)
    const tail = sampleActorAction(frames, end - 1e-5)
    assert.ok(tail.action === 'idle' || tail.progress > 0.999)
    assert.equal(sampleActorAction(frames, end).action, next)
  }
})
