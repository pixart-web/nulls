// Teste de integração do servidor numa pasta de dados temporária (amostras sintéticas)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { TMP, ff, speechLike } from './helpers.js';

const DATA = path.join(TMP, 'data'); fs.mkdirSync(DATA, { recursive: true });
process.env.NULLS_DATA = DATA; process.env.PORT = '0';
let base;
const api = async (p, { method = 'GET', body } = {}) => {
  const r = await fetch(base + p, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(`${p}: ${r.status} ${JSON.stringify(j)}`); return j;
};
const waitJob = async jid => { for (let i = 0; i < 600; i++) { const j = await api(`/api/jobs/${jid}`); if (['done', 'failed', 'cancelled'].includes(j.status)) return j; await new Promise(r => setTimeout(r, 200)); } throw new Error('tempo esgotado'); };

let A, B, M;
before(async () => {
  const { ready } = await import('../server.js');
  base = `http://127.0.0.1:${await ready}`;
  // dois "ângulos" com o mesmo som desfasado 2,5 s + música
  const voice = speechLike(path.join(TMP, 'mc-voice.wav'), 24, 11);
  const a = path.join(TMP, 'cam-a.mp4'), b = path.join(TMP, 'cam-b.mp4'), m = path.join(TMP, 'beat.wav');
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25:d=20', '-i', voice, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', a]);
  ff(['-f', 'lavfi', '-i', 'smptebars=s=320x180:r=25:d=18', '-ss', '2.5', '-i', voice, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', b]);
  ff(['-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*1000*t)*exp(-60*mod(t,0.5))':d=12:s=44100", m]);
  [A, B, M] = await api('/api/assets/import-paths', { method: 'POST', body: { paths: [a, b, m] } });
  for (let i = 0; i < 100 && (await api('/api/assets')).some(x => x.status !== 'ready'); i++) await new Promise(r => setTimeout(r, 200));
});
after(() => setTimeout(() => process.exit(0), 100));

test('estado mostra versão e modelo de voz', async () => { const s = await api('/api/status'); assert.match(s.version, /^\d+\.\d+\.\d+$/); });
test('sincronização pela forma de onda', async () => { const r = await api('/api/sync', { method: 'POST', body: { refId: A.id, otherId: B.id } }); assert.ok(Math.abs(r.offset - 2.5) < 0.01, `offset ${r.offset}`); });
test('ritmo da música', async () => { const r = await api(`/api/assets/${M.id}/beats`, { method: 'POST' }); assert.ok(Math.abs(r.bpm - 120) < 2); });
test('multicâmara cria projeto com ângulos sincronizados', async () => {
  const j = await waitJob((await api('/api/multicam', { method: 'POST', body: { assetIds: [A.id, B.id] } })).id);
  assert.equal(j.status, 'done', j.error);
  const p = await api(`/api/projects/${j.result.projectId}`);
  assert.equal(p.multicam.angles.length, 2);
  const angB = p.multicam.angles.find(x => x.assetId === B.id), angA = p.multicam.angles.find(x => x.assetId === A.id);
  assert.ok(Math.abs(angB.offset - angA.offset - 2.5) < 0.01, `offsets ${angA.offset} ${angB.offset}`);
  assert.ok(p.tracks.find(t => t.multicam).clips.length >= 1);
});
test('efeitos sonoros: lista e importação', async () => {
  const l = await api('/api/sfx'); assert.ok(l.length >= 15);
  const a = await api('/api/sfx/whoosh/import', { method: 'POST' }); assert.equal(a.kind, 'audio');
});
test('cópias de segurança: criar, listar e restaurar', async () => {
  const { name } = await api('/api/backups', { method: 'POST' });
  assert.ok((await api('/api/backups')).some(b => b.name === name));
  await api('/api/prompter', { method: 'PUT', body: { text: 'depois da cópia' } });
  await api(`/api/backups/${name}/restore`, { method: 'POST' });
  assert.equal((await api('/api/prompter')).text, '');
  assert.ok((await api('/api/assets')).length >= 3);
});
test('pré-visualização renderizada', async () => {
  const ps = await api('/api/projects'); const pid = ps[0].id;
  const r = await api(`/api/projects/${pid}/preview-render`, { method: 'POST' });
  if (!r.ready) { const j = await waitJob(r.jobId); assert.equal(j.status, 'done', j.error); }
  const r2 = await api(`/api/projects/${pid}/preview-render`, { method: 'POST' }); assert.equal(r2.ready, true);
});
