// Compositor do editor multipista: projeto (pistas, clips, textos, legendas) → argumentos FFmpeg
import fs from 'node:fs';
import path from 'node:path';
import { colorFilters, encodeArgs, CODECS, studioVoice } from './pipeline.js';
import { hdrLut, transferOf, HDR_TAGS } from './hdr.js';
import { renderTexts, chunkWords, censorWord, CAPTION_STYLES } from './text.js';
import { reframePath } from './reframe.js';
import { trOf, needsTail } from '../public/js/shared/transitions.js';
import { animPlan } from '../public/js/shared/animations.js';
import { kfLinear, kfValue, sortKf, shiftKeyframes } from '../public/js/shared/keyframes.js';
import { fxGraphAll } from '../public/js/shared/effects.js';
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
  for (const t of p.tracks) if (t.kind !== 'fx') for (const c of t.clips) d = Math.max(d, t.kind === 'text' ? c.start + c.dur : clipEnd(c)); // os efeitos não alongam o vídeo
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
  const k = kfLinear(kfs);
  const V = v => (v < 0 ? `(${v})` : String(v)); // negativos entre parênteses
  let e = V(k[k.length - 1].v);
  for (let i = k.length - 2; i >= 0; i--) {
    const a = k[i], b = k[i + 1];
    const seg = `(${V(a.v)}+(${V(b.v)}-${V(a.v)})*(t-${a.t})/${r3(Math.max(0.001, b.t - a.t))})`;
    e = `if(lt(t,${b.t}),${seg},${e})`;
  }
  return `if(lt(t,${k[0].t}),${V(k[0].v)},${e})`;
}

// Palavras do transcript mapeadas para a linha de tempo (respeita cortes, velocidade e mute)
export function timelineWords(project, getAsset) {
  const out = [];
  for (const t of project.tracks) {
    if (t.kind === 'text' || t.kind === 'fx' || t.muted || t.role === 'music') continue;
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

// ---------- regiões em movimento (desfocagem de rostos/objetos, gráficos que seguem) ----------
// Liga as deteções de rostos (amostras com várias caras) em percursos por proximidade do centro.
export function faceTracks(track, { maxTracks = 6 } = {}) {
  if (!track?.samples?.length) return [];
  const paths = []; const gap = 1.6 / (track.rate || 2);
  for (const s of track.samples) {
    const used = new Set();
    for (const f of [...s.faces].sort((a, b) => b.w * b.h - a.w * a.h)) {
      const cx = f.x + f.w / 2, cy = f.y + f.h / 2;
      let best = null, bd = 0.25;
      for (const p of paths) { if (used.has(p)) continue; const l = p.pts[p.pts.length - 1]; if (s.t - l.t > gap * 2) continue; const d = Math.hypot(l.x + l.w / 2 - cx, l.y + l.h / 2 - cy); if (d < bd) { bd = d; best = p; } }
      if (!best) { if (paths.length >= maxTracks * 3) continue; best = { pts: [] }; paths.push(best); }
      best.pts.push({ t: s.t, x: f.x, y: f.y, w: f.w, h: f.h }); used.add(best);
    }
  }
  return paths.filter(p => p.pts.length >= 1).sort((a, b) => b.pts.length - a.pts.length).slice(0, maxTracks).map(p => p.pts);
}
// Amostra um percurso [{t,x,y,w,h}] a passo fixo; fora do percurso (com margem) devolve null
function samplePath(pts, t, hold) {
  if (!pts.length || t < pts[0].t - hold || t > pts[pts.length - 1].t + hold) return null;
  if (t <= pts[0].t) return pts[0];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (t >= a.t && t <= b.t) {
      if (b.t - a.t > hold * 2) return t - a.t < hold ? a : t > b.t - hold ? b : null;
      const k = (t - a.t) / (b.t - a.t || 1);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k };
    }
  }
  return pts[pts.length - 1];
}
// Regiões a desfocar num clip (coordenadas normalizadas da fonte)
export function blurRegions(c, a) {
  const out = [];
  if (c.blur?.faces && a?.track) for (const pts of faceTracks(a.track)) out.push({ pts, hold: 1.2 / (a.track.rate || 2) });
  for (const tid of c.blur?.objects || []) { const tk = a?.objTracks?.[tid]; if (tk?.samples?.length) out.push({ pts: tk.samples, hold: 0.15 }); }
  return out;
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
  const outTF = opts.frameAt == null && HDR_TAGS[project.hdr] ? project.hdr : 'sdr'; // espaço de trabalho/saída
  const lutFor = from => hdrLut(path.join(cache, '..', 'luts'), from, outTF);
  const toOut = (from, rgbaOut) => { const l = lutFor(from); return l ? ['format=gbrap16le', `lut3d=file=${q(l)}`, rgbaOut ? 'format=yuva420p' : null].filter(Boolean) : []; };
  const cmdLines = []; // sendcmd global (regiões em movimento)

  graph.push(`color=c=${(project.bg || '#000000').replace('#', '0x')}:s=${W}x${H}:r=${FPS}:d=${r3(dur)},format=yuv420p[base]`);
  let acc = 'base', n = 0;
  const audioParts = []; // { label, music }

  // pré-cálculo: transição entre clips contíguos da mesma pista → o anterior continua por baixo
  // durante a transição (cauda; se o vídeo acabar, fica o último fotograma). As `both` animam também a saída dele.
  const tail = new Map(), outTr = new Map();
  for (const t of P.tracks) if (t.kind === 'video') {
    const cs = [...t.clips].sort((a, b) => a.start - b.start);
    for (let i = 1; i < cs.length; i++) {
      const c = cs[i], prev = cs[i - 1], d = trOf(c);
      if (needsTail(d) && Math.abs(clipEnd(prev) - c.start) < 0.05) {
        tail.set(prev.id, d.dur);
        if (d.both && d.xf) outTr.set(prev.id, d);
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
      // fonte HDR → espaço de trabalho (tonemapping para SDR, ou conversão entre PQ/HLG)
      const srcTF = a.kind === 'image' ? 'sdr' : transferOf(a.info);
      if (srcTF !== 'sdr' || outTF !== 'sdr') { const l = lutFor(srcTF); if (l) f.push(`scale=in_color_matrix=${srcTF === 'sdr' ? 'bt709' : 'bt2020'}:in_range=tv`, 'format=gbrp16le', `lut3d=file=${q(l)}`); }
      // desfocagem de rostos / objetos seguidos (antes de velocidade e escala: tempo e coordenadas da fonte)
      const regions = a.kind !== 'image' ? blurRegions(c, a) : [];
      if (regions.length && a.info?.width) {
        const sw = a.info.width, sh = a.info.height, R = regions.length, pad = 1.35, local = [];
        const bcf = path.join(cache, `blur-${c.id}-${Date.now()}.txt`);
        f.push(`sendcmd=f=${q(bcf)}`, `split=${R + 1}[bz${n}s0]${regions.map((_, k) => `[bz${n}s${k + 1}]`).join('')}`); graph.push(f.join(','));
        let cur = `bz${n}s0`;
        regions.forEach((rg, k) => {
          const bw = Math.min(1, Math.max(...rg.pts.map(p => p.w)) * pad), bh = Math.min(1, Math.max(...rg.pts.map(p => p.h)) * pad);
          const pw = Math.max(8, Math.round(sw * bw / 2) * 2), ph = Math.max(8, Math.round(sh * bh / 2) * 2);
          const rad = Math.max(2, Math.min(Math.floor(Math.min(pw, ph) / 2) - 1, Math.round(Math.min(pw, ph) / 5)));
          const nm = `bz${n}r${k}`;
          for (let tt = Math.max(0, c.in); tt <= c.out + 0.05; tt += 0.1) {
            const p = samplePath(rg.pts, tt, rg.hold), lt = r3(tt - c.in);
            if (!p) { local.push(`${lt} overlay@${nm}o x -20000;`); continue; }
            const x = Math.round(Math.min(sw - pw, Math.max(0, (p.x + p.w / 2) * sw - pw / 2))), y = Math.round(Math.min(sh - ph, Math.max(0, (p.y + p.h / 2) * sh - ph / 2)));
            local.push(`${lt} crop@${nm}c x ${x}, crop@${nm}c y ${y}, overlay@${nm}o x ${x}, overlay@${nm}o y ${y};`);
          }
          graph.push(`[bz${n}s${k + 1}]crop@${nm}c=w=${pw}:h=${ph}:x=0:y=0,boxblur=lr=${rad}:lp=3:cr=${Math.max(1, Math.floor(rad / 2))}:cp=3[${nm}b]`);
          graph.push(`[${cur}][${nm}b]overlay@${nm}o=x=-20000:y=0:eof_action=pass[${nm}m]`); cur = `${nm}m`;
        });
        fs.writeFileSync(bcf, local.join('\n'));
        f.length = 0; f.push(`[${cur}]null`);
      }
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
      // interpolação de movimento: câmara lenta suave ou conversão de cadência (ex.: 25 → 60 fps)
      const srcFps = (a.info?.fps || FPS) * sp;
      if (c.smooth && !c.freeze && a.kind !== 'image' && opts.frameAt == null && srcFps < FPS - 0.5) f.push(`minterpolate=fps=${FPS}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`);
      else f.push(`fps=${FPS}`);
      if (ext && a.kind !== 'image' && !c.freeze) f.push(`tpad=stop_mode=clone:stop_duration=${r3(ext)}`);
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
      // transição de entrada, animação do clip e se é preciso compor numa tela própria (xfade, rotação animada)
      const L = len / sp, D = trOf(c), AN = animPlan(c.anim, L);
      const plain = !c.follow?.points?.length && !(c.blend && c.blend !== 'normal' && BLEND_MODES.includes(c.blend));
      const xin = D?.xf && plain ? D : null, xout = plain ? outTr.get(c.id) : null;
      const kRot = c.keyframes?.rotation?.length ? c.keyframes.rotation : null;
      let rotE = plain && (AN || kRot) ? [kRot ? kfExpr(kRot, 0) : '', AN?.r.length ? kfExpr(AN.r, 0) : '', AN?.loop.r ? `(${AN.loop.r})` : ''].filter(Boolean).join('+') : '';
      const zoomIn = D?.id === 'zoom' ? D.dur : 0;
      let sExpr = c.keyframes?.scale?.length || zoomIn
        ? (zoomIn ? `(${kfExpr(c.keyframes?.scale, sc)})*if(lt(t,${zoomIn}),1.15-0.15*t/${zoomIn},1)` : kfExpr(c.keyframes.scale, sc))
        : null;
      const animS = AN ? [AN.s.length ? kfExpr(AN.s, 1) : '', AN.loop.s ? `(${AN.loop.s})` : ''].filter(Boolean).join('*') : '';
      if (animS) sExpr = `(${sExpr || sc})*(${animS})`;
      // escala animada: o tamanho muda a cada fotograma, e só o overlay aceita isso (o FFmpeg 9.1 recusa-o no fade e
      // noutros filtros). Por isso a escala animada é o último passo e o clip é composto numa tela de tamanho fixo.
      const dyn = !!sExpr && plain;
      const canvas = !!(xin || xout || rotE || dyn);
      if (canvas && c.transform?.rotation && !kRot) rotE = rotE ? `${rotE}+${r3(c.transform.rotation)}` : String(r3(c.transform.rotation)); // rotação fixa vai para a tela
      // "Preencher": corta primeiro à proporção do quadro, para o clip nunca sair da sua caixa (igual ao visor)
      const keep = c.fit === 'fit' ? ':force_original_aspect_ratio=decrease' : '';
      if (c.fit !== 'fit') f.push(`crop=w='min(iw,ih*${W}/${H}/sar)':h='min(ih,iw*sar*${H}/${W})'`);
      const scaleF = sExpr ? `scale=w='max(2,trunc(${W}*${sExpr}/2)*2)':h='max(2,trunc(${H}*${sExpr}/2)*2)'${keep}:eval=frame:flags=bicubic`
        : `scale=w=${Math.round(W * sc / 2) * 2}:h=${Math.round(H * sc / 2) * 2}${keep}:flags=lanczos`;
      if (!dyn) f.push(scaleF);
      f.push('setsar=1', 'format=yuva420p');
      if (c.mask?.shape && (c.mask.shape !== 'path' || c.mask.points?.length >= 3)) { // máscara livre: multiplica o alfa existente pela forma
        const mi = addInput(['-loop', '1', '-framerate', String(FPS), '-t', r3(tdur + 0.1), '-i', await renderMask(c.mask, cache)]);
        f.push(`split[mk${n}c][mk${n}a]`); graph.push(f.join(','));
        graph.push(`[mk${n}a]alphaextract[mk${n}x]`, `[${mi}:v]format=gray[mk${n}m]`, `[mk${n}m][mk${n}x]scale2ref[mk${n}m2][mk${n}x2]`, `[mk${n}x2][mk${n}m2]blend=all_mode=multiply[mk${n}al]`, `[mk${n}c][mk${n}al]alphamerge[mk${n}o]`);
        f.length = 0; f.push(`[mk${n}o]format=yuva420p`);
      }
      const rot0 = kRot ? kfValue(kRot, 0, 0) : c.transform?.rotation; // sem tela (mistura/seguimento) a rotação animada fica fixa
      if (rot0 && !canvas) f.push(`rotate=${r3(rot0)}*PI/180:c=none:ow='rotw(${r3(rot0)}*PI/180)':oh='roth(${r3(rot0)}*PI/180)'`);
      const kOp = c.keyframes?.opacity?.length ? sortKf(c.keyframes.opacity) : null;
      if (kOp) { // opacidade animada: valor inicial no filtro e comandos ao longo do tempo (sendcmd global, tempo da linha de tempo)
        const pts = opacitySteps(kOp, FPS, len / sp);
        f.push(`colorchannelmixer@op${n}=aa=${r3(pts[0]?.v ?? 1)}`);
        for (const p of pts.slice(1)) cmdLines.push(`${r3(c.start + p.t)} colorchannelmixer@op${n} aa ${r3(p.v)};`);
      } else if ((c.opacity ?? 1) < 0.999) f.push(`colorchannelmixer=aa=${r3(c.opacity)}`);
      // dissolver (e as xfade quando o clip não pode ir para uma tela: mistura ou seguimento) = alfa a subir
      if (D && (D.id === 'dissolve' || (D.xf && !xin))) f.push(`fade=t=in:st=0:d=${r3(D.dur)}:alpha=1`);
      if (D?.id === 'black') f.push(`fade=t=in:st=0:d=${r3(D.dur)}`);
      if (D?.id === 'white') f.push(`fade=t=in:st=0:d=${r3(D.dur)}:color=white`);
      if (c.fadeIn) f.push(`fade=t=in:st=0:d=${r3(c.fadeIn)}:alpha=1`);
      if (c.fadeOut) f.push(`fade=t=out:st=${r3(Math.max(0, tdur - ext - c.fadeOut))}:d=${r3(c.fadeOut)}:alpha=1`);
      if (AN?.fadeIn) f.push(`fade=t=in:st=0:d=${r3(AN.fadeIn)}:alpha=1`);
      if (AN?.fadeOut) f.push(`fade=t=out:st=${r3(Math.max(0, L - AN.fadeOut))}:d=${r3(AN.fadeOut)}:alpha=1`);
      // posição: transformação + keyframes + animação (em tempo do clip ou absoluto)
      const tx = c.transform?.x || 0, ty = c.transform?.y || 0;
      const shiftK = k => kfLinear(k).map(p => ({ t: r3(p.t + c.start), v: p.v }));
      const absT = e => e.replace(/\bt\b/g, `(t-${r3(c.start)})`);
      const posE = (axis, abs) => {
        const base = c.keyframes?.[axis]?.length ? kfExpr(abs ? shiftK(c.keyframes[axis]) : c.keyframes[axis], axis === 'x' ? tx : ty) : r3(axis === 'x' ? tx : ty);
        const an = AN ? [AN['d' + axis].length ? kfExpr(abs ? shiftK(AN['d' + axis]) : AN['d' + axis], 0) : '', AN.loop['d' + axis] ? `(${abs ? absT(AN.loop['d' + axis]) : AN.loop['d' + axis]})` : ''].filter(Boolean) : [];
        return an.length ? `${base}+${an.join('+')}` : String(base);
      };
      let x, y;
      if (canvas) {
        // tela transparente: tamanho do quadro (o clip já posicionado) ou, com rotação animada, um quadrado à volta do clip
        const maxS = Math.max(1, sc, ...kfLinear(c.keyframes?.scale).map(k => k.v), AN?.maxS || 1, zoomIn ? 1.15 : 1);
        const DS = rotE ? Math.ceil(Math.hypot(W, H) * maxS / 2) * 2 : 0, CW = DS || W, CH = DS || H;
        if (dyn) f.push(scaleF);
        f[f.length - 1] += `[vc${n}]`; graph.push(f.join(','));
        graph.push(`color=c=black@0:s=${CW}x${CH}:r=${FPS}:d=${r3(tdur + 0.1)},format=yuva420p[cb${n}]`);
        const px = rotE ? `(${CW}-w)/2` : `(W-w)/2+(${posE('x', false)})*W`, py = rotE ? `(${CH}-h)/2` : `(H-h)/2+(${posE('y', false)})*H`;
        graph.push(`[cb${n}][vc${n}]overlay=x='${px}':y='${py}':eval=frame:eof_action=pass:format=yuv420[cv${n}]`);
        let cur = `cv${n}`;
        if (rotE) { graph.push(`[${cur}]rotate=a='(${rotE})*PI/180':c=none:ow=iw:oh=ih[cr${n}]`); cur = `cr${n}`; }
        if (xin) {
          graph.push(`[${cur}]split[xa${n}][xb${n}]`, `[xa${n}]lut=a=0[xt${n}]`,
            `[xt${n}][xb${n}]xfade=transition=${xin.xf}:duration=${r3(xin.dur)}:offset=0${xin.gate ? `,fade=t=in:st=${r3(xin.dur / 2)}:d=0.04:alpha=1` : ''}[xi${n}]`);
          cur = `xi${n}`;
        }
        if (xout && ext) {
          graph.push(`[${cur}]split[ya${n}][yb${n}]`, `[yb${n}]lut=y=16:u=128:v=128:a=0,trim=duration=${r3(ext)}[yt${n}]`, `[ya${n}][yt${n}]xfade=transition=${xout.xf}:duration=${r3(ext)}:offset=${r3(L)}[yo${n}]`);
          cur = `yo${n}`;
        }
        graph.push(`[${cur}]setpts=PTS+${r3(c.start)}/TB[v${n}]`);
        x = rotE ? `(W-${CW})/2+(${posE('x', true)})*W` : '0'; y = rotE ? `(H-${CH})/2+(${posE('y', true)})*H` : '0';
      } else {
        f.push(`setpts=PTS+${r3(c.start)}/TB[v${n}]`);
        graph.push(f.join(','));
        x = `(W-w)/2+(${posE('x', true)})*W`; y = `(H-h)/2+(${posE('y', true)})*H`;
      }
      const end = c.start + tdur;
      const ovName = c.follow?.points?.length ? `@fv${n}` : '';
      if (ovName) { x = `${r3(c.follow.points[0].x)}*W-w/2`; y = `${r3(c.follow.points[0].y)}*H-h/2`; for (const p of c.follow.points) if (p.t >= c.start - 0.05 && p.t <= end + 0.05) cmdLines.push(`${r3(p.t)} overlay${ovName} x ${r3(p.x * W)}-w/2, overlay${ovName} y ${r3(p.y * H)}-h/2;`); }
      if (c.blend && c.blend !== 'normal' && BLEND_MODES.includes(c.blend)) {
        // modo de mistura: camada sobre um fundo neutro para esse modo, depois blend em RGB com o que está por baixo
        graph.push(`color=c=${BLEND_NEUTRAL[c.blend] || 'black'}:s=${W}x${H}:r=${FPS}:d=${r3(dur)},format=yuva420p[nb${n}]`);
        graph.push(`[nb${n}][v${n}]overlay=x='${x}':y='${y}':eval=frame:eof_action=pass:enable='between(t,${r3(c.start)},${r3(end)})',format=gbrp[bl${n}]`);
        graph.push(`[${acc}]format=gbrp[ba${n}]`, `[ba${n}][bl${n}]blend=all_mode=${c.blend},format=yuv420p[o${n}]`);
      } else graph.push(`[${acc}][v${n}]overlay${ovName}=x='${x}':y='${y}':eval=frame:eof_action=pass:enable='between(t,${r3(c.start)},${r3(end)})'[o${n}]`);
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
    if (c.audioFx?.studio) f.push(...studioVoice(c.audioFx.studioMix ?? 0.85));
    else if (c.audioFx?.denoise) f.push('afftdn=nr=12:nf=-40:tn=1');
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

  // ---------- EFEITOS (pista «Efeitos»: aplicam-se a todo o vídeo por baixo, não aos textos nem às legendas) ----------
  { const fxc = P.tracks.filter(t => t.kind === 'fx' && !t.hidden).flatMap(t => [...t.clips].sort((a, b) => a.start - b.start));
    const g = fxc.length ? fxGraphAll(fxc, acc, { W, H, FPS, dur }) : null;
    if (g) { graph.push(...g.lines); cmdLines.push(...g.cmds); acc = g.out; } }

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
      const f = [`[${i}:v]format=yuva420p`, ...toOut('sdr', true)];
      const an = c.anim || 'fade';
      if (an === 'pop') f.push(`scale=w='iw*if(lt(t,0.25),0.8+0.2*t/0.25,1)':h=-2:eval=frame`);
      if (an !== 'none') f.push(`fade=t=in:st=0:d=0.25:alpha=1`, `fade=t=out:st=${r3(Math.max(0, c.dur - 0.25))}:d=0.25:alpha=1`);
      f.push(`setpts=PTS+${r3(c.start)}/TB[v${n}]`);
      graph.push(f.join(','));
      let x = `${r3(c.pos?.x ?? 0.5)}*W-w/2`, y = `${r3(c.pos?.y ?? 0.5)}*H-h/2`;
      const ad = r3(c.animDur || 0.35);
      if (an === 'slide') y = `if(lt(t,${r3(c.start + 0.3)}),${y}+60*(1-(t-${r3(c.start)})/0.3),${y})`;
      if (an === 'slideL') x = `if(lt(t,${r3(c.start + ad)}),${x}-(${r3(c.pos?.x ?? 0.5)}*W+w/2)*pow(1-(t-${r3(c.start)})/${ad},3),${x})`;
      if (an === 'slideR') x = `if(lt(t,${r3(c.start + ad)}),${x}+(W-${r3(c.pos?.x ?? 0.5)}*W+w/2)*pow(1-(t-${r3(c.start)})/${ad},3),${x})`;
      if (an === 'roll') y = `H-(t-${r3(c.start)})*(H+h)/${r3(c.dur)}`;
      if (an === 'drop') y = `if(lt(t,${r3(c.start + ad)}),${y}-(${r3(c.pos?.y ?? 0.5)}*H+h/2)*pow(1-(t-${r3(c.start)})/${ad},3),${y})`;
      const tName = c.follow?.points?.length ? `@ft${n}` : '';
      if (tName) for (const p of c.follow.points) if (p.t >= c.start - 0.05 && p.t <= c.start + c.dur + 0.05) cmdLines.push(`${r3(p.t)} overlay${tName} x ${r3(p.x * W)}-w/2, overlay${tName} y ${r3(p.y * H)}-h/2;`);
      graph.push(`[${acc}][v${n}]overlay${tName}=x='${x}':y='${y}':eval=frame:eof_action=pass:enable='between(t,${r3(c.start)},${r3(c.start + c.dur)})'[o${n}]`);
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
      graph.push(`[${i}:v]fps=${FPS},format=yuva420p,${[...toOut('sdr', true), ''].join(',')}setpts=PTS-STARTPTS[v${n}]`);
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
      const dk = { light: { th: 0.05, ra: 4 }, medium: { th: 0.02, ra: 12 }, strong: { th: 0.01, ra: 20 } }[project.duckLevel || 'medium'] || { th: 0.02, ra: 12 };
      graph.push('[voice]asplit=2[vv][vsc]', `[music][vsc]sidechaincompress=threshold=${dk.th}:ratio=${dk.ra}:attack=20:release=${project.duckRelease || 400}:makeup=1[mduck]`, '[vv][mduck]amix=inputs=2:normalize=0[amix]');
    } else graph.push('[voice][music]amix=inputs=2:normalize=0[amix]');
    aOut = 'amix';
  } else aOut = voice.length ? 'voice' : music.length ? 'music' : null;
  const loud = opts.preset?.loudness ?? -16;
  if (opts.frameAt != null) { /* sem áudio na pré-visualização de frame */ }
  else if (aOut) graph.push(`[${aOut}]apad,atrim=0:${r3(dur)},loudnorm=I=${loud}:TP=-1.5:LRA=11,aresample=48000,alimiter=limit=0.97[aout]`);
  else graph.push(`anullsrc=r=48000:cl=stereo,atrim=0:${r3(dur)}[aout]`);

  let codec = opts.preset?.codec || 'h264';
  if (outTF !== 'sdr' && codec === 'h264') codec = 'hevc';
  if (cmdLines.length) { // comandos com o tempo da linha de tempo / de cada clip: um sendcmd por destino é desnecessário, os nomes são únicos
    const cf = path.join(cache, `cmds-${project.id || 'p'}-${Date.now()}.txt`);
    fs.writeFileSync(cf, cmdLines.join('\n'));
    const at = graph.findIndex(g => g.startsWith('color=')); graph[at] = graph[at].replace('[base]', `,sendcmd=f=${q(cf)}[base]`);
  }
  if (outTF !== 'sdr') { // composição a 10 bits com matriz BT.2020
    for (let k = 0; k < graph.length; k++) graph[k] = graph[k]
      .replace(/format=yuva420p(?=[\[,]|$)/g, 'scale=out_color_matrix=bt2020:out_range=tv,format=yuva420p10le')
      .replace(/format=yuv420p(?=[\[,]|$)/g, 'format=yuv420p10le')
      .replace(/(\]overlay(?:@\w+)?=)/, '$1format=yuv420p10:');
  }
  if (outTF !== 'sdr') graph.push(`[${acc}]format=yuv420p10le,setparams=colorspace=bt2020nc:color_primaries=bt2020:color_trc=${HDR_TAGS[outTF].trc}:range=tv[vout]`);
  else graph.push(`[${acc}]format=${opts.frameAt != null ? 'yuv420p' : (CODECS[codec]?.pix || 'yuv420p')},setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv[vout]`);

  const filterFile = path.join(cache, `graph-${project.id || 'p'}-${Date.now()}.txt`);
  fs.writeFileSync(filterFile, graph.join(';\n'));
  const args = [];
  for (const a of inputs) args.push(...a);
  args.push('-/filter_complex', filterFile, '-map', '[vout]');
  if (opts.frameAt != null) args.push('-frames:v', '1', '-q:v', '3', opts.out);
  else args.push('-map', '[aout]', '-t', r3(dur), '-r', String(FPS), ...encodeArgs({ codec, hdr: outTF !== 'sdr' ? outTF : null, fast: opts.fast }, { w: W, h: H }), opts.out);
  return { args, duration: dur, width: W, height: H, warnings, filterFile };
}

// Subprojeto com o que está visível em [t, t+len] (para renderizar um frame exato rapidamente)
export function sliceProject(p, t, len) {
  const np = { ...p, tracks: [] };
  for (const tr of p.tracks) {
    const clips = [];
    for (const c of tr.clips) {
      if (tr.kind === 'text') { if (c.start <= t && c.start + c.dur > t) clips.push({ ...c, start: 0, dur: Math.min(len, c.start + c.dur - t), anim: 'none' }); continue; }
      if (tr.kind === 'fx') { if (c.start <= t && c.start + c.dur > t) clips.push({ ...c, start: 0, dur: Math.min(len, c.start + c.dur - t) }); continue; }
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
const shiftKf = shiftKeyframes;

// opacidade animada → um valor por fotograma onde muda (no máximo L·FPS comandos)
function opacitySteps(kfs, FPS, L) {
  const out = []; let last = null;
  const a = Math.max(0, kfs[0].t), b = Math.min(L, kfs[kfs.length - 1].t);
  out.push({ t: 0, v: kfValue(kfs, 0, 1) }); last = out[0].v;
  for (let f = Math.ceil(a * FPS); f / FPS <= b + 1e-6; f++) {
    const t = f / FPS, v = Math.round(kfValue(kfs, t, 1) * 1000) / 1000;
    if (v !== last) { out.push({ t, v }); last = v; }
  }
  const vb = Math.round(kfValue(kfs, L, 1) * 1000) / 1000; if (vb !== last) out.push({ t: b, v: vb });
  return out.map(p => ({ t: p.t, v: Math.min(1, Math.max(0, p.v)) }));
}
