import assert from 'node:assert/strict'
import test from 'node:test'
import { mapCanvasNode } from '../projects/canvas-mappers'
import { prepareCanvasNodeRows } from '../projects/canvas-bulk-persistence'
import { createDefaultSpatialPrevis } from './state'
import * as handoff from './shot-handoff'

const id = '994246ed-83be-49f0-8b2c-36051c849a44'
const file = new Blob(['encoded'], { type: 'video/mp4' })
const state = createDefaultSpatialPrevis('project')
const input = { state, startSec: 5, workflowId: 'workflow', note: '镜头推进', file }

test('the selected MP4 is saved as a video input, never a generated result or a signed URL', async () => {
  const shot = await handoff.saveShot(input, async form => {
    assert.equal(form.get('projectId'), state.projectId)
    assert.equal(form.get('workflowId'), input.workflowId)
    assert.equal(form.get('type'), 'video')
    assert.equal((form.get('file') as File).type, 'video/mp4')
    assert.equal(await (form.get('file') as File).text(), 'encoded')
    return { id, url: 'https://example.org/temporary', name: 'shot.mp4' }
  })
  assert.equal(shot.referenceVideoAssetId, id)
  assert.equal(shot.startSec, 5)
  const [row] = prepareCanvasNodeRows({
    projectId: 'project', workflowId: 'workflow', now: new Date(),
    nodes: [{ id: 'node', kind: 'video', metadataJson: { spatialHandoff: shot } }],
  })
  assert.doesNotMatch(row!.metadataJson, /https:|blob:|encoded/)
  const restored = mapCanvasNode({ ...row!, createdAt: new Date(), metadataJson: JSON.parse(row!.metadataJson) })
  assert.equal(restored.assetId, undefined)
  const copy = handoff.readShot(restored.metadataJson.spatialHandoff, 'project', 'workflow')!
  assert.equal(copy.note, input.note)
  copy.snapshot.camera.keyframes[0]!.position.x = 42
  assert.notEqual(shot.snapshot.camera.keyframes[0]!.position.x, 42)
  assert.notEqual(handoff.readShot(restored.metadataJson.spatialHandoff, 'project', 'workflow')!.snapshot.camera.keyframes[0]!.position.x, 42)
  assert.equal(handoff.readShot(shot, 'other', 'workflow'), null)
  assert.equal(handoff.readShot(shot, 'project', 'another'), null)
})

test('invalid clip, invalid time and cancelled or failed uploads never create a draft', async () => {
  let calls = 0
  const upload = async () => { calls++; return { id, name: 'shot', url: 'unused' } }
  for (const patch of [{ startSec: -1 }, { startSec: 12 }, { startSec: NaN }, { file: new Blob() }, { file: new Blob(['x'], {type: 'video/webm'}) }, { workflowId: '' }]) {
    await assert.rejects(handoff.saveShot({ ...input, ...patch }, upload))
  }
  assert.equal(calls, 0)
  await assert.rejects(handoff.saveShot(input, async () => ({ id: '', url: 'url', name: 'shot' })))
  await assert.rejects(handoff.saveShot(input, async () => { throw Error('timeout') }))
  const controller = new AbortController()
  await assert.rejects(handoff.saveShot({ ...input, signal: controller.signal }, async () => {
    controller.abort()
    return upload()
  }))
})

test('both submission paths can only use the saved reference ID and cannot accidentally become plain text', async () => {
  const shot = await handoff.saveShot(input, async () => ({ id, url: 'url', name: 'shot' }))
  const args = { projectId: 'project', workflowId: 'workflow', spatialHandoff: shot, current: state }
  assert.deepEqual(handoff.resolveVideoShot(args), { referenceVideoAssetId: id })
  for (const patch of [{ projectId: 'other' }, { workflowId: 'x' }, { spatialHandoff: { ...shot, referenceVideoAssetId: '' } }, { spatialHandoff: { ...shot, snapshot: null } }]) {
    assert.ok(handoff.resolveVideoShot({ ...args, ...patch }).error)
  }
  assert.deepEqual(handoff.resolveVideoShot({ ...args, spatialHandoff: { projectId: 'project', sourceAssetId: 'old' } }), {})
  assert.deepEqual(handoff.resolveVideoShot({ ...args, spatialHandoff: undefined }), { previs: state })
  assert.deepEqual(handoff.resolveVideoShot({ ...args, spatialHandoff: undefined, isRetry: true }), {})
  const pinned = createDefaultSpatialPrevis('project')
  pinned.camera.keyframes[0]!.position.x = 8
  assert.deepEqual(handoff.resolveVideoShot({ ...args, spatialHandoff: undefined, isRetry: true, pinned }), { previs: pinned })
})

test('a shot can start at the playhead between five-second presets, including a restored cut', () => {
  assert.deepEqual(handoff.shotStarts(12, 3.2, 7.1), [0, 3.2, 5, 7.1, 10])
  assert.deepEqual(handoff.shotStarts(12, 5, 5), [0, 5, 10])
  assert.deepEqual(handoff.shotStarts(12, 12, 32), [0, 5, 10])
})

test('compare only matching time ranges using the authenticated asset route', () => {
  const original = { startSec: 5, referenceVideoAssetId: id }
  assert.equal(handoff.comparisonUrl(original, 5), '/api/assets/' + id + '/file')
  assert.equal(handoff.comparisonUrl(original, 10), null)
  assert.equal(handoff.comparisonUrl(undefined, 5), null)
  assert.equal(handoff.comparisonUrl({ ...original, referenceVideoAssetId: 'blob:bad' }, 5), null)
})
