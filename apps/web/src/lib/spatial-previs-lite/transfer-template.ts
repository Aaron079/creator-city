import { neutralBones, sampleTemplate } from './transfer-neutral'
import { Vector3 } from 'three'
import type { TransferPoint } from './transfer-capture'

// A registration contains only image-space joint locations. Never substitute a
// default actor or reuse these marks for a different image, even of the same size.
export function registeredPose(digest: string): TransferPoint[] | undefined {
  if (digest !== 'cdc5ad294a7627b2275828af9ae1c180b1aa8226e28f983d9f1f54db458b9040') return
  const marks = [
    [516,248],[519,223],[528,221],[535,220],[504,229],[501,230],[496,231],[586,221],[515,242],[524,269],[505,271],
    [679,348],[511,400],[716,144],[301,370],[582,30],[136,330],[490,105],[62,410],[450,78],[30,353],[515,84],[102,380],
    [586,698],[482,650],[753,944],[478,947],[944,1204],[468,1257],[937,1238],[481,1279],[1027,1318],[445,1323],
  ]
  // The approved profile looks toward screen left. Reconstruct its ear
  // axis in depth, otherwise every pose inherits that initial head turn.
  const depth: Record<number,number>={7:-93,8:93,11:29,12:-29}
  return marks.map((p,i) => ({ x: p[0]! / 1122, y: p[1]! / 1402, z: (depth[i]??0)/1122 }))
}

// A single rest surface is built from the connected image silhouette. The two
// unknown depth signs meet on its outline and share the same UVs and weights.
export const chains = [
  [33,34],[34,35],[35,36],[36,37],
  [35,11],[11,13],[13,15],[15,17],
  [35,12],[12,14],[14,16],[16,18],
  [33,23],[23,25],[25,27],[27,31],
  [33,24],[24,26],[26,28],[28,32],
] as const

export type Binding = ReturnType<typeof bindTemplate>
const invalid = '未能分离完整人物，请使用白底或透明底的单人全身图，手脚与躯干需分开。'

export function bindTemplate(source: ImageData, points: TransferPoint[], digest?: string) {
  const { data,width,height } = source
  if (points.length !== 33 || points.some(p => !Number.isFinite(p.x+p.y))) throw new Error(invalid)
  const rest = points.map(p => new Vector3(p.x*width, -p.y*height, 0))
  const mid = (i: number,j: number) => rest[i]!.clone().lerp(rest[j]!,.5)
  const shoulder = mid(11,12), hip = mid(23,24), head = mid(7,8)
  const span = shoulder.distanceTo(hip)
  if (span < 32 || shoulder.y <= hip.y) throw new Error(invalid)
  const neutral=width===1122 && height===1402 && !!digest && !!registeredPose(digest)
  const step = neutral ? 2 : Math.max(1, Math.max(width,height)/680)
  const w = neutral?641:Math.ceil(width/step)+2, h = neutral?647:Math.ceil(height/step)+2
  const pixels = w*h
  const mask = new Uint8Array(pixels)
  const stride = [-w,-1,1,w]
  const lookup=new Vector3()
  const remap=neutral ? new Int32Array(pixels) : null
  const at = (p:Vector3) => (1+Math.round(-p.y/step))*w+1+Math.round(p.x/step)
  const xAt = (i:number) => (i%w-1)*step
  const yAt = (i:number) => (1-Math.floor(i/w))*step
  const toeY=Math.min(rest[31]!.y,rest[32]!.y)
  const feet=[31,32].map(j=>({
    toe:rest[j]!, radius:span*(Math.abs(rest[j]!.x-rest[j-4]!.x)>.2*span ? .061 : .17),
  }))
  for (let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){
    const i=y*w+x
    let d=(Math.floor(-yAt(i))*width+Math.floor(xAt(i)))*4
    if(remap){
      const px=xAt(i)-638, py=-yAt(i)-246
      if(py < -228 || py>1017 || (Math.abs(px)>180 && Math.abs(py)>100))continue
      sampleTemplate(px,py,lookup)
      if(lookup.y>1329||lookup.y<158||lookup.x<1||lookup.x>=width)continue
      if(py<-62 && Math.abs(px)>31+Math.max(0,-py-61)*.50)continue
      if(py>420 && lookup.x>538)continue
      if(py>976 && (Math.abs(px)<95||Math.abs(px)>166)) continue
      d=remap[i]=(Math.floor(lookup.y)*width+Math.floor(lookup.x))*4
    }
    // A ground shadow can join a pointed toe at the bottom of the PNG.
    // Below both heels retain only material local to a foot, never a bare
    // horizontal strip of the floor attached to a single toe.
    if(!neutral && yAt(i)<toeY+step*4) {
      const near=feet.some(({toe,radius})=>Math.abs(xAt(i)-toe.x)<radius && yAt(i)>toe.y-.035*span)
      if(!near) continue
    }
    const red=data[d]!, green=data[d+1]!, blue=data[d+2]!
    if (data[d+3]! > 72 && (Math.max(red,green,blue)-Math.min(red,green,blue)>5 || Math.max(red,green,blue)<198)) mask[i]=1
  }
  const tint = new Vector3()
  const queue = new Int32Array(pixels)
  let end=0
  const push = (i:number) => {if(mask[i]===1){mask[i]=2;queue[end++]=i}}
  push(neutral?at(new Vector3(638,-586,0)):at(hip))
  for(let j=0;j<end;j++) for(const offset of stride) push(queue[j]!+offset)
  if (end<.012*pixels || end>.78*pixels) throw new Error(invalid)
  for (const i of [11,12,13,14,15,16,23,24,25,26,27,28]) {
    if (!neutral && mask[at(rest[i]!)]!==2) throw new Error(invalid)
  }
  const waist = hip.clone().lerp(shoulder,.48)
  let spot = neutral?at(new Vector3(638,-408,0)):at(waist)
  for (let off=1; mask[spot]!==2 && off<span*.5/step; off++) {
    if (mask[spot-off]===2) spot-=off
    else if(mask[spot+off]===2) spot+=off
  }
  if(mask[spot]!==2) throw new Error(invalid)
  let a = spot, b = a
  while (mask[a]===2) a--
  while (mask[b]===2) b++
  waist.x = (xAt(a)+xAt(b))/2
  rest[17]=mid(17,19); rest[18]=mid(18,20)
  rest.push(hip,waist,shoulder,shoulder.clone().lerp(head,.56),head.clone().lerp(shoulder,-.29))
  for(const i of [7,8,11,12]) rest[i]!.z=-points[i]!.z*width
  const origin=hip.clone()
  for(const point of rest) point.sub(origin).divideScalar(span)

  // Infer foreshortening of the two limbs from their longer observed twin.
  // The missing coordinate changes depth only. Original pixel positions stay fixed.
  for (const i of [5,6,7,13,14,15]) {
    const pair = [chains[i]!,chains[i+4]!]
    const lengths = pair.map(([a,b])=>Math.hypot(rest[a]!.x-rest[b]!.x,rest[a]!.y-rest[b]!.y))
    const target = Math.max(...lengths)
    for(const [a,b] of pair) {
      const start = rest[a]!, endPoint = rest[b]!
      endPoint.z = start.z
      const lift = Math.sqrt(Math.max(0,target**2-start.distanceToSquared(endPoint)))
      endPoint.z += lift*(i===14?-1:1)
    }
  }
  if(neutral){
    neutralBones(rest)
    for(const i of [11,12,13,14,15,16,23,24,25,26,27,28]){
      const p=rest[i]!.clone().multiplyScalar(306.14).add(new Vector3(638,-586,0))
      if(mask[at(p)]!==2) throw new Error(invalid)
    }
  }
  const bones=chains.map(([from,to])=>{
    const start=rest[from]!, diff=rest[to]!.clone().sub(start)
    if(diff.length()<.025) throw new Error(invalid)
    return {start,diff,inv:1/(diff.x*diff.x+diff.y*diff.y)}
  })
  const vertex=new Int32Array(pixels).fill(-1)
  const ids=new Float32Array(end*8), weights=new Float32Array(end*8)
  const xyz=new Float32Array(end*6), uv=new Float32Array(end*4)
  const scores=new Float64Array(bones.length)
  const depths=new Float64Array(bones.length)
  const indices:number[]=[]
  const sample = new Vector3()
  // Diffuse the nearest-bone assignments only through connected material.
  // This keeps the head separate from a raised arm even at a narrow gap.
  const fields = chains.map(()=>new Float32Array(pixels))
  let count=0
  for(let i=0;i<pixels;i++){
    if(mask[i]!==2) continue
    const src=remap ? remap[i]! : 4*(Math.floor(-yAt(i))*width+Math.floor(xAt(i)))
    tint.x+=data[src]!
    tint.y+=data[src+1]!
    tint.z+=data[src+2]!
    vertex[i]=count++
    const x=xAt(i),y=yAt(i)
    if (neutral) sample.set(x-638,586+y,0).divideScalar(306.14)
    else sample.set((x-origin.x)/span,(y-origin.y)/span,0)
    let best=Infinity
    for(let b=0;b<bones.length;b++){
      const {start,diff,inv}=bones[b]!
      const dx=sample.x-start.x,dy=sample.y-start.y
      const t=Math.max(0,Math.min(1,(dx*diff.x+dy*diff.y)*inv))
      const dist=(dx-diff.x*t)**2+(dy-diff.y*t)**2
      scores[b]=dist
      best=Math.min(best,dist)
    }
    const nearest = scores.indexOf(best)
    // Keep the narrow bridge between thighs attached to the pelvic ring.
    // It must not fan out sideways when the legs separate.
    const bridge=Math.max(0,1-Math.abs(sample.x)*6)*Math.max(0,1-Math.abs(sample.y+.16)*5)
    fields[nearest]![i] = 1-bridge
    fields[12]![i]!+=bridge*.5
    fields[16]![i]!+=bridge*.5
  }
  const tmp = new Float32Array(pixels)
  const blur = Math.max(2,Math.round(.081*span/step))
  for (const field of fields) {
    for (const dir of [1,w,1,w]) {
      for (let k=0;k<end;k++) {
        const i = queue[k]!
        if(mask[i-dir]===2) continue
        let hi=i
        while(mask[hi+dir]===2)hi+=dir
        let sum=0
        for(let j=i;j<=Math.min(hi,i+blur*dir);j+=dir)sum+=field[j]!
        for(let j=i;j<=hi;j+=dir){
          const left=Math.max(i,j-blur*dir),right=Math.min(hi,j+blur*dir)
          tmp[j]=sum/(1+(right-left)/dir)
          if(left===j-blur*dir)sum-=field[left]!
          if(right<hi)sum+=field[right+dir]!
        }
      }
      field.set(tmp)
    }
  }
  // Relax the weight gradients at concave boundaries without diffusing
  // through background or changing the template silhouette.
  for(const field of fields){
    for(let step=0;step<5;step++){
      for(let k=0;k<end;k++){
        const i=queue[k]!
        let sum=field[i]!*2, total=2
        for(const off of stride) if(mask[i+off]===2){sum+=field[i+off]!;total++}
        tmp[i]=sum/total
      }
      field.set(tmp)
    }
  }
  // Solve the squared half-depth on the silhouette with zero boundary.
  // A cylinder has Laplacian -2, a sphere -4. This avoids ridges from a
  // nearest-edge depth and keeps every source pixel at its original X,Y.
  const depth = new Float32Array(pixels)
  const interior:number[]=[]
  for (let i=w;i<pixels-w;i++) {
    if(mask[i]===2 && stride.every(d=>mask[i+d]===2)) {
      interior.push(i)
      tmp[i]=1.85+2.2*fields[3]![i]!-1.27*fields[2]![i]!+.55*(fields[15]![i]!+fields[19]![i]!)
    }
  }
  for (let pass=0;pass<140;pass++){
    let change=0
    for (const i of interior) {
      const mean=(depth[i-w]!+depth[i+w]!+depth[i-1]!+depth[i+1]!+tmp[i]!)*.25
      const delta=mean-depth[i]!
      depth[i]=mean+.91*delta
      change=Math.max(change,Math.abs(delta))
    }
    if(change<.005)break
  }
  for(let i=0;i<pixels;i++){
    if(mask[i]!==2) continue
    const n=vertex[i]!
    const x=xAt(i),y=yAt(i)
    if (neutral) sample.set(x-638,586+y,0).divideScalar(306.14)
    else sample.set((x-origin.x)/span,(y-origin.y)/span,0)
    for(let b=0;b<bones.length;b++){
      const {start,diff,inv}=bones[b]!
      const t=Math.max(0,Math.min(1,((sample.x-start.x)*diff.x+(sample.y-start.y)*diff.y)*inv))
      depths[b]=start.z+diff.z*t
      scores[b]=fields[b]![i]!
    }
    const z=step/span*Math.sqrt(Math.max(0,depth[i]!))
    let total=0, baseZ=0
    for(let t=0;t<4;t++){
      let j=0
      for(let b=1;b<scores.length;b++) if(scores[b]!>scores[j]!) j=b
      ids[4*n+t]=j
      weights[4*n+t]=Math.max(0,scores[j]!)
      scores[j]=-1
    }
    // Fade the fourth influence continuously as a fifth becomes nearer.
    let cut=0
    for(const score of scores) cut=Math.max(cut,score)
    for(let t=0;t<4;t++) {
      const u=4*n+t
      const weight=weights[u]=Math.max(0,weights[u]!-Math.min(cut,weights[4*n]!*.99))
      total+=weight
      baseZ+=depths[ids[u]!]!*weight
    }
    for(let t=0;t<4;t++) weights[4*n+t]=weights[4*n+t]!/total
    weights.copyWithin((n+end)*4,n*4,n*4+4)
    ids.copyWithin((n+end)*4,n*4,n*4+4)
    for(const j of [n,n+end]){
      const signed=(j===n ? z:-z)*(neutral?1.03:1)
      let py=sample.y, pz=baseZ/total+signed
      if(neutral){
        // Estimate the depth of the jaw, clavicles and instep in template units.
        const height=sample.y*306.14
        const side=sample.x*306.14
        const bump=(x:number,y:number,rx:number,ry:number)=>Math.exp(-(((side-x)/rx)**2+((height-y)/ry)**2))
        if(height>0){
          if(height>380) pz*=1-.09*Math.min(1,(height-380)/54)
          if(j===n){
            pz+=.055*bump(0,238,86,110)+.10*bump(48,265,40,37)+.10*bump(-48,265,40,37)
            pz+=.020*bump(0,68,65,76)
            pz+=.092*bump(0,425,45,32)+.018*bump(0,480,45,41)
            pz+=.028*bump(42,322,40,16)+.028*bump(-42,322,40,16)
          }else{
            pz-=.026*bump(0,490,48,52)
          }
        }
        if(height< -616){
          const u=Math.min(1,(-616-height)/60)
          pz=(131*u*u-7*Math.sin(2*Math.PI*u))/306.14+signed*(1-.58*u)
          py=(-616-46*(1-(1-u)**3)+8*Math.sin(Math.PI*u)**2)/306.14+signed*.76*Math.sin(1.85*u)
        }
      }
      xyz.set([sample.x,py,pz],3*j)
      if(remap){const d=remap[i]!/4;uv.set([(d%width)/width,1-Math.floor(d/width)/height],2*j)}
      else uv.set([x/width,1+y/height],2*j)
    }
    if(neutral)continue
    const l=vertex[i-1]!,t=vertex[i-w]!,tl=vertex[i-w-1]!
    if(l>=0 && t>=0){
      indices.push(n,t,l,n+end,l+end,t+end)
      if(tl>=0)indices.push(l,t,tl,l+end,tl+end,t+end)
    } else if(tl>=0 && l>=0)indices.push(n,tl,l,n+end,l+end,tl+end)
    else if(tl>=0 && t>=0)indices.push(n,t,tl,n+end,tl+end,t+end)
    if(l>=0 && (mask[i-w]!==2||mask[i+w]!==2))indices.push(l,n,n+end,l,n+end,l+end)
    if(t>=0 && (mask[i-1]!==2||mask[i+1]!==2))indices.push(t,n,n+end,t,n+end,t+end)
  }
  if(neutral){
    // Front and back share all contour vertices. Do not run a strip of
    // zero-area faces along the seam: it catches the light on every turn.
    const face=(a:number,b:number,c:number)=>{
      const p=vertex[a]!,q=vertex[b]!,r=vertex[c]!
      if(p<0||q<0||r<0)return
      indices.push(p,q,r,p+(depth[a]?end:0),r+(depth[c]?end:0),q+(depth[b]?end:0))
    }
    for(let i=w+1;i<pixels;i++){
      const t=i-w,l=i-1,tl=t-1
      if(vertex[t]!<0 || vertex[l]!<0){face(i,tl,l);face(i,t,tl)}
      else{face(i,t,l);face(l,t,tl)}
    }
    relaxSkin(xyz,indices)
  }
  return {neutral,tint:tint.divideScalar(255*end),rest,xyz,ids,weights,uv,indices,span,origin,width,height}
}

// Relax only the bind mesh. Both charts share the silhouette rim.
function relaxSkin(xyz:Float32Array,tri:number[]) {
  const out=new Float32Array(xyz.length), count=new Uint16Array(xyz.length/3)
  for(let k=0;k<15;k++){
    out.fill(0)
    for(let i=0;i<tri.length;i++){
      const a=tri[i]!, b=tri[i%3===2?i-2:i+1]!
      if(!k)count[a]=count[a]!+1
      for(let j=0;j<3;j++)out[a*3+j]=out[a*3+j]!+xyz[b*3+j]!
    }
    for(let i=0;i<xyz.length;i++){
      const n=count[Math.floor(i/3)]!
      if(n)xyz[i]=xyz[i]!*.32+.68*out[i]!/n
    }
  }
}
