// Análise de um vídeo de referência, plano a plano: cortes, duração e ritmo, cor e luz, movimento, texto no ecrã
// (Apple Vision), fala (Whisper) e música (BPM, cortes na batida). Resultado em JSON e no formato aberto VIDEO.md.
// Tudo local. Serve para perceber como um vídeo foi montado e voltar a montá-lo com os teus clips.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BIN } from './bin.js';
import { run, probe } from './pipeline.js';
import { detectBeats } from './dsp.js';

const r2 = v => Math.round(v * 100) / 100;
const r3 = v => Math.round(v * 1000) / 1000;
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const median = a => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const hex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

// ---------- 1. cortes ----------
// scdet compara cada fotograma com o anterior; um corte é um pico acima do limiar. Planos com menos de minShot fundem-se.
// Transições graduais (dissoluções, fades): o detetor de cortes só vê mudanças bruscas. Numa dissolução, o fotograma do
// meio é a mistura do antes e do depois; num movimento de câmara não é. Lê o vídeo uma vez, pequeno e a 10 fps.
export async function gradualCuts(file, duration, { signal } = {}) {
  const FPS = 10, W = 48, H = 27, N = W * H * 3;
  if (!(duration > 1) || duration > 1800) return [];
  const bufs = [];
  await new Promise(res => {
    const p = spawn(BIN.ffmpeg, ['-v', 'error', '-i', file, '-an', '-vf', `fps=${FPS},scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
    if (signal) signal.addEventListener('abort', () => p.kill('SIGKILL'), { once: true });
    p.stdout.on('data', d => bufs.push(d)); p.on('close', res); p.on('error', res);
  });
  const all = Buffer.concat(bufs), n = Math.floor(all.length / N);
  const f = i => all.subarray(i * N, (i + 1) * N);
  const md = (a, b) => { let s = 0; for (let j = 0; j < N; j++) s += Math.abs(a[j] - b[j]); return s / N; };
  const cand = [];
  for (const k of [3, 5]) for (let i = k; i < n - k; i++) {
    const A = f(i - k), B = f(i + k), M = f(i);
    const dAB = md(A, B); if (dAB < 18) continue;
    let mix = 0; for (let j = 0; j < N; j++) mix += Math.abs(M[j] - (A[j] + B[j]) / 2); mix /= N;
    const near = Math.min(md(M, A), md(M, B));
    if (!(near > 6 && mix < 0.45 * near)) continue;
    // a mudança tem de estar concentrada aqui: em janelas iguais antes e depois quase não muda (num zoom ou numa
    // panorâmica contínua muda tanto como aqui)
    const before = i - 3 * k >= 0 ? md(f(i - 3 * k), A) : 0, after = i + 3 * k < n ? md(B, f(i + 3 * k)) : 0;
    if (Math.max(before, after) < 0.3 * dAB) cand.push({ t: i / FPS, q: mix / near });
  }
  // uma transição dá vários candidatos seguidos: fica o melhor de cada grupo
  cand.sort((a, b) => a.t - b.t);
  const out = [];
  for (const c of cand) { const last = out[out.length - 1]; if (last && c.t - last.t < 1) { if (c.q < last.q) out[out.length - 1] = c; } else out.push(c); }
  return out.map(c => r3(c.t));
}

export async function detectShots(file, duration, { threshold = 9, minShot = 0.3, signal, onProgress } = {}) {
  const cuts = [];
  const r = await run(BIN.ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-an', '-vf', `scale=192:-2,scdet=threshold=${threshold}:sc_pass=1,metadata=mode=print:file=-`, '-f', 'null', '-'], {
    signal, onStdout: s => { for (const m of s.matchAll(/pts_time:([\d.]+)/g)) { cuts.push(Number(m[1])); onProgress?.(Number(m[1]) / duration); } },
  });
  if (r.code !== 0 && !cuts.length) throw new Error('Não consegui ler o vídeo: ' + r.stderr.slice(-300));
  for (const t of await gradualCuts(file, duration, { signal })) if (!cuts.some(c => Math.abs(c - t) < 0.6)) cuts.push(t);
  const pts = [0];
  for (const t of [...new Set(cuts.map(r3))].sort((a, b) => a - b)) if (t - pts[pts.length - 1] >= minShot && duration - t >= minShot) pts.push(t);
  pts.push(duration);
  return pts.slice(0, -1).map((s, i) => ({ i, s: r3(s), e: r3(pts[i + 1]), dur: r3(pts[i + 1] - s) }));
}

// ---------- 2. luz, cor e movimento ao longo do vídeo (4 amostras por segundo) ----------
export async function sampleStats(file, { signal } = {}) {
  const out = []; let cur = null;
  await run(BIN.ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-an', '-vf', 'fps=4,scale=96:-2,signalstats,metadata=mode=print:file=-', '-f', 'null', '-'], {
    signal, onStdout: s => {
      for (const line of s.split('\n')) {
        const t = line.match(/pts_time:([\d.]+)/); if (t) { cur = { t: Number(t[1]) }; out.push(cur); continue; }
        const m = line.match(/lavfi\.signalstats\.(YAVG|SATAVG|YDIF|HUEAVG)=([\d.]+)/); if (m && cur) cur[m[1]] = Number(m[2]);
      }
    },
  });
  return out;
}

// cor dominante de um fotograma: k-means em 48x27 píxeis
function palette(rgb, k = 4) {
  const px = []; for (let i = 0; i + 2 < rgb.length; i += 3) px.push([rgb[i], rgb[i + 1], rgb[i + 2]]);
  if (!px.length) return [];
  let c = Array.from({ length: k }, (_, j) => px[Math.floor((j + 0.5) * px.length / k)].slice());
  let lab = new Array(px.length).fill(0);
  for (let it = 0; it < 8; it++) {
    lab = px.map(p => { let b = 0, bd = Infinity; c.forEach((q, j) => { const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (d < bd) { bd = d; b = j; } }); return b; });
    c = c.map((q, j) => { const m = px.filter((_, n) => lab[n] === j); return m.length ? [0, 1, 2].map(x => mean(m.map(p => p[x]))) : q; });
  }
  return c.map((q, j) => ({ hex: hex(q), share: lab.filter(x => x === j).length / px.length, rgb: q.map(Math.round) })).filter(x => x.share > 0.04).sort((a, b) => b.share - a.share);
}
export function grabRGB(file, t) {
  return new Promise(res => {
    const p = spawn(BIN.ffmpeg, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=48:27', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
    const bufs = []; p.stdout.on('data', d => bufs.push(d)); p.on('close', () => res(Buffer.concat(bufs))); p.on('error', () => res(Buffer.alloc(0)));
  });
}

// ---------- 3. texto no ecrã (OCR do ajudante nativo; sem ele, fica vazio) ----------
function ocrFrames(files) {
  return new Promise(res => {
    if (!path.isAbsolute(BIN.helper) || !files.length) return res(new Map());
    const p = spawn(BIN.helper, ['ocr', 'pt-PT,en-US,es-ES,fr-FR']); const map = new Map(); let buf = '';
    p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { try { const j = JSON.parse(buf.slice(0, i)); map.set(j.file, j.lines.filter(l => l.conf >= 0.5 && l.text.trim().length >= 2)); } catch { } buf = buf.slice(i + 1); } });
    p.on('close', () => res(map)); p.on('error', () => res(new Map()));
    p.stdin.end(files.join('\n') + '\n');
  });
}

const PACE = d => d < 1.2 ? 'muito rápido' : d < 2.2 ? 'rápido' : d < 4 ? 'médio' : d < 7 ? 'calmo' : 'lento';
const SIZE = (motion, text) => text ? 'cartão / texto' : motion > 18 ? 'movimento forte' : motion > 6 ? 'movimento' : 'estático';
function lookOf(shots) {
  const sat = mean(shots.map(s => s.saturation)), lum = mean(shots.map(s => s.brightness));
  const warm = mean(shots.flatMap(s => s.palette.slice(0, 2).map(p => p.rgb[0] - p.rgb[2])));
  const label = [sat < 0.12 ? 'quase sem cor' : sat < 0.25 ? 'cores contidas' : sat > 0.42 ? 'cores fortes' : 'cores naturais', warm > 25 ? 'quente' : warm < -25 ? 'frio' : 'neutro', lum < 0.32 ? 'escuro' : lum > 0.62 ? 'claro' : 'luz média'].join(', ');
  // efeito do Nulls mais próximo, para recriar o aspeto
  const fx = sat < 0.08 ? 'bw' : sat < 0.2 && lum < 0.4 ? 'noir' : sat < 0.25 ? 'bleach' : warm > 30 && sat > 0.3 ? 'tealorange' : warm > 25 ? 'warm' : warm < -25 ? 'cold' : sat > 0.42 ? 'vivid' : 'cinema35';
  return { label, saturation: r2(sat), brightness: r2(lum), warmth: Math.round(warm), effect: fx };
}

// ---------- análise completa ----------
// opts: { transcript (palavras já existentes), thumbsDir, thumbPrefix, signal, onProgress }
export async function analyzeVideo(file, opts = {}) {
  const { signal, onProgress = () => { }, thumbsDir, thumbPrefix = 'shot' } = opts;
  const info = opts.info || await probe(file);
  const D = info.duration;
  onProgress(0.02);
  const shots = await detectShots(file, D, { signal, onProgress: p => onProgress(0.02 + 0.3 * p) });
  const stats = await sampleStats(file, { signal }); onProgress(0.45);
  // miniaturas (a meio de cada plano) e cores
  const maxShots = Math.min(shots.length, 400);
  const thumbs = [];
  for (let k = 0; k < maxShots; k++) {
    if (signal?.aborted) throw new Error('cancelado');
    const sh = shots[k], mid = sh.s + sh.dur / 2;
    const st = stats.filter(x => x.t >= sh.s && x.t < sh.e);
    sh.brightness = r2(mean(st.map(x => x.YAVG ?? 0)) / 255);
    sh.saturation = r2(mean(st.map(x => x.SATAVG ?? 0)) / 181);
    sh.motion = r2(mean(st.slice(1).map(x => x.YDIF ?? 0)));
    sh.palette = palette(await grabRGB(file, mid)).slice(0, 3).map(({ hex, share, rgb }) => ({ hex, share: r2(share), rgb }));
    if (thumbsDir) {
      const f = path.join(thumbsDir, `${thumbPrefix}-${k}.jpg`);
      await run(BIN.ffmpeg, ['-y', '-v', 'error', '-ss', String(mid), '-i', file, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', f]);
      if (fs.existsSync(f)) { sh.thumb = path.basename(f); thumbs.push(f); }
    }
    onProgress(0.45 + 0.35 * (k + 1) / maxShots);
  }
  const ocr = await ocrFrames(thumbs); onProgress(0.85);
  for (const sh of shots.slice(0, maxShots)) {
    const lines = sh.thumb ? ocr.get(path.join(thumbsDir, sh.thumb)) || [] : [];
    sh.text = lines.map(l => ({ text: l.text, box: l.box.map(r3) }));
  }
  // som: ritmo e fala
  let music = null;
  if (info.audio && D >= 4) {
    try {
      const b = await detectBeats(file, { signal });
      // só há música se o ritmo for regular: a fala também tem picos de energia, mas sem periodicidade
      if (b.periodicity < 3) throw new Error('sem batida regular');
      const near = shots.slice(1).filter(sh => b.beats.some(x => Math.abs(x - sh.s) < 0.09)).length;
      music = { bpm: Math.round(b.bpm), regularity: b.periodicity, beats: b.beats.map(r3), cutsOnBeat: shots.length > 1 ? r2(near / (shots.length - 1)) : 0 };
    } catch { }
  }
  onProgress(0.92);
  const words = opts.transcript?.words || [];
  for (const sh of shots) {
    const ws = words.filter(w => w.s >= sh.s - 0.05 && w.s < sh.e);
    sh.speech = ws.map(w => w.w).join(' ');
    sh.kind = SIZE(sh.motion || 0, sh.text?.length);
  }
  const durs = shots.map(s => s.dur);
  const look = lookOf(shots.slice(0, maxShots).filter(s => s.palette));
  const summary = {
    duration: r2(D), width: info.displayWidth || info.width, height: info.height, fps: info.fps,
    shots: shots.length, avgShot: r2(mean(durs)), medianShot: r2(median(durs)), shortest: r2(Math.min(...durs)), longest: r2(Math.max(...durs)),
    cutsPerMinute: r2((shots.length - 1) / (D / 60)), pace: PACE(median(durs)),
    // como muda o ritmo: média dos planos em cada terço do vídeo
    paceCurve: [0, 1, 2].map(k => r2(mean(shots.filter(s => s.s >= k * D / 3 && s.s < (k + 1) * D / 3).map(s => s.dur)))),
    hook: r2(mean(shots.filter(s => s.s < Math.min(3, D)).map(s => Math.min(s.dur, 3)))), // duração média dos planos que começam nos primeiros 3 s
    textShots: shots.filter(s => s.text?.length).length, speech: words.length > 0, music, look,
  };
  onProgress(1);
  return { version: 1, createdAt: Date.now(), summary, shots };
}

// ---------- VIDEO.md ----------
const ts = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };
export function toVideoMd(an, name = 'vídeo') {
  const S = an.summary;
  const L = [];
  L.push('---', 'format: VIDEO.md', 'version: 1', `title: ${JSON.stringify(name)}`, `duration: ${S.duration}`, `size: ${S.width}x${S.height}`, `fps: ${S.fps}`, `shots: ${S.shots}`, `generator: Nulls - Video Editor`, '---', '');
  L.push(`# ${name}`, '');
  L.push('## Resumo', '');
  L.push(`- **Duração:** ${S.duration} s, ${S.width}×${S.height}, ${S.fps} fps`);
  L.push(`- **Planos:** ${S.shots} (média ${S.avgShot} s, mediana ${S.medianShot} s, de ${S.shortest} a ${S.longest} s)`);
  L.push(`- **Ritmo:** ${S.pace}, ${S.cutsPerMinute} cortes por minuto; por terços ${S.paceCurve.join(' → ')} s por plano`);
  L.push(`- **Abertura:** nos primeiros 3 s, planos de ${S.hook} s em média`);
  if (S.music) L.push(`- **Música:** ${S.music.bpm} BPM; ${Math.round(S.music.cutsOnBeat * 100)} % dos cortes caem na batida`);
  L.push(`- **Fala:** ${S.speech ? 'sim (transcrita)' : 'não transcrita'}`);
  L.push(`- **Texto no ecrã:** em ${S.textShots} de ${S.shots} planos`);
  L.push(`- **Aspeto:** ${S.look.label} (efeito do Nulls mais próximo: \`${S.look.effect}\`)`, '');
  L.push('## Como recriar', '');
  L.push(`1. Monta ${S.shots} planos com estas durações (tabela abaixo); o mais importante é manter o ritmo da abertura (${S.hook} s por plano).`);
  if (S.music) L.push(`2. Usa música por volta de ${S.music.bpm} BPM e ${S.music.cutsOnBeat > 0.5 ? 'corta na batida' : 'não precisas de cortar na batida'}.`);
  if (S.textShots) L.push(`${S.music ? 3 : 2}. Põe texto nos ${S.textShots} planos indicados, no mesmo sítio do quadro.`);
  L.push(`${S.music ? (S.textShots ? 4 : 3) : (S.textShots ? 3 : 2)}. Dá o aspeto «${S.look.label}», por exemplo com o efeito \`${S.look.effect}\`.`, '');
  L.push('## Planos', '');
  L.push('| # | Início | Dura | Tipo | Luz | Cor | Movimento | Texto no ecrã | Fala |', '|---|---|---|---|---|---|---|---|---|');
  for (const s of an.shots) {
    L.push(`| ${s.i + 1} | ${ts(s.s)} | ${s.dur.toFixed(2)} s | ${s.kind || ''} | ${s.brightness != null ? Math.round(s.brightness * 100) + ' %' : ''} | ${(s.palette || []).map(p => p.hex).join(' ')} | ${s.motion ?? ''} | ${(s.text || []).map(t => t.text).join(' / ').replace(/\|/g, '/')} | ${(s.speech || '').replace(/\|/g, '/').slice(0, 120)} |`);
  }
  L.push('');
  return L.join('\n');
}

// ---------- recriar com os teus clips ----------
// sources: [{ assetId, kind, duration }], devolve as pistas para um projeto novo (mesmas durações, texto no mesmo sítio)
export function recreateTracks(an, sources, { uid, musicId, musicDuration, text = true, look = true } = {}) {
  const vids = sources.filter(s => s.kind !== 'audio' && (s.kind === 'image' || s.duration > 0.5));
  if (!vids.length) throw new Error('Escolhe pelo menos um vídeo ou imagem');
  const cursor = new Map(vids.map(v => [v.assetId, 0]));
  const video = [], texts = [];
  let t = 0;
  an.shots.forEach((sh, k) => {
    const v = vids[k % vids.length];
    let c;
    if (v.kind === 'image') c = { id: uid(), assetId: v.assetId, start: r3(t), in: 0, out: r3(sh.dur) };
    else {
      // percorre cada clip do início ao fim; volta ao início quando acaba
      let a = cursor.get(v.assetId);
      if (a + sh.dur > v.duration - 0.05) a = 0;
      const len = Math.min(sh.dur, v.duration);
      c = { id: uid(), assetId: v.assetId, start: r3(t), in: r3(a), out: r3(a + len) };
      cursor.set(v.assetId, a + len + 0.4);
    }
    video.push(c);
    if (text && sh.text?.length) {
      const b = sh.text[0].box; // [x,y,w,h] normalizado
      texts.push({ id: uid(), start: r3(t), dur: r3(sh.dur), text: sh.text.map(x => x.text).join(' ').slice(0, 80), style: { size: Math.round(Math.max(36, Math.min(160, b[3] * 1080 * 0.85))), weight: 'black', color: '#FFFFFF', shadow: true }, pos: { x: r3(b[0] + b[2] / 2), y: r3(b[1] + b[3] / 2) }, anim: 'none', fromReference: true });
    }
    t += sh.dur;
  });
  const D = r3(t);
  const tracks = [{ id: uid(), kind: 'video', name: 'Vídeo 1', clips: video }];
  if (look && an.summary.look?.effect) tracks.push({ id: uid(), kind: 'fx', name: 'Efeitos', clips: [{ id: uid(), fx: an.summary.look.effect, start: 0, dur: D, amount: 0.6, params: {}, auto: true }] });
  tracks.push({ id: uid(), kind: 'text', name: 'Texto', clips: texts });
  tracks.push({ id: uid(), kind: 'audio', name: 'Voz', clips: [] });
  tracks.push({ id: uid(), kind: 'audio', name: 'Música', role: 'music', clips: musicId ? [{ id: uid(), assetId: musicId, start: 0, in: 0, out: r3(Math.min(D, musicDuration || D)), fadeOut: 1 }] : [] });
  return { tracks, duration: D };
}
