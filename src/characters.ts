// The playable characters: loading their bodies, and moving them. Each is one skinned mesh, so one draw call,
// and there are no animation files: legs and arms are placed every frame from what the player is doing.
import * as THREE from 'three';
import { BONES, FA, R, REST, SH, TH, UA } from './rig.js';
import { robot } from './robot.js';
import humanLow from './bodies/human-low.bin?inline';
import humanMedium from './bodies/human-medium.bin?inline';
import humanHigh from './bodies/human-high.bin?inline';
import alienLow from './bodies/alien-low.bin?inline';
import alienMedium from './bodies/alien-medium.bin?inline';
import alienHigh from './bodies/alien-high.bin?inline';

export type Kind = 'human' | 'robot' | 'alien';
export type Level = 'low' | 'medium' | 'high';
export const KINDS: Kind[] = ['human', 'robot', 'alien'];
const SAVED = { human: { low: humanLow, medium: humanMedium, high: humanHigh }, alien: { low: alienLow, medium: alienMedium, high: alienHigh } };

// ---------------------------------------------------------------- loading
const ready = new Map<string, THREE.BufferGeometry>(), loading = new Map<string, Promise<void>>();
export function loadBody(kind: Kind, level: Level) {
  const key = kind + level;
  if (!loading.has(key)) loading.set(key, (async () => {
    if (kind === 'robot') { await new Promise(r => setTimeout(r)); ready.set(key, robot(level)); return; }
    const text = atob(SAVED[kind][level].split(',')[1]), zipped = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) zipped[i] = text.charCodeAt(i);
    ready.set(key, unpack(await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()));
  })());
  return loading.get(key)!;
}
function unpack(buf: ArrayBuffer) {
  let o = 0;
  const take = <T>(T: { new(b: ArrayBuffer): T; BYTES_PER_ELEMENT: number }, n: number): T => { const l = n * T.BYTES_PER_ELEMENT; o += l; return new T(buf.slice(o - l, o)); };
  const [n, m] = take(Uint32Array, 2), g = new THREE.BufferGeometry();
  const f = (a: ArrayLike<number>, k: number, fn: (v: number) => number) => new THREE.BufferAttribute(Float32Array.from(a, fn), k);
  const pos = f(take(Uint16Array, n * 3), 3, v => v / 65535 * 3 - 1), nor = f(take(Int16Array, n * 3), 3, v => v / 32767);
  g.setAttribute('position', pos); g.setAttribute('normal', nor);
  g.setAttribute('color', f(take(Uint8Array, n * 3), 3, v => (v / 255) ** 2));
  g.setAttribute('surf', new THREE.BufferAttribute(take(Uint8Array, n * 3), 3, true));
  g.setAttribute('glow', f(take(Uint8Array, n * 3), 3, v => v / 255 * 2));
  const weight = f(take(Uint8Array, n * 4), 4, v => v / 255), w = weight.array;
  for (let i = 0; i < w.length; i += 4) { const s = w[i] + w[i + 1] + w[i + 2] + w[i + 3]; for (let q = 0; q < 4; q++) w[i + q] /= s; }
  g.setAttribute('skinWeight', weight); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(take(Uint8Array, n * 4), 4));
  const d = new Uint8Array(buf, o), ix = new Uint32Array(m);
  for (let i = 0, p = 0, last = 0; i < m; i++) { let v = 0, sh = 0, b; do { b = d[p++]; v |= (b & 127) << sh; sh += 7; } while (b & 128); last += v & 1 ? -(v + 1) / 2 : v / 2; ix[i] = last; }
  g.setIndex(new THREE.BufferAttribute(ix, 1));
  const uv = new Float32Array(n * 2), P = pos.array, N = nor.array; // fine grain is projected from whichever side a point faces
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], ax = Math.abs(N[i * 3]), ay = Math.abs(N[i * 3 + 1]), az = Math.abs(N[i * 3 + 2]), side = ax > az && ax > ay, top = !side && ay > az;
    uv[i * 2] = (side ? z : x) * 7; uv[i * 2 + 1] = (top ? z : y) * 7;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// ---------------------------------------------------------------- materials
let env: THREE.Texture | null = null, bump: THREE.Texture | null = null;
export const setReflections = (t: THREE.Texture) => { env = t; };
function grain() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!, d = g.createImageData(S, S);
  let s = 5; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < S * S; i++) { const v = 128 + (rnd() - 0.5) * 70 + 26 * Math.sin((i % S) * Math.PI / 2) * Math.sin((i / S | 0) * Math.PI / 2); d.data.set([v, v, v, 255], i * 4); }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}
type Uniforms = { uTeam: { value: THREE.Color }; uFlash: { value: THREE.Vector4 } };
function material(kind: Kind, level: Level, u: Uniforms) {
  const o = { vertexColors: true }, pbr = { ...o, envMap: env, roughness: 1, metalness: 1 };
  const m = level === 'low' ? new THREE.MeshLambertMaterial(o)
    : level === 'medium' ? new THREE.MeshStandardMaterial({ ...pbr, envMapIntensity: 0.55 })
    : new THREE.MeshPhysicalMaterial({
      ...pbr, envMapIntensity: 0.6, clearcoat: kind === 'robot' ? 0.55 : 0, clearcoatRoughness: 0.25, iridescence: kind === 'alien' ? 0.55 : 0, iridescenceIOR: 1.5,
      sheen: kind === 'human' ? 0.25 : 0, sheenRoughness: 0.7, bumpMap: kind === 'robot' ? null : (bump ??= grain()), bumpScale: kind === 'human' ? 1.6 : 0.7,
    });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = 'attribute vec3 surf; attribute vec3 glow; varying vec3 vSurf; varying vec3 vGlow;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSurf = surf; vGlow = glow;');
    s.fragmentShader = 'varying vec3 vSurf; varying vec3 vGlow; uniform vec3 uTeam; uniform vec4 uFlash;\n' + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>\n${level === 'low' ? ' diffuseColor.rgb *= 1.35;' : ''} diffuseColor.rgb *= mix(vec3(1.0), uTeam, vSurf.z);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vGlow;')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, uFlash.rgb, uFlash.a);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'body' + level;
  return m;
}

// ---------------------------------------------------------------- moving
/** What a body is doing. Directions are relative to where the player looks: ahead is forward, right is right. */
export interface Move { ahead: number; right: number; crouch: number; slide: number; air: number; lean: number; pitch: number; phase: number; time: number; tuck: number; kick: number; kickX: number; kickZ: number; } // tuck: knees up in a double jump. kick: feet planted on a wall that way
export const still = (): Move => ({ ahead: 0, right: 0, crouch: 0, slide: 0, air: 0, lean: 0, pitch: 0, phase: 0, time: 0, tuck: 0, kick: 0, kickX: 0, kickZ: 0 });

// scratch vectors handed out in a ring, so posing eight people every frame leaves no litter for the browser to clean up
const ring = Array.from({ length: 256 }, () => new THREE.Vector3()); let ri = 0;
const V = (x = 0, y = 0, z = 0) => ring[ri++ & 255].set(x, y, z);
const ID = Object.fromEntries(BONES.map((b, i) => [b, i])), FRONT = new THREE.Vector3(0, 0, -1), E = new THREE.Euler(0, 0, 0, 'YXZ'), M1 = new THREE.Matrix4(), M2 = new THREE.Matrix4();
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Frame of a limb: starts at its upper joint, y points back up the limb, -z towards "front". */
function frame(out: THREE.Matrix4, top: THREE.Vector3, bottom: THREE.Vector3, front: THREE.Vector3) {
  const y = V().subVectors(top, bottom).normalize(), z = V().copy(front).addScaledVector(y, -front.dot(y)).normalize().negate();
  return out.makeBasis(V().crossVectors(y, z), y, z).setPosition(top);
}
/** Two bones reaching from a towards c. Pulls c in if it is too far, and returns the joint in between. */
function joint(a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3) {
  const d = V().subVectors(c, a), len = Math.max(0.12, Math.min(d.length(), (l1 + l2) * 0.997));
  d.normalize(); c.copy(a).addScaledVector(d, len);
  const k = Math.max(-l1, Math.min(l1, (l1 * l1 - l2 * l2 + len * len) / (2 * len))), h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
  const p = V().copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
  return V().copy(a).addScaledVector(d, k).addScaledVector(p, h);
}

export class Body {
  root = new THREE.Group();
  gun: THREE.Mesh | null = null;
  gunScale = 1.15;
  private bones = BONES.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; this.root.add(b); return b; });
  private skeleton = new THREE.Skeleton(this.bones, BONES.map(b => REST[b].clone().invert()));
  private meshes = new Map<string, THREE.SkinnedMesh>();
  private shown: THREE.SkinnedMesh | null = null;
  private u: Uniforms = { uTeam: { value: new THREE.Color(0x3f7fe0) }, uFlash: { value: new THREE.Vector4(0, 0, 0, 0) } };

  setTeam(c: number) { this.u.uTeam.value.set(c); }
  /** Tints the whole body for a moment; strength 0 turns it off. */
  flash(c: THREE.Color, strength: number) { this.u.uFlash.value.set(c.r, c.g, c.b, strength); }
  /** Switches character. Shows nothing until that body has loaded, or keeps the last one. */
  wear(kind: Kind, level: Level) {
    const key = kind + level;
    let m = this.meshes.get(key);
    if (!m) {
      const geo = ready.get(key); if (!geo) { loadBody(kind, level); return; }
      m = new THREE.SkinnedMesh(geo, material(kind, level, this.u));
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.5); // roomy enough for any pose, so nobody blinks out at the screen edge
      m.bind(this.skeleton, new THREE.Matrix4()); this.root.add(m); this.meshes.set(key, m);
    }
    if (m === this.shown) return;
    if (this.shown) this.shown.visible = false;
    m.visible = true; this.shown = m;
  }
  private ghost: THREE.SkinnedMesh | null = null;
  /** Shows the body through walls, strength 0 to 1. Uses the simplest body, since only the outline is seen. */
  xray(kind: Kind, strength: number) {
    const geo = ready.get(kind + 'low');
    if (strength <= 0 || !geo) { if (this.ghost) this.ghost.visible = false; return; }
    if (!this.ghost) {
      this.ghost = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xff3b4e, transparent: true, depthTest: false, depthWrite: false, fog: false }));
      this.ghost.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.5); this.ghost.renderOrder = 5;
      this.ghost.bind(this.skeleton, new THREE.Matrix4()); this.root.add(this.ghost);
    }
    this.ghost.geometry = geo; this.ghost.visible = true; (this.ghost.material as THREE.MeshBasicMaterial).opacity = 0.6 * strength;
  }
  private at(b: string) { return this.bones[ID[b]].matrix; }

  pose(m: Move, muzzle = -0.5) {
    const speed = Math.hypot(m.ahead, m.right), run = Math.min(1, speed / 5) * (1 - m.slide) * (1 - m.air), low = Math.max(m.crouch, m.slide), idle = 1 - Math.min(1, speed / 1.5);
    const fx = speed > 0.1 ? m.right / speed : 0, fz = speed > 0.1 ? -m.ahead / speed : 0; // where the feet travel
    const sn = Math.sin(m.phase), bob = Math.abs(Math.cos(m.phase)) * 0.045 * run * (1 - low), breathe = Math.sin(m.time * 1.9) * 0.005 * idle, out = m.lean;
    // The head always sits where shots at it count: 15 cm under the player's height, and out to the side when leaning.
    const neck = V(out, mix(1.495, 0.79, low) + breathe - bob * 0.3, mix(mix(-0.03 - 0.05 * run * Math.max(0, -fz), -0.13, m.crouch), 0.1, m.slide));
    const hip = V(out * 0.5, mix(mix(0.93 - run * 0.05 + bob, 0.36, m.crouch), 0.26, m.slide), mix(mix(0, 0.17, m.crouch), 0.02, m.slide));
    hip.x += m.kickX * 0.16 * m.kick; hip.z += m.kickZ * 0.16 * m.kick; hip.y += m.tuck * 0.05;
    const spine = V().subVectors(neck, hip), stretch = spine.length() / 0.57; spine.normalize();
    // hips turn towards a sideways run, the chest keeps facing the target
    const turn = -fx * 0.55 * (fz > 0.3 ? -1 : 1) * run + m.slide * 0.25, twist = -sn * 0.11 * run;
    const face = (yaw: number) => V(-Math.sin(yaw), 0, -Math.cos(yaw)), below = (p: THREE.Vector3, d: THREE.Vector3) => V().copy(p).addScaledVector(d, -1);
    frame(this.at('hips'), V().copy(hip).addScaledVector(spine, 0.02), hip, face(turn + sn * 0.13 * run));
    const upper = V().copy(spine).addScaledVector(FRONT, m.crouch * 0.28 + m.pitch * -0.18).normalize(), chestAt = V().copy(hip).addScaledVector(spine, 0.33 * stretch), chest = this.at('chest');
    frame(chest, chestAt, below(chestAt, upper), face(turn * 0.25 + twist));
    this.at('head').makeRotationFromEuler(E.set(m.pitch * 0.75 - 0.03, 0, -out * 0.35)).setPosition(neck);

    for (let i = 0; i < 2; i++) {
      const s = i ? 'R' : 'L', k = i ? 1 : -1, p = m.phase + i * Math.PI, swing = Math.cos(p), lift = Math.max(0, -Math.sin(p)), stride = Math.min(0.42, 0.1 + speed * 0.045);
      const h = V(k * 0.095 * Math.cos(turn), 0, -k * 0.095 * Math.sin(turn)).add(hip);
      // on the ground a foot slides back under the body, then lifts and swings forward again
      const reach = -swing * stride * (1 - m.slide), foot = V(
        out * (k * out > 0 ? 0.68 : 0.12) + k * mix(0.15, 0.09, run) - fx * reach, 0.09 + lift * 0.27 * run * (1 - low * 0.55), k * 0.11 * idle * (1 - low) - fz * reach + lift * 0.06 * run);
      if (m.crouch > 0) foot.lerp(V(foot.x, foot.y + (i ? 0.05 : 0), foot.z + (i ? 0.33 : -0.24)), m.crouch * mix(0.55, 1, idle));
      if (m.slide > 0) foot.lerp(i ? V(0.2, 0.11, -0.3) : V(-0.12, 0.13, -0.78), m.slide);
      if (m.air > 0) foot.lerp(i ? V(out * 0.7 + 0.12, hip.y - 0.66, 0.3) : V(out * 0.7 - 0.12, hip.y - 0.55, -0.16), m.air);
      if (m.tuck > 0) foot.lerp(V(k * 0.13, hip.y - (i ? 0.3 : 0.4), i ? 0.12 : -0.14), m.tuck);
      if (m.kick > 0) foot.lerp(V(hip.x + m.kickX * (i ? 0.72 : 0.6) + k * 0.1 * Math.abs(m.kickZ), hip.y - (i ? 0.16 : 0.46), hip.z + m.kickZ * (i ? 0.72 : 0.6) + k * 0.1 * Math.abs(m.kickX)), m.kick);
      const kneel = m.crouch * idle * i, pole = V(k * (0.16 + low * 0.25), m.slide * 0.8 - kneel * 0.6 + m.tuck * 0.5 + m.kick * 1.2, -1), knee = joint(h, foot, TH, SH, pole), toe = face(turn - k * 0.16 * idle);
      frame(this.at('thigh' + s), h, knee, toe); frame(this.at('shin' + s), knee, foot, toe);
      const tip = run * (lift * -0.95 + (swing > 0 ? 0 : swing * -0.1)) - m.air * 0.6 - kneel * 0.9 + m.slide * (i ? 0 : 0.7);
      this.at('foot' + s).makeRotationFromEuler(E.set(tip, turn - k * 0.16 * idle, 0)).setPosition(foot);
    }

    // the gun swings around the shoulders to point where they look; both hands go to it
    const pivot = V(0, 0.17, 0).applyMatrix4(chest), aim = M1.makeRotationFromEuler(E.set(m.pitch, 0, 0)).setPosition(pivot);
    const hold = M2.makeRotationFromEuler(E.set(m.pitch - 0.01, 0.06, -out * 0.3)).setPosition(V(0.09 + sn * 0.014 * run, -0.075 + bob * 0.25, -0.34).applyMatrix4(aim)), q = this.gunScale;
    if (this.gun) { this.gun.matrixAutoUpdate = false; this.gun.matrix.copy(hold).scale(V(q, q, q)); this.gun.matrixWorldNeedsUpdate = true; }
    const fwd = V(0, Math.sin(m.pitch), -Math.cos(m.pitch));
    for (let i = 0; i < 2; i++) {
      const s = i ? 'R' : 'L', k = i ? 1 : -1, sh = V(k * R.shoulder.x, 0.17, 0.005).applyMatrix4(chest);
      const grip = (i ? V(0.006, -0.08, 0.16) : V(-0.022, -0.055, Math.max(-0.2, muzzle * q + 0.12))).applyMatrix4(hold);
      const reach = (i ? V(-0.25, 0.35, 0) : V(0.55, 0.55, 0)).add(fwd).normalize(), wrist = V().copy(grip).addScaledVector(reach, -0.07);
      const elbow = joint(sh, wrist, UA, FA, V(k * 0.8, -0.85, 0.3)), palm = i ? V(-0.9, 0.2, -0.2) : V(0.2, 1, 0.2);
      frame(this.at('arm' + s), sh, elbow, FRONT); frame(this.at('fore' + s), elbow, wrist, palm); frame(this.at('hand' + s), wrist, V().copy(wrist).add(reach), palm);
    }
    for (const b of this.bones) b.matrixWorldNeedsUpdate = true;
  }
}
