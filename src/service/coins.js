import * as THREE from 'three';
import { LAYOUT } from '../layout.js';

const MAX = 10, R = 0.0135, GLASS = LAYOUT.guard;
const _o = new THREE.Object3D();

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
  // `hand()` is read all the way: the hand moves. `amount` is positive when the customer pays.
  fly(amount, hand, landed) {
    const n = Math.min(MAX, Math.max(1, Math.round(Math.abs(amount) / 6)));
    this.list = Array.from({ length: n }, (_, i) => {
      const a = i * 2.4, r = 0.012 + 0.03 * Math.sqrt(i / MAX);
      return { t: (amount > 0 ? -0.15 : -0.45) - i * 0.09, rest: new THREE.Vector3(this.tray.x + Math.cos(a) * r, this.tray.y + 0.004 + (i % 3) * 0.002, this.tray.z + Math.sin(a) * r * 0.6), spin: 9 + Math.random() * 6, turn: Math.random() * 6 };
    });
    this.pays = amount > 0; this.hand = hand; this.landed = landed;
  }
  update(dt) {
    if (!this.list.length) return;
    const h = this.hand(new THREE.Vector3()), FLY = 0.75, REST = 1.1;
    this.list = this.list.filter((c) => c.t < FLY + REST);
    this.list.forEach((c, i) => {
      const was = c.t; c.t += dt;
      const k = THREE.MathUtils.clamp(c.t / FLY, 0, 1), from = this.pays ? h : c.rest, to = this.pays ? c.rest : h;
      if (was < FLY && c.t >= FLY) this.landed?.();
      // Thrown high enough to clear the rail of the glass.
      const over = THREE.MathUtils.clamp((GLASS.z - from.z) / (to.z - from.z), 0.2, 0.8);
      const high = Math.max(0.2, (GLASS.yTop + 0.06 - THREE.MathUtils.lerp(from.y, to.y, over)) / Math.sin(over * Math.PI));
      _o.position.lerpVectors(from, to, k); _o.position.y += Math.sin(k * Math.PI) * high;
      const flat = k >= 1 || k <= 0;
      _o.rotation.set(flat ? 0 : c.spin * k * (1 - k) * 4, c.turn, 0);
      // Kept coins melt away on the tray, so it never fills up.
      _o.scale.setScalar(c.t < 0 ? (this.pays ? 0.001 : 1) : !this.pays && k >= 1 ? 0.001 : 1 - THREE.MathUtils.smoothstep(c.t, FLY + REST - 0.3, FLY + REST));
      _o.updateMatrix(); this.mesh.setMatrixAt(i, _o.matrix);
    });
    this.mesh.count = this.list.length; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
