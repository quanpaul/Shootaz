// Hit feedback, drawn once into sample arrays and then just played back.
// No browser code here, so the same sounds can be rendered or measured anywhere.
type Layer = (out: Float32Array, sr: number, rnd: () => number) => void;
export type HitSound = { name: string; note: string; dur: number; drive: number; level?: number; layers: Layer[] };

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
// Scoops a band out of everything layered before it.
const scoop = (freq: number, db: number, q = 0.8): Layer => (out, sr) => {
  const w = 2 * Math.PI * freq / sr, cos = Math.cos(w), al = Math.sin(w) / (2 * q), g = 10 ** (-db / 40);
  const n = 1 + al / g, b0 = (1 + al * g) / n, b1 = -2 * cos / n, b2 = (1 - al * g) / n, a2 = (1 - al / g) / n;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < out.length; i++) {
    const x = out[i], y = b0 * x + b1 * x1 + b2 * x2 - b1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    out[i] = y;
  }
};
const grit = (start: number, gain: number, times: number[]): Layer[] => times.map((t, i) => burst(start + t, gain * (1 - i * 0.11), 0.0045, 3300 - i * 320, 1.6));

export const HITS: HitSound[] = [
  { name: 'Thwack X', note: 'Thwack with the middle removed, split into two light strokes', dur: 0.06, drive: 1.2, level: 0.68, layers: [burst(0, 1.7, 0.0045, 3900, 0.9), tone(0, 0.5, 0.010, 420, 190), burst(0.015, 1.3, 0.005, 3200, 0.9), scoop(1500, 16)] },
  { name: 'Cross', note: 'One stroke falls while one rises, hollow where they meet', dur: 0.055, drive: 1.1, level: 0.68, layers: [burst(0, 1, 0.003, 4400, 0.9), tone(0, 0.5, 0.010, 4300, 700), tone(0, 0.4, 0.010, 600, 3900), scoop(1700, 18)] },
  { name: 'Faint X', note: 'Just the edges, the quietest of the three', dur: 0.05, drive: 1, level: 0.48, layers: [burst(0, 1.6, 0.0035, 4300, 1), burst(0.013, 1.1, 0.004, 3500, 1), tone(0, 0.25, 0.007, 380, 200), scoop(1500, 18)] },
  { name: 'Thwack', note: 'Meaty slap with some weight under it', dur: 0.075, drive: 2.2, layers: [burst(0, 0.7, 0.002, 4500, 0.8, 'high'), burst(0, 2.2, 0.011, 1700, 0.9), tone(0, 0.7, 0.015, 560, 210)] },
];

export const HEADS: HitSound[] = [
  { name: 'Crack Crunch', note: 'Even blend: the crack up front, grit falling away behind it', dur: 0.14, drive: 2.3, layers: [burst(0, 1.1, 0.006, 3600, 0.8, 'high'), burst(0.008, 1.8, 0.005, 3000, 1.2), ...grit(0.018, 1.6, [0, 0.008, 0.018, 0.031]), tone(0, 0.9, 0.027, 300, 82)] },
  { name: 'Skull', note: 'Tighter and punchier, aimed at that classic military shooter feel', dur: 0.115, drive: 2.8, layers: [burst(0, 1.3, 0.004, 4000, 0.8, 'high'), burst(0, 1.8, 0.008, 2100, 0.9), ...grit(0.010, 1.7, [0, 0.007, 0.016, 0.026]), tone(0, 1.2, 0.020, 360, 95)] },
  { name: 'Splinter', note: 'Mostly Crack, with a little grit and a brighter snap', dur: 0.125, drive: 2.2, layers: [burst(0, 1.4, 0.006, 3900, 0.8, 'high'), burst(0.009, 1.9, 0.005, 3100, 1.2), burst(0.021, 1.5, 0.006, 2300, 1.2), ...grit(0.032, 0.9, [0, 0.009, 0.020]), tone(0, 0.8, 0.024, 330, 90)] },
  { name: 'Crack', note: 'Sharp split with a hard thump, no ring', dur: 0.13, drive: 2.4, layers: [burst(0, 1.1, 0.006, 3600, 0.8, 'high'), burst(0.009, 1.9, 0.005, 3000, 1.2), burst(0.021, 1.6, 0.006, 2300, 1.2), burst(0.036, 1.1, 0.008, 1700, 1.2), tone(0, 0.9, 0.026, 330, 90)] },
  { name: 'Crunch', note: 'Gritty and heavy, a cluster of small breaks', dur: 0.15, drive: 2.4, layers: [...[0, 0.007, 0.013, 0.022, 0.030, 0.041, 0.055].map((at, i) => burst(at, 2 - i * 0.2, 0.005, 3400 - i * 310, 1.6)), tone(0, 0.8, 0.030, 260, 75)] },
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
  const g = Math.min(level * (s.level ?? 1) / rms, 0.95 / peak);
  const fade = Math.min(out.length, Math.round(0.008 * sr));
  for (let i = 0; i < out.length; i++) out[i] *= g * Math.min(1, (out.length - i) / fade);
  return out;
}
export const LEVEL = { hit: 0.13, head: 0.18 };
