import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import manifest from '../assets-manifest.json';

const BASE = import.meta.env.BASE_URL + 'assets/';
const loader = new THREE.TextureLoader();
const cache = new Map();
const state = new WeakMap(); // source texture -> { loaded, failed, clones }
let maxAniso = 8;
let pending = 0, done = 0, progressCb = null;
let small = false;            // smaller files for a phone: a quarter of the memory

const all = [];
export function texturesReady() { return Promise.allSettled(all); }

function track(p) {
  pending++; all.push(p);
  return p.finally(() => { done++; progressCb?.(done / pending); });
}

function loadTex(url, srgb) {
  if (cache.has(url)) return cache.get(url);
  const t = loader.load(url, () => {
    st.loaded = true;
    for (const c of st.clones) c.needsUpdate = true;
  }, undefined, () => { st.failed = true; console.warn('texture missing', url); });
  const st = { loaded: false, failed: false, clones: [] };
  state.set(t, st);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  cache.set(url, t);
  track(new Promise((res) => {
    const check = () => (st.loaded || st.failed ? res() : setTimeout(check, 50));
    check();
  }));
  return t;
}

// Resolve a texture-set folder by exact name or by keyword.
export function findSet(...keys) {
  const names = Object.keys(manifest.textures);
  for (const k of keys) {
    if (names.includes(k)) return k;
    const hit = names.find((n) => n.toLowerCase().includes(k.toLowerCase()));
    if (hit) return hit;
  }
  return null;
}

// Returns the maps of a set; every call gets its own Texture clones so that
// repeat/offset can differ per material while sharing the GPU image.
export function texSet(name, repeat = 1) {
  const files = manifest.textures[name];
  if (!files) return {};
  const has = (f) => files.find((x) => x.startsWith(f + '.'));
  const out = {};
  const put = (key, base, srgb) => {
    const f = has(base);
    if (!f) return;
    const src = loadTex(`${BASE}${small ? 'small/' : ''}textures/${name}/${f}`, srgb);
    const t = src.clone();
    const st = state.get(src);
    if (st.loaded) t.needsUpdate = true; else st.clones.push(t);
    t.repeat.set(repeat, repeat);
    out[key] = t;
  };
  put('map', 'color', true);
  put('normalMap', 'normal', false);
  put('roughnessMap', 'roughness', false);
  put('aoMap', 'ao', false);
  put('metalnessMap', 'metalness', false);
  return out;
}

export function pbr(setKeys, opts = {}) {
  const { repeat = 1, physical = false, normalScale = 1, ...rest } = opts;
  const name = Array.isArray(setKeys) ? findSet(...setKeys) : findSet(setKeys);
  const maps = name ? texSet(name, repeat) : {};
  const Mat = physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const m = new Mat({ ...maps, ...rest });
  if (m.normalMap) m.normalScale.set(normalScale, normalScale);
  return m;
}

// Projects UVs from world-space position along each face's dominant axis so that
// a texture keeps its real-world scale on any hard-surface mesh. `tile` = metres per repeat.
export function worldUV(geometry, tile = 1) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = g.attributes.position;
  if (!g.attributes.normal) g.computeVertexNormals();
  const nor = g.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  const n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    n.copy(b).sub(a).cross(c.clone().sub(a));
    if (n.lengthSq() < 1e-14) n.fromBufferAttribute(nor, i);
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let j = 0; j < 3; j++) {
      const x = pos.getX(i + j), y = pos.getY(i + j), z = pos.getZ(i + j);
      let u, v;
      if (ay >= ax && ay >= az) { u = x; v = z; }
      else if (ax >= az) { u = z; v = y; }
      else { u = x; v = y; }
      uv[(i + j) * 2] = u / tile; uv[(i + j) * 2 + 1] = v / tile;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

export async function loadEnvironment(renderer, scene) {
  const file = manifest.hdri.find((f) => /night|street|market|evening|dusk/i.test(f)) ?? manifest.hdri[0];
  if (!file) return null;
  const hdr = await track(new HDRLoader().loadAsync(`${BASE}${small ? 'small/' : ''}hdri/${file}`));
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(hdr).texture;
  pmrem.dispose();
  scene.environment = env;
  return { env, hdr };
}

// Text / drawing onto a canvas-backed texture (signs, labels, price boards).
export function canvasTex(w, h, draw, { srgb = true } = {}) {
  let cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  if (small && w * h >= 1 << 20) {
    const half = document.createElement('canvas');
    half.width = w / 2; half.height = h / 2;
    half.getContext('2d').drawImage(cv, 0, 0, w / 2, h / 2);
    cv.width = cv.height = 0;    // Safari keeps a canvas's memory until it is resized
    cv = half;
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

export function initMaterials(renderer, onProgress, phone = false) {
  small = phone;
  maxAniso = Math.min(phone ? 4 : 16, renderer.capabilities.getMaxAnisotropy());
  progressCb = onProgress;

  const M = {};
  // Tiling is expressed in repeats per metre; pair with worldUV(geometry, 1).
  M.stainless = pbr(['brushed', 'stainless', 'steel'], { repeat: 2.2, color: 0xd9dadb, metalness: 1, roughness: 0.34, envMapIntensity: 3.0, normalScale: 0.35 });
  M.stainlessDark = pbr(['brushed', 'stainless', 'steel'], { repeat: 2.2, color: 0x9c9d9f, metalness: 1, roughness: 0.42, envMapIntensity: 2.5, normalScale: 0.4 });
  M.steelUsed = pbr(['scratch', 'used', 'worn', 'metal'], { repeat: 2, color: 0xc4c4c2, metalness: 1, roughness: 0.5, normalScale: 0.6 });
  M.castIron = pbr(['iron', 'cast', 'dark', 'rough_metal'], { repeat: 4, color: 0x2a2826, metalness: 0.85, roughness: 0.62, normalScale: 0.8 });
  M.copper = pbr(['copper'], { repeat: 3, color: 0xc98a5c, metalness: 1, roughness: 0.4, normalScale: 0.5 });
  M.asphalt = pbr(['asphalt', 'road'], { repeat: 0.5, roughness: 0.92, metalness: 0 });
  M.concrete = pbr(['pavement', 'paving', 'sidewalk', 'concrete'], { repeat: 0.6, roughness: 0.9, metalness: 0 });
  M.wood = pbr(['wood', 'plank'], { repeat: 1.6, roughness: 0.7, metalness: 0 });
  M.canvas = pbr(['canvas', 'fabric', 'tarp', 'cloth'], { repeat: 3, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  M.kraft = pbr(['kraft', 'cardboard', 'paper'], { repeat: 3, color: 0xd8b98a, roughness: 0.9, metalness: 0 });
  M.rubber = pbr(['rubber', 'tyre', 'tire'], { repeat: 4, color: 0x1b1b1b, roughness: 0.85, metalness: 0 });
  M.paintedMetal = pbr(['painted', 'paint'], { repeat: 2, metalness: 0.2, roughness: 0.45 });
  M.chrome = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 1, roughness: 0.08, envMapIntensity: 3.0 });
  M.blackPlastic = new THREE.MeshStandardMaterial({ color: 0x141414, metalness: 0, roughness: 0.45 });
  M.bakelite = new THREE.MeshStandardMaterial({ color: 0x1a1512, metalness: 0, roughness: 0.3 });
  M.brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 1, roughness: 0.3 });
  // Thin clear glass as a reflective, nearly invisible sheet. Real transmission would
  // re-render the whole scene every frame for an effect a flat pane barely shows.
  M.glass = new THREE.MeshPhysicalMaterial({
    color: 0xdfeee9, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.06, ior: 1.5,
    specularIntensity: 1, envMapIntensity: 0.9, side: THREE.DoubleSide, depthWrite: false,
  });
  M.plastic = (color, rough = 0.4) => new THREE.MeshPhysicalMaterial({ color, metalness: 0, roughness: rough, clearcoat: 0.3, clearcoatRoughness: 0.3 });
  M.paint = (color, rough = 0.45) => {
    const m = M.paintedMetal.clone(); m.color.set(color); m.roughness = rough; return m;
  };
  M.emissive = (color, intensity = 3) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: intensity, roughness: 0.6 });
  return M;
}
