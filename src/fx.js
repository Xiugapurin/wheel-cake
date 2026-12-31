import * as THREE from 'three';
import { makeFbm } from './core/noise.js';

function puffTexture() {
  const S = 128, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S);
  const f = makeFbm(91, 2, 3, 0.45);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = x / S - 0.5, dy = y / S - 0.5, r = Math.hypot(dx, dy) * 2;
    const fall = Math.max(0, 1 - r); const n = f(x / S, y / S);
    const a = Math.pow(fall, 1.8) * THREE.MathUtils.smoothstep(n, 0.1, 0.9);
    const i = (y * S + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = a * 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  return t;
}

const PLAIN = [1, 1, 1, 1];
// Soft steam wisps. Particles live in a ring buffer; all motion is done in the
// vertex shader from spawn position/time so the CPU only writes on emit.
export class Steam {
  constructor(scene, max = 700) {
    this.max = max; this.head = 0; this.time = 0;
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    this.aSpawn = new THREE.BufferAttribute(new Float32Array(max * 4).fill(-100), 4); // t0, life, size, seed
    this.aVel = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    g.setAttribute('position', this.aPos);
    g.setAttribute('aSpawn', this.aSpawn);
    g.setAttribute('aVel', this.aVel);
    this.aLook = new THREE.BufferAttribute(new Float32Array(max * 4), 4);   // tint, and how dense
    g.setAttribute('aLook', this.aLook);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 10);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.NormalBlending,
      uniforms: { uTime: { value: 0 }, uTex: { value: puffTexture() }, uScale: { value: 600 }, uTint: { value: new THREE.Color(1.0, 0.93, 0.84) }, uOpacity: { value: 0.075 } },
      vertexShader: /* glsl */`
        attribute vec4 aSpawn, aLook; attribute vec3 aVel;
        uniform float uTime; uniform float uScale;
        varying float vA; varying float vRot; varying vec4 vLook;
        void main() {
          float age = uTime - aSpawn.x;
          float t = clamp(age / aSpawn.y, 0.0, 1.0);
          vec3 p = position + aVel * age;
          p.y += 0.02 * age * age;
          float s = aSpawn.w * 6.2831;
          p.x += sin(age * 1.7 + s) * 0.012 * age;
          p.z += cos(age * 1.3 + s * 1.7) * 0.012 * age;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float size = aSpawn.z * (0.25 + 2.0 * t);
          gl_PointSize = size * uScale / max(0.05, -mv.z);
          // Dense puffs show at once, over the cup they come from and not the one behind it.
          vA = (age < 0.0 || t >= 1.0) ? 0.0 : smoothstep(0.02, mix(0.4, 0.12, min(1.0, aLook.a / 20.0)), t) * (1.0 - t) * (1.0 - t);
          vRot = s + age * 0.4; vLook = aLook;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uTex; uniform vec3 uTint; uniform float uOpacity;
        varying float vA; varying float vRot; varying vec4 vLook;
        void main() {
          if (vA <= 0.001) discard;
          vec2 c = gl_PointCoord - 0.5;
          float cs = cos(vRot), sn = sin(vRot);
          vec2 uv = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) + 0.5;
          float a = texture2D(uTex, uv).a * vA * uOpacity * vLook.a;
          gl_FragColor = vec4(uTint * vLook.rgb, a);
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    scene.add(this.points);
  }
  // `look` is [red, green, blue, density], on top of the tint and opacity all of it has.
  emit(x, y, z, strength = 1, vel = null, look = PLAIN) {
    const i = this.head; this.head = (this.head + 1) % this.max;
    this.aPos.setXYZ(i, x + (Math.random() - 0.5) * 0.03, y, z + (Math.random() - 0.5) * 0.03);
    if (vel) this.aVel.setXYZ(i, ...vel); else this.aVel.setXYZ(i, (Math.random() - 0.5) * 0.02, 0.07 + Math.random() * 0.07, (Math.random() - 0.5) * 0.02);
    this.aSpawn.setXYZW(i, this.time, 1.6 + Math.random() * 1.6, (0.06 + Math.random() * 0.06) * (0.6 + 0.4 * strength), Math.random());
    this.aLook.setXYZW(i, look[0], look[1], look[2], look[3]);
    this.dirty = true;
  }
  update(dt, renderer) {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    this.mat.uniforms.uScale.value = renderer.domElement.height * 0.9;
    if (this.dirty) { this.aPos.needsUpdate = this.aLook.needsUpdate = this.aVel.needsUpdate = this.aSpawn.needsUpdate = true; this.dirty = false; }
  }
}

// Minimal tween runner.
export class Tweens {
  constructor() { this.list = []; }
  add(dur, fn, done, ease = easeInOut) {
    const tw = { t: 0, dur, fn, done, ease };
    this.list.push(tw); fn(0);
    return tw;
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const tw = this.list[i];
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      tw.fn(tw.ease(k));
      if (k >= 1) { this.list.splice(i, 1); tw.done?.(); }
    }
  }
}
export const easeInOut = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
export const easeOut = (k) => 1 - Math.pow(1 - k, 3);
export const easeOutBack = (k) => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);
