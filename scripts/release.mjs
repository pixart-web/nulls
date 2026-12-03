// Publica uma versão no GitHub (pixart-web/nulls) com o DMG em anexo. Requer o gh autenticado.
// Uso: npm run dist && npm run release -- "Notas da versão"
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const dmg = path.join(ROOT, 'dist', `Nulls-Video-Editor-${version}-arm64.dmg`);
if (!fs.existsSync(dmg)) { console.error(`Falta ${path.relative(ROOT, dmg)} — corre primeiro "npm run dist".`); process.exit(1); }
const notes = process.argv.slice(2).join(' ') || `Nulls ${version}`;
execFileSync('gh', ['release', 'create', `v${version}`, dmg, '--repo', 'pixart-web/nulls', '--title', `Nulls ${version}`, '--notes', notes], { stdio: 'inherit' });
