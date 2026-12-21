// Montagem automática pela fala e servidor MCP (com amostras sintéticas e uma transcrição conhecida)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { TMP, ff, speechLike } from './helpers.js';
import { planAutoEdit, restartRanges, retakeRanges, fillerRanges, checkCuts, applyCuts, MICRO_FADE } from '../public/js/shared/autoedit.js';

// palavras com tempos regulares; `gapAfter` acrescenta pausas
const W = (txt, { step = 0.4, len = 0.32, gapAfter = {} } = {}) => { let s = 0.2; return txt.split(' ').map((w, i) => { const o = { w, s: +s.toFixed(3), e: +(s + len).toFixed(3) }; s += step + (gapAfter[i] || 0); return o; }); };

test('muletas, arranques falhados e tomadas repetidas', () => {
  const w = W('Olá hum eu eu queria mostrar o produto. Eu queria mostrar o produto novo hoje.', { gapAfter: { 7: 1.2 } });
  assert.deepEqual(fillerRanges(w).map(r => r.text), ['hum']);
  assert.deepEqual(restartRanges(w).map(r => r.text), ['eu']);
  const rt = retakeRanges(w); assert.equal(rt.length, 1); assert.match(rt[0].text, /^eu queria mostrar o produto\.$/);
  const plan = planAutoEdit(w, { pauses: false });
  // fica: «Olá» + a segunda versão da frase
  const kept = w.filter(x => !plan.ranges.some(r => x.s >= r.s - 0.03 && x.e <= r.e + 0.08)).map(x => x.w).join(' ');
  assert.equal(kept, 'Olá Eu queria mostrar o produto novo hoje.');
  assert.deepEqual(plan.issues, []);
});

test('palavras-muleta só quando soltas; repetições legítimas ficam', () => {
  const w = W('é tipo um carro, tipo, muito rápido');
  assert.equal(fillerRanges(w, { soft: true }).filter(r => r.text === 'tipo,').length, 1);
  assert.equal(fillerRanges(w).length, 0);
  assert.equal(restartRanges(W('muito muito obrigado')).length, 1);
  assert.equal(restartRanges(W('eu vi o o carro', { gapAfter: { 2: 2 } })).length, 0, 'longe demais para ser arranque');
});

test('pausas deixam respiração e a verificação apanha cortes a meio de palavra', () => {
  const w = W('um dois três', { gapAfter: { 0: 2 } });
  const p = planAutoEdit(w, { duration: 6 });
  assert.ok(p.ranges.length >= 2);
  assert.ok(p.ranges.every(r => !w.some(x => x.s < r.s && x.e > r.s + 0.04)));
  assert.equal(checkCuts(w, [{ s: w[1].s + 0.1, e: w[1].e + 0.5 }]).length, 1);
});

test('cortar fecha o espaço e põe micro-fades no som', () => {
  const P = { tracks: [{ id: 'v', kind: 'video', clips: [{ id: 'a', assetId: 'x', start: 0, in: 0, out: 10 }] }, { id: 'f', kind: 'fx', clips: [{ id: 'fx', fx: 'bw', start: 6, dur: 2 }] }], markers: [{ t: 9 }] };
  applyCuts(P, [{ s: 2, e: 3 }, { s: 5, e: 5.5 }], { uid: () => 'n' + Math.random() });
  const cs = P.tracks[0].clips.sort((a, b) => a.start - b.start);
  assert.deepEqual(cs.map(c => [c.start, c.in, c.out]), [[0, 0, 2], [2, 3, 5], [4, 5.5, 10]]);
  assert.equal(cs[0].audioFadeOut, MICRO_FADE); assert.equal(cs[1].audioFadeIn, MICRO_FADE); assert.equal(cs[1].audioFadeOut, MICRO_FADE);
  assert.equal(P.tracks[1].clips[0].start, 4.5); assert.equal(P.markers[0].t, 7.5);
});

// ---------- servidor + MCP ----------
const DATA = path.join(TMP, 'data-ae'); fs.mkdirSync(DATA, { recursive: true });
process.env.NULLS_DATA = DATA; process.env.PORT = '0';
let base, asset, mcp;
const api = async (p, { method = 'GET', body } = {}) => {
  const r = await fetch(base + p, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => null); if (!r.ok) throw new Error(`${p}: ${r.status} ${JSON.stringify(j)}`); return j;
};
function startMcp() {
  const p = spawn(process.execPath, [path.resolve('bin/nulls-mcp.mjs')], { env: { ...process.env, NULLS_URL: base, NULLS_DATA: DATA }, stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = ''; const waiting = new Map(); let n = 0;
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); waiting.delete(m.id); } });
  const call = (method, params) => new Promise(res => { const id = ++n; waiting.set(id, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const tool = async (name, args = {}) => { const r = await call('tools/call', { name, arguments: args }); if (r.error) throw new Error(r.error.message); const t = r.result.content[0].text; if (r.result.isError) throw new Error(t); return JSON.parse(t); };
  return { p, call, tool };
}

before(async () => {
  const { ready } = await import('../server.js');
  base = `http://127.0.0.1:${await ready}`;
  const voice = speechLike(path.join(TMP, 'ae-voice.wav'), 10, 3);
  const f = path.join(TMP, 'ae-talk.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25:d=10', '-i', voice, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f]);
  [asset] = await api('/api/assets/import-paths', { method: 'POST', body: { paths: [f] } });
  for (let i = 0; i < 100 && (await api('/api/assets')).some(x => x.status !== 'ready'); i++) await new Promise(r => setTimeout(r, 200));
  // transcrição conhecida: muleta em 1 s, arranque falhado, uma pausa de 2 s
  const words = W('Bom dia hum eu eu vou mostrar isto. Agora a segunda parte.', { step: 0.6, len: 0.45, gapAfter: { 7: 2 } });
  await api(`/api/assets/${asset.id}`, { method: 'PATCH', body: { transcript: { lang: 'pt', words, segments: [{ s: words[0].s, e: words.at(-1).e, text: words.map(w => w.w).join(' ') }] } } });
  mcp = startMcp();
});
after(() => { mcp?.p.kill(); setTimeout(() => process.exit(0), 100); });

test('o servidor escreve a porta em server.json', () => {
  const info = JSON.parse(fs.readFileSync(path.join(DATA, 'server.json'), 'utf8'));
  assert.equal(`http://127.0.0.1:${info.port}`, base); assert.equal(info.pid, process.pid);
});

test('MCP: protocolo e lista de ferramentas', async () => {
  const init = await mcp.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '1' } });
  assert.equal(init.result.serverInfo.name, 'nulls'); assert.ok(init.result.capabilities.tools);
  const { result } = await mcp.call('tools/list', {});
  const names = result.tools.map(t => t.name);
  for (const n of ['import_files', 'transcribe', 'create_project', 'auto_edit', 'add_effect', 'export_project', 'verify_file']) assert.ok(names.includes(n), n);
  assert.ok(result.tools.every(t => t.inputSchema?.type === 'object'));
  const bad = await mcp.call('tools/call', { name: 'nao_existe', arguments: {} }); assert.ok(bad.error);
});

test('MCP: projeto → montagem automática → efeito → exportação medida', async () => {
  const proj = await mcp.tool('create_project', { name: 'Agente', assetIds: [asset.id] });
  assert.ok(Math.abs(proj.duration - 10) < 0.2);
  const plan = await mcp.tool('auto_edit', { projectId: proj.id });
  assert.equal(plan.applied, false); assert.ok(plan.counts.filler >= 1 && plan.counts.restart >= 1 && plan.counts.pause >= 1, JSON.stringify(plan.counts));
  assert.equal((await mcp.tool('get_project', { id: proj.id })).tracks.find(t => t.kind === 'video').clips.length, 1, 'só o plano não muda nada');
  const done = await mcp.tool('auto_edit', { projectId: proj.id, apply: true, grade: 'warm' });
  assert.equal(done.applied, true); assert.deepEqual(done.issues, []);
  assert.ok(Math.abs(done.durationNow - (10 - done.removedSeconds)) < 0.05);
  await mcp.tool('add_effect', { projectId: proj.id, effect: 'vhs', start: 1, dur: 1 });
  await assert.rejects(mcp.tool('add_effect', { projectId: proj.id, effect: 'nao-existe' }), /desconhecido/);
  const ex = await mcp.tool('export_project', { projectId: proj.id });
  assert.equal(ex.status, 'done', ex.error); assert.ok(ex.check.ok);
  assert.ok(Math.abs(ex.check.duration - done.durationNow) < 0.15, `${ex.check.duration} vs ${done.durationNow}`);
  assert.ok(ex.check.audio, 'tem som');
  const P = await api(`/api/projects/${proj.id}`);
  assert.equal(P.tracks.filter(t => t.kind === 'fx').flatMap(t => t.clips).length, 2);
  assert.ok(P.tracks.find(t => t.kind === 'video').clips.some(c => c.audioFadeIn === MICRO_FADE));
});
