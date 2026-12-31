// Playing with friends. One player hosts: their game decides everything. Guests send their inputs and get the results back.
// Browsers talk to each other directly. PeerJS's free server is only used to introduce them by room code.
import { Peer, type DataConnection } from 'peerjs';
import { buy, chooseKit, createPlayer, using, emptyInput, removePlayer, addPlayer, rebuild, stepPlayer, type Ev, type Input, type Player, type Proj, type State, type Zone } from './sim';
import { FIGHT_IDS, MOVE_IDS, type FightId, type GearId, type GunId, type Kit, type MoveId, type Skill } from './config';
import type { MapId } from './world';

const VERSION = 16;            // both sides must run the same build
const SEND_EVERY = 3;          // host sends 40 snapshots a second
const DELAY = 10;              // guests see others this many ticks (83 ms) in the past, so movement stays smooth
const PREFIX = 'shootaz-game-';

export interface Lobby { players: string[]; map: MapId | 'random'; limit: number; skill: Skill; bots: number; }
export interface Start { map: MapId; skill: Skill; limit: number; }
interface Hooks {
  status(text: string): void;
  lobby(l: Lobby): void;                                           // guest: waiting for the host to start
  start(id: number, s: Start, roster: Roster): void; // guest: a match begins
  event(e: Ev): void;                                              // guest: something happened
  ended(reason: string): void;                                     // guest: back to playing alone
  people(): void;                                                  // host: someone joined or left
}
export type Roster = [id: number, name: string, look: number][];
interface Guest { conn: DataConnection; id: number; name: string; look: number; kit: Kit; queue: Map<number, Input>; next: number; ready: boolean; heard: number; ping: number; stamp: number; }
type Pose = [id: number, x: number, y: number, z: number, yaw: number, pitch: number, crouched: number, lean: number, dead: number, gun: GunId, kills: number, deaths: number, grapple: Proj['x'][] | 0, gone: number, fight: number, move: number, air: number]; // fight, move: which ability is running, 0 for none
interface Snap { t: number; p: Pose[]; q: [number, Proj['kind'], number, number, number, number, number, number, number, number][]; d: Pose[]; }

export const net = {
  role: 'off' as 'off' | 'host' | 'guest',
  code: '', id: 0, ping: 0,
  live: false,                 // a match is running, rather than everyone waiting in the lobby
  nudge: [0, 0, 0],            // smooths over small corrections from the host
  get online() { return net.role !== 'off'; },
  guests: () => [...guests],
};
let peer: Peer | null = null, hooks: Hooks, guests: Guest[] = [], hostConn: DataConnection | null = null;
let match = 0, info: Start | null = null, room: Lobby | null = null, outbox: Ev[] = [];

// Handy for testing: a different introduction server, or pretend lag in milliseconds.
const debug = (k: string) => { try { return JSON.parse(localStorage.getItem('shootaz-' + k) ?? 'null'); } catch { return null; } };
const lag: { ms: number; jitter: number } | null = debug('lag');
const tidy = (_: string, v: unknown) => typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v;
const send = (c: DataConnection, m: object) => { if (c.open) c.send(JSON.stringify(m, tidy)); };
const receive = (c: DataConnection, fn: (m: any) => void) => c.on('data', d => {
  let m: any; try { m = JSON.parse(String(d)); } catch { return; }
  if (lag) setTimeout(() => fn(m), lag.ms + Math.random() * lag.jitter); else fn(m);
});
const why = (e: { type?: string }) => ({
  'peer-unavailable': 'No game found with that code. Check it, and make sure the host still has the game open.',
  'browser-incompatible': 'This browser can’t connect to other players. Try Chrome or Edge.',
  network: 'Couldn’t reach the matchmaking server. Check your internet connection.',
  'server-error': 'The matchmaking server isn’t answering. Try again in a minute.',
}[e.type ?? ''] ?? 'Couldn’t connect. Some networks block this; try a different network or a phone hotspot.');
const newPeer = (id?: string) => { const o = debug('broker') ?? {}; return id ? new Peer(id, o) : new Peer(o); };

export function leave() {
  for (const g of guests) { send(g.conn, { k: 'bye' }); }
  if (hostConn) send(hostConn, { k: 'bye' });
  const p = peer; peer = null; setTimeout(() => p?.destroy(), 100);
  guests = []; hostConn = null; net.role = 'off'; net.live = false; net.code = ''; net.id = 0; net.nudge = [0, 0, 0]; outbox = [];
}

// ---------------------------------------------------------------- host
export function host(h: Hooks, world: () => State) {
  leave(); hooks = h;
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const code = Array.from({ length: 5 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  const p = peer = newPeer(PREFIX + code);
  h.status('Opening a room…');
  p.on('open', () => { if (peer !== p) return; net.role = 'host'; net.code = code; h.people(); });
  p.on('error', e => { if (peer !== p) return; if ((e as any).type === 'unavailable-id') host(h, world); else if (net.role !== 'host') { leave(); h.ended(why(e as any)); } });
  // losing the introduction server doesn't affect people already playing, but new ones need it
  p.on('disconnected', () => { if (peer === p) setTimeout(() => { if (peer === p && !p.destroyed) p.reconnect(); }, 2000); });
  p.on('connection', conn => {
    const g: Guest = { conn, id: -1, name: '', look: 0, kit: ['dash', 'siphon'], queue: new Map(), next: 1, ready: false, heard: performance.now(), ping: 0, stamp: 0 };
    const drop = () => {
      if (!guests.includes(g)) return;
      guests = guests.filter(q => q !== g);
      if (net.live) { removePlayer(world(), g.id); roster(world()); }
      h.people();
    };
    receive(conn, m => {
      g.heard = performance.now();
      if (m.k === 'hi') {
        if (guests.includes(g)) return;
        if (m.v !== VERSION) { send(conn, { k: 'no', why: 'You have different versions of the game. Get the newest file from the host.' }); return; }
        if (guests.length >= 7) { send(conn, { k: 'no', why: 'That game is full.' }); return; }
        g.name = String(m.name || 'Guest').slice(0, 14); g.look = lookOf(m.look); g.kit = kitOf(m.kit);
        const taken = [room?.players[0], ...guests.map(q => q.name)];
        for (let n = 2, base = g.name; taken.includes(g.name); n++) g.name = `${base} ${n}`;
        guests.push(g);
        // straight into the match if one is running, otherwise into the lobby
        if (net.live) { enter(g, world()); welcome(g, world()); roster(world()); }
        h.people();
      } else if (m.k === 'in' && m.m === match) { g.stamp = m.s; g.ping = m.g; for (const i of m.i) if (i[0] >= g.next) g.queue.set(i[0], unpack(i)); }
      else if (m.k === 'buy' && net.live && m.m === match && guests.includes(g)) buy(world(), world().players[g.id], m.id as GunId | GearId);
      else if (m.k === 'look') { g.look = lookOf(m.look); if (net.live && world().players[g.id]) { world().players[g.id].look = g.look; roster(world()); } }
      else if (m.k === 'kit') { g.kit = kitOf(m.kit); const p = net.live && world().players[g.id]; if (p) chooseKit(world(), p, g.kit); }
      else if (m.k === 'bye') drop();
    });
    conn.on('close', drop); conn.on('error', drop);
  });
}
const unique = (w: State, name: string) => { let n = name, i = 2; while (w.players.some(p => !p.gone && p.name === n)) n = `${name} ${i++}`; return n; };
const lookOf = (v: unknown) => [0, 1, 2].includes(v as number) ? v as number : 0;
const enter = (g: Guest, w: State) => { const p = addPlayer(w, unique(w, g.name)); g.id = p.id; p.look = g.look; p.kit = p.next = g.kit; };
const kitOf = (v: any): Kit => [MOVE_IDS.includes(v?.[0]) ? v[0] : 'dash', FIGHT_IDS.includes(v?.[1]) ? v[1] : 'siphon'];
const running = (ids: readonly (MoveId | FightId)[], p: Player) => ids.findIndex(id => using(p, id)) + 1;
const names = (w: State): Roster => w.players.map(p => [p.id, p.name, p.look]);
function welcome(g: Guest, w: State) { g.queue.clear(); g.next = 1; g.ready = false; g.heard = performance.now(); send(g.conn, { k: 'start', m: match, id: g.id, ...info, r: names(w) }); }
/** Host: tells everyone who is who, after someone joins, leaves or changes character. */
export function roster(w: State) { for (const g of guests) send(g.conn, { k: 'names', m: match, r: names(w) }); }

/** Host: everyone waits together. Call again whenever something about the lobby changes. */
export function hostLobby(l: Lobby) {
  net.live = false; room = l;
  for (const g of guests) send(g.conn, { k: 'lobby', l });
}
/** Host: a new match began. Puts the guests into it. */
export function hostMatch(w: State, s: Start) {
  net.live = true; match = (match + 1) % 1e6; info = s; outbox = [];
  for (const g of guests) enter(g, w);
  for (const g of guests) welcome(g, w);
}
/** Host: the inputs to use for a guest this tick. None if theirs are late, two if they are piling up. */
export function guestInputs(id: number): Input[] {
  const g = guests.find(q => q.id === id), out: Input[] = [];
  if (!g) return out;
  // hold a few back at first, so small hiccups in the connection don't show
  if (!g.ready) { if (g.queue.size < 4) return out; g.ready = true; }
  if (g.queue.size > 40) for (const k of [...g.queue.keys()].sort((a, b) => a - b).slice(0, g.queue.size - 6)) g.queue.delete(k);
  for (let n = g.queue.size > 9 ? 2 : 1; n > 0 && g.queue.size; n--) {
    // inputs are sent several times over, so a gap here is lost for good
    const seq = g.queue.has(g.next) ? g.next : Math.min(...g.queue.keys());
    out.push(g.queue.get(seq)!); g.queue.delete(seq); g.next = seq + 1;
  }
  if (!g.queue.size && !out.length) g.ready = false;
  return out;
}
const pose = (p: Player): Pose => [p.id, p.x, p.y, p.z, p.yaw, p.pitch, +p.crouched, p.lean, Math.min(p.dead, 99), p.slots[p.cur] ?? 'vx9', p.kills, p.deaths, p.grapple ?? 0, +p.gone, running(FIGHT_IDS, p), running(MOVE_IDS, p), +!p.grounded];
const SKIP = new Set(['id', 'name', 'px', 'py', 'pz', 'yaw', 'pitch', 'recoilPitch', 'recoilYaw', 'decoyOf', 'life', 'gone', 'look', 'next']);
const OWN = Object.keys(createPlayer(0, '', 0, 0)).filter(k => !SKIP.has(k)) as (keyof Player)[];

/** Host: call after every tick. */
export function hostSend(w: State) {
  if (!guests.length || !net.live) return;
  outbox.push(...w.events);
  if (w.tick % SEND_EVERY) return;
  const now = performance.now();
  const shared = {
    k: 's', m: match, t: w.tick, p: w.players.map(pose), d: w.decoys.map((d): Pose => { const q = pose(d); q[10] = d.decoyOf; return q; }), // owner goes in the unused kills field
   
    q: w.projs.map(p => [p.id, p.kind, p.owner, p.x, p.y, p.z, p.vx, p.vy, p.vz, +p.stuck]),
    z: w.zones.map(z => [z.kind, z.owner, z.x, z.y, z.z, z.r, z.t, z.box]), w: w.winner, o: Math.max(0, w.over), e: outbox,
  };
  for (const g of [...guests]) {
    if (now - g.heard > 8000) { g.conn.close(); continue; }
    const me = w.players[g.id];
    send(g.conn, { ...shared, a: g.next - 1, me: OWN.map(k => me[k]), y: [me.yaw, me.pitch], s: g.stamp });
  }
  outbox = [];
}

// ---------------------------------------------------------------- guest
let snaps: Snap[] = [], offset: number | null = null, lastT = -1, seq = 0, waiting: [number, Input][] = [], late: { t: number; e: Ev }[] = [], heard = 0;
const clock = () => performance.now() * 0.12; // in ticks
/** The moment of the match a guest is looking at. */
export const seenTick = () => offset === null ? 0 : clock() + offset - DELAY;

export function join(h: Hooks, code: string, name: string, look: number, kit: Kit, world: () => State) {
  leave(); hooks = h;
  const p = peer = newPeer();
  h.status('Connecting…');
  let settled = false;
  const fail = (t: string) => { if (peer !== p) return; leave(); h.ended(t); };
  const timer = setTimeout(() => { if (!settled) fail(why({})); }, 15000);
  p.on('error', e => { if (!settled) { clearTimeout(timer); fail(why(e as any)); } });
  p.on('open', () => {
    if (peer !== p) return;
    // not strictly in order, so one lost packet doesn't hold up the rest
    const c = p.connect(PREFIX + code.trim().toUpperCase(), { reliable: false, serialization: 'raw' });
    c.on('open', () => send(c, { k: 'hi', v: VERSION, name, look, kit }));
    c.on('close', () => fail('The host left the game.'));
    receive(c, m => {
      if (peer !== p) return;
      heard = performance.now();
      if (m.k === 'no') fail(m.why);
      else if (m.k === 'bye') fail('The host ended the game.');
      else if (m.k === 'lobby') {
        settled = true; clearTimeout(timer);
        hostConn = c; net.role = 'guest'; net.code = code.toUpperCase(); net.live = false; net.nudge = [0, 0, 0]; match = -1;
        h.lobby(m.l);
      } else if (m.k === 'start') {
        settled = true; clearTimeout(timer);
        hostConn = c; net.role = 'guest'; net.live = true; net.code = code.toUpperCase(); net.id = m.id; match = m.m;
        snaps = []; late = []; waiting = []; seq = 0; lastT = -1; offset = null; net.nudge = [0, 0, 0];
        h.start(m.id, { map: m.map, skill: m.skill, limit: m.limit }, m.r);
      } else if (m.m !== match || net.role !== 'guest') return;
      else if (m.k === 'names') { for (const [id, n, look] of m.r as Roster) { const p = world().players[id]; if (p) { p.name = n; p.look = look; } } }
      else if (m.k === 's') snapshot(world(), m);
    });
  });
}

// Things a guest already saw and heard the moment they pressed the button.
const PREDICTED = new Set(['jump', 'slide', 'mantle', 'land', 'reload', 'dry', 'swap', 'charge', 'overheat', 'pin', 'throw', 'grapple', 'dash', 'siphon', 'double', 'walljump', 'dart', 'overdrive', 'pulse']);
function snapshot(w: State, m: any) {
  for (const e of m.e as Ev[]) {
    const mine = e.p === net.id;
    if (mine && (PREDICTED.has(e.type) || (e.type === 'shot' && !e.echo))) continue;
    // your own hits and hurts show at once; everything else waits until the moment you see it happen
    if (mine || ('victim' in e && e.victim === net.id)) hooks.event(e); else late.push({ t: m.t, e });
  }
  if (m.t <= lastT) return; // arrived out of order
  lastT = m.t;
  const sample = m.t - clock();
  offset = offset === null || Math.abs(sample - offset) > 40 ? sample : offset + (sample - offset) * 0.08;
  net.ping = Math.round(performance.now() - m.s);
  snaps.push({ t: m.t, p: m.p, q: m.q, d: m.d });
  if (snaps.length > 40) snaps.shift();
  w.winner = m.w; w.over = m.o;
  const walls = (z: Zone[]) => z.filter(q => q.box).map(q => q.box!.min.join()).join('|'), before = walls(w.zones);
  w.zones = m.z.map(([kind, owner, x, y, z, r, t, box]: any): Zone => ({ kind, owner, x, y, z, r, t, box, hp: 1, tick: 1 }));
  if (walls(w.zones) !== before) rebuild(w);
  for (const q of m.p as Pose[]) {
    const p = w.players[q[0]] ??= createPlayer(q[0], '…', 0, 0);
    p.kills = q[10]; p.deaths = q[11];
    if (q[0] !== net.id) { p.dead = q[8]; p.gone = !!q[13]; }
  }

  // yourself: take the host's word, then replay whatever it hadn't seen yet
  const me = w.players[net.id], wasDead = me.dead > 0, old = [me.x, me.y, me.z], aim = [me.yaw, me.pitch, me.recoilPitch, me.recoilYaw];
  OWN.forEach((k, i) => { (me as any)[k] = m.me[i]; });
  me.px = me.x; me.py = me.y; me.pz = me.z;
  waiting = waiting.filter(([s]) => s > m.a);
  const keep = w.events; w.events = [];
  if (me.dead <= 0 && w.over <= 0) for (const [, inp] of waiting) stepPlayer(w, me, inp);
  w.events = keep;
  if (wasDead && me.dead <= 0) { [me.yaw, me.pitch] = m.y; me.recoilPitch = me.recoilYaw = 0; net.nudge = [0, 0, 0]; }
  else {
    [me.yaw, me.pitch, me.recoilPitch, me.recoilYaw] = aim;
    const off = [old[0] - me.x, old[1] - me.y, old[2] - me.z], size = Math.hypot(...off);
    net.nudge = size > 3 ? [0, 0, 0] : net.nudge.map((v, i) => v + off[i]);
  }
}

/** Guest: one tick of your own movement, shown straight away and sent to the host. */
export function guestTick(w: State, input: Input) {
  const me = w.players[net.id];
  const inp: Input = { ...input, aim: [me.yaw, me.pitch, me.recoilPitch, me.recoilYaw], seen: seenTick() };
  waiting.push([++seq, inp]);
  if (waiting.length > 240) waiting.shift();
  if (me.dead <= 0 && w.over <= 0) stepPlayer(w, me, inp);
  else { me.px = me.x; me.py = me.y; me.pz = me.z; }
  if (seq % 2 === 0 && hostConn) send(hostConn, { k: 'in', m: match, s: performance.now(), g: net.ping, i: waiting.slice(-8).map(([s, i]) => pack(s, i)) });
}
export function sendKit(kit: Kit) { if (hostConn) send(hostConn, { k: 'kit', kit }); }
export function sendLook(look: number) { if (hostConn) send(hostConn, { k: 'look', look }); }
export function requestBuy(id: GunId | GearId) { if (hostConn) send(hostConn, { k: 'buy', m: match, id }); }

/** Guest: call once per frame. Places everyone else where they were at the moment being shown. */
export function guestFrame(w: State, dt: number) {
  const k = Math.exp(-14 * dt); net.nudge = net.nudge.map(v => v * k);
  if (net.role === 'guest' && performance.now() - heard > 8000) { leave(); hooks.ended('Lost the connection to the host.'); return; }
  const t = seenTick();
  while (late.length && late[0].t <= t) hooks.event(late.shift()!.e);
  if (!snaps.length) return;
  while (snaps.length > 2 && snaps[1].t <= t) snaps.shift();
  const a = snaps[0], b = snaps[1] ?? a, f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 1;
  const place = (p: Player, x: Pose, y: Pose) => {
    // someone who just respawned or swapped places jumps instead of gliding across the map
    const far = Math.hypot(y[1] - x[1], y[3] - x[3]) > 3, g = far ? 1 : f, mix = (i: 1 | 2 | 3 | 5 | 7) => x[i] + (y[i] - x[i]) * g;
    p.px = p.x = mix(1); p.py = p.y = mix(2); p.pz = p.z = mix(3);
    p.yaw = x[4] + Math.atan2(Math.sin(y[4] - x[4]), Math.cos(y[4] - x[4])) * g; p.pitch = mix(5);
    p.crouched = !!y[6]; p.lean = mix(7); p.dead = y[8]; p.slots = [y[9], null]; p.cur = 0; p.grapple = (y[12] || null) as Player['grapple']; p.fightT = +(y[14] > 0); p.moveT = +(y[15] > 0); p.kit = [MOVE_IDS[y[15] - 1] ?? p.kit[0], FIGHT_IDS[y[14] - 1] ?? p.kit[1]]; p.grounded = !y[16];
  };
  for (const y of b.p) if (y[0] !== net.id && w.players[y[0]]) place(w.players[y[0]], a.p.find(q => q[0] === y[0]) ?? y, y);
  w.decoys = b.d.map(y => {
    const p = w.decoys.find(q => q.id === y[0]) ?? createPlayer(y[0], '', 0, 0);
    place(p, a.d.find(q => q[0] === y[0]) ?? y, y); p.life = 1; p.decoyOf = y[10]; p.look = w.players[y[10]]?.look ?? 0;
    return p;
  });
  w.projs = b.q.map(y => {
    const x = a.q.find(q => q[0] === y[0]) ?? y, at = (i: 3 | 4 | 5) => x[i] + (y[i] - x[i]) * f;
    return { id: y[0], kind: y[1], owner: y[2], x: at(3), y: at(4), z: at(5), px: at(3), py: at(4), pz: at(5), vx: y[6], vy: y[7], vz: y[8], stuck: !!y[9], t: 1, dist: 0, back: false, done: false, hitIds: [] };
  });
}

// ---------------------------------------------------------------- inputs on the wire
const FLAGS = ['sprint', 'crouch', 'crouchPressed', 'jumpPressed', 'fire', 'ads', 'reloadPressed', 'gear1', 'gear2', 'shopping', 'ability1', 'ability2'] as const;
const pack = (s: number, i: Input) => [s, i.forward, i.right, FLAGS.reduce((n, k, b) => n | (i[k] ? 1 << b : 0), 0), i.lean, i.swap, ...i.aim!, i.seen];
function unpack(a: number[]): Input {
  const n = a.map(v => Number.isFinite(v) ? v : 0), i = emptyInput(), clamp = (v: number) => Math.max(-1, Math.min(1, v));
  i.forward = clamp(n[1]); i.right = clamp(n[2]); i.lean = clamp(n[4]); i.swap = n[5];
  FLAGS.forEach((k, b) => { i[k] = !!(n[3] & (1 << b)); });
  i.aim = [n[6], Math.max(-1.54, Math.min(1.54, n[7])), n[8], n[9]]; i.seen = n[10];
  return i;
}
