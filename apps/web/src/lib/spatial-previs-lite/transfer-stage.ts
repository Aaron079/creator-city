import {
  BufferGeometry, DoubleSide, Mesh, OrthographicCamera, PlaneGeometry, Scene,
  LinearMipmapLinearFilter, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { chains } from './transfer-template'
import { clothTrack } from './transfer-cloth'
import { skinTrack } from './transfer-render'

// Render the same surface from the softbox and camera. Height bands keep
// contact shadows sharp while blurring the shadow of a raised limb.
const projection = `
  uniform vec4 framing;
  vec2 lightUV(vec3 p) {
    return .5+(p.xz+vec2(.47,-1.10)*p.y-vec2(framing.x,0.))/framing.w;
  }
`
const shadows = projection + `
  uniform sampler2D heightMap;
`
const bodyShadows = shadows + `
  const mat2 spin=mat2(-.7374,-.6755,.6755,-.7374);
  float shade(vec3 p) {
    vec2 uv=lightUV(p), v=vec2(.82,.57);
    float gap=0., count=1., occ=0.;
    for(int i=0;i<6;i++) {
      float h=textureLod(heightMap,uv+v*.021/framing.w,0.).a*8.-p.y;
      if(h>.045){ gap+=h; count+=1.; }
      v=spin*v;
    }
    float radius=clamp((gap+.12)*.55/count,.041,.32);
    for(int i=0;i<20;i++) {
      float r=radius*(float(i)+.5)/20.;
      float h=textureLod(heightMap,uv+v*r/framing.w,0.).a*8.-p.y;
      occ+=smoothstep(.016+r,.052+1.55*r,h);
      v=spin*v;
    }
    return occ/20.;
  }
`
const bodyVertex = projection + `
  attribute vec4 joints, weights, seam;
  attribute float surface;
  uniform vec4 q[20], d[20], clothState[2];
  uniform int pass;
  varying vec3 point, n;
  varying float materialId;
  vec3 turn(vec4 r,vec3 v) { return v+2.*cross(r.xyz,cross(r.xyz,v)+r.w*v); }
  vec3 rigid(int j, vec3 v) {
    vec4 r=q[j], t=d[j];
    return turn(r,v)+2.*(r.w*t.xyz-t.w*r.xyz+cross(r.xyz,t.xyz));
  }
  void main() {
    vec4 a=vec4(0.), b=vec4(0.);
    for(int i=0;i<4;i++) {
      int j=int(joints[i]);
      float w=dot(q[j],q[int(joints.x)])<0.?-weights[i]:weights[i];
      a+=w*q[j]; b+=w*d[j];
    }
    float inv=inversesqrt(max(dot(a,a),1.e-8));
    a*=inv; b*=inv;
    point=turn(a,position)+2.*(a.w*b.xyz-b.w*a.xyz+cross(a.xyz,b.xyz));
    n=turn(a,normal);
    // Shoulder cap and chest share an armhole. Apply the same oblique
    // pull to both sides of the seam, fading out towards collar and cuff.
    if(surface==1.) {
      float side=sign(position.x), u=seam.w;
      vec4 arm=q[side>0.?5:9];
      vec3 pivot=vec3(side*.403333,1.24046,0.);
      vec3 down=normalize(vec3(side*.203,-1.,-.025));
      vec3 axis=turn(arm,down);
      vec3 up=turn(q[1],vec3(0.,1.,0.));
      float lift=smoothstep(-.88,.95,dot(up,axis));
      vec3 front=turn(q[1],vec3(0.,0.,1.));
      float forward=dot(front,axis);
      vec3 sewn=u>0.?pivot+seam.xyz:position;
      float edge=smoothstep(.17,.36,abs(sewn.x))*smoothstep(.77,1.23,sewn.y);
      float reach=smoothstep(.21,.72,forward)*smoothstep(-.35,.26,-dot(axis,turn(q[1],vec3(side,0.,0.))));
      vec3 pull=vec3(-.021*side*abs(forward),.054*lift,.081*forward);
      point+=turn(q[1],pull)*edge*(1.-u)*(1.-u);
      if(u>0.) {
        vec3 root=seam.xyz*(1.-u)*(1.-u);
        vec3 tail=position-pivot-root;
        float tension=max(0.,dot(turn(q[1],seam.xyz),axis))-max(0.,dot(seam.xyz,down));
        point+=turn(arm,tail)-turn(q[1],tail)+axis*(1.55*u*(1.-u)*tension-.087*lift*u);
        vec4 outward=vec4(q[1].y,-q[1].x,q[1].w,-q[1].z)*side;
        if(dot(q[1]+outward,arm)<0.) arm=-arm;
        n=turn(normalize(mix(q[1],arm,smoothstep(0.,.76,u))),normal);
        float cap=smoothstep(.98,1.32,sewn.y)*reach;
        point+=u*(1.-u)*(n*(.052*lift+.064*reach)+turn(q[1],vec3(-.08*side,-.11,0.))*cap);
      } else {
        float hem=mix(clothState[1].w,clothState[0].w,smoothstep(-.28,.28,position.x));
        float drag=hem*(1.-smoothstep(.33,.90,position.y));
        float fold=sin(38.*position.y-5.*abs(position.x)+drag*2.);
        point+=turn(q[0],vec3(0.,.038*drag,0.))+n*(.006*fold*drag);
      }
    } else if(surface==2.) {
      vec4 state=clothState[position.x>0.?0:1];
      float t=-position.y, cuff=smoothstep(1.45,2.28,t);
      // Interpolate the fabric from belt to thigh on a broader band
      // than the body. The two panels must meet continuously at x=0.
      int leg=position.x>0.?13:17;
      float reach=smoothstep(-.17,.63,t)*smoothstep(0.,.25,abs(position.x));
      reach=mix(reach,1.,smoothstep(.39,.82,t));
      vec3 left=turn(q[13],vec3(0.,-1.,0.)), right=turn(q[17],vec3(0.,-1.,0.));
      float curl=smoothstep(-.10,.60,dot(turn(q[0],vec3(0.,1.,0.)),(left+right)*.5));
      float open=smoothstep(.39,1.41,dot(turn(q[0],vec3(1.,0.,0.)),left-right));
      // As a forward bend closes the hip, preserve the original dual
      // quaternion shape instead of flattening the inseam onto the leg.
      float hipPress=1.-smoothstep(.51,.84,t);
      vec3 from=rigid(0,position), to=rigid(leg,position);
      point=mix(point,mix(from,to,reach),(.70+.11*open)*(1.-curl)*hipPress);
      // Folds gather on the compressed side of the knee. Keep the
      // waistband closed even when the thigh twists under the torso.
      float crease=t-1.04+.27*(abs(position.x)-.29)+.31*position.z;
      float press=state.z*exp(-18.*crease*crease);
      float inner=1.-smoothstep(.02,.28,abs(position.x));
      float saddle=(t-.38)*6.;
      point-=turn(q[0],vec3(0.,.129*open,0.))*inner*exp(-saddle*saddle);
      float wrinkle=.018*press*sin(crease*32.)*(.7-position.z);
      point+=n*(wrinkle+.009*cuff*cos(38.*t-9.*position.z+state.z*4.));
      point.xz+=cuff*state.xy;
      float ease=smoothstep(.10,.27,position.y);
      point-=turn(q[0],vec3(position.x,0.,position.z))*.075*ease;
      // Round the cuff over the instep in the shoe's own frame. A soft
      // floor constraint prevents a dragging hem slicing through the stage.
      int shoe=position.x>0.?15:19;
      vec4 r=q[shoe];
      vec3 shoeOrigin=rigid(shoe,vec3(0.));
      vec3 local=turn(vec4(-r.xyz,r.w),point-shoeOrigin);
      float center=(abs(local.x)-.325)/.16;
      float lift=.104*exp(-center*center)*smoothstep(.01,.23,local.z);
      point+=turn(r,vec3(0.,lift*cuff,0.));
      float touch=max(0.,.12-point.y);
      point.y+=touch*touch/(touch+.079);
    }
    materialId=surface;
    if(pass==1) gl_Position=vec4(lightUV(point)*2.-1.,.92-.236*point.y,1.);
    else {
      float y=point.y*.98712-point.z*.16;
      gl_Position=vec4((vec2(point.x,y)-framing.xy)*vec2(1.125,2.)/framing.z,
                       -(point.z*.98712+point.y*.16)*.066,1.);
    }
  }
`
const bodyFragment = bodyShadows + `
  uniform int pass;
  varying vec3 point, n;
  varying float materialId;
  uniform sampler2D depthMap;
  uniform vec2 viewport;
  float relief(vec2 uv, float z) {
    vec2 p=texture2D(depthMap,uv).rg;
    return (p.x+p.y/255.-.5)*32.-z;
  }
  // Fit a local plane in view space across triangles of the deformed cloth.
  // Reject depth jumps at crossed limbs and keep the skin normal when the
  // samples are nearly collinear or already agree with the small folds.
  vec3 clothNormal(vec3 normal, float z) {
    vec2 uv=gl_FragCoord.xy/viewport;
    vec2 dir=vec2(.6,.8);
    vec2 g=vec2(0.);
    vec3 h=vec3(0.);
    for(int i=0;i<10;i++){
      float t=(float(i)+.5)/10.;
      vec2 d=dir*(.013+t*t*.042);
      float dz=relief(uv+d*vec2(.5625,1.)/framing.z,z);
      float w=1.-smoothstep(.014,.078,abs(dz));
      w/=dot(d,d)+dz*dz*.21;
      g+=w*d*dz;
      h+=w*d.xxy*d.xyy;
      dir=spin*dir;
    }
    float det=h.x*h.z-h.y*h.y;
    vec2 grad=mat2(h.z,-h.y,-h.y,h.x)*g;
    vec3 slope=normalize(vec3(-grad,max(det,.0001)));
    float k=smoothstep(.85,5.6,det)*(1.-smoothstep(.86,.99,dot(normal,slope)));
    return normalize(mix(normal,slope,k*.81));
  }
  float ambient(vec3 normal, float z, float cloth) {
    vec2 uv=gl_FragCoord.xy/viewport, dir=vec2(.6,.8);
    // Give fabric a short, fine contact shadow. Offset the spiral per
    // pixel so adjacent fingers do not stamp copies onto the trousers.
    if(cloth>.5) {
      float angle=.46*fract(dot(gl_FragCoord.xy,vec2(.754878,.56984)));
      dir=vec2(cos(angle),sin(angle));
    }
    int samples=cloth>.5 ? 40 : 24;
    float amount=0.;
    for(int i=0;i<samples;i++){
      float t=(float(i)+.5)/float(samples);
      vec2 delta=dir*(.012+mix(.36,.24,cloth)*t*t);
      vec3 v=vec3(delta,relief(uv+delta*vec2(.5625,1.)/framing.z,z));
      float d2=dot(v,v);
      amount+=(1.-cloth*.58*t*t)*max(0.,dot(normal,v)*inversesqrt(d2)-.09)/(1.+d2*17.);
      dir=spin*dir;
    }
    return min(.48,amount*(1.656/float(samples)));
  }
  void main() {
    if(pass==1) {
      vec2 w=smoothstep(vec2(.06,.64),vec2(.56,2.1),vec2(point.y));
      gl_FragColor=vec4(1.-w.x,w.x-w.y,w.y,point.y/8.);
      return;
    }
    // Split view depth across two channels to retain sub-pixel folds
    // without requiring a floating-point render-target extension.
    float z=point.z*.98712+point.y*.16;
    if(pass==2) {
      float code=(.5+z/32.)*255.;
      gl_FragColor=vec4(floor(code)/255.,fract(code),0.,1.);
      return;
    }
    vec3 N=normalize(n)*(gl_FrontFacing?1.:-1.);
    // Correct the skin normal for the displaced cloth without revealing
    // the triangulation on a stretched knee or a sleeve seen edge-on.
    float cloth=abs(materialId-1.5)<.6?1.:0.;
    vec3 V=vec3(N.x,N.y*.98712-N.z*.16,N.z*.98712+N.y*.16);
    if(cloth>.5) {
      V=clothNormal(V,z);
      N=vec3(V.x,V.y*.98712+V.z*.16,V.z*.98712-V.y*.16);
    }
    float ao=ambient(V,z,cloth), occ=shade(point+N*.029);
    float l=dot(N,normalize(vec3(-.81,.68,.51))), r=dot(N,normalize(vec3(.89,.42,.47)));
    float key=.5*(l+sqrt(l*l+.10)), fill=.5*(r+sqrt(r*r+.16));
    float edge=max(0.,dot(N,normalize(vec3(-.78,.82,-.55))));
    float rim=max(0.,dot(V,normalize(vec3(.9,.7,-.25))));
    float fresnel=1.-V.z;
    float lit=.634+.239*key+.094*fill+.045*max(0.,V.y)+.172*edge+.078*rim*rim;
    lit+=.038*fresnel*fresnel+.019*max(0.,-V.y);
    lit+=cloth*(.026*edge+.018*key+.023*fresnel-.025*max(0.,V.y)-.022*occ);
    if(abs(materialId-3.)<.4) lit-=.031;
    lit-=occ*(.032+.122*key);
    float high=max(0.,lit-.87);
    lit+=.14*(1.-exp(-high/.14))-high;
    lit*=1.-.31*exp(-max(0.,point.y)/.047)*(1.-.4*V.y);
    lit=lit*(1.-ao)+.028*exp(-max(0.,point.y)/.18);
    lit+=cloth*.105*clamp(lit-.762,-.125,.095);
    vec3 ivory=mix(vec3(1.021,1.,.983),vec3(1.),smoothstep(.85,1.02,lit)*.7);
    gl_FragColor=vec4(ivory*lit,1.);
  }
`
const floorFragment = shadows + `
  varying vec2 coord;
  uniform vec4 feet[2];
  void main() {
    vec2 p=coord*vec2(.88889,.5)*framing.z+framing.xy;
    vec2 ground=vec2(p.x,-p.y/.16);
    float occ=0.;
    if(abs(ground.y)<framing.w*.48) {
      vec2 uv=lightUV(vec3(ground.x,0.,ground.y));
      float mask=textureLod(heightMap,uv,1.6).r+textureLod(heightMap,uv,3.3).g;
      // Average the high band between texels to avoid a stepping shadow.
      vec2 d=vec2(.009,.004);
      mask+=.25*(textureLod(heightMap,uv+d,4.75).b+textureLod(heightMap,uv-d,4.75).b
                +textureLod(heightMap,uv+d.yx,4.75).b+textureLod(heightMap,uv-d.yx,4.75).b);
      occ=.174*min(1.,mask)*(1.-smoothstep(4.7,7.55,-ground.y));
      for(int i=0;i<2;i++){
        float d=length(ground-feet[i].xy);
        occ+=exp(-d*d*10.-feet[i].z*5.)*.265;
      }
    }
    vec2 dist=(p-vec2(framing.x,1.89))/vec2(4.6,3.3);
    float level=.894+.086*exp(-dot(dist,dist))-.049*smoothstep(1.07,2.38,2.17-p.y)-occ;
    vec2 wash=(p-vec2(framing.x,.42))/vec2(2.95,.51);
    level+=.028*exp(-dot(wash,wash));
    gl_FragColor=vec4(level,level-.003,level+.002,1.);
  }
`

function framing(take: Vector3[][]) {
  let left=Infinity,right=-Infinity,top=0,base=0
  for (const p of take) {
    for (const k of [11,12,13,14,15,16,17,18,23,24,25,26,27,28,31,32,37]) {
      const v=p[k]!, y=v.y*.98712-v.z*.16
      left=Math.min(left,v.x)
      right=Math.max(right,v.x)
      top=Math.max(top,y+(k===37 ? .42 : .23))
      base=Math.min(base,y-.12)
    }
  }
  const h=Math.max((right-left+1)*9/16,top-base)*1.105
  return new Vector4((left+right)/2,(top+base)/2,h,2*h+4)
}

export function studioRenderer(canvas: HTMLCanvasElement, geometry: BufferGeometry, rest: Vector3[], take: Vector3[][]) {
  const track=skinTrack(rest,take,true), cloth=clothTrack(take)
  const renderer=new WebGLRenderer({canvas,antialias:true,preserveDrawingBuffer:true})
  renderer.setSize(1920,1080,false)
  renderer.setClearColor(0,0)
  const scene=new Scene(), camera=new OrthographicCamera()
  const light=new WebGLRenderTarget(1536,1536,{
    generateMipmaps:true,minFilter:LinearMipmapLinearFilter,
  })
  const depth=new WebGLRenderTarget(canvas.width,canvas.height)
  const viewport=new Vector2(canvas.width,canvas.height)
  const q=chains.map(()=>new Vector4()), d=chains.map(()=>new Vector4())
  const feet=[new Vector4(),new Vector4()]
  const uniforms={
    q:{value:q},d:{value:d},feet:{value:feet},framing:{value:framing(take)},clothState:{value:cloth[0]!},
    pass:{value:0},viewport:{value:viewport},
    depthMap:{value:depth.texture as typeof depth.texture | null},
    heightMap:{value:light.texture as typeof light.texture | null},
  }
  const body=new Mesh(geometry,new ShaderMaterial({
    side:DoubleSide,uniforms,vertexShader:bodyVertex,fragmentShader:bodyFragment,
  }))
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
      viewport.set(width,height)
    },
    draw(index:number) {
      const pose=take[index]!
      uniforms.clothState.value=cloth[index]!
      track.get(pose)!.forEach(({turn,dual},j)=>{
        q[j]!.set(turn.x,turn.y,turn.z,turn.w)
        d[j]!.set(dual.x,dual.y,dual.z,dual.w)
      })
      feet.forEach((v,s)=>{
        const a=pose[29+s]!, b=pose[31+s]!
        v.set((a.x+b.x)*.5,(a.z+b.z)*.5,Math.max(0,Math.min(a.y,b.y)),0)
      })
      uniforms.pass.value=1
      uniforms.depthMap.value=null
      uniforms.heightMap.value=null
      floor.visible=false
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
      track.clear()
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
