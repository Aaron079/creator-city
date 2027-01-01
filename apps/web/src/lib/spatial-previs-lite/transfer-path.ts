import type { Vector3 } from 'three'
import { chains } from './transfer-template'

// Pelvis, waist, chest, neck, both head anchors and eight bilateral pairs.
// Compare motion, not body dimensions. The two sets of pivots need not be
// the same distance apart on the performer and the studio figure.
const controls = [33,34,35,36,7,8,11,12,13,14,15,16,17,18,23,24,25,26,27,28,31,32]
function observed(row: Vector3[]) {
  const hip = row[23]!.clone().lerp(row[24]!,.5)
  const chest = row[11]!.clone().lerp(row[12]!,.5)
  const ears = row[7]!.clone().lerp(row[8]!,.5)
  return [...row.slice(0,33),hip,hip.clone().lerp(chest,.45),chest,chest.clone().lerp(ears,.4)]
}

// Sample the original, a steadier solution and a sharper accent at the
// same timestamp. Rebuild from the parent so neither bends nor speed changes
// can lengthen the costume or detach the hands.
function candidate(rows: Vector3[][], i: number, amount: number, rest: Vector3[]) {
  const p = rows[i]!, l = rows[i-1], r = rows[i+1]
  const q = p.map((v,k) => !amount || !l || !r ? v.clone() :
    v.clone().lerp(l[k]!.clone().lerp(r[k]!,.5),amount))
  for (const [a,b] of chains) {
    const d = q[b]!.clone().sub(q[a]!)
    if (d.lengthSq() < 1e-10) d.subVectors(p[b]!,p[a]!)
    q[b]!.copy(q[a]!).addScaledVector(d.normalize(),rest[a]!.distanceTo(rest[b]!))
  }
  for (const k of [7,8]) q[k]!.copy(p[k]!).sub(p[37]!).add(q[37]!)
  return q
}

function cost(prev: Vector3[], next: Vector3[], from: Vector3[], to: Vector3[]) {
  let total = 0
  for (const k of controls) {
    const a = prev[k]!, b = next[k]!, u = from[k]!, v = to[k]!
    const dx = v.x-u.x, dy = v.y-u.y
    const planted = (k===27 || k===28 || k===31 || k===32) && dx*dx+dy*dy < .0001
    const error = (b.x-a.x-dx)**2 + (b.y-a.y-dy)**2
    total += Math.min(.01,error) + (planted ? 1 : .035) * b.distanceToSquared(a)
  }
  for (const k of [13,14,25,26]) {
    const upper = next[k]!.clone().sub(next[k-2]!).normalize()
    const lower = next[k+2]!.clone().sub(next[k]!).normalize()
    total += .05 * Math.max(0,-.94-upper.dot(lower))**2
  }
  return total
}

// Keep a backpointer for every whole-body hypothesis. Switching an isolated
// wrist or ankle independently would break a connected chain at a turn.
export function chooseMotion(rows: Vector3[][], source: Vector3[][], rest: Vector3[]) {
  const options = [0,.48,-.27]
  const samples = (i: number) => options.map(amount => candidate(rows,i,amount,rest))
  let previous = samples(0)
  const parent = new Uint8Array(rows.length * options.length)
  let scores = options.map(() => 0)
  let from = observed(source[0]!)
  for (let i=1; i<rows.length; i++) {
    const to = observed(source[i]!)
    const current = samples(i)
    scores = current.map((p,k) => {
      let best = Infinity
      for (const [j,q] of previous.entries()) {
        const step = scores[j]! + cost(q,p,from,to) + (k===j ? 0 : .00012)
        if (step < best) { best = step; parent[i*options.length+k] = j }
      }
      return best
    })
    previous = current
    from = to
  }
  let k = scores.indexOf(Math.min(...scores))
  const mix = new Float64Array(rows.length)
  for (let i=rows.length-1; i>=0; i--) {
    mix[i] = options[k]!
    k = parent[i*options.length+k]!
  }
  // Ease between solutions without changing the timing of the source sample.
  return rows.map((_,i) => candidate(rows,i,
    .5*mix[i]! + .25*((mix[i-1] ?? mix[i]!) + (mix[i+1] ?? mix[i]!)),rest))
}
