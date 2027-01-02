import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { prepareTransfer } from './transfer-pose'
import { chains } from './transfer-template'

// The left arm points towards the lens. Its wrist can cross the elbow
// in depth estimates even as the measured XY track stays stationary.
const rest = Array.from({length:38},()=>new Vector3(0,1.4,0))
for (const i of [0,1]){
  const side = i===0 ? 1 : -1
  rest[7+i]!.set(.14*side,1.4,0)
  rest[11+i]!.set(.32*side,1,0)
  rest[13+i]!.set(.84*side,.8,0)
  rest[15+i]!.set(.98*side,.8,.56)
  rest[17+i]!.set(1.14*side,.8,.59)
  rest[23+i]!.set(.2*side,0,0)
  rest[25+i]!.set(.25*side,-.9,0)
  rest[27+i]!.set(.3*side,-1.8,0)
  rest[31+i]!.set(.35*side,-1.9,.3)
}
for(const [i,y] of [0,.5,1,1.2,1.5].entries()) rest[33+i]!.set(0,y,0)
const solve=(motion:(p:Vector3[],frame:number)=>void,neutral=false)=>{
  const frames=Array.from({length:41},(_,i)=>{
    const p=rest.slice(0,33).map(v=>v.clone())
    motion(p,i)
    return p.map(v=>({x:.5+.2*v.x,y:.5-.2*v.y,z:-v.z*.2/.36}))
  })
  return prepareTransfer({frames,fps:30,width:720,height:720},{rest,neutral}).take
}

test('a brief depth sign error cannot flip a foreshortened forearm',()=>{
  const take=solve((p,i)=>{if(i>=18&&i<22)p[15]!.z*=-1})
  for(const q of take) {
    assert.ok(q[15]!.z-q[13]!.z>.25)
    for(const [a,b] of chains) assert.ok(Math.abs(rest[a]!.distanceTo(rest[b]!)-q[a]!.distanceTo(q[b]!))<1e-8)
  }
})

test('a sustained rotation through the image plane still changes side',()=>{
  const take=solve((p,i)=>{
    const theta=(20-i)*.07
    p[15]!.set(.84+.58*Math.cos(theta),.8,.58*Math.sin(theta))
  })
  const axis=take.map(p=>p[15]!.clone().sub(p[13]!))
  assert.ok(axis[0]!.z>.3 && axis[40]!.z<-.3)
  assert.ok(Math.abs(axis[20]!.z)<.05)
})

test('fixed ankles damp vertical drift, while an intentional lift clears the floor',()=>{
  const take=solve((p,i)=>{
    const wobble=.09*Math.sin(i*.25)
    for(const j of [11,12,23,24])p[j]!.y+=wobble
    if(i>=20){
      p[25]!.y+=.5
      p[25]!.z+=.8
      p[27]!.y+=.65
    }
  })
  const ankle=take.slice(0,13).map(p=>p[28]!.y)
  assert.ok(Math.max(...ankle)-Math.min(...ankle)<.02)
  assert.ok(take[34]![27]!.y-take[34]![28]!.y>.45)
})

test('turning through a bow cannot teleport the chest when shoulder width crosses the depth threshold',()=>{
  const take=solve((p,i)=>{
    const angle=(i-20)*.08+Math.PI/2
    for(const j of [11,12]) {
      const side=j===11?1:-1
      p[j]!.set(.32*side*Math.cos(angle),.58,-.32*side*Math.sin(angle)-.32)
    }
  })
  const step=take.slice(1).map((p,i)=>p[35]!.distanceTo(take[i]![35]!))
  assert.ok(Math.max(...step)<.12,String(Math.max(...step)))
})

test('a foreshortened bow eases through reversed depth without delaying the deepest pose',()=>{
  const side=new Vector3(1,0,0)
  const take=solve((p,i)=>{
    const bend=1.4*Math.sin(Math.PI*i/40)**2
    // Frontal fold with a reversed depth estimate and a 5 Hz shoulder wobble.
    for(const v of p.slice(0,23)) v.applyAxisAngle(side,-bend)
    const wobble=.1*Math.sin(Math.PI*i/3)
    p[11]!.z+=wobble
    p[12]!.z-=wobble
  },true)
  const pitch=take.map(p=>Math.atan2(p[35]!.z-p[33]!.z,p[35]!.y-p[33]!.y))
  const yaw=take.map(p=>Math.atan2(p[11]!.z-p[12]!.z,p[11]!.x-p[12]!.x))
  const peakChange=(angles:number[])=>Math.max(...angles.slice(2).map((x,i)=>
    Math.abs(x-2*angles[i+1]!+angles[i]!)))
  assert.equal(pitch.indexOf(Math.max(...pitch)),20)
  assert.ok(pitch[20]!>1.3)
  assert.ok(peakChange(pitch)<.06,String(peakChange(pitch)))
  assert.ok(peakChange(yaw)<.006,String(peakChange(yaw)))
})

test('an occluded wrist cannot cross behind the head while the entire hand stays in front',()=>{
  const take=solve((p,i)=>{
    const lost=i>=16 && i<24
    p[13]!.set(.56,1.3,lost ? -.15 : .3)
    p[15]!.set(.27,1.25,lost ? -.41 : .58)
    for(const j of [17,19,21]) p[j]!.set(.28,1.12,.61)
  })
  const depth=take.map(p=>p[15]!.z-p[35]!.z)
  assert.ok(Math.min(...depth)>.15,String(Math.min(...depth)))
})
