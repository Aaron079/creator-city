'use client'

import { memo } from 'react'
import type { ThreeEvent } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei/core/RoundedBox'
import { Line } from '@react-three/drei/core/Line'
import { Ruler } from 'lucide-react'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { cameraVerticalFovDegrees } from '@/lib/spatial-previs-lite/camera-framing'
import { CHAIRS, DEFAULT_ROOM, ROOM_LIMITS, SOFA, TABLE, normalizeRoomDimensions, type RoomDimensions } from '@/lib/spatial-previs-lite/room-layout'
import type { SpatialCameraKeyframe, SpatialPrevisState, SpatialVec3 } from '@/lib/spatial-previs-lite/state'

type Triplet = [number, number, number]

function Block({ at, size, color = '#ebe9e3', radius, tilt = 0 }: {
  at: Triplet; size: Triplet; color?: string; radius?: number; tilt?: number
}) {
  const material = <meshStandardMaterial color={color} roughness={0.84} />
  return radius ? (
    <RoundedBox args={size} position={at} rotation-x={tilt} radius={radius} smoothness={2} bevelSegments={2} castShadow receiveShadow>
      {material}
    </RoundedBox>
  ) : (
    <mesh position={at} castShadow receiveShadow><boxGeometry args={size} />{material}</mesh>
  )
}

function WindowWall({ span, height, high }: { span: number; height: number; high?: boolean }) {
  const sill = high ? height * 0.625 : 0.68
  const top = height - 0.38
  const opening = top - sill
  const paneY = (sill + top) / 2
  const side = span * 0.105
  const gap = high ? 0.64 : 0
  const windowWidth = (span - 2 * side - gap) / (high ? 2 : 1)
  const wall = high ? '#e5e2db' : '#f3f0e8'
  return (
    <group>
      <Block at={[0, sill / 2, 0]} size={[span, sill, 0.2]} color={wall} />
      <Block at={[0, (height + top) / 2, 0]} size={[span, height - top, 0.2]} color={wall} />
      <Block at={[0, 0.065, 0.12]} size={[span, 0.13, 0.04]} color="#d8d4c9" />
      {[-1, 1].map((sign) => <Block key={sign} at={[sign * (span - side) / 2, paneY, 0]} size={[side, opening, 0.2]} color={wall} />)}
      {high && <Block at={[0, paneY, 0]} size={[gap, opening, 0.2]} color={wall} />}
      {(high ? [-(windowWidth + gap) / 2, (windowWidth + gap) / 2] : [0]).map((x) => (
        <group key={x} position={[x, paneY, 0]}>
          <mesh>
            <boxGeometry args={[windowWidth, opening, 0.018]} />
            <meshBasicMaterial color={high ? '#fffdf5' : '#f5fafc'} toneMapped={false} />
          </mesh>
          {(high ? [-1, 1] : [-1, -0.58, 0.58, 1]).map((s) => (
            <Block key={s} at={[s * (windowWidth - 0.065) / 2, 0, 0.046]} size={[0.065, opening, 0.08]} color="#f5f3ec" />
          ))}
          <Block at={[0, opening / 2 - 0.028, 0.046]} size={[windowWidth, 0.056, 0.08]} />
          <Block at={[0, -opening / 2, 0.065]} size={[windowWidth + 0.1, 0.08, 0.28]} color="#dcd7cc" />
        </group>
      ))}
    </group>
  )
}

function Contact({ at, width, depth }: { at: Triplet; width: number; depth: number }) {
  return <mesh position={at} rotation-x={-Math.PI / 2}>
    <planeGeometry args={[width, depth]} />
    <shaderMaterial transparent depthWrite={false}
      vertexShader={`varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`}
      fragmentShader={`varying vec2 vUv;
        void main() {
          vec2 p = abs(vUv * 2.0 - 1.0);
          float edge = 1.0 - smoothstep(0.21, 1.0, length(p * p));
          gl_FragColor = vec4(0.18, 0.14, 0.10, edge * 0.21);
        }`} />
  </mesh>
}

const Furniture = memo(function Furniture() {
  const { x, z, width, seatHeight, frontZ } = SOFA
  return <>
    <group position={[x, 0, z]}>
      <Contact at={[0, 0.002, 0]} width={width + 0.83} depth={1.62} />
      <Block at={[0, (seatHeight - 0.06) / 2, 0]} size={[width - 0.04, seatHeight - 0.3, 0.8]} color="#c9c2b6" radius={0.046} />
      <Block at={[0, 0.54, -0.42]} size={[width - 0.05, 0.84, 0.18]} color="#cdc8bc" radius={0.05} />
      {[-1, 1].map((s) => (
        <group key={s} position={[s * (width / 2 - 0.16), 0, 0]}>
          <Block at={[0, 0.417, 0]} size={[0.32, 0.584, 0.82]} color="#dad6cc" radius={0.067} />
          {[-0.295, 0.295].map((dz) => <Block key={dz} at={[0, 0.064, dz]} size={[0.08, 0.128, 0.08]} color="#90897c" />)}
        </group>
      ))}
      {[-1, 0, 1].map((s) => (
        <group key={s} position={[s * SOFA.cushionSpacing, 0, 0]}>
          <Block at={[0, seatHeight - 0.09, frontZ - z - 0.36]} size={[0.644, 0.18, 0.72]} color="#f2ede3" radius={0.06} />
          <Block at={[0, seatHeight + 0.266, -0.237]} size={[0.645, 0.55, 0.176]} color="#e4ded3" radius={0.082} tilt={-0.14} />
        </group>
      ))}
    </group>
    <group position={[TABLE.x, 0, TABLE.z]}>
      <Contact at={[0, 0.002, 0]} width={1.74} depth={1.74} />
      <mesh position={[0, 0.785, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[TABLE.topRadius, TABLE.topRadius - 0.028, 0.068, 64]} />
        <meshStandardMaterial color="#e8e3d7" roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.405, 0]} castShadow>
        <cylinderGeometry args={[0.08, 0.14, 0.7, 32]} />
        <meshStandardMaterial color="#ada597" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.03, 0]} receiveShadow>
        <cylinderGeometry args={[0.27, 0.37, 0.06, 32]} />
        <meshStandardMaterial color="#c4beb0" />
      </mesh>
    </group>
    {CHAIRS.map(({ x, z }) => (
      <group key={x + ',' + z} position={[x, 0, z]} rotation-y={Math.atan2(TABLE.x - x, TABLE.z - z)}>
        <Contact at={[0, 0.002, 0]} width={0.82} depth={0.83} />
        <Block at={[0, 0.45, 0]} size={[0.45, 0.095, 0.45]} radius={0.038} color="#e8e4db" />
        <Block at={[0, 0.688, -0.215]} size={[0.447, 0.47, 0.074]} radius={0.036} tilt={-0.145} color="#ddd8ce" />
        {[-1, 1].flatMap((i) => [-1, 1].map((j) => (
          <mesh key={i + ',' + j} position={[i * 0.16, 0.205, j * 0.16]} rotation={[j * -0.096, 0, i * 0.096]} castShadow>
            <cylinderGeometry args={[0.024, 0.016, 0.413, 8]} />
            <meshStandardMaterial color="#9d978b" />
          </mesh>
        )))}
      </group>
    ))}
  </>
})

export const WhiteboxRoom = memo(function WhiteboxRoom({ room = DEFAULT_ROOM, showGuides, cameraPath, onPlacePoint }: {
  room?: RoomDimensions; showGuides: boolean; cameraPath?: Triplet[]; onPlacePoint?: (position: SpatialVec3) => void
}) {
  const { width, depth, height } = room
  // The open sides can support equipment outside the set without rescaling the actor or walls.
  let apron = 1.7
  let wing = 0
  for (const [x, , z] of cameraPath ?? []) {
    apron = Math.max(apron, z + 0.65 - depth / 2)
    wing = Math.max(wing, x + 0.65 - width / 2)
  }
  const place = onPlacePoint ? (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > 4 || event.face?.normal.y !== 1) return
    if ((event.nativeEvent.target as Element | null)?.closest('button, input, label, select')) return
    event.stopPropagation()
    onPlacePoint({ x: event.point.x, y: 0, z: event.point.z })
  } : undefined
  return <>
    <hemisphereLight args={['#f7fbff', '#e6dbc8', 1.20]} />
    <directionalLight position={[4.5, 7, 3]} color="#fff1d9" intensity={1.45} castShadow
      shadow-mapSize-width={1024} shadow-mapSize-height={1024} shadow-normalBias={0.015}
      shadow-camera-left={-7} shadow-camera-right={7} shadow-camera-top={7} shadow-camera-bottom={-7} />
    <directionalLight position={[0, 4, -6]} color="#dfedff" intensity={0.64} />
    <pointLight position={[-width / 2 - 0.35, height * 0.73, 0]} color="#f5fcff" intensity={14} distance={8} />
    <pointLight position={[width * 0.18, height * 0.79, -depth / 2 - 0.25]} color="#fff1d8" intensity={13} distance={7} />
    <mesh position={[0, -0.105, 0]} receiveShadow onClick={place}>
      <boxGeometry args={[width, 0.21, depth]} />
      <meshStandardMaterial color="#e9e4da" roughness={0.8} />
    </mesh>
    {showGuides && <mesh position={[wing / 2, -0.105, (depth + apron) / 2]} receiveShadow onClick={place}>
      <boxGeometry args={[width + wing, 0.21, apron]} />
      <meshStandardMaterial color="#dcd8cd" roughness={0.81} />
    </mesh>}
    {showGuides && wing > 0 && <mesh position={[(width + wing) / 2, -0.105, 0]} receiveShadow onClick={place}>
      <boxGeometry args={[wing, 0.21, depth]} />
      <meshStandardMaterial color="#dcd8cd" roughness={0.81} />
    </mesh>}
    <group position={[0, 0, -depth / 2 + 0.1]}><WindowWall span={width} height={height} high /></group>
    <group position={[-width / 2 + 0.1, 0, 0.1]} rotation-y={Math.PI / 2}><WindowWall span={depth - 0.2} height={height} /></group>
    <Furniture />
    {showGuides && <Line points={[[-4.25, 0.006, -2.75], [4.25, 0.006, -2.75], [4.25, 0.006, 2.75], [-4.25, 0.006, 2.75], [-4.25, 0.006, -2.75]]}
      color="#8b8275" transparent opacity={0.46} lineWidth={1} />}
  </>
})

const frustum: Triplet[] = [
  [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, -1],
  [0, 0, 0], [1, -1, -1], [0, 0, 0], [1, 1, -1], [0, 0, 0], [-1, 1, -1],
]

export function CameraFrameGuides({ frame }: { frame: SpatialCameraKeyframe }) {
  const eye = new Vector3().copy(frame.position)
  const aim = new Vector3().copy(frame.target)
  const orientation = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(eye, aim, new Vector3(0, 1, 0)))
  const aspect = 16 / 9
  const halfHeight = Math.tan(cameraVerticalFovDegrees(frame.focalLengthMm, aspect) * Math.PI / 360)
  return <group position={eye} quaternion={orientation} scale={[halfHeight * aspect, halfHeight, 1]}>
    <Line points={frustum} color="#cc8b1c" lineWidth={1.1} transparent opacity={0.62} />
  </group>
}

export function RoomDimensionsControl({ state, onChange }: { state: SpatialPrevisState; onChange: (state: SpatialPrevisState) => void }) {
  const room = state.room ?? DEFAULT_ROOM
  return <details className="absolute right-3 top-3 z-20 cursor-default rounded-lg border border-black/10 bg-white/95 text-[11px] text-slate-800 shadow-sm"
    onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()}>
    <summary className="flex cursor-pointer list-none items-center justify-end gap-1.5 px-2.5 py-1.5 font-medium">
      <Ruler size={13} /> 空间尺寸
    </summary>
    <form className="w-60 space-y-3 p-3 pt-1" key={JSON.stringify(room)} onSubmit={(event) => {
      event.preventDefault()
      event.stopPropagation()
      const data = new FormData(event.currentTarget)
      onChange({ ...state, room: normalizeRoomDimensions({ width: Number(data.get('width')), depth: Number(data.get('depth')), height: Number(data.get('height')) }) })
      event.currentTarget.closest('details')?.removeAttribute('open')
    }}>
      <div className="grid grid-cols-3 gap-2">
        {(['width', 'depth', 'height'] as const).map((key, i) => <label key={key}>
          {['宽', '深', '高'][i]} (m)
          <input type="number" name={key} required step="0.1" min={ROOM_LIMITS[key][0]} max={ROOM_LIMITS[key][1]} defaultValue={room[key]}
            className="mt-1 h-8 w-full rounded-md border border-slate-300 bg-slate-50 px-1.5 text-slate-900" />
        </label>)}
      </div>
      <p className="text-slate-500">按尺寸重建地面、墙和窗。保留家具、表演区和全部点位。</p>
      <button type="submit" className="w-full rounded-md bg-slate-800 py-2 text-white hover:bg-slate-700">应用尺寸</button>
    </form>
  </details>
}
