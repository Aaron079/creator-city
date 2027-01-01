import test from 'node:test'
import assert from 'node:assert/strict'
import { clothTrack } from './transfer-cloth'
import { dancerRest } from './transfer-figure'

test('studio cloth responds independently to a bent knee and an overhead arm', () => {
  const pose=dancerRest()
  pose[27]!.copy(pose[25]!)
  pose[27]!.z-=1
  pose[14]!.copy(pose[12]!)
  pose[14]!.y+=.7
  const [left,right]=clothTrack([pose])[0]!
  assert.ok(left!.z>.45 && left!.w<.02)
  assert.ok(right!.z<.01 && right!.w>.99)
})

test('seeking never feeds motion back into the cloth, and trailing hems settle', () => {
  const rest=dancerRest(), step=dancerRest()
  step[27]!.x+=.8
  const take=[rest,...Array(35).fill(step)]
  const snapshot=structuredClone(take)
  const frames=clothTrack(take)
  const lag=frames[1]![0]!.x
  assert.ok(lag<0 && lag>-.05)
  assert.ok(Math.abs(frames.at(-1)![0]!.x)<.00005)
  assert.equal(frames[1]![1]!.x,0)
  assert.deepEqual(clothTrack(take),frames)
  assert.deepEqual(structuredClone(take),snapshot)
})

test('translating the stage cannot pull the cloth off a stationary actor', () => {
  const p=dancerRest()
  const moved=p.map(v=>v.clone().addScalar(5))
  const frames=clothTrack([p,moved])
  for(const side of frames[1]!) assert.ok(Math.hypot(side.x,side.y)<1e-10)
})
