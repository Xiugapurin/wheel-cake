import * as THREE from 'three';
import { buildCart } from './cart.js';
import { buildCanopy } from './canopy.js';
import { buildSurround } from './surround.js';

export function buildStall(ctx) {
  const group = new THREE.Group();
  group.name = 'stall';
  const parts = [buildCart(ctx), buildCanopy(ctx), buildSurround(ctx)];
  for (const p of parts) group.add(p.group);
  ctx.scene.add(group);
  const [cart, canopy] = parts;
  return {
    group,
    pans: cart.pans ?? [],
    stock: cart.stock,
    bulbs: canopy.bulbs ?? [],
    update(dt, t, camera) { for (const p of parts) p.update?.(dt, t, camera); },
  };
}
