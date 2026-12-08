'use client'

import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei/core/Line'
import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import { Camera, Clapperboard, Crosshair, Pause, Play, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Plane, Vector3, type Group, type PerspectiveCamera } from 'three'
import type { ThreeEvent } from '@react-three/fiber'
import { cameraVerticalFovDegrees } from '@/lib/spatial-previs-lite/camera-framing'
import { buildActorRoute, sampleActorRoute } from '@/lib/spatial-previs-lite/actor-routing'
import type { SpatialActorKeyframe, SpatialPrevisState, SpatialVec3 } from '@/lib/spatial-previs-lite/state'
import { resizeSpatialPrevisDuration, sampleTrack } from '@/lib/spatial-previs-lite/state'
import { insertActorKeyframe, insertCameraKeyframe, moveActorKeyframeOnFloor, moveCameraKeyframeOnFloor, patchActorKeyframe, patchCameraKeyframe, removeActorKeyframe, removeCameraKeyframe } from '@/lib/spatial-previs-lite/editing'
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

function StudioRoom({ actor, showCamera = true, showGuides = true, cameraPosition, cameraTarget }: {
  actor: SpatialActorKeyframe
  showCamera?: boolean
  showGuides?: boolean
  cameraPosition?: SpatialVec3
  cameraTarget?: SpatialVec3
}) {
  return (
    <>
      <ambientLight intensity={0.65} />
      <hemisphereLight args={['#ffffff', '#a89e8d', 0.72]} />
      <directionalLight position={[-3, 8, 5]} intensity={1.7} castShadow shadow-mapSize-width={1536} shadow-mapSize-height={1536} shadow-camera-left={-8} shadow-camera-right={8} shadow-camera-top={8} shadow-camera-bottom={-8} />
      <pointLight position={[-2.5, 2.8, -2.5]} color="#fff2d8" intensity={0.55} distance={8} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 0]} receiveShadow>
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
      <group position={[-2.75, 0, -0.7]}>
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
      <Character frame={actor} />
    </>
  )
}

function Character({ frame }: { frame: SpatialActorKeyframe }) {
  const position = frame.position
  return (
    <group position={vec(position)} rotation={[0, frame.headingDeg * (Math.PI / 180), 0]}>
      <mesh position={[0, 1.34, 0]} castShadow>
        <capsuleGeometry args={[0.2, 0.58, 8, 16]} />
        <meshStandardMaterial color="#344c50" roughness={0.72} metalness={0.08} />
      </mesh>
      <mesh position={[0, 0.94, 0]} scale={[0.84, 0.46, 0.72]} castShadow>
        <sphereGeometry args={[0.22, 24, 16]} />
        <meshStandardMaterial color="#273b40" roughness={0.76} />
      </mesh>
      <mesh position={[0, 1.78, 0]}>
        <cylinderGeometry args={[0.065, 0.075, 0.16, 20]} />
        <meshStandardMaterial color="#b99a7b" roughness={0.7} />
      </mesh>
      <mesh position={[0, 2.02, 0]} castShadow>
        <sphereGeometry args={[0.17, 28, 20]} />
        <meshStandardMaterial color="#bea68d" roughness={0.77} />
      </mesh>
      <mesh position={[0, 1.99, 0.15]} scale={[0.78, 0.4, 0.18]}>
        <sphereGeometry args={[0.07, 20, 12]} />
        <meshStandardMaterial color="#786b5f" roughness={0.66} />
      </mesh>
      <mesh position={[0, 1.9, 0.08]}>
        <boxGeometry args={[0.055, 0.1, 0.09]} />
        <meshStandardMaterial color="#bea68d" roughness={0.75} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * 0.25, 1.44, 0]} rotation={[0, 0, side * -0.14]} castShadow>
            <capsuleGeometry args={[0.075, 0.34, 7, 12]} />
            <meshStandardMaterial color="#344c50" roughness={0.7} />
          </mesh>
          <mesh position={[side * 0.3, 1.12, 0.01]} castShadow>
            <sphereGeometry args={[0.075, 16, 12]} />
            <meshStandardMaterial color="#bea68d" roughness={0.72} />
          </mesh>
          <mesh position={[side * 0.31, 0.94, 0.01]} rotation={[0, 0, side * -0.06]} castShadow>
            <capsuleGeometry args={[0.055, 0.28, 6, 10]} />
            <meshStandardMaterial color="#b99a7b" roughness={0.76} />
          </mesh>
          <mesh position={[side * 0.12, 0.64, 0]} castShadow>
            <sphereGeometry args={[0.085, 18, 14]} />
            <meshStandardMaterial color="#263a3e" roughness={0.72} />
          </mesh>
          <mesh position={[side * 0.12, 0.34, 0.015]} castShadow>
            <capsuleGeometry args={[0.082, 0.38, 7, 12]} />
            <meshStandardMaterial color="#344c50" roughness={0.72} />
          </mesh>
          <mesh position={[side * 0.12, 0.08, 0.1]} castShadow>
            <boxGeometry args={[0.18, 0.13, 0.34]} />
            <meshStandardMaterial color="#21282c" roughness={0.7} />
          </mesh>
        </group>
      ))}
    </group>
  )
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

function KeyframeTrack({ track, label, color, keyframes, duration, selection, onSelect, onAdd, time }: {
  track: DragKind
  label: string
  color: string
  keyframes: Array<{ id: string; timeSec: number }>
  duration: number
  selection: SpatialSelection
  onSelect: (id: string, time: number) => void
  onAdd: () => void
  time: number
}) {
  return (
    <div className="grid grid-cols-[88px_1fr] items-center gap-2" data-spatial-track={label}>
      <div className="flex items-center justify-between gap-1"><span className="text-[10px] text-white/55">{label}</span><button type="button" aria-label={`添加${label}关键点`} title="在当前时间添加点位" disabled={keyframes.some((frame) => Math.abs(frame.timeSec - time) < 0.05)} onClick={onAdd} className="grid h-5 w-5 place-items-center rounded text-white/45 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-25"><Plus size={11} /></button></div>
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
    return <section className="space-y-2 rounded-lg border border-cyan-100/15 bg-cyan-100/[0.035] p-2.5" aria-label="人物点位检查器">
      <h4 className="text-[9px] font-semibold text-cyan-50/80">人物点 · {frame.timeSec.toFixed(1)}s</h4>
      {numberInput('人物点时间', frame.timeSec, (timeSec) => onChange(patchActorKeyframe(state, frame.id, { timeSec })))}
      {vectorInputs('人物点位置', frame.position, (position) => onChange(patchActorKeyframe(state, frame.id, { position })))}
      {numberInput('人物点朝向', frame.headingDeg, (headingDeg) => onChange(patchActorKeyframe(state, frame.id, { headingDeg })))}
      <button type="button" onClick={onDelete} disabled={state.actor.keyframes.length <= 1} className="inline-flex items-center gap-1 rounded border border-white/10 px-2 py-1 text-[8px] text-white/55 disabled:opacity-25"><Trash2 size={10} />删除此人物点</button>
    </section>
  }

  const frame = state.camera.keyframes.find((point) => point.id === selection.keyframeId)
  if (!frame) return null
  return <section className="space-y-2 rounded-lg border border-amber-100/15 bg-amber-100/[0.035] p-2.5" aria-label="摄影机点位检查器">
    <h4 className="text-[9px] font-semibold text-amber-50/80">摄影机点 · {frame.timeSec.toFixed(1)}s</h4>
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
  const [isDragging, setIsDragging] = useState(false)
  const [selection, setSelection] = useState<SpatialSelection>(null)
  const dragSelection = useRef<SpatialSelection>(null)
  const dragPlane = useMemo(() => new Plane(new Vector3(0, 1, 0), 0), [])
  const sampledActorFrame = sampleTrack(state.actor.keyframes, timeSec)
  const actorRoute = useMemo(() => buildActorRoute(state.actor.keyframes), [state.actor.keyframes])
  const actorFrame = { ...sampledActorFrame, position: sampleActorRoute(actorRoute, timeSec) }
  const cameraFrame = sampleTrack(state.camera.keyframes, timeSec)
  const actorPoints = useMemo(() => actorRoute.segments.flatMap((segment, index) => index ? segment.points.slice(1).map(vec) : segment.points.map(vec)), [actorRoute])
  const cameraPoints = useMemo(() => state.camera.keyframes.map((frame) => vec(frame.position)), [state.camera.keyframes])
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
    if (!isPlaying) return
    let frameId = 0
    let previousTime = performance.now()
    const tick = (now: number) => {
      const elapsedSec = (now - previousTime) / 1000
      previousTime = now
      setTimeSec((current) => {
        const next = current + elapsedSec
        return next >= state.durationSec ? 0 : next
      })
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
        <section className="relative min-h-[360px] cursor-grab overflow-hidden rounded-xl border border-white/[0.09] bg-[#1b2025] active:cursor-grabbing md:min-h-0" aria-label="三维导演台">
          <div className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-black/10 bg-white/90 px-2.5 py-1.5 text-[10px] font-medium text-slate-800 shadow-sm"><Crosshair size={12} /> 三维导演台 <span className="text-slate-500">· 拖拽旋转 / 滚轮缩放</span></div>
          <div className="absolute bottom-3 left-3 z-10 flex gap-2 text-[9px] text-white/70"><span className="rounded-md border border-cyan-200/20 bg-black/45 px-2 py-1">人物轨迹</span><span className="rounded-md border border-amber-200/20 bg-black/45 px-2 py-1">摄影机轨迹</span></div>
          <Canvas shadows dpr={[1, 1.6]} camera={{ position: [10, 8, 10], fov: 42 }}>
            <color attach="background" args={['#22282e']} />
            <StudioRoom
              actor={actorFrame}
              cameraPosition={cameraFrame.position}
              cameraTarget={cameraFrame.target}
            />
            <Line points={actorPoints} color="#20c6c6" lineWidth={2.6} />
            <Line points={cameraPoints} color="#e7b94e" lineWidth={2.4} />
            {state.actor.keyframes.map((frame) => <TrackPointMarker key={`actor-${frame.id}`} track="actor" id={frame.id} position={sampleActorRoute(actorRoute, frame.timeSec)} selected={selection?.track === 'actor' && selection.keyframeId === frame.id} onSelect={selectPoint} onDragStart={handleDragStart} onDragMove={handleDragMove} onDragEnd={handleDragEnd} />)}
            {state.camera.keyframes.map((frame) => <TrackPointMarker key={`camera-${frame.id}`} track="camera" id={frame.id} position={frame.position} selected={selection?.track === 'camera' && selection.keyframeId === frame.id} onSelect={selectPoint} onDragStart={handleDragStart} onDragMove={handleDragMove} onDragEnd={handleDragEnd} />)}
            <OrbitControls makeDefault enabled={!isDragging} target={[0, 0.6, 0]} minDistance={4} maxDistance={22} maxPolarAngle={Math.PI / 2.05} />
          </Canvas>
        </section>

        <aside className="grid min-h-[360px] grid-rows-[minmax(160px,.9fr)_minmax(220px,1.1fr)] gap-3 md:min-h-0">
          <section className="relative overflow-hidden rounded-xl border border-white/[0.09] bg-[#1c2024]" aria-label="摄影机内画面">
            <div className="absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-black/10 bg-white/90 px-2.5 py-1.5 text-[10px] font-medium text-slate-800"><Camera size={12} /> 摄影机内画面 <span className="text-slate-500">{Math.round(cameraFrame.focalLengthMm)}mm</span></div>
            <Canvas dpr={[1, 1.5]} camera={{ position: vec(cameraFrame.position), fov: 45 }}>
              <color attach="background" args={['#dddcd6']} />
              <CameraPreviewRig position={cameraFrame.position} target={cameraFrame.target} focalLengthMm={cameraFrame.focalLengthMm} />
              <StudioRoom actor={actorFrame} showCamera={false} showGuides={false} />
            </Canvas>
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
              <KeyframeTrack track="actor" label="人物走位" color="#22c7c7" keyframes={state.actor.keyframes} duration={state.durationSec} selection={selection} time={timeSec} onSelect={(id, time) => selectPoint('actor', id, time)} onAdd={() => addPoint('actor')} />
              <KeyframeTrack track="camera" label="摄影机" color="#e7b94e" keyframes={state.camera.keyframes} duration={state.durationSec} selection={selection} time={timeSec} onSelect={(id, time) => selectPoint('camera', id, time)} onAdd={() => addPoint('camera')} />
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
                  {isDragging ? '拖动中 · 仅调整已选轨迹点的 X/Z 位置' : '点击时间线或 3D 点位选中；拖动独立点位，数值检查器可精确编辑'}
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
            <div className="mt-auto border-t border-white/[0.07] px-3 py-2 text-[9px] leading-4 text-white/45">30 秒以内 · 所有修改保存在当前项目预演数据，不触发模型生成或计费。</div>
          </section>
        </aside>
      </div>
    </div>
  )
}
