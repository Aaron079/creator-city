// Render the same surface from the softbox and camera. Height bands keep
// contact shadows sharp while blurring the shadow of a raised limb.
const projection = `
  uniform vec4 framing;
  uniform float aspect,invDistance;
  const float tilt=.08, cy=.99679486, pivot=2.27;
  vec2 lightUV(vec3 p) {
    return .5+(p.xz+vec2(-.94,-1.00)*p.y-vec2(framing.x,0.))/framing.w;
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
export const bodyVertex = projection + `
  // Wrist 15 then 16. Each hand stores roll (applied separately), five curls and five spreads.
uniform float fingers[22];
attribute vec4 digit;
// Original GLB joint centres, expressed relative to wrist 15 in nine.mesh units.
const vec3 fingerPivot[15] = vec3[15](
  vec3(-.035,-.100,.048), vec3(-.054,-.156,.065), vec3(-.0555,-.240,.081),
  vec3(.0150172,-.210,.071), vec3(.0112772,-.29405,.07551), vec3(-.0162628,-.36375,.07925),
  vec3(.021645,-.210,.024), vec3(.017025,-.3002,.02523), vec3(-.016995,-.375,.02625),
  vec3(.021645,-.2083873,-.024), vec3(.016695,-.2947385,-.02523), vec3(-.019755,-.366347,-.02625),
  vec3(.0150172,-.1958854,-.071), vec3(.0104247,-.2672725,-.07346), vec3(-.0233927,-.3264713,-.0755)
);
void digitHinge(inout vec3 p, inout vec3 N, vec3 center, vec3 axis, float angle) {
  if(angle==0.) return;
  float c=cos(angle), s=sin(angle);
  vec3 r=p-center;
  p=center+c*r+s*cross(axis,r)+(1.-c)*dot(axis,r)*axis;
  N=c*N+s*cross(axis,N)+(1.-c)*dot(axis,N)*axis;
}
void bendFingers(inout vec3 pos, inout vec3 N, vec4 digit) {
  if(digit.x==0.) return;
  int d=int(abs(digit.x))-1;
  int base=(digit.x>0.?0:11)+1+d;
  float curl=fingers[base], spread=fingers[base+5];
  // Keep the thumb outside the closing index and middle phalanges.
  if(d==0) {
    float risk=smoothstep(.26,.78,max(fingers[base+1],.8*fingers[base+2]));
    curl=mix(curl,min(curl,.12),risk);
    spread+=risk*max(0.,.255+.56*fingers[base+6]+.74*curl-spread);
  }
  if(curl==0. && spread==0.) return;
  vec3 mirrorHand=vec3(sign(digit.x),1.,1.);
  vec3 wrist=vec3(.64,-.1,.13);
  vec3 p=pos*mirrorHand-wrist;
  N*=mirrorHand;
  // Distal to proximal, so each proximal hinge carries its complete subtree.
  vec3 axis=d==0?normalize(vec3(.94,0.,-.34)):vec3(0.,0.,-1.);
  digitHinge(p,N,fingerPivot[d*3+2],axis,curl*.20*digit.w);
  digitHinge(p,N,fingerPivot[d*3+1],axis,curl*.38*digit.z);
  digitHinge(p,N,fingerPivot[d*3],axis,curl*.42*digit.y);
  digitHinge(p,N,fingerPivot[d*3],vec3(d>=3?1.:-1.,0.,0.),spread*digit.y);
  pos=(p+wrist)*mirrorHand;
  N=normalize(N*mirrorHand);
}
  #ifdef READ_SURFACE
    uniform sampler2D corrected;
  #endif
  attribute vec4 joints, weights, lattice;
  uniform sampler2D garment;
  uniform int tick; attribute float sheetValue;
  attribute float surface, sleeve;
  const bool dancing=true;
  uniform vec4 q[20], d[20], clothState[2];
  uniform int pass;
  varying vec3 point, n, bindPixel, bindNormal; varying vec2 viewXZ;
  varying float detail,materialId,luminance,headMask;
  vec3 turn(vec4 r,vec3 v) { return v+2.*cross(r.xyz,cross(r.xyz,v)+r.w*v); }
  vec3 rigid(int j, vec3 v) {
    vec4 r=q[j], t=d[j];
    return turn(r,v)+2.*(r.w*t.xyz-t.w*r.xyz+cross(r.xyz,t.xyz));
  }
// In deep flexion the two inner surfaces approach the bisecting plane.
// Maintain their longitudinal order through the fold; leave the extensor side free.
vec3 flex(vec3 pt,vec3 root,vec3 a,vec3 b,float t,float radius) {
  float k=clamp(.5*(1.-dot(a,b)),0.,1.);
  if(k<.12)return pt;
  vec3 through=normalize(a+b), inside=normalize(b-a), u=pt-root;
  float s=dot(u,through), near=dot(u,inside);
  float span=sqrt(1.-k);
  float inward=smoothstep(-.36*radius,.28*radius,near);
  float gate=1.-smoothstep(.64,.81,abs(t));
  if(radius<.1)gate=1.-smoothstep(.383,.448,abs(t));
  float z=t*span;
  float separation=max(.135*abs(t),abs(z)-radius*.87*sqrt(k));
  float target=mix(.135*t,sign(t)*max(s*sign(t),separation),smoothstep(.15*radius,1.13*radius,abs(t)));
  if(radius<.1) {
    // The inner forearm and biceps compress onto opposite sides of
    // the bend plane. Round the transition into the contact patch.
    // As the elbow closes, taper the clearance only on the inside of the joint.
    float compression=smoothstep(.79,.925,k)*(1.-smoothstep(.207,.306,abs(t)));
    separation-=.085*compression*abs(t);
    float delta=s*sign(t)-separation;
    float span=.044*smoothstep(.5,.91,k);
    float arc=separation+.5*(delta+sqrt(delta*delta+span*span));
    target=mix(.135*t,sign(t)*arc,smoothstep(.15*radius,1.13*radius,abs(t)));
  }
  float change=mix(s,target,smoothstep(.12,.53,k)*gate*inward);
  return pt+through*(change-s);
}
  void main() {
    vec3 localPosition=position, localNormal=normal;
    if(joints.x>=6. && joints.x<12. && position.y<.27 && position.y>-.6) {
      bendFingers(localPosition,localNormal,digit);
      float side=sign(position.x);
      vec3 wrist=vec3(.64*side,-.1,.13);
      vec3 radial=position-wrist;
      radial.x+=side*.16*radial.y;
      radial.z+=.15*radial.y;
      radial.y=.006;
      float merge=smoothstep(-.214,-.145,position.y)*(1.-smoothstep(-.062,.032,position.y));
      localNormal=normalize(mix(localNormal,normalize(radial),merge*.93));
      float roll=fingers[side>0.?0:11];
      vec3 dir=normalize(vec3(0.,-.34,.06));
      float w=1.-smoothstep(-.018,.166,position.y);
      digitHinge(localPosition,localNormal,wrist,dir,roll*w);
    }
    vec4 a=vec4(0.), b=vec4(0.);
    for(int i=0;i<4;i++) {
      int j=int(joints[i]);
      float w=dot(q[j],q[int(joints.x)])<0.?-weights[i]:weights[i];
      a+=w*q[j]; b+=w*d[j];
    }
    float inv=inversesqrt(max(dot(a,a),1.e-8));
    a*=inv; b*=inv;
    point=turn(a,localPosition)+2.*(a.w*b.xyz-b.w*a.xyz+cross(a.xyz,b.xyz));
    n=turn(a,localNormal);
    detail=1.; luminance=sheetValue;
    bindPixel=vec3(100.*position.x,223.-position.y*100.,100.*position.z);
    bindNormal=normal;
    viewXZ=turn(vec4(-a.xyz,a.w),vec3(0.,0.,1.)).xz;
    headMask=smoothstep(1.39,1.5,position.y)*(1.-smoothstep(.24,.33,abs(position.x)));
    // Dampen compression at the hips and elbows near full flexion.
    vec3 linear=vec3(0.);
    for(int k=0;k<4;k++)linear+=rigid(int(joints[k]),localPosition)*weights[k];
    point=mix(point,linear,.05);
    // Retain the measured sleeve cross section on the moving humerus.
    float x=abs(position.x), side=sign(position.x), y=position.y;
    if(y>.60 && y<1.36 && x>.17){
      int bone=side>0.?5:9;
      vec3 root=vec3(.41*side,1.16,0.);
      vec3 ax=turn(q[bone],normalize(vec3(.08*side,-.61,0.)));
      vec3 origin=rigid(bone,root);
      vec3 up=turn(q[1],vec3(0.,1.,0.));
      vec3 lateral=turn(q[1],vec3(side,0.,0.));
      vec3 front=turn(q[1],vec3(0.,0.,1.));
      float rise=smoothstep(.0001,.014,1.-dot(ax,normalize(.08*lateral-.61*up)));
      float ar=0.;
      for(int k=0;k<4;k++) if(int(joints[k])==bone) ar+=weights[k];
      vec3 v=position-root;
      float mask=smoothstep(.181,.281,x)*smoothstep(.595,.732+.092*(1.-smoothstep(.225,.34,x)),y)*(1.-smoothstep(1.28,1.36,y));
      // Hold the neckline on the sternum. Share elevation and protraction
      // over the full collar instead of the narrow axillary transition.
      if(dancing) {
        float collarMask=smoothstep(.174,.385,x)*(1.-smoothstep(1.252,1.3599,y));
        float ease=smoothstep(.993,1.217,y);
        float chest=smoothstep(.035,.145,abs(position.z))*smoothstep(.65,.93,y);
        mask=mix(mask,collarMask,mix(.42*chest,.49,ease));
      }
      float weight=mix(sleeve,1.,(1.-smoothstep(.683,.744,y))*smoothstep(.48,.69,ar));
      // Feed the raised sleeve from the adjoining yoke instead of
      // stretching the narrow band at the armpit.
      float relief=smoothstep(.10,.81,1.-dot(ax,normalize(.08*lateral-.61*up)));
      float underarm=(1.-smoothstep(.058,.204,abs(y-.885)))*(1.-smoothstep(.045,.165,abs(v.z)));
      weight+=.45*(.532-weight)*relief*underarm*smoothstep(.140,.446,weight)*(1.-smoothstep(.675,.983,weight));
      // Ease the transition from the fixed torso to the rotating sleeve.
      float reach=relief*smoothstep(.15,.70,dot(ax,up))*(1.-smoothstep(.95,1.18,y));
      weight-=.016*reach*smoothstep(.0,.16,weight)*(1.-smoothstep(.2,.65,weight))*(1.-smoothstep(.08,.21,abs(v.z)));
      vec3 axis=cross(lateral,ax);
      float angle=atan(length(axis),dot(lateral,ax));
      float t=1.440395*weight;
      vec3 u=lateral*(side*v.x*cos(t)-v.y*sin(t))+up*(side*v.x*sin(t)+v.y*cos(t))+front*v.z;
      axis/=max(.00001,length(axis));
      vec3 rotated=u*cos(weight*angle)+cross(axis,u)*sin(weight*angle)+axis*dot(axis,u)*(1.-cos(weight*angle));
      float raised=smoothstep(-.83,.79,dot(ax,up));
      float along=max(0.,dot(ax,rotated));
      vec3 radial=rotated-ax*along;
      float width=length(radial);
      vec3 away=radial/max(width,.0001);
      float radius=.085+.024*abs(dot(away,front));
      float over=max(0.,width-radius);
      float roundoff=over*over/(.036+over);
      float sideway=dot(rotated,lateral);
      float sideGate=smoothstep(-.130,.035,sideway);
      rotated-=away*roundoff*sideGate*raised*.695;
      float atSide=smoothstep(.34,.77,-dot(ax,up))*(1.-smoothstep(.41,.77,abs(dot(ax,front))));
      float gap=side*v.x-dot(rotated,lateral);
      rotated+=lateral*max(0.,gap)*atSide;
      // Let the collar line rise with the extended arm, tapering to the
      // straight humerus well before the elbow.
      float lift=smoothstep(-.23,.97,dot(ax,up));
      float collar=(1.-smoothstep(.08,.37,along))*smoothstep(.14,.39,x);
      rotated+=up*(.101*collar*lift);
      // Ease the front of a raised sleeve across the upper chest.
      float frontEase=smoothstep(.042,.164,v.z)*(1.-smoothstep(.18,.37,weight));
      float riseDistance=(y-.894)/.108;
      rotated-=up*(.029*frontEase*lift*exp(-riseDistance*riseDistance));
      // Resolve the line from the ribcage into the raised sleeve
      // in the local chest frame, independent of the viewing angle.
      float h=dot(rotated,up);
      float frontness=abs(dot(rotated,front));
      float medial=smoothstep(.69,.982,dot(ax,up))*(1.-smoothstep(.085,.203,frontness));
      float raisedGate=medial*smoothstep(-.371,-.214,h)*(1.-smoothstep(.075,.229,h));
      float bound=-.084+.157*smoothstep(-.301,.178,h);
      float gapSide=dot(rotated,lateral)-bound;
      float correction=.5*(gapSide+sqrt(gapSide*gapSide+.00043));
      rotated-=lateral*correction*raisedGate*.48;
      // Transport the fabric normal with the same shoulder arc.
      float c=cos(t), s=sin(t);
      vec3 nn=lateral*(side*normal.x*c-normal.y*s)+up*(side*normal.x*s+normal.y*c)+front*normal.z;
      nn=nn*cos(weight*angle)+cross(axis,nn)*sin(weight*angle)+axis*dot(axis,nn)*(1.-cos(weight*angle));
      float rounding=sideGate*raised*smoothstep(.015,.121,over);
      nn=mix(nn,away,rounding*.68);
      float hollow=medial*smoothstep(-.392,-.20,h)*(1.-smoothstep(.061,.248,h));
      vec3 tangent=normalize(lateral-.235*up+front*dot(rotated,front)*4.5);
      nn=normalize(mix(nn,tangent,.72*hollow));
      n=normalize(mix(n,nn,mask*rise));
      point=mix(point,origin+rotated,mask*rise);
      detail=1.-mask*rise*(1.-smoothstep(.82,1.,ar))*.97;
    }
    if(y<.31 && y>-.47 && x<.53) {
      int k=side>0.?13:17;
      float flex=dot(turn(q[k],vec3(0.,-1.,0.)),turn(q[0],vec3(0.,1.,0.)));
      float adjust=smoothstep(-.73,.42,flex)*smoothstep(-.45,-.24,y)*(1.-smoothstep(.09,.26,y));
      point=mix(point,linear,adjust*.58);
      detail*=1.-adjust*.47;
    }
    // Blend at the ankle joint rather than at the trouser cuff.
    // An equal transform for skin and the cuff keeps the join intact.
    if(y < -1.78) {
      int calf=side>0.?14:18;
      int foot=calf+1;
      float k=1.-smoothstep(-.036,.198,y+2.27);
      if(dancing)k=1.-.53*smoothstep(-2.321,-2.207,y)-.47*smoothstep(-2.15,-1.918,y);
      float signFix=dot(q[calf],q[foot])<0.?-1.:1.;
      vec4 rot=mix(q[calf],signFix*q[foot],k);
      float s=inversesqrt(dot(rot,rot));
      rot*=s;
      vec4 offset=s*mix(d[calf],signFix*d[foot],k);
      vec3 v=turn(rot,position)+2.*(rot.w*offset.xyz-offset.w*rot.xyz+cross(rot.xyz,offset.xyz));
      float incline=1.-dot(turn(q[calf],vec3(0.,1.,0.)),turn(q[foot],vec3(0.,1.,0.)));
      float w=smoothstep(.005,.21,incline)*(1.-smoothstep(-1.87,-1.78,y));
      if(dancing) w=1.-smoothstep(-1.87,-1.78,y);
      point=mix(point,v,w);
      n=mix(n,turn(rot,normal),w);
      viewXZ=mix(viewXZ,turn(vec4(-rot.xyz,rot.w),vec3(0.,0.,1.)).xz,w);
    }
    if(dancing){
    if(y>-.75 && y<.61 && (joints.x<2. || joints.x>=12.)) {
      vec3 a=turn(q[0],vec3(0.,-1.,0.));
      float w=.265;
      // Follow the sloped inseam. Keep the seat anchored to the pelvis
      // while the front of each thigh follows its own hip.
      float paired=smoothstep(.08,.5,dot(turn(q[13],vec3(0.,-1.,0.)),turn(q[17],vec3(0.,-1.,0.))));
      float inseam=-.47+mix(.055,.027,paired)*smoothstep(-.055,.11,position.z);
      float l=mix(step(0.,position.x),smoothstep(-w,w,position.x),smoothstep(inseam,-.235,y));
      vec3 b=normalize(mix(turn(q[17],vec3(0.,-1.,0.)),turn(q[13],vec3(0.,-1.,0.)),l));
      float k=.5*(1.-dot(a,b));
      vec3 root=vec3(.24*(2.*l-1.),0.,0.);
      vec3 contact=rigid(0,root);
      vec3 through=normalize(a+b),inside=(b-a)/max(length(b-a),.00001);
      vec3 lateral=turn(q[0],position-root+vec3(0.,-y,0.));
      vec3 forward=b-dot(a,b)*a;forward/=max(length(forward),.00001);
      float z=dot(forward,lateral);
      float co=sqrt(max(.001,1.-k)),si=sqrt(max(0.,k));
      float t=-y;
      // Round the outside of the hip while keeping the inner fold ordered.
      float back=paired*smoothstep(.35,.68,k)*(1.-smoothstep(-.20,-.04,z));
      float arc=t*inversesqrt(t*t+.047+.021*back);
      float r=sqrt(t*t+.009);
      // In a two-leg fold share compression across the waistband. A
      // raised single knee needs the original crotch clearance.
      float ease=.105*(1.-smoothstep(.03,.165,x))*smoothstep(.38,.82,k)*paired;
      float f=max(0.,co-.245-.125*(1.-smoothstep(.0,.21,x))-ease);
      float u=z*si/sqrt(t*t+.0285);
      float s=t*(co-.5*(u+f-sqrt((f-u)*(f-u)+.004*si)));
      // Keep the flanks open as the thigh approaches the abdomen.
      float compression=smoothstep(.32,.63,k);
      s+=.039*arc*smoothstep(.20,.36,x)*compression;
      float h=r*si+z*co+.025*si*(1.-smoothstep(.0,.31,abs(t)));
      float outer=1.-smoothstep(-.15,.035,z);
      s=mix(s,t*co-z*si*arc,outer);
      h=mix(h,t*arc*si+z*mix(1.,co,arc*arc)+.05*si*(1.-arc*arc),outer);
      vec3 fixedPoint=contact+lateral-forward*z+s*through+h*inside;
      float influence=1.*(1.-smoothstep(mix(.25,.025,compression),.59,y))*smoothstep(-.74,-.42,y);
      point=mix(point,fixedPoint,influence);
      // Let the back expand away from the thigh during deep flexion.
      float load=smoothstep(.55,.93,k)*smoothstep(-.092,.289,y)*(1.-smoothstep(.29,.59,y));
      point-=forward*(.144*load*(1.-smoothstep(-.20,.11,z)));
      // Share the pull across the seat along the hip bisector. Fade out
      // before the knee and the ribcage so neither end moves with it.
      float feed=back*smoothstep(.42,.63,k)*smoothstep(-.74,-.49,y)*(1.-smoothstep(.07,.5,y));
      point+=through*(.21*(y+.11)*feed);
      // Gather only the tissue below the raised hip in the moving pelvis frame.
      vec3 across=turn(q[0],vec3(side,0.,0.));
      float lift=.5*(1.-dot(a,turn(q[side>0.?13:17],vec3(0.,-1.,0.))));
      float rear=(1.-smoothstep(-.306,-.143,position.z))*(1.-smoothstep(.029,.254,x));
      float tuck=(1.-paired)*smoothstep(-.72,-.36,y)*(1.-smoothstep(.22,.55,y));
      float leg=smoothstep(.4,.69,lift)*smoothstep(.058,.236,x);
      vec3 offset=point-rigid(0,vec3(.24*side,0.,0.));
      float low=dot(offset,a)+.045;low=.5*(low+sqrt(low*low+.007));
      float rim=dot(offset,across)+.03;rim=.5*(rim+sqrt(rim*rim+.005));
      float other=.5*(1.-dot(a,turn(q[side>0.?17:13],vec3(0.,-1.,0.))));
      float center=.30*rear*mix(smoothstep(.4,.69,max(lift,other)),smoothstep(.4,.69,lift),smoothstep(0.,.28,x));
      point-=tuck*((.29*leg+center)*low*a+.18*leg*rim*across*smoothstep(-.12,.14,dot(offset,a)));
    }
    // Keep the inner thigh in its half of the pelvis through the
    // hip-to-thigh blend. Release the constraint before the knee.
    if(y>-.94 && y<.22 && x<.53 && (joints.x<2. || joints.x>=12.)) {
      vec3 across=turn(q[0],vec3(1.,0.,0.));
      // Let the inseam follow the common lateral travel of both thighs.
      vec3 left=turn(q[13],vec3(0.,-1.,0.)),right=turn(q[17],vec3(0.,-1.,0.));
      float paired=smoothstep(.0,.81,dot(left,right));
      float drift=clamp(.36*dot(across,left+right),-.25,.25)*paired;
      float shift=position.x+drift*max(0.,-y)-dot(point-rigid(0,vec3(0.)),across);
      float midline=(1.-smoothstep(.08,.48,x))*smoothstep(-.93,-.455,y)*(1.-smoothstep(-.08,.21,y));
      float openLegs=dot(across,left-right);
      point+=across*(midline*shift*(1.-.84*smoothstep(.37-.15*paired,1.02-.31*paired,openLegs)));
    }
    if(y<-.16 && y>-1.96 && joints.x>=12.) {
      int j=side>0.?13:17;
      vec3 root=vec3(.28*side,-1.05,.05);
      vec3 a=normalize(vec3(.04*side,-1.05,.05)), b=normalize(vec3(.10*side,-1.22,-.06));
      vec3 thigh=turn(q[j],a), shin=turn(q[j+1],b);
      vec3 bindAxis=normalize(a+b);
      float t=dot(position-root,bindAxis);
      float k=.5*(1.-dot(thigh,shin));
      // Distribute knit compression along the calf without pulling
      // the trouser seat when the thigh folds against the abdomen.
      float zone=smoothstep(-.49,-.25,t);
      float release=smoothstep(.78,.86,k)*smoothstep(.38,.58,-t);
      point=mix(flex(point,rigid(j,root),thigh,shin,t,mix(.166,.13,zone)),point,release);
      // Roll the front of the knee around its bend axis and distribute
      // compression over the soft tissue behind it.
      if(k>.11 && abs(t)<.89){
        vec3 inside=normalize(shin-thigh);
        // Limit the inner fold without moving either end of the limb.
        float deep=smoothstep(.825,.9,k);
        float reduced=k-.075*deep;
        float co=sqrt(1.-reduced), si=sqrt(reduced);
        float arc=t*inversesqrt(t*t+.015);
        vec4 halfway=normalize(q[j]+(dot(q[j],q[j+1])<0.?-q[j+1]:q[j+1]));
        float z=dot(turn(halfway,position-root-bindAxis*t),inside);
        vec3 rounded=mix(rigid(j,position),rigid(j+1,position),.5+.5*arc);
        rounded+=inside*(z*(1.-co)*(1.-arc*arc));
        vec3 through=normalize(thigh+shin);
        float r=sqrt(t*t+.0056);
        // Ease out the knee correction before it reaches the inseam.
        float seat=.237+.24*deep+.016*smoothstep(-.55,-.4,t);
        float f=co-mix(seat,.435+.24*smoothstep(.36,.89,t),zone), u=z*si/r;
        float axial=t*(co-.5*(u+f-sqrt((f-u)*(f-u)+.005)));
        // Ease the inner calf back into the shin before the hinge blend releases.
        float calf=.54*smoothstep(.12,.40,t)*smoothstep(.50,.83,k);
        axial-=z*(.16*smoothstep(.36,.57,t)+calf);
        vec3 v=rounded-rigid(j,root);
        float inner=smoothstep(-.052,.024,z);
        float fold=z*.272*zone*exp(-t*t/.055)*smoothstep(.40,.82,k);
        rounded+=inner*(through*(axial-dot(v,through))+inside*(r*si+z*co+fold-dot(v,inside)));
        float w=smoothstep(.11,.51,k)*(1.-smoothstep(.18,t<0. ? .69 : .89,abs(t)));
        point=mix(point,rounded,w);
        // Preserve calf depth on the free side of a deeply bent knee.
        float freeSide=smoothstep(.0,.15,-z)*smoothstep(.38,.85,k);
        point+=(si*through-co*inside)*(.058*freeSide*smoothstep(.04,.36,t)*(1.-smoothstep(.66,.89,t)));
      }
    }
    if(y>.085 && y<1.02 && joints.x>=4. && joints.x<12.) {
      int j=side>0.?5:9;
      vec3 root=vec3(.49*side,.55,0.);
      vec3 a=normalize(vec3(.08*side,-.61,0.)), b=normalize(vec3(.15*side,-.65,.13));
      float mask=smoothstep(.34,.403,x)*(1.-smoothstep(.745,.927,y));
      point=mix(point,flex(point,rigid(j,root),turn(q[j],a),turn(q[j+1],b),dot(position-root,normalize(a+b)),.092),mask);
    }
    // Detach jaw weights from cervical flexion. The bind surface from the
    // chin through the bun follows one rigid head transform, including normals.
    if(y>1.357) {
      float jaw=smoothstep(-.02,.09,position.z);
      float bun=smoothstep(.166,.242,-position.z);
      float w=mix(smoothstep(1.40,1.65,y),smoothstep(1.367,1.50,y),max(jaw,bun));
      point=mix(point,rigid(3,position),w);
      n=normalize(mix(n,turn(q[3],normal),w));
      viewXZ=mix(viewXZ,turn(vec4(-q[3].xyz,q[3].w),vec3(0.,tilt,cy)).xz,w);
    }
    if(surface==1. || surface==2.){
      float ease=0.;
      for(int j=0;j<4;j++) {
        float l=lattice[j];
        ease+=fract(l)*texelFetch(garment,ivec2(int(l),tick),0).r;
      }
      // Pin the armhole seam and the compression side of the fitted knee.
      float opening=smoothstep(.23,.31,x)*(1.-smoothstep(.396,.48,x))*smoothstep(.70,.849,y)*(1.-smoothstep(1.026,1.204,y));
      float crease=1.-smoothstep(.035,.19,abs(y+1.05));
      float kneeEdge=1.-smoothstep(.073,.155,abs(x-.28));
      float hold=mix(1.,kneeEdge*.58,crease);
      // The knit stays in contact over a flexed shoulder cap.
      float cap=smoothstep(1.081,1.23,y)*smoothstep(.22,.37,x);
      hold*=1.-.91*cap;
      // The fitted leggings have much less free motion than the jersey.
      if(surface==2.)hold*=.24;
      point+=(n/max(length(n),.00001))*(ease*(.014/.90))*(1.-opening)*hold;
    }
    }
    // The two closed meshes share one moving wrist across the original join.
    if(dancing && y<.24 && y>-.243 && joints.x>=6. && joints.x<12.){
      int j=side>0.?6:10;
      float k=1.-smoothstep(-0.255,0.055,y);
      vec4 joint=normalize(mix(q[j],dot(q[j],q[j+1])<0.?-q[j+1]:q[j+1],k));
      vec3 wrist=vec3(.64*side,-.10,.13);
      float mask=smoothstep(-.242,-.17,y)*(1.-smoothstep(.032,.125,y));
      point=mix(point,rigid(j,wrist)+turn(joint,localPosition-wrist),mask);
      n=normalize(mix(n,turn(joint,localNormal),mask));
    }
    // Transport a collar, deltoid cap and scapular pad in the moving rib frame.
    // These are soft-tissue offsets only. The clavicle, humerus and wrist stay fixed.
    if(dancing && x>.10 && x<.665 && y>.69 && y<1.435) {
      vec3 liftAxis=turn(q[1],vec3(0.,1.,0.));
      vec3 outAxis=turn(q[1],vec3(side,0.,0.));
      vec3 forward=turn(q[1],vec3(0.,0.,1.));
      mat3 rib=mat3(outAxis,liftAxis,forward);
      vec3 local=(point-rigid(1,vec3(0.,1.16,0.)))*rib;
      vec3 dir=turn(q[side>0.?5:9],normalize(vec3(.08*side,-.61,0.)))*rib;
      float engage=smoothstep(-.97,-.37,dir.y);
      float high=smoothstep(-.34,.98,dir.y);
      float reach=smoothstep(.10,.86,abs(dir.z));
      float band=smoothstep(.1,.232,x)*(1.-smoothstep(.506,.665,x))*smoothstep(.69,.949,y)*(1.-smoothstep(1.308,1.435,y));
      vec3 r=(local-vec3(.343-.030*high,.091,0.))/vec3(.122,.204,.29);
      float cap=exp(-dot(r,r));
      float arch=(.055+.003*high)*engage;
      vec3 pad=vec3(.006*engage, arch, .041*dir.z*reach);
      vec3 back=(local-vec3(.316,.013,-.138))/vec3(.108,.226,.183);
      float scapula=.060*smoothstep(.14,.88,-dir.z)*exp(-dot(back,back));
      // Rotate the outside of the deltoid up as the scapula elevates.
      vec3 cuff=(local-vec3(.405,.165,0.))/vec3(.176,.174,.23);
      vec3 roll=vec3(.003,.046,0.)*smoothstep(.24,.96,dir.y)*exp(-dot(cuff,cuff));
      vec3 delta=(pad*cap+roll-vec3(0.,0.,scapula));
      // Spread the load into the anterior and posterior shoulder heads.
      vec3 armCap=(local-vec3(.353,.052,0.))/vec3(.198,.235,.238);
      vec3 padNormal=normalize(mix(n,rib*normalize(armCap+vec3(.0001)),.56*band*engage*exp(-.48*dot(armCap,armCap))));
      n=padNormal;
      point+=rib*(band*delta);
    }
    #ifdef WRITE_SURFACE
      gl_Position=vec4((vec2(gl_VertexID%1024,gl_VertexID/1024)+.5)*2./vec2(1024.,389.)-1.,0.,1.);
      gl_PointSize=1.;
      return;
    #endif
    #ifdef READ_SURFACE
      point=texelFetch(corrected,ivec2(gl_VertexID%1024,gl_VertexID/1024),0).xyz;
    #endif
    // Soften knit corrugation only in the lighting pass, after the
    // garment simulation. Keep the fitted silhouette and all seams.
    if(pass==0 && surface==2. && abs(y+1.05)<.25){
      int j=side>0.?13:17;
      vec3 thigh=turn(q[j],vec3(.04*side,-1.05,.05));
      vec3 shin=turn(q[j+1],vec3(.10*side,-1.22,-.06));
      vec3 axis=normalize(mix(thigh,shin,smoothstep(-.18,.16,-1.05-y)));
      float wrap=(1.-smoothstep(.06,.24,abs(y+1.05)))*.78;
      n=normalize(n-axis*(dot(n,axis)*wrap));
    }
    materialId=surface;
    if(pass==1) gl_Position=vec4(lightUV(point)*2.-1.,.92-.236*point.y,1.);
    else {
      float depth=point.z*cy+(point.y-pivot)*tilt;
      float w=1.-invDistance*depth;
      vec2 xy=vec2(point.x,point.y*cy-point.z*tilt-pivot);
      xy-=(framing.xy-vec2(0.,pivot))*w;
      gl_Position=vec4(xy*vec2(2./aspect,2.)/framing.z,-depth*.066,w);
    }
  }
`
export const bodyFragment = bodyShadows + `
  uniform int pass;
  varying vec3 point, n, bindPixel, bindNormal; varying vec2 viewXZ;
  varying float detail,materialId,luminance,headMask;
  uniform sampler2D depthMap,sheet;
  uniform vec2 viewport;
  const bool dancing=true;
uniform vec4 clothState[2];
vec3 toneAt(vec2 px){
  vec2 dim=vec2(1024.,1536.);
  vec2 uv=(px+.5)/dim;
  vec3 p=textureLod(sheet,uv,0.).rgb;
  return p+clamp(p-textureLod(sheet,uv,1.18).rgb,-.065,.065)*.44;
}
float maskBand(float v,float a,float b,float c,float d){
  return smoothstep(a,b,v)*(1.-smoothstep(c,d,v));
}
// Sample one of the calibrated views of the same rest surface. The
// camera never moves vertices, including at the borders between views.
vec3 projectPlate(float a,vec3 cal,vec3 p,float head,float arm,vec3 local,vec3 fallback){
  float t=radians(a);
  vec2 eye=vec2(-sin(t),cos(t));
  float px=p.x*eye.y-p.z*eye.x;
  float z=dot(p.xz,eye);
  float y=p.y;
  float side=abs(a);
  float facing=dot(bindNormal.xz,eye);
  float weight=smoothstep(-.02,.30,facing);
  float near=step(0.,-p.x*a);
  float flank=maskBand(side,5.,28.,150.,177.);
  // Visibility in each calibrated source camera. Use the fallback
  // cloth lighting on surfaces hidden by the near arm.
  float limb=maskBand(y,99.,132.,229.,251.);
  float cover=1.-smoothstep(11.,20.,abs(px+sin(t)*5.8+sign(a)*cos(t)*(41.+.135*(y-107.))-sin(t)*max(0.,(y-172.)*.205)));
  float safe=mix(1.-cover*limb*flank,near,arm*flank);
  // A silhouette pixel is reliable only when this is also the viewing direction.
  float az=degrees(atan(-viewXZ.x,viewXZ.y));
  float separation=abs(mod(az-a+180.,360.)-180.);
  float visible=1.-smoothstep(3.,35.,separation);
  weight=mix(weight,1.,head*visible*smoothstep(-.55,.08,facing));
  weight*=mix(safe,1.,head);
  weight*=1.-arm*maskBand(y,126.,152.,222.,242.)*.32;
  weight*=1.-smoothstep(184.,229.,y);
  float mx=side==0.?0.3:side==180.?-.4:side==90.?(a<0.?-.5:.1):side==130.?4.1*sign(a):side==28.?-.5:a<0.?2.2:-1.4;
  float body=side==0.?-.4:side==180.?-1.:side==90.?(a<0.?0.:-.5):side==130.?-.25:side==28.?-3.5:a<0.?4.2:-3.8;
  float scale=side==0.?461./464.:side==180.?470./457.5:side==90.?472./467.6:side==130.?479./462.5:side==28.?481./466.5:463./467.2;
  float shift=mix(body,mx,smoothstep(75.,115.,y)*-1.+1.);
  float top=side==0.?11.5:side==180.?514.5:side==90.?514.5:side==130.||side==28.?1028.5:10.5;
  float height=469.-y;
  float depth=.99679486*z+.08*(height-227.);
  float w=1.-depth/2200.;
  float h=cal.x+shift+px*scale/w;
  float v=top+scale*(457.9-227.-(.99679486*height-.08*z-227.)/w);
  v-=side==130.||side==28.?3.15:side>80.?2.20:0.;
  v+=smoothstep(140.,223.,y)*(side>80.||side==28.?.56:0.);
  if(side>1.&&side<40.) {
    h+=head*sign(a)*smoothstep(5.,20.,px*sign(a))*(side==28.?.24:.46);
  }
  if(side==90.) {
    float sleeve=arm*maskBand(y,85.,106.,204.,232.);
    h-=sleeve*(sign(a)*(a<0.?5.45:6.2)+.146*px);
    v-=sleeve*1.95;
     // On the far cheek keep the profile confined to the original eye and nose.
     h-=sign(a)*head*.07*maskBand(y,40.,45.,49.,53.);
  }
  if(side==130.) {
    float bun=smoothstep(34.,48.,p.y)*smoothstep(16.,26.,-p.z);
    float cx=cal.x-sign(a)*20.9;
    h=mix(h,cx+.92*(px+sign(a)*21.45),bun);
    h-=head*sign(a)*smoothstep(15.,25.,sign(a)*px)*2.8;
  }
  vec3 s=toneAt(vec2(h,v));
  if(side==90.){
    float cheek=maskBand(p.y,42.,49.,61.,66.)*smoothstep(3.,9.,abs(p.x))*maskBand(separation,7.,18.,36.,52.);
    s=mix(s,textureLod(sheet,(vec2(h,v)+.5)/vec2(1024.,1536.),1.94).rgb,cheek*.73);
  }
  return mix(fallback,s,weight);
}
vec3 coat(vec3 N,vec3 lit,float ao,float occ){
  vec3 p=bindPixel;
  float bx=abs(p.x), v=p.y;
  float sx=sign(p.x);
  float head=headMask;
  float arm=smoothstep(31.5,38.5,bx)*maskBand(v,89.,109.,250.,274.)*smoothstep(36.,47.,bx+max(0.,211.-v)*.25);
  float f=bindNormal.z;
  float knit=dancing ? maskBand(materialId,.72,1.,2.,2.28) : 0.;
  // Each knee stretches its own leg, even where the inseams touch.
  float span=mix(24.,3.,knit*smoothstep(238.,286.,v));
  vec4 cloth=mix(clothState[1],clothState[0],smoothstep(-span,span,p.x));
  float stretch=cloth.x, twist=cloth.y;
  float across=clamp(p.x/32.,-1.,1.);
  float pull=clamp((cloth.w-.006)*1.45,0.,1.);
  float bend=clamp((cloth.z-.002)*2.,0.,1.);
  float waist=maskBand(v,132.,165.,182.,202.)*(1.-arm);
  float knee=maskBand(v,296.,322.,340.,370.);
  float shoulder=maskBand(v,91.,113.,121.,136.)*arm;
  // The fabric moves with the joints. Vary crease spacing at the
  // waist and behind the knee, leaving all seams on their original UV.
  float flank=maskBand(v,107.,133.,173.,197.)*(1.-arm);
  float tuck=maskBand(v,292.,316.,341.,372.)*bend;
  float frontKnee=smoothstep(-.12,.55,f)*tuck;
  float fold=clamp((v-333.)*.24,-3.4,3.4);
  p.y+=waist*(pull*(1.15+.085*bx)+stretch*(.11*(v-170.))+2.15*twist*f);
  p.y+=tuck*(1.15+fold*(-.87*f)+.55*sx*bindNormal.x);
  p.x+=flank*(1.6*stretch*across-.95*twist*f*across);
  p.y+=shoulder*pull*(v-122.)*.075;
  p.x+=across*pull*(waist*.8+shoulder*.54);
  // The cloth solve already carries the material points. Keep a little
  // local give along the grain but do not pull the cuffs or move a seam.
  float give=clamp(.21*waist+.13*flank+.18*knee,0.,.32);
  p=mix(p,bindPixel,knit*(1.-give));
  // Both profile plates hide the waist behind a forearm. Continue the
  // front and rear weave through that strip in rest space, clear of the rim.
  float rib=knit*waist*smoothstep(17.,28.,bx)*(1.-smoothstep(4.,18.,abs(p.z-6.)));
  float tx=p.x-sx*3.25*rib;
  vec3 c=toneAt(vec2(512.+tx,p.y));
  vec3 back=toneAt(vec2(512.-tx,514.+(p.y-12.)*1.016));
  // Taut kneecaps lose the standing folds, fabric gathers behind the leg.
  c=mix(c,textureLod(sheet,(vec2(512.+p.x,p.y)+.5)/vec2(1024.,1536.),2.88).rgb,frontKnee*.86);
  float weight=smoothstep(.08,.55,abs(f));
  float keep=(1.-smoothstep(418.,438.,v))*(1.-smoothstep(48.,56.,bx)*smoothstep(197.,234.,v));
  float tex=weight*keep;
  tex*=1.-.74*arm*maskBand(v,126.,153.,223.,241.);
  if(materialId>3.5)tex=0.;
  float light=dot(N-bindNormal,vec3(-.067,.063,.046));
  // The source already contains directional light. Limit the second key.
  if(dancing) light*=.54;
  vec3 raw=mix(c,back,smoothstep(-.04,.04,-f));
  float hip=maskBand(v,201.,231.,300.,338.)*(1.-smoothstep(39.,52.,bx));
  vec3 limited=clamp(lit,vec3(.505),vec3(.86));
  vec3 base=mix(mix(lit,limited,hip),raw,tex*.90);
  float az=degrees(atan(-viewXZ.x,viewXZ.y)),u=abs(az),s=az<0.?-1.:1.;
  float a=az<0.?33.:28.;
  float shadowZone=(1.-arm)*maskBand(v,98.,132.,217.,229.)*smoothstep(18.,32.,bx)*maskBand(u,48.,72.,105.,122.);
  vec3 sideLight=vec3(.697+.058*f)+light;
  base=mix(base,mix(sideLight,base,.28),shadowZone);
  vec3 direct=projectPlate(0.,vec3(512.,12.,1.),p,head,arm,N,base);
  vec3 rear=projectPlate(180.,vec3(512.,514.,1.016),p,head,arm,N,base);
  vec3 near=projectPlate(s*33.,s<0.?vec3(172.,12.,1.):vec3(850.,12.,1.),p,head,arm,N,base);
  // A turn can span both near views in one frame. Blend their lighting
  // gradually without widening the transition at the eyes or lips.
  if(az>0. && az<(dancing?50.:33.)){
    vec3 extra=projectPlate(28.,vec3(512.,1027.,1.036),p,head,arm,N,base);
    float blend=smoothstep(28.,33.,az);
    if(dancing) {
      float face=head*maskBand(v,29.,38.,63.,73.)*smoothstep(2.,13.,p.z);
      blend=mix(smoothstep(12.,50.,az),blend,face);
    }
    near=mix(extra,near,blend);
  }
  vec3 side=projectPlate(s*90.,s<0.?vec3(174.,514.,1.016):vec3(850.,514.,1.016),p,head,arm,N,base);
  vec3 oblique=projectPlate(s*130.,s<0.?vec3(177.,1027.,1.036):vec3(847.,1027.,1.036),p,head,arm,N,base);
  vec3 calibrated=mix(direct,near,smoothstep(3.,a-2.,u));
  // Near the lips and nose, let the view with a clear line of sight
  // dominate the join. A crossfade of both profiles duplicates the lips.
  float midFace=head*maskBand(v,38.,45.,64.,74.)*smoothstep(1.,13.,p.z);
  float profile=smoothstep(37.,84.,u);
  float localAz=61.+5.*smoothstep(1.,10.,-p.x*s);
  profile=mix(profile,smoothstep(localAz-12.,localAz+12.,u),midFace);
  calibrated=mix(calibrated,side,profile);
  calibrated=mix(calibrated,oblique,smoothstep(95.,127.,u));
  calibrated=mix(calibrated,rear,smoothstep(133.,173.,u));
  float hair=smoothstep(18.,27.,-p.z)*smoothstep(42.,48.,v)*(1.-smoothstep(67.,76.,v));
  vec3 bun=toneAt(vec2(512.-.94*p.x,559.+.85*(v-58.)));
  calibrated=mix(calibrated,bun,hair*maskBand(u,101.,117.,145.,173.)*.47);
  // Keep the knit tied to the rest surface as the view changes.
  // Retain the oblique plates at grazing angles. At a pulled armhole,
  // soften the baked contact shadow that belonged to the lowered arm.
  float seamLoad=maskBand(v,99.,117.,140.,157.)*maskBand(bx,16.,26.,41.,51.)*pull;
  vec3 fixedKnit=mix(rear,direct,smoothstep(-.25,.25,f));
  float frontal=smoothstep(.21,.78,abs(f));
  float anchor=(.22+.63*frontal)*mix(1.,smoothstep(.12,.65,abs(f)),flank);
  calibrated=mix(calibrated,fixedKnit,knit*anchor);
  calibrated=mix(calibrated,mix(back,c,smoothstep(-2.,14.,p.z)),.62*rib);
  calibrated=mix(calibrated,lit,knit*seamLoad*.66);
  vec3 color=mix(lit,calibrated,detail*mix(.93,.995,head));
  float join=smoothstep(52.,58.,bx)*maskBand(v,215.,227.,239.,247.);
  vec3 wrist=vec3(.718+.115*dot(N,normalize(vec3(-.48,.38,.73)))-.065*occ-.08*ao);
  color=mix(color,wrist,join*.66);
  float contact=(1.-.48*ao-.12*occ);
  color=mix(color,color*contact+clamp(light,-.1,.1),mix(.67,.08,head)*keep);
  float seam=maskBand(v,189.,199.,205.,211.)*(1.-arm);
  float edge=maskBand(v,115.,126.,136.,142.)*arm;
  float tension=maskBand(v,115.,131.,161.,180.)*smoothstep(10.,35.,bx)*(1.-arm);
  float crease=.24*waist+(.22+.34*bend)*knee+.19*seam+.16*edge*abs(f)+.22*tension;
  vec2 st=vec2(512.+sign(f)*p.x,f>0.?p.y:514.+(p.y-12.)*1.016);
  vec2 uv=(st+.5)/vec2(1024.,1536.);
  float relief=toneAt(st).g-textureLod(sheet,uv,2.33).g;
  float taut=clamp(.55*stretch+.43*pull+.19*abs(twist),-.55,.85);
  // Release the original creases on the loaded side and gather the
  // same weave on the compressed side, without replacing the texture.
  float draw=max(0.,taut);
  float gather=max(0.,-taut);
  float reliefLoad=waist*(.56*draw-.21*gather)+.34*seamLoad;
  crease*=1.-.8*frontKnee;
  crease*=1.-knit*reliefLoad;
  color-=vec3(knit*reliefLoad*relief*weight*detail*.55);
  float tautKnee=knit*smoothstep(.12,.70,f)*knee*bend;
  color=mix(color,lit,tautKnee*.45);
  color-=vec3((.76*taut*waist+.52*frontKnee)*relief*weight*detail);
  color+=vec3(crease*relief*smoothstep(.24,.69,abs(f))*.64*detail);
  color*=1.+knee*bend*.023*f;
  // Sleeve relief follows the resolved edge even when the arm turns.
  float upperSleeve=maskBand(v,94.,116.,129.,140.)*arm;
  color=mix(color,calibrated*contact+clamp(light,-.065,.065),upperSleeve*detail*.26);
  float clothHighlight=smoothstep(.81,.965,max(color.r,color.b));
  color-=.042*clothHighlight;
  float creaseShade=maskBand(v,223.,248.,266.,288.)*smoothstep(-.34,.79,-f);
  color=mix(color,vec3(.737+light-.35*ao-.042*occ),.36*creaseShade*(1.-smoothstep(39.,50.,bx)));
  // Attenuate the baked standing shadow on the leggings during leg rotation.
  float rearLeg=maskBand(v,219.,244.,272.,309.)*(1.-smoothstep(39.,49.,bx))*smoothstep(-.2,.84,-viewXZ.y);
  float sideLightLeg=clamp(.694+.037*N.y+.052*N.z-.079*N.x-.24*ao-.043*occ,.53,.858);
  color=mix(color,vec3(sideLightLeg),rearLeg*(.32+.47*smoothstep(2.,13.,bx)));
  // Diffuse the baked crease on the thigh when the calf folds in front.
  float rebound=knit*maskBand(v,214.,242.,310.,337.)*smoothstep(.27,.68,cloth.z);
  color=mix(color,vec3(.736+.026*N.y+.033*N.z-.043*N.x-.18*ao-.026*occ),.58*rebound);
  // Light the hands from the same broad softbox as the model.
  float hands=smoothstep(49.,56.,bx)*maskBand(v,176.,225.,282.,289.);
  color+=hands*vec3(-.046+.045*dot(N,normalize(vec3(-.44,.54,.60)))-.13*ao-.024*occ);
  // Remove part of the baked studio illumination as the knit puckers.
  float fitted=maskBand(v,111.,151.,187.,204.)*(1.-arm)+.57*knee;
  vec3 facet=normalize(cross(dFdx(point),dFdy(point)));
  vec3 soft=normalize(vec3(-.76,.56,.45));
  // Use the depth-fitted cloth normal to shade the moving folds.
  vec3 foldNormal=mix(facet,N,knit*.86);
  float reliefLight=clamp(dot(foldNormal-normalize(n),soft),-.38,.38);
  if(abs(materialId-1.5)<.6)color+=vec3(.135*reliefLight*fitted);
  return color;
}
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
      float dz=relief(uv+d*vec2(1./aspect,1.)/framing.z,z);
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
    float z=point.z*.99679+point.y*.08;
    if(pass==2) {
      float code=(.5+z/32.)*255.;
      gl_FragColor=vec4(floor(code)/255.,fract(code),0.,1.);
      return;
    }
    vec3 N=normalize(n)*(gl_FrontFacing?1.:-1.);
    // Correct the skin normal for the displaced cloth without revealing
    // the triangulation on a stretched knee or a sleeve seen edge-on.
    float cloth=abs(materialId-1.5)<.6?1.:0.;
    vec3 V=vec3(N.x,N.y*.99679-N.z*.08,N.z*.99679+N.y*.08);
    if(cloth>.5) {
      V=clothNormal(V,z);
      N=vec3(V.x,V.y*.99679+V.z*.08,V.z*.99679-V.y*.08);
    }
    float ao=ambient(V,z,cloth), occ=shade(point+N*.029);
    // Soft studio bounce keeps contact detail under moving arms.
    if(dancing){ao*=.64;occ*=.69;}
    float l=dot(N,normalize(vec3(.93,.68,.64))), r=dot(N,normalize(vec3(-.89,.42,.47)));
    float key=.5*(l+sqrt(l*l+.10)), fill=.5*(r+sqrt(r*r+.16));
    float edge=max(0.,dot(N,normalize(vec3(.78,.82,-.55))));
    float rim=max(0.,dot(V,normalize(vec3(-.9,.7,-.25))));
    float fresnel=1.-V.z;
    float lit=.54+.39*key+.06*fill+.042*max(0.,V.y)+.144*edge+.051*rim*rim;
    lit+=.038*fresnel*fresnel+.019*max(0.,-V.y);
    lit+=cloth*(.026*edge+.018*key+.023*fresnel-.025*max(0.,V.y)-.022*occ);
    if(abs(materialId-3.)<.4) lit-=.031;
    lit-=occ*(.032+.122*key);
    if(dancing) lit=mix(.82,lit,.90);
    float reliefColor=luminance-.744;
    float facial=mix(.12,.62,headMask);
    lit=mix(lit, .755+(lit-.755)*.48,headMask)+reliefColor*facial*detail;
    float high=max(0.,lit-.87);
    lit+=.14*(1.-exp(-high/.14))-high;
    lit*=1.-.31*exp(-max(0.,point.y)/.047)*(1.-.4*V.y);
    lit=lit*(1.-ao)+.028*exp(-max(0.,point.y)/.18);
    lit+=cloth*.105*clamp(lit-.762,-.125,.095);
    vec3 ivory=mix(vec3(1.008,1.,.99),vec3(1.),smoothstep(.85,1.02,lit)*.7);
    // Keep the reference sheet for garment seams and facial detail, but let
    // the same softbox light both the moving body and the floor.
    vec3 surface=coat(N,ivory*lit,ao,occ);
    float detailWeight=mix(.18,.86,headMask);
    vec3 plaster=mix(ivory*lit,surface,detailWeight)+vec3(.082);
    vec3 peak=max(vec3(0.),plaster-.89);
    gl_FragColor=vec4(plaster-peak+.096*(1.-exp(-peak/.096)),1.);
  }
`
export const floorFragment = shadows + `
  varying vec2 coord;
  uniform vec4 feet[2], sole[2];
  const bool dancing=true;
  void main() {
    vec2 p=coord*vec2(aspect*.5,.5)*framing.z+framing.xy;
    float z=(-p.y-(p.y-pivot)*invDistance*tilt*pivot)/max(.003,tilt-(p.y-pivot)*cy*invDistance);
    vec2 ground=vec2(p.x*(1.-(cy*z-pivot*tilt)*invDistance),z);
    float occ=0.;
    if(abs(ground.y)<framing.w*.48) {
      vec2 uv=lightUV(vec3(ground.x,0.,ground.y));
      float mask=textureLod(heightMap,uv,1.6).r+textureLod(heightMap,uv,3.3).g;
      // Average the high band between texels to avoid a stepping shadow.
      vec2 d=vec2(.009,.004);
      mask+=.25*(textureLod(heightMap,uv+d,4.75).b+textureLod(heightMap,uv-d,4.75).b
                +textureLod(heightMap,uv+d.yx,4.75).b+textureLod(heightMap,uv-d.yx,4.75).b);
      occ=.142*min(1.,mask)*(1.-smoothstep(4.7,7.55,-ground.y));
      for(int i=0;i<2;i++){
        vec2 delta=ground-feet[i].xy;
        float d=length(delta);
        float broad=exp(-d*d*10.-feet[i].z*5.);
        occ+=broad*(dancing ? .114 : .23);
        if(dancing){
          // The heel and toe can lift independently. Map the near shadow
          // to their projected segment and ease it out with local clearance.
          vec2 axis=sole[i].xy;
          float t=clamp(.5+dot(delta,axis)/max(.001,dot(axis,axis)),.07,.94);
          vec2 offset=delta-axis*(t-.5);
          float width=mix(.103,.146,smoothstep(.24,.71,t));
          float h=mix(sole[i].z,sole[i].w,t);
          occ+=.180*exp(-dot(offset,offset)/(width*width))/(1.+h*h*185.);
        }
      }
    }
    float level=.67+.098*(1.-smoothstep(-.72,.99,p.y))-occ;
    gl_FragColor=vec4(level,level-.003,level+.002,1.);
  }
`
