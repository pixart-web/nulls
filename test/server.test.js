// Teste de integração do servidor numa pasta de dados temporária (amostras sintéticas)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { TMP, ff, speechLike } from './helpers.js';
import { BIN } from '../lib/bin.js';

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

test('exportar usa o projeto do momento do clique, não edições posteriores', async () => {
  const p = await api('/api/projects', { method: 'POST', body: { name: 'Cópia na exportação', width: 320, height: 180, fps: 25 } });
  const vt = p.tracks.find(t => t.kind === 'video');
  vt.clips = [{ id: 'c1', assetId: A.id, start: 0, in: 0, out: 2 }];
  await api(`/api/projects/${p.id}`, { method: 'PUT', body: p });
  // uma exportação longa à frente, para esta ficar na fila enquanto se continua a editar
  const blocker = await api(`/api/projects/${p.id}/export`, { method: 'POST', body: { preset: { codec: 'h264', cover: false, subtitles: false } } });
  const job = await api(`/api/projects/${p.id}/export`, { method: 'POST', body: { preset: { codec: 'h264', cover: false, subtitles: false } } });
  assert.equal(job.status, 'queued');
  assert.ok(job.params.snapshot && fs.existsSync(job.params.snapshot), 'cópia do projeto criada');
  vt.clips[0].out = 6; // editado depois de carregar em Exportar
  await api(`/api/projects/${p.id}`, { method: 'PUT', body: p });
  await waitJob(blocker.id);
  const j = await waitJob(job.id); assert.equal(j.status, 'done', j.error);
  const out = path.join(DATA, 'outputs', j.output);
  const d = Number(spawnSync(BIN.ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { encoding: 'utf8' }).stdout);
  assert.ok(Math.abs(d - 2) < 0.2, `duração ${d}`);
  assert.equal(fs.existsSync(job.params.snapshot), false, 'cópia apagada no fim');
  assert.equal((await api(`/api/projects/${p.id}`)).tracks.find(t => t.kind === 'video').clips[0].out, 6, 'a edição ficou gravada');
});

// Conversor: MP4 → MP3 e outros formatos, pasta de destino e ficheiros que não servem
const streams = f => JSON.parse(spawnSync(BIN.ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', f], { encoding: 'utf8' }).stdout).streams.map(s => s.codec_name);
test('converter MP4 para MP3 e guardar na pasta escolhida com o nome original', async () => {
  const dir = path.join(TMP, 'saida'); fs.mkdirSync(dir, { recursive: true });
  const conv = async () => { const r = await api('/api/convert', { method: 'POST', body: { assetIds: [A.id], preset: 'mp3', saveDir: dir, options: { trim: { s: 0, e: 2 } } } }); const j = await waitJob(r.jobs[0].id); assert.equal(j.status, 'done', j.error); return j; };
  const j1 = await conv(), j2 = await conv();
  assert.equal(j1.savedTo, path.join(dir, 'cam-a.mp3'));
  assert.equal(j2.savedTo, path.join(dir, 'cam-a (2).mp3'), 'não pode apagar o ficheiro anterior');
  assert.deepEqual(streams(j1.savedTo), ['mp3']);
});
test('converter para vários formatos de vídeo e áudio', async () => {
  const want = { 'mov-h264': ['h264', 'aac'], 'mkv-h264': ['h264', 'aac'], avi: ['mpeg4', 'mp3'], wmv: ['wmv2', 'wmav2'], mpeg2: ['mpeg2video', 'mp2'], 'mp3-128': ['mp3'], alac: ['alac'], aiff: ['pcm_s16be'], 'wav-cd': ['pcm_s16le'], opus: ['opus'] };
  for (const [preset, codecs] of Object.entries(want)) {
    const r = await api('/api/convert', { method: 'POST', body: { assetIds: [A.id], preset, options: { trim: { s: 0, e: 1.5 } } } });
    const j = await waitJob(r.jobs[0].id); assert.equal(j.status, 'done', `${preset}: ${j.error}`);
    assert.deepEqual(streams(path.join(DATA, 'outputs', j.output)), codecs, preset);
  }
  const r = await api('/api/convert', { method: 'POST', body: { assetIds: [M.id], preset: 'mp3-192' } }); // WAV → MP3
  assert.equal((await waitJob(r.jobs[0].id)).status, 'done');
});
test('converter recusa o que não faz sentido e diz porquê', async () => {
  const mute = path.join(TMP, 'mudo.mp4'); ff(['-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=25:d=2', '-c:v', 'libx264', mute]);
  const [S] = await api('/api/assets/import-paths', { method: 'POST', body: { paths: [mute] } });
  for (let i = 0; i < 50 && (await api(`/api/assets/${S.id}`)).status !== 'ready'; i++) await new Promise(r => setTimeout(r, 200));
  await assert.rejects(api('/api/convert', { method: 'POST', body: { assetIds: [S.id], preset: 'mp3' } }), /não tem som/);
  await assert.rejects(api('/api/convert', { method: 'POST', body: { assetIds: [M.id], preset: 'mp4-720' } }), /áudio só pode/);
  await assert.rejects(api('/api/convert', { method: 'POST', body: { assetIds: [A.id], preset: 'mp3', saveDir: path.join(TMP, 'nao-existe') } }), /pasta de destino/);
  const r = await api('/api/convert', { method: 'POST', body: { assetIds: [A.id, M.id], preset: 'gif', options: { trim: { s: 0, e: 1 } } } });
  assert.equal(r.jobs.length, 1); assert.equal(r.skipped.length, 1);
  await waitJob(r.jobs[0].id);
});

test('fotografia JPG tem miniatura', async () => {
  const jpg = path.join(TMP, 'foto.jpg'); ff(['-f', 'lavfi', '-i', 'color=c=0x2a6fdb:s=600x400', '-frames:v', '1', jpg]);
  const [I] = await api('/api/assets/import-paths', { method: 'POST', body: { paths: [jpg] } });
  const r = await fetch(`${base}/api/assets/${I.id}/thumb`);
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /jpeg/);
});

// API local: só a própria app e programas deste Mac (CLAUDE-P02-001)
const raw = (p, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const u = new URL(base + p);
  const r = http.request({ host: '127.0.0.1', port: u.port, path: u.pathname, method, headers: { host: u.host, ...headers } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  r.on('error', reject); if (body) r.write(body); r.end();
});
test('API local recusa outros sites, DNS rebinding e mantém a app e a CLI', async () => {
  const own = new URL(base).origin;
  const port = new URL(base).port;
  // pedido de outro site (formulário ou fetch em text/plain, sem preflight)
  assert.equal(await raw('/api/lan', { method: 'PUT', headers: { origin: 'https://exemplo.invalid', 'content-type': 'text/plain' }, body: '{"enabled":true}' }), 403);
  assert.equal(await raw('/api/assets', { headers: { origin: 'null' } }), 403);
  // DNS rebinding: nome de outro domínio a apontar para 127.0.0.1
  assert.equal(await raw('/api/assets', { headers: { host: `atacante.invalid:${port}` } }), 403);
  assert.equal(await raw('/api/assets', { headers: { host: `127.0.0.1:1` } }), 403);
  // browsers modernos: pedidos de outros sites, mesmo GET
  assert.equal(await raw('/api/assets', { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' } }), 403);
  assert.equal(await raw('/api/assets', { headers: { 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'cors' } }), 403);
  assert.equal(await raw('/api/assets', { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } }), 403);
  assert.equal((await api('/api/lan')).enabled, false);
  // a própria app (mesma origem), abrir a app escrevendo o endereço, CLI/fetch do Node e localhost
  assert.equal(await raw('/api/prompter', { method: 'PUT', headers: { origin: own, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: '{"text":"ok"}' }), 200);
  assert.equal(await raw('/', { headers: { 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate' } }), 200);
  assert.equal(await raw('/', { headers: { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' } }), 200);
  assert.equal(await raw('/api/status', { headers: { host: `localhost:${port}` } }), 200);
  assert.ok((await api('/api/status')).version);
});
