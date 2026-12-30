import * as THREE from 'three';
import { LAYOUT } from '../layout.js';

const MAX = 10, R = 0.0135, GLASS = LAYOUT.guard;
const FLY = 0.75, REST = 1.1, GAP = 0.09;   // seconds in the air, on the tray, and between two coins
const _o = new THREE.Object3D(), _p = new THREE.Vector3();

// Change on its way over the glass: from the customer's hand to the coin tray, or back.
export class Coins {
  constructor(scene) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xc8a955, metalness: 0.7, roughness: 0.34 });
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(R, R, 0.002, 24), mat, MAX);
    this.mesh.name = 'coins'; this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.list = []; this.tray = new THREE.Vector3().fromArray(LAYOUT.coins);
    scene.add(this.mesh);
  }
  // `hand()`, the top of the open paw, is read all the way: it moves. `amount` is positive when the
  // customer pays. The paw is out for as long as SERVICE.hand says.
  fly(amount, hand, landed) {
    const n = Math.min(MAX, Math.max(1, Math.round(Math.abs(amount) / 6)));
    this.list = Array.from({ length: n }, (_, i) => {
      const a = i * 2.4, r = 0.012 + 0.03 * Math.sqrt(i / MAX);
      return { at: 0.42 + (amount > 0 ? n - 1 - i : i) * GAP, rest: new THREE.Vector3(this.tray.x + Math.cos(a) * r, this.tray.y + 0.004 + (i % 3) * 0.002, this.tray.z + Math.sin(a) * r * 0.6), pile: 0.001 + i * 0.0021, spin: 9 + Math.random() * 6, turn: Math.random() * 6 };
    });
    this.pays = amount > 0; this.hand = hand; this.landed = landed; this.t = 0; this.last = 0.42 + (n - 1) * GAP + FLY;
  }
  update(dt) {
    if (!this.list.length) return;
    const was = this.t, t = this.t += dt, h = this.hand(new THREE.Vector3()), { pays } = this, { smoothstep, lerp, clamp } = THREE.MathUtils;
    // Money lies in the paw before it is thrown and after it is caught; what is kept melts away on
    // the coin tray, so that never fills up.
    const shown = pays ? smoothstep(t, 0.2, 0.36) * (1 - smoothstep(t, this.last + REST - 0.3, this.last + REST)) : smoothstep(t, 0, 0.2) * (1 - smoothstep(t, this.last + 0.1, this.last + 0.25));
    this.list.forEach((c, i) => {
      const k = clamp((t - c.at) / FLY, 0, 1), paw = _p.copy(h), from = pays ? paw : c.rest, to = pays ? c.rest : paw;
      paw.y += c.pile;
      if (was < c.at + FLY && t >= c.at + FLY) this.landed?.();
      // Highest over the rail of the glass, which is hardly ever halfway.
      const over = clamp((GLASS.z - from.z) / (to.z - from.z), 0.1, 0.9), high = Math.max(0.12, GLASS.yTop + 0.075 - lerp(from.y, to.y, over));
      const u = over > 0.5 ? 1 - (1 - k) ** -Math.log2(1 - over) : k ** -Math.log2(over);
      _o.position.lerpVectors(from, to, u); _o.position.y += Math.sin(k * Math.PI) * high;
      _o.rotation.set(c.spin * k * (1 - k) * 4, c.turn, 0);
      _o.scale.setScalar(Math.max(0.001, shown));
      _o.updateMatrix(); this.mesh.setMatrixAt(i, _o.matrix);
    });
    if (t > this.last + REST) this.list = [];
    this.mesh.count = this.list.length; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
