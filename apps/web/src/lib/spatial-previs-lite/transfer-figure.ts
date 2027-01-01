import { BufferAttribute, BufferGeometry, MathUtils, Vector3 } from 'three'
import { sculptStudioFace } from './transfer-face'
import { chains } from './transfer-template'

// Neutral pivots of the dressed studio mesh, in the same axes as prepareTransfer.
// 33–37 are pelvis, waist, shoulder centre, neck and skull.
export function dancerRest() {
  const p = Array.from({ length: 38 }, () => new Vector3())
  p[34]!.set(0, 166, 0)
  p[35]!.set(0, 372.138, 0)
  p[36]!.set(0, 439.138, -13)
  p[37]!.set(0, 535, -13)
  for (const j of [0, 1]) {
    const side = j ? -1 : 1
    p[7+j]!.set(45 * side, 535, -13)
    p[11+j]!.set(121 * side, 372.138, 0)
    p[13+j]!.set(164.4 * side, 158.35, -5.345)
    p[15+j]!.set(177.7 * side, -19, 32.25)
    p[17+j]!.set(177.7 * side, -119, 47.25)
    p[23+j]!.set(74 * side, 0, 0)
    p[25+j]!.set(86 * side, -324.7, 16.23)
    p[27+j]!.set(97.46 * side, j ? -652.465 : -651.428, -.13)
    p[29+j]!.set(97.46 * side, -704, -40)
    p[31+j]!.set(97.46 * side, -704, 135)
  }
  return p.map(v => v.divideScalar(300))
}

// Shape the neutral costume once. Keep the bind lengths, sleeve attachment,
// toe contact and motion independent of the performer's appearance.
function tailorStudioMesh(mesh: BufferGeometry) {
  const p=mesh.getAttribute('position'), material=mesh.getAttribute('surface')
  const seam=mesh.getAttribute('seam')
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i)*300, y=p.getY(i)*300, z=p.getZ(i)*300
    const id=material.getX(i)
    if((id===0 || id===3) && y>422) {
      // Hair, bun and facial relief stay in the same skull frame.
      const scale=1-.074*MathUtils.smoothstep(y,422,465)
      p.setXYZ(i,x*scale/300,(535+(y-535)*scale)/300,(-13+(z+13)*scale)/300)
    } else if(id===1 && !seam.getW(i) && y>99 && y<238) {
      const waist=MathUtils.smoothstep(y,99,163)*(1-MathUtils.smoothstep(y,180,238))
      p.setX(i,x*(1-.064*waist)/300)
      p.setZ(i,z*(1-.032*waist)/300)
    } else if(id===2 && z<0 && y>=-150 && y<-50) {
      // Drape the rear panel across the seam, tapering to the original
      // waistband and inseam so a deep bend cannot pull a sharp notch.
      const t=-y
      const panel=MathUtils.smoothstep(t,50,94)*(1-MathUtils.smoothstep(t,116,150))
      const crease=(1-MathUtils.smoothstep(Math.abs(x),1,35))*MathUtils.smoothstep(-z,14,58)
      p.setZ(i,MathUtils.lerp(z,-99+.35*(t-90),.44*panel*crease)/300)
    } else if(id===2 && y < -150) {
      const t=-y, u=(t-324.7)/327.25
      const taper=MathUtils.smoothstep(t,150,325)*(.049+.077*MathUtils.smoothstep(t,380,568))
        *(1-.69*MathUtils.smoothstep(t,622,687))
      p.setX(i,MathUtils.lerp(x,Math.sign(x)*(86+11.46*u),taper)/300)
      p.setZ(i,MathUtils.lerp(z,16.23-16.36*u,taper)/300)
    }
  }
}

// CCD2 contains one neutral surface, four bone influences per vertex and no
// performance data. Unpack once, then animate entirely on the graphics card.
export function studioGeometry(buffer: ArrayBuffer) {
  const view = new DataView(buffer)
  const error = new Error('白模资源不完整，请重新打开动作迁移。')
  if (buffer.byteLength < 12 || view.getUint32(0) !== 0x43434432) throw error
  const n = view.getUint32(4,true), count = view.getUint32(8,true)
  if (!n || !count || count%3 || 12+n*20+count*4 !== buffer.byteLength) throw error
  const positions = new Float32Array(n*3)
  const joints = new Uint8Array(n*4), weights = new Uint8Array(n*4)
  const seam = new Float32Array(n*4)
  const material = new Uint8Array(n)
  for (let i=0; i<n; i++) {
    const offset=12+i*20
    for (let k=0; k<3; k++) positions[3*i+k]=view.getInt16(offset+k*2,true)/9600
    for (let k=0; k<4; k++) {
      joints[4*i+k]=view.getUint8(offset+6+k)
      weights[4*i+k]=view.getUint8(offset+10+k)
      if (joints[4*i+k]!>=chains.length) throw error
    }
    material[i]=view.getUint8(offset+14)
    // Sleeve pattern coordinate and corresponding armhole point.
    seam[4*i+3]=Math.min(1,view.getUint8(offset+15)/78)
    for(let k=0;k<3;k++) seam[4*i+k]=view.getInt8(offset+16+k)/300
  }
  const geometry = new BufferGeometry()
  geometry.setIndex(new BufferAttribute(new Uint32Array(buffer,12+n*20,count),1))
  geometry.setAttribute('position',new BufferAttribute(positions,3))
  geometry.setAttribute('joints',new BufferAttribute(joints,4))
  geometry.setAttribute('weights',new BufferAttribute(weights,4,true))
  geometry.setAttribute('surface',new BufferAttribute(material,1))
  geometry.setAttribute('seam',new BufferAttribute(seam,4))
  sculptStudioFace(geometry)
  tailorStudioMesh(geometry)
  geometry.computeVertexNormals()
  return geometry
}

export function stabilizeShoulders(take: Vector3[][], rest: Vector3[]) {
  // Keep the shoulder girdle perpendicular to the spine through a tilt.
  // Isolated tracking errors should not pull the sleeve through the chest.
  const axes = take.map(p => p[11]!.clone().sub(p[12]!).normalize())
  for (const [i,p] of take.entries()) {
    const axis = new Vector3()
    for (let j=Math.max(0,i-3); j<=Math.min(take.length-1,i+3); j++)
      axis.addScaledVector(axes[j]!,4-Math.abs(i-j))
    const up = p[35]!.clone().sub(p[34]!).normalize()
    axis.normalize().addScaledVector(up,-.9*axis.dot(up))
    if (axis.lengthSq()<.01) axis.subVectors(p[23]!,p[24]!)
    axis.normalize()
    for (const s of [0,1]) {
      const delta=p[35]!.clone().addScaledVector(axis,(s?-1:1)*rest[35]!.distanceTo(rest[11+s]!)).sub(p[11+s]!)
      for (const j of [11,13,15,17]) p[j+s]!.add(delta)
    }
  }
}

// Interpolate in space, then reconstruct chains from the pelvis so elbows
// and knees retain their bind lengths even in rapid changes of direction.
export function halfFrames(take: Vector3[][], rest: Vector3[]) {
  const lengths = chains.map(([a,b])=>rest[a]!.distanceTo(rest[b]!))
  return take.flatMap((p,i) => {
    const next=take[i+1]
    if (!next) return [p,p.map(v=>v.clone())]
    const left=take[i-1] ?? p, right=take[i+2] ?? next
    const middle=p.map((v,k)=>v.clone().add(next[k]!).multiplyScalar(.5625)
      .addScaledVector(left[k]!,-.0625).addScaledVector(right[k]!,-.0625))
    for (const [j,[a,b]] of chains.entries()) {
      const offset=middle[b]!.sub(middle[a]!)
      if (offset.lengthSq()<1e-10) offset.subVectors(p[b]!,p[a]!)
      offset.setLength(lengths[j]!).add(middle[a]!)
    }
    return [p,middle]
  })
}

// The ankle-to-toe angle determines pitch. The sole basis in moveRig
// keeps the lateral axis horizontal, so only Y and Z affect ground height.
export function shoeLift(geometry: BufferGeometry, rest: Vector3[]) {
  const position=geometry.getAttribute('position'), surface=geometry.getAttribute('surface')
  const joints=geometry.getAttribute('joints')
  const shoes=[27,28].map((ankle,side) => {
    const offsets:number[]=[]
    for(let k=0;k<position.count;k++) {
      if(surface.getX(k)===4 && joints.getX(k)===15+side*4)
        offsets.push(position.getY(k)-rest[ankle]!.y,position.getZ(k)-rest[ankle]!.z)
    }
    if (!offsets.length) throw new Error('人物模型缺少舞鞋数据。')
    const pitch=(p:Vector3[])=>{
      const a=p[ankle]!, b=p[ankle+4]!
      return Math.atan2(b.y-a.y,Math.hypot(b.x-a.x,b.z-a.z))
    }
    const neutral=pitch(rest)
    return (p:Vector3[])=>{
      const angle=pitch(p)-neutral, c=Math.cos(angle), s=Math.sin(angle)
      let low=Infinity
      for(let k=0;k<offsets.length;k+=2)
        low=Math.min(low,c*offsets[k]!+s*offsets[k+1]!)
      return p[ankle]!.y+low
    }
  })
  return (p:Vector3[])=>{
    const goal=Math.max(0,Math.min(p[29]!.y,p[30]!.y,p[31]!.y,p[32]!.y))
    return goal-Math.min(shoes[0]!(p),shoes[1]!(p))
  }
}

export function settleShoes(geometry: BufferGeometry, rest: Vector3[], take: Vector3[][]) {
  const lift=shoeLift(geometry,rest)
  for(const p of take) {
    const shift=lift(p)
    for (const v of p) v.y+=shift
  }
}
