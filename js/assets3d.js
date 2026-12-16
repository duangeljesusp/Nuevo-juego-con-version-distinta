// ============================================================
//  Alas de Eternia - carga de recursos 3D (texturas PBR, props, cielo HDR)
//  Funciona igual servido por HTTP (fetch a assets/...) o empaquetado offline:
//  en el HTML offline los archivos llegan como data:...;base64 en window.__ASSETS
//  y se decodifican a mano (atob + Blob + createImageBitmap / GLTFLoader.parseAsync),
//  sin fetch, para que funcione dentro de iframes con CSP connect-src 'none'.
// ============================================================
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// Texturas CC0 de Poly Haven (color + normal), reducidas a 256-1024 px
export const TEX_NAMES = ['grass', 'forestfloor', 'dirt', 'cobble', 'plaster', 'timber', 'rooftiles', 'slate', 'stoneblocks',
  'planks', 'bark', 'linen', 'leather', 'rockground', 'snow', 'rock'];
// Modelos CC0 de Poly Haven optimizados (texturas webp 256-512 px)
export const PROP_NAMES = ['wine_barrel_01', 'wooden_crate_02', 'wooden_lantern_01', 'wooden_bucket_01', 'kite_shield',
  'antique_estoc', 'ornate_war_hammer', 'horse_statue_01', 'fern_02', 'shrub_03', 'rock_moss_set_01', 'stone_fire_pit', 'painted_wooden_bench'];

export const ASSETS = { tex: {}, props: {}, env: null, ok: false };

function embedded(path) { return (window.__ASSETS && window.__ASSETS[path]) || null; }
function decode(dataUrl) {
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf;
}
export async function loadBytes(path) {
  const d = embedded(path);
  if (d) return decode(d);
  const r = await fetch('assets/' + path);
  if (!r.ok) throw new Error('no se pudo cargar ' + path);
  return new Uint8Array(await r.arrayBuffer());
}
async function bytesToImage(bytes, mime) {
  const blob = new Blob([bytes], { type: mime });
  if (window.createImageBitmap) {
    try { return await createImageBitmap(blob); } catch (e) { /* cae al <img> */ }
  }
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = rej; img.src = url;
  });
}
export async function loadTexture(path, srgb) {
  const img = await bytesToImage(await loadBytes(path), 'image/jpeg');
  const t = new THREE.Texture(img);
  t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}
// Los glb se parsean con el cargador de <img> (no ImageBitmapLoader, que usa fetch internamente)
export function parseGLB(bytes) {
  const L = new GLTFLoader();
  const cib = window.createImageBitmap;
  try { window.createImageBitmap = undefined; return L.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ''); }
  finally { window.createImageBitmap = cib; }
}

export async function loadAllAssets() {
  const jobs = [];
  for (const n of TEX_NAMES) {
    jobs.push(loadTexture(`tex/${n}_col.jpg`, true).then(t => { ASSETS.tex[n] = t; }).catch(e => console.warn('tex', n, e)));
    jobs.push(loadTexture(`tex/${n}_nor.jpg`, false).then(t => { ASSETS.tex[n + 'N'] = t; }).catch(e => console.warn('tex', n, e)));
  }
  for (const n of PROP_NAMES) {
    jobs.push(loadBytes(`props/${n}.glb`).then(parseGLB).then(g => {
      g.scene.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (Object.keys(o.geometry.morphAttributes).length) { console.info('prop con morph', n); o.geometry.morphAttributes = {}; o.morphTargetInfluences = undefined; } } });
      ASSETS.props[n] = g.scene;
    }).catch(e => console.warn('prop', n, e)));
  }
  jobs.push(loadBytes('env/sky.hdr').then(b => {
    const d = new RGBELoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    const t = new THREE.DataTexture(d.data, d.width, d.height, THREE.RGBAFormat, d.type);
    t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.LinearSRGBColorSpace;
    t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.flipY = true; t.needsUpdate = true;
    ASSETS.env = t;
  }).catch(e => console.warn('hdr', e)));
  await Promise.all(jobs);
  ASSETS.ok = true;
  return ASSETS;
}
