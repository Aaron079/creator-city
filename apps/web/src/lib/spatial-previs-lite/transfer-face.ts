import { BufferAttribute, type BufferGeometry } from 'three'

// Coordinates in the CCD2 bind mesh, before the head is posed or scaled.
// Relief only. No portrait, eye texture, or face landmarks from the source.
function relief(x: number, y: number) {
  const bell = (u: number, v: number) => Math.exp(-u*u-v*v)
  const eye = (x-23)/12
  const lid = y-532-1.4*eye-1.8*eye*eye
  const lip = y-481-.007*x*x+.6*bell((x-4)/3,0)
  const orbit = 3.4*bell(eye*.73,(y-548+3*eye*eye)/6)
    -7.5*bell(eye*.76,(y-536)/11) + 5*bell(eye,(lid-3)/5.8)
    -2*bell(eye**2,lid/1.35) - .95*bell(eye,(y-540+2*eye*eye)/1.6)
    + 3*bell((x-29)/15,(y-517)/12)
  const nose = 9*bell(x/8,(y-518)/19) + 9.7*bell(x/7,(y-505)/7.3)
    + 5.4*bell((x-8)/4.5,(y-503)/4.5) - 2.6*bell((x-6)/2.8,(y-500)/1.9)
  const mouth = 6*bell(x/21,(y-481)/17)
    + 3.1*bell((x-4)/9,(lip-2.8)/3.3) + 3.7*bell(x/11,(lip+3)/3.4)
    - 1.9*bell((x/15)**2,lip/1.3) - 1.3*bell((x-15)/3,lip/3)
    + 6.5*bell(x/15,(y-463)/8) - 1.2*bell(x/10,(y-472)/3.4)
  return orbit + nose + mouth
}

// The original triangles span several times the width of a lid. Split
// shared edges only, including the triangle just outside each refined patch.
export function sculptStudioFace(geometry: BufferGeometry) {
  const p = geometry.getAttribute('position'), count = p.count
  const skin = geometry.getAttribute('surface'), joints = geometry.getAttribute('joints')
  const weights = geometry.getAttribute('weights')
  const selected: number[] = []
  const added: number[] = []
  const region = (x: number,y: number,z: number) => {
    x = Math.abs(x-2.7)
    if (z<=32 || x>=45 || y<453 || y>566) return 0
    // A third subdivision is only needed at the eyes, lips and nose.
    return (x<22 && y>473 && y<510) || (x>7 && x<40 && y>525 && y<546) ? 2 : 1
  }
  for (let i=0; i<count; i++) {
    if (skin.getX(i)!==0 || joints.getX(i)!==3) continue
    const z = p.getZ(i)*300
    // The chin belongs to the skull. Fade out the old neck influence
    // beneath the jaw so nodding cannot stretch the lips.
    const t = Math.min(1,Math.max(0,(z-6)/26))
    const neck = weights.getY(i)*(1-t*t*(3-2*t))
    weights.setXY(i,1-neck,neck)
    selected[i] = region(p.getX(i)*300,p.getY(i)*300,z)
  }
  const coord = (i: number, k: number) => i<count ? p.array[3*i+k]! : added[3*(i-count)+k]!
  const midpoints = new Map<number,number>()
  const split = (a: number, b: number) => {
    const key = Math.min(a,b)*0x100000000+Math.max(a,b)
    const old = midpoints.get(key)
    if (old!==undefined) return old
    const id = count+added.length/3
    for (let k=0;k<3;k++) added.push((coord(a,k)+coord(b,k))*.5)
    midpoints.set(key,id)
    selected[id] = region(coord(id,0)*300,coord(id,1)*300,coord(id,2)*300)
    return id
  }
  const triangles: number[] = []
  const refine = (a: number,b: number,c: number,level: number) => {
    const cutoff = level===1 ? 1 : 0
    const u = selected[a]!>cutoff, v = selected[b]!>cutoff, w = selected[c]!>cutoff
    if (level && ((u && v) || (v && w) || (w && u))) {
      if (!u) return refine(b,c,a,level)
      if (!v) return refine(c,a,b,level)
      const d = split(a,b)
      if (!w) {
        refine(a,d,c,level-1)
        refine(d,b,c,level-1)
      } else {
        const e = split(b,c), f = split(c,a)
        refine(a,d,f,level-1)
        refine(d,b,e,level-1)
        refine(f,e,c,level-1)
        refine(d,e,f,level-1)
      }
    } else triangles.push(a,b,c)
  }
  const index = geometry.index!.array
  for (let i=0; i<index.length; i+=3) refine(index[i]!,index[i+1]!,index[i+2]!,3)
  geometry.setIndex(triangles)
  const total = count+added.length/3
  for (const name of ['position','surface','joints','weights','seam']) {
    const original = geometry.getAttribute(name)
    const length = total*original.itemSize
    const data = original.array instanceof Uint8Array ? new Uint8Array(length) : new Float32Array(length)
    data.set(original.array)
    if (name==='position') data.set(added,3*count)
    if (name==='joints' || name==='weights') {
      for (let i=count;i<total;i++) data[i*4] = name==='joints' ? 3 : 255
    }
    geometry.setAttribute(name,new BufferAttribute(data,original.itemSize,original.normalized))
  }
  const position = geometry.getAttribute('position')
  for (let i=0;i<total;i++) {
    if (!selected[i]) continue
    const x = Math.abs(position.getX(i)*300-2.7), y = position.getY(i)*300
    const fade = Math.max(0,Math.min(1,(44-x)/10,(y-453)/7,(566-y)/10,(position.getZ(i)*300-32)/8))
    position.setZ(i, position.getZ(i)+fade*relief(x,y)/300)
  }
}
