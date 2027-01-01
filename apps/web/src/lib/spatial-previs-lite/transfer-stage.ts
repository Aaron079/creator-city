import {
  DataTexture, RedFormat, Texture, DoubleSide, Mesh, OrthographicCamera, PlaneGeometry, Quaternion,
  Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget, LinearMipmapLinearFilter,
} from 'three'
import { chains } from './transfer-template'
import { skinTrack } from './transfer-render'
import type { YogaSurface } from './transfer-yoga'
import { fabricLimit } from './transfer-fabric-limit'
import { fabricResponse } from './transfer-knit'
import { bodyVertex, bodyFragment, floorFragment } from './transfer-yoga-shaders'
import { fingerTrack, type FingerSample } from './transfer-fingers'

// Fitted fabric follows the skeleton, with a short critically damped release.
// Measure compression and torsion in the pelvis frame so camera motion has no influence.
function fabricTrack(take:Vector3[][]) {
  const state=[new Vector4(0,0,0,0),new Vector4(0,0,0,0)]
  const delay=state.map(v=>v.clone())
  const axis=(p:Vector3[],a:number,b:number)=>p[b]!.clone().sub(p[a]!).normalize()
  return take.map((p,i)=>{
    const up=axis(p,33,34), spine=axis(p,34,35), hips=axis(p,24,23)
    const front=hips.clone().cross(up).normalize()
    const twist=front.dot(axis(p,12,11))
    return state.map((x,s)=>{
      const side=1-s*2
      const bend=.5*(1-axis(p,23+s,25+s).dot(axis(p,25+s,27+s)))
      const pull=.5*(1+spine.dot(axis(p,11+s,13+s)))
      const sideLength=p[11+s]!.distanceTo(p[23+s]!)
      const target=new Vector4(Math.tanh((sideLength-1.1724)*4.2),twist*side,bend,pull)
      if(!i){x.copy(target);delay[s]!.copy(target)}
      x.lerp(target,.51)
      return delay[s]!.lerp(x,.44).clone()
    })
  })
}

function framing(take: Vector3[][]) {
  let left=Infinity,right=-Infinity,top=0,base=0
  for (const p of take) {
    for (const k of [11,12,13,14,15,16,17,18,23,24,25,26,27,28,31,32,37]) {
      const v=p[k]!, y=v.y*.99679-v.z*.08
      left=Math.min(left,v.x)
      right=Math.max(right,v.x)
      top=Math.max(top,y+(k===37 ? .42 : .23))
      base=Math.min(base,y-.12)
    }
  }
  const h=Math.max((right-left+.69)*9/16,top-base)*1.055
  return new Vector4((left+right)*.5,(top+base)*.5,h,2*h+4)
}

export async function studioRenderer(canvas:HTMLCanvasElement, surface:YogaSurface, sheet:Texture,
  rest:Vector3[], take:Vector3[][], hands:FingerSample[][], signal:AbortSignal, progress:(n:number)=>void) {
  const {geometry,pilots}=surface
  const track=skinTrack(rest,take,false), cloth=fabricTrack(take)
  bendRoll(track,take,rest)
  const fingerData=fingerTrack(hands,take,track)
  const simulated=await fabricResponse(surface,take,track,signal,progress)
  signal.throwIfAborted()
  const garment=new DataTexture(simulated,pilots.length,take.length,RedFormat)
  garment.unpackAlignment=1
  garment.needsUpdate=true
  const renderer=new WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
  renderer.debug.onShaderError=()=>{throw new Error('白模着色器未能启动，请检查浏览器硬件加速。')}
  renderer.setSize(1920,1080,false)
  renderer.setClearColor(0,0)
  const scene=new Scene(), camera=new OrthographicCamera()
  const light=new WebGLRenderTarget(1536,1536,{
    generateMipmaps:true,minFilter:LinearMipmapLinearFilter,
  })
  const depth=new WebGLRenderTarget(canvas.width,canvas.height)
  const viewport=new Vector2(canvas.width,canvas.height)
  const q=chains.map(()=>new Vector4()), d=chains.map(()=>new Vector4())
  const feet=[new Vector4(),new Vector4()], sole=[new Vector4(),new Vector4()]
  const uniforms={ fingers:{value:new Float32Array(22)},aspect:{value:16/9},invDistance:{value:0},sheet:{value:sheet},
    garment:{value:garment},tick:{value:0},q:{value:q},d:{value:d},feet:{value:feet},sole:{value:sole},framing:{value:framing(take)},clothState:{value:cloth[0]!},
    pass:{value:0},viewport:{value:viewport},
    depthMap:{value:depth.texture as typeof depth.texture | null},
    heightMap:{value:light.texture as typeof light.texture | null},
  }
  const body=new Mesh(geometry,new ShaderMaterial({
    side:DoubleSide,uniforms,vertexShader:bodyVertex,fragmentShader:bodyFragment,
  }))
  const limiter=fabricLimit(renderer,geometry,body.material)
  const floor=new Mesh(new PlaneGeometry(2,2),new ShaderMaterial({
    depthWrite:false,uniforms,fragmentShader:floorFragment,
    vertexShader:`varying vec2 coord;
      void main(){ coord=position.xy; gl_Position=vec4(coord,0.,1.); }`,
  }))
  floor.renderOrder=-1
  body.frustumCulled=floor.frustumCulled=false
  scene.add(floor,body)
  return {
    resize(width:number,height:number) {
      renderer.setSize(width,height,false)
      depth.setSize(width,height)
      viewport.set(width,height);uniforms.aspect.value=width/height
    },
    draw(index:number) {
      if(renderer.getContext().isContextLost())throw new Error('图形设备已中断，请重新打开动作迁移。')
      const pose=take[index]!
      uniforms.tick.value=index
      uniforms.fingers.value.set(fingerData.subarray(index*22,index*22+22))
      uniforms.clothState.value=cloth[index]!
      track.get(pose)!.forEach(({turn,dual},j)=>{
        q[j]!.set(turn.x,turn.y,turn.z,turn.w)
        d[j]!.set(dual.x,dual.y,dual.z,dual.w)
      })
      feet.forEach((v,s)=>{
        const a=pose[29+s]!, b=pose[31+s]!
        sole[s]!.set(b.x-a.x,b.z-a.z,Math.max(0,a.y),Math.max(0,b.y))
        v.set((a.x+b.x)*.5,(a.z+b.z)*.5,Math.max(0,Math.min(a.y,b.y)),0)
      })
      uniforms.pass.value=1
      uniforms.depthMap.value=null
      uniforms.heightMap.value=null
      floor.visible=false
      limiter?.solve()
      renderer.setRenderTarget(light)
      renderer.render(scene,camera)
      uniforms.pass.value=2
      renderer.setRenderTarget(depth)
      renderer.render(scene,camera)
      renderer.setRenderTarget(null)
      uniforms.pass.value=0
      uniforms.depthMap.value=depth.texture
      uniforms.heightMap.value=light.texture
      floor.visible=true
      renderer.render(scene,camera)
    },
    dispose(){
      limiter?.dispose()
      track.clear()
      sheet.dispose()
      garment.dispose()
      depth.dispose()
      light.dispose()
      for (const mesh of [floor,body]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      renderer.dispose()
    },
  }
}

// Fit axial rotation to the observed bend. Keep every joint location fixed.
function bendRoll(track:ReturnType<typeof skinTrack>,frames:Vector3[][],rest:Vector3[]){
  const front=new Vector3(0,0,1)
  const ramp=(x:number)=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)}
  for(const j of [13,14,17,18]){
    const [a,b]=chains[j]!,thigh=j%2===1
    const timed=frames.map(p=>{
      const axis=p[b]!.clone().sub(p[a]!).normalize()
      const hint=thigh?p[b]!.clone().sub(p[b+2]!).normalize():p[a]!.clone().sub(p[a-2]!).normalize()
      const r=track.get(p)![j]!.turn
      const start=front.clone().applyQuaternion(r).projectOnPlane(axis).normalize()
      const end=hint.projectOnPlane(axis)
      const alpha=ramp((end.length()-.14)/.55)
      const c=start.dot(end),s=start.clone().cross(end).dot(axis)
      const roll=Math.atan2(s,c)*ramp((c+.95)/.62)*alpha
      return {axis,roll}
    })
    for(let i=0;i<frames.length;i++){
      const p=frames[i]!,joint=track.get(p)![j]!
      let total=0,weight=0
      for(let k=Math.max(0,i-4);k<=Math.min(frames.length-1,i+4);k++){
        const w=5-Math.abs(k-i)
        total+=w*timed[k]!.roll
        weight+=w
      }
      const angle=total/weight
      joint.turn.premultiply(new Quaternion().setFromAxisAngle(timed[i]!.axis,thigh ? .78*Math.tanh(angle):1.27*Math.tanh(angle/1.27)))
      const t=p[a]!.clone().sub(rest[a]!.clone().applyQuaternion(joint.turn))
      joint.dual.set(t.x*.5,t.y*.5,t.z*.5,0).multiply(joint.turn)
    }
  }
}
