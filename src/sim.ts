// Pure game simulation: no DOM, no rendering. Input goes in, state and events come out.
// Kept separate so a multiplayer server can run the same code later.
import { BRANCHES, DART, DASH, DOUBLE, ECON, GEAR, gearInfo, gunInfo, LEAN, MATCH, MOVE, NADE, OVERDRIVE, PULSE, SIPHON, TARGET, TICK, VITALS, YAW_PATTERN, type FightId, type GearId, type Gun, type GunId, type Kit, type MoveId, type Skill } from './config';
import { MAPS, type Box, type MapId, type TargetSpawn } from './world';

export type Vec = [number, number, number];
export interface Input {
  forward: number; right: number;
  sprint: boolean; crouch: boolean; crouchPressed: boolean; jumpPressed: boolean;
  fire: boolean; ads: boolean; reloadPressed: boolean; lean: number; // -1 left, 1 right
  swap: number;                    // 0 nothing, 1 or 2 picks that gun, 3 switches
  ability1: boolean; ability2: boolean; // moving and fighting ability, pressed this tick
  gear1: boolean; gear2: boolean;  // held down: throwables go on release
  // Only set for players on other computers. They own their aim, so it is sent whole: yaw, pitch, recoil pitch, recoil yaw.
  aim?: [number, number, number, number];
  seen?: number;                   // the moment (in ticks) of the match that player was looking at when they pressed the button
  shopping: boolean;               // holds off the respawn while the shop is open
}

export const emptyInput = (): Input => ({ forward: 0, right: 0, sprint: false, crouch: false, crouchPressed: false, jumpPressed: false, fire: false, ads: false, reloadPressed: false, lean: 0, swap: 0, ability1: false, ability2: false, gear1: false, gear2: false, shopping: false });

export interface Target { spawn: TargetSpawn; x: number; y: number; z: number; px: number; hp: number; dead: number; t: number; }

export type Hit = 'none' | 'world' | 'body' | 'head';
/** One straight piece of a shot. from = null means it starts at the shooter's muzzle. */
export interface Seg { from: Vec | null; to: Vec; hit: Hit; }
export type Boom = 'frag' | 'sticky' | 'flash' | 'smoke' | 'molotov' | 'hole' | 'impulse' | 'swap';
export type Cause = GunId | GearId;
// `p` is the index of the player who caused the event.
export type Ev = { p: number } & (
  | { type: 'shot'; gun: GunId; segs: Seg[]; echo: boolean }
  | { type: 'hurt'; victim: number; head: boolean; shielded: boolean; decoy: number; drained: boolean }
  | { type: 'kill'; head: boolean; victim: number; with: Cause; points: number }
  | { type: 'boom'; kind: Boom; at: Vec }
  | { type: 'shieldBreak'; victim: number }
  | { type: 'walljump'; n: [number, number] } // n points away from the wall
  | { type: 'land'; speed: number } | { type: 'reload'; gun: GunId }
  | { type: 'jump' | 'double' | 'dash' | 'dart' | 'siphon' | 'overdrive' | 'pulse' | 'slide' | 'mantle' | 'dry' | 'spawn' | 'win' | 'swap' | 'charge' | 'overheat' | 'pin' | 'throw' | 'grapple' | 'place' | 'bouncepad' | 'plate' | 'pickup' | 'catch' });

export type ProjKind = 'nail' | 'sticky' | 'disc' | 'frag' | 'flash' | 'smoke' | 'molotov' | 'hole' | 'impulse' | 'swap' | 'knife';
let nextId = 1;
export interface Proj {
  id: number; kind: ProjKind; owner: number;
  x: number; y: number; z: number; px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  t: number; dist: number; stuck: boolean; back: boolean; done: boolean; hitIds: number[];
}
export interface Zone { kind: 'smoke' | 'fire' | 'hole' | 'pad' | 'wall'; owner: number; x: number; y: number; z: number; r: number; t: number; hp: number; tick: number; box: Box | null; }
interface Echo { t: number; owner: number; o: Vec; d: Vec; gun: GunId; }

const DEG = Math.PI / 180;

export function createPlayer(id: number, name: string, x: number, z: number) {
  return {
    id, name, x, y: 0, z, px: x, py: 0, pz: z,
    vx: 0, vy: 0, vz: 0,
    yaw: Math.atan2(x, z), pitch: 0, recoilPitch: 0, recoilYaw: 0,
    grounded: true, coyote: 0, jumpBuf: 0,
    crouched: false, sliding: false, slideTime: 0, slideCd: 0,
    mantle: 0, mx0: 0, my0: 0, mz0: 0, mx1: 0, my1: 0, mz1: 0,
    sprinting: false, sprintOut: 0,
    slots: ['vx9', null] as [GunId, GunId | null], cur: 0, ammo: [gunInfo('vx9').mag, 0],
    reloading: 0, cooldown: 0, ads: 0, shotIndex: 0, sinceShot: 99,
    trigger: false, fireBuf: 0, burstLeft: 0, charge: 0, heat: 0, locked: 0, discOut: false, swapT: 0, adsHeld: false,
    gear: [null, null] as ({ id: GearId; n: number } | null)[], gearHeld: [false, false], cook: -1, cookT: 0,
    kit: ['dash', 'siphon'] as Kit, next: ['dash', 'siphon'] as Kit, // next: takes over at the next respawn
    moveT: 0, moveCd: 0, dashX: 0, dashZ: 0, fightT: 0, fightCd: 0, // seconds left, and seconds until ready
    airJump: true, wallT: 0,
    grapple: null as Vec | null, grappleT: 0, plate: false, blind: 0,
    health: VITALS.health, shield: VITALS.shield, sinceHurt: 99, lean: 0,
    dead: 0, lastAttacker: -1,
    gone: false, // left the game; the slot is kept so nobody else's number changes
    points: 0, owned: ['vx9'] as GunId[],
    kills: 0, deaths: 0, shots: 0, hits: 0,
    look: id % 3, // which character: human, robot, alien
    decoyOf: -1, life: 0, // only used by decoys, which are fake players
  };
}
export type Player = ReturnType<typeof createPlayer>;
/** Is this ability running for them right now? */
export const using = (p: Player, id: MoveId | FightId) => p.kit[0] === id ? p.moveT > 0 : p.kit[1] === id && p.fightT > 0;
/** Changes abilities: at once if dead or on the range, otherwise at the next respawn. */
export function chooseKit(w: State, p: Player, kit: Kit) {
  p.next = [...kit];
  if ((w.range || p.dead > 0) && p.kit.join() !== kit.join()) { p.kit = [...kit]; p.moveT = p.moveCd = p.fightT = p.fightCd = 0; }
}
const BOT_KITS: Kit[] = [['double', 'overdrive'], ['dash', 'siphon'], ['dart', 'pulse'], ['double', 'siphon'], ['dash', 'overdrive']];
export const gunId = (s: Player): GunId => s.slots[s.cur] ?? 'vx9';
export const gunOf = (s: Player): Gun => gunInfo(gunId(s));

const BOT_NAMES = ['Vex', 'Mako', 'Juno', 'Brick', 'Nyx'];

/** bots = 0 gives the target range, where all gear is free and never runs out. */
export function createState(bots = 0, skill: Skill = 'normal', mapId: MapId = bots ? 'courtyard' : 'range', limit = 0) {
  const map = MAPS[mapId], at = map.spawns;
  // spread everyone around the map to begin with
  const spot = (i: number) => at[Math.round(i * at.length / (bots + 1)) % at.length];
  const players = [mapId === 'range' ? createPlayer(0, 'You', 0, 20) : createPlayer(0, 'You', ...spot(0))];
  if (mapId === 'range') players[0].yaw = 0;
  for (let i = 0; i < bots; i++) { const b = createPlayer(i + 1, BOT_NAMES[i], ...spot(i + 1)); b.kit = b.next = BOT_KITS[i % BOT_KITS.length]; players.push(b); }
  solids = map.boxes;
  return {
    map, players, skill, range: mapId === 'range' && bots === 0, limit, tick: 0,
    ghost: false,                    // a guest's own copy: it predicts movement and shots, but the host decides what really happens
    history: [] as { tick: number; at: number[] }[], seed: (Math.random() * 1e9) | 0, over: 0, winner: -1,
    targets: (bots ? [] : map.targets).map((s): Target => ({ spawn: s, x: s.x, y: s.y, z: s.z, px: s.x, hp: TARGET.health, dead: 0, t: s.x })),
    projs: [] as Proj[], zones: [] as Zone[], echoes: [] as Echo[], decoys: [] as Player[],
    solids: map.boxes, // the map plus any pocket walls
    events: [] as Ev[],
  };
}
export type State = ReturnType<typeof createState>;
/** Kills needed to win. 0 means automatic: 10 for a 1v1, 20 otherwise. */
export const killLimit = (w: State) => w.limit || (w.players.reduce((n, p) => n + (p.gone ? 0 : 1), 0) <= 2 ? MATCH.duelKills : MATCH.killsToWin);
/** Adds someone to a match in progress, reusing the slot of anyone who left. */
export function addPlayer(w: State, name: string): Player {
  const free = w.players.findIndex(p => p.gone), id = free < 0 ? w.players.length : free;
  w.players[id] = createPlayer(id, name, 0, 0);
  respawn(w, w.players[id]);
  return w.players[id];
}
export function removePlayer(w: State, id: number) {
  const p = w.players[id];
  p.gone = true; p.dead = 1e9; p.grapple = null; p.y = -50;
  w.projs = w.projs.filter(q => q.owner !== id); w.decoys = w.decoys.filter(d => d.decoyOf !== id);
}

// The boxes everything collides with right now. step() points this at the running match.
let solids: Box[] = MAPS.range.boxes;
export const getSolids = () => solids;

export function rand(s: State) {
  let t = (s.seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function overlaps(x: number, y: number, z: number, h: number): Box | null {
  const r = MOVE.radius;
  for (const b of solids) {
    if (x + r > b.min[0] && x - r < b.max[0] && y + h > b.min[1] && y < b.max[1] && z + r > b.min[2] && z - r < b.max[2]) return b;
  }
  return null;
}

export const height = (s: Player) => (s.crouched ? MOVE.crouchHeight : MOVE.standHeight);

function moveHorizontal(s: Player, axis: 0 | 2, delta: number) {
  const nx = s.x + (axis === 0 ? delta : 0), nz = s.z + (axis === 2 ? delta : 0);
  const h = height(s);
  const hit = overlaps(nx, s.y, nz, h);
  if (!hit) { s.x = nx; s.z = nz; return; }
  const rise = hit.max[1] - s.y;
  if (s.grounded && rise <= MOVE.stepHeight && !overlaps(nx, hit.max[1], nz, h)) {
    s.x = nx; s.z = nz; s.y = hit.max[1]; return;
  }
  const edge = delta > 0 ? hit.min[axis] - MOVE.radius - 1e-4 : hit.max[axis] + MOVE.radius + 1e-4;
  if (axis === 0) { s.x = edge; s.vx = 0; } else { s.z = edge; s.vz = 0; }
}

function tryMantle(w: State, s: Player, fx: number, fz: number) {
  const ax = s.x + fx * 0.6, az = s.z + fz * 0.6;
  const hit = overlaps(ax, s.y + MOVE.mantleMin, az, MOVE.mantleMax - MOVE.mantleMin);
  if (!hit) return;
  const top = hit.max[1];
  if (top - s.y < MOVE.mantleMin || top - s.y > MOVE.mantleMax) return;
  if (overlaps(ax, top + 0.01, az, MOVE.crouchHeight)) return;
  s.mantle = MOVE.mantleTime;
  s.mx0 = s.x; s.my0 = s.y; s.mz0 = s.z; s.mx1 = ax; s.my1 = top + 0.01; s.mz1 = az;
  s.sliding = false;
  s.crouched = !!overlaps(ax, top + 0.01, az, MOVE.standHeight);
  w.events.push({ p: s.id, type: 'mantle' });
}

function move(w: State, s: Player, inp: Input, dt: number) {
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  // forward is -z when yaw = 0
  let wx = -sin * inp.forward + cos * inp.right;
  let wz = -cos * inp.forward - sin * inp.right;
  const wl = Math.hypot(wx, wz);
  if (wl > 0) { wx /= wl; wz /= wl; }

  if (s.mantle > 0) {
    s.mantle = Math.max(0, s.mantle - dt);
    const k = 1 - s.mantle / MOVE.mantleTime;
    const up = Math.min(1, k * 1.6), fwd = Math.max(0, (k - 0.35) / 0.65);
    s.y = s.my0 + (s.my1 - s.my0) * up;
    s.x = s.mx0 + (s.mx1 - s.mx0) * fwd;
    s.z = s.mz0 + (s.mz1 - s.mz0) * fwd;
    s.vx = wx * MOVE.walk; s.vz = wz * MOVE.walk; s.vy = 0;
    s.grounded = s.mantle === 0;
    return;
  }

  if (s.grapple) {
    const g = s.grapple, dx = g[0] - s.x, dy = g[1] - (s.y + 1), dz = g[2] - s.z, l = Math.hypot(dx, dy, dz);
    s.grappleT -= dt;
    if (l < 1.4 || s.grappleT <= 0 || inp.jumpPressed) { s.grapple = null; if (inp.jumpPressed || dy > -0.5) s.vy = Math.max(s.vy, 5); }
    else {
      const v = NADE.grappleSpeed, k = 1 - Math.exp(-9 * dt);
      s.vx += (dx / l * v - s.vx) * k; s.vy += (dy / l * v - s.vy) * k; s.vz += (dz / l * v - s.vz) * k;
      s.grounded = false; s.coyote = 0;
    }
  }

  if (inp.ability1 && s.moveCd <= 0 && s.kit[0] === 'dart') { s.moveT = DART.time; s.moveCd = DART.cool; w.events.push({ p: s.id, type: 'dart' }); }
  if (inp.ability1 && s.moveCd <= 0 && s.kit[0] === 'dash') {
    s.moveT = DASH.time; s.moveCd = DASH.cool;
    [s.dashX, s.dashZ] = wl > 0 ? [wx, wz] : [-sin, -cos]; // the way you're moving, or straight ahead
    s.sliding = false; s.grapple = null; s.sprintOut = 0;
    if (!inp.crouch && !overlaps(s.x, s.y, s.z, MOVE.standHeight)) s.crouched = false;
    w.events.push({ p: s.id, type: 'dash' });
  }
  const dashing = using(s, 'dash'), fast = using(s, 'dart') ? DART.times : 1;
  if (s.kit[0] === 'dash') s.moveT = Math.max(0, s.moveT - dt);

  s.slideCd -= dt;
  s.jumpBuf = inp.jumpPressed ? MOVE.jumpBuffer : s.jumpBuf - dt;
  s.coyote = s.grounded ? MOVE.coyote : s.coyote - dt;
  let speed = Math.hypot(s.vx, s.vz);

  const startSlide = () => {
    s.sliding = true; s.crouched = true; s.slideTime = 0;
    if (s.slideCd <= 0) {
      const boost = Math.max(speed, MOVE.slideBoost);
      s.vx *= boost / speed; s.vz *= boost / speed; speed = boost;
    }
    s.slideCd = MOVE.slideCooldown;
    w.events.push({ p: s.id, type: 'slide' });
  };
  if (inp.crouchPressed && s.grounded && !s.sliding && speed > MOVE.slideMinSpeed) startSlide();

  if (s.sliding) {
    s.slideTime += dt;
    if (speed < MOVE.slideEndSpeed || s.slideTime > MOVE.slideMaxTime || (!inp.crouch && s.slideTime > 0.25) || !s.grounded) s.sliding = false;
  }
  if (inp.crouch || s.sliding) s.crouched = true;
  else if (s.crouched && !overlaps(s.x, s.y, s.z, MOVE.standHeight)) s.crouched = false;

  s.sprinting = inp.sprint && inp.forward > 0 && !s.crouched && !inp.fire && s.cook < 0 && s.reloading <= 0;

  if (s.jumpBuf > 0 && s.coyote > 0 && !(s.crouched && overlaps(s.x, s.y, s.z, MOVE.standHeight))) {
    s.vy = MOVE.jumpVel; s.grounded = false; s.coyote = 0; s.jumpBuf = 0;
    s.sliding = false; // momentum is kept: slide-hop
    if (!inp.crouch) s.crouched = false;
    w.events.push({ p: s.id, type: 'jump' });
  } else if (s.kit[0] === 'double' && !s.grounded && !s.grapple && (inp.jumpPressed || inp.ability1)) airJump(w, s, wx, wz, wl);
  if (s.grounded) s.airJump = true;
  s.wallT = Math.max(0, s.wallT - dt);

  if (dashing) {
    const v = s.moveT > 0 ? DASH.speed : DASH.after;
    s.vx = s.dashX * v; s.vz = s.dashZ * v; s.vy = Math.max(0, s.vy);
  } else if (s.grounded) {
    if (s.sliding) {
      const ns = Math.max(0, speed - MOVE.slideFriction * dt);
      let dx = s.vx / (speed || 1), dz = s.vz / (speed || 1);
      dx += wx * MOVE.slideSteer * dt; dz += wz * MOVE.slideSteer * dt;
      const l = Math.hypot(dx, dz) || 1;
      s.vx = (dx / l) * ns; s.vz = (dz / l) * ns;
    } else {
      const g = gunOf(s);
      const max = fast * g.move * (s.crouched ? MOVE.crouch : s.sprinting ? (inp.ads ? MOVE.sprintAds : MOVE.sprint) : inp.ads && !g.noAds ? MOVE.ads : MOVE.walk);
      const tilt = Math.min(1, wl); // a half-pushed stick walks slower
      const tx = wx * max * tilt, tz = wz * max * tilt;
      const dvx = tx - s.vx, dvz = tz - s.vz, d = Math.hypot(dvx, dvz);
      const step = (wl > 0 ? MOVE.accel : MOVE.decel) * fast * dt;
      if (d <= step) { s.vx = tx; s.vz = tz; } else { s.vx += (dvx / d) * step; s.vz += (dvz / d) * step; }
    }
  } else if (wl > 0) {
    // air strafing: gain a little along the wish direction, and steer without losing speed
    const along = s.vx * wx + s.vz * wz;
    const add = Math.min(Math.max(0, MOVE.airWishCap * fast - along), MOVE.airAccel * dt);
    s.vx += wx * add; s.vz += wz * add;
    const sp = Math.hypot(s.vx, s.vz);
    if (sp > 0.1 && along > 0) {
      const nx = s.vx / sp + wx * MOVE.airSteer * dt, nz = s.vz / sp + wz * MOVE.airSteer * dt;
      const l = Math.hypot(nx, nz);
      s.vx = (nx / l) * sp; s.vz = (nz / l) * sp;
    }
  }

  const sp = Math.hypot(s.vx, s.vz);
  // Dart lifts the speed limit, and it eases back down afterwards instead of hitting a wall of air
  const most = MOVE.maxSpeed * (fast > 1 ? 1.7 : 1);
  if (sp > most && !s.grapple && !dashing) { const v = s.kit[0] === 'dart' ? Math.max(most, sp - 50 * dt) : most; s.vx *= v / sp; s.vz *= v / sp; }

  moveHorizontal(s, 0, s.vx * dt);
  moveHorizontal(s, 2, s.vz * dt);

  if (!s.grapple && !dashing) s.vy -= MOVE.gravity * dt;
  const ny = s.y + s.vy * dt;
  const wasGrounded = s.grounded;
  s.grounded = false;
  const hit = overlaps(s.x, ny, s.z, height(s));
  if (ny <= 0 || (hit && s.vy <= 0)) {
    s.y = ny <= 0 && !hit ? 0 : hit!.max[1];
    if (!wasGrounded) {
      w.events.push({ p: s.id, type: 'land', speed: -s.vy });
      if (inp.crouch && Math.hypot(s.vx, s.vz) > MOVE.slideMinSpeed) { speed = Math.hypot(s.vx, s.vz); startSlide(); }
    }
    s.vy = 0; s.grounded = true;
  } else if (hit) {
    s.y = hit.min[1] - height(s) - 1e-4; s.vy = 0;
  } else if (ny > w.map.cap) { s.y = w.map.cap; s.vy = Math.min(0, s.vy); }
  else s.y = ny;

  if (!s.grounded && inp.forward > 0 && s.vy < 3) tryMantle(w, s, -sin, -cos);
}

/** Double Jump: off a wall if one is in reach, otherwise once in open air. Kicking a wall earns the air jump back. */
function airJump(w: State, s: Player, wx: number, wz: number, wl: number) {
  const speed = Math.hypot(s.vx, s.vz);
  let nx = 0, nz = 0;
  if (s.wallT <= 0) for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (overlaps(s.x - x * DOUBLE.reach, s.y + 0.4, s.z - z * DOUBLE.reach, 0.7)) { nx += x; nz += z; }
  if (nx || nz) {
    const l = Math.hypot(nx, nz); nx /= l; nz /= l;
    // keep the speed along the wall, add the way they are steering, and push off
    const along = s.vx * -nz + s.vz * nx, steer = wl > 0 ? Math.max(-1, Math.min(1, wx * -nz + wz * nx)) * 3.5 : 0, run = Math.max(-11, Math.min(11, along + steer));
    s.vx = nx * DOUBLE.off - nz * run; s.vz = nz * DOUBLE.off + nx * run; s.vy = DOUBLE.kick;
    s.wallT = DOUBLE.gap; s.airJump = true;
    w.events.push({ p: s.id, type: 'walljump', n: [nx, nz] });
  } else if (s.airJump) {
    s.airJump = false; s.vy = DOUBLE.jump;
    if (wl > 0) { const v = Math.max(speed, DOUBLE.speed); s.vx = wx * v; s.vz = wz * v; } // turns sharply in the air
    w.events.push({ p: s.id, type: 'double' });
  } else return;
  s.jumpBuf = 0; s.sliding = false; s.coyote = 0;
  if (s.crouched && !overlaps(s.x, s.y, s.z, MOVE.standHeight)) s.crouched = false;
}

// Ray against an axis-aligned box; returns distance or Infinity.
export function rayBox(o: number[], d: number[], min: number[], max: number[]) {
  let near = 0, far = Infinity;
  for (let i = 0; i < 3; i++) {
    let a = (min[i] - o[i]) / d[i], b = (max[i] - o[i]) / d[i];
    if (a > b) [a, b] = [b, a];
    near = Math.max(near, a); far = Math.min(far, b);
    if (near > far) return Infinity;
  }
  rayFar = far;
  return near;
}
let rayFar = 0; // where the last successful rayBox left the box

export const eyeHeight = (s: Player) => height(s) - 0.15;

/** True if nothing solid is between two points. Smoke only matters to those who ask. */
export function clear(a: number[], b: number[], smoke?: Zone[]) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  for (const box of solids) if (rayBox(a, d, box.min, box.max) < 1) return false;
  if (smoke) for (const z of smoke) if (z.kind === 'smoke') {
    const l = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1;
    const k = Math.max(0, Math.min(1, ((z.x - a[0]) * d[0] + (z.y - a[1]) * d[1] + (z.z - a[2]) * d[2]) / l));
    if (Math.hypot(a[0] + d[0] * k - z.x, a[1] + d[1] * k - z.y, a[2] + d[2] * k - z.z) < z.r * 0.85) return false;
  }
  return true;
}

// ---- damage and points ----
type Body = Player | Target;
const isTarget = (b: Body): b is Target => 'spawn' in b;
const alive = (b: Body) => b.dead <= 0;

function hurt(w: State, by: Player, v: Body, amount: number, head: boolean, cause: Cause) {
  if (!alive(v) || amount <= 0 || w.over > 0 || w.ghost) return;
  if (isTarget(v)) {
    w.events.push({ p: by.id, type: 'hurt', victim: -1, head, shielded: false, decoy: -1, drained: false });
    v.hp -= amount;
    if (v.hp <= 0) { v.dead = TARGET.respawn; by.kills++; w.events.push({ p: by.id, type: 'kill', head, victim: -1, with: cause, points: 0 }); }
    return;
  }
  if (v.decoyOf >= 0) {
    w.events.push({ p: by.id, type: 'hurt', victim: -1, head, shielded: false, decoy: v.id, drained: false });
    v.health -= amount;
    if (v.health <= 0) { v.dead = 1; v.life = 0; }
    return;
  }
  const drained = using(by, 'siphon') && by !== v && alive(by);
  w.events.push({ p: by.id, type: 'hurt', victim: v.id, head, shielded: v.shield > 0, decoy: -1, drained });
  if (drained) by.shield = Math.max(by.shield, Math.min(SIPHON.max, by.shield + Math.min(amount, v.health + v.shield) * SIPHON.share));
  v.sinceHurt = 0;
  if (by !== v) v.lastAttacker = by.id;
  const absorbed = Math.min(v.shield, amount);
  v.shield -= absorbed;
  v.health -= amount - absorbed;
  if (absorbed > 0 && v.shield <= 0) w.events.push({ p: by.id, type: 'shieldBreak', victim: v.id });
  if (v.health > 0) return;
  v.health = 0; v.dead = VITALS.respawn; v.deaths++; v.points += ECON.death; v.grapple = null; v.cook = -1;
  let points = 0;
  if (by !== v) {
    by.kills++; if (by.kit[0] === 'dash') by.moveCd = 0;
    points = ECON.kill + (head ? ECON.head : 0) + (v.slots.some(g => g && gunInfo(g).tier === 3) ? ECON.bounty : 0);
    by.points += points;
  }
  w.events.push({ p: by.id, type: 'kill', head, victim: v.id, with: cause, points });
  if (by !== v && by.kills >= killLimit(w)) { w.over = MATCH.restart; w.winner = by.id; w.events.push({ p: by.id, type: 'win' }); }
}

function eachBody(w: State, fn: (b: Body) => void) {
  for (const p of w.players) if (alive(p)) fn(p);
  for (const p of w.decoys) if (alive(p)) fn(p);
  for (const t of w.targets) if (alive(t)) fn(t);
}
const chestOf = (b: Body): Vec => [b.x, b.y + (isTarget(b) ? 1.1 : height(b) * 0.6), b.z];

function explode(w: State, by: Player, at: Vec, radius: number, dmg: number, cause: Cause) {
  eachBody(w, b => {
    const c = chestOf(b), d = Math.hypot(c[0] - at[0], c[1] - at[1], c[2] - at[2]);
    if (d > radius || !clear(at, c)) return;
    hurt(w, by, b, dmg * (1 - 0.75 * Math.max(0, d - 1) / (radius - 1)) * (b === by ? 0.5 : 1), false, cause);
  });
  for (const z of w.zones) if (z.kind === 'wall' && Math.hypot(z.x - at[0], z.z - at[2]) < radius) z.hp -= dmg;
}

// ---- shop ----
export function canBuy(w: State, s: Player) {
  return w.range || s.dead > 0 || (s.sinceHurt > ECON.calm && s.sinceShot > ECON.calm);
}
export const openerOf = (branch: string) => BRANCHES.find(b => b.id === branch)!.guns[0];
/** Name of the gun needed first, or '' if this item is open. */
export function needs(w: State, s: Player, id: GunId | GearId): GunId | '' {
  const item = id in GEAR ? gearInfo(id as GearId) : gunInfo(id as GunId);
  if (w.range || !item.branch) return '';
  const opener = openerOf(item.branch);
  return opener === id || s.owned.includes(opener) ? '' : opener;
}
export const priceOf = (w: State, id: GunId | GearId) => w.range ? 0 : id in GEAR ? gearInfo(id as GearId).price : ECON.tier[gunInfo(id as GunId).tier];

function hold(s: Player, id: GunId) {
  const at = s.slots.indexOf(id);
  if (at >= 0) s.cur = at;
  else {
    const slot = s.slots[1] ? s.cur : 1;
    s.slots[slot] = id; s.ammo[slot] = gunInfo(id).mag; s.cur = slot;
  }
  s.reloading = s.burstLeft = s.charge = 0; s.swapT = 0.3; s.ads = 0;
}
/** Buys an item, or picks up a gun you already own. Returns why not, or ''. */
export function buy(w: State, s: Player, id: GunId | GearId): string {
  if (!canBuy(w, s)) return 'In combat';
  const isGear = id in GEAR, owned = !isGear && s.owned.includes(id as GunId);
  if (owned) { hold(s, id as GunId); return ''; }
  const need = needs(w, s, id);
  if (need) return `Needs ${gunInfo(need).name}`;
  const price = priceOf(w, id);
  if (s.points < price) return 'Not enough points';
  if (!isGear) { s.owned.push(id as GunId); hold(s, id as GunId); }
  else if (id === 'plate') {
    if (s.plate) return 'Already wearing one';
    if (s.dead > 0) return 'Buy after you respawn';
    s.plate = true; s.shield += NADE.plate; w.events.push({ p: s.id, type: 'plate' });
  } else {
    let slot = s.gear.indexOf(null);
    if (slot < 0) { if (!w.range) return 'Both slots full'; slot = 1; s.gear[0] = s.gear[1]; }
    s.gear[slot] = { id: id as GearId, n: gearInfo(id as GearId).uses ?? 1 };
  }
  s.points -= price;
  return '';
}

// ---- shooting ----
const dirOf = (yaw: number, pitch: number): Vec => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
const at = (o: Vec, d: Vec, t: number): Vec => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];

// The shape shots are tested against. It is the same for every character and round, so neither your pick nor the way you face
// makes you easier to hit. Sizes in metres: head ball, chest and leg columns.
export const HIT = { head: 0.17, chest: 0.29, legs: 0.22 };
function rayBall(o: number[], d: number[], x: number, y: number, z: number, r: number) {
  const a = o[0] - x, b = o[1] - y, c = o[2] - z, k = a * d[0] + b * d[1] + c * d[2], q = k * k - (a * a + b * b + c * c - r * r);
  if (q < 0) return Infinity;
  const s = Math.sqrt(q); return -k + s < 0 ? Infinity : Math.max(0, -k - s);
}
function rayColumn(o: number[], d: number[], x: number, z: number, r: number, low: number, high: number) {
  let near = 0, far = Infinity;
  const a = o[0] - x, c = o[2] - z, flat = d[0] * d[0] + d[2] * d[2], in2 = a * a + c * c - r * r;
  if (flat < 1e-9) { if (in2 > 0) return Infinity; }
  else {
    const k = a * d[0] + c * d[2], q = k * k - flat * in2; if (q < 0) return Infinity;
    const s = Math.sqrt(q); near = Math.max(near, (-k - s) / flat); far = (-k + s) / flat;
  }
  if (Math.abs(d[1]) < 1e-9) { if (o[1] < low || o[1] > high) return Infinity; }
  else { const p = (low - o[1]) / d[1], t = (high - o[1]) / d[1]; near = Math.max(near, Math.min(p, t)); far = Math.min(far, Math.max(p, t)); }
  return near > far ? Infinity : near;
}

// Result of the last trace, reused so shooting allocates little.
const R = { dist: 0, far: 0, hit: 'none' as Hit, body: null as Body | null, box: null as Box | null };
function trace(w: State, skip: Body | null, o: Vec, d: Vec, max: number, bodies = true, done?: Body[], pad = 0) {
  R.dist = max; R.far = max; R.hit = 'none'; R.body = null; R.box = null;
  if (d[1] < 0 && -o[1] / d[1] < R.dist) { R.dist = Math.max(0, -o[1] / d[1]); R.far = Infinity; R.hit = 'world'; }
  for (const b of solids) {
    const t = rayBox(o, d, b.min, b.max);
    if (t < R.dist) { R.dist = t; R.far = rayFar; R.hit = 'world'; R.box = b; }
  }
  if (!bodies) return;
  const test = (b: Body, h: number, ox: number, oz: number) => {
    const { x, y, z } = b, waist = y + h - 0.9;
    // a leaning player exposes the head fully out to the side, the chest a bit more than half as far and the legs less
    const head = rayBall(o, d, x + ox, y + h - 0.15, z + oz, HIT.head + pad);
    const body = Math.min(
      rayColumn(o, d, x + ox * 0.6, z + oz * 0.6, HIT.chest + pad, waist, y + h - 0.29),
      rayColumn(o, d, x + ox * 0.35, z + oz * 0.35, HIT.legs + pad, y, waist));
    if (Math.min(head, body) >= R.dist) return;
    R.dist = Math.min(head, body); R.hit = head < body ? 'head' : 'body'; R.body = b; R.box = null;
  };
  eachBody(w, b => {
    if (b === skip || done?.includes(b)) return;
    if (isTarget(b)) { test(b, 1.8, 0, 0); return; }
    const e = eyePos(b);
    test(b, height(b), e[0] - b.x, e[2] - b.z);
  });
}
function hitWall(w: State, box: Box | null, dmg: number) {
  if (!w.ghost && box && box.color === WALL_COLOR) for (const z of w.zones) if (z.box === box) z.hp -= dmg;
}
const WALL_COLOR = 0x3fa7c9;

// Which way the surface at a point on a box faces.
function reflect(d: Vec, p: Vec, box: Box | null): Vec {
  let axis = 1;
  if (box) {
    let best = Infinity;
    for (let i = 0; i < 3; i++) for (const face of [box.min[i], box.max[i]]) {
      const gap = Math.abs(p[i] - face);
      if (gap < best) { best = gap; axis = i; }
    }
  }
  const out: Vec = [d[0], d[1], d[2]];
  out[axis] = -out[axis];
  return out;
}

function fireRay(w: State, s: Player, id: GunId, o: Vec, d: Vec, segs: Seg[], start: Vec | null) {
  const g = gunInfo(id), done: Body[] = [];
  let travelled = 0, scale = 1, bounces = g.bounce ? 1 : 0, from = start;
  for (let i = 0; i < 6; i++) {
    trace(w, travelled && g.bounce ? null : s, o, d, 200 - travelled, true, done);
    const { dist, far, hit, body, box } = R, p = at(o, d, dist);
    travelled += dist;
    segs.push({ from, to: p, hit });
    if (body) {
      const drop = g.drop ? 1 - (1 - g.drop[2]) * Math.max(0, Math.min(1, (travelled - g.drop[0]) / (g.drop[1] - g.drop[0]))) : 1;
      if (body !== s) hurt(w, s, body, (hit === 'head' ? g.head : g.body) * drop * scale, hit === 'head', id);
      if (!g.pierce) return;
      done.push(body); o = at(o, d, dist + 0.01);
    } else {
      hitWall(w, box, g.body * (g.pierce ? 3 : 1));
      if (hit !== 'world') return;
      if (bounces > 0) { bounces--; scale = g.bounce!; d = reflect(d, p, box); o = at(p, d, 0.01); }
      else if (g.pierce && box && far - dist < g.pierce) o = at(o, d, far + 0.01);
      else return;
    }
    from = p;
  }
}

function fireArc(w: State, s: Player, o: Vec, d: Vec, segs: Seg[]) {
  const g = gunInfo('arc');
  const nearest = (from: Vec, range: number, skip: Body[], cone: number) => {
    let best: Body | null = null, bestScore = Infinity;
    eachBody(w, b => {
      if (b === s || skip.includes(b)) return;
      const c = chestOf(b), v = [c[0] - from[0], c[1] - from[1], c[2] - from[2]], l = Math.hypot(v[0], v[1], v[2]) || 1;
      const off = 1 - (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / l;
      if (l > range || off > cone || !clear(from, c)) return;
      const score = cone < 1 ? off : l;
      if (score < bestScore) { bestScore = score; best = b; }
    });
    return best as Body | null;
  };
  const first = nearest(o, g.range!, [], 0.02); // about 11 degrees either side
  if (!first) { trace(w, s, o, d, g.range! * 0.6); segs.push({ from: null, to: at(o, d, R.dist), hit: R.hit === 'world' ? 'world' : 'none' }); return; }
  const c = chestOf(first);
  segs.push({ from: null, to: c, hit: 'body' });
  hurt(w, s, first, g.body, false, 'arc');
  const next = nearest(c, 6, [first], 9);
  if (next) { segs.push({ from: c, to: chestOf(next), hit: 'body' }); hurt(w, s, next, g.body * 0.6, false, 'arc'); }
}

function launch(w: State, s: Player, kind: ProjKind, o: Vec, d: Vec, speed: number, t: number) {
  if (w.ghost) return;
  w.projs.push({ id: nextId++, kind, owner: s.id, x: o[0], y: o[1], z: o[2], px: o[0], py: o[1], pz: o[2], vx: d[0] * speed, vy: d[1] * speed, vz: d[2] * speed, t, dist: 0, stuck: false, back: false, done: false, hitIds: [] });
}

function shoot(w: State, s: Player) {
  const id = gunId(s), g = gunInfo(id);
  if (g.mag) s.ammo[s.cur]--;
  s.shots++;
  s.cooldown += g.heat ? g.interval - (g.interval - 0.048) * s.heat : g.interval;
  if (g.heat && (s.heat += g.heat) >= 1) { s.heat = 1; s.locked = 2.2; w.events.push({ p: s.id, type: 'overheat' }); }
  const moving = Math.min(1, Math.hypot(s.vx, s.vz) / MOVE.walk);
  const hip = g.hipSpread + moving * g.moveSpread + (s.grounded ? 0 : g.airSpread);
  const spread = (g.adsSpread + (hip - g.adsSpread) * (1 - s.ads)) * DEG;
  const o = eyePos(s), segs: Seg[] = [];
  const aim = () => {
    const a = rand(w) * Math.PI * 2, r = Math.sqrt(rand(w)) * spread;
    return dirOf(s.yaw + s.recoilYaw + Math.cos(a) * r, s.pitch + s.recoilPitch + Math.sin(a) * r);
  };
  if (g.special === 'arc') fireArc(w, s, o, aim(), segs);
  else if (g.special) {
    if (g.special === 'sticky') {
      const mine = w.projs.filter(p => p.kind === 'sticky' && p.owner === s.id && !p.done);
      if (mine.length >= 3) mine[0].done = true;
    }
    if (g.special === 'disc') s.discOut = true;
    launch(w, s, g.special, o, aim(), g.speed!, g.special === 'sticky' ? 40 : 4);
  } else for (let i = 0; i < (g.pellets ?? 1); i++) {
    const d = aim();
    fireRay(w, s, id, o, d, segs, null);
    if (g.echo && !w.ghost) w.echoes.push({ t: g.echo, owner: s.id, o, d, gun: id });
  }
  w.events.push({ p: s.id, type: 'shot', gun: id, segs, echo: false });

  if (g.push) {
    const d = dirOf(s.yaw, s.pitch);
    s.vx -= d[0] * g.push; s.vz -= d[2] * g.push;
    s.vy = Math.max(s.vy, 0) - d[1] * g.push * 1.05;
    if (s.vy > 1) { s.grounded = false; s.coyote = 0; s.sliding = false; }
  }
  const scale = 1 - (1 - g.adsKick) * s.ads;
  s.recoilPitch += g.kick * DEG * scale * (s.shotIndex < 3 && g.auto ? 1.25 : 1);
  s.recoilYaw += YAW_PATTERN[s.shotIndex % YAW_PATTERN.length] * g.sway * DEG * scale;
  s.shotIndex++; s.sinceShot = 0;
}

function detonate(w: State, s: Player) {
  if (w.ghost) return;
  for (const p of w.projs) if (p.kind === 'sticky' && p.owner === s.id && !p.done) {
    p.done = true;
    w.events.push({ p: s.id, type: 'boom', kind: 'sticky', at: [p.x, p.y, p.z] });
    explode(w, s, [p.x, p.y, p.z], NADE.stickyRadius, gunInfo('sticky').body, 'sticky');
  }
}

function weapon(w: State, s: Player, inp: Input, dt: number) {
  // switching guns
  const to = inp.swap === 3 ? 1 - s.cur : inp.swap - 1;
  if (inp.swap && to !== s.cur && s.slots[to]) {
    s.cur = to; s.swapT = 0.3; s.reloading = s.burstLeft = s.charge = 0; s.shotIndex = 0; s.ads = 0;
    s.cooldown = Math.min(s.cooldown, 0.3);
    w.events.push({ p: s.id, type: 'swap' });
  }
  const id = gunId(s), g = gunInfo(id), hands = dt * (using(s, 'overdrive') ? OVERDRIVE.times : 1); // hands: time for everything but shooting
  s.swapT = Math.max(0, s.swapT - hands);
  s.sprintOut = s.sprinting && s.ads < 0.5 ? g.sprintToFire : Math.max(0, s.sprintOut - hands);
  const adsTarget = inp.ads && !g.noAds && s.reloading <= 0 && s.mantle <= 0 && s.swapT <= 0 && s.cook < 0 ? 1 : 0;
  s.ads += Math.sign(adsTarget - s.ads) * Math.min(Math.abs(adsTarget - s.ads), hands / g.adsTime);
  s.cooldown = Math.max(s.cooldown - dt, -dt);
  s.sinceShot += dt;
  if (g.special === 'sticky' && inp.ads && !s.adsHeld) detonate(w, s);
  s.adsHeld = inp.ads;

  // heat cools on its own, even while the gun is put away
  if (s.locked > 0) { s.locked -= dt; s.heat = Math.max(0, s.locked / 2.2); }
  else if (s.sinceShot > 0.35 || !g.heat) s.heat = Math.max(0, s.heat - 0.5 * dt);

  if (s.reloading > 0) {
    s.reloading -= hands;
    if (s.reloading <= 0) s.ammo[s.cur] = g.mag;
  } else if (g.reload && s.swapT <= 0 && ((inp.reloadPressed && s.ammo[s.cur] < g.mag) || (s.ammo[s.cur] === 0 && s.sinceShot > 0.15))) {
    s.reloading = g.reload; s.burstLeft = 0; w.events.push({ p: s.id, type: 'reload', gun: id });
  }

  // a click slightly early still counts on single-shot guns
  s.fireBuf = inp.fire && !s.trigger ? 0.14 : s.fireBuf - dt;
  s.trigger = inp.fire;
  const free = s.sprintOut <= 0 && s.mantle <= 0 && s.reloading <= 0 && s.swapT <= 0 && s.cook < 0;
  const ready = free && s.cooldown <= 0;
  const has = g.heat ? s.locked <= 0 : g.special === 'disc' ? !s.discOut : s.ammo[s.cur] > 0;
  if (g.charge) {
    if (inp.fire && has && free && s.cooldown <= 0) {
      if (s.charge === 0) w.events.push({ p: s.id, type: 'charge' });
      if ((s.charge += dt) >= g.charge) { s.charge = 0; shoot(w, s); }
    } else s.charge = 0;
  } else if (s.burstLeft > 0) {
    if (ready) {
      shoot(w, s);
      if (--s.burstLeft === 0 || s.ammo[s.cur] === 0) { s.burstLeft = 0; s.cooldown += g.burst![1]; }
    }
  } else if (ready && (g.auto ? inp.fire : s.fireBuf > 0)) {
    s.fireBuf = 0;
    if (!has) { if (!g.special) w.events.push({ p: s.id, type: 'dry' }); s.cooldown = 0.2; }
    else { if (g.burst) s.burstLeft = g.burst[0] - 1; shoot(w, s); }
  }

  if (s.sinceShot > Math.max(0.12, Math.min(0.25, g.interval * 1.6))) {
    s.shotIndex = 0;
    const k = Math.exp(-g.recover * dt);
    s.recoilPitch *= k; s.recoilYaw *= k;
  }
}

// ---- equipment ----
function spend(w: State, s: Player, slot: number) {
  const g = s.gear[slot];
  if (g && !w.range && --g.n <= 0) s.gear[slot] = null;
}

function useInstant(w: State, s: Player, slot: number) {
  if (w.ghost && s.gear[slot]!.id !== 'grapple') return; // the host places things
  const id = s.gear[slot]!.id, o = eyePos(s), d = dirOf(s.yaw, s.pitch);
  if (id === 'grapple') {
    trace(w, s, o, d, NADE.grappleRange, false);
    if (R.hit !== 'world' || (R.dist < 2)) { w.events.push({ p: s.id, type: 'dry' }); return; }
    s.grapple = at(o, d, R.dist); s.grappleT = 1.6; s.sliding = false;
    w.events.push({ p: s.id, type: 'grapple' });
  } else if (id === 'pad') {
    const x = s.x - Math.sin(s.yaw) * 1.6, z = s.z - Math.cos(s.yaw) * 1.6;
    trace(w, s, [x, s.y + 1, z], [1e-9, -1, 1e-9], 6, false);
    if (R.hit !== 'world' || overlaps(x, s.y + 0.5, z, 0.4)) { w.events.push({ p: s.id, type: 'dry' }); return; }
    w.zones.push({ kind: 'pad', owner: s.id, x, y: s.y + 1 - R.dist, z, r: 0.85, t: NADE.padTime, hp: 0, tick: 0, box: null });
    w.events.push({ p: s.id, type: 'place' });
  } else if (id === 'wall') {
    const x = s.x - Math.sin(s.yaw) * 1.8, z = s.z - Math.cos(s.yaw) * 1.8;
    const facingX = Math.abs(Math.sin(s.yaw)) > Math.abs(Math.cos(s.yaw));
    const hw = facingX ? 0.15 : 1.5, hd = facingX ? 1.5 : 0.15;
    const box: Box = { min: [x - hw, s.y, z - hd], max: [x + hw, s.y + 2.1, z + hd], color: WALL_COLOR };
    const r = MOVE.radius;
    if (w.players.some(p => alive(p) && p.x + r > box.min[0] && p.x - r < box.max[0] && p.z + r > box.min[2] && p.z - r < box.max[2] && p.y < box.max[1] && p.y + 1.8 > box.min[1])) { w.events.push({ p: s.id, type: 'dry' }); return; }
    w.zones.push({ kind: 'wall', owner: s.id, x, y: s.y, z, r: 0, t: NADE.wallTime, hp: NADE.wallHp, tick: 0, box });
    rebuild(w);
    w.events.push({ p: s.id, type: 'place' });
  } else if (id === 'decoy') {
    const f = createPlayer(1000 + (rand(w) * 1e6 | 0), s.name, s.x, s.z); f.look = s.look;
    Object.assign(f, { y: s.y, px: s.x, py: s.y, pz: s.z, yaw: s.yaw, slots: [...s.slots], cur: s.cur, decoyOf: s.id, life: 6, health: 60, shield: 0 });
    w.decoys.push(f);
    w.events.push({ p: s.id, type: 'place' });
  }
  spend(w, s, slot);
}
export const rebuild = (w: State) => { solids = w.solids = [...w.map.boxes, ...w.zones.filter(z => z.box).map(z => z.box!)]; };

function gear(w: State, s: Player, inp: Input, dt: number) {
  s.blind = Math.max(0, s.blind - dt);
  const held = [inp.gear1, inp.gear2];
  if (s.cook >= 0) {
    s.cookT += dt;
    const g = s.gear[s.cook];
    if (!g) s.cook = -1;
    else if (!held[s.cook] || (g.id === 'frag' && s.cookT >= NADE.fuse)) {
      const o = eyePos(s), knife = g.id === 'knife';
      // keep a little of your own speed, so throwing on the run feels right
      launch(w, s, g.id as ProjKind, o, dirOf(s.yaw, s.pitch + (knife ? 0 : 0.06)), knife ? 36 : NADE.throwSpeed, g.id === 'frag' ? NADE.fuse - s.cookT : g.id === 'flash' ? 1.1 : g.id === 'knife' ? 30 : 5);
      if (!w.ghost) { const p = w.projs[w.projs.length - 1]; p.vx += s.vx * 0.4; p.vz += s.vz * 0.4; }
      w.events.push({ p: s.id, type: 'throw' });
      spend(w, s, s.cook);
      s.cook = -1; s.swapT = 0.2;
    }
  } else for (let i = 0; i < 2; i++) {
    const g = s.gear[i];
    if (!held[i] || s.gearHeld[i] || !g || s.mantle > 0) continue;
    if (gearInfo(g.id).instant) useInstant(w, s, i);
    else { s.cook = i; s.cookT = 0; s.reloading = s.burstLeft = s.charge = 0; w.events.push({ p: s.id, type: 'pin' }); }
    break;
  }
  s.gearHeld[0] = held[0]; s.gearHeld[1] = held[1];
}

function land(w: State, p: Proj, by: Player) {
  p.done = true;
  const c: Vec = [p.x, p.y, p.z], kind = p.kind as Boom;
  w.events.push({ p: p.owner, type: 'boom', kind, at: c });
  const zone = (k: Zone['kind'], r: number, t: number, y = p.y) => w.zones.push({ kind: k, owner: p.owner, x: p.x, y, z: p.z, r, t, hp: 0, tick: 0, box: null });
  if (kind === 'frag') explode(w, by, c, NADE.fragRadius, NADE.fragDamage, 'frag');
  else if (kind === 'smoke') zone('smoke', NADE.smokeRadius, NADE.smokeTime, p.y + 1.2);
  else if (kind === 'molotov') zone('fire', NADE.fireRadius, NADE.fireTime);
  else if (kind === 'hole') zone('hole', NADE.holeRadius, NADE.holeTime, p.y + 0.8);
  else if (kind === 'impulse') {
    for (const v of w.players) {
      if (!alive(v)) continue;
      const q = chestOf(v), dx = q[0] - c[0], dy = q[1] - c[1], dz = q[2] - c[2], d = Math.hypot(dx, dy, dz) || 1;
      if (d > NADE.impulseRadius) continue;
      const k = NADE.impulse * (1 - 0.4 * d / NADE.impulseRadius);
      v.vx += dx / d * k; v.vz += dz / d * k; v.vy = Math.max(v.vy, 5 + dy / d * k * 0.6);
      v.grounded = v.sliding = false; v.coyote = 0; v.mantle = 0;
    }
  } else if (kind === 'flash') {
    for (const v of w.players) {
      const e = eyePos(v);
      if (!alive(v) || !clear([c[0], c[1] + 0.1, c[2]], e, w.zones)) continue;
      const d = [c[0] - e[0], c[1] - e[1], c[2] - e[2]], l = Math.hypot(d[0], d[1], d[2]) || 1, f = dirOf(v.yaw, v.pitch);
      const facing = (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) / l;
      const k = Math.max(0, 1 - l / 28) * (facing > 0.45 ? 1 : facing > -0.1 ? 0.5 : 0.12);
      v.blind = Math.max(v.blind, NADE.flashTime * Math.min(1, k * 1.3));
    }
  }
}

const GROUND = new Set<ProjKind>(['molotov', 'impulse', 'hole']);
function projectiles(w: State, dt: number) {
  const list = w.projs;
  for (const p of list) {
    p.px = p.x; p.py = p.y; p.pz = p.z;
    if (p.done) continue;
    const by = w.players[p.owner];
    p.t -= dt;
    if (p.stuck) {
      if (p.kind === 'knife' && alive(by) && Math.hypot(by.x - p.x, by.y + 0.9 - p.y, by.z - p.z) < 1.5) {
        const slot = by.gear.indexOf(null);
        if (slot >= 0) { by.gear[slot] = { id: 'knife', n: 1 }; p.done = true; w.events.push({ p: by.id, type: 'pickup' }); }
      }
      if (p.t <= 0) p.done = true;
      continue;
    }
    if (p.kind === 'disc') {
      if (!by.discOut) { p.done = true; continue; }
      if (p.back) {
        const e = eyePos(by), dx = e[0] - p.x, dy = e[1] - 0.3 - p.y, dz = e[2] - p.z, l = Math.hypot(dx, dy, dz) || 1, v = 40;
        p.vx = dx / l * v; p.vy = dy / l * v; p.vz = dz / l * v;
        if (l < 1 || !alive(by)) { p.done = true; by.discOut = false; if (alive(by)) w.events.push({ p: by.id, type: 'catch' }); continue; }
      }
    } else if (p.kind !== 'nail') p.vy -= (p.kind === 'knife' ? 7 : NADE.gravity) * dt;
    if (p.t <= 0) {
      if (p.kind === 'frag' || p.kind === 'flash' || p.kind === 'smoke' || p.kind === 'hole') land(w, p, by);
      else if (p.kind === 'disc') { p.back = true; p.t = 4; p.hitIds.length = 0; }
      else p.done = true;
      if (p.done) continue;
    }

    const v = Math.hypot(p.vx, p.vy, p.vz), len = v * dt;
    if (len < 1e-5) continue;
    const o: Vec = [p.x, p.y, p.z], d: Vec = [p.vx / v || 1e-9, p.vy / v || 1e-9, p.vz / v || 1e-9];
    const contact = p.kind === 'nail' || p.kind === 'disc' || p.kind === 'knife' || p.kind === 'swap' || p.kind === 'impulse';
    trace(w, by, o, d, len, contact, undefined, p.kind === 'disc' ? 0.22 : p.kind === 'swap' ? 0.15 : p.kind === 'nail' ? 0.04 : 0.08);
    const { dist, hit, body, box } = R;
    p.dist += dist;
    if (hit === 'none' || (p.back && !body)) { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.kind === 'disc' && !p.back && p.dist > 26) { p.back = true; p.hitIds.length = 0; p.t = 4; } continue; }
    p.x = o[0] + d[0] * dist; p.y = o[1] + d[1] * dist; p.z = o[2] + d[2] * dist;
    if (body) {
      const key = isTarget(body) ? -1 - w.targets.indexOf(body) : body.id;
      if (p.kind === 'nail') { const g = gunInfo('nail'); hurt(w, by, body, hit === 'head' ? g.head : g.body, hit === 'head', 'nail'); p.done = true; }
      else if (p.kind === 'knife') { hurt(w, by, body, 200, hit === 'head', 'knife'); p.stuck = true; p.y = Math.max(0.05, body.y + 0.05); p.t = 30; }
      else if (p.kind === 'impulse') land(w, p, by);
      else if (p.kind === 'swap') {
        p.done = true;
        w.events.push({ p: by.id, type: 'boom', kind: 'swap', at: [p.x, p.y, p.z] });
        if (!isTarget(body) && body.decoyOf < 0 && alive(by)) {
          const a = [by.x, by.y, by.z], b = [body.x, body.y, body.z];
          for (const [q, to] of [[by, b], [body, a]] as [Player, number[]][]) {
            q.x = q.px = to[0]; q.y = q.py = to[1]; q.z = q.pz = to[2]; q.mantle = 0; q.grapple = null;
            if (overlaps(q.x, q.y, q.z, MOVE.standHeight)) q.crouched = true;
          }
        }
      } else if (p.kind === 'disc') {
        if (!p.hitIds.includes(key)) { p.hitIds.push(key); const g = gunInfo('disc'); hurt(w, by, body, hit === 'head' ? g.head : g.body, hit === 'head', 'disc'); }
        p.x = o[0] + p.vx * dt; p.y = o[1] + p.vy * dt; p.z = o[2] + p.vz * dt;
      }
      continue;
    }
    // hit the map
    p.x -= d[0] * 0.03; p.y -= d[1] * 0.03; p.z -= d[2] * 0.03;
    if (p.kind === 'nail') { hitWall(w, box, 17); p.done = true; }
    else if (p.kind === 'sticky' || p.kind === 'knife') { p.stuck = true; p.vx = p.vy = p.vz = 0; }
    else if (p.kind === 'disc') { hitWall(w, box, 80); p.back = true; p.t = 4; p.hitIds.length = 0; }
    else {
      const r = reflect(d, [p.x + d[0] * 0.03, p.y + d[1] * 0.03, p.z + d[2] * 0.03], box);
      const floor = r[1] > 0 && d[1] < 0;
      if (GROUND.has(p.kind) && (floor || p.kind === 'impulse')) { land(w, p, by); continue; }
      const k = v * 0.45;
      p.vx = r[0] * k; p.vy = r[1] * k; p.vz = r[2] * k;
      if (floor) { p.vx *= 0.85; p.vz *= 0.85; if (Math.abs(p.vy) < 1.2) p.vy = 0; if (p.kind === 'smoke' && k < 3) land(w, p, by); if (p.kind === 'swap') p.done = p.dist > 1 && k < 3; }
    }
  }
  let n = 0;
  for (const p of list) if (!p.done) list[n++] = p;
  list.length = n;
}

function zones(w: State, dt: number) {
  let walls = false;
  for (const z of w.zones) {
    z.t -= dt; z.tick -= dt;
    const by = w.players[z.owner];
    if (z.kind === 'fire' && z.tick <= 0) {
      z.tick = 0.25;
      eachBody(w, b => { if (Math.hypot(b.x - z.x, b.z - z.z) < z.r + 0.2 && b.y < z.y + 1 && b.y > z.y - 1.2) hurt(w, by, b, NADE.fireTick, false, 'molotov'); });
    } else if (z.kind === 'hole') {
      for (const p of w.players) {
        if (!alive(p)) continue;
        const dx = z.x - p.x, dy = z.y - (p.y + 0.9), dz = z.z - p.z, l = Math.hypot(dx, dy, dz);
        if (l > z.r || l < 0.6) continue;
        // ease towards a steady inward speed, so people gather in the middle instead of flying through
        const k = 1 - Math.exp(-7 * dt), pull = Math.min(9, l * 5);
        p.vx += (dx / l * pull - p.vx) * k; p.vz += (dz / l * pull - p.vz) * k; p.vy = Math.min(4, p.vy + (22 + dy / l * 14) * dt);
        p.grounded = p.sliding = false;
      }
    } else if (z.kind === 'pad') {
      for (const p of w.players) if (alive(p) && p.vy <= 0.5 && Math.hypot(p.x - z.x, p.z - z.z) < z.r + 0.2 && Math.abs(p.y - z.y) < 0.35) {
        p.vy = NADE.padJump; p.grounded = p.sliding = false; p.coyote = 0;
        w.events.push({ p: p.id, type: 'bouncepad' });
      }
    }
    if (z.box && (z.t <= 0 || z.hp <= 0)) walls = true;
  }
  if (w.zones.some(z => z.t <= 0 || (z.box && z.hp <= 0))) w.zones = w.zones.filter(z => z.t > 0 && !(z.box && z.hp <= 0));
  if (walls) rebuild(w);
}

function decoys(w: State, dt: number) {
  for (const f of w.decoys) {
    f.px = f.x; f.py = f.y; f.pz = f.z;
    if ((f.life -= dt) <= 0) { f.dead = 1; continue; }
    const vx = -Math.sin(f.yaw) * 6.5, vz = -Math.cos(f.yaw) * 6.5, x = f.x;
    f.grounded = true;
    moveHorizontal(f, 0, vx * dt); moveHorizontal(f, 2, vz * dt);
    if (Math.hypot(f.x - x, f.z - f.pz) < 2 * dt) f.yaw += 2.4 + rand(w); // bumped into something, turn
    if ((f.cooldown -= dt) <= 0) {
      f.cooldown = rand(w) < 0.12 ? 0.6 : 0.12;
      const o = eyePos(f), d = dirOf(f.yaw + (rand(w) - 0.5) * 0.2, (rand(w) - 0.5) * 0.08);
      trace(w, f, o, d, 60);
      w.events.push({ p: f.decoyOf, type: 'shot', gun: 'vx9', segs: [{ from: [o[0], o[1] - 0.3, o[2]], to: at(o, d, R.dist), hit: R.hit === 'world' ? 'world' : 'none' }], echo: true });
    }
  }
  if (w.decoys.some(f => f.life <= 0)) w.decoys = w.decoys.filter(f => f.life > 0);
}

function echoes(w: State, dt: number) {
  if (!w.echoes.length) return;
  for (const e of w.echoes) {
    if ((e.t -= dt) > 0) continue;
    const segs: Seg[] = [];
    fireRay(w, w.players[e.owner], e.gun, e.o, e.d, segs, e.o);
    w.events.push({ p: e.owner, type: 'shot', gun: e.gun, segs, echo: true });
  }
  w.echoes = w.echoes.filter(e => e.t > 0);
}

/** Mouse look. Pulling against recoil consumes it, so the view never over-corrects on recovery. */
export function look(s: Player, dYaw: number, dPitch: number) {
  if (dPitch < 0 && s.recoilPitch > 0) {
    const take = Math.min(s.recoilPitch, -dPitch);
    s.recoilPitch -= take; s.pitch += take; // aim is unchanged, the kick just stops being recoverable
  }
  s.yaw += dYaw;
  s.pitch = Math.max(-1.54, Math.min(1.54, s.pitch + dPitch));
}

function vitals(w: State, s: Player, inp: Input, dt: number) {
  const target = s.sliding || s.mantle > 0 ? 0 : inp.lean;
  s.lean += Math.sign(target - s.lean) * Math.min(Math.abs(target - s.lean), dt / LEAN.time);
  s.sinceHurt += dt;
  s.moveCd = Math.max(0, s.moveCd - dt); s.fightCd = Math.max(0, s.fightCd - dt); s.fightT = Math.max(0, s.fightT - dt);
  if (s.kit[0] === 'dart') s.moveT = Math.max(0, s.moveT - dt);
  if (inp.ability2 && s.fightCd <= 0) {
    const id = s.kit[1], a = id === 'siphon' ? SIPHON : id === 'overdrive' ? OVERDRIVE : PULSE;
    s.fightT = a.time; s.fightCd = a.cool; w.events.push({ p: s.id, type: id });
  }
  if (s.sinceHurt < VITALS.regenDelay) return;
  if (s.health < VITALS.health) s.health = Math.min(VITALS.health, s.health + VITALS.healthRate * dt);
  else if (s.shield < VITALS.shield) s.shield = Math.min(VITALS.shield, s.shield + VITALS.shieldRate * dt);
}

/** Where a player's eyes are, including lean. Leaning stops short of walls. */
export function eyePos(s: Player): [number, number, number] {
  const y = s.y + eyeHeight(s);
  if (!s.lean) return [s.x, y, s.z];
  const dir = Math.sign(s.lean), reach = LEAN.dist + 0.15;
  const d = [Math.cos(s.yaw) * dir * reach, 0, -Math.sin(s.yaw) * dir * reach];
  let free = 1;
  for (const b of solids) free = Math.min(free, rayBox([s.x, y, s.z], d, b.min, b.max));
  const k = Math.min(Math.abs(s.lean) * LEAN.dist, Math.max(0, free * reach - 0.15)) / reach;
  return [s.x + d[0] * k, y, s.z + d[2] * k];
}

function respawn(w: State, s: Player) {
  // far from everyone, and out of sight if at all possible
  let best = w.map.spawns[0], bestD = -1;
  for (const sp of w.map.spawns) {
    let score = 1e9;
    for (const p of w.players) if (p !== s && p.dead <= 0) {
      const d = Math.min(24, Math.hypot(p.x - sp[0], p.z - sp[1]));
      score = Math.min(score, clear([sp[0], 1.6, sp[1]], eyePos(p)) ? d * 0.3 : d);
    }
    score *= 0.75 + rand(w) * 0.5;
    if (score > bestD) { bestD = score; best = sp; }
  }
  const fresh = createPlayer(s.id, s.name, best[0], best[1]);
  const { kills, deaths, shots, hits, points, owned, slots, cur, gear, look } = s;
  const ammo = slots.map(g => g ? gunInfo(g).mag : 0);
  Object.assign(s, fresh, { kills, deaths, shots, hits, points, owned, slots, cur, gear, ammo, look, kit: s.next, next: s.next });
  // a dead player's charges don't outlive them, but thrown grenades do
  w.projs = w.projs.filter(p => p.owner !== s.id || (p.kind !== 'sticky' && p.kind !== 'disc'));
  w.events.push({ p: s.id, type: 'spawn' });
}

// What the others looked like a moment ago, so a guest's shot is judged by what was on their screen.
const HISTORY = 48; // ticks kept, 0.4 seconds
const POSE = ['x', 'y', 'z', 'yaw', 'lean'] as const;
function remember(w: State) {
  const at: number[] = [];
  for (const p of w.players) { for (const k of POSE) at.push(p[k]); at.push(p.crouched ? 1 : 0, p.dead > 0 ? 1 : 0); }
  w.history.push({ tick: w.tick, at });
  if (w.history.length > HISTORY) w.history.shift();
}
function asSeenAt(w: State, s: Player, tick: number, act: () => void) {
  const past = w.history[Math.max(0, Math.min(w.history.length - 1, Math.round(tick) - (w.history[0]?.tick ?? 0)))];
  if (!past) { act(); return; }
  const now = w.players.map(p => [...POSE.map(k => p[k]), p.crouched ? 1 : 0]);
  const pose = (p: Player, from: number[], o: number) => { POSE.forEach((k, i) => { p[k] = from[o + i]; }); p.crouched = from[o + 5] === 1; };
  // skip anyone who has respawned since, or they could be shot where they died
  for (const p of w.players) if (p !== s && p.dead <= 0 && past.at.length >= (p.id + 1) * 7 && !past.at[p.id * 7 + 6]) pose(p, past.at, p.id * 7);
  act();
  // put everyone back, except the shooter and anyone the shot has just moved
  for (const p of w.players) if (p !== s) pose(p, now[p.id], 0);
}

/** Moves one player forward by one tick. Guests run this too, to predict themselves. */
export function stepPlayer(w: State, s: Player, inp: Input) {
  solids = w.solids;
  s.px = s.x; s.py = s.y; s.pz = s.z;
  if (inp.aim) [s.yaw, s.pitch, s.recoilPitch, s.recoilYaw] = inp.aim;
  move(w, s, inp, TICK);
  gear(w, s, inp, TICK);
  if (inp.seen !== undefined && !w.ghost) asSeenAt(w, s, inp.seen, () => weapon(w, s, inp, TICK));
  else weapon(w, s, inp, TICK);
  vitals(w, s, inp, TICK);
}

/** One entry per player, in the same order as w.players. A guest may have sent none, or several to catch up. */
export function step(w: State, inputs: (Input | Input[])[]) {
  solids = w.solids;
  w.tick++;
  if (w.over > 0) w.over -= TICK;
  for (const s of w.players) {
    const given = inputs[s.id], list = Array.isArray(given) ? given : [given];
    if (w.over > 0 || s.gone) { s.px = s.x; s.py = s.y; s.pz = s.z; continue; }
    if (s.dead > 0) {
      s.px = s.x; s.py = s.y; s.pz = s.z;
      s.dead -= TICK;
      if (s.dead <= 0) { if (list[list.length - 1]?.shopping) s.dead = TICK / 2; else respawn(w, s); }
      continue;
    }
    const { x, y, z } = s;
    if (!list.length) { s.px = x; s.py = y; s.pz = z; }
    for (const inp of list) if (s.dead <= 0) stepPlayer(w, s, inp);
    if (list.length > 1) { s.px = x; s.py = y; s.pz = z; }
  }
  if (w.over <= 0) { projectiles(w, TICK); zones(w, TICK); echoes(w, TICK); decoys(w, TICK); }
  remember(w);
  for (const t of w.targets) {
    t.px = t.x;
    if (t.dead > 0) { t.dead -= TICK; if (t.dead <= 0) { t.dead = 0; t.hp = TARGET.health; } continue; }
    if (t.spawn.strafe) {
      t.t += TICK;
      t.x = t.spawn.x + Math.sin(t.t * t.spawn.speed * 2 / t.spawn.strafe) * t.spawn.strafe / 2;
    }
  }
}
