// HDR: LUTs 3D geradas por cálculo (sem dependências) para converter entre PQ (HDR10), HLG e SDR Rec.709.
// Entrada/saída das LUTs: RGB não linear normalizado (0..1). Referência de branco gráfico HDR = 203 nits (BT.2408).
import fs from 'node:fs';
import path from 'node:path';

const M1 = 2610 / 16384, M2 = 2523 / 4096 * 128, C1 = 3424 / 4096, C2 = 2413 / 4096 * 32, C3 = 2392 / 4096 * 32;
const pqToNits = e => { const p = Math.pow(Math.max(e, 0), 1 / M2); return 10000 * Math.pow(Math.max(p - C1, 0) / (C2 - C3 * p), 1 / M1); };
const nitsToPq = l => { const y = Math.pow(Math.max(l, 0) / 10000, M1); return Math.pow((C1 + C2 * y) / (1 + C3 * y), M2); };
const HA = 0.17883277, HB = 1 - 4 * HA, HC = 0.5 - HA * Math.log(4 * HA);
const hlgInvOetf = e => e <= 0.5 ? e * e / 3 : (Math.exp((e - HC) / HA) + HB) / 12;
const hlgOetf = s => s <= 1 / 12 ? Math.sqrt(3 * Math.max(s, 0)) : HA * Math.log(12 * s - HB) + HC;
const HLG_PEAK = 1000, HLG_GAMMA = 1.2, REF_WHITE = 203;
const mul = (m, [r, g, b]) => [m[0][0] * r + m[0][1] * g + m[0][2] * b, m[1][0] * r + m[1][1] * g + m[1][2] * b, m[2][0] * r + m[2][1] * g + m[2][2] * b];
const BT2020_TO_709 = [[1.6605, -0.5876, -0.0728], [-0.1246, 1.1329, -0.0083], [-0.0182, -0.1006, 1.1187]];
const BT709_TO_2020 = [[0.6274, 0.3293, 0.0433], [0.0691, 0.9195, 0.0114], [0.0164, 0.0880, 0.8956]];
const lum2020 = ([r, g, b]) => 0.2627 * r + 0.6780 * g + 0.0593 * b;

// sinal → luz de ecrã em nits (RGB BT.2020)
function decode(rgb, tf) {
  if (tf === 'pq') return rgb.map(pqToNits);
  const s = rgb.map(hlgInvOetf); const ys = lum2020(s); // HLG: OOTF baseada na luminância
  const k = HLG_PEAK * Math.pow(Math.max(ys, 1e-6), HLG_GAMMA - 1);
  return s.map(v => v * k);
}
// luz de ecrã em nits (BT.2020) → sinal
function encode(nits, tf) {
  if (tf === 'pq') return nits.map(nitsToPq);
  const yd = Math.max(lum2020(nits), 1e-6) / HLG_PEAK;
  const k = Math.pow(yd, (1 - HLG_GAMMA) / HLG_GAMMA) / HLG_PEAK; // OOTF inversa
  return nits.map(v => hlgOetf(Math.max(v, 0) * k));
}
// mapeamento de tons sobre o máximo RGB (preserva o tom): linear até ks, depois compressão suave até ao pico
function tonemap(rgbRel, whiteRel, ks = 0.75) {
  const m = Math.max(...rgbRel);
  if (m <= ks) return rgbRel;
  const tw = Math.max(1e-3, (whiteRel - ks) / (1 - ks)), t = (m - ks) / (1 - ks);
  const y = Math.min(1, ks + (1 - ks) * t * (1 + t / (tw * tw)) / (1 + t));
  return rgbRel.map(v => v * y / m);
}
const toSdr = lin => lin.map(v => Math.pow(Math.min(1, Math.max(0, v)), 1 / 2.4));
const fromSdr = e => e.map(v => Math.pow(Math.max(0, v), 2.4));

export function lutFunction(from, to, { peak = 1000 } = {}) {
  // from/to: 'sdr' | 'pq' | 'hlg'
  return rgb => {
    let nits;
    if (from === 'sdr') nits = mul(BT709_TO_2020, fromSdr(rgb)).map(v => v * REF_WHITE);
    else nits = decode(rgb, from);
    if (to === 'sdr') {
      const rel = mul(BT2020_TO_709, nits.map(v => v / REF_WHITE));
      const mn = Math.min(...rel); // fora da gama 709: dessatura até caber
      const adj = mn < 0 ? (() => { const y = 0.2126 * rel[0] + 0.7152 * rel[1] + 0.0722 * rel[2]; const t = y / (y - mn + 1e-9); return rel.map(v => y + (v - y) * Math.min(1, t)); })() : rel;
      return toSdr(tonemap(adj, (from === 'hlg' ? HLG_PEAK : peak) / REF_WHITE));
    }
    return encode(nits, to).map(v => Math.min(1, Math.max(0, v)));
  };
}

export function writeCube(file, fn, size = 33) {
  const lines = [`TITLE "Nulls"`, `LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const o = fn([r / (size - 1), g / (size - 1), b / (size - 1)]);
    lines.push(o.map(v => (Number.isFinite(v) ? v : 0).toFixed(6)).join(' '));
  }
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return file;
}

export const transferOf = info => !info?.hdr ? 'sdr' : info.transfer === 'arib-std-b67' ? 'hlg' : 'pq';
// LUT em cache para a conversão from→to (ou null se não for precisa)
export function hdrLut(cacheDir, from, to) {
  if (from === to) return null;
  fs.mkdirSync(cacheDir, { recursive: true });
  const f = path.join(cacheDir, `hdr-${from}-to-${to}-v2.cube`);
  if (!fs.existsSync(f)) writeCube(f, lutFunction(from, to));
  return f;
}
export const HDR_TAGS = {
  hlg: { trc: 'arib-std-b67', label: 'HDR HLG (Rec.2100)' },
  pq: { trc: 'smpte2084', label: 'HDR10 (PQ, Rec.2100)' },
};
export const _test = { pqToNits, nitsToPq, hlgOetf, hlgInvOetf };
