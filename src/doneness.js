import * as THREE from 'three';
import { GRILL } from './config.js';
import { SERVICE } from './service/config.js';
import { cakeDoneness } from './cutting.js';
import { beforeToneMapping } from './core/tone.js';

// How far what is in a cup has baked: the side in the mould, which nobody can see. Everything here
// goes by what customers go by, so what is shown is what they are going to say.

const { bands, spoilt, judge } = SERVICE, NAMES = Object.keys(bands).sort((a, b) => bands[a].from - bands[b].from);
// In baking order; one ends where the next begins.
export const LEVELS = [
  { id: 'raw', ...spoilt.raw, to: judge.raw },
  ...NAMES.map((id, i) => ({ id, name: bands[id].name, tint: bands[id].tint, to: i < NAMES.length - 1 ? bands[id].to : judge.burnt })),
  { id: 'burnt', ...spoilt.burnt, to: Infinity },
];
export const levelOf = (done) => LEVELS.findIndex((l) => done < l.to);
const RAW = 0, BURNT = LEVELS.length - 1;
const LIFTABLE = 0.06;               // less batter than this never becomes a shell

// Fills `out` for a cup, or returns null when no batter is in it: `level` is what it is called and
// `done` where that puts it on the scale, `under` and `lid` are its shells. One spoilt shell spoils
// a closed cake, whatever the two come to together; then `done` is that shell's. `side` is the one
// that goes on baking, when there is another on top.
export function cupDoneness(hole, stats, out) {
  const s = hole.shell;
  if (s ? !s.isShell : stats.fill < LIFTABLE) return null;
  out.under = s ? s.done : stats.done; out.lid = s?.lid ? s.lid.done : -1; out.side = -1; out.done = out.under;
  if (out.lid >= 0) {
    const both = [out.under, out.lid], bad = both.find((d) => levelOf(d) === BURNT) ?? both.find((d) => levelOf(d) === RAW);
    out.side = out.under; out.done = bad ?? cakeDoneness({ base: s, lid: s.lid });
  }
  out.level = levelOf(out.done);
  return out;
}

// ---------- steam ----------
// Doneness, puffs a second, size, how fast they rise (m/s), and [red, green, blue, density] of one,
// blended in between. Smoke hangs low: higher up it would darken the cake behind.
const STEAM = [
  [0, 1.5, 0, 0.09, [1, 1.06, 1.14, 9]],
  [0.4, 2.6, 0.2, 0.1, [1, 1.03, 1.08, 14]],
  [0.85, 3.8, 0.5, 0.1, [1.1, 1.08, 1.02, 19]],
  [1.1, 3.6, 0.5, 0.09, [0.9, 0.7, 0.45, 20]],
  [1.45, 3.6, 0.4, 0.05, [0.3, 0.19, 0.11, 22]],
  [1.65, 5, 0.7, 0.045, [0.1, 0.08, 0.07, 28]],
  [1.75, 8, 1.3, 0.04, [0.06, 0.06, 0.065, 46]],
];
const steam = { rate: 0, size: 0, vel: [0, 0, 0], look: [0, 0, 0, 0] };
export function steamAt(done) {
  let i = 1;
  while (i < STEAM.length - 1 && done > STEAM[i][0]) i++;
  const [d0, r0, s0, v0, a] = STEAM[i - 1], [d1, r1, s1, v1, b] = STEAM[i], k = THREE.MathUtils.clamp((done - d0) / (d1 - d0), 0, 1), mix = THREE.MathUtils.lerp;
  steam.rate = mix(r0, r1, k); steam.size = mix(s0, s1, k);
  steam.vel[0] = (Math.random() - 0.5) * 0.02; steam.vel[1] = mix(v0, v1, k) * (0.7 + 0.6 * Math.random()); steam.vel[2] = (Math.random() - 0.5) * 0.02;
  for (let c = 0; c < 4; c++) steam.look[c] = mix(a[c], b[c], k);
  return steam;
}

// ---------- gauge ----------
// From in front of the cup, where the next row hides it no more, to where the cup's own cake would.
const NEAR = 1.12, FAR = -0.66, SPAN = NEAR - FAR;   // rad, from the viewer's right towards them
const TOP = 1.95;                    // doneness at its upper end
const MID = (GRILL.holeR + 0.0022 + GRILL.pitchX - GRILL.holeR - 0.0012) / 2;   // halfway from this cup's flange to its neighbour's
const N = LEVELS.length;
const f = (x, digits = 4) => x.toFixed(digits);

// An arc round the right-hand rim of every cup with batter in it: the levels in their own colours,
// raw at the near end, and a bead that travels along it, filled with the colour of the level it is
// in. One draw call for the whole grill. Both keep to a size on the screen, as far as the gap
// between two cups allows: on a computer the grill is only a small part of the picture.
export class Gauges {
  constructor(holes, plateY, parent, exposure) {
    const n = holes.length, steps = 40, pos = [], idx = [], g = this.geo = new THREE.InstancedBufferGeometry();
    for (let i = 0; i <= steps; i++) pos.push(i / steps, -1, 0, i / steps, 1, 0);
    for (let i = 0; i < steps; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    // The bead comes last so that it lies on top.
    const b = pos.length / 3;
    pos.push(-1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1); idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    g.setAttribute('aCup', new THREE.InstancedBufferAttribute(Float32Array.from(holes.flatMap((h) => [h.pos.x, h.pos.z])), 2));
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(-1), 4);   // where the bead is, where the mark is, level, shown
    for (let i = 0; i < n; i++) this.state.setW(i, 0);
    g.setAttribute('aState', this.state);
    g.instanceCount = n;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(GRILL.center[0], plateY, GRILL.center[2]), 0.4);
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uBack: { value: new THREE.Vector2(0, 1) }, uHigh: { value: 900 }, uPick: { value: -1 }, uY: { value: plateY + 0.0016 }, uTint: { value: LEVELS.map((l) => beforeToneMapping(l.tint, exposure)) }, uTo: { value: LEVELS.map((l) => Math.min(l.to, TOP) / TOP) } },
      vertexShader: /* glsl */`
        attribute vec2 aCup; attribute vec4 aState; uniform vec2 uBack; uniform float uHigh, uPick, uY;
        varying vec2 vP; varying vec3 vSize; varying vec4 vState; varying float vPick;
        void main() {
          vState = aState; vPick = float(gl_InstanceID) == uPick ? 1.0 : 0.0;
          vec4 cup = modelViewMatrix * vec4(aCup.x, uY, aCup.y, 1.0);
          float px = 2000.0 * -cup.z / (projectionMatrix[1][1] * uHigh);   // millimetres to one pixel of the page
          float wide = clamp(3.1 * px, 2.6, 4.1), bead = clamp(6.4 * px, 5.0, 8.4), edge = clamp(0.9 * px, 0.7, 1.3);
          vSize = vec3(wide, position.z > 0.5 ? bead : edge, position.z);
          float t = position.z > 0.5 ? clamp(aState.x / ${f(TOP)}, 0.0, 1.0) : 0.5 + (position.x - 0.5) * 1.08;
          // Seen from close by, the cakes at either end lean away from the middle, each over its own rim.
          // The part of uBack keeps this steady when the camera is right overhead.
          vec2 to = cameraPosition.xz - aCup + uBack * 0.15; float turn = atan(to.y, to.x) - ${f(Math.PI / 2, 6)};
          float a = turn + ${f(NEAR)} - t * ${f(SPAN)}, across = position.z > 0.5 ? 0.0 : position.y * (wide + edge + 0.8), r = ${f(MID, 5)} + across * 0.001;
          vP = position.z > 0.5 ? position.xy * bead : vec2(t * ${f(SPAN * MID * 1000)}, across);
          vec4 p = modelViewMatrix * vec4(aCup.x + cos(a) * r, uY, aCup.y + sin(a) * r, 1.0);
          if (position.z > 0.5) p.xy += position.xy * bead * 0.001;
          gl_Position = projectionMatrix * p;
          // Batter and filling that hang over the rim give way to it; what is held over the grill does not.
          p.z += 0.02; vec4 near = projectionMatrix * p;
          gl_Position.z = near.z / near.w * gl_Position.w;
          if (aState.w < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uTint[${N}]; uniform float uTo[${N}];
        varying vec2 vP; varying vec3 vSize; varying vec4 vState; varying float vPick;
        const float LONG = ${f(SPAN * MID * 1000)};
        const vec3 DARK = vec3(0.02, 0.012, 0.008), PALE = vec3(${beforeToneMapping('#fbf4e6', exposure).toArray().map((x) => f(x)).join()});
        float px;
        float cover(float d) { return 1.0 - smoothstep(-0.5 * px, 0.5 * px, d); }
        void main() {
          // All in millimetres: along the arc and across it, or from the middle of the bead.
          px = max(length(vec2(dFdx(vP.y), dFdy(vP.y))), 0.0001);
          int level = int(vState.z + 0.5); vec4 o;
          if (vSize.z > 0.5) {
            float d = length(vP), r = vSize.y;
            o = vec4(DARK, cover(d - r + 0.5 * px));
            o.rgb = mix(o.rgb, PALE, cover(d - r * 0.87)); o.rgb = mix(o.rgb, DARK, cover(d - r * 0.66)); o.rgb = mix(o.rgb, uTint[level], cover(d - r * 0.58));
          } else {
            float along = clamp(vP.x / LONG, 0.0, 1.0), from = 0.0; int at = ${N - 1};
            for (int i = 0; i < ${N}; i++) { if (along < uTo[i]) { at = i; break; } from = uTo[i]; }
            float end = max(-vP.x, vP.x - LONG), side = abs(vP.y), gap = min(at == 0 ? 1.0 : along - from, at == ${N - 1} ? 1.0 : uTo[at] - along) * LONG;
            o = vec4(mix(DARK, PALE, vPick), mix(0.8, 1.0, vPick) * cover(max(side - vSize.x, end) - vSize.y));
            o = mix(o, vec4(DARK, 1.0), cover(max(side - vSize.x, end)));
            o.rgb = mix(o.rgb, uTint[at], cover(max(side - vSize.x, end)) * smoothstep(0.25, 0.25 + px, gap));
            if (vState.y >= 0.0) o.rgb = mix(o.rgb, PALE, cover(max(abs(vP.x - clamp(vState.y / ${f(TOP)}, 0.0, 1.0) * LONG) - max(0.7, 0.6 * px), side - vSize.x)));
          }
          gl_FragColor = vec4(o.rgb, o.a * vState.w);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'doneness'; this.mesh.raycast = () => {};
    this.mesh.renderOrder = 11;      // over the smoke, which would turn its colours into those of the next level
    parent.add(this.mesh);
  }
  // `d` is what cupDoneness() found for cup `i`, or null.
  set(i, d, dt) {
    const a = this.state, w = a.getW(i), to = d ? 1 : 0, next = Math.abs(to - w) < 0.01 ? to : w + (to - w) * (1 - Math.exp(-dt * 9));
    if (d) {
      if (Math.abs(a.getX(i) - d.done) + Math.abs(a.getY(i) - d.side) > 5e-4 || a.getZ(i) !== d.level) { a.setXYZ(i, d.done, d.side, d.level); a.needsUpdate = true; }
    }
    if (next !== w) { a.setW(i, next); a.needsUpdate = true; }
  }
  // Always on the viewer's right, where no cake of the row in front can hide it.
  turn(az) { const u = this.mat.uniforms; u.uBack.value.set(Math.sin(az), Math.cos(az)); u.uHigh.value = window.innerHeight; }
  // Where the bead of cup `i` is, by the same steps as in the shader.
  bead(i, camera, out) {
    const { aCup, aState } = this.geo.attributes, u = this.mat.uniforms, x = aCup.getX(i), z = aCup.getY(i), b = u.uBack.value;
    const a = Math.atan2(camera.position.z - z + b.y * 0.15, camera.position.x - x + b.x * 0.15) - Math.PI / 2 + NEAR - THREE.MathUtils.clamp(aState.getX(i) / TOP, 0, 1) * SPAN;
    return out.set(x + Math.cos(a) * MID, u.uY.value, z + Math.sin(a) * MID);
  }
  // The cup the word is about.
  pick(i) { this.mat.uniforms.uPick.value = i; }
}

// The word for one cup. It hangs below the grill, where it hides nothing that is baking.
export class DoneTag {
  constructor() { this.el = document.createElement('div'); this.el.id = 'done-tag'; this.el.setAttribute('role', 'status'); document.body.append(this.el); this.sig = ''; }
  // `p` is the point it hangs from, `lowest` where the buttons or the key bar begin.
  show(d, p, lowest) {
    this.el.classList.toggle('on', !!d);
    if (!d) return;
    const up = d.lid < 0 ? -1 : levelOf(d.lid), down = levelOf(d.under), sides = up >= 0 && up !== down, sig = `${d.level} ${sides ? `${up} ${down}` : ''}`;
    if (sig !== this.sig) {
      this.sig = sig;
      const { name, tint } = LEVELS[d.level];
      this.el.innerHTML = `<i style="background:${tint}"></i><b>${name}</b>${sides ? `<span>上 ${LEVELS[up].name}　下 ${LEVELS[down].name}</span>` : ''}`;
      this.w = this.el.offsetWidth; this.h = this.el.offsetHeight;
    }
    const x = Math.min(window.innerWidth - this.w - 8, Math.max(8, p.x - this.w / 2)), y = Math.max(8, Math.min(p.y + 6, lowest - this.h));
    this.el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
}
