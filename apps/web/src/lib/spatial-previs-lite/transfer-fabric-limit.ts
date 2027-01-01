import {
  BufferGeometry, DataTexture, FloatType, Mesh, NearestFilter, OrthographicCamera,
  PlaneGeometry, Points, RGBAFormat, ShaderMaterial, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three'

// A compact list of triangles incident to each garment vertex. For a smooth
// edge, keep the opposing vertex too, so a new kink can be distinguished
// from an intentional seam. Reused for the entire take.
function panels(geometry:BufferGeometry) {
  const p=geometry.getAttribute('position'), tri=geometry.index!.array
  const n=p.count, offset=new Uint32Array(n)
  for(let v=0;v<n;v++){
    const x=Math.abs(p.getX(v)),y=p.getY(v)
    if((y>.62&&y<1.4&&x>.11&&x<.60)||(y<.22&&y>-.46&&x<.56))offset[v]=1
  }
  let count=n
  for(const v of tri)if(offset[v]){offset[v]++;count++}
  const height=Math.ceil(count/1024), data=new Float32Array(4096*height)
  let next=n
  for(let v=0;v<n;v++)if(offset[v]){
    data[4*v]=next
    data[4*v+1]=offset[v]!-1
    offset[v]=next
    next+=data[4*v+1]!
  }
  for(let i=0;i<tri.length;i++){
    const v=tri[i]!
    if(!offset[v])continue
    const at=4*offset[v]!
    offset[v]!++
    data[at]=tri[i%3===2?i-2:i+1]!
    data[at+1]=tri[i%3===0?i+2:i-1]!
  }
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),normal=new Vector3(),adjacent=new Vector3()
  for(let v=0;v<n;v++)for(let t=data[4*v]!;t<offset[v]!;t++){
    const at=4*t,j=data[at]!,k=data[at+1]!
    a.fromBufferAttribute(p,v)
    b.fromBufferAttribute(p,j).sub(a)
    c.fromBufferAttribute(p,k).sub(a)
    data[at+2]=normal.crossVectors(b,c).length()
    normal.normalize()
    if(!offset[k])continue
    for(let q=data[4*k]!;q<offset[k]!;q++){
      if(data[4*q]!==j)continue
      const d=data[4*q+1]!
      adjacent.fromBufferAttribute(p,d).sub(a).sub(c).cross(b.sub(c)).normalize().negate()
      if(normal.dot(adjacent)>.94)data[at+3]=d+1
      break
    }
  }
  const t=new DataTexture(data,1024,height,RGBAFormat,FloatType)
  t.needsUpdate=true
  return t
}

const constrain=`
  uniform sampler2D panels, vertices;
  ivec2 uv(int i){return ivec2(i%1024,i/1024);}
  vec3 readPoint(float i){return texelFetch(vertices,uv(int(i)),0).xyz;}
  void main(){
    ivec2 at=ivec2(gl_FragCoord.xy);
    vec3 a=texelFetch(vertices,at,0).xyz;
    vec2 range=texelFetch(panels,at,0).xy;
    vec3 delta=vec3(0.);
    float weight=0.;
    for(int i=0;i<int(range.y);i++){
      vec4 tri=texelFetch(panels,uv(int(range.x)+i),0);
      vec3 b=readPoint(tri.x)-a, c=readPoint(tri.y)-a;
      vec3 axis=b-c, normal=cross(b,c);
      float area=length(normal), limit=tri.z*2.49;
      if(area>limit){
        float den=dot(axis,axis)+dot(b,b)+dot(c,c);
        delta-=cross(axis,normal)*((area-limit)/max(1.e-15,den*area));
        weight+=1.;
      }
      if(tri.w>0.){
        vec3 back=cross(axis,readPoint(tri.w-1.)-a-c);
        float dotN=dot(normal,back), norm2=dot(normal,normal)*dot(back,back);
        if(dotN<0. || dotN*dotN<.49*norm2){
          vec3 adj=normalize(back+vec3(1.e-20));
          vec3 gradient=cross(axis,adj-normal*(dotN/max(1.e-20,dot(normal,normal)*length(back))));
          float loss=.70*area-dot(normal,adj);
          delta+=gradient*loss/max(1.e-12,dot(gradient,gradient));
          weight+=1.;
        }
      }
    }
    // A bounded Jacobi step avoids dragging adjacent panels or changing the silhouette.
    gl_FragColor=vec4(a+delta*(1.04/max(1.,max(weight*.58,length(delta)*460.))),1.);
  }
`

export function fabricLimit(renderer:WebGLRenderer,geometry:BufferGeometry,material:ShaderMaterial) {
  if(!renderer.extensions.has('EXT_color_buffer_float'))return
  const map=panels(geometry)
  const target=()=>new WebGLRenderTarget(1024,Math.ceil(geometry.getAttribute('position').count/1024),{
    type:FloatType,minFilter:NearestFilter,magFilter:NearestFilter,depthBuffer:false,
  })
  const a=target(),b=target()
  const points=new BufferGeometry()
  for(const [key,value] of Object.entries(geometry.attributes))points.setAttribute(key,value)
  const seed=new Points(points,new ShaderMaterial({
    defines:{WRITE_SURFACE:1},uniforms:material.uniforms,vertexShader:material.vertexShader,
    fragmentShader:'varying vec3 point;void main(){gl_FragColor=vec4(point,1.);}',
  }))
  const input={value:a.texture}
  const correct=new Mesh(new PlaneGeometry(2,2),new ShaderMaterial({
    uniforms:{panels:{value:map},vertices:input},fragmentShader:constrain,
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
  }))
  seed.frustumCulled=correct.frustumCulled=false
  material.defines.READ_SURFACE=1
  material.uniforms.corrected={value:a.texture}
  const camera=new OrthographicCamera()
  return {
    solve(){
      renderer.setRenderTarget(a)
      renderer.render(seed,camera)
      for(let i=0;i<4;i++){
        input.value=i%2?b.texture:a.texture
        renderer.setRenderTarget(i%2?a:b)
        renderer.render(correct,camera)
      }
      renderer.setRenderTarget(null)
    },
    dispose(){
      map.dispose();a.dispose();b.dispose()
      seed.material.dispose();points.dispose()
      correct.material.dispose();correct.geometry.dispose()
    },
  }
}
