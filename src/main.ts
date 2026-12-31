import { GUN, MATCH, TICK, VITALS, type Skill } from './config';
import { createState, step, look, eyeHeight, emptyInput, type State, type Ev } from './sim';
import { createBot, updateBot, type Bot } from './bots';
import { createView } from './view';
import { initAudio, setVolume, sfx } from './audio';
import { HITS, HEADS } from './hitsounds';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const canvas = $<HTMLCanvasElement>('game');
let world: State;
let bots: Bot[] = [];
const view = createView(canvas);

const settings: Record<string, number> = { sens: 1.2, adsSens: 0.85, fov: 103, scale: 1, vol: 0.6 };
Object.assign(settings, { hitFx: 0, headFx: 0, soundSet: 0 });
const choices: Record<string, string> = { mode: 'match', skill: 'normal', bots: '4' };
try { Object.assign(choices, JSON.parse(localStorage.getItem('shootaz-match') ?? '{}')); } catch { /* storage unavailable */ }
try { Object.assign(settings, JSON.parse(localStorage.getItem('shootaz') ?? '{}')); } catch { /* storage unavailable */ }
// the sound list changed, so an old saved pick would point at the wrong sound
if (settings.soundSet !== 2) Object.assign(settings, { hitFx: 0, headFx: 0, soundSet: 2 });
for (const key of Object.keys(settings)) {
  const el = $<HTMLInputElement>(key); if (el?.type !== 'range') continue;
  const out = el.nextElementSibling as HTMLElement;
  el.value = String(settings[key]); out.textContent = el.value;
  el.oninput = () => {
    settings[key] = +el.value; out.textContent = el.value;
    if (key === 'scale') view.resize(settings.scale);
    if (key === 'vol') setVolume(settings.vol);
    save();
  };
}
const save = () => {
  try {
    localStorage.setItem('shootaz', JSON.stringify(settings));
    localStorage.setItem('shootaz-match', JSON.stringify(choices));
    localStorage.setItem('shootaz-binds', JSON.stringify(binds));
  } catch { /* ignore */ }
};
function newGame() {
  document.getElementById('killfeed')!.textContent = '';
  const n = choices.mode === 'range' ? 0 : +choices.bots;
  world = createState(n, choices.skill as Skill);
  bots = Array.from({ length: n }, (_, i) => createBot(i + 1));
  (window as any).__game = { world, step, updateBot, bots };
}
for (const key of Object.keys(choices)) {
  const el = $<HTMLSelectElement>(key);
  el.value = choices[key];
  el.onchange = () => { choices[key] = el.value; save(); newGame(); $('play').textContent = 'CLICK TO PLAY'; };
}
for (const key of ['hitFx', 'headFx']) {
  const el = $<HTMLSelectElement>(key);
  el.append(...(key === 'hitFx' ? HITS : HEADS).map((h, i) => new Option(h.name, String(i))));
  el.value = String(settings[key]);
  el.onchange = () => {
    settings[key] = +el.value; save(); initAudio(settings.vol);
    key === 'hitFx' ? sfx.hit(settings[key]) : sfx.head(settings[key]); // preview
  };
}

// ---- key bindings ----
const ACTIONS = { forward: 'Forward', back: 'Back', left: 'Left', right: 'Right', jump: 'Jump / mantle', sprint: 'Sprint', crouch: 'Crouch / slide', reload: 'Reload', leanLeft: 'Lean left (hold)', leanRight: 'Lean right (hold)' };
type Action = keyof typeof ACTIONS;
const DEFAULTS: Record<Action, string[]> = { forward: ['KeyW'], back: ['KeyS'], left: ['KeyA'], right: ['KeyD'], jump: ['Space'], sprint: ['ShiftLeft', 'ShiftRight'], crouch: ['KeyC', 'ControlLeft'], reload: ['KeyR'], leanLeft: ['KeyQ'], leanRight: ['KeyE'] };
const binds = structuredClone(DEFAULTS);
try {
  const saved = JSON.parse(localStorage.getItem('shootaz-binds') ?? '{}');
  for (const a of Object.keys(DEFAULTS) as Action[]) if (saved[a]) binds[a] = saved[a];
} catch { /* storage unavailable */ }
let rebinding: Action | null = null;
const keyName = (c: string) => c.replace(/^Key|^Digit/, '');
function drawBinds() {
  const root = $('binds'); root.textContent = '';
  for (const a of Object.keys(ACTIONS) as Action[]) {
    const row = document.createElement('label'), b = document.createElement('button');
    row.textContent = ACTIONS[a];
    b.textContent = rebinding === a ? 'press a key…' : binds[a].map(keyName).join(' / ');
    b.onclick = e => { e.preventDefault(); rebinding = a; drawBinds(); };
    row.append(b); root.append(row);
  }
}
$('reset').onclick = () => { Object.assign(binds, structuredClone(DEFAULTS)); save(); drawBinds(); };
drawBinds();
$('full').onclick = () => {
  if (document.fullscreenElement) { document.exitFullscreen(); return; }
  document.documentElement.requestFullscreen?.().then(() => (navigator as any).keyboard?.lock?.()).catch(() => {});
};
newGame();
view.resize(settings.scale);
addEventListener('resize', () => view.resize(settings.scale));

let playing = false;
const keys = new Set<string>();
const mouse = [false, false, false];
const queued = new Set<Action>(); // presses that must survive until the next sim tick
let fireQ = false;
let dx = 0, dy = 0, frameDX = 0, frameDY = 0;

$('play').onclick = async () => {
  initAudio(settings.vol);
  rebinding = null; drawBinds();
  try { await (canvas as any).requestPointerLock({ unadjustedMovement: true }); }
  catch { canvas.requestPointerLock(); }
};
document.addEventListener('pointerlockchange', () => {
  playing = document.pointerLockElement === canvas;
  $('menu').style.display = playing ? 'none' : 'flex';
  $('play').textContent = 'RESUME';
  if (!playing) { keys.clear(); mouse.fill(false); }
});
addEventListener('mousemove', e => { if (playing) { dx += e.movementX; dy += e.movementY; } });
addEventListener('mousedown', e => { if (!playing) return; mouse[e.button] = true; if (e.button === 0) fireQ = true; e.preventDefault(); });
addEventListener('mouseup', e => { mouse[e.button] = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (rebinding) {
    e.preventDefault();
    if (e.code !== 'Escape') {
      for (const a of Object.keys(binds) as Action[]) binds[a] = binds[a].filter(c => c !== e.code);
      binds[rebinding] = [e.code];
      save();
    }
    rebinding = null; drawBinds(); return;
  }
  if (!playing) return;
  e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  for (const a of Object.keys(binds) as Action[]) if (binds[a].includes(e.code)) {
    queued.add(a);
  }
});
addEventListener('keyup', e => { if (playing) e.preventDefault(); keys.delete(e.code); });
addEventListener('beforeunload', e => { if (playing) e.preventDefault(); });

const input = emptyInput();
const held = (a: Action) => binds[a].some(c => keys.has(c));
function readInput() {
  input.forward = +held('forward') - +held('back');
  input.right = +held('right') - +held('left');
  input.sprint = held('sprint');
  input.crouch = held('crouch');
  input.crouchPressed = queued.has('crouch'); input.jumpPressed = queued.has('jump');
  input.reloadPressed = queued.has('reload');
  input.fire = mouse[0] || fireQ; input.ads = mouse[2];
  input.lean = +held('leanRight') - +held('leanLeft');
}

let hitT = 0, feedT = 0, hurtT = 0, stepDist = 0, attacker = -1;
const feed = (text: string, time = 1) => { feedT = time; $('feed').textContent = text; };
function addKill(by: number, victim: number, head: boolean) {
  const row = document.createElement('div');
  row.textContent = `${world.players[by].name}  ${head ? '⌖' : '▸'}  ${world.players[victim].name}`;
  if (by === 0 || victim === 0) row.className = 'me';
  const list = $('killfeed');
  list.append(row);
  while (list.children.length > 5) list.firstChild!.remove();
  setTimeout(() => row.remove(), 6000);
}
function handleEvent(e: Ev) {
  const me = world.players[0], who = world.players[e.p], mine = e.p === 0;
  if (e.type === 'shot') {
    if (mine) {
      sfx.shot(); view.shot(e.end, e.hit, me.ads);
      if (e.hit === 'body' || e.hit === 'head') {
        hitT = 0.12; $('hitm').style.color = e.hit === 'head' ? '#ffd257' : e.shielded ? '#6fd8ff' : '#fff';
        e.hit === 'head' ? sfx.head(settings.headFx) : sfx.hit(settings.hitFx);
      }
    } else {
      sfx.enemyShot(Math.hypot(who.x - me.x, who.z - me.z));
      view.shot(e.end, e.hit, 0, [who.x - Math.sin(who.yaw) * 0.7, who.y + eyeHeight(who) - 0.3, who.z - Math.cos(who.yaw) * 0.7]);
      if (e.victim === 0) { hurtT = 0.5; attacker = e.p; sfx.hurt(e.shielded); }
    }
    if (e.victim > 0) view.flashActor(e.victim, e.shielded);
  } else if (e.type === 'kill') {
    if (e.victim >= 0) addKill(e.p, e.victim, e.head);
    if (mine) {
      hitT = 0.25; $('hitm').style.color = '#ff4b3e';
      feed((e.head ? 'HEADSHOT' : 'DOWN') + (e.victim >= 0 ? '  ' + world.players[e.victim].name : ''));
    } else if (e.victim === 0) feed(`${who.name} took you down`, 2.4);
  } else if (e.type === 'shieldBreak') { if (mine || e.victim === 0) sfx.shieldBreak(); }
  else if (mine) {
    if (e.type === 'land') { sfx.land(e.speed); view.land(e.speed); }
    else if (e.type === 'spawn') hurtT = 0;
    else if (e.type !== 'win') sfx[e.type]();
  }
}

const graph = $<HTMLCanvasElement>('graph').getContext('2d')!;
const times = new Float32Array(180);
let ti = 0, hudT = 0;
function perf(ms: number) {
  times[ti++ % times.length] = ms;
  if ((hudT += ms) < 250) return;
  hudT = 0;
  const sorted = Array.from(times).filter(t => t > 0).sort((a, b) => a - b);
  const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  const worst = sorted[Math.floor(sorted.length * 0.99)];
  $('fps').textContent = `${Math.round(1000 / avg)} FPS · ${avg.toFixed(1)} ms · worst ${worst.toFixed(1)} ms · ${view.info.render.calls} draws`;
  graph.clearRect(0, 0, 180, 40);
  for (let i = 0; i < 180; i++) {
    const t = times[(ti + i) % 180];
    graph.fillStyle = t > 10.5 ? '#ff5548' : '#5ee08a';
    graph.fillRect(i, 40 - Math.min(40, t * 2), 1, Math.min(40, t * 2));
  }
}

const cross = Array.from($('cross').children) as HTMLElement[];
let last = performance.now(), acc = 0, hudCache = '';
function loop(now: number) {
  requestAnimationFrame(loop);
  const ms = now - last; last = now;
  const dt = Math.min(0.1, Math.max(0, ms / 1000));
  perf(ms);

  // Mouse look is applied every rendered frame, not on the sim tick, for the lowest latency.
  const me = world.players[0];
  const zoomSens = 1 - me.ads * (1 - 0.75 * settings.adsSens);
  const sens = settings.sens * 0.022 * Math.PI / 180 * zoomSens;
  look(me, -dx * sens, -dy * sens);
  frameDX = dx; frameDY = dy; dx = dy = 0;

  if (playing) {
    acc += dt;
    while (acc >= TICK) {
      readInput();
      step(world, [input, ...bots.map(b => updateBot(world, b, TICK))]);
      queued.clear(); fireQ = false;
      for (const e of world.events) handleEvent(e);
      world.events.length = 0;
      if (me.grounded && !me.sliding) {
        stepDist += Math.hypot(me.x - me.px, me.z - me.pz);
        if (stepDist > (me.sprinting ? 2.4 : 2)) { stepDist = 0; sfx.step(); }
      }
      // a finished match starts over once the result has been shown
      if (world.winner >= 0 && world.over <= 0) newGame();
      acc -= TICK;
    }
  }
  const s = world.players[0];
  view.frame(world, playing ? acc / TICK : 1, dt, settings.fov, eyeHeight(s), frameDX, frameDY, input.lean < 0 && !s.sprinting && !s.sliding ? -1 : 1);

  hitT -= dt; feedT -= dt;
  $('hitm').style.opacity = hitT > 0 ? '1' : '0';
  $('feed').style.opacity = String(Math.max(0, Math.min(1, feedT * 3)));
  hurtT -= dt;
  $('hurt').style.opacity = String(s.dead > 0 ? 0.8 : Math.max(0, hurtT));
  if (attacker >= 0) {
    const a = world.players[attacker];
    const bearing = s.yaw - Math.atan2(-(a.x - s.x), -(a.z - s.z));
    $('dir').style.opacity = String(Math.max(0, Math.min(1, hurtT * 3)));
    $('dir').style.transform = `rotate(${bearing}rad)`;
  }
  const speed = Math.hypot(s.vx, s.vz);
  const gap = 5 + (1 - s.ads) * (6 + speed * 1.1 + (s.grounded ? 0 : 10) + s.recoilPitch * 120);
  const show = s.ads < 0.5 && !s.sprinting && s.dead <= 0 ? '1' : '0';
  cross.forEach((c, i) => {
    const horiz = i < 2, dir = i % 2 ? 1 : -1;
    c.style.width = horiz ? '8px' : '2px'; c.style.height = horiz ? '2px' : '8px';
    c.style.left = `${horiz ? dir * gap - 4 : -1}px`; c.style.top = `${horiz ? -1 : dir * gap - 4}px`;
    c.style.opacity = show;
  });
  $<HTMLElement>('sbar').style.width = `${100 * s.shield / VITALS.shield}%`;
  $<HTMLElement>('hbar').style.width = `${100 * s.health / VITALS.health}%`;
  const acc100 = s.shots ? Math.round(100 * s.hits / s.shots) : 0;
  const board = bots.length
    ? `First to ${MATCH.killsToWin}\n` + [...world.players].sort((a, b) => b.kills - a.kills).map(p => `${p.name}  ${p.kills} / ${p.deaths}`).join('\n')
    : `Down: ${s.kills} · Accuracy: ${acc100}%`;
  const banner = world.winner >= 0 ? (world.winner === 0 ? 'YOU WIN' : `${world.players[world.winner].name} WINS`) : s.dead > 0 ? `Respawning in ${Math.ceil(s.dead)}` : '';
  const hud = `${s.ammo}|${s.reloading > 0}|${speed.toFixed(1)}|${board}|${banner}`;
  if (hud !== hudCache) {
    hudCache = hud;
    $('ammo').innerHTML = `${s.reloading > 0 ? '··' : s.ammo}<small>${GUN.name} / ${GUN.mag}</small>`;
    $('score').textContent = board;
    $('banner').textContent = banner;
    $('speed').textContent = `${speed.toFixed(1)} m/s`;
  }
}
requestAnimationFrame(loop);
