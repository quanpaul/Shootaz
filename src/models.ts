// Every gun is a handful of coloured boxes merged into one mesh, so any gun is a single draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GunId } from './config';

const D = 0x2b2f36, M = 0x4a515c, L = 0x8d97a5, O = 0xe07a2f, W = 0x8a5a34, B = 0x3fb6e8, R = 0xd8453c, Y = 0xf2c230, P = 0xa04fd8, G = 0x4fae62;
// width, height, length, colour, x, y, z (forward is -z)
type Part = [number, number, number, number, number, number, number];
const grip: Part[] = [[0.05, 0.12, 0.06, D, 0, -0.09, 0.14]];
const stock: Part[] = [[0.06, 0.07, 0.16, D, 0, -0.01, 0.28]];
const sight: Part[] = [[0.008, 0.06, 0.02, D, -0.03, 0.074, 0], [0.008, 0.06, 0.02, D, 0.03, 0.074, 0], [0.068, 0.008, 0.02, D, 0, 0.108, 0]];
const rifle = (accent: number, barrel = 0.26): Part[] => [
  [0.07, 0.09, 0.42, D, 0, 0, 0], [0.04, 0.04, barrel, M, 0, 0.015, -0.2 - barrel / 2], [0.05, 0.16, 0.08, M, 0, -0.11, -0.04],
  [0.074, 0.02, 0.2, accent, 0, -0.01, -0.08], ...grip, ...stock, ...sight];
const scope: Part[] = [[0.05, 0.05, 0.22, D, 0, 0.09, 0], [0.054, 0.054, 0.02, B, 0, 0.09, -0.11]];

const PARTS: Record<GunId, Part[]> = {
  vx9: rifle(O),
  smg: [[0.065, 0.09, 0.3, D, 0, 0, 0.02], [0.035, 0.035, 0.12, M, 0, 0.01, -0.18], [0.04, 0.22, 0.05, M, 0, -0.14, -0.05], [0.07, 0.02, 0.16, R, 0, 0.02, 0], ...grip, ...sight],
  pump: [[0.07, 0.09, 0.32, D, 0, 0, 0.04], [0.045, 0.045, 0.46, M, 0, 0.02, -0.33], [0.065, 0.055, 0.16, W, 0, -0.03, -0.28], [0.06, 0.08, 0.2, W, 0, -0.03, 0.28], ...grip, ...sight],
  nail: [[0.08, 0.11, 0.3, Y, 0, 0, 0.02], [0.05, 0.05, 0.12, D, 0, 0, -0.18], [0.03, 0.2, 0.12, L, 0, -0.13, -0.08], [0.084, 0.02, 0.3, D, 0, -0.03, 0.02], ...grip, ...sight],
  kickback: [[0.09, 0.1, 0.24, R, 0, 0, 0.06], [0.05, 0.055, 0.34, M, -0.028, 0.015, -0.22], [0.05, 0.055, 0.34, M, 0.028, 0.015, -0.22], [0.12, 0.07, 0.03, Y, 0, 0.015, -0.38], ...grip, ...sight],
  marksman: [...rifle(G, 0.4), [0.075, 0.05, 0.14, W, 0, -0.02, 0.3]],
  bolt: [[0.065, 0.08, 0.46, W, 0, -0.01, 0.04], [0.032, 0.032, 0.6, M, 0, 0.02, -0.46], [0.06, 0.1, 0.18, W, 0, -0.03, 0.32], [0.08, 0.02, 0.02, L, 0.05, 0.03, 0.12], ...grip, ...scope],
  burst: [...rifle(B, 0.3), [0.02, 0.02, 0.3, L, -0.03, 0.015, -0.32], [0.02, 0.02, 0.3, L, 0.03, 0.015, -0.32]],
  rail: [[0.08, 0.1, 0.4, L, 0, 0, 0.04], [0.02, 0.09, 0.56, D, -0.035, 0.01, -0.4], [0.02, 0.09, 0.56, D, 0.035, 0.01, -0.4], [0.03, 0.03, 0.5, B, 0, 0.01, -0.38], ...grip, ...stock, ...scope],
  lmg: [[0.09, 0.12, 0.48, D, 0, 0, 0], [0.05, 0.05, 0.36, M, 0, 0.02, -0.4], [0.14, 0.14, 0.14, G, -0.03, -0.12, -0.04], [0.02, 0.1, 0.02, L, -0.03, -0.05, -0.5], [0.02, 0.1, 0.02, L, 0.03, -0.05, -0.5], ...grip, ...stock, ...sight],
  sticky: [[0.09, 0.1, 0.3, D, 0, 0, 0.04], [0.11, 0.11, 0.24, M, 0, 0.01, -0.2], [0.115, 0.115, 0.03, R, 0, 0.01, -0.31], [0.13, 0.13, 0.1, G, 0, -0.04, -0.02], ...grip, ...stock],
  arc: [[0.08, 0.1, 0.3, D, 0, 0, 0.04], [0.03, 0.03, 0.26, B, 0, 0.01, -0.22], [0.1, 0.02, 0.02, L, 0, 0.01, -0.16], [0.09, 0.02, 0.02, L, 0, 0.01, -0.22], [0.08, 0.02, 0.02, L, 0, 0.01, -0.28], ...grip, ...sight],
  overheat: [[0.1, 0.12, 0.4, D, 0, 0, 0.02], [0.03, 0.03, 0.4, M, -0.025, 0.035, -0.36], [0.03, 0.03, 0.4, M, 0.025, 0.035, -0.36], [0.03, 0.03, 0.4, M, 0, -0.01, -0.36], [0.09, 0.09, 0.04, O, 0, 0.015, -0.5], [0.105, 0.03, 0.24, O, 0, -0.02, 0], ...grip, ...sight],
  cannon: [[0.055, 0.09, 0.2, L, 0, 0.01, 0], [0.045, 0.05, 0.26, L, 0, 0.03, -0.2], [0.075, 0.075, 0.08, M, 0, 0, -0.02], [0.05, 0.14, 0.07, W, 0, -0.1, 0.1], ...sight],
  ricochet: [...rifle(P), [0.06, 0.06, 0.04, P, 0, 0.015, -0.46]],
  echo: [...rifle(B), [0.09, 0.09, 0.03, B, 0, 0.015, -0.3], [0.08, 0.08, 0.03, B, 0, 0.015, -0.38]],
  disc: [[0.07, 0.07, 0.24, D, 0, -0.03, 0.06], [0.16, 0.02, 0.1, M, 0, 0.01, -0.1], ...grip],
};
export const gunParts = (id: GunId) => PARTS[id];
/** How far forward the muzzle flash sits. */
export const muzzleZ = (id: GunId) => Math.min(...PARTS[id].map(p => p[6] - p[2] / 2)) - 0.04;
export const hasDot = (id: GunId) => PARTS[id].includes(sight[0]);

const cache = new Map<GunId, THREE.BufferGeometry>();
export function gunGeometry(id: GunId) {
  let geo = cache.get(id);
  if (!geo) {
    const c = new THREE.Color();
    geo = mergeGeometries(PARTS[id].map(([w, h, l, color, x, y, z]) => {
      const g = new THREE.BoxGeometry(w, h, l).translate(x, y, z);
      c.set(color);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: 24 }, () => [c.r, c.g, c.b]).flat()), 3));
      return g;
    }))!;
    cache.set(id, geo);
  }
  return geo;
}
