// Fotogramas-chave com curvas: cálculo, divisão de clips e exportação real (posição, rotação, opacidade, intensidade de efeito)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { TMP, ff } from './helpers.js';
import { buildComposition } from '../lib/compose.js';
import { probe } from '../lib/pipeline.js';
import { BIN } from '../lib/bin.js';
import { kfValue, kfLinear, bezier, setKf, removeKf, splitKeyframes, kfTimes } from '../public/js/shared/keyframes.js';
import { newFxClip } from '../public/js/shared/effects.js';

const W = 320, H = 180;
const px = (file, t, x, y) => {
  const r = spawnSync(BIN.ffmpeg, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `format=rgb24,crop=2:2:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  return [...r.stdout].slice(0, 3);
};
const near = (got, want, tol = 40) => got.length === 3 && got.every((v, i) => Math.abs(v - want[i]) < tol);
const assets = {};
async function img(id, lavfi, w, h) {
  const f = path.join(TMP, `kf-${id}.png`);
  ff(['-f', 'lavfi', '-i', `${lavfi}:s=${w}x${h}`, '-frames:v', '1', f]);
  assets[id] = { id, kind: 'image', path: f, info: await probe(f) };
}
async function exportP(P, name) {
  const out = path.join(TMP, `${name}.mp4`);
  const c = await buildComposition(P, id => assets[id], { out, cacheDir: path.join(TMP, 'cache-kf') });
  const r = spawnSync(BIN.ffmpeg, ['-y', '-v', 'error', ...c.args], { encoding: 'utf8' });
  assert.equal(r.status, 0, `${name}: ${r.stderr}\n${fs.readFileSync(c.filterFile, 'utf8').slice(0, 3000)}`);
  return out;
}
test.before(async () => { await img('black', 'color=c=black', W, H); await img('red', 'color=c=red', W, H); await img('white', 'color=c=white', 40, 40); });

test('valores: linear, curvas, manter e bezier; pontos lineares equivalentes', () => {
  const k = [{ t: 0, v: 0 }, { t: 2, v: 10 }];
  assert.equal(kfValue(k, 1, 5), 5);
  assert.equal(kfValue(k, -1, 5), 0); assert.equal(kfValue(k, 9, 5), 10); assert.equal(kfValue([], 1, 7), 7);
  const io = [{ t: 0, v: 0, e: 'inout' }, { t: 2, v: 10 }];
  assert.ok(kfValue(io, 0.4, 0) < 1.5 && Math.abs(kfValue(io, 1, 0) - 5) < 0.01 && kfValue(io, 1.6, 0) > 8.5);
  assert.ok(kfValue([{ t: 0, v: 0, e: 'out' }, { t: 2, v: 10 }], 0.5, 0) > 3.5, 'abrandar no fim: começa rápido');
  assert.ok(kfValue([{ t: 0, v: 0, e: 'in' }, { t: 2, v: 10 }], 0.5, 0) < 1.5, 'acelerar: começa devagar');
  const hold = [{ t: 0, v: 3, e: 'hold' }, { t: 2, v: 9 }];
  assert.equal(kfValue(hold, 1.99, 0), 3); assert.equal(kfValue(hold, 2, 0), 9);
  const ov = bezier(0.3, 1.6, 0.6, 1);
  assert.ok(ov(0.5) > 1, 'bezier com ultrapassagem');
  const lin = kfLinear(io);
  assert.ok(lin.length > 5 && lin[0].t === 0 && lin.at(-1).t === 2);
  for (const t of [0.3, 0.9, 1.5]) { // a aproximação linear fica perto da curva
    const i = lin.findIndex(p => p.t >= t), a = lin[i - 1], b = lin[i], v = a.v + (b.v - a.v) * (t - a.t) / (b.t - a.t);
    assert.ok(Math.abs(v - kfValue(io, t, 0)) < 0.15, `t=${t}`);
  }
  const hl = kfLinear(hold); assert.ok(hl.some(p => p.v === 3 && p.t > 1.99), 'degrau');
});

test('edição de pontos e divisão de clips', () => {
  let k = setKf(null, 1, 0.5); k = setKf(k, 0, 0.2); k = setKf(k, 1.01, 0.8);
  assert.deepEqual(k.map(p => [p.t, p.v]), [[0, 0.2], [1, 0.8]], 'perto de um ponto substitui');
  k = removeKf(k, 0.99); assert.equal(k.length, 1);
  const [L, R] = splitKeyframes({ x: [{ t: 0, v: 0, e: 'inout' }, { t: 4, v: 1 }] }, 1);
  assert.equal(L.x.at(-1).t, 1); assert.equal(R.x[0].t, 0);
  assert.ok(Math.abs(L.x.at(-1).v - R.x[0].v) < 1e-9, 'o corte não salta');
  assert.equal(R.x.at(-1).t, 3); assert.equal(R.x[0].e, 'inout');
  assert.deepEqual(kfTimes({ a: [{ t: 0, v: 1 }, { t: 2, v: 1 }], b: [{ t: 2, v: 0 }] }), [0, 2]);
});

test('exportação: posição com curva, rotação e opacidade animadas', async () => {
  // quadrado branco 40×40 sobre preto: vai da esquerda para a direita e desaparece
  const P = { id: 'kf', width: W, height: H, fps: 25, tracks: [
    { id: 'v0', kind: 'video', clips: [{ id: 'b', assetId: 'black', start: 0, in: 0, out: 3 }] },
    { id: 'v1', kind: 'video', clips: [{ id: 'w', assetId: 'white', start: 0, in: 0, out: 3, fit: 'fit', transform: { scale: 0.22 },
      keyframes: { x: [{ t: 0, v: -0.35, e: 'inout' }, { t: 2, v: 0.35 }], opacity: [{ t: 0, v: 1 }, { t: 2, v: 1 }, { t: 2.6, v: 0 }] } }] },
  ] };
  const out = await exportP(P, 'kf-move');
  const cx = t => Math.round(W / 2 + kfValue(P.tracks[1].clips[0].keyframes.x, t, 0) * W);
  assert.ok(near(px(out, 0.04, cx(0.04), H / 2), [255, 255, 255]), 'início: à esquerda');
  assert.ok(near(px(out, 0.04, W - 40, H / 2), [0, 0, 0]), 'início: direita vazia');
  assert.ok(near(px(out, 1.0, cx(1.0), H / 2), [255, 255, 255]), 'meio');
  assert.ok(near(px(out, 0.5, cx(0.5), H / 2), [255, 255, 255]), 'curva suave: a 0,5 s ainda perto do início');
  assert.ok(near(px(out, 2.0, cx(2.0), H / 2), [255, 255, 255]), 'fim do movimento');
  const mid = px(out, 2.3, cx(2.0), H / 2)[0];
  assert.ok(mid > 70 && mid < 190, `a meio do desaparecer: ${mid}`);
  assert.ok(near(px(out, 2.8, cx(2.0), H / 2), [0, 0, 0]), 'desaparecido');

  const R = { id: 'kr', width: W, height: H, fps: 25, tracks: [
    { id: 'v0', kind: 'video', clips: [{ id: 'b', assetId: 'black', start: 0, in: 0, out: 2 }] },
    { id: 'v1', kind: 'video', clips: [{ id: 'r', assetId: 'red', start: 0, in: 0, out: 2, fit: 'fit', transform: { scale: 0.5 }, keyframes: { rotation: [{ t: 0, v: 0 }, { t: 1, v: 45 }] } }] },
  ] };
  const ro = await exportP(R, 'kf-rot');
  // um retângulo 160×90 ao centro: sem rotação o canto (85,50) está fora; rodado 45° continua fora mas o ponto de cima ao centro entra
  assert.ok(near(px(ro, 0.04, W / 2, H / 2 - 52), [0, 0, 0]), 'sem rotação: acima do retângulo está preto');
  assert.ok(near(px(ro, 1.5, W / 2, H / 2 - 52), [255, 0, 0]), 'rodado 45°: a ponta sobe');
});

test('exportação: intensidade do efeito animada', async () => {
  const fx = { ...newFxClip('bw', 0, 3, 'fx1'), amount: 1, params: { contrast: 0 }, keyframes: { amount: [{ t: 0, v: 0 }, { t: 2, v: 1 }] } };
  const P = { id: 'kfx', width: W, height: H, fps: 25, tracks: [
    { id: 'v1', kind: 'video', clips: [{ id: 'c1', assetId: 'red', start: 0, in: 0, out: 3 }] },
    { id: 'f1', kind: 'fx', clips: [fx] },
  ] };
  const out = await exportP(P, 'kf-fx');
  const sat = t => { const [r, g] = px(out, t, 100, 90); return r - g; };
  const s0 = sat(0.1), s1 = sat(1), s2 = sat(2.5);
  assert.ok(s0 > 180, `começa vermelho: ${s0}`);
  assert.ok(s1 < s0 - 50 && s1 > s2 + 30, `a meio: ${s1}`);
  assert.ok(s2 < 25, `no fim cinzento: ${s2}`);
});
