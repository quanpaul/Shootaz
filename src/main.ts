import { GUN, TICK } from './config';
import { createState, step, look, eyeHeight, type Input } from './sim';
import { createView } from './view';
import { initAudio, setVolume, sfx } from './audio';

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const canvas = $<HTMLCanvasElement>('game');
const state = createState();
const view = createView(canvas);

const settings: Record<string, number> = { sens: 1.2, adsSens: 0.85, fov: 103, scale: 1, vol: 0.6 };
try { Object.assign(settings, JSON.parse(localStorage.getItem('shootaz') ?? '{}')); } catch { /* storage unavailable */ }
for (const key of Object.keys(settings)) {
  const el = $<HTMLInputElement>(key); if (!el) continue;
  const out = el.nextElementSibling as HTMLElement;
  el.value = String(settings[key]); out.textContent = el.value;
  el.oninput = () => {
    settings[key] = +el.value; out.textContent = el.value;
    if (key === 'scale') view.resize(settings.scale);
    if (key === 'vol') setVolume(settings.vol);
    try { localStorage.setItem('shootaz', JSON.stringify(settings)); } catch { /* ignore */ }
  };
}
view.resize(settings.scale);
addEventListener('resize', () => view.resize(settings.scale));

let playing = false;
const keys = new Set<string>();
const mouse = [false, false, false];
let jumpQ = false, crouchQ = false, reloadQ = false, fireQ = false;
let dx = 0, dy = 0, frameDX = 0, frameDY = 0;

$('play').onclick = async () => {
  initAudio(settings.vol);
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
  if (!playing) return;
  e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'Space') jumpQ = true;
  if (e.code === 'KeyC' || e.code === 'ControlLeft') crouchQ = true;
  if (e.code === 'KeyR') reloadQ = true;
  if (e.code === 'KeyF') {
    // Fullscreen + keyboard lock stops Ctrl+W closing the tab (Chrome/Edge).
    document.documentElement.requestFullscreen?.().then(() => (navigator as any).keyboard?.lock?.()).catch(() => {});
  }
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('beforeunload', e => { if (playing) e.preventDefault(); });

const input: Input = { forward: 0, right: 0, sprint: false, crouch: false, crouchPressed: false, jumpPressed: false, fire: false, ads: false, reloadPressed: false };
function readInput() {
  const k = (c: string) => (keys.has(c) ? 1 : 0);
  input.forward = k('KeyW') - k('KeyS');
  input.right = k('KeyD') - k('KeyA');
  input.sprint = !!(k('ShiftLeft') || k('ShiftRight'));
  input.crouch = !!(k('KeyC') || k('ControlLeft'));
  input.crouchPressed = crouchQ; input.jumpPressed = jumpQ; input.reloadPressed = reloadQ;
  input.fire = mouse[0] || fireQ; input.ads = mouse[2];
}

let hitT = 0, feedT = 0, stepDist = 0;
function handleEvents() {
  for (const e of state.events) {
    switch (e.type) {
      case 'shot':
        sfx.shot(); view.shot(e.end, e.hit, state.ads);
        if (e.hit === 'body' || e.hit === 'head') {
          hitT = 0.12; $('hitm').style.color = e.hit === 'head' ? '#ffd257' : '#fff';
          e.hit === 'head' ? sfx.head() : sfx.hit();
        }
        break;
      case 'kill': sfx.kill(); feedT = 0.8; hitT = 0.25; $('hitm').style.color = '#ff4b3e'; $('feed').textContent = e.head ? 'HEADSHOT' : 'DOWN'; break;
      case 'land': sfx.land(e.speed); view.land(e.speed); break;
      case 'jump': sfx.jump(); break;
      case 'slide': sfx.slide(); break;
      case 'mantle': sfx.mantle(); break;
      case 'reload': sfx.reload(); break;
      case 'dry': sfx.dry(); break;
    }
  }
  state.events.length = 0;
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
  const zoomSens = 1 - state.ads * (1 - 0.75 * settings.adsSens);
  const sens = settings.sens * 0.022 * Math.PI / 180 * zoomSens;
  look(state, -dx * sens, -dy * sens);
  frameDX = dx; frameDY = dy; dx = dy = 0;

  if (playing) {
    acc += dt;
    while (acc >= TICK) {
      readInput(); step(state, input);
      jumpQ = crouchQ = reloadQ = fireQ = false;
      handleEvents();
      if (state.grounded && !state.sliding) {
        stepDist += Math.hypot(state.x - state.px, state.z - state.pz);
        if (stepDist > (state.sprinting ? 2.4 : 2)) { stepDist = 0; sfx.step(); }
      }
      acc -= TICK;
    }
  }
  view.frame(state, playing ? acc / TICK : 1, dt, settings.fov, eyeHeight(state), frameDX, frameDY);

  hitT -= dt; feedT -= dt;
  $('hitm').style.opacity = hitT > 0 ? '1' : '0';
  $('feed').style.opacity = String(Math.max(0, Math.min(1, feedT * 3)));
  const speed = Math.hypot(state.vx, state.vz);
  const gap = 5 + (1 - state.ads) * (6 + speed * 1.1 + (state.grounded ? 0 : 10) + state.recoilPitch * 120);
  const show = state.ads < 0.5 && !state.sprinting ? '1' : '0';
  cross.forEach((c, i) => {
    const horiz = i < 2, dir = i % 2 ? 1 : -1;
    c.style.width = horiz ? '8px' : '2px'; c.style.height = horiz ? '2px' : '8px';
    c.style.left = `${horiz ? dir * gap - 4 : -1}px`; c.style.top = `${horiz ? -1 : dir * gap - 4}px`;
    c.style.opacity = show;
  });
  const acc100 = state.shots ? Math.round(100 * state.hits / state.shots) : 0;
  const hud = `${state.ammo}|${state.reloading > 0}|${state.kills}|${acc100}|${speed.toFixed(1)}`;
  if (hud !== hudCache) {
    hudCache = hud;
    $('ammo').innerHTML = `${state.reloading > 0 ? '··' : state.ammo}<small>${GUN.name} / ${GUN.mag}</small>`;
    $('score').textContent = `Down: ${state.kills} · Accuracy: ${acc100}%`;
    $('speed').textContent = `${speed.toFixed(1)} m/s`;
  }
}
requestAnimationFrame(loop);
(window as any).__game = { state, step, input };
