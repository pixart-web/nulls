// Multicâmara: ângulos sincronizados + lista de cortes → clips normais na pista "Programa".
// Partilhado pelo servidor (criação do projeto) e pelo editor (cortes em direto e automáticos).
// P.multicam = { angles: [{ assetId, offset, dur, name }], audioAssetId, cuts: [{ t, angle }], speakerAngles: { [sp]: angle }, wide }
//   offset: instante da linha de tempo onde fica o segundo 0 desse ângulo.

const rid = () => Math.random().toString(16).slice(2, 14).padEnd(12, '0');
export const mcLength = mc => Math.max(0, ...mc.angles.map(a => a.offset + a.dur));
const covers = (a, t0, t1) => a.offset <= t0 + 0.02 && a.offset + a.dur >= t1 - 0.02;

// Reconstrói os clips da pista de programa a partir dos cortes. Se o ângulo escolhido não tiver imagem
// nesse intervalo, usa o primeiro ângulo que tenha.
export function rebuildProgram(P) {
  const mc = P.multicam; if (!mc) return;
  const tr = P.tracks.find(t => t.multicam); if (!tr) return;
  const total = mcLength(mc);
  const cuts = [...(mc.cuts || [])].filter(c => c.t < total).sort((a, b) => a.t - b.t);
  if (!cuts.length || cuts[0].t > 0) cuts.unshift({ t: 0, angle: cuts[0]?.angle ?? 0 });
  const clips = [];
  cuts.forEach((c, i) => {
    const t0 = c.t, t1 = i + 1 < cuts.length ? cuts[i + 1].t : total;
    if (t1 - t0 < 0.04) return;
    // subdivide em zonas onde o ângulo pedido existe / não existe
    let t = t0;
    while (t < t1 - 0.02) {
      let ang = mc.angles[c.angle];
      if (!ang || !covers(ang, t, Math.min(t1, t + 0.05))) ang = mc.angles.find(a => covers(a, t, Math.min(t1, t + 0.05)));
      if (!ang) { t += 0.05; continue; }
      const segEnd = Math.min(t1, ang.offset + ang.dur);
      const prev = clips[clips.length - 1];
      if (prev && prev.assetId === ang.assetId && Math.abs(prev.start + (prev.out - prev.in) - t) < 0.01) prev.out += segEnd - t;
      else clips.push({ id: rid(), assetId: ang.assetId, start: Math.round(t * 1000) / 1000, in: Math.round((t - ang.offset) * 1000) / 1000, out: Math.round((segEnd - ang.offset) * 1000) / 1000, muted: true, mcAngle: mc.angles.indexOf(ang) });
      t = segEnd;
    }
  });
  // mantém as definições de cor/enquadramento por ângulo
  for (const c of clips) { const st = mc.angleStyle?.[c.mcAngle]; if (st) Object.assign(c, structuredClone(st)); }
  tr.clips = clips;
}

// Acrescenta (ou substitui) um corte no instante t
export function addCut(mc, t, angle) {
  mc.cuts = (mc.cuts || []).filter(c => Math.abs(c.t - t) > 0.08);
  mc.cuts.push({ t: Math.round(t * 1000) / 1000, angle });
  mc.cuts.sort((a, b) => a.t - b.t);
  // remove cortes redundantes (mesmo ângulo consecutivo)
  mc.cuts = mc.cuts.filter((c, i, arr) => i === 0 || arr[i - 1].angle !== c.angle);
}

/**
 * Cortes automáticos por quem fala. words: palavras da linha de tempo [{s,e,sp}].
 * speakerAngles: { sp: angleIndex }. wide: ângulo geral (opcional) para planos longos e sobreposições.
 */
export function autoCuts(words, { speakerAngles = {}, wide = null, minShot = 1.6, maxShot = 12, length = Infinity } = {}) {
  const turns = [];
  for (const w of words) {
    if (w.sp == null || !(w.sp in speakerAngles)) continue;
    const last = turns[turns.length - 1];
    if (last && last.sp === w.sp && w.s - last.e < 1.2) last.e = w.e;
    else turns.push({ sp: w.sp, s: w.s, e: w.e });
  }
  const cuts = [];
  const push = (t, angle) => { const l = cuts[cuts.length - 1]; if (l && l.angle === angle) return; if (l && t - l.t < minShot) { l.angle = angle; return; } cuts.push({ t: Math.max(0, Math.round(t * 1000) / 1000), angle }); };
  if (wide != null) push(0, wide);
  for (const tr of turns) {
    if (tr.s >= length) break;
    const ang = speakerAngles[tr.sp];
    const at = Math.max(0, tr.s - 0.25); // corta ligeiramente antes de começar a falar
    push(at, ang);
    if (wide != null && tr.e - tr.s > maxShot) { // plano geral a meio de uma fala longa
      const mid = tr.s + (tr.e - tr.s) / 2;
      push(mid - 1.5, wide); push(mid + 2, ang);
    }
  }
  if (!cuts.length) cuts.push({ t: 0, angle: wide ?? 0 });
  return cuts;
}
