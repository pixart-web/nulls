// Copia binários (ffmpeg, ffprobe, whisper-cli…) e TODAS as dylibs não-sistema de que dependem
// para vendor/, reescreve os caminhos para relativos (@loader_path) e volta a assinar ad-hoc.
// Resultado: a app não depende do Homebrew.  Uso: node scripts/vendor.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'vendor');
const BIN = path.join(OUT, 'bin'), LIB = path.join(OUT, 'lib');
const sh = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const wanted = ['ffmpeg', 'ffprobe', 'whisper-cli', 'dvdauthor'];
const extraBins = process.argv.slice(2); // binários próprios já compilados (ex.: vendor/bin/nulls-vision)
const isSystem = p => p.startsWith('/System/') || p.startsWith('/usr/lib/');

fs.rmSync(LIB, { recursive: true, force: true });
fs.mkdirSync(BIN, { recursive: true }); fs.mkdirSync(LIB, { recursive: true });

function deps(file) {
  return sh('otool', ['-L', file]).split('\n').slice(1).map(l => l.trim().split(' (')[0]).filter(Boolean);
}
function rpaths(file) {
  const out = sh('otool', ['-l', file]).split('\n'); const r = [];
  for (let i = 0; i < out.length; i++) if (out[i].includes('LC_RPATH')) { const m = out[i + 2]?.match(/path (.+) \(offset/); if (m) r.push(m[1]); }
  return r;
}
function resolveDep(dep, from, fromOrig) {
  if (dep.startsWith('/')) return fs.existsSync(dep) ? fs.realpathSync(dep) : null;
  const base = dep.replace(/^@(rpath|loader_path|executable_path)\//, '');
  const dirs = [];
  if (dep.startsWith('@rpath/')) for (const r of rpaths(fromOrig)) dirs.push(r.replace('@loader_path', path.dirname(fromOrig)).replace('@executable_path', path.dirname(fromOrig)));
  dirs.push(path.dirname(fromOrig), '/opt/homebrew/lib');
  for (const d of dirs) { const p = path.join(d, base); if (fs.existsSync(p)) return fs.realpathSync(p); }
  return null;
}

const queue = []; // { orig, dest, isBin }
const copied = new Map(); // basename -> orig
for (const w of wanted) {
  let p; try { p = sh('which', [w]).trim(); } catch { console.warn(`⚠︎ ${w} não encontrado — ignorado`); continue; }
  const orig = fs.realpathSync(p), dest = path.join(BIN, w);
  fs.copyFileSync(orig, dest); fs.chmodSync(dest, 0o755);
  queue.push({ orig, dest, isBin: true });
}
for (const b of extraBins) queue.push({ orig: path.resolve(b), dest: path.resolve(b), isBin: true });

// ggml (whisper) carrega backends dinamicamente — copia-os também
const ggmlDirs = ['/opt/homebrew/opt/ggml/libexec', '/opt/homebrew/opt/whisper-cpp/libexec'];
for (const d of ggmlDirs) if (fs.existsSync(d)) for (const f of fs.readdirSync(d)) if (f.endsWith('.so') || f.endsWith('.dylib')) {
  const orig = fs.realpathSync(path.join(d, f)), dest = path.join(BIN, f);
  fs.copyFileSync(orig, dest); fs.chmodSync(dest, 0o755);
  queue.push({ orig, dest, isBin: true });
}

while (queue.length) {
  const item = queue.shift();
  for (const dep of deps(item.orig)) {
    if (isSystem(dep)) continue;
    const real = resolveDep(dep, item.dest, item.orig);
    if (!real) { if (!dep.startsWith('@')) console.warn(`⚠︎ dependência não resolvida: ${dep} (de ${path.basename(item.orig)})`); continue; }
    if (real === item.orig) continue; // o próprio id
    const base = path.basename(real);
    const dest = path.join(LIB, base);
    if (!copied.has(base)) {
      copied.set(base, real);
      fs.copyFileSync(real, dest); fs.chmodSync(dest, 0o755);
      queue.push({ orig: real, dest, isBin: false });
    }
    const newRef = item.isBin ? `@executable_path/../lib/${base}` : `@loader_path/${base}`;
    sh('install_name_tool', ['-change', dep, newRef, item.dest]);
  }
  if (!item.isBin) sh('install_name_tool', ['-id', `@loader_path/${path.basename(item.dest)}`, item.dest]);
  // remove rpaths absolutos do Homebrew
  for (const r of rpaths(item.dest)) if (r.startsWith('/opt/homebrew') || r.startsWith('/usr/local')) {
    try { sh('install_name_tool', ['-delete_rpath', r, item.dest]); } catch { }
  }
  if (item.isBin) try { sh('install_name_tool', ['-add_rpath', '@executable_path/../lib', item.dest]); } catch { }
}

// assinar ad-hoc (install_name_tool invalida a assinatura; no Apple Silicon um binário sem assinatura é morto)
const all = [...fs.readdirSync(LIB).map(f => path.join(LIB, f)), ...fs.readdirSync(BIN).map(f => path.join(BIN, f))];
for (const f of all) sh('codesign', ['--force', '--sign', '-', f]);

// modelo RNNoise para a "voz de estúdio" (arnndn) — ~300 KB, descarregado uma vez
const RNN = path.join(OUT, 'models', 'cb.rnnn');
if (!fs.existsSync(RNN)) {
  fs.mkdirSync(path.dirname(RNN), { recursive: true });
  try { sh('curl', ['-fsSL', '--max-time', '60', '-o', RNN, 'https://raw.githubusercontent.com/richardpl/arnndn-models/master/cb.rnnn']); console.log('modelo de voz cb.rnnn descarregado'); }
  catch { fs.rmSync(RNN, { force: true }); console.warn('⚠︎ não consegui descarregar cb.rnnn — a voz de estúdio usa o afftdn'); }
}

// verificação
let bad = 0;
for (const f of all) for (const d of deps(f)) if (d.startsWith('/opt/homebrew') || d.startsWith('/usr/local')) { console.error(`✗ ${path.basename(f)} ainda aponta para ${d}`); bad++; }
const size = all.reduce((s, f) => s + fs.statSync(f).size, 0);
console.log(`vendor/: ${fs.readdirSync(BIN).length} binários, ${fs.readdirSync(LIB).length} bibliotecas, ${(size / 1e6).toFixed(0)} MB${bad ? `, ${bad} referências por corrigir` : ' — sem referências ao Homebrew'}`);
process.exit(bad ? 1 : 0);
