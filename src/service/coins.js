import * as THREE from 'three';
import { LAYOUT } from '../layout.js';

export const COIN = { r: 0.0135, thick: 0.002 };
const looks = {};
// `shiny` ones are seen for a moment in front of a dark street, where metal alone would mirror only that.
export const coinMaterial = (shiny = false) => looks[shiny] ??= new THREE.MeshStandardMaterial(shiny ? { color: 0xf0bd4a, metalness: 0.5, roughness: 0.3, emissive: 0x5c3c08 } : { color: 0xc8a955, metalness: 0.7, roughness: 0.34 });
const MAX = 10, BATCHES = 3, GLASS = LAYOUT.guard;
const FLY = 0.75, REST = 1.1, GAP = 0.09;   // seconds in the air, on the tray, and between two coins
const HOP = 0.3;                     // seconds a coin takes to jump out of a purse
const _o = new THREE.Object3D(), _p = new THREE.Vector3();
const { smoothstep, lerp, clamp } = THREE.MathUtils;

// The way of something thrown across the glass, `k` of it done and `room` over the rail: highest
// over the rail, which is hardly ever halfway.
function over(from, to, k, room, out) {
  const at = clamp((GLASS.z - from.z) / (to.z - from.z), 0.1, 0.9), high = Math.max(0.12, GLASS.yTop + room - lerp(from.y, to.y, at));
  out.lerpVectors(from, to, at > 0.5 ? 1 - (1 - k) ** -Math.log2(1 - at) : k ** -Math.log2(at)); out.y += Math.sin(k * Math.PI) * high;
  return out;
}

// Change on its way over the glass: from the customer's hand to the coin tray, or back, or out of a
// purse they left. Several batches can be under way at once.
export class Coins {
  constructor(scene) {
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(COIN.r, COIN.r, COIN.thick, 24), coinMaterial(), MAX * BATCHES);
    this.mesh.name = 'coins'; this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.batches = []; this.tray = new THREE.Vector3().fromArray(LAYOUT.coins);
    scene.add(this.mesh);
  }
  _add(batch) { this.batches.push(batch); if (this.batches.length > BATCHES) { const [old] = this.batches.splice(0, 1); old.cut?.(); } }
  // `hand()`, the top of the open paw, is read all the way: it moves. `amount` is positive when the
  // customer pays. The paw is out for as long as SERVICE.hand says.
  fly(amount, hand, landed) {
    const n = Math.min(MAX, Math.max(1, Math.round(Math.abs(amount) / 6)));
    const list = Array.from({ length: n }, (_, i) => {
      const a = i * 2.4, r = 0.012 + 0.03 * Math.sqrt(i / MAX);
      return { at: 0.42 + (amount > 0 ? n - 1 - i : i) * GAP, rest: new THREE.Vector3(this.tray.x + Math.cos(a) * r, this.tray.y + 0.004 + (i % 3) * 0.002, this.tray.z + Math.sin(a) * r * 0.6), pile: 0.001 + i * 0.0021, spin: 9 + Math.random() * 6, turn: Math.random() * 6 };
    });
    const last = 0.42 + (n - 1) * GAP + FLY;
    this._add({ list, pays: amount > 0, hand, landed, t: 0, last, over: last + REST, step: this._pass });
  }
  // Coins jump out of an open purse at `from`, the first after `wait` seconds, and each is given to
  // `send(where it is, how many of `amount` it stands for)`. Returns how long that takes.
  spill(amount, from, wait, send) {
    const n = Math.min(MAX, Math.max(1, Math.round(amount / 4))), last = (n - 1) * GAP + HOP;
    const list = Array.from({ length: n }, (_, i) => ({ at: wait + i * GAP, worth: Math.round(amount * (i + 1) / n) - Math.round(amount * i / n), aside: (i % 2 ? 1 : -1) * (0.008 + 0.022 * Math.random()), spin: 9 + Math.random() * 6, turn: Math.random() * 6, sent: false }));
    const give = (c, p) => { c.sent = true; send(p, c.worth); };
    this._add({ list, from, give, t: 0, over: wait + last + 0.05, step: this._hop, cut: () => { for (const c of list) if (!c.sent) give(c, from); } });
    return last;
  }
  // Whether a paw is still needed for money that comes out of it or goes into it.
  get inPaw() { return this.batches.some((b) => b.hand && b.t < (b.pays ? b.last - FLY : b.last + 0.25)); }

  _pass(b, was, put) {
    const { t, pays } = b, h = b.hand(new THREE.Vector3());
    // Money lies in the paw before it is thrown and after it is caught; what is kept melts away on
    // the coin tray, so that never fills up.
    const shown = pays ? smoothstep(t, 0.2, 0.36) * (1 - smoothstep(t, b.last + REST - 0.3, b.last + REST)) : smoothstep(t, 0, 0.2) * (1 - smoothstep(t, b.last + 0.1, b.last + 0.25));
    for (const c of b.list) {
      const k = clamp((t - c.at) / FLY, 0, 1), paw = _p.copy(h), from = pays ? paw : c.rest, to = pays ? c.rest : paw;
      paw.y += c.pile;
      if (was < c.at + FLY && t >= c.at + FLY) b.landed?.();
      over(from, to, k, 0.075, _o.position);
      _o.rotation.set(c.spin * k * (1 - k) * 4, c.turn, 0);
      put(shown);
    }
  }
  _hop(b, was, put) {
    for (const c of b.list) {
      if (c.sent) continue;
      const k = clamp((b.t - c.at) / HOP, 0, 1);
      _o.position.set(b.from.x + c.aside * k, b.from.y + 0.11 * Math.sin(k * Math.PI / 2), b.from.z);
      _o.rotation.set(c.spin * k + 1.2, c.turn, 0);
      if (k >= 1) b.give(c, _o.position.clone()); else put(smoothstep(k, 0, 0.3) * (b.t > c.at ? 1 : 0));
    }
  }
  update(dt) {
    if (!this.batches.length) return;
    let n = 0;
    const put = (size) => { _o.scale.setScalar(Math.max(0.001, size)); _o.updateMatrix(); this.mesh.setMatrixAt(n++, _o.matrix); };
    this.batches = this.batches.filter((b) => { const was = b.t; b.t += dt; b.step(b, was, put); return b.t <= b.over; });
    this.mesh.count = this.batches.length ? n : 0; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
