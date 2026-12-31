export interface Box { min: [number, number, number]; max: [number, number, number]; color: number; climb?: boolean; }

export interface GameMap {
  id: MapId; name: string;
  boxes: Box[]; spawns: [number, number][]; targets: TargetSpawn[];
  goals: [number, number][];                       // extra places bots like to head for
  floor: [x: number, z: number, w: number, d: number, color: number]; sky: number;
  paint?: Paint[];                                 // coloured floor areas, only for looks
  duel?: boolean;                                  // built for two players
  cap: number;                                     // feet can't go higher than this, so nobody perches on a wall
}
export type Paint = [x: number, z: number, w: number, d: number, color: number];
export type MapId = 'courtyard' | 'blockhouse' | 'crown' | 'lanes' | 'high' | 'range';

// x, z are the centre; y is the bottom.
const box = (x: number, z: number, w: number, d: number, h: number, color: number, y = 0): Box =>
  ({ min: [x - w / 2, y, z - d / 2], max: [x + w / 2, y + h, z + d / 2], color });
/** Something bots may walk up onto. */
const climb = (x: number, z: number, w: number, d: number, h: number, color: number): Box => ({ ...box(x, z, w, d, h, color), climb: true });

type Plan = [x: number, z: number, w: number, d: number, h: number, color: number];
// Repeats a quarter of a map around the centre, so every side is equally fair.
const turn4 = (list: Plan[]) => list.flatMap(([x, z, w, d, h, c]) => [box(x, z, w, d, h, c), box(-z, x, d, w, h, c), box(-x, -z, w, d, h, c), box(z, -x, d, w, h, c)]);
const spawn4 = (list: [number, number][]) => list.flatMap(([x, z]): [number, number][] => [[x, z], [-z, x], [-x, -z], [z, -x]]);
const edge = (w: number, d: number, h: number, color: number) => [
  box(0, -d / 2 - 1, w + 4, 2, h, color), box(0, d / 2 + 1, w + 4, 2, h, color), box(-w / 2 - 1, 0, 2, d, h, color), box(w / 2 + 1, 0, 2, d, h, color)];

const WALL = 0x5b6675, CRATE = 0xc98a3d, COVER = 0x8792a3, PLAT = 0x4f7d8c;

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


// ---- Courtyard: a square around one big pillar ----
function courtyard(): GameMap {
  const H = 4.6, SAND = 0xd9b98a, CLAY = 0xb9694a, STONE = 0xa89a86, WOOD = 0x8a5f3a;
  return {
    id: 'courtyard', name: 'Courtyard', sky: 0x9fd0ee, floor: [0, 0, 44, 44, 0xb7a98c], cap: 3.2,
    boxes: [box(0, 0, 5, 5, 6, CLAY), ...turn4([
      [8.5, -8.5, 7, 0.8, H, SAND], [12, -5.5, 0.8, 6.8, H, SAND], [0, -12.5, 6, 1, H, CLAY], [17.5, -15.5, 4, 3, H, CLAY], [18, -1, 2.4, 6, H, STONE],
      [6, -17.5, 1, 5, H, SAND], [21, 9, 2, 1, H, SAND], [13.2, 0.4, 1, 3, H, SAND],
      [-6.5, -4.6, 3, 0.8, 1.2, STONE], [12.5, -14, 2, 2, 1, WOOD]]), ...edge(44, 44, 6, STONE)],
    spawns: spawn4([[20, -19.5], [12, -19.5]]), targets: [], goals: spawn4([[8, -5], [15, -9]]),
  };
}

// ---- Blockhouse: nine rooms with staggered doors. Every room has its own colour, so you always know where you are ----
function blockhouse(): GameMap {
  const H = 4.6, T = 0.6, PALE = 0xd6d2c8, WOOD = 0x8a5f3a, L = 7.5; // L: where the room walls run
  //              left      middle    right
  const COLORS = [0xc9573f, 0xe0a83a, 0x6fa84f, 0x9a6bc4, 0xf0ece0, 0x3f9d96, 0x4a7fc9, 0xd47aa6, 0xa8794a];
  const room = (x: number, z: number) => COLORS[(z < -L ? 0 : z > L ? 6 : 3) + (x < -L ? 0 : x > L ? 2 : 1)];
  const inside = turn4([[3, 0, T, 3.9, H, 0], [-1.7, -15, 5.75, T, H, 0], [15, -13.2, T, 5.75, H, 0], [18, -16.1, 5.3, T, H, 0]])
    .map(b => ({ ...b, color: room((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2) }));
  const floors: Paint[] = [];
  for (const x of [-15, 0, 15]) for (const z of [-15, 0, 15]) floors.push([x, z, 14.4, 14.4, room(x, z)]);
  return {
    id: 'blockhouse', name: 'Blockhouse', sky: 0xb5d3e6, floor: [0, 0, 45, 45, 0x8b8f96], paint: floors, cap: 3.2,
    boxes: [
      // one long wall with three doors, repeated on all four sides of the middle room
      ...turn4([[-21.6, -L, 1.8, T, H, PALE], [-7.5, -L, 19.6, T, H, PALE], [7.75, -L, 4.1, T, H, PALE], [17.85, -L, 9.3, T, H, PALE], [5.2, -19, 1.6, 1.6, 1, WOOD]]),
      ...inside, ...edge(45, 45, 6, 0x6f7480)],
    spawns: spawn4([[20.1, -20.1], [-3.4, -20.1]]), targets: [], goals: spawn4([[0, -11], [12, -11]]),
  };
}

// ---- The Crown: a tower you can climb, with a ring of rooms around it ----
function crown(): GameMap {
  const H = 6, STONE = 0x9aa2b5, DARK = 0x6d7488, GOLD = 0xe0a832, WOOD = 0x8a5f3a, T = 0.6;
  const rooms: Plan[] = [
    // the ring wall, with three doors a side
    [-23.8, -11, 3.6, T, H, STONE], [-13.5, -11, 9.6, T, H, STONE], [-1, -11, 9.2, T, H, STONE], [9.2, -11, 3.6, T, H, STONE],
    [16.6, -5.5, T, 6.1, H, STONE], [18.3, -19.3, 6.1, T, H, DARK], [-15.9, -17.1, T, 6.1, H, DARK], [-2.4, -18.1, T, 6.6, H, DARK],
    [7.8, -21, 1.8, 1.8, 1, WOOD], [21.5, -12, 1.6, 1.6, 1.2, WOOD]];
  // one staircase up each side of the tower: eight low steps, then a landing
  const stairs: Box[] = [];
  const side = (x: number, z: number, w: number, d: number, h: number) => stairs.push(climb(x, z, w, d, h, GOLD), climb(-z, x, d, w, h, GOLD), climb(-x, -z, w, d, h, GOLD), climb(z, -x, d, w, h, GOLD));
  for (let i = 0; i < 8; i++) side(3.75 - i * 0.5, -5, 0.5, 2, 0.325 * (i + 1));
  side(-1.25, -5, 1.5, 2, 2.6);
  return {
    id: 'crown', name: 'The Crown', sky: 0xf0c9a0, floor: [0, 0, 51, 51, 0x7f8578], cap: 4.6,
    boxes: [climb(0, 0, 8, 8, 2.6, GOLD), box(0, 0, 2.4, 2.4, 8, DARK), ...stairs, ...turn4(rooms), ...edge(51, 51, 7, DARK)],
    spawns: spawn4([[23, -23], [-6.5, -23], [3, -23]]), targets: [], goals: [[2.8, 2.8], [-2.8, -2.8], ...spawn4([[8, -8], [20, -4]])],
  };
}

// ---- 1v1 maps: the same from both ends, and neither spawn can see the other ----
const turn2 = (list: Plan[]) => list.flatMap(([x, z, w, d, h, c]) => [box(x, z, w, d, h, c), box(-x, -z, w, d, h, c)]);
const spawn2 = (list: [number, number][]) => list.flatMap(([x, z]): [number, number][] => [[x, z], [-x, -z]]);

function lanes(): GameMap {
  const H = 4.6, RED = 0xc9573f, BLUE = 0x4a7fc9, PALE = 0xd6d2c8, WOOD = 0x8a5f3a, STONE = 0xa89a86;
  // left half red, right half blue, so you know which end you're at
  const sides = turn2([[-10, 0, 0.8, 5, H, 0], [-6, -4.2, 0.8, 4.2, H, 0], [-5.4, 4.6, 5, 0.8, H, 0], [-1.4, -6.2, 0.8, 2.4, H, 0]]).map(b => ({ ...b, color: b.min[0] + b.max[0] < 0 ? RED : BLUE }));
  return {
    id: 'lanes', name: 'Three Lanes', duel: true, sky: 0xa9d2ec, floor: [0, 0, 30, 18, 0x9a9d92], cap: 3.2, paint: [[-11.5, 0, 6, 17.6, 0xb98a7c], [11.5, 0, 6, 17.6, 0x7f97b5]],
    boxes: [box(0, 0, 6, 3.4, H, PALE), ...sides, ...turn2([[-2.2, 7.6, 2, 1, 1.2, STONE], [-10.4, 6.4, 1.6, 1.6, 1, WOOD]]), ...edge(30, 18, 6, 0x7b8290)],
    spawns: spawn2([[-13, 0], [-13.5, 7.5], [-13.5, -7.5]]), targets: [], goals: spawn2([[-8, 7], [0, 5.5], [-8, -7]]),
  };
}
function high(): GameMap {
  const H = 5.4, STONE = 0x9aa2b5, DARK = 0x6d7488, TEAL = 0x3f9d96, WOOD = 0x8a5f3a, T = 0.6;
  const stairs: Box[] = [];
  for (let i = 0; i < 6; i++) for (const k of [1, -1]) stairs.push(climb(k * (3.75 - i * 0.5), k * -5, 0.5, 2, 0.325 * (i + 1), TEAL));
  for (const k of [1, -1]) stairs.push(climb(k * -0.25, k * -5, 2, 2, 1.95, TEAL));
  return {
    id: 'high', name: 'High Ground', duel: true, sky: 0xe9cfae, floor: [0, 0, 28, 28, 0x8a8f86], cap: 4,
    boxes: [climb(0, 0, 8, 8, 1.95, TEAL), box(0, 0, 2.4, 2.4, 7, DARK), ...stairs,
      ...turn4([[-8.2, -5, T, 7, H, STONE], [-5.6, -10, 5, T, H, STONE], [9.8, -9.8, 1.8, 1.8, 1, WOOD]]), ...turn2([[8, 3.6, T, 5, H, DARK]]), ...edge(28, 28, 6.4, DARK)],
    spawns: spawn2([[-12, -12], [-12.8, 3], [3, -12.8]]), targets: [], goals: spawn2([[2.8, 2.8], [-6.4, 7], [12, -11]]),
  };
}

// ---- the original test yard, now only the target range ----
const range = (): GameMap => ({
  id: 'range', name: 'Target range', sky: 0x9fc4e8, floor: [0, -5, 60, 70, 0x767d72], cap: 50, targets: TARGETS, goals: [],
  boxes: [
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
],
  spawns: [
  [0, 25], [-25, -36], [25, -35], [-25, 24], [25, 24], [-25, -8], [26, -12], [0, -36], [12, 22], [-12, -36],
],
});

export const MAPS: Record<MapId, GameMap> = { courtyard: courtyard(), blockhouse: blockhouse(), crown: crown(), lanes: lanes(), high: high(), range: range() };
export const MATCH_MAPS: MapId[] = ['courtyard', 'blockhouse', 'crown'];
export const DUEL_MAPS: MapId[] = ['lanes', 'high'];
