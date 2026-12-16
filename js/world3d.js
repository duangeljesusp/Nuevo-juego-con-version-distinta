// ============================================================
//  Alas de Eternia - mundo realista: materiales PBR (Poly Haven), terreno con mezcla
//  de texturas, ciudad amurallada procedural, árboles con hojas, césped y props CC0.
//  Coordenadas: tile (x, y) -> Three (X = x, Z = y). 1 tile = 1 metro.
// ============================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ASSETS } from './assets3d.js';

// ---------------- materiales PBR compartidos ----------------
const MATC = new Map();
export const WIND = { value: 0 };
export function keep(m) { m.userData.keep = true; return m; }
export function ptex(name, nor) { return ASSETS.tex[nor ? name + 'N' : name] || null; }
// UV en metros: la textura se repite cada `size` metros
export function pbr(name, color = 0xffffff, o = {}) {
  const key = name + '|' + color + '|' + JSON.stringify(o);
  if (MATC.has(key)) return MATC.get(key);
  const size = o.size ?? 2, map = ptex(name), nm = ptex(name, true);
  const tex = t => { if (!t) return null; const c = t.clone(); c.repeat.set(1 / size, 1 / size); c.needsUpdate = true; return c; };
  const m = new THREE.MeshStandardMaterial({
    color, roughness: o.r ?? 0.86, metalness: o.m ?? 0, map: tex(map), normalMap: tex(nm),
    side: o.ds ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: o.env ?? 0.75,
    emissive: o.e ?? 0x000000, emissiveIntensity: o.ei ?? 1
  });
  const ns = o.ns ?? 1; m.normalScale.set(ns, -ns); // texturas sin flipY: invertir verde del normal map
  keep(m); MATC.set(key, m); return m;
}
export function plain(color, o = {}) {
  const key = 'plain|' + color + '|' + JSON.stringify(o);
  if (MATC.has(key)) return MATC.get(key);
  const m = keep(new THREE.MeshStandardMaterial({
    color, roughness: o.r ?? 0.8, metalness: o.m ?? 0, emissive: o.e ?? 0x000000, emissiveIntensity: o.ei ?? 1,
    transparent: !!o.t, opacity: o.op ?? 1, side: o.ds ? THREE.DoubleSide : THREE.FrontSide, envMapIntensity: o.env ?? 0.9
  }));
  MATC.set(key, m); return m;
}

// Caja con UV en metros (para texturas que se repiten a escala real)
export function boxW(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1]); }
  return g;
}
function cylW(rt, rb, h, seg = 16, open = false) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), uv = g.attributes.uv;
  const circ = Math.PI * (rt + rb), pos = g.attributes.position, nor = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(nor.getY(i)) > 0.99) uv.setXY(i, pos.getX(i), pos.getZ(i)); // tapas: UV planar en metros
    else uv.setXY(i, uv.getX(i) * circ, uv.getY(i) * h);
  }
  return g;
}

// Agrupa geometría por material y la funde en una malla por material (pocas llamadas de dibujo)
const _o = new THREE.Object3D(), _m4 = new THREE.Matrix4();
export class Batch {
  constructor() { this.g = new Map(); this.frame = new THREE.Matrix4(); }
  setFrame(x, y, z, ry = 0) { _o.position.set(x, y, z); _o.rotation.set(0, ry, 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); this.frame.copy(_o.matrix); }
  add(mat, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    _o.position.set(x, y, z); _o.rotation.set(rx, ry, rz); _o.scale.set(sx, sy, sz); _o.updateMatrix();
    _m4.multiplyMatrices(this.frame, _o.matrix); g.applyMatrix4(_m4);
    if (!this.g.has(mat)) this.g.set(mat, []);
    this.g.get(mat).push(g); geo.dispose && geo !== g && !geo.userData.shared && geo.dispose();
    return g;
  }
  build(parent, shadow = true) {
    const out = [];
    for (const [mat, list] of this.g) {
      const merged = mergeGeometries(list, false); list.forEach(x => x.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, mat); m.castShadow = shadow && !mat.transparent; m.receiveShadow = true;
      parent.add(m); out.push(m);
    }
    this.g.clear(); return out;
  }
}

// Reparte instancias en bloques de `size` metros: así el recorte por frustum (cámara y sombra) descarta lo lejano
export function chunks(list, size = 14) {
  const m = new Map();
  for (const t of list) { const k = Math.floor(t.x / size) + ',' + Math.floor(t.z / size); if (!m.has(k)) m.set(k, []); m.get(k).push(t); }
  return [...m.values()];
}

// ---------------- props CC0 instanciados ----------------
export function instProp(world, name, list, o = {}) {
  const src = ASSETS.props[name]; if (!src || !list.length) return [];
  src.updateMatrixWorld(true);
  const res = [];
  if (!o.noChunk && list.length > 24) { for (const sub of chunks(list, 16)) res.push(...instProp(world, name, sub, { ...o, noChunk: true })); return res; }
  src.traverse(c => {
    if (!c.isMesh) return;
    const im = new THREE.InstancedMesh(c.geometry, c.material, list.length);
    list.forEach((t, i) => {
      _o.position.set(t.x, t.y, t.z); _o.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0); _o.scale.setScalar((t.s || 1) * (o.s || 1)); _o.updateMatrix();
      _m4.multiplyMatrices(_o.matrix, c.matrixWorld); im.setMatrixAt(i, _m4);
    });
    im.castShadow = o.shadow !== false; im.receiveShadow = true; im.userData.shared = true;
    if (o.tint) { c.material = c.material.clone(); }
    world.add(im); res.push(im);
  });
  return res;
}
export function propSize(name) {
  const src = ASSETS.props[name]; if (!src) return null;
  return new THREE.Box3().setFromObject(src).getSize(new THREE.Vector3());
}

// ---------------- texturas procedurales de follaje ----------------
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rng(seed) { return mulberry32(seed); }
let LEAF = null, NEEDLE = null, BLADE = null;
function leafTex() {
  if (LEAF) return LEAF;
  const c = canvas(512, 512), g = c.getContext('2d'), r = rng(77);
  for (let i = 0; i < 420; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 215, x = 256 + Math.cos(a) * d, y = 256 + Math.sin(a) * d;
    const L = 22 + r() * 20, W = L * (0.36 + r() * 0.12), ang = r() * Math.PI * 2;
    const hue = 78 + r() * 40, sat = 38 + r() * 30, lig = 16 + r() * 26 + (1 - d / 215) * 4;
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = `hsl(${hue},${sat}%,${lig}%)`;
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(W, L * 0.45, 0, L); g.quadraticCurveTo(-W, L * 0.45, 0, 0); g.fill();
    g.strokeStyle = `hsla(${hue},${sat}%,${lig + 14}%,0.55)`; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(0, 1); g.lineTo(0, L * 0.92); g.stroke();
    g.restore();
  }
  LEAF = new THREE.CanvasTexture(c); LEAF.colorSpace = THREE.SRGBColorSpace; LEAF.anisotropy = 4;
  return LEAF;
}
function needleTex() {
  if (NEEDLE) return NEEDLE;
  const c = canvas(256, 512), g = c.getContext('2d'), r = rng(91);
  g.lineCap = 'round';
  // rama central con agujas a ambos lados, cae hacia la punta (v=1)
  for (let b = 0; b < 3; b++) {
    const bx = 128 + (b - 1) * 60;
    g.strokeStyle = '#3b2a1c'; g.lineWidth = 3; g.beginPath(); g.moveTo(128, 0); g.lineTo(bx, 500); g.stroke();
    for (let i = 0; i < 160; i++) {
      const t = r(), x0 = 128 + (bx - 128) * t, y0 = t * 500, s = r() < 0.5 ? -1 : 1, L = 22 + r() * 26 * (1 - t * 0.5);
      g.strokeStyle = `hsl(${120 + r() * 30},${30 + r() * 25}%,${12 + r() * 20}%)`; g.lineWidth = 1.6 + r();
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + s * L, y0 + L * 0.55); g.stroke();
    }
  }
  NEEDLE = new THREE.CanvasTexture(c); NEEDLE.colorSpace = THREE.SRGBColorSpace; NEEDLE.anisotropy = 4;
  return NEEDLE;
}
function bladeTex() {
  if (BLADE) return BLADE;
  const c = canvas(256, 256), g = c.getContext('2d'), r = rng(13);
  for (let i = 0; i < 70; i++) {
    const x = 10 + r() * 236, h = 120 + r() * 130, bend = (r() - 0.5) * 60, w = 3 + r() * 4;
    const grd = g.createLinearGradient(0, 256, 0, 256 - h);
    const hue = 70 + r() * 35;
    grd.addColorStop(0, `hsl(${hue},45%,14%)`); grd.addColorStop(1, `hsl(${hue + 5},${45 + r() * 20}%,${38 + r() * 18}%)`);
    g.fillStyle = grd; g.beginPath(); g.moveTo(x - w, 256); g.quadraticCurveTo(x + bend * 0.4, 256 - h * 0.5, x + bend, 256 - h);
    g.quadraticCurveTo(x + bend * 0.4 + 1, 256 - h * 0.5, x + w, 256); g.fill();
  }
  BLADE = new THREE.CanvasTexture(c); BLADE.colorSpace = THREE.SRGBColorSpace;
  return BLADE;
}
// Viento en el vertex shader (copas y césped); `amp` escala con la altura local
function addWind(mat, amp, grass) {
  mat.onBeforeCompile = sh => {
    sh.uniforms.uWind = WIND;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 ip = vec3(0.0);
        #ifdef USE_INSTANCING
          ip = instanceMatrix[3].xyz;
        #endif
        float k = ${grass ? 'uv.y' : 'max(position.y - 1.2, 0.0) * 0.35'};
        float ph = uWind * 1.7 + ip.x * 0.37 + ip.z * 0.29;
        transformed.x += sin(ph + position.y * 0.8) * ${amp.toFixed(3)} * k;
        transformed.z += cos(ph * 0.83 + position.x) * ${(amp * 0.7).toFixed(3)} * k;
      }`);
  };
  mat.customProgramCacheKey = () => 'wind' + amp + (grass ? 'g' : 't');
  return mat;
}
function depthMat(map) {
  return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5, side: THREE.DoubleSide });
}

// ---------------- árboles ----------------
// Normales "esféricas" en las tarjetas de hojas: la copa se ilumina como un volumen suave
function sphereNormals(g, cx, cy, cz, k = 0.75) {
  const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), f = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) - cx, p.getY(i) - cy, p.getZ(i) - cz).normalize();
    f.set(n.getX(i), n.getY(i), n.getZ(i));
    v.multiplyScalar(k).addScaledVector(f, 1 - k).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
}
function branch(list, x0, y0, z0, x1, y1, z1, r0, r1) {
  const L = Math.hypot(x1 - x0, y1 - y0, z1 - z0), g = cylW(r1, r0, L, 7, true);
  g.translate(0, L / 2, 0);
  const dir = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  g.translate(x0, y0, z0); list.push(g.toNonIndexed());
}
function cardsAround(list, cx, cy, cz, rad, count, size, r, crown) {
  for (let i = 0; i < count; i++) {
    const g = new THREE.PlaneGeometry(size, size);
    g.rotateX(r() * Math.PI); g.rotateY(r() * Math.PI * 2); g.rotateZ((r() - 0.5) * 0.8);
    const a = r() * Math.PI * 2, b = Math.acos(2 * r() - 1), d = Math.cbrt(r()) * rad;
    g.translate(cx + Math.sin(b) * Math.cos(a) * d, cy + Math.cos(b) * d * 0.75, cz + Math.sin(b) * Math.sin(a) * d);
    sphereNormals(g, crown.x, crown.y, crown.z);
    list.push(g.toNonIndexed());
  }
}
function broadleafGeo(seed) {
  const r = rng(seed), wood = [], leaves = [];
  const h = 2.5 + r() * 0.9, lean = (r() - 0.5) * 0.25;
  branch(wood, 0, -0.2, 0, lean, h, 0, 0.21, 0.12);
  const crown = new THREE.Vector3(lean, h + 0.9, 0), ends = [[lean, h + 1.3, 0]];
  const nb = 4 + Math.floor(r() * 3);
  for (let i = 0; i < nb; i++) {
    const a = i / nb * Math.PI * 2 + r() * 0.6, y = h * (0.62 + r() * 0.35), L = 1.0 + r() * 0.8;
    const ex = lean * y / h + Math.cos(a) * L, ez = Math.sin(a) * L, ey = y + 0.6 + r() * 0.7;
    branch(wood, lean * y / h, y, 0, ex, ey, ez, 0.09, 0.035);
    ends.push([ex, ey + 0.15, ez]);
  }
  for (const [x, y, z] of ends) cardsAround(leaves, x, y, z, 0.85, 16, 1.25, r, crown);
  cardsAround(leaves, crown.x, crown.y, crown.z, 1.3, 18, 1.35, r, crown);
  return { wood: mergeGeometries(wood), leaves: mergeGeometries(leaves) };
}
function pineGeo2(seed) {
  const r = rng(seed), wood = [], leaves = [];
  const h = 4.2 + r() * 1.6;
  branch(wood, 0, -0.2, 0, 0, h, 0, 0.19, 0.04);
  const tiers = 9;
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1), y = 1.0 + k * (h - 1.2), rad = 1.55 * (1 - k) + 0.25, n = Math.max(4, Math.round(9 * (1 - k * 0.6)));
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2 + r() * 0.5 + t;
      const g = new THREE.PlaneGeometry(0.75 + rad * 0.25, rad + 0.25);
      g.translate(0, -(rad + 0.25) / 2, 0); // la punta (v=0 abajo) cae hacia fuera
      g.rotateX(-Math.PI / 2 + 0.35 + r() * 0.2); g.rotateY(-a + Math.PI / 2);
      g.translate(0, y, 0);
      // normales tipo cono (hacia fuera y arriba)
      const p = g.attributes.position, nn = g.attributes.normal;
      for (let j = 0; j < p.count; j++) { const v = new THREE.Vector3(p.getX(j), 0.55, p.getZ(j)).normalize(); nn.setXYZ(j, v.x, v.y, v.z); }
      leaves.push(g.toNonIndexed());
    }
  }
  return { wood: mergeGeometries(wood), leaves: mergeGeometries(leaves) };
}
export function treeMats(theme) {
  const bark = pbr('bark', 0xb8a898, { size: 1.2, r: 0.95 });
  const leafM = addWind(keep(new THREE.MeshStandardMaterial({ map: leafTex(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.78, envMapIntensity: 0.6 })), 0.05, false);
  const needleM = addWind(keep(new THREE.MeshStandardMaterial({ map: needleTex(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.5,
    color: theme === 'ice' ? 0xc8d8d0 : 0xffffff })), 0.03, false);
  return { bark, leafM, needleM };
}
let TREE_GEO = null;
function treeGeos() {
  if (TREE_GEO) return TREE_GEO;
  TREE_GEO = { broad: [11, 23, 37].map(broadleafGeo), pine: [5, 17].map(pineGeo2) };
  for (const k of ['broad', 'pine']) for (const t of TREE_GEO[k]) { t.wood.userData.shared = true; t.leaves.userData.shared = true; }
  return TREE_GEO;
}
// list: [{x,y,z,ry,s,c(Color)}]; devuelve las InstancedMesh (para ocultar árboles que tapan al jugador)
export function buildTrees(world, list, kind, theme) {
  if (!list.length) return [];
  const G = treeGeos(), M = treeMats(theme), out = [];
  const variants = kind === 'pine' ? G.pine : G.broad;
  variants.forEach((v, vi) => {
    const all = list.filter((t, i) => (t.v ?? i) % variants.length === vi);
    for (const sub of chunks(all)) {
    const mk = (geo, mat, leaves) => {
      const im = new THREE.InstancedMesh(geo, mat, sub.length);
      sub.forEach((t, i) => {
        _o.position.set(t.x, t.y, t.z); _o.rotation.set(0, t.ry || 0, 0); _o.scale.setScalar(t.s); if (t.sy) _o.scale.y *= t.sy;
        _o.updateMatrix(); im.setMatrixAt(i, _o.matrix); if (leaves && t.c) im.setColorAt(i, t.c);
      });
      im.castShadow = true; im.receiveShadow = true; im.userData.list = sub; im.userData.shared = true;
      if (leaves) im.customDepthMaterial = depthMat(mat.map);
      world.add(im); out.push(im);
    };
    mk(v.wood, M.bark, false);
    mk(v.leaves, kind === 'pine' ? M.needleM : M.leafM, true);
    }
  });
  return out;
}

// ---------------- césped (tarjetas cruzadas con viento) ----------------
let TUFT = null;
export function buildGrass(world, list) {
  if (!list.length) return null;
  if (!TUFT) {
    const parts = [];
    for (let k = 0; k < 3; k++) {
      const g = new THREE.PlaneGeometry(0.62, 0.42); g.translate(0, 0.21, 0); g.rotateY(k * Math.PI / 3);
      const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
      parts.push(g);
    }
    TUFT = mergeGeometries(parts); TUFT.userData.shared = true;
  }
  const mat = addWind(keep(new THREE.MeshStandardMaterial({ map: bladeTex(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.5 })), 0.09, true);
  let im = null;
  for (const sub of chunks(list, 10)) {
    im = new THREE.InstancedMesh(TUFT, mat, sub.length);
    sub.forEach((t, i) => {
      _o.position.set(t.x, t.y, t.z); _o.rotation.set(0, t.ry, 0); _o.scale.set(t.s, t.s * (0.8 + (i % 7) * 0.08), t.s); _o.updateMatrix();
      im.setMatrixAt(i, _o.matrix); im.setColorAt(i, t.c);
    });
    im.castShadow = false; im.receiveShadow = true; im.userData.shared = true;
    world.add(im);
  }
  return im;
}

// ---------------- material del terreno con mezcla de 4 texturas ----------------
// atributo splat: x = camino/empedrado, y = textura alternativa (manchas), z = orilla húmeda, w = roca/colina
export function terrainMaterial(n, set) {
  const T = k => ptex(k), N = k => ptex(k, true);
  if (!T(set.base)) return null;
  const mat = new THREE.MeshStandardMaterial({ map: T(set.base), normalMap: N(set.base), roughness: set.r ?? 0.95, vertexColors: true, envMapIntensity: 0.55 });
  mat.normalScale.set(1, -1);
  const rep = n / (set.scale || 4);
  const U = {
    tPath: { value: T(set.path) }, tAlt: { value: T(set.alt) }, tRock: { value: T(set.rock) },
    nPath: { value: N(set.path) }, nRock: { value: N(set.rock) },
    sPath: { value: set.pathScale || 1.6 }, sRock: { value: set.rockScale || 0.8 }, uRep: { value: rep }
  };
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = 'attribute vec4 splat;\nvarying vec4 vSplat;\nvarying vec2 vTUv;\nuniform float uRep;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n vSplat = splat; vTUv = uv * uRep;');
    sh.fragmentShader = 'varying vec4 vSplat;\nvarying vec2 vTUv;\nuniform sampler2D tPath, tAlt, tRock, nPath, nRock;\nuniform float sPath, sRock;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec2 tuv = vTUv;
        vec4 cA = texture2D(map, tuv);
        vec4 cA2 = texture2D(map, tuv * 0.27 + vec2(0.31, 0.17));
        cA = mix(cA, cA2, 0.4);
        vec4 cAlt = texture2D(tAlt, tuv * 0.9 + 0.5);
        vec4 cP = texture2D(tPath, tuv * sPath);
        vec4 cR = texture2D(tRock, tuv * sRock);
        vec4 tcol = mix(cA, cAlt, vSplat.y);
        tcol = mix(tcol, tcol * vec4(0.55, 0.5, 0.42, 1.0), vSplat.z);
        tcol = mix(tcol, cP, vSplat.x);
        tcol = mix(tcol, cR, vSplat.w);
        diffuseColor *= tcol;`)
      .replace('#include <normal_fragment_maps>', `
        vec3 mapN = texture2D(normalMap, vTUv).xyz * 2.0 - 1.0;
        vec3 mapP = texture2D(nPath, vTUv * sPath).xyz * 2.0 - 1.0;
        vec3 mapR = texture2D(nRock, vTUv * sRock).xyz * 2.0 - 1.0;
        mapN = normalize(mix(mix(mapN, mapP, vSplat.x), mapR, vSplat.w));
        mapN.xy *= normalScale;
        normal = normalize( tbn * mapN );`);
  };
  mat.customProgramCacheKey = () => 'terrain4';
  return mat;
}
export const TERRAIN_SETS = {
  city: { base: 'grass', alt: 'forestfloor', path: 'cobble', rock: 'stoneblocks', pathScale: 2.4, rockScale: 1.2, scale: 5 },
  forest: { base: 'forestfloor', alt: 'grass', path: 'dirt', rock: 'rock', pathScale: 1.4, rockScale: 0.9, scale: 5 },
  cave: { base: 'rockground', alt: 'rock', path: 'dirt', rock: 'rock', pathScale: 1.2, rockScale: 0.7, scale: 5, r: 0.9 },
  ice: { base: 'snow', alt: 'snow', path: 'rock', rock: 'rock', pathScale: 1.2, rockScale: 0.7, scale: 6, r: 0.6 }
};

// ============================================================
//  CIUDAD
// ============================================================
const PLASTER_COLS = [0xf1e6cf, 0xe9d7b0, 0xf3efe6, 0xe6c9a8, 0xdcd3c3, 0xefdcc0];
const SHUTTER_COLS = [0x2f5d3a, 0x2d4a6b, 0x7a2a22, 0x5a4632, 0x3d6b6b];
const AWNING_COLS = [['#a8322b', '#efe3c8'], ['#2a5d8a', '#efe3c8'], ['#3f7a3a', '#efe3c8'], ['#c98a1c', '#5a2a1a']];
function stripeTex(c1, c2) {
  const c = canvas(64, 64), g = c.getContext('2d');
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? c2 : c1; g.fillRect(i * 8, 0, 8, 64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

function cityMats() {
  return {
    stone: pbr('stoneblocks', 0xd2c8b8, { size: 1.6, r: 0.9 }),
    fstone: pbr('rock', 0xe6ded2, { size: 1.1, r: 0.8 }),
    chim: pbr('stoneblocks', 0xa8a098, { size: 0.9, r: 0.9 }),
    wallStone: pbr('stoneblocks', 0xb8b0a2, { size: 2.2, r: 0.92 }),
    plaster: PLASTER_COLS.map(c => pbr('plaster', c, { size: 2.2, r: 0.93, ns: 0.8 })),
    timber: pbr('timber', 0x8a7060, { size: 1.5, r: 0.85 }),
    planks: pbr('planks', 0xb59a80, { size: 1.2, r: 0.8 }),
    roofs: [pbr('rooftiles', 0xb89484, { size: 1.6, r: 0.78 }), pbr('slate', 0xb0b0b8, { size: 1.5, r: 0.7 }), pbr('rooftiles', 0x9a8078, { size: 1.6, r: 0.8 }), pbr('slate', 0x9a8c80, { size: 1.5, r: 0.72 })],
    slate: pbr('slate', 0x9a9aa6, { size: 1.4, r: 0.7 }),
    iron: plain(0x24262a, { m: 0.85, r: 0.38 }),
    glass: plain(0x2a3036, { m: 0.2, r: 0.08, e: 0xffa850, ei: 0.35, env: 1.4 }),
    shutters: SHUTTER_COLS.map(c => pbr('planks', c, { size: 0.9, r: 0.75 })),
    soil: plain(0x3b2a1e, { r: 1 }),
    flowers: [0xd8343a, 0xf2c230, 0xe46fb0, 0xf5f0f0, 0x7a54c8].map(c => plain(c, { r: 0.7 })),
    leafy: plain(0x3f6b2c, { r: 0.85 }),
    water: keep(new THREE.MeshStandardMaterial({ color: 0x2b6a86, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.82, envMapIntensity: 1.6 })),
    flame: plain(0xffb050, { e: 0xff9030, ei: 3.5 })
  };
}

// --- casa con entramado de madera, segunda planta volada, tejado a dos aguas, chimenea, ventanas, puerta ---
function buildHouse(B, hs, H, M, props) {
  const r = rng(hs.seed * 131 + 7), W = hs.w - 0.3, D = hs.d - 0.3;
  const gx = hs.x, gz = hs.y, base = Math.min(H(gx - W / 2, gz - D / 2), H(gx + W / 2, gz + D / 2), H(gx, gz), H(gx - W / 2, gz + D / 2), H(gx + W / 2, gz - D / 2));
  B.setFrame(gx, base, gz, hs.r);
  const stories = (W >= 4 || r() < 0.55) ? 2 : 1, h1 = 2.55, h2 = 2.25, plinth = 0.5;
  const stoneGround = r() < 0.45, plaster = M.plaster[Math.floor(r() * M.plaster.length)];
  const roof = M.roofs[Math.floor(r() * M.roofs.length)], shutter = M.shutters[Math.floor(r() * M.shutters.length)];
  // basamento de piedra (se hunde para tapar el desnivel del terreno)
  B.add(M.stone, boxW(W + 0.16, plinth + 0.5, D + 0.16), 0, plinth / 2 - 0.25, 0);
  // planta baja
  const gm = stoneGround ? M.stone : plaster;
  B.add(gm, boxW(W, h1, D), 0, plinth + h1 / 2, 0);
  let top = plinth + h1, Wt = W, Dt = D;
  const timberFrame = (w, d, y0, h, braces) => {
    // postes verticales, soleras y tornapuntas en diagonal sobre el revoque
    const t = 0.13, o = 0.035;
    for (const [fw, fd, sideZ] of [[w, d, 1], [w, d, -1]]) {
      const n = Math.max(2, Math.round(fw / 1.15));
      for (let i = 0; i <= n; i++) B.add(M.timber, boxW(t, h, t * 0.6), -fw / 2 + fw * i / n, y0 + h / 2, sideZ * (fd / 2 + o));
      B.add(M.timber, boxW(fw + t, t, t * 0.6), 0, y0 + h - t / 2, sideZ * (fd / 2 + o));
      B.add(M.timber, boxW(fw + t, t, t * 0.6), 0, y0 + t / 2, sideZ * (fd / 2 + o));
      if (braces) for (const s of [-1, 1]) {
        const L = Math.hypot(fw / n, h * 0.8);
        B.add(M.timber, boxW(t * 0.8, L, t * 0.5), s * (fw / 2 - fw / n / 2), y0 + h / 2, sideZ * (fd / 2 + o), 0, 0, s * Math.atan2(fw / n, h * 0.8));
      }
    }
    for (const sideX of [1, -1]) {
      const n = Math.max(2, Math.round(d / 1.15));
      for (let i = 0; i <= n; i++) B.add(M.timber, boxW(t * 0.6, h, t), sideX * (w / 2 + o), y0 + h / 2, -d / 2 + d * i / n);
      B.add(M.timber, boxW(t * 0.6, t, d + t), sideX * (w / 2 + o), y0 + h - t / 2, 0);
      B.add(M.timber, boxW(t * 0.6, t, d + t), sideX * (w / 2 + o), y0 + t / 2, 0);
    }
  };
  if (!stoneGround) timberFrame(W, D, plinth, h1, false);
  // ventanas con marco, cristal cálido, postigos abiertos y jardinera con flores
  const windowAt = (x, y, z, ry, w = 0.62, h = 0.78, box = true) => {
    const fr = 0.07;
    const local = (dx, dy, dz) => { const c = Math.cos(ry), s = Math.sin(ry); return [x + dx * c + dz * s, y + dy, z - dx * s + dz * c]; };
    const P = (m, g, dx, dy, dz, rx = 0, rz = 0) => { const [a, b, c] = local(dx, dy, dz); B.add(m, g, a, b, c, rx, ry, rz); };
    P(M.glass, boxW(w, h, 0.04), 0, 0, 0.0);
    P(M.timber, boxW(w + fr * 2, fr, 0.1), 0, h / 2 + fr / 2, 0.03); P(M.timber, boxW(w + fr * 2.6, fr * 1.2, 0.16), 0, -h / 2 - fr / 2, 0.06);
    P(M.timber, boxW(fr, h, 0.1), -w / 2 - fr / 2, 0, 0.03); P(M.timber, boxW(fr, h, 0.1), w / 2 + fr / 2, 0, 0.03);
    P(M.timber, boxW(0.035, h, 0.06), 0, 0, 0.03); P(M.timber, boxW(w, 0.035, 0.06), 0, 0, 0.03);
    for (const s of [-1, 1]) P(shutter, boxW(w / 2, h, 0.04), s * (w / 2 + fr + w / 4 + 0.02), 0, 0.1, 0, 0);
    if (box && r() < 0.65) {
      P(M.planks, boxW(w + 0.1, 0.16, 0.2), 0, -h / 2 - 0.16, 0.16);
      P(M.soil, boxW(w, 0.04, 0.16), 0, -h / 2 - 0.07, 0.16);
      for (let i = 0; i < 6; i++) {
        P(M.leafy, new THREE.IcosahedronGeometry(0.075, 0), -w / 2 + 0.06 + i * (w - 0.1) / 5, -h / 2 - 0.02, 0.16 + (i % 2) * 0.04);
        P(M.flowers[Math.floor(r() * M.flowers.length)], new THREE.IcosahedronGeometry(0.04, 0), -w / 2 + 0.08 + i * (w - 0.1) / 5, -h / 2 + 0.05, 0.2);
      }
    }
  };
  const fz = D / 2 + 0.02;
  // puerta de tablones con marco, herrajes y escalón
  const doorX = W > 3.2 ? (r() < 0.5 ? -W * 0.18 : W * 0.18) : 0;
  B.add(M.planks, boxW(1.0, 1.95, 0.08), doorX, plinth + 0.975, fz);
  B.add(M.timber, boxW(1.24, 0.14, 0.14), doorX, plinth + 2.02, fz + 0.03);
  for (const s of [-1, 1]) B.add(M.timber, boxW(0.12, 2.0, 0.14), doorX + s * 0.56, plinth + 1.0, fz + 0.03);
  for (const yy of [0.5, 1.5]) B.add(M.iron, boxW(0.8, 0.05, 0.03), doorX, plinth + yy, fz + 0.05);
  B.add(M.iron, new THREE.TorusGeometry(0.05, 0.012, 6, 12), doorX + 0.3, plinth + 1.0, fz + 0.07);
  B.add(M.stone, boxW(1.3, 0.5, 0.55), doorX, plinth - 0.2, fz + 0.27);
  // ventanas planta baja (fachada y lados)
  for (let i = 0; i < 3; i++) { const x = -W / 2 + W * (i + 0.5) / 3; if (Math.abs(x - doorX) > 0.95) windowAt(x, plinth + 1.45, fz, 0); }
  if (D > 2.4) for (const s of [-1, 1]) windowAt(s * (W / 2 + 0.02), plinth + 1.45, 0, s * Math.PI / 2, 0.55, 0.7, false);
  // segunda planta volada
  if (stories === 2) {
    const j = 0.22; Wt = W + j * 2; Dt = D + j * 2;
    B.add(M.timber, boxW(Wt + 0.1, 0.2, Dt + 0.1), 0, top + 0.1, 0);
    for (let i = 0; i <= Math.round(W / 0.8); i++) B.add(M.timber, boxW(0.12, 0.14, j + 0.2), -W / 2 + W * i / Math.round(W / 0.8), top - 0.05, D / 2 + j / 2);
    B.add(plaster, boxW(Wt, h2, Dt), 0, top + 0.2 + h2 / 2, 0);
    timberFrame(Wt, Dt, top + 0.2, h2, true);
    const n = Math.max(2, Math.round(Wt / 1.5));
    for (let i = 0; i < n; i++) windowAt(-Wt / 2 + Wt * (i + 0.5) / n, top + 0.2 + h2 * 0.55, Dt / 2 + 0.02, 0, 0.58, 0.72);
    for (let i = 0; i < n; i++) windowAt(-Wt / 2 + Wt * (i + 0.5) / n, top + 0.2 + h2 * 0.55, -Dt / 2 - 0.02, Math.PI, 0.58, 0.72, false);
    top += 0.2 + h2;
  }
  // tejado a dos aguas (cumbrera a lo largo de X) con alero y teja/pizarra
  const pitch = 0.72 + r() * 0.16, ov = 0.38, half = Dt / 2 + ov, rise = (Dt / 2) * Math.tan(pitch);
  const slope = half / Math.cos(pitch), th = 0.14, ridgeY = top + rise + 0.08;
  for (const s of [1, -1]) {
    const cz = s * half / 2, cy = ridgeY - (half / 2) * Math.tan(pitch);
    B.add(roof, boxW(Wt + ov * 2, th, slope), 0, cy, cz, s * pitch, 0, 0);
    // tabla de alero
    B.add(M.timber, boxW(Wt + ov * 2 + 0.04, 0.16, 0.06), 0, ridgeY - half * Math.tan(pitch) - 0.05, s * (half + 0.02));
  }
  const ridge = cylW(0.1, 0.1, Wt + ov * 2 + 0.06, 8); ridge.rotateZ(Math.PI / 2);
  B.add(roof, ridge, 0, ridgeY + 0.06, 0);
  // hastiales (triángulos) de revoque con entramado
  const tri = new THREE.Shape(); tri.moveTo(-Dt / 2, 0); tri.lineTo(Dt / 2, 0); tri.lineTo(0, rise); tri.lineTo(-Dt / 2, 0);
  for (const s of [1, -1]) {
    const g = new THREE.ShapeGeometry(tri); g.rotateY(s * Math.PI / 2);
    B.add(stories === 2 || !stoneGround ? plaster : M.stone, g, s * Wt / 2, top, 0);
    B.add(M.timber, boxW(0.12, rise * 0.92, 0.12), s * (Wt / 2 + 0.04), top + rise * 0.46, 0);
    for (const q of [-1, 1]) {
      const L = Math.hypot(Dt / 2, rise);
      B.add(M.timber, boxW(0.11, L, 0.11), s * (Wt / 2 + 0.04), top + rise / 2, q * Dt / 4, -q * Math.atan2(Dt / 2, rise), 0, 0);
    }
    B.add(M.timber, boxW(0.12, 0.12, Dt + 0.1), s * (Wt / 2 + 0.04), top + 0.06, 0);
    windowAt(s * (Wt / 2 + 0.05), top + rise * 0.33, 0, s * Math.PI / 2, 0.42, 0.5, false);
  }
  // chimenea de piedra
  const chx = (r() < 0.5 ? -1 : 1) * Wt * 0.3, chz = -Dt * 0.18, chH = rise + 0.9;
  B.add(M.chim, boxW(0.48, chH, 0.48), chx, top + chH / 2 + 0.3, chz);
  B.add(M.chim, boxW(0.6, 0.12, 0.6), chx, top + chH + 0.35, chz);
  // letrero colgante o toldo sobre la puerta
  if (r() < 0.45) {
    B.add(M.iron, boxW(0.7, 0.04, 0.04), doorX + 0.9, plinth + 2.35, fz + 0.35, 0, Math.PI / 2, 0);
    B.add(M.planks, boxW(0.55, 0.4, 0.05), doorX + 0.9, plinth + 2.05, fz + 0.5, 0, Math.PI / 2, 0);
  } else if (r() < 0.6) {
    B.add(roof, boxW(1.6, 0.08, 0.8), doorX, plinth + 2.3, fz + 0.38, 0.38, 0, 0);
    for (const s of [-1, 1]) B.add(M.timber, boxW(0.06, 0.6, 0.06), doorX + s * 0.72, plinth + 2.08, fz + 0.5, -0.6, 0, 0);
  }
  // barriles, cajas y cubos junto a la fachada (props CC0)
  const c = Math.cos(hs.r), s = Math.sin(hs.r);
  const world = (lx, lz) => [gx + lx * c + lz * s, gz - lx * s + lz * c];
  const side = doorX <= 0 ? 1 : -1;
  if (r() < 0.8) { const [x, z] = world(side * (W / 2 - 0.45), fz + 0.45); props.wine_barrel_01.push({ x, y: H(x, z), z, ry: r() * 6, s: 0.72 }); }
  if (r() < 0.6) { const [x, z] = world(side * (W / 2 - 1.15), fz + 0.42); props.wooden_crate_02.push({ x, y: H(x, z), z, ry: r() * 6, s: 0.9 }); }
  if (r() < 0.4) { const [x, z] = world(-side * (W / 2 - 0.3), fz + 0.35); props.wooden_bucket_01.push({ x, y: H(x, z), z, ry: r() * 6, s: 1.1 }); }
  if (r() < 0.5) { const [x, z] = world(doorX + 0.85, fz + 0.25); props.wooden_lantern_01.push({ x, y: base + plinth + 1.9, z, ry: hs.r, s: 1.0 }); }
}

// --- muralla con almenas, torres redondas con chapitel y puertas ---
function buildWalls(B, city, n, H, M) {
  const lo = city.wall.lo, hi = city.wall.hi, a = lo + 0.5, b = hi + 0.5, wh = 3.3, wt = 0.95, gate = 1.6;
  const seg = (x0, z0, x1, z1) => {
    const L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.2) return;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, ry = Math.atan2(x1 - x0, z1 - z0) + Math.PI / 2, y0 = Math.min(H(x0, z0), H(x1, z1), H(cx, cz)) - 0.6;
    B.setFrame(cx, y0, cz, ry);
    B.add(M.wallStone, boxW(L, wh + 0.6, wt), 0, (wh + 0.6) / 2, 0);
    B.add(M.wallStone, boxW(L, 0.18, wt + 0.18), 0, wh + 0.6, 0);
    const nm = Math.floor(L / 0.9);
    for (let i = 0; i < nm; i++) for (const s of [-1, 1]) B.add(M.wallStone, boxW(0.5, 0.55, 0.22), -L / 2 + 0.45 + i * L / nm, wh + 0.95, s * (wt / 2 - 0.05));
  };
  const tower = (x, z, r = 1.35, h = 5.2) => {
    const y0 = H(x, z) - 0.6; B.setFrame(x, y0, z, 0);
    B.add(M.wallStone, cylW(r, r * 1.08, h + 0.6, 20), 0, (h + 0.6) / 2, 0);
    B.add(M.wallStone, cylW(r + 0.18, r + 0.18, 0.3, 20), 0, h + 0.6, 0);
    for (let i = 0; i < 10; i++) { const an = i / 10 * Math.PI * 2; B.add(M.wallStone, boxW(0.45, 0.5, 0.3), Math.cos(an) * (r + 0.05), h + 1.0, Math.sin(an) * (r + 0.05), 0, -an, 0); }
    const cone = new THREE.ConeGeometry(r + 0.35, 2.6, 20, 1, true); const uv = cone.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 7, uv.getY(i) * 2.6);
    B.add(M.slate, cone, 0, h + 2.4, 0);
    for (const an of [0.6, 2.4, 4.2]) B.add(M.glass, boxW(0.22, 0.55, 0.1), Math.cos(an) * (r + 0.01), h * 0.62, Math.sin(an) * (r + 0.01), 0, -an + Math.PI / 2, 0);
  };
  const cx = 20.5, cz = 20.5;
  // norte y sur (con puerta), este (con puerta), oeste (continua)
  for (const z of [a, b]) { seg(a, z, cx - gate, z); seg(cx + gate, z, b, z); }
  seg(b, a, b, cz - gate); seg(b, cz + gate, b, b);
  seg(a, a, a, b);
  for (const [x, z] of [[a, a], [b, a], [a, b], [b, b]]) tower(x, z, 1.6, 6.0);
  // torres de puerta + dintel
  const gateHouse = (x, z, alongX) => {
    for (const s of [-1, 1]) tower(alongX ? x + s * (gate + 0.5) : x, alongX ? z : z + s * (gate + 0.5), 1.05, 5.0);
    const y0 = H(x, z); B.setFrame(x, y0, z, alongX ? 0 : Math.PI / 2);
    B.add(M.wallStone, boxW(gate * 2 + 0.4, 1.3, wt + 0.3), 0, 3.6, 0);
    B.add(M.timber, boxW(gate * 2, 0.2, wt + 0.35), 0, 2.92, 0);
  };
  gateHouse(cx, a, true); gateHouse(cx, b, true); gateHouse(b, cz, false);
}

// --- fuente monumental: pilón octogonal, taza, columna y estatua ecuestre de bronce ---
function buildFountain(world, f, H, M, props) {
  const x = f.x + 0.5, z = f.y + 0.5, y = H(x, z), B = new Batch(); B.setFrame(x, y, z, 0);
  const oct = (r, h, mat, yy) => { const g = cylW(r, r, h, 8); g.rotateY(Math.PI / 8); B.add(mat, g, 0, yy, 0); };
  oct(1.72, 0.62, M.fstone, 0.06); oct(1.85, 0.16, M.fstone, 0.42);
  B.add(M.fstone, cylW(0.55, 0.75, 0.35, 12), 0, 0.2, 0);
  B.add(M.fstone, cylW(0.32, 0.4, 1.3, 14), 0, 0.9, 0);
  B.add(M.fstone, cylW(0.95, 0.38, 0.28, 18), 0, 1.6, 0);
  B.add(M.fstone, cylW(0.55, 0.6, 0.4, 14), 0, 1.92, 0);
  B.build(world);
  const w = new THREE.Mesh(new THREE.CircleGeometry(1.62, 8), M.water); w.rotation.x = -Math.PI / 2; w.rotation.z = Math.PI / 8; w.position.set(x, y + 0.3, z); w.receiveShadow = true; world.add(w);
  const w2 = new THREE.Mesh(new THREE.CircleGeometry(0.86, 18), M.water); w2.rotation.x = -Math.PI / 2; w2.position.set(x, y + 1.7, z); world.add(w2);
  // chorros de agua
  const jetM = keep(new THREE.MeshStandardMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.45, roughness: 0.05, envMapIntensity: 1.5, depthWrite: false }));
  for (let i = 0; i < 6; i++) {
    const an = i / 6 * Math.PI * 2, curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(Math.cos(an) * 0.7, 1.72, Math.sin(an) * 0.7),
      new THREE.Vector3(Math.cos(an) * 1.15, 1.85, Math.sin(an) * 1.15), new THREE.Vector3(Math.cos(an) * 1.4, 0.32, Math.sin(an) * 1.4));
    const t = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.025, 5), jetM); t.position.set(x, y, z); world.add(t);
  }
  props.horse_statue_01.push({ x, y: y + 2.12, z, ry: Math.PI * 0.25, s: 1, fit: 1.35 });
}

// --- puesto de mercado con toldo de rayas y mercancía ---
function buildStall(world, B, st, H, M, props) {
  const r = rng(st.seed * 17 + 1), y = H(st.x, st.y);
  B.setFrame(st.x, y, st.y, st.r);
  const W = 2.0, D = 1.1;
  for (const [px, pz] of [[-W / 2, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2]]) B.add(M.timber, boxW(0.09, pz > 0 ? 2.0 : 2.4, 0.09), px, pz > 0 ? 1.0 : 1.2, pz);
  B.add(M.planks, boxW(W + 0.1, 0.07, D * 0.7), 0, 0.92, D * 0.1);
  B.add(M.planks, boxW(W, 0.85, 0.05), 0, 0.45, D * 0.45);
  const [c1, c2] = AWNING_COLS[st.seed % AWNING_COLS.length];
  const aw = new THREE.Mesh(boxW(W + 0.5, 0.03, D + 0.6), new THREE.MeshStandardMaterial({ map: stripeTex(c1, c2), roughness: 0.9, side: THREE.DoubleSide }));
  aw.material.map.repeat.set(0.5, 0.5);
  const c = Math.cos(st.r), s = Math.sin(st.r);
  aw.position.set(st.x + 0.05 * s, y + 2.28, st.y + 0.05 * c); aw.rotation.set(0, st.r, 0); aw.rotateX(-0.2); aw.castShadow = aw.receiveShadow = true; world.add(aw);
  // fruta y verdura en cestas
  const fruitCols = [0xc0392b, 0xe67e22, 0xf1c40f, 0x7cb342, 0x8e44ad];
  for (let i = 0; i < 4; i++) {
    const bx = -0.7 + i * 0.47;
    B.add(M.planks, cylW(0.19, 0.15, 0.13, 10, false), bx, 1.01, D * 0.12);
    const fm = plain(fruitCols[(i + st.seed) % fruitCols.length], { r: 0.5 });
    for (let k = 0; k < 7; k++) B.add(fm, new THREE.SphereGeometry(0.055, 8, 6), bx + (r() - 0.5) * 0.2, 1.1 + r() * 0.05, D * 0.12 + (r() - 0.5) * 0.2);
  }
  const lx = (dx, dz) => [st.x + dx * c + dz * s, st.y - dx * s + dz * c];
  const [bx, bz] = lx(-W / 2 - 0.4, 0.2); props.wine_barrel_01.push({ x: bx, y: H(bx, bz), z: bz, ry: r() * 6, s: 0.72 });
  const [cx2, cz2] = lx(W / 2 + 0.35, -0.2); props.wooden_crate_02.push({ x: cx2, y: H(cx2, cz2), z: cz2, ry: r() * 6, s: 0.8 });
}

// --- farol de hierro forjado con farolillo de madera ---
function buildLamp(B, l, H, M, props) {
  const y = H(l.x, l.y); B.setFrame(l.x, y, l.y, 0);
  B.add(M.stone, cylW(0.16, 0.2, 0.3, 8), 0, 0.15, 0);
  B.add(M.iron, cylW(0.045, 0.06, 2.6, 8), 0, 1.5, 0);
  B.add(M.iron, boxW(0.5, 0.04, 0.04), 0.2, 2.75, 0);
  B.add(M.flame, new THREE.SphereGeometry(0.06, 8, 6), 0.4, 2.42, 0);
  props.wooden_lantern_01.push({ x: l.x + 0.4, y: y + 2.18, z: l.y, ry: 0, s: 1.15 });
}

export function buildCity3D(world, m, H) {
  const M = cityMats(), B = new Batch(), city = m.city, n = m.n;
  const props = { wooden_crate_02: [], wooden_bucket_01: [], wooden_lantern_01: [], horse_statue_01: [], painted_wooden_bench: [], wine_barrel_01: [], stone_fire_pit: [], kite_shield: [], shrub_03: [] };
  if (!city) return { props, M };
  // cada casa en su propio grupo para poder ocultarla si tapa al jugador
  const houseGroups = [];
  for (const hs of city.houses) {
    const HB = new Batch(), grp = new THREE.Group();
    buildHouse(HB, hs, H, M, props); HB.build(grp); world.add(grp);
    grp.userData.occ = { x: hs.x, z: hs.y, r: Math.max(hs.w, hs.d) * 0.62 };
    houseGroups.push(grp);
  }
  buildWalls(B, city, n, H, M);
  for (const st of city.stalls) buildStall(world, B, st, H, M, props);
  for (const l of city.lamps) buildLamp(B, l, H, M, props);
  if (m.def.fountain) buildFountain(world, m.def.fountain, H, M, props);
  // bordillo de la plaza
  const pl = city.plaza;
  B.setFrame(0, 0, 0, 0);
  for (let i = 0; i < 64; i++) {
    const a0 = i / 64 * Math.PI * 2, x = pl.x + Math.cos(a0) * (pl.r + 0.35), z = pl.y + Math.sin(a0) * (pl.r + 0.35);
    if (Math.abs(Math.cos(a0)) > 0.985 || Math.abs(Math.sin(a0)) > 0.985) continue; // huecos de las calles
    B.add(M.stone, boxW(0.95, 0.16, 0.3), x, H(x, z) + 0.03, z, 0, -a0 + Math.PI / 2, 0);
  }
  // bancos mirando a la fuente, barriles de vino y escudo en la armería
  for (let i = 0; i < 4; i++) {
    const a0 = Math.PI / 4 + i * Math.PI / 2, x = pl.x + Math.cos(a0) * 4.2, z = pl.y + Math.sin(a0) * 4.2;
    props.painted_wooden_bench.push({ x, y: H(x, z), z, ry: -a0 - Math.PI / 2, s: 0.8 });
  }
  // arbustos junto a las casas
  const rr = rng(4242);
  for (const hs of city.houses) for (let k = 0; k < 2; k++) {
    const a0 = rr() * Math.PI * 2, x = hs.x + Math.cos(a0) * (hs.w / 2 + 0.7), z = hs.y + Math.sin(a0) * (hs.d / 2 + 0.7);
    if (Math.hypot(x - pl.x, z - pl.y) < pl.r + 1) continue;
    const tx = Math.floor(x), tz = Math.floor(z), t = m.tiles[tz * n + tx];
    if (t === 0 || t === 1) props.shrub_03.push({ x, y: H(x, z), z, ry: rr() * 6, s: 0.6 + rr() * 0.3 });
  }
  B.build(world);
  for (const k in props) {
    if (k === 'horse_statue_01') {
      const sz = propSize(k); if (sz) for (const p of props[k]) p.s = (p.fit || 1) / sz.y;
    }
    instProp(world, k, props[k]);
  }
  return { props, M, houseGroups };
}
