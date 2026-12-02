// Identificação de intervenientes (diarização) 100% local:
// turnos de fala (a partir das palavras) → impressão vocal por turno (MFCC + tom) → agrupamento (k-means + silhueta).
import { spawn } from 'node:child_process';
import { BIN } from './bin.js';

const SR = 16000;
export const SPEAKER_COLORS = ['#FFD23F', '#7FDBFF', '#FF7AB6', '#7CFF8A', '#C59BFF', '#FF9F43'];

function readPCM(file, signal) {
  return new Promise((resolve, reject) => {
    const p = spawn(BIN.ffmpeg, ['-hide_banner', '-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(SR), '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    if (signal) signal.addEventListener('abort', () => p.kill('SIGKILL'), { once: true });
    const bufs = []; let n = 0, err = '';
    p.stdout.on('data', d => { bufs.push(d); n += d.length; });
    p.stderr.on('data', d => err += d);
    p.on('error', reject);
    p.on('close', c => {
      if (c !== 0) return reject(new Error('áudio: ' + err.slice(-200)));
      const b = Buffer.concat(bufs, n);
      resolve(new Int16Array(b.buffer, b.byteOffset, Math.floor(b.length / 2)));
    });
  });
}

// ---------- MFCC ----------
const N = 512, HOP = 160, NMEL = 26, NCEP = 13;
const hann = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)));
const mel = f => 2595 * Math.log10(1 + f / 700), imel = m => 700 * (10 ** (m / 2595) - 1);
const melBank = (() => {
  const lo = mel(80), hi = mel(7600), pts = Array.from({ length: NMEL + 2 }, (_, i) => Math.floor((N + 1) * imel(lo + (hi - lo) * i / (NMEL + 1)) / SR));
  return Array.from({ length: NMEL }, (_, m) => {
    const w = new Float64Array(N / 2 + 1);
    for (let k = pts[m]; k < pts[m + 1]; k++) w[k] = (k - pts[m]) / Math.max(1, pts[m + 1] - pts[m]);
    for (let k = pts[m + 1]; k < pts[m + 2]; k++) w[k] = (pts[m + 2] - k) / Math.max(1, pts[m + 2] - pts[m + 1]);
    return w;
  });
})();
const dct = Array.from({ length: NCEP }, (_, i) => Float64Array.from({ length: NMEL }, (_, j) => Math.cos(Math.PI * i * (j + 0.5) / NMEL)));
function fft(re, im) { // radix-2 in-place
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const ar = re[i + j], ai = im[i + j], br = re[i + j + len / 2] * cr - im[i + j + len / 2] * ci, bi = re[i + j + len / 2] * ci + im[i + j + len / 2] * cr;
        re[i + j] = ar + br; im[i + j] = ai + bi; re[i + j + len / 2] = ar - br; im[i + j + len / 2] = ai - bi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
// Tom fundamental por autocorrelação (70–400 Hz); 0 se não vozeado
function pitch(frame) {
  let e = 0; for (const v of frame) e += v * v; if (e < 1e-4 * frame.length) return 0;
  let best = 0, bestLag = 0;
  for (let lag = Math.floor(SR / 400); lag <= Math.floor(SR / 70); lag++) {
    let s = 0; for (let i = 0; i + lag < frame.length; i++) s += frame[i] * frame[i + lag];
    if (s > best) { best = s; bestLag = lag; }
  }
  return best / e > 0.35 ? SR / bestLag : 0;
}
function features(pcm, s, e) {
  const a = Math.floor(s * SR), b = Math.min(pcm.length, Math.floor(e * SR));
  const frames = [], f0s = [];
  const re = new Float64Array(N), im = new Float64Array(N), fr = new Float64Array(N);
  for (let st = a; st + N <= b; st += HOP) {
    let energy = 0;
    for (let i = 0; i < N; i++) { const v = pcm[st + i] / 32768; fr[i] = v; re[i] = v * hann[i]; im[i] = 0; energy += v * v; }
    if (energy / N < 1e-5) continue; // silêncio
    fft(re, im);
    const pow = new Float64Array(N / 2 + 1); for (let k = 0; k <= N / 2; k++) pow[k] = re[k] * re[k] + im[k] * im[k];
    const logm = melBank.map(w => { let s2 = 0; for (let k = 0; k < w.length; k++) s2 += w[k] * pow[k]; return Math.log(s2 + 1e-10); });
    frames.push(dct.map(d => d.reduce((acc, c, j) => acc + c * logm[j], 0)).slice(1)); // sem c0 (volume)
    if (frames.length % 4 === 0) { const p = pitch(fr); if (p) f0s.push(p); }
  }
  if (frames.length < 20) return null;
  const dim = frames[0].length, mean = new Array(dim).fill(0), sd = new Array(dim).fill(0);
  for (const f of frames) f.forEach((v, i) => mean[i] += v / frames.length);
  for (const f of frames) f.forEach((v, i) => sd[i] += (v - mean[i]) ** 2 / frames.length);
  f0s.sort((x, y) => x - y);
  const f0 = f0s.length ? f0s[Math.floor(f0s.length / 2)] : 0;
  return { vec: [...mean, ...sd.map(Math.sqrt)], f0 };
}

// ---------- agrupamento ----------
const dist = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));
function kmeans(X, k, iters = 40) {
  // inicialização k-means++ determinística (ponto mais distante)
  const mid = X[0].map((_, d) => X.reduce((s, x) => s + x[d], 0) / X.length);
  const C = [X.reduce((b, x) => dist(x, mid) > dist(b, mid) ? x : b, X[0]).slice()];
  while (C.length < k) { let far = 0, fi = 0; X.forEach((x, i) => { const d = Math.min(...C.map(c => dist(x, c))); if (d > far) { far = d; fi = i; } }); C.push(X[fi].slice()); }
  let lab = new Array(X.length).fill(0);
  for (let it = 0; it < iters; it++) {
    const nl = X.map(x => { let b = 0, bd = Infinity; C.forEach((c, j) => { const d = dist(x, c); if (d < bd) { bd = d; b = j; } }); return b; });
    if (nl.every((v, i) => v === lab[i]) && it) break; lab = nl;
    for (let j = 0; j < k; j++) { const m = X.filter((_, i) => lab[i] === j); if (m.length) C[j] = m[0].map((_, d) => m.reduce((s, x) => s + x[d], 0) / m.length); }
  }
  return lab;
}
function silhouette(X, lab, k) {
  let tot = 0;
  X.forEach((x, i) => {
    const same = X.filter((_, j) => j !== i && lab[j] === lab[i]); if (!same.length) return;
    const a = same.reduce((s, y) => s + dist(x, y), 0) / same.length;
    let b = Infinity; for (let c = 0; c < k; c++) if (c !== lab[i]) { const o = X.filter((_, j) => lab[j] === c); if (o.length) b = Math.min(b, o.reduce((s, y) => s + dist(x, y), 0) / o.length); }
    tot += (b - a) / Math.max(a, b);
  });
  return tot / X.length;
}

export function speechTurns(words, { gap = 0.45, maxDur = 6 } = {}) {
  const turns = []; let cur = [];
  for (const w of words) {
    const last = cur[cur.length - 1];
    if (last && (w.s - last.e > gap || w.e - cur[0].s > maxDur || /[?.!…]$/.test(last.w))) { turns.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) turns.push(cur);
  return turns;
}

/** Devolve { speakers:[{id,name,color}], count } e escreve w.sp em cada palavra */
export async function diarize(file, transcript, { count = 0, signal, onProgress } = {}) {
  const pcm = await readPCM(file, signal);
  onProgress?.(0.3);
  const turns = speechTurns(transcript.words);
  // turnos com menos de 1,2 s não entram no agrupamento (impressão vocal pouco fiável); herdam do vizinho
  const feats = turns.map((t, i) => { if (i % 10 === 0) onProgress?.(0.3 + 0.5 * i / turns.length); return t[t.length - 1].e - t[0].s >= 1.2 ? features(pcm, t[0].s, t[t.length - 1].e) : null; });
  const idx = feats.map((f, i) => f ? i : -1).filter(i => i >= 0);
  if (idx.length < 2) { for (const w of transcript.words) w.sp = 0; return { speakers: [{ id: 0, name: 'Interveniente 1', color: SPEAKER_COLORS[0] }], count: 1 }; }
  // normalização (z-score) + peso extra para o tom de voz
  const raw = idx.map(i => [...feats[i].vec, feats[i].f0 ? Math.log(feats[i].f0) : NaN]);
  const f0s = raw.map(r => r[r.length - 1]).filter(Number.isFinite); const f0m = f0s.length ? f0s.reduce((a, b) => a + b, 0) / f0s.length : 0;
  raw.forEach(r => { if (!Number.isFinite(r[r.length - 1])) r[r.length - 1] = f0m; });
  const dim = raw[0].length;
  const mu = Array.from({ length: dim }, (_, d) => raw.reduce((s, r) => s + r[d], 0) / raw.length);
  const sg = Array.from({ length: dim }, (_, d) => Math.sqrt(raw.reduce((s, r) => s + (r[d] - mu[d]) ** 2, 0) / raw.length) || 1);
  const X = raw.map(r => r.map((v, d) => (v - mu[d]) / sg[d] * (d === dim - 1 ? 2 : 1)));
  let best = { k: 1, lab: new Array(X.length).fill(0), s: 0 };
  const ks = count ? [count] : [2, 3, 4, 5, 6].filter(k => k < X.length);
  const minSize = Math.max(2, Math.round(X.length * 0.08));
  for (const k of ks) {
    const lab = kmeans(X, k);
    const sizes = Array.from({ length: k }, (_, c) => lab.filter(l => l === c).length);
    if (!count && sizes.some(n => n < minSize)) continue; // grupos minúsculos = ruído, não um interveniente
    const s = silhouette(X, lab, k); if (count || s > best.s) best = { k, lab, s };
  }
  if (!count && best.s < 0.2) best = { k: 1, lab: new Array(X.length).fill(0), s: best.s }; // vozes indistinguíveis → um só
  onProgress?.(0.9);
  // etiqueta por turno; turnos sem impressão herdam do vizinho; renumera por ordem de aparição
  const turnLab = new Array(turns.length).fill(-1); idx.forEach((ti, j) => turnLab[ti] = best.lab[j]);
  for (let i = 0; i < turnLab.length; i++) if (turnLab[i] < 0) turnLab[i] = turnLab[i - 1] ?? turnLab.find(x => x >= 0) ?? 0;
  // suavização: turno curto isolado entre dois do mesmo interveniente
  for (let i = 1; i + 1 < turns.length; i++) { const d = turns[i][turns[i].length - 1].e - turns[i][0].s; if (d < 1 && turnLab[i - 1] === turnLab[i + 1]) turnLab[i] = turnLab[i - 1]; }
  const order = []; for (const l of turnLab) if (!order.includes(l)) order.push(l);
  turns.forEach((t, i) => { const sp = order.indexOf(turnLab[i]); for (const w of t) w.sp = sp; });
  for (const seg of transcript.segments || []) { const ws = transcript.words.filter(w => w.s >= seg.s - 0.05 && w.e <= seg.e + 0.05); const c = {}; for (const w of ws) c[w.sp] = (c[w.sp] || 0) + 1; seg.sp = Number(Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0); }
  const old = transcript.speakers || [];
  return { speakers: order.map((_, i) => ({ id: i, name: old[i]?.name || `Interveniente ${i + 1}`, color: old[i]?.color || SPEAKER_COLORS[i % SPEAKER_COLORS.length] })), count: order.length, quality: Math.round(best.s * 100) / 100 };
}
