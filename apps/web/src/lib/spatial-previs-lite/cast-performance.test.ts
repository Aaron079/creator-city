import { dialogueAngle } from './dialogue'
import test from 'node:test'
import assert from 'node:assert/strict'
import { activeLine, prepareCast, sampleCast } from './cast-performance'
import { ensembleRehearsal } from './ensemble-scene'
import { interactionRehearsal, sampleEnsemble } from './interaction'
import { createDefaultSpatialPrevis } from './state'
import { inspectBlocking } from './director-review'

const base = createDefaultSpatialPrevis('stage')

test('a direct seek restores the active performer, jaw and gaze without advancing other tracks', () => {
  const take = ensembleRehearsal(base)
  const routes = prepareCast(take)
  const seek = (time: number) => sampleCast(routes, time, undefined, take.lines)
  const sample = seek(9.85)
  assert.equal(sample.speaker, 'third')
  assert.deepEqual(sample.players.map(p => !!p.performance.pose.joints.jaw?.[0]), [false, false, true])
  assert.ok(sample.players[0]!.performance.pose.joints['eye.L'])
  assert.equal(seek(14).speaker, undefined)
  assert.equal(activeLine(take.lines, 6.19), undefined)
  assert.equal(seek(7.9).speaker, 'actor')
  assert.deepEqual(seek(9.85), sample)
})

test('hand contact and props in a two-person take are unchanged', () => {
  const take = interactionRehearsal(base, 'carry')
  const routes = prepareCast(take)
  const old = sampleEnsemble(routes[0]!.route, routes[1]!.route, 5, take.interaction)
  const frame = sampleCast(routes, 5, take.interaction)
  assert.deepEqual(frame.players.map(p => p.performance), [old.actor, old.partner])
  assert.deepEqual(frame.prop, old.prop)
})

test('review follows intentional singles and still checks all bodies on a wide shot', () => {
  const take = ensembleRehearsal(base)
  assert.deepEqual(inspectBlocking(take, 24), [])
  take.camera.keyframes.forEach(k => { k.focus = 'all' })
  assert.ok(inspectBlocking(take).some(i => i.label.includes('演员 C · 人物中心出画')))
})

test('changing a single to an A/B reverse replaces the reviewed subject and keeps all tracks', () => {
  const take = ensembleRehearsal(base)
  const shot = take.camera.keyframes[3]!
  const reverse = dialogueAngle(take, shot.id, 'overB')
  assert.equal(reverse.camera.keyframes[3]!.focus, 'actor')
  assert.equal(reverse.third, take.third)
  assert.equal(shot.focus, 'third')
})
