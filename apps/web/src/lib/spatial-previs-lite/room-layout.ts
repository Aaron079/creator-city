import type { SpatialVec3 } from './state'

export const DEFAULT_ROOM = { width: 10, depth: 7, height: 3.6 }
export type RoomDimensions = typeof DEFAULT_ROOM
export const ROOM_LIMITS = { width: [9, 16], depth: [6, 12], height: [2.7, 5] } as const

export function normalizeRoomDimensions(room: Record<string, unknown>): RoomDimensions {
  function dimension(key: keyof RoomDimensions) {
    const value = room[key]
    const [min, max] = ROOM_LIMITS[key]
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : DEFAULT_ROOM[key]
  }
  return { width: dimension('width'), depth: dimension('depth'), height: dimension('height') }
}

// Keep the metre-scale acting area and furniture fixed when resizing the architectural shell.
export const SOFA = { x: -2.75, z: -0.7, width: 2.6, cushionSpacing: 0.651, seatHeight: 0.437, frontZ: -0.3 }
export const TABLE = { x: 2.25, z: -1.35, radius: 1.08, topRadius: 0.72 }
export const CHAIRS = [-1, 1].flatMap((x) => [-1, 1].map((z) => ({ x: TABLE.x + x * 0.82, z: TABLE.z + z * 0.82 })))

const ACTOR_RADIUS = 0.65
const FLOOR = { minX: -4.5, maxX: 4.5, minZ: -3, maxZ: 3 }
const FURNITURE_RECTS = [
  { minX: SOFA.x - SOFA.width / 2, maxX: SOFA.x + SOFA.width / 2, minZ: SOFA.z - 0.65, maxZ: SOFA.frontZ + 0.48 },
  ...CHAIRS.map(({ x, z }) => ({ minX: x - 0.25, maxX: x + 0.25, minZ: z - 0.45, maxZ: z + 0.45 })),
]
export const ACTOR_SOFA_SEAT_POSITION = { x: SOFA.x, y: 0, z: 0.1 }

export const SOFA_SEATS = [-1, 0, 1].map(side => ({ ...ACTOR_SOFA_SEAT_POSITION, x: SOFA.x + side * SOFA.cushionSpacing }))

export function hasActorFurnitureCollision(position: Pick<SpatialVec3, 'x' | 'z'>): boolean {
  return FURNITURE_RECTS.some((rect) =>
    position.x >= rect.minX - ACTOR_RADIUS && position.x <= rect.maxX + ACTOR_RADIUS &&
    position.z >= rect.minZ - ACTOR_RADIUS && position.z <= rect.maxZ + ACTOR_RADIUS,
  ) || Math.hypot(position.x - TABLE.x, position.z - TABLE.z) < TABLE.radius + ACTOR_RADIUS
}

export function isActorSeatPosition(position: Pick<SpatialVec3, 'x' | 'z'>): boolean {
  return position.x >= -3.45 && position.x <= -2.05 && position.z >= 0.06 && position.z <= 0.14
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
