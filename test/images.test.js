// Acrescentar imagens ao vídeo: entre planos, por cima, logótipo (amostras sintéticas)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { TMP, ff } from './helpers.js';
import { buildComposition } from '../lib/compose.js';
import { probe } from '../lib/pipeline.js';
import { BIN } from '../lib/bin.js';
import { placeImages, cornerTransform } from '../public/js/shared/images.js';

let n = 0; const uid = () => `id${++n}`;
const proj = () => ({
  id: 'p', width: 640, height: 360, fps: 30,
  tracks: [
    { id: 'v1', kind: 'video', clips: [{ id: 'a', assetId: 'vid', start: 0, in: 0, out: 4 }] },
    { id: 'v2', kind: 'video', clips: [] },
    { id: 'tx', kind: 'text', clips: [{ id: 't', text: 'Olá', start: 3, dur: 1 }] },
    { id: 'mu', kind: 'audio', role: 'music', clips: [{ id: 'm', assetId: 'mus', start: 0, in: 0, out: 6 }] },
  ],
});

test('entre planos: divide o vídeo no cursor e empurra o resto, a música não se mexe', () => {
  const P = proj();
  const ids = placeImages(P, ['img1', 'img2'], { t: 2, mode: 'slide', dur: 3 }, uid);
  const v1 = P.tracks[0].clips.sort((a, b) => a.start - b.start);
  assert.deepEqual(v1.map(c => [c.assetId, c.start, c.in, c.out]), [['vid', 0, 0, 2], ['img1', 2, 0, 3], ['img2', 5, 0, 3], ['vid', 8, 2, 4]]);
  assert.equal(P.tracks[2].clips[0].start, 9, 'o texto acompanha o vídeo');
  assert.equal(P.tracks[3].clips[0].start, 0, 'a música fica onde estava');
  assert.equal(ids.length, 2);
});
test('por cima do vídeo: vai para uma pista livre acima, sem mexer no vídeo', () => {
  const P = proj();
  placeImages(P, ['img1'], { t: 1, mode: 'over', dur: 2 }, uid);
  assert.equal(P.tracks[0].clips.length, 1); assert.equal(P.tracks[0].clips[0].out, 4);
  assert.deepEqual(P.tracks[1].clips.map(c => [c.assetId, c.start, c.out]), [['img1', 1, 2]]);
  placeImages(P, ['img2'], { t: 1.5, mode: 'over', dur: 2 }, uid); // V2 ocupado → pista nova
  assert.equal(P.tracks.filter(t => t.kind === 'video').length, 3);
});
test('logótipo: no canto escolhido, até ao fim do vídeo', () => {
  const P = proj();
  const [id] = placeImages(P, ['logo'], { t: 0, mode: 'logo', corner: 'br', toEnd: true }, uid);
  const c = P.tracks[1].clips.find(x => x.id === id);
  assert.equal(c.out, 6, 'dura até ao fim do projeto (música de 6 s)');
  assert.equal(c.fit, 'fit');
  assert.ok(c.transform.x > 0.3 && c.transform.y > 0.3, JSON.stringify(c.transform));
  const tl = cornerTransform('tl', 0.18, 640, 360); assert.ok(tl.x < 0 && tl.y < 0);
});

// exportação real: vídeo azul, logótipo PNG transparente com quadrado vermelho, imagem verde entre planos
const px = (file, t, x, y) => {
  const r = spawnSync(BIN.ffmpeg, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  return [...r.stdout];
};
const near = (got, want, tol = 40) => got.every((v, i) => Math.abs(v - want[i]) < tol);
test('exporta logótipo transparente e imagem entre planos', async () => {
  const vid = path.join(TMP, 'azul.mp4'), logo = path.join(TMP, 'logo.png'), green = path.join(TMP, 'verde.png');
  ff(['-f', 'lavfi', '-i', 'color=c=blue:s=640x360:r=30:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', vid]);
  ff(['-f', 'lavfi', '-i', 'color=c=red@1:s=100x100,format=rgba,pad=200:200:50:50:color=black@0', '-frames:v', '1', logo]);
  ff(['-f', 'lavfi', '-i', 'color=c=0x00ff00:s=640x360', '-frames:v', '1', green]);
  const assets = { vid: { id: 'vid', kind: 'video', path: vid, info: await probe(vid) }, logo: { id: 'logo', kind: 'image', path: logo, info: await probe(logo) }, green: { id: 'green', kind: 'image', path: green, info: await probe(green) } };
  const P = { id: 'p', width: 640, height: 360, fps: 30, tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'a', assetId: 'vid', start: 0, in: 0, out: 4 }] }, { id: 'v2', kind: 'video', clips: [] }] };
  placeImages(P, ['green'], { t: 2, mode: 'slide', dur: 1 }, uid);
  placeImages(P, ['logo'], { t: 0, mode: 'logo', corner: 'tr', toEnd: true }, uid);
  const out = path.join(TMP, 'imagens.mp4');
  const c = await buildComposition(P, id => assets[id], { out, cacheDir: path.join(TMP, 'cache') });
  const r = spawnSync(BIN.ffmpeg, ['-y', '-v', 'error', ...c.args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + '\n' + fs.readFileSync(c.filterFile, 'utf8'));
  assert.ok(Math.abs((await probe(out)).duration - 5) < 0.15, 'o vídeo ficou 1 s mais longo');
  // logótipo: caixa de 0,18 × altura no canto superior direito; centro vermelho, borda transparente (azul por baixo)
  const T = cornerTransform('tr', 0.18, 640, 360), side = 0.18 * 360, cx = 320 + T.x * 640, cy = 180 + T.y * 360;
  assert.ok(near(px(out, 0.5, Math.round(cx), Math.round(cy)), [255, 0, 0]), `centro do logótipo ${px(out, 0.5, Math.round(cx), Math.round(cy))}`);
  assert.ok(near(px(out, 0.5, Math.round(cx - side * 0.4), Math.round(cy - side * 0.4)), [0, 0, 255]), 'a parte transparente mostra o vídeo, não preto');
  assert.ok(near(px(out, 2.5, 100, 250), [0, 255, 0]), 'imagem verde entre planos');
  assert.ok(near(px(out, 3.5, 100, 250), [0, 0, 255]), 'o vídeo continua a seguir');
});
