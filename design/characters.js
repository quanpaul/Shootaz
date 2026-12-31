// Character concepts. Each body is a set of rounded parts strung between joints, and the arms and legs are solved every frame,
// so running, crouching and holding any gun need no animation files. Front is -z, 1.8 m tall, matching the game's hit areas.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0), dir = V(0, 0, 0), mid = V(0, 0, 0);
export const STYLES = {
  operator: { cloth: 0x4b5240, skin: 0xc68f6c, gear: 0x2b2f36, boot: 0x241f1c, thigh: 0.088, shin: 0.064, arm: 0.058, fore: 0.047, hand: 0.05, foot: [0.1, 0.09, 0.26], head: 0.115, chest: [0.4, 0.46, 0.24], hips: [0.32, 0.2, 0.21] },
  runner: { cloth: 0x23262e, skin: 0x23262e, gear: 0xe9ebee, boot: 0xe9ebee, thigh: 0.076, shin: 0.055, arm: 0.049, fore: 0.041, hand: 0.045, foot: [0.09, 0.08, 0.25], head: 0.118, chest: [0.36, 0.44, 0.21], hips: [0.28, 0.18, 0.18] },
  toon: { cloth: 0x3a4152, skin: 0xe0a47c, gear: 0xf3ead7, boot: 0xf3ead7, thigh: 0.098, shin: 0.086, arm: 0.068, fore: 0.07, hand: 0.078, foot: [0.15, 0.13, 0.3], head: 0.17, chest: [0.44, 0.44, 0.31], hips: [0.36, 0.2, 0.27] },
};

export function createCharacter(kind, team, gunParts) {
  const s = STYLES[kind], root = new THREE.Group(), teamMat = new THREE.MeshLambertMaterial({ color: team });
  const mats = {}, mat = c => mats[c] ??= new THREE.MeshLambertMaterial({ color: c });
  const glow = new THREE.MeshBasicMaterial({ color: team });
  const mesh = (geo, m, parent = root, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); parent.add(o); return o; };
  const slab = (w, h, d, r = 0.03) => new RoundedBoxGeometry(w, h, d, 2, r);
  const ball = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
  // a limb piece that tapers from one joint to the next
  const limb = (r0, r1, len, m) => {
    const g = new THREE.Group(), pts = [];
    for (let i = 0; i <= 4; i++) { const a = i / 4 * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r1, -len / 2 - Math.cos(a) * r1)); }
    pts.push(new THREE.Vector2((r0 + r1) * 0.54, len * 0.12));
    for (let i = 0; i <= 4; i++) { const a = i / 4 * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r0, len / 2 + Math.sin(a) * r0)); }
    mesh(new THREE.LatheGeometry(pts, 10), m, g); root.add(g); return g;
  };
  const UA = 0.28, FA = 0.26, TH = 0.43, SH = 0.43;
  const sleeve = kind === 'toon' ? teamMat : mat(s.cloth);
  const waist = limb(s.chest[2] * 0.52, s.hips[2] * 0.52, 0.2, mat(s.cloth)); waist.children[0].scale.x = 1.3;
  const legs = [0, 1].map(() => ({ a: limb(s.thigh, s.shin * 1.1, TH, mat(s.cloth)), b: limb(s.shin * 1.12, s.shin * 0.8, SH, mat(s.cloth)), foot: new THREE.Group() }));
  const arms = [0, 1].map(() => ({ a: limb(s.arm * 1.12, s.fore * 1.05, UA, sleeve), b: limb(s.fore * 1.1, s.fore * 0.85, FA, kind === 'operator' ? mat(s.skin) : mat(s.cloth)), hand: mesh(slab(s.hand * 1.7, s.hand * 1.5, s.hand * 2.1, s.hand * 0.6), mat(kind === 'toon' ? s.gear : s.gear)) }));
  for (const l of legs) { root.add(l.foot); mesh(slab(...s.foot, 0.035), mat(s.boot), l.foot, 0, s.foot[1] / 2 - 0.055, -0.055); }
  const torso = new THREE.Group(), hips = new THREE.Group(), head = new THREE.Group(); root.add(torso, hips, head);
  mesh(slab(...s.hips, 0.07), mat(s.cloth), hips);

  if (kind === 'operator') {
    mesh(slab(...s.chest, 0.09), mat(s.cloth), torso);
    mesh(slab(0.37, 0.36, 0.31, 0.05), teamMat, torso, 0, 0.0, 0);                                  // vest in team colour
    for (const x of [-0.11, 0, 0.11]) mesh(slab(0.09, 0.12, 0.05, 0.015), mat(s.gear), torso, x, -0.1, -0.17); // pouches
    mesh(slab(0.24, 0.3, 0.12, 0.03), mat(s.gear), torso, 0, 0.03, 0.2);                              // pack
    for (const x of [-0.13, 0.13]) mesh(slab(0.06, 0.1, 0.3, 0.02), mat(s.gear), torso, x, 0.19, 0);  // straps
    mesh(slab(0.34, 0.06, 0.24, 0.02), mat(s.gear), hips, 0, 0.06, 0);                                 // belt
    mesh(slab(0.07, 0.14, 0.12, 0.02), mat(s.gear), hips, 0.18, -0.08, 0);                             // holster
    mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10), mat(s.skin), head, 0, -0.13, 0.01);
    mesh(ball(s.head), mat(s.skin), head).scale.set(0.86, 1.08, 0.98);
    mesh(slab(0.17, 0.1, 0.1, 0.04), mat(s.gear), head, 0, -0.055, -0.07);                             // face cover
    mesh(new THREE.SphereGeometry(0.142, 16, 8, 0, 7, 0, 1.75), teamMat, head, 0, 0.012, 0.012).scale.set(0.95, 1, 1.08); // helmet
    mesh(slab(0.2, 0.065, 0.06, 0.025), mat(0x11151c), head, 0, 0.028, -0.105);                          // goggles
    for (const x of [-0.13, 0.13]) mesh(slab(0.04, 0.09, 0.08, 0.018), mat(s.gear), head, x, -0.02, 0.01);
    for (const l of legs) mesh(slab(0.13, 0.13, 0.07, 0.025), mat(s.gear), l.b.children[0], 0, 0.2, -0.05);   // knee pads
  } else if (kind === 'runner') {
    mesh(slab(...s.chest, 0.09), mat(s.cloth), torso);
    mesh(slab(0.33, 0.22, 0.25, 0.07), mat(s.gear), torso, 0, 0.09, 0);                                // chest shell
    mesh(slab(0.2, 0.14, 0.24, 0.05), mat(s.gear), torso, 0, -0.1, 0);
    mesh(slab(0.05, 0.2, 0.02, 0.009), glow, torso, 0, 0.08, -0.125);                                    // light strip
    mesh(slab(0.16, 0.3, 0.07, 0.03), teamMat, torso, 0, 0.04, 0.13);
    for (const l of arms) { mesh(ball(0.085, 12, 8), teamMat, l.a, 0, 0.13, 0).scale.set(1, 0.8, 1); mesh(slab(0.1, 0.17, 0.1, 0.035), mat(s.gear), l.b, 0, 0.0, 0); }
    for (const l of legs) { mesh(slab(0.13, 0.24, 0.12, 0.045), mat(s.gear), l.b, 0, 0, -0.012); mesh(slab(0.14, 0.2, 0.13, 0.05), teamMat, l.a, 0, 0.04, -0.02); }
    mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.1, 10), mat(s.cloth), head, 0, -0.13, 0.01);
    mesh(ball(0.135, 18, 12), mat(s.gear), head).scale.set(0.88, 1.05, 1.04);
    const visor = mesh(new THREE.SphereGeometry(0.139, 18, 8, Math.PI * 1.08, Math.PI * 0.84, 1.12, 0.78), glow, head); visor.scale.set(0.89, 1.05, 1.05);
    mesh(slab(0.035, 0.05, 0.22, 0.015), teamMat, head, 0, 0.135, 0.02);                                 // crest
  } else {
    mesh(slab(...s.chest, 0.14), teamMat, torso);                                                        // big jacket
    mesh(slab(0.12, 0.38, 0.32, 0.04), mat(s.gear), torso, 0, -0.02, -0.005);                            // open front
    mesh(new THREE.TorusGeometry(0.14, 0.05, 8, 16), mat(s.gear), torso, 0, 0.22, 0).rotation.x = Math.PI / 2; // collar
    mesh(slab(0.26, 0.3, 0.14, 0.06), mat(s.cloth), torso, 0, 0.02, 0.2);
    mesh(ball(s.head, 18, 12), mat(s.skin), head).scale.set(1, 0.98, 0.98);
    mesh(new THREE.SphereGeometry(0.182, 18, 8, 0, 7, 0, 1.42), teamMat, head, 0, 0.02, 0.008);           // cap
    mesh(slab(0.27, 0.03, 0.17, 0.014), teamMat, head, 0, 0.05, -0.2);
    for (const x of [-0.062, 0.062]) mesh(slab(0.042, 0.075, 0.03, 0.014), mat(0x1b1d24), head, x, -0.015, -0.157);
    for (const x of [-0.175, 0.175]) mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 14), mat(s.gear), head, x, 0.0, 0.01).rotation.z = Math.PI / 2; // headphones
    for (const l of arms) mesh(new THREE.TorusGeometry(0.068, 0.026, 8, 14), mat(s.gear), l.b, 0, -0.1, 0).rotation.x = Math.PI / 2;
  }
  const gun = new THREE.Group(); root.add(gun);
  for (const [w, h, l, c, x, y, z] of gunParts) mesh(slab(w, h, l, Math.min(w, h, l) * 0.22), mat(c), gun, x, y, z);
  gun.scale.setScalar(1.12);

  const lay = (g, a, b, front) => { // stretch a limb piece from b (bottom) to a (top), keeping its front forward
    mid.addVectors(a, b).multiplyScalar(0.5); g.position.copy(mid);
    dir.subVectors(a, b).normalize();
    const z = front.clone().addScaledVector(dir, -front.dot(dir)).normalize().negate(), x = V(0, 0, 0).crossVectors(dir, z);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, dir, z));
  };
  const joint = (a, c, l1, l2, pole) => { // where the elbow or knee goes
    const d = V(0, 0, 0).subVectors(c, a), len = Math.min(d.length(), l1 + l2 - 0.004); d.normalize(); c.copy(a).addScaledVector(d, len);
    const k = (l1 * l1 - l2 * l2 + len * len) / (2 * len), h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
    const p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
    return V(0, 0, 0).copy(a).addScaledVector(d, k).addScaledVector(p, h);
  };
  const F = V(0, 0, -1);
  function pose(t, run, crouch = 0) {
    const ph = t * 10.5, bounce = run * Math.abs(Math.sin(ph)) * 0.045, breathe = Math.sin(t * 2) * 0.006;
    const hipY = 0.9 - crouch * 0.34 - run * 0.04 + bounce, lean = run * 0.16 + crouch * 0.12;
    hips.position.set(0, hipY + 0.02, 0); hips.rotation.set(-lean * 0.5, Math.sin(ph) * 0.16 * run, 0);
    torso.position.set(0, hipY + 0.33 + breathe, -lean * 0.28); torso.rotation.set(-lean, -Math.sin(ph) * 0.12 * run, 0);
    head.position.set(0, hipY + (kind === 'toon' ? 0.73 : 0.705) + breathe, -lean * 0.62 - 0.02); head.rotation.set(-lean * 0.2, 0, 0);
    lay(waist, V(0, hipY + 0.24, -lean * 0.2), V(0, hipY + 0.04, 0), F);
    legs.forEach((l, i) => {
      const side = i ? 1 : -1, p = ph + i * Math.PI, swing = Math.cos(p), lift = Math.max(0, -Math.sin(p));
      const hip = V(side * s.hips[0] * 0.3, hipY - 0.03, 0);
      const foot = V(side * (0.1 + 0.05 * (1 - run)), 0.085 + run * lift * 0.3, run * swing * 0.36 + (1 - run) * side * 0.09 + run * lift * 0.1);
      const knee = joint(hip, foot, TH, SH, F);
      lay(l.a, hip, knee, F); lay(l.b, knee, foot, F);
      l.foot.position.copy(foot); l.foot.rotation.x = run * (lift * -0.9 + (swing < 0 ? 0.25 * -swing : 0));
    });
    const sway = Math.sin(ph) * 0.02 * run;
    gun.position.set(0.1 + sway, hipY + 0.42 + bounce * 0.4 + breathe, -0.34 - lean * 0.2); gun.rotation.set(-0.02, 0.06, 0);
    const at = (x, y, z) => gun.localToWorld(V(x, y, z)).applyMatrix4(root.matrixWorld.clone().invert());
    root.updateWorldMatrix(true, true);
    const w = s.chest[0] * 0.5 + 0.005, hold = [at(-0.02, -0.07, -0.13), at(0.0, -0.1, 0.13)];
    arms.forEach((l, i) => {
      const side = i ? 1 : -1, sh = V(side * w, hipY + 0.48 + breathe, -lean * 0.45), hand = hold[i];
      const elbow = joint(sh, hand, UA, FA, V(side * 0.75, -0.8, 0.25));
      lay(l.a, sh, elbow, F); lay(l.b, elbow, hand, F); l.hand.position.copy(hand); l.hand.rotation.set(0.2, side * 0.3, 0);
    });
  }
  if (kind !== 'toon') root.scale.setScalar(1.04);
  let tris = 0; root.traverse(o => { if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  return { root, pose, tris: Math.round(tris), setTeam: c => { teamMat.color.set(c); glow.color.set(c); } };
}
/** Today's block figure, for comparison. */
export function createBlock(team, gunParts) {
  const root = new THREE.Group(), body = new THREE.MeshLambertMaterial({ color: team }), add = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); root.add(o); return o; };
  add(new THREE.BoxGeometry(0.66, 1.45, 0.44), body, 0, 0.725, 0); add(new THREE.BoxGeometry(0.36, 0.37, 0.36), new THREE.MeshLambertMaterial({ color: 0xffc933 }), 0, 1.635, 0);
  const gun = new THREE.Group(); gun.position.set(0.27, 1.15, -0.32); gun.scale.setScalar(1.15); root.add(gun);
  for (const [w, h, l, c, x, y, z] of gunParts) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), new THREE.MeshLambertMaterial({ color: c })); o.position.set(x, y, z); gun.add(o); }
  return { root, pose() {}, tris: 24 + gunParts.length * 12, setTeam: c => body.color.set(c) };
}
