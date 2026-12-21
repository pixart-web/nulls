// Análise de vídeo de referência plano a plano (amostra sintética com 4 planos, um deles com texto)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { TMP, ff, speechLike } from './helpers.js';
import { BIN, isBundled } from '../lib/bin.js';
import { analyzeVideo, toVideoMd, recreateTracks } from '../lib/analyze.js';

const REF = path.join(TMP, 'ref.mp4'), TH = path.join(TMP, 'an-th');
let an;

test.before(async () => {
  fs.mkdirSync(TH, { recursive: true });
  // cartão com texto, desenhado pelo ajudante nativo se existir (é o mesmo motor dos títulos da app)
  const card = path.join(TMP, 'card.png');
  if (isBundled('helper')) {
    spawnSync(BIN.helper, ['text'], { input: JSON.stringify([{ out: path.join(TMP, 'txt.png'), text: 'PROMO DE VERÃO', size: 80, weight: 'black', color: '#FFFFFF', canvasW: 1400, canvasH: 200 }]) });
    ff(['-f', 'lavfi', '-i', 'color=c=0x203040:s=640x360', '-i', path.join(TMP, 'txt.png'), '-filter_complex', '[1]scale=-2:120[t];[0][t]overlay=(W-w)/2:(H-h)/2', '-frames:v', '1', card]);
  } else ff(['-f', 'lavfi', '-i', 'color=c=0x203040:s=640x360', '-frames:v', '1', card]);
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=2', '-f', 'lavfi', '-i', 'smptebars=s=640x360:r=25:d=1.5', '-f', 'lavfi', '-t', '2.5', '-i', 'mandelbrot=s=640x360:r=25',
    '-loop', '1', '-t', '1.5', '-framerate', '25', '-i', card, '-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*800*t)*exp(-40*mod(t,0.5))':d=7.5:s=44100",
    '-filter_complex', '[0]setsar=1[a];[1]setsar=1[b];[2]setsar=1[c];[3]scale=640:360,setsar=1[d];[a][b][c][d]concat=n=4:v=1:a=0,format=yuv420p[v]', '-map', '[v]', '-map', '4:a', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', REF]);
  an = await analyzeVideo(REF, { thumbsDir: TH, thumbPrefix: 't', transcript: { words: [{ w: 'Olá', s: 0.5, e: 0.9 }, { w: 'mundo', s: 4.1, e: 4.5 }] } });
});

test('encontra os cortes e as durações dos planos', () => {
  assert.equal(an.shots.length, 4, JSON.stringify(an.shots.map(s => s.s)));
  const want = [[0, 2], [2, 1.5], [3.5, 2.5], [6, 1.5]];
  an.shots.forEach((s, i) => { assert.ok(Math.abs(s.s - want[i][0]) < 0.1, `início ${i}: ${s.s}`); assert.ok(Math.abs(s.dur - want[i][1]) < 0.1, `duração ${i}: ${s.dur}`); });
  assert.equal(an.summary.shots, 4); assert.ok(Math.abs(an.summary.cutsPerMinute - 24) < 0.5);
  assert.ok(an.shots.every(s => s.thumb && fs.existsSync(path.join(TH, s.thumb))));
});

test('cor, luz, movimento, fala e música', () => {
  const card = an.shots[3];
  assert.ok(card.motion < 1, `cartão parado: ${card.motion}`);
  assert.ok(an.shots[2].motion > 3, `mandelbrot mexe: ${an.shots[2].motion}`);
  assert.ok(card.palette[0].hex.startsWith('#'));
  assert.equal(an.shots[0].speech, 'Olá'); assert.equal(an.shots[2].speech, 'mundo');
  assert.ok(Math.abs(an.summary.music.bpm - 120) <= 2, `bpm ${an.summary.music.bpm}`);
  assert.ok(an.summary.music.cutsOnBeat >= 0.66, `cortes na batida ${an.summary.music.cutsOnBeat}`);
  assert.ok(an.summary.look.effect);
});

test('lê o texto no ecrã', { skip: !isBundled('helper') && 'sem o ajudante nativo' }, () => {
  assert.match(an.shots[3].text.map(t => t.text).join(' '), /PROMO DE VER/i);
  const b = an.shots[3].text[0].box; assert.ok(b[0] > 0.1 && b[0] + b[2] < 0.9 && b[1] > 0.25 && b[1] < 0.6, `caixa ${b}`);
});

test('VIDEO.md e recriar com outros clips', () => {
  const md = toVideoMd(an, 'Referência');
  assert.match(md, /^---\nformat: VIDEO\.md/); assert.match(md, /\| 4 \| 0:06/); assert.match(md, /120 BPM/);
  let n = 0; const uid = () => 'u' + ++n;
  const { tracks, duration } = recreateTracks(an, [{ assetId: 'A', kind: 'video', duration: 10 }, { assetId: 'B', kind: 'image', duration: 0 }], { uid, musicId: 'M', musicDuration: 60 });
  const v = tracks.find(t => t.kind === 'video').clips;
  assert.equal(v.length, 4); assert.ok(Math.abs(duration - 7.5) < 0.05);
  v.forEach((c, i) => assert.ok(Math.abs((c.out - c.in) - an.shots[i].dur) < 0.01));
  assert.deepEqual(v.map(c => c.assetId), ['A', 'B', 'A', 'B']);
  assert.ok(v[2].in >= v[0].out, 'o segundo pedaço do mesmo clip vem depois do primeiro');
  assert.equal(tracks.find(t => t.role === 'music').clips[0].out, duration);
  if (isBundled('helper')) { const tx = tracks.find(t => t.kind === 'text').clips.find(c => /PROMO/.test(c.text)); assert.ok(tx, 'texto do cartão'); assert.ok(Math.abs(tx.start - v[3].start) < 0.01 && Math.abs(tx.pos.x - 0.5) < 0.1); } // o testsrc2 também tem texto (o relógio)
  assert.throws(() => recreateTracks(an, [{ assetId: 'S', kind: 'audio', duration: 9 }], { uid }), /vídeo ou imagem/);
});

test('dissoluções contam como cortes; fala sem batida não é música', async () => {
  // cartão parado → dissolução de 0,5 s → barras paradas → zoom contínuo (não pode dar cortes falsos), com fala por cima
  const f = path.join(TMP, 'dissolve.mp4'), voice = speechLike(path.join(TMP, 'dissolve-voz.wav'), 9, 11);
  ff(['-f', 'lavfi', '-i', 'color=c=0x2050a0:s=640x360:r=25:d=3', '-f', 'lavfi', '-i', 'smptebars=s=640x360:r=25:d=3', '-f', 'lavfi', '-t', '3.5', '-i', 'mandelbrot=s=640x360:r=25', '-i', voice,
    '-filter_complex', '[0]setsar=1,format=yuv420p[a];[1]setsar=1,format=yuv420p[b];[2]setsar=1,format=yuv420p[c];[a][b]xfade=transition=dissolve:duration=0.5:offset=2.5[ab];[ab][c]concat=n=2:v=1:a=0[v]',
    '-map', '[v]', '-map', '3:a', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f]);
  const r = await analyzeVideo(f, { thumbsDir: TH, thumbPrefix: 'd' });
  assert.equal(r.shots.length, 3, JSON.stringify(r.shots.map(s => s.s)));
  assert.ok(Math.abs(r.shots[1].s - 2.75) < 0.3, `a dissolução conta a meio: ${r.shots[1].s}`);
  assert.ok(Math.abs(r.shots[2].s - 5.5) < 0.1, `corte seco: ${r.shots[2].s}`);
  assert.equal(r.summary.music, null, 'fala sem batida regular não é música');
});
