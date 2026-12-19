// Efeitos visuais (pista «Efeitos»): catálogo, exportação real com amostras sintéticas e aspeto no visor
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { TMP, ff } from './helpers.js';
import { buildComposition, projectDuration } from '../lib/compose.js';
import { probe } from '../lib/pipeline.js';
import { BIN } from '../lib/bin.js';
import { EFFECTS, FX_GROUPS, effectDef, fxStyle, newFxClip } from '../public/js/shared/effects.js';

const W = 320, H = 180;
const px = (file, t, x, y) => {
  const r = spawnSync(BIN.ffmpeg, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=2:2:${Math.min(W - 2, x)}:${Math.min(H - 2, y)}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  return [...r.stdout].slice(0, 3);
};
const near = (got, want, tol = 40) => got.length === 3 && got.every((v, i) => Math.abs(v - want[i]) < tol);
const assets = {};
async function img(id, lavfi) {
  const f = path.join(TMP, `fx-${id}.png`);
  ff(['-f', 'lavfi', '-i', lavfi, '-frames:v', '1', f]);
  assets[id] = { id, kind: 'image', path: f, info: await probe(f) };
}
async function exportP(P, name) {
  const out = path.join(TMP, `${name}.mp4`);
  const c = await buildComposition(P, id => assets[id], { out, cacheDir: path.join(TMP, 'cache-fx') });
  const r = spawnSync(BIN.ffmpeg, ['-y', '-v', 'error', ...c.args], { encoding: 'utf8' });
  assert.equal(r.status, 0, `${name}: ${r.stderr}\n${fs.readFileSync(c.filterFile, 'utf8').slice(0, 3000)}`);
  return out;
}
const fxClip = (fx, start, dur, extra = {}) => ({ ...newFxClip(fx, start, dur, `x-${fx}-${start}`), ...extra });
const proj = (fxClips, more = []) => ({ id: 'p', width: W, height: H, fps: 30, tracks: [
  ...more,
  { id: 'v1', kind: 'video', clips: [{ id: 'c1', assetId: 'red', start: 0, in: 0, out: 3 }] },
  { id: 'f1', kind: 'fx', name: 'Efeitos', clips: fxClips },
] });

test.before(async () => { await img('red', `color=c=red:s=${W}x${H}`); });

test('catálogo: grupos, parâmetros com valores por omissão e aspeto no visor', () => {
  assert.ok(EFFECTS.length >= 25);
  const groups = new Set(FX_GROUPS.map(g => g[0]));
  for (const e of EFFECTS) {
    assert.ok(groups.has(e.group), `${e.id}: grupo ${e.group}`);
    for (const p of e.params) assert.ok(p.def >= p.min && p.def <= p.max, `${e.id}.${p.k}`);
    const c = newFxClip(e.id, 0, 2, 'x');
    assert.equal(c.fx, e.id); assert.equal(Object.keys(c.params).length, e.params.length);
    assert.equal(typeof fxStyle(c, 0.5, { W: 1280, H: 720 }), 'object', e.id);
  }
  assert.equal(effectDef('nao-existe'), null);
});

test('preto e branco só no tempo do efeito; os efeitos não alongam o vídeo', async () => {
  const P = proj([fxClip('bw', 1, 1, { amount: 1, params: { contrast: 0 } }), fxClip('bw', 2.5, 4, { amount: 1, params: { contrast: 0 } })]);
  assert.equal(projectDuration(P), 3);
  const out = await exportP(P, 'fx-bw');
  const d = Number(spawnSync(BIN.ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { encoding: 'utf8' }).stdout);
  assert.ok(Math.abs(d - 3) < 0.1, `duração ${d}`);
  assert.ok(near(px(out, 0.5, 100, 90), [255, 0, 0]), 'antes do efeito: vermelho');
  const g = px(out, 1.5, 100, 90); assert.ok(Math.max(...g) - Math.min(...g) < 12 && g[0] > 40 && g[0] < 120, `durante: cinzento ${g}`);
  assert.ok(near(px(out, 2.2, 100, 90), [255, 0, 0]), 'depois do efeito: vermelho');
});

test('intensidade mistura com o original; efeito desligado não muda nada', async () => {
  const half = await exportP(proj([fxClip('negative', 0, 3, { amount: 0.5 })]), 'fx-half');
  const v = px(half, 1, 100, 90); assert.ok(v[0] > 100 && v[0] < 160 && v[1] > 100 && v[1] < 160, `meio negativo ${v}`);
  const off = await exportP(proj([fxClip('negative', 0, 3, { amount: 1, off: true })]), 'fx-off');
  assert.ok(near(px(off, 1, 100, 90), [255, 0, 0]), 'desligado');
  const full = await exportP(proj([fxClip('negative', 0, 3, { amount: 1 })]), 'fx-full');
  assert.ok(near(px(full, 1, 100, 90), [0, 255, 255]), 'negativo inteiro');
});

test('os textos ficam por cima do efeito, sem efeito', async () => {
  const text = { id: 't1', kind: 'text', clips: [{ id: 'tx', start: 0, dur: 3, text: '█████', style: { size: 160, weight: 'black', color: '#FF0000', shadow: false }, pos: { x: 0.5, y: 0.5 }, anim: 'none' }] };
  const P = proj([fxClip('negative', 0, 3, { amount: 1 })], [text]);
  P.tracks.push(P.tracks.shift()); // a pista de texto no fim, como no editor
  const out = await exportP(P, 'fx-text');
  assert.ok(near(px(out, 1, 160, 90), [255, 0, 0], 60), `texto vermelho ${px(out, 1, 160, 90)}`);
  assert.ok(near(px(out, 1, 4, 4), [0, 255, 255]), 'fundo com o efeito');
});

test('todos os efeitos exportam em sequência, sobrepostos', async () => {
  const cs = EFFECTS.map((e, i) => fxClip(e.id, (i * 0.1) % 2.6, 0.4));
  const out = await exportP(proj(cs), 'fx-all');
  assert.ok(fs.statSync(out).size > 1000);
});
