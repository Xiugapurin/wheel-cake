import { SPECIES, buildAnimal } from '../customers/animals.js';
import { enqueueIdle, runThrough } from '../core/jobs.js';
import { SERVICE } from './config.js';
import { Customer } from './customer.js';

export const KINDS = SERVICE.guests.filter((k) => k in SPECIES);

function* make(kind) {
  const model = yield* buildAnimal(kind), guest = model.guest = new Customer(model);
  yield* guest.measure();
  return model;
}

// Animals ready to walk on. One takes up to a third of a second to model and paint and holds a
// large texture, so they are made in the idle moments of earlier frames and only `size` are kept.
export class Animals {
  constructor(size, prepare) {
    this.size = size; this.prepare = prepare;
    this.ready = new Map();           // kind -> model, the one used longest ago first
    this.making = new Set();
  }
  want(kind) {
    if (this.ready.has(kind) || this.making.has(kind)) return;
    this.making.add(kind);
    enqueueIdle(make(kind), (model) => this._finish(kind, model));
  }
  // For behind the loading screen, where nobody sees the picture stand still.
  now(kind) { this.making.add(kind); return this._finish(kind, runThrough(make(kind))); }
  async _finish(kind, model) {
    await this.prepare(model.group);
    this.making.delete(kind); this.ready.set(kind, model);
  }
  // Takes one on stage and lets go of those that have waited longest.
  use(kind) {
    const model = this.ready.get(kind);
    this.ready.delete(kind); this.ready.set(kind, model);
    for (const [k, m] of this.ready) if (this.ready.size > this.size && k !== kind) { this.ready.delete(k); m.group.removeFromParent(); m.dispose(); }
    return model;
  }
}
