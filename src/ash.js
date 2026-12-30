import * as THREE from 'three';
import { CAKE_DIM, initCakeAssets } from './cake.js';
import { fillingMaterial } from './filling/look.js';
import { mulberry32 } from './core/noise.js';
import { Steam } from './fx.js';

// A cake burnt right through does not part under the knife: it comes undone from the blade outward,
// and what falls off gathers in a heap of ash. All of it is a function of one clock, so a frame costs
// the CPU a single number however many pieces are in the air.
export const ASH = { last: 2, gone: 1.45, reach: 0.043 };
const SPREAD = 0.084;              // nothing lands further out than this; the board is 0.1 deep from its middle
const HALF_BLADE = 0.0011;         // the knife stands in the heap while it grows
const smooth = THREE.MathUtils.smoothstep, clamp = THREE.MathUtils.clamp;

// When the cake lets go at `p` (metres from the middle of its underside): next to the blade and at
// the top first, in ragged patches. The pieces go by the same rule less the patches.
const LET_GO = /* glsl */`
uniform vec3 uAshAt, uAshSide; uniform float uAsh, uAshH;
float ashHash(vec3 i) { i = fract(i * vec3(0.1031, 0.1030, 0.0973)); i += dot(i, i.yxz + 33.33); return fract((i.x + i.y) * i.z); }
float ashNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(ashHash(i), ashHash(i + vec3(1, 0, 0)), f.x), mix(ashHash(i + vec3(0, 1, 0)), ashHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(ashHash(i + vec3(0, 0, 1)), ashHash(i + vec3(1, 0, 1)), f.x), mix(ashHash(i + vec3(0, 1, 1)), ashHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float letGo(vec3 p) {
  float patches = ashNoise(p * 170.0) * 0.6 + ashNoise(p * 420.0 + 7.3) * 0.28 + ashNoise(p * 1300.0 + 3.1) * 0.12;
  return 0.1 + 0.5 * min(1.3, abs(dot(p, uAshSide)) / ${CAKE_DIM.R.toFixed(4)}) + 0.34 * (1.0 - clamp(p.y / uAshH, 0.0, 1.0)) + 0.36 * patches;
}`;
const letGo = (x, y, z, side, h) => 0.1 + 0.5 * Math.min(1.3, Math.abs(x * side.x + z * side.z) / CAKE_DIM.R) + 0.34 * (1 - clamp(y / h, 0, 1)) + 0.18;
// The heap comes up through the board between these two moments, so that it widens as it grows.
const HEAPED = [0.2, 1.5];
const heaped = (t) => smooth(t, ...HEAPED);

const uniforms = () => ({ uAsh: { value: -1 }, uAshAt: { value: new THREE.Vector3() }, uAshSide: { value: new THREE.Vector3(1, 0, 0) }, uAshH: { value: 0.03 }, uAshTop: { value: 0 } });

// Lets a material of the cake come apart, on top of whatever it does already.
function crumbling(material, u) {
  const was = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, renderer) => {
    was(sh, renderer);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAsh; uniform vec3 uAshAt;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAsh = (modelMatrix * vec4(transformed, 1.0)).xyz - uAshAt;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vAsh;\n${LET_GO}`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`
        float ashLeft = letGo(vAsh) - uAsh;
        if (ashLeft < 0.0) discard;
        // Whatever is about to fall has burnt out and turned grey.
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.075, 0.078), (1.0 - smoothstep(0.0, 0.16, ashLeft)) * step(0.0, uAsh));
        #include <roughnessmap_fragment>`);
  };
  material.customProgramCacheKey = () => key + '-ash';
  material.side = THREE.DoubleSide;
  material.needsUpdate = true;
  return material;
}

const TINTS = ['#121215', '#1f2024', '#33353a', '#5a5e65', '#7d838b', '#9ba2aa', '#bcc3cb'].map((c) => new THREE.Color(c));
// [how many, smallest and largest radius in metres, flatness, share of the pale tints]
const SIZES = [[4600, 0.0004, 0.00105, 0.8, 0.72], [640, 0.001, 0.0022, 0.7, 0.5], [46, 0.0022, 0.0044, 0.6, 0.1]];

function pieceMaterial(u) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute vec4 aFrom, aTo, aTurn; attribute vec4 aLook; uniform float uAsh, uAshTop; varying vec3 vAshTint;
        vec3 turned(vec3 v) {
          float a = aTurn.w + (1.0 - clamp((uAsh - aFrom.w) / aTo.w, 0.0, 1.0)) * 11.0, s = sin(a), c = cos(a);
          return v * c + cross(aTurn.xyz, v) * s + aTurn.xyz * dot(aTurn.xyz, v) * (1.0 - c);
        }`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = turned(normal);')
      .replace('#include <begin_vertex>', /* glsl */`
        vAshTint = aLook.rgb;
        float ashK = clamp((uAsh - aFrom.w) / aTo.w, 0.0, 1.0), ashRest = max(0.0, aTo.y - (1.0 - smoothstep(${HEAPED.map((v) => v.toFixed(2)).join(', ')}, uAsh)) * uAshTop) + aLook.w * 0.35;
        // Once down it rides on the heap that goes on rising under it.
        vec3 ashAt = vec3(mix(aFrom.xz, aTo.xz, 1.0 - (1.0 - ashK) * (1.0 - ashK)), mix(aFrom.y, ashRest, ashK * ashK)).xzy;
        vec3 transformed = ashAt + turned(position) * aLook.w * step(aFrom.w, uAsh);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAshTint;').replace('#include <color_fragment>', 'diffuseColor.rgb = vAshTint;');
  };
  m.customProgramCacheKey = () => 'ash-pieces';
  return m;
}
// A crooked splinter with flat sides, about one unit in radius.
function splinter(detail, flat, seed) {
  const g = (detail ? new THREE.IcosahedronGeometry(1, 0) : new THREE.OctahedronGeometry(1, 0)), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 0.78 + 0.3 * Math.sin(x * 5.1 + seed) * Math.cos(y * 4.3 - seed) + 0.16 * Math.sin(z * 7.7 + seed * 2);
    P.setXYZ(i, x * k, y * k * flat, z * k * 0.9);
  }
  g.computeVertexNormals();
  return g;
}

// Loose dust seen from close by: every grain its own shade.
let dirt = null;
function grit() {
  if (dirt) return dirt;
  const n = 256, d = new Uint8Array(n * n * 4), rnd = mulberry32(61);
  for (let i = 0; i < n * n; i++) { const v = rnd() < 0.06 ? 235 : 60 + 130 * rnd() * rnd() + 40 * rnd(); d.set([v, v, v, 255], i * 4); }
  dirt = new THREE.DataTexture(d, n, n);
  dirt.colorSpace = THREE.SRGBColorSpace; dirt.wrapS = dirt.wrapT = THREE.RepeatWrapping; dirt.generateMipmaps = true; dirt.anisotropy = 4;
  dirt.minFilter = THREE.LinearMipmapLinearFilter; dirt.magFilter = THREE.LinearFilter; dirt.needsUpdate = true;
  return dirt;
}

export class AshHeap {
  // `cake` stands at `center`, `parent` is what it lies on, `side` points straight away from the blade.
  constructor(cake, parent, center, side, renderer, seed = Math.random() * 1e6) {
    const rnd = mulberry32(seed | 0), h = Math.max(0.008, cake.h), u = this.u = uniforms();
    this.cake = cake; this.t = -1; this.owed = 0; this.renderer = renderer; this.rnd = rnd;
    u.uAshAt.value.copy(center); u.uAshSide.value.copy(side); u.uAshH.value = h;
    this.height = u.uAshTop.value = clamp(h * 0.5, 0.007, 0.019);
    this.group = new THREE.Group(); this.group.name = 'ash';
    parent.add(this.group);

    const wave = Array.from({ length: 5 }, (_, i) => [1 + i, rnd() * 6.283, 0.07 / (1 + i * 0.6)]), p0 = rnd() * 9;
    // Height of the finished heap over the board; the blade keeps a furrow open.
    this.at = (x, z) => {
      const a = Math.atan2(z, x), edge = ASH.reach * (1 + wave.reduce((s, [n, p, k]) => s + k * Math.sin(a * n + p), 0)), r = Math.hypot(x, z) / edge;
      if (r >= 1) return 0;
      const lumps = 1 + 0.13 * Math.sin(x * 230 + p0) * Math.cos(z * 260 - p0) + 0.07 * Math.sin(x * 610 - p0) * Math.sin(z * 540), d = (x * side.x + z * side.z) / 0.0035;
      return this.height * Math.min(1, (1 - r ** 1.35) * lumps * (1 - 0.3 * Math.exp(-d * d)));
    };
    this._heap(rnd);
    this._pieces(rnd, h, side);
    for (const s of [cake.base, cake.lid]) if (s?.isShell) { crumbling(s.crustMat, u); crumbling(s.batterMat, u); }
    const swap = (mesh, material) => { if (mesh) { mesh.material = crumbling(material, u); (this.own ??= []).push(material); } };
    swap(cake.base.filling?.mesh, fillingMaterial(initCakeAssets().tex));
    if (cake.base.grains) swap(cake.base.grains.mesh, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }));
    this.dust = new Steam(this.group, 90);
    this.dust.mat.uniforms.uTint.value.setRGB(0.42, 0.42, 0.43); this.dust.mat.uniforms.uOpacity.value = 0.3;
  }
  _heap(rnd) {
    const rings = 30, sides = 72, pos = [0, this.at(0, 0), 0], col = [], idx = [], uv = [0, 0], c = new THREE.Color();
    for (let r = 1; r <= rings; r++) for (let s = 0; s < sides; s++) {
      const a = s / sides * 6.28319, d = r / rings * ASH.reach * 1.25, x = Math.cos(a) * d, z = Math.sin(a) * d, y = this.at(x, z);
      pos.push(x, y > 0 ? y : -0.001, z); uv.push(x / 0.016, z / 0.016);
      const p = (r - 1) * sides + s + 1, q = (r - 1) * sides + (s + 1) % sides + 1;
      if (r === 1) idx.push(0, q, p); else idx.push(p - sides, q, p, p - sides, q - sides, q);
    }
    for (let i = 0; i < pos.length / 3; i++) { c.set('#979da5').multiplyScalar(0.7 + 0.5 * rnd() * rnd() + 0.2 * Math.sin(pos[i * 3] * 170) * Math.sin(pos[i * 3 + 2] * 190)); col.push(c.r, c.g, c.b); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    this.heap = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, normalMap: initCakeAssets().tex.crumbNormal, normalScale: new THREE.Vector2(1.6, 1.6), map: grit() }));
    this.heap.castShadow = this.heap.receiveShadow = true; this.heap.visible = false;
    this.group.add(this.heap);
  }
  _pieces(rnd, h, side) {
    const material = this.pieces = pieceMaterial(this.u), c = new THREE.Color(), v = new THREE.Vector3(), inside = this.cake.base.filling?.color;
    SIZES.forEach(([n, small, large, flat, pale], k) => {
      const from = new Float32Array(n * 4), to = new Float32Array(n * 4), turn = new Float32Array(n * 4), look = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const a = rnd() * 6.28319, r = CAKE_DIM.R * Math.sqrt(rnd()), x = Math.cos(a) * r, z = Math.sin(a) * r, y = h * (0.06 + 0.9 * rnd()), size = small + (large - small) * rnd() ** 2;
        const b = a + (rnd() - 0.5) * 0.8, far = Math.min(SPREAD, r * (0.9 + 0.75 * rnd() ** 1.2) + 0.004 * rnd() + (rnd() < 0.06 ? 0.03 * rnd() : 0));
        let tx = Math.cos(b) * far, tz = Math.sin(b) * far;
        const off = tx * side.x + tz * side.z, room = HALF_BLADE + size - Math.abs(off);
        if (room > 0) { const s = off < 0 ? -room : room; tx += side.x * s; tz += side.z * s; }
        const ty = this.at(tx, tz), start = letGo(x, y, z, side, h) + rnd() * 0.05;
        from.set([x, y, z, start], i * 4); to.set([tx, ty, tz, 0.06 + Math.sqrt(2 * Math.max(0.002, y - ty) / 1.7)], i * 4);
        v.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(); turn.set([v.x, v.y, v.z, rnd() * 6.283], i * 4);
        c.copy(TINTS[Math.floor(rnd() < pale ? 3 + rnd() * 4 : rnd() * 3)]);
        // Here and there a crumb still shows what was in the cake.
        if (inside && rnd() < 0.07) c.lerp(inside, 0.3);
        look.set([c.r, c.g, c.b, size], i * 4);
      }
      const g = new THREE.InstancedBufferGeometry(), s = splinter(k > 0, flat, k * 2.3 + 1);
      g.setAttribute('position', s.attributes.position); g.setAttribute('normal', s.attributes.normal); g.instanceCount = n;
      for (const [name, arr] of Object.entries({ aFrom: from, aTo: to, aTurn: turn, aLook: look })) g.setAttribute(name, new THREE.InstancedBufferAttribute(arr, 4));
      const mesh = new THREE.Mesh(g, material);
      mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.raycast = () => {};
      this.group.add(mesh);
    });
  }

  begin() { this.t = 0; }
  update(dt) {
    this.dust.update(dt, this.renderer);
    if (this.t < 0 || this.t >= ASH.last) return;
    const t = this.t = Math.min(ASH.last, this.t + dt), { cake, rnd } = this;
    this.u.uAsh.value = t;
    this.heap.visible = t > HEAPED[0]; this.heap.position.y = -(1 - heaped(t)) * this.height;
    // What is left of it no longer holds itself up, nor hides the light.
    if (cake) {
      cake.group.traverse((o) => { if (o.isMesh && t > 0.7) o.castShadow = false; });
      if (t >= ASH.gone) this._dropCake();
    }
    for (this.owed += (t < 1.4 ? 42 : 0) * dt; this.owed >= 1; this.owed--) {
      const a = rnd() * 6.283, r = 0.012 + 0.03 * rnd();
      this.dust.emit(Math.cos(a) * r, 0.006 + 0.02 * rnd(), Math.sin(a) * r, 0.5, [Math.cos(a) * (0.02 + 0.05 * rnd()), 0.012 + 0.03 * rnd(), Math.sin(a) * (0.02 + 0.05 * rnd())]);
    }
  }
  _dropCake() {
    const { cake } = this; if (!cake) return;
    this.cake = null;
    cake.group.removeFromParent(); cake.base.dispose(); cake.lid?.dispose();
    for (const m of this.own ?? []) m.dispose();
  }
  dispose() {
    this._dropCake();
    this.group.removeFromParent();
    this.group.traverse((o) => { o.geometry?.dispose(); });
    this.heap.material.dispose(); this.pieces.dispose(); this.dust.mat.uniforms.uTex.value.dispose(); this.dust.mat.dispose();
  }
}
