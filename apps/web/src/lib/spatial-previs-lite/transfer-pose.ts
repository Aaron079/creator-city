import { Vector3 } from 'three'
import type { TransferClip } from './transfer-capture'
import { headTrack } from './transfer-head'
import { chooseMotion } from './transfer-path'
import { chains, type Binding } from './transfer-template'

const mid = (a: Vector3,b: Vector3) => a.clone().lerp(b,.5)
const clamp = (v: number,min: number,max: number) => Math.max(min,Math.min(max,v))
const projected = (v: Vector3) => Math.hypot(v.x,v.y)
const median = (values: number[]) => values.sort((a,b)=>a-b)[Math.floor(values.length/2)]!

// The screen projection is observed. Depth from one view is noisy, especially
// when a sleeve hides a wrist. Keep the measured bearing and fit foreshortening
// within the fixed bone length, without stretching the template to hit a point.
function fit(delta:Vector3,length:number) {
  const xy=projected(delta)
  if(xy<1e-6) return new Vector3(0,0,Math.sign(delta.z)||1)
  const elevation=Math.atan2(delta.z,xy)
  const compressed=clamp(1-xy/length,0,1)
  const inferred=Math.acos(1-compressed)*Math.tanh((5+14*compressed)*delta.z/length)
  const angle=inferred+.22*(1-compressed)*(elevation-inferred)
  return new Vector3(delta.x/xy*Math.cos(angle),delta.y/xy*Math.cos(angle),Math.sin(angle))
}

// Two depth signs can produce the same screen projection. Select the one
// with the lowest total travel, paying a cost to depart from measured depth.
// A real change of side normally passes through a near-planar segment.
function continuousDepth(track: Vector3[]) {
  const parent=new Uint8Array(2*track.length)
  const penalty=.64
  let keep=0, flip=penalty*track[0]!.z**2
  for(let i=1;i<track.length;i++){
    const a=track[i-1]!.z, b=track[i]!.z
    const same=(a-b)**2, swap=(a+b)**2
    parent[2*i]=Number(keep+same>flip+swap)
    parent[2*i+1]=Number(keep+swap>flip+same)
    const next=Math.min(keep+same, flip+swap)
    flip=Math.min(keep+swap, flip+same)+penalty*b*b
    keep=next
  }
  let sign=Number(flip<keep)
  for(let i=track.length-1;i>=0;i--){
    if(sign) track[i]!.z*=-1
    sign=parent[2*i+sign]!
  }
}

export function prepareTransfer(clip: TransferClip, {rest,neutral}: Pick<Binding,'rest'> & {neutral?:boolean}) {
  const {width,height,frames}=clip
  if (!width || !height || !frames.length || frames.some(f=>f.length!==33 || f.some(p=>!Number.isFinite(p.x+p.y+p.z)))) {
    throw new Error('动作轨迹不完整，请重新选择原片。')
  }
  const bone=(i:number,j:number)=>rest[i]!.distanceTo(rest[j]!)
  const spine=bone(33,34)+bone(34,35)
  const raw=frames.map(frame=>frame.map(p=>new Vector3((p.x-.5)*width,(.5-p.y)*height,-p.z*width*.36)))
  const torso=raw.map(p=>mid(p[11]!,p[12]!).distanceTo(mid(p[23]!,p[24]!)))
  const span=median([...torso])
  if(span<12) throw new Error('未能定位全身动作，请使用更近的单人镜头。')
  const scale=median(raw.map((p,i)=>(torso[i]!+mid(p[23]!,p[24]!).distanceTo(mid(p[27]!,p[28]!)))/(spine+bone(23,25)+bone(25,27))))
  // Estimate approach to camera from a sustained change in torso size.
  // The upper envelope ignores isolated bows. No outline or foot widths.
  const size=raw.map(row=>projected(mid(row[11]!,row[12]!).sub(mid(row[23]!,row[24]!))))
  const envelope=size.map((_,i)=>{
    const window=size.slice(Math.max(0,i-45),i+46).sort((a,b)=>a-b)
    return window[Math.floor(.78*window.length)]!
  })
  const base=median([...envelope])||span
  const magnification=envelope.map((_,i)=>{
    const window=envelope.slice(Math.max(0,i-24),i+25)
    return clamp(window.reduce((a,b)=>a+b,0)/window.length/base,.96,1.18)
  })
  const points=raw.map((row,i)=>row.map((_,j)=>{
    const p=new Vector3()
    let total=0
    for(let k=-3;k<=3;k++){
      const weight=Math.exp(-k*k/(j>=15&&j<23?1.8:2.9))
      p.addScaledVector(raw[clamp(i+k,0,raw.length-1)]![j]!,weight)
      total+=weight
    }
    return p.divideScalar(total*scale*magnification[i]!)
  }))
  // Tracking can send a covered wrist behind the head while the three
  // visible fingertips still agree. Reconcile depth along the arm only.
  for(const p of points) for(const side of [0,1]){
    const wrist=p[15+side]!, hand=bone(15+side,17+side)
    const tips=[17,19,21].map(j=>p[j+side]!.z)
    if(Math.max(...tips)-Math.min(...tips)>hand) continue
    const gap=median(tips)-wrist.z
    const shift=gap*clamp((Math.abs(gap)/hand-1)/.65,0,1)
    wrist.z+=shift
    p[13+side]!.z+=shift*.5
  }
  // A bent spine cannot switch depth hemispheres without first passing
  // through the image plane. Use the whole bend for its facing direction.
  const facing=points.map(p=>(p[11]!.x-p[12]!.x)/(2*bone(35,11)))
  const bend=points.map(p=>1-projected(mid(p[11]!,p[12]!).sub(mid(p[23]!,p[24]!)))/spine)
  for(let i=0;i<points.length;){
    if(bend[i]!<.03){i++;continue}
    let end=i, sum=0
    while(end<points.length && bend[end]!>=.03) sum+=facing[end++]!
    facing.fill(sum/(end-i),i,end)
    i=end
  }
  const heads=headTrack(points)
  const poses=points.map((p,i)=>{
    const joints=p.map(v=>v.clone())
    const shoulder=mid(p[11]!,p[12]!)
    const hip=mid(p[23]!,p[24]!)
    const chestDelta=shoulder.clone().sub(hip)
    const clavicle=p[11]!.clone().sub(p[12]!)
    clavicle.x*=1+.34*clamp(1-Math.abs(clavicle.x),0,1)
    const across=fit(clavicle,2*bone(35,11))
    const pelvis=fit(p[23]!.clone().sub(p[24]!),2*bone(33,23))
    // During a bow the detector can place the hip below the actual pelvis.
    // Only infer the missing height when both knees remain extended.
    const bow=clamp(bend[i]!,0,1)
    const reach=Math.min(...[0,1].map(j=>p[25+j]!.y-p[27+j]!.y))
    const extended=clamp((reach/bone(25,27)-.45)*3,0,1)
    const high=Math.min(p[27]!.y,p[28]!.y)+bone(23,25)+bone(25,27)
    hip.y+=clamp(high-hip.y,0,.62)*extended*bow
    chestDelta.y=shoulder.y-hip.y
    // A frontal bow foreshortens the spine. Fade in its depth cue as
    // shoulder width becomes reliable, without feeding it back into root Z.
    const front=clamp((Math.abs(facing[i]!)-.16)/.46,0,1)
    const cue=front*clamp((bow-.03)/.06,0,1)
    const up=fit(chestDelta,spine)
    if(cue>0){
      const depth=Math.sign(facing[i]!)*Math.max(.35,Math.abs(chestDelta.z))
      up.lerp(fit(chestDelta.clone().setZ(depth),spine),cue).normalize()
    }
    const rootZ=hip.z
    // Split the residual between pelvis and shoulders instead of pinning
    // the whole skeleton to whichever ankle appears lower on the screen.
    hip.addScaledVector(chestDelta,.55).addScaledVector(up,-spine*.55)
    hip.z=rootZ
    joints[33]=hip
    const flex=clamp((1-heads[i]!.up.y)*.32,0,.32)
    const lumbar=up.clone().lerp(new Vector3(0,1,0),flex).normalize()
    if(neutral){
      // Preserve the pelvis-to-chest bearing while sharing side flexion
      // across the waist. Cap the hinge when the head folds into a bow.
      const side=pelvis.clone().projectOnPlane(up).normalize()
      const lean=clamp(.16*up.dot(pelvis)-.10*up.dot(across),-.10,.10)
      lumbar.addScaledVector(side,-lean).normalize()
      const arc=up.angleTo(lumbar)
      if(arc>.26) lumbar.lerp(up,1-.26/arc).normalize()
    }
    const upper=up.clone().multiplyScalar(spine).addScaledVector(lumbar,-bone(33,34)).normalize()
    joints[34]=hip.clone().addScaledVector(lumbar,bone(33,34))
    const chest=joints[35]=joints[34].clone().addScaledVector(upper,bone(34,35))
    const head=heads[i]!
    // The base of the skull follows the cervical spine. A hidden ear
    // cannot rotate the neck through the chest during a deep forward bend.
    const neck=mid(p[7]!,p[8]!).sub(shoulder).addScaledVector(head.up,-bone(36,37)*.55)
    const guide=upper.clone().lerp(head.up,.38+.3*clamp(1-head.up.y,0,1)).normalize()
    const neckDir=neck.normalize().lerp(guide,.64+.34*clamp(1-head.up.y,0,1)).normalize()
    joints[36]=chest.clone().addScaledVector(neckDir,bone(35,36))
    joints[37]=joints[36].clone().addScaledVector(head.up,bone(36,37))
    joints[7]=joints[37].clone().addScaledVector(head.right,.15)
    joints[8]=joints[37].clone().addScaledVector(head.right,-.15)
    for(const j of [0,1]){
      const side=j===0?1:-1
      joints[11+j]=chest.clone().addScaledVector(across,side*bone(35,11+j))
      joints[23+j]=hip.clone().addScaledVector(pelvis,side*bone(33,23+j))
      for(const a of [11+j,13+j,23+j,25+j]){
        const b=a+2
        const observed=p[b]!.clone().sub(p[a]!)
        const offset=p[a]!.clone().sub(joints[a]!)
        offset.z=0
        observed.addScaledVector(offset,a>=23 ? .85 : .75)
        joints[b]=joints[a]!.clone().addScaledVector(fit(observed,bone(a,b)),bone(a,b))
      }
      // Keep a folded forearm on the observed side of the rib cage.
      // Rotate about the upper arm instead of stretching the wrist away.
      const arm=joints[11+j]!, elbow=joints[13+j]!, palm=joints[15+j]!
      const radial=palm.clone().sub(chest)
      const along=radial.dot(up)
      if(along<.08 && along>-spine){
        radial.addScaledVector(up,-along)
        const overlap=clamp((.42-radial.length())/.22,0,1)
        if(overlap>0){
          const normal=across.clone().cross(up).normalize()
          if(normal.dot(radial)<-.04) normal.negate()
          const target=palm.clone().addScaledVector(normal,.27*overlap)
          // Seed the bend on the near side of the body if a folded arm
          // crosses the torso axis. A straight initial guess has no pole.
          elbow.addScaledVector(normal,.18*overlap)
          for(let pass=0;pass<4;pass++){
            elbow.sub(target).setLength(bone(13+j,15+j)).add(target)
            elbow.sub(arm).setLength(bone(11+j,13+j)).add(arm)
          }
          palm.copy(target).sub(elbow).setLength(bone(13+j,15+j)).add(elbow)
        }
      }
      const wrist=joints[15+j]!
      const hand=mid(p[17+j]!,p[19+j]!).sub(p[15+j]!).normalize()
      const forearm=wrist.clone().sub(joints[13+j]!).normalize()
      hand.lerp(forearm,clamp(.24-.2*hand.dot(forearm),.08,.62)).normalize()
      joints[17+j]=wrist.clone().addScaledVector(hand,bone(15+j,17+j))
      // Heel to toe determines pitch. Do not turn every lifted leg into a
      // pointed ballet foot or use the silhouette of a loose trouser leg.
      const toe=p[31+j]!.clone().sub(p[29+j]!)
      const forward=pelvis.clone().cross(new Vector3(0,1,0))
      const foot=new Vector3(toe.x,0,toe.z)
      const flat=foot.length()
      foot.addScaledVector(forward,.08).normalize()
      const lift=p[27+j]!.y-p[28-j]!.y
      const dy=clamp((p[31+j]!.y-p[27+j]!.y)/bone(27+j,31+j),-.95,.8)
      const pitch=clamp((toe.y+.01)/(flat+.03),-.68,.8)
      const toeY=clamp(.46*dy+.54*(pitch-.3),-.92,.78)
      const planted=clamp((.23-lift)/.17,0,1)*clamp((-dy-.14)/.13,0,1)
      const y=toeY*(1-planted)-(neutral ? .355 : j===0 ? .215 : .31)*planted
      foot.multiplyScalar(Math.sqrt(1-y*y)).setY(y)
      joints[31+j]=joints[27+j]!.clone().addScaledVector(foot,bone(27+j,31+j))
    }
    return joints
  })
  // Symmetric filtering at the input timestamp, followed by a bind-length
  // projection. Neither the clothing contours nor any video pixels enter skinning.
  const take=poses.map(row=>row.map(v=>v.clone()))
  for(const [a,b] of chains){
    const track=poses.map(row=>row[b]!.clone().sub(row[a]!).normalize())
    if((b>=13 && b<=16) || b===27 || b===28) continuousDepth(track)
    const extremity=b===31||b===32||b===17||b===18
    // Give the waist, chest and shoulders the same centred two-frame sigma.
    // A depth reversal during a bow should ease through the whole torso.
    const trunk=neutral && (b===34 || b===35 || b===11 || b===12)
    const spread=trunk ? 8 : extremity ? 5 : b>=23 ? 1.7 : 3.4
    let filtered=track.map((v,i)=>{
      const direction=new Vector3()
      for(let k=-4;k<=4;k++){
        direction.addScaledVector(track[clamp(i+k,0,poses.length-1)]!,Math.exp(-k*k/spread))
      }
      if(direction.lengthSq()<1e-9) return v.lengthSq() ? v : direction.subVectors(rest[b]!,rest[a]!).normalize()
      return direction.normalize()
    })
    // A depth transition can still be unavoidable in a fast turn. Spread
    // only the excess rotation across both sides of its timestamp.
    if((b>=13 && b<=18) || (b>=25 && b<=32) || b===34 || b===35){
      for(let pass=0;pass<8;pass++){
        filtered=filtered.map((v,i)=>{
          const prev=filtered[i-1], next=filtered[i+1]
          if(!prev||!next)return v
          const step=Math.max(v.distanceTo(prev),v.distanceTo(next))
          const mix=clamp((step-(b>=34 ? .08 : .23))*2,0,.42)
          return mix ? v.clone().multiplyScalar(1-mix).addScaledVector(prev,mix*.5).addScaledVector(next,mix*.5).normalize() : v
        })
      }
    }
    for(const [i,direction] of filtered.entries()){
      const joints=take[i]!
      joints[b]!.copy(joints[a]!).addScaledVector(direction,bone(a,b))
    }
  }
  for(const [i,joints] of take.entries()){
    // Share support residual across the body, never pull on the shin alone.
    const q=points[i]!
    const correction=Math.min(q[27]!.y,q[28]!.y)-Math.min(joints[27]!.y,joints[28]!.y)
    // Anchor a stationary support foot more strongly than an airborne one.
    const support=q[27]!.y<q[28]!.y ? 27 : 28
    const before=points[Math.max(0,i-5)]![support]!
    const after=points[Math.min(take.length-1,i+5)]![support]!
    const drift=Math.max(projected(before.clone().sub(q[support]!)),projected(after.clone().sub(q[support]!)))
    const anchor=clamp(1-drift/.085,0,1)
    const limit=.2+.24*anchor
    const shift=clamp(correction,-limit,limit)*(.38+.47*anchor)
    for(const joint of joints) joint.y+=shift
  }
  let top=-Infinity,bottom=Infinity,x=0
  for(const [i,row] of take.entries()) for(const id of [13,14,17,18,25,26,31,32,37]){
    const p=row[id]!.clone().multiplyScalar(magnification[i]!)
    x=Math.max(x,Math.abs(p.x))
    top=Math.max(top,p.y)
    bottom=Math.min(bottom,p.y)
  }
  const h=Math.max(top-bottom+.84,(x+.42)*9/8)
  return {take:neutral ? chooseMotion(take,points,rest) : take,magnification,h,center:(top+bottom)/2}
}
