// Run with: npm test. Checks every gun and piece of equipment in the pure game logic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addPlayer, buy, chooseKit, using, clear, createState, emptyInput, killLimit, removePlayer, step, type Player, type State } from '../src/sim.ts';
import { createBot, updateBot } from '../src/bots.ts';
import { DUEL_MAPS, MAPS, MATCH_MAPS } from '../src/world.ts';
import { ECON, GEAR, GUNS, gunInfo, type GearId, type GunId } from '../src/config.ts';

function arena(dist = 6) {
  const w = createState(3, 'normal', 'range'), [me, foe, third, far] = w.players;
  const put = (p: Player, x: number, z: number) => { p.x = p.px = x; p.z = p.pz = z; };
  put(me, 0, 20); put(foe, 0, 20 - dist); put(third, 25, -35); put(far, -25, -36);
  me.yaw = 0; me.pitch = 0;
  const inp = w.players.map(emptyInput), log: any[] = [];
  const run = (secs: number, each?: (i: number) => void) => {
    for (let i = 0; i < Math.round(secs * 120); i++) { each?.(i); step(w, inp); log.push(...w.events); w.events.length = 0; }
  };
  const give = (id: GunId) => { me.owned.push(id); me.slots[1] = id; me.cur = 1; me.ammo[1] = gunInfo(id).mag; };
  const has = (type: string, kind?: string) => log.some(e => e.type === type && (!kind || e.kind === kind));
  return { w, me, foe, third, inp, run, give, put, has, log };
}
const hold = (s: Player, id: GearId) => { s.gear[0] = { id, n: (GEAR[id] as any).uses ?? 1 }; };

for (const id of Object.keys(GUNS) as GunId[]) test(`${id} kills in a sensible time`, () => {
  const g = gunInfo(id), a = arena(id === 'arc' ? 6 : 5);
  a.give(id); a.me.ads = g.noAds ? 0 : 1; a.inp[0].ads = !g.noAds; a.me.pitch = -0.09; // chest
  let t = 0;
  a.run(8, i => {
    if (!a.foe.deaths) t = i / 120;
    a.me.yaw = -a.me.recoilYaw; a.me.pitch = -0.09 - a.me.recoilPitch;
    a.foe.sinceHurt = 0;                                // no healing, to time the damage itself
    a.inp[0].fire = !a.foe.deaths && (g.auto || i % 12 < 6);
    if (id === 'sticky') { a.me.pitch = -0.2 - a.me.recoilPitch; a.inp[0].fire = i % 60 < 5 && i < 180; a.inp[0].ads = i % 240 > 200; }
  });
  console.log(`   ${id.padEnd(9)} ${t.toFixed(2)}s to kill with body shots`);
  assert.equal(a.foe.deaths, 1); assert.ok(t < 3.2, `took ${t}`);
});

test('ricochet bounces, echo repeats, railgun goes through cover', () => {
  let a = arena(); a.give('ricochet'); a.put(a.foe, 25, -35); a.inp[0].fire = true; a.run(0.1);
  assert.equal(a.log.find(e => e.type === 'shot').segs.length, 2);
  a = arena(); a.give('echo'); a.inp[0].fire = true; a.run(0.05); a.inp[0].fire = false; a.run(0.7);
  assert.deepEqual(a.log.filter(e => e.type === 'shot').map(e => e.echo), [false, true]);
  for (const [gun, dies] of [['rail', true], ['bolt', false]] as const) {
    a = arena(); a.put(a.me, -5, 0); a.put(a.foe, -5, -8); a.foe.health = 10; a.foe.shield = 0; a.give(gun);
    a.me.ads = 1; a.inp[0].ads = true; a.me.pitch = -0.11; // through the 1.2 m wall at chest height
    a.run(1, i => { a.foe.sinceHurt = 0; a.inp[0].fire = i > 5; });
    assert.equal(a.foe.deaths === 1, dies, gun);
  }
});
test('kickback launches you when fired at the floor', () => {
  const a = arena(); a.give('kickback'); a.me.pitch = -1.5; let top = 0;
  a.inp[0].fire = true; a.run(1, () => { top = Math.max(top, a.me.y); });
  assert.ok(top > 2, `reached ${top}`);
});
test('overheater locks, then recovers; disc comes back', () => {
  let a = arena(); a.give('overheat'); a.put(a.foe, 25, -35); a.inp[0].fire = true; a.run(6);
  assert.ok(a.has('overheat')); a.inp[0].fire = false; a.run(3); assert.equal(a.me.heat, 0);
  a = arena(); a.give('disc'); a.put(a.foe, 25, -35); a.inp[0].fire = true; a.run(0.05); a.inp[0].fire = false;
  assert.ok(a.me.discOut); a.run(3); assert.ok(!a.me.discOut && a.has('catch'));
});

test('equipment', () => {
  const thrown = (id: GearId, dist = 6, pitch = -0.1, secs = 3) => {
    const a = arena(dist); hold(a.me, id); a.me.pitch = pitch;
    a.inp[0].gear1 = true; a.run(0.1); a.inp[0].gear1 = false; a.run(secs);
    assert.equal(a.me.gear[0], null, `${id} is used up`); return a;
  };
  assert.ok(thrown('frag', 7).has('boom', 'frag'));
  assert.equal(thrown('knife', 6, -0.05).foe.deaths, 1);
  let a = thrown('molotov', 6, -0.3); assert.ok(a.has('boom', 'molotov') && a.log.some(e => e.type === 'hurt' && e.victim === 1));
  a = thrown('smoke'); assert.ok(a.w.zones.some(z => z.kind === 'smoke'));
  a = thrown('flash', 6, -0.1, 1.2); assert.ok(a.has('boom', 'flash') && a.me.blind > 0.5);
  a = thrown('swap', 6, 0, 1); assert.ok(a.me.z < 15 && a.foe.z > 19);
  a = arena(6); hold(a.me, 'impulse'); let moved = 0; a.me.pitch = -0.3; a.inp[0].gear1 = true; a.run(0.1); a.inp[0].gear1 = false;
  a.run(1, () => { moved = Math.max(moved, a.foe.y); }); assert.ok(moved > 0.4); assert.equal(a.foe.health, 100);
  a = arena(4); hold(a.me, 'hole'); a.inp[0].gear1 = true; a.run(0.1); a.inp[0].gear1 = false; const z = a.foe.z; a.run(3); assert.ok(Math.abs(a.foe.z - z) > 1);
  const instant = (id: GearId, pitch = 0) => { const q = arena(12); hold(q.me, id); q.me.pitch = pitch; q.inp[0].gear1 = true; q.run(0.02); return q; };
  a = instant('wall'); assert.equal(a.w.solids.length, createState().solids.length + 1); a.w.zones[0].hp = 0; a.run(0.02); assert.equal(a.w.solids.length, createState().solids.length);
  a = instant('decoy'); assert.equal(a.w.decoys.length, 1); a.run(7); assert.equal(a.w.decoys.length, 0);
  a = instant('pad'); a.inp[0].forward = 1; let top = 0; a.run(1.5, () => { top = Math.max(top, a.me.y); }); assert.ok(top > 3);
  a = instant('grapple', 0.05); assert.ok(a.me.grapple); a.run(0.8); assert.ok(a.me.z < 12); assert.equal(a.me.gear[0]!.n, 1);
});

test('shop rules', () => {
  const { w, me, foe } = arena(), id = 'overheat';
  assert.match(buy(w, me, id), /LMG/); me.points = 940;
  assert.equal(buy(w, me, 'lmg'), ''); assert.match(buy(w, me, id), /points/);
  me.points = 750; assert.equal(buy(w, me, id), ''); assert.equal(me.points, 0); assert.deepEqual(me.slots, ['vx9', 'overheat']);
  me.sinceHurt = 1; assert.equal(buy(w, me, 'lmg'), 'In combat'); me.sinceHurt = 9; assert.equal(buy(w, me, 'lmg'), '');
  foe.points = 500; assert.equal(buy(w, foe, 'plate'), ''); assert.equal(foe.shield, 100); assert.match(buy(w, foe, 'plate'), /Already/);
});
test('guns and unused equipment survive death, points are paid', () => {
  const a = arena(); a.give('lmg'); hold(a.me, 'frag'); a.me.health = 1; a.me.shield = 0;
  a.foe.yaw = Math.PI; a.inp[1].fire = true; a.foe.pitch = -0.09; a.run(0.3); a.inp[1].fire = false;
  assert.equal(a.me.deaths, 1); assert.equal(a.me.points, ECON.death); assert.ok(a.foe.points >= ECON.kill);
  a.inp[0].shopping = true; a.run(4); assert.ok(a.me.dead > 0, 'waits while shopping'); a.inp[0].shopping = false; a.run(0.1);
  assert.ok(a.me.dead <= 0); assert.deepEqual(a.me.slots, ['vx9', 'lmg']); assert.equal(a.me.ammo[1], 90); assert.equal(a.me.gear[0]!.id, 'frag');
});

for (const id of [...MATCH_MAPS, ...DUEL_MAPS]) test(`${id}: spawns are clear, connected and hidden from each other`, () => {
  const m = MAPS[id], [fx, fz, w, d] = m.floor, r = 0.4;
  const solid = (x: number, z: number) => Math.abs(x - fx) > w / 2 - r || Math.abs(z - fz) > d / 2 - r || m.boxes.some(b => x + r > b.min[0] && x - r < b.max[0] && z + r > b.min[2] && z - r < b.max[2]);
  for (const [x, z] of m.spawns) assert.ok(!solid(x, z), `spawn ${x},${z}`);
  const seen = new Set<string>(), todo = [[Math.round(m.spawns[0][0] * 2), Math.round(m.spawns[0][1] * 2)]];
  while (todo.length) { const [a, b] = todo.pop()!, k = `${a},${b}`; if (seen.has(k) || solid(a / 2, b / 2)) continue; seen.add(k); todo.push([a + 1, b], [a - 1, b], [a, b + 1], [a, b - 1]); }
  for (const [x, z] of m.spawns) assert.ok(seen.has(`${Math.round(x * 2)},${Math.round(z * 2)}`), `spawn ${x},${z} is cut off`);
  createState(1, 'normal', id);
  let far = 0, pairs = 0; const pts = [...seen].filter((_, i) => i % 23 === 0).map(k => k.split(',').map(v => +v / 2));
  for (let i = 0; i < pts.length; i++) for (let j = 0; j < i; j++) { pairs++; if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) > 25 && clear([pts[i][0], 1.65, pts[i][1]], [pts[j][0], 1.65, pts[j][1]])) far++; }
  assert.ok(far / pairs < 0.05, `${(100 * far / pairs).toFixed(1)}% of spots see over 25 m`);
});
test('The Crown: stairs walk up without jumping, walls cannot be topped', () => {
  const w = createState(1, 'normal', 'crown'), me = w.players[0], inp = w.players.map(emptyInput);
  Object.assign(me, { x: 5.5, z: -5, yaw: Math.PI / 2 }); inp[0].forward = 1; let top = 0; // walk along the stairs, towards -x
  for (let i = 0; i < 200; i++) { step(w, inp); top = Math.max(top, me.y); assert.ok(!w.events.some(e => e.type === 'jump' || (e.type === 'mantle' && e.p === 0))); w.events.length = 0; }
  assert.ok(Math.abs(top - 2.6) < 0.01, `reached ${top}`);
  me.vy = 30; me.grounded = false; for (let i = 0; i < 100; i++) { step(w, inp); assert.ok(me.y <= MAPS.crown.cap + 1e-6); }
});
test('bots reach the top of The Crown', () => {
  const w = createState(1, 'normal', 'crown'), bot = createBot(1), idle = emptyInput(); let top = 0;
  Object.assign(w.players[0], { x: 23, z: 23 }); w.players[0].dead = 1e9;
  for (let i = 0; i < 120 * 40 && top < 2.5; i++) { bot.goalX = 2.8; bot.goalZ = 2.8; bot.hasGoal = true; step(w, [idle, updateBot(w, bot, 1 / 120)]); top = Math.max(top, w.players[1].y); }
  assert.ok(top >= 2.5, `only got to ${top}`);
});

test('leaning works while sprinting', () => {
  const a = arena(30); Object.assign(a.inp[0], { forward: 1, sprint: true, lean: 1 }); a.run(0.5);
  assert.ok(a.me.sprinting && a.me.lean === 1, `sprinting ${a.me.sprinting}, lean ${a.me.lean}`);
});

test('duel maps: the two starting spots cannot see each other', () => {
  for (const id of DUEL_MAPS) { const w = createState(1, 'normal', id), [a, b] = w.players; assert.ok(!clear([a.x, 1.65, a.z], [b.x, 1.65, b.z]), id); }
});
test('match length: 10 for two players, 20 for more, or whatever was chosen', () => {
  const w = createState(1); assert.equal(killLimit(w), 10);
  addPlayer(w, 'Friend'); assert.equal(killLimit(w), 20);
  removePlayer(w, 2); assert.equal(killLimit(w), 10); assert.equal(addPlayer(w, 'Back').id, 2);
  assert.equal(killLimit(createState(4, 'normal', 'crown', 5)), 5);
});
test('a guest is judged by what was on their screen', () => {
  const shot = (seen: boolean) => {
    const a = arena(8); let k = 0;
    // the enemy runs sideways; the guest aims where they were 20 ticks ago
    a.run(1, i => { a.foe.x = -4 + i * 0.05; k = i; });
    const past = -4 + (k - 20) * 0.05, yaw = Math.atan2(-(past - a.me.x), 8);
    a.me.ads = 1; a.inp[0].ads = true;
    Object.assign(a.inp[0], { fire: true, aim: [yaw, -0.06, 0, 0], seen: seen ? a.w.tick - 20 : undefined });
    const x = a.foe.x; a.run(1 / 120); assert.equal(a.foe.x, x, 'nobody is left out of place');
    return a.has('hurt');
  };
  assert.equal(shot(true), true); assert.equal(shot(false), false);
});
test('players on other computers move only when their inputs arrive', () => {
  const w = createState(0, 'normal', 'courtyard'), g = addPlayer(w, 'Guest'), go = { ...emptyInput(), forward: 1 }, x = g.x, z = g.z;
  step(w, [emptyInput(), []]); assert.deepEqual([g.x, g.z], [x, z]);
  for (let i = 0; i < 20; i++) step(w, [emptyInput(), [go]]);
  const one = Math.hypot(g.x - x, g.z - z), before = [g.x, g.z]; step(w, [emptyInput(), [go, go]]);
  assert.ok(one > 0.5 && Math.hypot(g.x - before[0], g.z - before[1]) > 0.08);
});

test('dash: a quick burst that stops at walls, and a kill makes it ready again', () => {
  const a = arena(20); a.inp[0].ability1 = true; a.inp[0].right = 1; const x = a.me.x; a.run(1 / 120); a.inp[0].ability1 = false; a.inp[0].right = 0; a.run(0.3);
  const went = a.me.x - x; assert.ok(went > 3 && went < 6, `went ${went.toFixed(1)} m`); assert.ok(a.me.moveCd > 1.5);
  a.inp[0].ability1 = true; const y = a.me.x; a.run(0.2); assert.ok(Math.abs(a.me.x - y) < 1, 'still cooling down'); a.inp[0].ability1 = false;
  a.put(a.me, 0, 20); a.put(a.foe, 0, 14); a.foe.health = 1; a.foe.shield = 0; a.me.pitch = -0.09; a.me.vx = 0; a.inp[0].fire = true; a.run(0.1);
  assert.equal(a.foe.deaths, 1); assert.equal(a.me.moveCd, 0);
  const b = arena(20); b.put(b.me, 28, 0); b.me.yaw = -Math.PI / 2; b.inp[0].ability1 = true; b.run(0.4); assert.ok(b.me.x < 29, `x ${b.me.x}`);
});
test('siphon turns damage into shield, and only while it lasts', () => {
  const a = arena(6); a.me.shield = 0; a.me.sinceHurt = 0; a.me.pitch = -0.09; a.foe.health = 1000;
  a.inp[0].ability2 = true; a.run(1 / 120); a.inp[0].ability2 = false; a.inp[0].fire = true; a.me.ads = 1; a.inp[0].ads = true; a.run(0.05);
  assert.ok(Math.abs(a.me.shield - 20 * 0.35) < 0.01, `shield ${a.me.shield}`);
  a.run(1, () => { a.me.pitch = -0.09 - a.me.recoilPitch; a.me.yaw = -a.me.recoilYaw; }); assert.ok(a.me.shield > 50 && a.me.shield <= 100);
  a.inp[0].fire = false; a.run(2.5); assert.equal(a.me.fightT, 0); assert.ok(a.me.fightCd > 1);
});

test('the hit shape is slim, round, and the same whichever way someone faces', () => {
  const hits = (off: number, up: number, yaw: number, crouched = false, look = 0) => {
    const w = createState(1, 'easy', 'range'), [a, b] = w.players; w.targets = [];
    Object.assign(a, { x: 0, z: 10, yaw: Math.atan2(-off, 8), pitch: Math.atan2(up - 1.65, Math.hypot(off, 8)) });
    Object.assign(b, { x: 0, z: 2, yaw, crouched, look });
    a.ads = 1; const i = emptyInput(); i.fire = i.ads = true;
    const aim = [a.yaw, a.pitch, 0, 0] as [number, number, number, number]; i.aim = aim;
    step(w, [i, { ...emptyInput(), crouch: crouched }]);
    const e = w.events.find(q => q.type === 'hurt'); return e && e.type === 'hurt' ? (e.head ? 'head' : 'body') : 'miss';
  };
  for (const yaw of [0, 0.8, 1.57, 3]) for (const look of [0, 1, 2]) {
    assert.equal(hits(0, 1.65, yaw, false, look), 'head'); assert.equal(hits(0.12, 1.65, yaw, false, look), 'head');
    assert.equal(hits(0.25, 1.2, yaw, false, look), 'body'); assert.equal(hits(0.34, 1.2, yaw, false, look), 'miss');
    assert.equal(hits(0.15, 0.4, yaw, false, look), 'body'); assert.equal(hits(0.28, 0.4, yaw, false, look), 'miss');
  }
  assert.equal(hits(0, 0.95, 0, true), 'head'); assert.equal(hits(0, 1.3, 0, true), 'miss');
});

test('double jump: higher, turns in the air, once per landing, and only for those who picked it', () => {
  const peak = (kit: any, again: boolean) => { const a = arena(20); a.me.kit = kit; a.inp[0].jumpPressed = true; let top = 0, jumps = 0; a.run(1.2, i => { a.inp[0].jumpPressed = i === 0 || (again && (i === 30 || i === 45 || i === 60)); top = Math.max(top, a.me.y); }); jumps = a.log.filter(e => e.p === 0 && e.type === 'double').length; return { top, jumps }; };
  const one = peak(['dash', 'siphon'], true), two = peak(['double', 'siphon'], true);
  assert.equal(one.jumps, 0); assert.equal(two.jumps, 1); assert.ok(two.top > one.top + 0.9, `${one.top} ${two.top}`);
  const a = arena(20); a.me.kit = ['double', 'siphon']; a.inp[0].forward = 1; a.run(0.3); a.run(0.4, i => { a.inp[0].jumpPressed = i === 0 || i === 24; if (i === 24) { a.inp[0].forward = -1; } });
  assert.ok(a.me.vz > 5, `turned round, vz ${a.me.vz}`);
});
test('wall jump: kicks away from a wall, can chain, and never gets on top of the outer walls', () => {
  const a = arena(20); a.me.kit = ['double', 'siphon']; a.put(a.me, 28.5, 0); a.me.yaw = -Math.PI / 2;
  a.run(0.3, i => { a.inp[0].jumpPressed = i === 0 || i === 20; });
  const e = a.log.find(q => q.type === 'walljump'); assert.ok(e, 'no wall jump'); assert.ok(e.n[0] < -0.9 && a.me.vx < -5); assert.equal(a.me.airJump, true);
  for (const id of [...MATCH_MAPS, ...DUEL_MAPS]) {
    const w = createState(1, 'easy', id), me = w.players[0], other = w.players[1]; me.kit = ['double', 'siphon']; let top = 0;
    for (let n = 0; n < 9000; n++) { // mash jump while running into everything
      if (n % 240 === 0) { me.yaw = n * 1.7; } other.dead = 5;
      step(w, [{ ...emptyInput(), forward: 1, sprint: true, right: n % 500 < 250 ? 1 : -1, jumpPressed: n % 9 === 0 }, emptyInput()]); w.events.length = 0; top = Math.max(top, me.y);
    }
    assert.ok(top <= w.map.cap + 1.36 && top < 5.95, `${id} reached ${top}`);
    const lim = Math.max(w.map.floor[2], w.map.floor[3]) / 2 + 1; assert.ok(Math.abs(me.x) < lim && Math.abs(me.z) < lim, `${id} got out`);
  }
});
test('dart is about 2.5 times as fast and wears off', () => {
  const a = arena(20); a.me.kit = ['dart', 'siphon']; a.put(a.me, 0, 30); a.inp[0].forward = 1; a.run(0.5); const v = Math.hypot(a.me.vx, a.me.vz);
  a.inp[0].ability1 = true; a.run(1 / 120); a.inp[0].ability1 = false; a.run(0.5); const f = Math.hypot(a.me.vx, a.me.vz); assert.ok(Math.abs(f / v - 2.5) < 0.05, `${f / v}`);
  a.put(a.me, 0, 30); a.run(1.5); a.put(a.me, 0, 30); a.run(0.4); assert.ok(Math.hypot(a.me.vx, a.me.vz) < v + 0.1);
});
test('overdrive halves reloads, pulse runs its second, and new picks wait for the next life', () => {
  const time = (on: boolean) => { const a = arena(20); a.me.kit = ['dash', 'overdrive']; a.me.ammo[0] = 1; a.inp[0].ability2 = on; a.inp[0].reloadPressed = true; let t = 0; a.run(3, i => { if (i > 0) { a.inp[0].ability2 = a.inp[0].reloadPressed = false; } if (a.me.ammo[0] < 5) t = i; }); return t; };
  assert.ok(Math.abs(time(false) / time(true) - 2) < 0.1);
  const a = arena(20); chooseKit(a.w, a.me, ['dart', 'pulse']); assert.deepEqual(a.me.kit, ['dash', 'siphon']);
  a.me.dead = 1; chooseKit(a.w, a.me, ['dart', 'pulse']); assert.deepEqual(a.me.kit, ['dart', 'pulse']); a.run(1.1); assert.equal(a.me.dead, 0); assert.deepEqual(a.me.kit, ['dart', 'pulse']);
  a.inp[0].ability2 = true; a.run(0.1); a.inp[0].ability2 = false; assert.ok(using(a.me, 'pulse') && a.has('pulse')); a.run(1); assert.ok(!using(a.me, 'pulse'));
  a.me.kit = ['dash', 'siphon']; a.me.next = ['double', 'overdrive']; a.me.dead = 0.1; a.run(0.2); assert.deepEqual(a.me.kit, ['double', 'overdrive']);
});
