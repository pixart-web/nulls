// Transições entre clips e animações de clip: catálogo, exportação real com amostras sintéticas
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { TMP, ff } from './helpers.js';
import { buildComposition } from '../lib/compose.js';
import { probe } from '../lib/pipeline.js';
import { BIN } from '../lib/bin.js';
import { TRANSITIONS, trStyle, trOf } from '../public/js/shared/transitions.js';
import { ANIM_IN, ANIM_OUT, ANIM_LOOP, animAt, animPlan } from '../public/js/shared/animations.js';

const W = 320, H = 180;
const px = (file, t, x, y) => {
  const r = spawnSync(BIN.ffmpeg, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=2:2:${Math.min(W - 2, x)}:${Math.min(H - 2, y)}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  return [...r.stdout].slice(0, 3);
};
const near = (got, want, tol = 45) => got.length === 3 && got.every((v, i) => Math.abs(v - want[i]) < tol);
const assets = {};
async function img(id, lavfi) {
  const f = path.join(TMP, `tr-${id}.png`);
  ff(['-f', 'lavfi', '-i', lavfi, '-frames:v', '1', f]);
  assets[id] = { id, kind: 'image', path: f, info: await probe(f) };
}
async function exportP(P, name) {
  const out = path.join(TMP, `${name}.mp4`);
  const c = await buildComposition(P, id => assets[id], { out, cacheDir: path.join(TMP, 'cache') });
  const r = spawnSync(BIN.ffmpeg, ['-y', '-v', 'error', ...c.args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + '\n' + fs.readFileSync(c.filterFile, 'utf8').slice(0, 4000));
  return out;
}
const proj = clips => ({ id: 'p', width: W, height: H, fps: 30, tracks: [{ id: 'v1', kind: 'video', clips }] });
const clip = (id, assetId, start, dur, extra = {}) => ({ id, assetId, start, in: 0, out: dur, ...extra });

test.before(async () => {
  await img('red', `color=c=red:s=${W}x${H}`);
  await img('blue', `color=c=blue:s=${W}x${H}`);
  await img('green', `color=c=0x00ff00:s=${W}x${H}`);
  await img('yr', `color=c=yellow:s=${W / 2}x${H}[a];color=c=red:s=${W / 2}x${H}[b];[a][b]hstack`);
});

test('catálogo: todas as transições existem no FFmpeg e têm aspeto no visor', () => {
  const help = spawnSync(BIN.ffmpeg, ['-hide_banner', '-h', 'filter=xfade'], { encoding: 'utf8' }).stdout;
  for (const t of TRANSITIONS) if (t.xf) assert.match(help, new RegExp(`\\b${t.xf}\\b`), t.xf);
  assert.ok(TRANSITIONS.length >= 45);
  for (const t of TRANSITIONS) { const s = trStyle(t.id, 1, 'in'); assert.ok(s.o === 1 || s.o === undefined || s.o > 0.99, `${t.id} acaba visível`); }
  assert.equal(trOf({ transition: { type: 'slide', dur: 1 } }).id, 'coverleft', 'nome antigo continua a funcionar');
  assert.ok(ANIM_IN.length >= 15 && ANIM_OUT.length >= 15 && ANIM_LOOP.length >= 6);
  for (const a of ANIM_IN) { const s = animAt({ in: a.id, inDur: 1 }, 1, 5); assert.ok(Math.abs(s.dx) < 1e-3 && Math.abs(s.dy) < 1e-3 && Math.abs(s.s - 1) < 1e-3 && Math.abs(s.r) < 1e-3, `${a.id} acaba no sítio`); }
  for (const a of ANIM_OUT) { const s = animAt({ out: a.id, outDur: 1 }, 4, 5); assert.ok(Math.abs(s.dx) < 1e-3 && Math.abs(s.s - 1) < 1e-3 && s.o > 0.999, `${a.id} começa no sítio`); }
});

test('limpar ←: o clip novo entra pela direita sobre o anterior', async () => {
  const out = await exportP(proj([clip('a', 'red', 0, 2), clip('b', 'blue', 2, 2, { transition: { type: 'wipeleft', dur: 1 } })]), 'tr-wipe');
  assert.ok(Math.abs((await probe(out)).duration - 4) < 0.1);
  assert.ok(near(px(out, 2.3, 300, 90), [0, 0, 255]), `direita azul ${px(out, 2.3, 300, 90)}`);
  assert.ok(near(px(out, 2.3, 20, 90), [255, 0, 0]), `esquerda ainda vermelha ${px(out, 2.3, 20, 90)}`);
  assert.ok(near(px(out, 3.5, 20, 90), [0, 0, 255]));
});

test('empurrar ←: o anterior sai pela esquerda (amarelo|vermelho → só vermelho à esquerda)', async () => {
  const out = await exportP(proj([clip('a', 'yr', 0, 2), clip('b', 'blue', 2, 2, { transition: { type: 'slideleft', dur: 1 } })]), 'tr-push');
  assert.ok(near(px(out, 1.5, 40, 90), [255, 255, 0]), 'antes: amarelo à esquerda');
  assert.ok(near(px(out, 2.5, 40, 90), [255, 0, 0]), `a meio, a metade direita do anterior passou para a esquerda ${px(out, 2.5, 40, 90)}`);
  assert.ok(near(px(out, 2.5, 280, 90), [0, 0, 255]), 'e o novo entra pela direita');
});

test('via preto: o anterior escurece e o novo nasce do preto', async () => {
  const out = await exportP(proj([clip('a', 'red', 0, 2), clip('b', 'blue', 2, 2, { transition: { type: 'fadeblack', dur: 1 } })]), 'tr-black');
  const q1 = px(out, 2.05, 160, 90), mid = px(out, 2.35, 160, 90), q3 = px(out, 2.85, 160, 90);
  assert.ok(q1[0] > 60 && q1[0] < 230 && q1[2] < 50, `início: vermelho a escurecer ${q1}`);
  assert.ok(mid.every(v => v < 50), `depois: preto ${mid}`);
  assert.ok(q3[2] > 60 && q3[0] < 50, `fim: azul a nascer ${q3}`);
});

test('vídeo sem margem no fim: o último fotograma fica por baixo durante a transição', async () => {
  const v = path.join(TMP, 'tr-vermelho.mp4');
  ff(['-f', 'lavfi', '-i', `color=c=red:s=${W}x${H}:r=30:d=2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', v]);
  assets.vred = { id: 'vred', kind: 'video', path: v, info: await probe(v) };
  const out = await exportP(proj([clip('a', 'vred', 0, 2), clip('b', 'blue', 2, 2, { transition: { type: 'dissolve', dur: 1 } })]), 'tr-tail');
  const m = px(out, 2.5, 160, 90);
  assert.ok(m[0] > 80 && m[2] > 80, `mistura vermelho/azul, sem passar pelo preto ${m}`);
});

test('animação de entrada «da esquerda» e saída «desaparecer»', async () => {
  const out = await exportP(proj([clip('a', 'green', 0, 3, { anim: { in: 'slideL', inDur: 1, out: 'fade', outDur: 1 } })]), 'an-slide');
  const A = animAt({ in: 'slideL', inDur: 1 }, 0.2, 3); // borda direita do clip
  const edge = (0.5 + A.dx + 0.5) * W;
  assert.ok(near(px(out, 0.2, Math.max(2, Math.round(edge - 30)), 90), [0, 255, 0]), 'dentro do clip: verde');
  assert.ok(near(px(out, 0.2, Math.min(W - 2, Math.round(edge + 30)), 90), [0, 0, 0]), 'à direita da borda: fundo');
  assert.ok(near(px(out, 1.5, 300, 90), [0, 255, 0]), 'depois da entrada: no sítio');
  const f = px(out, 2.75, 160, 90); assert.ok(f[1] > 30 && f[1] < 150, `a desaparecer ${f}`);
});

test('animações com rotação (vórtice) e contínuas (pulsar) exportam e terminam no sítio', async () => {
  const out = await exportP(proj([clip('a', 'green', 0, 2, { anim: { in: 'vortex', inDur: 1, loop: 'swing' } }), clip('b', 'blue', 2, 2, { anim: { loop: 'pulse' }, transition: { type: 'circleopen', dur: 0.6 } })]), 'an-rot');
  const c = px(out, 0.5, 160, 90); assert.ok(c[1] > 70 && c[1] < 200 && c[0] < 40, `centro do clip a rodar e a aparecer ${c}`);
  assert.ok(near(px(out, 0.5, 3, 3), [0, 0, 0]), 'canto vazio a meio do vórtice');
  assert.ok(near(px(out, 1.6, 160, 90), [0, 255, 0]));
  assert.ok(near(px(out, 3.5, 160, 90), [0, 0, 255]));
  const P = animPlan({ in: 'vortex', inDur: 1, loop: 'swing' }, 2); assert.ok(P.r.length && P.loop.r);
});

test('todas as transições exportam numa sequência de imagens', async () => {
  const ids = ['red', 'blue', 'green'], clips = [];
  TRANSITIONS.forEach((t, i) => clips.push(clip(`c${i}`, ids[i % 3], i * 0.5, 0.5, i ? { transition: { type: t.id, dur: 0.3 } } : {})));
  const out = await exportP(proj(clips), 'tr-todas');
  assert.ok(Math.abs((await probe(out)).duration - TRANSITIONS.length * 0.5) < 0.15);
});

test('escala animada é sempre o último filtro antes da tela (FFmpeg 9.1 recusa tamanhos variáveis no fade)', async () => {
  const P = proj([clip('a', 'green', 0, 2, { keyframes: { scale: [{ t: 0, v: 1 }, { t: 2, v: 1.2 }] }, fadeIn: 0.5, transform: { rotation: 10 } }), clip('b', 'blue', 2, 2, { anim: { in: 'grow', inDur: 1, loop: 'pulse' } })]);
  const out = path.join(TMP, 'an-ordem.mp4');
  const c = await buildComposition(P, id => assets[id], { out, cacheDir: path.join(TMP, 'cache') });
  const g = fs.readFileSync(c.filterFile, 'utf8');
  const chains = g.split(';\n').filter(x => x.includes(':eval=frame:flags=bicubic'));
  assert.equal(chains.length, 2);
  for (const ch of chains) assert.match(ch, /:eval=frame:flags=bicubic\[vc\d+\]$/, ch.slice(-200));
  const r = spawnSync(BIN.ffmpeg, ['-y', '-v', 'error', ...c.args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(near(px(out, 1.5, 160, 90), [0, 255, 0]), 'zoom lento com rotação e fade');
});
