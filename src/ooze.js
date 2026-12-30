import * as THREE from 'three';
import { BOARD_RELIEF_GLSL } from './knife.js';
import { LAYOUT } from './layout.js';

// What runs out of a cut cake, as thin viscoplastic films: one height field on each cut
// face (a vertical wall) and one on the cutting board, all stepped on the GPU.
// State texel: r = film thickness (m), g = fraction of it that is raw batter (the rest is filling).
//
// Both use the lubrication flux of a Bingham fluid (Liu & Mei 1989, Balmforth et al. 2006):
//   q = ρg·S · Y²(3h − Y) / (6μ),   Y = max(0, h − τy / (ρg·|S|))
// where S is the driving slope (gravity along the surface minus the free-surface gradient)
// and Y the thickness of the layer that has yielded. With τy = 0 this is the Newtonian h³/(3μ).

const G = 9.81;
const BD = LAYOUT.board;
// Room for the most overfull cake the game can make, at half a millimetre per cell.
export const FACE = { w: 0.128, h: 0.104, nx: 256, ny: 208 };
export const BOARD_SIM = { nx: Math.round(BD.w * 1000), ny: Math.round(BD.d * 1000) };
const FACE_DX = FACE.w / FACE.nx, BOARD_DX = BD.w / BOARD_SIM.nx;
const BAND = 0.002;                 // strip of board in front of a face that receives what runs off it
export const FOOT_R = 0.0285;       // radius of a cake's contact patch on the board
const WET = 0.00012;                // film thinner than this is not counted as spread
const WALL_CAP = 0.0022;            // thickest coat a cut face holds by yield stress alone
// Share of a strand hanging in air (below the face outline) that drops one cell per step. A
// viscous strand necks and thins slowly rather than free-falling, and only a slow one stays
// thick enough to be seen joining the face to the pool.
const AIR_FALL = 0.05;

// Apparent viscosity μ (Pa·s), yield stress τy (Pa) and density (kg/m³) of each filling when the
// cake is baked just right. These are order-of-magnitude figures, not measurements: pastry cream
// 10–100 Pa·s with a yield of tens of Pa, ganache about half that, bean and taro pastes are
// stiff Bingham pastes with yields near 1 kPa, and the two chopped fillings do not flow at all.
// Marshmallow is far more viscous than it is stiff, so it creeps where a mash stands.
const FILLING = {
  custard: { mu: 10, tau: 16, rho: 1100 },
  chocolate: { mu: 14, tau: 15, rho: 1200 },
  redbean: { mu: 900, tau: 900, rho: 1250 },
  taro: { mu: 600, tau: 650, rho: 1150 },
  peanut: { mu: 1500, tau: 1400, rho: 1000 },
  radish: { mu: 3000, tau: 3000, rho: 1000 },
  bubbletea: { mu: 11, tau: 16, rho: 1080 },
  oreo: { mu: 130, tau: 45, rho: 700 },
  cheesepotato: { mu: 500, tau: 520, rho: 1050 },
  lobster: { mu: 90, tau: 70, rho: 1050 },
};
const BATTER = { mu: 2.5, tau: 0.8, rho: 1050 };

// Heat sets the filling (egg and starch gel, water is driven off), so both μ and τy climb
// exponentially with doneness, and faster still once it starts to dry past golden. The gel
// network that gives the yield stress forms later than the thickening, hence its steeper slope.
export function fillingRheology(flavor, done) {
  const f = FILLING[flavor] ?? FILLING.custard;
  const dry = 6 * Math.pow(Math.max(0, done - 1.1), 1.5);
  return { mu: f.mu * Math.exp(3.2 * (done - 1) + dry), tau: f.tau * Math.exp(4.6 * (done - 1) + dry), rho: f.rho };
}
// A mix flows like its parts by volume: stiffness averages on a log scale, density directly.
export function mixRheology(flavors, done) {
  let mu = 0, tau = 0, rho = 0, sum = 0;
  for (const [id, ml] of Object.entries(flavors)) { const f = fillingRheology(id, done); mu += Math.log(f.mu) * ml; tau += Math.log(f.tau) * ml; rho += f.rho * ml; sum += ml; }
  return sum > 0 ? { mu: Math.exp(mu / sum), tau: Math.exp(tau / sum), rho: rho / sum } : fillingRheology('custard', done);
}
// Batter that has not set yet thickens as its starch begins to gelatinise.
export function batterRheology(done) {
  const k = Math.exp(2.2 * Math.max(0, done));
  return { mu: BATTER.mu * k, tau: BATTER.tau * k, rho: BATTER.rho };
}
// How far the set crumb reaches in from the mould (m). Heat conducts in, so the front
// advances with the square root of time; a full shell is cooked through at about 0.66.
export function cookedDepth(done) { return 0.0185 * Math.sqrt(Math.max(0, done)); }

// A pocket of fluid behind a cut face, drained through the opening by the same Bingham
// flux taken over the pocket as a whole: head H over depth L gives the pressure gradient.
// A `confined` pocket is held between two shells, so it shears against both (plane
// Poiseuille flow of a Bingham fluid: twice the yield threshold, a quarter of the flux).
export class Reservoir {
  constructor({ volume, area, depth, width, mu, tau, rho, push = 0, confined = false }) {
    Object.assign(this, { v: volume, v0: volume, area, depth, width, mu, tau, rho, push, confined, out: 0, rate: 0 });
  }
  step(dt, exposure) {
    this.rate = 0;
    if (this.v <= 1e-10 || exposure <= 0) return 0;
    const H = this.v / this.area;
    const drive = (this.rho * G * H + this.push) / this.depth;
    let q;
    if (this.confined) {
      const x = Math.min(1, 2 * this.tau / (drive * H));
      q = drive * H * H * H / (12 * this.mu) * (1 - 1.5 * x + 0.5 * x * x * x);
    } else {
      const Y = Math.max(0, H - this.tau / drive);
      q = drive * Y * Y * (3 * H - Y) / (6 * this.mu);
    }
    const Q = Math.min(q * this.width * exposure, 0.5 * this.v / dt);
    this.v -= Q * dt; this.out += Q * dt; this.rate = Q;
    return Q;
  }
}

const QUAD_VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const RHEO_GLSL = /* glsl */`
  uniform vec2 uLnMu, uTau, uRhoG;   // x: filling, y: batter
  uniform float uDt;
  // A sagging coat does not come down as an even curtain: a few lobes, centimetres apart, lead.
  float rill(float u) { return clamp(1.0 + 0.3 * sin(u * 13.0 + 1.3) + 0.15 * sin(u * 31.0 + 4.1), 0.4, 1.6); }
  // Thickness moving down a vertical wall out of cell U this step, given the Bingham flux d
  // already worked out for it. A wall cannot carry an arbitrarily thick coat: past a few
  // millimetres the outer layer shears off whatever the yield stress, and past a little over twice that it drops.
  float wallRun(float d, vec2 U, float u) {
    if (d < 0.0) return d;
    float h = U.x, e = max(0.0, h - ${WALL_CAP.toFixed(4)});
    float forced = mix(uRhoG.x, uRhoG.y, U.y) * e * e * (3.0 * h - e) / (6.0 * exp(mix(uLnMu.x, uLnMu.y, U.y))) * uDt / ${FACE_DX.toExponential(4)};
    return min(0.2 * h, max(d, forced) * rill(u) + 0.2 * max(0.0, h - ${(2.5 * WALL_CAP).toFixed(4)}));
  }
  // Thickness leaving the foot of a vertical face this step.
  float wallOut(vec2 U, float u) {
    float h = U.x;
    if (h < 1e-7) return 0.0;
    float rg = mix(uRhoG.x, uRhoG.y, U.y);
    float Y = max(0.0, h - mix(uTau.x, uTau.y, U.y) / rg);
    float q = rg * Y * Y * (3.0 * h - Y) / (6.0 * exp(mix(uLnMu.x, uLnMu.y, U.y)));
    return wallRun(q * uDt / ${FACE_DX.toExponential(4)}, U, u);
  }
`;

function stepMaterial(board) {
  const uniforms = {
    uS: { value: null }, uTexel: { value: new THREE.Vector2() }, uDx: { value: board ? BOARD_DX : FACE_DX },
    uDt: { value: 0 }, uGrav: { value: new THREE.Vector2(0, board ? 0 : -1) }, uKappa: { value: board ? 1 : 0.12 },
    uLnMu: { value: new THREE.Vector2() }, uTau: { value: new THREE.Vector2() }, uRhoG: { value: new THREE.Vector2(1, 1) },
  };
  if (board) Object.assign(uniforms, {
    uFoot: { value: [new THREE.Vector4(), new THREE.Vector4()] },     // centre xz, outward face normal xz
    uFaceT: { value: [new THREE.Vector3(), new THREE.Vector3()] },    // face tangent xz, u direction (0 = face absent)
    uFace0: { value: null }, uFace1: { value: null }, uMask: { value: null },
  });
  else Object.assign(uniforms, { uMask: { value: null }, uEmit: { value: new THREE.Vector3() } });
  return new THREE.ShaderMaterial({
    uniforms, vertexShader: QUAD_VS,
    fragmentShader: /* glsl */`
      precision highp float;
      varying vec2 vUv;
      uniform sampler2D uS, uMask; uniform vec2 uTexel, uGrav; uniform float uDx, uKappa;
      ${RHEO_GLSL}
      ${board ? /* glsl */`
        uniform vec4 uFoot[2]; uniform vec3 uFaceT[2]; uniform sampler2D uFace0, uFace1;
        ${BOARD_RELIEF_GLSL}
        float ground(vec2 uv) {
          vec2 p = (uv - 0.5) * vec2(${BD.w.toFixed(4)}, ${BD.d.toFixed(4)});
          float g = boardRelief(p * 1000.0) * 0.001;
          // The two halves stand on the board; fluid goes round them, not under.
          for (int i = 0; i < 2; i++) {
            if (uFaceT[i].z == 0.0) continue;
            vec2 d = p - uFoot[i].xy;
            g += 0.012 * smoothstep(0.0, 0.0015, min(${FOOT_R.toFixed(4)} - length(d), -dot(d, uFoot[i].zw)));
          }
          return g;
        }
        vec2 faceGain(sampler2D face, vec4 foot, vec3 ft, vec2 p) {
          if (ft.z == 0.0) return vec2(0.0);
          vec2 d = p - foot.xy;
          float s = dot(d, ft.xy), n = dot(d, foot.zw);
          if (n <= 0.0 || n >= ${BAND.toFixed(4)} || abs(s) >= ${(FACE.w / 2).toFixed(4)}) return vec2(0.0);
          vec2 uv = vec2(0.5 + ft.z * s / ${FACE.w.toFixed(4)}, ${(0.5 / FACE.ny).toFixed(6)});
          vec2 F = texture2D(face, uv).rg;
          return vec2((texture2D(uMask, uv).a > 0.5 ? wallOut(F, uv.x) : ${AIR_FALL.toFixed(3)} * F.x) * ${(FACE_DX / BAND).toFixed(5)}, F.g);
        }` : /* glsl */`
        uniform vec3 uEmit;
        float ground(vec2 uv) { return 0.0; }
        // The film clings to the cut face; past its outline there is only air to fall through.
        bool wall(vec2 uv) { return texture2D(uMask, uv).a > 0.5; }`}

      // Thickness crossing from this cell to a neighbour this step (positive leaves).
      // slopeT is the driving slope across the edge; the film yields on the full vector.
      float edge(vec2 C, float sC, vec2 N, float sN, float gE, float slopeT) {
        float level = -uKappa * (sN - sC) / uDx;
        float slopeE = gE + level;
        vec2 U = slopeE > 0.0 ? C : N;
        float h = U.x;
        if (h < 1e-7 || abs(slopeE) < 1e-9) return 0.0;
        float rg = mix(uRhoG.x, uRhoG.y, U.y);
        float drive = rg * length(vec2(slopeE, slopeT));
        float Y = max(0.0, h - mix(uTau.x, uTau.y, U.y) / max(drive, 1e-4));
        float d = rg * slopeE * Y * Y * (3.0 * h - Y) / (6.0 * exp(mix(uLnMu.x, uLnMu.y, U.y))) * uDt / uDx;
        // The share that only levels the surface may not carry it past level: that is what
        // keeps a thin, runny film stable at this step size however low its viscosity.
        float dl = d * level / slopeE, cap = 0.12 * abs(sN - sC);
        d += clamp(dl, -cap, cap) - dl;
        return clamp(d, -0.2 * h, 0.2 * h);
      }
      void main() {
        vec2 S[9]; float s[9];
        for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) {
          vec2 uv = clamp(vUv + vec2(float(i - 1), float(j - 1)) * uTexel, 0.5 * uTexel, 1.0 - 0.5 * uTexel);
          S[j * 3 + i] = texture2D(uS, uv).rg;
          s[j * 3 + i] = ground(uv) + S[j * 3 + i].x;
        }
        vec2 C = S[4];
        float h = C.x, bat = C.x * C.y;
        // Neighbours E, W, N, S with the two cells that flank each edge on either side.
        float f, t;
        ${board ? /* glsl */`
          if (vUv.x + uTexel.x < 1.0) {
            t = -((s[7] + s[8]) - (s[1] + s[2])) / (4.0 * uDx);
            f = edge(C, s[4], S[5], s[5], 0.0, t); h -= f; bat -= f * (f > 0.0 ? C.y : S[5].y);
          }
          if (vUv.x - uTexel.x > 0.0) {
            t = -((s[6] + s[7]) - (s[0] + s[1])) / (4.0 * uDx);
            f = edge(C, s[4], S[3], s[3], 0.0, t); h -= f; bat -= f * (f > 0.0 ? C.y : S[3].y);
          }
          if (vUv.y + uTexel.y < 1.0) {
            t = -((s[5] + s[8]) - (s[3] + s[6])) / (4.0 * uDx);
            f = edge(C, s[4], S[7], s[7], 0.0, t); h -= f; bat -= f * (f > 0.0 ? C.y : S[7].y);
          }
          if (vUv.y - uTexel.y > 0.0) {
            t = -((s[2] + s[5]) - (s[0] + s[3])) / (4.0 * uDx);
            f = edge(C, s[4], S[1], s[1], 0.0, t); h -= f; bat -= f * (f > 0.0 ? C.y : S[1].y);
          }
          vec2 p = (vUv - 0.5) * vec2(${BD.w.toFixed(4)}, ${BD.d.toFixed(4)});
          vec2 a = faceGain(uFace0, uFoot[0], uFaceT[0], p), b = faceGain(uFace1, uFoot[1], uFaceT[1], p);
          h += a.x + b.x; bat += a.x * a.y + b.x * b.y;` : /* glsl */`
          bool wC = wall(vUv);
          vec2 ex = vec2(uTexel.x, 0.0), ey = vec2(0.0, uTexel.y);
          if (wC && vUv.x + uTexel.x < 1.0 && wall(vUv + ex)) {
            t = uGrav.y - uKappa * ((s[7] + s[8]) - (s[1] + s[2])) / (4.0 * uDx);
            f = edge(C, s[4], S[5], s[5], uGrav.x, t); h -= f; bat -= f * (f > 0.0 ? C.y : S[5].y);
          }
          if (wC && vUv.x - uTexel.x > 0.0 && wall(vUv - ex)) {
            t = uGrav.y - uKappa * ((s[6] + s[7]) - (s[0] + s[1])) / (4.0 * uDx);
            f = edge(C, s[4], S[3], s[3], -uGrav.x, t); h -= f; bat -= f * (f > 0.0 ? C.y : S[3].y);
          }
          if (vUv.y + uTexel.y < 1.0) {
            // From above: a film on the wall runs down by the flux law, one in the air simply falls.
            if (wall(vUv + ey)) {
              t = uGrav.x - uKappa * ((s[5] + s[8]) - (s[3] + s[6])) / (4.0 * uDx);
              f = -wallRun(-edge(C, s[4], S[7], s[7], uGrav.y, t), S[7], vUv.x);
              if (!wC) f = min(f, 0.0);
            } else f = -${AIR_FALL.toFixed(3)} * S[7].x;
            h -= f; bat -= f * (f > 0.0 ? C.y : S[7].y);
          }
          if (!wC) f = ${AIR_FALL.toFixed(3)} * C.x;
          else if (vUv.y - uTexel.y <= 0.0) f = wallOut(C, vUv.x);
          else {
            t = uGrav.x - uKappa * ((s[2] + s[5]) - (s[0] + s[3])) / (4.0 * uDx);
            f = wallRun(edge(C, s[4], S[1], s[1], -uGrav.y, t), C, vUv.x);
            if (!wall(vUv - ey)) f = max(f, 0.0);
          }
          h -= f; bat -= f * (f > 0.0 ? C.y : S[1].y);
          vec3 add = texture2D(uMask, vUv).rgb * uEmit * uDt;
          h += add.r + add.g + add.b; bat += add.g + add.b;`}
        h = max(h, 0.0);
        gl_FragColor = vec4(h, h > 1e-8 ? clamp(bat / h, 0.0, 1.0) : 0.0, 0.0, 1.0);
      }`,
  });
}

class Film {
  constructor(renderer, nx, ny, board) {
    this.renderer = renderer; this.nx = nx; this.ny = ny;
    const linear = renderer.extensions.has('OES_texture_float_linear') ? THREE.LinearFilter : THREE.NearestFilter;
    const rt = () => new THREE.WebGLRenderTarget(nx, ny, {
      type: THREE.FloatType, format: THREE.RGBAFormat, depthBuffer: false,
      minFilter: linear, magFilter: linear, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
    });
    this.a = rt(); this.b = rt();
    this.mat = stepMaterial(board);
    this.mat.uniforms.uTexel.value.set(1 / nx, 1 / ny);
    this.buf = new Float32Array(nx * ny * 4); this.prev = new Float32Array(nx * ny);
    this.reading = false;
    this.stats = { area: 0, volume: 0, moved: 0, batter: 0 };
    this.clear();
  }
  get texture() { return this.a.texture; }
  clear() {
    const r = this.renderer, prev = r.getRenderTarget(), col = r.getClearColor(new THREE.Color()), al = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    for (const t of [this.a, this.b]) { r.setRenderTarget(t); r.clear(true, false, false); }
    r.setClearColor(col, al); r.setRenderTarget(prev);
    this.prev.fill(0); this.gen = (this.gen ?? 0) + 1;
    Object.assign(this.stats, { area: 0, volume: 0, moved: 0, batter: 0 });
  }
  step(quad, cam) {
    const r = this.renderer, prev = r.getRenderTarget();
    this.mat.uniforms.uS.value = this.a.texture;
    quad.material = this.mat;
    r.setRenderTarget(this.b); r.render(quad, cam); r.setRenderTarget(prev);
    [this.a, this.b] = [this.b, this.a];
  }
  // Reads the whole field back and measures it. `each(i, j, h)` is called for every wet cell.
  async measure(dx, each) {
    if (this.reading) return false;
    this.reading = true;
    const gen = this.gen;
    try { await this.renderer.readRenderTargetPixelsAsync(this.a, 0, 0, this.nx, this.ny, this.buf); } catch { this.reading = false; return false; }
    this.reading = false;
    if (gen !== this.gen) return false;
    let wet = 0, vol = 0, moved = 0, bat = 0;
    const { buf, prev, nx, ny } = this;
    for (let k = 0, n = nx * ny; k < n; k++) {
      const h = buf[k * 4];
      moved += Math.abs(h - prev[k]); prev[k] = h;
      if (h <= 0) continue;
      vol += h; bat += h * buf[k * 4 + 1];
      if (h > WET) { wet++; each?.(k % nx, (k / nx) | 0, h); }
    }
    const cell = dx * dx;
    Object.assign(this.stats, { area: wet * cell, volume: vol * cell, moved: moved * cell, batter: bat * cell });
    return true;
  }
}

const lin = (c) => new THREE.Color(c).convertSRGBToLinear();

// Displaced, lit surface for one film. On the board the sheet lies in XZ (y up); on a
// face it stands in XY and swells along +Z.
function liquidMesh(board, detail, extra = {}) {
  const geo = board
    ? new THREE.PlaneGeometry(BD.w, BD.d, BOARD_SIM.nx, BOARD_SIM.ny).rotateX(-Math.PI / 2)
    : new THREE.PlaneGeometry(FACE.w, FACE.h, FACE.nx, FACE.ny).translate(0, FACE.h / 2, 0);
  if (board) { const uv = geo.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - uv.getY(k)); }
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.3);
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.25, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.2,
    sheen: 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xfff0b0),
    normalMap: detail, normalScale: new THREE.Vector2(1, 1), transparent: true,
  });
  const dx = board ? BOARD_DX : FACE_DX;
  m.userData.uniforms = {
    uS: { value: null }, uTexel: { value: new THREE.Vector2(1 / (board ? BOARD_SIM.nx : FACE.nx), 1 / (board ? BOARD_SIM.ny : FACE.ny)) },
    uFlip: { value: 1 }, uColF: { value: new THREE.Color() }, uColB: { value: lin('#ecdca4') },
    uRough: { value: 0.25 }, uLumpy: { value: 0 }, uGloss: { value: 0.5 },
    ...extra,
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, m.userData.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        uniform sampler2D uS; uniform vec2 uTexel; uniform float uFlip;
        varying vec2 vFilm;
        vec2 simUv(vec2 uv) { return vec2(uFlip > 0.0 ? uv.x : 1.0 - uv.x, uv.y); }
        // Thickness as drawn: blurred, so the rim of a yield-stress film rounds over the way
        // surface tension rounds it instead of standing as a step. On a cut face the coat is
        // millimetres thick on half-millimetre cells, so it needs the wider kernel to read as a bead.
        float soft(vec2 uv) {
          vec2 q = simUv(uv);
          ${board ? /* glsl */`
          vec2 o = 1.6 * uTexel;
          return 0.32 * texture2D(uS, q).r + 0.17 * (texture2D(uS, q + vec2(o.x, 0.0)).r + texture2D(uS, q - vec2(o.x, 0.0)).r
            + texture2D(uS, q + vec2(0.0, o.y)).r + texture2D(uS, q - vec2(0.0, o.y)).r);` : /* glsl */`
          float a = 0.16 * texture2D(uS, q).r, b = 0.0, c = 0.0;
          for (int k = 0; k < 6; k++) {
            float t = float(k) * 1.0472;
            b += texture2D(uS, q + 2.0 * uTexel * vec2(cos(t), sin(t))).r;
            c += texture2D(uS, q + 4.2 * uTexel * vec2(cos(t + 0.5236), sin(t + 0.5236))).r;
          }
          return a + 0.09 * b + 0.05 * c;`}
        }
        ${board ? /* glsl */`
          ${BOARD_RELIEF_GLSL}
          uniform vec4 uFoot[2]; uniform vec3 uFaceT[2]; uniform sampler2D uFace0, uFace1;
          // Where a film comes down a cut face onto the board, the two meet in a meniscus.
          vec2 foot(sampler2D face, vec4 ft, vec3 tg, vec2 p) {
            if (tg.z == 0.0) return vec2(0.0);
            vec2 d = p - ft.xy;
            float s = dot(d, tg.xy), n = dot(d, ft.zw);
            if (abs(s) >= ${(FACE.w / 2).toFixed(4)} || n < -0.0012 || n > 0.012) return vec2(0.0);
            vec2 F = texture2D(face, vec2(0.5 + s / ${FACE.w.toFixed(4)}, ${(1.0 / FACE.ny).toFixed(6)})).rg;
            float t = F.x;
            if (t < 1.5e-4) return vec2(0.0);
            float R = min(t, 0.003) + 0.0008, x = clamp(n - t, 0.0, R);
            return vec2(R - sqrt(max(0.0, R * R - (R - x) * (R - x))), F.g);
          }
          vec2 film(vec2 uv) {
            vec2 f = vec2(soft(uv), texture2D(uS, uv).g);
            vec2 p = (uv - 0.5) * vec2(${BD.w.toFixed(4)}, ${BD.d.toFixed(4)});
            vec2 a = foot(uFace0, uFoot[0], uFaceT[0], p), b = foot(uFace1, uFoot[1], uFaceT[1], p);
            if (a.x > f.x) f = a;
            if (b.x > f.x) f = b;
            return f;
          }` : /* glsl */`
          vec2 film(vec2 uv) { return vec2(soft(uv), texture2D(uS, simUv(uv)).g); }`}`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        vFilm = film(uv);
        float hL = film(uv - vec2(uTexel.x, 0.0)).x, hR = film(uv + vec2(uTexel.x, 0.0)).x;
        float hD = film(uv - vec2(0.0, uTexel.y)).x, hU = film(uv + vec2(0.0, uTexel.y)).x;
        vec2 grad = vec2(hR - hL, hU - hD) / ${(2 * dx).toExponential(4)};
        vec3 objectNormal = normalize(${board ? 'vec3(-grad.x, 1.0, -grad.y)' : 'vec3(-grad.x, -grad.y, 1.0)'});`)
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 transformed = vec3(position);
        ${board ? 'transformed.y += boardRelief(position.xz * 1000.0) * 0.001 + vFilm.x + 4e-5;' : 'transformed.z += vFilm.x + 6e-5;'}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying vec2 vFilm;
        uniform vec3 uColF, uColB; uniform float uRough, uLumpy, uGloss;`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        {
          float h = vFilm.x;
          if (h < 5e-5) discard;
          vec3 col = mix(uColF, uColB, vFilm.y);
          // A thin smear lets the surface under it show; a thick body is opaque and a little deeper in tone.
          float body = smoothstep(0.0, 0.005, h);
          diffuseColor.rgb = col * mix(1.14, 0.86, body);
          diffuseColor.a = smoothstep(5e-5, 5.5e-4, h) * mix(0.82, 1.0, smoothstep(2e-4, 1.4e-3, h));
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(uRough, 0.2, vFilm.y);')
      .replace('#include <normal_fragment_maps>', /* glsl */`
        {
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          mapN.xy *= uLumpy * (1.0 - vFilm.y) * smoothstep(3e-4, 2e-3, vFilm.x);
          normal = normalize(tbn * mapN);
        }`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= mix(uGloss, 1.0, vFilm.y);');
  };
  m.customProgramCacheKey = () => (board ? 'ooze-board' : 'ooze-face');
  const mesh = new THREE.Mesh(geo, m);
  mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.renderOrder = 2;
  return mesh;
}

export class Ooze {
  // `boardRoot` has its origin at the centre of the board's top surface.
  constructor(renderer, boardRoot, detail) {
    this.renderer = renderer;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    this.board = new Film(renderer, BOARD_SIM.nx, BOARD_SIM.ny, true);
    this.faces = [new Film(renderer, FACE.nx, FACE.ny, false), new Film(renderer, FACE.nx, FACE.ny, false)];
    const d = detail.clone(); d.repeat.set(5, 3.5); d.needsUpdate = true;
    const bu = this.board.mat.uniforms;
    this.boardMesh = liquidMesh(true, d, { uFoot: bu.uFoot, uFaceT: bu.uFaceT, uFace0: bu.uFace0, uFace1: bu.uFace1 });
    this.faceMeshes = [liquidMesh(false, d), liquidMesh(false, d)];
    boardRoot.add(this.boardMesh);
    this.active = false; this.dirty = false;
    this.boardMesh.visible = false;
    this.halves = null; this.res = []; this.t = 0; this.exposure = 0; this.frame = 0; this.still = 0;
    this.front = 0; this.reservoirFlow = 0; this.info = null;
  }

  // Starts a release. `halves`: the two half-cake groups (children of the board root) with
  // `tangent`/`normal` in their local frame; `res`: per half { fill, base, lid } reservoirs;
  // `mask`: emitter texture (r filling, g base batter, b lid batter) and the area of each (m²).
  begin({ halves, res, mask, areas, filling, batter, look }) {
    this.clear();
    this.halves = halves; this.res = res; this.areas = areas;
    this.t = 0; this.exposure = 0; this.still = 0; this.active = true; this.dirty = true;
    const lnMu = new THREE.Vector2(Math.log(filling.mu), Math.log(batter.mu));
    const tau = new THREE.Vector2(filling.tau, batter.tau), rg = new THREE.Vector2(filling.rho * G, batter.rho * G);
    for (const f of [this.board, ...this.faces]) {
      const u = f.mat.uniforms;
      u.uLnMu.value.copy(lnMu); u.uTau.value.copy(tau); u.uRhoG.value.copy(rg);
    }
    for (const f of [this.board, ...this.faces]) f.mat.uniforms.uMask.value = mask;
    for (const mesh of [this.boardMesh, ...this.faceMeshes]) {
      const u = mesh.material.userData.uniforms;
      u.uColF.value.copy(look.color); u.uRough.value = look.rough; u.uLumpy.value = look.lumpy; u.uGloss.value = look.gloss;
      mesh.material.sheenColor.copy(look.sheen);
    }
    halves.forEach((h, i) => {
      const mesh = this.faceMeshes[i], flip = h.flip;
      // Local +Z must be the face's outward normal and +X run along the cut.
      const x = h.tangent.clone().multiplyScalar(flip), z = h.normal.clone().negate(), y = new THREE.Vector3(0, 1, 0);
      mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      mesh.position.set(0, 0, 0);
      mesh.material.userData.uniforms.uFlip.value = flip;
      h.group.add(mesh);
    });
  }

  clear() {
    for (const f of [this.board, ...this.faces]) f.clear();
    for (const m of this.faceMeshes) m.removeFromParent();
    for (const v of this.board.mat.uniforms.uFaceT.value) v.z = 0;
    this.halves = null; this.res = []; this.active = false; this.dirty = false; this.front = 0; this.t = 0; this.reservoirFlow = 0;
    this.boardMesh.visible = false;
  }

  get flowing() { return this.active; }
  // Millilitres a second leaving the cake.
  get flow() { return this.active ? this.reservoirFlow * 1e6 : 0; }

  _placeHalves() {
    const u = this.board.mat.uniforms, v = new THREE.Vector3();
    this.halves.forEach((h, i) => {
      const g = h.group, c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y);
      const rot = (a) => v.set(a.x * c + a.z * s, 0, -a.x * s + a.z * c);
      rot(h.normal); u.uFoot.value[i].set(g.position.x, g.position.z, -v.x, -v.z);
      rot(h.tangent); u.uFaceT.value[i].set(v.x, v.z, 1);
    });
  }

  update(dt) {
    if (!this.active) return;
    this.t += dt;
    this._placeHalves();
    const n = THREE.MathUtils.clamp(Math.round(dt * 960), 6, 20), sub = dt / n;
    const bu = this.board.mat.uniforms;
    let flow = 0;
    for (let k = 0; k < n; k++) {
      this.faces.forEach((f, i) => {
        const r = this.res[i], a = this.areas, e = f.mat.uniforms.uEmit.value;
        e.set(
          a.fill > 0 ? r.fill.step(sub, this.exposure) / a.fill : 0,
          a.base > 0 ? r.base.step(sub, this.exposure) / a.base : 0,
          a.lid > 0 ? r.lid.step(sub, this.exposure) / a.lid : 0,
        );
        flow += r.fill.rate + r.base.rate + r.lid.rate;
        f.mat.uniforms.uDt.value = sub;
      });
      bu.uDt.value = sub;
      bu.uFace0.value = this.faces[0].texture; bu.uFace1.value = this.faces[1].texture;
      this.board.step(this.quad, this.cam);
      for (const f of this.faces) f.step(this.quad, this.cam);
    }
    this.boardMesh.material.userData.uniforms.uS.value = this.board.texture;
    this.faceMeshes.forEach((m, i) => { m.material.userData.uniforms.uS.value = this.faces[i].texture; });
    this.boardMesh.visible = true;
    this.reservoirFlow = flow / n;
    if (++this.frame % 12 === 0) this._measure();
  }

  async _measure() {
    let far = 0;
    const got = await Promise.all([
      this.board.measure(BOARD_DX, (i, j) => {
        const x = (i + 0.5) * BOARD_DX - BD.w / 2, z = (j + 0.5) * BOARD_DX - BD.d / 2, d = x * x + z * z;
        if (d > far) far = d;
      }),
      ...this.faces.map((f) => f.measure(FACE_DX)),
    ]);
    if (!this.active || got.includes(false)) return;
    this.front = Math.sqrt(far);
    // Asleep once nothing is feeding the films and they have all but stopped creeping.
    const moved = this.board.stats.moved + this.faces[0].stats.moved + this.faces[1].stats.moved;
    this.still = this.reservoirFlow < 2e-8 && moved < 5e-8 && this.exposure >= 1 ? this.still + 1 : 0;
    if (this.still >= 6 || this.t > 90) this.active = false;
  }

  // Millilitres / square centimetres / millimetres, for display and automated checks.
  snapshot() {
    const r = (v, n = 2) => +v.toFixed(n);
    const b = this.board.stats, f = this.faces.map((x) => x.stats);
    const released = this.res.reduce((a, h) => a + h.fill.out + h.base.out + h.lid.out, 0);
    return {
      flowing: this.active, t: r(this.t),
      releasedMl: r(released * 1e6), boardMl: r(b.volume * 1e6), faceMl: r((f[0].volume + f[1].volume) * 1e6),
      boardAreaCm2: r(b.area * 1e4), faceAreaCm2: r((f[0].area + f[1].area) * 1e4),
      spreadCm2: r((b.area + f[0].area + f[1].area) * 1e4), frontMm: r(this.front * 1000, 1),
      batterShare: r((b.batter + f[0].batter + f[1].batter) / Math.max(1e-12, b.volume + f[0].volume + f[1].volume)),
    };
  }
}
