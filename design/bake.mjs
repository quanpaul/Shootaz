// Sculpts the detailed bodies once and saves them: node design/bake.mjs <folder>
import { gzipSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { bodyGeometry, pack } from './bodies.js';
const dir = process.argv[2]; mkdirSync(dir, { recursive: true });
for (const kind of ['human', 'alien']) for (const level of ['medium', 'high']) { const z = gzipSync(pack(bodyGeometry(kind, level)), { level: 9 }); writeFileSync(`${dir}/${kind}-${level}.js`, `export default "${z.toString('base64')}";\n`); console.log(kind, level, Math.round(z.length / 1024) + ' KB'); }
