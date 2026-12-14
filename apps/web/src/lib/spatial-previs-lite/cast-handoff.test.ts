import assert from 'node:assert/strict'
import test from 'node:test'
import { buildCastHandoff } from './cast-handoff'
import { buildSpatialDirectorPrompt, buildSpatialVideoDraft } from './director-instructions'
import { directorContext } from './director-plan'
import { ensembleRehearsal } from './ensemble-scene'
import { castTracks, createDefaultSpatialPrevis, type SpatialPrevisState } from './state'

function group() {
  const scene = createDefaultSpatialPrevis('private-project')
  const actor = (name: string, x: number) => ({
    id: 'private-' + name, name, keyframes: [0, 5, 7, 10].map((timeSec, i) => ({
      id: 'private-mark-' + i, timeSec, position: { x, y: 0, z: 1 }, headingDeg: 0,
      actionClipId: i === 1 ? 'nod' : 'idle',
    })),
  })
  scene.partner = actor('阿辰', -1)
  scene.third = actor('阿青', 1)
  scene.third.keyframes[1]!.lookAt = 'partner'
  scene.fourth = actor('路人', 2.5)
  scene.lines = [
    { timeSec: 1, speaker: 'actor', text: '前面一句' },
    { timeSec: 4, speaker: 'partner', text: '刚才没说完' },
    { timeSec: 6, speaker: 'third', text: '我来回答' },
    { timeSec: 10, speaker: 'fourth', text: '下一镜' },
  ]
  scene.camera.keyframes = scene.camera.keyframes.map((f,i) => ({
    ...f, timeSec: [0, 6, 10][i]!, cutToNext: true, focus: i === 0 ? 'partner' : i === 1 ? 'third' : 'fourth', focalLengthMm: [32, 45, 72][i]!,
  }))
  return scene
}

test('one cut has stable identities, timed dialogue, motion and only the cameras in its half-open interval', () => {
  const s = group()
  const before = structuredClone(s)
  const prompt = buildSpatialVideoDraft(s, 5)
  for (const word of ['青色','陶红色','蓝色','紫色','阿青','阿辰','路人','演员 C','演员 D','看向演员 B','32mm','45mm','主拍演员 C','点头','我来回答']) {
    assert.ok(prompt.includes(word), word)
  }
  assert.match(prompt, /1\.0–4\.0 秒[^\n]*演员 C[^\n]*我来回答/)
  assert.doesNotMatch(prompt, /private-|前面一句|下一镜|72mm|演员 1/)
  const full = buildSpatialDirectorPrompt('原文',s)
  assert.match(full, /原文[\s\S]*阿青[\s\S]*下一镜/)
  const shot = buildCastHandoff(s, 5)
  assert.deepEqual(shot.cast.map(item => item.track), castTracks(s))
  assert.deepEqual(shot.lines.map(line => [line.speaker,line.timeSec,line.endSec]), [['partner',0,1],['third',1,4]])
  assert.equal(shot.lines[0]!.continued, true)
  assert.equal(shot.actions.length, 120)
  assert.equal(shot.camera.length, 120)
  assert.equal(shot.actions[0]!.speaker,'partner')
  assert.equal(shot.actions[24]!.speaker,'third')
  assert.equal(shot.actions[0]!.actors[2]!.action,'nod')
  assert.equal(shot.actions[0]!.actors[2]!.lookAt,'partner')
  assert.equal(shot.camera[23]!.focus,'partner')
  assert.equal(shot.camera[24]!.focus,'third')
  assert.deepEqual(shot.camera.filter(frame => frame.cut).map(frame => frame.timeSec), [1])
  assert.equal(shot.camera.at(-1)!.focalLengthMm,45)
  assert.doesNotMatch(JSON.stringify(shot), /private-|前面一句|下一镜/)
  assert.deepEqual(s,before)
})

test('an isolated D keeps its label, tail frames hold, and expired dialogue is not replayed', () => {
  const s = group()
  delete s.partner
  delete s.third
  s.lines = [{timeSec: 7, speaker: 'fourth', text: '已经说完'}]
  const shot = buildCastHandoff(s, 11)
  assert.deepEqual(shot.cast.map(item => item.track),['actor','fourth'])
  assert.equal(shot.holdSec, 4)
  assert.deepEqual(shot.actions[23]!.actors, shot.actions[119]!.actors)
  assert.deepEqual(shot.lines, [])
  const draft = buildSpatialVideoDraft(s, 11)
  assert.match(draft,/演员 D/)
  assert.doesNotMatch(draft, /演员 B|演员 C|已经说完/)
})

test('rehearsal carries short gestures and distinguishes holding a seat from standing up', () => {
  const s = ensembleRehearsal(createDefaultSpatialPrevis('local'))
  const middle = buildSpatialVideoDraft(s, 6)
  assert.doesNotMatch(buildSpatialVideoDraft(s, 6.2), /保持末尾构图/)
  assert.match(middle, /演员 B[^\n]*抬起右手/)
  assert.match(middle, /演员 C[^\n]*点头/)
  assert.match(middle, /演员 A[^\n]*保持坐姿/)
  assert.doesNotMatch(middle, /坐下|起身/)
  assert.match(buildSpatialVideoDraft(s, 13), /演员 A[^\n]*起身/)
  const full = buildSpatialDirectorPrompt('', s)
  assert.match(full, /自然行走[\s\S]*坐下[\s\S]*保持坐姿[\s\S]*起身/)
  const shot = buildCastHandoff(s, 6)
  assert.deepEqual(shot.actions[10]!.actors.map(a => a.action), ['sit-down', 'gesture', 'idle'])
  assert.equal(shot.actions[48]!.actors[2]!.action, 'nod')
  assert.equal(shot.actions[48]!.speaker, 'actor')
  assert.equal(shot.lines.at(-1)!.continues, true)
  assert.ok(shot.actions[48]!.actors[0]!.pose.joints.jaw)
})

test('agent context anonymises four tracks and cues, retaining endpoints inside the API limit', () => {
  const s: SpatialPrevisState = group()
  for (const track of castTracks(s)) s[track]!.keyframes = Array.from({length: 60}, (_,i) => ({
    ...s[track]!.keyframes[0]!, position:{ x: -3.1415, y: 0, z: 1.8333 }, headingDeg: -103.555, timeSec:i*12/59, actionClipId:'walk-cycle',
  }))
  s.lines = Array.from({length: 50}, (_,i) => ({speaker:'third',timeSec:i*12/50,text:'好'.repeat(150)}))
  const packed = directorContext(s)
  assert.ok(packed.length <= 2000)
  assert.doesNotMatch(packed,/private-|阿青|好好|阿辰|路人/)
  const context = JSON.parse(packed)
  for (const track of castTracks(s)) assert.equal(context[track].at(-1)[0],12)
  assert.equal(context.lines[0][1], 'third')
  assert.equal(context.sampled,true)
})
