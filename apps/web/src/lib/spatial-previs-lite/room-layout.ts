import type { SpatialVec3 } from './state'

const ACTOR_RADIUS = 0.34
const FLOOR = { minX: -4.5, maxX: 4.5, minZ: -3, maxZ: 3 }
const FURNITURE_RECTS = [
  { minX: -4.05, maxX: -1.45, minZ: -1.35, maxZ: 0.18 },
  { minX: 1.18, maxX: 1.68, minZ: -0.98, maxZ: -0.08 },
  { minX: 2.82, maxX: 3.32, minZ: -0.98, maxZ: -0.08 },
  { minX: 1.18, maxX: 1.68, minZ: -2.62, maxZ: -1.72 },
  { minX: 2.82, maxX: 3.32, minZ: -2.62, maxZ: -1.72 },
]
const TABLE = { x: 2.25, z: -1.35, radius: 1.08 }

export function hasActorFurnitureCollision(position: Pick<SpatialVec3, 'x' | 'z'>): boolean {
  return FURNITURE_RECTS.some((rect) =>
    position.x >= rect.minX - ACTOR_RADIUS && position.x <= rect.maxX + ACTOR_RADIUS &&
    position.z >= rect.minZ - ACTOR_RADIUS && position.z <= rect.maxZ + ACTOR_RADIUS,
  ) || Math.hypot(position.x - TABLE.x, position.z - TABLE.z) < TABLE.radius + ACTOR_RADIUS
}

export function isActorPositionClear(position: Pick<SpatialVec3, 'x' | 'z'>): boolean {
  if (position.x < FLOOR.minX + ACTOR_RADIUS || position.x > FLOOR.maxX - ACTOR_RADIUS) return false
  if (position.z < FLOOR.minZ + ACTOR_RADIUS || position.z > FLOOR.maxZ - ACTOR_RADIUS) return false
  return !hasActorFurnitureCollision(position)
}

export function resolveActorPosition(position: SpatialVec3): SpatialVec3 {
  if (isActorPositionClear(position)) return position
  const clamped = {
    x: Math.max(FLOOR.minX + ACTOR_RADIUS, Math.min(FLOOR.maxX - ACTOR_RADIUS, position.x)),
    z: Math.max(FLOOR.minZ + ACTOR_RADIUS, Math.min(FLOOR.maxZ - ACTOR_RADIUS, position.z)),
  }
  if (isActorPositionClear(clamped)) return { ...clamped, y: position.y }

  for (let radius = 0.05; radius <= 6; radius += 0.05) {
    for (let step = 0; step < 64; step += 1) {
      const angle = (step / 64) * Math.PI * 2
      const candidate = { x: clamped.x + Math.cos(angle) * radius, z: clamped.z + Math.sin(angle) * radius }
      if (isActorPositionClear(candidate)) return { ...candidate, y: position.y }
    }
  }
  return { x: 0, y: position.y, z: 1 }
}
