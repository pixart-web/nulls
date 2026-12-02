// Transcrição local (whisper.cpp) com tempos por palavra, legendas SRT/VTT e deteção de muletas/silêncios/tomadas repetidas
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BIN, MODELS_DIR } from './bin.js';
import { ffmpeg } from './ff.js';

export function modelPath() {
  if (!fs.existsSync(MODELS_DIR)) return null;
  const pref = ['ggml-large-v3-turbo-q5_0.bin', 'ggml-small-q5_1.bin', 'ggml-small.bin', 'ggml-base-q5_1.bin', 'ggml-base.bin', 'ggml-tiny-q5_1.bin'];
  for (const m of pref) if (fs.existsSync(path.join(MODELS_DIR, m))) return path.join(MODELS_DIR, m);
  const any = fs.readdirSync(MODELS_DIR).find(f => /^ggml-.*\.bin$/.test(f));
  return any ? path.join(MODELS_DIR, any) : null;
}

export async function transcribe(file, { lang = 'auto', prompt = '', tmpDir, onProgress, signal } = {}) {
  const model = modelPath();
  if (!model) throw new Error('Modelo de transcrição em falta (vendor/models).');
  fs.mkdirSync(tmpDir, { recursive: true });
  const wav = path.join(tmpDir, `tr-${Date.now()}.wav`);
  await ffmpeg(['-i', file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], { signal });
  const base = wav.replace(/\.wav$/, '');
  const args = ['-m', model, '-f', wav, '-l', lang || 'auto', '-ojf', '-of', base, '-pp', '-t', String(Math.max(4, Math.min(8, (await import('node:os')).cpus().length - 2))), '-sow'];
  if (prompt) args.push('--prompt', prompt.slice(0, 400));
  await new Promise((resolve, reject) => {
    const p = spawn(BIN.whisper, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GGML_METAL_PATH_RESOURCES: path.dirname(BIN.whisper) } });
    let err = '';
    if (signal) signal.addEventListener('abort', () => p.kill('SIGKILL'), { once: true });
    const onData = d => { const s = String(d); err += s; if (err.length > 40000) err = err.slice(-20000); const m = [...s.matchAll(/progress\s*=\s*(\d+)%/g)].pop(); if (m) onProgress?.(Number(m[1]) / 100); };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.on('error', reject);
    p.on('close', c => signal?.aborted ? reject(Object.assign(new Error('Cancelado'), { cancelled: true })) : c === 0 ? resolve() : reject(new Error('whisper: ' + err.split('\n').filter(Boolean).slice(-3).join(' | '))));
  });
  const json = JSON.parse(fs.readFileSync(base + '.json', 'utf8'));
  fs.rmSync(wav, { force: true }); fs.rmSync(base + '.json', { force: true });
  return parseWhisper(json);
}

// Converte o JSON completo do whisper em palavras (a partir dos tokens) + segmentos
export function parseWhisper(json) {
  const lang = json.result?.language || json.params?.language || null;
  const words = [], segments = [];
  for (const seg of json.transcription || []) {
    const sStart = seg.offsets.from / 1000, sEnd = seg.offsets.to / 1000;
    const text = (seg.text || '').trim();
    if (!text || /^\[.*\]$/.test(text) || /^\(.*\)$/.test(text)) continue; // [Música], (risos)…
    segments.push({ s: sStart, e: sEnd, text });
    let cur = null;
    for (const tk of seg.tokens || []) {
      const t = tk.text || '';
      if (/^\[_|^<\|/.test(t)) continue; // tokens especiais
      const from = (tk.offsets?.from ?? seg.offsets.from) / 1000, to = (tk.offsets?.to ?? seg.offsets.to) / 1000;
      if (!cur || /^\s/.test(t)) {
        if (cur && cur.w.trim()) words.push(finish(cur));
        cur = { w: t.trimStart(), s: from, e: to, ps: [tk.p ?? 1] };
      } else { cur.w += t; cur.e = to; cur.ps.push(tk.p ?? 1); }
    }
    if (cur && cur.w.trim()) words.push(finish(cur));
  }
  // corrige sobreposições e palavras com duração nula
  for (let i = 0; i < words.length; i++) {
    const w = words[i], n = words[i + 1];
    if (w.e <= w.s) w.e = w.s + 0.08;
    if (n && w.e > n.s) w.e = Math.max(w.s + 0.04, n.s);
  }
  return { lang, words, segments, engine: 'whisper.cpp' };
}
function finish(c) { return { w: c.w.trim(), s: round(c.s), e: round(c.e), p: round(c.ps.reduce((a, b) => a + b, 0) / c.ps.length) }; }
const round = v => Math.round(v * 1000) / 1000;

// ---------- legendas ----------
function fmt(t, sep) {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(r).padStart(3, '0')}`;
}
// Linhas de legenda (máx. 42 caracteres, 2 linhas, ≤ 6 s) a partir das palavras
export function subtitleCues(words, { maxChars = 42, maxDur = 6, maxGap = 1 } = {}) {
  const cues = []; let cur = [];
  const len = ws => ws.map(w => w.w).join(' ').length;
  const flush = () => { if (cur.length) cues.push({ s: cur[0].s, e: cur[cur.length - 1].e, text: cur.map(w => w.w).join(' ') }); cur = []; };
  for (const w of words) {
    const last = cur[cur.length - 1];
    if (last && (w.s - last.e > maxGap || len([...cur, w]) > maxChars * 2 || w.e - cur[0].s > maxDur || /[.!?]$/.test(last.w))) flush();
    cur.push(w);
  }
  flush();
  // quebra em 2 linhas equilibradas
  return cues.map(c => {
    if (c.text.length <= maxChars) return c;
    const ws = c.text.split(' '); let best = 1, bestDiff = Infinity;
    for (let i = 1; i < ws.length; i++) { const a = ws.slice(0, i).join(' ').length, b = ws.slice(i).join(' ').length; if (Math.abs(a - b) < bestDiff) { bestDiff = Math.abs(a - b); best = i; } }
    return { ...c, text: ws.slice(0, best).join(' ') + '\n' + ws.slice(best).join(' ') };
  });
}
export function toSRT(cues) { return cues.map((c, i) => `${i + 1}\n${fmt(c.s, ',')} --> ${fmt(c.e, ',')}\n${c.text}\n`).join('\n'); }
export function toVTT(cues) { return 'WEBVTT\n\n' + cues.map(c => `${fmt(c.s, '.')} --> ${fmt(c.e, '.')}\n${c.text}\n`).join('\n'); }
export function parseSRT(text) {
  const words = []; const cues = [];
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const m = block.match(/(\d+:\d+:\d+[,.]\d+)\s*-->\s*(\d+:\d+:\d+[,.]\d+)\n([\s\S]+)/);
    if (!m) continue;
    const ts = x => { const [h, mi, s] = x.replace(',', '.').split(':').map(Number); return h * 3600 + mi * 60 + s; };
    const s = ts(m[1]), e = ts(m[2]), txt = m[3].replace(/<[^>]+>/g, '').replace(/\n/g, ' ').trim();
    cues.push({ s, e, text: txt });
    const ws = txt.split(/\s+/); ws.forEach((w, i) => words.push({ w, s: s + (e - s) * i / ws.length, e: s + (e - s) * (i + 1) / ws.length, p: 1 }));
  }
  return { lang: null, words, segments: cues, engine: 'srt' };
}

// ---------- limpeza por transcript ----------
const FILLERS = {
  pt: ['hum', 'hmm', 'humm', 'hã', 'ãh', 'ahn', 'éh', 'eh', 'ah', 'uh', 'tipo', 'pronto', 'portanto', 'basicamente', 'ok', 'né', 'pá'],
  en: ['um', 'uh', 'uhm', 'er', 'erm', 'ah', 'hmm', 'like', 'basically', 'actually', 'literally', 'so'],
  es: ['eh', 'em', 'este', 'pues', 'o sea', 'bueno'],
  fr: ['euh', 'ben', 'bah', 'genre', 'voilà'],
};
// Só as interjeições puras são removidas por defeito; as palavras-muleta ("tipo", "like") só se repetidas/isoladas
const PURE = new Set(['hum', 'hmm', 'humm', 'hã', 'ãh', 'ahn', 'éh', 'eh', 'ah', 'uh', 'um', 'uhm', 'er', 'erm', 'euh', 'em']);
const bare = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function findFillers(words, lang = 'pt', { aggressive = false } = {}) {
  const list = new Set([...(FILLERS[lang] || []), ...FILLERS.pt, ...FILLERS.en]);
  const out = [];
  words.forEach((w, i) => {
    const b = bare(w.w); if (!b) return;
    if (PURE.has(b)) out.push(i);
    else if (aggressive && list.has(b)) {
      const prev = words[i - 1], next = words[i + 1];
      const isolated = (!prev || w.s - prev.e > 0.25 || /[,.]$/.test(prev.w)) && (!next || next.s - w.e > 0.2 || /,$/.test(w.w));
      if (isolated) out.push(i);
    }
  });
  return out;
}

// Intervalos de silêncio entre palavras (> minGap) — devolve [{s,e}] a remover, deixando "pad" de respiração
export function findSilences(words, { minGap = 0.7, pad = 0.18, duration } = {}) {
  const out = [];
  let prevEnd = 0;
  for (const w of words) {
    if (w.s - prevEnd > minGap) out.push({ s: prevEnd + pad, e: w.s - pad });
    prevEnd = Math.max(prevEnd, w.e);
  }
  if (duration && duration - prevEnd > minGap) out.push({ s: prevEnd + pad, e: duration });
  return out.filter(r => r.e - r.s > 0.1);
}

// Tomadas repetidas: segmentos consecutivos muito semelhantes → sugere remover o primeiro (mais antigo)
export function findRetakes(segments) {
  const toks = s => new Set(s.text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(x => x.length > 2));
  const out = [];
  for (let i = 0; i + 1 < segments.length; i++) {
    for (let j = i + 1; j <= Math.min(i + 2, segments.length - 1); j++) {
      const a = toks(segments[i]), b = toks(segments[j]);
      if (a.size < 3 || b.size < 3) continue;
      const inter = [...a].filter(x => b.has(x)).length;
      const sim = inter / Math.min(a.size, b.size);
      if (sim > 0.7) { out.push({ s: segments[i].s, e: segments[j].s, similarity: Math.round(sim * 100) / 100, text: segments[i].text }); break; }
    }
  }
  return out;
}
