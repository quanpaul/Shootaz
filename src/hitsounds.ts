// Hit feedback, drawn once into sample arrays and then just played back.
// No browser code here, so the same sounds can be rendered or measured anywhere.
type Layer = (out: Float32Array, sr: number, rnd: () => number) => void;
export type HitSound = { name: string; note: string; dur: number; drive: number; layers: Layer[] };

const ATTACK = 0.0003;
const env = (t: number, tau: number) => Math.min(1, t / ATTACK) * Math.exp(-t / tau);

// Filtered noise: the click, crack or crunch part of a sound. tau is the decay time in seconds.
const burst = (at: number, gain: number, tau: number, freq: number, q = 1, type: 'band' | 'high' = 'band'): Layer => (out, sr, rnd) => {
  const w = 2 * Math.PI * freq / sr, cos = Math.cos(w), a = Math.sin(w) / (2 * q), n = 1 + a;
  const b0 = (type === 'band' ? a : (1 + cos) / 2) / n;
  const b1 = (type === 'band' ? 0 : -(1 + cos)) / n;
  const b2 = (type === 'band' ? -a : (1 + cos) / 2) / n;
  const a1 = -2 * cos / n, a2 = (1 - a) / n;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = Math.round(at * sr), t = 0; i < out.length; i++, t += 1 / sr) {
    const x = (rnd() * 2 - 1) * env(t, tau);
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    out[i] += y * gain;
  }
};
// Decaying pitch that can slide from one frequency to another: the thump, knock or ring part.
const tone = (at: number, gain: number, tau: number, from: number, to = from): Layer => (out, sr) => {
  let phase = 0;
  for (let i = Math.round(at * sr), t = 0; i < out.length; i++, t += 1 / sr) {
    phase += 2 * Math.PI * (to + (from - to) * Math.exp(-t / (tau * 0.6))) / sr;
    out[i] += Math.sin(phase) * env(t, tau) * gain;
  }
};

export const HITS: HitSound[] = [
  { name: 'Tack', note: 'Dry double tick, tight and papery', dur: 0.06, drive: 1.6, layers: [burst(0, 2.2, 0.005, 3300, 1.2), burst(0.012, 1.8, 0.007, 2400, 1.2), tone(0, 0.35, 0.007, 1500, 900)] },
  { name: 'Snap', note: 'Thin, bright and very quick', dur: 0.045, drive: 1.4, layers: [burst(0, 0.9, 0.003, 5000, 0.8, 'high'), burst(0.001, 2.4, 0.008, 3900, 3), tone(0, 0.3, 0.006, 2700, 1500)] },
  { name: 'Thwack', note: 'Meaty slap with some weight under it', dur: 0.075, drive: 2.2, layers: [burst(0, 0.7, 0.002, 4500, 0.8, 'high'), burst(0, 2.2, 0.011, 1700, 0.9), tone(0, 0.7, 0.015, 560, 210)] },
  { name: 'Flint', note: 'Small stone chip, slightly glassy', dur: 0.06, drive: 1.3, layers: [burst(0, 1.2, 0.003, 4200, 1), tone(0, 0.5, 0.009, 3100), tone(0, 0.35, 0.007, 4470), tone(0, 0.2, 0.005, 6230)] },
  { name: 'Knock', note: 'Hollow and woody, easy to pick out', dur: 0.065, drive: 1.6, layers: [burst(0, 1.6, 0.004, 2700, 1), tone(0, 0.6, 0.010, 1010, 940), tone(0, 0.45, 0.008, 1730), tone(0, 0.3, 0.006, 2650)] },
  { name: 'Zip', note: 'Fast falling chirp, the most arcade-like', dur: 0.055, drive: 1.5, layers: [burst(0, 1.2, 0.004, 4600, 1), tone(0, 0.8, 0.010, 5200, 1100)] },
];

export const HEADS: HitSound[] = [
  { name: 'Dome', note: 'Round to a helmet: crack, then a short metal ring', dur: 0.2, drive: 1.6, layers: [burst(0, 2.2, 0.006, 3300, 1), burst(0.012, 1.4, 0.008, 2300, 1), tone(0, 0.5, 0.018, 380, 140), tone(0.002, 0.42, 0.042, 1850), tone(0.002, 0.3, 0.034, 2790), tone(0.002, 0.2, 0.024, 4210), tone(0.002, 0.12, 0.016, 5630)] },
  { name: 'Crack', note: 'Sharp split with a hard thump, no ring', dur: 0.13, drive: 2.4, layers: [burst(0, 1.1, 0.006, 3600, 0.8, 'high'), burst(0.009, 1.9, 0.005, 3000, 1.2), burst(0.021, 1.6, 0.006, 2300, 1.2), burst(0.036, 1.1, 0.008, 1700, 1.2), tone(0, 0.9, 0.026, 330, 90)] },
  { name: 'Dink', note: 'Clean and bright, the most rewarding ping', dur: 0.24, drive: 1.2, layers: [burst(0, 1.8, 0.004, 4000, 1), tone(0.001, 0.55, 0.050, 2640), tone(0.001, 0.3, 0.036, 3960), tone(0.001, 0.12, 0.020, 6680), tone(0, 0.35, 0.012, 420, 180)] },
  { name: 'Crunch', note: 'Gritty and heavy, a cluster of small breaks', dur: 0.15, drive: 2.4, layers: [...[0, 0.007, 0.013, 0.022, 0.030, 0.041, 0.055].map((at, i) => burst(at, 2 - i * 0.2, 0.005, 3400 - i * 310, 1.6)), tone(0, 0.8, 0.030, 260, 75)] },
  { name: 'Double', note: 'Hit tick, then a higher tick that answers it', dur: 0.15, drive: 1.5, layers: [burst(0, 2.2, 0.006, 2600, 1.1), tone(0, 0.5, 0.012, 700, 300), burst(0.045, 1.5, 0.004, 4600, 1.4), tone(0.045, 0.6, 0.020, 3300)] },
  { name: 'Anvil', note: 'Deep metal clank with the most weight', dur: 0.24, drive: 2, layers: [burst(0, 2, 0.006, 2800, 0.9), tone(0, 0.8, 0.024, 300, 95), tone(0.001, 0.45, 0.050, 930), tone(0.001, 0.38, 0.042, 1487), tone(0.001, 0.28, 0.032, 2330), tone(0.001, 0.15, 0.020, 3710)] },
];

export function render(s: HitSound, sr: number, level: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.ceil(s.dur * sr));
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (const l of s.layers) l(out, sr, rnd);
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * s.drive);
  // Match loudness, not peaks. The difference filter favours the upper mids, where the ear is keenest.
  let e = 0;
  const n = Math.min(out.length, Math.round(0.05 * sr)), k = Math.exp(-2 * Math.PI * 1200 / sr);
  for (let i = 1, y = 0; i < n; i++) { y = k * (y + out[i] - out[i - 1]); e += y * y; }
  const rms = Math.sqrt(e / (0.05 * sr));
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const g = Math.min(level / rms, 0.95 / peak);
  const fade = Math.min(out.length, Math.round(0.008 * sr));
  for (let i = 0; i < out.length; i++) out[i] *= g * Math.min(1, (out.length - i) / fade);
  return out;
}
export const LEVEL = { hit: 0.13, head: 0.18 };
