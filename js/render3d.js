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
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { ASSETS, loadAllAssets, loadBytes, parseGLB } from './assets3d.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { WIND, pbr, plain, buildCity3D, buildTrees, buildGrass, instProp, terrainMaterial, TERRAIN_SETS } from './world3d.js';

// ---------------- renderer ----------------
const swGpu = (() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
})();
// window.__HQ fuerza sombras y postprocesado aunque la GPU sea por software (solo para capturas de prueba)
const isSoftwareGl = swGpu && !window.__HQ;
const canvas = document.getElementById('world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isSoftwareGl, powerPreference: 'high-performance' });
renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = !isSoftwareGl && !window.__NOSHADOW;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 300);
// Postprocesado: MSAA 4x en el render target HDR, bloom suave, tone mapping ACES y gradación (viñeta + color)
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: swGpu ? 0 : 4 }));
composer.setSize(innerWidth, innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.5, 0.92);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const gradePass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uVig: { value: 0.32 }, uSat: { value: 1.08 }, uWarm: { value: 0.025 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig, uSat, uWarm; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      c.rgb += vec3(uWarm, uWarm * 0.4, -uWarm) * (1.0 - l);
      c.rgb = mix(c.rgb, c.rgb * c.rgb * (3.0 - 2.0 * c.rgb), 0.18);
      vec2 d = vUv - 0.5; c.rgb *= 1.0 - uVig * dot(d, d) * 1.6;
      gl_FragColor = c;
    }`
});
composer.addPass(gradePass);

// Suavizado FXAA (cuando no hay MSAA, p. ej. GPU por software) y oclusión ambiental GTAO opcional (Ultra)
const fxaaPass = new ShaderPass(FXAAShader); fxaaPass.enabled = false; composer.addPass(fxaaPass);
let aoPass = null;

// ---------------- opciones de calidad (aplicadas en vivo) ----------------
const QUAL_PRESETS = {
  baja: { res: 0.6, shadows: 'off', post: false, view: 0.75, ao: false },
  media: { res: 0.8, shadows: 'baja', post: true, view: 0.9, ao: false },
  alta: { res: 1, shadows: 'alta', post: true, view: 1, ao: false },
  ultra: { res: 1, shadows: 'alta', post: true, view: 1.3, ao: true }
};
const QUAL = { preset: isSoftwareGl ? 'baja' : 'alta', ...QUAL_PRESETS[isSoftwareGl ? 'baja' : 'alta'], fps: false };
function sizeAll() {
  const base = isSoftwareGl ? 1 : Math.min(devicePixelRatio || 1, QUAL.preset === 'ultra' ? 2 : 1.75);
  const pr = Math.max(0.3, base * QUAL.res);
  renderer.setPixelRatio(pr); composer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  fxaaPass.material.uniforms.resolution.value.set(1 / (innerWidth * pr), 1 / (innerHeight * pr));
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
function applyView() {
  if (!scene.fog || !theme || !T3[theme]) return;
  const c = T3[theme]; scene.fog.near = c.near * QUAL.view; scene.fog.far = c.far * QUAL.view;
  camera.far = Math.max(150, c.far * QUAL.view * 1.6); camera.updateProjectionMatrix();
}
function applyOptions(o = {}) {
  Object.assign(QUAL, o);
  sizeAll();
  const sh = QUAL.shadows !== 'off';
  if (renderer.shadowMap.enabled !== sh) {
    renderer.shadowMap.enabled = sh;
    scene.traverse(c => { if (c.material) (Array.isArray(c.material) ? c.material : [c.material]).forEach(m => { m.needsUpdate = true; }); });
  }
  sun.castShadow = sh;
  const ms = QUAL.shadows === 'alta' ? (QUAL.preset === 'ultra' && !swGpu ? 4096 : swGpu ? 2048 : 3072) : 1024;
  if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  // sombras más nítidas en Alta/Ultra: el encuadre de la luz se ajusta alrededor del jugador
  const ext = QUAL.shadows === 'alta' ? 17 : 22;
  Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext }); sun.shadow.camera.updateProjectionMatrix();
  fxaaPass.enabled = QUAL.post && (swGpu || QUAL.res < 0.85);
  if (QUAL.ao && QUAL.post && !aoPass) {
    try { aoPass = new GTAOPass(scene, camera, innerWidth, innerHeight); aoPass.blendIntensity = 0.85; aoPass.updateGtaoMaterial({ radius: 0.6, distanceFallOff: 1, thickness: 1 }); composer.insertPass(aoPass, 1); }
    catch (e) { console.warn('GTAO', e); aoPass = null; }
  }
  if (aoPass) aoPass.enabled = QUAL.ao && QUAL.post;
  applyView();
  const f = document.getElementById('fps'); if (f) f.classList.toggle('hidden', !QUAL.fps);
}
addEventListener('resize', sizeAll);

// ---------------- luces ----------------
const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x4d3c2b, 0.78); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1d6, 2.75);
sun.castShadow = true; sun.shadow.mapSize.set(swGpu ? 2048 : 3072, swGpu ? 2048 : 3072);
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 120 });
sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.035; sun.shadow.radius = 3;
scene.add(sun, sun.target);
// Luz de contra/borde fría para esculpir siluetas realistas de personajes y monstruos
const rimLight = new THREE.DirectionalLight(0x88b8ff, 0.65);
rimLight.position.set(-25, 18, -20);
scene.add(rimLight);
const torch = new THREE.PointLight(0xffa04a, 0, 14, 1.5); scene.add(torch);
const pmrem = new THREE.PMREMGenerator(renderer);
const studioEnvTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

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
// Campo de altura para adoquines medievales (Voronoi suave en cuadrícula desplazada)
const nCobble = (() => {
  const out = new Float32Array(S * S);
  const rows = 8, cols = 8;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * cols, v = y / S * rows;
    const row = Math.floor(v);
    const ux = (u + (row % 2) * 0.5) % cols;
    const fx = ux - Math.floor(ux), fy = v - row;
    const edge = Math.min(Math.min(fx, 1 - fx), Math.min(fy, 1 - fy));
    const bevel = Math.min(1, edge * 9.5);
    const stoneNoise = nRock[y * S + x] * 0.35 + hash2(Math.floor(ux), row, 91) * 0.2;
    out[y * S + x] = bevel * (0.65 + stoneNoise);
  }
  return out;
})();
// Micro-trama diagonal fina para licra / tela técnica ajustada
const nLycra = (() => {
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const w1 = Math.sin((x + y) * 0.785) * 0.35;
    const w2 = Math.sin((x - y) * 0.785) * 0.25;
    out[y * S + x] = 0.5 + (w1 + w2) * 0.35 + (nFur[y * S + x] - 0.5) * 0.15;
  }
  return out;
})();
// Corteza fibrosa vertical para troncos realistas
const nBark = (() => {
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const ridge = Math.sin(x / S * Math.PI * 24 + nRock[y * S + x] * 4) * 0.35 + 0.5;
    out[y * S + x] = clamp(ridge * 0.65 + nRock[y * S + x] * 0.35, 0, 1);
  }
  return out;
})();
// Quitina orgánica / escamas para monstruos
const nChitin = (() => {
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * 12, v = y / S * 12;
    const fx = (u + (Math.floor(v) % 2) * 0.5) % 1, fy = v % 1;
    const d = Math.hypot(fx - 0.5, fy - 0.5);
    out[y * S + x] = clamp((1 - Math.min(1, d * 1.75)) * 0.7 + nRock[y * S + x] * 0.3, 0, 1);
  }
  return out;
})();

const TEX = {
  ground: canvasTex(S, i => { const v = 180 + nGround[i] * 75; return [v, v * 0.99, v * 0.96]; }, true),
  groundN: normalTex(nGround, S, 8),
  cobble: canvasTex(S, i => { const b = nCobble[i], v = 95 + b * 145; return [v * 1.02, v * 0.99, v * 0.94]; }, true),
  cobbleN: normalTex(nCobble, S, 14),
  rock: canvasTex(S, i => { const v = 112 + Math.pow(nRock[i], 1.25) * 150; return [v, v * 0.97, v * 0.92]; }, true),
  rockN: normalTex(nRock, S, 14),
  bark: canvasTex(S, i => { const v = 70 + nBark[i] * 115; return [v * 1.1, v * 0.85, v * 0.65]; }, true),
  barkN: normalTex(nBark, S, 13),
  waterN: normalTex(nWater, S, 5),
  furN: normalTex(nFur, S, 6),
  lycraN: normalTex(nLycra, S, 3.2),
  chitinN: normalTex(nChitin, S, 10),
  lava: canvasTex(S, i => { const v = Math.pow(1 - Math.abs(nRock[i] - 0.5) * 2, 6); return [255 * Math.min(1, v * 1.6 + 0.15), 60 + v * 170, v * 50]; }, true)
};
TEX.lycraN.repeat.set(5, 5);

// Sombra de contacto radial bajo personajes y monstruos (funciona también en software WebGL)
const SHADOW_TEX = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  gr.addColorStop(0, 'rgba(0,0,0,0.52)');
  gr.addColorStop(0.55, 'rgba(0,0,0,0.24)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const SHADOW_MAT = new THREE.MeshBasicMaterial({ map: SHADOW_TEX, transparent: true, depthWrite: false, opacity: 0.85 });
const SHADOW_GEO = new THREE.CircleGeometry(1, 20); SHADOW_GEO.rotateX(-Math.PI / 2);
function addContactShadow(root, radius = 0.58) {
  const disc = new THREE.Mesh(SHADOW_GEO, SHADOW_MAT);
  disc.scale.setScalar(radius);
  disc.position.y = 0.025;
  disc.renderOrder = -1;
  root.add(disc);
  return disc;
}

// ---------------- materiales y ayudas ----------------
function M(color, o = {}) {
  const m = new THREE.MeshStandardMaterial({
    color, roughness: o.r ?? 0.78, metalness: o.m ?? 0, emissive: o.e ?? 0x000000, emissiveIntensity: o.ei ?? 1,
    transparent: !!o.t, opacity: o.op ?? 1, side: o.ds ? THREE.DoubleSide : THREE.FrontSide,
    map: o.map || null, normalMap: o.nm || null, depthWrite: o.dw ?? true, flatShading: !!o.flat,
    envMapIntensity: o.env ?? (o.m > 0.4 ? 1.25 : 0.85)
  });
  if (o.nm) m.normalScale.set(o.ns ?? 0.55, o.ns ?? 0.55);
  if (o.em) m.emissiveMap = o.em;
  return m;
}
function makeLycraMat(colorHex, o = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: o.r ?? 0.44,
    metalness: o.m ?? 0.14,
    sheen: 0.7,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color(colorHex).lerp(new THREE.Color(0xd8e0f0), 0.35),
    normalMap: TEX.lycraN,
    normalScale: new THREE.Vector2(0.32, 0.32),
    envMapIntensity: 0.95
  });
  if (o.e) { m.emissive = new THREE.Color(o.e); m.emissiveIntensity = o.ei ?? 0.08; }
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
    if (c.userData.shared) { if (c.isInstancedMesh) c.dispose(); return; }
    if (c.geometry && c.geometry !== SHADOW_GEO && !c.geometry.userData.shared) c.geometry.dispose();
    if (c.material && c.material !== SHADOW_MAT) (Array.isArray(c.material) ? c.material : [c.material]).forEach(m => { if (!m.userData.keep) m.dispose(); });
  });
}

// ---------------- configuración por tema ----------------
const T3 = {
  city:   { tint: 0xf2f4ea, fog: 0xc4d0da, near: 30, far: 85, sunC: 0xfff0d8, sunI: 2.85, hs: 0xcfe3ff, hg: 0x5a4a35, hi: 0.82, elev: 40, azi: 135, env: 0.65, torch: 0, part: 'dust', water: 'water',
    g: { a: 0x547232, b: 0x678440, path: 0x9b958a, plaza: 0x8a8378, bank: 0x6a6250, hill: 0x4b6531 } },
  forest: { tint: 0xe6eedc, fog: 0x9fb39c, near: 18, far: 62, sunC: 0xffe9b8, sunI: 2.55, hs: 0xc6e2c4, hg: 0x2e3a20, hi: 0.76, elev: 32, azi: 120, env: 0.58, torch: 0, part: 'fireflies', water: 'water',
    g: { a: 0x365b21, b: 0x4b742a, path: 0x6e5638, bank: 0x3b3222, hill: 0x2c4a1d } },
  cave:   { tint: 0xd8cabe, fog: 0x1a100b, near: 10, far: 42, sunC: 0xff9a60, sunI: 0.72, hs: 0x6a4332, hg: 0xff5a1a, hi: 0.62, elev: 65, azi: 160, env: 0.42, torch: 4.5, part: 'embers', water: 'lava',
    g: { a: 0x463a32, b: 0x3a2f28, path: 0x5a4636, bank: 0x140d09, hill: 0x2c241f } },
  ice:    { tint: 0xf4f8ff, fog: 0xd2e1ec, near: 16, far: 56, sunC: 0xeaf4ff, sunI: 2.65, hs: 0xe0f0ff, hg: 0x8aa0b5, hi: 0.88, elev: 24, azi: 150, env: 0.68, torch: 0, part: 'snow', water: 'ice',
    g: { a: 0xe4ecf2, b: 0xd1dde7, path: 0xa8b6c0, bank: 0x8fb0c8, hill: 0xf2f6f9 } }
};
const envCache = {};
let hdrEnv = null;
function onAssetsReady() {
  if (ASSETS.env) { hdrEnv = pmrem.fromEquirectangular(ASSETS.env).texture; }
}
function envFor(theme) {
  if (theme === 'cave') return studioEnvTex;
  if (hdrEnv) return hdrEnv;
  if (envCache[theme]) return envCache[theme];
  const c = T3[theme], sky = new Sky(); sky.scale.setScalar(100);
  const u = sky.material.uniforms;
  u.turbidity.value = theme === 'ice' ? 2 : 5.5; u.rayleigh.value = 1.6;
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
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), spl = new Float32Array(pos.count * 4);
  const C = k => new THREE.Color(c.g[k]);
  const ca = C('a'), cb = C('b'), cp = C('path'), cpl = C('plaza'), cbk = C('bank'), ch = C('hill'), tmp = new THREE.Color();
  const city = m.def.theme === 'city', set = TERRAIN_SETS[m.def.theme];
  const realMat = set ? terrainMaterial(n, set) : null;
  const ss = (e0, e1, v) => { const t = clamp((v - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  for (let vy = 0; vy < VN; vy++) for (let vx = 0; vx < VN; vx++) {
    const i = vy * VN + vx, x = vx / R, y = vy / R;
    const w = sampleF(wf, n, x, y), p = sampleF(pf, n, x, y), b = sampleF(bf, n, x, y);
    const nz = fbm(x * 0.13, y * 0.13, seed);
    let h = (nz - 0.5) * (city ? 0.25 : 0.9) - w * 1.1 + b * (m.def.theme === 'cave' ? 4 : 3) * (0.6 + nz) - p * 0.05;
    if (city) h = (nz - 0.5) * 0.18 - w * 0.6 + b * 2.2 * (0.6 + nz) - p * 0.03;
    heights[i] = h; pos.setY(i, h);
    if (realMat) {
      // pesos de mezcla de texturas con borde irregular (ruido) para que no se vea la cuadrícula
      const n2 = fbm(x * 0.9, y * 0.9, seed + 3), n3 = fbm(x * 0.06, y * 0.06, seed + 9);
      spl[i * 4] = ss(0.32, 0.62, p + (n2 - 0.5) * 0.35);
      spl[i * 4 + 1] = ss(0.42, 0.72, n3 + (n2 - 0.5) * 0.2);
      spl[i * 4 + 2] = clamp((w - 0.12) * 2.4, 0, 1);
      spl[i * 4 + 3] = clamp(b * 1.6 - 0.1 + (n2 - 0.5) * 0.3, 0, 0.95);
      const v = 0.82 + fbm(x * 0.18, y * 0.18, seed + 5) * 0.3 + (hash2(vx, vy, 5) - 0.5) * 0.06;
      tmp.set(c.tint ?? 0xffffff).multiplyScalar(v);
    } else {
      tmp.copy(ca).lerp(cb, fbm(x * 0.35, y * 0.35, seed + 7));
      if (city && Math.hypot(x - 20, y - 20) < 12.5) tmp.copy(cpl).lerp(cp, 0.3 * fbm(x, y, 3));
      tmp.lerp(cp, clamp(p * 1.6, 0, 1));
      tmp.lerp(cbk, clamp((w - 0.15) * 2.2, 0, 1));
      tmp.lerp(ch, clamp(b * 1.5, 0, 0.85));
      const v = 0.93 + hash2(vx, vy, 5) * 0.12; tmp.multiplyScalar(v);
    }
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('splat', new THREE.BufferAttribute(spl, 4));
  geo.computeVertexNormals(); geo.computeTangents && geo.index && geo.attributes.uv && 0;
  let mat = realMat;
  if (!mat) {
    const map = TEX.ground.clone(), nm = TEX.groundN.clone();
    map.repeat.set(n / 3, n / 3); nm.repeat.set(n / 3, n / 3); map.needsUpdate = nm.needsUpdate = true;
    mat = M(0xffffff, { map, nm, ns: 0.9, r: m.def.theme === 'ice' ? 0.55 : 0.95 });
    mat.vertexColors = true;
  }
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
let occl = [], houseOccl = [], realFlora = false;
const _mo = new THREE.Object3D();
function updOcclusion() {
  const p = G.p; if (!p) return;
  const cx = camera.position.x, cz = camera.position.z, dx = p.x - cx, dz = p.y - cz, L2 = dx * dx + dz * dz || 1;
  // casas que tapan al jugador desde la cámara se ocultan (como los árboles)
  for (const g of houseOccl) {
    const o = g.userData.occ, u = ((o.x - cx) * dx + (o.z - cz) * dz) / L2;
    let hide = false;
    if (u > -0.2 && u < 0.97) { const qx = cx + dx * u - o.x, qz = cz + dz * u - o.z; hide = qx * qx + qz * qz < o.r * o.r * 1.3; }
    g.visible = !hide;
  }
  if (!occl.length) return;
  for (const im of occl) {
    const list = im.userData.list; let dirty = false;
    list.forEach((t, i) => {
      const u = ((t.x - cx) * dx + (t.z - cz) * dz) / L2;
      let hide = false;
      if (u > -0.1 && u < 1.15) { const qx = cx + dx * u - t.x, qz = cz + dz * u - t.z; hide = qx * qx + qz * qz < (realFlora ? 5.2 : 2.6) * t.s * t.s; }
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
  const real = !!ASSETS.tex.bark; realFlora = real && th !== 'cave';
  if (th === 'cave' || !real) {
    // (sin texturas reales o en cavernas: estalagmitas y árboles procedurales originales)
    const col = (a, b) => trees.forEach(t => t.c = new THREE.Color(a).lerp(new THREE.Color(b), rnd()));
    if (th === 'cave') {
      const g = jitter(new THREE.ConeGeometry(0.5, 2.8, 8, 4), 0.25, 5); g.translate(0, 1.3, 0);
      const mat = real ? pbr('rock', 0x8a7466, { size: 1.5, r: 0.9 }) : M(0x5d4a3c, { map: TEX.rock, nm: TEX.rockN, ns: 1, r: 0.9 });
      trees.forEach(t => { t.sy = 0.7 + rnd() * 0.9; });
      occl.push(instanced(g, mat, trees));
    } else {
      const trunkG = new THREE.CylinderGeometry(0.09, 0.20, 1.5, 9); trunkG.translate(0, 0.75, 0);
      occl.push(instanced(trunkG, M(0x7c5b40, { map: TEX.bark, nm: TEX.barkN, ns: 0.9, r: 0.92 }), trees));
      const fol = th === 'city' ? roundTreeGeo() : pineGeo();
      if (th === 'ice') col(0x2b4a3a, 0xe9f1f6); else if (th === 'city') col(0x2a6624, 0x4f8a34); else col(0x163d1b, 0x2e5e2b);
      occl.push(instanced(fol, M(0xffffff, { r: 0.86, nm: TEX.furN, ns: 0.7 }), trees));
    }
  } else {
    // árboles realistas: tronco con corteza PBR + copa de tarjetas de hojas con viento
    const broad = [], pine = [];
    trees.forEach((t, i) => {
      t.v = Math.floor(rnd() * 6);
      const isPine = th === 'ice' || (th === 'forest' && rnd() < 0.55) || (th === 'city' && t.s > 1.05 && rnd() < 0.35);
      if (isPine) {
        t.s *= 0.85 + rnd() * 0.4;
        t.c = th === 'ice' ? new THREE.Color(0xdde8e4).lerp(new THREE.Color(0xffffff), rnd()) : new THREE.Color(0xa8c09a).lerp(new THREE.Color(0xe8f4d8), rnd());
        pine.push(t);
      } else {
        const autumn = th === 'forest' && rnd() < 0.08;
        t.c = autumn ? new THREE.Color(0xffb060).lerp(new THREE.Color(0xff8040), rnd())
          : new THREE.Color(th === 'city' ? 0xbcd89a : 0x9cc080).lerp(new THREE.Color(0xf2ffe0), rnd() * 0.8);
        broad.push(t);
      }
    });
    occl.push(...buildTrees(world, broad, 'broad', th), ...buildTrees(world, pine, 'pine', th));
  }
  if (rocks.length) {
    if (real && (th === 'forest' || th === 'city') && ASSETS.props.rock_moss_set_01) {
      instProp(world, 'rock_moss_set_01', rocks.map(r => ({ ...r, s: r.s * 0.55 })));
    } else {
      const g = jitter(new THREE.DodecahedronGeometry(0.55, 1), 0.35, 7); g.scale(1, 0.65, 1); g.translate(0, 0.2, 0);
      const mat = real ? pbr('rock', th === 'ice' ? 0xcfdbe6 : th === 'cave' ? 0x9a8070 : 0xbab0a4, { size: 1.2, r: 0.88 })
        : M(th === 'ice' ? 0x9fb0bd : 0x7d7466, { map: TEX.rock, nm: TEX.rockN, ns: 1.3, r: 0.88 });
      instanced(g, mat, rocks);
    }
  }
  // césped, helechos y arbustos
  if (th === 'forest' || th === 'city') {
    const list = [], ferns = [], shrubs = [];
    const want = real ? 9000 : 7000;
    for (let i = 0; i < want * 1.6 && list.length < want; i++) {
      const x = 2 + rnd() * (n - 4), y = 2 + rnd() * (n - 4), t = m.tiles[Math.floor(y) * n + Math.floor(x)];
      if (t > 1 || sampleF(f.pf, n, x, y) > 0.22 || sampleF(f.wf, n, x, y) > 0.08) continue;
      const base = th === 'city' ? 0xb8c890 : 0x9ab070;
      list.push({ x, y: H(x, y) - 0.02, z: y, ry: rnd() * 6.28, s: 0.7 + rnd() * 0.7, c: new THREE.Color(base).lerp(new THREE.Color(0xe8f0b0), rnd() * 0.6) });
      if (th === 'forest' && rnd() < 0.035) ferns.push({ x, y: H(x, y), z: y, ry: rnd() * 6.28, s: 0.8 + rnd() * 0.6 });
      if (th === 'forest' && rnd() < 0.02) shrubs.push({ x, y: H(x, y), z: y, ry: rnd() * 6.28, s: 0.6 + rnd() * 0.5 });
    }
    if (real) {
      buildGrass(world, list);
      instProp(world, 'fern_02', ferns, { shadow: false });
      instProp(world, 'shrub_03', shrubs);
    } else {
      const blades = [];
      for (let k = 0; k < 5; k++) {
        const b = new THREE.ConeGeometry(0.028, 0.32 + k * 0.05, 3); b.translate(0, 0.16, 0);
        b.rotateZ((k - 2) * 0.18); b.translate((k - 2) * 0.05, 0, ((k * 7) % 5 - 2) * 0.04); blades.push(b);
      }
      instanced(mergeGeometries(blades), M(0xffffff, { r: 0.85 }), list, false);
    }
  }
}

// ---------------- ciudad ----------------
function buildCity(m) {
  const plaster = M(0xdccfb4, { map: TEX.ground, nm: TEX.groundN, ns: 0.7, r: 0.88 });
  const wood = M(0x523420, { map: TEX.bark, nm: TEX.barkN, ns: 0.8, r: 0.84 });
  const roof = M(0x7c3424, { map: TEX.cobble, nm: TEX.cobbleN, ns: 1.0, r: 0.75 });
  const stone = M(0x969087, { map: TEX.cobble, nm: TEX.cobbleN, ns: 1.2, r: 0.85 });
  const iron = M(0x2b2e33, { m: 0.85, r: 0.35 });

  // Plaza central empedrada adaptada exactamente a la altura del terreno H(x,z) (sin cortes ni bultos)
  const cobMap = TEX.cobble.clone(), cobNm = TEX.cobbleN.clone();
  cobMap.repeat.set(7, 7); cobNm.repeat.set(7, 7); cobMap.needsUpdate = cobNm.needsUpdate = true;
  const plazaM = M(0x9a9184, { map: cobMap, nm: cobNm, ns: 0.48, r: 0.90 });
  const rings = 14, segs = 48, maxR = 12.2;
  const pPos = [], pUv = [], pIdx = [];
  for (let r = 0; r <= rings; r++) {
    const t = r / rings, rad = t * maxR;
    const yOff = r === rings ? -0.02 : 0.045;
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const lx = Math.cos(a) * rad, lz = Math.sin(a) * rad;
      const wx = 20.5 + lx, wz = 20.5 + lz;
      pPos.push(wx, H(wx, wz) + yOff, wz);
      pUv.push(lx / (maxR * 2) + 0.5, lz / (maxR * 2) + 0.5);
    }
  }
  const stride = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * stride + s, b = a + 1, c = a + stride, d = c + 1;
      pIdx.push(a, b, c, b, d, c);
    }
  }
  const plazaGeo = new THREE.BufferGeometry();
  plazaGeo.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
  plazaGeo.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
  plazaGeo.setIndex(pIdx);
  plazaGeo.computeVertexNormals();
  const plaza = mesh(plazaGeo, plazaM, 0, 0, 0, world, false);
  plaza.receiveShadow = true;

  for (const hs of (m.houses || [])) {
    const g = new THREE.Group(); g.position.set(hs.x + 0.5, H(hs.x + 0.5, hs.y + 0.5), hs.y + 0.5); g.rotation.y = hs.r; world.add(g);
    // Basamento de mampostería + muros con entramado medieval
    mesh(new THREE.BoxGeometry(3.55, 0.55, 3.55), stone, 0, 0.15, 0, g);
    mesh(new THREE.BoxGeometry(3.25, 2.55, 3.25), plaster, 0, 1.65, 0, g);
    for (const [x, z] of [[-1.63, -1.63], [1.63, -1.63], [-1.63, 1.63], [1.63, 1.63]]) mesh(new THREE.BoxGeometry(0.22, 2.68, 0.22), wood, x, 1.65, z, g);
    mesh(new THREE.BoxGeometry(3.4, 0.18, 3.4), wood, 0, 2.9, 0, g);
    mesh(new THREE.BoxGeometry(3.32, 0.14, 3.32), wood, 0, 1.62, 0, g);
    // Tejado inclinado con remate metálico y chimenea de piedra
    const rf = mesh(new THREE.ConeGeometry(2.88, 2.05, 4), roof, 0, 3.95, 0, g); rf.rotation.y = Math.PI / 4;
    mesh(new THREE.BoxGeometry(0.46, 1.35, 0.46), stone, 0.85, 4.18, -0.6, g);
    mesh(new THREE.BoxGeometry(0.56, 0.14, 0.56), stone, 0.85, 4.88, -0.6, g);
    // Puerta reforzada, escalón de piedra y farolillo
    mesh(new THREE.BoxGeometry(1.1, 0.16, 0.45), stone, 0, 0.08, 1.85, g);
    mesh(new THREE.BoxGeometry(0.95, 1.55, 0.12), wood, 0, 1.1, 1.63, g);
    mesh(new THREE.BoxGeometry(0.84, 0.08, 0.15), iron, 0, 1.35, 1.65, g);
    mesh(new THREE.BoxGeometry(0.84, 0.08, 0.15), iron, 0, 0.85, 1.65, g);
    // Ventanas con marco y postigos iluminados
    const win = M(0x3a220a, { e: 0xffb552, ei: 1.5, r: 0.2 });
    for (const wx of [-1.02, 1.02]) {
      mesh(new THREE.BoxGeometry(0.62, 0.62, 0.10), wood, wx, 1.98, 1.62, g);
      mesh(new THREE.BoxGeometry(0.48, 0.48, 0.12), win, wx, 1.98, 1.63, g, false);
      mesh(new THREE.BoxGeometry(0.05, 0.5, 0.14), wood, wx, 1.98, 1.64, g);
      mesh(new THREE.BoxGeometry(0.5, 0.05, 0.14), wood, wx, 1.98, 1.64, g);
    }
    // Barril y caja junto a la fachada
    mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.62, 12), wood, -1.25, 0.45, 1.95, g);
    mesh(new THREE.TorusGeometry(0.24, 0.018, 6, 14), iron, -1.25, 0.6, 1.95, g).rotation.x = Math.PI / 2;
    mesh(new THREE.TorusGeometry(0.23, 0.018, 6, 14), iron, -1.25, 0.3, 1.95, g).rotation.x = Math.PI / 2;
    mesh(new THREE.BoxGeometry(0.52, 0.52, 0.52), wood, 1.28, 0.4, 1.95, g);
  }
  // fuente central esculpida con dos niveles
  const f = m.def.fountain;
  if (f) {
    const g = new THREE.Group(); g.position.set(f.x + 0.5, 0, f.y + 0.5); world.add(g);
    const rim = mesh(new THREE.TorusGeometry(1.82, 0.24, 12, 40), stone, 0, -0.02, 0, g); rim.rotation.x = Math.PI / 2;
    mesh(new THREE.CylinderGeometry(1.88, 2.02, 0.32, 32), stone, 0, -0.2, 0, g);
    mesh(new THREE.CylinderGeometry(0.24, 0.38, 1.65, 14), stone, 0, 0.4, 0, g);
    mesh(new THREE.CylinderGeometry(0.82, 0.3, 0.28, 22), stone, 0, 1.25, 0, g);
    mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.55, 12), stone, 0, 1.6, 0, g);
    const waterDisc = mesh(new THREE.CircleGeometry(1.68, 32), M(0x2c789c, { r: 0.08, m: 0.25, nm: TEX.waterN, t: true, op: 0.85 }), 0, 0.02, 0, g, false);
    waterDisc.rotation.x = -Math.PI / 2;
    const spray = mesh(new THREE.SphereGeometry(0.28, 16, 10), M(0xc8ecff, { e: 0x72c8ff, ei: 0.75, t: true, op: 0.62 }), 0, 1.95, 0, g, false);
    spray.userData.spray = true; g.userData.spray = spray;
  }
  // braseros de hierro forjado en la plaza
  const flameMat = M(0xffa540, { e: 0xff7010, ei: 3.2 });
  const emberMat = M(0xffd570, { e: 0xffb320, ei: 2.4 });
  for (let a = 0; a < 6; a++) {
    const x = 20 + Math.cos(a / 6 * 6.28 + 0.3) * 11, y = 20 + Math.sin(a / 6 * 6.28 + 0.3) * 11;
    if (!walkable(x, y)) continue;
    const g = new THREE.Group(); g.position.set(x, H(x, y), y); world.add(g);
    mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.22, 8), stone, 0, 0.11, 0, g);
    mesh(new THREE.CylinderGeometry(0.06, 0.085, 2.15, 8), iron, 0, 1.15, 0, g);
    mesh(new THREE.CylinderGeometry(0.22, 0.1, 0.26, 8, 1, true), iron, 0, 2.22, 0, g);
    mesh(new THREE.ConeGeometry(0.14, 0.34, 8), flameMat, 0, 2.44, 0, g, false);
    mesh(new THREE.SphereGeometry(0.09, 8, 6), emberMat, 0, 2.32, 0, g, false);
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
function armorSet3D(it, fallbackCls) {
  const cls = (it && it.cls && CLASS_ARMOR_SETS[it.cls]) ? it.cls : (fallbackCls && CLASS_ARMOR_SETS[fallbackCls] ? fallbackCls : 'caballero');
  const sets = CLASS_ARMOR_SETS[cls];
  return { cls, tier: it ? (it.tier || 0) : 0, set: sets[it ? (it.tier || 0) : 0] || sets[0] };
}
function armorMats(it, fallbackCls) {
  const { cls, tier, set } = armorSet3D(it, fallbackCls);
  const exc = !!(it && it.exc), hi = !!(it && it.lvl >= 9), mid = !!(it && it.lvl >= 7);
  const em = exc ? 0x3cff00 : hi ? 0xffc040 : mid ? 0xfff3a0 : (set.glow || 0x000000);
  const ei = exc ? 0.16 : hi ? 0.18 : mid ? 0.08 : (set.glow ? 0.08 : 0);
  const isCloth = cls === 'hechicero' && tier <= 2;
  const main = M(set.primary, { r: set.r, m: set.m, nm: isCloth ? TEX.furN : TEX.rockN, ns: isCloth ? 0.45 : 0.25, e: em, ei, ds: isCloth });
  const trim = M(set.trim, { r: Math.max(0.18, set.r - 0.18), m: Math.min(0.98, set.m + 0.22), e: hi ? 0xffc040 : (set.glow || 0x000000), ei: hi ? 0.22 : (set.glow ? 0.12 : 0) });
  const acc = M(set.accent, { r: 0.5, m: 0.25, ds: true, e: set.glow || 0x000000, ei: set.glow ? 0.35 : 0 });
  const glow = set.glow ? M(set.glow, { e: set.glow, ei: 1.8, r: 0.2, m: 0.3 }) : trim;
  return { main, trim, acc, glow, set, cls, tier };
}
function tierMat(it, fallbackCls) {
  return armorMats(it, fallbackCls).main;
}
function glowOf(lvl, t) {
  if (lvl >= 11) return { c: new THREE.Color().setHSL((t * 0.4) % 1, 1, 0.6), i: 2.6 };
  if (lvl >= 9) return { c: new THREE.Color(0xffc93c), i: 1.9 };
  if (lvl >= 7) return { c: new THREE.Color(0xfff3a0), i: 0.8 };
  return null;
}
const ORB_COL = [0x90caf9, 0x80deea, 0xb388ff, 0xea80fc, 0xff6e6e];

// ---------------- armas realistas (acero PBR, cuero, madera) ----------------
const _wv = new THREE.Vector3();
function taperTube(curve, seg, rad, radial, fn) {
  const g = new THREE.TubeGeometry(curve, seg, rad, radial, false), p = g.attributes.position;
  for (let i = 0; i <= seg; i++) {
    const c = curve.getPointAt(i / seg), k = fn(i / seg);
    for (let r = 0; r <= radial; r++) {
      const j = i * (radial + 1) + r; _wv.set(p.getX(j), p.getY(j), p.getZ(j)).sub(c).multiplyScalar(k).add(c); p.setXYZ(j, _wv.x, _wv.y, _wv.z);
    }
  }
  g.computeVertexNormals(); return g;
}
function bladeGeo(L, w) {
  // perfil de hoja con filo biselado (extrusión con bisel) y punta aguzada
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(-w * 0.46, L * 0.72); s.quadraticCurveTo(-w * 0.4, L * 0.9, 0, L);
  s.quadraticCurveTo(w * 0.4, L * 0.9, w * 0.46, L * 0.72); s.lineTo(w / 2, 0); s.lineTo(-w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.002, bevelEnabled: true, bevelThickness: 0.0075, bevelSize: w * 0.32, bevelSegments: 1, curveSegments: 10 });
  g.translate(0, 0, -0.001); g.computeVertexNormals(); return g;
}
function attachWeapon(Hm, w) {
  const tier = w.tier || 0;
  const steel = new THREE.MeshPhysicalMaterial({ color: tier >= 4 ? 0xb8585a : 0xd6dade, metalness: 1, roughness: 0.2, clearcoat: 0.4, clearcoatRoughness: 0.15, envMapIntensity: 1.5 });
  const dark = M(0x2a2c30, { m: 1, r: 0.35 });
  const gold = M(tier >= 2 ? 0xd4a945 : 0x8a7a68, { m: 1, r: tier >= 2 ? 0.28 : 0.4 });
  const leather = M(0x3a2418, { r: 0.7, map: ASSETS.tex.leather || null });
  let glowM = steel;
  const gear = MODELS.gear || {};
  const gearSword = w.wtype === 'espada' && Hm.kind === 'real' && gear['espada' + Math.min(4, tier)];
  const gearStaff = w.wtype === 'baculo' && Hm.kind === 'real' && gear.baculo;
  if (gearSword || gearStaff) {
    // armas élficas realistas (Polyy.AI, CC0): empuñadura en la mano, hoja/cabeza hacia +Y
    const g = new THREE.Group(); Hm.handR.add(g);
    const mdl = (gearSword || gearStaff).clone(true);
    const len = gearSword ? 1.02 + tier * 0.07 : 1.85; mdl.scale.multiplyScalar(len);
    // v0.5.3: el fuste del báculo (≈6 cm de grosor con las lianas) no cabía en un puño: se adelgaza a ~3,5 cm
    if (gearStaff) { mdl.scale.x *= 0.58; mdl.scale.z *= 0.58; }
    g.add(mdl);
    glowM = null;
    mdl.traverse(c => { if (c.isMesh) { c.material = c.material.clone(); c.castShadow = true; if (!glowM) glowM = c.material; } });
    glowM.emissive = glowM.emissive || new THREE.Color(0); glowM.emissiveMap = glowM.map;
    glowM.userData.base = { c: new THREE.Color(0x000000), i: 0 };
    // v0.5.3: hoja hacia abajo y algo adelantada, paralela a la pierna por fuera (antes casi horizontal al frente)
    if (gearSword) Hm.wAim = { g, axis: [0, 1, 0], dir: Hm.hero ? [-0.12, -0.80, 0.58] : [0.12, -0.5, 0.86], up: [1, 0, 0], dirMove: Hm.hero ? [-0.28, -0.72, 0.62] : null };
    else {
      // báculo inclinado hacia fuera para que la cabeza quede junto al hombro y no tape la cara
      // v0.5.3: casi vertical al costado, la cabeza del báculo ~7° hacia fuera (el antebrazo adelantado ya lo separa de la cara)
      Hm.wAim = { g, axis: [0, 1, 0], dir: [Hm.hero ? -0.12 : 0.05, 1, Hm.hero ? 0.04 : 0.14], up: [0, 0, 1], dirMove: [-0.22, 1, -0.20] };
      // al correr el báculo se inclina hacia atrás para que la cabeza no pase por delante de la cara
      // cristal luminoso sobre la cabeza del báculo (color según el nivel)
      const col = w.orb ?? ORB_COL[tier] ?? 0x90caf9;
      const cm = new THREE.MeshPhysicalMaterial({ color: col, emissive: col, emissiveIntensity: 1.6, roughness: 0.05, metalness: 0, transmission: 0.35, thickness: 0.2, ior: 1.6, clearcoat: 1 });
      cm.userData.base = { c: cm.emissive.clone(), i: 1.6 };
      const cr = mesh(new THREE.OctahedronGeometry(0.05, 0), cm, 0, len * 0.62, 0, g, false); cr.scale.set(0.8, 1.4, 0.8);
      glowM = cm;
    }
  } else if (w.wtype === 'espada') {
    const g = new THREE.Group();
    if (Hm.kind === 'real') { Hm.wAim = { g, axis: [0, 1, 0], dir: [0.12, -0.45, 0.88], up: [1, 0, 0] }; }
    else g.rotation.x = Math.PI / 2 - 0.5;
    Hm.handR.add(g);
    // empuñadura forrada de cuero con anillas, pomo y guarda con gavilanes
    mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.2, 10), leather, 0, 0, 0, g);
    for (let i = 0; i < 6; i++) { const r = mesh(new THREE.TorusGeometry(0.021, 0.004, 5, 12), leather, 0, -0.08 + i * 0.032, 0, g); r.rotation.x = Math.PI / 2; }
    const pom = mesh(new THREE.SphereGeometry(0.036, 14, 10), gold, 0, -0.125, 0, g); pom.scale.set(1, 0.8, 0.65);
    const gw = 0.24 + tier * 0.03;
    const guard = new THREE.CatmullRomCurve3([new THREE.Vector3(-gw / 2, 0.135, 0), new THREE.Vector3(0, 0.112, 0), new THREE.Vector3(gw / 2, 0.135, 0)]);
    mesh(taperTube(guard, 16, 0.016, 8, t => 0.7 + Math.abs(t - 0.5) * 0.6), gold, 0, 0, 0, g);
    for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.02, 10, 8), gold, s * gw / 2, 0.137, 0, g);
    mesh(new THREE.BoxGeometry(0.05, 0.04, 0.03), gold, 0, 0.12, 0, g);
    const L = 0.82 + tier * 0.08, bw = 0.055 + tier * 0.006;
    const blade = mesh(bladeGeo(L, bw), steel, 0, 0.135, 0, g);
    // acanaladura central más oscura en ambas caras
    for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(bw * 0.2, L * 0.62, 0.002), dark, 0, 0.135 + L * 0.34, s * 0.0085, g);
    blade.castShadow = true;
  } else if (w.wtype === 'baculo') {
    const g = new THREE.Group(); if (Hm.kind === 'real') { Hm.wAim = { g, axis: [0, 1, 0], dir: [0.05, 1, 0.12], up: [0, 0, 1], off: 0.25 }; } Hm.handR.add(g);
    // bastón de madera nudosa (curva irregular) con regatón de hierro
    const pts = []; for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector3(Math.sin(i * 1.7) * 0.012, -0.55 + i * 0.2, Math.cos(i * 2.3) * 0.012));
    const wood = M(0x6a4a32, { r: 0.85, map: ASSETS.tex.bark || null, nm: ASSETS.tex.barkN || TEX.furN, ns: 0.6 });
    if (wood.map) { wood.map = wood.map.clone(); wood.map.repeat.set(0.4, 3); wood.map.needsUpdate = true; }
    mesh(taperTube(new THREE.CatmullRomCurve3(pts), 40, 0.03, 8, t => 0.75 + 0.25 * Math.sin(t * 22) * 0.3 + t * 0.2), wood, 0, 0, 0, g);
    mesh(new THREE.ConeGeometry(0.026, 0.07, 8), dark, 0, -0.58, 0, g).rotation.x = Math.PI;
    for (const y of [0.15, 0.9]) { const r = mesh(new THREE.TorusGeometry(0.034, 0.007, 6, 14), gold, 0, y, 0, g); r.rotation.x = Math.PI / 2; }
    const col = w.orb ?? ORB_COL[tier] ?? 0x90caf9;
    glowM = new THREE.MeshPhysicalMaterial({ color: col, emissive: col, emissiveIntensity: 1.6, roughness: 0.05, metalness: 0, transmission: 0.35, thickness: 0.2, ior: 1.6, clearcoat: 1 });
    glowM.userData.base = { c: glowM.emissive.clone(), i: 1.6 };
    const cr = mesh(new THREE.OctahedronGeometry(0.075, 0), glowM, 0, 1.36, 0, g, false); cr.scale.set(0.8, 1.5, 0.8);
    // garras de metal que sujetan el cristal
    for (let k = 0; k < 3; k++) {
      const a = k * 2.094, c = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(Math.cos(a) * 0.06, 1.28, Math.sin(a) * 0.06), new THREE.Vector3(Math.cos(a) * 0.07, 1.38, Math.sin(a) * 0.07), new THREE.Vector3(Math.cos(a) * 0.035, 1.46, Math.sin(a) * 0.035)]);
      mesh(taperTube(c, 12, 0.009, 6, t => 1 - t * 0.7), gold, 0, 0, 0, g);
    }
  } else {
    const bg = new THREE.Group();
    // v0.5.2: arco HORIZONTAL en reposo (eje largo hacia delante, paralelo al suelo, cuerda hacia el cuerpo),
    // agarrado por la empuñadura (centro de la madera = origen del grupo). Al disparar, el brazo se levanta
    // hacia delante y la misma orientación lo deja vertical con la cuerda hacia la arquera.
    if (Hm.kind === 'real') { Hm.wAim = { g: bg, axis: [0, 0, 1], dir: [0, -0.04, 1], up: [0, -1, 0], upDir: [1, -0.35, 0], upAtk: [0, -1, 0.15] }; }
    Hm.handL.add(bg);
    // arco recurvo laminado (1,0 m): palas que se adelgazan hacia las puntas y se curvan hacia fuera
    const BS = Hm.kind === 'real' ? 0.76 : 1, BD = Hm.kind === 'real' ? 0.85 : 1, BY = Hm.kind === 'real' ? 0.17 : 0;
    const pts = [[0, 0.06, -0.66], [0, 0.0, -0.58], [0, -0.13, -0.36], [0, -0.17, 0], [0, -0.13, 0.36], [0, 0.0, 0.58], [0, 0.06, 0.66]].map(p => new THREE.Vector3(0, (p[1] + BY) * BD, p[2] * BS));
    const curve = new THREE.CatmullRomCurve3(pts);
    glowM = M([0x6d4c33, 0x5a3a24, 0x7a8a4a, 0x3a6a6a, 0x8a2a24][tier] || 0x6d4c33, { r: 0.45, m: tier >= 2 ? 0.35 : 0, map: ASSETS.tex.planks || null });
    if (glowM.map) { glowM.map = glowM.map.clone(); glowM.map.repeat.set(2, 0.2); glowM.map.needsUpdate = true; }
    mesh(taperTube(curve, 40, 0.028, 8, t => 1 - Math.pow(Math.abs(t - 0.5) * 2, 1.5) * 0.65), glowM, 0, 0, 0, bg);
    mesh(new THREE.CylinderGeometry(0.031, 0.031, 0.14, 10), leather, 0, pts[3].y, 0, bg).rotation.x = Math.PI / 2;
    for (const z of [-0.65, 0.65]) mesh(new THREE.SphereGeometry(0.014, 8, 6), gold, 0, pts[6].y, z * BS, bg);
    const sg = new THREE.BufferGeometry().setFromPoints([pts[0], new THREE.Vector3(0, pts[6].y, 0), pts[6]]);
    const str = new THREE.Line(sg, new THREE.LineBasicMaterial({ color: 0xe8e0d0 })); bg.add(str); Hm.string = sg;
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
  const aw = MODELS.gear && MODELS.gear.alas_angel;
  if (aw && Hm.backA) {
    // alas de ángel de plumas (Mint, CC0); Alas del Fénix: mismas plumas teñidas de fuego
    const fen = w.tier === 1, gl = (w.lvl || 0) * 0.05;
    const k = 1.9 / aw.size.x;
    Hm.wings = [];
    aw.halves.forEach((h, i) => {
      const sx = i === 0 ? -1 : 1, piv = new THREE.Group(); piv.position.set(sx * 0.05, 0.08, -0.15); Hm.backA.add(piv);
      const c = h.clone(true); c.scale.setScalar(k); c.position.set(0, -0.1, -0.05);
      c.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); if (fen) { o.material.color.set(0xffa060); o.material.emissive = new THREE.Color(0xff4a12); o.material.emissiveMap = o.material.map; o.material.emissiveIntensity = 0.9 + gl; } else if (gl) { o.material.emissive = new THREE.Color(0xbfe3ff); o.material.emissiveIntensity = gl * 0.4; } } });
      piv.add(c); Hm.wings.push({ piv, s: sx });
    });
    return;
  }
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
  if (Hm.wings) for (const wg of Hm.wings) wg.piv.rotation.y = wg.fairy ? wg.s * (0.55 + Math.sin(t * 8.5 + wg.ph) * 0.38) : wg.s * (0.5 + Math.sin(t * 3.2) * 0.28);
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
function stripPosTracks(clip) {
  const k = clip.clone();
  k.tracks = k.tracks.filter(t => !t.name.endsWith('.position'));
  return k;
}
function retargetSkeletonClip(clip, srcScene, srcRotY, tgtScene, tgtRotY, opts = {}) {
  // Retarget exacto por delta de rotación en espacio mundo.
  // - Para walk/run usa el bind T-pose recto de Soldier (0° de giro en caderas/piernas) y alinea
  //   únicamente los brazos del origen al A-pose del destino para que las piernas caminen rectas.
  // - Para idle usa el frame 0 de srcRefClip para mantener la pose relajada de pie (con respiración).
  const sClone = SkeletonUtils.clone(srcScene);
  sClone.rotation.set(0, srcRotY, 0);
  if (opts.srcRefClip) {
    const mx = new THREE.AnimationMixer(sClone);
    const ac = mx.clipAction(opts.srcRefClip); ac.play(); mx.update(0);
  }
  sClone.updateMatrixWorld(true);

  const tClone = SkeletonUtils.clone(tgtScene);
  tClone.rotation.set(0, tgtRotY, 0);
  tClone.updateMatrixWorld(true);

  const findBone = (root, key) => {
    let found = null;
    root.traverse(o => { if (!found && o.isBone && o.name.replace(/^mixamorig:?/, '') === key) found = o; });
    return found;
  };
  const rotBoneWorld = (bone, axis, ang) => {
    if (!bone || !ang) return;
    bone.updateMatrixWorld(true);
    const pw = bone.parent ? bone.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
    const qw = new THREE.Quaternion().setFromAxisAngle(axis, ang);
    bone.quaternion.premultiply(pw.clone().invert().multiply(qw).multiply(pw)).normalize();
    bone.updateMatrixWorld(true);
  };

  // Relajar brazos hacia los costados del cuerpo para una postura humana natural (sin pose rígida de maniquí)
  if (opts.relaxTargetArms) {
    const ang = typeof opts.relaxTargetArms === 'number' ? opts.relaxTargetArms : 1.12;
    const elbowBend = opts.elbowBend ?? -0.16;
    const zAx = new THREE.Vector3(0, 0, 1), xAx = new THREE.Vector3(1, 0, 0);
    rotBoneWorld(findBone(tClone, 'LeftArm'), zAx, -ang);
    rotBoneWorld(findBone(tClone, 'RightArm'), zAx, ang);
    rotBoneWorld(findBone(tClone, 'LeftForeArm'), xAx, elbowBend);
    rotBoneWorld(findBone(tClone, 'RightForeArm'), xAx, elbowBend);
    tClone.updateMatrixWorld(true);
  }

  // Alinear dirección de brazos del origen (T-pose) a la pose de brazos del destino en walk/run
  if (opts.alignArms) {
    const p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
    for (const [armK, foreK] of [['LeftArm', 'LeftForeArm'], ['RightArm', 'RightForeArm']]) {
      const sA = findBone(sClone, armK), sF = findBone(sClone, foreK);
      const tA = findBone(tClone, armK), tF = findBone(tClone, foreK);
      if (sA && sF && tA && tF) {
        const sDir = sF.getWorldPosition(p2).sub(sA.getWorldPosition(p1)).normalize().clone();
        const tDir = tF.getWorldPosition(p2).sub(tA.getWorldPosition(p1)).normalize().clone();
        const dq = new THREE.Quaternion().setFromUnitVectors(sDir, tDir);
        const pw = sA.parent ? sA.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
        sA.quaternion.premultiply(pw.clone().invert().multiply(dq).multiply(pw)).normalize();
      }
    }
    sClone.updateMatrixWorld(true);
  }

  // Acercar ligeramente los brazos al cuerpo durante walk/run después de alinear referencias
  if (opts.tuckArms) {
    const zAx = new THREE.Vector3(0, 0, 1);
    rotBoneWorld(findBone(tClone, 'LeftArm'), zAx, -opts.tuckArms);
    rotBoneWorld(findBone(tClone, 'RightArm'), zAx, opts.tuckArms);
    tClone.updateMatrixWorld(true);
  }

  const srcRef = {}, srcPW = {}, tgtRef = {}, tgtPW = {}, tgtNames = {}, nm = opts.nameMap || {};
  sClone.traverse(o => {
    if (!o.isBone) return;
    const key = o.name.replace(/^mixamorig:?/, '');
    srcRef[key] = o.quaternion.clone();
    srcPW[key] = o.parent ? o.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  });
  tClone.traverse(o => {
    if (!o.isBone) return;
    const key = o.name.replace(/^mixamorig:?/, '');
    tgtNames[key] = o.name;
    tgtRef[key] = o.quaternion.clone();
    tgtPW[key] = o.parent ? o.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  });

  const out = clip.clone();
  const qSrc = new THREE.Quaternion(), dqW = new THREE.Quaternion(), qTgt = new THREE.Quaternion();
  const tracks = [];
  for (const tr of out.tracks) {
    if (!tr.name.endsWith('.quaternion')) continue;
    const rawBone = tr.name.slice(0, -'.quaternion'.length);
    const key = rawBone.replace(/^mixamorig:?/, ''), tk = nm[key] || key;
    if (!tgtNames[tk] || !srcRef[key]) continue;
    const nt = tr.clone();
    nt.name = tgtNames[tk] + '.quaternion';
    const v = nt.values;
    const sRefInv = srcRef[key].clone().invert();
    const sPW = srcPW[key], sPWInv = sPW.clone().invert();
    const tPW = tgtPW[tk], tPWInv = tPW.clone().invert();
    const tRef = tgtRef[tk];
    for (let i = 0; i < v.length; i += 4) {
      qSrc.set(v[i], v[i + 1], v[i + 2], v[i + 3]);
      dqW.copy(qSrc).multiply(sRefInv);
      dqW.premultiply(sPW).multiply(sPWInv);
      qTgt.copy(tPWInv).multiply(dqW).multiply(tPW).multiply(tRef).normalize();
      v[i] = qTgt.x; v[i + 1] = qTgt.y; v[i + 2] = qTgt.z; v[i + 3] = qTgt.w;
    }
    tracks.push(nt);
  }
  out.tracks = tracks;
  return out;
}

// Modelos realistas v0.5 (CC0, Grab3D): un personaje riggeado por clase y sexo; mismos huesos tipo Mixamo
const HERO_KEYS = ['caballero_m', 'caballero_f', 'hechicero_m', 'hechicero_f', 'arquera_m', 'arquera_f'];
// Grab3D llama Spine02/Spine01/Spine/neck a lo que Mixamo llama Spine/Spine1/Spine2/Neck
const G3D_MAP = { Spine: 'Spine02', Spine1: 'Spine01', Spine2: 'Spine', Neck: 'neck' };
// Idle procedural v0.5.1 sobre la pose de reposo PROPIA de cada modelo (A-pose de Grab3D).
// El Idle de Soldier.glb no sirve: su esqueleto está en T-pose con ejes distintos y, sumado al
// "relax" anterior, metía los brazos dentro del torso. Aquí solo se baja el brazo desde su A-pose
// hasta `arm` rad respecto a la vertical (con holgura frente a armadura/caderas), se flexiona el codo
// hacia delante y se añade respiración y un leve balanceo.
const TW = -0.7;
const HERO_POSE = {
  // v0.5.2: brazos más atrás, en el plano lateral del torso (mano ≈ 2 cm por delante del hombro, codo apenas
  // flexionado), sin cambiar la separación `arm` que los mantiene fuera del torso
  // v0.5.3: caballero con los brazos más pegados al cuerpo y el codo algo más doblado; hechicero con el brazo
  // del báculo (R) doblado ~75° (antebrazo hacia delante y algo hacia fuera, `yaw`: el puño queda vertical sin
  // forzar la muñeca y el báculo no tapa la cara ni de frente, ni de lado, ni en la vista 3/4 de la selección)
  caballero_m: { arm: 0.22, fwd: 0.05, elbow: -0.18, wrist: 0.06, twist: TW }, caballero_f: { arm: 0.21, fwd: 0.06, elbow: -0.17, wrist: 0.06, twist: TW },
  hechicero_m: { arm: 0.24, fwd: 0.07, elbow: -0.22, wrist: 0.06, twist: TW, R: { arm: 0.20, fwd: 0.22, elbow: -1.30, wrist: 0, yaw: 0.45 } },
  hechicero_f: { arm: 0.23, fwd: 0.08, elbow: -0.20, wrist: 0.06, twist: TW, R: { arm: 0.19, fwd: 0.22, elbow: -1.30, wrist: 0, yaw: 0.45 } },
  arquera_m: { arm: 0.30, fwd: 0.11, elbow: -0.12, wrist: 0.08, twist: TW }, arquera_f: { arm: 0.30, fwd: 0.09, elbow: -0.12, wrist: 0.08, twist: TW }
};
function proceduralIdle(scene, cfg, dur = 4) {
  const sc = SkeletonUtils.clone(scene);
  const bones = []; sc.traverse(o => { if (o.isBone) bones.push(o); });
  const by = n => bones.find(b => b.name === n);
  const rest = new Map(bones.map(b => [b, b.quaternion.clone()]));
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const pw = new THREE.Quaternion(), qw = new THREE.Quaternion(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
  const rotW = (b, ax, ang) => {
    if (!b || !ang) return;
    b.parent.updateMatrixWorld(true); b.parent.getWorldQuaternion(pw);
    qw.setFromAxisAngle(ax, ang);
    b.quaternion.premultiply(pw.clone().invert().multiply(qw).multiply(pw)).normalize();
    b.updateMatrixWorld(true);
  };
  // ángulo actual del brazo (hombro->codo) respecto a la vertical, en el plano frontal
  const armAng = (a, f) => { sc.updateMatrixWorld(true); a.getWorldPosition(p1); f.getWorldPosition(p2); const d = p2.sub(p1); return Math.atan2(Math.abs(d.x), -d.y); };
  const N = 9, times = [], vals = new Map(bones.map(b => [b, []]));
  const sides = [['Left', -1], ['Right', 1]];
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1) * dur, ph = t / dur * Math.PI * 2, br = Math.sin(ph), sw = Math.sin(ph + 0.8);
    for (const b of bones) b.quaternion.copy(rest.get(b));
    sc.updateMatrixWorld(true);
    // respiración: el pecho se abre un poco y vuelve
    rotW(by('Spine02'), X, -0.012 * br); rotW(by('Spine01'), X, -0.010 * br); rotW(by('Spine'), X, -0.012 * br);
    rotW(by('neck'), X, 0.016 * br); rotW(by('Head'), X, 0.006 * br);
    for (const [S, sg] of sides) {
      const sh = by(S + 'Shoulder'), a = by(S + 'Arm'), f = by(S + 'ForeArm'), h = by(S + 'Hand');
      if (!a || !f) continue;
      rotW(sh, Z, sg * 0.012 * br);                                  // hombros suben al inspirar
      const cs = { ...cfg, ...(cfg[S[0]] || {}) };                    // ajustes propios de un lado (L/R)
      const cur = armAng(a, f), tgt = cs.arm + 0.015 * sw;
      // izquierda (+X) baja girando -Z; derecha (-X) baja girando +Z
      rotW(a, Z, sg * (cur - tgt));
      rotW(a, X, cs.fwd + 0.02 * sw);                                // + = brazo hacia atrás
      rotW(f, X, cs.elbow - 0.03 * sw);                              // codo flexionado hacia delante
      if (cs.yaw) rotW(a, Y, -sg * cs.yaw);                          // rotación externa: antebrazo hacia fuera
      if (h && cfg.twist) { sc.updateMatrixWorld(true); f.getWorldPosition(p1); h.getWorldPosition(p2); rotW(f, p2.sub(p1).normalize(), sg * cfg.twist); } // palmas hacia los muslos
      rotW(h, Z, sg * cs.wrist);                                     // muñeca relajada hacia el muslo
    }
    times.push(t);
    for (const b of bones) vals.get(b).push(...b.quaternion.toArray());
  }
  const tracks = bones.map(b => new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', times, vals.get(b)));
  const hips = by('Hips');
  if (hips) tracks.push(new THREE.VectorKeyframeTrack('Hips.position', [0, dur], [...hips.position.toArray(), ...hips.position.toArray()]));
  return new THREE.AnimationClip('idle', dur, tracks);
}
// v0.5.2: puño cerrado. Los modelos Grab3D no tienen huesos de dedos (hechicero_m sí, pero sus pesos son
// pobres y doblarlos arruga la malla), así que se
// deforma la geometría de la mano del arma en el espacio de bind: los vértices más allá de los nudillos
// se enrollan alrededor de un eje paralelo a la línea de nudillos (lado de la palma), como un puño que
// envuelve un mango. La geometría es compartida por todos los clones, así que se hace una vez al cargar.
// Devuelve, en el espacio local del hueso de la mano, el centro del hueco del puño y su eje (por donde
// pasa el mango), que buildHero usa para colocar el arma.
const FIST = {
  // v0.5.3: `relax` = mano libre con los dedos semicerrados (misma deformación, curva más abierta)
  caballero_m: { side: 'Right', r: 0.13, thMax: 3.6, relax: { side: 'Left', r: 0.42, thMax: 1.05, k: 0.6 } },
  caballero_f: { side: 'Right', r: 0.13, thMax: 3.6, relax: { side: 'Left', r: 0.42, thMax: 1.05, k: 0.6 } },
  hechicero_m: { side: 'Right', r: 0.14, thMax: 3.6, relax: { side: 'Left', r: 0.42, thMax: 1.05, k: 0.6 } },
  hechicero_f: { side: 'Right', r: 0.14, thMax: 3.6, relax: { side: 'Left', r: 0.42, thMax: 1.05, k: 0.6 } },
  arquera_m: { side: 'Left' }, arquera_f: { side: 'Left' }
};
function fistHand(scene, cfg) {
  const side = cfg.side, k = cfg.k ?? 0.56, rK = cfg.r ?? 0.15, thMax = cfg.thMax ?? 3.3;
  let out = null;
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    if (out || !mesh.isSkinnedMesh) return;
    const sk = mesh.skeleton, names = sk.bones.map(b => b.name);
    const hi = names.indexOf(side + 'Hand'); if (hi < 0) return;
    const set = new Set(names.map((n, i) => (n === side + 'Hand' || n.startsWith(side + 'Hand') && !n.endsWith('_end')) ? i : -1).filter(i => i >= 0));
    const Ml = sk.boneInverses[hi].clone().multiply(mesh.bindMatrix), Mi = Ml.clone().invert();
    const Rl = new THREE.Matrix3().setFromMatrix4(Ml), Ri = new THREE.Matrix3().setFromMatrix4(Mi);
    const g = mesh.geometry, P = g.attributes.position, N = g.attributes.normal, Ji = g.attributes.skinIndex, Wt = g.attributes.skinWeight;
    const v = new THREE.Vector3(), idx = [], loc = [], wts = [];
    for (let i = 0; i < P.count; i++) {
      let w = 0; for (let c = 0; c < 4; c++) if (set.has(Ji.getComponent(i, c))) w += Wt.getComponent(i, c);
      if (w < 0.05) continue;
      v.fromBufferAttribute(P, i).applyMatrix4(Ml); idx.push(i); loc.push(v.clone()); wts.push(Math.min(1, w));
    }
    const core = loc.filter((q, j) => wts[j] > 0.5);
    if (core.length < 20) return;
    // ejes de la mano por PCA: Y = muñeca->dedos; en la zona de los dedos, S = a lo ancho (dedos uno junto
    // a otro) y n = grosor (dorso<->palma)
    const pca = (pts, skip) => {
      const c = new THREE.Vector3(); pts.forEach(p => c.add(p)); c.divideScalar(pts.length);
      const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (const p of pts) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a * 3 + b] += d[a] * d[b]; }
      let x = new THREE.Vector3(0.31, 0.83, 0.47);
      for (let it = 0; it < 80; it++) { const y = new THREE.Vector3(C[0] * x.x + C[1] * x.y + C[2] * x.z, C[3] * x.x + C[4] * x.y + C[5] * x.z, C[6] * x.x + C[7] * x.y + C[8] * x.z); for (const q of skip) y.addScaledVector(q, -y.dot(q)); x = y.normalize(); }
      return x;
    };
    const Y = pca(core, []); if (Y.y < 0) Y.negate();
    const ts = core.map(q => q.dot(Y)).sort((a, b) => a - b);
    const y0 = ts[Math.floor(ts.length * 0.01)], y1 = ts[ts.length - 1], L = y1 - y0, yk = y0 + k * L;
    const fing = core.filter(q => q.dot(Y) > y0 + 0.6 * L);
    const S = pca(fing, [Y]), n = new THREE.Vector3().crossVectors(S, Y).normalize();
    // signo: en la A-pose las palmas miran hacia el cuerpo (+X mundo la derecha, -X la izquierda); `flip` corrige
    const inward = new THREE.Vector3(side === 'Right' ? 1 : -1, 0, 0).applyMatrix3(new THREE.Matrix3().setFromMatrix4(sk.boneInverses[hi])).normalize();
    if (n.dot(inward) * (cfg.flip ? -1 : 1) < 0) n.negate();
    S.crossVectors(Y, n).normalize();
    const fh = loc.filter((q, j) => wts[j] > 0.5 && q.dot(Y) > yk).map(q => q.dot(n)).sort((a, b) => a - b);
    const fs = loc.filter((q, j) => wts[j] > 0.5 && q.dot(Y) > yk).map(q => q.dot(S)).sort((a, b) => a - b);
    const c0 = fh[Math.floor(fh.length / 2)] || 0, sMid = fs[Math.floor(fs.length / 2)] || 0, r = rK * L;
    const nr = new THREE.Vector3();
    for (let j = 0; j < idx.length; j++) {
      const q = loc[j], t = q.dot(Y) - yk; if (t <= 0) continue;
      const w = wts[j], h = q.dot(n), ls = q.dot(S), dh = h - c0 - r;
      let th = t / r, ex = 0; if (th > thMax) { ex = (t - thMax * r) * 0.35; th = thMax; }
      const na = yk - dh * Math.sin(th) + ex * Math.cos(th), nh = c0 + r + dh * Math.cos(th) + ex * Math.sin(th);
      const bent = new THREE.Vector3().addScaledVector(Y, na).addScaledVector(n, nh).addScaledVector(S, ls);
      const p = q.clone().lerp(bent, w).applyMatrix4(Mi);
      P.setXYZ(idx[j], p.x, p.y, p.z);
      if (N) { nr.fromBufferAttribute(N, idx[j]).applyMatrix3(Rl).normalize().applyAxisAngle(S, th * w).applyMatrix3(Ri).normalize(); N.setXYZ(idx[j], nr.x, nr.y, nr.z); }
    }
    P.needsUpdate = true; if (N) N.needsUpdate = true;
    const center = new THREE.Vector3().addScaledVector(Y, yk).addScaledVector(n, c0 + r * 0.92).addScaledVector(S, sMid);
    out = { side, bone: side + 'Hand', center, axis: S.clone(), palm: n.clone(), L };
  });
  return out;
}
function inPlace(clip) {
  // quita el desplazamiento horizontal de la cadera (el juego mueve al personaje)
  const k = clip.clone();
  k.tracks = k.tracks.filter(t => !t.name.endsWith('.position') || /Hips\.position$/.test(t.name));
  for (const t of k.tracks) if (t.name.endsWith('.position')) { const v = t.values, x0 = v[0], z0 = v[2]; for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; } }
  return k;
}
async function loadModels() {
  // Personajes riggeados; se cargan igual en línea (assets/) u offline (window.__ASSETS, sin fetch)
  const get = f => loadBytes(f).then(parseGLB);
  const s = await get('Soldier.glb');
  const sClips = {}; for (const c of s.animations) sClips[c.name.toLowerCase()] = c;
  MODELS.soldier = prepModel(s.scene, sClips, Math.PI);
  MODELS.heroes = {}; MODELS.npc = {}; MODELS.gear = {};
  await Promise.all(HERO_KEYS.map(k => get('chars/' + k + '.glb').then(g => {
    const own = {}; for (const c of g.animations) own[c.name.toLowerCase()] = inPlace(c);
    const clips = { idle: proceduralIdle(g.scene, HERO_POSE[k]), walk: own.walk, run: own.run || own.walk };
    const m = prepModel(g.scene, clips, 0); m.scale = 1; m.key = k;
    try { m.fist = fistHand(g.scene, FIST[k]); if (FIST[k].relax) fistHand(g.scene, FIST[k].relax); } catch (e) { console.warn('puño', k, e); }
    g.scene.traverse(o => { if (o.isMesh) { o.material.side = THREE.FrontSide; o.material.envMapIntensity = 1.0; } });
    MODELS.heroes[k] = m;
  }).catch(e => console.warn('héroe', k, e))));
  // NPC: caballera (Vinish, CC BY 4.0, con Idle), archimago (Stuffin3D, CC0) y elfa guerrera (Mint, CC0)
  await Promise.all(['lira', 'morgo', 'elina'].map(k => get('npc/' + k + '.glb').then(g => {
    const clips = {}; for (const c of g.animations) clips[c.name.toLowerCase()] = inPlace(c);
    MODELS.npc[k] = prepModel(g.scene, clips, 0);
  }).catch(e => console.warn('npc', k, e))));
  // Equipo: armas élficas (Polyy.AI, CC0) y alas de ángel (Mint, CC0)
  await Promise.all(['espada0', 'espada1', 'espada2', 'espada3', 'espada4', 'baculo', 'alas_angel'].map(k => get('gear/' + k + '.glb').then(g => {
    g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
    MODELS.gear[k] = k === 'alas_angel' ? prepWings(g.scene) : normalizeLong(g.scene, k === 'baculo');
  }).catch(e => console.warn('equipo', k, e))));
  // Modelos antiguos (HeroMale/Michelle) solo si falta algún héroe
  if (HERO_KEYS.some(k => !MODELS.heroes[k])) {
    const [hm, hf] = await Promise.all([get('legacy/HeroMale.glb').catch(() => null), get('legacy/Michelle.glb').catch(() => null)]);
    if (hm) MODELS.male = prepModel(hm.scene, {
      idle: retargetSkeletonClip(sClips.idle, s.scene, Math.PI, hm.scene, 0, { srcRefClip: sClips.idle, relaxTargetArms: 0.56, elbowBend: -0.14 }),
      walk: retargetSkeletonClip(sClips.walk, s.scene, Math.PI, hm.scene, 0, { alignArms: true, tuckArms: 0.12 }),
      run: retargetSkeletonClip(sClips.run, s.scene, Math.PI, hm.scene, 0, { alignArms: true, tuckArms: 0.12 })
    }, 0);
    if (hf) MODELS.female = prepModel(hf.scene, {
      idle: retargetSkeletonClip(sClips.idle, s.scene, Math.PI, hf.scene, 0, { srcRefClip: sClips.idle, relaxTargetArms: 1.30, elbowBend: -0.16 }),
      walk: retargetSkeletonClip(sClips.walk, s.scene, Math.PI, hf.scene, 0, { alignArms: true, tuckArms: 0.10 }),
      run: retargetSkeletonClip(sClips.run, s.scene, Math.PI, hf.scene, 0, { alignArms: true, tuckArms: 0.10 })
    }, 0);
  }
}
// Orienta un arma alargada: eje mayor -> +Y, empuñadura en el origen, longitud 1 (se escala al usarla)
function normalizeLong(sc, staff) {
  sc.updateMatrixWorld(true);
  const pts = [], v = new THREE.Vector3();
  sc.traverse(o => { if (!o.isMesh) return; const a = o.geometry.attributes.position; const st = Math.max(1, Math.floor(a.count / 1500)); for (let i = 0; i < a.count; i += st) pts.push(v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld).clone()); });
  const c = new THREE.Vector3(); pts.forEach(p => c.add(p)); c.divideScalar(pts.length);
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) { const d = [p.x - c.x, p.y - c.y, p.z - c.z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i * 3 + j] += d[i] * d[j]; }
  const pow = (skip) => { let x = new THREE.Vector3(0.6, 0.7, 0.4); for (let it = 0; it < 60; it++) { const y = new THREE.Vector3(C[0] * x.x + C[1] * x.y + C[2] * x.z, C[3] * x.x + C[4] * x.y + C[5] * x.z, C[6] * x.x + C[7] * x.y + C[8] * x.z); if (skip) y.addScaledVector(skip, -y.dot(skip)); x = y.normalize(); } return x; };
  const ax = pow(null), ax2 = pow(ax);
  const ts = pts.map(p => p.clone().sub(c).dot(ax)), us = pts.map(p => p.clone().sub(c).dot(ax2));
  let t0 = Infinity, t1 = -Infinity; ts.forEach(t => { t0 = Math.min(t0, t); t1 = Math.max(t1, t); });
  const NB = 40, lo = new Array(NB).fill(Infinity), hi = new Array(NB).fill(-Infinity);
  ts.forEach((t, i) => { const b = Math.min(NB - 1, Math.floor((t - t0) / (t1 - t0) * NB)); lo[b] = Math.min(lo[b], us[i]); hi[b] = Math.max(hi[b], us[i]); });
  const w = lo.map((l, i) => Math.max(0, hi[i] - l));
  let gi = 0; w.forEach((x, i) => { if (x > w[gi]) gi = i; });
  let dirSign, gripF;
  // v0.5.3: báculo agarrado a media altura; espada agarrada justo bajo la guarda (el puño toca la guarda)
  if (staff) { dirSign = gi >= NB / 2 ? 1 : -1; gripF = 0.5; }
  else {
    let a = gi, b = gi; while (a > 0 && w[a - 1] > w[gi] * 0.5) a--; while (b < NB - 1 && w[b + 1] > w[gi] * 0.5) b++;
    const lowSide = a, highSide = NB - 1 - b;                 // bins de hoja a cada lado de la guarda
    dirSign = highSide >= lowSide ? 1 : -1;                    // la hoja es el lado más largo
    const FH = 0.042;                                          // medio ancho del puño (fracción del largo)
    gripF = dirSign > 0 ? Math.max(0.04, a / NB - FH) : Math.min(0.96, (b + 1) / NB + FH);
  }
  const L = t1 - t0, tg = t0 + gripF * L;
  // centro real de la sección en el punto de agarre (el mango/báculo no está siempre sobre el eje PCA)
  const ax3 = new THREE.Vector3().crossVectors(ax, ax2).normalize(), sl = [];
  pts.forEach((p, i) => { if (Math.abs(ts[i] - tg) < 0.025 * L) sl.push(p); });
  const med = a => { a.sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
  if (!staff) {
    // v0.5.3: mango más corto por detrás del puño (estas espadas élficas traen ~30 cm de empuñadura y, con la
    // hoja hacia abajo, el resto del mango subía por el antebrazo). El tramo entre el puño y el pomo se
    // comprime a lo largo del eje y el pomo se desplaza entero, sin deformarse.
    const sd = dirSign, fe = tg - sd * 0.042 * L, pe = (sd > 0 ? t0 : t1) + sd * 0.06 * L, keep = 0.045 * L;
    const span = (fe - pe) * sd;
    if (span > keep * 1.2) {
      const shift = span - keep, wv = new THREE.Vector3(), inv = new THREE.Matrix4();
      sc.traverse(o => {
        if (!o.isMesh) return;
        const P = o.geometry.attributes.position; inv.copy(o.matrixWorld).invert();
        for (let i = 0; i < P.count; i++) {
          wv.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
          const t = wv.clone().sub(c).dot(ax), d = (fe - t) * sd;       // d > 0: detrás del puño
          if (d <= 0) continue;
          const nd = d >= span ? d - shift : d * keep / span;
          wv.addScaledVector(ax, (d - nd) * sd).applyMatrix4(inv); P.setXYZ(i, wv.x, wv.y, wv.z);
        }
        P.needsUpdate = true; o.geometry.computeBoundingSphere(); o.geometry.computeBoundingBox();
      });
    }
  }
  const grip = c.clone().addScaledVector(ax, tg);
  if (sl.length > 8) {
    const m2 = med(sl.map(p => p.clone().sub(c).dot(ax2))), m3 = med(sl.map(p => p.clone().sub(c).dot(ax3)));
    grip.addScaledVector(ax2, m2).addScaledVector(ax3, m3);
  }
  const up = ax.clone().multiplyScalar(dirSign);
  const q = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(0, 1, 0));
  // la cara plana de la hoja mira a +Z
  const flat = ax2.clone().applyQuaternion(q); const spin = Math.atan2(flat.z, flat.x);
  const holder = new THREE.Group(), inner = new THREE.Group();
  inner.add(sc); sc.position.sub(grip); inner.quaternion.copy(q);
  const spinG = new THREE.Group(); spinG.rotation.y = spin; spinG.add(inner);
  holder.add(spinG); holder.scale.setScalar(1 / L);
  holder.userData.len = 1; return holder;
}
// Alas de ángel: se separan en mitad izquierda y derecha para batirlas
function prepWings(sc) {
  sc.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(sc), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const halves = [];
  for (const sgn of [-1, 1]) {
    const g = new THREE.Group();
    sc.traverse(o => {
      if (!o.isMesh) return;
      const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      src.applyMatrix4(o.matrixWorld); src.translate(-c.x, -c.y, -c.z);
      const P = src.attributes.position, keep = [];
      for (let i = 0; i < P.count; i += 3) { const x = (P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) / 3; if (x * sgn >= 0) keep.push(i); }
      const out = new THREE.BufferGeometry();
      for (const nm of Object.keys(src.attributes)) {
        const a = src.attributes[nm], arr = new Float32Array(keep.length * 3 * a.itemSize);
        let k = 0; for (const i of keep) for (let j = 0; j < 3; j++) for (let q = 0; q < a.itemSize; q++) arr[k++] = a.getComponent(i + j, q);
        out.setAttribute(nm, new THREE.BufferAttribute(arr, a.itemSize));
      }
      const mm = new THREE.Mesh(out, o.material); mm.castShadow = true; g.add(mm);
    });
    halves.push(g);
  }
  return { halves, size: sz };
}
function prepModel(sc, clips, rotY = 0) {
  sc.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(sc), h = box.max.y - box.min.y;
  sc.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
  return { scene: sc, clips, scale: 1.8 / h, minY: box.min.y, rotY };
}
function socket(bone) {
  const g = new THREE.Group(); bone.add(g);
  const ws = new THREE.Vector3(); bone.getWorldScale(ws); g.scale.set(1 / ws.x, 1 / ws.y, 1 / ws.z); return g;
}
function attachHumanBody3D(Hm, o) {
  const girl = !!Hm.girl;
  const cls = o.cls || 'caballero';
  const isElf = cls === 'arquera' && !o.monster;
  const defaultSkin = isElf ? 0xeab996 : (girl ? 0xe5b18a : 0xd9a177);
  const skinM = M(o.skin ?? defaultSkin, { r: o.skinR ?? 0.78, m: 0 });
  const lipM = M(o.monster ? (o.skin ?? 0x444444) : (girl ? 0xc25b62 : 0xa86b54), { r: 0.55 });
  const clothCol = o.cloth ?? (cls === 'caballero' ? 0x7c2828 : cls === 'hechicero' ? 0x2f2d68 : 0x2f6338);
  const baseShirtM = M(clothCol, { r: 0.88, nm: TEX.furN, ns: 0.35, ds: true });
  const armorM = o.armor ? armorMats(o.armor, cls) : null;
  const shirtM = armorM ? armorM.main : baseShirtM;
  const pantsM = M(o.pants ?? (girl ? 0x3b302a : 0x322b25), { r: 0.88, nm: TEX.furN, ns: 0.3 });
  const beltM = M(0x3a2415, { r: 0.65 });
  const buckleM = M(0xd4a844, { m: 0.85, r: 0.3 });
  const shoeM = M(0x462d1c, { r: 0.72 });
  const defaultHair = cls === 'arquera' ? (girl ? 0xe6be5c : 0xc69d4c)
    : cls === 'hechicero' ? (girl ? 0xbdb4dc : 0xd5d7e2)
    : (girl ? 0x5c2c18 : 0x3a2416);
  const hairCol = o.hair != null ? o.hair : defaultHair;
  const hairM = M(hairCol, { r: 0.82, nm: TEX.furN, ns: 0.5 });

  // 1. Caderas y cintura (Hips / Spine / Spine1)
  if (Hm.hipsS) {
    const hipW = girl ? 0.148 : 0.142, hipD = girl ? 0.118 : 0.112;
    const pelv = mesh(new THREE.SphereGeometry(1, 16, 12), pantsM, 0, -0.01, 0, Hm.hipsS);
    pelv.scale.set(hipW, 0.115, hipD);
    if (!o.armor) {
      // Cinturón medieval base
      const bt = mesh(new THREE.CylinderGeometry(girl ? 0.132 : 0.142, girl ? 0.145 : 0.146, 0.055, 16), beltM, 0, 0.055, 0, Hm.hipsS);
      bt.scale.set(1.06, 1, 0.82);
      mesh(new THREE.BoxGeometry(0.055, 0.048, 0.03), buckleM, 0, 0.055, (girl ? 0.115 : 0.12), Hm.hipsS);
      // Faldellín / túnica base femenina o túnica larga si no lleva armadura
      if (girl || o.robe || o.skirt) {
        const skM = o.skirt ? M(o.skirt, { r: 0.88, nm: TEX.furN, ns: 0.35, ds: true }) : baseShirtM;
        const skH = o.robe ? 0.70 : 0.30, skB = o.robe ? 0.45 : 0.24;
        mesh(new THREE.CylinderGeometry(girl ? 0.15 : 0.17, skB, skH, 20, 1, true), skM, 0, 0.02 - skH * 0.5, o.robe ? 0.035 : 0.01, Hm.hipsS);
      }
    }
  }
  if (Hm.spineS) {
    const waist = mesh(new THREE.CylinderGeometry(girl ? 0.106 : 0.134, girl ? 0.128 : 0.140, 0.16, 16), shirtM, 0, 0.06, 0, Hm.spineS);
    waist.scale.set(1.08, 1, 0.78);
  }
  if (Hm.spine1S) {
    const mid = mesh(new THREE.CylinderGeometry(girl ? 0.125 : 0.156, girl ? 0.106 : 0.134, 0.15, 16), shirtM, 0, 0.06, 0, Hm.spine1S);
    mid.scale.set(1.10, 1, 0.78);
  }

  // 2. Pecho / Torso superior anatómico (Spine2)
  if (Hm.back) {
    const pts = girl
      ? [[0.00, -0.05], [0.105, -0.04], [0.125, 0.03], [0.142, 0.11], [0.135, 0.155], [0.062, 0.175], [0, 0.175]]
      : [[0.00, -0.05], [0.138, -0.04], [0.162, 0.04], [0.184, 0.12], [0.172, 0.165], [0.072, 0.18], [0, 0.18]];
    const torsoGeo = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 20);
    const torso = mesh(torsoGeo, shirtM, 0, 0, 0, Hm.back);
    torso.scale.set(girl ? 1.08 : 1.14, 1, 0.76);
    if (girl && !o.monster) {
      // Contorno femenino natural sobre la túnica o coraza
      for (const s of [-1, 1]) {
        const b = mesh(new THREE.SphereGeometry(0.062, 14, 12), shirtM, s * 0.056, 0.068, 0.074, Hm.back);
        b.scale.set(1.05, 0.92, 0.92);
      }
    }
    // Cuello de la camisa (muestra piel humana limpia en la clavícula)
    const collar = mesh(new THREE.CylinderGeometry(girl ? 0.062 : 0.075, girl ? 0.076 : 0.088, 0.042, 14), skinM, 0, 0.162, 0.015, Hm.back);
    collar.scale.set(1, 1, 0.85);
  }

  // 3. Cuello (Neck)
  if (Hm.neckS) {
    mesh(new THREE.CylinderGeometry(girl ? 0.048 : 0.058, girl ? 0.054 : 0.066, 0.11, 14), skinM, 0, 0.035, 0, Hm.neckS);
  }

  // 4. Cabeza humana esculpida, rostro expresivo, orejas y cabello (Head)
  if (Hm.headS) {
    const hg = new THREE.Group();
    Hm.headS.add(hg);
    // Perfil craneal y mandíbula humana suave
    const headPts = girl
      ? [[0, 0.01], [0.048, 0.02], [0.082, 0.055], [0.098, 0.105], [0.106, 0.155], [0.096, 0.198], [0.062, 0.224], [0, 0.232]]
      : [[0, 0.008], [0.058, 0.02], [0.092, 0.055], [0.106, 0.105], [0.114, 0.155], [0.102, 0.200], [0.066, 0.228], [0, 0.236]];
    const skull = mesh(new THREE.LatheGeometry(headPts.map(([r, y]) => new THREE.Vector2(r, y)), 22), skinM, 0, 0, 0, hg);
    skull.scale.set(0.95, 1, 1.08);

    // Nariz esculpida
    const nose = mesh(new THREE.ConeGeometry(girl ? 0.014 : 0.017, 0.042, 8), skinM, 0, 0.098, girl ? 0.108 : 0.116, hg);
    nose.rotation.x = Math.PI * 0.44;
    nose.scale.set(0.85, 1, 0.7);

    // Ojos (esclerótica, iris de color y pupila) + cejas
    const irisCol = o.eyeGlow ? o.eyeGlow : (isElf ? 0x2ea86a : cls === 'hechicero' ? 0x3b82f6 : 0x6b4423);
    const scleraM = M(o.eyeGlow ? 0x111111 : 0xf6f6f4, { r: 0.2 });
    const irisM = o.eyeGlow ? M(0x000000, { e: o.eyeGlow, ei: 3 }) : M(irisCol, { r: 0.15 });
    const pupilM = M(0x111111, { r: 0.1 });
    const browM = M(hairCol, { r: 0.85 });
    const ez = girl ? 0.098 : 0.106, ex = girl ? 0.036 : 0.040;
    for (const s of [-1, 1]) {
      const ew = mesh(new THREE.SphereGeometry(girl ? 0.017 : 0.016, 10, 8), scleraM, s * ex, 0.122, ez, hg, false);
      ew.scale.set(1.15, girl ? 0.92 : 0.82, 0.55);
      mesh(new THREE.SphereGeometry(girl ? 0.0105 : 0.0095, 8, 8), irisM, s * ex, 0.122, ez + 0.006, hg, false).scale.set(1, 1, 0.5);
      if (!o.eyeGlow) mesh(new THREE.SphereGeometry(0.0055, 8, 6), pupilM, s * ex, 0.122, ez + 0.009, hg, false).scale.set(1, 1, 0.5);
      // Cejas y pestañas femeninas
      const brow = mesh(new THREE.BoxGeometry(girl ? 0.036 : 0.042, girl ? 0.007 : 0.011, 0.012), browM, s * ex, 0.143, ez + 0.004, hg, false);
      brow.rotation.z = -s * (girl ? 0.12 : 0.06);
      if (girl && !o.monster) {
        mesh(new THREE.BoxGeometry(0.034, 0.005, 0.008), pupilM, s * ex, 0.132, ez + 0.006, hg, false);
      }
    }

    // Labios
    const lips = mesh(new THREE.SphereGeometry(girl ? 0.022 : 0.024, 10, 8), lipM, 0, 0.062, girl ? 0.095 : 0.104, hg, false);
    lips.scale.set(1.15, girl ? 0.42 : 0.34, 0.45);

    // Orejas (puntiagudas de elfo para Arquera o goblin; orejas humanas normales para el resto)
    for (const s of [-1, 1]) {
      if (isElf || o.ears) {
        const ear = mesh(new THREE.ConeGeometry(0.018, o.ears ? 0.14 : 0.105, 6), skinM, s * (girl ? 0.118 : 0.125), 0.126, -0.005, hg);
        ear.rotation.z = -s * 1.25; ear.rotation.y = -s * 0.25;
      } else {
        const ear = mesh(new THREE.SphereGeometry(0.02, 8, 8), skinM, s * (girl ? 0.098 : 0.106), 0.112, -0.005, hg);
        ear.scale.set(0.45, 1.15, 0.7);
      }
    }

    // Barba de sabio para Hechicero hombre (o NPC Morgo)
    if (!girl && !o.monster && (cls === 'hechicero' || o.beard)) {
      const beard = mesh(new THREE.ConeGeometry(0.056, 0.12, 10), hairM, 0, 0.01, 0.072, hg);
      beard.rotation.x = Math.PI - 0.18;
      beard.scale.set(1.05, 1, 0.72);
      const stache = mesh(new THREE.BoxGeometry(0.078, 0.016, 0.022), hairM, 0, 0.072, 0.105, hg);
      stache.scale.set(1, 1, 0.9);
    }

    // Cabello esculpido (cubre coronilla y flequillo sin huecos; se oculta la coronilla si lleva yelmo de caballero)
    const fullHelm = o.helm && (o.helm.cls || cls) === 'caballero';
    if (!o.noHair) {
      if (!fullHelm) {
        // Volumen superior continuo cubriendo toda la coronilla
        const cap = mesh(new THREE.SphereGeometry(girl ? 0.120 : 0.128, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62), hairM, 0, 0.128, -0.008, hg);
        cap.scale.set(1.02, 1.08, 1.14);
        cap.rotation.x = -0.08;
        // Flequillo / mechón frontal natural sobre la frente
        const bangs = mesh(new THREE.SphereGeometry(girl ? 0.104 : 0.112, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.45), hairM, 0, 0.172, 0.046, hg);
        bangs.scale.set(1.06, 0.68, 1.02);
        bangs.rotation.x = 0.24;
      }
      if (girl) {
        // Cabellera larga femenina cayendo sobre espalda y hombros
        const hBack = new THREE.Group();
        hBack.position.set(0, 0.13, -0.098);
        hg.add(hBack);
        const mane = mesh(new THREE.CylinderGeometry(0.10, 0.13, 0.37, 14), hairM, 0, -0.17, -0.015, hBack);
        mane.scale.set(1.08, 1, 0.52);
        const tip = mesh(new THREE.ConeGeometry(0.12, 0.14, 12), hairM, 0, -0.41, -0.015, hBack);
        tip.rotation.x = Math.PI;
        tip.scale.set(1.05, 1, 0.48);
        Hm.hairBack = hBack;
        // Mechones laterales enmarcando el rostro
        for (const s of [-1, 1]) {
          const lock = mesh(new THREE.CapsuleGeometry(0.025, 0.18, 4, 8), hairM, s * 0.092, 0.06, 0.02, hg);
          lock.rotation.z = s * 0.08;
        }
      } else {
        // Nuca y patillas masculinas
        const backH = mesh(new THREE.CylinderGeometry(0.110, 0.096, 0.13, 14), hairM, 0, 0.10, -0.032, hg);
        backH.scale.set(0.98, 1, 0.88);
      }
    }
  }

  // 5. Brazos, antebrazos y manos humanas (Arm -> ForeArm -> Hand)
  const sleeveM = armorM ? armorM.main : baseShirtM;
  const gloveM = o.gloves && armorM ? armorM.trim : skinM;
  const armR = girl ? 0.044 : 0.056, elbowR = girl ? 0.038 : 0.048, wristR = girl ? 0.028 : 0.036;
  for (const [ua, fa, ha] of [[Hm.armL, Hm.foreL, Hm.handLS], [Hm.armR, Hm.foreR, Hm.handRS]]) {
    if (ua) {
      // Hombro redondeado continuo + manga / brazo superior (0..0.232 en +Y)
      mesh(new THREE.SphereGeometry(armR * 1.28, 12, 10), sleeveM, 0, -0.008, 0, ua);
      mesh(new THREE.CylinderGeometry(armR * 1.08, armR * 0.94, 0.135, 12), sleeveM, 0, 0.065, 0, ua);
      mesh(new THREE.CylinderGeometry(armR * 0.92, elbowR, 0.12, 12), (cls === 'hechicero' && o.armor) ? sleeveM : skinM, 0, 0.18, 0, ua);
      mesh(new THREE.SphereGeometry(elbowR, 10, 8), (cls === 'hechicero' && o.armor) ? sleeveM : skinM, 0, 0.232, 0, ua);
    }
    if (fa) {
      // Antebrazo humano (0..0.241 en +Y) + brazalete si lleva armadura
      mesh(new THREE.CylinderGeometry(elbowR * 0.98, wristR, 0.24, 12), skinM, 0, 0.12, 0, fa);
      if (o.armor) {
        const bracerM = armorMats(o.armor, cls).trim;
        mesh(new THREE.CylinderGeometry(wristR * 1.32, wristR * 1.16, 0.11, 12), bracerM, 0, 0.175, 0, fa);
      }
    }
    if (ha) {
      const palm = mesh(new THREE.BoxGeometry(wristR * 1.9, 0.085, wristR * 1.25), gloveM, 0, 0.045, 0, ha);
      palm.scale.set(1, 1, 0.9);
      mesh(new THREE.SphereGeometry(wristR * 0.95, 8, 8), gloveM, 0, 0.09, 0, ha);
    }
  }

  // 6. Piernas y pies humanos (UpLeg -> Leg -> Foot)
  const thTop = girl ? 0.074 : 0.082, knR = girl ? 0.050 : 0.058, ankR = girl ? 0.036 : 0.043;
  for (const [up, lo, ft] of [[Hm.upLegL, Hm.legL, Hm.footL], [Hm.upLegR, Hm.legR, Hm.footR]]) {
    if (up) {
      mesh(new THREE.SphereGeometry(thTop * 1.04, 12, 10), pantsM, 0, 0.01, 0, up);
      mesh(new THREE.CylinderGeometry(thTop, knR, 0.435, 14), pantsM, 0, 0.218, 0, up);
      mesh(new THREE.SphereGeometry(knR * 1.02, 10, 8), pantsM, 0, 0.433, 0, up);
    }
    if (lo) {
      // Pantorrilla esculpida (0..0.443 en +Y)
      mesh(new THREE.CylinderGeometry(knR, knR * 1.04, 0.18, 12), pantsM, 0, 0.09, 0, lo);
      mesh(new THREE.CylinderGeometry(knR * 1.04, ankR, 0.27, 12), pantsM, 0, 0.31, 0, lo);
    }
    if (ft && !o.boots) {
      // Zapato de cuero medieval cuando no lleva botas equipadas
      const sh = mesh(new THREE.BoxGeometry(ankR * 2.1, 0.18, 0.095), shoeM, 0, 0.06, -0.01, ft);
      sh.position.z = -0.01;
    }
  }
}

function attachHelm3D(Hm, it, fallbackCls) {
  if (!Hm.headS || !it) return;
  const { main, trim, acc, glow, cls, tier: t } = armorMats(it, fallbackCls);
  const g = new THREE.Group();
  const sH = Hm.girl ? 0.86 : 0.92;
  g.scale.setScalar(sH);
  g.position.y = Hm.girl ? 0.025 : 0.02;
  Hm.headS.add(g);

  if (cls === 'hechicero') {
    // 5 sombreros / coronas arcanas distintas para el Hechicero
    const brimR = 0.27 + t * 0.02;
    const brim = mesh(new THREE.CylinderGeometry(brimR * 0.92, brimR, 0.025, 24), main, 0, 0.18, -0.01, g);
    brim.rotation.x = -0.08;
    mesh(new THREE.TorusGeometry(0.155, 0.02, 10, 24), trim, 0, 0.205, -0.01, g).rotation.x = Math.PI / 2;
    const coneH = 0.42 + t * 0.04;
    const cone = mesh(new THREE.ConeGeometry(0.155, coneH, 18), main, 0, 0.2 + coneH * 0.46, -0.04, g);
    cone.rotation.x = -0.22 - t * 0.03;
    if (t === 1) {
      // Media luna plateada brillante al frente
      const moon = mesh(new THREE.TorusGeometry(0.055, 0.012, 8, 18, Math.PI * 1.35), glow, 0, 0.29, 0.125, g, false);
      moon.rotation.z = 0.6;
    } else if (t === 2) {
      // Cristal esmeralda + aro dorado místico
      mesh(new THREE.OctahedronGeometry(0.05, 0), glow, 0, 0.28, 0.135, g, false);
      const ring = mesh(new THREE.TorusGeometry(0.22, 0.014, 8, 24), trim, 0, 0.36, -0.04, g);
      ring.rotation.x = Math.PI / 2 - 0.18;
    } else if (t === 3) {
      // Sombrero de Archimago con puntas doradas y halo astral
      for (const s of [-1, 1]) {
        const sp = mesh(new THREE.ConeGeometry(0.032, 0.18, 6), trim, s * 0.16, 0.28, 0.02, g);
        sp.rotation.z = -s * 0.45;
      }
      mesh(new THREE.OctahedronGeometry(0.055, 0), glow, 0, 0.30, 0.14, g, false);
      const halo = mesh(new THREE.TorusGeometry(0.26, 0.016, 8, 28), glow, 0, 0.46, -0.07, g, false);
      halo.rotation.x = Math.PI / 2 - 0.3;
    } else if (t >= 4) {
      // Corona-sombrero del Fénix del Vacío con cuernos arcanos y halo flameante
      for (const s of [-1, 1]) {
        const h1 = mesh(new THREE.ConeGeometry(0.035, 0.26, 8), trim, s * 0.17, 0.30, 0.01, g);
        h1.rotation.z = -s * 0.65; h1.rotation.x = -0.25;
        const h2 = mesh(new THREE.ConeGeometry(0.022, 0.18, 6), glow, s * 0.25, 0.42, -0.03, g, false);
        h2.rotation.z = -s * 0.2;
      }
      const halo = mesh(new THREE.TorusGeometry(0.28, 0.018, 10, 28), glow, 0, 0.50, -0.08, g, false);
      halo.rotation.x = Math.PI / 2 - 0.25;
      mesh(new THREE.OctahedronGeometry(0.06, 0), glow, 0, 0.29, 0.15, g, false);
    }
  } else if (cls === 'arquera') {
    // 5 sombreros / diademas / coronas de Arquera
    if (t === 0) {
      // Gorro de exploradora con pluma lateral
      const cap = mesh(new THREE.SphereGeometry(0.155, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), main, 0, 0.14, -0.01, g);
      cap.scale.set(1.05, 0.95, 1.15);
      const brim = mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.024, 18), trim, 0, 0.15, 0.01, g);
      brim.rotation.x = -0.14;
      const feather = mesh(new THREE.ConeGeometry(0.032, 0.26, 6), acc, 0.15, 0.27, -0.02, g);
      feather.scale.set(0.45, 1, 1); feather.rotation.z = -0.45; feather.rotation.x = -0.35;
    } else if (t === 1) {
      // Sombrero de cazadora Hoja Verde con doble pluma
      const brim = mesh(new THREE.CylinderGeometry(0.19, 0.25, 0.025, 20), main, 0, 0.16, 0, g);
      brim.rotation.x = -0.1;
      const crown = mesh(new THREE.ConeGeometry(0.145, 0.28, 14), main, 0, 0.29, -0.04, g);
      crown.rotation.x = -0.35;
      mesh(new THREE.TorusGeometry(0.15, 0.016, 8, 20), trim, 0, 0.19, -0.01, g).rotation.x = Math.PI / 2;
      for (const s of [-1, 1]) {
        const lf = mesh(new THREE.ConeGeometry(0.035, 0.25, 6), trim, s * 0.16, 0.28, -0.04, g);
        lf.scale.set(0.4, 1, 1); lf.rotation.z = -s * 0.55; lf.rotation.x = -0.35;
      }
    } else if (t === 2) {
      // Diadema élfica plateada con hojas laterales y gema esmeralda
      mesh(new THREE.TorusGeometry(0.145, 0.016, 10, 24), trim, 0, 0.17, 0.01, g).rotation.x = Math.PI / 2 + 0.15;
      mesh(new THREE.OctahedronGeometry(0.042, 0), glow, 0, 0.20, 0.155, g, false);
      for (const s of [-1, 1]) {
        const w1 = mesh(new THREE.ConeGeometry(0.045, 0.22, 5), main, s * 0.155, 0.23, -0.01, g);
        w1.scale.set(0.35, 1, 0.8); w1.rotation.z = -s * 0.65; w1.rotation.x = -0.35;
      }
    } else if (t === 3) {
      // Diadema alada Brisa Celeste (Valquiria)
      mesh(new THREE.TorusGeometry(0.15, 0.02, 10, 24), main, 0, 0.165, 0, g).rotation.x = Math.PI / 2 + 0.12;
      mesh(new THREE.OctahedronGeometry(0.048, 0), glow, 0, 0.21, 0.155, g, false);
      for (const s of [-1, 1]) {
        const w1 = mesh(new THREE.BoxGeometry(0.022, 0.26, 0.12), trim, s * 0.17, 0.27, -0.02, g);
        w1.rotation.z = -s * 0.42; w1.rotation.x = -0.32;
        const w2 = mesh(new THREE.BoxGeometry(0.018, 0.18, 0.08), glow, s * 0.19, 0.22, -0.08, g, false);
        w2.rotation.z = -s * 0.6; w2.rotation.x = -0.45;
      }
    } else {
      // Corona solar Cazadora Solar con rayos dorados
      mesh(new THREE.CylinderGeometry(0.155, 0.145, 0.08, 16, 1, true), trim, 0, 0.19, 0, g);
      mesh(new THREE.SphereGeometry(0.145, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), main, 0, 0.17, 0, g);
      mesh(new THREE.OctahedronGeometry(0.052, 0), glow, 0, 0.21, 0.16, g, false);
      for (let i = 0; i < 7; i++) {
        const ang = -1.1 + i * (2.2 / 6);
        const ray = mesh(new THREE.ConeGeometry(0.024, 0.16 + (i === 3 ? 0.07 : 0), 5), i % 2 === 0 ? trim : glow, Math.sin(ang) * 0.155, 0.29, Math.cos(ang) * 0.145, g);
        ray.rotation.z = -Math.sin(ang) * 0.35; ray.rotation.x = Math.cos(ang) * 0.2;
      }
    }
  } else {
    // 5 yelmos distintos para el Caballero
    const dome = mesh(new THREE.SphereGeometry(0.165, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), main, 0, 0.12, 0, g);
    dome.scale.set(1.04, 1.05, 1.08);
    mesh(new THREE.TorusGeometry(0.162, 0.018, 8, 22), trim, 0, 0.14, 0.005, g).rotation.x = Math.PI / 2;
    mesh(new THREE.BoxGeometry(0.032, 0.12, 0.036), trim, 0, 0.09, 0.165, g); // nasal
    if (t === 1) {
      // Yelmo Bronce Real con cresta de centurión
      const crest = mesh(new THREE.BoxGeometry(0.045, 0.16, 0.32), acc, 0, 0.31, -0.02, g);
      crest.rotation.x = -0.12;
      mesh(new THREE.BoxGeometry(0.055, 0.04, 0.24), trim, 0, 0.25, -0.01, g);
    } else if (t === 2) {
      // Yelmo Escamas de Acero con alas laterales de acero y cresta
      mesh(new THREE.BoxGeometry(0.038, 0.13, 0.28), trim, 0, 0.29, -0.02, g);
      for (const s of [-1, 1]) {
        const wg = mesh(new THREE.BoxGeometry(0.024, 0.18, 0.11), trim, s * 0.175, 0.22, -0.03, g);
        wg.rotation.z = -s * 0.45; wg.rotation.x = -0.35;
      }
    } else if (t === 3) {
      // Gran Yelmo Placas del Alba con corona y alas doradas altas
      mesh(new THREE.CylinderGeometry(0.165, 0.16, 0.07, 14, 1, true), trim, 0, 0.24, 0, g);
      mesh(new THREE.OctahedronGeometry(0.042, 0), glow, 0, 0.22, 0.165, g, false);
      for (const s of [-1, 1]) {
        const wg = mesh(new THREE.BoxGeometry(0.026, 0.28, 0.13), trim, s * 0.185, 0.30, -0.02, g);
        wg.rotation.z = -s * 0.42; wg.rotation.x = -0.25;
      }
    } else if (t >= 4) {
      // Yelmo Dragón Carmesí con cuernos curvos de dragón y visor llameante
      mesh(new THREE.BoxGeometry(0.16, 0.032, 0.04), glow, 0, 0.11, 0.165, g, false);
      mesh(new THREE.ConeGeometry(0.032, 0.14, 6), trim, 0, 0.31, 0.02, g);
      for (const s of [-1, 1]) {
        const h1 = mesh(new THREE.ConeGeometry(0.046, 0.26, 8), trim, s * 0.17, 0.24, 0.0, g);
        h1.rotation.z = -s * 0.85; h1.rotation.x = -0.15;
        const h2 = mesh(new THREE.ConeGeometry(0.03, 0.24, 8), glow, s * 0.29, 0.36, -0.05, g, false);
        h2.rotation.z = -s * 0.25; h2.rotation.x = -0.35;
      }
    }
  }
}

function attachArmor3D(Hm, it, fallbackCls) {
  if (!Hm.back || !it) return;
  const { main, trim, acc, glow, cls, tier: t } = armorMats(it, fallbackCls);
  const back = Hm.back, hips = Hm.hipsS;
  const girl = !!Hm.girl;
  const sx = girl ? 0.86 : 1.0, sz = girl ? 0.88 : 1.0;

  if (cls === 'caballero') {
    // Coraza anatómica esculpida (se ciñe al torso sin esquinas cuadradas ni huecos)
    const chest = mesh(new THREE.CylinderGeometry((0.188 + t * 0.006) * sx, (0.155 + t * 0.004) * sx, 0.35, 18), main, 0, 0.015, 0.008, back);
    chest.scale.set(1.12, 1, 0.78 * sz);
    // Cresta pectoral y cuello metálico (gorjal)
    mesh(new THREE.BoxGeometry(0.042 * sx, 0.28, 0.05 * sz), trim, 0, 0.025, 0.145 * sz, back);
    const gorget = mesh(new THREE.TorusGeometry(0.115 * sx, 0.020, 8, 18), trim, 0, 0.175, 0.01, back);
    gorget.rotation.x = Math.PI / 2; gorget.scale.set(1.1, 0.85, 1);
    const waistRim = mesh(new THREE.CylinderGeometry((0.165 + t * 0.004) * sx, (0.168 + t * 0.004) * sx, 0.055, 18), trim, 0, -0.145, 0.008, back);
    waistRim.scale.set(1.12, 1, 0.82 * sz);
    if (t >= 2) mesh(new THREE.OctahedronGeometry(0.048 + t * 0.005, 0), t >= 3 ? glow : trim, 0, 0.065, 0.165 * sz, back, false);
    // Hombreras proporcionadas
    const pR = (0.092 + t * 0.008) * (girl ? 0.84 : 1);
    for (const s of [-1, 1]) {
      const p = new THREE.Group(); p.position.set(s * (0.205 + t * 0.006) * sx, 0.135, 0.005); back.add(p);
      const dome = mesh(new THREE.SphereGeometry(pR, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), main, 0, 0, 0, p);
      dome.scale.set(1.08, 0.72, 1.05); dome.rotation.z = -s * 0.38;
      mesh(new THREE.TorusGeometry(pR * 0.94, 0.013, 8, 18), trim, 0, -0.016, 0, p).rotation.set(Math.PI / 2, 0, -s * 0.38);
      if (t >= 2) {
        const tier2 = mesh(new THREE.BoxGeometry(0.10 * sx, 0.028, 0.14 * sz), trim, s * 0.042 * sx, -0.038, 0, p);
        tier2.rotation.z = -s * 0.48;
      }
      if (t >= 4) {
        const sp = mesh(new THREE.ConeGeometry(0.024, 0.15, 6), glow, s * 0.05 * sx, 0.09, 0, p, false);
        sp.rotation.z = -s * 0.5;
      }
    }
    // Cinturón y escarcelas laterales abiertas al frente (las piernas nunca atraviesan la armadura)
    if (hips) {
      const bt = mesh(new THREE.CylinderGeometry(0.175 * sx, 0.185 * sx, 0.08, 16), trim, 0, 0.04, 0.005, hips);
      bt.scale.set(1.08, 1, 0.84);
      for (const s of [-1, 1]) {
        const flap = mesh(new THREE.BoxGeometry(0.04, 0.22, 0.15 * sz), main, s * 0.19 * sx, -0.09, 0.0, hips);
        flap.rotation.z = s * 0.18;
      }
    }
    // Capa de batalla para tiers 1..4
    if (t >= 1) {
      const cg = new THREE.PlaneGeometry((0.48 + t * 0.03) * sx, 0.85 + t * 0.07, 1, 6); cg.translate(0, -0.45, 0);
      const cp = mesh(cg, t === 3 ? acc : (t === 4 ? main : acc), 0, 0.16, -0.145 * sz, back);
      cp.rotation.x = 0.20; Hm.cape = cp;
    }
  } else if (cls === 'hechicero') {
    // Manto arcano superior ceñido y estola bordada
    const torso = mesh(new THREE.CylinderGeometry(0.188 * sx, 0.172 * sx, 0.36, 18), main, 0, 0.015, 0.008, back);
    torso.scale.set(1.08, 1, 0.82 * sz);
    mesh(new THREE.BoxGeometry(0.075 * sx, 0.35, 0.05 * sz), trim, 0, 0.015, 0.14 * sz, back);
    if (t >= 1) {
      const collar = mesh(new THREE.CylinderGeometry((0.18 + t * 0.012) * sx, 0.145 * sx, 0.13 + t * 0.018, 16, 1, true, Math.PI * 0.55, Math.PI * 0.9), trim, 0, 0.185, -0.02, back);
      collar.material.side = THREE.DoubleSide;
    }
    for (const s of [-1, 1]) {
      const sh = mesh(new THREE.BoxGeometry((0.135 + t * 0.014) * sx, 0.036, (0.145 + t * 0.01) * sz), t >= 2 ? trim : main, s * 0.195 * sx, 0.14, 0.005, back);
      sh.rotation.z = -s * (t >= 3 ? -0.25 : 0.22);
      if (t >= 3) {
        const orb = mesh(new THREE.OctahedronGeometry(0.048, 0), glow, s * 0.27 * sx, 0.23, 0.02, back, false);
        if (!Hm.floatOrbs) Hm.floatOrbs = [];
        Hm.floatOrbs.push({ m: orb, baseY: 0.23, ph: s });
      }
    }
    if (t >= 2) mesh(new THREE.OctahedronGeometry(0.048, 0), glow, 0, 0.065, 0.165 * sz, back, false);
    // Faja dorada + abrigo arcano de faldón abierto al frente (CERO recorte con las piernas al caminar)
    if (hips) {
      const sash = mesh(new THREE.CylinderGeometry(0.175 * sx, 0.185 * sx, 0.08, 18), trim, 0, 0.04, 0.005, hips);
      sash.scale.set(1.08, 1, 0.84);
      // Faldón trasero largo y faldones laterales inclinados hacia afuera
      const backTail = new THREE.PlaneGeometry(0.36 * sx, 0.64, 1, 4); backTail.translate(0, -0.32, 0);
      const btM = mesh(backTail, main, 0, 0.01, -0.145 * sz, hips);
      btM.material.side = THREE.DoubleSide; btM.rotation.x = 0.28;
      for (const s of [-1, 1]) {
        const sideTail = new THREE.PlaneGeometry(0.22 * sz, 0.56, 1, 4); sideTail.translate(0, -0.28, 0);
        const stM = mesh(sideTail, main, s * 0.19 * sx, 0.01, -0.02, hips);
        stM.material.side = THREE.DoubleSide;
        stM.rotation.y = s * Math.PI * 0.45;
        stM.rotation.z = s * 0.24;
      }
    }
    // Capa arcana para tiers 1..4
    if (t >= 1) {
      const cg = new THREE.PlaneGeometry((0.50 + t * 0.025) * sx, 0.92, 1, 6); cg.translate(0, -0.46, 0);
      const cp = mesh(cg, t >= 3 ? main : acc, 0, 0.17, -0.145 * sz, back);
      cp.rotation.x = 0.20; Hm.cape = cp;
    }
  } else {
    // Cota / armadura ágil de Arquera + carcaj en la espalda
    const bodice = mesh(new THREE.CylinderGeometry(0.172 * sx, 0.148 * sx, 0.34, 18), main, 0, 0.015, 0.008, back);
    bodice.scale.set(1.08, 1, 0.80 * sz);
    const strap = mesh(new THREE.BoxGeometry(0.036, 0.33, 0.04 * sz), trim, 0, 0.02, 0.135 * sz, back);
    strap.rotation.z = 0.52;
    if (t >= 2) mesh(new THREE.OctahedronGeometry(0.040, 0), glow, 0, 0.075, 0.145 * sz, back, false);
    // Hombreras ágiles / aladas
    const sides = t === 0 ? [-1] : [-1, 1];
    for (const s of sides) {
      const p = new THREE.Group(); p.position.set(s * (0.19 + t * 0.005) * sx, 0.13, 0.005); back.add(p);
      const gd = mesh(new THREE.SphereGeometry((0.072 + t * 0.008) * (girl ? 0.86 : 1), 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), t >= 2 ? trim : main, 0, 0, 0, p);
      gd.scale.set(1.05, 0.65, 0.96); gd.rotation.z = -s * 0.35;
      if (t >= 3) {
        const wing = mesh(new THREE.BoxGeometry(0.022, 0.15, 0.085), t === 4 ? glow : trim, s * 0.045 * sx, 0.075, -0.02, p);
        wing.rotation.z = -s * 0.48; wing.rotation.x = -0.25;
      }
    }
    // Carcaj con flechas en la espalda
    const qv = new THREE.Group(); qv.position.set(-0.075 * sx, 0.05, -0.145 * sz); qv.rotation.z = 0.42; back.add(qv);
    mesh(new THREE.CylinderGeometry(0.042, 0.032, 0.40, 10), t >= 2 ? trim : main, 0, 0, 0, qv);
    for (let i = -1; i <= 1; i++) mesh(new THREE.ConeGeometry(0.016, 0.075, 5), t >= 3 ? glow : acc, i * 0.016, 0.23, (i === 0 ? 0.014 : -0.01), qv);
    // Cinturón y escarcelas laterales abiertas al frente (sin recorte con piernas)
    if (hips) {
      const bt = mesh(new THREE.CylinderGeometry(0.165 * sx, 0.175 * sx, 0.075, 16), trim, 0, 0.04, 0.005, hips);
      bt.scale.set(1.08, 1, 0.84);
      const rear = new THREE.PlaneGeometry(0.28 * sx, 0.30, 1, 2); rear.translate(0, -0.15, 0);
      const rM = mesh(rear, main, 0, 0.01, -0.14 * sz, hips);
      rM.material.side = THREE.DoubleSide; rM.rotation.x = 0.28;
      for (const s of [-1, 1]) {
        const sp = new THREE.PlaneGeometry(0.17 * sz, 0.28, 1, 2); sp.translate(0, -0.14, 0);
        const sM = mesh(sp, main, s * 0.175 * sx, 0.01, -0.01, hips);
        sM.material.side = THREE.DoubleSide; sM.rotation.y = s * Math.PI * 0.48; sM.rotation.z = s * 0.24;
      }
    }
    // Media capa de viento para tiers 1..4
    if (t >= 1) {
      const cg = new THREE.PlaneGeometry((0.40 + t * 0.025) * sx, 0.72 + t * 0.05, 1, 6); cg.translate(0, -0.37, 0);
      const cp = mesh(cg, t >= 3 ? main : acc, 0, 0.15, -0.14 * sz, back);
      cp.rotation.x = 0.20; Hm.cape = cp;
    }
  }
}

function attachBoots3D(Hm, it, fallbackCls) {
  if (!Hm.legL || !Hm.legR || !it) return;
  const { main, trim, glow, cls, tier: t } = armorMats(it, fallbackCls);
  const rTop = Hm.girl ? 0.064 : 0.072, rBot = Hm.girl ? 0.050 : 0.056;
  for (const [leg, foot] of [[Hm.legL, Hm.footL], [Hm.legR, Hm.footR]]) {
    // Greba / bota ajustada sobre la espinilla (+Y apunta hacia el tobillo en Mixamo y RPM)
    mesh(new THREE.CylinderGeometry(rTop, rBot, 0.26, 12), main, 0, 0.25, 0, leg);
    mesh(new THREE.TorusGeometry(rTop + 0.006, 0.012, 8, 14), trim, 0, 0.13, 0, leg).rotation.x = Math.PI / 2;
    if (t >= 2) {
      const knee = mesh(new THREE.SphereGeometry(rTop * 0.85, 10, 8), t >= 3 ? trim : main, 0, 0.09, 0.032, leg);
      knee.scale.set(1, 1.12, 0.7);
    }
    if (t >= 3) {
      mesh(new THREE.TorusGeometry(rBot + 0.008, 0.011, 8, 14), glow, 0, 0.36, 0, leg, false).rotation.x = Math.PI / 2;
    }
    if (foot && Hm.procedural) {
      const toe = mesh(new THREE.BoxGeometry(rBot * 2.1, 0.20, 0.105), cls === 'caballero' ? trim : main, 0, 0.06, -0.012, foot);
      toe.position.z = -0.012;
    }
  }
}

// ---------------- licra ajustada de cuerpo completo para todos los personajes ----------------
function applyMichelleLycra(skinnedMesh, lycraMat) {
  const g = skinnedMesh.geometry = skinnedMesh.geometry.clone();
  const idxAttr = g.index;
  const sIdx = g.attributes.skinIndex, sWt = g.attributes.skinWeight;
  const bones = skinnedMesh.skeleton && skinnedMesh.skeleton.bones;
  if (!idxAttr || !sIdx || !sWt || !bones) return;

  const keepBones = new Set();
  for (let i = 0; i < bones.length; i++) {
    const k = (bones[i].name || '').replace(/^mixamorig:?/, '');
    if (/^(Head|HeadTop_End|Neck)$/i.test(k) || /Hand|Thumb|Index|Middle|Ring|Pinky/i.test(k)) {
      keepBones.add(i);
    }
  }
  const vCount = sIdx.count;
  const isKeepVert = new Uint8Array(vCount);
  for (let v = 0; v < vCount; v++) {
    let keepW = 0;
    for (let c = 0; c < 4; c++) {
      const bi = Math.round(sIdx.getComponent(v, c));
      const bw = sWt.getComponent(v, c);
      if (keepBones.has(bi)) keepW += bw;
    }
    if (keepW >= 0.45) isKeepVert[v] = 1;
  }

  const origIdx = idxAttr.array;
  const skinIdx = [], suitIdx = [];
  for (let i = 0; i < origIdx.length; i += 3) {
    const a = origIdx[i], b = origIdx[i + 1], cc = origIdx[i + 2];
    if (isKeepVert[a] || isKeepVert[b] || isKeepVert[cc]) {
      skinIdx.push(a, b, cc);
    } else {
      suitIdx.push(a, b, cc);
    }
  }
  const combined = new Uint32Array(skinIdx.length + suitIdx.length);
  combined.set(skinIdx, 0);
  combined.set(suitIdx, skinIdx.length);
  g.setIndex(new THREE.BufferAttribute(combined, 1));
  g.clearGroups();
  g.addGroup(0, skinIdx.length, 0);
  g.addGroup(skinIdx.length, suitIdx.length, 1);
  const origMat = skinnedMesh.material;
  origMat.roughness = Math.max(0.45, origMat.roughness ?? 0.65);
  skinnedMesh.material = [origMat, lycraMat];
}


// ---------------- ropa realista (reemplaza la licra) ----------------
// Convierte el mapa de color original de la prenda en una textura de tela neutra (ecualizada) que conserva
// pliegues, costuras y oclusión, para teñirla con colores medievales distintos por personaje.
const FAB = new Map();
function fabricMap(tex, lo = 0.5, hi = 1.0) {
  if (!tex || !tex.image) return null;
  const key = tex.uuid + lo + hi; if (FAB.has(key)) return FAB.get(key);
  const img = tex.image, w = Math.min(img.width || 512, 1024), h = Math.min(img.height || 512, 1024);
  if (w < 8 || h < 8) return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), a = d.data, hist = new Float32Array(256);
  for (let i = 0; i < a.length; i += 4) hist[(a[i] * 0.3 + a[i + 1] * 0.59 + a[i + 2] * 0.11) | 0]++;
  let acc = 0; const cdf = new Float32Array(256), tot = a.length / 4;
  for (let i = 0; i < 256; i++) { acc += hist[i]; cdf[i] = acc / tot; }
  for (let i = 0; i < a.length; i += 4) {
    const L = (a[i] * 0.3 + a[i + 1] * 0.59 + a[i + 2] * 0.11) | 0, v = (lo + (hi - lo) * (cdf[L] * 0.7 + (L / 255) * 0.3)) * 255;
    a[i] = a[i + 1] = a[i + 2] = v;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c); t.flipY = tex.flipY; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = tex.wrapS; t.wrapT = tex.wrapT;
  t.userData.keep = true; FAB.set(key, t); return t;
}
// Tela mate (lino/lana) o cuero: tiñe el mapa neutro y conserva normal/rugosidad originales de la prenda
function clothMat(src, color, kind = 'linen', o = {}) {
  const leather = kind === 'leather';
  const m = new THREE.MeshStandardMaterial({
    color, roughness: leather ? 0.62 : 0.92, metalness: 0, envMapIntensity: leather ? 0.8 : 0.5,
    map: src ? fabricMap(src.map, leather ? 0.42 : 0.55, 1.0) : null,
    normalMap: src && src.normalMap ? src.normalMap : null,
    roughnessMap: null, side: src ? src.side : THREE.FrontSide
  });
  if (src && src.normalMap) m.normalScale.copy(src.normalScale || new THREE.Vector2(1, 1));
  if (!m.map && ASSETS.tex[leather ? 'leather' : 'linen']) {
    const t = ASSETS.tex[leather ? 'leather' : 'linen'].clone(); t.repeat.set(6, 6); t.needsUpdate = true; m.map = t;
  }
  if (o.e) { m.emissive = new THREE.Color(o.e); m.emissiveIntensity = o.ei ?? 0.06; }
  return m;
}
// Michelle.glb es una sola malla: se separa por huesos en piel / parte de arriba / parte de abajo / calzado
function applyMichelleClothes(sk, mats) {
  const g = sk.geometry = sk.geometry.clone();
  const idx = g.index, sI = g.attributes.skinIndex, sW = g.attributes.skinWeight, bones = sk.skeleton && sk.skeleton.bones;
  if (!idx || !sI || !sW || !bones) return;
  const cat = bones.map(b => {
    const k = (b.name || '').replace(/^mixamorig:?/, '');
    if (/^(Head|HeadTop_End|Neck)$/i.test(k) || /Hand|Thumb|Index|Middle|Ring|Pinky/i.test(k)) return 0;
    if (/Foot|Toe/i.test(k)) return 3;
    if (/UpLeg|Leg/i.test(k)) return 2;
    if (/Hips/i.test(k)) return 2;
    return 1;
  });
  const vc = new Uint8Array(sI.count);
  for (let v = 0; v < sI.count; v++) {
    const w = [0, 0, 0, 0];
    for (let c = 0; c < 4; c++) w[cat[Math.round(sI.getComponent(v, c))] ?? 1] += sW.getComponent(v, c);
    vc[v] = w[0] >= 0.45 ? 0 : (w[3] >= 0.5 ? 3 : (w[2] > w[1] ? 2 : 1));
  }
  const lists = [[], [], [], []], arr = idx.array;
  for (let i = 0; i < arr.length; i += 3) {
    const a = arr[i], b = arr[i + 1], c = arr[i + 2];
    const k = (vc[a] === 0 || vc[b] === 0 || vc[c] === 0) ? 0 : vc[a];
    lists[k].push(a, b, c);
  }
  const all = new Uint32Array(arr.length); let off = 0; g.clearGroups();
  lists.forEach((l, k) => { all.set(l, off); g.addGroup(off, l.length, k); off += l.length; });
  g.setIndex(new THREE.BufferAttribute(all, 1));
  sk.material = mats;
}

// Prendas sueltas sobre el cuerpo: cinturón con hebilla, faldón de túnica/vestido, delantal, bolsa y capucha
function attachGarments3D(Hm, o, girl, topCol, botCol) {
  if (!Hm.hipsS) return;
  const leather = clothMat(null, o.belt ?? 0x3a2414, 'leather');
  const brass = M(0xc9a040, { m: 0.9, r: 0.35 });
  const bw = girl ? 0.138 : 0.15;
  if (!o.armor || o.armor.tier < 2) {
    const belt = mesh(new THREE.CylinderGeometry(bw, bw * 1.02, 0.05, 20, 1, true), leather, 0, 0.075, 0.004, Hm.hipsS);
    belt.scale.set(1.08, 1, 0.82);
    mesh(new THREE.BoxGeometry(0.05, 0.045, 0.02), brass, 0, 0.075, bw * 0.84, Hm.hipsS);
    if (o.pouch !== false) { const pch = mesh(new THREE.BoxGeometry(0.08, 0.1, 0.045), leather, (girl ? -0.13 : -0.15), 0.02, 0.04, Hm.hipsS); pch.rotation.y = 0.5; }
  }
  // faldón: túnica corta (todos), vestido largo (o.dress) o delantal (o.apron)
  const len = o.dress ? 0.8 : (o.tunic ?? 0.2);
  if (len > 0 && !(o.armor && o.armor.tier >= 1)) {
    const src = { map: null };
    const skM = clothMat(null, o.dressCol ?? topCol, 'linen'); skM.side = THREE.DoubleSide;
    const sk = mesh(new THREE.CylinderGeometry(bw * 1.04, bw * (o.dress ? 2.1 : 1.35), len, 22, 3, true), skM, 0, 0.06 - len / 2, 0.006, Hm.hipsS);
    sk.scale.set(1.06, 1, 0.86); Hm.skirt = sk;
  }
  if (o.apron) {
    const ap = mesh(new THREE.PlaneGeometry(0.26, 0.5), clothMat(null, o.apron, 'linen'), 0, -0.18, bw * 0.95 + 0.02, Hm.hipsS);
    ap.material.side = THREE.DoubleSide; ap.rotation.x = -0.08;
  }
  if (o.hood != null && Hm.back) {
    const hd = mesh(new THREE.TorusGeometry(0.11, 0.045, 8, 18), clothMat(null, o.hood, 'wool'), 0, 0.2, -0.02, Hm.back);
    hd.rotation.x = Math.PI / 2 + 0.3; hd.scale.set(1.15, 1, 0.8);
  }
}

function attachMaleLycraTop3D(Hm, lycraMat, seamMat) {
  // Torso anatómico de licra ceñida (reemplaza por completo la chaqueta de esmoquin de HeroMale.glb)
  if (Hm.hipsS) {
    const pelv = mesh(new THREE.CylinderGeometry(0.145, 0.155, 0.13, 18), lycraMat, 0, 0.04, 0.004, Hm.hipsS);
    pelv.scale.set(1.10, 1, 0.78);
    const waistSeam = mesh(new THREE.TorusGeometry(0.148, 0.007, 8, 22), seamMat, 0, 0.06, 0.004, Hm.hipsS);
    waistSeam.rotation.x = Math.PI / 2; waistSeam.scale.set(1.10, 0.78, 1);
  }
  if (Hm.spineS) {
    const waist = mesh(new THREE.CylinderGeometry(0.136, 0.144, 0.15, 18), lycraMat, 0, 0.065, 0.004, Hm.spineS);
    waist.scale.set(1.12, 1, 0.78);
  }
  if (Hm.spine1S) {
    const ribs = mesh(new THREE.CylinderGeometry(0.156, 0.136, 0.15, 18), lycraMat, 0, 0.065, 0.005, Hm.spine1S);
    ribs.scale.set(1.14, 1, 0.78);
  }
  if (Hm.back) {
    const chestPts = [
      [0.00, -0.04], [0.146, -0.035], [0.162, 0.025], [0.172, 0.095],
      [0.148, 0.142], [0.092, 0.166], [0.064, 0.180], [0.061, 0.210], [0.00, 0.210]
    ];
    const chestGeo = new THREE.LatheGeometry(chestPts.map(([r, y]) => new THREE.Vector2(r, y)), 22);
    const chest = mesh(chestGeo, lycraMat, 0, 0, 0.004, Hm.back);
    chest.scale.set(1.08, 1, 0.74);
    // Cuello alto ajustado de la licra
    const collarRim = mesh(new THREE.TorusGeometry(0.063, 0.0055, 8, 18), seamMat, 0, 0.204, 0.004, Hm.back);
    collarRim.rotation.x = Math.PI / 2; collarRim.scale.set(1.02, 0.94, 1);
    // Costuras atléticas sutiles en pecho y pendiente natural de hombros
    for (const s of [-1, 1]) {
      const seam = mesh(new THREE.BoxGeometry(0.007, 0.16, 0.008), seamMat, s * 0.088, 0.065, 0.120, Hm.back);
      seam.rotation.z = -s * 0.20;
      const trap = mesh(new THREE.SphereGeometry(0.048, 12, 10), lycraMat, s * 0.128, 0.118, -0.004, Hm.back);
      trap.scale.set(1.22, 0.78, 0.92);
    }
  }
  // Mangas largas ajustadas de licra desde el hombro hasta la muñeca
  for (const [ua, fa] of [[Hm.armL, Hm.foreL], [Hm.armR, Hm.foreR]]) {
    if (ua) {
      const delt = mesh(new THREE.SphereGeometry(0.056, 14, 10), lycraMat, 0, 0.012, 0, ua);
      delt.scale.set(0.98, 0.94, 0.94);
      mesh(new THREE.CylinderGeometry(0.054, 0.044, 0.292, 16), lycraMat, 0, 0.148, 0, ua);
      mesh(new THREE.SphereGeometry(0.045, 12, 10), lycraMat, 0, 0.290, 0, ua);
    }
    if (fa) {
      mesh(new THREE.CylinderGeometry(0.044, 0.032, 0.246, 14), lycraMat, 0, 0.122, 0, fa);
      const cuff = mesh(new THREE.TorusGeometry(0.033, 0.005, 8, 14), seamMat, 0, 0.238, 0, fa);
      cuff.rotation.x = Math.PI / 2;
    }
  }
}

function attachMaleHair3D(Hm, hairCol) {
  if (!Hm.headS) return;
  const hairM = M(hairCol, { r: 0.78, nm: TEX.furN, ns: 0.55 });
  const hg = new THREE.Group();
  Hm.headS.add(hg);
  // Volumen craneal ceñido con perfil natural (sin aspecto de casco redondo)
  const crown = mesh(new THREE.SphereGeometry(0.104, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.54), hairM, 0, 0.114, -0.012, hg);
  crown.scale.set(0.95, 0.88, 1.08);
  crown.rotation.x = -0.14;
  // Mechones frontales peinados hacia atrás y a un lado
  const sweep = mesh(new THREE.SphereGeometry(0.088, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), hairM, 0.014, 0.155, 0.034, hg);
  sweep.scale.set(1.02, 0.52, 0.92);
  sweep.rotation.set(0.28, 0.12, -0.14);
  for (let i = -2; i <= 2; i++) {
    const lock = mesh(new THREE.CapsuleGeometry(0.016, 0.068, 4, 8), hairM, i * 0.028, 0.162 - Math.abs(i) * 0.006, 0.056 - Math.abs(i) * 0.012, hg);
    lock.rotation.set(0.75, 0, -i * 0.16 - 0.12);
  }
  // Nuca y patillas perfiladas
  const nape = mesh(new THREE.CylinderGeometry(0.094, 0.076, 0.11, 14), hairM, 0, 0.082, -0.036, hg);
  nape.scale.set(0.95, 1, 0.74);
  for (const s of [-1, 1]) {
    const side = mesh(new THREE.BoxGeometry(0.022, 0.068, 0.044), hairM, s * 0.089, 0.095, -0.008, hg);
    side.rotation.z = s * 0.08;
  }
}

// Orienta el arma respecto al cuerpo (en la pose de reposo) para un agarre natural: espada hacia delante y abajo,
// báculo vertical con el cristal arriba, arco vertical con el vientre hacia delante. Luego sigue a la mano.
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _va = new THREE.Vector3(), _vb = new THREE.Vector3(), _qc = new THREE.Quaternion();
// v0.5.2: gira la muñeca para que el eje del puño (por donde pasa el mango) coincida con la dirección
// del arma; así el arma conserva su orientación respecto al cuerpo y el mango sigue dentro del puño.
const _fa = new THREE.Vector3(), _fq = new THREE.Quaternion(), _fp = new THREE.Quaternion();
function weaponDirWorld(Hm, out) {
  const a = Hm.wAim; Hm.root.updateMatrixWorld(true); Hm.root.getWorldQuaternion(_qc);
  const k = a.dirMove ? (Hm.mvK || 0) : 0;
  return out.set(...a.dir).lerp(_vb.set(...(a.dirMove || a.dir)), k).normalize().applyQuaternion(_qc);
}
function alignFist(Hm) {
  const f = Hm.fist; if (!f || !Hm.wAim) return;
  const want = weaponDirWorld(Hm, new THREE.Vector3());
  f.bone.updateMatrixWorld(true); f.bone.getWorldQuaternion(_fq);
  const cur = _fa.copy(f.axis).applyQuaternion(_fq);
  if (cur.dot(want) < 0) cur.negate();
  const q = new THREE.Quaternion().setFromUnitVectors(cur, want);
  f.bone.parent.getWorldQuaternion(_fp);
  // rotación en mundo aplicada al hueso: local' = P^-1 * q * P * local
  f.bone.quaternion.premultiply(_fp.clone().invert().multiply(q).multiply(_fp)).normalize();
  f.bone.updateMatrixWorld(true);
  Hm.fistErr = Math.acos(Math.min(1, Math.abs(cur.dot(want))));
}
function aimWeapon(Hm) {
  const a = Hm.wAim; if (!a) return;
  Hm.root.updateMatrixWorld(true);
  // `dir`/`upDir` están en el espacio del personaje (X izquierda del modelo, Y arriba, Z al frente);
  // se pasan a espacio mundo con el giro actual de Hm.root y luego al espacio de la mano.
  const parent = a.g.parent; parent.getWorldQuaternion(_qa); _qb.copy(_qa).invert();
  Hm.root.getWorldQuaternion(_qc);
  const k = a.dirMove ? (Hm.mvK || 0) : 0;
  const dir = _va.set(...a.dir).lerp(_vb.set(...(a.dirMove || a.dir)), k).normalize().applyQuaternion(_qc).applyQuaternion(_qb);
  a.g.quaternion.setFromUnitVectors(new THREE.Vector3(...a.axis), dir);
  if (a.upDir) {
    // girar alrededor del eje para que `up` local apunte lo más posible a upDir (en espacio del cuerpo)
    const want = _vb.set(...a.upDir).lerp(new THREE.Vector3(...(a.upAtk || a.upDir)), a.upAtk ? (Hm.atkK || 0) : 0).applyQuaternion(_qc).applyQuaternion(_qb).projectOnPlane(dir).normalize();
    const cur = new THREE.Vector3(...a.up).applyQuaternion(a.g.quaternion).projectOnPlane(dir).normalize();
    const ang = Math.atan2(new THREE.Vector3().crossVectors(cur, want).dot(dir), cur.dot(want));
    a.g.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(dir, ang));
  }
  if (a.off) a.g.position.copy(dir).multiplyScalar(-a.off);
}

// ---------------- personajes jugables realistas (v0.5) ----------------
const _hq = new THREE.Quaternion();
// grupo hijo de un hueso cuyos ejes coinciden con los del cuerpo (X derecha, Y arriba, Z al frente) en la pose de reposo
function bodyAligned(parentS, Hm) {
  const g = new THREE.Group(); parentS.add(g);
  Hm.root.updateMatrixWorld(true);
  parentS.getWorldQuaternion(_hq); Hm.root.getWorldQuaternion(_q2);
  g.quaternion.copy(_hq.invert().multiply(_q2));
  return g;
}
function toLocal(obj, worldPos) { return obj.worldToLocal(worldPos.clone()); }
let FAIRY_TEX = null;
function fairyTex() {
  if (FAIRY_TEX) return FAIRY_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  const gr = x.createRadialGradient(40, 216, 10, 90, 150, 230);
  gr.addColorStop(0, 'rgba(210,255,240,0.95)'); gr.addColorStop(0.45, 'rgba(150,230,210,0.55)'); gr.addColorStop(0.8, 'rgba(170,190,255,0.42)'); gr.addColorStop(1, 'rgba(230,240,255,0.75)');
  x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  x.strokeStyle = 'rgba(235,250,255,0.9)'; x.lineWidth = 2.2;
  for (let i = 0; i < 7; i++) { x.beginPath(); x.moveTo(10, 246); const a = 0.25 + i * 0.19; x.bezierCurveTo(60 + Math.cos(a) * 60, 200 - Math.sin(a) * 90, 90 + Math.cos(a) * 140, 160 - Math.sin(a) * 140, 30 + Math.cos(a) * 225, 246 - Math.sin(a) * 235); x.stroke(); }
  x.lineWidth = 1.1; x.strokeStyle = 'rgba(255,255,255,0.6)';
  for (let i = 0; i < 26; i++) { x.beginPath(); const r = 60 + Math.random() * 170, a = Math.random() * 1.5 + 0.05; x.arc(10, 246, r, -a - 0.25, -a + 0.05); x.stroke(); }
  FAIRY_TEX = new THREE.CanvasTexture(c); FAIRY_TEX.colorSpace = THREE.SRGBColorSpace; return FAIRY_TEX;
}
function fairyWingGeo(len, wid, up) {
  const s = new THREE.Shape();
  if (up) { s.moveTo(0, 0); s.bezierCurveTo(wid * 0.35, len * 0.45, wid * 0.65, len * 0.95, wid * 1.0, len); s.bezierCurveTo(wid * 1.15, len * 0.8, wid * 1.05, len * 0.35, wid * 0.55, len * 0.1); s.bezierCurveTo(wid * 0.3, 0, wid * 0.1, -0.02, 0, 0); }
  else { s.moveTo(0, 0); s.bezierCurveTo(wid * 0.45, -len * 0.05, wid * 0.95, -len * 0.45, wid * 0.85, -len); s.bezierCurveTo(wid * 0.55, -len * 0.95, wid * 0.25, -len * 0.45, 0, 0); }
  const g = new THREE.ShapeGeometry(s, 24);
  const P = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) / (wid * 1.15) * 0.9 + 0.04, up ? P.getY(i) / len * 0.9 + 0.04 : 1 + P.getY(i) / len * 0.9 - 0.04);
  return g;
}
function attachFairyWings(Hm) {
  if (!Hm.backA) return;
  const mat = new THREE.MeshPhysicalMaterial({ map: fairyTex(), color: 0xffffff, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false,
    roughness: 0.22, metalness: 0.15, iridescence: 1, iridescenceIOR: 1.35, iridescenceThicknessRange: [180, 820], emissive: 0x2f8f78, emissiveIntensity: 0.22 });
  const gU = fairyWingGeo(0.62, 0.5, true), gL = fairyWingGeo(0.44, 0.3, false);
  Hm.wings = [];
  for (const sx of [-1, 1]) for (const up of [true, false]) {
    const piv = new THREE.Group(); piv.position.set(sx * 0.05, up ? 0.06 : -0.04, -0.13); Hm.backA.add(piv);
    const w = new THREE.Mesh(up ? gU : gL, mat); w.scale.set(sx, 1, 1); w.rotation.z = sx * (up ? 0.12 : -0.05); w.renderOrder = 2; piv.add(w);
    Hm.wings.push({ piv, s: sx, fairy: true, ph: up ? 0 : 0.5 });
  }
}
function attachTiara(Hm, headTop) {
  if (!Hm.headA) return;
  const silver = new THREE.MeshPhysicalMaterial({ color: 0xe4e8ee, metalness: 1, roughness: 0.18, clearcoat: 0.5 });
  const gem = new THREE.MeshPhysicalMaterial({ color: 0x19c26a, emissive: 0x0f8f4a, emissiveIntensity: 0.9, roughness: 0.05, metalness: 0, transmission: 0.3, thickness: 0.1, ior: 1.6, clearcoat: 1 });
  const g = new THREE.Group(); g.position.copy(headTop); Hm.headA.add(g);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.083, 0.0045, 6, 40, Math.PI * 1.15), silver);
  band.rotation.set(Math.PI / 2, 0, Math.PI * -0.075 + Math.PI); band.scale.set(1, 1.12, 1); g.add(band);
  // filigrana: puntas y volutas sobre la frente
  const peak = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.05, 4), silver); peak.position.set(0, 0.03, 0.092); g.add(peak);
  for (const sx of [-1, 1]) {
    const v = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0028, 5, 16, Math.PI * 1.4), silver); v.position.set(sx * 0.03, 0.012, 0.088); v.rotation.set(0, 0, sx > 0 ? 0.3 : Math.PI - 0.3); g.add(v);
    const sg = new THREE.Mesh(new THREE.OctahedronGeometry(0.0065, 0), gem); sg.position.set(sx * 0.052, 0.004, 0.072); g.add(sg);
  }
  const gm = new THREE.Mesh(new THREE.OctahedronGeometry(0.014, 0), gem); gm.scale.set(0.8, 1.3, 0.6); gm.position.set(0, 0.012, 0.097); g.add(gm);
  Hm.tiara = g;
}
function buildHero(o, base, key) {
  const girl = key.endsWith('_f'), cls = o.cls;
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), kind: 'real', cls, girl, hero: key };
  Hm.root.add(Hm.body);
  const k = (o.scale || 1) * (key === 'caballero_m' ? 0.96 : key === 'hechicero_m' ? 0.97 : 1);
  const m = SkeletonUtils.clone(base.scene);
  m.scale.setScalar(k); m.position.y = -base.minY * k;
  Hm.body.add(m);
  const a = o.armor, excGlow = a && a.exc ? 0x2aff00 : (a && a.lvl >= 9 ? 0xffb020 : 0);
  m.traverse(c => {
    if (!c.isMesh) return;
    c.material = c.material.clone(); c.castShadow = true; c.receiveShadow = true;
    if (excGlow) { c.material.emissive = new THREE.Color(excGlow); c.material.emissiveMap = c.material.map; c.material.emissiveIntensity = 0.1; }
  });
  Hm.mixer = new THREE.AnimationMixer(m); Hm.acts = {};
  for (const n of ['idle', 'walk', 'run']) if (base.clips[n]) Hm.acts[n] = Hm.mixer.clipAction(base.clips[n]);
  Hm.cur = Hm.acts.idle; if (Hm.cur) { Hm.cur.play(); Hm.mixer.update(Math.random() * 2); }
  m.updateMatrixWorld(true);
  const B = n => m.getObjectByName(G3D_MAP[n] || n);
  Hm.bones = { ra: B('RightArm'), rfa: B('RightForeArm'), la: B('LeftArm'), lfa: B('LeftForeArm'), sp: B('Spine1') };
  const gR = socket(B('RightHand')), gL = socket(B('LeftHand'));
  Hm.handRS = gR; Hm.handLS = gL;
  Hm.handR = new THREE.Group(); Hm.handR.position.set(0, 0.07, 0.02); Hm.handR.rotation.set(GRIP.rx, GRIP.ry, GRIP.rz); gR.add(Hm.handR);
  Hm.handL = new THREE.Group(); Hm.handL.position.set(0, 0.07, 0.02); Hm.handL.rotation.set(GRIP.lx, GRIP.ly, GRIP.lz); gL.add(Hm.handL);
  if (base.fist) {
    // v0.5.2: el mango pasa por el hueco del puño cerrado
    const f = base.fist, hb = B(f.bone), ws = hb.getWorldScale(new THREE.Vector3());
    const hg = f.side === 'Right' ? Hm.handR : Hm.handL;
    hg.position.set(f.center.x * ws.x, f.center.y * ws.y, f.center.z * ws.z);
    Hm.fist = { bone: hb, axis: f.axis.clone(), hg };
  }
  Hm.back = socket(B('Spine2')); Hm.headS = socket(B('Head'));
  Hm.backA = bodyAligned(Hm.back, Hm); Hm.headA = bodyAligned(Hm.headS, Hm);
  Hm.foreL = socket(B('LeftForeArm')); Hm.foreR = socket(B('RightForeArm'));
  // cima de la cabeza (hueso final) en el espacio alineado de la cabeza
  const he = m.getObjectByName('head_end'), hb = B('Head');
  if (key === 'arquera_f' && he && hb) {
    const top = toLocal(Hm.headA, he.getWorldPosition(new THREE.Vector3()));
    const base0 = toLocal(Hm.headA, hb.getWorldPosition(new THREE.Vector3()));
    attachTiara(Hm, base0.clone().lerp(top, 0.66).add(new THREE.Vector3(0, 0, 0.004)));
  }
  if (o.weapon) attachWeapon(Hm, o.weapon);
  if (o.wings) attachWings(Hm, o.wings);
  else if (key === 'arquera_f') attachFairyWings(Hm);
  if (o.aura) {
    const r = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.85, 48), glowMat(o.aura, 0.5)); r.rotation.x = -Math.PI / 2; r.position.y = 0.05; Hm.root.add(r); Hm.aura = r;
    const r2 = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 1.9, 24, 1, true), glowMat(o.aura, 0.025)); r2.position.y = 0.95; Hm.root.add(r2);
  }
  alignFist(Hm); aimWeapon(Hm);
  addContactShadow(Hm.root, 0.56);
  return Hm;
}
// NPC con modelo propio: caballera con Idle o figura estática que respira
const NPC_MODEL = { mercader: 'lira', alquimista: 'morgo', guia: 'elina' };
function buildNpcModel(id) {
  const base = MODELS.npc && MODELS.npc[NPC_MODEL[id]]; if (!base) return null;
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), kind: 'npcModel' };
  Hm.root.add(Hm.body);
  const rigged = !!base.clips.idle, m = rigged ? SkeletonUtils.clone(base.scene) : base.scene.clone(true);
  m.position.y = -base.minY; Hm.body.add(m);
  m.traverse(c => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
  if (rigged) { Hm.mixer = new THREE.AnimationMixer(m); Hm.mixer.clipAction(base.clips.idle).play(); Hm.mixer.update(Math.random() * 3); }
  Hm.upd = (dt, t) => { if (Hm.mixer) Hm.mixer.update(dt); else { Hm.body.scale.set(1 + Math.sin(t * 1.7) * 0.004, 1 + Math.sin(t * 1.7) * 0.007, 1); } };
  addContactShadow(Hm.root, 0.6);
  return Hm;
}

function buildChar(o) {
  const isMonster = !!o.monster;
  const heroKey = !isMonster && !o.noHero && o.cls && CLS3[o.cls] && MODELS.heroes ? o.cls + '_' + (o.sex === 'f' ? 'f' : 'm') : null;
  if (heroKey && MODELS.heroes[heroKey]) return buildHero(o, MODELS.heroes[heroKey], heroKey);
  const girl = o.sex === 'f' || (!o.sex && o.model === 'michelle');
  const realHuman = !isMonster && (girl ? !!MODELS.female : !!MODELS.male);
  const base = realHuman ? (girl ? MODELS.female : MODELS.male) : (MODELS.soldier || (o.model && MODELS[o.model]));
  if (!base) return buildHumanoid(o);
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), kind: 'real', cls: o.cls, girl, procedural: !realHuman };
  Hm.root.add(Hm.body);
  const sexScale = realHuman ? (girl ? 0.96 : 1.03) : (girl ? 0.94 : 1.02);
  const k = (o.scale || 1) * sexScale, m = SkeletonUtils.clone(base.scene);
  m.scale.setScalar(base.scale * k); m.position.y = -base.minY * base.scale * k;
  if (base.rotY) m.rotation.y = base.rotY;
  Hm.body.add(m);
  const a = o.armor, cls = o.cls || 'caballero';
  const bSet = o.boots ? armorSet3D(o.boots, cls).set : null;
  const lycraCol = o.lycra ?? (cls === 'caballero' ? 0x22252e : cls === 'hechicero' ? 0x1e2036 : 0x1d2924);
  const seamCol = o.lycraSeam ?? (cls === 'caballero' ? 0x5c242a : cls === 'hechicero' ? 0x454c82 : 0x355c47);
  const excGlow = a && a.exc ? 0x2aff00 : (a && a.lvl >= 9 ? 0xffb020 : 0);
  const lycraMat = makeLycraMat(lycraCol, excGlow ? { e: excGlow, ei: 0.06 } : {});
  const seamMat = makeLycraMat(seamCol, { r: 0.34, m: 0.28 });
  const defaultHair = cls === 'arquera' ? (girl ? 0xe8c468 : 0xc9a356)
    : cls === 'hechicero' ? (girl ? 0xbdb4dc : 0xdadce6)
    : (girl ? 0x5c2c18 : 0x3a2416);
  const hairCol = o.hair != null ? o.hair : defaultHair;

  // Colores de ropa medieval por clase (o los del NPC)
  const CLOTH = { caballero: [0x6e2a22, 0x4a3a2c, 0x3a2416], hechicero: [0x2c2a5e, 0x2a2338, 0x2a1c14], arquera: [0x3c5a2c, 0x5a4630, 0x3b2616] }[cls] || [0x6e5a40, 0x4a3a2c, 0x3a2416];
  const topCol = o.top ?? CLOTH[0], botCol = o.bottom ?? CLOTH[1], shoeCol = o.shoes ?? (bSet ? bSet.primary : CLOTH[2]);
  const excE = excGlow ? { e: excGlow, ei: 0.05 } : {};
  m.traverse(c => {
    if (!c.isMesh) return;
    if (!realHuman) { c.visible = false; return; }
    c.material = c.material.clone();
    const mt = c.material, mn = (mt.name || '').toLowerCase(), cn = (c.name || '').toLowerCase();
    if (!girl) {
      // HeroMale.glb: sin sombrero; la chaqueta se convierte en jubón/túnica de tela teñida con sus pliegues originales
      if (/headwear/.test(mn) || cn === 'mesh') { c.visible = false; return; }
      if (/beard/.test(mn) || /beard/.test(cn)) {
        if (cls === 'hechicero' || o.beard) { mt.map = null; mt.color.setHex(o.beardCol ?? 0xd8dce8); mt.roughness = 0.9; mt.needsUpdate = true; }
        else c.visible = false;
        return;
      }
      if (/skin|eye|teeth|body/.test(mn)) { if (/skin/.test(mn)) { mt.roughness = 0.62; } return; }
      if (/outfit_top/.test(mn)) { c.material = clothMat(mt, topCol, o.topKind || 'linen', excE); return; }
      if (/outfit_bottom/.test(mn)) { c.material = clothMat(mt, botCol, o.botKind || 'wool'); return; }
      if (/footwear/.test(mn)) { c.material = bSet ? M(bSet.primary, { m: bSet.m * 0.65, r: Math.max(0.28, bSet.r) }) : clothMat(mt, shoeCol, 'leather'); return; }
    } else {
      // Michelle.glb: conservar rostro, cabello y manos; vestir con camisa, calzas y botas de cuero teñidas
      const orig = mt; orig.roughness = Math.max(0.5, orig.roughness ?? 0.6);
      applyMichelleClothes(c, [orig, clothMat(orig, topCol, o.topKind || 'linen', excE), clothMat(orig, botCol, o.botKind || 'wool'),
        bSet ? M(bSet.primary, { m: bSet.m * 0.65, r: Math.max(0.28, bSet.r) }) : clothMat(orig, shoeCol, 'leather')]);
    }
  });

  Hm.mixer = new THREE.AnimationMixer(m); Hm.acts = {};
  for (const n of ['idle', 'walk', 'run']) {
    if (base.clips[n]) Hm.acts[n] = Hm.mixer.clipAction(base.clips[n]);
  }
  Hm.cur = Hm.acts.idle; if (Hm.cur) { Hm.cur.play(); Hm.mixer.update(Math.random() * 2); }
  m.updateMatrixWorld(true);
  const B = n => m.getObjectByName('mixamorig' + n) || m.getObjectByName('mixamorig:' + n) || m.getObjectByName(n);
  Hm.bones = { ra: B('RightArm'), rfa: B('RightForeArm'), la: B('LeftArm'), lfa: B('LeftForeArm'), sp: B('Spine1') };
  const gR = socket(B('RightHand')), gL = socket(B('LeftHand'));
  Hm.handRS = gR; Hm.handLS = gL;
  Hm.handR = new THREE.Group(); Hm.handR.position.set(0, 0.08, 0.02); Hm.handR.rotation.set(GRIP.rx, GRIP.ry, GRIP.rz); gR.add(Hm.handR);
  Hm.handL = new THREE.Group(); Hm.handL.position.set(0, 0.08, 0.02); Hm.handL.rotation.set(GRIP.lx, GRIP.ly, GRIP.lz); gL.add(Hm.handL);
  Hm.back = socket(B('Spine2')); Hm.headS = socket(B('Head'));
  Hm.neckS = B('Neck') ? socket(B('Neck')) : null;
  Hm.spineS = B('Spine') ? socket(B('Spine')) : null;
  Hm.spine1S = B('Spine1') ? socket(B('Spine1')) : null;
  Hm.hipsS = B('Hips') ? socket(B('Hips')) : null;
  Hm.armL = B('LeftArm') ? socket(B('LeftArm')) : null;
  Hm.armR = B('RightArm') ? socket(B('RightArm')) : null;
  Hm.foreL = B('LeftForeArm') ? socket(B('LeftForeArm')) : null;
  Hm.foreR = B('RightForeArm') ? socket(B('RightForeArm')) : null;
  Hm.upLegL = B('LeftUpLeg') ? socket(B('LeftUpLeg')) : null;
  Hm.upLegR = B('RightUpLeg') ? socket(B('RightUpLeg')) : null;
  Hm.legL = B('LeftLeg') ? socket(B('LeftLeg')) : null;
  Hm.legR = B('RightLeg') ? socket(B('RightLeg')) : null;
  Hm.footL = B('LeftFoot') ? socket(B('LeftFoot')) : null;
  Hm.footR = B('RightFoot') ? socket(B('RightFoot')) : null;

  if (!realHuman) {
    attachHumanBody3D(Hm, o);
  } else {
    // Torso y mangas de licra ajustada de cuerpo completo para HeroMale
    attachGarments3D(Hm, o, girl, topCol, botCol);
    // Cabello esculpido natural para HeroMale (oculto si lleva casco o sombrero)
    const hasHeadgear = !!(o.helm || o.hat);
    if (!girl && !o.helm && !o.bald) attachMaleHair3D(Hm, hairCol);
    // Orejas puntiagudas de elfo para Arquera (hombre o mujer)
    if (cls === 'arquera' && Hm.headS) {
      const earSkin = M(girl ? 0xe0b494 : 0xdba57e, { r: 0.72 });
      for (const s of [-1, 1]) {
        const ear = mesh(new THREE.ConeGeometry(0.015, 0.09, 6), earSkin, s * (girl ? 0.105 : 0.108), 0.105, -0.01, Hm.headS);
        ear.rotation.z = -s * 1.25; ear.rotation.y = -s * 0.25;
      }
    }
  }
  if (o.helm) attachHelm3D(Hm, o.helm, o.cls);
  else if (o.hat) {
    const hm = M(o.hatCol ?? 0x2d1f5a, { r: 0.85, nm: TEX.furN });
    mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.02, 24), hm, 0, 0.20, 0, Hm.headS);
    const cone = mesh(new THREE.ConeGeometry(0.14, 0.44, 18), hm, 0, 0.42, -0.03, Hm.headS); cone.rotation.x = -0.25;
  }
  if (o.crown) {
    const gm = M(0xffcc33, { m: 1, r: 0.25, e: 0xffa000, ei: 0.3 });
    mesh(new THREE.CylinderGeometry(0.125, 0.115, 0.07, 12, 1, true), gm, 0, 0.22, 0, Hm.headS);
    for (let i = 0; i < 6; i++) mesh(new THREE.ConeGeometry(0.024, 0.1, 5), gm, Math.cos(i * 1.047) * 0.12, 0.29, Math.sin(i * 1.047) * 0.12, Hm.headS);
  }
  if (o.armor) attachArmor3D(Hm, o.armor, o.cls);
  else if (o.cape != null && Hm.back) {
    // capa de lana curvada que envuelve la espalda y se ensancha hacia abajo
    const cg = new THREE.CylinderGeometry(0.17, 0.33, 0.95, 14, 6, true, Math.PI - 1.15, 2.3); cg.translate(0, -0.47, 0);
    const cm = clothMat(null, o.cape, 'wool'); cm.side = THREE.DoubleSide;
    const cp = mesh(cg, cm, 0, 0.19, 0.02, Hm.back);
    cp.rotation.x = 0.12; Hm.cape = cp;
  }
  if (o.boots) attachBoots3D(Hm, o.boots, o.cls);
  if (o.weapon) attachWeapon(Hm, o.weapon);
  if (o.wings) attachWings(Hm, o.wings);
  if (o.aura) {
    const r = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.85, 48), glowMat(o.aura, 0.5)); r.rotation.x = -Math.PI / 2; r.position.y = 0.05; Hm.root.add(r); Hm.aura = r;
    const r2 = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 1.9, 24, 1, true), glowMat(o.aura, 0.025)); r2.position.y = 0.95; Hm.root.add(r2);
  }
  aimWeapon(Hm);
  addContactShadow(Hm.root, realHuman ? 0.56 : 0.62);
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
  if (nx && nx !== Hm.cur) { nx.reset().play(); if (Hm.cur) Hm.cur.crossFadeTo(nx, 0.2, false); Hm.cur = nx; }
  Hm.mixer.update(dt);
  // v0.5.3: al andar/correr el clip propio cruza la mano del arma por delante de la cadera; se abre un poco el
  // brazo (y, en el caballero, la hoja apunta algo más hacia fuera) para que la espada no cruce la pierna
  if (Hm.wAim && Hm.hero && Hm.wtype === 'espada' && (Hm.mvK || 0) > 0.01) { Hm.root.updateMatrixWorld(true); rotBone(Hm.bones.ra, 0, 0, 1, -0.26 * Hm.mvK, Hm); }
  // v0.5.1: el arma se re-orienta cada fotograma respecto al cuerpo (antes quedaba fija a la mano y al
  // correr la espada cruzaba el torso). Se hace antes del golpe para que el ataque la siga balanceando.
  Hm.atkK = (s.atk || 0) > 0 ? 1 : 0;
  if (Hm.wAim && Hm.hero) { Hm.mvK = THREE.MathUtils.damp(Hm.mvK || 0, s.moving ? 1 : 0, 6, dt); alignFist(Hm); aimWeapon(Hm); }
  const atk = s.atk || 0;
  if (atk > 0 || Hm.wtype === 'arco' || Hm.wtype === 'baculo') {
    Hm.root.updateMatrixWorld(true);
    if (atk > 0) {
      const k = 1 - atk / (s.atkDur || 0.25);
      // v0.5.3: el codo ya va doblado ~75° en reposo; al lanzar se adelanta el brazo y se estira el codo para
      // presentar el báculo al frente (antes quedaba horizontal por encima de la cabeza)
      if (Hm.wtype === 'baculo') { if (Hm.hero) { rotBone(Hm.bones.ra, 1, 0, 0, -1.05, Hm); rotBone(Hm.bones.rfa, 1, 0, 0, 0.75, Hm); } else rotBone(Hm.bones.ra, 1, 0, 0, -1.4, Hm); }
      else if (Hm.wtype === 'arco') { rotBone(Hm.bones.la, 1, 0, 0, -1.5, Hm); rotBone(Hm.bones.ra, 1, 0, 0, -1.3, Hm); rotBone(Hm.bones.rfa, 0, 1, 0, 0.6, Hm); }
      else { rotBone(Hm.bones.sp, 0, 1, 0, 0.5 - k * 1.0, Hm); rotBone(Hm.bones.ra, 1, 0, 0, -2.7 + k * 2.3, Hm); }
    }
  }
  if (Hm.wings) for (const wg of Hm.wings) wg.piv.rotation.y = wg.s * (0.5 + Math.sin(t * 3.2) * 0.28);
  if (Hm.cape) Hm.cape.rotation.x = 0.16 + (s.moving ? 0.32 : 0) + Math.sin(t * 3.5) * 0.05;
  if (Hm.hairBack) Hm.hairBack.rotation.x = 0.06 + (s.moving ? 0.24 : 0) + Math.sin(t * 3.0) * 0.04;
  if (Hm.floatOrbs) for (const o of Hm.floatOrbs) { o.m.position.y = o.baseY + Math.sin(t * 3 + o.ph) * 0.04; o.m.rotation.y += dt * 2.2; }
  if (Hm.aura) { Hm.aura.rotation.z += dt; Hm.aura.material.opacity = 0.22 + Math.sin(t * 3) * 0.08; }
  if (Hm.weaponMat) {
    const g = Hm.customGlow ? { c: new THREE.Color(Hm.customGlow), i: 2.2 } : glowOf(Hm.weaponLvl, t), base = Hm.weaponMat.userData.base;
    if (g) { Hm.weaponMat.emissive.copy(g.c); Hm.weaponMat.emissiveIntensity = g.i * (0.85 + Math.sin(t * 4) * 0.15); }
    else if (base) { Hm.weaponMat.emissive.copy(base.c); Hm.weaponMat.emissiveIntensity = base.i; }
  }
}
function animAny(Hm, s, dt, t) { if (Hm.kind === 'npcModel') { Hm.upd(dt, t); return; } if (Hm.kind === 'real') animReal(Hm, s, dt, t); else animHumanoid(Hm, s, dt, t); }

// ---------------- monstruos realistas de alto detalle ----------------
function furM(c, r = 0.92) { return M(c, { r, nm: TEX.furN, ns: 1.05 }); }
function chitinM(c, r = 0.28, m = 0.22) { return M(c, { r, m, nm: TEX.chitinN, ns: 0.95 }); }

function buildSpider(d) {
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), legs: [], kind: 'spider' };
  Hm.root.add(Hm.body);
  const carapace = chitinM(0x231a16, 0.26, 0.25);
  const abdomenM = chitinM(d.color, 0.32, 0.18);
  const stripeM = chitinM(0x6e1818, 0.35, 0.15);
  const jointM = chitinM(0x3a2a20, 0.38, 0.18);
  const venomM = M(0x36ff5a, { e: 0x22e848, ei: 2.2, r: 0.2 });
  const eyeM = M(0x1a0000, { e: 0xff1c1c, ei: 3.4, r: 0.1 });

  // Abdomen segmentado anatómico (LatheGeometry) con bandas y placas dorsales
  const abPts = [[0, -0.58], [0.16, -0.52], [0.34, -0.36], [0.43, -0.14], [0.40, 0.10], [0.27, 0.28], [0.12, 0.36], [0, 0.38]];
  const abGeo = new THREE.LatheGeometry(abPts.map(([r, y]) => new THREE.Vector2(r, y)), 22);
  abGeo.rotateX(Math.PI / 2);
  const ab = mesh(abGeo, abdomenM, 0, 0.56, -0.38, Hm.body);
  ab.scale.set(1.02, 0.84, 1.15);
  for (let i = 0; i < 4; i++) {
    const band = mesh(new THREE.TorusGeometry(0.36 - i * 0.045, 0.032, 8, 20, Math.PI * 1.15), i % 2 === 0 ? carapace : stripeM, 0, 0.58 - i * 0.02, -0.22 - i * 0.17, Hm.body);
    band.rotation.z = -Math.PI * 0.075;
    band.scale.set(1.06, 0.85, 0.8);
  }
  // Hileras traseras (spinnerets) y aguijón
  for (const s of [-1, 1]) {
    const sp = mesh(new THREE.ConeGeometry(0.04, 0.18, 7), carapace, s * 0.08, 0.48, -0.96, Hm.body);
    sp.rotation.x = -Math.PI * 0.55; sp.rotation.z = s * 0.2;
  }

  // Cefalotórax acorazado con cresta dorsal
  const ceph = mesh(new THREE.SphereGeometry(0.29, 20, 14), carapace, 0, 0.46, 0.20, Hm.body);
  ceph.scale.set(1.02, 0.78, 1.18);
  mesh(new THREE.SphereGeometry(0.18, 14, 10), jointM, 0, 0.58, 0.16, Hm.body).scale.set(0.85, 0.5, 1.25);

  // 8 ojos carmesí brillantes en arco arácnido realista
  const eyes = [[-0.055, 0.52, 0.49, 0.036], [0.055, 0.52, 0.49, 0.036], [-0.125, 0.50, 0.45, 0.024], [0.125, 0.50, 0.45, 0.024], [-0.085, 0.57, 0.44, 0.020], [0.085, 0.57, 0.44, 0.020], [-0.165, 0.46, 0.39, 0.018], [0.165, 0.46, 0.39, 0.018]];
  for (const [ex, ey, ez, er] of eyes) mesh(new THREE.SphereGeometry(er, 8, 6), eyeM, ex, ey, ez, Hm.body, false);

  // Quelíceros curvos con colmillos venenosos y pedipalpos delanteros
  for (const s of [-1, 1]) {
    const chel = mesh(new THREE.CapsuleGeometry(0.052, 0.14, 4, 8), carapace, s * 0.085, 0.37, 0.48, Hm.body);
    chel.rotation.set(0.45, 0, s * 0.16);
    const fang = mesh(new THREE.ConeGeometry(0.024, 0.14, 6), venomM, s * 0.075, 0.26, 0.53, Hm.body, false);
    fang.rotation.set(Math.PI - 0.35, 0, -s * 0.28);
    const palp = mesh(new THREE.CapsuleGeometry(0.026, 0.20, 4, 8), jointM, s * 0.19, 0.36, 0.46, Hm.body);
    palp.rotation.set(0.85, s * 0.35, 0);
  }

  // 8 patas articuladas de 3 segmentos con anillos en las rodillas y garras afiladas
  for (let i = 0; i < 8; i++) {
    const s = i < 4 ? 1 : -1, k = i % 4;
    const p = new THREE.Group();
    p.position.set(s * 0.18, 0.44, 0.30 - k * 0.15);
    p.rotation.y = (s > 0 ? 0 : Math.PI) + s * (-0.58 + k * 0.38);
    Hm.body.add(p);
    mesh(new THREE.SphereGeometry(0.048, 8, 6), jointM, 0.02, 0, 0, p);
    const femur = mesh(new THREE.CylinderGeometry(0.040, 0.032, 0.52, 8), carapace, 0.21, 0.17, 0, p); femur.rotation.z = -0.92;
    mesh(new THREE.SphereGeometry(0.044, 8, 6), stripeM, 0.42, 0.32, 0, p);
    const tibia = mesh(new THREE.CylinderGeometry(0.032, 0.020, 0.48, 8), jointM, 0.56, 0.08, 0, p); tibia.rotation.z = 0.52;
    const claw = mesh(new THREE.ConeGeometry(0.020, 0.34, 6), carapace, 0.72, -0.26, 0, p); claw.rotation.z = Math.PI - 0.28;
    Hm.legs.push(p);
  }
  addContactShadow(Hm.root, 0.78);
  return Hm;
}

function buildBeast(d, type) {
  const yeti = type === 'yeti';
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), legs: [], kind: 'beast' };
  Hm.root.add(Hm.body);
  const fm = furM(yeti ? 0xc2d5e4 : 0x5c5852, yeti ? 0.9 : 0.86);
  const maneM = furM(yeti ? 0x8ea9bf : 0x302c28, 0.92);
  const darkM = furM(yeti ? 0x4b6378 : 0x24211e, 0.85);
  const ivoryM = M(0xe8dec6, { r: 0.35, m: 0.08 });
  const clawM = M(0x1f1d1b, { r: 0.35, m: 0.2 });
  const iceShardM = M(0x9be6ff, { e: 0x38bdf8, ei: 1.5, r: 0.12, m: 0.2, t: true, op: 0.86 });

  if (yeti) {
    // Yeti: bestia de escarcha musculosa y encorvada (aspecto imponente con hombros enormes y cristales de hielo)
    const chest = mesh(new THREE.SphereGeometry(0.46, 18, 14), fm, 0, 1.32, 0.08, Hm.body);
    chest.scale.set(1.24, 1.05, 0.88);
    mesh(new THREE.CylinderGeometry(0.36, 0.30, 0.52, 16), maneM, 0, 0.88, -0.02, Hm.body).scale.set(1.12, 1, 0.82);
    for (const s of [-1, 1]) {
      mesh(new THREE.SphereGeometry(0.28, 14, 12), maneM, s * 0.44, 1.50, 0.06, Hm.body).scale.set(1.12, 0.95, 1.0);
      const sh = mesh(new THREE.ConeGeometry(0.095, 0.48, 5), iceShardM, s * 0.54, 1.82, -0.02, Hm.body, false);
      sh.rotation.z = -s * 0.42; sh.rotation.x = -0.2;
      const sh2 = mesh(new THREE.ConeGeometry(0.07, 0.36, 5), iceShardM, s * 0.30, 1.78, -0.18, Hm.body, false);
      sh2.rotation.z = -s * 0.2; sh2.rotation.x = -0.45;
    }
    const hd = new THREE.Group(); hd.position.set(0, 1.72, 0.28); Hm.body.add(hd); Hm.head = hd;
    mesh(new THREE.SphereGeometry(0.25, 16, 12), fm, 0, 0, 0, hd).scale.set(1.06, 0.95, 1.05);
    mesh(new THREE.BoxGeometry(0.36, 0.08, 0.20), darkM, 0, 0.08, 0.14, hd); // ceño feroz
    mesh(new THREE.BoxGeometry(0.24, 0.12, 0.18), darkM, 0, -0.10, 0.14, hd); // mandíbula
    for (const s of [-1, 1]) {
      mesh(new THREE.SphereGeometry(0.032, 8, 6), M(0x000000, { e: 0x38e8ff, ei: 3.6 }), s * 0.095, 0.04, 0.23, hd, false);
      mesh(new THREE.ConeGeometry(0.024, 0.10, 5), ivoryM, s * 0.075, -0.04, 0.22, hd);
      const h1 = mesh(new THREE.ConeGeometry(0.068, 0.38, 8), ivoryM, s * 0.22, 0.15, 0.02, hd); h1.rotation.z = -s * 1.05; h1.rotation.x = 0.22;
      const h2 = mesh(new THREE.ConeGeometry(0.04, 0.26, 7), ivoryM, s * 0.38, 0.28, 0.10, hd); h2.rotation.z = -s * 0.32; h2.rotation.x = 0.4;
    }
    // Brazos enormes con garras y piernas fuertes
    for (const s of [-1, 1]) {
      const arm = new THREE.Group(); arm.position.set(s * 0.56, 1.44, 0.06); Hm.body.add(arm);
      mesh(new THREE.CapsuleGeometry(0.145, 0.42, 4, 10), fm, 0, -0.28, 0.04, arm);
      mesh(new THREE.CapsuleGeometry(0.155, 0.44, 4, 10), darkM, 0, -0.74, 0.14, arm).rotation.x = -0.22;
      for (let c = -1; c <= 1; c++) mesh(new THREE.ConeGeometry(0.026, 0.16, 5), clawM, c * 0.055, -1.04, 0.22, arm).rotation.x = Math.PI * 0.72;
      Hm.legs.push(arm);
    }
    for (const s of [-1, 1]) {
      const leg = new THREE.Group(); leg.position.set(s * 0.24, 0.72, -0.02); Hm.body.add(leg);
      mesh(new THREE.CapsuleGeometry(0.14, 0.46, 4, 10), fm, 0, -0.30, 0, leg);
      mesh(new THREE.SphereGeometry(0.15, 10, 8), darkM, 0, -0.62, 0.08, leg).scale.set(1, 0.55, 1.4);
      Hm.legs.push(leg);
    }
    Hm.legPhase = [0, Math.PI, Math.PI, 0];
    addContactShadow(Hm.root, 0.88);
    return Hm;
  }

  // Lobo ágil y feroz: cuerpo estilizado, lomo oscuro, hocico alargado y colmillos
  const bPts = [[0, -0.62], [0.16, -0.52], [0.20, -0.24], [0.22, 0.06], [0.28, 0.34], [0.24, 0.52], [0.14, 0.60], [0, 0.62]];
  const bGeo = new THREE.LatheGeometry(bPts.map(([r, y]) => new THREE.Vector2(r, y)), 18);
  bGeo.rotateX(Math.PI / 2);
  mesh(bGeo, fm, 0, 0.70, 0, Hm.body).scale.set(0.88, 0.94, 1.12);
  // Cresta dorsal oscura a lo largo del lomo y cuello
  const ridge = mesh(new THREE.BoxGeometry(0.14, 0.12, 0.92), maneM, 0, 0.92, 0.02, Hm.body);
  ridge.scale.set(1, 1, 1);

  const hd = new THREE.Group(); hd.position.set(0, 0.94, 0.64); Hm.body.add(hd); Hm.head = hd;
  mesh(new THREE.SphereGeometry(0.19, 16, 12), fm, 0, 0, 0, hd).scale.set(0.95, 0.92, 1.18);
  mesh(new THREE.BoxGeometry(0.20, 0.055, 0.15), maneM, 0, 0.09, 0.08, hd);
  const snout = mesh(new THREE.CylinderGeometry(0.055, 0.105, 0.32, 10), fm, 0, -0.025, 0.26, hd);
  snout.rotation.x = Math.PI / 2;
  const jaw = mesh(new THREE.BoxGeometry(0.10, 0.048, 0.25), darkM, 0, -0.095, 0.22, hd);
  jaw.rotation.x = 0.18;
  mesh(new THREE.SphereGeometry(0.036, 8, 6), M(0x111111, { r: 0.2 }), 0, -0.005, 0.42, hd);
  for (const s of [-1, 1]) {
    mesh(new THREE.ConeGeometry(0.015, 0.075, 6), ivoryM, s * 0.044, -0.068, 0.29, hd).rotation.x = Math.PI;
    const ear = mesh(new THREE.ConeGeometry(0.058, 0.21, 6), maneM, s * 0.11, 0.19, -0.03, hd);
    ear.rotation.z = -s * 0.22; ear.rotation.x = 0.18;
    mesh(new THREE.SphereGeometry(0.025, 8, 6), M(0x000000, { e: 0xffc82a, ei: 3.4 }), s * 0.082, 0.045, 0.17, hd, false);
  }

  for (const [x, z] of [[-1, 1], [1, -1], [1, 1], [-1, -1]]) {
    const p = new THREE.Group(); p.position.set(x * 0.16, 0.62, z * 0.40); Hm.body.add(p);
    mesh(new THREE.CapsuleGeometry(0.072, 0.26, 4, 10), fm, 0, -0.15, 0, p);
    mesh(new THREE.CylinderGeometry(0.052, 0.042, 0.34, 8), darkM, 0, -0.42, 0.02, p);
    const paw = mesh(new THREE.SphereGeometry(0.065, 8, 8), darkM, 0, -0.58, 0.05, p); paw.scale.set(1, 0.52, 1.35);
    for (let c = -1; c <= 1; c++) mesh(new THREE.ConeGeometry(0.014, 0.075, 5), clawM, c * 0.024, -0.60, 0.13, p).rotation.x = Math.PI * 0.48;
    Hm.legs.push(p);
  }
  Hm.legPhase = [0, 0, Math.PI, Math.PI];
  const tl = new THREE.Group(); tl.position.set(0, 0.78, -0.60); Hm.body.add(tl); Hm.tail = tl;
  mesh(new THREE.ConeGeometry(0.09, 0.62, 8), maneM, 0, -0.14, -0.24, tl).rotation.x = -2.1;
  addContactShadow(Hm.root, 0.66);
  return Hm;
}

function buildGolem(d) {
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), legs: [], arms: [], kind: 'golem' };
  Hm.root.add(Hm.body);
  const em = TEX.lava.clone(); em.repeat.set(1.8, 1.8); em.needsUpdate = true;
  const basalt = M(0x28211f, { map: TEX.rock, nm: TEX.rockN, ns: 1.5, r: 0.86, m: 0.18, e: 0xff5a10, ei: 0.45, em });
  const magma = M(0xff6b14, { e: 0xff5200, ei: 3.4, map: TEX.lava, r: 0.35 });
  const crystal = M(0xff9800, { e: 0xff5500, ei: 2.8, r: 0.2, m: 0.2 });
  const D = (r, x, y, z, p, sx = 1, sy = 1, sz = 1, mat = basalt) => {
    const m = mesh(jitter(new THREE.DodecahedronGeometry(r, 1), r * 0.22, Math.round((x + y + z) * 13 + 3)), mat, x, y, z, p);
    m.scale.set(sx, sy, sz); return m;
  };

  // Núcleo ardiente de magma interno rodeado de placas volcánicas
  mesh(new THREE.SphereGeometry(0.42, 16, 12), magma, 0, 1.48, 0.04, Hm.body, false).scale.set(1.05, 1.15, 0.85);
  D(0.50, 0, 1.58, -0.10, Hm.body, 1.28, 1.05, 0.78);
  D(0.36, 0, 1.02, 0, Hm.body, 1.12, 0.9, 0.88);
  // Placas pectorales separadas que dejan ver el núcleo de lava
  for (const s of [-1, 1]) {
    D(0.28, s * 0.26, 1.58, 0.26, Hm.body, 0.95, 1.15, 0.55);
    // Hombros macizos con crestas de magma cristalizado
    D(0.34, s * 0.64, 1.88, 0, Hm.body, 1.15, 0.92, 1.0);
    const sp1 = mesh(new THREE.ConeGeometry(0.11, 0.46, 5), crystal, s * 0.72, 2.22, -0.05, Hm.body, false); sp1.rotation.z = -s * 0.42;
    const sp2 = mesh(new THREE.ConeGeometry(0.08, 0.34, 5), basalt, s * 0.52, 2.18, -0.16, Hm.body); sp2.rotation.z = -s * 0.25; sp2.rotation.x = -0.35;
  }
  // Cabeza de basalto con cuernos volcánicos y hendidura de ojos incandescentes
  const hd = new THREE.Group(); hd.position.set(0, 2.18, 0.08); Hm.body.add(hd);
  D(0.27, 0, 0, 0, hd, 1.02, 1.08, 1.02);
  mesh(new THREE.BoxGeometry(0.30, 0.055, 0.08), magma, 0, 0.04, 0.22, hd, false);
  mesh(new THREE.BoxGeometry(0.20, 0.045, 0.08), magma, 0, -0.10, 0.21, hd, false);
  for (const s of [-1, 1]) {
    const horn = mesh(new THREE.ConeGeometry(0.065, 0.30, 6), basalt, s * 0.22, 0.22, -0.04, hd); horn.rotation.z = -s * 0.55; horn.rotation.x = -0.25;
  }

  // Brazos gigantes articulados con runas de lava y puños de roca
  Hm.arms = [-1, 1].map(s => {
    const p = new THREE.Group(); p.position.set(s * 0.74, 1.76, 0); Hm.body.add(p);
    D(0.25, 0, -0.30, 0, p, 0.95, 1.2, 0.95);
    mesh(new THREE.TorusGeometry(0.20, 0.042, 8, 14), magma, 0, -0.58, 0.02, p, false).rotation.x = Math.PI / 2;
    D(0.32, 0, -0.84, 0.06, p, 1.08, 1.25, 1.08);
    D(0.18, s * 0.08, -1.16, 0.10, p, 1.3, 0.9, 1.1);
    return p;
  });
  // Piernas macizas de basalto
  Hm.legs = [-1, 1].map(s => {
    const p = new THREE.Group(); p.position.set(s * 0.30, 0.92, 0); Hm.body.add(p);
    D(0.24, 0, -0.26, 0, p, 1.05, 1.15, 1.05);
    mesh(new THREE.TorusGeometry(0.18, 0.032, 8, 12), magma, 0, -0.48, 0.02, p, false).rotation.x = Math.PI / 2;
    D(0.28, 0, -0.68, 0.05, p, 1.12, 1.1, 1.25);
    return p;
  });
  addContactShadow(Hm.root, 0.92);
  return Hm;
}

function buildGhost(d) {
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), shards: [], kind: 'ghost' };
  Hm.root.add(Hm.body);
  const shroudM = M(d.color, { e: 0x1ea8c7, ei: 0.75, t: true, op: 0.56, dw: false, ds: true, r: 0.35, nm: TEX.furN, ns: 0.4 });
  const outerM = M(0x9befff, { e: 0x38d9ff, ei: 1.1, t: true, op: 0.30, dw: false, ds: true, r: 0.2 });
  const voidM = M(0x040912, { r: 0.95 });
  const boneM = M(0xbce8f8, { e: 0x38bdf8, ei: 0.85, t: true, op: 0.78, r: 0.3 });
  const coreM = M(0xd8fbff, { e: 0x00e5ff, ei: 3.2, t: true, op: 0.85 });

  // Sudario espectral en capas con jirones etéreos
  const pts = [[0, 2.04], [0.22, 1.98], [0.30, 1.78], [0.28, 1.48], [0.36, 1.08], [0.46, 0.62], [0.38, 0.28], [0.16, 0.08]].map(([r, y]) => new THREE.Vector2(r, y));
  mesh(new THREE.LatheGeometry(pts, 28), shroudM, 0, 0, 0, Hm.body, false);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const tatter = mesh(new THREE.ConeGeometry(0.14, 0.75, 4), outerM, Math.cos(a) * 0.36, 0.38, Math.sin(a) * 0.36, Hm.body, false);
    tatter.rotation.x = Math.PI + Math.sin(a) * 0.18; tatter.rotation.z = Math.cos(a) * 0.18;
  }
  // Núcleo luminoso y caja torácica espectral translúcida visible dentro del sudario
  mesh(new THREE.OctahedronGeometry(0.14, 1), coreM, 0, 1.34, 0.05, Hm.body, false);
  for (let r = 0; r < 3; r++) {
    const rib = mesh(new THREE.TorusGeometry(0.18 - r * 0.018, 0.018, 6, 16, Math.PI * 1.4), boneM, 0, 1.44 - r * 0.11, 0.04, Hm.body, false);
    rib.rotation.x = Math.PI / 2; rib.rotation.z = -Math.PI * 0.2;
  }
  // Capucha profunda con rostro en sombra y ojos cian brillantes
  mesh(new THREE.SphereGeometry(0.20, 14, 12), voidM, 0, 1.74, 0.06, Hm.body, false);
  const cowl = mesh(new THREE.ConeGeometry(0.32, 0.56, 14), shroudM, 0, 2.04, -0.06, Hm.body, false); cowl.rotation.x = -0.35;
  for (const s of [-1, 1]) {
    mesh(new THREE.SphereGeometry(0.044, 8, 6), M(0x001528, { e: 0x00f0ff, ei: 3.6 }), s * 0.085, 1.74, 0.24, Hm.body, false);
    // Brazos espectrales con garras heladas
    const arm = mesh(new THREE.CapsuleGeometry(0.055, 0.52, 4, 10), shroudM, s * 0.42, 1.28, 0.14, Hm.body, false);
    arm.rotation.set(-0.55, 0, s * 0.52);
    for (let c = -1; c <= 1; c++) {
      const cl = mesh(new THREE.ConeGeometry(0.014, 0.14, 5), boneM, s * 0.56 + c * 0.025, 1.06, 0.34, Hm.body, false);
      cl.rotation.x = Math.PI * 0.65;
    }
  }
  // Anillos y fragmentos de hielo orbitando al espectro
  const ring = mesh(new THREE.TorusGeometry(0.58, 0.018, 8, 32), outerM, 0, 0.95, 0, Hm.body, false);
  ring.rotation.x = Math.PI / 2 + 0.25;
  Hm.orbitRing = ring;
  for (let i = 0; i < 4; i++) {
    const sh = mesh(new THREE.OctahedronGeometry(0.075, 0), coreM, 0, 1.15, 0, Hm.body, false);
    sh.scale.set(0.6, 1.8, 0.6);
    Hm.shards.push({ m: sh, ph: i * Math.PI * 0.5 });
  }
  addContactShadow(Hm.root, 0.62);
  return Hm;
}

function buildSkeleton(d) {
  const base = MODELS.soldier;
  if (!base) return buildHumanoid({ skin: 0xe2dac6, cloth: 0x453f36, eyeGlow: 0xff3000, weapon: { wtype: 'espada', tier: 1, lvl: 0 } });
  const Hm = { root: new THREE.Group(), body: new THREE.Group(), kind: 'real', cls: 'caballero', girl: false, procedural: true };
  Hm.root.add(Hm.body);
  const m = SkeletonUtils.clone(base.scene);
  m.scale.setScalar(base.scale * 1.0); m.position.y = -base.minY * base.scale;
  if (base.rotY) m.rotation.y = base.rotY;
  m.traverse(c => { if (c.isMesh) c.visible = false; });
  Hm.body.add(m);

  Hm.mixer = new THREE.AnimationMixer(m); Hm.acts = {};
  for (const n of ['idle', 'walk', 'run']) if (base.clips[n]) Hm.acts[n] = Hm.mixer.clipAction(base.clips[n]);
  Hm.cur = Hm.acts.idle; if (Hm.cur) { Hm.cur.play(); Hm.mixer.update(Math.random() * 2); }
  m.updateMatrixWorld(true);
  const B = n => m.getObjectByName('mixamorig' + n) || m.getObjectByName('mixamorig:' + n) || m.getObjectByName(n);
  Hm.bones = { ra: B('RightArm'), rfa: B('RightForeArm'), la: B('LeftArm'), lfa: B('LeftForeArm'), sp: B('Spine1') };
  const gR = socket(B('RightHand')), gL = socket(B('LeftHand'));
  Hm.handRS = gR; Hm.handLS = gL;
  Hm.handR = new THREE.Group(); Hm.handR.position.set(0, 0.08, 0.02); Hm.handR.rotation.set(GRIP.rx, GRIP.ry, GRIP.rz); gR.add(Hm.handR);
  Hm.handL = new THREE.Group(); Hm.handL.position.set(0, 0.08, 0.02); Hm.handL.rotation.set(GRIP.lx, GRIP.ly, GRIP.lz); gL.add(Hm.handL);
  const back = socket(B('Spine2')), headS = socket(B('Head')), spineS = socket(B('Spine')), spine1S = socket(B('Spine1'));
  const hipsS = socket(B('Hips')), neckS = socket(B('Neck'));
  const armL = socket(B('LeftArm')), armR = socket(B('RightArm')), foreL = socket(B('LeftForeArm')), foreR = socket(B('RightForeArm'));
  const upL = socket(B('LeftUpLeg')), upR = socket(B('RightUpLeg')), legL = socket(B('LeftLeg')), legR = socket(B('RightLeg'));
  const footL = socket(B('LeftFoot')), footR = socket(B('RightFoot'));

  const boneM = M(0xe0d6be, { r: 0.48, m: 0.04, nm: TEX.rockN, ns: 0.45 });
  const darkBone = M(0x918671, { r: 0.62 });
  const voidM = M(0x140808, { r: 0.95 });
  const eyeM = M(0x000000, { e: 0xff2800, ei: 3.8 });
  const rustIron = M(0x524c46, { m: 0.85, r: 0.48, nm: TEX.rockN, ns: 0.6 });
  const clothM = M(0x3a2a24, { r: 0.92, nm: TEX.furN, ds: true });

  // Pelvis y taparrabos rasgado
  mesh(new THREE.CylinderGeometry(0.135, 0.115, 0.11, 12), boneM, 0, 0.01, 0, hipsS).scale.set(1.15, 1, 0.68);
  const ragF = new THREE.PlaneGeometry(0.18, 0.34, 1, 3); ragF.translate(0, -0.17, 0);
  mesh(ragF, clothM, 0, -0.02, 0.10, hipsS).rotation.x = -0.12;
  mesh(ragF, clothM, 0, -0.02, -0.10, hipsS).rotation.x = 0.18;

  // Vértebras de la columna vertebral
  for (const sp of [spineS, spine1S]) {
    mesh(new THREE.CylinderGeometry(0.036, 0.040, 0.15, 8), darkBone, 0, 0.06, -0.02, sp);
    mesh(new THREE.BoxGeometry(0.09, 0.024, 0.05), boneM, 0, 0.06, -0.02, sp);
  }
  // Caja torácica anatómica (costillas curvas + esternón + clavículas)
  mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.22, 8), darkBone, 0, 0.05, -0.04, back);
  mesh(new THREE.BoxGeometry(0.048, 0.18, 0.026), boneM, 0, 0.07, 0.095, back);
  for (let r = 0; r < 4; r++) {
    const rad = 0.138 - r * 0.012;
    const rib = mesh(new THREE.TorusGeometry(rad, 0.015, 6, 18), boneM, 0, 0.13 - r * 0.052, 0.01, back);
    rib.rotation.x = Math.PI / 2; rib.scale.set(1.18, 0.72, 1);
  }
  mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.34, 8), boneM, 0, 0.165, 0.03, back).rotation.z = Math.PI / 2;
  // Hombrera de hierro oxidado con púas en el hombro izquierdo
  const pauldron = mesh(new THREE.SphereGeometry(0.11, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56), rustIron, 0.21, 0.15, 0, back);
  pauldron.rotation.z = -0.38; pauldron.scale.set(1.15, 0.85, 1.05);
  mesh(new THREE.ConeGeometry(0.024, 0.13, 5), rustIron, 0.26, 0.24, 0, back).rotation.z = -0.5;

  // Cuello y cráneo esculpido con cuencas oscuras, ojos rojos ardientes y mandíbula
  mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.11, 8), darkBone, 0, 0.035, -0.01, neckS);
  mesh(new THREE.SphereGeometry(0.112, 18, 14), boneM, 0, 0.135, -0.008, headS).scale.set(0.92, 1.02, 1.08);
  mesh(new THREE.BoxGeometry(0.11, 0.068, 0.09), boneM, 0, 0.052, 0.038, headS); // mandíbula
  mesh(new THREE.BoxGeometry(0.088, 0.018, 0.02), darkBone, 0, 0.058, 0.088, headS); // línea de dientes
  mesh(new THREE.ConeGeometry(0.018, 0.038, 4), voidM, 0, 0.095, 0.104, headS); // cavidad nasal
  for (const s of [-1, 1]) {
    mesh(new THREE.SphereGeometry(0.030, 8, 8), voidM, s * 0.042, 0.125, 0.092, headS, false).scale.set(1.05, 0.9, 0.5);
    mesh(new THREE.SphereGeometry(0.014, 8, 6), eyeM, s * 0.042, 0.125, 0.106, headS, false);
    mesh(new THREE.BoxGeometry(0.046, 0.024, 0.04), boneM, s * 0.068, 0.092, 0.064, headS); // pómulos
  }

  // Huesos de brazos (húmero, radio/cúbito) y piernas (fémur, tibia) con articulaciones óseas
  for (const [ua, fa, ha] of [[armL, foreL, gL], [armR, foreR, gR]]) {
    mesh(new THREE.SphereGeometry(0.040, 8, 8), boneM, 0, 0, 0, ua);
    mesh(new THREE.CylinderGeometry(0.024, 0.020, 0.24, 8), boneM, 0, 0.12, 0, ua);
    mesh(new THREE.SphereGeometry(0.032, 8, 8), boneM, 0, 0.24, 0, ua);
    mesh(new THREE.CylinderGeometry(0.020, 0.016, 0.24, 8), boneM, 0, 0.12, 0, fa);
    mesh(new THREE.BoxGeometry(0.062, 0.075, 0.028), darkBone, 0, 0.045, 0, ha);
  }
  for (const [up, lo, ft] of [[upL, legL, footL], [upR, legR, footR]]) {
    mesh(new THREE.SphereGeometry(0.046, 8, 8), boneM, 0, 0.01, 0, up);
    mesh(new THREE.CylinderGeometry(0.030, 0.025, 0.43, 8), boneM, 0, 0.22, 0, up);
    mesh(new THREE.SphereGeometry(0.038, 8, 8), boneM, 0, 0.43, 0, up);
    mesh(new THREE.CylinderGeometry(0.026, 0.020, 0.43, 8), boneM, 0, 0.22, 0, lo);
    mesh(new THREE.BoxGeometry(0.075, 0.16, 0.055), darkBone, 0, 0.05, -0.01, ft);
  }
  // Escudo rodela de madera y hierro remachado en el antebrazo izquierdo
  const shG = new THREE.Group(); shG.position.set(0.055, 0.16, 0.04); shG.rotation.set(0, Math.PI * 0.42, 0.18); foreL.add(shG);
  mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.035, 18), M(0x523620, { r: 0.85, nm: TEX.barkN }), 0, 0, 0, shG).rotation.x = Math.PI / 2;
  mesh(new THREE.TorusGeometry(0.26, 0.022, 8, 22), rustIron, 0, 0, 0, shG);
  mesh(new THREE.SphereGeometry(0.065, 10, 8), rustIron, 0, 0, 0.02, shG);

  attachWeapon(Hm, { wtype: 'espada', tier: 1, lvl: 0 });
  addContactShadow(Hm.root, 0.58);
  return Hm;
}

function attachMonsterDetails(Hm, type) {
  if (!Hm.back || !Hm.headS) return;
  if (type === 'goblin') {
    const tuskM = M(0xebe3cc, { r: 0.4 });
    const leather = M(0x472e1c, { r: 0.85, nm: TEX.furN });
    const rust = M(0x5b5550, { m: 0.82, r: 0.48 });
    // Colmillos inferiores, nariz ganchuda y hombrera de saqueador
    for (const s of [-1, 1]) {
      const tk = mesh(new THREE.ConeGeometry(0.012, 0.048, 5), tuskM, s * 0.032, 0.072, 0.112, Hm.headS);
      tk.rotation.x = 0.25; tk.rotation.z = -s * 0.15;
    }
    const strap = mesh(new THREE.BoxGeometry(0.048, 0.34, 0.24), leather, 0, 0.04, 0, Hm.back); strap.rotation.z = 0.55;
    const p = mesh(new THREE.SphereGeometry(0.095, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), rust, -0.20, 0.14, 0, Hm.back);
    p.rotation.z = 0.35;
    mesh(new THREE.ConeGeometry(0.02, 0.10, 5), rust, -0.24, 0.22, 0, Hm.back).rotation.z = 0.45;
  } else if (type === 'brujo') {
    const darkCloth = M(0x301140, { r: 0.85, nm: TEX.furN, ds: true });
    const goldTrim = M(0xc8a042, { m: 0.85, r: 0.3 });
    const glow = M(0xd86cff, { e: 0xc040ff, ei: 2.6, r: 0.15 });
    // Cuello arcano alto con runas y cristales flotantes sobre los hombros
    const collar = mesh(new THREE.CylinderGeometry(0.20, 0.15, 0.16, 14, 1, true, Math.PI * 0.55, Math.PI * 0.9), goldTrim, 0, 0.19, -0.02, Hm.back);
    collar.material.side = THREE.DoubleSide;
    Hm.floatOrbs = Hm.floatOrbs || [];
    for (const s of [-1, 1]) {
      const sp = mesh(new THREE.ConeGeometry(0.035, 0.20, 6), goldTrim, s * 0.17, 0.29, 0.02, Hm.headS); sp.rotation.z = -s * 0.55;
      const orb = mesh(new THREE.OctahedronGeometry(0.055, 0), glow, s * 0.29, 0.24, 0.02, Hm.back, false);
      Hm.floatOrbs.push({ m: orb, baseY: 0.24, ph: s * 1.4 });
    }
    // Faldón oscuro abierto al frente (sin recorte con piernas al caminar)
    if (Hm.hipsS) {
      const backTail = new THREE.PlaneGeometry(0.38, 0.66, 1, 4); backTail.translate(0, -0.33, 0);
      mesh(backTail, darkCloth, 0, 0.01, -0.14, Hm.hipsS).rotation.x = 0.26;
      for (const s of [-1, 1]) {
        const sideTail = new THREE.PlaneGeometry(0.22, 0.58, 1, 4); sideTail.translate(0, -0.29, 0);
        const st = mesh(sideTail, darkCloth, s * 0.19, 0.01, -0.02, Hm.hipsS);
        st.rotation.y = s * Math.PI * 0.45; st.rotation.z = s * 0.24;
      }
    }
  } else if (type === 'rey') {
    const plateM = M(0x1b3763, { m: 0.88, r: 0.24, nm: TEX.rockN, ns: 0.35 });
    const silverM = M(0xc8dcf0, { m: 0.94, r: 0.2 });
    const frostGlow = M(0x88ebff, { e: 0x38d9ff, ei: 2.8, r: 0.15 });
    // Coraza real de placas heladas con corazón de escarcha y hombreras cristalinas
    mesh(new THREE.CylinderGeometry(0.21, 0.175, 0.38, 18), plateM, 0, 0.02, 0.01, Hm.back).scale.set(1.14, 1, 0.82);
    mesh(new THREE.OctahedronGeometry(0.068, 0), frostGlow, 0, 0.08, 0.175, Hm.back, false);
    for (const s of [-1, 1]) {
      const p = new THREE.Group(); p.position.set(s * 0.23, 0.15, 0.01); Hm.back.add(p);
      const dm = mesh(new THREE.SphereGeometry(0.12, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), plateM, 0, 0, 0, p);
      dm.scale.set(1.15, 0.78, 1.08); dm.rotation.z = -s * 0.36;
      mesh(new THREE.ConeGeometry(0.036, 0.26, 5), frostGlow, s * 0.07, 0.14, 0, p, false).rotation.z = -s * 0.45;
      mesh(new THREE.ConeGeometry(0.026, 0.18, 5), silverM, s * 0.02, 0.12, -0.06, p).rotation.z = -s * 0.2;
    }
    // Corona de cristal de escarcha de 7 puntas
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const sp = mesh(new THREE.ConeGeometry(0.024, i % 2 === 0 ? 0.20 : 0.14, 5), i % 2 === 0 ? frostGlow : silverM, Math.cos(a) * 0.125, 0.29, Math.sin(a) * 0.125, Hm.headS, false);
      sp.rotation.z = -Math.cos(a) * 0.25; sp.rotation.x = Math.sin(a) * 0.25;
    }
  }
}

function buildMonster(m) {
  const d = m.d; let Hm;
  switch (m.type) {
    case 'arana': Hm = buildSpider(d); break;
    case 'lobo': case 'yeti': Hm = buildBeast(d, m.type); break;
    case 'golem': Hm = buildGolem(d); break;
    case 'espectro': Hm = buildGhost(d); break;
    case 'esqueleto': Hm = buildSkeleton(d); break;
    case 'goblin':
      Hm = buildChar({ human: true, monster: true, sex: 'm', scale: 0.84, skin: 0x628632, cloth: 0x4d3a27, pants: 0x35281c, ears: true, noHair: true, eyeGlow: 0xffd000, weapon: { wtype: 'espada', tier: 0, lvl: 0 } });
      attachMonsterDetails(Hm, 'goblin');
      break;
    case 'brujo':
      Hm = buildChar({ human: true, monster: true, sex: 'm', cls: 'hechicero', hat: true, hatCol: 0x260c36, skin: 0x998b85, cloth: 0x3c1650, pants: 0x200d2a, noHair: true, eyeGlow: 0xd85cff, cape: 0x2a0f3b, weapon: { wtype: 'baculo', tier: 2, lvl: 0, orb: 0xc05cff } });
      attachMonsterDetails(Hm, 'brujo');
      break;
    case 'rey':
      Hm = buildChar({ human: true, monster: true, sex: 'm', scale: 1.12, skin: 0x9ecbe8, cloth: 0x162d54, pants: 0x10203e, noHair: true, cape: 0x0d264d, eyeGlow: 0x7fdcff, gloves: true, aura: 0x7fdcff, weapon: { wtype: 'espada', tier: 4, lvl: 0, glow: 0x7fdcff } });
      attachMonsterDetails(Hm, 'rey');
      break;
    default: Hm = buildHumanoid({ cloth: d.color });
  }
  const sc = (d.size || 0.8) * MON_SCALE;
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
    if (Hm.orbitRing) Hm.orbitRing.rotation.z += dt * 1.6;
    if (Hm.shards) Hm.shards.forEach(sh => {
      const a = t * 1.8 + sh.ph;
      sh.m.position.set(Math.cos(a) * 0.55, 1.1 + Math.sin(t * 2.5 + sh.ph) * 0.14, Math.sin(a) * 0.55);
      sh.m.rotation.y += dt * 2.4;
    });
  }
  if (m.hitFlash > 0) { if (!Hm.flash) { Hm.flash = true; Hm.mats.forEach(o => { o.m.emissive.setRGB(1, 0.25, 0.2); o.m.emissiveIntensity = 0.9; }); } }
  else if (Hm.flash) { Hm.flash = false; Hm.mats.forEach(o => { o.m.emissive.copy(o.e); o.m.emissiveIntensity = o.i; }); }
}

// ---------------- jugador ----------------
const CLS3 = {
  caballero: { human: true, top: 0x7a2c22, bottom: 0x3e342a },
  hechicero: { human: true, top: 0x2c2a62, bottom: 0x2a2338, tunic: 0.42 },
  arquera: { human: true, top: 0x3c5a2c, bottom: 0x5a4630 }
};
function sigOf(p) {
  const e = p.eq, f = it => it ? `${it.kind}${it.cls || ''}${it.tier}.${it.lvl}.${it.exc ? 1 : 0}` : '-';
  return [p.cls, p.sex || '', f(e.weapon), f(e.helm), f(e.armor), f(e.boots), f(e.wings)].join('|');
}
function buildPlayer(p) {
  const e = p.eq, set9 = e.armor && e.helm && e.boots && Math.min(e.armor.lvl, e.helm.lvl, e.boots.lvl) >= 9;
  const sex = (p.sex === 'm' || p.sex === 'f') ? p.sex : (p.cls === 'arquera' ? 'f' : 'm');
  return buildChar({
    ...CLS3[p.cls], cls: p.cls, sex, armor: e.armor, helm: e.helm, boots: e.boots, gloves: !!e.armor && e.armor.tier >= 2,
    weapon: e.weapon, wings: e.wings, aura: set9 ? 0xffc93c : null
  });
}
const NPC3 = {
  mercader: { human: true, sex: 'f', cls: 'caballero', top: 0xe8dcc0, bottom: 0x5a3a28, dress: true, dressCol: 0x7a3b2e, apron: 0xe9e2cf, hair: 0x5c2c18 },
  alquimista: { human: true, sex: 'm', cls: 'hechicero', hat: true, hatCol: 0x331645, top: 0x3a2350, bottom: 0x2a2030, dress: true, dressCol: 0x3a2350, beard: true, hair: 0xd8d8e6, weapon: { wtype: 'baculo', tier: 3, lvl: 0 } },
  guia: { human: true, sex: 'f', cls: 'arquera', top: 0x2f5f7a, bottom: 0x4a3a2a, cape: 0x1f4f6a, hair: 0xd9b45a }
};


// ---------------- habitantes de la ciudad (decorativos) y guardias ----------------
const TOWNSFOLK = [
  { sex: 'm', top: 0x8a6a3a, bottom: 0x4a3a2a, hair: 0x3a2416, walk: true },
  { sex: 'f', top: 0x6a7a4a, bottom: 0x3a2a20, hair: 0x8a4a22, tunic: 0.32, walk: true },
  { sex: 'm', top: 0x4a5a7a, bottom: 0x3a3a3a, hair: 0x1a1410, hood: 0x5a4a3a, walk: true },
  { sex: 'f', top: 0xd8c8a8, bottom: 0x5a3a2a, dress: true, dressCol: 0x8a2a3a, hair: 0x2a1a10, walk: false },
  { sex: 'm', top: 0x6a2a2a, bottom: 0x2a2a2a, hair: 0x6a4a2a, beard: true, beardCol: 0x5a3a20, walk: true },
  { sex: 'f', top: 0x3a5a3a, bottom: 0x4a3a2a, hair: 0xc8a050, tunic: 0.3, walk: true },
  { sex: 'm', top: 0xb0a080, bottom: 0x5a4a3a, hair: 0x9a9a9a, beard: true, beardCol: 0xb0b0b0, walk: false },
  { sex: 'f', top: 0x7a5a8a, bottom: 0x3a2a30, dress: true, dressCol: 0x3a4a6a, hair: 0x4a2a1a, walk: false }
];
let folk = [];
function attachShield(Hm) {
  const src = ASSETS.props.kite_shield; if (!src || !Hm.foreL) return;
  const sh = src.clone(true), box = new THREE.Box3().setFromObject(sh), sz = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const k = 0.78 / Math.max(sz.x, sz.y, sz.z), g = new THREE.Group();
  sh.position.copy(c).multiplyScalar(-1); g.add(sh); g.scale.setScalar(k);
  // eje del antebrazo (Y del hueso) -> escudo apoyado por fuera del brazo
  g.position.set(0.06, 0.14, 0.02); g.rotation.set(0, Math.PI / 2, 0);
  Hm.foreL.add(g);
}
function spawnTownsfolk(m) {
  // v0.5: la ciudad solo muestra los NPC funcionales (tienda, forja, guía); sin habitantes ni guardias decorativos
  folk = [];
}
function updTownsfolk(dt, t) {
  for (const f of folk) {
    let moving = false;
    if (f.walk) {
      if (f.wait > 0) f.wait -= dt;
      else {
        const dx = f.tgt.x - f.x, dy = f.tgt.y - f.y, d = Math.hypot(dx, dy);
        if (d < 0.15) { f.wait = 2 + Math.random() * 5; f.tgt = f.pick(); }
        else {
          const st = Math.min(d, f.sp * dt), nx = f.x + dx / d * st, ny = f.y + dy / d * st;
          const tile = G.map && G.map.tiles[Math.floor(ny) * G.map.n + Math.floor(nx)];
          if (tile != null && tile < 3) { f.x = nx; f.y = ny; moving = true; turn(f.Hm.root, Math.atan2(dx, dy), dt); }
          else { f.tgt = f.pick(); }
        }
      }
      f.Hm.root.position.set(f.x, H(f.x, f.y), f.y);
    }
    animAny(f.Hm, { moving, run: false, walk: t * 4, atk: 0 }, dt, t);
  }
}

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
  scene.fog = new THREE.Fog(c.fog, c.near, c.far); scene.background = new THREE.Color(c.fog); applyView();
  scene.environment = envFor(theme); scene.environmentIntensity = c.env;
  hemi.color.set(c.hs); hemi.groundColor.set(c.hg); hemi.intensity = c.hi;
  sun.color.set(c.sunC); sun.intensity = c.sunI;
  sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - c.elev), THREE.MathUtils.degToRad(c.azi));
  torch.intensity = c.torch;
  const f = buildTerrain(m);
  buildWater(m);
  buildFlora(m, f);
  houseOccl = [];
  if (theme === 'city') { if (ASSETS.tex.plaster && m.city) houseOccl = buildCity3D(world, m, H).houseGroups || []; else buildCity(m); }
  for (const pt of m.def.portals) buildPortal(pt, m);
  for (const n of (m.def.npcs || [])) {
    const Hm = buildNpcModel(n.id) || buildChar({ ...NPC3[n.id], noHero: true, skin: NPC3[n.id].skin ?? 0xe3b58e });
    Hm.root.position.set(n.x + 0.5, H(n.x + 0.5, n.y + 0.5), n.y + 0.5); Hm.root.rotation.y = 0.8;
    shadowAll(Hm.root); world.add(Hm.root); npcs.push(Hm);
  }
  if (theme === 'city') spawnTownsfolk(m); else folk = [];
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
  if (camS.look && player) {
    // cámara de depuración (pruebas visuales): mira a la mano o al pecho desde un desfase en espacio del cuerpo
    const L = camS.look, tg = new THREE.Vector3(), P = L.hm || player;
    if (L.hand && P.fist) P.fist.hg.getWorldPosition(tg); else { P.root.getWorldPosition(tg); tg.y += L.y ?? 1.0; }
    const off = new THREE.Vector3(...L.off).applyQuaternion(P.root.getWorldQuaternion(new THREE.Quaternion()));
    camera.position.copy(tg).add(off); camera.lookAt(tg);
  }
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
// ---------------- efectos de poderes (v0.5) ----------------
// Luces de efectos en un grupo fijo (no se añaden/quitan luces: evita recompilar todos los shaders)
const FX_LIGHTS = [];
for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffffff, 0, 10, 1.6); l.userData.busy = false; scene.add(l); FX_LIGHTS.push(l); }
function takeLight(col) { const l = FX_LIGHTS.find(x => !x.userData.busy); if (!l) return null; l.userData.busy = true; l.color.set(col); return l; }
function freeLight(l) { if (l) { l.userData.busy = false; l.intensity = 0; } }
const SPARK_TEX = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
function sparkMat(col, size, op = 1) {
  return new THREE.PointsMaterial({ color: col, size, map: SPARK_TEX, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending });
}
// nube de partículas balísticas: init(i) -> [x,y,z, vx,vy,vz]
function burst(parent, n, col, size, init, grav = 0) {
  const pos = new Float32Array(n * 3), p0 = new Float32Array(n * 3), vel = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const v = init(i); for (let k = 0; k < 3; k++) { p0[i * 3 + k] = pos[i * 3 + k] = v[k]; vel[i * 3 + k] = v[k + 3]; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(g, sparkMat(col, size)); pts.frustumCulled = false; pts.userData = { p0, vel, grav };
  parent.add(pts); return pts;
}
function stepBurst(pts, t, op) {
  const a = pts.geometry.attributes.position, { p0, vel, grav } = pts.userData;
  for (let i = 0; i < a.count; i++) {
    a.array[i * 3] = p0[i * 3] + vel[i * 3] * t;
    a.array[i * 3 + 1] = p0[i * 3 + 1] + vel[i * 3 + 1] * t - 0.5 * grav * t * t;
    a.array[i * 3 + 2] = p0[i * 3 + 2] + vel[i * 3 + 2] * t;
  }
  a.needsUpdate = true; if (op != null) pts.material.opacity = op;
}
const rnd = (a, b) => a + Math.random() * (b - a);
function ringFlat(r0, r1, col, op, seg = 48) { const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, seg), glowMat(col, op)); m.rotation.x = -Math.PI / 2; return m; }
function arcFlat(r0, r1, a0, len, col, op) {
  const g = new THREE.RingGeometry(r0, r1, 40, 1, a0, len); g.rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, glowMat(col, op));
}
const ICE_MAT = () => new THREE.MeshPhysicalMaterial({ color: 0xbfeeff, emissive: 0x3fb8ff, emissiveIntensity: 0.6, roughness: 0.08, metalness: 0, transmission: 0.55, thickness: 0.4, transparent: true, opacity: 0.9, ior: 1.31 });

function makeProj(pr) {
  const g = new THREE.Group();
  const col = new THREE.Color(pr.col || 0xffffff);
  if (pr.kind === 'arrow' || pr.kind === 'icearrow' || pr.kind === 'parrow') {
    const L = pr.kind === 'parrow' ? 0.9 : 0.65;
    const s = mesh(new THREE.CylinderGeometry(0.012, 0.012, L, 6), M(pr.kind === 'parrow' ? 0xe8fff0 : 0x8d6e63, { r: 0.7, e: pr.kind === 'parrow' ? col : 0x000000, ei: 1.5 }), 0, 0, 0, g, false); s.rotation.x = Math.PI / 2;
    const tp = pr.kind === 'icearrow'
      ? mesh(new THREE.OctahedronGeometry(0.07, 0), ICE_MAT(), 0, 0, L / 2 + 0.04, g, false)
      : mesh(new THREE.ConeGeometry(0.03, 0.1, 6), M(pr.col, { e: pr.col, ei: 2.5 }), 0, 0, L / 2 + 0.03, g, false);
    tp.rotation.x = Math.PI / 2; if (pr.kind === 'icearrow') tp.scale.set(0.7, 1.6, 0.7);
    const tl = pr.kind === 'parrow' ? 2.2 : pr.glow || pr.kind === 'icearrow' ? 1.3 : 0.9, tw = pr.kind === 'parrow' ? 0.08 : pr.glow ? 0.045 : 0.02;
    const trail = new THREE.Mesh(new THREE.CylinderGeometry(tw, 0.0, tl, 8), glowMat(pr.col, pr.kind === 'parrow' ? 0.8 : 0.55)); trail.rotation.x = Math.PI / 2; trail.position.z = -tl / 2; g.add(trail);
    if (pr.kind !== 'arrow' || pr.glow) { const h = new THREE.Mesh(new THREE.SphereGeometry(pr.kind === 'parrow' ? 0.22 : 0.13, 12, 8), glowMat(pr.col, 0.35)); h.position.z = L / 2; g.add(h); }
    if (pr.kind === 'parrow') { for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.012, 6, 20), glowMat(pr.col, 0.7)); r.position.z = -0.3 - i * 0.4; g.add(r); } }
    if (pr.kind === 'icearrow') g.userData.trail = burst(g, 24, 0xbff6ff, 0.12, i => [rnd(-0.05, 0.05), rnd(-0.05, 0.05), -i * 0.05, rnd(-0.3, 0.3), rnd(-0.3, 0.3), 0]);
  } else if (pr.kind === 'fire') {
    mesh(new THREE.SphereGeometry(0.16, 16, 12), M(0xffd27a, { e: 0xff8a2a, ei: 4 }), 0, 0, 0, g, false);
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), glowMat(pr.col, 0.45)); g.add(h); g.userData.halo = h;
    for (let i = 1; i <= 4; i++) { const t = new THREE.Mesh(new THREE.SphereGeometry(0.22 - i * 0.04, 10, 8), glowMat(i < 2 ? 0xffb347 : pr.col, 0.5 - i * 0.08)); t.position.z = -i * 0.17; g.add(t); }
    g.userData.trail = burst(g, 30, 0xffa040, 0.16, i => [rnd(-0.08, 0.08), rnd(-0.08, 0.08), -rnd(0, 0.8), rnd(-0.4, 0.4), rnd(0, 0.6), -rnd(0.5, 2)]);
    g.userData.light = takeLight(pr.col); g.userData.li = 9;
  } else if (pr.kind === 'wave') {
    const wg = new THREE.CylinderGeometry(0.95, 1.05, 1.0, 32, 1, true, -0.85, 1.7); wg.translate(0, 0.5, -0.6);
    const w1 = new THREE.Mesh(wg, glowMat(pr.col, 0.55)); g.add(w1);
    const w2 = new THREE.Mesh(wg, glowMat(0xffffff, 0.25)); w2.scale.set(0.9, 0.7, 0.9); g.add(w2);
    const r = ringFlat(0.2, 1.05, pr.col, 0.35); r.position.y = 0.04; g.add(r);
    g.userData.w = w1; g.userData.ground = true;
    g.userData.trail = burst(g, 40, pr.col, 0.18, i => [rnd(-0.9, 0.9), rnd(0, 0.9), rnd(0.1, 0.5), rnd(-0.2, 0.2), rnd(0.4, 1.2), rnd(-1.5, -0.5)]);
    g.userData.light = takeLight(pr.col); g.userData.li = 8;
  } else {
    mesh(new THREE.SphereGeometry(0.13, 16, 12), M(pr.col, { e: pr.col, ei: 4 }), 0, 0, 0, g, false);
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), glowMat(pr.col, 0.25)));
  }
  if (g.userData.light) g.userData.onRemove = () => freeLight(g.userData.light);
  return g;
}

function leafGeo() {
  const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.quadraticCurveTo(0.06, 0.05, 0, 0.14); sh.quadraticCurveTo(-0.06, 0.05, 0, 0);
  return new THREE.ShapeGeometry(sh, 4);
}
function makeFx(f) {
  const g = new THREE.Group(), u = g.userData, col = f.col || 0xffffff;
  const L = (i) => { u.light = takeLight(col); u.li = i; };
  switch (f.type) {
    case 'ring': { const r = new THREE.Mesh(new THREE.TorusGeometry(1, 0.07, 8, 48), glowMat(col, 0.9)); r.rotation.x = Math.PI / 2; g.add(r); u.a = r; break; }
    case 'beam': { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 9, 16, 1, true), glowMat(col, 0.6)); b.position.y = 4.5; g.add(b); u.a = b; break; }
    case 'levelup': {
      for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.05, 8, 40), glowMat(0xffd54f, 0.9)); r.rotation.x = Math.PI / 2; g.add(r); }
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 4, 24, 1, true), glowMat(0xffe082, 0.25)); pil.position.y = 2; g.add(pil); u.p = pil;
      u.light = takeLight(0xffd54f); u.li = 20; break;
    }
    case 'slash': {
      const r = f.r, arc = 2.2, inner = new THREE.Group(); g.add(inner); u.sweep = inner;
      const a1 = arcFlat(r * 0.35, r, -Math.PI / 2 - arc / 2, arc, col, 0.55); a1.position.y = 1.0; inner.add(a1);
      const a2 = arcFlat(r * 0.86, r * 1.02, -Math.PI / 2 - arc / 2, arc, 0xffffff, 0.9); a2.position.y = 1.02; inner.add(a2);
      const a3 = arcFlat(r * 0.5, r * 0.9, -Math.PI / 2 - arc / 2, arc, col, 0.3); a3.position.y = 0.75; a3.rotation.z = 0.25; inner.add(a3);
      u.parts = [a1, a2, a3];
      u.sp = burst(g, 36, col, 0.14, i => { const a = rnd(-arc / 2, arc / 2), rr = rnd(r * 0.6, r); return [Math.sin(a) * rr, rnd(0.7, 1.2), Math.cos(a) * rr, Math.sin(a) * 2, rnd(0.5, 2), Math.cos(a) * 2]; }, 4);
      g.rotation.y = dirToRot(f.dir); L(14); break;
    }
    case 'dash': {
      const dx = f.x1 - f.x, dy = f.y1 - f.y, len = Math.max(0.3, Math.hypot(dx, dy));
      const pg = new THREE.PlaneGeometry(1.0, len); pg.rotateX(-Math.PI / 2); pg.translate(0, 0, len / 2);
      const tr = new THREE.Mesh(pg, glowMat(col, 0.5)); tr.position.y = 0.08; g.add(tr);
      const cg = new THREE.CylinderGeometry(0.35, 0.35, len, 16, 1, true); cg.rotateX(Math.PI / 2); cg.translate(0, 0, len / 2);
      const tube = new THREE.Mesh(cg, glowMat(0xffffff, 0.22)); tube.position.y = 1.0; g.add(tube);
      u.parts = [tr, tube];
      u.sp = burst(g, 50, 0xd8c8a8, 0.2, i => [rnd(-0.4, 0.4), 0.1, rnd(0, len), rnd(-1, 1), rnd(0.5, 1.6), rnd(-1, 0.5)], 3);
      g.rotation.y = Math.atan2(dx, dy); u.fixed = true; L(10); break;
    }
    case 'whirl': {
      for (let i = 0; i < 3; i++) { const a = arcFlat(0.5, 1, i * 2.094, 1.5, i ? col : 0xffffff, i ? 0.6 : 0.85); a.position.y = 0.55 + i * 0.22; g.add(a); }
      const t = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 8, 48), glowMat(col, 0.8)); t.rotation.x = Math.PI / 2; t.position.y = 0.9; g.add(t); u.t = t;
      u.sp = burst(g, 50, col, 0.13, i => { const a = rnd(0, 6.28); return [Math.cos(a) * 0.6, rnd(0.5, 1.3), Math.sin(a) * 0.6, Math.cos(a) * f.r * 2.4, rnd(0, 1.5), Math.sin(a) * f.r * 2.4]; }, 3);
      L(12); break;
    }
    case 'quake': {
      const r1 = ringFlat(0.75, 1, col, 0.9); r1.position.y = 0.06; g.add(r1); u.r1 = r1;
      const r2 = ringFlat(0.0, 1, 0xff5a1a, 0.35); r2.position.y = 0.05; g.add(r2); u.r2 = r2;
      for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(new THREE.PlaneGeometry(0.09, f.r * rnd(0.6, 1.0)), glowMat(0xffa040, 0.95)); c.geometry.translate(0, c.geometry.parameters.height / 2, 0); c.rotation.set(-Math.PI / 2, 0, i * 0.698 + rnd(-0.2, 0.2)); c.position.y = 0.07; g.add(c); (u.cracks = u.cracks || []).push(c); }
      const rockM = M(0x6a5a4a, { r: 0.9, nm: TEX.rockN || null });
      u.rocks = [];
      for (let i = 0; i < 14; i++) { const k = mesh(new THREE.DodecahedronGeometry(rnd(0.06, 0.16), 0), rockM, 0, 0, 0, g, false); const a = rnd(0, 6.28), rr = rnd(0.2, f.r * 0.7); u.rocks.push({ k, x: Math.cos(a) * rr, z: Math.sin(a) * rr, vx: Math.cos(a) * rnd(0.5, 2), vz: Math.sin(a) * rnd(0.5, 2), vy: rnd(3, 6), ry: rnd(-8, 8) }); }
      const col2 = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.2, 2.5, 24, 1, true), glowMat(col, 0.35)); col2.position.y = 1.25; g.add(col2); u.col = col2;
      u.sp = burst(g, 70, 0xc8a882, 0.35, i => { const a = rnd(0, 6.28); return [Math.cos(a) * 0.4, 0.15, Math.sin(a) * 0.4, Math.cos(a) * rnd(1, 3.5), rnd(0.3, 1.5), Math.sin(a) * rnd(1, 3.5)]; }, 1);
      u.sp.material.blending = THREE.NormalBlending;
      L(30); break;
    }
    case 'pierce': {
      const len = f.len;
      const cg = new THREE.ConeGeometry(0.28, len, 16, 1, true); cg.rotateX(Math.PI / 2); cg.translate(0, 0, len / 2);
      const cone = new THREE.Mesh(cg, glowMat(col, 0.6)); cone.position.y = 1.1; cone.rotation.y = Math.PI; g.add(cone);
      cone.position.z = len; // la punta va delante
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, len, 8), glowMat(0xffffff, 0.95)); core.rotation.x = Math.PI / 2; core.position.set(0, 1.1, len / 2); g.add(core);
      u.rings = [];
      for (let i = 0; i < 6; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.02, 6, 24), glowMat(col, 0.8)); r.position.set(0, 1.1, (i + 0.5) * len / 6); g.add(r); u.rings.push(r); }
      u.parts = [cone, core];
      u.sp = burst(g, 50, col, 0.12, i => [rnd(-0.1, 0.1), 1.1 + rnd(-0.1, 0.1), rnd(0, len), rnd(-1.2, 1.2), rnd(-1.2, 1.2), rnd(-0.5, 0.5)]);
      g.rotation.y = dirToRot(f.dir); u.fixed = true; L(16); break;
    }
    case 'pillar': {
      const c1 = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 3.6, 24, 1, true), glowMat(col, 0.3)); c1.position.y = 1.8; g.add(c1); u.c1 = c1;
      const r = ringFlat(0.5, 0.95, col, 0.8); r.position.y = 0.05; g.add(r); u.r = r;
      u.sp = burst(g, 60, col, 0.15, i => { const a = rnd(0, 6.28), rr = rnd(0.2, 0.75); return [Math.cos(a) * rr, rnd(0, 0.5), Math.sin(a) * rr, 0, rnd(1.2, 3), 0]; });
      L(14); break;
    }
    case 'shield': {
      const sp = new THREE.Mesh(new THREE.SphereGeometry(1.05, 32, 20), glowMat(col, 0.12)); sp.position.y = 1.0; sp.scale.y = 1.15; g.add(sp); u.a = sp;
      const ic = new THREE.Mesh(new THREE.IcosahedronGeometry(1.08, 1), new THREE.MeshBasicMaterial({ color: col, wireframe: true, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
      ic.position.y = 1.0; ic.scale.y = 1.15; g.add(ic); u.b = ic;
      const r = ringFlat(0.9, 1.08, col, 0.5); r.position.y = 0.05; g.add(r); u.r = r;
      break;
    }
    case 'blast': {
      const fb = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), glowMat(0xffa040, 0.7)); fb.position.y = 0.4; g.add(fb); u.a = fb;
      const core = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), glowMat(0xfff0c0, 0.9)); core.position.y = 0.4; g.add(core); u.c = core;
      const r = ringFlat(0.8, 1, col, 0.8); r.position.y = 0.06; g.add(r); u.r = r;
      u.sp = burst(g, 60, 0xffb050, 0.18, i => { const a = rnd(0, 6.28), e = rnd(0.2, 1.3); return [0, 0.4, 0, Math.cos(a) * rnd(1, 4), rnd(2, 6) * e, Math.sin(a) * rnd(1, 4)]; }, 9);
      L(28); break;
    }
    case 'meteor': {
      const rk = mesh(new THREE.DodecahedronGeometry(0.32, 1), M(0x4a2a1a, { e: 0xff5a10, ei: 1.6, r: 0.8, nm: TEX.rockN || null }), 0, 0, 0, g, false);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 12), glowMat(col, 0.45)); rk.add(h);
      const tg = new THREE.ConeGeometry(0.45, 3.2, 16, 1, true); tg.translate(0, 1.6, 0);
      const tail = new THREE.Mesh(tg, glowMat(0xff8a30, 0.45)); rk.add(tail);
      // la cola apunta hacia arriba-atrás (de donde viene)
      tail.lookAt(new THREE.Vector3(2.5, 8, -2.5)); tail.rotateX(Math.PI / 2);
      u.rk = rk; u.mark = ringFlat(0.2, 1.3, 0xff5a1a, 0.5); u.mark.position.y = 0.05; g.add(u.mark);
      break;
    }
    case 'frost': {
      const im = ICE_MAT(); u.sh = [];
      const n = f.r > 1.5 ? 16 : 7;
      for (let i = 0; i < n; i++) {
        const a = i / n * 6.28 + rnd(-0.2, 0.2), rr = f.r > 1.5 ? rnd(0.2, f.r * 0.85) : rnd(0.1, 0.5), hh = rnd(0.5, 1.3) * (f.r > 1.5 ? 1 : 0.6);
        const c = mesh(new THREE.ConeGeometry(rnd(0.08, 0.17), hh, 5), im, Math.cos(a) * rr, hh / 2, Math.sin(a) * rr, g, false);
        c.rotation.set(rnd(-0.4, 0.4), rnd(0, 6), rnd(-0.4, 0.4)); u.sh.push(c);
      }
      const r = ringFlat(0.1, 1, col, 0.55); r.position.y = 0.05; g.add(r); u.r = r;
      u.sp = burst(g, 50, 0xe0faff, 0.12, i => { const a = rnd(0, 6.28), rr = rnd(0, f.r); return [Math.cos(a) * rr, rnd(0, 0.3), Math.sin(a) * rr, 0, rnd(0.5, 1.8), 0]; });
      L(14); break;
    }
    case 'spirits': {
      u.sp = [];
      for (let i = 0; i < 5; i++) {
        const s = new THREE.Group(); g.add(s);
        mesh(new THREE.SphereGeometry(0.09, 12, 8), M(0xffffff, { e: col, ei: 3 }), 0, 0, 0, s, false);
        s.add(new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), glowMat(col, 0.35)));
        const tail = burst(s, 14, col, 0.16, k => [0, 0, 0, 0, 0, 0]);
        u.sp.push({ s, tail, ph: i * 1.2566, dir: i % 2 ? 1 : -1, hist: [] });
      }
      L(8); break;
    }
    case 'heal': {
      const r = ringFlat(0.4, 0.9, col, 0.7); r.position.y = 0.05; g.add(r); u.r = r;
      const lm = new THREE.MeshBasicMaterial({ color: 0x8dff7a, side: THREE.DoubleSide, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
      const lg = leafGeo(); u.leaves = [];
      for (let i = 0; i < 18; i++) { const l = new THREE.Mesh(lg, lm); g.add(l); u.leaves.push({ l, a: rnd(0, 6.28), r: rnd(0.35, 0.8), sp: rnd(1.5, 3), y0: rnd(-0.4, 0.2) }); }
      u.sp = burst(g, 40, col, 0.14, i => { const a = rnd(0, 6.28); return [Math.cos(a) * 0.5, rnd(0, 1.5), Math.sin(a) * 0.5, 0, rnd(0.6, 1.6), 0]; });
      L(12); break;
    }
    case 'rain': {
      const r = ringFlat(f.r * 0.92, f.r, col, 0.7); r.position.y = 0.06; g.add(r); u.r = r;
      const d = ringFlat(0, f.r, col, 0.12); d.position.y = 0.05; g.add(d); u.d = d;
      const am = M(0xfff8e0, { e: col, ei: 2 }), ag = new THREE.CylinderGeometry(0.015, 0.015, 0.7, 5);
      const tg = new THREE.CylinderGeometry(0.03, 0, 1.2, 6); tg.translate(0, 0.9, 0);
      const tm = glowMat(col, 0.5);
      u.ar = [];
      for (let i = 0; i < 34; i++) {
        const a = rnd(0, 6.28), rr = Math.sqrt(Math.random()) * f.r * 0.95, m = new THREE.Mesh(ag, am); m.add(new THREE.Mesh(tg, tm));
        m.rotation.z = 0.25; g.add(m); u.ar.push({ m, x: Math.cos(a) * rr, z: Math.sin(a) * rr, t0: rnd(0, 1.0) });
      }
      L(8); break;
    }
  }
  if (u.light) g.userData.onRemove = () => freeLight(u.light);
  return g;
}
function updFx(o, f) {
  const k = clamp(f.t / f.life, 0, 1), u = o.userData, t = f.t;
  if (f.follow) { const p = G.p; f.x = p.x; f.y = p.y; }
  if (!u.fixed || !u.placed) { o.position.set(f.x, H(f.x, f.y), f.y); u.placed = true; }
  if (u.light) { u.light.position.set(o.position.x, o.position.y + 1.2, o.position.z); u.light.intensity = u.li * Math.max(0, 1 - k) * (f.type === 'shield' || f.type === 'spirits' ? 0.6 : 1); }
  switch (f.type) {
    case 'ring': o.position.y += 0.6; u.a.scale.setScalar(Math.max(0.01, f.r * k)); u.a.material.opacity = 1 - k; break;
    case 'beam': u.a.material.opacity = 0.6 * (1 - k); break;
    case 'levelup': {
      o.children.slice(0, 3).forEach((r, i) => { const kk = (k * 1.5 + i * 0.2) % 1; r.position.y = kk * 2.6; r.material.opacity = 1 - kk; });
      u.p.material.opacity = 0.3 * (1 - k); break;
    }
    case 'slash': {
      u.sweep.rotation.y = -0.9 + k * 1.8; const sc = 0.7 + k * 0.4; u.sweep.scale.set(sc, 1, sc);
      u.parts.forEach((m, i) => m.material.opacity = (i === 1 ? 0.95 : 0.55) * (1 - k * k));
      stepBurst(u.sp, t, 1 - k); break;
    }
    case 'dash': u.parts[0].material.opacity = 0.5 * (1 - k); u.parts[1].material.opacity = 0.25 * (1 - k); stepBurst(u.sp, t, 0.8 * (1 - k)); break;
    case 'whirl': {
      o.rotation.y = -t * 16; const sc = f.r * (0.5 + k * 0.6);
      o.children.forEach(c => { if (c.isMesh) { c.scale.set(sc, sc, sc); c.material.opacity = (c === u.t ? 0.8 : 0.6) * (1 - k); } });
      u.sp.scale.setScalar(1 / Math.max(0.01, 1)); stepBurst(u.sp, t, 1 - k); break;
    }
    case 'quake': {
      u.r1.scale.setScalar(f.r * (0.2 + k * 0.9)); u.r1.material.opacity = 0.9 * (1 - k);
      u.r2.scale.setScalar(f.r * Math.min(1, k * 4)); u.r2.material.opacity = 0.35 * (1 - k);
      u.cracks.forEach(c => { c.scale.y = Math.min(1, k * 5); c.material.opacity = 0.95 * (1 - k); });
      u.rocks.forEach(r => { r.k.position.set(r.x + r.vx * t, Math.max(0.05, r.vy * t - 4.9 * t * t), r.z + r.vz * t); r.k.rotation.x += r.ry * 0.016; });
      u.col.material.opacity = 0.4 * Math.max(0, 1 - k * 3); u.col.scale.set(1 + k, 1 + k * 0.3, 1 + k);
      stepBurst(u.sp, t, 0.7 * (1 - k)); break;
    }
    case 'pierce': {
      const fl = 0.75 + Math.sin(t * 60) * 0.25;
      u.parts[0].material.opacity = 0.6 * (1 - k) * fl; u.parts[1].material.opacity = (1 - k);
      u.rings.forEach((r, i) => { r.scale.setScalar(1 + k * 2 + i * 0.1); r.material.opacity = 0.8 * (1 - k); });
      stepBurst(u.sp, t, 1 - k); break;
    }
    case 'pillar': u.c1.material.opacity = 0.32 * (1 - k); u.c1.rotation.y += 0.05; u.r.scale.setScalar(1 + k); u.r.material.opacity = 0.8 * (1 - k); stepBurst(u.sp, t, 1 - k); break;
    case 'shield': {
      const fade = Math.min(1, t * 3, (f.life - t) * 0.5), act = G.p.buffs && G.p.buffs.egida > 0 ? 1 : 0;
      const pulse = 1 + Math.sin(t * 4) * 0.03;
      u.a.material.opacity = 0.12 * fade * act; u.b.material.opacity = 0.35 * fade * act; u.r.material.opacity = 0.5 * fade * act;
      u.b.rotation.y = t * 0.6; u.a.scale.set(pulse, pulse * 1.15, pulse); break;
    }
    case 'blast': {
      const e = 1 - Math.pow(1 - k, 3), sc = f.r * (0.3 + e * 0.8);
      u.a.scale.set(sc, sc * 0.7, sc); u.a.material.opacity = 0.7 * (1 - k);
      u.c.scale.setScalar(sc * 0.5 * (1 - k)); u.c.material.opacity = 0.9 * (1 - k);
      u.r.scale.setScalar(f.r * (0.4 + e)); u.r.material.opacity = 0.8 * (1 - k);
      stepBurst(u.sp, t, 1 - k); break;
    }
    case 'meteor': {
      if (t < 0) { o.visible = false; break; }
      o.visible = true;
      const kk = clamp(t / f.life, 0, 1);
      u.rk.position.set(2.5 * (1 - kk), 0.3 + 8 * (1 - kk), -2.5 * (1 - kk)); u.rk.rotation.x += 0.2; u.rk.rotation.z += 0.13;
      u.mark.material.opacity = 0.2 + kk * 0.6; u.mark.scale.setScalar(1.4 - kk * 0.5);
      if (u.light) u.light.intensity = 10 * kk;
      break;
    }
    case 'frost': {
      const g = Math.min(1, k * 6), sh = k > 0.75 ? 1 - (k - 0.75) * 4 : 1;
      u.sh.forEach(c => c.scale.setScalar(Math.max(0.01, g * sh)));
      u.r.scale.setScalar(f.r * Math.min(1, k * 3)); u.r.material.opacity = 0.55 * (1 - k);
      stepBurst(u.sp, t, 1 - k); break;
    }
    case 'spirits': {
      const fade = Math.min(1, t * 2, (f.life - t) * 2);
      u.sp.forEach((s, i) => {
        const a = s.ph + t * 2.6 * s.dir, rr = f.r * (0.55 + 0.25 * Math.sin(t * 1.3 + i));
        s.s.position.set(Math.cos(a) * rr, 1.0 + Math.sin(t * 3 + i) * 0.35, Math.sin(a) * rr);
        s.s.children.forEach(c => { if (c.material && !c.isPoints) c.material.opacity = (c.material.blending === THREE.AdditiveBlending ? 0.35 : 1) * fade; });
        // estela: posiciones anteriores en el espacio local de la esfera
        const pos = s.tail.geometry.attributes.position;
        for (let j = 0; j < pos.count; j++) {
          const aj = a - s.dir * j * 0.07, rj = rr;
          const wx = Math.cos(aj) * rj, wz = Math.sin(aj) * rj, wy = 1.0 + Math.sin((t - j * 0.03) * 3 + i) * 0.35;
          pos.setXYZ(j, wx - s.s.position.x, wy - s.s.position.y, wz - s.s.position.z);
        }
        pos.needsUpdate = true; s.tail.material.opacity = 0.6 * fade;
      });
      break;
    }
    case 'heal': {
      u.r.scale.setScalar(1 + k * 0.6); u.r.material.opacity = 0.7 * (1 - k);
      u.leaves.forEach(L => { const a = L.a + t * L.sp; L.l.position.set(Math.cos(a) * L.r * (1 - k * 0.3), L.y0 + t * 1.6, Math.sin(a) * L.r * (1 - k * 0.3)); L.l.rotation.set(t * 3, a, t * 2); L.l.material.opacity = 0.9 * (1 - k); });
      stepBurst(u.sp, t, 1 - k); break;
    }
    case 'rain': {
      u.r.material.opacity = 0.7 * (1 - k * k); u.d.material.opacity = 0.14 * (1 - k);
      u.ar.forEach(a => {
        const tt = (t - a.t0 * 0.6) * 1.6; // ciclos de caída
        const ph = tt - Math.floor(tt); const vis = tt >= 0 && t < f.life - 0.15;
        a.m.visible = vis; if (!vis) return;
        a.m.position.set(a.x - 0.25 * (1 - ph) * 3, 0.35 + (1 - ph) * 7, a.z);
      });
      break;
    }
  }
}
// ---------------- mascota: lobo espectral (poder de invocación de la Arquera) ----------------
let petHm = null;
function buildSpiritWolf() {
  const d = (typeof MONSTERS !== 'undefined' && MONSTERS.lobo) || { size: 0.75, speed: 2.2 };
  const Hm = buildBeast(d, 'lobo');
  const ghost = new THREE.MeshStandardMaterial({ color: 0x8fd8ff, emissive: 0x2aa8ff, emissiveIntensity: 1.0, roughness: 0.35, metalness: 0,
    transparent: true, opacity: 0.85 });
  const eyes = new THREE.MeshBasicMaterial({ color: 0xe8fbff });
  Hm.root.traverse(c => { if (c.isMesh) { c.material = (c.geometry.boundingSphere || (c.geometry.computeBoundingSphere(), c.geometry.boundingSphere)).radius < 0.035 ? eyes : ghost; c.castShadow = false; } });
  Hm.root.scale.setScalar((d.size || 0.75) * MON_SCALE * 1.15);
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.62, 40), glowMat(0x4fb8ff, 0.3)); halo.rotation.x = -Math.PI / 2; halo.position.y = 0.04; Hm.root.add(halo); Hm.halo = halo;
  Hm.trail = burst(Hm.root, 26, 0x9fe8ff, 0.08, () => [rnd(-0.4, 0.4), rnd(0.1, 0.9), rnd(-0.6, 0.3), rnd(-0.1, 0.1), rnd(0.3, 0.7), rnd(-0.5, -0.2)]);
  Hm.light = new THREE.PointLight(0x7fdcff, 2.2, 5, 1.6); Hm.light.position.y = 0.8; Hm.root.add(Hm.light);
  Hm.ghost = ghost; Hm.walk = 0;
  return Hm;
}
function updPet(dt) {
  const pet = G.pet;
  if (!pet) { if (petHm) { scene.remove(petHm.root); disposeTree(petHm.root); petHm = null; } return; }
  if (!petHm) { petHm = buildSpiritWolf(); scene.add(petHm.root); petHm.root.rotation.y = dirToRot(pet.dir || 0); }
  petHm.root.position.set(pet.x, H(pet.x, pet.y), pet.y);
  turn(petHm.root, dirToRot(pet.dir || 0), dt);
  const fadeIn = Math.min(1, (pet.born || 0) / 0.6), fadeOut = Math.min(1, (pet.t || 0) / 1.2), a = fadeIn * fadeOut;
  petHm.ghost.opacity = 0.85 * a; petHm.ghost.emissiveIntensity = 0.9 + Math.sin(T * 5) * 0.25 + (pet.bite > 0 ? 1.2 : 0);
  petHm.light.intensity = 2.2 * a; petHm.halo.rotation.z += dt * 1.5; petHm.halo.material.opacity = 0.35 * a;
  stepBurst(petHm.trail, (T * 0.9) % 1, 0.7 * a);
  animMonster(petHm, { moving: pet.moving, d: { speed: 2.6 }, aggro: !!pet.target, atkCd: pet.bite > 0 ? 1.2 - pet.bite : 0, id: 7, hitFlash: 0 }, dt, T);
}

function syncMap(map, list, make, upd, keyOf) {
  const seen = new Set();
  for (const o of list) {
    const k = keyOf(o); seen.add(k);
    let e = map.get(k);
    if (!e) { e = make(o); map.set(k, e); scene.add(e.root || e); }
    upd(e, o);
  }
  for (const [k, e] of map) if (!seen.has(k)) { const r = e.root || e; if (r.userData && r.userData.onRemove) r.userData.onRemove(); scene.remove(r); disposeTree(r); map.delete(k); }
}

// ---------------- frame ----------------
let T = 0;
function render(dt) {
  if (!cur || !G.p || !G.map) return;
  if (cur !== G.map) buildMap(G.map);
  T += dt; WIND.value = T; const p = G.p;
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
  updTownsfolk(dt, T);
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
  updPet(dt);
  // objetos en el suelo
  syncMap(ents.drop, G.drops, makeDrop, (o, d) => {
    const pop = Math.min(1, d.t / 0.35), hop = Math.sin(pop * Math.PI) * 0.6;
    o.position.set(d.x, H(d.x, d.y) + hop, d.y);
    if (o.userData.spin) { o.userData.spin.rotation.y += dt * 2; o.userData.spin.position.y = 0.35 + Math.sin(T * 3 + d.id) * 0.06; }
  }, d => d.id);
  syncMap(ents.proj, G.proj, makeProj, (o, pr) => {
    o.position.set(pr.x, H(pr.x, pr.y) + (o.userData.ground ? 0 : 1.2), pr.y);
    if (pr.a != null) o.rotation.y = dirToRot(pr.a);
    const u = o.userData;
    if (u.light) { u.light.position.set(o.position.x, o.position.y + 0.6, o.position.z); u.light.intensity = u.li; }
    if (u.halo) u.halo.scale.setScalar(0.85 + Math.sin(T * 40) * 0.15);
    if (u.trail) { u.tt = (u.tt || 0) + dt; stepBurst(u.trail, u.tt % 0.5, 0.8); }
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
  if (QUAL.post) composer.render(); else renderer.render(scene, camera);
  fpsTick();
}

function afterDraw(cb) {
  const gl = renderer.getContext();
  if (!gl || !gl.fenceSync) { setTimeout(cb, 80); return; }
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  const poll = () => {
    const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
    if (st === gl.UNSIGNALED) setTimeout(poll, 5);
    else { if (sync) gl.deleteSync(sync); setTimeout(cb, 80); }
  };
  setTimeout(poll, 5);
}

// contador de FPS (opcional)
const FPS = { n: 0, t0: performance.now(), el: null };
function fpsTick() {
  if (!QUAL.fps) return;
  FPS.n++; const now = performance.now();
  if (now - FPS.t0 >= 500) {
    FPS.el = FPS.el || document.getElementById('fps');
    if (FPS.el) { const f = FPS.n * 1000 / (now - FPS.t0); FPS.el.textContent = (f < 10 ? f.toFixed(1) : Math.round(f)) + ' FPS · ' + Math.round(renderer.getPixelRatio() * innerWidth) + '×' + Math.round(renderer.getPixelRatio() * innerHeight); }
    FPS.n = 0; FPS.t0 = now;
  }
}

// ---------------- vista previa 3D del personaje en el menú ----------------
const PV = { r: null, scene: null, cam: null, Hm: null, sel: '', yaw: 0.5, drag: null, idleT: 0, last: performance.now(), bound: null };
function previewSetup(cv) {
  PV.r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  PV.r.outputColorSpace = THREE.SRGBColorSpace; PV.r.toneMapping = THREE.ACESFilmicToneMapping; PV.r.toneMappingExposure = 1.1;
  PV.r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  PV.scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(PV.r); PV.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; PV.scene.environmentIntensity = 0.75; pm.dispose();
  PV.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3024, 0.9));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.6); key.position.set(2.5, 4, 3.5); PV.scene.add(key);
  const rim = new THREE.DirectionalLight(0x8fc0ff, 1.4); rim.position.set(-3, 2.5, -3); PV.scene.add(rim);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.95, 48), new THREE.MeshStandardMaterial({ color: 0x2a3a30, roughness: 0.9, transparent: true, opacity: 0.85 }));
  disc.rotation.x = -Math.PI / 2; PV.scene.add(disc);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 0.97, 64), new THREE.MeshBasicMaterial({ color: 0xffcc80, transparent: true, opacity: 0.55 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.003; PV.scene.add(ring);
  PV.cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  if (!PV.bound) {
    PV.bound = true;
    cv.style.touchAction = 'none'; cv.style.cursor = 'grab';
    cv.addEventListener('pointerdown', e => { PV.drag = { x: e.clientX, yaw: PV.yaw }; PV.idleT = 0; cv.setPointerCapture(e.pointerId); cv.style.cursor = 'grabbing'; });
    cv.addEventListener('pointermove', e => { if (PV.drag) { PV.yaw = PV.drag.yaw + (e.clientX - PV.drag.x) * 0.012; PV.idleT = 0; } });
    const up = () => { PV.drag = null; cv.style.cursor = 'grab'; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  }
}
function previewDispose() {
  if (PV.Hm) { PV.scene.remove(PV.Hm.root); PV.Hm = null; }
  if (PV.r) { PV.r.dispose(); PV.r.forceContextLoss(); PV.r = null; }
  PV.sel = '';
}
function previewLoop() {
  const now = performance.now(), dt = Math.min(0.05, (now - PV.last) / 1000); PV.last = now;
  const cv = document.getElementById('preview3d'), menu = document.getElementById('menu');
  const show = cv && menu && !menu.classList.contains('hidden') && cv.offsetWidth > 20;
  if (!show) { if (PV.r) previewDispose(); setTimeout(previewLoop, 250); return; }
  if (!PV.r) previewSetup(cv);
  const sel = window.__menuSel || { cls: 'caballero', sex: 'm' }, key = sel.cls + '|' + sel.sex;
  if (key !== PV.sel && CLASSES[sel.cls]) {
    if (PV.Hm) { PV.scene.remove(PV.Hm.root); }
    const wt = { caballero: 'espada', hechicero: 'baculo', arquera: 'arco' }[sel.cls];
    PV.Hm = buildChar({ ...CLS3[sel.cls], cls: sel.cls, sex: sel.sex, weapon: { wtype: wt, tier: 1, lvl: 0 } });
    PV.Hm.root.traverse(c => { if (c.isMesh) c.castShadow = false; });
    PV.scene.add(PV.Hm.root); PV.sel = key; PV.idleT = 0; PV.yaw = 0.35;
  }
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * PV.r.getPixelRatio()) || cv.height !== Math.round(h * PV.r.getPixelRatio())) { PV.r.setSize(w, h, false); PV.cam.aspect = w / h; PV.cam.updateProjectionMatrix(); }
  PV.idleT += dt; if (!PV.drag && PV.idleT > 2.5) PV.yaw += dt * 0.45;
  if (PV.Hm) { PV.Hm.root.rotation.y = PV.yaw; animAny(PV.Hm, { moving: false, walk: 0, atk: 0 }, dt, now / 1000); }
  const fitH = 2.25, d = fitH / 2 / Math.tan(THREE.MathUtils.degToRad(PV.cam.fov / 2)) * Math.max(1, 0.75 / PV.cam.aspect);
  PV.cam.position.set(0, 1.05, d); PV.cam.lookAt(0, 0.98, 0);
  PV.r.render(PV.scene, PV.cam);
  requestAnimationFrame(previewLoop);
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
  buildMap, render, project, unproject, height: H, isSoftwareGl, afterDraw,
  yaw: () => camS.yaw,
  zoom(d) { camS.dist = clamp(camS.dist + d, 6, 24); },
  rotate(d) { camS.yaw += d; }
};
R3api.GRIP = GRIP; R3api.MODELS = MODELS; R3api.HERO_POSE = HERO_POSE; R3api.proceduralIdle = proceduralIdle; R3api.buildChar = buildChar; R3api.animAny = animAny; R3api.PV = PV; R3api.dbg = () => ({ petHm, player });
R3api.applyOptions = applyOptions; R3api.qual = QUAL; R3api.QUAL_PRESETS = QUAL_PRESETS;
R3api.cam = camS; R3api.ASSETS = ASSETS; R3api.THREE = THREE; R3api.renderer = renderer; R3api.scene = scene;
Promise.all([
  loadModels().catch(e => console.error('modelos', e)),
  loadAllAssets().then(onAssetsReady).catch(e => console.error('recursos', e))
]).finally(() => {
  window.R3 = R3api;
  // opciones guardadas (si las hay) o calidad por defecto según la GPU
  const saved = window.GameOpts ? window.GameOpts.load() : null;
  applyOptions(saved || {});
  if (window.GameOpts) window.GameOpts.attach(QUAL, QUAL_PRESETS);
  previewLoop();
  const ld = document.getElementById('loading'); if (ld) ld.classList.add('hidden');
});
