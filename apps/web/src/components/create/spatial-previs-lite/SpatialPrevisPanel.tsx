'use client'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei/core/Line'
import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import { useGLTF } from '@react-three/drei/core/Gltf'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { Camera, Clapperboard, Crosshair, Pause, Play, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Euler, MeshStandardMaterial, Plane, Quaternion, Vector2, Vector3, type Bone, type Group, type Mesh, type PerspectiveCamera, type WebGLRenderer } from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { cameraVerticalFovDegrees } from '@/lib/spatial-previs-lite/camera-framing'
import { applyCameraMove, CAMERA_MOVE_OPTIONS, sampleFollowCameraFrame } from '@/lib/spatial-previs-lite/camera-moves'
import { ACTOR_ACTIONS, actorMotionJointNameForRigBone, blendActorPoses, isActorRenderableMesh, movingTransitionFloorLift, sampleActorAction, sampleActorPose, type ActorActionId, type ActorActionTransition } from '@/lib/spatial-previs-lite/actor-motion'
import { buildActorRoute, sampleActorRoute, sampleActorRouteDistance } from '@/lib/spatial-previs-lite/actor-routing'
import { ACTOR_SOFA_SEAT_POSITION, isActorSeatPosition } from '@/lib/spatial-previs-lite/room-layout'
import type { SpatialActorKeyframe, SpatialPrevisState, SpatialVec3 } from '@/lib/spatial-previs-lite/state'
import { resizeSpatialPrevisDuration, sampleTrack } from '@/lib/spatial-previs-lite/state'
import { getSpatialPreviewVideoFormat, SPATIAL_PREVIEW_VIDEO } from '@/lib/spatial-previs-lite/preview-video'
import { insertActorKeyframe, insertCameraKeyframe, moveActorKeyframeOnFloor, moveCameraKeyframeOnFloor, patchActorKeyframe, patchCameraKeyframe, removeActorKeyframe, removeCameraKeyframe, suggestKeyframeTime } from '@/lib/spatial-previs-lite/editing'
import SpatialDirectorAgent from './SpatialDirectorAgent'

type Props = {
  state: SpatialPrevisState
  onChange: (state: SpatialPrevisState) => void
  onSave: () => void
  onClose: () => void
}

type DragKind = 'actor' | 'camera'
type SpatialSelection = { track: DragKind; keyframeId: string } | null
type DragEvent = ThreeEvent<PointerEvent>

function vec(value: SpatialVec3): [number, number, number] {
  return [value.x, value.y, value.z]
}

function StudioRoom({ actor, action, actionProgress, actionPhase, actionTransition, showCamera = true, showGuides = true, cameraPosition, cameraTarget, onPlacePoint }: {
  actor: SpatialActorKeyframe
  action: ActorActionId
  actionProgress: number
  actionPhase: number
  actionTransition?: ActorActionTransition
  showCamera?: boolean
  showGuides?: boolean
  cameraPosition?: SpatialVec3
  cameraTarget?: SpatialVec3
  onPlacePoint?: (position: SpatialVec3) => void
}) {
  return (
    <>
      <ambientLight intensity={0.65} />
      <hemisphereLight args={['#ffffff', '#a89e8d', 0.72]} />
      <directionalLight position={[-3, 8, 5]} intensity={1.7} castShadow shadow-mapSize-width={1536} shadow-mapSize-height={1536} shadow-camera-left={-8} shadow-camera-right={8} shadow-camera-top={8} shadow-camera-bottom={-8} />
      <pointLight position={[-2.5, 2.8, -2.5]} color="#fff2d8" intensity={0.55} distance={8} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 0]} receiveShadow onClick={onPlacePoint ? (event) => { event.stopPropagation(); onPlacePoint({ x: event.point.x, y: 0, z: event.point.z }) } : undefined}>
        <planeGeometry args={[10, 7]} />
        <meshStandardMaterial color="#eee9df" roughness={0.86} />
      </mesh>
      {showGuides ? <gridHelper args={[10, 20, '#c7c4bd', '#ddd9d1']} position={[0, 0.005, 0]} /> : null}
      <mesh position={[0, 1.8, -3.5]} receiveShadow castShadow>
        <boxGeometry args={[10, 3.6, 0.16]} />
        <meshStandardMaterial color="#f7f6f2" roughness={0.94} />
      </mesh>
      <mesh position={[-4.9, 1.8, 0]} receiveShadow castShadow>
        <boxGeometry args={[0.16, 3.6, 7]} />
        <meshStandardMaterial color="#f1f0ec" roughness={0.94} />
      </mesh>
      <mesh position={[0, 0.08, -3.37]} castShadow>
        <boxGeometry args={[9.85, 0.16, 0.1]} />
        <meshStandardMaterial color="#dfdbd2" roughness={0.72} />
      </mesh>
      <group position={[1.2, 2.45, -3.39]}>
        <mesh>
          <boxGeometry args={[3.1, 1.5, 0.045]} />
          <meshStandardMaterial color="#c7d9dc" emissive="#c5d9de" emissiveIntensity={0.32} roughness={0.28} />
        </mesh>
        {[-1.58, 0, 1.58].map((x) => (
          <mesh key={x} position={[x, 0, 0.045]}>
            <boxGeometry args={[0.08, 1.62, 0.08]} />
            <meshStandardMaterial color="#fdfcf9" roughness={0.55} />
          </mesh>
        ))}
        {[-0.77, 0.77].map((y) => (
          <mesh key={y} position={[0, y, 0.045]}>
            <boxGeometry args={[3.22, 0.08, 0.08]} />
            <meshStandardMaterial color="#fdfcf9" roughness={0.55} />
          </mesh>
        ))}
        <mesh position={[0, -0.88, 0.08]}>
          <boxGeometry args={[3.35, 0.12, 0.2]} />
          <meshStandardMaterial color="#d6d0c5" roughness={0.72} />
        </mesh>
      </group>
      <group position={[-2.75, 0, -0.7]} scale={[1, 0.7, 1]}>
        <mesh position={[0, 0.38, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.45, 0.4, 0.94]} />
          <meshStandardMaterial color="#c8c3b9" roughness={0.92} />
        </mesh>
        <mesh position={[0, 0.9, -0.31]} castShadow receiveShadow>
          <boxGeometry args={[2.38, 0.72, 0.24]} />
          <meshStandardMaterial color="#e1ddd5" roughness={0.95} />
        </mesh>
        {[-1.06, 1.06].map((x) => (
          <mesh key={x} position={[x, 0.58, 0]} castShadow>
            <boxGeometry args={[0.28, 0.76, 0.94]} />
            <meshStandardMaterial color="#dad5cc" roughness={0.94} />
          </mesh>
        ))}
        {[-0.76, 0, 0.76].map((x) => (
          <mesh key={x} position={[x, 0.68, 0.02]} castShadow>
            <boxGeometry args={[0.72, 0.24, 0.76]} />
            <meshStandardMaterial color="#f3f0e9" roughness={0.96} />
          </mesh>
        ))}
        {[-0.98, 0.98].flatMap((x) => [-0.32, 0.3].map((z) => (
          <mesh key={`${x}-${z}`} position={[x, 0.12, z]} castShadow>
            <boxGeometry args={[0.07, 0.24, 0.07]} />
            <meshStandardMaterial color="#8b8172" roughness={0.72} />
          </mesh>
        )))}
      </group>
      <group position={[2.25, 0, -1.35]}>
        <mesh position={[0, 0.78, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.72, 0.72, 0.1, 64]} />
          <meshStandardMaterial color="#d9d1c4" roughness={0.44} />
        </mesh>
        <mesh position={[0, 0.39, 0]} castShadow>
          <cylinderGeometry args={[0.09, 0.13, 0.68, 24]} />
          <meshStandardMaterial color="#9c9384" roughness={0.5} metalness={0.14} />
        </mesh>
        <mesh position={[0, 0.06, 0]}>
          <cylinderGeometry args={[0.42, 0.48, 0.08, 24]} />
          <meshStandardMaterial color="#bdb4a7" roughness={0.56} />
        </mesh>
        {[-1, 1].flatMap((x) => [-1, 1].map((z) => (
          <group key={`${x}-${z}`} position={[x * 0.82, 0, z * 0.82]}>
            <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.46, 0.1, 0.46]} />
              <meshStandardMaterial color="#e6e1d7" roughness={0.9} />
            </mesh>
            <mesh position={[0, 0.67, -0.15]} castShadow>
              <boxGeometry args={[0.46, 0.44, 0.08]} />
              <meshStandardMaterial color="#d9d4ca" roughness={0.82} />
            </mesh>
            {([[-0.17, 0.22, 0.04], [0.17, 0.22, 0.04], [-0.17, 0.22, -0.3], [0.17, 0.22, -0.3]] as const).map(([lx, ly, lz]) => (
              <mesh key={`${lx}-${ly}-${lz}`} position={[lx, ly, lz]}>
                <boxGeometry args={[0.045, 0.42, 0.045]} />
                <meshStandardMaterial color="#887e6f" roughness={0.7} />
              </mesh>
            ))}
          </group>
        )))}
      </group>
      {showCamera && cameraPosition && cameraTarget ? (
        <CameraMarker position={cameraPosition} target={cameraTarget} />
      ) : null}
      <Character frame={actor} action={action} progress={actionProgress} phase={actionPhase} transition={actionTransition} />
    </>
  )
}

function Character({ frame, action, progress, phase, transition }: { frame: SpatialActorKeyframe; action: ActorActionId; progress: number; phase: number; transition?: ActorActionTransition }) {
  const source = useGLTF('/assets/spatial-previs/adult-male-rigged.glb')
  const model = useMemo(() => {
    const clone = cloneSkeleton(source.scene)
    clone.traverse((object) => {
      if (!(object as Mesh).isMesh) return
      const mesh = object as Mesh
      mesh.visible = isActorRenderableMesh(mesh.name)
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.material = new MeshStandardMaterial({ color: '#397678', roughness: 0.82, metalness: 0.02 })
    })
    return clone
  }, [source.scene])
  const bindPose = useMemo(() => {
    const pose = new Map<string, { quaternion: Quaternion; position: Vector3 }>()
    model.traverse((object) => {
      if ((object as Bone).isBone) pose.set(object.name, { quaternion: object.quaternion.clone(), position: object.position.clone() })
    })
    return pose
  }, [model])
  useFrame(() => {
    const targetPose = sampleActorPose(action, progress, phase)
    const pose = transition
      ? blendActorPoses(sampleActorPose(transition.fromAction, transition.fromProgress, transition.fromPhase), targetPose, transition.amount)
      : targetPose
    if (transition) pose.rootLift += movingTransitionFloorLift(transition.fromAction, action, transition.amount)
    model.position.y = pose.rootLift
    model.traverse((object) => {
      if (!(object as Bone).isBone) return
      const base = bindPose.get(object.name)
      if (!base) return
      object.position.copy(base.position)
      object.quaternion.copy(base.quaternion)
      if (object.name === 'root') object.position.add(new Vector3(...pose.rootOffset))
      const delta = pose.joints[actorMotionJointNameForRigBone(object.name)]
      if (delta) object.quaternion.multiply(new Quaternion().setFromEuler(new Euler(...delta)))
    })
  })

  return <group position={vec(frame.position)} rotation={[0, frame.headingDeg * (Math.PI / 180), 0]}><primitive object={model} /></group>
}

function CameraMarker({ position, target }: {
  position: SpatialVec3
  target: SpatialVec3
}) {
  const ref = useRef<Group>(null)
  const footY = -Math.max(0.3, position.y)
  useFrame(() => ref.current?.lookAt(...vec(target)))
  return (
    <group position={vec(position)}>
      <group ref={ref}>
        <mesh position={[0, 0.24, -0.04]} castShadow>
          <boxGeometry args={[0.15, 0.08, 0.3]} />
          <meshStandardMaterial color="#252b30" roughness={0.5} metalness={0.35} />
        </mesh>
        <mesh castShadow>
          <boxGeometry args={[0.5, 0.34, 0.4]} />
          <meshStandardMaterial color="#30383d" metalness={0.42} roughness={0.36} />
        </mesh>
        <mesh position={[0, 0, 0.27]} rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.16, 0.19, 0.38, 32]} />
          <meshStandardMaterial color="#171c20" metalness={0.55} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0, 0.48]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.12, 0.12, 0.045, 32]} />
          <meshPhysicalMaterial color="#82bec0" emissive="#193536" emissiveIntensity={0.35} metalness={0.5} roughness={0.16} clearcoat={1} />
        </mesh>
        <Line points={[[0, 0, 0.52], [0, 0, 2.3]]} color="#e2bb68" lineWidth={1.25} />
      </group>
      <mesh position={[0, -0.19, 0]}>
        <cylinderGeometry args={[0.13, 0.17, 0.1, 20]} />
        <meshStandardMaterial color="#3b4348" metalness={0.45} roughness={0.4} />
      </mesh>
      <Line points={[[0, -0.2, 0], [-0.4, footY, 0.24]]} color="#a48a58" lineWidth={2.4} />
      <Line points={[[0, -0.2, 0], [0.4, footY, 0.24]]} color="#a48a58" lineWidth={2.4} />
      <Line points={[[0, -0.2, 0], [0, footY, -0.42]]} color="#a48a58" lineWidth={2.4} />
      <Line points={[[-0.4, footY, 0.24], [0.4, footY, 0.24]]} color="#5b6266" lineWidth={1.5} />
      <mesh position={[0, footY, -0.02]}>
        <sphereGeometry args={[0.09, 18, 14]} />
        <meshStandardMaterial color="#bd9d59" metalness={0.5} roughness={0.38} />
      </mesh>
    </group>
  )
}

function CameraPreviewRig({ position, target, focalLengthMm }: { position: SpatialVec3; target: SpatialVec3; focalLengthMm: number }) {
  const { camera, size } = useThree()
  useFrame(() => {
    camera.position.set(position.x, position.y, position.z)
    camera.lookAt(target.x, target.y, target.z)
    const perspectiveCamera = camera as PerspectiveCamera
    perspectiveCamera.fov = cameraVerticalFovDegrees(focalLengthMm, size.width / size.height)
    perspectiveCamera.updateProjectionMatrix()
  })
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
  return (
    <div className="grid grid-cols-[88px_1fr] items-center gap-2" data-spatial-track={label}>
      <div className="flex items-center justify-between gap-1"><span className="text-[10px] text-white/65">{label}</span><div className="flex items-center gap-1"><button type="button" aria-label={`添加${label}关键点`} title="在当前时间添加点位" disabled={keyframes.some((frame) => Math.abs(frame.timeSec - time) < 0.05)} onClick={onAdd} className="grid h-6 w-6 place-items-center rounded border border-white/15 text-white/75 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-50"><Plus size={12} strokeWidth={2.5} /></button><button type="button" aria-label={`删除选中的${label}点`} title={selection?.track === track ? '删除当前轨道选中的点' : '先选择该轨道上的点，再删除'} disabled={keyframes.length <= 1 || selection?.track !== track || !keyframes.some((frame) => frame.id === selection.keyframeId)} onClick={onRemove} className="grid h-6 w-6 place-items-center rounded border border-white/15 text-white/75 transition hover:border-rose-200/30 hover:bg-rose-400/10 hover:text-rose-200 disabled:text-white/35"><span aria-hidden="true" className="text-[15px] font-medium leading-none">−</span></button></div></div>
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
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-white/50 bg-[#10151b] transition hover:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            style={{ left: `${(frame.timeSec / duration) * 100}%`, borderColor: color, backgroundColor: '#10151b', boxShadow: selection?.track === track && selection.keyframeId === frame.id ? `0 0 0 3px ${color}66` : undefined }}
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
  const color = track === 'actor' ? '#22c7c7' : '#e7b94e'
  return (
    <mesh
      position={vec(position)}
      onPointerDown={(event) => onDragStart(track, id, event)}
      onPointerMove={onDragMove}
      onPointerUp={onDragEnd}
      onPointerCancel={onDragEnd}
      onClick={(event) => { event.stopPropagation(); onSelect(track, id) }}
    >
      {track === 'actor' ? <sphereGeometry args={[selected ? 0.14 : 0.1, 20, 16]} /> : <octahedronGeometry args={[selected ? 0.16 : 0.12, 0]} />}
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={selected ? 0.65 : 0.2} metalness={0.2} roughness={0.35} />
    </mesh>
  )
}

function SpatialPointInspector({ selection, state, onChange, onDelete }: {
  selection: SpatialSelection
  state: SpatialPrevisState
  onChange: (state: SpatialPrevisState) => void
  onDelete: () => void
}) {
  if (!selection) return <div className="rounded-lg border border-white/[0.07] px-3 py-2 text-[9px] text-white/38">点击人物或摄影机的轨迹点，在此独立编辑该点。</div>

  const numberInput = (label: string, value: number, update: (value: number) => void) => (
    <label key={label} className="grid gap-1 text-[9px] text-white/45">{label}
      <input aria-label={label} type="number" step="0.1" value={value} onChange={(event) => update(Number(event.target.value))} className="h-7 min-w-0 rounded-md border border-white/10 bg-black/20 px-2 text-[10px] text-white/80 outline-none focus:border-cyan-100/35" />
    </label>
  )
  const vectorInputs = (label: string, value: SpatialVec3, update: (value: SpatialVec3) => void) => (
    <div className="grid grid-cols-3 gap-1.5">{(['x', 'y', 'z'] as const).map((axis) => numberInput(`${label} ${axis.toUpperCase()}`, value[axis], (next) => update({ ...value, [axis]: next })))}</div>
  )

  if (selection.track === 'actor') {
    const frame = state.actor.keyframes.find((point) => point.id === selection.keyframeId)
    if (!frame) return null
    const setActorAction = (actionClipId: string) => {
      const position = actionClipId === 'sit-down' && !isActorSeatPosition(frame.position) ? ACTOR_SOFA_SEAT_POSITION : frame.position
      const headingDeg = actionClipId === 'sit-down' ? 0 : frame.headingDeg
      onChange(patchActorKeyframe(state, frame.id, { actionClipId, position, headingDeg }))
    }
    return <section className="space-y-2 rounded-lg border border-cyan-100/15 bg-cyan-100/[0.035] p-2.5" aria-label="人物点位检查器">
      <h4 className="text-[9px] font-semibold text-cyan-50/80">人物点 · {frame.timeSec.toFixed(1)}s</h4>
      <label className="grid gap-1 text-[9px] text-white/45">人物动作<select aria-label="人物动作" value={frame.actionClipId ?? 'idle'} onChange={(event) => setActorAction(event.target.value)} className="h-7 rounded-md border border-white/10 bg-[#22272d] px-2 text-[10px] text-white/80 outline-none">{ACTOR_ACTIONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      {frame.actionClipId === 'sit-down' ? <p className="text-[8px] text-cyan-100/50">将坐姿点放在沙发坐垫范围内，人物会落在座位上。</p> : null}
      {numberInput('人物点时间', frame.timeSec, (timeSec) => onChange(patchActorKeyframe(state, frame.id, { timeSec })))}
      {vectorInputs('人物点位置', frame.position, (position) => onChange(patchActorKeyframe(state, frame.id, { position })))}
      {numberInput('人物点朝向', frame.headingDeg, (headingDeg) => onChange(patchActorKeyframe(state, frame.id, { headingDeg })))}
      <button type="button" onClick={onDelete} disabled={state.actor.keyframes.length <= 1} className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-1 text-[8px] text-white/55 disabled:opacity-25"><Trash2 size={10} />删除此人物点</button>
    </section>
  }

  const frame = state.camera.keyframes.find((point) => point.id === selection.keyframeId)
  if (!frame) return null
  const cameraIndex = state.camera.keyframes.findIndex((point) => point.id === frame.id)
  const hasNextCameraPoint = cameraIndex >= 0 && cameraIndex < state.camera.keyframes.length - 1
  const moveStartFrame = hasNextCameraPoint ? frame : state.camera.keyframes[cameraIndex - 1]
  const moveLabel = hasNextCameraPoint ? '当前机位至下一机位' : cameraIndex > 0 ? '上一机位至当前机位' : '添加第二个机位后可用'
  return <section className="space-y-2 rounded-lg border border-amber-100/15 bg-amber-100/[0.035] p-2.5" aria-label="摄影机点位检查器">
    <h4 className="text-[9px] font-semibold text-amber-50/80">摄影机点 · {frame.timeSec.toFixed(1)}s</h4>
    <div className="space-y-1.5" aria-label="镜头运动">
      <span className="text-[9px] text-white/60">镜头运动 · {moveLabel}</span>
      <div className="grid grid-cols-4 gap-1.5">
        {CAMERA_MOVE_OPTIONS.map((move) => <button key={move.id} type="button" aria-pressed={moveStartFrame?.moveId === move.id} disabled={!moveStartFrame} onClick={() => { if (moveStartFrame) onChange(applyCameraMove(state, moveStartFrame.id, move.id)) }} className={`h-8 rounded-md border px-1.5 text-[10px] font-medium transition disabled:border-white/10 disabled:text-white/40 ${moveStartFrame?.moveId === move.id ? 'border-amber-200/45 bg-amber-100/10 text-amber-50' : 'border-white/15 text-white/70 hover:border-amber-100/30 hover:bg-white/[0.06]'}`}>{move.label}</button>)}
      </div>
      {!moveStartFrame ? <p className="text-[8px] text-white/45">在摄影机轨道添加第二个点，即可在两点间使用镜头运动。</p> : null}
      {frame.moveId === 'follow' ? <p className="text-[8px] leading-4 text-white/38">预演中随人物路径移动机位，点位偏移保持可编辑。</p> : null}
    </div>
    {numberInput('摄影机点时间', frame.timeSec, (timeSec) => onChange(patchCameraKeyframe(state, frame.id, { timeSec })))}
    <div className="space-y-1"><span className="text-[8px] text-white/35">机位 XYZ</span>{vectorInputs('摄影机机位', frame.position, (position) => onChange(patchCameraKeyframe(state, frame.id, { position })))}</div>
    <div className="space-y-1"><span className="text-[8px] text-white/35">目标 XYZ</span>{vectorInputs('摄影机目标', frame.target, (target) => onChange(patchCameraKeyframe(state, frame.id, { target })))}</div>
    {numberInput('摄影机焦段 mm', frame.focalLengthMm, (focalLengthMm) => onChange(patchCameraKeyframe(state, frame.id, { focalLengthMm })))}
    <button type="button" onClick={onDelete} disabled={state.camera.keyframes.length <= 1} className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-1 text-[8px] text-white/55 disabled:opacity-25"><Trash2 size={10} />删除此摄影机点</button>
  </section>
}

export default function SpatialPrevisPanel({ state, onChange, onSave, onClose }: Props) {
  const [timeSec, setTimeSec] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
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
  const recorderRef = useRef<MediaRecorder | null>(null)
  const recordingStreamRef = useRef<MediaStream | null>(null)
  const recordingChunksRef = useRef<Blob[]>([])
  const recordingRef = useRef(false)
  const timeRef = useRef(0)
  const stopRecordingRef = useRef<() => void>(() => {})
  const dragSelection = useRef<SpatialSelection>(null)
  const dragPlane = useMemo(() => new Plane(new Vector3(0, 1, 0), 0), [])
  const sampledActorFrame = sampleTrack(state.actor.keyframes, timeSec)
  const actorRoute = useMemo(() => buildActorRoute(state.actor.keyframes), [state.actor.keyframes])
  const actorFrame = { ...sampledActorFrame, position: sampleActorRoute(actorRoute, timeSec) }
  const actorAction = sampleActorAction(state.actor.keyframes, timeSec, sampleActorRouteDistance(actorRoute, timeSec))
  const cameraFrame = sampleFollowCameraFrame(state, timeSec, actorFrame.position)
  const actorPoints = useMemo(() => actorRoute.segments.flatMap((segment, index) => index ? segment.points.slice(1).map(vec) : segment.points.map(vec)), [actorRoute])
  const cameraPoints = useMemo(() => state.camera.keyframes.map((frame) => vec(frame.position)), [state.camera.keyframes])
  const restorePreviewRenderer = () => {
    const renderer = previewRendererRef.current
    const original = originalPreviewSizeRef.current
    if (!renderer || !original) return
    renderer.setPixelRatio(original.pixelRatio)
    renderer.setSize(original.width, original.height, false)
    originalPreviewSizeRef.current = null
  }
  const stopRecording = () => {
    if (!recordingRef.current) return
    recordingRef.current = false
    setIsRecording(false)
    setIsPlaying(false)
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop()
  }
  stopRecordingRef.current = stopRecording
  const startRecording = () => {
    const renderer = previewRendererRef.current
    const canvas = renderer?.domElement as (HTMLCanvasElement & { captureStream?: (frameRate?: number) => MediaStream }) | undefined
    if (!renderer || !canvas?.captureStream || typeof MediaRecorder === 'undefined') {
      setRecordingError('当前浏览器不支持导出白模视频。请使用最新版 Chrome 或 Edge。')
      return
    }
    const format = getSpatialPreviewVideoFormat((mimeType) => MediaRecorder.isTypeSupported(mimeType))
    if (!format) {
      setRecordingError('当前浏览器没有可用的视频编码器。')
      return
    }

    setRecordingError(null)
    if (previewVideoUrl) URL.revokeObjectURL(previewVideoUrl)
    setPreviewVideoUrl(null)
    const currentSize = renderer.getSize(new Vector2())
    originalPreviewSizeRef.current = { width: currentSize.x, height: currentSize.y, pixelRatio: renderer.getPixelRatio() }
    try {
      renderer.setPixelRatio(1)
      renderer.setSize(SPATIAL_PREVIEW_VIDEO.width, SPATIAL_PREVIEW_VIDEO.height, false)
      const stream = canvas.captureStream(SPATIAL_PREVIEW_VIDEO.framesPerSecond)
      recordingStreamRef.current = stream
      recordingChunksRef.current = []
      const recorder = new MediaRecorder(stream, { mimeType: format.mimeType, videoBitsPerSecond: 5_000_000 })
      recorderRef.current = recorder
      recorder.ondataavailable = (event) => { if (event.data.size > 0) recordingChunksRef.current.push(event.data) }
      recorder.onerror = () => {
        recordingRef.current = false
        setIsRecording(false)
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
      recordingRef.current = true
      setIsRecording(true)
      timeRef.current = 0
      setTimeSec(0)
      setIsPlaying(true)
    } catch {
      restorePreviewRenderer()
      recordingStreamRef.current?.getTracks().forEach((track) => track.stop())
      recordingStreamRef.current = null
      setRecordingError('无法启动视频导出。请关闭其他高负载页面后重试。')
    }
  }
  const selectPoint = (track: DragKind, keyframeId: string, selectedTime?: number) => {
    const frame = track === 'actor'
      ? state.actor.keyframes.find((point) => point.id === keyframeId)
      : state.camera.keyframes.find((point) => point.id === keyframeId)
    if (!frame) return
    setSelection({ track, keyframeId })
    setTimeSec(selectedTime ?? frame.timeSec)
  }
  const addPoint = (track: DragKind) => {
    const id = crypto.randomUUID()
    onChange(track === 'actor'
      ? insertActorKeyframe(state, id, timeSec)
      : insertCameraKeyframe(state, id, timeSec))
    setSelection({ track, keyframeId: id })
  }
  const removePoint = (track: DragKind) => {
    if (selection?.track !== track) return
    const frames = track === 'actor' ? state.actor.keyframes : state.camera.keyframes
    if (frames.length <= 1) return
    const selected = frames.find((frame) => frame.id === selection.keyframeId)
    if (!selected) return
    const remaining = frames.filter((frame) => frame.id !== selected.id)
    const next = remaining.reduce((closest, frame) => Math.abs(frame.timeSec - selected.timeSec) < Math.abs(closest.timeSec - selected.timeSec) ? frame : closest)
    onChange(track === 'actor'
      ? removeActorKeyframe(state, selected.id)
      : removeCameraKeyframe(state, selected.id))
    setSelection({ track, keyframeId: next.id })
    setTimeSec(next.timeSec)
  }
  const placePoint = (position: SpatialVec3) => {
    if (!placementMode) return
    const frames = placementMode === 'actor' ? state.actor.keyframes : state.camera.keyframes
    const time = suggestKeyframeTime(frames, state.durationSec, timeSec)
    const id = crypto.randomUUID()
    const x = Math.max(-4.45, Math.min(4.45, position.x))
    const z = Math.max(-3, Math.min(2.9, position.z))
    if (placementMode === 'actor') {
      const inserted = insertActorKeyframe(state, id, time)
      onChange(moveActorKeyframeOnFloor(inserted, id, x, z))
    } else {
      const inserted = insertCameraKeyframe(state, id, time)
      onChange(moveCameraKeyframeOnFloor(inserted, id, x, z))
    }
    setSelection({ track: placementMode, keyframeId: id })
    setTimeSec(time)
  }
  const handleDragStart = (track: DragKind, keyframeId: string, event: DragEvent) => {
    event.stopPropagation()
    selectPoint(track, keyframeId)
    dragSelection.current = { track, keyframeId }
    setIsDragging(true)
    const target = event.target as EventTarget & { setPointerCapture?: (pointerId: number) => void }
    target.setPointerCapture?.(event.pointerId)
  }
  const handleDragMove = (event: DragEvent) => {
    const point = event.ray.intersectPlane(dragPlane, new Vector3())
    const selected = dragSelection.current
    if (!point || !selected) return
    const x = Math.max(-4.45, Math.min(4.45, point.x))
    const z = Math.max(-3, Math.min(2.9, point.z))
    onChange(selected.track === 'actor'
      ? moveActorKeyframeOnFloor(state, selected.keyframeId, x, z)
      : moveCameraKeyframeOnFloor(state, selected.keyframeId, x, z))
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
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-white/[0.08] px-4 py-3 md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-cyan-100/15 bg-cyan-200/[0.08] text-cyan-100"><Clapperboard size={17} /></div>
          <div className="min-w-0">
            <div className="flex items-center gap-2"><h2 className="text-sm font-semibold tracking-wide">空间预演</h2><span className="rounded-full border border-white/10 px-2 py-0.5 text-[9px] text-white/40">白模导演台</span></div>
            <p className="mt-0.5 truncate text-[10px] text-white/40">角色走位与摄影机轨迹共享时间轴 · 当前为手工布景示意，不是图像自动重建</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={onSave} className="h-9 rounded-lg border border-cyan-100/20 bg-cyan-100/[0.08] px-3 text-[11px] font-medium text-cyan-50 transition hover:bg-cyan-100/[0.14]">保存预演</button>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg text-white/55 transition hover:bg-white/[0.07] hover:text-white" style={{ backgroundColor: 'transparent', color: 'rgba(255,255,255,.62)', border: 0 }} aria-label="关闭空间预演"><X size={17} /></button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-auto p-3 md:grid-cols-[minmax(0,1.65fr)_minmax(300px,.9fr)] md:p-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,.82fr)]">
        <section ref={setDirectorEventSource} className={`relative min-h-[360px] ${placementMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'} overflow-hidden rounded-xl border border-white/[0.09] bg-[#1b2025] md:min-h-0`} aria-label="三维导演台">
          <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-black/10 bg-white/90 px-2.5 py-1.5 text-[10px] font-medium text-slate-800 shadow-sm"><Crosshair size={12} /> 三维导演台 <span className="text-slate-500">· 拖拽旋转 / 滚轮缩放</span></div>
          <div className="absolute bottom-3 left-3 z-10 flex gap-2 text-[9px] text-white/70"><span className="rounded-md border border-cyan-200/20 bg-black/45 px-2 py-1">人物轨迹 · {state.actor.keyframes.length} 点</span><span className="rounded-md border border-amber-200/20 bg-black/45 px-2 py-1">摄影机轨迹 · {state.camera.keyframes.length} 点</span></div>
          <div className="absolute bottom-3 right-3 z-10 flex gap-1.5">
            {(['actor', 'camera'] as const).map((track) => <button key={track} type="button" aria-pressed={placementMode === track} onClick={() => { setIsPlaying(false); setPlacementMode(placementMode === track ? null : track) }} className={`rounded-md border px-2.5 py-1.5 text-[10px] font-medium shadow-sm transition ${placementMode === track ? track === 'actor' ? 'border-cyan-200 bg-cyan-100 text-slate-900' : 'border-amber-200 bg-amber-100 text-slate-900' : 'border-white/15 bg-black/55 text-white/85 hover:bg-black/75'}`}>{track === 'actor' ? '+ 人物点' : '+ 机位点'}</button>)}
          </div>
          {placementMode ? <div className="absolute left-1/2 top-3 z-10 -translate-x-1/2 rounded-md border border-white/15 bg-black/65 px-3 py-1.5 text-[10px] text-white/85">点击场景放置{placementMode === 'actor' ? '人物路径点' : '摄影机路径点'} · 当前时间相同则自动选最近空档</div> : null}
          {directorEventSource ? <Canvas eventSource={directorEventSource} shadows dpr={[1, 1.6]} camera={{ position: [10, 8, 10], fov: 42 }}>
            <color attach="background" args={['#22282e']} />
            <StudioRoom
              actor={actorFrame}
              action={actorAction.action}
              actionProgress={actorAction.progress}
              actionPhase={actorAction.phase}
              actionTransition={actorAction.transition}
              cameraPosition={cameraFrame.position}
              cameraTarget={cameraFrame.target}
              onPlacePoint={placementMode ? placePoint : undefined}
            />
            <Line points={actorPoints} color="#20c6c6" lineWidth={2.6} />
            <Line points={cameraPoints} color="#e7b94e" lineWidth={2.4} />
            {state.actor.keyframes.map((frame) => <TrackPointMarker key={`actor-${frame.id}`} track="actor" id={frame.id} position={sampleActorRoute(actorRoute, frame.timeSec)} selected={selection?.track === 'actor' && selection.keyframeId === frame.id} onSelect={selectPoint} onDragStart={handleDragStart} onDragMove={handleDragMove} onDragEnd={handleDragEnd} />)}
            {state.camera.keyframes.map((frame) => <TrackPointMarker key={`camera-${frame.id}`} track="camera" id={frame.id} position={frame.position} selected={selection?.track === 'camera' && selection.keyframeId === frame.id} onSelect={selectPoint} onDragStart={handleDragStart} onDragMove={handleDragMove} onDragEnd={handleDragEnd} />)}
            <OrbitControls makeDefault enabled={!isDragging} target={[0, 0.6, 0]} minDistance={4} maxDistance={22} maxPolarAngle={Math.PI / 2.05} />
          </Canvas> : null}
        </section>

        <aside className="grid min-h-fit grid-rows-[auto_minmax(220px,1fr)] gap-3 md:min-h-0">
          <section ref={setPreviewEventSource} className="relative aspect-video min-h-0 overflow-hidden rounded-xl border border-white/[0.09] bg-[#1c2024]" aria-label="摄影机内画面">
            <div className="absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-black/10 bg-white/90 px-2.5 py-1.5 text-[10px] font-medium text-slate-800"><Camera size={12} /> 摄影机内画面 <span className="text-slate-500">{Math.round(cameraFrame.focalLengthMm)}mm</span></div>
            {previewEventSource ? <Canvas eventSource={previewEventSource} dpr={[1, 1.5]} camera={{ position: vec(cameraFrame.position), fov: 45 }} onCreated={({ gl }) => { previewRendererRef.current = gl }}>
              <color attach="background" args={['#dddcd6']} />
              <CameraPreviewRig position={cameraFrame.position} target={cameraFrame.target} focalLengthMm={cameraFrame.focalLengthMm} />
              <StudioRoom actor={actorFrame} action={actorAction.action} actionProgress={actorAction.progress} actionPhase={actorAction.phase} actionTransition={actorAction.transition} showCamera={false} showGuides={false} />
            </Canvas> : null}
          </section>

          <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-white/[0.09] bg-[#171b20]">
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-3.5 py-2.5">
              <div><h3 className="text-[11px] font-semibold text-white/85">走位与机位</h3><p className="mt-0.5 text-[9px] text-white/38">时间 {timeSec.toFixed(1)}s / {state.durationSec}s</p></div>
              <label className="flex items-center gap-2 text-[9px] text-white/55">时长
                <select value={state.durationSec} onChange={(event) => onChange(resizeSpatialPrevisDuration(state, Number(event.target.value)))} className="h-7 rounded-md border border-white/10 bg-[#22272d] px-2 text-white/80 outline-none">
                  {[12, 20, 30].map((duration) => <option key={duration} value={duration}>{duration}s</option>)}
                </select>
              </label>
            </div>
            <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3">
              <KeyframeTrack track="actor" label="人物走位" color="#22c7c7" keyframes={state.actor.keyframes} duration={state.durationSec} selection={selection} time={timeSec} onSelect={(id, time) => selectPoint('actor', id, time)} onAdd={() => addPoint('actor')} onRemove={() => removePoint('actor')} />
              <KeyframeTrack track="camera" label="摄影机" color="#e7b94e" keyframes={state.camera.keyframes} duration={state.durationSec} selection={selection} time={timeSec} onSelect={(id, time) => selectPoint('camera', id, time)} onAdd={() => addPoint('camera')} onRemove={() => removePoint('camera')} />
              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
                <SpatialPointInspector
                  selection={selection}
                  state={state}
                  onChange={onChange}
                  onDelete={() => {
                    if (!selection) return
                    onChange(selection.track === 'actor'
                      ? removeActorKeyframe(state, selection.keyframeId)
                      : removeCameraKeyframe(state, selection.keyframeId))
                    setSelection(null)
                  }}
                />
                <div data-spatial-hint="true" className="rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-2 text-[10px] leading-5 text-white/58" aria-live="polite">
                  {isDragging ? '拖动中 · 仅调整已选轨迹点的 X/Z 位置' : placementMode ? '点击导演台地面，按当前时间新增独立路径点' : '可添加任意数量的路径点；点选或拖动独立点位，在检查器精确编辑'}
                </div>
                <SpatialDirectorAgent state={state} onApply={onChange} />
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsPlaying((playing) => !playing)}
                  aria-label={isPlaying ? '暂停预演' : '播放预演'}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-white/10 bg-white/[0.04] text-white/65 transition hover:bg-white/[0.09] hover:text-white"
                  style={{ backgroundColor: 'rgba(255,255,255,.04)', color: 'rgba(255,255,255,.72)', borderColor: 'rgba(255,255,255,.12)' }}
                >
                  {isPlaying ? <Pause size={12} /> : <Play size={12} />}
                </button>
                <label className="grid min-w-0 flex-1 gap-1 text-[9px] text-white/45">主时间尺
                <input aria-label="主时间尺" type="range" min={0} max={state.durationSec} step={0.1} value={timeSec} onChange={(event) => setTimeSec(Number(event.target.value))} className="w-full accent-cyan-300" />
                </label>
              </div>
            </div>
            <div className="mt-auto space-y-2 border-t border-white/[0.07] px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[9px] leading-4 text-white/45">30 秒以内 · 24fps · 1080p · 不调用模型、不计费</span>
                {isRecording ? (
                  <button type="button" onClick={stopRecording} className="h-7 rounded-md border border-rose-200/25 bg-rose-300/10 px-2.5 text-[9px] font-medium text-rose-100">停止导出 · {timeSec.toFixed(1)}s</button>
                ) : previewVideoUrl ? (
                  <a href={previewVideoUrl} download={`creator-city-whitebox-${SPATIAL_PREVIEW_VIDEO.width}x${SPATIAL_PREVIEW_VIDEO.height}.${previewVideoExtension}`} className="h-7 rounded-md border border-cyan-100/20 bg-cyan-100/[0.08] px-2.5 py-1.5 text-[9px] font-medium text-cyan-50">下载白模参考视频</a>
                ) : (
                  <button type="button" onClick={startRecording} className="h-7 rounded-md border border-cyan-100/20 bg-cyan-100/[0.08] px-2.5 text-[9px] font-medium text-cyan-50 transition hover:bg-cyan-100/[0.14]">导出白模参考视频</button>
                )}
              </div>
              {recordingError ? <p role="alert" className="text-[9px] leading-4 text-rose-200">{recordingError}</p> : null}
              {previewVideoUrl ? <p className="text-[9px] text-emerald-100/70">预演视频已生成，可下载后作为视频模型的参考视频。</p> : null}
            </div>
          </section>
        </aside>
      </div>
    </div>
  )
}
