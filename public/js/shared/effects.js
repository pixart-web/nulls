// Efeitos visuais (pista «Efeitos»): cada clip de efeito aplica-se a todo o vídeo por baixo, durante o seu tempo.
// O mesmo catálogo serve a exportação (filtros FFmpeg) e o visor (aproximação com filtros CSS/SVG e camadas).
//
// Clip de efeito: { id, fx, start, dur, amount (0–1, mistura com o original), params: { k: v }, off }
// ff(p, ctx) → lista de filtros em série, ou { lines(i, o, u) } para grafos com ramos (ctx: W, H, FPS, len)
// css(p, I, lt) → { filter, svg, layers, shift } — I = intensidade, lt = tempo dentro do clip

import { kfValue, sortKf } from './keyframes.js';
import { particleLayers, particleGraph, discs } from './particles.js';

const r3 = v => Math.round(v * 1000) / 1000;
const mix = (a, b, I) => a + (b - a) * I;
const px = (W, v) => Math.max(1, Math.round(v * W / 1280)); // píxeis pensados para 1280 de largura

export const FX_GROUPS = [
  ['cinema', 'Cinema'], ['color', 'Cor'], ['retro', 'Retro'], ['distort', 'Distorção'],
  ['light', 'Luz'], ['atmos', 'Atmosfera'], ['motion', 'Movimento'], ['art', 'Artístico'], ['pro', 'Profissional'], ['social', 'Redes sociais'],
];

const P = (k, label, def, extra = {}) => ({ k, label, def, min: 0, max: 1, step: 0.01, ...extra });
// parâmetro de escolha (botões no inspetor): valor = índice
const O = (k, label, options, def = 0) => ({ k, label, def, min: 0, max: options.length - 1, step: 1, options });
const HUES = [['r', 'Vermelho', '0xd8262b'], ['y', 'Amarelo', '0xe8c21e'], ['g', 'Verde', '0x2fa84f'], ['c', 'Ciano', '0x22b8c8'], ['b', 'Azul', '0x2b5bd8'], ['m', 'Magenta', '0xc72fb0']];
const HUE_OPTS = HUES.map(h => h[1]);
const hueOf = v => HUES[Math.max(0, Math.min(HUES.length - 1, Math.round(v)))];
// partículas: o mesmo desenho no visor (canvas) e na exportação (camadas que deslizam)
const particles = (kind, grade) => ({
  ff: (p, { W, H, FPS, len, t0, cs }) => ({ lines: (i, o, u) => {
    const L = particleLayers(kind, p, W);
    const pre = grade ? [`[${i}]${grade}[${u}g0]`] : [];
    return [...pre, ...particleGraph(L, { W, H, FPS, len, t0: Math.max(0, t0 - cs), at: t0 }, grade ? `${u}g0` : i, o, u)];
  } }),
  css: (p, I, lt) => ({ filter: grade ? `brightness(${mix(1, 0.95, I)}) saturate(${mix(1, 0.85, I)})` : '', layers: [{ type: 'particles', kind, p, t: lt, o: I }] }),
});
// reflexo de lente: brilho na fonte e «fantasmas» ao longo da linha que passa pelo centro
export function flareSpots(p) {
  const sx = p.x, sy = p.y, cx = 0.5, cy = 0.5, dx = cx - sx, dy = cy - sy, f = 0.5 + p.force;
  return [
    { x: sx, y: sy, r: 0.16 * f, col: [255, 236, 200], a: 0.9 },
    { x: sx, y: sy, r: 0.045 * f, col: [255, 255, 255], a: 1 },
    ...[[0.45, 0.03, [255, 170, 90], 0.45], [0.8, 0.055, [120, 200, 255], 0.3], [1.15, 0.02, [255, 120, 200], 0.5], [1.45, 0.075, [160, 255, 190], 0.22], [1.8, 0.04, [255, 210, 120], 0.35]]
      .map(([k, r, col, a]) => ({ x: sx + dx * k * 2, y: sy + dy * k * 2, r: r * f, col, a })),
  ];
}

const DEFS = [
  // ---------- cinema ----------
  { id: 'cinema35', label: 'Cinema 35 mm', group: 'cinema', params: [P('grain', 'Grão', 0.28), P('vignette', 'Vinheta', 0.62)],
    ff: (p) => ['eq=contrast=1.08:saturation=0.88:gamma=0.97', 'colorbalance=rs=0.04:bs=-0.04:rh=0.05:bh=-0.06',
      p.grain > 0 && `noise=alls=${Math.round(p.grain * 40)}:allf=t`, p.vignette > 0 && `vignette=angle=${r3(0.15 + p.vignette)}`],
    css: (p, I) => ({ filter: `contrast(${mix(1, 1.08, I)}) saturate(${mix(1, 0.88, I)}) sepia(${0.1 * I})`, layers: [{ type: 'vignette', o: p.vignette * I }, { type: 'grain', o: p.grain * I }] }) },
  { id: 'anamorphic', label: 'Anamórfico', group: 'cinema', params: [P('bars', 'Barras', 1), P('tint', 'Tom azul', 0.5)],
    ff: (p, { W, H }) => {
      const hb = Math.round(Math.max(0, (H - W / 2.39) / 2) * p.bars);
      return [`colorbalance=bs=${r3(0.08 * p.tint)}:bm=${r3(0.04 * p.tint)}:rh=${r3(0.03 * p.tint)}`, 'eq=contrast=1.05',
        hb > 0 && `drawbox=x=0:y=0:w=iw:h=${hb}:color=black:t=fill`, hb > 0 && `drawbox=x=0:y=ih-${hb}:w=iw:h=${hb}:color=black:t=fill`];
    },
    css: (p, I, lt, { W, H }) => ({ filter: `contrast(${mix(1, 1.05, I)}) hue-rotate(${-8 * p.tint * I}deg)`, layers: [{ type: 'bars', h: Math.max(0, (1 - (W / H) / 2.39) / 2) * p.bars, o: I }] }) },
  { id: 'bleach', label: 'Bleach bypass', group: 'cinema', params: [],
    ff: () => ['eq=saturation=0.45:contrast=1.35:gamma=0.95'],
    css: (p, I) => ({ filter: `saturate(${mix(1, 0.45, I)}) contrast(${mix(1, 1.35, I)})` }) },
  { id: 'noir', label: 'Noir', group: 'cinema', params: [P('vignette', 'Vinheta', 0.7)],
    ff: (p) => ['hue=s=0', 'eq=contrast=1.45:brightness=-0.04', p.vignette > 0 && `vignette=angle=${r3(0.2 + p.vignette)}`],
    css: (p, I) => ({ filter: `grayscale(${I}) contrast(${mix(1, 1.45, I)}) brightness(${mix(1, 0.94, I)})`, layers: [{ type: 'vignette', o: p.vignette * I }] }) },

  // ---------- cor ----------
  { id: 'tealorange', label: 'Azul e laranja', group: 'color', params: [P('force', 'Força', 0.7)],
    ff: (p) => [`colorbalance=rs=${r3(-0.1 * p.force)}:bs=${r3(0.12 * p.force)}:rh=${r3(0.1 * p.force)}:bh=${r3(-0.1 * p.force)}`, 'eq=saturation=1.1'],
    css: (p, I) => ({ filter: `saturate(${mix(1, 1.15, I)}) sepia(${0.18 * p.force * I}) hue-rotate(${-6 * p.force * I}deg) contrast(${mix(1, 1.05, I)})` }) },
  { id: 'warm', label: 'Quente', group: 'color', params: [P('force', 'Força', 0.6)],
    ff: (p) => [`colortemperature=temperature=${Math.round(6500 - 2500 * p.force)}`, 'eq=saturation=1.05'],
    css: (p, I) => ({ filter: `sepia(${0.3 * p.force * I}) saturate(${mix(1, 1.1, I)})` }) },
  { id: 'cold', label: 'Frio', group: 'color', params: [P('force', 'Força', 0.6)],
    ff: (p) => [`colortemperature=temperature=${Math.round(6500 + 5000 * p.force)}`],
    css: (p, I) => ({ filter: `hue-rotate(${-12 * p.force * I}deg) saturate(${mix(1, 0.9, I)}) brightness(${mix(1, 1.02, I)})` }) },
  { id: 'vivid', label: 'Vívido', group: 'color', params: [P('force', 'Força', 0.6)],
    ff: (p) => [`eq=saturation=${r3(1 + 0.8 * p.force)}:contrast=${r3(1 + 0.12 * p.force)}`, 'unsharp=5:5:0.5'],
    css: (p, I) => ({ filter: `saturate(${mix(1, 1 + 0.8 * p.force, I)}) contrast(${mix(1, 1 + 0.12 * p.force, I)})` }) },
  { id: 'bw', label: 'Preto e branco', group: 'color', params: [P('contrast', 'Contraste', 0.4)],
    ff: (p) => ['hue=s=0', `eq=contrast=${r3(1 + 0.6 * p.contrast)}`],
    css: (p, I) => ({ filter: `grayscale(${I}) contrast(${mix(1, 1 + 0.6 * p.contrast, I)})` }) },
  { id: 'sepia', label: 'Sépia', group: 'color', params: [],
    ff: () => ['colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131'],
    css: (p, I) => ({ filter: `sepia(${I})` }) },

  // ---------- retro ----------
  { id: 'vhs', label: 'VHS', group: 'retro', params: [P('noise', 'Ruído', 0.5), P('shift', 'Desvio de cor', 0.5)],
    ff: (p, { W }) => { const s = px(W, 2 + 6 * p.shift); return [`rgbashift=rh=-${s}:bh=${s}`, 'eq=saturation=1.25:contrast=0.95:brightness=0.02', 'boxblur=1:1',
      p.noise > 0 && `noise=alls=${Math.round(10 + 30 * p.noise)}:allf=t`, `drawgrid=w=iw:h=4:t=1:color=black@${r3(0.25)}`]; },
    css: (p, I) => ({ filter: `saturate(${mix(1, 1.25, I)}) contrast(${mix(1, 0.95, I)})`, svg: { type: 'rgb', dx: (2 + 6 * p.shift) * I, dy: 0 }, layers: [{ type: 'lines', o: 0.25 * I }, { type: 'grain', o: (0.2 + 0.6 * p.noise) * I }] }) },
  { id: 'super8', label: 'Super 8', group: 'retro', params: [P('grain', 'Grão', 0.6), P('shake', 'Tremor', 0.4)],
    ff: (p, { W, H, T }) => { const m = px(W, 2 + 6 * p.shake); return ['colortemperature=temperature=4800', 'eq=saturation=0.85:contrast=1.1', `noise=alls=${Math.round(15 + 35 * p.grain)}:allf=t`, 'vignette=angle=0.9',
      p.shake > 0 && `crop=w=iw-${2 * m}:h=ih-${2 * m}:x='${m}+${m}*sin(${T}*23)':y='${m}+${m}*cos(${T}*17)'`, p.shake > 0 && `scale=${W}:${H}`]; },
    css: (p, I, lt) => ({ filter: `sepia(${0.3 * I}) saturate(${mix(1, 0.85, I)}) contrast(${mix(1, 1.1, I)})`, layers: [{ type: 'grain', o: (0.3 + 0.6 * p.grain) * I }, { type: 'vignette', o: 0.75 * I }], shift: { x: 0.004 * p.shake * Math.sin(lt * 23) * I, y: 0.004 * p.shake * Math.cos(lt * 17) * I } }) },
  { id: 'vintage', label: 'Vintage', group: 'retro', params: [P('vignette', 'Vinheta', 0.5)],
    ff: (p) => ['curves=preset=vintage', p.vignette > 0 && `vignette=angle=${r3(0.15 + p.vignette)}`],
    css: (p, I) => ({ filter: `sepia(${0.35 * I}) contrast(${mix(1, 0.92, I)}) brightness(${mix(1, 1.04, I)}) saturate(${mix(1, 0.85, I)})`, layers: [{ type: 'vignette', o: p.vignette * I }] }) },

  // ---------- distorção ----------
  { id: 'glitch', label: 'Glitch', group: 'distort', params: [P('force', 'Força', 0.6), P('rate', 'Frequência', 0.5)],
    ff: (p, { W, T }) => { const s = px(W, 6 + 24 * p.force), f = r3(1 + 4 * p.rate), on = `'lt(mod(${T}*${f},1),0.18)'`;
      return [`rgbashift=rh=-${s}:bv=${Math.round(s / 2)}:bh=${s}:enable=${on}`, `noise=alls=45:allf=t:enable=${on}`, `hue=h=40:enable='lt(mod(${T}*${f}+0.5,1),0.06)'`]; },
    css: (p, I, lt) => { const on = (lt * (1 + 4 * p.rate)) % 1 < 0.18; return on ? { svg: { type: 'rgb', dx: (6 + 24 * p.force) * I, dy: (3 + 12 * p.force) * I }, layers: [{ type: 'grain', o: 0.6 * I }] } : {}; } },
  { id: 'rgbsplit', label: 'Separação RGB', group: 'distort', params: [P('shift', 'Desvio', 0.5)],
    ff: (p, { W }) => { const s = px(W, 2 + 18 * p.shift); return [`rgbashift=rh=-${s}:bh=${s}`]; },
    css: (p, I) => ({ svg: { type: 'rgb', dx: (2 + 18 * p.shift) * I, dy: 0 } }) },
  { id: 'prism', label: 'Prisma', group: 'distort', params: [P('shift', 'Desvio', 0.5)],
    ff: (p, { W }) => { const s = px(W, 3 + 14 * p.shift); return [`rgbashift=rh=-${s}:rv=${Math.round(s / 2)}:bh=${s}:bv=-${Math.round(s / 2)}`, 'eq=saturation=1.3']; },
    css: (p, I) => ({ filter: `saturate(${mix(1, 1.3, I)})`, svg: { type: 'rgb', dx: (3 + 14 * p.shift) * I, dy: (1.5 + 7 * p.shift) * I } }) },
  { id: 'pixelate', label: 'Píxeis', group: 'distort', approx: true, params: [P('size', 'Tamanho', 0.3)],
    ff: (p, { W }) => { const s = px(W, 4 + 44 * p.size); return [`pixelize=w=${s}:h=${s}`]; },
    css: (p, I) => ({ svg: { type: 'pixel', size: (4 + 44 * p.size) * I } }) },
  { id: 'negative', label: 'Negativo', group: 'distort', params: [],
    ff: () => ['negate'],
    css: (p, I) => ({ filter: `invert(${I})` }) },

  // ---------- luz ----------
  { id: 'glow', label: 'Brilho', group: 'light', params: [P('radius', 'Raio', 0.5)],
    ff: (p, { W }) => ({ lines: (i, o, u) => [`[${i}]split[${u}a][${u}b]`, `[${u}b]gblur=sigma=${px(W, 6 + 24 * p.radius)}[${u}c]`, `[${u}a][${u}c]blend=all_mode=screen:all_opacity=0.65[${o}]`] }),
    css: (p, I) => ({ svg: { type: 'glow', blur: (6 + 24 * p.radius) * 0.5, mode: 'screen', k: 0.65 * I } }) },
  { id: 'dreamy', label: 'Sonho', group: 'light', params: [P('blur', 'Difusão', 0.5)],
    ff: (p, { W }) => ({ lines: (i, o, u) => [`[${i}]eq=brightness=0.04:saturation=1.1,split[${u}a][${u}b]`, `[${u}b]gblur=sigma=${px(W, 4 + 16 * p.blur)}[${u}c]`, `[${u}a][${u}c]blend=all_mode=softlight:all_opacity=0.7[${o}]`] }),
    css: (p, I) => ({ filter: `brightness(${mix(1, 1.06, I)}) saturate(${mix(1, 1.1, I)})`, svg: { type: 'glow', blur: (4 + 16 * p.blur) * 0.5, mode: 'soft-light', k: 0.7 * I } }) },
  { id: 'leak', label: 'Fugas de luz', group: 'light', params: [P('speed', 'Movimento', 0.5)],
    ff: (p, { W, H, FPS, len, t0 }) => ({ lines: (i, o, u) => [`[${i}]format=gbrp[${u}a]`,
      `gradients=s=${W}x${H}:r=${FPS}:d=${r3(len + 0.1)}:c0=0xff7a00:c1=0xff2d6f:c2=0x000000:c3=0x000000:nb_colors=4:speed=${r3(0.002 + 0.02 * p.speed)}:type=2,setpts=PTS+${r3(t0)}/TB,format=gbrp[${u}g]`,
      `[${u}a][${u}g]blend=all_mode=screen:all_opacity=0.6:shortest=1,format=yuv420p[${o}]`] }),
    css: (p, I, lt) => ({ layers: [{ type: 'leak', o: 0.6 * I, a: lt * (20 + 200 * p.speed) }] }) },
  { id: 'fog', label: 'Neblina', group: 'light', params: [P('density', 'Densidade', 0.5)],
    ff: (p, { W, H, FPS, len, t0 }) => ({ lines: (i, o, u) => [`[${i}]format=gbrp[${u}a]`,
      `perlin=s=160x${Math.max(2, Math.round(160 * H / W / 2) * 2)}:r=${FPS}:octaves=4:persistence=0.6:xscale=0.12:yscale=0.2:tscale=0.25,trim=duration=${r3(len + 0.1)},setpts=PTS+${r3(t0)}/TB,eq=contrast=3:brightness=-0.12,scale=${W}:${H}:flags=bicubic,format=gbrp[${u}n]`,
      `[${u}a][${u}n]blend=all_mode=screen:all_opacity=${r3(0.3 + 0.6 * p.density)}:shortest=1,format=yuv420p[${o}]`] }),
    css: (p, I, lt) => ({ filter: `contrast(${mix(1, 0.85, I)})`, layers: [{ type: 'fog', o: (0.25 + 0.5 * p.density) * I, a: lt }] }) },

  // ---------- movimento ----------
  { id: 'shake', label: 'Tremer', group: 'motion', params: [P('force', 'Força', 0.5)],
    ff: (p, { W, H, T }) => { const m = px(W, 4 + 20 * p.force); return [`crop=w=iw-${2 * m}:h=ih-${2 * m}:x='${m}+${m}*sin(${T}*37)*cos(${T}*11)':y='${m}+${m}*cos(${T}*29)*sin(${T}*7)'`, `scale=${W}:${H}`]; },
    css: (p, I, lt) => { const m = (4 + 20 * p.force) / 1280; return { shift: { x: m * Math.sin(lt * 37) * Math.cos(lt * 11) * I, y: m * Math.cos(lt * 29) * Math.sin(lt * 7) * I * 1.6 } }; } },
  { id: 'drag', label: 'Arrasto', group: 'motion', approx: true, params: [P('frames', 'Rasto', 0.5)],
    ff: (p) => [`tmix=frames=${Math.round(2 + 6 * p.frames)}`],
    css: (p, I) => ({ filter: `blur(${0.6 * p.frames * I}px)` }) },

  // ---------- artístico ----------
  { id: 'sketch', label: 'Esboço', group: 'art', params: [],
    ff: () => ['edgedetect=low=0.08:high=0.2', 'negate', 'format=yuv420p'],
    css: (p, I) => ({ filter: `grayscale(${I})`, svg: { type: 'edges', invert: true, k: I } }) },
  { id: 'cartoon', label: 'Banda desenhada', group: 'art', params: [],
    ff: () => ['edgedetect=mode=colormix:high=0.15', 'eq=saturation=1.4'],
    css: (p, I) => ({ filter: `saturate(${mix(1, 1.4, I)}) contrast(${mix(1, 1.15, I)})`, svg: { type: 'poster', n: 5, k: I } }) },
  { id: 'poster', label: 'Poster', group: 'art', params: [P('levels', 'Cores', 0.4)],
    ff: (p) => { const n = Math.round(8 - 5 * p.levels), s = r3(255 / (n - 1)); const e = `'floor(val/${s}+0.5)*${s}'`; return [`lutrgb=r=${e}:g=${e}:b=${e}`]; },
    css: (p, I) => ({ svg: { type: 'poster', n: Math.round(8 - 5 * p.levels), k: I } }) },

  // ---------- luz (mais) ----------
  { id: 'flare', label: 'Reflexo de lente', group: 'light', params: [P('x', 'Posição X', 0.22), P('y', 'Posição Y', 0.2), P('force', 'Força', 0.5)],
    ff: (p, { W, H, FPS, len, t0 }) => ({ lines: (i, o, u) => {
      const sw = Math.min(W, 960), sh = Math.max(2, Math.round(sw * H / W / 2) * 2);
      const g = discs(flareSpots(p).map(s => ({ x: s.x * sw, y: s.y * sh, r: s.r * sw, col: s.col, a: s.a, edge: 0 })));
      return [`[${i}]format=gbrp[${u}v]`, `color=c=black:s=${sw}x${sh}:r=${FPS}:d=${r3(1 / FPS)},format=gbrp,${g},loop=loop=-1:size=1,trim=duration=${r3(len + 0.2)},setpts=N/${FPS}/TB,scale=${W}:${H},setpts=PTS+${r3(t0)}/TB[${u}f]`,
        `[${u}v][${u}f]blend=all_mode=screen:shortest=1,format=yuv420p[${o}]`];
    } }),
    css: (p, I) => ({ layers: [{ type: 'flare', spots: flareSpots(p), o: I }] }) },

  // ---------- atmosfera ----------
  { id: 'rain', label: 'Chuva', group: 'atmos', params: [P('density', 'Quantidade', 0.5), P('speed', 'Velocidade', 0.5), P('size', 'Tamanho das gotas', 0.5)],
    ...particles('rain', 'eq=brightness=-0.04:saturation=0.85,colortemperature=temperature=7800') },
  { id: 'snow', label: 'Neve', group: 'atmos', params: [P('density', 'Quantidade', 0.5), P('size', 'Tamanho', 0.5), P('speed', 'Velocidade', 0.4)], ...particles('snow') },
  { id: 'dust', label: 'Poeira dourada', group: 'atmos', params: [P('density', 'Quantidade', 0.5), P('size', 'Tamanho', 0.5), P('speed', 'Velocidade', 0.4)], ...particles('dust') },
  { id: 'embers', label: 'Fagulhas', group: 'atmos', params: [P('density', 'Quantidade', 0.5), P('size', 'Tamanho', 0.5), P('speed', 'Velocidade', 0.5)], ...particles('embers') },
  { id: 'bokeh', label: 'Bokeh', group: 'atmos', params: [P('density', 'Quantidade', 0.5), P('size', 'Tamanho', 0.5), P('speed', 'Velocidade', 0.4)], ...particles('bokeh') },

  // ---------- artístico (mais) ----------
  { id: 'paint', label: 'Pintura', group: 'art', approx: true, params: [P('force', 'Pinceladas', 0.5)],
    ff: (p) => [`bilateral=sigmaS=${r3(4 + 12 * p.force)}:sigmaR=0.12`, `bilateral=sigmaS=${r3(3 + 8 * p.force)}:sigmaR=0.1`, 'eq=saturation=1.25:contrast=1.08', 'unsharp=5:5:0.8'],
    css: (p, I) => ({ filter: `saturate(${mix(1, 1.25, I)}) contrast(${mix(1, 1.08, I)}) blur(${0.6 * p.force * I}px)` }) },

  // ---------- profissional ----------
  { id: 'splash', label: 'Cor única', group: 'pro', approx: true, params: [O('hue', 'Cor que fica', HUE_OPTS, 0), P('tol', 'Tolerância', 0.4), P('soft', 'Suavidade', 0.3)],
    ff: (p) => [`colorhold=color=${hueOf(p.hue)[2]}:similarity=${r3(0.08 + 0.4 * p.tol)}:blend=${r3(0.02 + 0.3 * p.soft)}`],
    css: (p, I) => ({ filter: `saturate(${mix(1, 0.35, I)})` }) },
  { id: 'hsl', label: 'Correção seletiva', group: 'pro', approx: true, params: [O('hue', 'Cor a corrigir', HUE_OPTS, 0), P('sat', 'Saturação', 0.7), P('shift', 'Tom', 0.5), P('light', 'Luminosidade', 0.5)],
    ff: (p) => [`huesaturation=hue=${Math.round((p.shift - 0.5) * 120)}:saturation=${r3((p.sat - 0.5) * 2)}:intensity=${r3((p.light - 0.5) * 0.6)}:colors=${hueOf(p.hue)[0]}:strength=1`],
    css: (p, I) => ({ filter: `saturate(${mix(1, 1 + (p.sat - 0.5) * 0.6, I)}) hue-rotate(${(p.shift - 0.5) * 40 * I}deg)` }) },
  { id: 'clarity', label: 'Nitidez e detalhe', group: 'pro', params: [P('force', 'Força', 0.5)],
    ff: (p) => [`unsharp=7:7:${r3(0.4 + 1.6 * p.force)}:5:5:0`, `eq=contrast=${r3(1 + 0.06 * p.force)}`],
    css: (p, I) => ({ filter: `contrast(${mix(1, 1 + 0.12 * p.force, I)})` }) },

  // ---------- redes sociais ----------
  { id: 'flash', label: 'Flash', group: 'social', params: [P('rate', 'Ritmo', 0.5)],
    ff: (p, { T }) => { const per = r3(1.2 - 0.9 * p.rate); return [`eq=brightness='0.6*lt(mod(${T},${per}),0.07)':eval=frame`]; },
    css: (p, I, lt) => { const per = 1.2 - 0.9 * p.rate; return { layers: [{ type: 'flash', o: (lt % per) < 0.07 ? 0.6 * I : 0 }] }; } },
  { id: 'softskin', label: 'Pele suave', group: 'social', params: [P('force', 'Força', 0.5)],
    ff: (p) => [`smartblur=lr=${r3(1 + 3 * p.force)}:ls=${r3(0.4 + 0.5 * p.force)}:lt=8`, 'eq=brightness=0.02'],
    css: (p, I) => ({ filter: `blur(${0.5 * p.force * I}px) brightness(${mix(1, 1.03, I)})` }) },
];

export const EFFECTS = DEFS.map(({ ff, css, ...d }) => d); // só os dados (para a interface)
const BY_ID = new Map(DEFS.map(d => [d.id, d]));
export const effectDef = id => BY_ID.get(id) || null;
export const fxLabel = id => BY_ID.get(id)?.label || id;
export const fxParams = (c) => { const d = BY_ID.get(c.fx); const o = {}; for (const p of d?.params || []) o[p.k] = Math.min(p.max, Math.max(p.min, Number(c.params?.[p.k] ?? p.def))); return o; };
export const fxAmount = c => Math.min(1, Math.max(0, Number(c.amount ?? 1)));
export const newFxClip = (id, start, dur, uid) => {
  const d = BY_ID.get(id); if (!d) return null;
  return { id: uid, fx: id, start, dur, amount: 0.85, params: Object.fromEntries(d.params.map(p => [p.k, p.def])) };
};

// Grafo FFmpeg dos efeitos sobre `acc`. A linha de tempo é dividida em troços onde o conjunto de efeitos ativos não muda;
// cada troço sai de uma única divisão do vídeo, leva os seus efeitos por ordem (cada um misturado com o que tem por baixo
// segundo a intensidade) e volta a ser posto por cima no seu tempo. Assim o custo cresce com o número de efeitos e não
// explode (encadear um split por efeito fica exponencialmente lento a partir de uma dúzia).
export function fxGraphAll(clips, acc, { W, H, FPS, dur }) {
  const fr = v => Math.round(v * FPS) / FPS;
  const anim = c => c.keyframes?.amount?.length > 0;
  const act = clips.filter(c => BY_ID.get(c.fx) && !c.off && (fxAmount(c) > 0 || anim(c)) && c.dur > 0)
    .map(c => ({ c, s: fr(Math.max(0, c.start)), e: fr(Math.min(dur, c.start + c.dur)) })).filter(x => x.e - x.s > 0.5 / FPS);
  if (!act.length) return null;
  const cuts = [...new Set(act.flatMap(x => [x.s, x.e]))].sort((a, b) => a - b), segs = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i], b = cuts[i + 1], on = act.filter(x => x.s <= a + 1e-6 && x.e >= b - 1e-6);
    if (on.length) segs.push({ a, b, on });
  }
  if (!segs.length) return null;
  const lines = [`[${acc}]split=${segs.length + 1}[fxb]${segs.map((_, k) => `[fxs${k}]`).join('')}`], cmds = [];
  let base = 'fxb';
  segs.forEach(({ a, b, on }, k) => {
    let cur = `fxk${k}`;
    lines.push(`[fxs${k}]trim=start=${r3(a)}:end=${r3(b)}[${cur}]`);
    on.forEach(({ c }, j) => {
      const d = BY_ID.get(c.fx), A = anim(c), I = A ? 0.5 : fxAmount(c), u = `fx${k}_${j}`;
      const out = d.ff(fxParams(c), { W, H, FPS, len: b - a, t0: a, cs: c.start, T: `(t-${r3(c.start)})` });
      const src = I < 0.999 ? `${u}s` : cur;
      if (I < 0.999) lines.push(`[${cur}]format=yuv420p,split[${u}m][${u}s]`);
      if (Array.isArray(out)) lines.push(`[${src}]${[...out.filter(Boolean), 'format=yuv420p'].join(',')}[${u}e]`);
      else { lines.push(`[${src}]null[${u}i]`, ...out.lines(`${u}i`, `${u}x`, `${u}_`), `[${u}x]format=yuv420p[${u}e]`); }
      if (A) { // intensidade animada: o blend muda de opacidade por comandos (tempo da linha de tempo)
        const kf = sortKf(c.keyframes.amount), op = t => r3(Math.min(1, Math.max(0, kfValue(kf, t - c.start, 1))));
        let last = op(a); lines.push(`[${u}e][${u}m]blend@fa${k}_${j}=all_mode=normal:all_opacity=${last}[${u}o]`); cur = `${u}o`;
        for (let f = Math.ceil(a * FPS) + 1; f / FPS < b; f++) { const v = op(f / FPS); if (v !== last) { cmds.push(`${r3(f / FPS)} blend@fa${k}_${j} all_opacity ${v};`); last = v; } }
      } else if (I < 0.999) { lines.push(`[${u}e][${u}m]blend=all_mode=normal:all_opacity=${r3(I)}[${u}o]`); cur = `${u}o`; } else cur = `${u}e`;
    });
    lines.push(`[${base}][${cur}]overlay=eof_action=pass:enable='between(t,${r3(a)},${r3(b - 0.5 / FPS)})'[fxo${k}]`);
    base = `fxo${k}`;
  });
  return { lines, out: base, cmds };
}

// visor: o que aplicar no instante `lt` do clip
export function fxStyle(c, lt, dims) {
  const d = BY_ID.get(c.fx); const I = c.keyframes?.amount?.length ? Math.min(1, Math.max(0, kfValue(c.keyframes.amount, lt, 1))) : fxAmount(c);
  if (!d || c.off || I <= 0) return null;
  return d.css(fxParams(c), I, lt, dims) || {};
}
