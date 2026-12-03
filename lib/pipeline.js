// Nulls — pipeline de melhoria de vídeo (análise + construção de filtros FFmpeg)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { BIN, MODELS_DIR } from './bin.js';

export function run(cmd, args, { onStdout, onStderr, signal } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', d => { const s = d.toString(); out += s; onStdout?.(s); });
    p.stderr.on('data', d => { const s = d.toString(); err += s; if (err.length > 200000) err = err.slice(-100000); onStderr?.(s); });
    if (signal) signal.onabort = () => p.kill('SIGKILL');
    p.on('error', reject);
    p.on('close', code => resolve({ code, stdout: out, stderr: err, process: p }));
  });
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r3 = v => Math.round(v * 1000) / 1000;
const median = arr => { if (!arr.length) return 0; const s = [...arr].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const mean = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
const ratio = s => { if (!s || !s.includes(':') && !s.includes('/')) return null; const [a, b] = s.split(/[:/]/).map(Number); return b ? a / b : null; };

// ---------- PROBE ----------
export async function probe(file) {
  const { code, stdout, stderr } = await run(BIN.ffprobe, ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]);
  if (code !== 0) throw new Error('Ficheiro de vídeo inválido: ' + stderr.slice(0, 300));
  const j = JSON.parse(stdout);
  const v = j.streams.find(s => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const a = j.streams.find(s => s.codec_type === 'audio');
  const subs = j.streams.filter(s => s.codec_type === 'subtitle').length;
  const audioTracks = j.streams.filter(s => s.codec_type === 'audio').map(s => ({ index: s.index, codec: s.codec_name, channels: s.channels, lang: s.tags?.language || null }));
  if (!v && !a) throw new Error('O ficheiro não tem vídeo nem áudio.');
  if (!v) {
    return { width: 0, height: 0, displayWidth: 0, sar: 1, fps: 0, duration: Number(j.format.duration || a.duration || 0), codec: null, pixFmt: null,
      bitrate: Number(j.format.bit_rate || 0), interlaced: false, colorRange: 'tv', matrix: null, hdr: false,
      audio: { codec: a.codec_name, channels: a.channels, sampleRate: Number(a.sample_rate) }, audioTracks, subs, size: Number(j.format.size || 0), container: j.format.format_name };
  }
  let rotation = 0;
  for (const sd of v.side_data_list || []) if (sd.rotation != null) rotation = Number(sd.rotation);
  if (v.tags?.rotate) rotation = Number(v.tags.rotate);
  let w = v.width, h = v.height;
  if (Math.abs(rotation) % 180 === 90) [w, h] = [h, w];
  const sar = ratio(v.sample_aspect_ratio) || 1;
  const fps = ratio(v.avg_frame_rate) || ratio(v.r_frame_rate) || 25;
  const duration = Number(j.format.duration || v.duration || 0);
  const hdr = ['smpte2084', 'arib-std-b67'].includes(v.color_transfer);
  const transfer = v.color_transfer || null;
  return {
    width: w, height: h, displayWidth: Math.round(w * (sar > 0 ? sar : 1)), sar,
    fps: Math.round(fps * 1000) / 1000, duration,
    codec: v.codec_name, pixFmt: v.pix_fmt, bitrate: Number(j.format.bit_rate || 0),
    interlaced: ['tt', 'bb', 'tb', 'bt'].includes(v.field_order),
    colorRange: v.color_range === 'pc' || /^yuvj/.test(v.pix_fmt || '') ? 'pc' : 'tv',
    matrix: v.color_space && v.color_space !== 'unknown' ? v.color_space : null,
    hdr, transfer,
    audio: a ? { codec: a.codec_name, channels: a.channels, sampleRate: Number(a.sample_rate) } : null,
    audioTracks, subs, container: j.format.format_name,
    size: Number(j.format.size || 0),
  };
}

// ---------- ANÁLISE ----------
function parseMetaFrames(text) {
  const frames = []; let cur = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('frame:')) { cur = {}; frames.push(cur); continue; }
    const m = line.match(/^lavfi\.([\w.]+)=([-\d.]+)/);
    if (m && cur) cur[m[1]] = Number(m[2]);
  }
  return frames;
}

export async function analyze(file, info) {
  const samples = 40;
  const long = info.duration > 90;
  const rate = clamp(samples / Math.max(info.duration, 0.5), 0.05, info.fps);
  const pre = long ? ['-skip_frame', 'nokey'] : [];
  // Passagem 1: luz/cor · Passagem 2: ruído (estimador de Immerkær via convolução)
  const color = await run(BIN.ffmpeg, ['-hide_banner', '-v', 'error', ...pre, '-i', file, '-an', '-sn',
    '-vf', `fps=${r3(rate)},scale='min(iw,1280)':-2,format=yuv420p,signalstats,metadata=print:file=-`, '-f', 'null', '-']);
  const noise = await run(BIN.ffmpeg, ['-hide_banner', '-v', 'error', ...pre, '-i', file, '-an', '-sn',
    '-vf', `fps=${r3(rate)},format=gray,split[x][y];[x]convolution=0m='1 -2 1 -2 4 -2 1 -2 1'[p];[y]convolution=0m='-1 2 -1 2 -4 2 -1 2 -1'[n];[p][n]blend=all_mode=addition,signalstats,metadata=print:file=-`,
    '-f', 'null', '-']);
  const cf = parseMetaFrames(color.stdout);
  const nf = parseMetaFrames(noise.stdout);
  if (!cf.length) throw new Error('Não consegui ler frames do vídeo.');

  const g = k => cf.map(f => f['signalstats.' + k]).filter(Number.isFinite);
  const base = info.colorRange === 'pc' ? 0 : 16, span = info.colorRange === 'pc' ? 255 : 219;
  const norm = v => clamp((v - base) / span, 0, 1);
  const stats = {
    yMin: norm(median(g('YLOW')) * 0.5 + median(g('YMIN')) * 0.5),
    yMax: norm(median(g('YHIGH')) * 0.35 + median(g('YMAX')) * 0.65),
    yAvg: norm(mean(g('YAVG'))),
    sat: mean(g('SATAVG')),
    u: mean(g('UAVG')) - 128,
    v: mean(g('VAVG')) - 128,
    noise: mean(nf.map(f => f['signalstats.YAVG']).filter(Number.isFinite)) * 0.2089, // Immerkær σ
    frames: cf.length,
  };

  let loudness = null;
  if (info.audio) {
    const a = await run(BIN.ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-vn', '-sn', '-af', 'loudnorm=print_format=json', '-f', 'null', '-']);
    const m = a.stderr.match(/\{[\s\S]*?"input_i"[\s\S]*?\}/);
    if (m) { try { const j = JSON.parse(m[0]); loudness = { i: Number(j.input_i), tp: Number(j.input_tp), lra: Number(j.input_lra) }; } catch { } }
  }
  stats.loudness = loudness;
  return { stats, ...recommend(stats, info) };
}

// Transforma as medições em definições recomendadas + diagnóstico legível
function recommend(s, info) {
  const issues = [];
  // níveis
  let black = clamp(s.yMin * 0.85, 0, 0.25);
  let white = clamp(s.yMax + (1 - s.yMax) * 0.15, 0.7, 1);
  if (black < 0.015) black = 0;
  if (white > 0.97) white = 1;
  const range = white - black;
  if (s.yMax - s.yMin < 0.7) issues.push({ k: 'contrast', t: 'Contraste baixo / imagem lavada', sev: s.yMax - s.yMin < 0.55 ? 2 : 1 });

  // exposição: média após níveis → alvo 0.44
  const m = clamp((s.yAvg - black) / Math.max(range, 0.2), 0.03, 0.97);
  let gamma = clamp(Math.log(m) / Math.log(0.44), 0.75, 1.7);
  if (s.yAvg < 0.33) issues.push({ k: 'dark', t: 'Imagem subexposta (escura)', sev: s.yAvg < 0.22 ? 2 : 1 });
  if (s.yAvg > 0.68) issues.push({ k: 'bright', t: 'Imagem sobreexposta (clara)', sev: 1 });

  // cor
  const satTarget = 42;
  const saturation = clamp(satTarget / Math.max(s.sat, 8), 0.92, 1.45);
  if (s.sat < 30) issues.push({ k: 'sat', t: 'Cores apagadas', sev: s.sat < 20 ? 2 : 1 });
  // balanço de brancos (gray-world parcial)
  const wbR = clamp(-s.v / 60, -0.22, 0.22), wbB = clamp(-s.u / 60, -0.22, 0.22);
  if (Math.abs(s.u) > 5 || Math.abs(s.v) > 5) {
    const t = s.u > 5 && s.v < 0 ? 'Dominante azul/fria' : s.v > 5 && s.u < 0 ? 'Dominante quente/laranja' : s.v > 5 ? 'Dominante magenta/vermelha' : 'Dominante de cor';
    issues.push({ k: 'wb', t, sev: Math.abs(s.u) + Math.abs(s.v) > 16 ? 2 : 1 });
  }

  // ruído
  const denoise = Math.round(clamp((s.noise - 0.8) * 2, 0, 10) * 10) / 10;
  if (s.noise > 1.4) issues.push({ k: 'noise', t: 'Ruído / grão visível', sev: s.noise > 3 ? 2 : 1 });

  // resolução
  const h = info.height;
  let target = h < 1080 ? '1080' : h < 2160 ? '2160' : 'source';
  if (h < 1080) issues.push({ k: 'res', t: `Resolução baixa (${h}p)`, sev: h <= 576 ? 2 : 1 });
  if (info.interlaced) issues.push({ k: 'interlace', t: 'Vídeo entrelaçado', sev: 2 });
  const bpp = info.bitrate / Math.max(1, info.width * info.height * info.fps);
  if (bpp && bpp < 0.05) issues.push({ k: 'bitrate', t: 'Compressão forte (blocos/banding)', sev: 1 });
  if (info.hdr) issues.push({ k: 'hdr', t: 'Fonte HDR — saída será SDR Rec.709', sev: 1 });

  // áudio
  if (s.loudness && Number.isFinite(s.loudness.i)) {
    if (s.loudness.i < -30) issues.push({ k: 'audio', t: `Áudio baixo (${s.loudness.i.toFixed(0)} LUFS)`, sev: 1 });
    else if (s.loudness.i > -12) issues.push({ k: 'audio', t: `Áudio demasiado alto (${s.loudness.i.toFixed(0)} LUFS)`, sev: 1 });
  }

  const sharpen = h <= 576 ? 6 : h < 1080 ? 5 : 3.5;
  const recommended = {
    look: 'broadcast',
    black: r3(black), white: r3(white), gamma: r3(gamma), exposure: 0, contrast: 0.25,
    saturation: r3(saturation), vibrance: 0.12, warmth: 0, tint: 0,
    wbR: r3(wbR), wbB: r3(wbB),
    denoise, denoiseMode: 'quality', sharpen, deband: bpp > 0 && bpp < 0.08,
    stabilize: false, deinterlace: info.interlaced,
    target, fps: 'source', codec: 'h264',
    audio: { enhance: !!info.audio, target: -23 },
  };
  return { issues, recommended };
}

// ---------- CONSTRUÇÃO DE FILTROS ----------
export const LOOKS = {
  natural: { contrast: 0, vibrance: 0 },
  broadcast: { contrast: 0.12, vibrance: 0.08 },
  cinema: { contrast: 0.28, vibrance: -0.04, split: { rs: -0.04, bs: 0.06, rh: 0.05, bh: -0.05 }, lift: 0.015 },
  vivid: { contrast: 0.22, vibrance: 0.3 },
};

function toneCurve(st, look) {
  const pts = [];
  const N = 16;
  const e = st.exposure || 0, c = clamp((st.contrast || 0) + (look.contrast || 0), -0.6, 1);
  const lift = look.lift || 0;
  let prev = -1;
  for (let i = 0; i <= N; i++) {
    const x = i / N;
    let y = clamp((x - st.black) / Math.max(st.white - st.black, 0.1), 0, 1);
    y = Math.pow(y, 1 / st.gamma);
    y = 1 - Math.pow(1 - y, Math.pow(2, e));            // exposição com roll-off
    const sm = y * y * (3 - 2 * y); y = y + c * (sm - y); // curva em S
    y = lift + y * (1 - lift);
    y = clamp(y, 0, 1);
    if (y <= prev) y = Math.min(1, prev + 0.0005);
    prev = y;
    pts.push(`${r3(x)}/${r3(y)}`);
  }
  return `curves=master='${pts.join(' ')}'`;
}

function satMatrix(s) {
  const kr = 0.2126, kg = 0.7152, kb = 0.0722, q = 1 - s;
  const v = n => r3(n);
  return `colorchannelmixer=rr=${v(kr * q + s)}:rg=${v(kg * q)}:rb=${v(kb * q)}:gr=${v(kr * q)}:gg=${v(kg * q + s)}:gb=${v(kb * q)}:br=${v(kr * q)}:bg=${v(kg * q)}:bb=${v(kb * q + s)}`;
}

export function outputSize(info, target) {
  const dw = info.displayWidth, h = info.height;
  if (target === 'source') return { w: dw - (dw % 2), h: h - (h % 2) };
  const th = Number(target);
  if (h >= th) return { w: dw - (dw % 2), h: h - (h % 2) };
  let w = Math.round((dw / h) * th / 2) * 2;
  return { w, h: th };
}

export const CODECS = {
  h264: { ext: 'mp4', pix: 'yuv420p', label: 'H.264 MP4 (universal)' },
  hevc: { ext: 'mp4', pix: 'yuv420p10le', label: 'HEVC 10-bit MP4' },
  prores: { ext: 'mov', pix: 'yuv422p10le', label: 'ProRes 422 HQ (master TV)' },
};

// Filtros de limpeza + cor (termina em RGB 16-bit gbrp16le). Partilhado pelo módulo Melhorar e pelo editor.
export function colorFilters(st, info, { preview = false, temporal = true } = {}) {
  const look = LOOKS[st.look] || LOOKS.broadcast;
  const f = [];
  const matrix = info.matrix && /^(bt709|bt470bg|smpte170m|bt2020nc)$/.test(info.matrix) ? info.matrix : (info.height >= 720 ? 'bt709' : 'bt601');
  const inMatrix = matrix === 'bt2020nc' ? 'bt2020' : matrix === 'bt470bg' || matrix === 'smpte170m' ? 'bt601' : matrix;

  if (st.deinterlace && info.interlaced) f.push('bwdif=mode=send_frame:deint=all');
  if (st.stabilize && !preview && temporal) f.push('deshake=rx=32:ry=32:edge=mirror:blocksize=8');

  const d = Number(st.denoise) || 0;
  if (d > 0) {
    if (st.denoiseMode === 'quality') {
      // nlmeans espacial + hqdn3d temporal leve: remove grão mantendo detalhe
      f.push(`nlmeans=s=${r3(1 + d * 0.55)}:p=7:pc=5:r=11:rc=9`);
      f.push(`hqdn3d=0:0:${r3(d * 0.7)}:${r3(d * 0.7)}`);
    } else {
      f.push(`hqdn3d=${r3(d * 0.55)}:${r3(d * 0.5)}:${r3(d * 0.9)}:${r3(d * 0.8)}`);
    }
  }
  if (st.deband) f.push('deband=1thr=0.012:2thr=0.012:3thr=0.012:range=16:blur=1');
  if (temporal && st.fps && st.fps !== 'source' && !preview && Number(st.fps) > info.fps + 0.5) {
    f.push(`minterpolate=fps=${st.fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`);
  }

  // Cor em RGB 16-bit (sem perdas de precisão)
  f.push(`scale=in_color_matrix=${inMatrix}:in_range=${info.colorRange}`, 'format=gbrp16le');
  // 1) balanço de brancos (antes da curva, para não trabalhar sobre valores já cortados)
  //    nota: pl=1 do colorbalance corrompe a cor quando há pixels no limite — não usar.
  const rm = (st.wbR || 0) + (st.warmth || 0) * 0.12, bm = (st.wbB || 0) - (st.warmth || 0) * 0.12, gm = (st.tint || 0) * -0.1;
  if (Math.abs(rm) + Math.abs(bm) + Math.abs(gm) > 0.002) {
    f.push(`colorbalance=rm=${r3(clamp(rm, -1, 1))}:gm=${r3(clamp(gm, -1, 1))}:bm=${r3(clamp(bm, -1, 1))}`);
  }
  // 2) curva de tons (níveis + gama + exposição + contraste)
  f.push(toneCurve(st, look));
  // 3) split-toning do look
  const sp = look.split;
  if (sp) f.push(`colorbalance=rs=${sp.rs}:bs=${sp.bs}:rh=${sp.rh}:bh=${sp.bh}`);
  const vib = (st.vibrance || 0) + (look.vibrance || 0);
  if (Math.abs(vib) > 0.001) f.push(`vibrance=intensity=${r3(clamp(vib, -1, 1))}`);
  if (Math.abs((st.saturation ?? 1) - 1) > 0.005) f.push(satMatrix(st.saturation));
  return f;
}

export function buildVideoFilter(st, info, { preview = false } = {}) {
  const { w, h } = outputSize(info, st.target);
  const f = colorFilters(st, info, { preview });

  // Upscale Lanczos de alta precisão + conversão para Rec.709 broadcast (limited range)
  f.push(`scale=${w}:${h}:flags=lanczos+accurate_rnd+full_chroma_int+full_chroma_inp:out_color_matrix=bt709:out_range=tv`, 'setsar=1', 'format=yuv444p16le');
  const s = Number(st.sharpen) || 0;
  if (s > 0) {
    f.push(`cas=strength=${r3(clamp(s / 14, 0, 0.75))}`);
    const up = h / info.height;
    const k = up >= 1.9 ? 7 : 5;
    f.push(`unsharp=${k}:${k}:${r3(s * 0.07)}:5:5:0`);
  }
  f.push(`format=${preview ? 'yuv420p' : CODECS[st.codec]?.pix || 'yuv420p'}`);
  f.push('setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv');
  return { filter: f.join(','), w, h };
}

// "Voz de estúdio": redução de ruído por rede neuronal (RNNoise, modelo embutido), de-esser, corpo e presença,
// compressão suave. O modelo espera 48 kHz. Sem o modelo, recorre ao afftdn.
export function studioVoice(strength = 0.85) {
  const model = path.join(MODELS_DIR, 'cb.rnnn');
  const nr = fs.existsSync(model) ? `arnndn=m='${model.replace(/'/g, "'\\''")}':mix=${Math.max(0, Math.min(1, strength)).toFixed(2)}` : 'afftdn=nr=18:nf=-45:tn=1';
  return ['aresample=48000', 'highpass=f=75', nr, 'afftdn=nr=6:nf=-50', 'deesser=i=0.35:m=0.5:f=0.5', 'equalizer=f=180:t=q:w=1.2:g=1.5', 'equalizer=f=3200:t=q:w=1.5:g=2', 'equalizer=f=9000:t=h:w=1:g=-1',
    'acompressor=threshold=-22dB:ratio=3:attack=8:release=180:makeup=3', 'alimiter=limit=0.95:level=false'];
}
export const hasVoiceModel = () => fs.existsSync(path.join(MODELS_DIR, 'cb.rnnn'));

export function buildAudioFilter(st, info) {
  if (!info.audio) return null;
  const a = [];
  if (st.audio?.studio) a.push(...studioVoice(st.audio.studioMix ?? 0.85));
  else if (st.audio?.enhance) {
    a.push('highpass=f=60', 'afftdn=nr=10:nf=-40:tn=1', 'acompressor=threshold=-20dB:ratio=2.5:attack=15:release=250:makeup=2');
  }
  const I = Number(st.audio?.target) || -23;
  a.push(`loudnorm=I=${I}:TP=${I <= -20 ? -1 : -1.5}:LRA=${I <= -20 ? 15 : 11}`, 'aresample=48000');
  return a.join(',');
}

export function encodeArgs(st, { w, h }) {
  const c = st.codec || 'h264';
  if (st.hdr) { // HDR10 / HLG: HEVC Main10 com etiquetas Rec.2100
    const mbps = w * h > 4e6 ? 70 : w * h > 2e6 ? 35 : 20;
    return ['-c:v', 'hevc_videotoolbox', '-profile:v', 'main10', '-b:v', `${mbps}M`, '-maxrate', `${mbps * 1.5}M`, '-tag:v', 'hvc1',
      '-color_primaries', 'bt2020', '-color_trc', st.hdr === 'hlg' ? 'arib-std-b67' : 'smpte2084', '-colorspace', 'bt2020nc', '-color_range', 'tv',
      '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart'];
  }
  if (st.fast) return ['-c:v', 'h264_videotoolbox', '-b:v', '6M', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart'];
  if (c === 'prores') return ['-c:v', 'prores_videotoolbox', '-profile:v', 'hq', '-c:a', 'pcm_s24le'];
  const px = w * h;
  if (c === 'hevc') {
    const mbps = px > 4e6 ? 60 : px > 2e6 ? 30 : 18;
    return ['-c:v', 'hevc_videotoolbox', '-profile:v', 'main10', '-b:v', `${mbps}M`, '-maxrate', `${mbps * 1.5}M`, '-tag:v', 'hvc1', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart'];
  }
  return ['-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-profile:v', 'high', '-tune', 'film', '-x264-params', 'aq-mode=3', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart'];
}
