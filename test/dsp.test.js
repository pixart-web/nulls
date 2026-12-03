import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { TMP, ff, speechLike } from './helpers.js';
import { syncOffset, detectBeats, fft } from '../lib/dsp.js';

test('FFT ida e volta devolve o sinal', () => {
  const re = Float64Array.from({ length: 64 }, (_, i) => Math.sin(i) + i % 3), im = new Float64Array(64), orig = re.slice();
  fft(re, im); fft(re, im, true);
  for (let i = 0; i < 64; i++) assert.ok(Math.abs(re[i] - orig[i]) < 1e-9);
});

test('sincronização encontra o desfasamento conhecido', async () => {
  const a = speechLike(path.join(TMP, 'a.wav'), 30);
  const b = path.join(TMP, 'b.wav');
  // B começa 3,217 s depois de A, com outro ganho e algum ruído (como um gravador externo)
  ff(['-ss', '3.217', '-i', a, '-f', 'lavfi', '-i', 'anoisesrc=d=30:c=white:a=0.01', '-filter_complex', '[0]volume=0.6[x];[x][1]amix=inputs=2:duration=first', b]);
  const r = await syncOffset(a, b);
  assert.ok(Math.abs(r.offset - 3.217) < 0.003, `offset ${r.offset}`);
  const r2 = await syncOffset(b, a);
  assert.ok(Math.abs(r2.offset + 3.217) < 0.003, `offset inverso ${r2.offset}`);
});

test('batidas a 120 BPM', async () => {
  const f = path.join(TMP, 'click.wav');
  ff(['-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*1000*t)*exp(-60*mod(t,0.5))':d=20:s=44100", f]);
  const r = await detectBeats(f);
  assert.ok(Math.abs(r.bpm - 120) < 2, `bpm ${r.bpm}`);
  assert.ok(r.beats.length >= 36 && r.beats.length <= 41, `batidas ${r.beats.length}`);
  for (const b of r.beats.slice(2, -2)) { const d = Math.abs(b / 0.5 - Math.round(b / 0.5)) * 0.5; assert.ok(d < 0.035, `batida fora: ${b}`); }
});
