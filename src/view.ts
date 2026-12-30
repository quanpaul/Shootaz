import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOXES } from './world';
import { height, type State } from './sim';

function gridTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#aab'; g.lineWidth = 4; g.strokeRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Box with UVs in world metres, so the grid reads at a constant scale (helps judge speed).
function worldBox(w: number, h: number, d: number, color: number) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv, n = geo.attributes.normal;
  const col = new Float32Array(uv.count * 3), c = new THREE.Color(color);
  for (let i = 0; i < uv.count; i++) {
    const sx = Math.abs(n.getX(i)) > 0.5 ? d : w, sy = Math.abs(n.getY(i)) > 0.5 ? d : h;
    uv.setXY(i, uv.getX(i) * sx / 2, uv.getY(i) * sy / 2);
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export function createView(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.autoClear = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fc4e8);
  scene.fog = new THREE.Fog(0x9fc4e8, 50, 120);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  camera.rotation.order = 'YXZ';
  const lights = () => {
    const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(0.5, 1, 0.3);
    return [new THREE.HemisphereLight(0xdfeeff, 0x555044, 1.6), sun];
  };
  scene.add(...lights());

  // The whole level is one mesh: one draw call.
  const grid = gridTexture();
  const geos = BOXES.map(b => {
    const s = [0, 1, 2].map(i => b.max[i] - b.min[i]);
    return worldBox(s[0], s[1], s[2], b.color).translate(b.min[0] + s[0] / 2, b.min[1] + s[1] / 2, b.min[2] + s[2] / 2);
  });
  geos.push(worldBox(60, 1, 70, 0x767d72).translate(0, -0.5, -5));
  const level = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshLambertMaterial({ map: grid, vertexColors: true }));
  level.matrixAutoUpdate = false;
  scene.add(level);

  const lambert = (c: number) => new THREE.MeshLambertMaterial({ color: c });
  const mesh = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o;
  };

  const bodyMat = lambert(0xd8453c), headMat = lambert(0xffc933);
  const bodyGeo = new THREE.BoxGeometry(0.66, 1.45, 0.44), headGeo = new THREE.BoxGeometry(0.36, 0.37, 0.36);
  const targets: THREE.Group[] = [];
  const syncTargets = (s: State, alpha: number) => {
    s.targets.forEach((t, i) => {
      let g = targets[i];
      if (!g) {
        g = new THREE.Group();
        const body = new THREE.Mesh(bodyGeo, bodyMat); body.position.y = 0.725;
        const head = new THREE.Mesh(headGeo, headMat); head.position.y = 1.635;
        g.add(body, head); scene.add(g); targets[i] = g;
      }
      g.position.set(t.px + (t.x - t.px) * alpha, t.y, t.z);
      g.visible = t.dead <= 0 || t.dead > 1.2;
      g.rotation.x = t.dead > 0 ? -(1.5 - t.dead) / 0.3 * 1.5 : 0;
    });
  };

  const botColors = [0x3f7fe0, 0x8b4fd6, 0x2fa56a, 0xd9588f, 0x2bb3c4];
  const dark2 = lambert(0x22252b), shieldFlash = new THREE.MeshBasicMaterial({ color: 0x7fe4ff }), hurtFlash = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const actors: { g: THREE.Group; body: THREE.Mesh; head: THREE.Mesh; mat: THREE.Material; flash: number }[] = [];
  function syncPlayers(s: State, alpha: number, dt: number) {
    for (let i = 1; i < Math.max(s.players.length, actors.length + 1); i++) {
      let a = actors[i - 1];
      const p = s.players[i];
      if (!p) { if (a) a.g.visible = false; continue; }
      if (!a) {
        const mat = lambert(botColors[i - 1]);
        const g = new THREE.Group(); g.rotation.order = 'YXZ';
        const body = new THREE.Mesh(bodyGeo, mat), head = new THREE.Mesh(headGeo, headMat);
        g.add(body, head, mesh(0.09, 0.11, 0.7, dark2, 0.27, 1.15, -0.4)); scene.add(g);
        a = actors[i - 1] = { g, body, head, mat, flash: 0 };
      }
      const h = height(p), k = (h - 0.35) / 1.45;
      a.body.scale.y = k; a.body.position.y = 0.725 * k; a.head.position.y = h - 0.165;
      a.g.children[2].position.y = h - 0.65;
      a.g.position.set(p.px + (p.x - p.px) * alpha, p.py + (p.y - p.py) * alpha, p.pz + (p.z - p.pz) * alpha);
      a.g.rotation.set(p.dead > 0 ? Math.min(1.5, (2.5 - p.dead) * 6) : 0, p.yaw, 0);
      a.g.visible = p.dead <= 0 || p.dead > 1.4;
      a.flash -= dt;
      if (a.flash <= 0) a.body.material = a.mat;
    }
  }
  function flashActor(id: number, shielded: boolean) {
    const a = actors[id - 1];
    if (a) { a.body.material = shielded ? shieldFlash : hurtFlash; a.flash = 0.06; }
  }

  // Viewmodel: separate scene with its own FOV so the gun never clips into walls.
  const vmScene = new THREE.Scene();
  vmScene.add(...lights());
  const vmCam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  const gun = new THREE.Group();
  const dark = lambert(0x2b2f36), mid = lambert(0x4a515c), accent = lambert(0xe07a2f);
  gun.add(
    mesh(0.07, 0.09, 0.42, dark), mesh(0.04, 0.04, 0.26, mid, 0, 0.015, -0.33),
    mesh(0.05, 0.16, 0.08, mid, 0, -0.11, -0.04), mesh(0.05, 0.12, 0.06, dark, 0, -0.09, 0.14),
    mesh(0.06, 0.07, 0.16, dark, 0, -0.01, 0.28), mesh(0.074, 0.02, 0.2, accent, 0, -0.01, -0.08),
    // open sight
    mesh(0.008, 0.06, 0.02, dark, -0.03, 0.074, 0), mesh(0.008, 0.06, 0.02, dark, 0.03, 0.074, 0),
    mesh(0.068, 0.008, 0.02, dark, 0, 0.108, 0),
  );
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  dot.position.set(0, 0.075, 0); gun.add(dot);
  const flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9 }));
  flash.position.set(0, 0.015, -0.5); flash.visible = false; gun.add(flash);
  gun.scale.setScalar(0.72);
  vmScene.add(gun);

  // Pooled effects: nothing is allocated while playing.
  const tracers = Array.from({ length: 12 }, () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xfff0b0, transparent: true }));
    line.frustumCulled = false; line.visible = false; scene.add(line);
    return { line, life: 0 };
  });
  const sparkGeo = new THREE.BoxGeometry(0.07, 0.07, 0.07);
  const sparkWorld = new THREE.MeshBasicMaterial({ color: 0xffe9a8 }), sparkFlesh = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const sparks = Array.from({ length: 24 }, () => {
    const m = new THREE.Mesh(sparkGeo, sparkWorld); m.visible = false; scene.add(m);
    return { m, life: 0 };
  });
  let ti = 0, si = 0, flashT = 0, kick = 0;
  const muzzle = new THREE.Vector3();

  let side = 1;
  function shot(end: [number, number, number], hit: string, ads: number, from?: [number, number, number]) {
    if (from) muzzle.set(...from);
    else {
      camera.updateMatrixWorld();
      muzzle.set(0.14 * (1 - ads) * side, -0.11, -0.8).applyMatrix4(camera.matrixWorld);
    }
    const t = tracers[ti++ % tracers.length];
    const p = t.line.geometry.attributes.position as THREE.BufferAttribute;
    p.setXYZ(0, muzzle.x, muzzle.y, muzzle.z); p.setXYZ(1, end[0], end[1], end[2]); p.needsUpdate = true;
    t.line.visible = true; t.life = 0.05;
    if (hit !== 'none') {
      const sp = sparks[si++ % sparks.length];
      sp.m.position.set(...end); sp.m.material = hit === 'world' ? sparkWorld : sparkFlesh;
      sp.m.visible = true; sp.life = 0.12;
    }
    if (!from) { flashT = 0.035; kick = Math.min(1, kick + 0.6); flash.rotation.z = Math.random() * 6; }
  }

  let bobT = 0, swayX = 0, swayY = 0, landDip = 0, roll = 0, fovKick = 0, eye = 1.65;

  function resize(scale: number) {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5) * scale);
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = vmCam.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix(); vmCam.updateProjectionMatrix();
  }

  function frame(w: State, alpha: number, dt: number, hfov: number, eyeTarget: number, mouseDX: number, mouseDY: number, shoulder: number, lookYaw: number, lookPitch: number) {
    const s = w.players[0];
    side += (shoulder - side) * (1 - Math.exp(-16 * dt));
    const speed = Math.hypot(s.vx, s.vz);
    const ease = (k: number) => 1 - Math.exp(-k * dt);
    eye += (eyeTarget - eye) * ease(18);
    landDip *= Math.exp(-10 * dt);
    roll += ((s.sliding ? 0.045 : 0) - roll) * ease(10);
    fovKick += ((s.sliding ? 7 : s.sprinting ? 4 : 0) - fovKick) * ease(9);
    if (s.grounded && !s.sliding && speed > 1) bobT += dt * speed * 1.5;
    const bobAmt = s.grounded && !s.sliding ? Math.min(1, speed / 7) * (1 - s.ads * 0.9) : 0;

    camera.position.set(s.px + (s.x - s.px) * alpha, s.py + (s.y - s.py) * alpha + eye - landDip, s.pz + (s.z - s.pz) * alpha);
    camera.rotation.set(Math.max(-1.54, Math.min(1.54, s.pitch + s.recoilPitch + lookPitch)), s.yaw + s.recoilYaw + lookYaw, roll + (s.dead > 0 ? 0.35 : 0));
    const zoom = 1 - 0.25 * s.ads;
    const h = (hfov + fovKick * (1 - s.ads)) * Math.PI / 180;
    // FOV is defined horizontally at 16:9, so wider screens see a bit more to the sides.
    const vfov = 2 * Math.atan(Math.tan(h / 2) * 9 / 16) * 180 / Math.PI * zoom;
    if (Math.abs(camera.fov - vfov) > 0.01) { camera.fov = vfov; camera.updateProjectionMatrix(); }

    swayX += (-mouseDX * 0.00012 - swayX) * ease(14);
    swayY += (mouseDY * 0.00012 - swayY) * ease(14);
    kick *= Math.exp(-18 * dt);
    const a = s.ads * s.ads * (3 - 2 * s.ads);
    const reload = s.reloading > 0 ? Math.sin(Math.min(1, Math.min(s.reloading, 1.6 - s.reloading) / 0.25) * Math.PI / 2) : 0;
    const sprint = s.sprinting ? 1 - s.ads : 0;
    const lower = Math.max(sprint, s.mantle > 0 ? 1.5 : 0);
    gun.userData.lower = (gun.userData.lower ?? 0) + (lower - (gun.userData.lower ?? 0)) * ease(16);
    const l = gun.userData.lower as number;
    gun.position.set(
      0.16 * (1 - a) * side + Math.cos(bobT) * 0.012 * bobAmt + swayX * (1 - a * 0.8) - l * 0.05 * side,
      -0.15 * (1 - a) - 0.054 * a + Math.abs(Math.sin(bobT)) * 0.012 * bobAmt + swayY * (1 - a * 0.8) - reload * 0.13 - l * 0.05 - landDip * 0.15,
      -0.44 - 0.04 * a + kick * 0.05,
    );
    gun.rotation.set(kick * 0.06 * (1 - a * 0.7) - reload * 0.5 - l * 0.25, l * 0.7 * side + swayX * 0.5, reload * 0.6 + (s.sliding ? 0.2 * (1 - a) : 0));
    flashT -= dt; flash.visible = flashT > 0; flash.scale.setScalar(1 - a * 0.5);

    for (const t of tracers) if (t.line.visible) { t.life -= dt; t.line.visible = t.life > 0; }
    for (const p of sparks) if (p.m.visible) { p.life -= dt; p.m.scale.setScalar(Math.max(0.1, p.life / 0.12) * 1.6); p.m.visible = p.life > 0; }
    syncTargets(w, alpha);
    syncPlayers(w, alpha, dt);
    // head look: the gun stays where the body is facing
    gun.visible = s.dead <= 0 && Math.abs(lookYaw) < 0.5 && Math.abs(lookPitch) < 0.4;

    renderer.info.autoReset = false; renderer.info.reset();
    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(vmScene, vmCam);
  }

  return { frame, shot, flashActor, resize, land: (v: number) => { landDip = Math.min(0.22, v * 0.014); }, info: renderer.info };
}
