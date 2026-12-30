export interface Box { min: [number, number, number]; max: [number, number, number]; color: number; }

// x, z are the centre; y is the bottom.
const box = (x: number, z: number, w: number, d: number, h: number, color: number, y = 0): Box =>
  ({ min: [x - w / 2, y, z - d / 2], max: [x + w / 2, y + h, z + d / 2], color });

const WALL = 0x5b6675, CRATE = 0xc98a3d, COVER = 0x8792a3, PLAT = 0x4f7d8c;

export const BOXES: Box[] = [
  box(0, -40, 62, 2, 7, WALL), box(0, 30, 62, 2, 7, WALL),
  box(-30, -5, 2, 68, 7, WALL), box(30, -5, 2, 68, 7, WALL),
  // crates to hop and mantle
  box(-8, 8, 2, 2, 1.0, CRATE), box(-10.2, 8, 2, 2, 2.0, CRATE),
  box(9, 6, 2.4, 2.4, 1.1, CRATE), box(13, 2, 2, 2, 1.0, CRATE),
  // waist-high cover
  box(-5, -4, 6, 0.8, 1.2, COVER), box(7, -10, 5, 0.8, 1.2, COVER),
  box(-14, -16, 0.8, 7, 1.2, COVER), box(0, -20, 8, 0.8, 1.2, COVER),
  // centre pillar and side lanes
  box(0, -10, 2.5, 2.5, 4, WALL), box(-20, 0, 1, 18, 3.5, WALL), box(20, -12, 1, 18, 3.5, WALL),
  // raised platform with steps
  box(22, 14, 10, 8, 2.0, PLAT), box(16.2, 14, 1.6, 8, 1.3, PLAT), box(14.6, 14, 1.6, 8, 0.65, PLAT),
  box(-22, -30, 12, 8, 1.3, PLAT),
];

export interface TargetSpawn { x: number; y: number; z: number; strafe: number; speed: number; }
export const TARGETS: TargetSpawn[] = [
  { x: -3, y: 0, z: -7, strafe: 0, speed: 0 },
  { x: 5, y: 0, z: -15, strafe: 4, speed: 1.5 },
  { x: -10, y: 0, z: -24, strafe: 5, speed: 2.2 },
  { x: 12, y: 0, z: -27, strafe: 0, speed: 0 },
  { x: -24, y: 0, z: -12, strafe: 2.5, speed: 1.8 },
  { x: 25, y: 0, z: -20, strafe: 0, speed: 0 },
  { x: 22, y: 2, z: 14, strafe: 3, speed: 1.2 },
  { x: -22, y: 1.3, z: -30, strafe: 4, speed: 2.8 },
  { x: 0, y: 0, z: -34, strafe: 12, speed: 3.5 },
];

export const SPAWNS: [number, number][] = [
  [0, 25], [-25, -36], [25, -35], [-25, 24], [25, 24], [-25, -8], [26, -12], [0, -36], [12, 22], [-12, -36],
];
