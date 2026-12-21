// Processamento de sinal de áudio em JavaScript puro: descodificação PCM, FFT, sincronização por forma de onda
// (correlação cruzada de envelopes de ataque) e deteção de tempo/batidas (fluxo espectral + programação dinâmica).
import { spawn } from 'node:child_process';
import { BIN } from './bin.js';

// Descodifica áudio mono float32 a `rate` Hz (opcionalmente só [start, start+dur])
export function decodePCM(file, { rate = 4000, start = 0, dur = null, signal } = {}) {
  return new Promise((resolve, reject) => {
    const args = ['-v', 'error'];
    if (start > 0) args.push('-ss', String(start));
    if (dur) args.push('-t', String(dur));
    args.push('-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'f32le', 'pipe:1');
    const p = spawn(BIN.ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = []; let err = '';
    p.stdout.on('data', d => chunks.push(d)); p.stderr.on('data', d => err += d);
    p.on('error', reject);
    signal?.addEventListener('abort', () => p.kill('SIGKILL'));
    p.on('close', code => {
      if (code !== 0) return reject(new Error('Não consegui ler o áudio: ' + err.slice(0, 200)));
      const b = Buffer.concat(chunks);
      resolve(new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4)).slice());
    });
  });
}

// FFT in-place (raiz 2) sobre re/im Float64Array
export function fft(re, im, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = 2 * Math.PI / len * (inverse ? 1 : -1), wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}
const pow2 = n => { let p = 1; while (p < n) p <<= 1; return p; };

// Correlação cruzada via FFT: devolve o atraso (em amostras) que melhor alinha b com a (b[t] ≈ a[t + lag])
export function xcorr(a, b, maxLag) {
  const n = pow2(a.length + b.length);
  const ar = new Float64Array(n), ai = new Float64Array(n), br = new Float64Array(n), bi = new Float64Array(n);
  ar.set(a); br.set(b);
  fft(ar, ai); fft(br, bi);
  for (let i = 0; i < n; i++) { const r = ar[i] * br[i] + ai[i] * bi[i], im = ai[i] * br[i] - ar[i] * bi[i]; ar[i] = r; ai[i] = im; }
  fft(ar, ai, true);
  let best = -Infinity, lag = 0, second = -Infinity;
  const lim = Math.min(maxLag ?? n, n / 2 - 1);
  const score = new Map();
  for (let l = -lim; l <= lim; l++) { const v = ar[(l + n) % n]; score.set(l, v); if (v > best) { best = v; lag = l; } }
  // segundo pico fora da vizinhança: mede a confiança do resultado
  for (const [l, v] of score) if (Math.abs(l - lag) > 50 && v > second) second = v;
  return { lag, peak: best, ratio: second > 0 ? best / second : 10 };
}

// Envelope de ataques (positivo da derivada do log-energia), hop em amostras
function onsetEnvelope(x, hop) {
  const m = Math.floor(x.length / hop), env = new Float64Array(m);
  let prev = 0;
  for (let i = 0; i < m; i++) {
    let e = 0; for (let j = i * hop, k = j + hop; j < k; j++) e += x[j] * x[j];
    const le = Math.log10(e / hop + 1e-9);
    env[i] = Math.max(0, le - prev); prev = le;
  }
  let mean = 0; for (const v of env) mean += v; mean /= m || 1;
  for (let i = 0; i < m; i++) env[i] -= mean;
  return env;
}

/**
 * Encontra o desfasamento entre dois ficheiros pelo som. Devolve offset em segundos tal que
 * o instante t do ficheiro B corresponde ao instante t + offset do ficheiro A (A = referência).
 */
export async function syncOffset(fileA, fileB, { maxSeconds = 600, signal } = {}) {
  const RATE = 4000, HOP = 8; // envelope a 500 Hz (2 ms)
  const [a, b] = await Promise.all([decodePCM(fileA, { rate: RATE, dur: maxSeconds, signal }), decodePCM(fileB, { rate: RATE, dur: maxSeconds, signal })]);
  if (a.length < RATE || b.length < RATE) throw new Error('Um dos ficheiros tem menos de 1 segundo de som.');
  const ea = onsetEnvelope(a, HOP), eb = onsetEnvelope(b, HOP);
  const coarse = xcorr(ea, eb);
  // refinamento ao nível da amostra (±6 ms) com a forma de onda
  const c = coarse.lag * HOP; let best = -Infinity, fine = c;
  const win = Math.min(b.length, RATE * 20), st = Math.max(0, Math.floor(b.length / 2 - win / 2));
  for (let l = c - 24; l <= c + 24; l++) {
    let s = 0; for (let i = st; i < st + win; i++) { const j = i + l; if (j >= 0 && j < a.length) s += a[j] * b[i]; }
    if (s > best) { best = s; fine = l; }
  }
  return { offset: Math.round(fine / RATE * 10000) / 10000, confidence: Math.min(1, Math.max(0, (coarse.ratio - 1) / 1.5)) };
}

// ---------- batidas ----------
// Fluxo espectral (FFT 1024, hop 128 @ 11025 Hz ≈ 86 fps de envelope)
function spectralFlux(x, sr) {
  const N = 1024, H = 128, frames = Math.floor((x.length - N) / H);
  const win = new Float64Array(N).map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  let prev = new Float64Array(N / 2); const flux = new Float64Array(Math.max(0, frames));
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = x[f * H + i] * win[i]; im[i] = 0; }
    fft(re, im);
    let s = 0; const cur = new Float64Array(N / 2);
    for (let k = 1; k < N / 2; k++) { cur[k] = Math.log1p(100 * Math.hypot(re[k], im[k])); const d = cur[k] - prev[k]; if (d > 0) s += d; }
    flux[f] = s; prev = cur;
  }
  return { flux, fps: sr / H, lead: N / 2 / sr + 0.032 }; // centro da janela + atraso medido do pico de fluxo (calibrado com metrónomo)
}

export async function detectBeats(file, { signal } = {}) {
  const SR = 11025;
  const x = await decodePCM(file, { rate: SR, signal });
  if (x.length < SR * 3) throw new Error('A música é demasiado curta para detetar o ritmo.');
  const { flux, fps, lead } = spectralFlux(x, SR);
  // normaliza (subtrai média móvel)
  const n = flux.length, env = new Float64Array(n), w = Math.round(fps * 0.5);
  let acc = 0; const q = [];
  for (let i = 0; i < n; i++) { q.push(flux[i]); acc += flux[i]; if (q.length > w) acc -= q.shift(); env[i] = Math.max(0, flux[i] - acc / q.length); }
  // tempo por autocorrelação (60–180 BPM, preferência suave por 120)
  let bestLag = 0, bestV = -Infinity; const raw = [];
  for (let bpm = 60; bpm <= 180; bpm += 0.5) {
    const lag = fps * 60 / bpm; let s = 0, c = 0;
    for (let i = Math.ceil(lag); i < n; i++) { const j = i - lag, j0 = Math.floor(j), fr = j - j0; s += env[i] * (env[j0] * (1 - fr) + env[j0 + 1] * fr); c++; }
    raw.push(s / (c || 1));
    const v = s / (c || 1) * Math.exp(-0.5 * (Math.log2(bpm / 120) / 1.0) ** 2);
    if (v > bestV) { bestV = v; bestLag = lag; }
  }
  // regularidade: o pico da autocorrelação face à mediana (música com batida ≫ 1; fala e ruído ≈ 1)
  const sorted = [...raw].sort((a, b) => a - b), med = sorted[sorted.length >> 1] || 1e-9;
  const periodicity = Math.min(99, Math.round(Math.max(...raw) / Math.max(med, 1e-12) * 100) / 100);
  const period = bestLag, bpm = Math.round(fps * 60 / period * 10) / 10;
  // seguimento de batidas por programação dinâmica (Ellis 2007)
  const score = new Float64Array(n), back = new Int32Array(n).fill(-1), alpha = 100;
  for (let i = 0; i < n; i++) {
    let best = 0, bi = -1;
    for (let j = Math.max(0, Math.round(i - 2 * period)); j <= i - Math.round(period / 2); j++) {
      const v = score[j] - alpha * Math.log((i - j) / period) ** 2;
      if (v > best || bi < 0) { best = v; bi = j; }
    }
    score[i] = env[i] + (bi >= 0 ? best : 0); back[i] = bi;
  }
  let i = 0, m = -Infinity;
  for (let k = Math.max(0, n - Math.round(period)); k < n; k++) if (score[k] > m) { m = score[k]; i = k; }
  const beats = [];
  while (i >= 0) { beats.push(Math.round((i / fps + lead) * 1000) / 1000); i = back[i]; }
  beats.reverse();
  // tempo final pela regressão linear das batidas (mais preciso do que a grelha da autocorrelação)
  let bpmOut = bpm;
  if (beats.length > 8) {
    const k = beats.length, mx = (k - 1) / 2, my = beats.reduce((a, b) => a + b, 0) / k;
    let num = 0, den = 0; beats.forEach((b, j) => { num += (j - mx) * (b - my); den += (j - mx) ** 2; });
    bpmOut = Math.round(60 / (num / den) * 10) / 10;
  }
  // compassos: a batida forte é a de maior energia média em fase de 4
  let phase = 0, pm = -1;
  for (let p = 0; p < 4; p++) { let s = 0; for (let k = p; k < beats.length; k += 4) s += env[Math.round((beats[k] - lead) * fps)] || 0; if (s > pm) { pm = s; phase = p; } }
  return { bpm: bpmOut, beats, downbeats: beats.filter((_, k) => (k - phase) % 4 === 0), duration: x.length / SR, periodicity };
}
