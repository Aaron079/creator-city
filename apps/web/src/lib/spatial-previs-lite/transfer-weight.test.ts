import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { alignClasp, refineWeight } from './transfer-weight'

const rest = Array.from({ length: 38 }, () => new Vector3())
for (const j of [0, 1]) {
  const x = j ? -.25 : .25
  rest[11 + j]!.set(x, 3.2, 0)
  rest[23 + j]!.set(x, 2.2, 0)
  rest[25 + j]!.set(x, 1.2, 0)
  rest[27 + j]!.set(x, .2, 0)
  rest[29 + j]!.set(x, 0, -.1)
  rest[31 + j]!.set(x, 0, .45)
}
rest[33]!.set(0, 2.2, 0)
rest[35]!.set(0, 3.2, 0)

function solve(move: (row: Vector3[], frame: number) => void) {
  const take = Array.from({ length: 61 }, (_, i) => {
    const row = rest.map(p => p.clone())
    move(row, i)
    return row
  })
  const frames = take.map(row => row.slice(0, 33).map(({ x, y, z }) =>
    ({ x: .5 + .15 * x, y: .85 - .15 * y, z: -.15 * z / .36 })))
  const before = take.map(row => row.map(p => p.clone()))
  refineWeight({ frames, width: 720, height: 720, fps: 30 }, rest, take)
  for (const [i, row] of take.entries()) {
    const delta = row[33]!.clone().sub(before[i]![33]!)
    for (const joint of [11, 12, 13, 14, 15, 16, 35, 37])
      assert.ok(row[joint]!.clone().sub(before[i]![joint]!).distanceTo(delta) < 1e-8)
    assert.ok(row[23]!.clone().lerp(row[24]!, .5).distanceTo(row[33]!) < 1e-8)
    assert.ok(Math.abs(row[23]!.distanceTo(row[24]!) - .5) < 1e-8)
    for (const j of [0, 1]) {
      for (const [a, b] of [[23, 25], [25, 27], [27, 29], [27, 31], [29, 31]] as const)
        assert.ok(Math.abs(row[a + j]!.distanceTo(row[b + j]!) - rest[a + j]!.distanceTo(rest[b + j]!)) < 1e-6)
      assert.ok(Math.min(row[29 + j]!.y, row[31 + j]!.y) > -1e-8)
    }
  }
  return take
}

test('both support soles stay grounded while the dancer bends and rises', () => {
  const take = solve((row, i) => {
    const dip = Math.sin(i * Math.PI / 60) ** 2 * .54
    for (const k of [11, 12, 23, 24, 33, 35]) row[k]!.y -= dip
    for (const p of row) p.y -= 1.8
  })
  for (const p of take) assert.ok(Math.abs(p[31]!.y) < 1e-8 && Math.abs(p[32]!.y) < 1e-8)
  assert.ok(take[0]![33]!.y - take[30]![33]!.y > .44)
  assert.ok(take[30]![25]!.z > .45)
})

test('contact suppresses foot jitter without pinning an intentional sliding foot', () => {
  const take = solve((row, i) => {
    for (const id of [27, 29, 31]) row[id]!.x += Math.sin(i * .6) * .025
    for (const id of [28, 30, 32]) row[id]!.x -= i / 70
  })
  const x = take.slice(10, 50).map(row => row[27]!.x)
  assert.ok(Math.max(...x) - Math.min(...x) < .02)
  assert.ok(take[0]![28]!.x - take[60]![28]!.x > .75)
})

test('both feet can leave the floor together and return on landing', () => {
  const take = solve((row, i) => {
    const height = Math.max(0, 1 - ((i - 30) / 7) ** 2) * .45
    for (const p of row) p.y += height
  })
  assert.ok(take[30]![29]!.y > .32 && take[30]![30]!.y > .32)
  assert.ok(take[15]![31]!.y < .001 && take[45]![31]!.y < .001)
})

test('a side-on tracking reversal cannot snap the pelvis or collapse its width', () => {
  const take = solve((row, i) => {
    const axis = new Vector3(0, 1, 0)
    for (const id of [23, 24]) row[id]!.applyAxisAngle(axis, i === 30 ? Math.PI : 0)
  })
  for (let i = 1; i < take.length; i++) {
    assert.ok(take[i]![23]!.distanceTo(take[i - 1]![23]!) < .05)
    assert.ok(take[i]![23]!.x > .2)
  }
})

test('grounded right leg supports a raised left foot, then both soles settle', () => {
  const take = solve((row, i) => {
    const lift = .7 * Math.sin(i * Math.PI / 60) ** 2
    for (const k of [27, 29, 31]) row[k]!.y += lift
  })
  assert.ok(take[30]![31]!.y > .55)
  assert.ok(take[30]![33]!.x < -.02) // transfer weight toward the right ankle
  for (const p of take) assert.ok(Math.abs(p[32]!.y) < 1e-8)
  assert.ok(take[60]![31]!.y < .01)
})

test('an overestimated high kick cannot stretch a leg or detach the stance shoe', () => {
  const take = solve((row, i) => {
    const kick = Math.sin(i * Math.PI / 60) ** 4
    for (const id of [27, 29, 31]) {
      row[id]!.x += 1.7 * kick
      row[id]!.y += 3.9 * kick
    }
  })
  assert.ok(take[30]![31]!.y > take[30]![33]!.y)
  assert.ok(take.every(p => Math.abs(p[32]!.y) < 1e-8))
})

test('a step in depth does not turn a filmed compression into a lift', () => {
  const take = solve((row, i) => {
    const pulse = Math.exp(-.5 * ((i - 30) / 5) ** 2)
    for (const p of row) p.z -= .65 * pulse
    for (const j of [0, 1]) {
      row[13 + j]!.copy(row[11 + j]!).setY(2.7)
      row[15 + j]!.copy(row[11 + j]!).setY(2.2)
    }
    for (const k of [11, 12, 13, 14, 15, 16, 23, 24, 33, 35]) row[k]!.y -= .07 * pulse
  })
  const trunk = take.map(row => {
    const p = row[33]!.clone().lerp(row[35]!, .5)
    return Math.sqrt(1 - .16 ** 2) * p.y - .16 * p.z
  })
  assert.ok(trunk[30]! + .01 < Math.min(trunk[24]!, trunk[36]!))
  for (const p of take) assert.ok(Math.abs(p[31]!.y) < 1e-8 && Math.abs(p[32]!.y) < 1e-8)
})

test('repeated capture samples do not cause a knee snap in a squat', () => {
  const take = solve((row, i) => {
    const phase = Math.round(i / 5) * Math.PI / 12
    const dip = .6 * Math.sin(phase) ** 2
    for (const j of [0, 1]) {
      row[13 + j]!.copy(row[11 + j]!).setY(2.7)
      row[15 + j]!.copy(row[11 + j]!).setY(2.2)
      row[25 + j]!.y -= dip / 2
    }
    for (const k of [11, 12, 13, 14, 15, 16, 23, 24, 33, 35]) row[k]!.y -= dip
  })
  const knees = take.map(row => row[25]!.clone().sub(row[23]!).angleTo(row[27]!.clone().sub(row[25]!)))
  const peak = Math.max(...knees.slice(2).map((v, i) => Math.abs(v - 2 * knees[i + 1]! + knees[i]!)))
  assert.ok(peak < .02)
  assert.ok(take[0]![33]!.y - take[30]![33]!.y > .5)
})

test('the pelvis absorbs a rolling sole instead of adding a second accent to a planted step',()=>{
  const sample=(compensate:boolean)=>{
    const take=Array.from({length:61},()=>rest.map(v=>v.clone()))
    const frames=take.map(row=>row.slice(0,33).map(({x,y,z})=>({x:.5+.15*x,y:.85-.15*y,z:-.15*z/.36})))
    const lift=new Map(take.map((row,i)=>[row,.04*Math.exp(-((i-30)**2)/30)]))
    refineWeight({frames,width:720,height:720,fps:30},rest,take,p=>compensate?lift.get(p)!:0)
    return take.map(p=>p[33]!.y+lift.get(p)!)
  }
  const raw=sample(false), corrected=sample(true)
  const rise=(p:number[])=>Math.abs(p[30]!-p[10]!)
  assert.ok(rise(corrected)<.5*rise(raw))
})

test('a short low step leaves the floor on its own beat and settles before the next step', () => {
  const take = solve((row, i) => {
    for (const j of [0, 1]) {
      const lift = .16 * Math.max(0, 1 - ((i - 22 - 15 * j) / 6) ** 2)
      for (const k of [27, 29, 31]) row[k + j]!.y += lift
    }
  })
  for (const j of [0, 1]) {
    const track = take.map(p => Math.min(p[29 + j]!.y, p[31 + j]!.y))
    const beat = 22 + 15 * j
    assert.ok(Math.abs(track.indexOf(Math.max(...track)) - beat) <= 1)
    assert.ok(track[beat]! > .10)
    assert.ok(track[beat + 6]! < .005 && track[beat - 6]! < .005)
  }
})

test('a travelling hip does not drag the supporting foot in depth before toe-off', () => {
  const take = solve((row, i) => {
    for (const k of [11, 12, 23, 24, 33, 35]) {
      row[k]!.y -= .2
      row[k]!.z += .35 * Math.sin(i * Math.PI / 60)
    }
    for (const k of [27, 29, 31]) row[k]!.x += .5 * Math.min(1, Math.max(0, (i - 30) / 8))
  })
  assert.ok(Math.abs(take[30]![28]!.z - take[0]![28]!.z) < .006)
  assert.ok(Math.abs(take[27]![27]!.x - take[0]![27]!.x) < .012)
  assert.ok(take[41]![27]!.x - take[27]![27]!.x > .46)
})

test('a low two-foot hop retains flight, but a calf raise with planted toes does not', () => {
  const jump = solve((row, i) => {
    for (const p of row) p.y += .15 * Math.max(0, 1 - ((i - 30) / 6) ** 2)
  })
  const rise = solve((row, i) => {
    for (const [k, p] of row.entries()) if (k !== 31 && k !== 32)
      p.y += .15 * Math.max(0, 1 - ((i - 30) / 6) ** 2)
  })
  for (const k of [31, 32]) {
    assert.ok(jump[30]![k]!.y > .10)
    assert.ok(jump[38]![k]!.y < .005)
    assert.ok(rise.every(p => p[k]!.y < .005))
  }
})

test('slow grounded travel stays visible even below the instantaneous plant speed', () => {
  const take = solve((row, i) => {
    for (const k of [27, 29, 31]) row[k]!.x += .3 * i / 60
  })
  assert.ok(take[60]![27]!.x - take[0]![27]!.x > .26)
})

test('a rapid switch of supporting foot keeps at least one sole down', () => {
  const take = solve((row, i) => {
    const lift = Math.sin(i * Math.PI / 10) * .42
    for (const k of [27, 29, 31]) row[k + Number(lift < 0)]!.y += Math.abs(lift)
  })
  for (const row of take) assert.ok(Math.min(...row.slice(29, 33).map(p => p.y)) < 1e-8)
})

test('a sustained low sweep keeps the shoe clear until the sideways movement ends', () => {
  const take = solve((row, i) => {
    const h = .07 * Math.max(0, Math.min(1, (i - 8) / 8, (52 - i) / 8))
    for (const id of [27, 29, 31]) {
      row[id]!.x += Math.max(-.35, Math.min(.35, (i - 30) / 40))
      row[id]!.y += h
    }
  })
  for (const p of take.slice(20, 41)) {
    assert.ok(Math.min(p[29]!.y, p[31]!.y) > .06)
    assert.ok(Math.abs(p[32]!.y) < 1e-8)
  }
  assert.ok(take[55]![31]!.y < .005)
})

test('a quiet stance absorbs low perspective bias but preserves a held high foot', () => {
  const hold = (height: number) => solve((row, i) => {
    for (const id of [27, 29, 31]) row[id]!.y += height + .01 * Math.sin(i * .5)
  })
  assert.ok(hold(.12).every(p => Math.min(p[29]!.y, p[31]!.y) < .005))
  assert.ok(hold(.4).every(p => Math.min(p[29]!.y, p[31]!.y) > .35))
})

test('an approaching step does not lift a stationary shoe during the preceding hold', () => {
  const take = solve((row, i) => {
    for (const id of [27, 29, 31]) {
      row[id]!.y += .1
      row[id + 1]!.y += .48 * Math.max(0, Math.min(1, (i - 48) / 5))
    }
  })
  assert.ok(take[35]![31]!.y < .01)
  assert.ok(take[56]![32]!.y > .32)
})

test('a stationary shoe does not pop up as the other one lands', () => {
  const take = solve((row, i) => {
    for (const id of [27, 29, 31]) {
      row[id]!.y += .1
      row[id + 1]!.y += .48 * Math.max(0, Math.min(1, (17 - i) / 5))
    }
  })
  assert.ok(take[5]![32]!.y > .32)
  assert.ok(Math.max(...take.slice(21, 30).map(p => p[31]!.y)) < .01)
})

test('a low sweep needs ankle support when the opposite heel rolls above it', () => {
  for (const j of [0, 1]) {
    const take = solve((row, i) => {
      const roll = Math.max(0, Math.min(1, (i - 18) / 8, (42 - i) / 8))
      for (const k of [27, 29, 31]) {
        row[k + j]!.x += (j ? -1 : 1) * Math.max(-.5, Math.min(.5, (i - 30) / 10))
        row[k + j]!.y += .12
      }
      row[30 - j]!.y += .16 * roll
      row[28 - j]!.y += .09 * roll
    })
    const gap = take.map(p => Math.min(p[29 + j]!.y, p[31 + j]!.y))
    assert.ok(gap[15]! > .09 && gap[45]! > .09)
    assert.ok(gap[30]! < .01)
    assert.ok(take[30]![32 - j]!.y < 1e-8)
  }
})

test('quick grounded dips stay distinct when the dancer travels in depth', () => {
  const take = solve((row, i) => {
    const dip = Math.exp(-.5 * ((i - 25) / 2) ** 2) + Math.exp(-.5 * ((i - 35) / 2) ** 2)
    for (const p of row) p.z -= .4 * dip
    for (const j of [0, 1]) {
      row[13 + j]!.copy(row[11 + j]!).setY(2.7)
      row[15 + j]!.copy(row[11 + j]!).setY(2.2)
      row[25 + j]!.y -= .05 * dip
    }
    for (const k of [11, 12, 13, 14, 15, 16, 23, 24, 33, 35]) row[k]!.y -= .1 * dip
  })
  const height = take.map(p => Math.sqrt(1 - .16 ** 2) * p[33]!.y - .16 * p[33]!.z)
  for (const beat of [25, 35]) {
    assert.ok(height[30]! - height[beat]! > .055)
  }
})

test('a stable far shoe stays grounded when sitting at an angle, then releases for a step', () => {
  for (const side of [0, 1]) {
    const take = solve((row, i) => {
      const seated = Math.max(0, Math.min(1, (39 - i) / 10))
      const step = Math.max(0, 1 - Math.abs(i - 49) / 8)
      for (const k of [11, 12, 23, 24, 33, 35]) row[k]!.y -= .78 * seated
      row[25 + side]!.setY(1.35).setZ(.45)
      row[26 - side]!.setY(1.1).setZ(.65)
      for (const k of [27, 29, 31]) {
        row[k + side]!.z -= .42
        row[k + side]!.y += .36 * seated + .42 * step
      }
    })
    const lift = take.map(row => Math.min(row[29 + side]!.y, row[31 + side]!.y))
    assert.ok(Math.max(...lift.slice(0, 27)) < .02)
    assert.ok(lift[49]! > .35)
  }
})

test('level soles can slide sideways during an angled squat', () => {
  const take = solve((row, i) => {
    for (const k of [11, 12, 23, 24, 33, 35]) row[k]!.y -= .78
    for (const k of [25, 26]) row[k]!.setY(1.35).setZ(.65)
    for (const k of [28, 30, 32]) {
      row[k]!.z -= .45
      row[k]!.y += .01
      row[k]!.x += .11 * Math.sin(i * Math.PI / 16)
    }
  })
  assert.ok(take[24]![28]!.x + .15 < take[40]![28]!.x)
})

test('a trailing shoe stays planted when a step towards the lens changes the apparent floor', () => {
  for (const side of [0, 1]) {
    const take = solve((row, i) => {
      const approach = Math.min(1, Math.max(0, (i - 6) / 12))
      for (const k of [27, 29, 31]) {
        row[k + side]!.z += .5 * approach
        row[k + side]!.y -= .31 * approach
      }
    })
    const lift = take.map(p => Math.min(p[30 - side]!.y, p[32 - side]!.y))
    assert.ok(Math.max(...lift.slice(20)) < .02)
  }
})

test('stepping over a planted far foot cannot be mistaken for a jump', () => {
  const take = solve((row, i) => {
    const step = Math.max(0, 1 - ((i - 30) / 8) ** 2)
    for (const k of [11, 12, 23, 24, 33, 35]) row[k]!.y += .16 * step
    for (const k of [27, 29, 31]) {
      row[k]!.x -= Math.max(0, Math.min(1, (i - 22) / 16))
      row[k]!.y += .34 * step
      row[k + 1]!.z -= .55
      row[k + 1]!.y += .27
    }
  })
  assert.ok(take.every(p => Math.min(...p.slice(29, 33).map(v => v.y)) < .01))
})

test('a travelling jump preserves the filmed impulse in the tilted output view', () => {
  const take = solve((row, i) => {
    const jump = Math.max(0, 1 - ((i - 30) / 8) ** 2)
    for (const p of row) {
      p.y += .35 * jump
      p.z += Math.max(0, Math.min(1, (i - 22) / 16))
    }
  })
  const view = (p: Vector3[]) => Math.sqrt(1 - .16 ** 2) * p[33]!.y - .16 * p[33]!.z
  assert.ok(Math.abs(view(take[30]!) - view(take[17]!) - .35) < .03)
  assert.ok(take[30]![31]!.y > .25)
})

test('a deliberate backward lift remains raised during a held pose', () => {
  const take = solve((row, i) => {
    const lift = Math.max(0, Math.min(1, (i - 9) / 8))
    for (const k of [27, 29, 31]) {
      row[k]!.y += .29 * lift
      row[k]!.z -= .42 * lift
    }
  })
  assert.ok(take[50]![31]!.y > .23)
})

test('a visible hand clears the thigh without stretching or moving a hand behind it', () => {
  const p = rest.map(v => v.clone())
  p[13]!.set(.4, 2.55, .07)
  p[15]!.set(.26, 2.02, .12)
  p[17]!.set(.25, 1.76, .11)
  p[16]!.set(-.7, 2.2, 0)
  p[18]!.set(-.7, 1.9, 0)
  const frame = p.slice(0, 33).map(({ x, y, z }) => ({ x: .5 + .15*x, y: .85 - .15*y, z: -.15*z/.36 }))
  for (const front of [true, false]) {
    const out = p.map(v => v.clone())
    frame[15]!.z = front ? -.15 : .15
    alignClasp({ width: 720, height: 720, fps: 30, frames: [frame] }, rest, [out])
    for (const k of [11, 13, 15])
      assert.ok(Math.abs(out[k]!.distanceTo(out[k+2]!) - p[k]!.distanceTo(p[k+2]!)) < 1e-8)
    if (front) assert.ok(out[17]!.z > .25)
    else assert.deepEqual(out, p)
  }
})

test('a quick step by the near shoe can remain below a planted far shoe in projection', () => {
  for (const side of [0, 1]) {
    const take = solve((row, i) => {
      const tap = Math.max(0, 1 - ((i - 30) / 5) ** 2)
      for (const k of [27, 29, 31]) {
        row[k + side]!.y += .13 * tap
        row[k + 1 - side]!.z -= .55
        row[k + 1 - side]!.y += .27
      }
    })
    const sole = (i: number, j: number) => Math.min(take[i]![29 + j]!.y, take[i]![31 + j]!.y)
    assert.ok(sole(30, side) > .08 && sole(30, 1 - side) < .01)
    assert.ok(sole(15, side) < .01 && sole(45, side) < .01)
  }
})

test('a short rear toe support precedes a fast crossing step but preserves a raised foot without the exchange', () => {
  for (const side of [0, 1]) for (const cross of [true, false]) {
    const take = solve((row, i) => {
      const pass = Math.max(0, Math.min(1, (i - 28) / 8))
      const lift = Math.max(0, Math.min(1, (i - 35) / 5))
      for (const k of [27, 29, 31]) {
        if (i >= 16 && i <= 38) {
          row[k + side]!.y += k === 31 ? .12 : .4
          row[k + side]!.z -= .85
        }
        if (cross) {
          row[k + 1 - side]!.x += .9 * pass
          row[k + 1 - side]!.y += .55 * lift
        }
      }
    })
    const sole = (i: number) => Math.min(take[i]![29 + side]!.y, take[i]![31 + side]!.y)
    if (cross) assert.ok(sole(30) < .015 && take[43]![32 - side]!.y > .4)
    else assert.ok(sole(30) > .08)
  }
})

test('the crossing arm in front retains clearance in both directions of a chest pass', () => {
  for (const high of [-1, 1]) {
    const take = Array.from({ length: 65 }, (_, i) => {
      const p = rest.map(v => v.clone())
      for (const side of [0, 1]) {
        const sign = side ? -1 : 1
        p[13 + side]!.set(sign * .6, 2.64, .24)
        p[15 + side]!.set(sign * (32 - i) * .024, 2.86 + high * sign * .035, .51)
        p[17 + side]!.copy(p[15 + side]!).add(new Vector3(-sign * .26, .13, .04))
      }
      return p
    })
    const frames = take.map(p => p.slice(0, 33).map(({ x, y, z }) =>
      ({ x: .5 + .15 * x, y: .85 - .15 * y, z: -.15 * z / .36 })))
    alignClasp({ width: 720, height: 720, fps: 30, frames }, rest, take)
    const centre = take[32]!
    assert.ok(high * (centre[15]!.z - centre[16]!.z) > .15)
    assert.ok(Math.abs(take[0]![15]!.z - .51) < .01)
  }
})

test('paired hands tracked above either lifted knee stay visible without stretching', () => {
  for (const side of [0, 1]) for (const visible of [true, false]) {
    const p = rest.map(v => v.clone())
    p[25 + side]!.set(0, 2.18, .95)
    for (const j of [0, 1]) {
      const sign = j ? -1 : 1
      p[13 + j]!.set(.44 * sign, 2.64, .36)
      p[15 + j]!.set(.1 * sign, 2.37, .5)
      p[17 + j]!.set(.07 * sign, 2.17, .58)
    }
    const frame = p.slice(0, 33).map(({ x, y, z }) =>
      ({ x: .5 + .15 * x, y: .85 - .15 * y, z: -.15 * z / .36 }))
    frame[15]!.z = frame[16]!.z = .1
    if (!visible) frame[25 + side]!.y = frame[15]!.y - .03
    const out = p.map(v => v.clone())
    alignClasp({ width: 720, height: 720, fps: 30, frames: [frame] }, p, [out])
    for (const j of [0, 1]) {
      if (visible) assert.ok(out[17 + j]!.y > p[25 + side]!.y + .15)
      else assert.ok(out[17 + j]!.y < p[25 + side]!.y + .04)
      for (const k of [11, 13, 15])
        assert.ok(Math.abs(out[k + j]!.distanceTo(out[k + j + 2]!) - p[k + j]!.distanceTo(p[k + j + 2]!)) < 1e-8)
    }
  }
})
