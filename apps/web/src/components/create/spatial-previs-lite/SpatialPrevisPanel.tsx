'use client'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei/core/RoundedBox'
import { Line } from '@react-three/drei/core/Line'
import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import { useGLTF } from '@react-three/drei/core/Gltf'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { Camera, Clapperboard, Crosshair, Pause, Play, Plus, Trash2, X } from 'lucide-react'
import { type ComponentProps, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Euler, MeshStandardMaterial, Plane, Quaternion, Vector2, Vector3, type Bone, type Mesh, type Group, type SkinnedMesh, type PerspectiveCamera, type WebGLRenderer } from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { cameraVerticalFovDegrees } from '@/lib/spatial-previs-lite/camera-framing'
import { applyCameraMove, CAMERA_MOVE_OPTIONS, cameraPathSegments, sampleFollowCameraFrame } from '@/lib/spatial-previs-lite/camera-moves'
import { ACTOR_ACTIONS, actorMotionJointNameForRigBone, isActorRenderableMesh } from '@/lib/spatial-previs-lite/actor-motion'
import { createGroundSampler } from '@/lib/spatial-previs-lite/actor-contact'
import { prepareEyes } from '@/lib/spatial-previs-lite/actor-gaze'
import { interactions, interactionIssue, interactionRehearsal } from '@/lib/spatial-previs-lite/interaction'
import { firstOverlap, firstCastConflict, sampleActorRoute } from '@/lib/spatial-previs-lite/actor-routing'
import { SOFA_SEATS } from '@/lib/spatial-previs-lite/room-layout'
import type { SpatialPrevisState, SpatialVec3 } from '@/lib/spatial-previs-lite/state'
import { actorLabel, actorTracks, castTracks, resizeSpatialPrevisDuration } from '@/lib/spatial-previs-lite/state'
import { createFrameWriter, getSpatialPreviewVideoFormat, previewFrameRange, SPATIAL_PREVIEW_VIDEO } from '@/lib/spatial-previs-lite/preview-video'
import { prepareCast, sampleCast, activeLine } from '@/lib/spatial-previs-lite/cast-performance'
import { ensembleRehearsal, suggestDialoguePush } from '@/lib/spatial-previs-lite/ensemble-scene'
import { SpatialDialogue } from './SpatialDialogue'
import { addPerformer, removePerformer } from '@/lib/spatial-previs-lite/supporting-actor'
import { dialogueAngle, dialogueRehearsal, facePartner, seatedRehearsal, setCameraCut } from '@/lib/spatial-previs-lite/dialogue'
import { type ActorTrack, insertActorKeyframe, insertCameraKeyframe, moveActorKeyframeOnFloor, moveCameraKeyframeOnFloor, patchActorKeyframe, patchCameraKeyframe, removeActorKeyframe, removeCameraKeyframe, suggestKeyframeTime, suggestSeatTiming } from '@/lib/spatial-previs-lite/editing'
import { CameraMarker } from './CameraMarker'
import { WhiteboxRoom, RoomDimensionsControl, CameraFrameGuides } from './WhiteboxRoom'
import SpatialReviewHandoff from './SpatialReviewHandoff'
import SpatialDirectorAgent from './SpatialDirectorAgent'

type Props = {
  state: SpatialPrevisState
  workflowId?: string
  sourceShot?: ComponentProps<typeof SpatialReviewHandoff>['sourceShot']
  onChange: (state: SpatialPrevisState) => void
  onCreateVideoDraft?: ComponentProps<typeof SpatialReviewHandoff>['onCreateVideoDraft']
  onSave: () => void
  onClose: () => void
}

type ShotExport = {
  startSec: number
  previousTime: number
  wasPlaying: boolean
  resolve: (blob: Blob) => void
  reject: (error: Error) => void
}

type DragKind = ActorTrack | 'camera'
const colors = { actor: '#22c7c7', partner: '#fa927d', third: '#8ebdff', fourth: '#c6a2ff', camera: '#e7b94e' }
const bodyColors = { actor: '#38787a', partner: '#b46658', third: '#4168a1', fourth: '#8359a5' }
const supporting = ['partner', 'third', 'fourth'] as const
type Supporting = typeof supporting[number]
type SpatialSelection = { track: DragKind; keyframeId: string } | null
type DragEvent = ThreeEvent<PointerEvent>

function vec(value: SpatialVec3): [number, number, number] {
  return [value.x, value.y, value.z]
}

type Performance = ReturnType<typeof sampleCast>['players'][number]['performance']
const pairModes = ['talk', 'seats', 'shake', 'carry', 'embrace'] as const
type PairMode = typeof pairModes[number]

function Parcel({ position, yaw }: NonNullable<ReturnType<typeof sampleCast>['prop']>) {
  return <group position={position} rotation={[0, yaw, 0]}>
    <RoundedBox args={[0.16, 0.12, 0.22]} radius={0.007} smoothness={2} castShadow receiveShadow>
      <meshStandardMaterial color="#d59235" roughness={0.62} />
    </RoundedBox>
    <RoundedBox args={[0.162, 0.122, 0.032]} radius={0.006} smoothness={2}>
      <meshStandardMaterial color="#ffdf94" roughness={0.45} />
    </RoundedBox>
  </group>
}

function Character({ frame, pose, action, color = '#38787a', parcel }: Performance & {
  color?: string; parcel?: ReturnType<typeof sampleCast>['prop']
}) {
  const parcelRoot = useRef<Group>(null)
  const invalidate = useThree(root => root.invalidate)
  const source = useGLTF('/assets/spatial-previs/adult-male-rigged.glb')
  const rig = useMemo(() => {
    const model = cloneSkeleton(source.scene)
    const material = new MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.04 })
    const eyeMaterial = new MeshStandardMaterial({ color, vertexColors: true, roughness: 0.6, metalness: 0.02 })
    let eyeGeometry: SkinnedMesh['geometry'] | undefined
    const bones: Array<{ bone: Bone; name: string; rotation: Quaternion; position: Vector3 }> = []
    let ground: (() => number) | undefined
    model.traverse((object) => {
      if ((object as Bone).isBone) {
        bones.push({ bone: object as Bone, name: actorMotionJointNameForRigBone(object.name), rotation: object.quaternion.clone(), position: object.position.clone() })
      }
      if (!(object as Mesh).isMesh) return
      const mesh = object as SkinnedMesh
      // Ears, lips and nails have tiny bind-pose bounds that do not follow a seated head or moving hands.
      if (mesh.isSkinnedMesh) mesh.frustumCulled = false
      const eyes = mesh.isSkinnedMesh && prepareEyes(mesh)
      if (eyes) eyeGeometry = mesh.geometry
      mesh.visible = eyes || isActorRenderableMesh(mesh.name)
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.material = eyes ? eyeMaterial : material
      if (mesh.isSkinnedMesh && mesh.geometry.getAttribute('position').count > 10000) ground = createGroundSampler(mesh)
    })
    return { model, material, eyeMaterial, eyeGeometry, bones, ground }
  }, [source.scene, color])
  useEffect(() => () => {
    rig.material.dispose()
    rig.eyeMaterial.dispose()
    rig.eyeGeometry?.dispose()
  }, [rig])
  useLayoutEffect(() => {
    const rotation = new Quaternion()
    const angles = new Euler()
    for (const { bone, name, position, rotation: bindRotation } of rig.bones) {
      bone.quaternion.copy(bindRotation)
      if (name === 'root') bone.position.copy(position).add(new Vector3(...pose.rootOffset))
      const delta = pose.joints[name]
      if (delta) bone.quaternion.multiply(rotation.setFromEuler(angles.set(...delta)))
    }
    rig.model.position.y = 0
    rig.model.parent?.updateMatrixWorld(true)
    const contact = rig.ground?.() ?? 0
    rig.model.position.y = (action === 'takeoff' ? pose.rootLift : 0) + 0.001 - contact
    if (parcelRoot.current) parcelRoot.current.position.y = rig.model.position.y
    // Imperative skeleton changes do not schedule a frame on a demand canvas.
    invalidate()
  }, [rig, pose, action, invalidate])
  return <>
    <group position={vec(frame.position)} rotation={[0, frame.headingDeg * (Math.PI / 180), 0]}><primitive object={rig.model} /></group>
    {parcel && <group ref={parcelRoot}><Parcel {...parcel} /></group>}
  </>
}

function CameraPreviewRig({ position, target, focalLengthMm, onRendered }: { onRendered: (canvas: HTMLCanvasElement) => void; position: SpatialVec3; target: SpatialVec3; focalLengthMm: number }) {
  const { camera, size, invalidate } = useThree()
  useLayoutEffect(() => { invalidate() }, [invalidate, position, target, focalLengthMm])
  useFrame(({ gl, scene }) => {
    camera.position.set(position.x, position.y, position.z)
    camera.lookAt(target.x, target.y, target.z)
    const perspectiveCamera = camera as PerspectiveCamera
    perspectiveCamera.fov = cameraVerticalFovDegrees(focalLengthMm, size.width / size.height)
    perspectiveCamera.updateProjectionMatrix()
    gl.render(scene, camera)
    onRendered(gl.domElement)
  }, 1)
  return null
}

function KeyframeTrack({ track, label, color, keyframes, duration, selection, onSelect, onAdd, onRemove, time }: {
  track: DragKind
  label: string
  color: string
  keyframes: Array<{ id: string; timeSec: number }>
  duration: number
  selection: SpatialSelection
  onSelect: (id: string, time: number) => void
  onAdd: () => void
  onRemove: () => void
  time: number
}) {
  const nextTime = suggestKeyframeTime(keyframes, duration, time)
  return (
    <div className="grid grid-cols-[110px_1fr] items-center gap-2" data-spatial-track={label}>
      <div className="flex items-center justify-between gap-1"><span className="text-[11px] text-white/65">{label}</span><div className="flex items-center gap-1"><button type="button" aria-label={`添加${label}关键点`} title="在当前时间或最近空档添加点位" disabled={keyframes.some(frame => Math.abs(frame.timeSec - nextTime) < 0.05)} onClick={onAdd} className="grid h-6 w-6 place-items-center rounded border border-white/15 text-white/75 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-50"><Plus size={12} strokeWidth={2.5} /></button><button type="button" aria-label={`删除选中的${label}点`} title={selection?.track === track ? '删除当前轨道选中的点' : '先选择该轨道上的点，再删除'} disabled={keyframes.length <= 1 || selection?.track !== track || !keyframes.some((frame) => frame.id === selection.keyframeId)} onClick={onRemove} className="grid h-6 w-6 place-items-center rounded border border-white/15 text-white/75 transition hover:border-rose-200/30 hover:bg-rose-400/10 hover:text-rose-200 disabled:text-white/35"><span aria-hidden="true" className="text-[15px] font-medium leading-none">−</span></button></div></div>
      <div className="spatialPrevisTrackRail relative h-8 rounded-md border border-white/[0.08] bg-white/[0.025]" style={{ backgroundColor: 'rgba(255,255,255,.025)', borderColor: 'rgba(255,255,255,.08)' }}>
        <div className="spatialPrevisTrackLine absolute left-2 right-2 top-1/2 h-px -translate-y-1/2 bg-white/10" />
        {keyframes.map((frame, index) => (
          <button
            key={frame.id}
            type="button"
            data-track-keyframe={track}
            data-keyframe-id={frame.id}
            aria-pressed={selection?.track === track && selection.keyframeId === frame.id}
            aria-label={`${label}关键帧 ${index + 1}，${frame.timeSec.toFixed(1)} 秒`}
            title={`${frame.timeSec.toFixed(1)} 秒`}
            onClick={() => onSelect(frame.id, frame.timeSec)}
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-[#10151b] transition hover:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            style={{ left: `${(frame.timeSec / duration) * 100}%`, border: `1.5px solid ${color}`, backgroundColor: selection?.track === track && selection.keyframeId === frame.id ? color : '#10151b', boxShadow: selection?.track === track && selection.keyframeId === frame.id ? `0 0 0 3px ${color}66` : undefined }}
          />
        ))}
      </div>
    </div>
  )
}

function TrackPointMarker({ track, id, position, selected, onSelect, onDragStart, onDragMove, onDragEnd }: {
  track: DragKind
  id: string
  position: SpatialVec3
  selected: boolean
  onSelect: (track: DragKind, id: string) => void
  onDragStart: (track: DragKind, id: string, event: DragEvent) => void
  onDragMove: (event: DragEvent) => void
  onDragEnd: (event: DragEvent) => void
}) {
  const color = colors[track]
  return (
    <mesh
      position={vec(position)}
      onPointerDown={(event) => onDragStart(track, id, event)}
      onPointerMove={onDragMove}
      onPointerUp={onDragEnd}
      onPointerCancel={onDragEnd}
      onClick={(event) => { event.stopPropagation(); onSelect(track, id) }}
    >
      {track !== 'camera' ? <sphereGeometry args={[selected ? 0.14 : 0.1, 20, 16]} /> : <octahedronGeometry args={[selected ? 0.16 : 0.12, 0]} />}
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={selected ? 0.65 : 0.2} metalness={0.2} roughness={0.35} />
    </mesh>
  )
}

function SpatialPointInspector({ selection, state, onChange, onDelete }: {
  selection: SpatialSelection
  state: SpatialPrevisState
  onChange: (state: SpatialPrevisState, seatTrack?: ActorTrack) => boolean
  onDelete: () => void
}) {
  if (!selection) return <div className="rounded-lg border border-white/[0.07] px-3 py-2 text-[11px] text-white/38">点击人物或摄影机的轨迹点，在此独立编辑该点。</div>

  const numberInput = (label: string, value: number, update: (value: number) => void) => (
    <label key={label} className="grid gap-1 text-[11px] text-white/45">{label}
      <input key={selection.keyframeId + value} aria-label={label} type="number" step="0.1" defaultValue={value}
        onKeyDown={event => {
          if (event.key === 'Escape') { event.stopPropagation(); event.currentTarget.value = String(value) }
          if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
        }}
        onBlur={event => {
          const next = event.currentTarget.valueAsNumber
          event.currentTarget.value = String(value)
          if (Number.isFinite(next) && next !== value) update(next)
        }} className="h-7 min-w-0 rounded-md border border-white/10 bg-black/20 px-2 text-[11px] text-white/80 outline-none focus:border-cyan-100/35" />
    </label>
  )
  const retime = (time: number) => {
    const other = state[selection.track]!.keyframes.filter(point => point.id !== selection.keyframeId)
    const timeSec = suggestKeyframeTime(other, state.durationSec, time)
    if (other.some(frame => Math.abs(frame.timeSec - timeSec) < 0.05)) return
    onChange(selection.track !== 'camera'
      ? patchActorKeyframe(state, selection.keyframeId, { timeSec }, selection.track)
      : patchCameraKeyframe(state, selection.keyframeId, { timeSec }))
  }
  const vectorInputs = (label: string, value: SpatialVec3, update: (value: SpatialVec3) => void) => (
    <div className="grid grid-cols-3 gap-1.5">{(['x', 'y', 'z'] as const).map((axis) => numberInput(`${label} ${axis.toUpperCase()}`, value[axis], (next) => update({ ...value, [axis]: next })))}</div>
  )

  if (selection.track !== 'camera') {
    const track = selection.track
    const performer = state[track]
    const others = castTracks(state).filter(t => t !== track)
    const frame = performer?.keyframes.find((point) => point.id === selection.keyframeId)
    if (!frame) return null
    const setActorAction = (actionClipId: string) => {
      const headingDeg = actionClipId === 'sit-down' ? 0 : frame.headingDeg
      onChange(patchActorKeyframe(state, frame.id, { actionClipId: actionClipId || null, headingDeg }, track), actionClipId === 'sit-down' ? track : undefined)
    }
    return <section className="space-y-2 rounded-lg border border-cyan-100/15 bg-cyan-100/[0.035] p-2.5" aria-label="人物点位检查器">
      <h4 className="text-[11px] font-semibold text-cyan-50/80">{others.length ? actorLabel(track) : '人物点'} · {frame.timeSec.toFixed(1)}s</h4>
      <label className="grid gap-1 text-[11px] text-white/45">人物动作<select aria-label="人物动作" value={frame.actionClipId ?? ''} onChange={(event) => setActorAction(event.target.value)} className="h-7 rounded-md border border-white/10 bg-[#22272d] px-2 text-[11px] text-white/80 outline-none"><option value="">自动走位</option>{ACTOR_ACTIONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      {frame.actionClipId === 'sit-down' && <div role="group" aria-label="沙发落座位置" className="grid grid-cols-3 gap-1.5">
        {SOFA_SEATS.map((position, index) => <button type="button" key={position.x}
          aria-pressed={Math.abs(frame.position.x - position.x) < 0.01}
          style={Math.abs(frame.position.x - position.x) < 0.01 ? { backgroundColor: colors[track], color: '#101518' } : undefined}
          className="rounded-md border border-white/10 py-1.5 text-[11px] text-white/75 hover:bg-white/10"
          onClick={() => onChange(patchActorKeyframe(state, frame.id, { position }, track))}>
          {['左座', '中座', '右座'][index]}
        </button>)}
      </div>}
      {numberInput('人物点时间', frame.timeSec, retime)}
      {vectorInputs('人物点位置', frame.position, (position) => onChange(patchActorKeyframe(state, frame.id, { position }, track)))}
      {state.third || state.fourth || frame.lookAt ? <label className="flex items-center gap-2 text-[11px] text-white/70">视线目标
        <select className="h-7 rounded-md bg-[#22272d] px-2" aria-label="视线目标"
          value={frame.lookAt ?? (frame.lookAtPartner ? track === 'actor' ? 'partner' : 'actor' : '')}
          onChange={e => onChange(patchActorKeyframe(state, frame.id, { lookAt: e.target.value as ActorTrack || undefined, lookAtPartner: undefined }, track))}>
          <option value="">自动 · 跟随发言人</option>
          {others.map(t => <option key={t} value={t}>{actorLabel(t)}</option>)}
        </select>
      </label> : state.partner && <label className="flex items-center gap-2 text-[11px] text-white/70">
        <input type="checkbox" checked={!!frame.lookAtPartner} onChange={e => onChange(patchActorKeyframe(state, frame.id, { lookAtPartner: e.target.checked || undefined }, track))} />
        视线跟随演员 {track === 'actor' ? 'B' : 'A'}
      </label>}
      {frame.actionClipId !== 'sit-down' && <>
        <label className="flex items-center gap-2 text-[11px] text-white/70"><input type="checkbox" checked={!!frame.manualHeading} onChange={e => onChange(patchActorKeyframe(state, frame.id, { manualHeading: e.target.checked }, track))} />手动朝向</label>
        {others.length > 0 && <button type="button" title="仅调整此点的身体朝向" onClick={() => onChange(facePartner(state, track, frame.id))}
          className="rounded-md border border-white/15 px-2 py-1 text-[11px] text-white/85 hover:bg-white/10">面向{actorLabel(frame.lookAt ?? others[0]!)}</button>}
        {frame.manualHeading && numberInput('人物点朝向', frame.headingDeg, (headingDeg) => onChange(patchActorKeyframe(state, frame.id, { headingDeg }, track)))}
      </>}
      <button type="button" onClick={onDelete} disabled={performer!.keyframes.length <= 1} className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-1 text-[11px] text-white/55 disabled:opacity-25"><Trash2 size={10} />删除此人物点</button>
    </section>
  }

  const frame = state.camera.keyframes.find((point) => point.id === selection.keyframeId)
  if (!frame) return null
  const cameraIndex = state.camera.keyframes.findIndex((point) => point.id === frame.id)
  const hasNextCameraPoint = cameraIndex >= 0 && cameraIndex < state.camera.keyframes.length - 1
  const moveStartFrame = hasNextCameraPoint ? frame : state.camera.keyframes[cameraIndex - 1]
  const moveLabel = hasNextCameraPoint ? '当前机位至下一机位' : cameraIndex > 0 ? '上一机位至当前机位' : '添加第二个机位后可用'
  return <section className="space-y-2 rounded-lg border border-amber-100/15 bg-amber-100/[0.035] p-2.5" aria-label="摄影机点位检查器">
    <h4 className="text-[11px] font-semibold text-amber-50/80">摄影机点 · {frame.timeSec.toFixed(1)}s</h4>
    {castTracks(state).length > 1 && <label className="flex items-center gap-2 text-[11px] text-white/70">审片主体
      <select aria-label="审片主体" className="h-7 rounded-md bg-[#22272d] px-2" value={frame.focus ?? 'all'}
        onChange={e => onChange(patchCameraKeyframe(state, frame.id, { focus: e.target.value as ActorTrack | 'all' }))}>
        <option value="all">全员</option>
        {castTracks(state).map(t => <option key={t} value={t}>{actorLabel(t)}</option>)}
      </select>
    </label>}
    {state.partner && <div className="grid grid-cols-3 gap-1.5" aria-label="对话构图">
      {([['wide', '双人全景'], ['overA', '过 A 拍 B'], ['overB', '过 B 拍 A']] as const).map(([view, label]) => (
        <button key={view} type="button" className="rounded-md border border-amber-200/20 bg-amber-200/5 py-1.5 text-[11px] text-amber-100 hover:bg-amber-100/15"
          title="根据两人当前位置构图，固定至下一机位" onClick={() => onChange(dialogueAngle(state, frame.id, view))}>{label}</button>
      ))}
    </div>}
    {hasNextCameraPoint && <label className="flex items-center gap-2 text-[11px] text-white/75">
      <input type="checkbox" aria-label="定机至下一点" checked={!!frame.cutToNext} onChange={e => onChange(setCameraCut(state, frame.id, e.target.checked))} />
      定机至下一点 · 到点切镜
    </label>}
    <div className="space-y-1.5" aria-label="镜头运动">
      <span className="text-[11px] text-white/60">镜头运动 · {moveLabel} · 再点还原</span>
      <div className="grid grid-cols-4 gap-1.5">
        {CAMERA_MOVE_OPTIONS.map((move) => <button key={move.id} type="button" aria-pressed={moveStartFrame?.moveId === move.id} disabled={!moveStartFrame} onClick={() => { if (moveStartFrame) onChange(applyCameraMove(state, moveStartFrame.id, move.id)) }} className={`h-8 rounded-md border px-1.5 text-[11px] font-medium transition disabled:border-white/10 disabled:text-white/40 ${moveStartFrame?.moveId === move.id ? 'border-amber-200/45 bg-amber-100/10 text-amber-50' : 'border-white/15 text-white/70 hover:border-amber-100/30 hover:bg-white/[0.06]'}`}>{move.label}</button>)}
      </div>
      {!moveStartFrame ? <p className="text-[11px] text-white/45">在摄影机轨道添加第二个点，即可在两点间使用镜头运动。</p> : null}
      {frame.moveId === 'follow' ? <p className="text-[11px] leading-4 text-white/38">跟随{castTracks(state).length > 1 ? '演员 A' : '人物'}移动机位，点位偏移保持可编辑。</p> : null}
    </div>
    {numberInput('摄影机点时间', frame.timeSec, retime)}
    <div className="space-y-1"><span className="text-[11px] text-white/35">机位 XYZ</span>{vectorInputs('摄影机机位', frame.position, (position) => onChange(patchCameraKeyframe(state, frame.id, { position })))}</div>
    <div className="space-y-1"><span className="text-[11px] text-white/35">目标 XYZ</span>{vectorInputs('摄影机目标', frame.target, (target) => onChange(patchCameraKeyframe(state, frame.id, { target })))}</div>
    {numberInput('摄影机焦段 mm', frame.focalLengthMm, (focalLengthMm) => onChange(patchCameraKeyframe(state, frame.id, { focalLengthMm })))}
    <button type="button" onClick={onDelete} disabled={state.camera.keyframes.length <= 1} className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-1 text-[11px] text-white/55 disabled:opacity-25"><Trash2 size={10} />删除此摄影机点</button>
  </section>
}

export default function SpatialPrevisPanel({ state: saved, onChange: commit, onSave, onClose, onCreateVideoDraft, workflowId, sourceShot }: Props) {
  const shotStart = sourceShot?.startSec
  const [directorDraft, setDirectorDraft] = useState<SpatialPrevisState | null>(null)
  const [rehearsal, setRehearsal] = useState<{ scene: SpatialPrevisState; previousTime: number; mode: PairMode | 'ensemble' | 'coverage' } | null>(null)
  const dialogueTrial = rehearsal?.mode === 'ensemble' || rehearsal?.mode === 'coverage'
  const [pushIn, setPushIn] = useState(false)
  const push = useMemo(() => dialogueTrial ? suggestDialoguePush(rehearsal.scene) : undefined, [rehearsal, dialogueTrial])
  const state = pushIn && push ? push.scene : rehearsal?.scene ?? directorDraft ?? saved
  const [timeSec, setTimeSec] = useState(shotStart ?? 0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [recordingMode, setRecordingMode] = useState<'full' | 'shot' | null>(null)
  const isRecording = recordingMode !== null
  const [recordingError, setRecordingError] = useState<string | null>(null)
  const [previewVideoUrl, setPreviewVideoUrl] = useState<string | null>(null)
  const [previewVideoExtension, setPreviewVideoExtension] = useState<string>('webm')
  const [isDragging, setIsDragging] = useState(false)
  const [selection, setSelection] = useState<SpatialSelection>(null)
  const [placementMode, setPlacementMode] = useState<DragKind | null>(null)
  const [directorEventSource, setDirectorEventSource] = useState<HTMLElement | null>(null)
  const [previewEventSource, setPreviewEventSource] = useState<HTMLElement | null>(null)
  const previewRendererRef = useRef<WebGLRenderer | null>(null)
  const originalPreviewSizeRef = useRef<{ width: number; height: number; pixelRatio: number } | null>(null)
  const writerRef = useRef<Awaited<ReturnType<typeof createFrameWriter>>>(null)
  const frameIndex = useRef(0)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recordingStreamRef = useRef<MediaStream | null>(null)
  const recordingChunksRef = useRef<Blob[]>([])
  const recordingRef = useRef<{ range: ReturnType<typeof previewFrameRange>; shot?: ShotExport } | null>(null)
  const timeRef = useRef(shotStart ?? 0)
  const stopRecordingRef = useRef<() => void>(() => {})
  const dragSelection = useRef<SpatialSelection>(null)
  const dragPlane = useMemo(() => new Plane(new Vector3(0, 1, 0), 0), [])
  const [blockingNotice, setBlockingNotice] = useState<string | { message: string; track: ActorTrack; id: string; timeSec: number; position: SpatialVec3 }>('')
  const [removing, setRemoving] = useState<Supporting | null>(null)
  const nextActor = supporting.find(t => !state[t])
  const canPair = !saved.third && !saved.fourth
  const editingLocked = !!directorDraft || !!rehearsal || isRecording
  const onChange = (update: SpatialPrevisState, seatTrack?: ActorTrack) => {
    if (editingLocked) return false
    if (actorTracks.some(t => state[t] !== update[t])) {
      const conflict = firstCastConflict(update)
      if (conflict !== undefined && firstOverlap(state) === undefined) {
        const message = `第 ${conflict.time.toFixed(2)} 秒${conflict.tracks.map(actorLabel).join('、')}两人间距不足 0.5 米。已保留原走位。`
        const alternative = seatTrack && selection ? suggestSeatTiming(state, seatTrack, selection.keyframeId) : undefined
        setBlockingNotice(alternative && seatTrack && selection
          ? { message, track: seatTrack, id: selection.keyframeId, ...alternative }
          : message + '请调整落点或时间。')
        return false
      }
    }
    setBlockingNotice('')
    setPreviewVideoUrl(null)
    commit(update)
    return true
  }
  const routes = useMemo(() => prepareCast(state).map(({ track, route }) => ({
    track, route, points: route.segments.flatMap((segment, index) => (index ? segment.points.slice(1) : segment.points).map(vec)),
  })), [state])
  const actorRoute = routes[0]!.route
  const pairWarning = useMemo(() => interactionIssue(state), [state])
  const cue = pairWarning ? undefined : state.interaction
  const { players, prop } = useMemo(() => sampleCast(routes, timeSec, cue, state.lines), [routes, timeSec, cue, state.lines])
  const performanceFrame = players[0]!.performance
  const line = activeLine(state.lines, timeSec)
  const cast = players.map(({ track, performance }) => (
    <Character key={track} {...performance} color={bodyColors[track]} parcel={prop?.owner === track ? prop : undefined} />
  ))
  const cameraFrame = sampleFollowCameraFrame(state, timeSec, performanceFrame.frame.position, actorRoute)
  const cameras = state.camera.keyframes
  const activeCamera = Math.max(0, cameras.findLastIndex(frame => frame.timeSec <= timeSec))
  const nextCamera = cameras[activeCamera + 1]
  const cameraPaths = useMemo(() => cameraPathSegments(state, actorRoute).map(path => path.map(vec)), [state, actorRoute])
  const cameraPoints = useMemo(() => cameraPaths.flat(), [cameraPaths])
  const restorePreviewRenderer = () => {
    const renderer = previewRendererRef.current
    const original = originalPreviewSizeRef.current
    if (!renderer || !original) return
    renderer.setPixelRatio(original.pixelRatio)
    renderer.setSize(original.width, original.height, false)
    originalPreviewSizeRef.current = null
  }
  const stopRecording = (result?: Blob | Error) => {
    if (!recordingRef.current) return
    const { shot } = recordingRef.current
    recordingRef.current = null
    writerRef.current?.close()
    writerRef.current = null
    if (!recorderRef.current || recorderRef.current.state !== 'recording') restorePreviewRenderer()
    setRecordingMode(null)
    setIsPlaying(shot?.wasPlaying ?? false)
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
    if (shot) {
      setTimeSec(shot.previousTime)
      if (result instanceof Blob) shot.resolve(result)
      else shot.reject(result ?? new DOMException('已取消片段导出。', 'AbortError'))
    } else if (result instanceof Error) setRecordingError(result.message)
  }
  stopRecordingRef.current = stopRecording
  const handleFrame = (canvas: HTMLCanvasElement) => {
    const writer = writerRef.current
    const recording = recordingRef.current
    const index = frameIndex.current
    if (!writer || !recording || index >= recording.range.frameCount || timeSec !== recording.range.timeAt(index)) return
    const fail = () => {
      if (writerRef.current !== writer) return
      stopRecording(new Error('逐帧导出中断。请保持窗口大小不变，重新导出。'))
    }
    try {
      if (!writer.write(canvas, index)) return
      frameIndex.current += 1
      if (frameIndex.current < recording.range.frameCount) {
        setTimeSec(recording.range.timeAt(frameIndex.current))
        return
      }
      void writer.finish().then(blob => {
        if (writerRef.current !== writer) return
        stopRecording(blob)
        if (recording.shot) return
        setTimeSec(state.durationSec)
        setPreviewVideoExtension('mp4')
        setPreviewVideoUrl(URL.createObjectURL(blob))
      }).catch(fail)
    } catch { fail() }
  }
  const startRecording = async (shot?: ShotExport) => {
    const renderer = previewRendererRef.current
    if (!renderer || recordingRef.current) {
      shot?.reject(new Error('摄影机还未就绪或正在导出，请稍后重试。'))
      return
    }
    const recording = { range: previewFrameRange(state.durationSec, shot?.startSec), shot }
    recordingRef.current = recording
    setIsPlaying(false)
    setRecordingMode(shot ? 'shot' : 'full')
    const writer = await createFrameWriter().catch(() => null)
    if (recordingRef.current !== recording) { writer?.close(); return }
    if (shot && !writer) {
      stopRecording(new Error('当前浏览器不支持逐帧 MP4 导出，请使用最新版 Chrome 或 Edge。'))
      return
    }
    if (!shot) {
      setRecordingError(null)
      setPreviewVideoUrl(null)
    }
    const canvas = renderer.domElement
    try {
      const currentSize = renderer.getSize(new Vector2())
      originalPreviewSizeRef.current = { width: currentSize.x, height: currentSize.y, pixelRatio: renderer.getPixelRatio() }
      renderer.setPixelRatio(1)
      renderer.setSize(SPATIAL_PREVIEW_VIDEO.width, SPATIAL_PREVIEW_VIDEO.height, false)
      if (writer) {
        frameIndex.current = 0
        writerRef.current = writer
        setTimeSec(recording.range.timeAt(0))
        return
      }
      const format = typeof MediaRecorder === 'undefined' ? null : getSpatialPreviewVideoFormat((mimeType) => MediaRecorder.isTypeSupported(mimeType))
      if (!format || !canvas.captureStream) {
        stopRecording()
        setRecordingError('浏览器不支持视频编码，请使用最新版 Chrome 或 Edge。')
        return
      }
      setRecordingError('设备仅支持实时录制，导出帧率会随渲染速度变化。')
      const stream = canvas.captureStream(SPATIAL_PREVIEW_VIDEO.framesPerSecond)
      recordingStreamRef.current = stream
      recordingChunksRef.current = []
      const recorder = new MediaRecorder(stream, { mimeType: format.mimeType, videoBitsPerSecond: 5_000_000 })
      recorderRef.current = recorder
      recorder.ondataavailable = (event) => { if (event.data.size > 0) recordingChunksRef.current.push(event.data) }
      recorder.onerror = () => {
        recordingRef.current = null
        setRecordingMode(null)
        setIsPlaying(false)
        setRecordingError('视频导出中断。请缩短预演时长后重试。')
        restorePreviewRenderer()
        stream.getTracks().forEach((track) => track.stop())
      }
      recorder.onstop = () => {
        restorePreviewRenderer()
        stream.getTracks().forEach((track) => track.stop())
        recordingStreamRef.current = null
        if (recordingChunksRef.current.length === 0) {
          setRecordingError('未录到画面，请重试。')
          return
        }
        const url = URL.createObjectURL(new Blob(recordingChunksRef.current, { type: format.mimeType }))
        setPreviewVideoExtension(format.extension)
        setPreviewVideoUrl(url)
      }
      recorder.start(1000)
      timeRef.current = 0
      setTimeSec(0)
      setIsPlaying(true)
    } catch {
      writer?.close()
      stopRecording(new Error('无法启动视频导出。请关闭其他高负载页面后重试。'))
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop())
      recordingStreamRef.current = null
    }
  }
  const renderShot = async (startSec: number, signal?: AbortSignal) => {
    signal?.throwIfAborted()
    const cancel = () => stopRecording()
    signal?.addEventListener('abort', cancel)
    try {
      return await new Promise<Blob>((resolve, reject) => {
        void startRecording({ startSec, previousTime: timeSec, wasPlaying: isPlaying, resolve, reject }).catch(reject)
      })
    } finally {
      signal?.removeEventListener('abort', cancel)
    }
  }
  const selectPoint = (track: DragKind, keyframeId: string, selectedTime?: number) => {
    const frame = state[track]?.keyframes.find(point => point.id === keyframeId)
    if (!frame) return
    setIsPlaying(false)
    setSelection({ track, keyframeId })
    setPlacementMode(null)
    setBlockingNotice('')
    setTimeSec(selectedTime ?? frame.timeSec)
  }
  const seek = (time: number) => {
    setIsPlaying(false)
    setTimeSec(time)
  }
  const previewScene = (mode: PairMode | 'ensemble' | 'coverage', scene: SpatialPrevisState) => {
    setRemoving(null)
    setPushIn(false)
    setRehearsal({ scene, previousTime: rehearsal?.previousTime ?? timeSec, mode })
    setSelection(null)
    setPlacementMode(null)
    setBlockingNotice('')
    timeRef.current = 0
    setTimeSec(0)
    setIsPlaying(true)
  }
  const startRehearsal = (mode: PairMode) => {
    const scene = mode === 'seats' ? seatedRehearsal(saved) : mode === 'talk' ? dialogueRehearsal(saved) : interactionRehearsal(saved, mode)
    previewScene(mode, { ...scene, lines: undefined })
  }
  const finishRehearsal = (apply: boolean) => {
    if (!rehearsal) return
    setIsPlaying(false)
    setRehearsal(null)
    if (apply) {
      if (firstOverlap(state) !== undefined) {
        setTimeSec(rehearsal.previousTime)
        setBlockingNotice('试排中演员走位重叠，已保留原走位。')
        return
      }
      setPreviewVideoUrl(null)
      commit(state)
    } else setTimeSec(rehearsal.previousTime)
  }
  const togglePerformer = (track: Supporting) => {
    if (state[track] && removing !== track) { setRemoving(track); return }
    setRemoving(null)
    const next = state[track] ? removePerformer(state, track) : addPerformer(state, track)
    if (next === state) { setBlockingNotice('未找到安全站位，请先调整路线或机位。'); return }
    if (!onChange(next)) return
    setPlacementMode(null)
    setSelection(null)
    setIsPlaying(false)
  }
  const addPoint = (track: DragKind) => {
    const time = suggestKeyframeTime(state[track]!.keyframes, state.durationSec, timeSec)
    const id = crypto.randomUUID()
    setIsPlaying(false)
    if (!onChange(track === 'camera'
      ? insertCameraKeyframe(state, id, time)
      : insertActorKeyframe(state, id, time, track))) return
    setPlacementMode(null)
    setTimeSec(time)
    setSelection({ track, keyframeId: id })
  }
  const removePoint = (track: DragKind) => {
    if (selection?.track !== track) return
    const frames = state[track]!.keyframes
    if (frames.length <= 1) return
    const selected = frames.find((frame) => frame.id === selection.keyframeId)
    if (!selected) return
    const remaining = frames.filter((frame) => frame.id !== selected.id)
    const next = remaining.reduce((closest, frame) => Math.abs(frame.timeSec - selected.timeSec) < Math.abs(closest.timeSec - selected.timeSec) ? frame : closest)
    if (!onChange(track === 'camera'
      ? removeCameraKeyframe(state, selected.id)
      : removeActorKeyframe(state, selected.id, track))) return
    setSelection({ track, keyframeId: next.id })
    setTimeSec(next.timeSec)
  }
  const clampFloor = (position: SpatialVec3, track: DragKind) => {
    const halfWidth = (state.room?.width ?? 10) / 2
    const halfDepth = (state.room?.depth ?? 7) / 2
    return track !== 'camera' ? position : {
      x: Math.max(-halfWidth + 0.35, Math.min(halfWidth - 0.35, position.x)),
      z: Math.max(-halfDepth + 0.35, Math.min(halfDepth + 1.35, position.z)),
    }
  }
  const placePoint = (position: SpatialVec3) => {
    if (editingLocked || !placementMode) return
    const frames = state[placementMode]!.keyframes
    const time = suggestKeyframeTime(frames, state.durationSec, timeSec)
    const id = crypto.randomUUID()
    if (frames.some(frame => Math.abs(frame.timeSec - time) < 0.05)) return
    const { x, z } = clampFloor(position, placementMode)
    if (placementMode !== 'camera') {
      const inserted = insertActorKeyframe(state, id, time, placementMode)
      if (!onChange(patchActorKeyframe(inserted, id, { actionClipId: null, manualHeading: false, position: { x, y: 0, z } }, placementMode))) return
    } else {
      const inserted = insertCameraKeyframe(state, id, time)
      onChange(moveCameraKeyframeOnFloor(inserted, id, x, z))
    }
    setSelection({ track: placementMode, keyframeId: id })
    setTimeSec(time)
  }
  const placeRef = useRef(placePoint)
  useLayoutEffect(() => { placeRef.current = placePoint })
  const clickFloor = useCallback((point: SpatialVec3) => placeRef.current(point), [])
  const handleDragStart = (track: DragKind, keyframeId: string, event: DragEvent) => {
    event.stopPropagation()
    selectPoint(track, keyframeId)
    const marker = state[track]?.keyframes.find(point => point.id === keyframeId)
    dragPlane.constant = -(marker?.position.y ?? 0)
    dragSelection.current = { track, keyframeId }
    setIsDragging(true)
    const target = event.target as EventTarget & { setPointerCapture?: (pointerId: number) => void }
    target.setPointerCapture?.(event.pointerId)
  }
  const handleDragMove = (event: DragEvent) => {
    const point = event.ray.intersectPlane(dragPlane, new Vector3())
    const selected = dragSelection.current
    if (!point || !selected) return
    const { x, z } = clampFloor(point, selected.track)
    onChange(selected.track === 'camera'
      ? moveCameraKeyframeOnFloor(state, selected.keyframeId, x, z)
      : moveActorKeyframeOnFloor(state, selected.keyframeId, x, z, selected.track))
  }
  const handleDragEnd = (event: DragEvent) => {
    if (!dragSelection.current) return
    event.stopPropagation()
    const target = event.target as EventTarget & { hasPointerCapture?: (pointerId: number) => boolean; releasePointerCapture?: (pointerId: number) => void }
    if (target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture?.(event.pointerId)
    dragSelection.current = null
    setIsDragging(false)
  }

  useEffect(() => {
    setTimeSec((current) => Math.min(current, state.durationSec))
  }, [state.durationSec])

  useEffect(() => {
    timeRef.current = timeSec
  }, [timeSec])

  useEffect(() => () => {
    recordingRef.current?.shot?.reject(new DOMException('已退出导演台。', 'AbortError'))
    recordingRef.current = null
    writerRef.current?.close()
    writerRef.current = null
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.onstop = null
      recorderRef.current.stop()
    }
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop())
    restorePreviewRenderer()
  // The refs and cleanup function stay stable for this mounted panel.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => {
    if (previewVideoUrl) URL.revokeObjectURL(previewVideoUrl)
  }, [previewVideoUrl])

  useEffect(() => {
    if (!isPlaying) return
    let frameId = 0
    let previousTime = performance.now()
    const tick = (now: number) => {
      const elapsedSec = (now - previousTime) / 1000
      previousTime = now
      const next = timeRef.current + elapsedSec
      if (next >= state.durationSec) {
        if (recordingRef.current) {
          timeRef.current = state.durationSec
          setTimeSec(state.durationSec)
          stopRecordingRef.current()
          return
        }
        timeRef.current = 0
        setTimeSec(0)
      } else {
        timeRef.current = next
        setTimeSec(next)
      }
      frameId = window.requestAnimationFrame(tick)
    }
    frameId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(frameId)
  }, [isPlaying, state.durationSec])

  return (
    <div className="fixed inset-3 z-[1400] flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#11151a] text-white shadow-[0_30px_100px_rgba(0,0,0,.7)] md:inset-6" data-spatial-previs-panel="true">
      <header className="flex shrink-0 items-center justify-between gap-1 sm:gap-4 border-b border-white/[0.08] px-4 py-3 md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="hidden h-9 w-9 shrink-0 place-items-center sm:grid rounded-xl border border-cyan-100/15 bg-cyan-200/[0.08] text-cyan-100"><Clapperboard size={17} /></div>
          <div className="min-w-0">
            <div className="flex items-center gap-2"><h2 className="text-sm font-semibold tracking-wide" style={{ color: "#f3f6f8" }}>空间预演</h2><span className="hidden sm:inline rounded-full border border-white/10 px-2 py-0.5 text-[11px] text-white/40">白模导演台</span></div>
            <p className="mt-0.5 hidden sm:block truncate text-[11px] text-white/40">{shotStart !== undefined ? '临时副本 · 关闭将放弃修改，原镜头与项目预演保持不变' : '人物与摄影机独立打点 · 共享时间轴 · 按尺寸搭景'}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!directorDraft && !rehearsal && recordingMode !== 'full' && <SpatialReviewHandoff
            state={state} workflowId={workflowId} playheadSec={timeSec} sourceShot={sourceShot}
            videoUrl={previewVideoUrl} renderShot={renderShot}
            onSeek={time => { stopRecording(); setIsPlaying(false); setTimeSec(time) }}
            onCreateVideoDraft={onCreateVideoDraft}
          />}
          {directorDraft && <button type="button" className="text-xs text-cyan-200" onClick={() => setDirectorDraft(null)}>提案预览 · 返回原片</button>}
          {shotStart !== undefined ? (
            <span className="text-[11px] text-cyan-100/80">镜头副本 · 在审片中另存</span>
          ) : (
            <button type="button" disabled={editingLocked} onClick={onSave} className="h-9 rounded-lg border border-cyan-100/20 bg-cyan-100/[0.08] px-3 text-[11px] font-medium text-cyan-50 transition hover:bg-cyan-100/[0.14]">保存预演</button>
          )}
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg text-white/55 transition hover:bg-white/[0.07] hover:text-white" style={{ backgroundColor: 'transparent', color: 'rgba(255,255,255,.62)', border: 0 }} aria-label="关闭空间预演"><X size={17} /></button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3 md:grid md:grid-cols-[minmax(0,1.65fr)_minmax(300px,.9fr)] md:p-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,.82fr)]">
        <section ref={setDirectorEventSource} className={`relative min-h-[360px] ${placementMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'} overflow-hidden rounded-xl border border-white/[0.09] bg-[#1b2025] md:min-h-0`} aria-label="三维导演台">
          {rehearsal && <div className="absolute bottom-3 left-1/2 z-20 flex w-max max-w-[96%] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#12171b]/95 p-2 text-xs text-white/80 shadow-lg">
            {dialogueTrial ? <div role="group" aria-label="对白定位" className="flex max-w-full items-center gap-1 overflow-x-auto">
              {state.lines?.map((entry, i) => <button key={i} type="button" title={entry.text} aria-label={'定位对白 ' + (i + 1)}
                onClick={() => seek(entry.timeSec)} aria-pressed={entry === line} style={{ color: colors[entry.speaker] }}
                className="shrink-0 rounded-md px-2 py-1.5 hover:bg-white/10 aria-pressed:bg-white/15">{actorLabel(entry.speaker).slice(-1)} · {entry.timeSec}s</button>)}
            </div> : <div role="group" aria-label="双人试排方案" className="flex flex-wrap justify-center gap-0.5 rounded-lg bg-black/40 p-1">
              {pairModes.map(mode => <button type="button" key={mode} aria-pressed={rehearsal.mode === mode}
                className="rounded-md px-2 py-1.5 hover:text-white aria-pressed:bg-white/15 aria-pressed:text-white"
                onClick={() => startRehearsal(mode)}>{mode === 'talk' ? '对话反打' : mode === 'seats' ? '交错落座' : interactions[mode].label}</button>)}
            </div>}
            <span className="px-1 text-white/65">{rehearsal.mode === 'coverage' ? '保留走位 · 采用后更新对白和机位' : '采用后替换走位、对白和机位'}</span>
            <button type="button" onClick={() => finishRehearsal(false)} className="rounded-lg px-3 py-2 hover:bg-white/10">保留原调度</button>
            <button type="button" onClick={() => finishRehearsal(true)} className="rounded-lg bg-teal-200 px-3 py-2 font-semibold text-slate-900 hover:bg-teal-100">{rehearsal.mode === 'coverage' ? '采用对白分镜' : rehearsal.mode === 'ensemble' ? '采用三人调度' : '采用双人调度'}</button>
          </div>}
          {!editingLocked && <RoomDimensionsControl state={state} onChange={onChange} />}
          <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-black/10 bg-white/90 px-2.5 py-1.5 text-[11px] font-medium text-slate-800 shadow-sm"><Crosshair size={12} /> 三维导演台 <span className="text-slate-500">· 拖拽旋转 / 滚轮缩放</span></div>
          {!rehearsal && <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden flex-col gap-1 text-[11px] text-white/70 xl:flex">
            {routes.map(({ track, route }) => <span key={track} className="rounded-md border border-white/10 bg-black/55 px-2 py-1" style={{ color: colors[track] }}>
              {routes.length > 1 ? actorLabel(track) : '人物轨迹'} · {route.frames.length} 点
            </span>)}
            <span className="rounded-md border border-amber-200/20 bg-black/45 px-2 py-1">摄影机轨迹 · {state.camera.keyframes.length} 点</span></div>}
          {!rehearsal && <div className="absolute bottom-3 right-3 z-10 flex max-w-[95%] flex-wrap justify-end gap-1.5">
            {!state.fourth && <button type="button" disabled={editingLocked} className="rounded-md border border-blue-200/35 bg-black/65 px-2.5 py-1.5 text-[11px] font-medium text-blue-100 hover:bg-black/80"
              onClick={() => previewScene('ensemble', ensembleRehearsal(saved))}>三人试排</button>}
            {canPair && <button type="button" disabled={editingLocked} className="rounded-md border border-teal-200/35 bg-black/65 px-2.5 py-1.5 text-[11px] font-medium text-teal-100 transition hover:bg-black/80"
              onClick={() => startRehearsal('talk')}>双人试排</button>}
            {([...routes.map(item => item.track), 'camera'] as const).map(track => <button key={track} type="button" disabled={editingLocked}
              aria-pressed={placementMode === track} onClick={() => { setIsPlaying(false); setBlockingNotice(''); setPlacementMode(placementMode === track ? null : track) }}
              className="rounded-md border border-white/15 bg-black/55 px-2.5 py-1.5 text-[11px] font-medium text-white/85 transition hover:bg-black/75"
              style={placementMode === track ? { backgroundColor: colors[track], color: '#101518' } : undefined}>
              + {track === 'camera' ? '机位点' : routes.length === 1 ? '人物点' : actorLabel(track) + ' 点'}</button>)}
          </div>}
          {(placementMode || blockingNotice) && <div role="status" className="pointer-events-none absolute left-1/2 top-14 z-10 w-max max-w-[90%] -translate-x-1/2 rounded-md border border-white/15 bg-black/80 px-3 py-2 text-[11px] text-white">
            {typeof blockingNotice === 'string' ? blockingNotice || '点击地面添加路径点 · 再次点击按钮退出打点' : <>
              {blockingNotice.message}
              <button type="button" disabled={editingLocked} className="pointer-events-auto ml-2 rounded-md bg-teal-200 px-2 py-1.5 font-medium text-slate-900"
                onClick={() => {
                  const { id, track, timeSec, position } = blockingNotice
                  if (onChange(patchActorKeyframe(state, id, { position, timeSec, headingDeg: 0, actionClipId: 'sit-down' }, track))) selectPoint(track, id, timeSec)
                }}>改在 {blockingNotice.timeSec.toFixed(1)} 秒落座</button>
            </>}</div>}
          {directorEventSource ? <Canvas eventSource={directorEventSource} frameloop={isRecording ? 'never' : 'demand'} shadows dpr={[1, 1.6]} camera={{ position: [4, 10, 14], fov: 38 }}>
            <color attach="background" args={['#22282e']} />
            <WhiteboxRoom room={state.room} cameraPath={cameraPoints} showGuides onPlacePoint={clickFloor} />
            {cast}
            <CameraMarker position={cameraFrame.position} target={cameraFrame.target} moveId={cameraFrame.moveId} track={nextCamera && !cameraFrame.cutToNext ? [cameras[activeCamera]!.position, nextCamera.position] : undefined} />
            <CameraFrameGuides frame={cameraFrame} />
            {routes.map(({ track, points }) => points.length > 1 && <Line key={track} points={points} color={colors[track]} lineWidth={2.6} />)}
            {cameraPaths.map((path, i) => path.length > 1 && <group key={i}>
              <Line points={path.map(([x, , z]) => [x, 0.015, z] as [number, number, number])} color="#b68015" lineWidth={2.8} />
              <Line points={path} color={colors.camera} lineWidth={1.5} dashed dashSize={0.12} gapSize={0.08} />
            </group>)}
            {!editingLocked && routes.map(({ track, route }) => route.frames.map(frame => <TrackPointMarker key={track + frame.id} track={track} id={frame.id}
              position={sampleActorRoute(route, frame.timeSec)} selected={selection?.track === track && selection.keyframeId === frame.id}
              onSelect={selectPoint} onDragStart={handleDragStart} onDragMove={handleDragMove} onDragEnd={handleDragEnd} />))}
            {!editingLocked && state.camera.keyframes.map((frame) => <TrackPointMarker key={`camera-${frame.id}`} track="camera" id={frame.id} position={frame.position} selected={selection?.track === 'camera' && selection.keyframeId === frame.id} onSelect={selectPoint} onDragStart={handleDragStart} onDragMove={handleDragMove} onDragEnd={handleDragEnd} />)}
            <OrbitControls makeDefault enabled={!isDragging} target={[0, 0.6, 0.7]} minDistance={4} maxDistance={22} maxPolarAngle={Math.PI / 2.05} />
          </Canvas> : null}
        </section>

        <aside className="flex shrink-0 flex-col gap-3 md:grid md:min-h-0 md:grid-rows-[auto_minmax(350px,1fr)]">
          <section ref={setPreviewEventSource} className="relative aspect-video w-full shrink-0 overflow-hidden rounded-xl border border-white/[0.09] bg-[#1c2024]" aria-label="摄影机内画面">
            {line && !isRecording && <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 text-center">
              <span className="inline-block max-w-full truncate rounded-md bg-black/75 px-3 py-1 text-xs text-white">
                <b className="mr-2" style={{ color: colors[line.speaker] }}>{state[line.speaker]!.name === '演员 1' ? actorLabel(line.speaker) : state[line.speaker]!.name}</b>{line.text}
              </span>
            </div>}
            <div className="absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-black/10 bg-white/90 px-2.5 py-1.5 text-[11px] font-medium text-slate-800"><Camera size={12} /> {!cue && '摄影机内画面'} <span className="text-slate-500">{Math.round(cameraFrame.focalLengthMm)}mm</span></div>
            {previewEventSource ? <Canvas eventSource={previewEventSource} frameloop={isRecording ? 'always' : 'demand'} shadows dpr={[1, 1.5]} camera={{ position: vec(cameraFrame.position), fov: 45 }} onCreated={({ gl }) => { previewRendererRef.current = gl }}>
              <color attach="background" args={['#dddcd6']} />
              <CameraPreviewRig onRendered={handleFrame} position={cameraFrame.position} target={cameraFrame.target} focalLengthMm={cameraFrame.focalLengthMm} />
              <WhiteboxRoom room={state.room} showGuides={false} />
              {cast}
            </Canvas> : null}
          </section>

          <section className="flex h-[500px] min-h-0 flex-col overflow-hidden rounded-xl border border-white/[0.09] bg-[#171b20] md:h-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-3.5 py-2.5">
              <div><h3 className="text-[11px] font-semibold text-white/85">走位与机位</h3><p className="mt-0.5 text-[11px] text-white/38">时间 {timeSec.toFixed(1)}s / {state.durationSec}s</p></div>
              <div className="flex gap-2 text-[11px]">
                {removing && <button type="button" onClick={() => setRemoving(null)} className="text-white/70">取消</button>}
                {supporting.filter(t => removing ? t === removing : state[t] || t === nextActor).map(t => (
                  <button type="button" key={t} onClick={() => togglePerformer(t)} disabled={editingLocked}
                    aria-label={(state[t] ? removing ? '确认移除' : '移除' : '添加') + actorLabel(t)}
                    title={state[t] ? '移除' + actorLabel(t) + '及其对白' : '添加' + actorLabel(t)}
                    style={{ color: colors[t] }} className="rounded-md border border-white/15 bg-white/5 px-2 py-1 hover:bg-white/10">
                    {state[t] ? removing ? '确认移除 ' : '− ' : '＋ '}{routes.length === 1 ? actorLabel(t) : actorLabel(t).slice(-1)}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-[11px] text-white/55">时长
                <select aria-label="时长" disabled={editingLocked} value={state.durationSec} onChange={(event) => onChange(resizeSpatialPrevisDuration(state, Number(event.target.value)))} className="h-7 rounded-md border border-white/10 bg-[#22272d] px-2 text-white/80 outline-none">
                  {[12, 18, 20, 30].map((duration) => <option key={duration} value={duration}>{duration}s</option>)}
                </select>
              </label>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
                {push && <button type="button" aria-pressed={pushIn}
                  className="flex w-full items-center justify-between rounded-lg border border-amber-200/20 bg-amber-100/5 px-3 py-2 text-[11px] text-amber-100 hover:bg-amber-100/10"
                  onClick={() => {
                    setPushIn(!pushIn)
                    timeRef.current = push.timeSec
                    setTimeSec(push.timeSec)
                    setIsPlaying(true)
                  }}>
                  <span>{push.timeSec}s · {pushIn ? '缓推 0.6 米' : '长句运镜建议'}</span>
                  <span>{pushIn ? '对比定机' : '试播缓推'}</span>
                </button>}
                <fieldset disabled={editingLocked} className="grid gap-2">
                  {routes.map(({ track, route }) => <KeyframeTrack key={track} track={track} label={routes.length > 1 ? actorLabel(track) : '人物走位'} color={colors[track]}
                    keyframes={route.frames} duration={state.durationSec} selection={selection} time={timeSec} onSelect={(id, time) => selectPoint(track, id, time)}
                    onAdd={() => addPoint(track)} onRemove={() => removePoint(track)} />)}
                  <KeyframeTrack track="camera" label="摄影机" color="#e7b94e" keyframes={state.camera.keyframes} duration={state.durationSec} selection={selection} time={timeSec} onSelect={(id, time) => selectPoint('camera', id, time)} onAdd={() => addPoint('camera')} onRemove={() => removePoint('camera')} />
                </fieldset>
                {castTracks(saved).length > 1 && <div hidden={editingLocked}>
                  <SpatialDialogue key={JSON.stringify([saved.durationSec, saved.lines, castTracks(saved).map(t => [t, saved[t]!.name])])}
                    state={saved} onSeek={seek} onPreview={scene => previewScene('coverage', scene)} />
                </div>}
                {state.interaction && <div className="space-y-1 rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2 text-[11px] leading-5">
                  <div className="flex items-center justify-between gap-2">
                    <button type="button" disabled={isRecording} className="text-teal-100 hover:underline" onClick={() => {
                      setIsPlaying(false)
                      setTimeSec((state.interaction!.startSec + state.interaction!.endSec) / 2)
                    }}>定位{interactions[state.interaction.kind].label} · {state.interaction.startSec.toFixed(1)}–{state.interaction.endSec.toFixed(1)}s</button>
                    {!editingLocked && <button type="button" className="text-white/60 hover:text-white" onClick={() => onChange({ ...state, interaction: undefined })}>移除互动</button>}
                  </div>
                  {pairWarning && <p role="status" className="text-amber-200">{pairWarning}</p>}
                </div>}
                {!editingLocked && <SpatialPointInspector
                  selection={selection}
                  state={state}
                  onChange={onChange}
                  onDelete={() => { if (selection) removePoint(selection.track) }}
                />}
                <div data-spatial-hint="true" className="rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-2 text-[11px] leading-5 text-white/58" aria-live="polite">
                  {dialogueTrial ? rehearsal.mode === 'ensemble' ? '走近 → 转身落座 → 三人对话 → 起身离开。点对白可定位发言。' : '按台词切换机位，保留人物走位。点击对白定位。' : rehearsal && cue ? interactions[cue.kind].direction : rehearsal?.mode === 'seats' ? '两人错身走过，转身后依次落座。采用后可选中坐姿点切换座位。' : rehearsal ? '双人入场 → 过 A 拍 B 抬手 → 反打 A 点头。拖动时间尺查看，全程为本机试排。' : isDragging ? '拖动中 · 仅调整已选轨迹点的 X/Z 位置' : placementMode ? '点击导演台地面，按当前时间新增独立路径点' : '可添加任意数量的路径点；点选或拖动独立点位，在检查器精确编辑'}
                </div>
                <div hidden={isRecording || !!rehearsal}><SpatialDirectorAgent state={saved} onPair={canPair ? startRehearsal : undefined} previewActive={!!directorDraft} onPreview={setDirectorDraft} onApply={proposal => {
                  setDirectorDraft(null)
                  setSelection(null)
                  setPlacementMode(null)
                  setPreviewVideoUrl(null)
                  setIsPlaying(false)
                  if (firstOverlap(proposal) !== undefined) {
                    setBlockingNotice('提案中演员走位重叠，未应用。请先调整人物点位。')
                    return
                  }
                  setBlockingNotice('')
                  commit(proposal)
                }} /></div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isRecording} onClick={() => setIsPlaying((playing) => !playing)}
                  aria-label={isPlaying ? '暂停预演' : '播放预演'}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-white/10 bg-white/[0.04] text-white/65 transition hover:bg-white/[0.09] hover:text-white"
                  style={{ backgroundColor: 'rgba(255,255,255,.04)', color: 'rgba(255,255,255,.72)', borderColor: 'rgba(255,255,255,.12)' }}
                >
                  {isPlaying ? <Pause size={12} /> : <Play size={12} />}
                </button>
                <label className="grid min-w-0 flex-1 gap-1 text-[11px] text-white/45">主时间尺
                <input disabled={isRecording} aria-label="主时间尺" type="range" min={0} max={state.durationSec} step={0.1} value={timeSec} onChange={(event) => setTimeSec(Number(event.target.value))} className="w-full accent-cyan-300" />
                </label>
              </div>
            </div>
            <div className="mt-auto space-y-2 border-t border-white/[0.07] py-2 pl-3 pr-12 sm:pr-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] leading-4 text-white/45">1080p / 24fps · <a href="/assets/spatial-previs/ASSETS.md" target="_blank" rel="noopener" className="underline underline-offset-2" title="Open Motion Project · ACCAD/The Ohio State University · CC BY 3.0 · 步行曲线经采样及骨骼适配">动捕署名</a></span>
                {isRecording ? (
                  <button type="button" onClick={() => stopRecording()} className="h-7 rounded-md border border-rose-200/25 bg-rose-300/10 px-2.5 text-[11px] font-medium text-rose-100">停止导出 · {recordingMode === 'shot' ? '镜头片段' : Math.round(100 * timeSec / state.durationSec) + '%'}</button>
                ) : previewVideoUrl ? (
                  <a href={previewVideoUrl} download={`creator-city-whitebox-${SPATIAL_PREVIEW_VIDEO.width}x${SPATIAL_PREVIEW_VIDEO.height}.${previewVideoExtension}`} className="h-7 rounded-md border border-cyan-100/20 bg-cyan-100/[0.08] px-2.5 py-1.5 text-[11px] font-medium text-cyan-50">下载白模参考视频</a>
                ) : (
                  <button type="button" disabled={editingLocked} onClick={() => void startRecording()} className="h-7 rounded-md border border-cyan-100/20 bg-cyan-100/[0.08] px-2.5 text-[11px] font-medium text-cyan-50 transition hover:bg-cyan-100/[0.14]">导出白模参考视频</button>
                )}
              </div>
              {recordingError ? <p role="alert" className="text-[11px] leading-4 text-rose-200">{recordingError}</p> : null}
              {previewVideoUrl ? <p className="text-[11px] text-emerald-100/70">预演视频已生成，可下载后作为视频模型的参考视频。</p> : null}
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}
