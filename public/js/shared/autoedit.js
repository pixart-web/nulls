// Montagem automática a partir da fala: decide o que cortar (muletas, arranques falhados, tomadas repetidas, pausas)
// e verifica os cortes antes de os aplicar. Puro: usado no editor, no servidor (MCP) e nos testes.
// words: [{ w, s, e }] por ordem, em tempo da linha de tempo.

export const PURE_FILLERS = new Set(['hum', 'hmm', 'humm', 'hã', 'ãh', 'ahn', 'éh', 'eh', 'ah', 'uh', 'uhm', 'erm', 'euh', 'mm', 'mmm']);
// também são palavras (pt «um», «em»; en «er» raro): só contam como muleta quando soltas, entre pausas ou vírgulas
const AMBIGUOUS = new Set(['um', 'er']);
const SOFT_FILLERS = new Set(['tipo', 'pronto', 'basicamente', 'like', 'basically', 'literally', 'genre', 'pues']);
export const bare = w => String(w).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const r3 = v => Math.round(v * 1000) / 1000;

export const REASONS = { filler: 'Muleta', restart: 'Arranque falhado', retake: 'Tomada repetida', pause: 'Pausa' };

// Muletas: interjeições sempre; palavras-muleta só quando soltas (entre pausas ou vírgulas)
export function fillerRanges(words, { soft = false } = {}) {
  const out = [];
  words.forEach((w, i) => {
    const b = bare(w.w); if (!b) return;
    const prev = words[i - 1], next = words[i + 1];
    let hit = PURE_FILLERS.has(b);
    if (!hit && (AMBIGUOUS.has(b) || (soft && SOFT_FILLERS.has(b)))) hit = (!prev || w.s - prev.e > 0.25 || /[,.]$/.test(prev.w)) && (!next || next.s - w.e > 0.2 || /,$/.test(w.w));
    if (hit) out.push({ s: w.s, e: next ? Math.min(next.s, w.e + 0.05) : w.e, reason: 'filler', text: w.w });
  });
  return out;
}

// Arranques falhados: «eu eu», «vamos vamos», «é que — é que», palavra cortada («pro- produto»)
export function restartRanges(words) {
  const out = [];
  for (let i = 0; i < words.length - 1; i++) {
    const a = bare(words[i].w);
    if (!a) continue;
    // palavra interrompida: termina em hífen/travessão e a seguinte começa da mesma forma
    if (/[-—–]$/.test(words[i].w.trim()) && bare(words[i + 1].w).startsWith(a.slice(0, Math.max(2, a.length - 1)))) {
      out.push({ s: words[i].s, e: words[i + 1].s, reason: 'restart', text: words[i].w }); continue;
    }
    // repetição de 1 a 3 palavras seguidas
    for (const n of [3, 2, 1]) {
      if (i + 2 * n > words.length) continue;
      const A = words.slice(i, i + n).map(x => bare(x.w)), B = words.slice(i + n, i + 2 * n).map(x => bare(x.w));
      if (A.some(x => !x) || A.join(' ') !== B.join(' ')) continue;
      if (n === 1 && A[0].length < 2 && !PURE_FILLERS.has(A[0])) continue; // «a a» pode ser legítimo só com cuidado
      if (words[i + n].s - words[i + n - 1].e > 1.2) continue; // longe demais: é outra frase
      out.push({ s: words[i].s, e: words[i + n].s, reason: 'restart', text: words.slice(i, i + n).map(x => x.w).join(' ') });
      i += n - 1; break;
    }
  }
  return out;
}

// Tomadas repetidas: duas frases seguidas quase iguais → fica a última (normalmente a boa)
export function sentences(words) {
  const out = []; let cur = [];
  words.forEach((w, i) => { cur.push(w); const next = words[i + 1]; if (/[.!?…]$/.test(w.w) || (next && next.s - w.e > 1.1)) { out.push(cur); cur = []; } });
  if (cur.length) out.push(cur);
  return out;
}
export function retakeRanges(words, { threshold = 0.55 } = {}) {
  const ss = sentences(words), out = [];
  const toks = ws => new Set(ws.map(w => bare(w.w)).filter(x => x.length > 2));
  for (let i = 0; i + 1 < ss.length; i++) {
    const a = toks(ss[i]), b = toks(ss[i + 1]);
    if (a.size < 3 || b.size < 3) continue;
    const sim = [...a].filter(x => b.has(x)).length / Math.min(a.size, b.size);
    if (sim < threshold) continue;
    // é um recomeço se a segunda frase começa como um troço da primeira: corta desde esse troço até ao recomeço
    const A = ss[i].map(w => bare(w.w)), B = ss[i + 1].map(w => bare(w.w)).filter(Boolean), n = Math.min(2, B.length);
    let k = -1;
    for (let j = 0; j + n <= A.length && k < 0; j++) if (A.slice(j, j + n).join(' ') === B.slice(0, n).join(' ')) k = j;
    if (k >= 0) out.push({ s: ss[i][k].s, e: ss[i + 1][0].s, reason: 'retake', text: ss[i].slice(k).map(w => w.w).join(' '), similarity: r3(sim) });
  }
  return out;
}

// Pausas maiores que `gap`, deixando `pad` de respiração de cada lado
export function pauseRanges(words, { gap = 0.7, pad = 0.15, duration } = {}) {
  const out = []; let prev = words.length ? Math.max(0, words[0].s - 0) : 0;
  if (words.length && words[0].s > gap) out.push({ s: 0, e: words[0].s - pad, reason: 'pause' });
  for (let i = 1; i < words.length; i++) {
    prev = Math.max(prev, words[i - 1].e);
    if (words[i].s - prev > gap) out.push({ s: prev + pad, e: words[i].s - pad, reason: 'pause' });
  }
  const last = words.length ? Math.max(...words.map(w => w.e)) : 0;
  if (duration && words.length && duration - last > gap) out.push({ s: last + pad, e: duration, reason: 'pause' });
  return out.filter(r => r.e - r.s > 0.08);
}

// Junta intervalos sobrepostos ou quase encostados, guardando os motivos
export function mergeRanges(list, { join = 0.06 } = {}) {
  const rs = list.filter(r => r.e - r.s > 0.02).map(r => ({ ...r, reasons: r.reasons ? [...r.reasons] : [r.reason] })).sort((a, b) => a.s - b.s);
  const out = [];
  for (const r of rs) {
    const l = out[out.length - 1];
    if (l && r.s <= l.e + join) { l.e = Math.max(l.e, r.e); for (const x of r.reasons) if (!l.reasons.includes(x)) l.reasons.push(x); if (r.text) l.text = [l.text, r.text].filter(Boolean).join(' · '); }
    else out.push({ ...r });
  }
  return out.map(r => ({ ...r, s: r3(r.s), e: r3(r.e) }));
}

// Verificação dos cortes (o equivalente a ver cada fronteira antes de entregar):
// um corte não pode apanhar parte de uma palavra que fica, nem deixar um pedaço de fala com menos de 0,15 s.
export function checkCuts(words, ranges) {
  const issues = [];
  const removed = w => ranges.some(r => w.s >= r.s - 0.03 && w.e <= r.e + 0.08);
  for (const r of ranges) {
    for (const w of words) {
      if (removed(w)) continue;
      const ov = Math.min(w.e, r.e) - Math.max(w.s, r.s);
      if (ov > 0.04) issues.push({ s: r.s, e: r.e, kind: 'word', word: w.w, msg: `O corte em ${r.s.toFixed(2)} s apanha parte de «${w.w}»` });
    }
  }
  const kept = words.filter(w => !removed(w));
  for (let i = 0; i < ranges.length - 1; i++) {
    const a = ranges[i], b = ranges[i + 1], gap = b.s - a.e;
    if (gap > 0 && gap < 0.15 && kept.some(w => w.s >= a.e - 0.02 && w.e <= b.s + 0.02)) issues.push({ s: a.e, e: b.s, kind: 'sliver', msg: `Fica só ${(gap * 1000).toFixed(0)} ms de fala entre dois cortes em ${a.e.toFixed(2)} s` });
  }
  return issues;
}

// Corrige o que a verificação aponta: afasta o corte da palavra que fica; junta cortes separados por um pedaço mínimo
export function fixCuts(words, ranges) {
  let rs = ranges.map(r => ({ ...r }));
  const removed = (w, list) => list.some(r => w.s >= r.s - 0.03 && w.e <= r.e + 0.08);
  for (const r of rs) {
    for (const w of words) {
      if (removed(w, rs)) continue;
      if (w.s < r.s && w.e > r.s) r.s = Math.min(r.e, w.e + 0.01);
      if (w.s < r.e && w.e > r.e) r.e = Math.max(r.s, w.s - 0.01);
    }
  }
  rs = rs.filter(r => r.e - r.s > 0.02);
  return mergeRanges(rs, { join: 0.15 });
}

// Plano completo. opts: { fillers, softFillers, restarts, retakes, pauses, gap, duration }
export function planAutoEdit(words, opts = {}) {
  const o = { fillers: true, softFillers: false, restarts: true, retakes: true, pauses: true, gap: 0.7, ...opts };
  const ws = words.filter(w => w && w.e > w.s).sort((a, b) => a.s - b.s);
  const all = [
    ...(o.fillers ? fillerRanges(ws, { soft: o.softFillers }) : []),
    ...(o.restarts ? restartRanges(ws) : []),
    ...(o.retakes ? retakeRanges(ws) : []),
    ...(o.pauses ? pauseRanges(ws, { gap: o.gap, duration: o.duration }) : []),
  ];
  let ranges = mergeRanges(all);
  let issues = checkCuts(ws, ranges);
  if (issues.length) { ranges = fixCuts(ws, ranges); issues = checkCuts(ws, ranges); }
  const counts = Object.fromEntries(Object.keys(REASONS).map(k => [k, all.filter(r => r.reason === k).length]));
  const removed = r3(ranges.reduce((s, r) => s + r.e - r.s, 0));
  return { ranges, counts, removed, issues };
}

// ---------- aplicar cortes ao projeto (fecha o espaço em todas as pistas desbloqueadas) ----------
const isTimed = t => t.kind === 'text' || t.kind === 'fx';
const clen = c => (c.out - c.in) / (c.speed || 1);
const cend = (t, c) => isTimed(t) ? c.start + c.dur : c.start + clen(c);
export const MICRO_FADE = 0.03; // 30 ms de áudio em cada lado do corte, para não se ouvir um estalo

export function applyCuts(P, ranges, { uid = () => Math.random().toString(36).slice(2, 10), fade = MICRO_FADE } = {}) {
  const rs = ranges.filter(r => r.e - r.s > 0.02).sort((a, b) => b.s - a.s); // do fim para o início
  for (const r of rs) {
    const d = r.e - r.s;
    for (const t of P.tracks) {
      if (t.locked) continue;
      const next = [];
      for (const c of t.clips) {
        if (c.locked) { next.push(c); continue; }
        const ce = cend(t, c);
        if (ce <= r.s) { next.push(c); continue; }
        if (c.start >= r.e) { c.start -= d; next.push(c); continue; }
        if (isTimed(t)) {
          if (c.start < r.s) { const tail = Math.max(0, ce - r.e); c.dur = (r.s - c.start) + tail; next.push(c); }
          else if (ce > r.e) { c.dur = ce - r.e; c.start = r.s; next.push(c); }
          continue;
        }
        const sp = c.speed || 1;
        if (c.start < r.s) next.push({ ...structuredClone(c), out: c.in + (r.s - c.start) * sp, fadeOut: 0, audioFadeOut: fade });
        if (ce > r.e) next.push({ ...structuredClone(c), id: uid(), start: r.s, in: c.in + (r.e - c.start) * sp, transition: null, fadeIn: 0, audioFadeIn: fade });
      }
      t.clips = next.filter(c => isTimed(t) ? c.dur > 0.05 : c.out - c.in > 0.02);
    }
    for (const m of P.markers || []) if (m.t >= r.e) m.t -= d; else if (m.t > r.s) m.t = r.s;
  }
  return P;
}

// Palavras da linha de tempo (mesma regra do editor e da exportação). transcriptOf(assetId) → { words }
export function projectWords(P, transcriptOf) {
  const out = [];
  for (const t of P.tracks) {
    if (isTimed(t) || t.muted || t.role === 'music') continue;
    for (const c of t.clips) {
      if (c.muted || c.freeze) continue;
      const words = transcriptOf(c.assetId)?.words; if (!words) continue;
      const sp = c.speed || 1;
      for (const w of words) if (w.s >= c.in - 0.05 && w.e <= c.out + 0.05) out.push({ w: w.w, s: c.start + (w.s - c.in) / sp, e: c.start + (Math.min(w.e, c.out) - c.in) / sp });
    }
  }
  return out.sort((a, b) => a.s - b.s);
}

// Aspeto final opcional: cor e legendas ao estilo das montagens rápidas (2 palavras, maiúsculas)
export const GRADES = { none: null, warm: { fx: 'cinema35', amount: 0.55 }, punch: { fx: 'vivid', amount: 0.6 }, cold: { fx: 'cold', amount: 0.5 } };
