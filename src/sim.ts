// Pure game simulation: no DOM, no rendering. Input goes in, state and events come out.
// Kept separate so a multiplayer server can run the same code later.
import { GUN, LEAN, MATCH, MOVE, TARGET, TICK, VITALS, type Skill } from './config';
import { BOXES, SPAWNS, TARGETS, type Box, type TargetSpawn } from './world';

export interface Input {
  forward: number; right: number;
  sprint: boolean; crouch: boolean; crouchPressed: boolean; jumpPressed: boolean;
  fire: boolean; ads: boolean; reloadPressed: boolean; lean: number; // -1 left, 1 right
}

export const emptyInput = (): Input => ({ forward: 0, right: 0, sprint: false, crouch: false, crouchPressed: false, jumpPressed: false, fire: false, ads: false, reloadPressed: false, lean: 0 });

export interface Target { spawn: TargetSpawn; x: number; y: number; z: number; px: number; hp: number; dead: number; t: number; }

export type Hit = 'none' | 'world' | 'body' | 'head';
// `p` is the index of the player who caused the event.
export type Ev = { p: number } & (
  | { type: 'shot'; end: [number, number, number]; hit: Hit; victim: number; shielded: boolean }
  | { type: 'kill'; head: boolean; victim: number }
  | { type: 'shieldBreak'; victim: number }
  | { type: 'jump' } | { type: 'slide' } | { type: 'mantle' }
  | { type: 'land'; speed: number } | { type: 'reload' } | { type: 'dry' }
  | { type: 'spawn' } | { type: 'win' });

const DEG = Math.PI / 180;

function createPlayer(id: number, name: string, x: number, z: number) {
  return {
    id, name, x, y: 0, z, px: x, py: 0, pz: z,
    vx: 0, vy: 0, vz: 0,
    yaw: Math.atan2(x, z), pitch: 0, recoilPitch: 0, recoilYaw: 0,
    grounded: true, coyote: 0, jumpBuf: 0,
    crouched: false, sliding: false, slideTime: 0, slideCd: 0,
    mantle: 0, mx0: 0, my0: 0, mz0: 0, mx1: 0, my1: 0, mz1: 0,
    sprinting: false, sprintOut: 0,
    ammo: GUN.mag, reloading: 0, cooldown: 0, ads: 0, shotIndex: 0, sinceShot: 1,
    health: VITALS.health, shield: VITALS.shield, sinceHurt: 99, lean: 0,
    dead: 0, lastAttacker: -1,
    kills: 0, deaths: 0, shots: 0, hits: 0,
  };
}
export type Player = ReturnType<typeof createPlayer>;

const BOT_NAMES = ['Vex', 'Mako', 'Juno', 'Brick', 'Nyx'];

/** bots = 0 gives the target range. */
export function createState(bots = 0, skill: Skill = 'normal') {
  const players = [createPlayer(0, 'You', 0, 20)];
  players[0].yaw = 0;
  for (let i = 0; i < bots; i++) players.push(createPlayer(i + 1, BOT_NAMES[i], SPAWNS[i][0], SPAWNS[i][1]));
  return {
    players, skill, seed: (Math.random() * 1e9) | 0, over: 0, winner: -1,
    targets: (bots ? [] : TARGETS).map((s): Target => ({ spawn: s, x: s.x, y: s.y, z: s.z, px: s.x, hp: TARGET.health, dead: 0, t: s.x })),
    events: [] as Ev[],
  };
}
export type State = ReturnType<typeof createState>;

export function rand(s: State) {
  let t = (s.seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function overlaps(x: number, y: number, z: number, h: number): Box | null {
  const r = MOVE.radius;
  for (const b of BOXES) {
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

  s.sprinting = inp.sprint && inp.forward > 0 && !s.crouched && !inp.fire && s.reloading <= 0;

  if (s.jumpBuf > 0 && s.coyote > 0 && !(s.crouched && overlaps(s.x, s.y, s.z, MOVE.standHeight))) {
    s.vy = MOVE.jumpVel; s.grounded = false; s.coyote = 0; s.jumpBuf = 0;
    s.sliding = false; // momentum is kept: slide-hop
    if (!inp.crouch) s.crouched = false;
    w.events.push({ p: s.id, type: 'jump' });
  }

  if (s.grounded) {
    if (s.sliding) {
      const ns = Math.max(0, speed - MOVE.slideFriction * dt);
      let dx = s.vx / (speed || 1), dz = s.vz / (speed || 1);
      dx += wx * MOVE.slideSteer * dt; dz += wz * MOVE.slideSteer * dt;
      const l = Math.hypot(dx, dz) || 1;
      s.vx = (dx / l) * ns; s.vz = (dz / l) * ns;
    } else {
      const max = s.crouched ? MOVE.crouch : s.sprinting ? (inp.ads ? MOVE.sprintAds : MOVE.sprint) : inp.ads ? MOVE.ads : MOVE.walk;
      const tx = wx * max, tz = wz * max;
      const dvx = tx - s.vx, dvz = tz - s.vz, d = Math.hypot(dvx, dvz);
      const step = (wl > 0 ? MOVE.accel : MOVE.decel) * dt;
      if (d <= step) { s.vx = tx; s.vz = tz; } else { s.vx += (dvx / d) * step; s.vz += (dvz / d) * step; }
    }
  } else if (wl > 0) {
    // air strafing: gain a little along the wish direction, and steer without losing speed
    const along = s.vx * wx + s.vz * wz;
    const add = Math.min(Math.max(0, MOVE.airWishCap - along), MOVE.airAccel * dt);
    s.vx += wx * add; s.vz += wz * add;
    const sp = Math.hypot(s.vx, s.vz);
    if (sp > 0.1 && along > 0) {
      const nx = s.vx / sp + wx * MOVE.airSteer * dt, nz = s.vz / sp + wz * MOVE.airSteer * dt;
      const l = Math.hypot(nx, nz);
      s.vx = (nx / l) * sp; s.vz = (nz / l) * sp;
    }
  }

  const sp = Math.hypot(s.vx, s.vz);
  if (sp > MOVE.maxSpeed) { s.vx *= MOVE.maxSpeed / sp; s.vz *= MOVE.maxSpeed / sp; }

  moveHorizontal(s, 0, s.vx * dt);
  moveHorizontal(s, 2, s.vz * dt);

  s.vy -= MOVE.gravity * dt;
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
  } else s.y = ny;

  if (!s.grounded && inp.forward > 0 && s.vy < 3) tryMantle(w, s, -sin, -cos);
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
  return near;
}

export const eyeHeight = (s: Player) => height(s) - 0.15;

function damage(w: State, by: Player, v: Player, amount: number, head: boolean) {
  v.sinceHurt = 0; v.lastAttacker = by.id;
  const absorbed = Math.min(v.shield, amount);
  v.shield -= absorbed;
  v.health -= amount - absorbed;
  if (absorbed > 0 && v.shield <= 0) w.events.push({ p: by.id, type: 'shieldBreak', victim: v.id });
  if (v.health > 0) return;
  v.health = 0; v.dead = VITALS.respawn; v.deaths++;
  by.kills++;
  w.events.push({ p: by.id, type: 'kill', head, victim: v.id });
  if (by.kills >= MATCH.killsToWin) { w.over = MATCH.restart; w.winner = by.id; w.events.push({ p: by.id, type: 'win' }); }
}

function shoot(w: State, s: Player) {
  s.ammo--; s.shots++; s.cooldown += GUN.interval;
  const moving = Math.min(1, Math.hypot(s.vx, s.vz) / MOVE.walk);
  const hip = GUN.hipSpread + moving * GUN.moveSpread + (s.grounded ? 0 : GUN.airSpread);
  const spread = (GUN.adsSpread + (hip - GUN.adsSpread) * (1 - s.ads)) * DEG;
  const a = rand(w) * Math.PI * 2, r = Math.sqrt(rand(w)) * spread;
  const yaw = s.yaw + s.recoilYaw + Math.cos(a) * r, pitch = s.pitch + s.recoilPitch + Math.sin(a) * r;
  const o = eyePos(s);
  const d = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];

  let best = 200, hit: Hit = 'none', target: Target | null = null, enemy: Player | null = null;
  if (d[1] < 0 && -o[1] / d[1] < best) { best = -o[1] / d[1]; hit = 'world'; }
  for (const b of BOXES) { const t = rayBox(o, d, b.min, b.max); if (t < best) { best = t; hit = 'world'; } }
  // returns true if this body is now the closest thing hit
  const test = (x: number, y: number, z: number, h: number, ox = 0, oz = 0) => {
    const neck = y + h - 0.35;
    // a leaning player exposes the head fully out to the side, and the chest half as far
    const chest = neck - 0.55;
    const head = rayBox(o, d, [x + ox - 0.18, neck, z + oz - 0.18], [x + ox + 0.18, y + h + 0.02, z + oz + 0.18]);
    const body = Math.min(
      rayBox(o, d, [x + ox / 2 - 0.33, chest, z + oz / 2 - 0.25], [x + ox / 2 + 0.33, neck, z + oz / 2 + 0.25]),
      rayBox(o, d, [x - 0.33, y, z - 0.25], [x + 0.33, chest, z + 0.25]));
    if (Math.min(head, body) >= best) return false;
    best = Math.min(head, body); hit = head < body ? 'head' : 'body';
    return true;
  };
  for (const t of w.targets) if (t.dead <= 0 && test(t.x, t.y, t.z, 1.8)) { target = t; enemy = null; }
  for (const p of w.players) if (p !== s && p.dead <= 0) {
    const e = eyePos(p);
    if (test(p.x, p.y, p.z, height(p), e[0] - p.x, e[2] - p.z)) { enemy = p; target = null; }
  }

  const h = hit as Hit;
  w.events.push({ p: s.id, type: 'shot', end: [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best], hit: h, victim: enemy ? enemy.id : -1, shielded: !!enemy && enemy.shield > 0 });
  const amount = h === 'head' ? GUN.head : GUN.body;
  if (enemy) { s.hits++; damage(w, s, enemy, amount, h === 'head'); }
  if (target) {
    s.hits++;
    target.hp -= amount;
    if (target.hp <= 0) { target.dead = TARGET.respawn; s.kills++; w.events.push({ p: s.id, type: 'kill', head: h === 'head', victim: -1 }); }
  }

  const scale = 1 - (1 - GUN.adsKickScale) * s.ads;
  s.recoilPitch += GUN.kickPitch * DEG * scale * (s.shotIndex < 3 ? 1.25 : 1);
  s.recoilYaw += GUN.yawPattern[s.shotIndex % GUN.yawPattern.length] * DEG * scale;
  s.shotIndex++; s.sinceShot = 0;
}

function weapon(w: State, s: Player, inp: Input, dt: number) {
  s.sprintOut = s.sprinting && s.ads < 0.5 ? GUN.sprintToFire : Math.max(0, s.sprintOut - dt);
  const adsTarget = inp.ads && s.reloading <= 0 && s.mantle <= 0 ? 1 : 0;
  s.ads += Math.sign(adsTarget - s.ads) * Math.min(Math.abs(adsTarget - s.ads), dt / GUN.adsTime);
  s.cooldown = Math.max(s.cooldown - dt, -dt);
  s.sinceShot += dt;

  if (s.reloading > 0) {
    s.reloading -= dt;
    if (s.reloading <= 0) s.ammo = GUN.mag;
  } else if ((inp.reloadPressed && s.ammo < GUN.mag) || (s.ammo === 0 && s.sinceShot > 0.15)) {
    s.reloading = GUN.reload; w.events.push({ p: s.id, type: 'reload' });
  }

  if (inp.fire && s.cooldown <= 0 && s.sprintOut <= 0 && s.mantle <= 0 && s.reloading <= 0) {
    if (s.ammo > 0) shoot(w, s);
    else { w.events.push({ p: s.id, type: 'dry' }); s.cooldown = 0.2; }
  }

  if (s.sinceShot > GUN.interval * 1.6) {
    s.shotIndex = 0;
    const k = Math.exp(-GUN.recover * dt);
    s.recoilPitch *= k; s.recoilYaw *= k;
  }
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

function vitals(s: Player, inp: Input, dt: number) {
  const target = s.sprinting || s.sliding || s.mantle > 0 ? 0 : inp.lean;
  s.lean += Math.sign(target - s.lean) * Math.min(Math.abs(target - s.lean), dt / LEAN.time);
  s.sinceHurt += dt;
  if (s.sinceHurt < VITALS.regenDelay) return;
  if (s.health < VITALS.health) s.health = Math.min(VITALS.health, s.health + VITALS.healthRate * dt);
  else s.shield = Math.min(VITALS.shield, s.shield + VITALS.shieldRate * dt);
}

/** Where a player's eyes are, including lean. Leaning stops short of walls. */
export function eyePos(s: Player): [number, number, number] {
  const y = s.y + eyeHeight(s);
  if (!s.lean) return [s.x, y, s.z];
  const dir = Math.sign(s.lean), reach = LEAN.dist + 0.15;
  const d = [Math.cos(s.yaw) * dir * reach, 0, -Math.sin(s.yaw) * dir * reach];
  let free = 1;
  for (const b of BOXES) free = Math.min(free, rayBox([s.x, y, s.z], d, b.min, b.max));
  const k = Math.min(Math.abs(s.lean) * LEAN.dist, Math.max(0, free * reach - 0.15)) / reach;
  return [s.x + d[0] * k, y, s.z + d[2] * k];
}

function respawn(w: State, s: Player) {
  // pick the spawn point farthest from anyone alive
  let best = SPAWNS[0], bestD = -1;
  for (const sp of SPAWNS) {
    let near = 1e9;
    for (const p of w.players) if (p !== s && p.dead <= 0) near = Math.min(near, Math.hypot(p.x - sp[0], p.z - sp[1]));
    near *= 0.8 + rand(w) * 0.4;
    if (near > bestD) { bestD = near; best = sp; }
  }
  const fresh = createPlayer(s.id, s.name, best[0], best[1]);
  Object.assign(s, fresh, { kills: s.kills, deaths: s.deaths, shots: s.shots, hits: s.hits });
  w.events.push({ p: s.id, type: 'spawn' });
}

/** One input per player, in the same order as w.players. */
export function step(w: State, inputs: Input[]) {
  if (w.over > 0) w.over -= TICK;
  for (const s of w.players) {
    s.px = s.x; s.py = s.y; s.pz = s.z;
    if (w.over > 0) continue;
    if (s.dead > 0) { s.dead -= TICK; if (s.dead <= 0) respawn(w, s); continue; }
    const inp = inputs[s.id];
    move(w, s, inp, TICK);
    weapon(w, s, inp, TICK);
    vitals(s, inp, TICK);
  }
  for (const t of w.targets) {
    t.px = t.x;
    if (t.dead > 0) { t.dead -= TICK; if (t.dead <= 0) { t.dead = 0; t.hp = TARGET.health; } continue; }
    if (t.spawn.strafe) {
      t.t += TICK;
      t.x = t.spawn.x + Math.sin(t.t * t.spawn.speed * 2 / t.spawn.strafe) * t.spawn.strafe / 2;
    }
  }
}
