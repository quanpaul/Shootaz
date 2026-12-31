// Draft map layouts, seen from above. x is left/right, z is up/down, in metres.
// Box: [x, z, width, depth, height]. Over 1.7 m blocks sight, 1.2 m is cover, about 1 m can be hopped, wide low ones are platforms.
const T = 0.6, H = 3.5;
const turn4 = list => list.flatMap(([x, z, w, d, h]) => [[x, z, w, d, h], [-z, x, d, w, h], [-x, -z, w, d, h], [z, -x, d, w, h]]);
const turn2 = list => list.flatMap(([x, z, w, d, h]) => [[x, z, w, d, h], [-x, -z, w, d, h]]);
const spawn4 = list => list.flatMap(([x, z]) => [[x, z], [-z, x], [-x, -z], [z, -x]]);
const spawn2 = list => list.flatMap(([x, z]) => [[x, z], [-x, -z]]);
// a straight wall with door gaps [centre, width]
function wall(axis, at, from, to, gaps = []) {
  const out = []; let a = from;
  for (const [c, w] of [...gaps, [to + 1, 2]]) {
    const b = Math.min(to, c - w / 2);
    if (b - a > 0.05) out.push(axis === 'x' ? [(a + b) / 2, at, b - a, T, H] : [at, (a + b) / 2, T, b - a, H]);
    a = c + w / 2;
  }
  return out;
}
// spreads a layout out without making the walls thicker
const spread = (k, m) => ({ ...m, w: Math.round(m.w * k), d: Math.round(m.d * k), spawns: m.spawns.map(([x, z]) => [x * k, z * k]),
  boxes: m.boxes.map(([x, z, w, d, h]) => h === H ? [x * k, z * k, w > 1.2 ? w * k : w, d > 1.2 ? d * k : d, h] : h < 3 && Math.hypot(x, z) < 6 ? [x, z, w, d, h] : [x * k, z * k, w, d, h]) });
const K = { '2A': 1.15, '3B': 1.22 }; // sizes that tested best
export const LAYOUTS = [
  { id: '1A', map: 'Open', name: 'Courtyard', w: 44, d: 44,
    boxes: [[0, 0, 5, 5, 4], ...turn4([[8.5, -8.5, 7, 0.8, H], [12, -5.5, 0.8, 6.8, H], [0, -12.5, 6, 1, H], [17.5, -15.5, 4, 3, H], [18, -1, 2.4, 6, H], [6, -17.5, 1, 5, H], [-6.5, -4.6, 3, 0.8, 1.2], [12.5, -14, 2, 2, 1], [21, 9, 2, 1, H], [13.2, 0.4, 1, 3, H]])],
    spawns: spawn4([[20, -19.5], [12, -19.5]]) },
  { id: '1B', map: 'Open', name: 'Freight', w: 46, d: 40,
    boxes: [[0, 0, 2.6, 9, 2.9], ...turn2([[-7.5, 5.5, 9, 2.6, 2.9], [-7, -3.5, 2.6, 7, 2.9], [-14.5, 0, 2.6, 8, 2.9], [-14, 11, 2.6, 8, 2.9], [-5.5, 13, 8, 2.6, 2.9], [3.5, 9.5, 2.6, 6, 2.9], [-13.5, -8.5, 8, 2.6, 2.9], [-4.5, -12.5, 2.6, 7, 2.9], [-19.5, 5.5, 4, 2.6, 2.9], [-18.5, -14, 2.6, 6, 2.9], [3.5, 17.5, 2.6, 4, 2.9], [-3.6, 0.5, 1.6, 1.6, 1], [-10.5, 9, 2, 2, 1], [-9, -13, 2, 2, 1]])],
    spawns: spawn2([[-21, 18], [-21, -18], [-21, 1], [-1, 18]]) },
  { id: '2A', map: 'Walls', name: 'Blockhouse', w: 39, d: 39,
    boxes: [...turn4([...wall('x', -6.5, -19.5, 19.5, [[-16.5, 3], [3.5, 3], [10, 3]]), [2.6, 0, 0.6, 3.4, H], [-1.5, -13, 5, T, H], [13, -11.5, T, 5, H], [15.6, -14, 4.6, T, H], [4.5, -16.5, 1.6, 1.6, 1]])],
    spawns: spawn4([[17.5, -17.5], [-3, -17.5]]) },
  { id: '2B', map: 'Walls', name: 'Basket Weave', w: 42, d: 42,
    boxes: (() => { const out = []; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const even = (i + j) % 2 === 0; out.push(even ? [i * 8, j * 8, 7.4, 2.4, H] : [i * 8, j * 8, 2.4, 7.4, H]); } return [...out, ...turn4([[20.4, 0, 1.2, 1.2, H], [4, -4, 1.4, 1.4, H], [12, -12, 1.4, 1.4, H], [4, -12, 1.4, 1.4, H]])]; })(),
    spawns: spawn4([[20, -20], [12, -20], [4, -20]]) },
  { id: '3A', map: 'Wild card', name: 'Twin Pits', w: 54, d: 32,
    boxes: [[0, 0, 5, 7, 2], [0, 5, 5, 1.6, 1.3], [0, -5, 5, 1.6, 1.3], ...turn2([
      ...wall('z', -4.5, -16, 16, [[-12, 3.4], [0, 4], [9, 3.4]]), [-0.8, 11.5, 0.6, 4, H], [-15, 0, 4, 4, H], [-15, 8.5, 6, 1, H], [-15, -8.5, 6, 1, H], [-22, 0, 1, 7, H], [-9, 4.8, 1, 5, H], [-9, -6, 1, 5, H], [-21.5, 11.5, 4, 1, H], [-21.5, -11.5, 4, 1, H], [-11.5, 12.5, 1, 4, 1.2], [-18.6, 4, 1.6, 1.6, 1], [-15, 14.8, 1, 2.4, H], [-15, -14.8, 1, 2.4, H]])],
    spawns: spawn2([[-25, 14], [-25, -14], [-7, 14], [-25, 0]]) },
  { id: '3B', map: 'Wild card', name: 'The Crown', w: 42, d: 42,
    boxes: [[0, 0, 7, 7, 2.6], [0, 0, 2.4, 2.4, 4.4], ...turn4([[-1.7, -4.3, 3.4, 1.6, 1.3], [2.6, -4.3, 1.8, 1.6, 0.65],
      ...wall('x', -9, -21, 9, [[-17, 3], [-6, 3.2], [4.5, 3]]), [13.6, -4.5, 0.6, 5, H], [15, -14.5, 5, T, H], [-13, -14, T, 5, H], [-2, -14.8, T, 5.4, H], [6.4, -17.2, 1.8, 1.8, 1], [17.6, -9.8, 1.6, 1.6, 1.2]])],
    spawns: spawn4([[19, -19], [-5, -19], [2, -19]]) },
].map(m => K[m.id] ? spread(K[m.id], m) : m);
/** The layout's boxes plus the outer walls. */
export const withEdge = m => [...m.boxes, [0, -m.d / 2 - 1, m.w + 4, 2, 7], [0, m.d / 2 + 1, m.w + 4, 2, 7], [-m.w / 2 - 1, 0, 2, m.d, 7], [m.w / 2 + 1, 0, 2, m.d, 7]];
