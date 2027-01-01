import { HandLandmarker } from '@mediapipe/tasks-vision'
import { MathUtils, Quaternion, Vector3 } from 'three'
import type { TransferPoint } from './transfer-capture'
import type { skinTrack } from './transfer-render'

export type FingerSample = { radial: Vector3; axis: Vector3; angles: number[]; weight: number } | null
const {clamp,smoothstep}=MathUtils

// Use each wrist as a crop centre. Never assign the same visible palm to
// both arms when one hand passes behind the other.
export async function handCapture(video:HTMLVideoElement, signal:AbortSignal) {
  const response=await fetch('/models/hand-landmarker.task',{signal,credentials:'omit',redirect:'error'})
  if(!response.ok) throw new Error('手部动捕资源未载入，请重试。')
  const bytes=await response.arrayBuffer()
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  if(Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')!=='fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1')
    throw new Error('手部动捕资源校验失败，请刷新重试。')
  signal.throwIfAborted()
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=256
  const ctx=canvas.getContext('2d',{alpha:false})
  if(!ctx) throw new Error('无法读取手部动作。')
  const detector=await HandLandmarker.createFromOptions({
    wasmLoaderPath:new URL('../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js',import.meta.url).href,
    wasmBinaryPath:new URL('../../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm',import.meta.url).href,
  },{baseOptions:{modelAssetBuffer:new Uint8Array(bytes)},runningMode:'IMAGE',numHands:2,
    minHandDetectionConfidence:.25,minHandPresenceConfidence:.32})
  const w=video.videoWidth,h=video.videoHeight
  return {
    capture(row:TransferPoint[]|undefined):FingerSample[] {
      if(!row)return [null,null]
      const point=(i:number)=>new Vector3(row[i]!.x*w,row[i]!.y*h,0)
      const length=point(11).distanceTo(point(23))+point(12).distanceTo(point(24))
      const size=clamp(.45*length,.10*h,.48*h)
      return [0,1].map(side=>{
        const wrist=point(15+side), other=point(16-side)
        const center=wrist.clone().lerp(point(19+side),.44)
        const x=center.x-size*.5,y=center.y-size*.5
        ctx.clearRect(0,0,256,256)
        ctx.drawImage(video,x,y,size,size,0,0,256,256)
        const result=detector.detect(canvas)
        let best=.19*size, match:FingerSample=null
        result.landmarks.forEach((lm,i)=>{
          const p=new Vector3(x+lm[0]!.x*size,y+lm[0]!.y*size,0)
          const distance=p.distanceTo(wrist)
          if(distance>=best || p.distanceTo(other)<distance+.045*size)return
          const world=result.worldLandmarks[i]!.map(v=>new Vector3(v.x,-v.y,-v.z))
          const axis=world[5]!.clone().add(world[17]!).multiplyScalar(.5).sub(world[0]!)
          const radial=world[5]!.clone().sub(world[17]!)
          if(axis.length()<.035||radial.length()<.016)return
          axis.normalize()
          radial.projectOnPlane(axis).normalize()
          const palm=axis.clone().cross(radial).multiplyScalar(side?-1:1)
          const angles=Array<number>(10)
          for(let d=0;d<5;d++){
            const k=1+d*4
            const bone=(j:number)=>world[j+1]!.clone().sub(world[j]!).normalize()
            const a=bone(k),b=bone(k+1),c=bone(k+2)
            const spread=Math.atan2(a.dot(radial),Math.max(.02,a.dot(axis)))
            const bend=Math.atan2(a.dot(palm),Math.max(.02,a.dot(axis)))+a.angleTo(b)+b.angleTo(c)
            angles[d]=d===0?clamp(.65*b.angleTo(c)-.2,-.1,.25):clamp(bend-[0,.61,.68,.76,.82][d]!,-.31,.68)
            angles[d+5]=d===0?clamp(spread-.18,.03,.23):clamp((d>=3?-spread:spread)-.04,-.025,.13)
          }
          best=distance
          match={radial,axis,angles,weight:1-smoothstep(distance/size,.05,.19)}
        })
        return match
      })
    },
    close(){detector.close();canvas.width=canvas.height=0},
  }
}

// Smooth over support on both sides of an occlusion. Fall back to relaxed
// fingertips when the reference has no usable hand for a sustained interval.
export function fingerTrack(samples:FingerSample[][],take:Vector3[][],track:ReturnType<typeof skinTrack>) {
  const frames=new Float32Array(take.length*22)
  for(const side of [0,1]){
    const values=samples.map((pair,i)=>{
      const hand=pair[side]
      if(!hand)return null
      const row=take[2*i]!
      const axis=row[17+side]!.clone().sub(row[15+side]!).normalize()
      const ref=new Vector3(0,0,1).applyQuaternion(track.get(row)![7+4*side]!.turn).projectOnPlane(axis).normalize()
      const radial=hand.radial.clone().applyQuaternion(new Quaternion().setFromUnitVectors(hand.axis,axis))
      const roll=Math.atan2(axis.dot(ref.clone().cross(radial)),ref.dot(radial))
      const weight=hand.weight*smoothstep(hand.axis.dot(axis),-.1,.6)
      // A reversed thumb axis at the ±π cut is an ambiguous roll, even
      // when the visible fingers provide a reliable curl observation.
      const confidence=1-smoothstep(Math.abs(roll),1.75,2.95)
      return {weight,channels:[confidence*clamp(roll,-1.42,1.42),...hand.angles]}
    })
    const relaxed=[0,0,.15,.17,.14,.13,.08,.04,.01,.025,.05]
    for(let i=0;i<take.length;i++){
      const at=22*i+side*11
      let total=0
      for(let k=Math.max(0,Math.ceil(i/2-7));k<=Math.min(values.length-1,i/2+7);k++){
        const v=values[k]
        if(!v)continue
        const weight=v.weight*Math.exp(-((k-i/2)**2)/9)
        total+=weight
        for(let c=0;c<11;c++)frames[at+c]=frames[at+c]!+weight*v.channels[c]!
      }
      for(let c=0;c<11;c++) frames[at+c]=(frames[at+c]!+.85*relaxed[c]!)/(total+.85)
    }
    // Limit roll in both directions at 60 Hz to avoid delaying accents.
    const channel=side*11
    const bounded=(start:number,step:number)=>{
      const out=new Float32Array(take.length)
      let prev=frames[start*22+channel]!
      for(let i=start;i>=0&&i<take.length;i+=step){
        prev+=clamp(frames[22*i+channel]!-prev,-.095,.095)
        out[i]=prev
      }
      return out
    }
    const forward=bounded(0,1),backward=bounded(take.length-1,-1)
    for(let i=0;i<take.length;i++)frames[22*i+channel]=(forward[i]!+backward[i]!)*.5
  }
  return frames
}
