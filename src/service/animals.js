import * as THREE from 'three';
import { SPECIES, makeAnimal } from '../customers/animals.js';
import { Skin } from '../customers/kit.js';
import { SERVICE } from './config.js';

export const KINDS = SERVICE.guests.filter((k) => k in SPECIES);

const { surface, texture } = Skin.prototype;
// Modelling and painting an animal's skin takes a few hundred milliseconds, all of it inside
// Skin.surface(). A worker does that beforehand; here makeAnimal() is handed the finished skins in
// the order it asks for them, which leaves a few milliseconds. Skins that are not there are made on the spot.
function assemble({ kind, parts, paint }) {
  const left = [...parts];
  Skin.prototype.surface = function (...args) {
    const p = left.shift();
    if (!p) return surface.apply(this, args);
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) g.setAttribute(name, new THREE.BufferAttribute(p[name], size));
    return g.setIndex(new THREE.BufferAttribute(p.index, 1));
  };
  Skin.prototype.texture = function () { if (paint) this.data = paint; return texture.call(this); };
  try { return makeAnimal(kind); } finally { Object.assign(Skin.prototype, { surface, texture }); }
}

// Keeps up to `size` animals ready to walk on.
export class Animals {
  constructor(size, prepare) {
    this.size = size; this.prepare = prepare;
    this.ready = new Map();           // kind -> model, the one used longest ago first
    this.wanted = new Map();          // kind -> [promise, resolve]
    try {
      this.worker = new Worker(new URL('./animals.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e) => this._done(e.data);
      this.worker.onerror = () => { this.worker = null; for (const kind of this.wanted.keys()) this._done({ kind, parts: [] }); };
    } catch { this.worker = null; }
  }
  // Resolves with the model once it can be shown without a hitch.
  async get(kind) {
    if (this.ready.has(kind)) return this.ready.get(kind);
    if (!this.wanted.has(kind)) {
      let give;
      this.wanted.set(kind, [new Promise((r) => { give = r; }), (m) => give(m)]);
      if (this.worker) this.worker.postMessage(kind); else setTimeout(() => this._done({ kind, parts: [] }));
    }
    return this.wanted.get(kind)[0];
  }
  async _done(made) {
    const entry = this.wanted.get(made.kind);
    if (!entry || entry.busy) return;
    entry.busy = true;
    const model = assemble(made);
    model.group.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingSphere();
      if (o.geometry.boundingSphere.radius < 0.02) o.castShadow = false;
    });
    await this.prepare(model.group);
    this.ready.set(made.kind, model); this.wanted.delete(made.kind);
    entry[1](model);
  }
  // The one that is on stage goes to the end of the queue; the others make room.
  use(kind) {
    const model = this.ready.get(kind);
    this.ready.delete(kind); this.ready.set(kind, model);
    for (const [k, m] of this.ready) if (this.ready.size > this.size && k !== kind) { this.ready.delete(k); m.group.removeFromParent(); m.dispose(); }
    return model;
  }
}
