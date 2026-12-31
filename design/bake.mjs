// Sculpts the human and alien once and saves them for the game: npm run bodies
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { alien, human, pack } from './sculpt.js';
for (const [kind, make] of Object.entries({ human, alien })) for (const level of ['low', 'medium', 'high']) { const g = make(level), z = gzipSync(pack(g), { level: 9 }); writeFileSync(new URL(`../src/bodies/${kind}-${level}.bin`, import.meta.url), z); console.log(kind, level, g.index.count / 3, 'triangles', Math.round(z.length / 1024) + ' KB'); }
