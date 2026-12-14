'use client'

import { memo } from 'react'
import { RoundedBox } from '@react-three/drei/core/RoundedBox'
import type { SpatialCameraKeyframe, SpatialVec3 } from '@/lib/spatial-previs-lite/state'

const brass = '#e4b44e'
const bronze = '#92632c'
const graphite = '#353328'
const steel = '#d7c69e'
type Triplet = [number, number, number]

function Part({ at, size, color = brass, radius }: { at: Triplet; size: Triplet; color?: string; radius?: number }) {
  const finish = <meshStandardMaterial color={color} metalness={0.26} roughness={0.42} />
  if (radius) return <RoundedBox position={at} args={size} radius={radius} smoothness={2} bevelSegments={1} castShadow>{finish}</RoundedBox>
  return <mesh position={at} castShadow><boxGeometry args={size} />{finish}</mesh>
}

function Post({ at, radius, length, color = brass }: { at: Triplet; radius: number; length: number; color?: string }) {
  return <mesh position={at} scale={[radius, length, radius]} castShadow>
    <cylinderGeometry args={[1, 1, 1, 24]} />
    <meshStandardMaterial color={color} metalness={0.29} roughness={0.38} />
  </mesh>
}

const CameraHead = memo(function CameraHead() {
  return <>
    <Part at={[0, 0, -0.054]} size={[0.328, 0.296, 0.43]} radius={0.024} />
    <Part at={[0, -0.012, -0.312]} size={[0.28, 0.26, 0.098]} radius={0.018} color={bronze} />
    <Part at={[0, 0.232, -0.036]} size={[0.076, 0.055, 0.331]} radius={0.016} />
    {[-0.15, 0.061].map((z) => <Part key={z} at={[0, 0.18, z]} size={[0.054, 0.082, 0.049]} color={bronze} />)}
    <group position={[0.212, 0.182, -0.085]} rotation={[-0.28, -0.2, 0]}>
      <Part at={[0, 0, 0]} size={[0.222, 0.144, 0.042]} radius={0.014} color={bronze} />
      <Part at={[0, 0, -0.023]} size={[0.19, 0.111, 0.007]} color="#294248" />
    </group>
    {[-1, 1].map((sign) => <group key={sign}>
      <Part at={[0.169 * sign, 0, -0.11]} size={[0.018, 0.169, 0.194]} color={bronze} />
      {[-1, 0, 1].map((i) => <Part key={i} at={[0.18 * sign, 0.034 * i, -0.11]} size={[0.006, 0.014, 0.145]} color={graphite} />)}
    </group>)}
    <group rotation-x={Math.PI / 2}>
      <Post at={[0, 0.3, 0]} radius={0.111} length={0.292} color={bronze} />
      <Post at={[0, 0.195, 0]} radius={0.123} length={0.054} color={steel} />
      <Post at={[0, 0.26, 0]} radius={0.131} length={0.069} />
      <Post at={[0, 0.354, 0]} radius={0.124} length={0.074} />
      <Post at={[0, 0.438, 0]} radius={0.148} length={0.064} />
      <Post at={[0, 0.471, 0]} radius={0.127} length={0.009} color={graphite} />
      <mesh position={[0, 0.478, 0]}>
        <cylinderGeometry args={[0.105, 0.105, 0.012, 32]} />
        <meshStandardMaterial color="#48777c" emissive="#163841" metalness={0.3} roughness={0.12} />
      </mesh>
    </group>
  </>
})

type MarkerProps = {
  position: SpatialVec3
  target: SpatialVec3
  moveId?: SpatialCameraKeyframe['moveId']
  track?: [SpatialVec3, SpatialVec3]
}

export function CameraMarker({ position, target, moveId, track }: MarkerProps) {
  const dx = target.x - position.x
  const dz = target.z - position.z
  const yaw = Math.atan2(dx, dz)
  const pitch = Math.atan2(position.y - target.y, Math.hypot(dx, dz))
  const scale = Math.min(1, Math.max(0.05, position.y / 0.72))
  const mast = Math.max(0, position.y - 0.25 * scale)
  const onRails = moveId === 'push-in' || moveId === 'pull-out' || moveId === 'truck' || moveId === 'dolly-zoom'
  const onWheels = onRails || moveId === 'follow' || moveId === 'orbit'
  const lift = moveId === 'raise' || moveId === 'lower'
  const travelX = track ? track[1].x - track[0].x : 0
  const travelZ = track ? track[1].z - track[0].z : 0
  const travel = Math.hypot(travelX, travelZ)
  const bearing = onRails && travel > 0.001 ? Math.atan2(travelX, travelZ) : yaw + (moveId === 'truck' ? Math.PI / 2 : 0)
  const railCenter = track ? { x: track[0].x + travelX / 2, z: track[0].z + travelZ / 2 } : position

  return <>
    <group position={[position.x, position.y, position.z]} rotation={[pitch, yaw, 0, 'YXZ']} scale={scale}>
      <CameraHead />
    </group>
    {!onWheels && <mesh position={[position.x, -0.012, position.z]} receiveShadow>
      <cylinderGeometry args={[0.46 * scale, 0.47 * scale, 0.03, 40]} />
      <meshStandardMaterial color="#b8a079" roughness={0.74} />
    </mesh>}
    <Post at={[position.x, mast + 0.06 * scale, position.z]} radius={0.08 * scale} length={0.14 * scale} />
    <group position={[position.x, 0, position.z]} rotation-y={bearing} scale={[scale, mast, scale]}>
      <Post at={[0, 0.96, 0]} radius={0.115} length={0.08} color={bronze} />
      <Post at={[0, 0.6, 0]} radius={lift ? 0.062 : 0.041} length={0.7} color={steel} />
      <Post at={[0, 0.43, 0]} radius={lift ? 0.098 : 0.064} length={0.62} />
      <Post at={[0, 0.725, 0]} radius={lift ? 0.112 : 0.078} length={0.047} color={bronze} />
      {!onWheels && [0, 1, 2].map((i) => (
        <group key={i} rotation-y={i * Math.PI * 2 / 3}>
          <group rotation-x={-0.626} position={[0, 0.27, 0.195]}>
            <Post at={[0, 0, 0]} radius={0.029} length={0.617} />
          </group>
          <Post at={[0, 0.015, 0.38]} radius={0.056} length={0.03} color={bronze} />
        </group>
      ))}
    </group>
    {onRails && <group position={[railCenter.x, 0, railCenter.z]} rotation-y={bearing} scale={[scale, scale, 1]}>
      {[-1, 1].map((i) => <Part key={i} at={[0.22 * i, 0.021, 0]} size={[0.06, 0.042, travel + 1.18]} color={steel} />)}
    </group>}
    {onWheels && <group position={[position.x, onRails ? 0.042 * scale : 0, position.z]} rotation-y={bearing} scale={scale}>
      <Part at={[0, 0.158, 0]} size={[0.54, 0.072, 0.685]} radius={0.023} />
      <Post at={[0, 0.25, 0]} radius={0.13} length={0.135} color={bronze} />
      {[-1, 1].flatMap((i) => [-1, 1].map((j) => (
        <group key={i + ',' + j} position={[i * 0.22, 0.071, j * 0.251]} rotation-z={Math.PI / 2}>
          <Post at={[0, 0, 0]} radius={0.071} length={0.062} color={graphite} />
          <Post at={[0, 0, 0]} radius={0.041} length={0.074} />
        </group>
      )))}
    </group>}
  </>
}
