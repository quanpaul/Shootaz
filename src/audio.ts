import type { GunId } from './config';
import type { Boom } from './sim';
import { HITS, HEAD, LEVEL, render } from './hitsounds';

// Placeholder sounds, synthesised so there is nothing to download. Swap for samples later.
let ctx: AudioContext | null = null;
let master: GainNode;
let hits: GainNode; // hit feedback skips the compressor so gunfire never ducks it
let noiseBuf: AudioBuffer;
let hitBufs: AudioBuffer[] = [], headBuf: AudioBuffer;

export function initAudio(volume: number) {
  if (ctx) { ctx.resume(); return; }
  ctx = new AudioContext({ latencyHint: 'interactive' });
  master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
  hits = ctx.createGain();
  hits.gain.value = volume;
  hits.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const bake = (list: typeof HITS, level: number) => list.map(h => {
    const data = render(h, ctx!.sampleRate, level), b = ctx!.createBuffer(1, data.length, ctx!.sampleRate);
    b.copyToChannel(data, 0);
    return b;
  });
  hitBufs = bake(HITS, LEVEL.hit);
  headBuf = bake([HEAD], LEVEL.head)[0];
}
export const setVolume = (v: number) => { if (ctx) master.gain.value = hits.gain.value = v; };

function env(gain: number, dur: number, at: number) {
  const g = ctx!.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  g.connect(master);
  return g;
}
function noise(gain: number, dur: number, freq: number, type: BiquadFilterType = 'lowpass', delay = 0) {
  if (!ctx) return;
  const at = ctx.currentTime + delay;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  src.connect(f).connect(env(gain, dur, at));
  src.start(at, Math.random() * 0.5, dur);
}
function tone(gain: number, dur: number, from: number, to: number, type: OscillatorType = 'sine', delay = 0) {
  if (!ctx) return;
  const at = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + dur);
  o.connect(env(gain, dur, at));
  o.start(at); o.stop(at + dur);
}

function play(b: AudioBuffer | undefined) {
  if (!ctx || !b) return;
  const src = ctx.createBufferSource(); src.buffer = b;
  src.playbackRate.value = 0.98 + Math.random() * 0.04; // tiny variation so full auto doesn't sound like a loop
  src.connect(hits); src.start();
}

// One short recipe per gun: noise body [volume, seconds, brightness], crack volume, thump [volume, from Hz, to Hz, seconds].
type Shot = [number, number, number, number, number, number, number, number];
const SHOTS: Record<GunId, Shot> = {
  vx9: [0.62, 0.13, 2500, 0.32, 0.75, 160, 44, 0.115],
  smg: [0.42, 0.07, 3600, 0.32, 0.4, 220, 80, 0.06],
  pump: [0.95, 0.26, 1500, 0.4, 0.95, 130, 36, 0.2],
  nail: [0.25, 0.04, 5200, 0.2, 0.3, 480, 190, 0.05],
  kickback: [1, 0.32, 1200, 0.45, 1, 120, 30, 0.26],
  marksman: [0.65, 0.16, 2500, 0.45, 0.7, 190, 48, 0.12],
  bolt: [0.95, 0.4, 1900, 0.6, 0.95, 150, 34, 0.24],
  burst: [0.5, 0.08, 3200, 0.35, 0.5, 200, 60, 0.07],
  rail: [0.5, 0.35, 5200, 0.6, 0.8, 1400, 60, 0.3],
  lmg: [0.65, 0.13, 2000, 0.28, 0.8, 140, 42, 0.11],
  sticky: [0.35, 0.1, 900, 0.05, 0.7, 260, 70, 0.14],
  arc: [0.22, 0.09, 6500, 0.3, 0.16, 900, 300, 0.08],
  overheat: [0.45, 0.08, 1700, 0.2, 0.6, 180, 60, 0.07],
  cannon: [0.8, 0.22, 1900, 0.45, 0.95, 160, 38, 0.17],
  ricochet: [0.45, 0.09, 3000, 0.3, 0.45, 320, 110, 0.09],
  echo: [0.45, 0.12, 2300, 0.25, 0.5, 240, 90, 0.13],
  disc: [0.3, 0.16, 2600, 0.1, 0.3, 420, 900, 0.16],
};
function gunshot(id: GunId, v: number, dist: number) {
  const [n, nd, f, crack, t, from, to, td] = SHOTS[id];
  noise(n * v, nd, Math.max(500, (f + Math.random() * 300) * (1 - Math.min(0.7, dist / 60))));
  if (dist < 15) noise(crack * v, 0.03, 4000, 'highpass');
  tone(t * v, td, from, to, 'triangle');
}

export const sfx = {
  shot(id: GunId) { gunshot(id, 1, 0); },
  enemyShot(id: GunId, dist: number) { gunshot(id, Math.min(0.6, 4 / (dist + 5)), dist); },
  hit(style: number) { play(hitBufs[style] ?? hitBufs[0]); },
  head() { play(headBuf); },
  shieldBreak() { noise(0.45, 0.22, 4500, 'highpass'); tone(0.3, 0.2, 1300, 300, 'sawtooth'); },
  hurt(shielded: boolean) { if (shielded) tone(0.3, 0.07, 900, 600); else { noise(0.35, 0.08, 500); tone(0.3, 0.09, 130, 70); } },
  reload(rate = 1) { noise(0.25, 0.05, 1800, 'bandpass', 0.15 / rate); noise(0.3, 0.06, 1200, 'bandpass', 0.8 / rate); noise(0.35, 0.04, 2500, 'bandpass', 1.35 / rate); },
  boom(kind: Boom, dist: number) {
    const v = Math.min(1, 9 / (dist + 6));
    if (kind === 'frag' || kind === 'sticky') { noise(0.9 * v, 0.55, 900 - Math.min(500, dist * 12)); noise(0.5 * v, 0.08, 3000, 'highpass'); tone(0.9 * v, 0.4, 110, 32, 'triangle'); }
    else if (kind === 'flash') { noise(0.8 * v, 0.1, 5000, 'highpass'); tone(0.12 * v, 1.2, 3900, 3800); }
    else if (kind === 'smoke') noise(0.35 * v, 0.9, 1800, 'bandpass');
    else if (kind === 'molotov') { noise(0.6 * v, 0.12, 5200, 'highpass'); noise(0.5 * v, 0.9, 600); }
    else if (kind === 'hole') { tone(0.6 * v, 1.3, 60, 210, 'sawtooth'); noise(0.3 * v, 1.2, 300); }
    else if (kind === 'impulse') { tone(0.8 * v, 0.3, 420, 60); noise(0.4 * v, 0.2, 1200); }
    else { tone(0.4 * v, 0.12, 500, 1500); tone(0.4 * v, 0.14, 1500, 500, 'sine', 0.1); }
  },
  dash() { noise(0.4, 0.2, 1500, 'bandpass'); tone(0.22, 0.16, 520, 140, 'triangle'); },
  dart() { noise(0.35, 0.7, 900, 'bandpass'); tone(0.24, 0.5, 160, 780, 'sawtooth'); tone(0.12, 0.35, 320, 1500, 'triangle', 0.05); },
  double() { noise(0.34, 0.16, 1100, 'bandpass'); tone(0.24, 0.17, 260, 620, 'triangle'); },
  walljump() { noise(0.5, 0.06, 500); tone(0.4, 0.1, 190, 80, 'triangle'); noise(0.25, 0.18, 1600, 'bandpass', 0.03); },
  overdrive() { tone(0.22, 0.3, 220, 880, 'square'); tone(0.16, 0.35, 440, 1760, 'triangle', 0.06); noise(0.25, 0.08, 3200, 'bandpass'); },
  pulse() { tone(0.4, 0.5, 980, 240, 'sine'); tone(0.22, 0.6, 490, 120, 'triangle', 0.05); },
  dashReady() { tone(0.16, 0.07, 880, 1320, 'triangle', 0.09); },
  siphon() { tone(0.32, 0.45, 180, 560, 'sawtooth'); tone(0.2, 0.5, 360, 1120, 'sine', 0.04); noise(0.12, 0.4, 2400, 'bandpass'); },
  drain() { tone(0.1, 0.09, 700, 1150, 'sine'); },
  charge() { tone(0.22, 0.7, 140, 900, 'sawtooth'); },
  overheat() { noise(0.4, 1.1, 5200, 'highpass'); tone(0.25, 0.3, 700, 160, 'square'); },
  swap() { noise(0.16, 0.04, 2200, 'bandpass'); noise(0.14, 0.03, 3100, 'bandpass', 0.07); },
  pin() { noise(0.2, 0.03, 4200, 'bandpass'); tone(0.08, 0.05, 2600, 2400); },
  throw() { noise(0.2, 0.14, 1100, 'bandpass'); },
  grapple() { noise(0.35, 0.06, 2600, 'bandpass'); tone(0.12, 0.35, 300, 900, 'sawtooth'); },
  place() { noise(0.35, 0.07, 700); tone(0.25, 0.09, 240, 120, 'triangle'); },
  bouncepad() { tone(0.45, 0.28, 170, 720); },
  plate() { noise(0.3, 0.06, 1500, 'bandpass'); tone(0.2, 0.2, 420, 840, 'triangle'); },
  pickup() { tone(0.2, 0.08, 700, 1100, 'triangle'); },
  catch() { noise(0.3, 0.05, 2400, 'bandpass'); tone(0.2, 0.06, 900, 600, 'triangle'); },
  buy() { tone(0.2, 0.09, 660, 660, 'triangle'); tone(0.22, 0.14, 990, 990, 'triangle', 0.07); },
  reveal() { [523, 659, 784, 1047].forEach((f, i) => tone(0.2, 0.3, f, f, 'triangle', 0.08 + i * 0.075)); noise(0.12, 0.5, 6000, 'highpass', 0.1); },
  deny() { tone(0.2, 0.12, 180, 140, 'square'); },
  tick() { noise(0.08, 0.02, 3000, 'bandpass'); },
  dry() { noise(0.2, 0.03, 3000, 'bandpass'); },
  jump() { noise(0.12, 0.07, 700); },
  land(speed: number) { noise(Math.min(0.5, speed * 0.04), 0.12, 400); },
  step() { noise(0.09, 0.05, 550); },
  slide() { noise(0.22, 0.5, 900, 'bandpass'); },
  mantle() { noise(0.18, 0.15, 600); },
};
