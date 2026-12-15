// ============================================================
//  Alas de Eternia - motor 3D (Three.js)
//  Dibuja el mundo; la lógica vive en game.js.
//  Coordenadas: tile (x, y) del juego -> Three (X = x, Z = y), Y = altura.
// ============================================================
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// ---------------- renderer ----------------
const canvas = document.getElementById('world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 300);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.45, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});

// ---------------- luces ----------------
const hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a3b2a, 0.7); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 120 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const torch = new THREE.PointLight(0xffa04a, 0, 13, 1.5); scene.add(torch);
const pmrem = new THREE.PMREMGenerator(renderer);

// ---------------- ruido y texturas procedurales ----------------
function hash2(i, j, s) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(i, j, s), b = hash2(i + 1, j, s), c = hash2(i, j + 1, s), d = hash2(i + 1, j + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s) { return (vnoise(x, y, s) * 0.5 + vnoise(x * 2, y * 2, s + 1) * 0.25 + vnoise(x * 4, y * 4, s + 2) * 0.125) / 0.875; }

function periodicNoise(size, cells, oct, seed) {
  const out = new Float32Array(size * size); let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const c = cells << o;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const gx = x * c / size, gy = y * c / size, i0 = Math.floor(gx), j0 = Math.floor(gy);
      const fx = gx - i0, fy = gy - j0, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
      const i1 = (i0 + 1) % c, j1 = (j0 + 1) % c;
      const a = hash2(i0, j0, seed + o), b = hash2(i1, j0, seed + o), cc = hash2(i0, j1, seed + o), d = hash2(i1, j1, seed + o);
      out[y * size + x] += (a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v) * amp;
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
function canvasTex(size, fn, srgb) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const [r, gg, b] = fn(i); img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function normalTex(n, size, k) {
  return canvasTex(size, i => {
    const x = i % size, y = (i / size) | 0;
    const dx = n[y * size + (x + 1) % size] - n[y * size + (x - 1 + size) % size];
    const dy = n[((y + 1) % size) * size + x] - n[((y - 1 + size) % size) * size + x];
    let nx = -dx * k, ny = -dy * k, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    return [(nx * 0.5 + 0.5) * 255, (ny * 0.5 + 0.5) * 255, (nz * 0.5 + 0.5) * 255];
  }, false);
}
const S = 256;
const nGround = periodicNoise(S, 8, 5, 11), nRock = periodicNoise(S, 4, 6, 23), nWater = periodicNoise(S, 6, 4, 37), nFur = periodicNoise(S, 32, 2, 51);
const TEX = {
  ground: canvasTex(S, i => { const v = 185 + nGround[i] * 70; return [v, v, v]; }, true),
  groundN: normalTex(nGround, S, 7),
  rock: canvasTex(S, i => { const v = 120 + Math.pow(nRock[i], 1.3) * 150; return [v, v * 0.97, v * 0.93]; }, true),
  rockN: normalTex(nRock, S, 12),
  waterN: normalTex(nWater, S, 4),
  furN: normalTex(nFur, S, 5),
  lava: canvasTex(S, i => { const v = Math.pow(1 - Math.abs(nRock[i] - 0.5) * 2, 6); return [255 * Math.min(1, v * 1.6 + 0.15), 60 + v * 170, v * 50]; }, true)
};

// ---------------- materiales y ayudas ----------------
function M(color, o = {}) {
  const m = new THREE.MeshStandardMaterial({
    color, roughness: o.r ?? 0.8, metalness: o.m ?? 0, emissive: o.e ?? 0x000000, emissiveIntensity: o.ei ?? 1,
    transparent: !!o.t, opacity: o.op ?? 1, side: o.ds ? THREE.DoubleSide : THREE.FrontSide,
    map: o.map || null, normalMap: o.nm || null, depthWrite: o.dw ?? true, flatShading: !!o.flat
  });
  if (o.nm) m.normalScale.set(o.ns ?? 0.5, o.ns ?? 0.5);
  if (o.em) m.emissiveMap = o.em;
  return m;
}
function glowMat(color, op = 0.6) {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
}
function mesh(geo, mat, x = 0, y = 0, z = 0, parent = null, shadow = true) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = shadow; if (parent) parent.add(m); return m;
}
function jitter(geo, amt, seed) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = (hash2(Math.round(x * 97), Math.round(y * 97) + Math.round(z * 53) * 7, seed) - 0.5) * amt;
    const l = Math.hypot(x, z) || 1;
    p.setXYZ(i, x + x / l * k, y + k * 0.3, z + z / l * k);
  }
  geo.computeVertexNormals(); return geo;
}
function disposeTree(o) {
  o.traverse(c => {
    if (c.geometry) c.geometry.dispose();
    if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach(m => m.dispose());
  });
}

// ---------------- configuración por tema ----------------
const T3 = {
  city:   { fog: 0xbcc8d3, near: 26, far: 72, sunC: 0xfff0d8, sunI: 2.8, hs: 0xcfe3ff, hg: 0x5a4a35, hi: 0.75, elev: 40, azi: 135, env: 0.45, torch: 0, part: 'dust', water: 'water',
    g: { a: 0x587536, b: 0x6b8744, path: 0x9b958a, plaza: 0x8a8378, bank: 0x6a6250, hill: 0x4b6531 } },
  forest: { fog: 0x95ad93, near: 16, far: 56, sunC: 0xffe9b8, sunI: 2.4, hs: 0xc6e2c4, hg: 0x2e3a20, hi: 0.7, elev: 30, azi: 120, env: 0.4, torch: 0, part: 'fireflies', water: 'water',
    g: { a: 0x395f23, b: 0x4d782c, path: 0x6e5638, bank: 0x3b3222, hill: 0x2c4a1d } },
  cave:   { fog: 0x1a100b, near: 10, far: 40, sunC: 0xff9a60, sunI: 0.55, hs: 0x5a3a2a, hg: 0xff5a1a, hi: 0.55, elev: 65, azi: 160, env: 0.12, torch: 4, part: 'embers', water: 'lava',
    g: { a: 0x463a32, b: 0x3a2f28, path: 0x5a4636, bank: 0x140d09, hill: 0x2c241f } },
  ice:    { fog: 0xd2e1ec, near: 16, far: 56, sunC: 0xeaf4ff, sunI: 2.5, hs: 0xe0f0ff, hg: 0x8aa0b5, hi: 0.85, elev: 22, azi: 150, env: 0.5, torch: 0, part: 'snow', water: 'ice',
    g: { a: 0xe4ecf2, b: 0xd1dde7, path: 0xa8b6c0, bank: 0x8fb0c8, hill: 0xf2f6f9 } }
};
const envCache = {};
function envFor(theme) {
  if (envCache[theme]) return envCache[theme];
  const c = T3[theme], sky = new Sky(); sky.scale.setScalar(100);
  const u = sky.material.uniforms;
  u.turbidity.value = theme === 'ice' ? 2 : 6; u.rayleigh.value = theme === 'cave' ? 4 : 1.6;
  u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
  u.sunPosition.value.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - c.elev), THREE.MathUtils.degToRad(c.azi));
  const s = new THREE.Scene(); s.add(sky);
  return envCache[theme] = pmrem.fromScene(s).texture;
}

// ---------------- estado del mundo ----------------
let world = null, cur = null, heights = null, R = 2, VN = 0, theme = null;
const sunDir = new THREE.Vector3();
const ents = { mon: new Map(), drop: new Map(), proj: new Map(), fx: new Map() };
let player = null, playerSig = '', npcs = [], portals = [], particles = null, water = null;

function H(x, y) {
  if (!heights) return 0;
  const gx = clamp(x * R, 0, VN - 1.001), gy = clamp(y * R, 0, VN - 1.001);
  const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
  const a = heights[j * VN + i], b = heights[j * VN + i + 1], c = heights[(j + 1) * VN + i], d = heights[(j + 1) * VN + i + 1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

// ---------------- terreno ----------------
function field(m, pred, passes) {
  const n = m.n; let f = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) f[i] = pred(m.tiles[i], i % n, (i / n) | 0) ? 1 : 0;
  for (let p = 0; p < passes; p++) {
    const g = new Float32Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue; s += f[yy * n + xx]; c++;
      }
      g[y * n + x] = s / c;
    }
    f = g;
  }
  return f;
}
function sampleF(f, n, x, y) {
  const u = clamp(x - 0.5, 0, n - 1.001), v = clamp(y - 0.5, 0, n - 1.001), i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
  const a = f[j * n + i], b = f[j * n + i + 1], c = f[(j + 1) * n + i], d = f[(j + 1) * n + i + 1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
function buildTerrain(m) {
  const n = m.n, c = T3[m.def.theme], seed = hashStr(m.id) % 1000;
  VN = n * R + 1; heights = new Float32Array(VN * VN);
  const wf = field(m, t => t === 3, 2), pf = field(m, t => t === 2, 1);
  const bf = field(m, (t, x, y) => x < 2 || y < 2 || x >= n - 2 || y >= n - 2, 3);
  const geo = new THREE.PlaneGeometry(n, n, n * R, n * R); geo.rotateX(-Math.PI / 2); geo.translate(n / 2, 0, n / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const C = k => new THREE.Color(c.g[k]);
  const ca = C('a'), cb = C('b'), cp = C('path'), cpl = C('plaza'), cbk = C('bank'), ch = C('hill'), tmp = new THREE.Color();
  const city = m.def.theme === 'city';
  for (let vy = 0; vy < VN; vy++) for (let vx = 0; vx < VN; vx++) {
    const i = vy * VN + vx, x = vx / R, y = vy / R;
    const w = sampleF(wf, n, x, y), p = sampleF(pf, n, x, y), b = sampleF(bf, n, x, y);
    const nz = fbm(x * 0.13, y * 0.13, seed);
    let h = (nz - 0.5) * (city ? 0.25 : 0.9) - w * 1.1 + b * (m.def.theme === 'cave' ? 4 : 3) * (0.6 + nz) - p * 0.05;
    heights[i] = h; pos.setY(i, h);
    tmp.copy(ca).lerp(cb, fbm(x * 0.35, y * 0.35, seed + 7));
    if (city && Math.hypot(x - 20, y - 20) < 12.5) tmp.copy(cpl).lerp(cp, 0.3 * fbm(x, y, 3));
    tmp.lerp(cp, clamp(p * 1.6, 0, 1));
    tmp.lerp(cbk, clamp((w - 0.15) * 2.2, 0, 1));
    tmp.lerp(ch, clamp(b * 1.5, 0, 0.85));
    const v = 0.93 + hash2(vx, vy, 5) * 0.12; tmp.multiplyScalar(v);
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const map = TEX.ground.clone(), nm = TEX.groundN.clone();
  map.repeat.set(n / 3, n / 3); nm.repeat.set(n / 3, n / 3); map.needsUpdate = nm.needsUpdate = true;
  const mat = M(0xffffff, { map, nm, ns: 0.9, r: m.def.theme === 'ice' ? 0.55 : 0.95 });
  mat.vertexColors = true;
  const t = mesh(geo, mat, 0, 0, 0, world); t.castShadow = false;
  return { wf, pf };
}

function buildWater(m) {
  const n = m.n, kind = T3[m.def.theme].water;
  let mat;
  if (kind === 'lava') {
    const em = TEX.lava.clone(); em.repeat.set(n / 8, n / 8); em.needsUpdate = true;
    mat = M(0x2a0800, { r: 0.6, e: 0xff6a20, ei: 0.9, em }); mat.userData.scroll = em;
  } else {
    const nm = TEX.waterN.clone(); nm.repeat.set(n / 5, n / 5); nm.needsUpdate = true;
    mat = kind === 'ice'
      ? M(0xb4d6ea, { r: 0.12, m: 0.1, nm, ns: 0.25, t: true, op: 0.95 })
      : M(0x1f4f6b, { r: 0.06, m: 0.2, nm, ns: 0.6, t: true, op: 0.86 });
    if (kind !== 'ice') mat.userData.scroll = nm;
  }
  const g = new THREE.PlaneGeometry(n, n); g.rotateX(-Math.PI / 2); g.translate(n / 2, 0, n / 2);
  water = mesh(g, mat, 0, -0.32, 0, world, false); water.receiveShadow = true;
  if (kind === 'lava') { const l = new THREE.PointLight(0xff5a1a, 0, 0); }
}

// ---------------- vegetación y rocas ----------------
function pineGeo() {
  const parts = [[0.95, 1.5, 1.25], [0.75, 1.25, 1.95], [0.52, 1.05, 2.6], [0.3, 0.8, 3.1]].map(([r, h, y]) => {
    const g = new THREE.ConeGeometry(r, h, 9, 2); g.translate(0, y, 0); return g;
  });
  return jitter(mergeGeometries(parts), 0.18, 3);
}
function roundTreeGeo() {
  const parts = [[0, 2.5, 0, 0.95], [0.5, 2.2, 0.3, 0.7], [-0.45, 2.25, -0.2, 0.72], [0.1, 3.0, -0.1, 0.65]].map(([x, y, z, r]) => {
    const g = new THREE.IcosahedronGeometry(r, 2); g.translate(x, y, z); return g;
  });
  return jitter(mergeGeometries(parts), 0.3, 9);
}
function instanced(geo, mat, list, shadow = true) {
  const im = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D();
  list.forEach((t, i) => {
    o.position.set(t.x, t.y, t.z); o.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0); o.scale.setScalar(t.s); if (t.sy) o.scale.y *= t.sy;
    o.updateMatrix(); im.setMatrixAt(i, o.matrix); if (t.c) im.setColorAt(i, t.c);
  });
  im.castShadow = shadow; im.receiveShadow = true; world.add(im); im.userData.list = list; return im;
}
let occl = [];
const _mo = new THREE.Object3D();
function updOcclusion() {
  const p = G.p; if (!p || !occl.length) return;
  const cx = camera.position.x, cz = camera.position.z, dx = p.x - cx, dz = p.y - cz, L2 = dx * dx + dz * dz || 1;
  for (const im of occl) {
    const list = im.userData.list; let dirty = false;
    list.forEach((t, i) => {
      const u = ((t.x - cx) * dx + (t.z - cz) * dz) / L2;
      let hide = false;
      if (u > -0.1 && u < 1.08) { const qx = cx + dx * u - t.x, qz = cz + dz * u - t.z; hide = qx * qx + qz * qz < 2.6 * t.s * t.s; }
      if (hide !== !!t.hid) {
        t.hid = hide; dirty = true;
        _mo.position.set(t.x, t.y, t.z); _mo.rotation.set(0, t.ry || 0, 0); _mo.scale.setScalar(hide ? 0.0001 : t.s); if (t.sy && !hide) _mo.scale.y *= t.sy;
        _mo.updateMatrix(); im.setMatrixAt(i, _mo.matrix);
      }
    });
    if (dirty) im.instanceMatrix.needsUpdate = true;
  }
}
function buildFlora(m, f) {
  occl = [];
  const n = m.n, th = m.def.theme, rnd = mulberry32(hashStr(m.id + 'flora'));
  const trees = [], rocks = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const t = m.tiles[y * n + x];
    if (t !== 4 && t !== 5) continue;
    const px = x + 0.5 + (rnd() - 0.5) * 0.5, py = y + 0.5 + (rnd() - 0.5) * 0.5;
    const e = { x: px, y: H(px, py) - 0.05, z: py, ry: rnd() * 6.28, s: 0.8 + rnd() * 0.5 };
    (t === 4 ? trees : rocks).push(e);
    const edge = x < 2 || y < 2 || x >= n - 2 || y >= n - 2;
    if (t === 4 && edge && rnd() < 0.6) { const px2 = x + rnd(), py2 = y + rnd(); trees.push({ x: px2, y: H(px2, py2) - 0.05, z: py2, ry: rnd() * 6.28, s: 0.9 + rnd() * 0.6 }); }
  }
  const col = (a, b) => trees.forEach(t => t.c = new THREE.Color(a).lerp(new THREE.Color(b), rnd()));
  if (th === 'cave') {
    const g = jitter(new THREE.ConeGeometry(0.5, 2.8, 8, 4), 0.25, 5); g.translate(0, 1.3, 0);
    const mat = M(0x5d4a3c, { map: TEX.rock, nm: TEX.rockN, ns: 1, r: 0.9 });
    trees.forEach(t => { t.sy = 0.7 + rnd() * 0.9; });
    occl.push(instanced(g, mat, trees));
  } else {
    const trunkG = new THREE.CylinderGeometry(0.09, 0.16, th === 'city' ? 2.0 : 1.4, 7); trunkG.translate(0, th === 'city' ? 1.0 : 0.7, 0);
    occl.push(instanced(trunkG, M(0x4a3426, { map: TEX.rock, nm: TEX.rockN, r: 0.95 }), trees));
    const fol = th === 'city' ? roundTreeGeo() : pineGeo();
    const fm = M(0xffffff, { r: 0.9, nm: TEX.furN, ns: 0.6 });
    if (th === 'ice') col(0x2b4a3a, 0xe9f1f6); else if (th === 'city') col(0x2f6a28, 0x4f8a34); else col(0x173f1c, 0x2d5d2a);
    occl.push(instanced(fol, fm, trees));
  }
  if (rocks.length) {
    const g = jitter(new THREE.DodecahedronGeometry(0.55, 1), 0.35, 7); g.scale(1, 0.65, 1); g.translate(0, 0.2, 0);
    instanced(g, M(th === 'ice' ? 0x9fb0bd : 0x7d7466, { map: TEX.rock, nm: TEX.rockN, ns: 1.2, r: 0.9 }), rocks);
  }
  // hierba
  if (th === 'forest' || th === 'city') {
    const blades = [];
    for (let k = 0; k < 5; k++) {
      const b = new THREE.ConeGeometry(0.028, 0.32 + k * 0.05, 3); b.translate(0, 0.16, 0);
      b.rotateZ((k - 2) * 0.18); b.translate((k - 2) * 0.05, 0, ((k * 7) % 5 - 2) * 0.04); blades.push(b);
    }
    const tuft = mergeGeometries(blades), list = [];
    for (let i = 0; i < 9000 && list.length < 7000; i++) {
      const x = 2 + rnd() * (n - 4), y = 2 + rnd() * (n - 4), t = m.tiles[Math.floor(y) * n + Math.floor(x)];
      if (t > 1 || sampleF(f.pf, n, x, y) > 0.25 || sampleF(f.wf, n, x, y) > 0.08) continue;
      if (th === 'city' && Math.hypot(x - 20, y - 20) < 13) continue;
      list.push({ x, y: H(x, y), z: y, ry: rnd() * 6.28, s: 0.7 + rnd() * 0.8, c: new THREE.Color(th === 'city' ? 0x5f8a36 : 0x3f7a2a).lerp(new THREE.Color(0x9bb04a), rnd() * 0.5) });
    }
    instanced(tuft, M(0xffffff, { r: 0.85 }), list, false);
  }
}

// ---------------- ciudad ----------------
function buildCity(m) {
  const plaster = M(0xd9ccb0, { map: TEX.ground, nm: TEX.groundN, ns: 0.6, r: 0.9 });
  const wood = M(0x5a3b26, { r: 0.85, nm: TEX.furN });
  const roof = M(0x7a3626, { map: TEX.rock, nm: TEX.rockN, ns: 0.8, r: 0.8 });
  const stone = M(0x8f8a82, { map: TEX.rock, nm: TEX.rockN, ns: 1, r: 0.9 });
  for (const hs of (m.houses || [])) {
    const g = new THREE.Group(); g.position.set(hs.x + 0.5, H(hs.x + 0.5, hs.y + 0.5), hs.y + 0.5); g.rotation.y = hs.r; world.add(g);
    mesh(new THREE.BoxGeometry(3.4, 0.5, 3.4), stone, 0, 0.1, 0, g);
    mesh(new THREE.BoxGeometry(3.2, 2.5, 3.2), plaster, 0, 1.6, 0, g);
    for (const [x, z] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) mesh(new THREE.BoxGeometry(0.2, 2.6, 0.2), wood, x, 1.6, z, g);
    mesh(new THREE.BoxGeometry(3.3, 0.18, 3.3), wood, 0, 2.85, 0, g);
    const rf = mesh(new THREE.ConeGeometry(2.75, 1.9, 4), roof, 0, 3.85, 0, g); rf.rotation.y = Math.PI / 4;
    mesh(new THREE.BoxGeometry(0.4, 1.2, 0.4), stone, 0.8, 4.1, -0.6, g);
    mesh(new THREE.BoxGeometry(0.8, 1.4, 0.08), wood, 0, 1.05, 1.62, g);
    const win = M(0x2a1a0a, { e: 0xffb050, ei: 1.4 });
    mesh(new THREE.BoxGeometry(0.5, 0.5, 0.06), win, -1.0, 1.9, 1.62, g, false);
    mesh(new THREE.BoxGeometry(0.5, 0.5, 0.06), win, 1.0, 1.9, 1.62, g, false);
  }
  // fuente
  const f = m.def.fountain;
  if (f) {
    const g = new THREE.Group(); g.position.set(f.x + 0.5, 0, f.y + 0.5); world.add(g);
    const rim = mesh(new THREE.TorusGeometry(1.75, 0.2, 10, 40), stone, 0, -0.05, 0, g); rim.rotation.x = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(0.22, 0.32, 1.6, 12), stone, 0, 0.3, 0, g);
    mesh(new THREE.CylinderGeometry(0.7, 0.25, 0.25, 20), stone, 0, 1.15, 0, g);
    const spray = mesh(new THREE.SphereGeometry(0.3, 16, 10), M(0xbfe8ff, { e: 0x6fc3ff, ei: 0.6, t: true, op: 0.55 }), 0, 1.45, 0, g, false);
    spray.userData.spray = true; g.userData.spray = spray;
  }
  // antorchas de la plaza
  const flameMat = M(0xffa040, { e: 0xff7a1a, ei: 3 });
  for (let a = 0; a < 6; a++) {
    const x = 20 + Math.cos(a / 6 * 6.28 + 0.3) * 11, y = 20 + Math.sin(a / 6 * 6.28 + 0.3) * 11;
    if (!walkable(x, y)) continue;
    const g = new THREE.Group(); g.position.set(x, H(x, y), y); world.add(g);
    mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.2, 8), M(0x2a2a2a, { m: 0.8, r: 0.4 }), 0, 1.1, 0, g);
    mesh(new THREE.SphereGeometry(0.12, 10, 8), flameMat, 0, 2.3, 0, g, false);
  }
}

// ---------------- portales ----------------
const PORTAL_COL = { ciudad: 0xffd54f, bosque: 0x66bb6a, cavernas: 0xff7043, ruinas: 0x4fc3f7 };
function buildPortal(pt, m) {
  const c = PORTAL_COL[pt.to], x = pt.x + 0.5, y = pt.y + 0.5;
  const g = new THREE.Group(); g.position.set(x, H(x, y), y); world.add(g);
  const sp = m.def.spawn; g.rotation.y = Math.atan2(sp.x - pt.x, sp.y - pt.y);
  const stone = M(0x77726a, { map: TEX.rock, nm: TEX.rockN, ns: 1.2, r: 0.85 });
  const arch = mesh(new THREE.TorusGeometry(1.25, 0.18, 10, 32, Math.PI), stone, 0, 1.3, 0, g);
  mesh(new THREE.BoxGeometry(0.42, 1.35, 0.42), stone, -1.25, 0.65, 0, g); mesh(new THREE.BoxGeometry(0.42, 1.35, 0.42), stone, 1.25, 0.65, 0, g);
  mesh(new THREE.CylinderGeometry(1.6, 1.75, 0.18, 24), stone, 0, 0.05, 0, g);
  const shape = new THREE.Shape(); shape.moveTo(-1.08, 0); shape.lineTo(-1.08, 1.3); shape.absarc(0, 1.3, 1.08, Math.PI, 0, true); shape.lineTo(1.08, 0); shape.lineTo(-1.08, 0);
  const vg = new THREE.ShapeGeometry(shape, 24); vg.translate(0, 0.14, 0);
  const veil = new THREE.Mesh(vg, glowMat(c, 0.45)); g.add(veil);
  const swirl = new THREE.Mesh(new THREE.RingGeometry(0.2, 1.0, 40, 1, 0, Math.PI * 1.6), glowMat(0xffffff, 0.35)); swirl.position.set(0, 1.25, 0.01); g.add(swirl);
  const light = new THREE.PointLight(c, 6, 7, 1.6); light.position.set(0, 1.3, 0.6); g.add(light);
  arch.userData.no = 1;
  portals.push({ g, veil, swirl, light });
}

// ---------------- personajes (humanoides) ----------------
const ARMOR3 = [{ c: 0x6b4a32, r: 0.8, m: 0 }, { c: 0xb87333, r: 0.35, m: 0.9 }, { c: 0x3d7a38, r: 0.38, m: 0.65 }, { c: 0xc9d1d8, r: 0.2, m: 1 }, { c: 0x9e1b1b, r: 0.28, m: 0.85 }];
function tierMat(it) {
  const a = ARMOR3[it.tier] || ARMOR3[0];
  const mt = M(a.c, { r: a.r, m: a.m, nm: TEX.rockN, ns: 0.25 });
  if (it.exc) { mt.emissive.set(0x3cff00); mt.emissiveIntensity = 0.1; }
  else if (it.lvl >= 9) { mt.emissive.set(0xffc040); mt.emissiveIntensity = 0.12; }
  return mt;
}
function glowOf(lvl, t) {
  if (lvl >= 11) return { c: new THREE.Color().setHSL((t * 0.4) % 1, 1, 0.6), i: 2.6 };
  if (lvl >= 9) return { c: new THREE.Color(0xffc93c), i: 1.9 };
  if (lvl >= 7) return { c: new THREE.Color(0xfff3a0), i: 0.8 };
  return null;
}
const ORB_COL = [0x90caf9, 0x80deea, 0xb388ff, 0xea80fc, 0xff6e6e];

function attachWeapon(Hm, w) {
  const steel = M(w.tier >= 4 ? 0xb05050 : 0xd8dde3, { m: 1, r: 0.22 });
  const gold = M(0xc9a040, { m: 1, r: 0.3 }), leather = M(0x3a2418, { r: 0.8 });
  let glowM = steel;
  if (w.wtype === 'espada') {
    const g = new THREE.Group(); g.rotation.x = Hm.kind === 'real' ? 0 : Math.PI / 2 - 0.5; Hm.handR.add(g);
    mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.22, 8), leather, 0, 0, 0, g);
    mesh(new THREE.SphereGeometry(0.04, 8, 6), gold, 0, -0.12, 0, g);
    mesh(new THREE.BoxGeometry(0.26 + w.tier * 0.03, 0.045, 0.06), gold, 0, 0.12, 0, g);
    const L = 0.8 + w.tier * 0.08;
    mesh(new THREE.BoxGeometry(0.07 + w.tier * 0.008, L, 0.018), steel, 0, 0.14 + L / 2, 0, g);
    const tip = mesh(new THREE.ConeGeometry(0.05, 0.14, 4), steel, 0, 0.14 + L + 0.07, 0, g); tip.scale.z = 0.3; tip.rotation.y = Math.PI / 4;
  } else if (w.wtype === 'baculo') {
    const g = new THREE.Group(); if (Hm.kind === 'real') { g.rotation.x = Math.PI; g.position.y = 0.3; } Hm.handR.add(g);
    mesh(new THREE.CylinderGeometry(0.026, 0.034, 1.8, 8), M(0x4e3424, { r: 0.85, nm: TEX.furN }), 0, 0.35, 0, g);
    glowM = M(w.orb ?? ORB_COL[w.tier] ?? 0x90caf9, { e: w.orb ?? ORB_COL[w.tier] ?? 0x90caf9, ei: 1.8, r: 0.2 });
    glowM.userData.base = { c: glowM.emissive.clone(), i: 1.8 };
    mesh(new THREE.SphereGeometry(0.1, 16, 12), glowM, 0, 1.33, 0, g, false);
    for (let k = 0; k < 3; k++) { const cl = mesh(new THREE.ConeGeometry(0.025, 0.22, 5), gold, Math.cos(k * 2.1) * 0.09, 1.3, Math.sin(k * 2.1) * 0.09, g); cl.rotation.z = -Math.cos(k * 2.1) * 0.5; cl.rotation.x = Math.sin(k * 2.1) * 0.5; }
  } else {
    const pts = [[0, 0.02, -0.6], [0, -0.14, -0.32], [0, -0.2, 0], [0, -0.14, 0.32], [0, 0.02, 0.6]].map(p => new THREE.Vector3(...p));
    const curve = new THREE.CatmullRomCurve3(pts);
    glowM = M([0x8d6e63, 0x6d4c41, 0x9ccc65, 0x4db6ac, 0xc0392b][w.tier] || 0x8d6e63, { r: 0.5, m: w.tier >= 2 ? 0.5 : 0 });
    mesh(new THREE.TubeGeometry(curve, 24, 0.024, 6), glowM, 0, 0, 0, Hm.handL);
    const sg = new THREE.BufferGeometry().setFromPoints([pts[0], new THREE.Vector3(0, 0.06, 0), pts[4]]);
    const str = new THREE.Line(sg, new THREE.LineBasicMaterial({ color: 0xeeeeee })); Hm.handL.add(str); Hm.string = sg;
  }
  Hm.weaponMat = glowM; Hm.weaponLvl = w.lvl || 0; Hm.wtype = w.wtype; Hm.customGlow = w.glow;
}

function wingShape() {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.bezierCurveTo(0.25, 0.55, 0.8, 0.78, 1.1, 0.48);
  s.bezierCurveTo(0.92, 0.36, 0.96, 0.18, 0.8, 0.04); s.bezierCurveTo(0.7, -0.08, 0.62, -0.24, 0.5, -0.36);
  s.bezierCurveTo(0.4, -0.22, 0.25, -0.2, 0, -0.12); return s;
}
function attachWings(Hm, w) {
  const geo = new THREE.ShapeGeometry(wingShape(), 18);
  const fen = w.tier === 1, gl = (w.lvl || 0) * 0.05;
  const outer = fen ? M(0xff5a1f, { e: 0xff3a0a, ei: 1.6 + gl, ds: true, r: 0.5, t: true, op: 0.96 })
                    : M(0xe8eef6, { e: 0xbfe3ff, ei: 0.04 + gl * 0.3, ds: true, r: 0.55, t: true, op: 0.93 });
  const inner = fen ? M(0xffd54f, { e: 0xffb300, ei: 2.2 + gl, ds: true, r: 0.5 })
                    : M(0xd0dcea, { e: 0x9fc8ff, ei: 0.06 + gl * 0.3, ds: true, r: 0.6 });
  Hm.wings = [];
  for (const s of [-1, 1]) {
    const piv = new THREE.Group(); if (Hm.back) { piv.position.set(s * 0.07, 0.12, -0.14); Hm.back.add(piv); } else { piv.position.set(s * 0.07, 1.47, -0.17); Hm.body.add(piv); }
    const a = new THREE.Mesh(geo, outer); a.scale.set(s * 1.2, 1.2, 1); a.castShadow = true; piv.add(a);
    const b = new THREE.Mesh(geo, inner); b.scale.set(s * 0.78, 0.78, 1); b.position.z = 0.01; piv.add(b);
    Hm.wings.push({ piv, s });
  }
}

function buildHumanoid(o) {
  const Hm = { root: new THREE.Group(), body: new THREE.Group() };
  Hm.root.add(Hm.body); const body = Hm.body;
  const skin = M(o.skin ?? 0xe0ac7e, { r: o.skinR ?? 0.6 });
  const cloth = M(o.cloth ?? 0x555555, { r: 0.92, nm: TEX.furN, ns: 0.4, ds: !!o.robe });
  const pants = M(o.pants ?? 0x34302b, { r: 0.9, nm: TEX.furN, ns: 0.3 });
  const armorM = o.armor ? tierMat(o.armor) : (o.armorMat || cloth);
  const bootM = o.boots ? tierMat(o.boots) : M(0x3b2a1e, { r: 0.75 });
  Hm.legs = [-1, 1].map(s => {
    const p = new THREE.Group(); p.position.set(s * 0.12, 0.95, 0); body.add(p);
    if (!o.robe) mesh(new THREE.CapsuleGeometry(0.088, 0.52, 4, 10), (o.armor && o.armor.tier >= 3) ? armorM : pants, 0, -0.38, 0, p);
    mesh(new THREE.BoxGeometry(0.17, 0.18, 0.28), bootM, 0, -0.86, 0.03, p);
    return p;
  });
  if (o.robe) mesh(new THREE.CylinderGeometry(0.2, 0.44, 0.92, 20, 1, true), cloth, 0, 0.52, 0, body);
  const torso = mesh(new THREE.CapsuleGeometry(0.21, 0.38, 4, 16), armorM, 0, 1.3, 0, body); torso.scale.set(1, 1, 0.7);
  mesh(new THREE.CylinderGeometry(0.225, 0.225, 0.08, 16), M(0x2b1d14, { r: 0.6 }), 0, 1.04, 0, body).scale.set(1, 1, 0.74);
  if (o.armor && o.armor.tier >= 2) for (const s of [-1, 1]) {
    const sh = mesh(new THREE.SphereGeometry(0.14, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), armorM, s * 0.3, 1.52, 0, body); sh.scale.set(1.25, 0.9, 1.1);
  }
  mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.12, 10), skin, 0, 1.63, 0, body);
  Hm.arms = [-1, 1].map(s => {
    const p = new THREE.Group(); p.position.set(s * 0.31, 1.53, 0); p.rotation.z = s * 0.08; body.add(p);
    mesh(new THREE.CapsuleGeometry(0.068, 0.5, 4, 10), o.armor ? armorM : cloth, 0, -0.3, 0, p);
    mesh(new THREE.SphereGeometry(0.072, 10, 8), o.gloves ? armorM : skin, 0, -0.62, 0, p);
    return p;
  });
  Hm.handR = new THREE.Group(); Hm.handR.position.y = -0.64; Hm.arms[0].add(Hm.handR);
  Hm.handL = new THREE.Group(); Hm.handL.position.y = -0.64; Hm.arms[1].add(Hm.handL);
  const head = Hm.head = new THREE.Group(); head.position.y = 1.78; body.add(head);
  mesh(new THREE.SphereGeometry(0.16, 24, 18), skin, 0, 0, 0, head);
  const eyeM = o.eyeGlow ? M(0x000000, { e: o.eyeGlow, ei: 3 }) : M(0x1a1a1a, { r: 0.2 });
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.022, 8, 6), eyeM, s * 0.055, 0.02, 0.145, head, false);
  if (o.helm) {
    const hm = tierMat(o.helm);
    mesh(new THREE.SphereGeometry(0.188, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.6), hm, 0, 0.02, 0, head);
    mesh(new THREE.BoxGeometry(0.035, 0.16, 0.04), hm, 0, -0.02, 0.172, head);
    if (o.helm.tier >= 2) mesh(new THREE.BoxGeometry(0.04, 0.17, 0.34), M(0xb71c1c, { r: 0.9, nm: TEX.furN }), 0, 0.22, -0.04, head);
  } else if (o.hat) {
    const hm = M(o.hatCol ?? 0x2d1f5a, { r: 0.9, nm: TEX.furN });
    mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.025, 24), hm, 0, 0.1, 0, head);
    const cone = mesh(new THREE.ConeGeometry(0.17, 0.52, 18), hm, 0, 0.36, -0.03, head); cone.rotation.x = -0.25;
  } else if (o.hood) {
    const hd = mesh(new THREE.SphereGeometry(0.2, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), cloth, 0, 0.03, -0.02, head); hd.scale.set(1, 1.15, 1.05);
  } else if (o.hair != null) {
    const hm = M(o.hair, { r: 0.85, nm: TEX.furN, ns: 0.8 });
    const hr = mesh(new THREE.SphereGeometry(0.172, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), hm, 0, 0.01, -0.01, head); hr.rotation.x = -0.3;
    if (o.pony) { const pt = mesh(new THREE.CapsuleGeometry(0.05, 0.3, 4, 8), hm, 0, -0.12, -0.18, head); pt.rotation.x = 0.4; }
  }
  if (o.ears) for (const s of [-1, 1]) { const e = mesh(new THREE.ConeGeometry(0.05, 0.22, 6), skin, s * 0.17, 0.04, -0.02, head); e.rotation.z = -s * 1.2; }
  if (o.crown) {
    const gm = M(0xffcc33, { m: 1, r: 0.25, e: 0xffa000, ei: 0.3 });
    mesh(new THREE.CylinderGeometry(0.17, 0.16, 0.08, 12, 1, true), gm, 0, 0.13, 0, head);
    for (let k = 0; k < 6; k++) mesh(new THREE.ConeGeometry(0.03, 0.12, 5), gm, Math.cos(k * 1.047) * 0.16, 0.22, Math.sin(k * 1.047) * 0.16, head);
  }
  if (o.cape != null) {
    const cg = new THREE.PlaneGeometry(0.56, 1.0, 1, 6); cg.translate(0, -0.5, 0);
    const cp = mesh(cg, M(o.cape, { r: 0.95, nm: TEX.furN, ns: 0.6, ds: true }), 0, 1.55, -0.17, body); cp.rotation.x = 0.12; Hm.cape = cp;
  }
  if (o.weapon) attachWeapon(Hm, o.weapon);
  if (o.wings) attachWings(Hm, o.wings);
  if (o.aura) {
    const a = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.85, 48), glowMat(o.aura, 0.5)); a.rotation.x = -Math.PI / 2; a.position.y = 0.05; Hm.root.add(a); Hm.aura = a;
    const a2 = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 1.4, 24, 1, true), glowMat(o.aura, 0.08)); a2.position.y = 0.7; Hm.root.add(a2); Hm.aura2 = a2;
  }
  Hm.kind = 'humanoid'; Hm.cls = o.cls;
  return Hm;
}

function animHumanoid(Hm, s, dt, t) {
  const mv = s.moving ? 1 : 0, w = s.walk || 0;
  Hm.legs[0].rotation.x = Math.sin(w) * 0.65 * mv; Hm.legs[1].rotation.x = -Math.sin(w) * 0.65 * mv;
  Hm.body.position.y = mv ? Math.abs(Math.sin(w)) * 0.05 : Math.sin(t * 2) * 0.01;
  let aR = -Math.sin(w) * 0.5 * mv, aL = Math.sin(w) * 0.5 * mv, zR = -0.08;
  if (Hm.wtype === 'arco') aL = -0.5 + aL * 0.3;
  const atk = s.atk || 0;
  if (atk > 0) {
    if (Hm.wtype === 'espada' || !Hm.wtype) { const k = 1 - atk / (s.atkDur || 0.25); aR = -2.7 + k * 2.4; zR = -0.3 + k * 0.3; }
    else if (Hm.wtype === 'baculo') { aR = -1.3; }
    else { aL = -1.5; aR = -1.4; }
  }
  Hm.arms[0].rotation.x = aR; Hm.arms[0].rotation.z = zR; Hm.arms[1].rotation.x = aL;
  if (Hm.wings) for (const wg of Hm.wings) wg.piv.rotation.y = wg.s * (0.5 + Math.sin(t * 3.2) * 0.28);
  if (Hm.cape) Hm.cape.rotation.x = 0.12 + mv * 0.35 + Math.sin(t * 3) * 0.04;
  if (Hm.aura) { Hm.aura.rotation.z += dt; Hm.aura.material.opacity = 0.4 + Math.sin(t * 3) * 0.12; }
  if (Hm.weaponMat) {
    const g = Hm.customGlow ? { c: new THREE.Color(Hm.customGlow), i: 2.2 } : glowOf(Hm.weaponLvl, t);
    const base = Hm.weaponMat.userData.base;
    if (g) { Hm.weaponMat.emissive.copy(g.c); Hm.weaponMat.emissiveIntensity = g.i * (0.85 + Math.sin(t * 4) * 0.15); }
    else if (base) { Hm.weaponMat.emissive.copy(base.c); Hm.weaponMat.emissiveIntensity = base.i; }
  }
}

// ---------------- personajes realistas (glTF con esqueleto) ----------------
const MODELS = {};
async function loadModels() {
  const urls = window.__MODELS || { soldier: 'assets/Soldier.glb', michelle: 'assets/Michelle.glb' };
  const L = new GLTFLoader();
  // data: URLs se decodifican a mano (sin fetch) para que funcione dentro de iframes con CSP estricta
  const get = u => {
    if (!u.startsWith('data:')) return L.loadAsync(u);
    const bin = atob(u.slice(u.indexOf(',') + 1)), buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return L.parseAsync(buf.buffer, '');
  };
  let s, m;
  try { [s, m] = await Promise.all([get(urls.soldier), get(urls.michelle)]); }
  catch (e) {
    console.warn('modelos: reintento sin ImageBitmap', e);
    const cib = window.createImageBitmap; window.createImageBitmap = undefined;
    try { [s, m] = await Promise.all([get(urls.soldier), get(urls.michelle)]); } finally { window.createImageBitmap = cib; }
  }
  const clips = {}; for (const c of s.animations) clips[c.name.toLowerCase()] = c;
  const strip = c => { const k = c.clone(); k.tracks = k.tracks.filter(t => !t.name.endsWith('.position')); return k; };
  MODELS.soldier = prepModel(s.scene, clips);
  MODELS.michelle = prepModel(m.scene, { idle: strip(clips.idle), walk: strip(clips.walk), run: strip(clips.run) });
}
function prepModel(sc, clips) {
  sc.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(sc), h = box.max.y - box.min.y;
  sc.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
  return { scene: sc, clips, scale: 1.8 / h, minY: box.min.y };
}
function socket(bone) {
  const g = new THREE.Group(); bone.add(g);
  const ws = new THREE.Vector3(); bone.getWorldScale(ws); g.scale.set(1 / ws.x, 1 / ws.y, 1 / ws.z); return g;
}
const TIER_TINT = [0xa88462, 0xd8a070, 0x9cc89a, 0xffffff, 0xe06a6a];
function buildChar(o) {
  const base = o.model && MODELS[o.model]; if (!base) return buildHumanoid(o);
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), kind: 'real', cls: o.cls }; Hm.root.add(Hm.body);
  const k = o.scale || 1, m = SkeletonUtils.clone(base.scene);
  m.scale.setScalar(base.scale * k); m.position.y = -base.minY * base.scale * k; Hm.body.add(m);
  const a = o.armor, girl = o.model === 'michelle';
  m.traverse(c => {
    if (!c.isMesh) return;
    c.material = c.material.clone(); const mt = c.material, visor = /visor/i.test(c.name);
    if (visor) { if (o.eyeGlow) { mt.emissive = new THREE.Color(o.eyeGlow); mt.emissiveIntensity = 2.5; } return; }
    let tint = o.tint != null ? new THREE.Color(o.tint) : null;
    if (a) tint = new THREE.Color(TIER_TINT[a.tier] || 0xffffff);
    if (tint) mt.color.copy(new THREE.Color(0xffffff).lerp(tint, o.tintK ?? (girl ? 0.35 : 0.5)));
    if (a && !girl) { mt.metalness = a.tier >= 1 ? 0.55 + a.tier * 0.1 : 0.1; mt.roughness = a.tier >= 3 ? 0.3 : 0.55; }
    if (o.metal != null) { mt.metalness = o.metal; mt.roughness = 0.3; }
    if (a && a.exc) { mt.emissive = new THREE.Color(0x2aff00); mt.emissiveIntensity = 0.08; }
    else if (a && a.lvl >= 9) { mt.emissive = new THREE.Color(0xffb020); mt.emissiveIntensity = 0.08; }
  });
  Hm.mixer = new THREE.AnimationMixer(m); Hm.acts = {};
  for (const n of ['idle', 'walk', 'run']) if (base.clips[n]) Hm.acts[n] = Hm.mixer.clipAction(base.clips[n]);
  Hm.cur = Hm.acts.idle; Hm.cur.play(); Hm.mixer.update(Math.random() * 2);
  m.updateMatrixWorld(true);
  const B = n => m.getObjectByName('mixamorig' + n);
  Hm.bones = { ra: B('RightArm'), rfa: B('RightForeArm'), la: B('LeftArm'), lfa: B('LeftForeArm'), sp: B('Spine1') };
  const gR = socket(B('RightHand')), gL = socket(B('LeftHand'));
  Hm.handR = new THREE.Group(); Hm.handR.position.set(0, 0.08, 0.02); Hm.handR.rotation.set(GRIP.rx, GRIP.ry, GRIP.rz); gR.add(Hm.handR);
  Hm.handL = new THREE.Group(); Hm.handL.position.set(0, 0.08, 0.02); Hm.handL.rotation.set(GRIP.lx, GRIP.ly, GRIP.lz); gL.add(Hm.handL);
  Hm.back = socket(B('Spine2')); Hm.headS = socket(B('Head'));
  if (o.hat) {
    const hm = M(o.hatCol ?? 0x2d1f5a, { r: 0.9, nm: TEX.furN });
    mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 24), hm, 0, 0.2, 0, Hm.headS);
    const cone = mesh(new THREE.ConeGeometry(0.15, 0.48, 18), hm, 0, 0.44, -0.03, Hm.headS); cone.rotation.x = -0.25;
  }
  if (o.crown) {
    const gm = M(0xffcc33, { m: 1, r: 0.25, e: 0xffa000, ei: 0.3 });
    mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.07, 12, 1, true), gm, 0, 0.22, 0, Hm.headS);
    for (let i = 0; i < 6; i++) mesh(new THREE.ConeGeometry(0.025, 0.1, 5), gm, Math.cos(i * 1.047) * 0.125, 0.29, Math.sin(i * 1.047) * 0.125, Hm.headS);
  }
  if (o.weapon) attachWeapon(Hm, o.weapon);
  if (o.wings) attachWings(Hm, o.wings);
  if (o.aura) {
    const r = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.85, 48), glowMat(o.aura, 0.5)); r.rotation.x = -Math.PI / 2; r.position.y = 0.05; Hm.root.add(r); Hm.aura = r;
    const r2 = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 1.9, 24, 1, true), glowMat(o.aura, 0.025)); r2.position.y = 0.95; Hm.root.add(r2);
  }
  return Hm;
}
const GRIP = { rx: 1.3, ry: 0, rz: 0, lx: 0, ly: 0, lz: 0 };
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _ax = new THREE.Vector3();
function rotBone(bone, x, y, z, ang, Hm) {
  if (!bone || !ang) return;
  bone.parent.getWorldQuaternion(_q1); Hm.root.getWorldQuaternion(_q2);
  _ax.set(x, y, z).applyQuaternion(_q2); _q3.setFromAxisAngle(_ax, ang);
  const inv = _q1.clone().invert(); bone.quaternion.premultiply(inv.multiply(_q3).multiply(_q1));
}
function animReal(Hm, s, dt, t) {
  const want = s.moving ? (s.run ? 'run' : 'walk') : 'idle', nx = Hm.acts[want] || Hm.acts.idle;
  if (nx !== Hm.cur) { nx.reset().play(); Hm.cur.crossFadeTo(nx, 0.2, false); Hm.cur = nx; }
  Hm.mixer.update(dt);
  const atk = s.atk || 0;
  if (atk > 0 || Hm.wtype === 'arco' || Hm.wtype === 'baculo') {
    Hm.root.updateMatrixWorld(true);
    if (atk > 0) {
      const k = 1 - atk / (s.atkDur || 0.25);
      if (Hm.wtype === 'baculo') { rotBone(Hm.bones.ra, 1, 0, 0, -1.4, Hm); }
      else if (Hm.wtype === 'arco') { rotBone(Hm.bones.la, 1, 0, 0, -1.5, Hm); rotBone(Hm.bones.ra, 1, 0, 0, -1.3, Hm); rotBone(Hm.bones.rfa, 0, 1, 0, 0.6, Hm); }
      else { rotBone(Hm.bones.sp, 0, 1, 0, 0.5 - k * 1.0, Hm); rotBone(Hm.bones.ra, 1, 0, 0, -2.7 + k * 2.3, Hm); }
    }
  }
  if (Hm.wings) for (const wg of Hm.wings) wg.piv.rotation.y = wg.s * (0.5 + Math.sin(t * 3.2) * 0.28);
  if (Hm.aura) { Hm.aura.rotation.z += dt; Hm.aura.material.opacity = 0.22 + Math.sin(t * 3) * 0.08; }
  if (Hm.weaponMat) {
    const g = Hm.customGlow ? { c: new THREE.Color(Hm.customGlow), i: 2.2 } : glowOf(Hm.weaponLvl, t), base = Hm.weaponMat.userData.base;
    if (g) { Hm.weaponMat.emissive.copy(g.c); Hm.weaponMat.emissiveIntensity = g.i * (0.85 + Math.sin(t * 4) * 0.15); }
    else if (base) { Hm.weaponMat.emissive.copy(base.c); Hm.weaponMat.emissiveIntensity = base.i; }
  }
}
function animAny(Hm, s, dt, t) { if (Hm.kind === 'real') animReal(Hm, s, dt, t); else animHumanoid(Hm, s, dt, t); }

// ---------------- monstruos ----------------
function furM(c) { return M(c, { r: 0.95, nm: TEX.furN, ns: 1 }); }
function buildSpider(d) {
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), legs: [], kind: 'spider' }; Hm.root.add(Hm.body);
  const fm = furM(d.color), dark = furM(0x2a1d16);
  const ab = mesh(new THREE.SphereGeometry(0.42, 20, 14), fm, 0, 0.5, -0.38, Hm.body); ab.scale.set(1, 0.82, 1.2);
  mesh(new THREE.SphereGeometry(0.26, 16, 12), dark, 0, 0.42, 0.18, Hm.body);
  const ey = M(0x000000, { e: 0xff1a1a, ei: 3 });
  for (const [x, y] of [[-0.07, 0.5], [0.07, 0.5], [-0.12, 0.46], [0.12, 0.46]]) mesh(new THREE.SphereGeometry(0.03, 8, 6), ey, x, y, 0.42, Hm.body, false);
  for (let i = 0; i < 8; i++) {
    const s = i < 4 ? 1 : -1, k = i % 4;
    const p = new THREE.Group(); p.position.set(s * 0.15, 0.42, 0.28 - k * 0.14); p.rotation.y = s * (0.5 + k * 0.32) * (k < 2 ? 1 : 1) + (s > 0 ? 0 : Math.PI) - (s > 0 ? 0 : 0);
    p.rotation.y = (s > 0 ? 0 : Math.PI) + s * (-0.6 + k * 0.4);
    Hm.body.add(p);
    const u = mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.5, 6), dark, 0.2, 0.14, 0, p); u.rotation.z = -1.0;
    const l = mesh(new THREE.CylinderGeometry(0.028, 0.012, 0.6, 6), dark, 0.52, -0.12, 0, p); l.rotation.z = 0.55;
    Hm.legs.push(p);
  }
  return Hm;
}
function buildBeast(d, type) {
  const yeti = type === 'yeti';
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), legs: [], kind: 'beast' }; Hm.root.add(Hm.body);
  const fm = furM(d.color), dark = furM(yeti ? 0x9aa9b3 : 0x3a3a3a);
  const tb = mesh(new THREE.CapsuleGeometry(yeti ? 0.38 : 0.27, 0.7, 6, 14), fm, 0, 0.72, 0, Hm.body); tb.rotation.x = Math.PI / 2;
  const hd = new THREE.Group(); hd.position.set(0, 0.98, 0.62); Hm.body.add(hd); Hm.head = hd;
  mesh(new THREE.SphereGeometry(yeti ? 0.26 : 0.21, 16, 12), fm, 0, 0, 0, hd);
  const sn = mesh(new THREE.ConeGeometry(0.11, 0.3, 10), yeti ? dark : fm, 0, -0.05, 0.25, hd); sn.rotation.x = Math.PI / 2;
  mesh(new THREE.SphereGeometry(0.035, 8, 6), M(0x111111, { r: 0.3 }), 0, -0.03, 0.4, hd);
  for (const s of [-1, 1]) {
    const e = mesh(new THREE.ConeGeometry(0.06, 0.16, 6), yeti ? dark : fm, s * 0.11, 0.19, -0.03, hd); e.rotation.z = -s * 0.2;
    if (yeti) { const h = mesh(new THREE.ConeGeometry(0.05, 0.3, 8), M(0xd8cbb0, { r: 0.5 }), s * 0.16, 0.15, 0.03, hd); h.rotation.z = -s * 0.9; }
    mesh(new THREE.SphereGeometry(0.025, 8, 6), M(0x000000, { e: yeti ? 0x4fc3f7 : 0xffd23a, ei: 2.5 }), s * 0.08, 0.04, 0.17, hd, false);
  }
  for (const [x, z] of [[-1, 1], [1, -1], [1, 1], [-1, -1]]) {
    const p = new THREE.Group(); p.position.set(x * (yeti ? 0.22 : 0.17), 0.62, z * 0.36); Hm.body.add(p);
    mesh(new THREE.CapsuleGeometry(yeti ? 0.11 : 0.075, 0.42, 4, 8), fm, 0, -0.3, 0, p);
    Hm.legs.push(p);
  }
  Hm.legPhase = [0, 0, Math.PI, Math.PI];
  const tl = mesh(new THREE.ConeGeometry(0.08, 0.6, 8), fm, 0, 0.85, -0.65, Hm.body); tl.rotation.x = -2.1; Hm.tail = tl;
  return Hm;
}
function buildGolem(d) {
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), legs: [], arms: [], kind: 'golem' }; Hm.root.add(Hm.body);
  const em = TEX.lava.clone(); em.repeat.set(1.5, 1.5); em.needsUpdate = true;
  const rk = M(d.color, { map: TEX.rock, nm: TEX.rockN, ns: 1.4, r: 0.92, e: 0xffffff, ei: 0.6, em });
  const D = (r, x, y, z, p, sx = 1, sy = 1, sz = 1) => { const m = mesh(jitter(new THREE.DodecahedronGeometry(r, 0), r * 0.25, 3), rk, x, y, z, p); m.scale.set(sx, sy, sz); return m; };
  D(0.55, 0, 1.5, 0, Hm.body, 1.15, 1, 0.8); D(0.36, 0, 0.98, 0, Hm.body);
  const hd = new THREE.Group(); hd.position.y = 2.12; Hm.body.add(hd); D(0.25, 0, 0, 0, hd);
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.04, 8, 6), M(0x000000, { e: 0xff8a00, ei: 4 }), s * 0.09, 0.02, 0.2, hd, false);
  Hm.arms = [-1, 1].map(s => { const p = new THREE.Group(); p.position.set(s * 0.66, 1.75, 0); Hm.body.add(p); D(0.24, 0, -0.32, 0, p); D(0.3, 0, -0.85, 0.05, p); return p; });
  Hm.legs = [-1, 1].map(s => { const p = new THREE.Group(); p.position.set(s * 0.26, 0.9, 0); Hm.body.add(p); D(0.22, 0, -0.28, 0, p); D(0.26, 0, -0.66, 0.04, p); return p; });
  return Hm;
}
function buildGhost(d) {
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), kind: 'ghost' }; Hm.root.add(Hm.body);
  const pts = [[0, 2.0], [0.2, 1.96], [0.3, 1.78], [0.32, 1.45], [0.36, 1.05], [0.44, 0.6], [0.38, 0.3], [0.2, 0.15]].map(([r, y]) => new THREE.Vector2(r, y));
  const mt = M(d.color, { e: 0x2bc6d9, ei: 0.9, t: true, op: 0.55, dw: false, ds: true, r: 0.3 });
  const b = mesh(new THREE.LatheGeometry(pts, 28), mt, 0, 0, 0, Hm.body, false);
  for (const s of [-1, 1]) {
    mesh(new THREE.SphereGeometry(0.05, 8, 6), M(0x01223a, { e: 0x00e5ff, ei: 2 }), s * 0.1, 1.72, 0.26, Hm.body, false);
    const a = mesh(new THREE.CapsuleGeometry(0.06, 0.5, 4, 8), mt, s * 0.42, 1.25, 0.1, Hm.body, false); a.rotation.z = s * 0.6;
  }
  return Hm;
}
function buildMonster(m) {
  const d = m.d; let Hm;
  switch (m.type) {
    case 'arana': Hm = buildSpider(d); break;
    case 'lobo': case 'yeti': Hm = buildBeast(d, m.type); break;
    case 'golem': Hm = buildGolem(d); break;
    case 'espectro': Hm = buildGhost(d); break;
    case 'goblin': Hm = buildChar({ model: 'soldier', tint: 0x7da040, scale: 0.85, tintK: 0.9, skin: 0x6c8f35, cloth: 0x5a4630, pants: 0x3d2f20, ears: true, eyeGlow: 0xffd000, weapon: { wtype: 'espada', tier: 0, lvl: 0 } }); break;
    case 'esqueleto': Hm = buildChar({ model: 'soldier', tint: 0xeee6d0, tintK: 0.9, skin: 0xe6dfcc, skinR: 0.5, cloth: 0xd8d0bc, pants: 0xcfc7b2, eyeGlow: 0xff3000, weapon: { wtype: 'espada', tier: 1, lvl: 0 } }); break;
    case 'brujo': Hm = buildChar({ model: 'soldier', tint: 0x6a3488, hat: true, tintK: 0.9, hatCol: 0x2a0f38, skin: 0x9c8f86, cloth: 0x4a1d5c, robe: true, hood: true, eyeGlow: 0xd05cff, weapon: { wtype: 'baculo', tier: 2, lvl: 0, orb: 0xc05cff } }); break;
    case 'rey': Hm = buildChar({ model: 'soldier', tint: 0x9cc8ff, metal: 0.9, tintK: 0.9, skin: 0xbfe6ff, armorMat: M(0x2f5f9e, { m: 0.9, r: 0.25, nm: TEX.rockN, ns: 0.3 }), armor: null, cloth: 0x1e3c6a, crown: true, cape: 0x0d2a55, eyeGlow: 0x7fdcff, gloves: true, aura: 0x7fdcff, weapon: { wtype: 'espada', tier: 4, lvl: 0, glow: 0x7fdcff } }); break;
    default: Hm = buildHumanoid({ cloth: d.color });
  }
  const sc = (d.size || 0.8) * MON_SCALE * (Hm.kind === 'humanoid' ? 1 : 1);
  Hm.root.scale.setScalar(sc);
  Hm.mats = [];
  Hm.root.traverse(c => { if (c.isMesh && c.material && c.material.emissive) Hm.mats.push({ m: c.material, e: c.material.emissive.clone(), i: c.material.emissiveIntensity }); });
  Hm.walk = Math.random() * 6;
  return Hm;
}
function animMonster(Hm, m, dt, t) {
  const mv = m.moving ? 1 : 0;
  Hm.walk += dt * (m.d.speed || 1.8) * 4 * mv;
  const cd = m.d.boss ? 1.1 : 1.4, atk = m.aggro && !m.moving ? clamp((m.atkCd - (cd - 0.35)) / 0.35, 0, 1) : 0;
  if (Hm.kind === 'humanoid' || Hm.kind === 'real') animAny(Hm, { moving: m.moving, walk: Hm.walk, atk: atk * 0.25, run: m.aggro }, dt, t);
  else if (Hm.kind === 'spider') {
    Hm.legs.forEach((l, i) => l.rotation.x = Math.sin(Hm.walk * 2 + i * 1.3) * 0.35 * (mv + 0.1));
    Hm.body.position.y = Math.abs(Math.sin(Hm.walk * 2)) * 0.04 + atk * 0.15;
    Hm.body.rotation.x = -atk * 0.4;
  } else if (Hm.kind === 'beast') {
    Hm.legs.forEach((l, i) => l.rotation.x = Math.sin(Hm.walk + Hm.legPhase[i]) * 0.7 * mv);
    Hm.body.position.y = mv * Math.abs(Math.sin(Hm.walk)) * 0.05;
    if (Hm.head) Hm.head.rotation.x = atk * 0.5 - Math.sin(t * 1.5) * 0.04;
    if (Hm.tail) Hm.tail.rotation.z = Math.sin(t * 6) * 0.25;
  } else if (Hm.kind === 'golem') {
    Hm.legs[0].rotation.x = Math.sin(Hm.walk) * 0.45 * mv; Hm.legs[1].rotation.x = -Math.sin(Hm.walk) * 0.45 * mv;
    Hm.arms[0].rotation.x = atk ? -1.6 * atk : -Math.sin(Hm.walk) * 0.3 * mv; Hm.arms[1].rotation.x = Math.sin(Hm.walk) * 0.3 * mv;
    Hm.body.rotation.z = Math.sin(Hm.walk) * 0.04 * mv;
  } else if (Hm.kind === 'ghost') {
    Hm.body.position.y = 0.25 + Math.sin(t * 2 + m.id) * 0.12; Hm.body.rotation.x = atk * -0.4;
  }
  if (m.hitFlash > 0) { if (!Hm.flash) { Hm.flash = true; Hm.mats.forEach(o => { o.m.emissive.setRGB(1, 0.25, 0.2); o.m.emissiveIntensity = 0.9; }); } }
  else if (Hm.flash) { Hm.flash = false; Hm.mats.forEach(o => { o.m.emissive.copy(o.e); o.m.emissiveIntensity = o.i; }); }
}

// ---------------- jugador ----------------
const CLS3 = {
  caballero: { model: 'soldier', tint: 0xb89a7a, cloth: 0x7a1f1f, hair: 0x4e3423, cape: 0x8b1a1a },
  hechicero: { model: 'soldier', tint: 0x7a66c0, cloth: 0x3b2a6b, hair: 0xd9d9d9, robe: true, hat: true },
  arquera: { model: 'michelle', cloth: 0x2e6b35, hair: 0xe6c35c, pony: true }
};
function sigOf(p) {
  const e = p.eq, f = it => it ? `${it.kind}${it.tier}.${it.lvl}.${it.exc ? 1 : 0}` : '-';
  return [p.cls, f(e.weapon), f(e.helm), f(e.armor), f(e.boots), f(e.wings)].join('|');
}
function buildPlayer(p) {
  const e = p.eq, set9 = e.armor && e.helm && e.boots && Math.min(e.armor.lvl, e.helm.lvl, e.boots.lvl) >= 9;
  return buildChar({
    ...CLS3[p.cls], cls: p.cls, armor: e.armor, helm: e.helm, boots: e.boots, gloves: !!e.armor && e.armor.tier >= 2,
    weapon: e.weapon, wings: e.wings, aura: set9 ? 0xffc93c : null
  });
}
const NPC3 = {
  mercader: { model: 'michelle', tint: 0xffc890, cloth: 0xc77a2a, robe: true, hair: 0x2b1b10, pony: true },
  alquimista: { model: 'soldier', tint: 0x8a50a8, hat: true, hatCol: 0x3a1a4a, cloth: 0x5e2a7a, robe: true, hood: true, skin: 0xc99b78, weapon: { wtype: 'baculo', tier: 3, lvl: 0 } },
  guia: { model: 'michelle', cloth: 0x2f7fb3, hair: 0xe9d07a, pony: true, cape: 0x1f5f8a }
};

// ---------------- partículas ambientales ----------------
function buildParticles(kind) {
  const N = kind === 'snow' ? 1400 : kind === 'dust' ? 300 : 500, pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = rand(-22, 22); pos[i * 3 + 1] = rand(0, 12); pos[i * 3 + 2] = rand(-22, 22); seed[i] = Math.random() * 100; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const cfg = { snow: [0xffffff, 0.09, 0.9, false], embers: [0xff7a2a, 0.08, 1, true], fireflies: [0xd8ff6a, 0.1, 1, true], dust: [0xfff3d0, 0.05, 0.35, false] }[kind];
  const mat = new THREE.PointsMaterial({ color: cfg[0], size: cfg[1], transparent: true, opacity: cfg[2], depthWrite: false, blending: cfg[3] ? THREE.AdditiveBlending : THREE.NormalBlending });
  const pts = new THREE.Points(g, mat); pts.frustumCulled = false; pts.userData = { kind, seed };
  world.add(pts); return pts;
}
function updParticles(dt, t) {
  if (!particles) return;
  const a = particles.geometry.attributes.position, k = particles.userData.kind, sd = particles.userData.seed;
  for (let i = 0; i < a.count; i++) {
    let x = a.getX(i), y = a.getY(i), z = a.getZ(i);
    if (k === 'snow') { y -= dt * 1.3; x += Math.sin(t + sd[i]) * dt * 0.4; if (y < 0) y = 12; }
    else if (k === 'embers') { y += dt * (0.6 + (sd[i] % 1)); x += Math.sin(t * 2 + sd[i]) * dt * 0.3; if (y > 7) y = 0; }
    else if (k === 'fireflies') { x += Math.sin(t * 0.7 + sd[i]) * dt * 0.5; z += Math.cos(t * 0.6 + sd[i]) * dt * 0.5; y = 0.5 + (Math.sin(t * 0.5 + sd[i]) * 0.5 + 0.5) * 2.5; }
    else { x += dt * 0.15; y += Math.sin(t + sd[i]) * dt * 0.05; if (x > 22) x = -22; }
    a.setXYZ(i, x, y, z);
  }
  a.needsUpdate = true;
  if (k === 'fireflies') particles.material.opacity = 0.6 + Math.sin(t * 3) * 0.35;
}

// ---------------- construir mapa ----------------
function buildMap(m) {
  if (world) { scene.remove(world); disposeTree(world); }
  for (const k in ents) { ents[k].forEach(e => { const o = e.root || e; scene.remove(o); }); ents[k].clear(); }
  world = new THREE.Group(); scene.add(world);
  cur = m; theme = m.def.theme; npcs = []; portals = [];
  const c = T3[theme];
  scene.fog = new THREE.Fog(c.fog, c.near, c.far); scene.background = new THREE.Color(c.fog);
  scene.environment = envFor(theme); scene.environmentIntensity = c.env;
  hemi.color.set(c.hs); hemi.groundColor.set(c.hg); hemi.intensity = c.hi;
  sun.color.set(c.sunC); sun.intensity = c.sunI;
  sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - c.elev), THREE.MathUtils.degToRad(c.azi));
  torch.intensity = c.torch;
  const f = buildTerrain(m);
  buildWater(m);
  buildFlora(m, f);
  if (theme === 'city') buildCity(m);
  for (const pt of m.def.portals) buildPortal(pt, m);
  for (const n of (m.def.npcs || [])) {
    const Hm = buildChar({ ...NPC3[n.id], skin: NPC3[n.id].skin ?? 0xe3b58e });
    Hm.root.position.set(n.x + 0.5, H(n.x + 0.5, n.y + 0.5), n.y + 0.5); Hm.root.rotation.y = 0.8;
    shadowAll(Hm.root); world.add(Hm.root); npcs.push(Hm);
  }
  particles = buildParticles(c.part);
  // marcadores
  const tr = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.68, 40), glowMat(0xff4040, 0.8)); tr.rotation.x = -Math.PI / 2; world.add(tr); marks.target = tr;
  const mv = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.28, 32), glowMat(0xffffff, 0.6)); mv.rotation.x = -Math.PI / 2; world.add(mv); marks.move = mv;
  camS.snap = true;
}
const marks = {};
function shadowAll(o) { o.traverse(c => { if (c.isMesh && !c.material.blending) { } if (c.isMesh) { c.castShadow = c.castShadow !== false; } }); }

// ---------------- cámara ----------------
const camS = { yaw: Math.PI / 4, pitch: 0.72, dist: 12, tgt: new THREE.Vector3(), snap: true };
function updCamera(dt) {
  const p = G.p; if (!p) return;
  camS.yaw += (G.rot || 0) * dt * 1.8;
  const want = new THREE.Vector3(p.x, H(p.x, p.y) + 1.0, p.y);
  if (camS.snap) { camS.tgt.copy(want); camS.snap = false; } else camS.tgt.lerp(want, 1 - Math.exp(-dt * 10));
  const cp = Math.cos(camS.pitch) * camS.dist;
  camera.position.set(camS.tgt.x + Math.sin(camS.yaw) * cp, camS.tgt.y + Math.sin(camS.pitch) * camS.dist, camS.tgt.z + Math.cos(camS.yaw) * cp);
  camera.lookAt(camS.tgt);
  sun.position.copy(camS.tgt).addScaledVector(sunDir, 45); sun.target.position.copy(camS.tgt);
  torch.position.set(p.x, H(p.x, p.y) + 2.4, p.y);
  if (particles) particles.position.set(camS.tgt.x, H(camS.tgt.x, camS.tgt.z), camS.tgt.z);
}

// ---------------- entidades dinámicas ----------------
function dirToRot(d) { return Math.atan2(Math.cos(d), Math.sin(d)); }
function turn(o, target, dt) {
  let a = target - o.rotation.y; a = Math.atan2(Math.sin(a), Math.cos(a)); o.rotation.y += a * Math.min(1, dt * 12);
}
function makeDrop(d) {
  const g = new THREE.Group();
  if (d.zen) {
    const gm = M(0xffc83a, { m: 1, r: 0.25, e: 0x6a4a00, ei: 0.5 });
    for (let i = 0; i < 5; i++) { const c = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 14), gm, (i % 3 - 1) * 0.09, 0.02 + (i > 2 ? 0.025 : 0), ((i * 7) % 3 - 1) * 0.07, g); c.rotation.z = (i - 2) * 0.1; }
  } else {
    const it = d.item;
    if (it.kind === 'gem') {
      const col = GEMS[it.gem].color;
      const gem = mesh(new THREE.OctahedronGeometry(0.14, 0), M(col, { e: col, ei: 2.6, r: 0.1, m: 0.3 }), 0, 0.35, 0, g, false); gem.scale.y = 1.3; g.userData.spin = gem;
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.35, 32), glowMat(col, 0.35)); halo.rotation.x = -Math.PI / 2; halo.position.y = 0.03; g.add(halo);
    } else if (it.kind === 'potion') {
      const col = POTIONS[it.pot].color;
      mesh(new THREE.SphereGeometry(0.09, 14, 10), M(col, { e: col, ei: 0.4, r: 0.1, t: true, op: 0.85 }), 0, 0.09, 0, g);
      mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.08, 8), M(0xdddddd, { r: 0.3 }), 0, 0.2, 0, g);
    } else {
      const col = new THREE.Color(itemColor(it)), glow = it.exc || it.lvl >= 7;
      const mt = it.kind === 'weapon' ? M(0xd0d6dc, { m: 1, r: 0.25, e: col, ei: glow ? 0.9 : 0.05 }) : tierMat(it);
      if (glow && it.kind !== 'weapon') { mt.emissive.copy(col); mt.emissiveIntensity = 0.5; }
      if (it.kind === 'weapon') { const b = mesh(new THREE.BoxGeometry(0.06, 0.02, 0.7), mt, 0, 0.04, 0, g); b.rotation.y = 0.6; }
      else if (it.kind === 'wings') mesh(new THREE.ShapeGeometry(wingShape(), 8), M(0xffe0c0, { e: 0xff8a50, ei: 1, ds: true }), 0, 0.05, 0, g).rotation.x = -Math.PI / 2;
      else mesh(new THREE.BoxGeometry(0.32, 0.12, 0.24), mt, 0, 0.06, 0, g);
    }
  }
  return g;
}
function makeProj(pr) {
  const g = new THREE.Group();
  if (pr.kind === 'arrow') {
    const s = mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.65, 6), M(0x8d6e63, { r: 0.7 }), 0, 0, 0, g, false); s.rotation.x = Math.PI / 2;
    const tp = mesh(new THREE.ConeGeometry(0.03, 0.1, 6), M(pr.col, { e: pr.col, ei: 2.5 }), 0, 0, 0.35, g, false); tp.rotation.x = Math.PI / 2;
    const trail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.0, 0.9, 6), glowMat(pr.col, 0.5)); trail.rotation.x = Math.PI / 2; trail.position.z = -0.5; g.add(trail);
  } else {
    mesh(new THREE.SphereGeometry(0.13, 16, 12), M(pr.col, { e: pr.col, ei: 4 }), 0, 0, 0, g, false);
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), glowMat(pr.col, 0.25)));
  }
  return g;
}
function makeFx(f) {
  const g = new THREE.Group();
  if (f.type === 'ring') { const r = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 8, 48), glowMat(f.col, 0.9)); r.rotation.x = Math.PI / 2; g.add(r); g.userData.a = r; }
  else if (f.type === 'nova') {
    const s = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 18), glowMat(f.col, 0.5)); g.add(s); g.userData.a = s;
    const r = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48), glowMat(0xffffff, 0.7)); r.rotation.x = -Math.PI / 2; r.position.y = 0.05; g.add(r); g.userData.b = r;
    const l = new THREE.PointLight(f.col, 25, 10, 1.5); l.position.y = 1; g.add(l); g.userData.l = l;
  } else if (f.type === 'beam') {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 9, 16, 1, true), glowMat(f.col, 0.6)); b.position.y = 4.5; g.add(b); g.userData.a = b;
  } else if (f.type === 'levelup') {
    for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.05, 8, 40), glowMat(0xffd54f, 0.9)); r.rotation.x = Math.PI / 2; g.add(r); }
    const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 4, 24, 1, true), glowMat(0xffe082, 0.25)); pil.position.y = 2; g.add(pil); g.userData.p = pil;
    const l = new THREE.PointLight(0xffd54f, 20, 8, 1.5); l.position.y = 1.5; g.add(l); g.userData.l = l;
  }
  return g;
}
function updFx(o, f) {
  const k = f.t / f.life, u = o.userData;
  if (f.type === 'ring') { o.position.set(f.x, H(f.x, f.y) + 0.6, f.y); u.a.scale.setScalar(Math.max(0.01, f.r * k)); u.a.material.opacity = 1 - k; }
  else if (f.type === 'nova') {
    o.position.set(f.x, H(f.x, f.y), f.y); const s = f.r * (0.4 + k * 0.6);
    u.a.scale.set(s, s * 0.6, s); u.a.material.opacity = 0.55 * (1 - k); u.b.scale.setScalar(s); u.b.material.opacity = 1 - k; u.l.intensity = 25 * (1 - k);
  } else if (f.type === 'beam') { o.position.set(f.x, H(f.x, f.y), f.y); u.a.material.opacity = 0.6 * (1 - k); }
  else if (f.type === 'levelup') {
    const p = G.p; o.position.set(p.x, H(p.x, p.y), p.y);
    o.children.slice(0, 3).forEach((r, i) => { const kk = (k * 1.5 + i * 0.2) % 1; r.position.y = kk * 2.6; r.material.opacity = 1 - kk; });
    u.p.material.opacity = 0.3 * (1 - k); u.l.intensity = 20 * (1 - k);
  }
}
function syncMap(map, list, make, upd, keyOf) {
  const seen = new Set();
  for (const o of list) {
    const k = keyOf(o); seen.add(k);
    let e = map.get(k);
    if (!e) { e = make(o); map.set(k, e); scene.add(e.root || e); }
    upd(e, o);
  }
  for (const [k, e] of map) if (!seen.has(k)) { const r = e.root || e; scene.remove(r); disposeTree(r); map.delete(k); }
}

// ---------------- frame ----------------
let T = 0;
function render(dt) {
  if (!cur || !G.p || !G.map) return;
  if (cur !== G.map) buildMap(G.map);
  T += dt; const p = G.p;
  // jugador
  const sg = sigOf(p);
  if (!player || sg !== playerSig) {
    const rot = player ? player.root.rotation.y : dirToRot(0.8);
    if (player) { scene.remove(player.root); disposeTree(player.root); }
    player = buildPlayer(p); playerSig = sg; player.root.rotation.y = rot; scene.add(player.root);
    player.root.traverse(c => { if (c.isMesh) c.castShadow = true; });
  }
  player.root.position.set(p.x, H(p.x, p.y), p.y);
  player.root.visible = p.hp > 0;
  turn(player.root, dirToRot(p.dir ?? 0.8), dt);
  animAny(player, { run: true, moving: p.moving, walk: p.walk, atk: p.anim, atkDur: p.anim > 0.26 ? 0.35 : 0.25 }, dt, T);
  // npcs
  npcs.forEach((n, i) => animAny(n, { moving: false, walk: 0, atk: 0 }, dt, T + i));
  // monstruos
  syncMap(ents.mon, G.monsters, m => buildMonster(m), (Hm, m) => {
    if (m.dead) {
      if (Hm.dieT == null) Hm.dieT = 0;
      Hm.dieT += dt;
      Hm.root.rotation.z = Math.min(1.4, Hm.dieT * 3);
      Hm.root.position.y = H(m.x, m.y) - Math.max(0, Hm.dieT - 0.6) * 1.2;
      Hm.root.visible = Hm.dieT < 1.6;
      return;
    }
    if (Hm.dieT != null) { Hm.dieT = null; Hm.root.rotation.z = 0; Hm.root.visible = true; }
    Hm.root.position.set(m.x, H(m.x, m.y), m.y);
    turn(Hm.root, dirToRot(m.dir || 0), dt);
    animMonster(Hm, m, dt, T);
  }, m => m.id);
  // objetos en el suelo
  syncMap(ents.drop, G.drops, makeDrop, (o, d) => {
    const pop = Math.min(1, d.t / 0.35), hop = Math.sin(pop * Math.PI) * 0.6;
    o.position.set(d.x, H(d.x, d.y) + hop, d.y);
    if (o.userData.spin) { o.userData.spin.rotation.y += dt * 2; o.userData.spin.position.y = 0.35 + Math.sin(T * 3 + d.id) * 0.06; }
  }, d => d.id);
  syncMap(ents.proj, G.proj, makeProj, (o, pr) => {
    o.position.set(pr.x, H(pr.x, pr.y) + 1.2, pr.y);
    if (pr.a != null) o.rotation.y = dirToRot(pr.a);
  }, pr => pr);
  syncMap(ents.fx, G.fx, makeFx, updFx, f => f);
  // marcadores
  if (marks.target) {
    const t = p.target; marks.target.visible = !!t && !t.dead;
    if (marks.target.visible) { const s = (t.d.size || 0.8) * MON_SCALE; marks.target.position.set(t.x, H(t.x, t.y) + 0.06, t.y); marks.target.scale.setScalar(s * 1.2); marks.target.rotation.z += dt; }
    marks.move.visible = p.mx != null && !p.target;
    if (marks.move.visible) { marks.move.position.set(p.mx, H(p.mx, p.my) + 0.06, p.my); marks.move.scale.setScalar(1 + Math.sin(T * 8) * 0.15); }
  }
  // ambiente
  for (const pt of portals) { pt.swirl.rotation.z -= dt * 2; pt.veil.material.opacity = 0.35 + Math.sin(T * 2.5) * 0.12; pt.light.intensity = 5 + Math.sin(T * 3) * 1.5; }
  if (water && water.material.userData.scroll) { const s = water.material.userData.scroll; s.offset.x += dt * 0.01; s.offset.y += dt * 0.006; }
  updParticles(dt, T);
  updCamera(dt);
  updOcclusion();
  composer.render();
}

// ---------------- proyección para la capa 2D ----------------
const _v = new THREE.Vector3(), _ray = new THREE.Raycaster(), _pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _hit = new THREE.Vector3();
function project(x, y, h = 0) {
  _v.set(x, H(x, y) + h, y).project(camera);
  return { x: (_v.x + 1) / 2 * innerWidth, y: (1 - _v.y) / 2 * innerHeight, vis: _v.z < 1 && _v.z > -1 };
}
function unproject(sx, sy) {
  _ray.setFromCamera({ x: sx / innerWidth * 2 - 1, y: -(sy / innerHeight) * 2 + 1 }, camera);
  const p = G.p; _pl.constant = -(p ? H(p.x, p.y) : 0);
  if (!_ray.ray.intersectPlane(_pl, _hit)) return { x: p.x, y: p.y };
  return { x: _hit.x, y: _hit.z };
}

const R3api = {
  buildMap, render, project, unproject, height: H,
  zoom(d) { camS.dist = clamp(camS.dist + d, 6, 24); },
  rotate(d) { camS.yaw += d; }
};
R3api.GRIP = GRIP; R3api.MODELS = MODELS;
loadModels().catch(e => console.error('modelos', e)).finally(() => {
  window.R3 = R3api;
  const ld = document.getElementById('loading'); if (ld) ld.classList.add('hidden');
});
