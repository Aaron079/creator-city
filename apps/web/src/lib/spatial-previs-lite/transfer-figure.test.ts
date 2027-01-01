import { alignClasp } from './transfer-weight'
import { Vector3 } from 'three'
import { moveRig } from './transfer-render'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dancerRest, halfFrames, settleShoes, stabilizeShoulders, studioGeometry } from './transfer-figure'
import { chains } from './transfer-template'

test('studio asset is a complete skinned mesh with finite normalized influences', () => {
  const bytes = readFileSync(new URL('../../../public/assets/spatial-previs/studio-dancer-v1.bin',import.meta.url))
  const geometry = studioGeometry(Uint8Array.from(bytes).buffer)
  const weights = geometry.getAttribute('weights')
  const joints = geometry.getAttribute('joints')
  assert.ok(geometry.index && geometry.index.count>300000)
  for(let i=0; i<weights.count; i++){
    assert.ok(Math.abs(weights.getX(i)+weights.getY(i)+weights.getZ(i)+weights.getW(i)-1)<1e-5)
    assert.ok(Math.max(joints.getX(i),joints.getY(i),joints.getZ(i),joints.getW(i))<chains.length)
  }
  geometry.dispose()
  assert.throws(()=>studioGeometry(new ArrayBuffer(16)))
  assert.throws(()=>studioGeometry(Uint8Array.from(bytes.subarray(0,1024)).buffer))
})

test('shoulder glitch cannot shorten the spine or drag the chest into the lifted arm', () => {
  const take=Array.from({length:15},()=>dancerRest())
  for(const j of [11,13,15,17]) take[7]![j]!.y+=.33
  stabilizeShoulders(take,dancerRest())
  const p=take[7]!
  assert.ok(Math.abs(p[11]!.y-p[12]!.y)<.09)
  assert.deepEqual(p[35],dancerRest()[35])
})

test('60 Hz surface cadence preserves source times, limb lengths and the final hold', () => {
  const rest=dancerRest()
  const take=Array.from({length:6},(_,i)=>rest.map(v=>v.clone().setX(v.x+.13*i)))
  const out=halfFrames(take,rest)
  assert.equal(out.length,12)
  for(const [i,p] of out.entries()){
    if(i%2===0)assert.deepEqual(p,take[i/2])
    for(const [a,b] of chains) assert.ok(Math.abs(p[a]!.distanceTo(p[b]!)-rest[a]!.distanceTo(rest[b]!))<1e-6)
  }
  assert.deepEqual(out.at(-1),take.at(-1))
})

test('both soles use the actual shoe surface and preserve the height of a jump', () => {
  const bytes = readFileSync(new URL('../../../public/assets/spatial-previs/studio-dancer-v1.bin',import.meta.url))
  const geometry = studioGeometry(Uint8Array.from(bytes).buffer)
  const rest=dancerRest()
  const poses=[0,.32].map(h=>rest.map(v=>v.clone().setY(v.y-rest[31]!.y+h)))
  for (const p of poses) p[31]!.y+=.16
  const before=poses[0]![35]!.clone().sub(poses[0]![33]!)
  settleShoes(geometry,rest,poses)
  const position=geometry.getAttribute('position'), seam=geometry.getAttribute('seam')
  const surface=geometry.getAttribute('surface'), joints=geometry.getAttribute('joints')
  for(const [index,p] of poses.entries()) {
    const transforms=moveRig(rest,p)
    let min=Infinity, sleeves=0
    const v=new Vector3()
    for(let i=0;i<position.count;i++) {
      if (seam.getW(i)>0) {
        assert.ok(surface.getX(i)===1 && Math.abs(seam.getX(i))<.15)
        sleeves++
      }
      if (surface.getX(i)!==4) continue
      const j=joints.getX(i), ankle=chains[j]![0]
      v.fromBufferAttribute(position,i).sub(rest[ankle]!).applyQuaternion(transforms[j]!.turn).add(p[ankle]!)
      min=Math.min(min,v.y)
    }
    assert.ok(sleeves>500)
    assert.ok(Math.abs(min-index*.32)<1e-6)
    assert.ok(before.distanceTo(p[35]!.clone().sub(p[33]!))<1e-6)
  }
  geometry.dispose()
})

test('sustained clasp brings palms together without stretching arms or latching a passing gesture', () => {
  const rest=dancerRest()
  const take=Array.from({length:60},()=>dancerRest())
  const frames=take.map((row,i)=>{
    for(const s of [0,1]) for(const j of [13,15,17]) {
      const pivot=row[11+s]!
      row[j+s]!.sub(pivot).applyAxisAngle(new Vector3(0,0,1),s ? .25 : -.25).add(pivot)
    }
    const p=row.map(v=>v.clone())
    for (const s of [0,1]) {
      const sign=s ? -1 : 1
      for(const j of [15,17,19]) p[j+s]!.x=sign*(i===6 || i>=23 ? .06 : .66)
    }
    return p
  })
  const start=take[6]![15]!.clone()
  alignClasp({width:640,height:640,fps:30,frames},rest,take)
  assert.ok(take[6]![15]!.distanceTo(start)<.002)
  const p=take[44]!
  const palm=(i:number)=>p[i]!.clone().lerp(p[i+2]!,.5)
  assert.ok(palm(15).distanceTo(palm(16))<.18)
  for(const p of take) for(const j of [11,12,13,14,15,16])
    assert.ok(Math.abs(p[j]!.distanceTo(p[j+2]!)-rest[j]!.distanceTo(rest[j+2]!))<1e-6)
})

test('studio proportions use a fixed head, fitted waist and tapered trousers without moving the feet', () => {
  const bytes=readFileSync(new URL('../../../public/assets/spatial-previs/studio-dancer-v1.bin',import.meta.url))
  const mesh=studioGeometry(Uint8Array.from(bytes).buffer)
  const p=mesh.getAttribute('position'), surface=mesh.getAttribute('surface')
  const band=(id:number,y:number)=>{
    let min=Infinity, max=-Infinity
    for(let i=0;i<p.count;i++) {
      if(surface.getX(i)!==id || Math.abs(p.getY(i)*300-y)>6) continue
      const x=p.getX(i)*300
      if(id===2 && x<0) continue
      min=Math.min(min,x)
      max=Math.max(max,x)
    }
    return max-min
  }
  assert.ok(band(0,535)>118 && band(0,535)<134)
  assert.ok(band(1,166)>160 && band(1,166)<171)
  assert.ok(band(2,-620)>132 && band(2,-620)<150)
  assert.ok(band(2,-620)<band(2,-400))
  // The back panel must still have a seam without the deep notch that
  // becomes visible in profile as the knees fold under the dancer.
  const backDepth=(min:number,max:number)=>{
    let total=0, count=0
    for(let i=0;i<p.count;i++) {
      const x=Math.abs(p.getX(i))*300, y=p.getY(i)*300, z=p.getZ(i)*300
      if(surface.getX(i)!==2 || x<min || x>=max || y<=-115 || y>=-102 || z>=-36) continue
      total-=z
      count++
    }
    return total/count
  }
  const seam=backDepth(0,2), panel=backDepth(9,24)
  assert.ok(seam>panel*.75 && seam<panel)
  mesh.computeBoundingBox()
  assert.ok(Math.abs(mesh.boundingBox!.min.y*300+704)<.01)
  mesh.dispose()
})
