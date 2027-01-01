import { MathUtils, Vector3 } from 'three'
import type { skinTrack } from './transfer-render'
import type { YogaSurface } from './transfer-yoga'

// Reduced elastic cloth. Solve the normal displacement on a fitted grid,
// then let the vertex shader interpolate it with the garment's bind weights.
// This is deliberately independent of seek order and camera framing.
export async function fabricResponse(surface:YogaSurface,take:Vector3[][],track:ReturnType<typeof skinTrack>,
  signal:AbortSignal,progress:(n:number)=>void) {
  const {geometry,pilots,material,links}=surface
  const joints=geometry.getAttribute('joints'), weights=geometry.getAttribute('weights')
  const n=pilots.length, result=new Uint8Array(n*take.length)
  const height=new Float32Array(n),speed=new Float32Array(n),load=new Float32Array(n)
  const bind=Array.from(pilots,(_,i)=>new Vector3().fromArray(material,6*i))
  const positions=bind.map(()=>new Vector3()), last=bind.map(()=>new Vector3()), previous=bind.map(()=>new Vector3())
  const extent=new Float32Array(links.length/2),grain=extent.slice(),degree=new Float32Array(n)
  for(let i=0;i<extent.length;i++){
    const a=links[2*i]!,b=links[2*i+1]!
    extent[i]=Math.max(.00001,bind[a]!.distanceTo(bind[b]!))
    grain[i]=.085+.067*Math.abs(bind[a]!.y-bind[b]!.y)/extent[i]!
    degree[a]=degree[a]!+grain[i]!
    degree[b]=degree[b]!+grain[i]!
  }
  const offset=new Vector3()
  const axis=new Vector3(),normal=new Vector3(),delta=new Vector3(),temp=new Vector3()
  const normals=geometry.getAttribute('normal')
  let yielded=performance.now()
  for(let frame=0;frame<take.length;frame++){
    signal.throwIfAborted()
    const row=take[frame]!
    const bones=track.get(row)!.map(({turn,dual})=>{
      const v=dual.clone().multiply(turn.clone().conjugate())
      return {turn,t:new Vector3(v.x*2,v.y*2,v.z*2)}
    })
    for(let i=0;i<n;i++){
      const id=pilots[i]!,p=positions[i]!.set(0,0,0)
      for(let k=0;k<4;k++){
        const w=weights.getComponent(id,k)
        if(w===0)continue
        const bone=bones[joints.getComponent(id,k)]!
        p.addScaledVector(temp.copy(bind[i]!).applyQuaternion(bone.turn).add(bone.t),w)
      }
    }
    load.fill(0)
    for(let i=0;i<extent.length;i++){
      const a=links[2*i]!,b=links[2*i+1]!
      const strain=MathUtils.clamp(1-positions[a]!.distanceTo(positions[b]!)/extent[i]!,-.24,.46)*grain[i]!
      load[a]=load[a]!+strain
      load[b]=load[b]!+strain
    }
    for(let i=0;i<n;i++){
      const p=positions[i]!,id=pilots[i]!,shirt=material[6*i+4]===1
      let contact=1
      // A palm pressing the garment, or thigh against the shirt, suppresses lift.
      for(let j=0;j<(shirt?4:2);j++){
        const a=j<2?15+j:21+j
        axis.subVectors(row[a+2]!,row[a]!)
        offset.subVectors(p,row[a]!)
        offset.addScaledVector(axis,-MathUtils.clamp(offset.dot(axis)/Math.max(1e-7,axis.lengthSq()),0,1))
        const radius=j<2?.15:.32
        contact=Math.min(contact,MathUtils.smoothstep(offset.length(),radius,radius+.104))
      }
      const limit=(shirt?.014:.007)*material[6*i+3]!*contact
      const fold=MathUtils.clamp(.4+(material[6*i+5]!-.74)*6,.06,1)
      const rest=limit*MathUtils.clamp(3.7*load[i]!/Math.max(.01,degree[i]!),0,1)*fold
      normal.fromBufferAttribute(normals,id).applyQuaternion(bones[joints.getX(id)]!.turn)
      const acceleration=frame<2?0:delta.subVectors(p,last[i]!).sub(previous[i]!).dot(normal)
      previous[i]!.subVectors(p,last[i]!)
      last[i]!.copy(p)
      const inertia=MathUtils.clamp(-acceleration-.0073*normal.y,-limit,limit)
      let h=height[i]!,v=speed[i]!
      for(let step=0;step<4;step++){
        v=.72*v+(rest-h)*(shirt?.073:.142)+inertia/16
        const next=MathUtils.clamp(h+v,0,limit)
        v=next-h
        h=next
      }
      height[i]=h
      speed[i]=v
      result[frame*n+i]=Math.round(h/.014*255)
    }
    if(performance.now()-yielded>45){
      progress((frame+1)/take.length)
      await new Promise<void>(done=>setTimeout(done,0))
      yielded=performance.now()
    }
  }
  return result
}
