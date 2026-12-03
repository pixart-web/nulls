// Amostras sintéticas para os testes (nunca usar ficheiros reais do utilizador)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { BIN } from '../lib/bin.js';

export const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nulls-test-'));
export function ff(args) {
  const r = spawnSync(BIN.ffmpeg, ['-y', '-v', 'error', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
}
// fala simulada: rajadas de ruído com envelope irregular e pausas (determinístico), gerada em JS
export function speechLike(file, seconds = 20, seed = 7) {
  let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const sr = 16000, n = seconds * sr, x = new Float32Array(n);
  let t = 0, lp = 0;
  while (t < n) {
    const on = Math.round((0.12 + rnd() * 0.45) * sr), off = Math.round((0.06 + rnd() * 0.35) * sr), amp = 0.2 + rnd() * 0.6;
    for (let i = 0; i < on && t + i < n; i++) { lp = lp * 0.7 + (rnd() * 2 - 1) * 0.3; x[t + i] = lp * amp * Math.sin(Math.PI * i / on); }
    t += on + off;
  }
  const r = spawnSync(BIN.ffmpeg, ['-y', '-v', 'error', '-f', 'f32le', '-ar', String(sr), '-ac', '1', '-i', 'pipe:0', '-ar', '48000', file], { input: Buffer.from(x.buffer) });
  if (r.status !== 0) throw new Error(String(r.stderr));
  return file;
}
