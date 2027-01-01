import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { readYoga, yogaRest } from './transfer-yoga'
import { shoeLift } from './transfer-figure'

import { Vector3 } from 'three'
import { skinTrack } from './transfer-render'
import { fingerTrack, type FingerSample } from './transfer-fingers'
import { fabricResponse } from './transfer-knit'

test('the production bind has one continuous surface at each cuff and no per-take data',()=>{
  const file=readFileSync(new URL('../../../public/assets/spatial-previs/studio-yoga-v2.bin.gz',import.meta.url))
  const sheet=readFileSync(new URL('../../../public/assets/spatial-previs/studio-yoga-v2.png',import.meta.url))
  assert.equal(createHash('sha256').update(sheet).digest('hex'),'b62825210340580943fdbe5b788f2e92c33b2d50caafafeae1481e1c31f23d37')
  assert.equal(createHash('sha256').update(file).digest('hex'),'bcf1ca9e5d9d0555f2dc5e82491921a472efdc99d67fdb62dea25b99378a5f9f')
  const bytes=Uint8Array.from(gunzipSync(file))
  const {geometry,pilots,links}=readYoga(bytes.buffer)
  const rest=yogaRest()
  assert.equal(rest.length,38)
  assert.equal(geometry.getAttribute('position').count,398174)
  assert.equal(pilots.length,1975)
  assert.ok(links.length>pilots.length*2)
  const indices=geometry.index!.array, n=geometry.getAttribute('position').count
  const used=new Set<number>(), unmatched=new Set<number>()
  // Each oriented edge, including the four transitions, must have a reverse.
  for(let i=0;i<indices.length;i++){
    const a=indices[i]!,b=indices[i%3===2?i-2:i+1]!
    assert.ok(a<n && a!==b)
    used.add(a)
    if(!unmatched.delete(b*n+a)) unmatched.add(a*n+b)
  }
  assert.equal(unmatched.size,0)
  assert.equal(used.size-indices.length/2+indices.length/3,2)
  const neutral=rest.map(p=>p.clone().addScalar(2.46))
  assert.ok(Math.abs(shoeLift(geometry,rest)(neutral))<.00001)
  assert.throws(()=>readYoga(bytes.buffer.slice(0,-4)))
  assert.throws(()=>readYoga(new ArrayBuffer(16)))
  geometry.dispose()
})

test('occluded palms and a mirrored detection cannot flip the wrist in one frame',()=>{
  const rest=yogaRest()
  const rows=Array.from({length:120},()=>rest.map(p=>p.clone()))
  const track=skinTrack(rest,rows)
  const axis=rest[17]!.clone().sub(rest[15]!).normalize()
  const samples=Array.from({length:60},(_,i):FingerSample[]=>{
    const angle=i<18?-1.35:i<36?1.35:Math.PI*(i%2?1:-1)
    const radial=new Vector3(0,0,1).projectOnPlane(axis).normalize().applyAxisAngle(axis,angle)
    return [i===18?null:{axis,radial,angles:Array(10).fill(.1),weight:1},null]
  })
  const motion=fingerTrack(samples,rows,track)
  assert.ok(motion[220]!<-.5 && motion[1320]!>.5)
  for(let i=22;i<motion.length;i+=22){
    assert.ok(Math.abs(motion[i]!-motion[i-22]!)<=.09501)
    assert.equal(motion[i+11],0)
  }
  assert.ok(Math.abs(motion.at(-22)!)<.01)
  assert.deepEqual(fingerTrack(samples,rows,track),motion)
})

test('fabric response is repeatable and can be aborted before simulating a take',async()=>{
  const raw=readFileSync(new URL('../../../public/assets/spatial-previs/studio-yoga-v2.bin.gz',import.meta.url))
  const bind=readYoga(Uint8Array.from(gunzipSync(raw)).buffer)
  const rest=yogaRest(),take=Array.from({length:12},(_,i)=>rest.map(p=>p.clone().addScalar(.06*Math.sin(i))))
  const track=skinTrack(rest,take)
  const run=(signal:AbortSignal)=>fabricResponse(bind,take,track,signal,()=>{})
  const {signal}=new AbortController()
  const a=await run(signal)
  assert.equal(a.length,take.length*bind.pilots.length)
  assert.ok(a.some(v=>v>0))
  assert.deepEqual(await run(signal),a)
  await assert.rejects(run(AbortSignal.abort()),{name:'AbortError'})
  bind.geometry.dispose()
})
