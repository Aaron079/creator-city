import { BufferAttribute, BufferGeometry, Texture, Vector3 } from 'three'

// CCY2 stores the approved neutral surface and fitted garment. The pose
// estimator and clothing solver supply all motion after the file is chosen.
export function yogaRest() {
  return [
    ...Array.from({length:7},()=>[0,1.79,-.02]),
    [.21,1.77,-.02],[-.21,1.77,-.02],[0,1.79,-.02],[0,1.79,-.02],
    [.41,1.16,0],[-.41,1.16,0],[.49,.55,0],[-.49,.55,0],
    [.64,-.1,.13],[-.64,-.1,.13],
    ...Array.from({length:6},(_,j)=>[j%2?-.64:.64,-.44,.19]),
    [.24,0,0],[-.24,0,0],[.28,-1.05,.05],[-.28,-1.05,.05],
    [.38,-2.27,-.01],[-.38,-2.27,-.01],[.38,-2.46,-.09],[-.38,-2.46,-.09],
    [.38,-2.46,.42],[-.38,-2.46,.42],[0,0,0],[0,.54,0],[0,1.16,0],[0,1.41,-.02],[0,1.79,-.02],
  ].map(row=>new Vector3().fromArray(row))
}

export function readYoga(buffer:ArrayBuffer) {
  const invalid=new Error('定稿人物资源不完整，请重新打开动作迁移。')
  if(buffer.byteLength<20 || new DataView(buffer).getUint32(0)!==0x43435932) throw invalid
  const header=new Uint32Array(buffer,4,4)
  const n=header[0]!, indices=header[1]!, samples=header[2]!, edges=header[3]!
  if(n!==398174 || indices!==2318088 || samples!==1975 || !edges ||
    20+n*88+indices*4+samples*28+edges*8!==buffer.byteLength) throw invalid
  const mesh=new Float32Array(buffer,20,n*13)
  const geometry=new BufferGeometry()
  let col=0
  for(const [name,size] of [['position',3],['joints',4],['weights',4],['surface',1],['sheetValue',1]] as const){
    const values=new Float32Array(n*size)
    for(let i=0;i<n;i++)for(let j=0;j<size;j++) values[i*size+j]=mesh[i*13+col+j]!
    geometry.setAttribute(name,new BufferAttribute(values,size))
    col+=size
  }
  let offset=20+mesh.byteLength
  geometry.setIndex(new BufferAttribute(new Uint32Array(buffer,offset,indices),1))
  offset+=4*indices
  for(const [name,size] of [['sleeve',1],['digit',4],['lattice',4]] as const){
    geometry.setAttribute(name,new BufferAttribute(new Float32Array(buffer,offset,n*size),size))
    offset+=n*size*4
  }
  geometry.computeVertexNormals()
  const pilots=new Uint32Array(buffer,offset,samples)
  const material=new Float32Array(buffer,offset+4*samples,6*samples)
  const links=new Uint32Array(buffer,offset+28*samples,edges*2)
  return {geometry,pilots,material,links}
}

export type YogaSurface=ReturnType<typeof readYoga>

export async function loadYoga(signal:AbortSignal) {
  const get=async (suffix:string)=>{
    const response=await fetch('/assets/spatial-previs/studio-yoga-v2.'+suffix,{signal,credentials:'omit',redirect:'error'})
    if(!response.ok) throw new Error('未能载入定稿白模，请重试。')
    return response.blob()
  }
  const [mesh,image]=await Promise.all([get('bin.gz'),get('png')])
  // Some static hosts already decode Content-Encoding.
  const encoded=new Uint8Array(await mesh.slice(0,2).arrayBuffer())
  const raw=encoded[0]===31 && encoded[1]===139 ?
    await new Response(mesh.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() :
    await mesh.arrayBuffer()
  const verify=async(data:ArrayBuffer,expected:string)=>{
    const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data))
    if(Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')!==expected)
      throw new Error('定稿人物与当前版本不匹配，请刷新后重试。')
  }
  await Promise.all([
    verify(raw,'1791dcb2028d6919ffa607802477c61300dfab02e58e090ceab9686b5988c086'),
    verify(await image.arrayBuffer(),'b62825210340580943fdbe5b788f2e92c33b2d50caafafeae1481e1c31f23d37'),
  ])
  signal.throwIfAborted()
  const surface=readYoga(raw)
  const bitmap=await createImageBitmap(image,{colorSpaceConversion:'none'})
  const sheet=new Texture(bitmap)
  sheet.flipY=false
  sheet.needsUpdate=true
  sheet.addEventListener('dispose',()=>bitmap.close())
  return {surface,sheet}
}
