import type { Vector3 } from 'three'

// Unpose the registered image in the bind step only. Each control is a pair
// of points on the SAME surface (PNG pixels -> neutral rig, origin at sternum).
// Unoccluded source landmarks anchor the visible side. Depth and hidden
// contours are estimated once, independently of the dancer’s performance.
type Pair = [number,number,number,number]
const trunk:Pair[]=[
  [541,159,0,-221],[499,176,-42,-207],[593,176,42,-207],
  [479,223,-60,-160],[615,223,60,-160],[486,266,-55,-118],[608,262,55,-118],
  [504,301,-43,-83],[520,311,-35,-75],[539,306,-31,-68],[609,280,43,-87],
  [551,325,-33,-56],[553,346,-36,-45],[620,303,33,-61],[638,323,42,-42],
  [535,365,-64,-36],[511,400,-93,0],[679,348,93,0],
  [475,357,-124,-33],[701,318,126,-36],[486,431,-121,39],[710,386,119,39],
  [513,447,-95,60],[734,430,96,66],[539,475,-83,98],[723,490,83,98],
  [564,520,-69,157],[702,550,69,157],[561,535,-69,181],[680,577,69,181],
  [521,565,-77,224],[660,608,77,224],[480,595,-94,258],[649,641,94,258],
  [441,640,-112,301],[641,683,109,304],[482,699,-57,340],[586,667,57,340],
  [420,710,-121,352],[674,735,119,352],[537,751,0,412],[428,775,-119,430],[436,823,-115,487],[421,1050,-143,748],[462,1120,-111,815],[534,678,0,340],
]
const left:Pair[]=[
  [426,395,-176,0],[346,383,-257,0],[301,370,-305,0],[211,345,-400,0],
  [153,329,-465,0],[118,340,-505,6],[36,353,-589,-8],[65,404,-570,42],
]
const leg:Pair[]=[
  [424,764,-117,412],[533,778,-8,444],[481,851,-75,527],[481,945,-92,635],
  [463,1052,-104,745],[460,1140,-111,844],[468,1244,-129,956],
  [444,1280,-155,983],[493,1280,-103,983],[429,1322,-164,1010],
  [497,1322,-94,1010],[466,1327,-129,1016],
]

// Regularized thin-plate spline for the measured rest-to-image correspondences.
// A linear tail reproduces exact translations, rotations and uniform scale.
function patch(controls:Pair[]) {
  const n=controls.length+3
  const kernel=(r:number)=>r*Math.log(1+r)
  const m=Array.from({length:n},()=>new Float64Array(n+2))
  controls.forEach(([x,y,u,v],i)=>{
    const row=m[i]!
    controls.forEach(([a,b],j)=>{row[j]=kernel((x-a)**2+(y-b)**2)})
    row[i]=2500
    row[n-3]=m[n-3]![i]=1
    row[n-2]=m[n-2]![i]=x
    row[n-1]=m[n-1]![i]=y
    row[n]=u;row[n+1]=v
  })
  for(let i=0;i<n;i++){
    const row=m[i]!, d=row[i]!
    for(let j=i;j<n+2;j++) row[j]=row[j]!/d
    m.forEach((r,k)=>{
      if(k===i)return
      const factor=r[i]!
      for(let j=i;j<n+2;j++)r[j]=r[j]!-row[j]!*factor
    })
  }
  return (x:number,y:number,out:Vector3)=>{
    let u=m[n-3]![n]!+m[n-2]![n]!*x+m[n-1]![n]!*y
    let v=m[n-3]![n+1]!+m[n-2]![n+1]!*x+m[n-1]![n+1]!*y
    for(let i=0;i<controls.length;i++){
      const p=controls[i]!
      const k=kernel((x-p[0])**2+(y-p[1])**2)
      u+=m[i]![n]!*k;v+=m[i]![n+1]!*k
    }
    return out.set(u,v,0)
  }
}
// The straight limbs provide the unobstructed side. Recover the opposite
// half across the sagittal plane before skinning, never from the clip.
const inverse=patch(trunk.concat(left,leg).map(([x,y,a,b])=>[a,b,x,y]))
export function sampleTemplate(x:number,y:number,out:Vector3){
  return inverse(-Math.abs(x),y,out)
}

export function neutralBones(rest: Vector3[]) {
  function set(i:number,x:number,y:number,z=0){rest[i]!.set(x,340-y,z).divideScalar(306.14)}
  set(33,0,340);set(34,0,162);set(35,0,0);set(36,0,-84);set(37,0,-193)
  for(const j of [0,1]){
    const side=1-2*j
    set(7+j,side*52,-144)
    set(11+j,side*93,0);set(13+j,side*305,0);set(15+j,side*481,0);set(17+j,side*605,17)
    set(23+j,side*57,340);set(25+j,side*92,635);set(27+j,side*129,956)
  }
  set(31,129,1009,131);set(32,-129,1009,131)
}
