// Placeholder sounds, synthesised so there is nothing to download. Swap for samples later.
let ctx: AudioContext | null = null;
let master: GainNode;
let hits: GainNode; // hit feedback skips the compressor so gunfire never ducks it
let noiseBuf: AudioBuffer;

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
}
export const setVolume = (v: number) => { if (ctx) master.gain.value = hits.gain.value = v; };

function env(gain: number, dur: number, at: number, out: AudioNode = master) {
  const g = ctx!.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  g.connect(out);
  return g;
}
function noise(gain: number, dur: number, freq: number, type: BiquadFilterType = 'lowpass', delay = 0, out?: AudioNode) {
  if (!ctx) return;
  const at = ctx.currentTime + delay;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  src.connect(f).connect(env(gain, dur, at, out));
  src.start(at, Math.random() * 0.5, dur);
}
function tone(gain: number, dur: number, from: number, to: number, type: OscillatorType = 'sine', delay = 0, out?: AudioNode) {
  if (!ctx) return;
  const at = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + dur);
  o.connect(env(gain, dur, at, out));
  o.start(at); o.stop(at + dur);
}

// short, dry transients for hit feedback
const click = (gain: number, dur: number, freq: number, delay = 0) => noise(gain, dur, freq, 'bandpass', delay, hits);
const ping = (gain: number, dur: number, from: number, to: number, delay = 0, type: OscillatorType = 'sine') => tone(gain, dur, from, to, type, delay, hits);

export const sfx = {
  shot() { noise(0.55, 0.11, 2600 + Math.random() * 500); noise(0.3, 0.03, 4000, 'highpass'); tone(0.6, 0.09, 170, 50, 'triangle'); },
  enemyShot(dist: number) { const v = Math.min(0.35, 2.2 / (dist + 4)); noise(v, 0.09, 2400 - Math.min(1800, dist * 40)); tone(v * 0.7, 0.08, 150, 55, 'triangle'); },
  hit(style: number) {
    if (style === 1) { click(1.3, 0.016, 4200); ping(0.25, 0.018, 2600, 1700, 0, 'square'); }                          // sharp
    else if (style === 2) { click(1.4, 0.03, 1900); ping(0.45, 0.035, 900, 320, 0, 'triangle'); }                     // heavy
    else { click(1.4, 0.018, 2800); click(0.9, 0.022, 2100, 0.014); ping(0.22, 0.022, 1750, 1100, 0, 'square'); }     // classic
  },
  head(style: number) {
    sfx.hit(0);
    if (style === 1) { for (const d of [0.012, 0.026, 0.043]) click(1.2, 0.018, 1300 + d * 40000, d); ping(0.4, 0.07, 420, 140, 0, 'triangle'); } // crunch
    else if (style === 2) { noise(0.8, 0.045, 3800, 'highpass', 0, hits); ping(0.3, 0.06, 3400, 900, 0.01, 'sawtooth'); }  // snap
    else { click(1.1, 0.03, 3500, 0.015); ping(0.2, 0.16, 2150, 2120); ping(0.14, 0.11, 3420, 3390); ping(0.09, 0.08, 4730, 4700); } // helmet
  },
  shieldBreak() { noise(0.45, 0.22, 4500, 'highpass'); tone(0.3, 0.2, 1300, 300, 'sawtooth'); },
  hurt(shielded: boolean) { if (shielded) tone(0.3, 0.07, 900, 600); else { noise(0.35, 0.08, 500); tone(0.3, 0.09, 130, 70); } },
  reload() { noise(0.25, 0.05, 1800, 'bandpass', 0.15); noise(0.3, 0.06, 1200, 'bandpass', 0.8); noise(0.35, 0.04, 2500, 'bandpass', 1.35); },
  dry() { noise(0.2, 0.03, 3000, 'bandpass'); },
  jump() { noise(0.12, 0.07, 700); },
  land(speed: number) { noise(Math.min(0.5, speed * 0.04), 0.12, 400); },
  step() { noise(0.09, 0.05, 550); },
  slide() { noise(0.22, 0.5, 900, 'bandpass'); },
  mantle() { noise(0.18, 0.15, 600); },
};
