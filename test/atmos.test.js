// Atmosfera e efeitos novos: partículas que se mexem, reflexo de lente, cor única, e o mesmo desenho no visor
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { TMP, ff } from './helpers.js';
import { buildComposition } from '../lib/compose.js';
import { probe } from '../lib/pipeline.js';
import { BIN } from '../lib/bin.js';
import { newFxClip, effectDef, fxStyle } from '../public/js/shared/effects.js';
import { particleLayers, layerOffset, PARTICLE_KINDS } from '../public/js/shared/particles.js';

const W = 320, H = 180;
const assets = {};
const frame = (file, t) => [...spawnSync(BIN.ffmpeg, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']).stdout];
const mean = f => f.reduce((a, b) => a + b, 0) / f.length;
const diff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
async function img(id, lavfi) { const f = path.join(TMP, `at-${id}.png`); ff(['-f', 'lavfi', '-i', `${lavfi}:s=${W}x${H}`, '-frames:v', '1', f]); assets[id] = { id, kind: 'image', path: f, info: await probe(f) }; }
async function exportFx(fx, bg, extra = {}) {
  const P = { id: 'at', width: W, height: H, fps: 25, tracks: [
    { id: 'v', kind: 'video', clips: [{ id: 'c', assetId: bg, start: 0, in: 0, out: 3 }] },
    { id: 'f', kind: 'fx', clips: [{ ...newFxClip(fx, 0, 3, 'x'), amount: 1, ...extra }] }] };
  const out = path.join(TMP, `at-${fx}.mp4`);
  const c = await buildComposition(P, id => assets[id], { out, cacheDir: path.join(TMP, 'cache-at') });
  const r = spawnSync(BIN.ffmpeg, ['-y', '-v', 'error', ...c.args], { encoding: 'utf8' });
  assert.equal(r.status, 0, `${fx}: ${r.stderr}\n${fs.readFileSync(c.filterFile, 'utf8').slice(0, 2000)}`);
  return out;
}
test.before(async () => { await img('black', 'color=c=black'); await img('gray', 'color=c=0x808080'); });

test('partículas: camadas com semente fixa, movimento contínuo e aspeto no visor', () => {
  for (const k of PARTICLE_KINDS) {
    const a = particleLayers(k, { density: 0.5, size: 0.5, speed: 0.5 }, 1280), b = particleLayers(k, { density: 0.5, size: 0.5, speed: 0.5 }, 1280);
    assert.deepEqual(a, b, `${k}: mesma semente, mesmas partículas`);
    assert.ok(a.length >= 2 && a.every(L => L.parts.length > 5));
    const more = particleLayers(k, { density: 1 }, 1280);
    assert.ok(more[0].parts.length > a[0].parts.length, `${k}: densidade`);
    const o1 = layerOffset(a[0], 1), o2 = layerOffset(a[0], 1.04);
    assert.ok(o1.y !== o2.y, `${k}: mexe-se`);
  }
  for (const id of ['rain', 'snow', 'dust', 'embers', 'bokeh', 'flare', 'paint', 'splash', 'hsl', 'clarity']) {
    const d = effectDef(id); assert.ok(d, id);
    assert.equal(typeof fxStyle({ ...newFxClip(id, 0, 2, 'x') }, 0.5, { W: 1280, H: 720 }), 'object', id);
  }
  assert.equal(fxStyle(newFxClip('rain', 0, 2, 'x'), 0.5, { W: 1280, H: 720 }).layers[0].type, 'particles');
});

test('chuva, neve e bokeh aparecem sobre preto e mexem-se', async () => {
  for (const fx of ['rain', 'snow', 'bokeh', 'embers']) {
    const out = await exportFx(fx, 'black');
    const a = frame(out, 1.0), b = frame(out, 1.4);
    assert.ok(mean(a) > 0.4, `${fx}: há partículas (${mean(a).toFixed(2)})`);
    assert.ok(diff(a, b) > 0.5, `${fx}: entre 1,0 s e 1,4 s mudam (${diff(a, b).toFixed(2)})`);
  }
});

test('reflexo de lente: claro na fonte, escuro longe; cor única deixa o cinzento igual', async () => {
  const out = await exportFx('flare', 'black', { params: { x: 0.2, y: 0.2, force: 0.5 } });
  const f = frame(out, 1), at = (x, y) => f[(Math.round(y) * W + Math.round(x)) * 3];
  assert.ok(at(0.2 * W, 0.2 * H) > 200, `fonte: ${at(0.2 * W, 0.2 * H)}`);
  assert.ok(at(0.97 * W, 0.2 * H) < 40, `longe: ${at(0.97 * W, 0.2 * H)}`);
  const sp = await exportFx('splash', 'gray');
  assert.ok(Math.abs(mean(frame(sp, 1)) - 128) < 12, 'cinzento continua cinzento');
});
