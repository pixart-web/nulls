// Reenquadramento inteligente (ex.: 16:9 → 9:16) a partir da pista de rostos/saliência do nulls-helper.
// Gera comandos sendcmd que movem a janela de corte ao longo do tempo, com zona morta, suavização e cortes de cena.
import { spawn } from 'node:child_process';
import { BIN } from './bin.js';

export function trackAsset(file, rate = 3) {
  return new Promise((resolve, reject) => {
    const p = spawn(BIN.helper, ['track', file, String(rate)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let o = '', e = '';
    p.stdout.on('data', d => o += d); p.stderr.on('data', d => e += d);
    p.on('error', reject);
    p.on('close', c => { if (c !== 0) return reject(new Error('Deteção falhou: ' + e.trim())); try { resolve(JSON.parse(o)); } catch (err) { reject(err); } });
  });
}

import { cameraPath } from '../public/js/shared/camera.js';
export { cameraPath };

// Comandos sendcmd para um filtro crop@rf aplicado sobre os píxeis codificados da fonte
export function reframePath(asset, clip, dstAR) {
  const info = asset.info; if (!info) return null;
  const { horizontal, winFrac, path } = cameraPath(asset, clip, dstAR);
  const sar = info.sar || 1;
  const rot = info.displayWidth !== Math.round(info.width * sar) && info.height === info.width; // n/a
  void rot;
  const cw = horizontal ? Math.round(info.width * winFrac / 2) * 2 : info.width;
  const ch = horizontal ? info.height : Math.round(info.height * winFrac / 2) * 2;
  const pos = c => horizontal ? Math.round((c - winFrac / 2) * info.width) : Math.round((c - winFrac / 2) * info.height);
  const lines = []; let prev = null;
  for (const p of path) {
    const v = pos(p.c);
    if (v !== prev) { lines.push(`${p.t.toFixed(2)} crop@rf ${horizontal ? 'x' : 'y'} ${v};`); prev = v; }
  }
  const x0 = horizontal ? pos(path[0].c) : 0, y0 = horizontal ? 0 : pos(path[0].c);
  return { commands: lines.join('\n') + '\n', cw, ch, x0: Math.max(0, x0), y0: Math.max(0, y0) };
}
