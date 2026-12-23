import * as THREE from 'three';
import { GRILL, COOK, holePositions } from './config.js';

// Batter as a viscous height field on the plate, stepped on the GPU.
// State texel: r = batter thickness (mm), g = doneness of the face touching metal,
// b = oil film (0..1). The terrain (cup depressions) is a second, static texture.
const NX = 224, NZ = 180;
const MM = 1000;
const R_MM = GRILL.holeR * MM, RF_MM = GRILL.holeFloorR * MM, DEPTH_MM = GRILL.holeDepth * MM;
const W_MM = GRILL.plateW * MM, D_MM = GRILL.plateD * MM;
const NCUP = GRILL.rows * GRILL.cols;
const BLOCK = 8, PX = Math.ceil(NX / BLOCK), PZ = Math.ceil(NZ / BLOCK);
export const SKIRT_REACH = 1.42;      // a lifted shell takes spilled batter out to this many cup radii

const QUAD_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const TERRAIN_FN = /* glsl */`
  uniform vec2 uCup[${NCUP}];
  // Cup profile below the plate surface (mm, negative inside a cup).
  float cupDepth(float r) {
    return -${DEPTH_MM.toFixed(1)} * (1.0 - smoothstep(${(RF_MM - 2.5).toFixed(1)}, ${R_MM.toFixed(1)}, r));
  }
  vec2 toMM(vec2 uv) { return (uv - 0.5) * vec2(${W_MM.toFixed(1)}, ${D_MM.toFixed(1)}); }
`;

function terrainMaterial(cups) {
  return new THREE.ShaderMaterial({
    uniforms: { uCup: { value: cups } },
    vertexShader: QUAD_VS,
    fragmentShader: /* glsl */`
      varying vec2 vUv; ${TERRAIN_FN}
      void main() {
        vec2 p = toMM(vUv);
        float b = 0.0, idx = -1.0, best = 1e9;
        for (int i = 0; i < ${NCUP}; i++) {
          float r = distance(p, uCup[i]);
          b = min(b, cupDepth(r));
          if (r < best) { best = r; idx = float(i); }
        }
        // A low raised lip keeps batter from running off the edge of the plate.
        vec2 e = min(vUv, 1.0 - vUv) * vec2(${NX}.0, ${NZ}.0);
        b += 6.0 * (1.0 - smoothstep(0.5, 2.5, min(e.x, e.y)));
        gl_FragColor = vec4(b, idx, best, 1.0);
      }`,
  });
}

function stepMaterial(cups) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uS: { value: null }, uT: { value: null }, uCup: { value: cups },
      uTexel: { value: new THREE.Vector2(1 / NX, 1 / NZ) },
      uPour: { value: new THREE.Vector3(0, 0, 0) },       // uv.xy, mm added at the centre this step
      uBrush: { value: new THREE.Vector3(0, 0, 0) },      // uv.xy, oil added this step
      uErase: { value: new THREE.Vector4(-1, 0, 0, 0) },  // cup index, radius mm
      uSolid: { value: new Float32Array(NCUP) },          // cups plugged by a solid shell
      uCook: { value: 0 }, uWipe: { value: 0 },
    },
    vertexShader: QUAD_VS,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uS, uT; uniform vec2 uTexel; uniform vec3 uPour, uBrush; uniform vec4 uErase;
      uniform float uSolid[${NCUP}]; uniform float uCook, uWipe;
      ${TERRAIN_FN}

      float ground(vec2 uv) {
        vec4 t = texture2D(uT, uv);
        float plug = 0.0;
        int id = int(t.g + 0.5);
        for (int i = 0; i < ${NCUP}; i++) if (i == id) plug = uSolid[i];
        // A plugged cup reads as a mound slightly above the plate so batter flows round it.
        return t.r < -0.01 && plug > 0.5 ? max(t.r, 1.5 * smoothstep(${(R_MM + 1).toFixed(1)}, ${(R_MM - 2).toFixed(1)}, t.b)) : t.r;
      }
      // How freely batter at this thickness and doneness still moves.
      float mobility(float h, float done) {
        float thin = 1.0 - smoothstep(0.4, 5.0, h);
        float set = done * (1.0 + 3.0 * thin);
        float m = clamp(h / 2.2, 0.0, 1.0);
        return m * m * (1.0 - smoothstep(0.06, 0.42, set));
      }
      // Volume crossing the edge from a to b this step (positive = leaves a).
      float flux(vec3 a, float ga, vec3 b, float gb) {
        float d = (ga + a.r) - (gb + b.r);
        float y = 0.07;                                   // yield: small slopes hold their shape
        if (d > y) return min(0.235 * a.r, 0.23 * (d - y) * mobility(a.r, a.g));
        if (d < -y) return -min(0.235 * b.r, 0.23 * (-d - y) * mobility(b.r, b.g));
        return 0.0;
      }
      void main() {
        vec3 c = texture2D(uS, vUv).rgb;
        float gc = ground(vUv);
        float h = c.r, done = c.g, vol = c.r * c.g;       // vol = doneness-weighted volume
        vec2 offs[4];
        offs[0] = vec2(uTexel.x, 0.0); offs[1] = vec2(-uTexel.x, 0.0); offs[2] = vec2(0.0, uTexel.y); offs[3] = vec2(0.0, -uTexel.y);
        for (int k = 0; k < 4; k++) {
          vec2 uv = vUv + offs[k];
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
          vec3 n = texture2D(uS, uv).rgb;
          float f = flux(c, gc, n, ground(uv));
          h -= f;
          // Outgoing batter carries this cell's doneness, incoming carries the neighbour's.
          vol -= f > 0.0 ? f * c.g : f * n.g;
        }
        h = max(h, 0.0);
        done = h > 1e-4 ? clamp(vol / h, 0.0, 4.0) : 0.0;

        vec2 p = toMM(vUv);
        if (uPour.z > 0.0) {
          float r = distance(p, toMM(uPour.xy));
          float add = uPour.z * exp(-r * r / 18.0);
          done = (done * h) / max(h + add, 1e-5);          // fresh batter dilutes what is there
          h += add;
        }
        if (h > 0.03) done += uCook;

        float oil = c.b;
        if (uBrush.z > 0.0) {
          float r = distance(p, toMM(uBrush.xy));
          oil = min(1.0, oil + uBrush.z * exp(-r * r / 220.0));
        }
        if (h > 0.03) oil = max(0.0, oil - uCook * 0.6);   // the film is used up under batter

        if (uErase.x > -0.5) {
          vec4 t = texture2D(uT, vUv);
          if (abs(t.g - uErase.x) < 0.5 && t.b < uErase.y) { h = 0.0; done = 0.0; }
        }
        if (uWipe > 0.5) { h = 0.0; done = 0.0; }
        gl_FragColor = vec4(h, done, oil, 1.0);
      }`,
  });
}

function statsMaterial(cups) {
  return new THREE.ShaderMaterial({
    uniforms: { uS: { value: null }, uPeak: { value: null }, uCup: { value: cups } },
    vertexShader: QUAD_VS,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv; uniform sampler2D uS; ${TERRAIN_FN}
      uniform sampler2D uPeak;
      void main() {
        int id = int(floor(vUv.x * ${NCUP + 1}.0));
        // The last texel reports the thickest batter anywhere on the plate.
        if (id == ${NCUP}) {
          float peak = 0.0;
          for (int j = 0; j < ${PZ}; j++) for (int i = 0; i < ${PX}; i++)
            peak = max(peak, texture2D(uPeak, (vec2(i, j) + 0.5) / vec2(${PX}.0, ${PZ}.0)).r);
          gl_FragColor = vec4(peak);
          return;
        }
        vec2 cc = vec2(0.0);
        for (int i = 0; i < ${NCUP}; i++) if (i == id) cc = uCup[i];
        float hin = 0.0, dn = 0.0, nin = 0.0, hout = 0.0, nout = 0.0, oil = 0.0;
        for (int a = 0; a < 16; a++) for (int k = 0; k < 6; k++) {
          float ang = float(a) * 0.3927, rr = (float(k) + 0.5) / 6.0 * ${(R_MM * SKIRT_REACH).toFixed(1)};
          vec2 p = cc + vec2(cos(ang), sin(ang)) * rr;
          vec3 s = texture2D(uS, p / vec2(${W_MM.toFixed(1)}, ${D_MM.toFixed(1)}) + 0.5).rgb;
          float w = rr;                                   // area weight of the ring
          if (rr < ${(R_MM - 1.5).toFixed(1)}) { hin += (s.r + cupDepth(rr) + ${DEPTH_MM.toFixed(1)}) * w * step(0.05, s.r); dn += s.g * s.r * w; nin += w; oil += s.b * w; }
          else if (rr > ${(R_MM + 1.0).toFixed(1)}) { hout += s.r * w; nout += w; }
        }
        // Mean batter level above the cup floor, mean doneness, mean spill thickness, oil.
        gl_FragColor = vec4(hin / nin, dn / max(1e-4, hin), hout / nout, oil / nin);
      }`,
  });
}

// Max batter thickness over BLOCK×BLOCK tiles of the state texture.
function peakMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uS: { value: null } },
    vertexShader: QUAD_VS,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv; uniform sampler2D uS;
      void main() {
        vec2 o = floor(vUv * vec2(${PX}.0, ${PZ}.0)) * ${BLOCK}.0;
        float peak = 0.0;
        for (int j = 0; j < ${BLOCK}; j++) for (int i = 0; i < ${BLOCK}; i++)
          peak = max(peak, texture2D(uS, (o + vec2(i, j) + 0.5) / vec2(${NX}.0, ${NZ}.0)).r);
        gl_FragColor = vec4(peak);
      }`,
  });
}

export class Batter {
  constructor(renderer, grillRoot) {
    this.renderer = renderer;
    const holes = holePositions();
    this.cups = holes.map((h) => new THREE.Vector2(h.x * MM, h.z * MM));
    // Full floats: per-step cooking increments are far below half-float resolution.
    const linear = renderer.extensions.has('OES_texture_float_linear') ? THREE.LinearFilter : THREE.NearestFilter;
    const rt = () => new THREE.WebGLRenderTarget(NX, NZ, {
      type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false,
      minFilter: linear, magFilter: linear, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
    });
    this.a = rt(); this.b = rt(); this.terrain = rt();
    this.statsRT = new THREE.WebGLRenderTarget(NCUP + 1, 1, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.peakRT = new THREE.WebGLRenderTarget(PX, PZ, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.step = stepMaterial(this.cups);
    this.statsMat = statsMaterial(this.cups);
    this.peakMat = peakMaterial();
    this.statsMat.uniforms.uPeak.value = this.peakRT.texture;
    this._draw(terrainMaterial(this.cups), this.terrain);
    this.step.uniforms.uT.value = this.terrain.texture;
    this.stats = holes.map(() => ({ level: 0, fill: 0, done: 0, spill: 0, oil: 0 }));
    this._statsBuf = new Float32Array((NCUP + 1) * 4);
    this._probeBuf = new Float32Array(4);
    this._frame = 0; this._reading = false;
    // The sim only steps while there is batter on the plate or input to apply; an empty
    // or oil-only plate does not change.
    this.live = false; this._touched = 0;
    this.pour = null;                 // { u, v, u0, v0, rate }: where the stream is, where it was a frame ago, mm/s
    this.brush = null; this._erase = []; this._wipe = false;
    this.solid = this.step.uniforms.uSolid.value;
    this.mesh = this._buildMesh();
    grillRoot.add(this.mesh);
  }

  _draw(mat, target) {
    const r = this.renderer, prev = r.getRenderTarget(), xr = r.xr.enabled;
    r.xr.enabled = false;
    this.quad.material = mat;
    r.setRenderTarget(target); r.render(this.quad, this.cam); r.setRenderTarget(prev);
    r.xr.enabled = xr;
  }

  // Plate-local metres → state texture uv.
  uvOf(x, z) { return [x / GRILL.plateW + 0.5, z / GRILL.plateD + 0.5]; }

  wipe() { this._wipe = true; }
  eraseCup(i) { this._erase.push(i); }

  // Below this thickness (mm) nothing cooks and the film neither shows nor visibly moves.
  static EMPTY = 0.03;

  get idle() { return !this.live; }

  update(dt) {
    this._frame++;
    if (this.pour || this.brush || this._erase.length || this._wipe) { this.live = true; this._touched = this._frame; }
    if (!this.live) return;
    const u = this.step.uniforms;
    const n = THREE.MathUtils.clamp(Math.round(dt * 660), 4, 22);
    const cook = dt / n / COOK.secondsToGolden;
    for (let k = 0; k < n; k++) {
      u.uS.value = this.a.texture;
      u.uCook.value = cook;
      if (this.pour) {
        const p = this.pour, t = (k + 0.5) / n;
        u.uPour.value.set(p.u0 + (p.u - p.u0) * t, p.v0 + (p.v - p.v0) * t, p.rate * dt / n);
      } else u.uPour.value.z = 0;
      if (this.brush) u.uBrush.value.set(this.brush.u, this.brush.v, this.brush.rate * dt / n); else u.uBrush.value.z = 0;
      if (k === 0 && this._erase.length) u.uErase.value.set(this._erase.shift(), R_MM * SKIRT_REACH, 0, 0); else u.uErase.value.x = -1;
      u.uWipe.value = k === 0 && this._wipe ? 1 : 0;
      this._draw(this.step, this.b);
      [this.a, this.b] = [this.b, this.a];
    }
    this._wipe = false;
    this.material.userData.uniforms.uS.value = this.a.texture;
    if (this._frame % 4 === 0 && !this._reading) this._readStats();
  }

  async _readStats() {
    this._reading = true;
    const issued = this._frame;
    this.peakMat.uniforms.uS.value = this.a.texture;
    this._draw(this.peakMat, this.peakRT);
    this.statsMat.uniforms.uS.value = this.a.texture;
    this._draw(this.statsMat, this.statsRT);
    try {
      await this.renderer.readRenderTargetPixelsAsync(this.statsRT, 0, 0, NCUP + 1, 1, this._statsBuf);
      for (let i = 0; i < NCUP; i++) {
        const s = this.stats[i], level = this._statsBuf[i * 4];
        s.level = level / MM;                              // mean batter depth in the cup (m)
        s.fill = level / DEPTH_MM;
        s.done = this._statsBuf[i * 4 + 1];
        s.spill = this._statsBuf[i * 4 + 2] / MM;
        s.oil = this._statsBuf[i * 4 + 3];
      }
      if (issued > this._touched && this._statsBuf[NCUP * 4] < Batter.EMPTY) this.live = false;
    } catch { /* context lost mid-read; next frame retries */ }
    this._reading = false;
  }

  // Batter surface at a plate-local point (m, plate top = 0), or null where it is dry. Read
  // back without stalling the GPU, so the answer is a few frames old.
  async probe(x, z) {
    if (!this.live) return null;
    const i = THREE.MathUtils.clamp(Math.floor((x / GRILL.plateW + 0.5) * NX), 0, NX - 1), j = THREE.MathUtils.clamp(Math.floor((z / GRILL.plateD + 0.5) * NZ), 0, NZ - 1);
    await this.renderer.readRenderTargetPixelsAsync(this.a, i, j, 1, 1, this._probeBuf);
    const h = this._probeBuf[0];
    if (h < 0.12) return null;
    const r = Math.min(...this.cups.map((c) => Math.hypot(x * MM - c.x, z * MM - c.y)));
    return (h - DEPTH_MM * (1 - THREE.MathUtils.smoothstep(r, RF_MM - 2.5, R_MM))) / MM;
  }

  // Reads the batter around one cup on a polar grid: rows are rings (centre → skirt
  // reach), columns are sectors. Each sample is { h (m), level (m above cup floor), done }.
  sample(i, rings = 16, sectors = 48) {
    const c = this.cups[i], reach = R_MM * SKIRT_REACH;
    const px = Math.ceil(reach / (W_MM / NX)) + 2;
    const cx = Math.round((c.x / W_MM + 0.5) * NX), cz = Math.round((c.y / D_MM + 0.5) * NZ);
    const x0 = THREE.MathUtils.clamp(cx - px, 0, NX - 1), z0 = THREE.MathUtils.clamp(cz - px, 0, NZ - 1);
    const w = Math.min(NX, cx + px) - x0, hgt = Math.min(NZ, cz + px) - z0;
    const buf = new Float32Array(w * hgt * 4);
    this.renderer.readRenderTargetPixels(this.a, x0, z0, w, hgt, buf);
    const tex = (x, z, ch) => buf[(THREE.MathUtils.clamp(z, 0, hgt - 1) * w + THREE.MathUtils.clamp(x, 0, w - 1)) * 4 + ch];
    const at = (xmm, zmm, ch) => {
      const fx = (xmm / W_MM + 0.5) * NX - 0.5 - x0, fz = (zmm / D_MM + 0.5) * NZ - 0.5 - z0;
      const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
      return (tex(ix, iz, ch) * (1 - tx) + tex(ix + 1, iz, ch) * tx) * (1 - tz) + (tex(ix, iz + 1, ch) * (1 - tx) + tex(ix + 1, iz + 1, ch) * tx) * tz;
    };
    const others = this.cups.filter((_, k) => k !== i);
    const out = [];
    for (let r = 0; r <= rings; r++) {
      const rr = (r / rings) * reach, row = [];
      for (let s = 0; s < sectors; s++) {
        const a = (s / sectors) * Math.PI * 2, x = c.x + Math.cos(a) * rr, z = c.y + Math.sin(a) * rr;
        // Spill closer to a neighbouring cup belongs to that neighbour.
        const mine = rr <= R_MM || others.every((o) => Math.hypot(x - o.x, z - o.y) > rr);
        const h = mine ? Math.max(0, at(x, z, 0)) : 0;
        const floor = rr < R_MM ? DEPTH_MM * (1 - THREE.MathUtils.smoothstep(rr, RF_MM - 2.5, R_MM)) : 0;
        row.push({ h: h / MM, level: (h + DEPTH_MM - floor) / MM, done: at(x, z, 1) });
      }
      out.push(row);
    }
    return { rings, sectors, reach: reach / MM, rows: out };
  }

  _buildMesh() {
    const geo = new THREE.PlaneGeometry(GRILL.plateW, GRILL.plateD, NX - 1, NZ - 1);
    geo.rotateX(-Math.PI / 2);
    // PlaneGeometry's v runs opposite to +Z after the rotation; the state texture's v follows +Z.
    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - uv.getY(k));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.4);
    const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
    const m = this.material = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.22 });
    m.userData.uniforms = {
      uS: { value: this.a.texture }, uT: { value: this.terrain.texture },
      uTexel: { value: new THREE.Vector2(1 / NX, 1 / NZ) }, uSize: { value: new THREE.Vector2(GRILL.plateW, GRILL.plateD) },
      uRamp: { value: ['#e6d39c', '#e2c47c', '#cda43c', '#a56a1c', '#623812', '#1e140e'].map(lin) },
      uRampPos: { value: [0.0, 0.3, 0.75, 1.05, 1.4, 1.75] },
      uBubble: { value: null }, uBubbleN: { value: null },
    };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, m.userData.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', /* glsl */`#include <common>
          uniform sampler2D uS, uT; uniform vec2 uTexel, uSize;
          varying vec3 vState; varying vec2 vSimUv;
          float surf(vec2 uv) { return (texture2D(uT, uv).r + texture2D(uS, uv).r) * 0.001; }`)
        .replace('#include <beginnormal_vertex>', /* glsl */`
          vec3 st = texture2D(uS, uv).rgb;
          vState = st; vSimUv = uv;
          float hL = surf(uv - vec2(uTexel.x, 0.0)), hR = surf(uv + vec2(uTexel.x, 0.0));
          float hD = surf(uv - vec2(0.0, uTexel.y)), hU = surf(uv + vec2(0.0, uTexel.y));
          vec3 objectNormal = normalize(vec3(-(hR - hL) / (2.0 * uTexel.x * uSize.x), 1.0, -(hU - hD) / (2.0 * uTexel.y * uSize.y)));`)
        .replace('#include <begin_vertex>', /* glsl */`
          vec3 transformed = vec3(position);
          // Dry cells sink just under the metal so the film's edge meets it cleanly.
          transformed.y = surf(uv) - (st.r < 0.12 ? 0.0006 : 0.0);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', /* glsl */`#include <common>
          varying vec3 vState; varying vec2 vSimUv;
          uniform sampler2D uBubble; uniform vec2 uSize;
          uniform vec3 uRamp[6]; uniform float uRampPos[6];
          vec3 bakeRamp(float b) { vec3 c = uRamp[0]; for (int i = 0; i < 5; i++) c = mix(c, uRamp[i + 1], smoothstep(uRampPos[i], uRampPos[i + 1], b)); return c; }
          float gSet; float gBub; float gThin;`)
        .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
          {
            if (vState.r < 0.14) discard;
            float done = vState.g;
            gThin = 1.0 - smoothstep(0.5, 4.5, vState.r);
            vec2 buv = vSimUv * uSize / 0.072;
            vec2 bub = texture2D(uBubble, buv).rg;
            gSet = smoothstep(0.0, 0.9, done * (1.0 + 2.0 * gThin));
            gBub = smoothstep(bub.g, bub.g + 0.12, done * 0.9) * (1.0 - 0.6 * gThin);
            // Thick batter only sets on top; a thin film cooks straight through like a crepe.
            float b = mix(0.32 * gSet, done * 1.25, gThin * gThin);
            vec3 col = bakeRamp(b);
            col *= mix(1.0, 0.72 + 0.56 * bub.r, gBub);
            diffuseColor.rgb = col;
          }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.15, 0.62, gSet);')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= (1.0 - gSet);');
    };
    const mesh = new THREE.Mesh(geo, m);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }

  setBubbleTexture(tex) { this.material.userData.uniforms.uBubble.value = tex; }
  get oilTexture() { return this.a.texture; }
}

export const BATTER_DIM = { NX, NZ };
