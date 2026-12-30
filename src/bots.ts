// Bots only produce the same Input a human would, so they obey the same movement and gun rules.
import { MOVE, SKILL } from './config';
import { BOXES, SPAWNS } from './world';
import { emptyInput, eyeHeight, eyePos, height, rand, rayBox, type Input, type Player, type State } from './sim';

// ---- navigation grid (1 m cells, ground level) ----
const X0 = -29, Z0 = -39, W = 58, D = 68;
const blocked = new Uint8Array(W * D);
for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
  const x = X0 + i + 0.5, z = Z0 + j + 0.5, r = MOVE.radius + 0.15;
  blocked[j * W + i] = BOXES.some(b => x + r > b.min[0] && x - r < b.max[0] && z + r > b.min[2] && z - r < b.max[2] && b.max[1] > 0.35 && b.min[1] < 1.8) ? 1 : 0;
}
const prev = new Int32Array(W * D), queue = new Int32Array(W * D);
const cellOf = (x: number, z: number) =>
  Math.max(0, Math.min(D - 1, Math.floor(z - Z0))) * W + Math.max(0, Math.min(W - 1, Math.floor(x - X0)));
const cx = (c: number) => X0 + (c % W) + 0.5, cz = (c: number) => Z0 + Math.floor(c / W) + 0.5;

function clearLine(x0: number, z0: number, x1: number, z1: number) {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 2);
  for (let i = 1; i <= n; i++) if (blocked[cellOf(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n)]) return false;
  return true;
}

function findPath(fx: number, fz: number, tx: number, tz: number): number[] {
  const start = cellOf(fx, fz), goal = cellOf(tx, tz);
  prev.fill(-1); prev[start] = start; queue[0] = start;
  let head = 0, tail = 1, best = start, bestD = 1e9;
  while (head < tail) {
    const c = queue[head++];
    const d = Math.abs(cx(c) - tx) + Math.abs(cz(c) - tz);
    if (d < bestD) { bestD = d; best = c; }
    if (c === goal) break;
    const i = c % W;
    for (const n of [i > 0 ? c - 1 : -1, i < W - 1 ? c + 1 : -1, c - W, c + W]) {
      if (n < 0 || n >= W * D || prev[n] >= 0 || blocked[n]) continue;
      prev[n] = c; queue[tail++] = n;
    }
  }
  const path: number[] = [];
  for (let c = best; c !== start; c = prev[c]) path.push(c);
  return path; // goal first, next step last
}

// ---- perception ----
// Returns the point on b that a can see (chest preferred, else head), or null.
function canSee(a: Player, b: Player): number[] | null {
  const o = eyePos(a), head = eyePos(b);
  for (const p of [[b.x, b.y + height(b) * 0.6, b.z], [head[0], head[1], head[2]]]) {
    const d = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    if (!BOXES.some(box => rayBox(o, d, box.min, box.max) < 1)) return p;
  }
  return null;
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function createBot(id: number) {
  return {
    id, input: emptyInput(), target: -1, seen: 0, lost: 9, lastX: 0, lastZ: 0, think: id * 0.02,
    path: [] as number[], repath: 0, goalX: 0, goalZ: 0, hasGoal: false,
    strafe: 1, strafeT: 0, errYaw: 0, errPitch: 0, errT: 0, burst: 0, rest: 0, head: false, stuck: 0,
  };
}
export type Bot = ReturnType<typeof createBot>;

export function updateBot(w: State, bot: Bot, dt: number): Input {
  const me = w.players[bot.id], inp = bot.input, k = SKILL[w.skill];
  inp.forward = inp.right = 0;
  inp.sprint = inp.crouch = inp.crouchPressed = inp.jumpPressed = inp.fire = inp.ads = inp.reloadPressed = false;
  if (me.dead > 0) { bot.target = -1; bot.hasGoal = false; bot.path.length = 0; return inp; }

  // look for someone a few times a second
  if ((bot.think -= dt) <= 0) {
    bot.think = 0.1;
    let best = -1, bestScore = 1e9;
    for (const p of w.players) {
      if (p === me || p.dead > 0) continue;
      const dist = Math.hypot(p.x - me.x, p.z - me.z);
      const off = Math.abs(wrap(Math.atan2(-(p.x - me.x), -(p.z - me.z)) - me.yaw));
      const alerted = p.id === bot.target || (me.sinceHurt < 1.5 && me.lastAttacker === p.id);
      if (!alerted && ((off > 1.1 && dist > 5) || dist > 55)) continue; // behind them or too far
      if (!canSee(me, p)) continue;
      const score = dist - (alerted ? 12 : 0);
      if (score < bestScore) { best = p.id; bestScore = score; }
    }
    if (best >= 0) {
      if (best !== bot.target) { bot.seen = 0; bot.head = rand(w) < k.head; bot.errT = 0; }
      bot.target = best; bot.lost = 0;
    } else if (bot.target >= 0) bot.lost += 0.1;
    // shot by someone they can't see: go and look
    if (best < 0 && me.sinceHurt < 0.2 && me.lastAttacker >= 0) {
      const a = w.players[me.lastAttacker];
      bot.lastX = a.x; bot.lastZ = a.z; bot.goalX = a.x; bot.goalZ = a.z; bot.hasGoal = true; bot.repath = 0;
    }
  }

  const t = bot.target >= 0 ? w.players[bot.target] : null;
  if (t && (t.dead > 0 || bot.lost > 4)) { bot.target = -1; return inp; }
  const visible = !!t && bot.lost === 0;

  let wantYaw = me.yaw, wantPitch = 0;
  if (t && visible) {
    bot.lastX = t.x; bot.lastZ = t.z; bot.seen += dt;
    const seenAt = canSee(me, t) ?? [t.x, t.y + height(t) * 0.6, t.z];
    const headAt = eyePos(t), headOnly = seenAt[1] > t.y + height(t) * 0.7;
    const aim = bot.head || headOnly ? headAt : seenAt;
    const dx = aim[0] - me.x, dz = aim[2] - me.z, dist = Math.hypot(dx, dz);
    if ((bot.errT -= dt) <= 0) {
      // aim error: wanders, and tightens the longer they have had sight of you
      const tight = Math.max(0.45, 1.3 - bot.seen * 0.5);
      bot.errT = 0.22;
      bot.errYaw = (rand(w) - 0.5) * 2 * k.error * tight * Math.PI / 180;
      bot.errPitch = (rand(w) - 0.5) * k.error * tight * Math.PI / 180;
    }
    wantYaw = Math.atan2(-dx, -dz) + bot.errYaw - me.recoilYaw * k.recoil;
    wantPitch = Math.atan2(aim[1] - (me.y + eyeHeight(me)), dist) + bot.errPitch - me.recoilPitch * k.recoil;

    if ((bot.strafeT -= dt) <= 0) { bot.strafeT = 0.35 + rand(w) * 0.8; bot.strafe = rand(w) < 0.5 ? -1 : 1; if (rand(w) < k.jump * 0.4) inp.jumpPressed = true; }
    inp.right = rand(w) < 1 && k.strafe > 0 ? bot.strafe : 0;
    if (bot.strafeT > k.strafe * 1.2) inp.right = 0; // weaker bots stand still more
    inp.forward = dist > 18 ? 1 : dist < 6 ? -1 : 0;
    inp.ads = dist > 11;

    const onTarget = Math.abs(wrap(wantYaw - me.yaw)) < Math.max(0.05, 0.6 / dist) + bot.errYaw * 0.2;
    if (bot.rest > 0) bot.rest -= dt;
    else if (bot.seen > k.reaction && onTarget) {
      inp.fire = true;
      if ((bot.burst += dt) > k.burst) { bot.burst = 0; bot.rest = 0.12 + rand(w) * 0.2; }
    }
  } else {
    if (me.ammo < 15) inp.reloadPressed = true;
    if (t) { bot.goalX = bot.lastX; bot.goalZ = bot.lastZ; bot.hasGoal = true; }
    if (!bot.hasGoal || Math.hypot(bot.goalX - me.x, bot.goalZ - me.z) < 2) {
      const sp = SPAWNS[Math.floor(rand(w) * SPAWNS.length)];
      bot.goalX = sp[0]; bot.goalZ = sp[1]; bot.hasGoal = true; bot.repath = 0;
      if (t && bot.lost > 0.5) bot.target = -1;
    }
    if ((bot.repath -= dt) <= 0) { bot.repath = 0.6; bot.path = findPath(me.x, me.z, bot.goalX, bot.goalZ); }
    // drop waypoints we can already walk straight past
    const p = bot.path;
    while (p.length > 1 && clearLine(me.x, me.z, cx(p[p.length - 2]), cz(p[p.length - 2]))) p.pop();
    while (p.length && Math.hypot(cx(p[p.length - 1]) - me.x, cz(p[p.length - 1]) - me.z) < 0.5) p.pop();
    if (p.length) {
      wantYaw = Math.atan2(-(cx(p[p.length - 1]) - me.x), -(cz(p[p.length - 1]) - me.z));
      inp.forward = 1;
      inp.sprint = k.strafe > 0.5;
    } else bot.hasGoal = false;
    // stuck on a corner: hop and pick somewhere else
    bot.stuck = inp.forward && Math.hypot(me.vx, me.vz) < 1 ? bot.stuck + dt : 0;
    if (bot.stuck > 0.6) { inp.jumpPressed = true; bot.hasGoal = false; bot.stuck = 0; }
  }

  const turn = k.turn * dt;
  me.yaw += Math.max(-turn, Math.min(turn, wrap(wantYaw - me.yaw)));
  me.pitch += Math.max(-turn, Math.min(turn, wantPitch - me.pitch));
  return inp;
}
