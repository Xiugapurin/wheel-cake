import { makeAnimal } from '../customers/animals.js';
import { Skin } from '../customers/kit.js';

const surface = Skin.prototype.surface, texture = Skin.prototype.texture;

self.onmessage = ({ data: kind }) => {
  const parts = [];
  let paint = null;
  Skin.prototype.surface = function (...args) {
    const g = surface.apply(this, args), a = g.attributes;
    parts.push({ position: a.position.array, normal: a.normal.array, uv: a.uv.array, index: g.index.array });
    return g;
  };
  Skin.prototype.texture = function () { paint = this.data; return texture.call(this); };
  makeAnimal(kind);
  self.postMessage({ kind, parts, paint }, [paint.buffer, ...parts.flatMap((p) => Object.values(p).map((v) => v.buffer))]);
};
