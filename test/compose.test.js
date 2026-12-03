import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { TMP, ff, speechLike } from './helpers.js';
import { buildComposition, faceTracks } from '../lib/compose.js';
import { probe } from '../lib/pipeline.js';
import { BIN } from '../lib/bin.js';

const vid = path.join(TMP, 'src.mp4'), voice = speechLike(path.join(TMP, 'voice.wav'), 6), music = path.join(TMP, 'music.wav');
ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=6', '-f', 'lavfi', '-i', 'sine=f=300:d=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vid]);
ff(['-f', 'lavfi', '-i', 'sine=f=500:d=6', music]);
const info = { v: await probe(vid), voice: await probe(voice), music: await probe(music) };
const assets = {
  v: { id: 'v', kind: 'video', path: vid, info: info.v, objTracks: { o1: { samples: Array.from({ length: 30 }, (_, i) => ({ t: i * 0.2, x: 0.1 + i * 0.02, y: 0.3, w: 0.2, h: 0.2 })) } },
    track: { rate: 2, samples: Array.from({ length: 12 }, (_, i) => ({ t: i * 0.5, faces: [{ x: 0.6, y: 0.2, w: 0.15, h: 0.25 }] })) } },
  voice: { id: 'voice', kind: 'audio', path: voice, info: info.voice },
  music: { id: 'music', kind: 'audio', path: music, info: info.music },
};
const getAsset = id => assets[id];
const project = (extra = {}) => ({
  id: 'p', width: 640, height: 360, fps: 30, duckLevel: 'strong',
  tracks: [
    { id: 't1', kind: 'video', clips: [{ id: 'c1', assetId: 'v', start: 0, in: 0, out: 2, speed: 0.5, smooth: true, blur: { faces: true, objects: ['o1'] } }] },
    { id: 't2', kind: 'audio', clips: [{ id: 'c2', assetId: 'voice', start: 0, in: 0, out: 4, audioFx: { studio: true } }] },
    { id: 't3', kind: 'audio', role: 'music', clips: [{ id: 'c3', assetId: 'music', start: 0, in: 0, out: 4 }] },
    { id: 't4', kind: 'text', clips: [{ id: 'x1', text: 'Seta', start: 0.5, dur: 2, anim: 'slideL', follow: { points: [{ t: 0.5, x: 0.2, y: 0.4 }, { t: 1.5, x: 0.6, y: 0.5 }] } }] },
  ], ...extra,
});
const render = async (p, name) => {
  const out = path.join(TMP, name);
  const c = await buildComposition(p, getAsset, { out, cacheDir: path.join(TMP, 'cache') });
  const r = spawnSync(BIN.ffmpeg, ['-y', '-v', 'error', ...c.args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + '\n' + fs.readFileSync(c.filterFile, 'utf8'));
  return out;
};

test('liga deteções de rosto em percursos', () => {
  const tr = faceTracks({ rate: 2, samples: [{ t: 0, faces: [{ x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, { x: 0.7, y: 0.1, w: 0.1, h: 0.1 }] }, { t: 0.5, faces: [{ x: 0.12, y: 0.1, w: 0.1, h: 0.1 }, { x: 0.68, y: 0.1, w: 0.1, h: 0.1 }] }] });
  assert.equal(tr.length, 2); assert.equal(tr[0].length, 2);
});

test('exporta com voz de estúdio, câmara lenta suave, desfocagem, texto a seguir e redução da música', async () => {
  const out = await render(project(), 'sdr.mp4');
  const i = await probe(out);
  assert.ok(Math.abs(i.duration - 4) < 0.15, `duração ${i.duration}`);
  assert.equal(i.hdr, false);
});

test('exporta em HDR HLG (HEVC 10 bits, Rec.2100)', async () => {
  const out = await render(project({ hdr: 'hlg' }), 'hlg.mp4');
  const i = await probe(out);
  assert.equal(i.transfer, 'arib-std-b67'); assert.equal(i.codec, 'hevc'); assert.match(i.pixFmt, /10/);
});

test('LUT HDR: SDR → HLG → SDR preserva tons médios', async () => {
  const { lutFunction } = await import('../lib/hdr.js');
  const up = lutFunction('sdr', 'hlg'), down = lutFunction('hlg', 'sdr'), upPq = lutFunction('sdr', 'pq'), downPq = lutFunction('pq', 'sdr');
  for (const c of [[0.2, 0.2, 0.2], [0.5, 0.3, 0.1], [0.6, 0.6, 0.6], [0.1, 0.4, 0.7]]) {
    const r = down(up(c)), r2 = downPq(upPq(c));
    c.forEach((v, k) => { assert.ok(Math.abs(r[k] - v) < 0.03, `HLG ${c} → ${r}`); assert.ok(Math.abs(r2[k] - v) < 0.03, `PQ ${c} → ${r2}`); });
  }
});
