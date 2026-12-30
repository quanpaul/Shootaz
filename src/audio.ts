// Placeholder sounds, synthesised so there is nothing to download. Swap for samples later.
let ctx: AudioContext | null = null;
let master: GainNode;
let noiseBuf: AudioBuffer;

export function initAudio(volume: number) {
  if (ctx) { ctx.resume(); return; }
  ctx = new AudioContext({ latencyHint: 'interactive' });
  master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export const setVolume = (v: number) => { if (ctx) master.gain.value = v; };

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

export const sfx = {
  shot() { noise(0.55, 0.11, 2600 + Math.random() * 500); noise(0.3, 0.03, 4000, 'highpass'); tone(0.6, 0.09, 170, 50, 'triangle'); },
  enemyShot(dist: number) { const v = Math.min(0.35, 2.2 / (dist + 4)); noise(v, 0.09, 2400 - Math.min(1800, dist * 40)); tone(v * 0.7, 0.08, 150, 55, 'triangle'); },
  hit(style: number) {
    if (style === 1) { noise(0.5, 0.025, 1400, 'bandpass'); tone(0.45, 0.05, 750, 380); }       // thock
    else if (style === 2) { noise(0.4, 0.015, 6000, 'highpass'); tone(0.22, 0.035, 3200, 2900); } // click
    else tone(0.25, 0.04, 1500, 1100, 'square');                                                  // tick
  },
  head(style: number) {
    if (style === 1) { noise(0.7, 0.05, 3500, 'highpass'); tone(0.4, 0.09, 1100, 300, 'square'); tone(0.25, 0.2, 2900, 2700); }  // crack
    else if (style === 2) { tone(0.3, 0.38, 1760, 1750); tone(0.22, 0.3, 2640, 2630); noise(0.3, 0.02, 5000, 'highpass'); }     // bell
    else { tone(0.35, 0.16, 2400, 2000); tone(0.2, 0.05, 1600, 1200, 'square'); }                                                // ding
  },
  shieldBreak() { noise(0.45, 0.22, 4500, 'highpass'); tone(0.3, 0.2, 1300, 300, 'sawtooth'); },
  hurt(shielded: boolean) { if (shielded) tone(0.3, 0.07, 900, 600); else { noise(0.35, 0.08, 500); tone(0.3, 0.09, 130, 70); } },
  recharge() { tone(0.14, 0.6, 300, 900, 'triangle'); },
  denied() { tone(0.15, 0.09, 200, 160, 'square'); },
  kill() { tone(0.3, 0.08, 700, 700, 'triangle'); tone(0.3, 0.14, 1050, 1050, 'triangle', 0.07); },
  reload() { noise(0.25, 0.05, 1800, 'bandpass', 0.15); noise(0.3, 0.06, 1200, 'bandpass', 0.8); noise(0.35, 0.04, 2500, 'bandpass', 1.35); },
  dry() { noise(0.2, 0.03, 3000, 'bandpass'); },
  jump() { noise(0.12, 0.07, 700); },
  land(speed: number) { noise(Math.min(0.5, speed * 0.04), 0.12, 400); },
  step() { noise(0.09, 0.05, 550); },
  slide() { noise(0.22, 0.5, 900, 'bandpass'); },
  mantle() { noise(0.18, 0.15, 600); },
};
