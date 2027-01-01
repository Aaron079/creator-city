import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { neutralBones, sampleTemplate } from './transfer-neutral'
import { skinTrack } from './transfer-render'
import { chains } from './transfer-template'

const bind=()=>{
  const rest=Array.from({length:38},()=>new Vector3())
  neutralBones(rest)
  return rest
}

test('registered bind neutralizes the hip, raised shoulder and pointed foot before capture',()=>{
  const rest=bind()
  for(const i of [7,11,13,15,17,23,25,27,31]){
    const p=rest[i]!.clone()
    p.x*=-1
    assert.ok(p.distanceTo(rest[i+1]!)<1e-9)
  }
  for(const [x,y,u,v] of [[0,-221,541,159],[-93,0,511,400],[-305,0,301,370],[-129,956,468,1244]] as const){
    const p=sampleTemplate(x,y,new Vector3())
    assert.ok(p.distanceTo(new Vector3(u,v,0))<12)
    assert.ok(p.equals(sampleTemplate(-x,y,new Vector3())))
  }
})

test('folded elbow crosses the rotation singularity without a wrist roll flip or a change in reach',()=>{
  const rest=bind()
  const take=Array.from({length:33},(_,i)=>{
    const p=rest.map(v=>v.clone())
    const direction=new Vector3(-1,.001,(i-16)*.03).normalize()
    for(const a of [13,15]){
      p[a+2]!.copy(p[a]!).addScaledVector(direction,rest[a]!.distanceTo(rest[a+2]!))
    }
    return p
  })
  const track=skinTrack(rest,take)
  const reverse=skinTrack(rest,take.slice().reverse())
  for(const [i,p] of take.entries()){
    const pose=track.get(p)!
    for(const j of [6,7]){
      const [a,b]=chains[j]!
      const {turn}=pose[j]!
      const end=rest[b]!.clone().sub(rest[a]!).applyQuaternion(turn).add(p[a]!)
      assert.ok(end.distanceTo(p[b]!)<1e-7)
      if(i)assert.ok(turn.angleTo(track.get(take[i-1]!)![j]!.turn)<.9)
      assert.ok(turn.angleTo(reverse.get(p)![j]!.turn)<1e-6)
    }
  }
})
