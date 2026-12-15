// Conversor / compressor em lote e utilitários (extrair áudio, fotogramas, GIF, unir, remux, gerir faixas)
import fs from 'node:fs';
import path from 'node:path';
import { ffmpeg, run } from './ff.js';
import { BIN } from './bin.js';

const even = v => Math.round(v / 2) * 2;
const fit = (info, maxW, maxH) => {
  if (!info.width) return null;
  const s = Math.min(1, maxW / info.displayWidth, maxH / info.height);
  return { w: even(info.displayWidth * s), h: even(info.height * s) };
};

// Presets por canal/dispositivo. kind: video | audio | image | gif
export const PRESETS = {
  'mp4-1080': { label: 'MP4 H.264 · 1080p', group: 'Vídeo', ext: 'mp4', v: { codec: 'h264', maxW: 1920, maxH: 1080, crf: 20 } },
  'mp4-720': { label: 'MP4 H.264 · 720p (leve)', group: 'Vídeo', ext: 'mp4', v: { codec: 'h264', maxW: 1280, maxH: 720, crf: 23 } },
  'mp4-4k': { label: 'MP4 H.264 · 4K', group: 'Vídeo', ext: 'mp4', v: { codec: 'h264', maxW: 3840, maxH: 2160, crf: 18 } },
  'hevc-same': { label: 'HEVC 10-bit · resolução original', group: 'Vídeo', ext: 'mp4', v: { codec: 'hevc', maxW: 7680, maxH: 4320 } },
  'prores': { label: 'ProRes 422 HQ (edição)', group: 'Vídeo', ext: 'mov', v: { codec: 'prores', maxW: 7680, maxH: 4320 } },
  'webm': { label: 'WebM VP9 (web)', group: 'Vídeo', ext: 'webm', v: { codec: 'vp9', maxW: 1920, maxH: 1080 } },
  'mov-h264': { label: 'MOV H.264 (QuickTime, Final Cut)', group: 'Vídeo', ext: 'mov', v: { codec: 'h264', maxW: 3840, maxH: 2160, crf: 19 } },
  'mkv-h264': { label: 'MKV H.264', group: 'Vídeo', ext: 'mkv', v: { codec: 'h264', maxW: 3840, maxH: 2160, crf: 20 } },
  'avi': { label: 'AVI (leitores antigos)', group: 'Vídeo', ext: 'avi', v: { codec: 'mpeg4', maxW: 1920, maxH: 1080 } },
  'wmv': { label: 'WMV (Windows antigo)', group: 'Vídeo', ext: 'wmv', v: { codec: 'wmv2', maxW: 1920, maxH: 1080 } },
  'mpeg2': { label: 'MPEG-2 (.mpg)', group: 'Vídeo', ext: 'mpg', v: { codec: 'mpeg2', maxW: 1920, maxH: 1080 } },
  'youtube': { label: 'YouTube (até 4K, alta qualidade)', group: 'Canais', ext: 'mp4', v: { codec: 'h264', maxW: 3840, maxH: 2160, crf: 17 }, a: { loud: -14 } },
  'reels': { label: 'Instagram Reels / TikTok / Shorts (9:16)', group: 'Canais', ext: 'mp4', v: { codec: 'h264', w: 1080, h: 1920, pad: true, crf: 19, fps: 30 }, a: { loud: -14 } },
  'square': { label: 'Instagram feed (1:1)', group: 'Canais', ext: 'mp4', v: { codec: 'h264', w: 1080, h: 1080, pad: true, crf: 19 }, a: { loud: -14 } },
  'whatsapp': { label: 'WhatsApp (< 16 MB)', group: 'Canais', ext: 'mp4', v: { codec: 'h264', maxW: 1280, maxH: 720, targetMB: 15 }, a: { bitrate: '96k' } },
  'email': { label: 'Email (< 24 MB)', group: 'Canais', ext: 'mp4', v: { codec: 'h264', maxW: 1280, maxH: 720, targetMB: 23 }, a: { bitrate: '96k' } },
  'iphone': { label: 'iPhone / iPad (HEVC)', group: 'Dispositivos', ext: 'mp4', v: { codec: 'hevc', maxW: 3840, maxH: 2160 } },
  'tv': { label: 'Smart TV / pen USB (H.264 1080p)', group: 'Dispositivos', ext: 'mp4', v: { codec: 'h264', maxW: 1920, maxH: 1080, crf: 19, level: '4.1' } },
  'compress': { label: 'Comprimir para tamanho alvo…', group: 'Compressão', ext: 'mp4', v: { codec: 'h264', maxW: 1920, maxH: 1080, targetMB: 50 }, custom: 'targetMB' },
  'remux-mp4': { label: 'Mudar para MP4 sem recodificar', group: 'Sem perdas', ext: 'mp4', copy: true },
  'remux-mkv': { label: 'Mudar para MKV sem recodificar', group: 'Sem perdas', ext: 'mkv', copy: true },
  'mp3': { label: 'MP3 · 320 kbps (melhor qualidade)', group: 'Áudio', ext: 'mp3', audioOnly: { codec: 'libmp3lame', bitrate: '320k' } },
  'mp3-192': { label: 'MP3 · 192 kbps', group: 'Áudio', ext: 'mp3', audioOnly: { codec: 'libmp3lame', bitrate: '192k' } },
  'mp3-128': { label: 'MP3 · 128 kbps (mais leve)', group: 'Áudio', ext: 'mp3', audioOnly: { codec: 'libmp3lame', bitrate: '128k' } },
  'm4a': { label: 'AAC (M4A)', group: 'Áudio', ext: 'm4a', audioOnly: { codec: 'aac', bitrate: '256k' } },
  'alac': { label: 'Apple Lossless (M4A, sem perdas)', group: 'Áudio', ext: 'm4a', audioOnly: { codec: 'alac' } },
  'wav': { label: 'WAV 48 kHz 24-bit', group: 'Áudio', ext: 'wav', audioOnly: { codec: 'pcm_s24le', rate: 48000 } },
  'wav-cd': { label: 'WAV 44,1 kHz 16-bit (qualidade CD)', group: 'Áudio', ext: 'wav', audioOnly: { codec: 'pcm_s16le', rate: 44100 } },
  'aiff': { label: 'AIFF (Mac, sem perdas)', group: 'Áudio', ext: 'aiff', audioOnly: { codec: 'pcm_s16be' } },
  'flac': { label: 'FLAC (sem perdas)', group: 'Áudio', ext: 'flac', audioOnly: { codec: 'flac' } },
  'opus': { label: 'Opus (muito leve)', group: 'Áudio', ext: 'opus', audioOnly: { codec: 'libopus', bitrate: '128k' } },
  'gif': { label: 'GIF animado (480 px, 12 fps)', group: 'Imagem', ext: 'gif', gif: { w: 480, fps: 12 } },
  'frames': { label: 'Extrair fotogramas (1 por segundo, JPG)', group: 'Imagem', ext: 'zipdir', frames: { fps: 1 } },
  'still': { label: 'Fotograma do meio (PNG)', group: 'Imagem', ext: 'png', still: true },
  'img-jpg': { label: 'Imagem → JPG', group: 'Imagem', ext: 'jpg', image: { q: 2 } },
  'img-png': { label: 'Imagem → PNG', group: 'Imagem', ext: 'png', image: {} },
  'img-webp': { label: 'Imagem → WebP', group: 'Imagem', ext: 'webp', image: { q: 85 } },
};

// Que tipos de ficheiro cada preset aceita (video | audio | image)
export function accepts(P) {
  if (P.audioOnly) return ['video', 'audio'];
  if (P.image) return ['image', 'video'];
  return ['video'];
}
export function presetList() { return Object.entries(PRESETS).map(([id, p]) => ({ id, label: p.label, group: p.group, ext: p.ext, custom: p.custom || null, accepts: accepts(p) })); }

/** Motivo pelo qual um ficheiro não pode usar este preset, ou null. */
export function cannotConvert(asset, presetId) {
  const P = PRESETS[presetId]; if (!P) return 'Formato de saída desconhecido';
  if (!asset) return 'Ficheiro não encontrado';
  if (!accepts(P).includes(asset.kind)) return asset.kind === 'audio' ? 'Um ficheiro de áudio só pode ser convertido para outro formato de áudio' : asset.kind === 'image' ? 'Uma imagem só pode ser convertida para outro formato de imagem' : 'Este formato não serve para vídeos';
  if (P.audioOnly && asset.kind === 'video' && !asset.info?.audio) return 'Este vídeo não tem som';
  return null;
}

/** Converte um asset. opts: { trim:{s,e}, audioTrack, dropSubs, targetMB, outDir, baseName } */
export async function convertOne(asset, presetId, opts, { onProgress, signal }) {
  const P = PRESETS[presetId]; if (!P) throw new Error('Preset desconhecido');
  const why = cannotConvert(asset, presetId); if (why) throw new Error(why);
  const info = asset.info;
  fs.mkdirSync(opts.outDir, { recursive: true });
  const ext = P.ext === 'zipdir' ? '' : P.ext;
  const out = path.join(opts.outDir, `${opts.baseName}${ext ? '.' + ext : ''}`);
  const pre = [], post = [];
  if (opts.trim?.s) pre.push('-ss', String(opts.trim.s));
  const dur = (opts.trim?.e ? opts.trim.e : info.duration) - (opts.trim?.s || 0);
  if (opts.trim?.e) pre.push('-t', String(dur));
  const input = [...pre, '-i', asset.path];

  if (P.image) {
    const a = [...input, '-frames:v', '1'];
    if (P.image.q) a.push(P.ext === 'webp' ? '-quality' : '-q:v', String(P.image.q));
    await ffmpeg([...a, out], { signal }); return [out];
  }
  if (P.still) { await ffmpeg(['-ss', String((info.duration || 0) / 2), '-i', asset.path, '-frames:v', '1', out], { signal }); return [out]; }
  if (P.frames) {
    fs.mkdirSync(out, { recursive: true });
    await ffmpeg([...input, '-vf', `fps=${P.frames.fps}`, '-q:v', '2', path.join(out, 'frame-%05d.jpg')], { duration: dur, onProgress, signal });
    return [out];
  }
  if (P.gif) {
    const vf = `fps=${P.gif.fps},scale=${P.gif.w}:-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a`;
    await ffmpeg([...input, '-an', '-filter_complex', vf, '-loop', '0', out], { duration: dur, onProgress, signal }); return [out];
  }
  const maps = [];
  if (opts.audioTrack != null) maps.push('-map', '0:v:0?', '-map', `0:${opts.audioTrack}`);
  if (P.copy) {
    const a = [...input, ...(maps.length ? maps : ['-map', '0'])];
    if (opts.dropSubs || P.ext === 'mp4') a.push('-sn');
    a.push('-c', 'copy', '-map_metadata', '0');
    if (P.ext === 'mp4') a.push('-movflags', '+faststart', '-tag:v', info.codec === 'hevc' ? 'hvc1' : 'avc1');
    await ffmpeg([...a, out], { duration: dur, onProgress, signal }); return [out];
  }
  if (P.audioOnly) {
    const a = [...input, '-vn', ...(opts.audioTrack != null ? ['-map', `0:${opts.audioTrack}`] : []), '-c:a', P.audioOnly.codec];
    if (P.audioOnly.bitrate) a.push('-b:a', P.audioOnly.bitrate);
    if (P.audioOnly.rate) a.push('-ar', String(P.audioOnly.rate));
    if (P.ext === 'm4a') a.push('-movflags', '+faststart');
    await ffmpeg([...a, out], { duration: dur, onProgress, signal }); return [out];
  }
  // vídeo
  const v = P.v, vf = [];
  if (v.w && v.h) {
    vf.push(v.pad ? `scale=${v.w}:${v.h}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${v.w}:${v.h}:(ow-iw)/2:(oh-ih)/2:color=black` : `scale=${v.w}:${v.h}:flags=lanczos`);
  } else if (info.width) {
    const s = fit(info, v.maxW, v.maxH); if (s && (s.w !== info.displayWidth || s.h !== info.height)) vf.push(`scale=${s.w}:${s.h}:flags=lanczos`);
  }
  if (v.fps) vf.push(`fps=${v.fps}`);
  vf.push('setsar=1');
  const a = [...input, ...(maps.length ? maps : ['-map', '0:v:0', '-map', '0:a:0?']), '-sn'];
  if (vf.length) a.push('-vf', vf.join(','));
  const aud = P.a?.loud ? ['-af', `loudnorm=I=${P.a.loud}:TP=-1.5:LRA=11`] : [];
  const targetMB = opts.targetMB || v.targetMB;
  if (v.codec === 'prores') a.push('-c:v', 'prores_videotoolbox', '-profile:v', 'hq', '-c:a', 'pcm_s24le');
  else if (v.codec === 'vp9') a.push('-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '3', '-c:a', 'libopus', '-b:a', '128k', ...aud);
  else if (v.codec === 'mpeg4') a.push('-c:v', 'mpeg4', '-q:v', '3', '-vtag', 'XVID', '-pix_fmt', 'yuv420p', '-c:a', 'libmp3lame', '-b:a', '192k', ...aud);
  else if (v.codec === 'wmv2') a.push('-c:v', 'wmv2', '-b:v', '8M', '-pix_fmt', 'yuv420p', '-c:a', 'wmav2', '-b:a', '192k', ...aud);
  else if (v.codec === 'mpeg2') a.push('-c:v', 'mpeg2video', '-q:v', '3', '-pix_fmt', 'yuv420p', '-c:a', 'mp2', '-b:a', '224k', '-ar', '48000', ...aud);
  else if (v.codec === 'hevc') a.push('-c:v', 'hevc_videotoolbox', '-q:v', '62', '-tag:v', 'hvc1', '-pix_fmt', 'p010le', '-profile:v', 'main10', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', ...aud);
  else if (targetMB) {
    const abr = parseInt(P.a?.bitrate || '128k') * 1000;
    const vbr = Math.max(150e3, Math.floor((targetMB * 8e6 * 0.96) / Math.max(1, dur) - abr));
    a.push('-c:v', 'libx264', '-preset', 'medium', '-b:v', String(vbr), '-maxrate', String(Math.floor(vbr * 1.3)), '-bufsize', String(vbr * 2), '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', P.a?.bitrate || '128k', '-movflags', '+faststart', ...aud);
  } else a.push('-c:v', 'libx264', '-preset', 'medium', '-crf', String(v.crf || 20), '-pix_fmt', 'yuv420p', ...(v.level ? ['-level', v.level] : []), '-c:a', 'aac', '-b:a', P.a?.bitrate || '192k', ...(['mp4', 'mov'].includes(P.ext) ? ['-movflags', '+faststart'] : []), ...aud);
  await ffmpeg([...a, out], { duration: dur, onProgress, signal });
  return [out];
}

// Unir ficheiros: sem recodificar se forem compatíveis (mesmo codec/resolução), senão normaliza
export async function joinFiles(assets, out, { onProgress, signal, tmpDir }) {
  const sig = a => [a.info.codec, a.info.width, a.info.height, Math.round(a.info.fps), a.info.audio?.codec, a.info.audio?.sampleRate].join('|');
  const total = assets.reduce((s, a) => s + a.info.duration, 0);
  if (new Set(assets.map(sig)).size === 1) {
    const list = path.join(tmpDir, `join-${Date.now()}.txt`);
    fs.writeFileSync(list, assets.map(a => `file '${a.path.replace(/'/g, "'\\''")}'`).join('\n'));
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out], { duration: total, onProgress, signal });
    return { reencoded: false };
  }
  const W = Math.max(...assets.map(a => a.info.displayWidth || 0)) || 1920, H = Math.max(...assets.map(a => a.info.height || 0)) || 1080;
  const w = even(W), h = even(H);
  const args = [], parts = [];
  assets.forEach((a, i) => {
    args.push('-i', a.path);
    parts.push(`[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v${i}]`);
    parts.push(a.info.audio ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=0:${a.info.duration}[a${i}]`);
  });
  const fc = parts.join(';') + ';' + assets.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${assets.length}:v=1:a=1[v][a]`;
  await ffmpeg([...args, '-filter_complex', fc, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out], { duration: total, onProgress, signal });
  return { reencoded: true };
}

export async function isLosslessJoinable(assets) {
  const sig = a => [a.info.codec, a.info.width, a.info.height, Math.round(a.info.fps), a.info.audio?.codec].join('|');
  return new Set(assets.map(sig)).size === 1;
}
/** Copia o resultado para a pasta escolhida, com o nome do original, sem apagar nada que já lá esteja. */
export function saveCopy(src, dir, baseName) {
  const ext = fs.statSync(src).isDirectory() ? '' : path.extname(src);
  const clean = String(baseName || 'convertido').replace(/[\/\\:]/g, '-').replace(/^\.+/, '').slice(0, 180) || 'convertido';
  let dest = path.join(dir, clean + ext);
  for (let n = 2; fs.existsSync(dest); n++) dest = path.join(dir, `${clean} (${n})${ext}`);
  fs.cpSync(src, dest, { recursive: true, errorOnExist: true, force: false });
  return dest;
}

void run; void BIN;
