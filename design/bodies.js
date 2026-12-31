// Character bodies for the game, in three kinds (human, robot, alien) and three levels of detail (low, medium, high).
// Humans and aliens are sculpted as a distance field (soft blends of simple volumes) and turned into one mesh; the level sets
// how fine that mesh is. Robots are built from hard machined parts, merged into one mesh. Every body is a single skinned mesh,
// so it is one draw call, and all of them share one skeleton and one set of moves. Front is -z, 1.8 m tall.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const F = V(0, 0, -1);

// ------------------------------------------------------------------ skeleton
const R = { // rest pose, right side (+x); arms hang out at an angle so they can be sculpted apart from the body
  hip: V(0.095, 0.95, 0), knee: V(0.108, 0.51, -0.012), ankle: V(0.112, 0.09, 0.022), toe: V(0.12, 0.03, -0.15),
  shoulder: V(0.188, 1.45, 0.005), elbow: V(0.33, 1.21, 0.012), wrist: V(0.455, 0.985, -0.012), finger: V(0.505, 0.89, -0.02),
};
const side = (v, s) => V(v.x * s, v.y, v.z);
const BONES = ['hips', 'chest', 'head', ...['L', 'R'].flatMap(s => ['thigh', 'shin', 'foot', 'arm', 'fore', 'hand'].map(b => b + s))];
const id = b => BONES.indexOf(b);
const TH = R.hip.distanceTo(R.knee), SH = R.knee.distanceTo(R.ankle), UA = R.shoulder.distanceTo(R.elbow), FA = R.elbow.distanceTo(R.wrist);
// frame of a limb: origin at its upper joint, y pointing back up the limb, -z towards "front"
function frame(top, bottom, front, out = new THREE.Matrix4()) {
  const y = V(0, 0, 0).subVectors(top, bottom).normalize(), z = front.clone().addScaledVector(y, -front.dot(y)).normalize().negate();
  return out.makeBasis(V(0, 0, 0).crossVectors(y, z), y, z).setPosition(top);
}
const REST = {};
REST.hips = new THREE.Matrix4().makeTranslation(0, 0.97, 0); REST.chest = new THREE.Matrix4().makeTranslation(0, 1.28, 0); REST.head = new THREE.Matrix4().makeTranslation(0, 1.52, 0);
for (const [s, k] of [['L', -1], ['R', 1]]) {
  const p = n => side(R[n], k);
  REST['thigh' + s] = frame(p('hip'), p('knee'), F); REST['shin' + s] = frame(p('knee'), p('ankle'), F); REST['foot' + s] = new THREE.Matrix4().makeTranslation(...p('ankle').toArray());
  REST['arm' + s] = frame(p('shoulder'), p('elbow'), F); REST['fore' + s] = frame(p('elbow'), p('wrist'), F); REST['hand' + s] = frame(p('wrist'), p('finger'), F);
}

// ------------------------------------------------------------------ sculpting with distance fields
const cap = (a, b, ra, rb = ra) => { const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, l = bx * bx + by * by + bz * bz; return (x, y, z) => { const px = x - a.x, py = y - a.y, pz = z - a.z, t = clamp((px * bx + py * by + pz * bz) / l); return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - ra - (rb - ra) * t; }; };
const ell = (cx, cy, cz, rx, ry, rz, tilt = 0, roll = 0) => { const c = Math.cos(tilt), s = Math.sin(tilt), c2 = Math.cos(roll), s2 = Math.sin(roll), m = Math.min(rx, ry, rz); return (x, y, z) => { let px = x - cx, py = y - cy, pz = z - cz; [py, pz] = [py * c + pz * s, pz * c - py * s]; [px, py] = [px * c2 + py * s2, py * c2 - px * s2]; const k0 = Math.hypot(px / rx, py / ry, pz / rz), k1 = Math.hypot(px / rx / rx, py / ry / ry, pz / rz / rz); return k1 < 1e-6 ? -m : k0 * (k0 - 1) / k1; }; };
const box = (cx, cy, cz, hx, hy, hz, r = 0.01, tilt = 0) => { const c = Math.cos(tilt), s = Math.sin(tilt); return (x, y, z) => { const px = x - cx; let py = y - cy, pz = z - cz; [py, pz] = [py * c + pz * s, pz * c - py * s]; const qx = Math.abs(px) - hx + r, qy = Math.abs(py) - hy + r, qz = Math.abs(pz) - hz + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r; }; };
const both = f => (x, y, z) => f(Math.abs(x), y, z); // the same thing on both sides
const mirror = v => v;
/** Clothing or armour that follows a body part: its surface pushed out by t, kept only inside a region. */
const shell = (f, t, region) => (x, y, z) => Math.max(f(x, y, z) - t, region(x, y, z));

// a sculpt is a list of parts: {f, k: how softly it blends, col, rough, metal, glow, cut, bone}
function evaluate(parts, x, y, z) {
  let d = 1e3;
  for (const p of parts) {
    const e = p.f(x, y, z), k = p.k ?? 0.02;
    if (p.cut) { const h = clamp(0.5 - 0.5 * (d + e) / k); d = d + (-e - d) * h + k * h * (1 - h); }
    else if (e - d < k * 1.5) { const h = clamp(0.5 + 0.5 * (d - e) / k); d = d + (e - d) * h - k * h * (1 - h); }
  }
  return d;
}
// Surface nets: walks a grid and drops one vertex in every cell the surface passes through.
function mesh(field, min, max, size) {
  const n = [0, 1, 2].map(i => Math.ceil((max[i] - min[i]) / size) + 1), [nx, ny, nz] = n, at = (i, j, k) => i + nx * (j + ny * k);
  const val = new Float32Array(nx * ny * nz), index = new Int32Array(nx * ny * nz).fill(-1), pos = [], tri = [];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx;) {
    const d = val[at(i, j, k)] = field(min[0] + i * size, min[1] + j * size, min[2] + k * size);
    // far from the surface, skip ahead: nothing can be there
    let skip = Math.max(1, Math.floor(Math.abs(d) * 0.55 / size)); i++;
    while (--skip > 0 && i < nx) val[at(i++, j, k)] = d;
  }
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0; for (let c = 0; c < 8; c++) { v[c] = val[at(i + C[c][0], j + C[c][1], k + C[c][2])]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, m = 0;
    for (const [a, b] of E) if ((v[a] < 0) !== (v[b] < 0)) { const t = v[a] / (v[a] - v[b]); x += C[a][0] + (C[b][0] - C[a][0]) * t; y += C[a][1] + (C[b][1] - C[a][1]) * t; z += C[a][2] + (C[b][2] - C[a][2]) * t; m++; }
    index[at(i, j, k)] = pos.length / 3; pos.push(min[0] + (i + x / m) * size, min[1] + (j + y / m) * size, min[2] + (k + z / m) * size);
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? tri.push(a, c, b, a, d, c) : tri.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = val[at(i, j, k)] < 0;
    if (s !== val[at(i + 1, j, k)] < 0) quad(index[at(i, j - 1, k - 1)], index[at(i, j, k - 1)], index[at(i, j, k)], index[at(i, j - 1, k)], !s);
    if (s !== val[at(i, j + 1, k)] < 0) quad(index[at(i - 1, j, k - 1)], index[at(i - 1, j, k)], index[at(i, j, k)], index[at(i, j, k - 1)], !s);
    if (s !== val[at(i, j, k + 1)] < 0) quad(index[at(i - 1, j - 1, k)], index[at(i, j - 1, k)], index[at(i, j, k)], index[at(i - 1, j, k)], !s);
  }
  return { pos, tri };
}

const LIMBS = ['L', 'R'].flatMap((s, i) => { const k = i ? 1 : -1, p = n => side(R[n], k); return [['thigh', 'hip', 'knee', 0.075], ['shin', 'knee', 'ankle', 0.05], ['foot', 'ankle', 'toe', 0.045], ['arm', 'shoulder', 'elbow', 0.05], ['fore', 'elbow', 'wrist', 0.038], ['hand', 'wrist', 'finger', 0.03]].map(([b, a, c, r]) => ({ i: id(b + s), f: cap(p(a), p(c), r) })); });
const spine = cap(V(0, 1.0, 0), V(0, 1.4, 0), 0.135);
function weights(x, y, z, fixed) {
  if (fixed) return [[fixed(x), 1]];
  const up = smooth(1.0, 1.24, y), top = smooth(1.49, 1.55, y) * (Math.abs(x) < 0.13 ? 1 : 0), list = LIMBS.map(l => [l.i, l.f(x, y, z)]), t = Math.min(spine(x, y, z), Math.abs(x) < 0.14 && y > 1.4 ? -0.05 : 9);
  const low = Math.min(t, ...list.map(l => l[1])), w = l => Math.exp(-(l - low) / 0.016), out = list.map(([i, d]) => [i, w(d)]), b = w(t);
  out.push([id('hips'), b * (1 - up) * (1 - top)], [id('chest'), b * up * (1 - top)], [id('head'), b * top]);
  out.sort((p, q) => q[1] - p[1]); out.length = 4;
  const sum = out.reduce((s, o) => s + o[1], 0); return out.map(([i, v]) => [i, v / sum]);
}

/** Turns a sculpt into geometry with baked colour, soft shading in the creases, and bone weights. */
function sculpt(parts, paint, regions) {
  const all = { position: [], normal: [], color: [], surf: [], glow: [], uv: [], skinIndex: [], skinWeight: [] }, idx = [], c = new THREE.Color();
  const key = p => p.layer ?? (p.team ? 'team' : p.eye ? 'eye' : 'c' + p.col), solid = parts.filter(p => !p.cut), names = [...new Set(solid.map(key))], soft = new Set(['skin', 'cloth']);
  const layers = Object.fromEntries(names.map(n => [n, parts.filter(p => key(p) === n)])), whole = (x, y, z) => { let d = 1e3; for (const n of names) d = Math.min(d, evaluate(layers[n], x, y, z)); return d; };
  for (const { min, max, size: base0, parts: only } of regions) for (const n of names) {
    const list = only ? layers[n].filter(only) : layers[n], own = list.filter(p => !p.cut); if (!own.length) continue;
    // hidden faces are thrown away: anything well inside another layer can never be seen
    const size = base0 * (n === 'eye' || n === 'collar' ? 0.62 : soft.has(n) ? 1 : 0.8), rest = names.filter(o => o !== n).map(o => layers[o].filter(p => p.cut || !p.bone?.includes('*'))).filter(l => l.some(p => !p.cut)), field = (x, y, z) => evaluate(list, x, y, z), g = mesh(field, min, max, size), base = all.position.length / 3, e = Math.max(0.0018, size * 0.4), deep = [];
    for (let i = 0; i < g.pos.length; i += 3) {
      const [x, y, z] = [g.pos[i], g.pos[i + 1], g.pos[i + 2]];
      let cover = 1; for (const o of rest) cover = Math.min(cover, evaluate(o, x, y, z)); deep.push(cover < -Math.max(0.007, size * 0.5));
      let nx = field(x + e, y, z) - field(x - e, y, z), ny = field(x, y + e, z) - field(x, y - e, z), nz = field(x, y, z + e) - field(x, y, z - e); const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      let best = own[0], bd = 1e3; for (const p of own) { const d = p.f(x, y, z); if (d < bd) { bd = d; best = p; } }
      let ao = 0; for (const h of [0.012, 0.03, 0.06, 0.1]) ao += Math.max(0, h - whole(x + nx * h, y + ny * h, z + nz * h)) * (0.034 / h + 0.4); ao = clamp(1 - ao * 5.2, 0.32, 1);
      const m = { col: best.col, rough: best.rough ?? 0.8, metal: best.metal ?? 0, glow: best.glow ?? 0, tint: 1 }; paint?.(m, best, x, y, z, nx, ny, nz);
      c.set(m.col); const k = ao * m.tint;
      all.position.push(x, y, z); all.normal.push(nx, ny, nz); all.color.push(c.r * k, c.g * k, c.b * k); all.surf.push(m.rough, m.metal, m.team ?? best.team ?? 0);
      c.set(m.glowCol ?? m.col); all.glow.push(c.r * m.glow, c.g * m.glow, c.b * m.glow);
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz); all.uv.push(...(ax > az && ax > ay ? [z, y] : ay > az ? [x, z] : [x, y]).map(q => q * 7));
      const ws = weights(x, y, z, best.bone && (q => id(best.bone.replace('*', q < 0 ? 'L' : 'R')))); for (let j = 0; j < 4; j++) { all.skinIndex.push(ws[j]?.[0] ?? 0); all.skinWeight.push(ws[j]?.[1] ?? 0); }
    }
    for (let i = 0; i < g.tri.length; i += 3) { const [a, b, c] = [g.tri[i], g.tri[i + 1], g.tri[i + 2]]; if (!(deep[a] && deep[b] && deep[c])) idx.push(a + base, b + base, c + base); }
  }
  return finish(all, idx);
}
function finish(all, idx) {
  const map = new Map(), used = []; idx = idx.map(i => { let j = map.get(i); if (j === undefined) { map.set(i, j = used.length); used.push(i); } return j; });
  for (const [k, n] of Object.entries({ position: 3, normal: 3, color: 3, surf: 3, glow: 3, uv: 2, skinWeight: 4, skinIndex: 4 })) { const from = all[k], to = []; for (const i of used) for (let q = 0; q < n; q++) to.push(from[i * n + q]); all[k] = to; }
  const g = new THREE.BufferGeometry(), n = { position: 3, normal: 3, color: 3, surf: 3, glow: 3, uv: 2, skinWeight: 4 };
  for (const k in n) g.setAttribute(k, new THREE.Float32BufferAttribute(all[k], n[k]));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(all.skinIndex, 4)); g.setIndex(idx); return g;
}
const noise = (x, y, z) => Math.sin(x * 1.7 + Math.sin(y * 2.3 + z)) * Math.sin(y * 1.9 + Math.sin(z * 2.1 + x * 1.3)) * Math.sin(z * 1.5 + Math.sin(x * 2.7 + y));

const TEAM = 0xffffff; // painted white and tinted by the team colour in the shader
// ------------------------------------------------------------------ human
function human(level) {
  const hi = level === 'high', lo = level === 'low', CLOTH = 0x4a4d3c, GEAR = 0x25282c, SKIN = 0xb87a58, BOOT = 0x2b231d, HAIR = 0x2a1c14, GLOVE = 0x33302b;
  const cloth = { col: CLOTH, rough: 0.92, layer: 'cloth' }, gear = { col: GEAR, rough: 0.7, k: 0.006 }, team = { col: TEAM, team: 1, rough: 0.72, k: 0.006 }, skin = { col: SKIN, rough: 0.55, layer: 'skin' }, r = R;
  const ribs = ell(0, 1.29, 0.012, 0.172, 0.2, 0.122), belly = ell(0, 1.09, 0.004, 0.138, 0.17, 0.104), pelvis = ell(0, 0.965, 0.006, 0.168, 0.115, 0.124);
  const thigh = both(cap(r.hip, r.knee, 0.092, 0.062)), shin = both(cap(r.knee, r.ankle, 0.058, 0.044)), torso = (x, y, z) => Math.min(ribs(x, y, z), belly(x, y, z) + 0.004);
  const skull = ell(0, 1.695, 0.016, 0.077, 0.1, 0.096), wr = (f, a) => hi || !lo ? (x, y, z) => f(x, y, z) + a * Math.sin(y * 62 + Math.sin(x * 34 + z * 21) * 2.2) * Math.sin(x * 23 + z * 27) : f;
  const P = [
    { f: wr(pelvis, 0.003), ...cloth, k: 0.03 }, { f: wr(belly, 0.0035), ...cloth, k: 0.05 }, { f: wr(ribs, 0.002), ...cloth, k: 0.05 },
    { f: both(ell(0.078, 1.355, -0.07, 0.084, 0.062, 0.046)), ...cloth, k: 0.03 }, { f: both(cap(V(0.15, 1.475, 0.02), V(0.03, 1.55, 0.022), 0.042, 0.046)), ...cloth, k: 0.04 },
    { f: both(ell(0.198, 1.44, 0.006, 0.066, 0.082, 0.068)), ...cloth, k: 0.035 }, { f: wr(both(cap(r.shoulder, r.elbow, 0.054, 0.043)), 0.0035), ...cloth, k: 0.03 }, { f: both(ell(0.262, 1.33, -0.018, 0.04, 0.075, 0.042, 0, 0.53)), ...cloth, k: 0.03 },
    { f: wr(both(cap(r.elbow, r.wrist, 0.048, 0.033)), 0.002), ...cloth, k: 0.025 }, { f: both(ell(0.362, 1.155, 0.004, 0.04, 0.075, 0.042, 0, 0.5)), ...cloth, k: 0.03 },
    { f: wr(thigh, 0.004), ...cloth, k: 0.03 }, { f: both(ell(0.108, 0.78, -0.03, 0.07, 0.15, 0.065)), ...cloth, k: 0.04 }, { f: wr(shin, 0.0035), ...cloth, k: 0.03 }, { f: both(ell(0.112, 0.36, 0.03, 0.054, 0.12, 0.052)), ...cloth, k: 0.035 },
    // boots
    { f: both(cap(V(0.112, 0.25, 0.022), V(0.112, 0.09, 0.024), 0.058, 0.052)), col: BOOT, rough: 0.6, k: 0.008 }, { f: both(box(0.117, 0.052, -0.045, 0.049, 0.05, 0.135, 0.04)), col: BOOT, rough: 0.6, k: 0.03 }, { f: both(box(0.117, 0.013, -0.045, 0.052, 0.015, 0.142, 0.012)), col: 0x15120f, rough: 0.9, k: 0.004 },
    // plate carrier in team colour, following the chest
    { f: shell(torso, 0.036, box(0, 1.275, 0, 0.152, 0.158, 0.3, 0.03)), ...team, bone: 'chest' }, { f: shell(torso, 0.05, box(0, 1.3, -0.1, 0.112, 0.105, 0.12, 0.022)), ...team, bone: 'chest' }, { f: shell(torso, 0.056, box(0, 1.3, 0.12, 0.118, 0.13, 0.12, 0.022)), ...gear, bone: 'chest' },
    { f: both(box(0.108, 1.455, 0.005, 0.028, 0.05, 0.1, 0.014)), ...team, k: 0.02, bone: 'chest' },
    ...[-0.082, 0, 0.082].map(x => ({ f: box(x, 1.165, -0.158, 0.035, 0.052, 0.026, 0.01), ...gear, bone: 'chest' })),
    { f: shell(pelvis, 0.017, box(0, 1.0, 0, 0.3, 0.026, 0.3, 0.008)), ...gear, k: 0.003, bone: 'hips' }, { f: box(0.2, 0.86, 0.0, 0.026, 0.075, 0.048, 0.014), ...gear, bone: 'thighR' }, { f: both(box(0.115, 0.985, 0.13, 0.045, 0.042, 0.028, 0.012)), ...gear, bone: 'hips' },
    { f: shell(both(cap(V(0.108, 0.6, -0.01), V(0.109, 0.44, -0.008), 0.064, 0.058)), 0.018, both(box(0.108, 0.52, -0.1, 0.056, 0.068, 0.09, 0.02))), ...gear, bone: 'shin*' }, { f: shell(both(cap(r.elbow, r.wrist, 0.05, 0.036)), 0.014, both(box(0.325, 1.205, 0.06, 0.05, 0.055, 0.05, 0.02))), ...gear, bone: 'fore*' },
    // head
    { f: cap(V(0, 1.5, 0.016), V(0, 1.63, 0.012), 0.058, 0.053), ...skin, k: 0.02, head: 1 }, { f: skull, ...skin, k: 0.02, head: 1 }, { f: ell(0, 1.628, -0.03, 0.057, 0.058, 0.066), ...skin, k: 0.03, head: 1 }, { f: ell(0, 1.592, -0.066, 0.028, 0.02, 0.022), ...skin, k: 0.022, head: 1 },
    { f: both(ell(0.044, 1.655, -0.055, 0.026, 0.02, 0.026)), ...skin, k: 0.022, head: 1 }, { f: cap(V(-0.042, 1.699, -0.076), V(0.042, 1.699, -0.076), 0.012), ...skin, k: 0.02, head: 1 },
    { f: both(ell(0.031, 1.6765, -0.096, 0.0165, 0.0085, 0.017)), cut: 1, layer: 'skin', k: 0.012, head: 1 }, { f: cap(V(0, 1.688, -0.083), V(0, 1.652, -0.103), 0.0075, 0.012), ...skin, k: 0.011, head: 1 }, { f: both(ell(0.011, 1.647, -0.094, 0.0095, 0.008, 0.011)), ...skin, k: 0.008, head: 1 },
    { f: both(ell(0.079, 1.663, 0.014, 0.009, 0.03, 0.019)), ...skin, k: 0.008, head: 1 },
  ];
  if (lo) P.push({ f: both(ell(0.032, 1.678, -0.079, 0.017, 0.0085, 0.013)), col: 0x120d0a, layer: 'eye', head: 1 });
  if (!lo) P.push(
    { f: both(ell(0.031, 1.6765, -0.0745, 0.0165, 0.0125, 0.0135)), col: 0xe9e4dc, rough: 0.12, k: 0.0015, eye: 1, head: 1 }, { f: both(ell(0.031, 1.688, -0.0835, 0.0185, 0.006, 0.0115)), ...skin, k: 0.005, head: 1 },
    { f: ell(0, 1.6235, -0.0905, 0.023, 0.0062, 0.0095), col: 0x9c5a48, layer: 'skin', rough: 0.45, k: 0.005, head: 1 }, { f: ell(0, 1.6125, -0.0885, 0.019, 0.0068, 0.0095), col: 0x9c5a48, layer: 'skin', rough: 0.45, k: 0.005, head: 1 }, { f: ell(0, 1.618, -0.101, 0.021, 0.0016, 0.0075), cut: 1, layer: 'skin', k: 0.003, head: 1 });
  // helmet with a brim, side rails and goggles pushed up on the front
  P.push({ f: shell(skull, 0.024, (x, y, z) => 1.712 - y + Math.max(0, z - 0.0) * -0.55 + (Math.abs(x) > 0.06 && z > -0.03 ? -0.028 : 0)), ...team, k: 0.004, bone: 'head', head: 1 });
  if (!lo) P.push({ f: both(box(0.1, 1.7, 0.012, 0.012, 0.024, 0.042, 0.007)), ...gear, k: 0.004, bone: 'head', head: 1 }, { f: shell(skull, 0.036, box(0, 1.745, -0.09, 0.066, 0.024, 0.06, 0.014)), ...gear, k: 0.003, bone: 'head', head: 1 }, { f: shell(skull, 0.04, box(0, 1.746, -0.1, 0.053, 0.0155, 0.06, 0.009)), col: 0x1a2c3d, rough: 0.08, metal: 0.4, k: 0.001, bone: 'head', head: 1 });
  for (const s of [1, -1]) P.push(...hand(s, GLOVE, 0.82, 4, lo));
  const paint = (m, p, x, y, z, nx, ny, nz) => {
    if (p.eye) { const d = Math.hypot(Math.abs(x) - 0.031, y - 1.676); if (z < -0.078) { if (d < 0.0032) m.col = 0x080808; else if (d < 0.0068) m.col = 0x4a6a78; } return; }
    if (p.col === SKIN) { m.tint = 1 + noise(x * 60, y * 60, z * 60) * 0.06; if (z < -0.04 && y < 1.665 && y > 1.57 && !lo) { const s = smooth(1.66, 1.62, y) * (Math.abs(x) < 0.016 && y > 1.605 && y < 1.632 ? 0.35 : 1); m.tint *= 1 - 0.3 * s; m.rough = 0.7; } if (z < -0.06 && Math.abs(x) > 0.013 && Math.abs(x) < 0.048 && Math.abs(y - 1.699 - (Math.abs(x) - 0.03) * 0.22) < 0.005) m.col = HAIR; return; }
    if (p.col === CLOTH) { const c = noise(x * 13 + 4, y * 11, z * 13) + 0.45 * noise(x * 29, y * 27 + 2, z * 29); if (!lo) m.col = c > 0.3 ? 0x383b2b : c < -0.34 ? 0x64634a : CLOTH; m.tint = 1 + noise(x * 90, y * 90, z * 90) * 0.05; }
    if (p.team && !lo && bandY(y, 1.275, 0.0035) && Math.abs(x) < 0.15) m.tint = 0.55;
    if (p.team && hi && y > 1.2 && y < 1.4 && z < -0.1 && Math.abs(((y * 48) % 1) - 0.5) < 0.12 && Math.abs(x) < 0.1) m.tint = 0.72;
    if (p.col === BOOT && z < 0 && Math.abs(Math.abs(x) - 0.115) < 0.018 && y > 0.09 && y < 0.24 && Math.abs(((y * 55) % 1) - 0.5) < 0.2) m.col = 0x4a4038;
  };
  return sculpt(P, paint, regions(level));
}
const bandY = (y, c, h) => Math.abs(y - c) < h;
// a fist, ready to hold something: palm, curled fingers and a thumb
function hand(s, col, thick, fingers, simple) {
  const w = side(R.wrist, s), d = side(R.finger, s).sub(w).normalize(), out = V(d.y * -s, d.x * s, 0).normalize(), P = [], b = 'hand' + (s > 0 ? 'R' : 'L'), pt = (a, f, o) => w.clone().addScaledVector(d, a).addScaledVector(F, f).addScaledVector(out, o * s), m = { col, rough: 0.8, bone: b, handPart: s };
  P.push({ f: cap(pt(-0.03, 0, 0), pt(0.055, 0.004, 0), 0.032 * thick, 0.036 * thick), ...m, k: 0.014 });
  if (simple) { P.push({ f: cap(pt(0.075, 0.03, 0), pt(0.06, 0.055, 0), 0.03 * thick), ...m, k: 0.012 }); return P; }
  for (let i = 0; i < fingers; i++) { const o = (i / (fingers - 1) - 0.5) * 0.058, r = 0.0118 * thick * (fingers === 3 ? 1.08 : 1); P.push({ f: cap(pt(0.055, 0.0, o), pt(0.094, 0.018, o), r * 1.1, r), ...m, k: 0.006 }, { f: cap(pt(0.094, 0.018, o), pt(0.084, 0.056, o), r, r * 0.95), ...m, k: 0.005 }, { f: cap(pt(0.084, 0.056, o), pt(0.056, 0.058, o), r * 0.95, r * 0.85), ...m, k: 0.005 }); }
  P.push({ f: cap(pt(0.01, 0.018, -0.026), pt(0.045, 0.05, -0.03), 0.0135 * thick), ...m, k: 0.01 }, { f: cap(pt(0.045, 0.05, -0.03), pt(0.066, 0.068, -0.012), 0.012 * thick), ...m, k: 0.006 });
  return P;
}
function regions(level) {
  const [body, head, hands] = { low: [0.05, 0.0185, 0.021], medium: [0.024, 0.0098, 0.0092], high: [0.0128, 0.0041, 0.0056] }[level], out = [{ min: [-0.5, -0.03, -0.27], max: [0.5, 1.6, 0.27], size: body, parts: p => !p.handPart }];
  out.push({ min: [-0.13, 1.54, -0.18], max: [0.13, 1.88, 0.3], size: head, parts: p => p.head });
  for (const s of [1, -1]) out.push({ min: [s > 0 ? 0.37 : -0.6, 0.83, -0.13], max: [s > 0 ? 0.6 : -0.37, 1.06, 0.07], size: hands, parts: p => p.handPart === s });
  return out;
}

// ------------------------------------------------------------------ alien
const FOLDS = [[0.018, 1.0], [0.047, 0.9], [0.073, 0.68]], foldAt = (px, z, x) => Math.abs(px - x * (1 - smooth(0.1, 0.24, z) * 0.5) - 0.006 * Math.sin(z * 60 + x * 90));
function alien(level) {
  const lo = level === 'low', hi = level === 'high', r = R, SKIN = 0x7d93b8, SUIT = 0x23283c, PLATE = 0xcfc7b4, GLOW = 0x5cffe0;
  const skin = { col: SKIN, rough: 0.36, alien: 1, layer: 'skin' }, suit = { layer: 'cloth', col: SUIT, rough: 0.42, metal: 0.25, suit: 1 }, plate = { col: PLATE, rough: 0.28, metal: 0.35, k: 0.005 }, team = { col: TEAM, team: 1, rough: 0.35, metal: 0.2, k: 0.005 };
  const ribs = ell(0, 1.31, 0.012, 0.142, 0.175, 0.1), waist = ell(0, 1.1, 0.012, 0.088, 0.17, 0.072), pelvis = ell(0, 0.965, 0.006, 0.128, 0.098, 0.098), cran = ell(0, 1.722, 0.05, 0.098, 0.1, 0.138, -0.24), back = ell(0, 1.77, 0.145, 0.07, 0.06, 0.115, -0.42);
  const thigh = both(cap(r.hip, r.knee, 0.074, 0.046)), shin = both(cap(r.knee, r.ankle, 0.044, 0.03)), face = ell(0, 1.62, -0.03, 0.042, 0.066, 0.05, 0.12);
  const P = [
    { f: pelvis, ...suit, k: 0.03 }, { f: waist, ...suit, k: 0.05 }, { f: ribs, ...suit, k: 0.05 }, { f: both(cap(V(0.13, 1.465, 0.012), V(0.022, 1.545, 0.024), 0.032, 0.032)), ...suit, k: 0.05 },
    { f: both(ell(0.187, 1.445, 0.005, 0.05, 0.062, 0.052)), ...suit, k: 0.03 }, { f: both(cap(r.shoulder, r.elbow, 0.042, 0.031)), ...suit, k: 0.03 }, { f: both(cap(r.elbow, r.wrist, 0.035, 0.024)), ...skin, k: 0.02 }, { f: both(ell(0.36, 1.155, 0.004, 0.034, 0.07, 0.034, 0, 0.5)), ...skin, k: 0.025 },
    { f: thigh, ...suit, k: 0.03 }, { f: both(ell(0.106, 0.79, -0.014, 0.056, 0.14, 0.056)), ...suit, k: 0.04 }, { f: shin, ...suit, k: 0.03 }, { f: both(ell(0.112, 0.37, 0.022, 0.04, 0.12, 0.042)), ...suit, k: 0.03 },
    // long split feet
    { f: both(cap(V(0.112, 0.1, 0.03), V(0.128, 0.03, -0.17), 0.034, 0.02)), ...suit, k: 0.02 }, { f: both(cap(V(0.112, 0.09, 0.02), V(0.092, 0.03, -0.16), 0.034, 0.018)), ...suit, k: 0.02 }, { f: both(cap(V(0.112, 0.09, 0.03), V(0.112, 0.028, 0.075), 0.032, 0.02)), ...suit, k: 0.02 },
    // chest armour like a carapace, with a mantle over the shoulders
    { f: shell(ribs, 0.017, (x, y, z) => Math.max(box(0, 1.33, -0.1, 0.15, 0.135, 0.13, 0.02)(x, y, z), 0.011 - Math.abs(x), Math.abs(x) * 0.55 - (y - 1.185))), ...plate, bone: 'chest' }, { f: shell(ribs, 0.018, (x, y, z) => Math.max(box(0, 1.32, 0.13, 0.13, 0.16, 0.12, 0.02)(x, y, z), 0.012 - Math.abs(x))), ...plate, bone: 'chest' },
    { f: shell(both(ell(0.18, 1.45, 0.005, 0.066, 0.07, 0.066)), 0.012, both((x, y, z) => 1.43 - y + (x - 0.13) * -0.45)), ...team, bone: 'arm*', layer: 'pads' }, { f: shell(both(ell(0.14, 1.485, 0.005, 0.09, 0.045, 0.086)), 0.012, both((x, y, z) => Math.max(1.475 - y, 0.05 - x))), ...team, bone: 'chest' },
    ...(lo ? [] : [{ f: (x, y, z) => Math.hypot(Math.hypot(x, z - 0.024) - 0.076 - (y - 1.52) * 0.5, Math.max(0, Math.abs(y - 1.54) - 0.03)) - (hi ? 0.0115 : 0.0165), ...team, k: 0.004, bone: 'chest', layer: 'collar' }]),
    { f: shell((x, y, z) => Math.min(pelvis(x, y, z), waist(x, y, z)), 0.02, box(0, 1.0, 0, 0.3, 0.021, 0.3, 0.008)), ...plate, bone: 'hips' }, ...(lo ? [] : [{ f: box(0, 0.88, -0.108, 0.05, 0.13, 0.0125, 0.008, 0.06), ...team, bone: 'hips' }, { f: box(0, 0.86, 0.112, 0.062, 0.15, 0.0125, 0.008, -0.08), ...team, bone: 'hips' }]),
    { f: shell(both(cap(r.elbow, r.wrist, 0.037, 0.026)), 0.013, both(box(0.392, 1.1, 0.02, 0.06, 0.062, 0.05, 0.014))), ...plate, bone: 'fore*' }, { f: shell(shin, 0.014, both(box(0.11, 0.38, -0.07, 0.034, 0.13, 0.07, 0.016))), ...plate, bone: 'shin*' },
    // head: a huge swept-back skull over a small face
    { f: cap(V(0, 1.49, 0.026), V(0, 1.64, 0.016), 0.036, 0.034), ...skin, k: 0.02, head: 1 }, { f: cran, ...skin, k: 0.03, head: 1 }, { f: back, ...skin, k: 0.06, head: 1 }, { f: face, ...skin, k: 0.045, head: 1 }, { f: ell(0, 1.571, -0.055, 0.016, 0.015, 0.015), ...skin, k: 0.022, head: 1 },
    { f: both(cap(V(0.02, 1.698, -0.066), V(0.066, 1.712, -0.03), 0.012, 0.01)), ...skin, k: 0.018, head: 1 }, { f: both(ell(0.04, 1.65, -0.052, 0.015, 0.024, 0.018)), ...skin, k: 0.02, head: 1 },
    { f: both(ell(0.037, 1.669, -0.08, 0.026, 0.0135, 0.018, 0, 0.5)), cut: 1, layer: 'skin', k: 0.01, head: 1 },
    { f: both(ell(0.0365, 1.669, -0.0585, 0.032, 0.0195, 0.0205, 0, 0.5)), col: 0x05070d, rough: 0.04, k: 0.0015, eye: 1, head: 1 },
  ];
  if (!lo) P.push(
    { f: both(ell(0.006, 1.624, -0.083, 0.0025, 0.007, 0.006, 0, -0.25)), cut: 1, layer: 'skin', k: 0.004, head: 1 }, { f: ell(0, 1.5965, -0.079, 0.0145, 0.0014, 0.007), cut: 1, layer: 'skin', k: 0.003, head: 1 },
    // shallow folds sweeping back over the skull: more brain than any skull should hold
...FOLDS.map(([x, h]) => ({ f: both((px, y, z) => Math.max(foldAt(px, z, x) - 0.002, Math.abs(cran(px, y, z)) - 0.012) + 0.02 * Math.max(1 - smooth(-0.045, 0.07, z), 1 - smooth(1.7 + h * 0.01, 1.76 + h * 0.03, y))), cut: 1, layer: 'skin', k: 0.016, head: 1 })),
    ...[1.375, 1.335, 1.295].map((y, i) => ({ f: both(cap(V(0.02, y, -0.125 + i * 0.004), V(0.1, y + 0.03, -0.088), 0.004)), cut: 1, col: PLATE, k: 0.004 })));
  for (const s of [1, -1]) P.push(...hand(s, SKIN, 0.78, 3, lo).map(p => ({ ...p, ...skin, k: p.k, bone: p.bone, handPart: p.handPart })));
  const paint = (m, p, x, y, z, nx, ny, nz) => {
    if (p.eye) { return; }
    if (p.alien) { // skin shifts from pale blue to violet, with light moving through it
      const t = smooth(1.6, 1.82, y) * 0.75 + (p.handPart ? 0.35 : 0) + smooth(0.05, 0.2, z) * 0.35; m.col = new THREE.Color(0x9db4cf).lerp(new THREE.Color(0x5a4488), clamp(t)).getHex();
      m.tint = 1 + noise(x * 70, y * 70, z * 70) * 0.09;
      if (!lo && y > 1.68) { let v = 1; for (const [f] of FOLDS) v = Math.min(v, foldAt(Math.abs(x), z, f)); m.glow = smooth(0.0055, 0.0012, v) * 1.1 * smooth(1.73, 1.79, y) * smooth(-0.03, 0.06, z); m.glowCol = GLOW; }
      if (!p.head && !p.handPart && !lo) { const v = Math.abs(noise(x * 30, y * 26, z * 30 + 1)); m.glow = smooth(0.05, 0, v) * 0.6; m.glowCol = GLOW; } return;
    }
    if (p.suit) { const hex = Math.abs(Math.sin(y * 74)) * Math.abs(Math.sin((x + z) * 60)); if (hi) m.tint = 0.75 + hex * 0.7; const line = Math.min(Math.abs(Math.abs(x) - 0.112 - (y > 0.95 ? 9 : 0)) + (nx * Math.sign(x) > 0 ? 9 : z > 0 ? 9 : 0), 9); if (!lo && y < 0.86 && y > 0.52 && line < 0.0045) { m.glow = 1; m.glowCol = GLOW; } if (Math.abs(x) < (lo ? 0.028 : 0.0085) && y > 1.02 && y < 1.42 && z < -0.02) { m.glow = 1.1; m.glowCol = GLOW; } }
    if (p.col === PLATE) m.tint = 1 + noise(x * 40, y * 40, z * 40) * 0.05;
  };
  return sculpt(P, paint, regions(level));
}

// ------------------------------------------------------------------ robot
function robot(level) {
  const lo = level === 'low', hi = level === 'high', q = lo ? 0 : hi ? 2 : 1, SHELL = 0xc9ced6, DARK = 0x23262d, STEEL = 0x7c838e, GLOW = 0x59c8ff, geos = [];
  const add = (bone, g, col, o = {}) => { // o: position, rotation, surface
    g = g.index ? g : (() => { const n = g.attributes.position.count; g.setIndex([...Array(n).keys()]); return g; })();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (o.s) g.scale(...o.s); if (o.r) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...o.r))); if (o.p) g.translate(...o.p);
    const put = (geo, b) => {
      geo.applyMatrix4(REST[b]); const n = geo.attributes.position.count, c = new THREE.Color(col), A = (k, f) => { const a = []; for (let i = 0; i < n; i++) a.push(...f(i)); geo.setAttribute(k, new THREE.Float32BufferAttribute(a, a.length / n)); };
      // faces that point down or in are darker, which stands in for the shadows between parts
      A('color', i => { const y = geo.attributes.normal.getY(i), k = (o.dim ?? 1) * (0.82 + 0.18 * y); return [c.r * k, c.g * k, c.b * k]; }); A('surf', () => [o.rough ?? 0.34, o.metal ?? 0.55, o.team ?? 0]); const gl = o.glow ?? 0; A('glow', () => [c.r * gl, c.g * gl, c.b * gl]); A('skinWeight', () => [1, 0, 0, 0]);
      const ix = new Uint16Array(n * 4); for (let i = 0; i < n; i++) ix[i * 4] = id(b); geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(ix, 4)); geos.push(geo);
    };
    if (bone.includes('*')) for (const s of ['L', 'R']) { const c = g.clone(); if (s === 'L') { c.scale(-1, 1, 1); const ix = c.index.array.slice(); for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]]; c.setIndex(new THREE.BufferAttribute(ix, 1)); } put(c, bone.replace('*', s)); } else put(g, bone);
  };
  const bx = (w, h, d, r = 0.012) => new RoundedBoxGeometry(w, h, d, [1, 2, 4][q], Math.min(r, w / 2.1, h / 2.1, d / 2.1)), cy = (a, b, h, n = 1) => new THREE.CylinderGeometry(a, b, h, [8, 18, 36][q] * n | 0, 1), sp = r => new THREE.SphereGeometry(r, [10, 20, 40][q], [6, 14, 28][q]), to = (r, t) => new THREE.TorusGeometry(r, t, [4, 10, 16][q], [10, 26, 52][q]);
  const plate = (pts, d, bevel = 0.008) => { const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: [1, 2, 4][q], curveSegments: 1 }); return g.translate(0, 0, -d / 2); };
  const wide = pts => [...pts, ...pts.slice().reverse().filter(p => p[0] > 1e-6).map(([x, y]) => [-x, y])], team = { team: 1, rough: 0.3, metal: 0.35 }, dark = { rough: 0.55, metal: 0.6 }, steel = { rough: 0.22, metal: 0.95 }, light = { glow: 1.5, rough: 0.4, metal: 0 };
  const X = [0, 0, Math.PI / 2], Z = [Math.PI / 2, 0, 0], turn = Math.PI;
  // pelvis and waist
  add('hips', bx(0.2, 0.11, 0.17, 0.03), DARK, { p: [0, -0.005, 0], ...dark }); add('hips', plate(wide([[0, -0.115], [0.036, -0.08], [0.062, 0.045]]), 0.03), SHELL, { p: [0, 0, -0.085] }); add('hips', plate(wide([[0, -0.07], [0.05, -0.05], [0.075, 0.045]]), 0.03), SHELL, { p: [0, 0, 0.09] });
  add('thigh*', cy(0.052, 0.052, 0.07), STEEL, { r: X, p: [0.03, 0, 0], ...steel }); add('thigh*', cy(0.036, 0.036, 0.085), DARK, { r: X, p: [0.032, 0, 0], ...dark });
  for (let i = 0; i < (lo ? 2 : 4); i++) add(i < 2 ? 'hips' : 'chest', cy(0.072 + i * 0.004, 0.07 + i * 0.004, 0.026), i % 2 ? STEEL : DARK, { p: [0, (i < 2 ? 0.075 + i * 0.036 : -0.17 + (i - 2) * 0.036), 0.005], ...(i % 2 ? steel : dark) });
  if (!lo) for (const x of [-0.085, 0.085]) { add('chest', cy(0.011, 0.011, 0.16), STEEL, { p: [x, -0.16, -0.035], r: [0.12, 0, x * -1.4], ...steel }); add('chest', cy(0.017, 0.017, 0.07), DARK, { p: [x * 1.04, -0.125, -0.03], r: [0.12, 0, x * -1.4], ...dark }); }
  add('chest', cy(0.058, 0.06, 0.24), DARK, { p: [0, -0.15, 0.005], ...dark });
  // chest
  add('chest', bx(0.27, 0.23, 0.18, 0.04), DARK, { p: [0, 0.05, 0.01], ...dark }); add('chest', plate(wide([[0, -0.085], [0.07, -0.1], [0.135, -0.01], [0.165, 0.105], [0.12, 0.15], [0.045, 0.165], [0, 0.135]]), 0.04, 0.014), SHELL, { p: [0, 0.03, -0.098], r: [0.1, 0, 0] });
  for (const s of [-1, 1]) add('chest', plate([[0.03, 0.02], [0.125, 0.035], [0.145, 0.1], [0.1, 0.135], [0.045, 0.135]].map(([x, y]) => [x * s, y]), 0.02, 0.008), TEAM, { p: [0, 0.03, -0.128], r: [0.1, 0, 0], ...team });
  add('chest', to(0.036, 0.0095), STEEL, { p: [0, 0.018, -0.128], ...steel }); add('chest', cy(0.03, 0.03, 0.012), GLOW, { r: Z, p: [0, 0.018, -0.126], ...light });
  add('chest', plate(wide([[0, -0.12], [0.1, -0.1], [0.13, 0.05], [0.09, 0.14], [0, 0.15]]), 0.05, 0.014), TEAM, { p: [0, 0.03, 0.115], ...team }); if (!lo) for (const x of [-0.055, 0.055]) { add('chest', cy(0.026, 0.032, 0.09), DARK, { p: [x, -0.05, 0.165], r: [0.5, 0, 0], ...dark }); add('chest', cy(0.019, 0.019, 0.012), GLOW, { p: [x, -0.092, 0.188], r: [0.5, 0, 0], ...light, glow: 0.9 }); }
  add('chest', cy(0.058, 0.078, 0.05), DARK, { p: [0, 0.2, 0.012], ...dark }); add('head', cy(0.034, 0.038, 0.09), STEEL, { p: [0, 0.02, 0.014], ...steel });
  // arms
  add('arm*', sp(0.054), STEEL, { ...steel }); add('arm*', plate([[-0.062, -0.062], [0.045, -0.085], [0.068, -0.03], [0.052, 0.062], [-0.02, 0.085], [-0.072, 0.05]], 0.115, 0.012), TEAM, { p: [0.018, 0.0, 0], ...team }); add('arm*', cy(0.029, 0.026, 0.2), DARK, { p: [0, -0.15, 0], ...dark }); add('arm*', plate([[-0.032, -0.07], [0.03, -0.075], [0.04, 0.05], [-0.03, 0.055]], 0.062, 0.008), SHELL, { p: [0.004, -0.17, 0] });
  add('fore*', cy(0.037, 0.037, 0.066), STEEL, { r: X, ...steel }); if (!lo) add('fore*', cy(0.022, 0.022, 0.076), GLOW, { r: X, ...light, glow: 0.8 }); add('fore*', cy(0.036, 0.028, 0.2), DARK, { p: [0, -0.135, 0], ...dark });
  add('fore*', plate([[-0.03, -0.1], [0.026, -0.1], [0.046, 0.055], [0.0, 0.085], [-0.044, 0.05]], 0.078, 0.01), SHELL, { p: [0, -0.14, 0.004] }); if (!lo) { add('fore*', bx(0.016, 0.1, 0.05, 0.005), TEAM, { p: [0.047, -0.12, 0.004], ...team }); add('fore*', cy(0.007, 0.007, 0.15), STEEL, { p: [-0.02, -0.12, -0.052], ...steel }); }
  add('hand*', cy(0.024, 0.026, 0.03), STEEL, { p: [0, 0.0, 0], ...steel }); add('hand*', bx(0.066, 0.066, 0.042, 0.012), DARK, { p: [0, -0.045, 0], ...dark });
  if (lo) add('hand*', bx(0.06, 0.05, 0.05, 0.014), STEEL, { p: [0, -0.085, -0.03], ...steel }); else { for (const x of [-0.022, 0, 0.022]) { add('hand*', bx(0.018, 0.045, 0.02, 0.006), SHELL, { p: [x, -0.092, -0.006], r: [0.35, 0, 0] }); add('hand*', bx(0.017, 0.019, 0.045, 0.006), STEEL, { p: [x, -0.106, -0.036], ...steel }); add('hand*', bx(0.016, 0.036, 0.018, 0.006), SHELL, { p: [x, -0.086, -0.058] }); } add('hand*', bx(0.019, 0.05, 0.022, 0.007), STEEL, { p: [-0.038, -0.05, -0.034], r: [0.7, 0, 0], ...steel }); }
  // legs
  add('thigh*', cy(0.045, 0.036, 0.34), DARK, { p: [0, -0.22, 0], ...dark }); add('thigh*', plate([[-0.052, -0.15], [0.04, -0.16], [0.062, 0.02], [0.05, 0.13], [-0.03, 0.12], [-0.058, 0.02]], 0.09, 0.014), SHELL, { p: [0.008, -0.2, -0.01] }); add('thigh*', plate([[-0.03, -0.1], [0.026, -0.1], [0.04, 0.05], [0.0, 0.085], [-0.036, 0.05]], 0.018, 0.007), TEAM, { p: [0.008, -0.2, -0.066], ...team });
  if (!lo) { add('thigh*', cy(0.012, 0.012, 0.2), STEEL, { p: [0, -0.28, 0.056], r: [-0.06, 0, 0], ...steel }); add('thigh*', cy(0.02, 0.02, 0.1), DARK, { p: [0, -0.2, 0.052], r: [-0.06, 0, 0], ...dark }); }
  add('shin*', cy(0.048, 0.048, 0.078), STEEL, { r: X, ...steel }); add('shin*', cy(0.03, 0.03, 0.09), lo ? STEEL : GLOW, { r: X, ...(lo ? steel : { ...light, glow: 0.8 }) }); add('shin*', plate([[-0.036, -0.05], [0.036, -0.05], [0.042, 0.03], [0, 0.056], [-0.042, 0.03]], 0.026, 0.01), TEAM, { p: [0, 0.0, -0.058], ...team });
  add('shin*', cy(0.034, 0.024, 0.36), DARK, { p: [0, -0.21, 0], ...dark }); add('shin*', plate([[-0.03, -0.19], [0.03, -0.19], [0.05, 0.03], [0.032, 0.12], [-0.032, 0.12], [-0.05, 0.03]], 0.036, 0.014), SHELL, { p: [0, -0.2, -0.036], r: [-0.05, 0, 0] }); add('shin*', plate([[-0.024, -0.11], [0.024, -0.11], [0.044, 0.05], [0, 0.1], [-0.044, 0.05]], 0.03, 0.012), SHELL, { p: [0, -0.15, 0.046] }); if (!lo) for (const x of [-0.034, 0.034]) add('shin*', cy(0.008, 0.008, 0.26), STEEL, { p: [x, -0.26, 0.02], ...steel });
  add('foot*', cy(0.034, 0.034, 0.066), STEEL, { r: X, ...steel }); add('foot*', bx(0.09, 0.05, 0.12, 0.018), SHELL, { p: [0.004, -0.045, 0.0] }); add('foot*', bx(0.094, 0.042, 0.1, 0.016), DARK, { p: [0.006, -0.062, -0.1], ...dark }); for (const x of [-0.022, 0.032]) add('foot*', bx(0.045, 0.036, 0.09, 0.014), SHELL, { p: [x, -0.056, -0.135], r: [0.12, 0, 0] }); add('foot*', bx(0.05, 0.05, 0.045, 0.014), DARK, { p: [0.002, -0.06, 0.07], ...dark });
  // head: a helmet wedge with a single band of light
  add('head', bx(0.15, 0.17, 0.18, 0.05), DARK, { p: [0, 0.155, 0.006], ...dark }); add('head', plate([[-0.1, 0.075], [-0.085, 0.13], [-0.02, 0.165], [0.07, 0.15], [0.105, 0.06], [0.085, -0.03], [0.05, -0.02], [0.035, 0.075]], 0.13, 0.016), SHELL, { p: [0, 0.125, 0.0], r: [0, -Math.PI / 2, 0] });
  add('head', plate(wide([[0, -0.06], [0.03, -0.052], [0.058, 0.004], [0.052, 0.03], [0, 0.022]]), 0.05, 0.012), SHELL, { p: [0, 0.115, -0.07] }); add('head', bx(0.162, 0.034, 0.12, 0.014), GLOW, { p: [0, 0.168, -0.046], ...light, glow: 1.8 }); add('head', plate(wide([[0, 0.0], [0.02, 0.0], [0.024, 0.08], [0, 0.092]]), 0.02, 0.006), TEAM, { p: [0, 0.2, -0.082], r: [-0.65, 0, 0], ...team });
  for (const s of [-1, 1]) { add('head', cy(0.036, 0.036, 0.022), TEAM, { r: X, p: [s * 0.09, 0.155, 0.02], ...team }); if (!lo) add('head', cy(0.019, 0.019, 0.03), STEEL, { r: X, p: [s * 0.092, 0.155, 0.02], ...steel }); } add('head', cy(0.0045, 0.0045, 0.1), STEEL, { p: [0.098, 0.225, 0.03], r: [-0.2, 0, 0], ...steel });
  if (hi) { // the small stuff only the top level gets
    for (const s of [-1, 1]) { for (const [x, y] of [[0.05, 0.145], [0.13, 0.06], [0.06, -0.075], [0.14, 0.12]]) add('chest', cy(0.0052, 0.0052, 0.008), STEEL, { r: Z, p: [s * x, 0.03 + y, -0.144 + (y > 0 ? -y * 0.02 : 0)], ...steel }); for (let i = 0; i < 4; i++) add('chest', bx(0.036, 0.0055, 0.014, 0.002), DARK, { p: [s * 0.105, -0.028 - i * 0.012, -0.105 + i * 0.004], r: [0.1, 0, 0], ...dark }); for (let i = 0; i < 3; i++) add('head', bx(0.006, 0.02, 0.012, 0.002), DARK, { p: [s * (0.012 + i * 0.011), 0.088, -0.107 + i * 0.004], ...dark }); add('chest', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(s * 0.05, 0.16, 0.1), V(s * 0.1, 0.23, 0.09), V(s * 0.09, 0.24, 0.02), V(s * 0.045, 0.21, 0.02)]), 30, 0.008, 10), DARK, { ...dark }); }
    for (let i = 0; i < 5; i++) add('chest', bx(0.1, 0.007, 0.012, 0.002), DARK, { p: [0, 0.1 - i * 0.022, 0.158], ...dark }); add('thigh*', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.05, -0.03, 0.02), V(0.078, -0.14, 0.03), V(0.07, -0.3, 0.035), V(0.045, -0.4, 0.02)]), 40, 0.0075, 10), DARK, dark); add('arm*', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-0.03, -0.05, 0.03), V(-0.05, -0.14, 0.035), V(-0.03, -0.25, 0.025)]), 30, 0.006, 10), DARK, dark);
    for (const [x, y] of [[0.03, 0.08], [-0.02, 0.08], [0.03, -0.12], [-0.03, -0.12]]) add('thigh*', cy(0.005, 0.005, 0.008), STEEL, { r: Z, p: [0.008 + x, -0.2 + y, -0.071], ...steel }); add('shin*', bx(0.05, 0.006, 0.012, 0.002), DARK, { p: [0, -0.12, -0.062], ...dark }); add('shin*', bx(0.044, 0.006, 0.012, 0.002), DARK, { p: [0, -0.3, -0.056], ...dark }); add('fore*', bx(0.05, 0.006, 0.08, 0.002), DARK, { p: [0, -0.2, 0.0], ...dark });
  }
  return mergeGeometries(geos.map(g => (g.index ? g : g)));
}

// ------------------------------------------------------------------ materials: one per body, whatever it is made of
function material(kind, level, teamColor, env, bump) {
  const high = level === 'high', low = level === 'low', o = { vertexColors: true };
  const m = low ? new THREE.MeshLambertMaterial(o) : high ? new THREE.MeshPhysicalMaterial({ ...o, envMap: env, envMapIntensity: 0.75, roughness: 1, metalness: 1, clearcoat: kind === 'robot' ? 0.55 : 0.0, clearcoatRoughness: 0.25, iridescence: kind === 'alien' ? 0.55 : 0, iridescenceIOR: 1.5, sheen: kind === 'human' ? 0.25 : 0, sheenRoughness: 0.7, bumpMap: kind === 'robot' ? null : bump, bumpScale: kind === 'human' ? 1.6 : 0.7 }) : new THREE.MeshStandardMaterial({ ...o, envMap: env, envMapIntensity: 0.7, roughness: 1, metalness: 1 });
  const uTeam = { value: new THREE.Color(teamColor) }, uPulse = { value: 1 };
  m.onBeforeCompile = s => {
    s.uniforms.uTeam = uTeam; s.uniforms.uPulse = uPulse;
    s.vertexShader = 'attribute vec3 surf; attribute vec3 glow; varying vec3 vSurf; varying vec3 vGlow;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSurf = surf; vGlow = glow;');
    s.fragmentShader = 'varying vec3 vSurf; varying vec3 vGlow; uniform vec3 uTeam; uniform float uPulse;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + (low ? ' diffuseColor.rgb *= 1.35;' : '') + ' diffuseColor.rgb *= mix(vec3(1.0), uTeam, vSurf.z);').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vGlow * uPulse;');
  };
  m.customProgramCacheKey = () => kind + level;
  return { m, uTeam, uPulse };
}

const cache = {};
/** Packs a body small enough to ship; the detailed ones take seconds to sculpt, so they are made once and saved. */
export function pack(g) {
  const A = g.attributes, n = A.position.count, ix = g.index.array, out = [], bytes = (T, a, f) => { const t = T.from(a, f); out.push(new Uint8Array(t.buffer)); };
  bytes(Uint32Array, [n, ix.length], v => v); bytes(Uint16Array, A.position.array, v => Math.round((v + 1) / 3 * 65535)); bytes(Int16Array, A.normal.array, v => Math.round(v * 32767));
  bytes(Uint8Array, A.color.array, v => Math.round(Math.sqrt(clamp(v)) * 255)); bytes(Uint8Array, A.surf.array, v => Math.round(v * 255)); bytes(Uint8Array, A.glow.array, v => Math.round(clamp(v / 2) * 255)); bytes(Uint8Array, A.skinWeight.array, v => Math.round(v * 255)); bytes(Uint8Array, A.skinIndex.array, v => v);
  const d = []; let last = 0; for (const i of ix) { let v = i - last; last = i; v = v < 0 ? -v * 2 - 1 : v * 2; while (v > 127) { d.push(v & 127 | 128); v >>>= 7; } d.push(v); } out.push(Uint8Array.from(d));
  const all = new Uint8Array(out.reduce((s, a) => s + a.length, 0)); let o = 0; for (const a of out) { all.set(a, o); o += a.length; } return all;
}
export function unpack(kind, level, buf) {
  let o = 0; const take = (T, n) => { const a = new T(buf.slice(o, o + n * T.BYTES_PER_ELEMENT)); o += n * T.BYTES_PER_ELEMENT; return a; }, [n, m] = take(Uint32Array, 2), f = (T, k, fn) => new THREE.BufferAttribute(Float32Array.from(take(T, n * k), fn), k), g = new THREE.BufferGeometry();
  g.setAttribute('position', f(Uint16Array, 3, v => v / 65535 * 3 - 1)); g.setAttribute('normal', f(Int16Array, 3, v => v / 32767)); g.setAttribute('color', f(Uint8Array, 3, v => (v / 255) ** 2)); g.setAttribute('surf', f(Uint8Array, 3, v => v / 255)); g.setAttribute('glow', f(Uint8Array, 3, v => v / 255 * 2));
  g.setAttribute('skinWeight', f(Uint8Array, 4, v => v / 255)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(take(Uint8Array, n * 4), 4));
  const w = g.attributes.skinWeight.array; for (let i = 0; i < w.length; i += 4) { const s = w[i] + w[i + 1] + w[i + 2] + w[i + 3]; for (let q = 0; q < 4; q++) w[i + q] /= s; }
  const d = new Uint8Array(buf, o), ix = new Uint32Array(m); let p = 0, last = 0; for (let i = 0; i < m; i++) { let v = 0, sh = 0, b; do { b = d[p++]; v |= (b & 127) << sh; sh += 7; } while (b & 128); last += v & 1 ? -(v + 1) / 2 : v / 2; ix[i] = last; } g.setIndex(new THREE.BufferAttribute(ix, 1));
  const P = g.attributes.position.array, N = g.attributes.normal.array, uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { const [x, y, z] = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], ax = Math.abs(N[i * 3]), ay = Math.abs(N[i * 3 + 1]), az = Math.abs(N[i * 3 + 2]), q = ax > az && ax > ay ? [z, y] : ay > az ? [x, z] : [x, y]; uv[i * 2] = q[0] * 7; uv[i * 2 + 1] = q[1] * 7; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return cache[kind + level] = g;
}
export const bodyGeometry = (kind, level) => cache[kind + level] ??= { human, alien, robot }[kind](level);

/** Makes a posable character. gun is any object to hold, with its grip near the origin and pointing along -z. */
export function createBody(kind, level, { team = 0x3f7fe0, env = null, bump = null, gun = null } = {}) {
  const root = new THREE.Group(), geo = bodyGeometry(kind, level), mat = material(kind, level, team, env, bump);
  const bones = BONES.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; root.add(b); return b; });
  const body = new THREE.SkinnedMesh(geo, mat.m); body.frustumCulled = false; root.add(body);
  body.bind(new THREE.Skeleton(bones, BONES.map(b => REST[b].clone().invert())), new THREE.Matrix4());
  if (gun) root.add(gun);
  const set = (b, m) => bones[id(b)].matrix.copy(m), M = new THREE.Matrix4(), E = new THREE.Euler();
  const turn = (b, x, y, z, rx, ry = 0, rz = 0) => set(b, M.makeRotationFromEuler(E.set(rx, ry, rz)).setPosition(x, y, z));
  const joint = (a, c, l1, l2, pole) => {
    const d = V(0, 0, 0).subVectors(c, a), len = Math.min(d.length(), (l1 + l2) * 0.997); d.normalize(); c.copy(a).addScaledVector(d, len);
    const k = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - k * k)), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(); return a.clone().addScaledVector(d, k).addScaledVector(p, h);
  };
  function pose(t, run = 0, crouch = 0) {
    const ph = t * 10.5, sn = Math.sin(ph), breathe = Math.sin(t * 1.9) * 0.005 * (1 - run), hipY = 0.93 - crouch * 0.36 - run * 0.045 + run * Math.abs(sn) * 0.045, lean = run * 0.17 + crouch * 0.14, twist = -sn * 0.13 * run;
    turn('hips', 0, hipY + 0.02, 0, -lean * 0.4, sn * 0.17 * run); turn('chest', 0, hipY + 0.33 + breathe, -lean * 0.2, -lean, twist); const neck = V(0, hipY + 0.565 + breathe, -lean * 0.42); turn('head', neck.x, neck.y, neck.z, -lean * 0.15 - 0.02, 0);
    for (const [s, k, i] of [['L', -1, 0], ['R', 1, 1]]) {
      const p = ph + i * Math.PI, swing = Math.cos(p), lift = Math.max(0, -Math.sin(p)), hip = V(k * 0.095, hipY, 0), foot = V(k * (0.1 + 0.055 * (1 - run)), 0.09 + run * lift * 0.3, run * swing * 0.36 + (1 - run) * (k * 0.11 + 0.01) + run * lift * 0.1);
      const knee = joint(hip, foot, TH, SH, V(k * 0.16, 0, -1)); set('thigh' + s, frame(hip, knee, F)); set('shin' + s, frame(knee, foot, F)); turn('foot' + s, foot.x, foot.y, foot.z, run * (lift * -0.95 + (swing < 0 ? -swing * 0.28 : 0)), (1 - run) * k * -0.18);
    }
    const gx = 0.085 + sn * 0.018 * run, gy = hipY + 0.415 + breathe + run * Math.abs(sn) * 0.012, gz = -0.33 - lean * 0.2; if (gun) { gun.position.set(gx, gy, gz); gun.rotation.set(-0.015, 0.07, 0); }
    const grips = { R: V(gx + 0.006, gy - 0.075, gz + 0.16), L: V(gx - 0.022, gy - 0.055, gz - 0.15) };
    for (const [s, k] of [['L', -1], ['R', 1]]) {
      const sh = V(k * 0.188, 0.17, 0.005).applyMatrix4(M.makeRotationFromEuler(E.set(-lean, twist, 0)).setPosition(0, hipY + 0.33 + breathe, -lean * 0.2)), grip = grips[s], aim = s === 'R' ? V(-0.25, 0.35, -1) : V(0.55, 0.55, -1), wrist = grip.clone().addScaledVector(aim.normalize(), -0.07);
      const elbow = joint(sh, wrist, UA, FA, V(k * 0.8, -0.85, 0.3)), front = s === 'R' ? V(-0.9, 0.2, -0.2) : V(0.2, 1, 0.2); set('arm' + s, frame(sh, elbow, F)); set('fore' + s, frame(elbow, wrist, front)); set('hand' + s, frame(wrist, wrist.clone().add(aim), front));
    }
    mat.uPulse.value = 0.85 + 0.15 * Math.sin(t * 3);
    for (const b of bones) b.matrixWorldNeedsUpdate = true;
  }
  pose(0, 0, 0);
  return { root, body, pose, triangles: geo.index.count / 3, setTeam: c => mat.uTeam.value.set(c) };
}
/** Fine grain for skin and cloth, used only by the high level. */
export function grain() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), d = g.createImageData(S, S); let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < S * S; i++) { const x = i % S, y = i / S | 0, v = 128 + (rnd() - 0.5) * 70 + 26 * Math.sin(x * Math.PI / 2) * Math.sin(y * Math.PI / 2); d.data.set([v, v, v, 255], i * 4); }
  g.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
