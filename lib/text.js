// Render de títulos e legendas em PNG através do nulls-helper (CoreText), com cache por conteúdo
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BIN } from './bin.js';

export const CAPTION_STYLES = {
  bold: { weight: 'black', color: '#FFFFFF', highlightColor: '#FFD23F', stroke: 6, strokeColor: '#000000', shadow: true, uppercase: true },
  clean: { weight: 'bold', color: '#FFFFFF', highlightColor: '#7FDBFF', stroke: 0, shadow: true, uppercase: false },
  box: { weight: 'bold', color: '#FFFFFF', highlightColor: '#FFD23F', box: true, boxColor: '#000000B0', shadow: false, uppercase: false },
  karaoke: { weight: 'black', color: '#FFFFFFB0', highlightColor: '#4CFF7A', stroke: 5, strokeColor: '#000000', shadow: true, uppercase: true },
  minimal: { weight: 'medium', color: '#FFFFFF', highlightColor: '#FFFFFF', stroke: 0, shadow: true, uppercase: false },
};

// specs: [{ text, size, ... }] → devolve [{ file, w, h }] (mesma ordem)
export async function renderTexts(specs, cacheDir) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const todo = [], results = [];
  for (const s of specs) {
    const key = crypto.createHash('sha1').update(JSON.stringify(s)).digest('hex').slice(0, 16);
    const file = path.join(cacheDir, `t-${key}.png`), meta = file + '.json';
    if (fs.existsSync(file) && fs.existsSync(meta)) results.push({ file, ...JSON.parse(fs.readFileSync(meta, 'utf8')) });
    else { const r = { file }; results.push(r); todo.push({ spec: { ...s, out: file }, r, meta }); }
  }
  // em lotes, para não estourar o stdin
  for (let i = 0; i < todo.length; i += 200) {
    const batch = todo.slice(i, i + 200);
    const out = await new Promise((resolve, reject) => {
      const p = spawn(BIN.helper, ['text'], { stdio: ['pipe', 'pipe', 'pipe'] });
      let o = '', e = '';
      p.stdout.on('data', d => o += d); p.stderr.on('data', d => e += d);
      p.on('error', reject);
      p.on('close', c => c === 0 ? resolve(o) : reject(new Error('nulls-helper: ' + e.trim())));
      p.stdin.end(JSON.stringify(batch.map(b => b.spec)));
    });
    const lines = out.trim().split('\n').map(l => JSON.parse(l));
    lines.forEach((l, k) => { const b = batch[k]; b.r.w = l.w; b.r.h = l.h; fs.writeFileSync(b.meta, JSON.stringify({ w: l.w, h: l.h })); });
  }
  return results;
}

// Agrupa palavras (do transcript mapeado na timeline) em blocos de legenda
export function chunkWords(words, { maxWords = 4, maxChars = 22, maxGap = 0.6 } = {}) {
  const chunks = []; let cur = [];
  const flush = () => { if (cur.length) chunks.push(cur); cur = []; };
  for (const w of words) {
    const last = cur[cur.length - 1];
    const text = cur.map(x => x.w).join(' ');
    if (last && (w.s - last.e > maxGap || cur.length >= maxWords || (text + ' ' + w.w).length > maxChars || /[.!?]$/.test(last.w) || (w.sp != null && w.sp !== last.sp))) flush();
    cur.push(w);
  }
  flush();
  return chunks;
}

export function censorWord(w, list) {
  if (!list?.length) return w;
  const bare = w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  return list.some(c => c && bare === c.toLowerCase()) ? w[0] + '*'.repeat(Math.max(1, w.length - 1)) : w;
}
