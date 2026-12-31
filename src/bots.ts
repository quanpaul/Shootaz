// Bots only produce the same Input a human would, so they obey the same movement and gun rules.
import { BRANCHES, gunInfo, MOVE, NADE, PULSE, SKILL, type GearId, type GunId } from './config';
import type { GameMap } from './world';
import { buy, canBuy, clear, emptyInput, eyeHeight, eyePos, gunOf, height, needs, priceOf, rand, type Input, type Player, type State } from './sim';

// ---- navigation grid (1 m cells). Each cell knows its ground height, so bots can use stairs and drop off edges ----
interface Nav { x0: number; z0: number; w: number; d: number; blocked: Uint8Array; h: Float32Array; prev: Int32Array; queue: Int32Array; }
const navs = new Map<string, Nav>();
function navFor(map: GameMap): Nav {
  let n = navs.get(map.id);
  if (n) return n;
  const [fx, fz, fw, fd] = map.floor, x0 = Math.floor(fx - fw / 2), z0 = Math.floor(fz - fd / 2), w = Math.ceil(fw) + 1, d = Math.ceil(fd) + 1;
  n = { x0, z0, w, d, blocked: new Uint8Array(w * d), h: new Float32Array(w * d), prev: new Int32Array(w * d), queue: new Int32Array(w * d) };
  const r = MOVE.radius + 0.15;
  for (let c = 0; c < w * d; c++) {
    const x = x0 + (c % w) + 0.5, z = z0 + Math.floor(c / w) + 0.5;
    let h = 0;
    for (const b of map.boxes) if (b.climb && x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2]) h = Math.max(h, b.max[1]);
    n.h[c] = h;
    n.blocked[c] = map.boxes.some(b => x + r > b.min[0] && x - r < b.max[0] && z + r > b.min[2] && z - r < b.max[2] && b.max[1] > h + (b.climb ? 0.7 : 0.35))
      || Math.abs(x - fx) > fw / 2 - 0.4 || Math.abs(z - fz) > fd / 2 - 0.4 ? 1 : 0;
  }
  navs.set(map.id, n);
  return n;
}
let nav: Nav; // the map of the bot being updated
const cellOf = (x: number, z: number) =>
  Math.max(0, Math.min(nav.d - 1, Math.floor(z - nav.z0))) * nav.w + Math.max(0, Math.min(nav.w - 1, Math.floor(x - nav.x0)));
const cx = (c: number) => nav.x0 + (c % nav.w) + 0.5, cz = (c: number) => nav.z0 + Math.floor(c / nav.w) + 0.5;

function clearLine(x0: number, z0: number, x1: number, z1: number) {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 2), h = nav.h[cellOf(x0, z0)];
  for (let i = 1; i <= n; i++) { const c = cellOf(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n); if (nav.blocked[c] || Math.abs(nav.h[c] - h) > 0.1) return false; }
  return true;
}

function findPath(fx: number, fz: number, tx: number, tz: number): number[] {
  const { w, d, prev, queue, blocked, h } = nav, start = cellOf(fx, fz), goal = cellOf(tx, tz);
  prev.fill(-1); prev[start] = start; queue[0] = start;
  let head = 0, tail = 1, best = start, bestD = 1e9;
  while (head < tail) {
    const c = queue[head++];
    const far = Math.abs(cx(c) - tx) + Math.abs(cz(c) - tz);
    if (far < bestD) { bestD = far; best = c; }
    if (c === goal) break;
    const i = c % w;
    for (const n of [i > 0 ? c - 1 : -1, i < w - 1 ? c + 1 : -1, c - w, c + w]) {
      if (n < 0 || n >= w * d || prev[n] >= 0 || blocked[n] || h[n] - h[c] > 0.7) continue;
      prev[n] = c; queue[tail++] = n;
    }
  }
  const path: number[] = [];
  for (let c = best; c !== start; c = prev[c]) path.push(c);
  return path; // goal first, next step last
}

// ---- perception ----
// Returns the point on b that a can see (chest preferred, else head), or null.
export function canSee(w: State, a: Player, b: Player): number[] | null {
  const o = eyePos(a), head = eyePos(b);
  const chest = [b.x, b.y + height(b) * 0.6, b.z];
  return clear(o, chest, w.zones) ? chest : clear(o, head, w.zones) ? head : null;
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function createBot(id: number) {
  return {
    id, input: emptyInput(), target: null as Player | null, seen: 0, lost: 9, lastX: 0, lastZ: 0, think: id * 0.02,
    path: [] as number[], repath: 0, goalX: 0, goalZ: 0, hasGoal: false,
    strafe: 1, strafeT: 0, errYaw: 0, errPitch: 0, errT: 0, burst: 0, rest: 0, head: false, stuck: 0,
    branch: -1, saver: false, shopT: 1 + id * 0.3, gearT: 6, cookFor: 0, slot: 0, still: 0, abilityT: 1, atX: 0, atZ: 0,
  };
}
export type Bot = ReturnType<typeof createBot>;

// ---- shopping ----
const BOT_GEAR: GearId[] = ['frag', 'frag', 'flash', 'smoke', 'molotov', 'hole', 'decoy', 'plate'];
function shop(w: State, bot: Bot, me: Player) {
  if (w.range || !canBuy(w, me)) return;
  if (bot.branch < 0) { bot.branch = Math.floor(rand(w) * BRANCHES.length); bot.saver = rand(w) < 0.55; }
  const [opener, midA, midB, top] = BRANCHES[bot.branch].guns;
  const has = (g: GunId) => me.owned.includes(g);
  const want = !has(opener) ? opener : bot.saver || has(midA) || has(midB) ? (has(top) ? null : top) : rand(w) < 0.5 ? midA : midB;
  if (want && me.points >= priceOf(w, want)) { buy(w, me, want); return; }
  // spare points go on equipment; savers only dip in once they have their showpiece
  if (want && (bot.saver || rand(w) < 0.6)) return;
  const id = BOT_GEAR[Math.floor(rand(w) * BOT_GEAR.length)];
  if (!needs(w, me, id) && me.points >= priceOf(w, id) + (want ? 60 : 0)) buy(w, me, id);
}
/** Which carried gun suits this distance better. */
function pickGun(me: Player, dist: number) {
  const miss = (id: GunId | null) => { if (!id) return 99; const [a, b] = gunInfo(id).ideal; return (dist < a ? a - dist : dist > b ? dist - b : 0) - gunInfo(id).tier * 0.7; };
  return miss(me.slots[1]) < miss(me.slots[0]) ? 1 : 0;
}

// throw angle that lands a grenade about this far away
const lob = (dist: number) => Math.asin(Math.min(1, NADE.gravity * dist * 0.85 / (NADE.throwSpeed * NADE.throwSpeed))) / 2 - 0.06;

export function updateBot(w: State, bot: Bot, dt: number): Input {
  const me = w.players[bot.id], inp = bot.input, k = SKILL[w.skill];
  nav = navFor(w.map);
  inp.forward = inp.right = inp.swap = 0;
  inp.sprint = inp.crouch = inp.crouchPressed = inp.jumpPressed = inp.fire = inp.ads = inp.reloadPressed = inp.ability1 = inp.ability2 = inp.gear1 = inp.gear2 = false;
  if ((bot.shopT -= dt) <= 0) { bot.shopT = 0.8 + rand(w); shop(w, bot, me); }
  if (me.dead > 0) { bot.target = null; bot.hasGoal = false; bot.path.length = 0; bot.cookFor = 0; return inp; }
  const blind = me.blind > 0.3;

  // look for someone a few times a second
  if ((bot.think -= dt) <= 0) {
    bot.think = 0.1;
    let best: Player | null = null, bestScore = 1e9;
    const consider = (p: Player) => {
      if (p === me || p.dead > 0 || p.decoyOf === me.id || blind) return;
      const dist = Math.hypot(p.x - me.x, p.z - me.z);
      const off = Math.abs(wrap(Math.atan2(-(p.x - me.x), -(p.z - me.z)) - me.yaw));
      const alerted = p === bot.target || (me.sinceHurt < 1.5 && me.lastAttacker === p.id);
      if (!alerted && ((off > 1.1 && dist > 5) || dist > 55)) return; // behind them or too far
      if (!canSee(w, me, p)) return;
      const score = dist - (alerted ? 12 : 0);
      if (score < bestScore) { best = p; bestScore = score; }
    };
    for (const p of w.players) consider(p);
    for (const p of w.decoys) consider(p);
    if (best) {
      if (best !== bot.target) { bot.seen = 0; bot.head = rand(w) < k.head; bot.errT = 0; }
      bot.target = best; bot.lost = 0;
    } else if (bot.target) bot.lost += 0.1;
    // shot by someone they can't see: go and look
    if (!best && me.sinceHurt < 0.2 && me.lastAttacker >= 0) {
      const a = w.players[me.lastAttacker];
      bot.lastX = a.x; bot.lastZ = a.z; bot.goalX = a.x; bot.goalZ = a.z; bot.hasGoal = true; bot.repath = 0;
    }
  }

  const t = bot.target, gun = gunOf(me);
  if (t && (t.dead > 0 || bot.lost > 4 || (t.decoyOf >= 0 && t.life <= 0))) { bot.target = null; return inp; }
  const visible = !!t && bot.lost === 0;

  // equipment: throw when a fight is at grenade range or someone just ducked out of sight
  bot.gearT -= dt;
  const range = t ? Math.hypot(bot.lastX - me.x, bot.lastZ - me.z) : 0;
  if (bot.cookFor <= 0 && bot.gearT <= 0 && t && range > 6 && range < 17 && bot.lost < 1.5 && !blind) {
    bot.slot = me.gear[0] ? 0 : 1;
    bot.gearT = 2.5 + rand(w) * 4;
    const g = me.gear[bot.slot];
    if (g) bot.cookFor = g.id === 'frag' ? 0.5 + rand(w) * 0.6 : 0.3;
  }
  const throwing = bot.cookFor > 0;
  if (throwing) { bot.cookFor -= dt; if (bot.cookFor > 0) { inp.gear1 = bot.slot === 0; inp.gear2 = bot.slot === 1; } }

  let wantYaw = me.yaw, wantPitch = 0;
  if (t && visible) {
    bot.lastX = t.x; bot.lastZ = t.z; bot.seen += dt;
    const seenAt = canSee(w, me, t) ?? [t.x, t.y + height(t) * 0.6, t.z];
    const headAt = eyePos(t), headOnly = seenAt[1] > t.y + height(t) * 0.7;
    const aim = bot.head || headOnly ? headAt : seenAt;
    let dx = aim[0] - me.x, dz = aim[2] - me.z;
    const dist = Math.hypot(dx, dz);
    if (gun.speed) { const lead = dist / gun.speed * Math.min(1, k.recoil + 0.1); dx += t.vx * lead; dz += t.vz * lead; }
    dx -= t.vx * k.lag; dz -= t.vz * k.lag;
    const slot = pickGun(me, dist);
    if (slot !== me.cur && me.swapT <= 0 && me.charge === 0 && bot.rest <= 0) { inp.swap = slot + 1; bot.rest = 0.5; }
    if ((bot.errT -= dt) <= 0) {
      // aim error: wanders, and tightens the longer they have had sight of you
      const tight = Math.max(0.45, 1.3 - bot.seen * 0.5);
      bot.errT = 0.22;
      const err = k.error * tight * Math.max(0.7, Math.min(2.4, 14 / dist)) * Math.PI / 180;
      bot.errYaw = (rand(w) - 0.5) * 2 * err;
      bot.errPitch = (rand(w) - 0.5) * err;
    }
    wantYaw = Math.atan2(-dx, -dz) + bot.errYaw - me.recoilYaw * k.recoil;
    wantPitch = Math.atan2(aim[1] - (me.y + eyeHeight(me)), dist) + bot.errPitch - me.recoilPitch * k.recoil;
    if (gun.special === 'sticky') wantPitch += Math.asin(Math.min(0.9, NADE.gravity * dist / (gun.speed! * gun.speed!))) / 2 - 0.4 / dist;
    if (throwing) wantPitch = lob(dist);

    if ((bot.strafeT -= dt) <= 0) { bot.strafeT = 0.35 + rand(w) * 0.8; bot.strafe = rand(w) < 0.5 ? -1 : 1; if (rand(w) < k.jump * 0.4) inp.jumpPressed = true; }
    inp.right = rand(w) < 1 && k.strafe > 0 ? bot.strafe : 0;
    if (bot.strafeT > k.strafe * 1.2) inp.right = 0; // weaker bots stand still more
    inp.forward = dist > Math.min(22, gun.ideal[1] * 0.8) ? 1 : dist < gun.ideal[0] ? -1 : 0;
    inp.ads = !gun.noAds && dist > 11;
    // set off planted charges when someone is standing by one
    if (gun.special === 'sticky') inp.ads = w.projs.some(p => p.kind === 'sticky' && p.owner === me.id && p.stuck && Math.hypot(p.x - t.x, p.z - t.z) < 3);

    // abilities: a few times a second, decide whether this is the moment
    if (me.kit[0] === 'double' && !me.grounded && me.vy < 2.5 && rand(w) < k.wits * 0.12) { inp.jumpPressed = true; inp.right = bot.strafe = -bot.strafe; }
    if ((bot.abilityT -= dt) <= 0) {
      bot.abilityT = 0.25;
      const life = me.health + me.shield, hit = me.sinceHurt < 0.5;
      if (me.fightCd <= 0 && dist < 25 && rand(w) < k.wits && (me.kit[1] === 'siphon' ? hit && life < 115 : me.kit[1] === 'overdrive' && (me.reloading > 0.5 || hit))) inp.ability2 = true;
      if (me.kit[0] === 'double') { if (hit && me.grounded && rand(w) < k.wits * 0.5) inp.jumpPressed = true; }
      else if (me.moveCd <= 0 && rand(w) < k.wits * 0.6) {
        if (hit && life < 100) { inp.ability1 = true; inp.right = bot.strafe; inp.forward = life < 55 ? -1 : 0; }      // slip out of their aim
        else if (dist > gun.ideal[1] && dist < gun.ideal[1] + 7) { inp.ability1 = true; inp.forward = 1; inp.right = 0; } // close the gap
      }
    }
    const onTarget = Math.abs(wrap(wantYaw - me.yaw)) < Math.max(0.05, (gun.pellets ? 0.9 : 0.6) / dist) + bot.errYaw * 0.2;
    if (bot.rest > 0) bot.rest -= dt;
    else if (bot.seen > k.reaction && onTarget && !throwing && dist < (gun.range ?? 99) + 1) {
      inp.fire = gun.auto ? true : !me.trigger; // single-shot guns need a fresh click
      if ((bot.burst += dt) > k.burst * (gun.charge ? 3 : 1)) { bot.burst = 0; bot.rest = 0.12 + rand(w) * 0.2; }
    }
  } else {
    if (gun.mag && me.ammo[me.cur] < gun.mag * 0.5) inp.reloadPressed = true;
    // Pulse: used on the move, then they go for whoever it showed
    if (me.kit[1] === 'pulse' && me.fightCd <= 0 && (!t || bot.lost > 0.6) && rand(w) < k.wits * dt * 0.4) {
      let near: Player | null = null, d = PULSE.range;
      for (const p of w.players) { const l = Math.hypot(p.x - me.x, p.z - me.z); if (p !== me && p.dead <= 0 && l < d) { near = p; d = l; } }
      if (near) { inp.ability2 = true; bot.goalX = bot.lastX = near.x; bot.goalZ = bot.lastZ = near.z; bot.hasGoal = true; bot.repath = 0; }
    }
    if (gun.special === 'sticky' && t) inp.ads = w.projs.some(p => p.kind === 'sticky' && p.owner === me.id && p.stuck && Math.hypot(p.x - t.x, p.z - t.z) < 3);
    if (t) { bot.goalX = bot.lastX; bot.goalZ = bot.lastZ; bot.hasGoal = true; }
    // being right underneath a raised goal doesn't count as getting there
    if (!bot.hasGoal || (Math.hypot(bot.goalX - me.x, bot.goalZ - me.z) < 2 && Math.abs(nav.h[cellOf(bot.goalX, bot.goalZ)] - me.y) < 0.7)) {
      // head for the busy spots more often than the edges
      const from = w.map.goals.length && rand(w) < 0.25 ? w.map.goals : w.map.spawns, sp = from[Math.floor(rand(w) * from.length)];
      bot.goalX = sp[0]; bot.goalZ = sp[1]; bot.hasGoal = true; bot.repath = 0;
      if (t && bot.lost > 0.5) bot.target = null;
    }
    if ((bot.repath -= dt) <= 0) { bot.repath = 0.6; bot.path = findPath(me.x, me.z, bot.goalX, bot.goalZ); }
    // drop waypoints we can already walk straight past
    const p = bot.path;
    while (p.length > 1 && clearLine(me.x, me.z, cx(p[p.length - 2]), cz(p[p.length - 2]))) p.pop();
    // on and around stairs, line up properly before moving on, and don't sprint past the first step
    const next = p.slice(-3), stepping = next.some(c => Math.abs(nav.h[c] - nav.h[cellOf(me.x, me.z)]) > 0.1);
    while (p.length && Math.hypot(cx(p[p.length - 1]) - me.x, cz(p[p.length - 1]) - me.z) < (stepping ? 0.2 : 0.5)) p.pop();
    if (p.length) {
      wantYaw = Math.atan2(-(cx(p[p.length - 1]) - me.x), -(cz(p[p.length - 1]) - me.z));
      inp.forward = 1;
      inp.sprint = k.strafe > 0.5 && !stepping;
      // near stairs, turn first and then walk, or they swing wide into the side of them
      if (stepping && Math.abs(wrap(wantYaw - me.yaw)) > 0.5) inp.forward = 0;
    } else bot.hasGoal = false;
    // stuck on a corner: hop and pick somewhere else
    bot.stuck = inp.forward && Math.hypot(me.vx, me.vz) < 1 ? bot.stuck + dt : 0;
    if (bot.stuck > 0.6) { inp.jumpPressed = true; bot.hasGoal = false; bot.stuck = 0; }
  }

  if (throwing && t && !visible) { wantYaw = Math.atan2(-(bot.lastX - me.x), -(bot.lastZ - me.z)); wantPitch = lob(range); inp.sprint = false; }
  if (blind) { wantYaw += Math.sin(w.seed) * 0.8; inp.fire = false; }
  // wedged somewhere, or stuck in a stand-off: shake loose and go elsewhere
  if (Math.hypot(me.x - bot.atX, me.z - bot.atZ) > 0.4) { bot.still = 0; bot.atX = me.x; bot.atZ = me.z; }
  else if ((bot.still += dt) > 2.5) {
    if (bot.still > 3) { bot.still = 0; bot.hasGoal = false; bot.path.length = 0; if (!visible) bot.target = null; }
    inp.forward = -1; inp.right = bot.strafe; inp.jumpPressed = bot.still < 2.52;
  }
  const turn = k.turn * dt;
  me.yaw += Math.max(-turn, Math.min(turn, wrap(wantYaw - me.yaw)));
  me.pitch += Math.max(-turn, Math.min(turn, wantPitch - me.pitch));
  return inp;
}
