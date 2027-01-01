import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { studioGeometry } from './transfer-figure'

const bytes = readFileSync(new URL('../../../public/assets/spatial-previs/studio-dancer-v1.bin',import.meta.url))
const originalCount = bytes.readUInt32LE(4)
const mesh = studioGeometry(Uint8Array.from(bytes).buffer)
const p = mesh.getAttribute('position')

test('refined facial surface shares every new edge and follows only the skull', () => {
  const joints = mesh.getAttribute('joints'), weights = mesh.getAttribute('weights')
  const skin = mesh.getAttribute('surface'), normal = mesh.getAttribute('normal')
  assert.ok(p.count>originalCount && p.count<originalCount*1.15)
  for (const attribute of Object.values(mesh.attributes)) assert.equal(attribute.count,p.count)
  for (let i=originalCount;i<p.count;i++) {
    assert.equal(skin.getX(i),0)
    assert.equal(joints.getX(i),3)
    assert.equal(weights.getX(i),1)
    assert.ok(normal.getZ(i)>0)
  }
  const edges = new Map<number,number>(), index = mesh.index!.array
  for (let i=0;i<index.length;i+=3) {
    for (let j=0;j<3;j++) {
      const a = index[i+j]!, b = index[i+(j+1)%3]!
      if (a<originalCount && b<originalCount) continue
      const key = Math.min(a,b)*p.count+Math.max(a,b)
      edges.set(key,(edges.get(key) ?? 0)+1)
    }
  }
  for (const count of edges.values()) assert.equal(count,2)
})

test('neutral dancer has symmetric closed lids, a projecting nose and separate lip contours', () => {
  // Sample the actual tailored surface, in rig units.
  const depth = (x: number,y: number) => {
    let nearest = Infinity, z = 0
    for (let i=originalCount;i<p.count;i++) {
      const d = (300*p.getX(i)-x)**2+(300*p.getY(i)-y)**2
      if (d<nearest) { nearest=d; z=300*p.getZ(i) }
    }
    assert.ok(nearest<2)
    return z
  }
  const lids = [-19,24].map(x => depth(x,532))
  assert.ok(Math.abs(lids[0]!-lids[1]!)<1)
  for (const x of [-19,24]) {
    assert.ok(depth(x,548)>depth(x,532)+2)
    assert.ok(Math.min(depth(x,535),depth(x,529))>depth(x,532)+1)
  }
  assert.ok(depth(2,507)>depth(14,506)+10)
  assert.ok(Math.min(depth(2,482),depth(2,488))>depth(2,485)+.5)
})
