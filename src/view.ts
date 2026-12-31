import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Body, KINDS, loadBody, setReflections, still, type Kind, type Level, type Move } from './characters';
import type { GameMap } from './world';
import { using, eyePos, gunId, gunOf, height, type Boom, type Player, type Seg, type State, type Vec } from './sim';
import { gunInfo, LEAN, PULSE, type GunId } from './config';
import { gunGeometry, hasDot, muzzleZ } from './models';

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

// The optional nicer surface: worn concrete panels. Same single draw call, only the picture on it changes.
function panelTexture() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!;
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#ececec'; g.fillRect(0, 0, S, S);
  // soft stains, wrapped round the edges so tiles join up
  for (let i = 0; i < 34; i++) {
    const x = rnd() * S, y = rnd() * S, r = 30 + rnd() * 110, dark = rnd() < 0.6;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const f = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      f.addColorStop(0, dark ? 'rgba(70,75,90,.13)' : 'rgba(255,255,255,.22)'); f.addColorStop(1, 'rgba(128,128,128,0)');
      g.fillStyle = f; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  const px = g.getImageData(0, 0, S, S);
  for (let i = 0; i < px.data.length; i += 4) { const n = (rnd() - 0.5) * 20 - (rnd() < 0.004 ? 45 : 0); px.data[i] += n; px.data[i + 1] += n; px.data[i + 2] += n; }
  g.putImageData(px, 0, 0);
  // panel seams: a dark groove with a light lip
  g.strokeStyle = 'rgba(45,50,62,.75)'; g.lineWidth = 7; g.strokeRect(0, 0, S, S);
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2.5; g.strokeRect(6, 6, S - 12, S - 12);
  g.fillStyle = 'rgba(50,55,68,.6)';
  for (const x of [28, S - 28]) for (const y of [28, S - 28]) { g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// Box with UVs in world metres, so the grid reads at a constant scale (helps judge speed).
function worldBox(w: number, h: number, d: number, color: number, shade = false) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv, n = geo.attributes.normal;
  const col = new Float32Array(uv.count * 3), c = new THREE.Color(color);
  for (let i = 0; i < uv.count; i++) {
    const sx = Math.abs(n.getX(i)) > 0.5 ? d : w, sy = Math.abs(n.getY(i)) > 0.5 ? d : h;
    uv.setXY(i, uv.getX(i) * sx / 2, uv.getY(i) * sy / 2);
    // darker towards the ground, like light not quite reaching the corners
    const k = shade && geo.attributes.position.getY(i) < 0 && Math.abs(n.getY(i)) < 0.5 ? 0.6 : 1;
    col.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Everything the Graphics setting changes. */
const QUALITY: Record<Level, { sharp: number; scale: number; surfaces: boolean; shadows: boolean }> = {
  high: { sharp: 1.5, scale: 1, surfaces: true, shadows: true }, medium: { sharp: 1.25, scale: 1, surfaces: true, shadows: true }, low: { sharp: 1, scale: 0.8, surfaces: false, shadows: false },
};

export function createView(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.autoClear = false;
  { const maker = new THREE.PMREMGenerator(renderer); setReflections(maker.fromScene(new RoomEnvironment(), 0.04).texture); maker.dispose(); }
  const scene = new THREE.Scene();
  const sky = new THREE.Color(), fog = new THREE.Fog(0xffffff, 45, 120);
  scene.background = sky; scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  camera.rotation.order = 'YXZ';
  const lights = () => {
    const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(0.5, 1, 0.3);
    return [new THREE.HemisphereLight(0xdfeeff, 0x555044, 1.6), sun];
  };
  scene.add(...lights());

  // The whole level is one mesh: one draw call.
  const grid = gridTexture();
  const ground = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ map: grid, vertexColors: true }));
  ground.matrixAutoUpdate = false;
  scene.add(ground);
  let shownMap = '', detail = false, current: GameMap | null = null, panels: THREE.Texture | null = null;
  function setDetail(on: boolean) {
    if (on === detail) return;
    detail = on;
    ground.material.map = on ? (panels ??= panelTexture()) : grid;
    if (current) setMap(current);
  }
  function setMap(map: GameMap) {
    if (shownMap === map.id + detail) return;
    shownMap = map.id + detail; current = map;
    sky.set(map.sky); fog.color.set(map.sky);
    const geos = map.boxes.map((b, i) => {
      // boxes that overlap would flicker where their faces line up, so each is a hair different
      const s = [0, 1, 2].map(a => b.max[a] - b.min[a] + (i % 9) * 0.0016);
      return worldBox(s[0], s[1], s[2], b.color, detail && s[1] > 0.4).translate((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    });
    const [x, z, w, d, color] = map.floor;
    geos.push(worldBox(w, 1, d, color).translate(x, -0.5, z));
    for (const [px, pz, pw, pd, c] of map.paint ?? []) geos.push(worldBox(pw, 0.04, pd, c).translate(px, 0, pz));
    ground.geometry.dispose();
    ground.geometry = mergeGeometries(geos);
  }

  const lambert = (c: number) => new THREE.MeshLambertMaterial({ color: c });
  const mesh = (w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o;
  };

  // ---- people ----
  const TEAMS = [0xe07a2f, 0x3f7fe0, 0x8b4fd6, 0x2fa56a, 0xd9588f, 0x2bb3c4, 0xe3c23c, 0xc94f4f];
  const gunMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const shieldFlash = new THREE.Color(0x7fe4ff), hurtFlash = new THREE.Color(0xffffff);
  let level: Level = 'high', crowd = false;
  // a soft dark spot under everyone, so they stand on the ground instead of floating over it
  const shade = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: 'varying vec2 at; void main() { at = position.xz; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 at; void main() { gl_FragColor = vec4(0.05, 0.06, 0.1, 0.42 * (1.0 - smoothstep(0.15, 1.0, length(at)))); }',
  }), 40);
  shade.frustumCulled = false; shade.count = 0; scene.add(shade);
  const spot = new THREE.Matrix4();
  const shadow = (x: number, y: number, z: number, r: number) => { if (shade.count < 40) shade.setMatrixAt(shade.count++, spot.makeScale(r, 1, r).setPosition(x, y + 0.03, z)); };

  function setQuality(l: Level) {
    level = l; setDetail(QUALITY[l].surfaces); resize();
    // High also uses Medium bodies for people further off, and everyone needs the simple ones for Pulse
    const need: Level[] = l === 'high' ? ['high', 'medium', 'low'] : l === 'medium' ? ['medium', 'low'] : ['low'];
    return Promise.all(need.flatMap(q => KINDS.map(k => loadBody(k, q)))).then(() => warm(need));
  }
  /** Draws each character once, tiny, so the first one to run round a corner doesn't cause a stutter. */
  function warm(levels: Level[]) {
    const all = levels.flatMap(q => KINDS.map(k => { const b = new Body(); b.wear(k, q); b.xray(k, 0.01); b.pose(still()); b.root.scale.setScalar(0.001); b.root.position.copy(camera.position).add(camera.getWorldDirection(new THREE.Vector3())); scene.add(b.root); return b; }));
    renderer.render(scene, camera);
    for (const b of all) scene.remove(b.root);
  }

  interface Actor { body: Body; gun: THREE.Mesh; move: Move; flash: number; id: number; x: number; y: number; z: number; vx: number; vz: number; near: boolean; trick: '' | 'double' | 'walljump'; trickT: number; tx: number; tz: number; seen: number; }
  const makeActor = (into: THREE.Scene): Actor => {
    const body = new Body(), g = new THREE.Mesh(gunGeometry('vx9'), gunMat);
    body.gun = g; body.root.add(g); body.root.rotation.order = 'YXZ'; body.root.visible = false; into.add(body.root);
    return { body, gun: g, move: still(), flash: 0, id: -1, x: 0, y: 0, z: 0, vx: 0, vz: 0, near: true, trick: '', trickT: 0, tx: 0, tz: 0, seen: 0 };
  };
  const toward = (a: number, b: number, k: number) => a + (b - a) * k;
  /** Works out how someone is moving from where they were last frame, so it is the same for bots, friends and your own guests. */
  function follow(a: Actor, x: number, y: number, z: number, yaw: number, dt: number) {
    const m = a.move;
    if (dt > 0) {
      const vx = (x - a.x) / dt, vz = (z - a.z) / dt, k = 1 - Math.exp(-16 * dt), jumped = Math.hypot(x - a.x, z - a.z) > 2;
      if (jumped) a.vx = a.vz = 0; else { a.vx = toward(a.vx, vx, k); a.vz = toward(a.vz, vz, k); }
    }
    a.x = x; a.y = y; a.z = z;
    const sin = Math.sin(yaw), cos = Math.cos(yaw), speed = Math.hypot(a.vx, a.vz);
    m.ahead = -a.vx * sin - a.vz * cos; m.right = a.vx * cos - a.vz * sin; m.time += dt;
    if (speed > 0.3) m.phase += (6 + Math.min(speed, 10) * 1.05) * dt;
    a.body.root.position.set(x, y, z);
    return speed;
  }
  const last = new Map<number, Actor>(), actors: Actor[] = Array.from({ length: 8 }, () => makeActor(scene));
  function syncActor(a: Actor, p: Player, team: number, alpha: number, dt: number) {
    const m = a.move, ease = (k: number) => 1 - Math.exp(-k * dt), root = a.body.root;
    const speed = follow(a, p.px + (p.x - p.px) * alpha, p.py + (p.y - p.py) * alpha, p.pz + (p.z - p.pz) * alpha, p.yaw, dt);
    const sliding = p.crouched && speed > 4.4, air = !p.grounded && p.mantle <= 0;
    m.slide = toward(m.slide, +sliding, ease(16)); m.crouch = toward(m.crouch, +(p.crouched && !sliding), ease(18)); m.air = toward(m.air, +air, ease(air ? 9 : 20));
    m.pitch = p.pitch + p.recoilPitch;
    const e = p.lean ? eyePos(p) : null;
    m.lean = e ? (e[0] - p.x) * Math.cos(p.yaw) - (e[2] - p.z) * Math.sin(p.yaw) : 0;
    root.visible = p.dead <= 0 || p.dead > 1.4;
    if (!root.visible) return;
    root.rotation.set(p.dead > 0 ? Math.min(1.5, (2.5 - p.dead) * 6) : 0, p.yaw + tricks(a, p.yaw, air, dt), 0);
    if (p.dead > 0) root.position.y += 0.12;
    const id = gunId(p); a.gun.geometry = gunGeometry(id);
    const kind = KINDS[p.look] ?? 'human', far = root.position.distanceTo(camera.position) * camera.fov / 70; // zooming in counts as getting closer
    a.near = far < (a.near ? DETAIL_RANGE + 1 : DETAIL_RANGE - 1);
    a.body.wear(kind, level === 'high' && !a.near ? 'medium' : level); a.body.setTeam(TEAMS[team % TEAMS.length]);
    // Pulse: hold while it runs, then fade
    const dist = Math.hypot(p.x - eyesAt[0], p.z - eyesAt[1]);
    a.seen = pulsing && dist < PULSE.range && p.dead <= 0 && team !== me ? 1 : Math.max(0, a.seen - dt * 2.5);
    a.body.xray(kind, a.seen);
    a.flash -= dt; if (a.flash <= 0) a.body.flash(hurtFlash, 0);
    a.body.pose(m, muzzleZ(id));
    if (p.dead <= 0 && !air) shadow(root.position.x + m.lean * 0.4 * Math.cos(p.yaw), root.position.y, root.position.z - m.lean * 0.4 * Math.sin(p.yaw), 0.52);
  }
  /** Double jump: knees up and a full spin, with the head staying put so aiming at it stays fair. Wall jump: both feet on the wall, then away. */
  function tricks(a: Actor, yaw: number, air: boolean, dt: number) {
    const m = a.move; a.trickT += dt; m.tuck = m.kick = 0;
    if (!a.trick) return 0;
    const time = a.trick === 'double' ? 0.42 : 0.38, k = a.trickT / time;
    if (k >= 1 || (!air && k > 0.3)) { a.trick = ''; return 0; }
    if (a.trick === 'double') { m.tuck = Math.sin(Math.PI * Math.min(1, k * 1.15)) ** 0.6 || 0; return -a.tx * Math.PI * 2 * (1 - (1 - k) ** 2); }
    m.kick = k < 0.25 ? 1 : (1 - (k - 0.25) / 0.75) ** 2; m.tuck = Math.max(0, Math.sin(Math.PI * (k - 0.25) / 0.75)) * 0.7;
    const sin = Math.sin(yaw), cos = Math.cos(yaw), wx = -a.tx, wz = -a.tz; // from the world into the way they face
    m.kickX = wx * cos - wz * sin; m.kickZ = wx * sin + wz * cos;
    return 0;
  }
  let camKick = 0, camKickTo = 0, spinSide = 1;
  /** Someone jumped in mid-air or off a wall. n points away from the wall. */
  function trick(p: Player, kind: 'double' | 'walljump', n: number[]) {
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw), feet = p.y + (kind === 'double' ? 0.05 : 0.7);
    if (p.id === me) camKickTo = kind === 'walljump' ? -(n[0] * c - n[1] * s) * 0.17 : 0; // tip away from the wall
    else { const a = last.get(p.id); if (a) { a.trick = kind; a.trickT = 0; spinSide = -spinSide; a.tx = kind === 'double' ? spinSide : n[0]; a.tz = n[1]; } }
    for (let i = 0; i < 10; i++) { // a ring of dust under the feet, or a puff off the wall
      const q = dust[di++ % dust.length], r = i * 0.628;
      q.x = p.x - n[0] * 0.4; q.y = feet; q.z = p.z - n[1] * 0.4; q.life = 0.32;
      if (kind === 'double') { q.vx = Math.cos(r) * 4.5; q.vy = -0.6; q.vz = Math.sin(r) * 4.5; }
      else { const u = Math.cos(r) * 3; q.vx = n[0] * 1.4 - n[1] * u; q.vy = Math.sin(r) * 3; q.vz = n[1] * 1.4 + n[0] * u; }
    }
  }
  /** Pulse: a ring sweeping out along the ground from whoever used it. */
  function pulse(p: Player) { const r = rings[ri++ % rings.length]; r.x = p.x; r.y = p.y + 0.15; r.z = p.z; r.life = 0.55; }
  const DETAIL_RANGE = 11; // metres: past this, High uses the Medium bodies, which look the same from there
  let pulsing = false, eyesAt = [0, 0];
  let showGun = true;
  let me = 0; // whose eyes we look through
  function syncPlayers(s: State, alpha: number, dt: number) {
    const eyes = s.players[me]; pulsing = using(eyes, 'pulse') && eyes.dead <= 0; eyesAt = [eyes.x, eyes.z];
    const here = [...s.players.filter(p => p.id !== me && !p.gone), ...s.decoys];
    // everyone keeps the same body from frame to frame, or their stride would jump
    for (const [id, a] of last) if (!here.some(p => p.id === id)) { a.body.root.visible = false; last.delete(id); }
    for (const p of here) {
      let a = last.get(p.id);
      if (!a) {
        const used = [...last.values()]; a = actors.find(q => !used.includes(q)); if (!a) actors.push(a = makeActor(scene));
        a.id = p.id; a.x = p.x; a.y = p.y; a.z = p.z; a.vx = a.vz = 0; a.flash = a.seen = 0; a.trick = ''; a.body.flash(hurtFlash, 0); last.set(p.id, a);
      }
      syncActor(a, p, p.decoyOf >= 0 ? p.decoyOf : p.id, alpha, dt);
    }
  }
  /** Speed test only: eight runners in view, three close and five spread behind them, like a very busy fight. */
  function syncCrowd(dt: number) {
    last.clear();
    const sin = Math.sin(camera.rotation.y), cos = Math.cos(camera.rotation.y);
    actors.forEach((a, i) => {
      const near = i < 3, x = near ? (i - 1) * 2.4 : (i - 5) * 3.2, z = near ? 5 : 14; a.body.root.visible = i < 8; if (i > 7) return;
      a.body.wear(KINDS[i % 3], level === 'high' && !near ? 'medium' : level); a.body.xray('human', 0); a.body.setTeam(TEAMS[i]); a.body.flash(hurtFlash, 0); a.move = { ...still(), ahead: 6, phase: a.move.phase + 0.1 + dt };
      a.body.root.position.set(camera.position.x - sin * z + cos * x, camera.position.y - 1.65, camera.position.z - cos * z - sin * x); a.body.root.rotation.set(0, camera.rotation.y + Math.PI, 0);
      a.body.pose(a.move); shadow(a.body.root.position.x, a.body.root.position.y, a.body.root.position.z, 0.52);
    });
  }
  function flashActor(id: number, shielded: boolean) {
    const a = last.get(id);
    if (a) { a.body.flash(shielded ? shieldFlash : hurtFlash, 0.8); a.flash = 0.06; }
  }
  const dummies: Actor[] = []; // the target range uses robots, so practice is against the real shape
  const syncTargets = (s: State, alpha: number, dt: number) => {
    s.targets.forEach((t, i) => {
      const a = dummies[i] ??= makeActor(scene), root = a.body.root;
      follow(a, t.px + (t.x - t.px) * alpha, t.y, t.z, Math.PI, dt);
      root.visible = t.dead <= 0 || t.dead > 1.2; if (!root.visible) return;
      root.rotation.set(t.dead > 0 ? (1.5 - t.dead) / 0.3 * 1.5 : 0, Math.PI, 0);
      a.body.wear('robot', level); a.body.setTeam(0xd8453c); a.body.pose(a.move);
      if (t.dead <= 0) shadow(t.x, t.y, t.z, 0.52);
    });
    for (let i = s.targets.length; i < dummies.length; i++) dummies[i].body.root.visible = false;
  };

  // ---- the character picker in the menu ----
  const stand = new THREE.Scene(); stand.background = new THREE.Color(0x262d3a); stand.fog = new THREE.Fog(0xffffff, 45, 120);
  {
    const [sky2, sun] = lights(); sun.position.set(-0.9, 1.4, -1.6); const rim = new THREE.DirectionalLight(0x9fc8ff, 1.4); rim.position.set(1.4, 0.8, 1.6); stand.add(sky2, sun, rim);
  }
  const standCam = new THREE.PerspectiveCamera(27, 1, 0.1, 30), models: Actor[] = [];
  /** Draws one character into a small canvas on the page. Runs before the game's own frame, which paints over it. */
  function preview(out: HTMLCanvasElement, look: number, chosen: boolean, dt: number) {
    const w = out.clientWidth, h = out.clientHeight, ratio = renderer.getPixelRatio(), W = Math.floor(w * ratio), H = Math.floor(h * ratio);
    if (!w || w > innerWidth || h > innerHeight) return;
    if (out.width !== W || out.height !== H) { out.width = W; out.height = H; }
    const a = models[look] ??= makeActor(stand), m = a.move;
    models.forEach((q, i) => { if (q) q.body.root.visible = i === look; });
    m.time += dt; m.ahead = toward(m.ahead, chosen ? 5.5 : 0, 1 - Math.exp(-7 * dt)); if (m.ahead > 0.3) m.phase += (6 + m.ahead) * dt;
    a.body.root.rotation.y = chosen ? -0.55 + Math.sin(m.time * 0.5) * 0.5 : -0.45;
    a.body.wear(KINDS[look], level); a.body.setTeam(TEAMS[me % TEAMS.length]); a.body.pose(m);
    standCam.aspect = w / h; standCam.position.set(0, 1.2, -4.5); standCam.lookAt(0, 0.92, 0); standCam.updateProjectionMatrix();
    renderer.setViewport(0, innerHeight - h, w, h); renderer.setScissor(0, innerHeight - h, w, h); renderer.setScissorTest(true);
    renderer.clear(); renderer.render(stand, standCam);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
    out.getContext('2d')!.drawImage(canvas, 0, 0, W, H, 0, 0, W, H);
  }

  // Viewmodel: separate scene with its own FOV so the gun never clips into walls.
  const vmScene = new THREE.Scene();
  vmScene.add(...lights());
  const vmCam = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  const gun = new THREE.Group();
  const gunMesh = new THREE.Mesh(gunGeometry('vx9'), gunMat);
  gun.add(gunMesh);
  let shown: GunId = 'vx9';
  const held = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 1), lambert(0x3d4a3a)); // grenade in the left hand
  held.position.set(-0.17, -0.14, -0.4); vmScene.add(held);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  dot.position.set(0, 0.075, 0); gun.add(dot);
  const flash = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9 }));
  flash.position.set(0, 0.015, -0.5); flash.visible = false; gun.add(flash);
  gun.scale.setScalar(0.72);
  vmScene.add(gun);

  // Every projectile, spark, tracer and flame is an instance of one box or one ball: two draw calls in total.
  const BOXES_MAX = 420, BALLS_MAX = 90;
  const fxBox = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), BOXES_MAX);
  const fxBall = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshLambertMaterial({ flatShading: true }), BALLS_MAX);
  const wallMat = lambert(0x3fa7c9), wallGeo = new THREE.BoxGeometry(1, 1, 1), walls: THREE.Mesh[] = [];
  const tint = new THREE.Color(), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), fwd = new THREE.Vector3(0, 0, 1), eul = new THREE.Euler();
  for (const f of [fxBox, fxBall]) { f.frustumCulled = false; f.setColorAt(0, tint); f.count = 0; f.instanceMatrix.setUsage(THREE.DynamicDrawUsage); f.instanceColor!.setUsage(THREE.DynamicDrawUsage); scene.add(f); }
  function put(f: THREE.InstancedMesh, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number) {
    if (f.count >= (f === fxBox ? BOXES_MAX : BALLS_MAX)) return;
    f.setMatrixAt(f.count, m4.compose(v1.set(x, y, z), q4, v2.set(sx, sy, sz)));
    f.setColorAt(f.count++, tint.set(color));
  }
  const upright = () => q4.identity();
  const spin = (x: number, y: number, z: number) => q4.setFromEuler(eul.set(x, y, z));

  const tracers = Array.from({ length: 64 }, () => ({ a: [0, 0, 0], b: [0, 0, 0], life: 0, max: 1, width: 0, color: 0 }));
  const sparks = Array.from({ length: 48 }, () => ({ x: 0, y: 0, z: 0, life: 0, color: 0 }));
  const booms = Array.from({ length: 10 }, () => ({ x: 0, y: 0, z: 0, life: 0, max: 1, r: 0, color: 0 }));
  const ghosts = Array.from({ length: 24 }, () => ({ x: 0, y: 0, z: 0, life: 0, color: 0 })); let gi = 0;
  const dust = Array.from({ length: 60 }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0 })), rings = Array.from({ length: 4 }, () => ({ x: 0, y: 0, z: 0, life: 0 })); let di = 0, ri = 0, trailT = 0;
  let ti = 0, si = 0, bi = 0, flashT = 0, kick = 0, clock = 0;
  const muzzle = new THREE.Vector3();
  const LOOK: Partial<Record<GunId, [number, number, number]>> = { // colour, width, seconds on screen
    rail: [0x7fe0ff, 0.07, 0.35], arc: [0x8fe6ff, 0.035, 0.07], echo: [0x6fc8ff, 0.022, 0.07], ricochet: [0xd59bff, 0.02, 0.1], bolt: [0xfff0b0, 0.03, 0.14], overheat: [0xff9a4a, 0.024, 0.05],
  };

  let side = 1;
  function shot(segs: Seg[], id: GunId, ads: number, mine: boolean, from: Vec | null) {
    if (!mine) muzzle.set(...from!);
    else {
      camera.updateMatrixWorld();
      muzzle.set(0.14 * (1 - ads) * side, -0.11, -0.8).applyMatrix4(camera.matrixWorld);
    }
    const [color, width, life] = LOOK[id] ?? [0xfff0b0, 0.016, 0.05];
    for (const s of segs) {
      const t = tracers[ti++ % tracers.length], a = s.from ?? [muzzle.x, muzzle.y, muzzle.z];
      for (let i = 0; i < 3; i++) { t.a[i] = a[i]; t.b[i] = s.to[i]; }
      t.life = t.max = life; t.width = mine && id !== 'rail' ? width * 0.55 : width; t.color = color;
      if (s.hit === 'none') continue;
      const p = sparks[si++ % sparks.length];
      p.x = s.to[0]; p.y = s.to[1]; p.z = s.to[2]; p.life = 0.12; p.color = s.hit === 'world' ? 0xffe9a8 : 0xffffff;
    }
    if (mine) { flashT = 0.035; kick = Math.min(1, kick + 0.35 + gunInfo(id).kick * 0.3); flash.rotation.z = Math.random() * 6; }
  }
  /** Siphon: a green strand from whoever was hit to whoever is draining them. */
  function strand(from: Vec, to: Vec) {
    const t = tracers[ti++ % tracers.length];
    t.a = from; t.b = to; t.life = t.max = 0.16; t.width = 0.05; t.color = 0x4dffa0;
  }
  const BOOM: Record<Boom, [number, number, number]> = { // colour, size, seconds
    frag: [0xffa040, 3.4, 0.28], sticky: [0xff7a3a, 2.6, 0.25], flash: [0xffffff, 1.4, 0.12], smoke: [0xc8ccd2, 1, 0.2],
    molotov: [0xff8a2a, 1.8, 0.2], hole: [0x5a2a8a, 1.5, 0.3], impulse: [0x7fe0ff, 3.4, 0.25], swap: [0xd59bff, 1, 0.3],
  };
  function boom(kind: Boom, at: Vec) {
    const b = booms[bi++ % booms.length], [color, r, life] = BOOM[kind];
    b.x = at[0]; b.y = at[1]; b.z = at[2]; b.r = r; b.life = b.max = life; b.color = color;
  }

  function line(a: number[], b: number[], width: number, color: number) {
    v2.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const l = v2.length(); if (l < 0.01) return;
    q4.setFromUnitVectors(fwd, v2.divideScalar(l));
    put(fxBox, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, width, width, l, color);
  }
  const COLORS = { nail: 0xd9dee6, sticky: 0xd8453c, disc: 0x7fe0ff, frag: 0x3d4a3a, flash: 0xe8e8e8, smoke: 0x9aa3ad, molotov: 0xff8a2a, hole: 0x7a3fc0, impulse: 0x4fd0ff, swap: 0xc070ff, knife: 0xe6ebf2 };
  function effects(w: State, alpha: number, dt: number) {
    clock += dt; fxBox.count = fxBall.count = 0;
    for (const t of tracers) if (t.life > 0) { line(t.a, t.b, t.width * t.life / t.max, t.color); t.life -= dt; }
    upright();
    for (const p of sparks) if (p.life > 0) { const k = 0.11 * p.life / 0.12 + 0.01; put(fxBox, p.x, p.y, p.z, k, k, k, p.color); p.life -= dt; }
    for (const b of booms) if (b.life > 0) { const k = 1 - b.life / b.max, r = b.r * Math.sin(Math.PI * (0.25 + k * 0.75)); spin(b.x, b.life * 3, 0); put(fxBall, b.x, b.y, b.z, r, r, r, b.color); b.life -= dt; }
    for (const p of w.projs) {
      const x = p.px + (p.x - p.px) * alpha, y = p.py + (p.y - p.py) * alpha, z = p.pz + (p.z - p.pz) * alpha, c = COLORS[p.kind];
      if (p.kind === 'nail') line([x, y, z], [x - p.vx * 0.006, y - p.vy * 0.006, z - p.vz * 0.006], 0.035, c);
      else if (p.kind === 'disc') { spin(0, clock * 30, 0.15); put(fxBox, x, y, z, 0.42, 0.05, 0.42, c); }
      else if (p.kind === 'knife') { spin(p.stuck ? 0.6 : clock * 25, 0, 0); put(fxBox, x, y, z, 0.04, 0.06, 0.3, c); }
      else if (p.kind === 'sticky') { upright(); const on = p.stuck && clock * 4 % 1 < 0.5; put(fxBox, x, y, z, 0.2, 0.2, 0.2, on ? 0xffe14a : c); }
      else { spin(clock * 6, clock * 4, 0); put(fxBox, x, y, z, 0.15, 0.19, 0.15, c); }
    }
    let nWalls = 0;
    for (const z of w.zones) {
      if (z.kind === 'smoke') {
        // solid puffs instead of see-through layers: looks clean and costs almost nothing
        const age = w ? Math.min(1, (11 - z.t) * 3) * Math.min(1, z.t * 1.2) : 1;
        for (let i = 0; i < 13; i++) {
          const a = i * 2.4, k = i ? 0.58 : 0, up = (i % 3 - 0.8) * 0.36;
          spin(i, clock * 0.15 + i, 0);
          const r = z.r * (i ? 0.52 : 0.72) * age;
          put(fxBall, z.x + Math.cos(a) * k * z.r, Math.max(0.3, z.y + up * z.r), z.z + Math.sin(a) * k * z.r, r, r, r, i % 2 ? 0xd4d8de : 0xc2c8d0);
        }
      } else if (z.kind === 'fire') for (let i = 0; i < 16; i++) {
        const a = i * 2.4, k = Math.sqrt((i + 0.5) / 16) * z.r, h = (0.35 + 0.35 * Math.abs(Math.sin(clock * 9 + i * 1.7))) * Math.min(1, z.t * 2);
        spin(0, a, 0); put(fxBox, z.x + Math.cos(a) * k, z.y + h / 2, z.z + Math.sin(a) * k, 0.3, h, 0.3, i % 3 ? 0xff8a2a : 0xffd23e);
      } else if (z.kind === 'hole') {
        upright(); const r = 0.7 + Math.sin(clock * 30) * 0.06; put(fxBall, z.x, z.y, z.z, r, r, r, 0x160822);
        for (let i = 0; i < 10; i++) { const a = i * 0.63 + clock * 7, d = 1 + (i * 0.37 + 9 - clock * 2.5 % 1) % 1 * 4; put(fxBox, z.x + Math.cos(a) * d, z.y + Math.sin(i * 2) * 0.5, z.z + Math.sin(a) * d, 0.1, 0.1, 0.1, 0xb080ff); }
      } else if (z.kind === 'pad') {
        upright(); put(fxBox, z.x, z.y + 0.05, z.z, 1.4, 0.1, 1.4, 0x2b2f36); const p = 0.5 + 0.4 * (clock * 1.5 % 1); put(fxBox, z.x, z.y + 0.08, z.z, p * 1.4, 0.1, p * 1.4, 0x5ee08a);
      } else if (z.box) {
        const m = walls[nWalls] ??= (() => { const o = new THREE.Mesh(wallGeo, wallMat); scene.add(o); return o; })();
        nWalls++; m.visible = true;
        m.position.set(z.x, (z.box.min[1] + z.box.max[1]) / 2, z.z); m.scale.set(z.box.max[0] - z.box.min[0], z.box.max[1] - z.box.min[1], z.box.max[2] - z.box.min[2]);
      }
    }
    for (; nWalls < walls.length; nWalls++) walls[nWalls].visible = false;
    trailT += dt; const trail = trailT > 0.014; if (trail) trailT = 0;
    for (const p of [...w.players, ...w.decoys]) {
      if (p.dead > 0 || p.gone) continue;
      const mine = p.id === me;
      const drive = using(p, 'overdrive');
      if ((drive || using(p, 'siphon')) && !mine) for (let i = 0; i < 9; i++) { // sparks circling anyone who is siphoning (green) or in overdrive (orange)
        const a = clock * 7 + i * 0.7, h = (i / 9 + clock * 0.9) % 1;
        spin(a, a, 0); put(fxBox, p.x + Math.cos(a) * 0.55, p.y + 0.1 + h * 1.7, p.z + Math.sin(a) * 0.55, 0.09, 0.09, 0.09, drive ? 0xffa23a : 0x4dffa0);
      }
      const dart = using(p, 'dart');
      if (trail && (dart || using(p, 'dash')) && !mine) { // a short trail behind a dash or a dart
        const g = ghosts[gi++ % ghosts.length]; g.x = p.x; g.y = p.y + 0.36; g.z = p.z; g.life = 0.22; g.color = dart ? 0xffe27a : 0xbfe6ff;
      }
    }
    upright();
    for (const g of ghosts) if (g.life > 0) { const k = g.life / 0.22; put(fxBox, g.x, 0.9 + g.y - 0.36, g.z, 0.5 * k, 1.3 * k, 0.4 * k, g.color); g.life -= dt; }
    for (const q of dust) if (q.life > 0) { const k = 0.075 * q.life / 0.32 + 0.015; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; put(fxBox, q.x, q.y, q.z, k, k, k, 0xe9e2d2); q.life -= dt; }
    for (const r of rings) if (r.life > 0) {
      const k = 1 - r.life / 0.55, out = 1 + k * PULSE.range * 0.9, wide = out * 0.2;
      for (let i = 0; i < 32; i++) { const a = i * Math.PI / 16; spin(0, -a, 0); put(fxBox, r.x + Math.cos(a) * out, r.y, r.z + Math.sin(a) * out, 0.1, 0.12 * (1 - k) + 0.02, wide, 0xff5c6c); }
      r.life -= dt;
    }
    upright();
    for (const p of w.players) if (p.grapple) line([p.x, p.y + 1.1, p.z], p.grapple, 0.03, 0x2b2f36);
    for (const f of [fxBox, fxBall]) {
      f.visible = f.count > 0;
      for (const at of [f.instanceMatrix, f.instanceColor!]) { at.clearUpdateRanges(); at.addUpdateRange(0, f.count * at.itemSize); at.needsUpdate = true; }
    }
  }

  let lastY = 0, stairs = 0, bobT = 0, swayX = 0, swayY = 0, landDip = 0, roll = 0, fovKick = 0, eye = 1.65;

  function resize() {
    renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITY[level].sharp) * QUALITY[level].scale);
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = vmCam.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix(); vmCam.updateProjectionMatrix();
  }

  function frame(w: State, alpha: number, dt: number, hfov: number, eyeTarget: number, mouseDX: number, mouseDY: number, shoulder: number, nudge: number[]) {
    const s = w.players[me];
    side += (shoulder - side) * (1 - Math.exp(-16 * dt));
    const speed = Math.hypot(s.vx, s.vz);
    const ease = (k: number) => 1 - Math.exp(-k * dt);
    eye += (eyeTarget - eye) * ease(18);
    landDip *= Math.exp(-10 * dt);
    // walking up steps moves the body in small jumps; let the camera glide over them
    const rise = s.y - lastY; lastY = s.y;
    if (s.grounded && s.mantle <= 0 && Math.abs(rise) > 0.05 && Math.abs(rise) < 0.7) stairs -= rise;
    stairs = Math.max(-0.7, Math.min(0.7, stairs * Math.exp(-13 * dt)));
    roll += ((s.sliding ? 0.045 : 0) - roll) * ease(10);
    camKick += (camKickTo - camKick) * ease(camKickTo ? 26 : 7); if (Math.abs(camKickTo - camKick) < 0.02) camKickTo = 0;
    const dart = using(s, 'dart') && speed > 9;
    fovKick += ((dart ? 13 : using(s, 'dash') ? 16 : s.sliding ? 7 : s.sprinting ? 4 : 0) - fovKick) * ease(using(s, 'dash') ? 22 : 9);
    if (s.grounded && !s.sliding && speed > 1) bobT += dt * Math.min(speed, 11) * 1.5;
    const bobAmt = s.grounded && !s.sliding ? Math.min(1, speed / 7) * (1 - s.ads * 0.9) : 0;

    const e = eyePos(s);
    camera.position.set(s.px + (s.x - s.px) * alpha + e[0] - s.x + nudge[0], s.py + (s.y - s.py) * alpha + eye - landDip + stairs + nudge[1], s.pz + (s.z - s.pz) * alpha + e[2] - s.z + nudge[2]);
    camera.rotation.set(s.pitch + s.recoilPitch, s.yaw + s.recoilYaw, roll + camKick - s.lean * LEAN.roll + (s.dead > 0 ? 0.35 : 0));
    const g = gunOf(s), id = gunId(s);
    const zoom = 1 - g.zoom * s.ads;
    const h = (hfov + fovKick * (1 - s.ads)) * Math.PI / 180;
    // FOV is defined horizontally at 16:9, so wider screens see a bit more to the sides.
    const vfov = 2 * Math.atan(Math.tan(h / 2) * 9 / 16) * 180 / Math.PI * zoom;
    if (Math.abs(camera.fov - vfov) > 0.01) { camera.fov = vfov; camera.updateProjectionMatrix(); }

    swayX += (-mouseDX * 0.00012 - swayX) * ease(14);
    swayY += (mouseDY * 0.00012 - swayY) * ease(14);
    kick *= Math.exp(-18 * dt);
    const a = s.ads * s.ads * (3 - 2 * s.ads);
    const reload = s.reloading > 0 ? Math.sin(Math.min(1, Math.min(s.reloading, g.reload - s.reloading) / 0.25) * Math.PI / 2) : 0;
    const sprint = s.sprinting ? 1 - s.ads : 0;
    const lower = Math.max(sprint, s.mantle > 0 || s.cook >= 0 ? 1.5 : 0, s.swapT > 0 ? 2.4 : 0);
    if (shown !== id) { shown = id; gunMesh.geometry = gunGeometry(id); flash.position.z = muzzleZ(id); dot.visible = hasDot(id); }
    held.visible = s.cook >= 0 && s.dead <= 0;
    gun.userData.lower = (gun.userData.lower ?? 0) + (lower - (gun.userData.lower ?? 0)) * ease(16);
    const l = gun.userData.lower as number;
    gun.position.set(
      0.16 * (1 - a) * side + Math.cos(bobT) * 0.012 * bobAmt + swayX * (1 - a * 0.8) - l * 0.05 * side,
      -0.15 * (1 - a) - 0.054 * a + Math.abs(Math.sin(bobT)) * 0.012 * bobAmt + swayY * (1 - a * 0.8) - reload * 0.13 - l * 0.05 - landDip * 0.15 + (s.charge ? Math.random() * 0.004 : 0),
      -0.44 - 0.04 * a + kick * 0.05,
    );
    gun.rotation.set(kick * 0.06 * (1 - a * 0.7) - reload * 0.5 - l * 0.25, l * 0.7 * side + swayX * 0.5, reload * 0.6 + camKick * 1.6 + (s.sliding ? 0.2 * (1 - a) : 0));
    flashT -= dt; flash.visible = flashT > 0; flash.scale.setScalar(1 - a * 0.5);

    effects(w, alpha, dt);
    camera.updateMatrixWorld();
    shade.count = 0;
    syncTargets(w, alpha, dt);
    crowd ? syncCrowd(dt) : syncPlayers(w, alpha, dt);
    shade.visible = shade.count > 0 && QUALITY[level].shadows; shade.instanceMatrix.needsUpdate = true;
    gun.visible = showGun && s.dead <= 0 && !(g.scope && s.ads > 0.85);

    renderer.info.autoReset = false; renderer.info.reset();
    timeStart();
    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(vmScene, vmCam);
    timeEnd();
  }

  // Asks the graphics card how long a frame really took, now and then. Not every browser allows it.
  const gl = renderer.getContext() as WebGL2RenderingContext, ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let query: WebGLQuery | null = null, asking = false, skip = 0, gpuMs = 0, testing = false;
  function timeStart() {
    if (!ext || testing) return;
    if (query && !asking && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6; gpuMs = gpuMs ? gpuMs + (ms - gpuMs) * 0.2 : ms; }
      gl.deleteQuery(query); query = null;
    }
    if (!query && ++skip % 8 === 0) { query = gl.createQuery(); if (query) { gl.beginQuery(ext.TIME_ELAPSED_EXT, query); asking = true; } }
  }
  function timeEnd() { if (asking) { gl.endQuery(ext.TIME_ELAPSED_EXT); asking = false; } }

  /** Draws the scene with eight people in view as fast as possible, ignoring the screen's refresh rate. Returns milliseconds per frame. */
  function speedTest(w: State, hfov: number, eyeAt: number, ms: number) {
    crowd = true;
    const s = w.players[me], keep = [s.yaw, s.pitch], dot = new Uint8Array(4), each: number[] = [];
    const draw = (n: number) => { s.yaw = n * 0.11; frame(w, 1, 0.001, hfov, eyeAt, 0, 0, 1, [0, 0, 0]); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, dot); };
    const hadGun = showGun; showGun = true;
    testing = true; s.pitch = 0;
    for (let i = 0; i < 30; i++) draw(i); // warm up
    const end = performance.now() + ms;
    for (let i = 0; performance.now() < end; i++) { const t = performance.now(); draw(i); each.push(performance.now() - t); }
    [s.yaw, s.pitch] = keep; testing = false; showGun = hadGun; crowd = false; last.clear();
    each.sort((a, b) => a - b);
    return { average: each.reduce((a, b) => a + b, 0) / each.length, slow: each[Math.floor(each.length * 0.99)] };
  }

  return { strand, trick, pulse, showGun: (v: boolean) => { showGun = v; }, setMap, setQuality, preview, speedTest, gpu: () => gpuMs, setMe: (id: number) => { me = id; }, frame, shot, boom, flashActor, resize, land: (v: number) => { landDip = Math.min(0.22, v * 0.014); }, info: renderer.info };
}
