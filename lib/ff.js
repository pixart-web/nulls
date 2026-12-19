// Utilitários FFmpeg partilhados: execução com progresso, miniaturas, forma de onda
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { BIN } from './bin.js';
import { run } from './pipeline.js';

export { run };

// Corre ffmpeg com -progress e chama onProgress(0..1). Rejeita com as últimas linhas de erro.
export function ffmpeg(args, { duration = 0, onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(BIN.ffmpeg, ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '', buf = '';
    if (signal) { if (signal.aborted) p.kill('SIGKILL'); signal.addEventListener('abort', () => p.kill('SIGKILL'), { once: true }); }
    p.stdout.on('data', d => {
      buf += d; const lines = buf.split('\n'); buf = lines.pop();
      for (const l of lines) {
        const i = l.indexOf('='); const k = l.slice(0, i), v = l.slice(i + 1);
        if (k === 'out_time_us' && duration > 0) onProgress?.(Math.min(0.999, Number(v) / 1e6 / duration));
      }
    });
    p.stderr.on('data', d => { err += d; if (err.length > 60000) err = err.slice(-30000); });
    p.on('error', reject);
    p.on('close', code => {
      if (signal?.aborted) return reject(Object.assign(new Error('Cancelado'), { cancelled: true }));
      code === 0 ? resolve() : reject(new Error(err.split('\n').filter(l => l && !l.startsWith('  ')).slice(-4).join(' | ') || `ffmpeg saiu com ${code}`));
    });
  });
}

export async function thumbnail(file, out, t = 1, width = 480) {
  // imagens fixas (t = 0): sem -ss, que num JPG termina sem erro mas sem escrever nada
  const r = await run(BIN.ffmpeg, ['-y', '-hide_banner', '-v', 'error', ...(t > 0 ? ['-ss', String(t)] : []), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '4', out]);
  if (r.code !== 0 || !fs.existsSync(out)) { // ficheiros curtos: tenta o frame 0
    await run(BIN.ffmpeg, ['-y', '-hide_banner', '-v', 'error', '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2`, '-q:v', '4', out]);
  }
  return fs.existsSync(out);
}

// Tira de miniaturas (para a linha de tempo): N frames lado a lado
export async function filmstrip(file, out, duration, n = 12, h = 90) {
  const rate = n / Math.max(duration, 0.1);
  const r = await run(BIN.ffmpeg, ['-y', '-hide_banner', '-v', 'error', '-i', file, '-an', '-vf', `fps=${rate.toFixed(5)},scale=-2:${h},tile=${n}x1`, '-frames:v', '1', '-q:v', '5', out]);
  return r.code === 0 && fs.existsSync(out);
}

// Picos de áudio: 50 valores por segundo, 0..255
export function waveform(file, perSecond = 50) {
  return new Promise((resolve) => {
    const rate = perSecond * 80;
    const p = spawn(BIN.ffmpeg, ['-hide_banner', '-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'ignore'] });
    const peaks = []; let cur = 0, n = 0, rest = null;
    p.stdout.on('data', chunk => {
      if (rest) { chunk = Buffer.concat([rest, chunk]); rest = null; }
      const len = chunk.length - (chunk.length % 2);
      if (len < chunk.length) rest = chunk.subarray(len);
      for (let i = 0; i < len; i += 2) {
        const v = Math.abs(chunk.readInt16LE(i)); if (v > cur) cur = v;
        if (++n === 80) { peaks.push(Math.min(255, Math.round(Math.sqrt(cur / 32768) * 255))); cur = 0; n = 0; }
      }
    });
    p.on('close', () => resolve(peaks));
    p.on('error', () => resolve([]));
  });
}

export const IMG_EXT = ['.jpg', '.jpeg', '.png', '.heic', '.webp', '.tif', '.tiff', '.bmp', '.gif'];
export const AUD_EXT = ['.mp3', '.wav', '.aac', '.m4a', '.flac', '.ogg', '.opus', '.aif', '.aiff', '.wma'];
export const VID_EXT = ['.mp4', '.mov', '.m4v', '.mkv', '.avi', '.mts', '.m2ts', '.webm', '.mpg', '.mpeg', '.wmv', '.3gp', '.mxf', '.dv', '.ts', '.vob'];
export const SUB_EXT = ['.srt', '.vtt', '.ass'];
export const FONT_EXT = ['.ttf', '.otf', '.ttc'];
export const LUT_EXT = ['.cube', '.3dl'];
export function kindOf(name) {
  const e = name.toLowerCase().match(/\.[^.]+$/)?.[0] || '';
  if (VID_EXT.includes(e)) return 'video';
  if (AUD_EXT.includes(e)) return 'audio';
  if (IMG_EXT.includes(e)) return 'image';
  if (SUB_EXT.includes(e)) return 'subtitle';
  if (FONT_EXT.includes(e)) return 'font';
  if (LUT_EXT.includes(e)) return 'lut';
  return null;
}
