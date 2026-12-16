import { readdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const texDir = join(root, 'public/assets/textures');
const hdrDir = join(root, 'public/assets/hdri');
const out = { textures: {}, hdri: [] };
if (existsSync(texDir)) for (const d of readdirSync(texDir)) {
  const p = join(texDir, d);
  if (!statSync(p).isDirectory()) continue;
  out.textures[d] = readdirSync(p).filter(f => /\.(jpg|png|webp)$/i.test(f));
}
if (existsSync(hdrDir)) out.hdri = readdirSync(hdrDir).filter(f => /\.(hdr|exr)$/i.test(f));
writeFileSync(join(root, 'src/assets-manifest.json'), JSON.stringify(out, null, 1));
console.log(out);
