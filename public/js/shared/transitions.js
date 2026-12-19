// Catálogo de transições entre clips (vídeos e imagens), partilhado pelo visor e pela exportação.
// Na exportação, as que têm `xf` usam o xfade do FFmpeg contra uma cópia transparente do clip:
// o clip novo entra sobre a cauda do anterior. `both` aplica também a saída ao clip anterior
// (empurrar, via preto, íris…). No visor, `trStyle` devolve uma aproximação em CSS.

export const TR_GROUPS = [
  ['fade', 'Fundidos'],
  ['wipe', 'Limpezas'],
  ['slide', 'Empurrar e cobrir'],
  ['shape', 'Formas'],
  ['zoom', 'Zoom e desfocagem'],
];

// gate: o lado que entra só aparece a meio (a 1.ª metade do xfade é preto opaco e taparia a saída do anterior)
const T = (id, label, group, xf, both = false, gate = false) => ({ id, label, group, xf, both, gate });
export const TRANSITIONS = [
  T('dissolve', 'Dissolver', 'fade', null),
  T('black', 'Do preto', 'fade', null),
  T('white', 'Do branco', 'fade', null),
  T('fadeblack', 'Via preto', 'fade', 'fadeblack', true, true),
  T('fadewhite', 'Via branco', 'fade', 'fadewhite', true, true),
  T('fadegrays', 'Via cinzento', 'fade', 'fadegrays'),
  T('grain', 'Granulado', 'fade', 'dissolve'),

  T('wipeleft', 'Limpar ←', 'wipe', 'wipeleft'),
  T('wiperight', 'Limpar →', 'wipe', 'wiperight'),
  T('wipeup', 'Limpar ↑', 'wipe', 'wipeup'),
  T('wipedown', 'Limpar ↓', 'wipe', 'wipedown'),
  T('smoothleft', 'Suave ←', 'wipe', 'smoothleft'),
  T('smoothright', 'Suave →', 'wipe', 'smoothright'),
  T('smoothup', 'Suave ↑', 'wipe', 'smoothup'),
  T('smoothdown', 'Suave ↓', 'wipe', 'smoothdown'),
  T('diagbr', 'Diagonal ↘', 'wipe', 'diagbr'),
  T('diagbl', 'Diagonal ↙', 'wipe', 'diagbl'),
  T('diagtr', 'Diagonal ↗', 'wipe', 'diagtr'),
  T('diagtl', 'Diagonal ↖', 'wipe', 'diagtl'),
  T('hlwind', 'Vento ←', 'wipe', 'hlwind'),
  T('hrwind', 'Vento →', 'wipe', 'hrwind'),
  T('vuwind', 'Vento ↑', 'wipe', 'vuwind'),
  T('vdwind', 'Vento ↓', 'wipe', 'vdwind'),

  T('slideleft', 'Empurrar ←', 'slide', 'slideleft', true),
  T('slideright', 'Empurrar →', 'slide', 'slideright', true),
  T('slideup', 'Empurrar ↑', 'slide', 'slideup', true),
  T('slidedown', 'Empurrar ↓', 'slide', 'slidedown', true),
  T('coverleft', 'Cobrir ←', 'slide', 'coverleft'),
  T('coverright', 'Cobrir →', 'slide', 'coverright'),
  T('coverup', 'Cobrir ↑', 'slide', 'coverup'),
  T('coverdown', 'Cobrir ↓', 'slide', 'coverdown'),

  T('circleopen', 'Círculo a abrir', 'shape', 'circleopen'),
  T('circleclose', 'Círculo a fechar', 'shape', 'circleclose'),
  T('circlecrop', 'Íris', 'shape', 'circlecrop', true, true),
  T('rectcrop', 'Retângulo', 'shape', 'rectcrop', true, true),
  T('vertopen', 'Abrir ao meio ↔', 'shape', 'vertopen'),
  T('vertclose', 'Fechar ao meio ↔', 'shape', 'vertclose'),
  T('horzopen', 'Abrir ao meio ↕', 'shape', 'horzopen'),
  T('horzclose', 'Fechar ao meio ↕', 'shape', 'horzclose'),
  T('radial', 'Relógio', 'shape', 'radial'),
  T('wipetl', 'Canto ↖', 'shape', 'wipetl'),
  T('wipetr', 'Canto ↗', 'shape', 'wipetr'),
  T('wipebl', 'Canto ↙', 'shape', 'wipebl'),
  T('wipebr', 'Canto ↘', 'shape', 'wipebr'),
  T('hlslice', 'Fatias ←', 'shape', 'hlslice'),
  T('hrslice', 'Fatias →', 'shape', 'hrslice'),
  T('vuslice', 'Fatias ↑', 'shape', 'vuslice'),
  T('vdslice', 'Fatias ↓', 'shape', 'vdslice'),

  T('zoom', 'Zoom suave', 'zoom', null),
  T('zoomin', 'Aproximar', 'zoom', 'zoomin', true),
  T('hblur', 'Desfocar', 'zoom', 'hblur'),
  T('pixelize', 'Pixelizar', 'zoom', 'pixelize'),
];
const BY_ID = new Map(TRANSITIONS.map(x => [x.id, x]));
// nomes antigos guardados em projetos
const ALIAS = { slide: 'coverleft' };

// transição de um clip, normalizada: { ...entrada do catálogo, dur } ou null
export function trOf(c) {
  const type = c?.transition?.type; if (!type || type === 'none') return null;
  const def = BY_ID.get(ALIAS[type] || type); if (!def) return null;
  return { ...def, dur: Math.max(0.1, Math.min(3, Number(c.transition.dur) || 0.6)) };
}
// precisa que o clip anterior continue por baixo durante a transição
export const needsTail = d => !!d && !['black', 'white', 'zoom'].includes(d.id);
export const trLabel = type => BY_ID.get(ALIAS[type] || type)?.label || 'Corte seco';
export const randomTransition = (rnd = Math.random) => {
  const pool = TRANSITIONS.filter(x => !['black', 'white'].includes(x.id));
  return pool[Math.floor(rnd() * pool.length)].id;
};

// ---------- visor: aproximação em CSS ----------
// side 'in' = clip que entra; 'out' = cauda do clip anterior (só nas `both`).
// Devolve { o, tx, ty, s, sx, sy, clip, mask, filter } (tx/ty em frações do quadro).
// curvas do xfade «via preto/branco» (FFmpeg): peso do anterior e do novo em função de p
const sstep = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
const viaA = p => sstep(0.8, 1, 1 - p) * (1 - p), viaB = p => (1 - sstep(0.2, 1, 1 - p)) * p;
const pc = v => `${(Math.max(0, Math.min(1, v)) * 100).toFixed(2)}%`;
const lin = (dir, p, soft = 0.2) => `linear-gradient(${dir}, #000 ${pc(p * (1 + soft) - soft)}, transparent ${pc(p * (1 + soft))})`;
export function trStyle(id, p, side = 'in') {
  const S = { o: 1, tx: 0, ty: 0, s: 1, sx: 1, sy: 1, clip: '', mask: '', filter: '' };
  p = Math.max(0, Math.min(1, p)); const q = 1 - p;
  if (side === 'out') {
    switch (id) {
      case 'slideleft': S.tx = -p; break;
      case 'slideright': S.tx = p; break;
      case 'slideup': S.ty = -p; break;
      case 'slidedown': S.ty = p; break;
      case 'circlecrop': if (p < 0.5) S.clip = `circle(${pc((1 - 2 * p) * 0.75)} at 50% 50%)`; else S.o = 0; break;
      case 'rectcrop': if (p < 0.5) S.clip = `inset(${pc(p)} ${pc(p)} ${pc(p)} ${pc(p)})`; else S.o = 0; break;
      case 'fadeblack': S.filter = `brightness(${viaA(p).toFixed(3)})`; break;
      case 'fadewhite': { const k = 1 - viaA(p); S.filter = `contrast(${(1 - k).toFixed(3)}) brightness(${(1 + k).toFixed(3)})`; break; }
      case 'zoomin': S.s = 1 + p; S.o = q; break;
    }
    return S;
  }
  switch (id) {
    case 'dissolve': case 'grain': S.o = p; break;
    case 'black': S.filter = `brightness(${p.toFixed(3)})`; break;
    case 'white': S.filter = `contrast(${p.toFixed(3)}) brightness(${(2 - p).toFixed(3)})`; break;
    case 'fadeblack': if (p < 0.5) S.o = 0; else S.filter = `brightness(${viaB(p).toFixed(3)})`; break;
    case 'fadewhite': if (p < 0.5) S.o = 0; else { const k = 1 - viaB(p); S.filter = `contrast(${(1 - k).toFixed(3)}) brightness(${(1 + k).toFixed(3)})`; } break;
    case 'fadegrays': S.o = p; S.filter = `grayscale(${q.toFixed(3)})`; break;
    case 'wipeleft': case 'hlslice': S.clip = `inset(0 0 0 ${pc(q)})`; break;
    case 'wiperight': case 'hrslice': S.clip = `inset(0 ${pc(q)} 0 0)`; break;
    case 'wipeup': case 'vuslice': S.clip = `inset(${pc(q)} 0 0 0)`; break;
    case 'wipedown': case 'vdslice': S.clip = `inset(0 0 ${pc(q)} 0)`; break;
    case 'smoothleft': case 'hlwind': S.mask = lin('to left', p); break;
    case 'smoothright': case 'hrwind': S.mask = lin('to right', p); break;
    case 'smoothup': case 'vuwind': S.mask = lin('to top', p); break;
    case 'smoothdown': case 'vdwind': S.mask = lin('to bottom', p); break;
    case 'diagbr': S.mask = lin('to bottom right', p); break;
    case 'diagbl': S.mask = lin('to bottom left', p); break;
    case 'diagtr': S.mask = lin('to top right', p); break;
    case 'diagtl': S.mask = lin('to top left', p); break;
    case 'slideleft': case 'coverleft': S.tx = q; break;
    case 'slideright': case 'coverright': S.tx = -q; break;
    case 'slideup': case 'coverup': S.ty = q; break;
    case 'slidedown': case 'coverdown': S.ty = -q; break;
    case 'circleopen': S.mask = `radial-gradient(circle at 50% 50%, #000 ${pc(p * 0.8 - 0.08)}, transparent ${pc(p * 0.8)})`; break;
    case 'circleclose': S.mask = `radial-gradient(circle at 50% 50%, transparent ${pc(q * 0.8 - 0.08)}, #000 ${pc(q * 0.8)})`; break;
    case 'circlecrop': if (p < 0.5) S.o = 0; else S.clip = `circle(${pc((2 * p - 1) * 0.75)} at 50% 50%)`; break;
    case 'rectcrop': if (p < 0.5) S.o = 0; else { const k = 1 - p; S.clip = `inset(${pc(k)} ${pc(k)} ${pc(k)} ${pc(k)})`; } break;
    case 'vertopen': S.clip = `inset(0 ${pc(q / 2)} 0 ${pc(q / 2)})`; break;
    case 'horzopen': S.clip = `inset(${pc(q / 2)} 0 ${pc(q / 2)} 0)`; break;
    case 'vertclose': S.mask = `linear-gradient(to right, #000 ${pc(p / 2)}, transparent ${pc(p / 2)}, transparent ${pc(1 - p / 2)}, #000 ${pc(1 - p / 2)})`; break;
    case 'horzclose': S.mask = `linear-gradient(to bottom, #000 ${pc(p / 2)}, transparent ${pc(p / 2)}, transparent ${pc(1 - p / 2)}, #000 ${pc(1 - p / 2)})`; break;
    case 'radial': S.mask = `conic-gradient(from 0deg at 50% 50%, #000 ${(p * 360).toFixed(1)}deg, transparent ${(p * 360).toFixed(1)}deg)`; break;
    case 'wipetl': { const a = pc(q); S.clip = `polygon(${a} 0, 100% 0, 100% 100%, 0 100%, 0 ${a}, ${a} ${a})`; break; }
    case 'wipetr': { const a = pc(q), b = pc(p); S.clip = `polygon(0 0, ${b} 0, ${b} ${a}, 100% ${a}, 100% 100%, 0 100%)`; break; }
    case 'wipebl': { const a = pc(q), b = pc(p); S.clip = `polygon(0 0, 100% 0, 100% 100%, ${a} 100%, ${a} ${b}, 0 ${b})`; break; }
    case 'wipebr': { const b = pc(p); S.clip = `polygon(0 0, 100% 0, 100% ${b}, ${b} ${b}, ${b} 100%, 0 100%)`; break; }
    case 'zoom': S.s = 1.15 - 0.15 * p; break;
    case 'zoomin': S.o = p; break;
    case 'hblur': S.o = p; S.filter = `blur(${(q * 12).toFixed(1)}px)`; break;
    case 'pixelize': S.o = p; S.filter = `blur(${(q * 6).toFixed(1)}px)`; break;
  }
  return S;
}
