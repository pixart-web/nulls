// Compositor do editor multipista: projeto (pistas, clips, textos, legendas) → argumentos FFmpeg
import fs from 'node:fs';
import path from 'node:path';
import { colorFilters, encodeArgs, CODECS } from './pipeline.js';
import { renderTexts, chunkWords, censorWord, CAPTION_STYLES } from './text.js';
import { reframePath } from './reframe.js';
import { run } from './pipeline.js';
import { BIN } from './bin.js';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

// Máscara (forma) em PNG cinzento, desenhada pelo nulls-helper; em cache por conteúdo
function renderMask(mask, cache) {
  const spec = { w: 1280, h: 720, shape: mask.shape, x: mask.x, y: mask.y, rw: mask.w, rh: mask.h, points: mask.points, feather: mask.feather || 0, invert: !!mask.invert };
  const out = path.join(cache, `mask-${crypto.createHash('sha1').update(JSON.stringify(spec)).digest('hex').slice(0, 14)}.png`);
  if (fs.existsSync(out)) return Promise.resolve(out);
  return new Promise((resolve, reject) => {
    const p = spawn(BIN.helper, ['shape'], { stdio: ['pipe', 'pipe', 'pipe'] }); let e = '';
    p.stderr.on('data', d => e += d); p.on('error', reject);
    p.on('close', c => c === 0 ? resolve(out) : reject(new Error('máscara: ' + e)));
    p.stdin.end(JSON.stringify([{ ...spec, out }]));
  });
}
const BLEND_NEUTRAL = { multiply: 'white', darken: 'white', overlay: 'gray', softlight: 'gray' };
export const BLEND_MODES = ['normal', 'screen', 'multiply', 'overlay', 'softlight', 'lighten', 'darken', 'addition', 'difference'];

const r3 = v => Math.round(v * 1000) / 1000;
const q = p => `'${String(p).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`; // caminho seguro dentro do filtergraph

export const clipLen = c => (c.out - c.in) / (c.speed || 1);
export const clipEnd = c => c.start + clipLen(c);

export function projectDuration(p) {
  let d = 0;
  for (const t of p.tracks) for (const c of t.clips) d = Math.max(d, t.kind === 'text' ? c.start + c.dur : clipEnd(c));
  return Math.max(d, 0.04);
}

function atempoChain(speed) {
  const f = []; let s = speed;
  while (s > 2) { f.push('atempo=2'); s /= 2; }
  while (s < 0.5) { f.push('atempo=0.5'); s /= 0.5; }
  if (Math.abs(s - 1) > 0.001) f.push(`atempo=${r3(s)}`);
  return f;
}

// Expressão linear por troços para keyframes [{t, v}] (t local ao clip)
function kfExpr(kfs, def) {
  if (!kfs?.length) return String(def);
  const k = [...kfs].sort((a, b) => a.t - b.t);
  let e = String(k[k.length - 1].v);
  for (let i = k.length - 2; i >= 0; i--) {
    const a = k[i], b = k[i + 1];
    const seg = `(${a.v}+(${b.v}-${a.v})*(t-${a.t})/${Math.max(0.001, b.t - a.t)})`;
    e = `if(lt(t,${b.t}),${seg},${e})`;
  }
  return `if(lt(t,${k[0].t}),${k[0].v},${e})`;
}

// Palavras do transcript mapeadas para a linha de tempo (respeita cortes, velocidade e mute)
export function timelineWords(project, getAsset) {
  const out = [];
  for (const t of project.tracks) {
    if (t.kind === 'text' || t.muted || t.role === 'music') continue;
    for (const c of t.clips) {
      if (c.muted || c.freeze) continue;
      const a = getAsset(c.assetId);
      const words = a?.transcript?.words; if (!words) continue;
      const sp = c.speed || 1;
      for (const w of words) {
        if (w.s >= c.in - 0.05 && w.e <= c.out + 0.05) out.push({ w: w.w, s: c.start + (w.s - c.in) / sp, e: c.start + (Math.min(w.e, c.out) - c.in) / sp, sp: w.sp, spColor: a.transcript.speakers?.[w.sp]?.color });
      }
    }
  }
  return out.sort((a, b) => a.s - b.s);
}

/**
 * @param project  modelo do projeto
 * @param getAsset id → asset { path, kind, info, transcript, track }
 * @param opts { out, cacheDir, preset: { codec, height, loudness }, frameAt, signal }
 */
export async function buildComposition(project, getAsset, opts) {
  const P = opts.frameAt != null ? sliceProject(project, opts.frameAt, 0.12) : project;
  const scaleOut = opts.preset?.height && opts.preset.height !== project.height ? opts.preset.height / project.height : 1;
  const W = Math.round(project.width * scaleOut / 2) * 2, H = Math.round(project.height * scaleOut / 2) * 2;
  const FPS = project.fps || 30;
  const dur = opts.frameAt != null ? 0.1 : projectDuration(P);
  const inputs = [], graph = [], warnings = [];
  const addInput = args => { inputs.push(args); return inputs.length - 1; };
  const cache = opts.cacheDir; fs.mkdirSync(cache, { recursive: true });

  graph.push(`color=c=${(project.bg || '#000000').replace('#', '0x')}:s=${W}x${H}:r=${FPS}:d=${r3(dur)},format=yuv420p[base]`);
  let acc = 'base', n = 0;
  const audioParts = []; // { label, music }

  // pré-cálculo: dissolve entre clips contíguos da mesma pista → estende a cauda do anterior
  const tail = new Map();
  for (const t of P.tracks) if (t.kind === 'video') {
    const cs = [...t.clips].sort((a, b) => a.start - b.start);
    for (let i = 1; i < cs.length; i++) {
      const c = cs[i], prev = cs[i - 1];
      if (c.transition?.type === 'dissolve' && Math.abs(clipEnd(prev) - c.start) < 0.05) {
        const a = getAsset(prev.assetId);
        const d = c.transition.dur || 0.5;
        const room = a?.kind === 'image' ? d : Math.max(0, (a?.info?.duration || 0) - prev.out) / (prev.speed || 1);
        if (room > 0.04) tail.set(prev.id, Math.min(d, room));
      }
    }
  }

  // ---------- VÍDEO ----------
  for (const t of P.tracks) {
    if (t.kind !== 'video' || t.hidden) continue;
    for (const c of [...t.clips].sort((a, b) => a.start - b.start)) {
      const a = getAsset(c.assetId);
      if (!a || !a.path || !fs.existsSync(a.path)) { warnings.push(`Clip sem ficheiro (${a?.name || c.assetId}) — ignorado`); continue; }
      const sp = c.speed || 1;
      const ext = tail.get(c.id) || 0;
      const len = c.out - c.in, tdur = len / sp + ext;
      let i;
      if (a.kind === 'image') i = addInput(['-loop', '1', '-framerate', String(FPS), '-t', r3(tdur + 0.1), '-i', a.path]);
      else if (c.freeze) i = addInput(['-ss', r3(c.in), '-i', a.path]);
      else i = addInput(['-ss', r3(c.in), '-t', r3(len + ext * sp + 0.05), '-i', a.path]);
      const f = [`[${i}:v]setpts=PTS-STARTPTS`];
      if (c.freeze) f.push('trim=end_frame=1', `tpad=stop_mode=clone:stop_duration=${r3(tdur)}`);
      // reenquadramento automático (pista de rostos/saliência) quando o formato difere
      const srcAR = a.info ? a.info.displayWidth / a.info.height : W / H;
      const dstAR = (c.fit === 'fit' ? srcAR : W / H);
      if (c.reframe?.mode && c.reframe.mode !== 'off' && Math.abs(srcAR - W / H) > 0.02 && a.kind !== 'image') {
        const pathCmds = reframePath(a, c, W / H, { fps: FPS });
        if (pathCmds) {
          const cmdFile = path.join(cache, `reframe-${c.id}.cmd`);
          fs.writeFileSync(cmdFile, pathCmds.commands);
          f.push(`sendcmd=f=${q(cmdFile)}`, `crop@rf=w=${pathCmds.cw}:h=${pathCmds.ch}:x=${pathCmds.x0}:y=${pathCmds.y0}`);
        }
      }
      if (c.reverse && !c.freeze) f.push('reverse');
      if (sp !== 1 && !c.freeze) f.push(`setpts=PTS/${sp}`);
      f.push(`fps=${FPS}`);
      if (c.crop && (c.crop.l || c.crop.t || c.crop.r || c.crop.b)) {
        const { l = 0, t: tp = 0, r = 0, b = 0 } = c.crop;
        f.push(`crop=iw*${r3(1 - l - r)}:ih*${r3(1 - tp - b)}:iw*${r3(l)}:ih*${r3(tp)}`);
      }
      if (c.enhance && a.info) f.push(...colorFilters(c.enhance, a.info, { temporal: false }));
      if (c.stabilize) f.push('deshake=edge=mirror');
      if (c.lut) { const l = getAsset(c.lut); if (l?.path) f.push(`lut3d=file=${q(l.path)}`); }
      if (c.chroma?.color) {
        f.push('format=yuva444p', `chromakey=color=${c.chroma.color.replace('#', '0x')}:similarity=${r3(c.chroma.similarity ?? 0.15)}:blend=${r3(c.chroma.blend ?? 0.06)}`);
        f.push(`despill=type=${/^#?0*[0-9a-f]{2}[0-9a-f]{2}ff/i.test(c.chroma.color) || /blue/i.test(c.chroma.color) ? 'blue' : 'green'}`);
      }
      if (c.mask?.person && a.kind === 'image') { /* tratado no import (PNG com alfa) */ }
      // escala: fit = cabe inteiro; fill = preenche e corta
      const sc = c.transform?.scale ?? 1;
      const zoomIn = c.transition?.type === 'zoom' ? (c.transition.dur || 0.5) : 0;
      const sExpr = c.keyframes?.scale?.length || zoomIn
        ? (zoomIn ? `(${kfExpr(c.keyframes?.scale, sc)})*if(lt(t,${zoomIn}),1.15-0.15*t/${zoomIn},1)` : kfExpr(c.keyframes.scale, sc))
        : null;
      const mode = c.fit === 'fit' ? 'decrease' : 'increase';
      if (sExpr) f.push(`scale=w='trunc(${W}*${sExpr}/2)*2':h='trunc(${H}*${sExpr}/2)*2':force_original_aspect_ratio=${mode}:eval=frame:flags=bicubic`);
      else f.push(`scale=w=${Math.round(W * sc / 2) * 2}:h=${Math.round(H * sc / 2) * 2}:force_original_aspect_ratio=${mode}:flags=lanczos`);
      if (c.fit !== 'fit' && !sExpr) f.push(`crop=w='min(iw,${Math.round(W * Math.max(sc, 1) / 2) * 2})':h='min(ih,${Math.round(H * Math.max(sc, 1) / 2) * 2})'`);
      f.push('setsar=1', 'format=yuva420p');
      if (c.mask?.shape && (c.mask.shape !== 'path' || c.mask.points?.length >= 3)) { // máscara livre: multiplica o alfa existente pela forma
        const mi = addInput(['-loop', '1', '-framerate', String(FPS), '-t', r3(tdur + 0.1), '-i', await renderMask(c.mask, cache)]);
        f.push(`split[mk${n}c][mk${n}a]`); graph.push(f.join(','));
        graph.push(`[mk${n}a]alphaextract[mk${n}x]`, `[${mi}:v]format=gray[mk${n}m]`, `[mk${n}m][mk${n}x]scale2ref[mk${n}m2][mk${n}x2]`, `[mk${n}x2][mk${n}m2]blend=all_mode=multiply[mk${n}al]`, `[mk${n}c][mk${n}al]alphamerge[mk${n}o]`);
        f.length = 0; f.push(`[mk${n}o]format=yuva420p`);
      }
      if (c.transform?.rotation) f.push(`rotate=${r3(c.transform.rotation)}*PI/180:c=none:ow='rotw(${r3(c.transform.rotation)}*PI/180)':oh='roth(${r3(c.transform.rotation)}*PI/180)'`);
      if ((c.opacity ?? 1) < 0.999) f.push(`colorchannelmixer=aa=${r3(c.opacity)}`);
      const tr = c.transition?.type, td = c.transition?.dur || 0.5;
      if (tr === 'dissolve') f.push(`fade=t=in:st=0:d=${r3(td)}:alpha=1`);
      if (tr === 'black') f.push(`fade=t=in:st=0:d=${r3(td)}`);
      if (c.fadeIn) f.push(`fade=t=in:st=0:d=${r3(c.fadeIn)}:alpha=1`);
      if (c.fadeOut) f.push(`fade=t=out:st=${r3(Math.max(0, tdur - ext - c.fadeOut))}:d=${r3(c.fadeOut)}:alpha=1`);
      f.push(`setpts=PTS+${r3(c.start)}/TB[v${n}]`);
      graph.push(f.join(','));
      const tx = c.transform?.x || 0, ty = c.transform?.y || 0;
      let x = `(W-w)/2+${r3(tx)}*W`, y = `(H-h)/2+${r3(ty)}*H`;
      if (c.keyframes?.x?.length) x = `(W-w)/2+(${kfExpr(c.keyframes.x.map(k => ({ t: k.t + c.start, v: k.v })), tx)})*W`;
      if (c.keyframes?.y?.length) y = `(H-h)/2+(${kfExpr(c.keyframes.y.map(k => ({ t: k.t + c.start, v: k.v })), ty)})*H`;
      if (tr === 'slide') x = `if(lt(t,${r3(c.start + td)}),${x}+W*(1-(t-${r3(c.start)})/${r3(td)}),${x})`;
      const end = c.start + tdur;
      if (c.blend && c.blend !== 'normal' && BLEND_MODES.includes(c.blend)) {
        // modo de mistura: camada sobre um fundo neutro para esse modo, depois blend em RGB com o que está por baixo
        graph.push(`color=c=${BLEND_NEUTRAL[c.blend] || 'black'}:s=${W}x${H}:r=${FPS}:d=${r3(dur)},format=yuva420p[nb${n}]`);
        graph.push(`[nb${n}][v${n}]overlay=x='${x}':y='${y}':eval=frame:eof_action=pass:enable='between(t,${r3(c.start)},${r3(end)})',format=gbrp[bl${n}]`);
        graph.push(`[${acc}]format=gbrp[ba${n}]`, `[ba${n}][bl${n}]blend=all_mode=${c.blend},format=yuv420p[o${n}]`);
      } else graph.push(`[${acc}][v${n}]overlay=x='${x}':y='${y}':eval=frame:eof_action=pass:enable='between(t,${r3(c.start)},${r3(end)})'[o${n}]`);
      acc = `o${n}`;

      // áudio do clip de vídeo
      if (opts.frameAt == null && a.info?.audio && !t.muted && !c.muted && !c.freeze && (c.volume ?? 1) > 0) audioParts.push({ label: audioChain(i, c, t), music: t.role === 'music' });
      n++;
    }
  }

  // ---------- ÁUDIO (pistas de áudio) ----------
  function audioChain(i, c, t) {
    const sp = c.speed || 1, len = (c.out - c.in) / sp;
    const f = [`[${i}:a]asetpts=PTS-STARTPTS`];
    if (c.reverse) f.push('areverse');
    f.push(...atempoChain(sp));
    if ((c.volume ?? 1) !== 1) f.push(`volume=${r3(c.volume)}`);
    if (c.audioFx?.denoise) f.push('afftdn=nr=12:nf=-40:tn=1');
    if (c.audioFx?.voice) f.push('highpass=f=80', 'acompressor=threshold=-20dB:ratio=3:attack=10:release=200:makeup=2');
    if (c.audioFx?.eq === 'warm') f.push('equalizer=f=150:t=q:w=1:g=3', 'equalizer=f=6000:t=q:w=1:g=-2');
    if (c.audioFx?.eq === 'bright') f.push('equalizer=f=4500:t=q:w=1:g=3');
    if (c.audioFx?.eq === 'phone') f.push('highpass=f=400', 'lowpass=f=3400');
    if (c.audioFadeIn || c.fadeIn) f.push(`afade=t=in:st=0:d=${r3(c.audioFadeIn || c.fadeIn)}`);
    if (c.audioFadeOut || c.fadeOut) f.push(`afade=t=out:st=${r3(Math.max(0, len - (c.audioFadeOut || c.fadeOut)))}:d=${r3(c.audioFadeOut || c.fadeOut)}`);
    f.push(`atrim=0:${r3(len)}`, 'aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo', `adelay=${Math.round(c.start * 1000)}:all=1[a${n}x${audioParts.length}]`);
    graph.push(f.join(','));
    return `a${n}x${audioParts.length}`;
  }
  for (const t of P.tracks) {
    if (t.kind !== 'audio' || t.muted || opts.frameAt != null) continue;
    for (const c of t.clips) {
      const a = getAsset(c.assetId);
      if (!a?.path || !fs.existsSync(a.path) || !a.info?.audio || c.muted || (c.volume ?? 1) <= 0) continue;
      const i = addInput(['-ss', r3(c.in), '-t', r3(c.out - c.in + 0.05), '-i', a.path]);
      audioParts.push({ label: audioChain(i, c, t), music: t.role === 'music' });
      n++;
    }
  }

  // ---------- TEXTOS ----------
  const texts = [];
  for (const t of P.tracks) if (t.kind === 'text' && !t.hidden) for (const c of t.clips) texts.push(c);
  if (texts.length) {
    const k = H / 1080;
    const pngs = await renderTexts(texts.map(c => ({
      text: c.text || ' ', size: Math.round((c.style?.size || 72) * k), weight: c.style?.weight || 'bold', color: c.style?.color || '#FFFFFF',
      stroke: Math.round((c.style?.stroke || 0) * k), strokeColor: c.style?.strokeColor || '#000000', box: !!c.style?.box, boxColor: c.style?.boxColor,
      shadow: c.style?.shadow ?? true, uppercase: !!c.style?.uppercase, font: c.style?.font || '', align: c.style?.align || 'center', maxWidth: Math.round(W * 0.86),
    })), cache);
    texts.forEach((c, j) => {
      const i = addInput(['-loop', '1', '-framerate', String(FPS), '-t', r3(c.dur + 0.1), '-i', pngs[j].file]);
      const f = [`[${i}:v]format=yuva420p`];
      const an = c.anim || 'fade';
      if (an === 'pop') f.push(`scale=w='iw*if(lt(t,0.25),0.8+0.2*t/0.25,1)':h=-2:eval=frame`);
      if (an !== 'none') f.push(`fade=t=in:st=0:d=0.25:alpha=1`, `fade=t=out:st=${r3(Math.max(0, c.dur - 0.25))}:d=0.25:alpha=1`);
      f.push(`setpts=PTS+${r3(c.start)}/TB[v${n}]`);
      graph.push(f.join(','));
      let x = `${r3(c.pos?.x ?? 0.5)}*W-w/2`, y = `${r3(c.pos?.y ?? 0.5)}*H-h/2`;
      if (an === 'slide') y = `if(lt(t,${r3(c.start + 0.3)}),${y}+60*(1-(t-${r3(c.start)})/0.3),${y})`;
      graph.push(`[${acc}][v${n}]overlay=x='${x}':y='${y}':eval=frame:eof_action=pass:enable='between(t,${r3(c.start)},${r3(c.start + c.dur)})'[o${n}]`);
      acc = `o${n}`; n++;
    });
  }

  // ---------- LEGENDAS AUTOMÁTICAS ----------
  const cap = P.captions;
  if (cap?.enabled) {
    const words = timelineWords(P, getAsset).filter(w => w.e > 0 && w.s < dur);
    if (words.length) {
      const st = { ...CAPTION_STYLES[cap.style || 'bold'], ...(cap.color ? { color: cap.color } : {}), ...(cap.highlightColor ? { highlightColor: cap.highlightColor } : {}) };
      const size = Math.round((cap.size || 64) * H / 1080 * (W < H ? 1.15 : 1));
      const canvasW = Math.round(W * 0.92), canvasH = Math.round(size * 3.1);
      const chunks = chunkWords(words, { maxWords: cap.maxWords || (W < H ? 3 : 5), maxChars: W < H ? 18 : 32 });
      const specs = [], timeline = [];
      const highlight = cap.highlight !== false && (cap.style || 'bold') !== 'minimal';
      for (const ch of chunks) {
        const text = ch.map(w => censorWord(w.w, cap.censor)).join(' ');
        const stc = cap.speakerColors && ch[0].spColor ? { ...st, color: ch[0].spColor, highlightColor: '#FFFFFF' } : st;
        if (highlight) ch.forEach((w, wi) => { specs.push({ text, highlight: [wi], ...stc, size, canvasW, canvasH, maxWidth: canvasW - 40 }); timeline.push({ s: w.s, e: wi < ch.length - 1 ? ch[wi + 1].s : w.e }); });
        else { specs.push({ text, ...stc, size, canvasW, canvasH, maxWidth: canvasW - 40 }); timeline.push({ s: ch[0].s, e: ch[ch.length - 1].e }); }
      }
      const pngs = await renderTexts(specs, cache);
      const blank = path.join(cache, `blank-${canvasW}x${canvasH}.png`);
      if (!fs.existsSync(blank)) await run(BIN.ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=black@0.0:s=${canvasW}x${canvasH},format=rgba`, '-frames:v', '1', blank]);
      // lista ffconcat com durações (inclui vazios entre blocos)
      let list = 'ffconcat version 1.0\n', tcur = 0;
      timeline.forEach((tl, j) => {
        const s = Math.max(tl.s, tcur), e = Math.max(s + 0.04, tl.e + (j + 1 < timeline.length && timeline[j + 1].s - tl.e < 0.6 ? timeline[j + 1].s - tl.e : 0.15));
        if (s - tcur > 0.01) list += `file ${q(blank)}\nduration ${r3(s - tcur)}\n`;
        const ee = j + 1 < timeline.length ? Math.min(e, Math.max(s + 0.04, timeline[j + 1].s)) : e;
        list += `file ${q(pngs[j].file)}\nduration ${r3(ee - s)}\n`;
        tcur = ee;
      });
      list += `file ${q(blank)}\nduration ${r3(Math.max(0.1, dur - tcur))}\nfile ${q(blank)}\n`;
      const listFile = path.join(cache, `captions-${project.id || 'p'}.ffconcat`);
      fs.writeFileSync(listFile, list);
      const i = addInput(['-f', 'concat', '-safe', '0', '-i', listFile]);
      graph.push(`[${i}:v]fps=${FPS},format=yuva420p,setpts=PTS-STARTPTS[v${n}]`);
      graph.push(`[${acc}][v${n}]overlay=x=(W-w)/2:y=${r3(cap.position ?? (W < H ? 0.68 : 0.82))}*H-h/2:eof_action=pass[o${n}]`);
      acc = `o${n}`; n++;
    }
  }

  // ---------- MISTURA DE ÁUDIO ----------
  const voice = audioParts.filter(p => !p.music).map(p => p.label), music = audioParts.filter(p => p.music).map(p => p.label);
  const mix = (labels, out) => {
    if (labels.length === 1) graph.push(`[${labels[0]}]anull[${out}]`);
    else graph.push(`${labels.map(l => `[${l}]`).join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0[${out}]`);
  };
  let aOut = null;
  if (voice.length) mix(voice, 'voice');
  if (music.length) mix(music, 'music');
  if (voice.length && music.length) {
    if (project.duck !== false) {
      graph.push('[voice]asplit=2[vv][vsc]', '[music][vsc]sidechaincompress=threshold=0.02:ratio=12:attack=20:release=400:makeup=1[mduck]', '[vv][mduck]amix=inputs=2:normalize=0[amix]');
    } else graph.push('[voice][music]amix=inputs=2:normalize=0[amix]');
    aOut = 'amix';
  } else aOut = voice.length ? 'voice' : music.length ? 'music' : null;
  const loud = opts.preset?.loudness ?? -16;
  if (opts.frameAt != null) { /* sem áudio na pré-visualização de frame */ }
  else if (aOut) graph.push(`[${aOut}]apad,atrim=0:${r3(dur)},loudnorm=I=${loud}:TP=-1.5:LRA=11,aresample=48000,alimiter=limit=0.97[aout]`);
  else graph.push(`anullsrc=r=48000:cl=stereo,atrim=0:${r3(dur)}[aout]`);

  const codec = opts.preset?.codec || 'h264';
  graph.push(`[${acc}]format=${opts.frameAt != null ? 'yuv420p' : (CODECS[codec]?.pix || 'yuv420p')},setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv[vout]`);

  const filterFile = path.join(cache, `graph-${project.id || 'p'}-${Date.now()}.txt`);
  fs.writeFileSync(filterFile, graph.join(';\n'));
  const args = [];
  for (const a of inputs) args.push(...a);
  args.push('-/filter_complex', filterFile, '-map', '[vout]');
  if (opts.frameAt != null) args.push('-frames:v', '1', '-q:v', '3', opts.out);
  else args.push('-map', '[aout]', '-t', r3(dur), '-r', String(FPS), ...encodeArgs({ codec }, { w: W, h: H }), opts.out);
  return { args, duration: dur, width: W, height: H, warnings, filterFile };
}

// Subprojeto com o que está visível em [t, t+len] (para renderizar um frame exato rapidamente)
export function sliceProject(p, t, len) {
  const np = { ...p, tracks: [] };
  for (const tr of p.tracks) {
    const clips = [];
    for (const c of tr.clips) {
      if (tr.kind === 'text') { if (c.start <= t && c.start + c.dur > t) clips.push({ ...c, start: 0, dur: Math.min(len, c.start + c.dur - t), anim: 'none' }); continue; }
      if (c.start <= t && clipEnd(c) > t) {
        const sp = c.speed || 1;
        const ni = c.reverse ? c.in : c.in + (t - c.start) * sp;
        clips.push({ ...c, start: 0, in: c.freeze ? c.in : ni, out: c.freeze ? c.in + len : Math.min(c.out, ni + len * sp), transition: null, fadeIn: 0, fadeOut: 0, keyframes: shiftKf(c.keyframes, t - c.start) });
      }
    }
    np.tracks.push({ ...tr, clips });
  }
  if (p.captions?.enabled) np._captionShift = t;
  np.captions = p.captions?.enabled ? { ...p.captions, _offset: t } : p.captions;
  return np;
}
function shiftKf(kf, dt) {
  if (!kf) return kf; const o = {};
  for (const k of Object.keys(kf)) o[k] = kf[k].map(x => ({ t: x.t - dt, v: x.v }));
  return o;
}
