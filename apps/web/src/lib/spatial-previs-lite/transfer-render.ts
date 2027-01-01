import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Matrix4, Mesh, OrthographicCamera, PlaneGeometry, Quaternion,
  Scene, ShaderMaterial, Texture, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget, DepthTexture,
} from 'three'
import { chestPass } from './transfer-weight'
import { headBasis } from './transfer-head'
import { chains, type Binding } from './transfer-template'

const direction=(pose: Vector3[],a:number,b:number) => pose[b]!.clone().sub(pose[a]!).normalize()

// Each transform is a rigid motion in the rest image's own frame. Dual
// quaternion blending keeps joint volume while both sides share the same UV.
export function moveRig(rest: Vector3[], pose: Vector3[]) {
  // Follow the pelvic and shoulder axes through a turn. Taking the
  // shortest arc of each limb in isolation twists the two hips apart.
  const basis = (p:Vector3[],a:number,b:number,side:number) => {
    const y=direction(p,a,b)
    const z=direction(p,side+1,side).cross(y).normalize()
    if (z.lengthSq()<1e-9) return new Quaternion()
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(y.clone().cross(z),y,z))
  }
  const sole = (p:Vector3[],ankle:number) => {
    const z=direction(p,ankle,ankle+4)
    const x=new Vector3(0,1,0).cross(z)
    if(x.lengthSq()<1e-8) x.set(1,0,0)
    x.normalize()
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,z.clone().cross(x),z))
  }
  const rotations = new Map<number,Quaternion>()
  return chains.map(([a,b])=>{
    const source=direction(rest,a,b), target=direction(pose,a,b)
    const turn = (b===31 || b===32) ? sole(pose,a).multiply(sole(rest,a).invert()) :
      b===37 ? headBasis(pose).multiply(headBasis(rest).invert()) :
      (a===33&&b===34) || a===34
      ? basis(pose,a,b,a===33?23:11).multiply(basis(rest,a,b,a===33?23:11).invert())
      : rotations.get(a)!.clone()
    const from=source.applyQuaternion(turn)
    if(a===11||a===12){
      // A raised arm can be almost antiparallel to a hanging arm. Pass
      // through the outward direction so it folds about the shoulder.
      const lateral=direction(pose,35,a)
      turn.premultiply(new Quaternion().setFromUnitVectors(from,lateral))
      from.copy(lateral)
    }
    turn.premultiply(new Quaternion().setFromUnitVectors(from,target))
    if(a===33&&b===34) rotations.set(33,turn)
    rotations.set(b,turn)
    const offset=pose[a]!.clone().sub(rest[a]!.clone().applyQuaternion(turn))
    const dual=new Quaternion(offset.x*.5,offset.y*.5,offset.z*.5,0).multiply(turn)
    return {turn,dual}
  })
}

// The studio bind has a supinated right palm. When both hands brace on
// the front of the thighs, roll it inward. Ignore brief passes and leave
// lifted wrists, hand positions and all non-studio bindings alone.
function braceTrack(take:Vector3[][], turns:Quaternion[]) {
  const contact=take.map((p,i)=>{
    const across=direction(p,24,23)
    return [0,1].every(j=>{
      const hip=p[23+j]!, leg=p[25+j]!.clone().sub(hip)
      const tip=p[17+j]!.clone().sub(hip), along=tip.dot(leg)/leg.lengthSq()
      if(along<.07 || along>1) return false
      tip.addScaledVector(leg,-along)
      if(tip.length()>.44*leg.length()) return false
      const front=leg.clone().cross(across).normalize()
      if(tip.normalize().dot(front)<.65 || direction(p,15+j,17+j).dot(leg.normalize())<.55) return false
      return !j || new Vector3(.33,0,.94).applyQuaternion(turns[i]!).dot(tip)>.25
    })
  })
  for(let i=0;i<contact.length;){
    if(!contact[i]) { i++; continue }
    const start=i
    while(contact[i]) i++
    if(i-start<12) contact.fill(false,start,i)
  }
  return contact.map((_,i)=>{
    let sum=0,count=0
    for(let k=Math.max(0,i-16);k<=Math.min(i+16,contact.length-1);k++){
      const weight=17-Math.abs(k-i)
      if(contact[k]) sum+=weight
      count+=weight
    }
    return sum/count
  })
}

// When the elbow folds nearly back on itself, the shortest rotation flips
// between two solutions. Unwrap the axial roll over the take and distribute
// it in time without moving either endpoint. Precompute for random seeks.
export function skinTrack(rest:Vector3[],take:Vector3[][],studio=false){
  const frames=take.map(p=>moveRig(rest,p))
  const crossing=studio ? chestPass(take,60) : undefined
  const hand=chains.findIndex(([a])=>a===16)
  const brace=studio ? braceTrack(take,frames.map(row=>row[hand]!.turn)) : undefined
  for(const [j,[a,b]] of chains.entries()){
    if(a<13||a>16) continue
    const axes=take.map(p=>direction(p,a,b))
    const roll=[0]
    for(let i=1;i<frames.length;i++){
      const q=new Quaternion().setFromUnitVectors(axes[i-1]!,axes[i]!).multiply(frames[i-1]![j]!.turn)
      const r=frames[i]![j]!.turn.clone().multiply(q.invert())
      const angle=2*Math.atan2(axes[i]!.dot(new Vector3(r.x,r.y,r.z)),r.w)
      roll.push(roll[i-1]!+Math.atan2(Math.sin(angle),Math.cos(angle)))
    }
    for(let i=0;i<frames.length;i++){
      let sum=0,count=0
      for(let k=Math.max(0,i-7);k<=Math.min(i+7,frames.length-1);k++){
        const weight=8-Math.abs(k-i)
        sum+=weight*roll[k]!;count+=weight
      }
      const joint=frames[i]![j]!
      const inward=(brace?.[i]??0)*(a===16 ? 2.4 : a===14 ? 1.15 : 0)
      // The two studio palms have different bind rolls. Share the turn
      // with the forearm so the wrist does not absorb the full rotation.
      const pronation=Math.abs(crossing?.[i]??0)*(a===14 || a===16 ? 1.25 : 2.35)*(a<15 ? .5 : 1)
      joint.turn.premultiply(new Quaternion().setFromAxisAngle(axes[i]!,sum/count-roll[i]!-inward-pronation))
      const t=take[i]![a]!.clone().sub(rest[a]!.clone().applyQuaternion(joint.turn))
      joint.dual.set(t.x*.5,t.y*.5,t.z*.5,0).multiply(joint.turn)
    }
  }
  return new Map(take.map((p,i)=>[p,frames[i]!]))
}

export function transferRenderer(canvas: HTMLCanvasElement, image: HTMLImageElement, binding: Binding, h: number, center: number, take:Vector3[][]) {
  const track=skinTrack(binding.rest,take)
  const r = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: false })
  r.setSize(1920,1080,false)
  const scene = new Scene(), display = new Scene()
  scene.background = new Color(0xffffff)
  const camera = new OrthographicCamera(-h*8/9,h*8/9,center+h/2,center-h/2,.1,20.1)
  camera.position.z = 10
  const target = new WebGLRenderTarget(1920,1080,{samples:binding.neutral?4:0,depthTexture:new DepthTexture(1920,1080)})
  const texture = new Texture(image)
  texture.needsUpdate=true
  const rotation=chains.map(()=>new Vector4()),offset=chains.map(()=>new Vector4())
  const original = new ShaderMaterial({
    side: DoubleSide, uniforms: { openLegs:{value:0},relight:{value:binding.neutral},tint:{value:binding.tint},art:{value:texture},q:{value:rotation},d:{value:offset} },
    vertexShader: `attribute vec4 joints; uniform float openLegs;
      attribute vec4 weights;
      uniform vec4 q[${chains.length}];
      uniform vec4 d[${chains.length}];
      varying vec2 v; varying vec3 N;
      void main(){
        vec4 a=vec4(0.),b=vec4(0.);
        for(int k=0;k<4;k++){
          int j=int(joints[k]);
          float weight=dot(q[j],q[int(joints.x)])<0.?-weights[k]:weights[k];
          a+=q[j]*weight;
          b+=d[j]*weight;
        }
        float factor=1./max(length(a),.0001);
        a*=factor;b*=factor;
        vec3 local=position;
        vec2 bridge=(local.xy-vec2(0.,-.258))*vec2(4.7,5.);
        local.y+=openLegs*exp(-dot(bridge,bridge));
        vec3 p=local+2.*cross(a.xyz,cross(a.xyz,local)+a.w*local);
        p+=2.*(a.w*b.xyz-b.w*a.xyz+cross(a.xyz,b.xyz));
        N=normal+2.*cross(a.xyz,cross(a.xyz,normal)+a.w*normal);
        v=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `varying vec2 v; uniform sampler2D art;
      varying vec3 N;
      uniform bool relight;
      uniform vec3 tint;
      void main(){
        vec3 source=texture2D(art,v).rgb;
        if(relight){
          vec3 n=normalize(N);
          n.z=abs(n.z);
          float key=dot(n,normalize(vec3(.78,.67,.53)));
          float bounce=dot(n,normalize(vec3(-.7,.66,-.35)));
          float fill=pow(1.-abs(n.z),3.);
          float shine=pow(max(0.,dot(n,normalize(vec3(.5,.6,1.)))),12.);
          float lum=.195*(key-.38)+.09*max(0.,bounce)+.091*fill+.066*shine;
          source=mix(tint+lum*vec3(.88,.97,1.08),source,.135);
        }
        gl_FragColor=vec4(source,1.);
      }`,
  })
  const surface=new BufferGeometry()
  surface.setAttribute('position',new BufferAttribute(binding.xyz,3))
  surface.setAttribute('joints',new BufferAttribute(binding.ids,4))
  surface.setAttribute('weights',new BufferAttribute(binding.weights,4))
  surface.setAttribute('uv',new BufferAttribute(binding.uv,2))
  surface.setIndex(binding.indices)
  surface.computeVertexNormals()
  const actor=new Mesh(surface,original)
  actor.frustumCulled=false
  scene.add(actor)
  const floor = new Vector4(), contact = new Vector4()
  const finish = new ShaderMaterial({
    uniforms:{ contact:{value:contact},frame:{value:target.texture},depthMap:{value:target.depthTexture},floor:{value:floor},gate:{value:h},tint:{value:binding.tint},turn:{value:0} },
    vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`varying vec2 v;
      uniform sampler2D frame,depthMap;
      uniform vec4 floor,contact;
      uniform float gate,turn;
      uniform vec3 tint;
      float shadow(vec2 d,vec2 size){vec2 p=d/size;return exp(-dot(p,p));}
      void main(){
        float z=texture2D(depthMap,v).x;
        vec2 scale=vec2(1080./1920.,1.)/gate;
        if(z>.999){
          vec2 a=(v-contact.xy)/scale;
          vec2 b=(v-contact.zw)/scale;
          float f=.06*shadow((v-vec2(floor.x,floor.z))/scale,vec2(1.06,.053))
            +.2*max(exp(-max(floor.w,0.))*shadow(a,vec2(.23,.022)),exp(min(floor.w,0.))*shadow(b,vec2(.23,.022)));
          gl_FragColor=vec4(vec3(1.)-f*vec3(.92,.97,1.),1.);return;
        }
        vec3 rgb=texture2D(frame,v).rgb;
        float sum=1.,ao=0.;
        vec2 slope=vec2(0.);float den=.00001;
        for(int i=0;i<24;i++){
          float phase=float(i)*2.39996,rad=(float(i)+.5)/24.;
          vec2 p=v+scale*vec2(cos(phase),sin(phase))*.096*rad;
          float dz=(z-texture2D(depthMap,p).x)*20.;
          float weight=(1.-rad)*(1.-smoothstep(.022,.105,abs(dz)));
          vec2 xy=(p-v)/scale;
          slope+=xy*dz*weight;
          den+=.5*dot(xy,xy)*weight;
          sum+=weight;rgb+=texture2D(frame,p).rgb*weight;
          // Contact shadow belongs to the occluded surface, including
          // where a wrist or chin passes in front of ivory of the same hue.
          ao+=smoothstep(.045,.15,dz)*(1.-smoothstep(1.3,2.4,dz))*(1.-.6*rad);
        }
        // Preserve the artwork in front view and soften baked shadows
        // that move onto the profile during a turn.
        vec3 normal=normalize(vec3(-slope/den,1.));
        float key=dot(normal,vec3(.61,.67,.42));
        vec3 soft=tint+vec3(.156,.175,.2)*(key-.36);
        gl_FragColor=vec4(mix(rgb/sum,soft,turn)-.013*ao,1.);
      }`,
  })
  const plane=new PlaneGeometry(2,2)
  const quad=new Mesh(plane,finish)
  quad.frustumCulled=false
  display.add(quad)
  return {
    draw(p:Vector3[], magnification=1){
      // Weak perspective for the whole performer. Move closer without
      // changing a single skeletal dimension or re-binding the surface.
      actor.scale.setScalar(magnification)
      // Preserve the arch between the thighs when both knees turn out.
      if(binding.neutral){
        const split=direction(p,23,25).sub(direction(p,24,26)).dot(direction(p,24,23))
        original.uniforms.openLegs!.value=.154*Math.max(0,Math.min(1,(split-.54)/.95))
      }
      const frames=track.get(p) ?? moveRig(binding.rest,p)
      frames.forEach(({turn,dual},i)=>{
        rotation[i]!.set(turn.x,turn.y,turn.z,turn.w)
        offset[i]!.set(dual.x,dual.y,dual.z,dual.w)
      })
      const yaw=1-Math.max(0,direction(p,12,11).dot(direction(binding.rest,12,11)))
      const swing=Math.max(0,...frames.map(f=>1-Math.abs(f.turn.w)))
      finish.uniforms.turn!.value=binding.neutral ? .02 : Math.min(.30,swing)+.46*Math.sqrt(yaw)
      const left=p[31]!.clone().multiplyScalar(magnification), right=p[32]!.clone().multiplyScalar(magnification)
      const sx=9/(16*h)
      const level=Math.min(left.y,right.y)
      const delta=left.y-right.y
      floor.set(.5+(left.x+right.x)*.5*sx,0,.5+(level-center)/h,Math.sign(delta)*Math.max(0,Math.abs(delta)-.075)*12)
      contact.set(
        .5+left.x*sx,.5+(Math.min(left.y,level+.075)-center)/h,
        .5+right.x*sx,.5+(Math.min(right.y,level+.075)-center)/h)

      r.setRenderTarget(target)
      r.render(scene,camera)
      r.setRenderTarget(null)
      r.render(display,camera)
    },
    dispose(){
      surface.dispose()
      original.dispose(); texture.dispose();target.dispose();plane.dispose();finish.dispose()
      r.dispose()
    },
  }
}
