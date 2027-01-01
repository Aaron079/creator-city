import { Vector3, Vector4 } from 'three'

// The studio timeline is resampled to 60 Hz. Follow ankle motion with a
// short, damped delay, measured in the moving pelvis frame. Precompute once
// so jumping backwards on the timeline produces exactly the same folds.
export function clothTrack(take: Vector3[][]) {
  const hems=[new Vector3(),new Vector3()]
  const direction=(p:Vector3[],a:number,b:number)=>p[b]!.clone().sub(p[a]!).normalize()
  return take.map((p,i)=>hems.map((hem,s)=>{
    const calf=direction(p,25+s,27+s)
    const thigh=direction(p,23+s,25+s)
    const bend=Math.max(0,(1-thigh.dot(calf))*.5)
    const lift=Math.max(0,(1+direction(p,34,35).dot(direction(p,11+s,13+s)))*.5)
    const ankle=p[27+s]!.clone().sub(p[33]!)
    if(!i) hem.copy(ankle)
    const lag=hem.lerp(ankle,.24).clone().sub(ankle)
    lag.y=0
    lag.multiplyScalar(.28/(1+lag.length()*6))
    return new Vector4(lag.x,lag.z,bend,lift)
  }))
}
