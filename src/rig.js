// The skeleton every character shares: joint positions at rest (right side), bone names and each bone's rest frame. Front is -z.
import * as THREE from 'three';
const V = (x, y, z) => new THREE.Vector3(x, y, z), F = V(0, 0, -1);
export const R = { // rest pose, right side (+x); arms hang out at an angle so they can be sculpted apart from the body
  hip: V(0.095, 0.95, 0), knee: V(0.108, 0.51, -0.012), ankle: V(0.112, 0.09, 0.022), toe: V(0.12, 0.03, -0.15),
  shoulder: V(0.188, 1.45, 0.005), elbow: V(0.33, 1.21, 0.012), wrist: V(0.455, 0.985, -0.012), finger: V(0.505, 0.89, -0.02),
};
export const side = (v, s) => V(v.x * s, v.y, v.z);
export const BONES = ['hips', 'chest', 'head', ...['L', 'R'].flatMap(s => ['thigh', 'shin', 'foot', 'arm', 'fore', 'hand'].map(b => b + s))];
const id = b => BONES.indexOf(b);
export const TH = R.hip.distanceTo(R.knee), SH = R.knee.distanceTo(R.ankle), UA = R.shoulder.distanceTo(R.elbow), FA = R.elbow.distanceTo(R.wrist);
// frame of a limb: origin at its upper joint, y pointing back up the limb, -z towards "front"
export function frame(top, bottom, front, out = new THREE.Matrix4()) {
  const y = V(0, 0, 0).subVectors(top, bottom).normalize(), z = front.clone().addScaledVector(y, -front.dot(y)).normalize().negate();
  return out.makeBasis(V(0, 0, 0).crossVectors(y, z), y, z).setPosition(top);
}
export const REST = {};
REST.hips = new THREE.Matrix4().makeTranslation(0, 0.97, 0); REST.chest = new THREE.Matrix4().makeTranslation(0, 1.28, 0); REST.head = new THREE.Matrix4().makeTranslation(0, 1.52, 0);
for (const [s, k] of [['L', -1], ['R', 1]]) {
  const p = n => side(R[n], k);
  REST['thigh' + s] = frame(p('hip'), p('knee'), F); REST['shin' + s] = frame(p('knee'), p('ankle'), F); REST['foot' + s] = new THREE.Matrix4().makeTranslation(...p('ankle').toArray());
  REST['arm' + s] = frame(p('shoulder'), p('elbow'), F); REST['fore' + s] = frame(p('elbow'), p('wrist'), F); REST['hand' + s] = frame(p('wrist'), p('finger'), F);
}