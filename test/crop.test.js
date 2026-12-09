import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TMP, ff } from './helpers.js';
import { buildComposition } from '../lib/compose.js';
import { probe } from '../lib/pipeline.js';
import { BIN } from '../lib/bin.js';
import { placeSource, resizeBox, fitRatio, halfCrop, boxToCrop, cropToBox, cropSize } from '../public/js/shared/crop.js';

// "navegador": barra vermelha nos 20% de cima, página metade verde, metade azul
const src = path.join(TMP, 'nav.mp4');
ff(['-f', 'lavfi', '-i', 'color=lime:s=640x360:r=25:d=1,drawbox=x=320:y=0:w=320:h=360:c=blue:t=fill,drawbox=x=0:y=0:w=640:h=72:c=red:t=fill', '-c:v', 'libx264', '-crf', '5', '-pix_fmt', 'yuv420p', src]);
const asset = { id: 'v', kind: 'video', path: src, info: await probe(src) };
async function frame(clips, name, size = [640, 360]) {
  const out = path.join(TMP, name);
  const p = { id: 'crop', width: size[0], height: size[1], fps: 25, tracks: clips.map((c, i) => ({ id: 't' + i, kind: 'video', clips: [{ id: name.replace(/\W/g, '') + i, assetId: 'v', start: 0, in: 0, out: 1, ...c }] })) };
  const c = await buildComposition(p, () => asset, { out, cacheDir: path.join(TMP, 'cache') });
  const r = spawnSync(BIN.ffmpeg, ['-y', '-v', 'error', ...c.args], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
  const raw = spawnSync(BIN.ffmpeg, ['-v', 'error', '-ss', '0.4', '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e8 }).stdout;
  return (fx, fy) => { const o = (Math.floor(fy * size[1]) * size[0] + Math.floor(fx * size[0])) * 3, [R, G, B] = raw.subarray(o, o + 3); return R > 130 && G < 110 ? 'red' : G > 130 && B < 110 ? 'green' : B > 130 && G < 110 ? 'blue' : R + G + B < 90 ? 'black' : `${R},${G},${B}`; };
}

test('recortar a barra de cima: preenche o quadro e a barra desaparece', async () => {
  const px = await frame([{ crop: { t: 0.2 } }], 'a.mp4');
  assert.deepEqual([px(0.02, 0.02), px(0.98, 0.02), px(0.02, 0.98), px(0.45, 0.5), px(0.55, 0.5)], ['green', 'blue', 'green', 'green', 'blue']);
});
test('projeto ajustado ao recorte: nada se perde dos lados e não há barras pretas', async () => {
  const size = cropSize(640, 360, { t: 0.2 }); assert.deepEqual(size, [640, 288]);
  const px = await frame([{ crop: { t: 0.2 }, fit: 'fit' }], 'b.mp4', size);
  assert.deepEqual([px(0.01, 0.02), px(0.99, 0.02), px(0.01, 0.98), px(0.99, 0.98)], ['green', 'blue', 'green', 'blue']);
});
test('"Preencher" em tamanho reduzido fica dentro da sua caixa', async () => {
  const px = await frame([{ crop: { t: 0.2, l: 0.5 }, transform: { scale: 0.5 } }], 'c.mp4');
  assert.deepEqual([px(0.5, 0.5), px(0.5, 0.28), px(0.5, 0.2), px(0.5, 0.8), px(0.2, 0.5)], ['blue', 'blue', 'black', 'black', 'black']);
});
test('ecrã dividido: cada clip ocupa exatamente a sua metade', async () => {
  const crop = halfCrop(640, 360, 640, 360); assert.deepEqual(crop, { l: 0.25, t: 0, r: 0.25, b: 0 });
  const px = await frame([{ crop, fit: 'fit', transform: { scale: 1, x: -0.25 } }, { crop, fit: 'fit', transform: { scale: 1, x: 0.25 } }], 'd.mp4');
  assert.deepEqual([px(0.1, 0.6), px(0.4, 0.6), px(0.6, 0.6), px(0.9, 0.6)], ['green', 'blue', 'green', 'blue']);
});
test('visor: a parte recortada cobre o quadro, centrada', () => {
  const crop = { l: 0.1, t: 0.2, r: 0.1, b: 0 }, p = placeSource(1600, 900, 1600, 900, { crop, fit: 'fill' });
  assert.ok(Math.abs(p.x + 0.1 * p.w) < 1e-9 && Math.abs(p.x + 0.9 * p.w - 1) < 1e-9); // 80%×80% → preenche certo
  assert.ok(Math.abs(p.y + 0.2 * p.h) < 1e-9 && Math.abs(p.y + p.h - 1) < 1e-9);
});
test('pegas: respeitam os limites e a proporção', () => {
  const full = { x: 0, y: 0, w: 1, h: 1 };
  assert.deepEqual(resizeBox(full, 'n', 0.5, 0.2), { x: 0, y: 0.2, w: 1, h: 0.8 });
  for (const hd of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) for (const [x, y] of [[-1, -1], [0.3, 0.6], [2, 2]]) for (const rn of [null, 1, 0.3, 2]) {
    const b = resizeBox(fitRatio({ x: 0.2, y: 0.1, w: 0.6, h: 0.7 }, rn), hd, x, y, rn);
    assert.ok(b.x > -1e-9 && b.y > -1e-9 && b.x + b.w < 1 + 1e-9 && b.y + b.h < 1 + 1e-9 && b.w > 0 && b.h > 0, `${hd} ${x},${y} ${rn}: ${JSON.stringify(b)}`);
    if (rn) assert.ok(Math.abs(b.w / b.h - rn) < 1e-6);
  }
  assert.equal(boxToCrop(full), null); assert.deepEqual(cropToBox(null), full);
});
