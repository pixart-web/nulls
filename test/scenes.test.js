// Cenas animadas em HTML: modelos, contrato de tempo, render isolado (sem rede) e transparência por cima do vídeo.
// O render precisa do Electron: sem ele (CI com --ignore-scripts) esses testes são saltados.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { TMP, ff } from './helpers.js';
import { BIN } from '../lib/bin.js';
import { SCENES, SCENE_STYLES, buildSceneHtml, wrapCustomHtml, sceneDefaults } from '../public/js/shared/scenes.js';
import { canRenderScenes } from '../lib/scene-render.js';

const CAN = canRenderScenes();
const skip = CAN ? false : 'sem Electron (instala as dependências com npm install para testar o render)';

// cor de um píxel num instante
function pixel(file, t, x, y) {
  const r = spawnSync(BIN.ffmpeg, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  assert.equal(r.status, 0, String(r.stderr)); return [...r.stdout.subarray(0, 3)];
}
const near = (a, b, tol = 40) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

test('todos os modelos e estilos geram uma página com o contrato de tempo', () => {
  assert.ok(SCENES.length >= 15);
  for (const d of SCENES) for (const st of Object.keys(SCENE_STYLES)) {
    const html = buildSceneHtml(d.id, {}, st, { W: 1280, H: 720 });
    assert.match(html, /window\.__nulls=/, d.id); assert.match(html, /width:1280px;height:720px/);
    assert.ok(d.fields.length && d.dur > 0);
  }
  assert.equal(sceneDefaults('stat').value, 89);
  // texto do utilizador é escapado
  const evil = buildSceneHtml('kinetic', { title: '<img src=x onerror=alert(1)>', sub: '"><script>' }, 'noite');
  assert.ok(!evil.includes('<img src=x') && !evil.includes('"><script>'));
  // marca: as cores dela entram no estilo «marca»
  assert.match(buildSceneHtml('cta', {}, 'marca', { brand: { colors: ['#FFFFFF', '#12AB34'] } }), /--accent:#12AB34/);
  // HTML próprio: ganha o tamanho e o contrato de tempo, com ou sem documento completo
  for (const src of ['<h1>Olá</h1>', '<!doctype html><html><head><title>x</title></head><body><p>a</p></body></html>']) {
    const w = wrapCustomHtml(src, { W: 640, H: 360, transparent: true });
    assert.match(w, /window\.__nulls=/); assert.match(w, /width:640px;height:360px/); assert.match(w, /background:transparent/);
  }
});

// ---------- render pelo servidor e pelo MCP ----------
const DATA = path.join(TMP, 'data-sc'); fs.mkdirSync(DATA, { recursive: true });
process.env.NULLS_DATA = DATA; process.env.PORT = '0';
let base, mcp, spy, hits = 0, spyPort;
function startMcp() {
  const p = spawn(process.execPath, [path.resolve('bin/nulls-mcp.mjs')], { env: { ...process.env, NULLS_URL: base, NULLS_DATA: DATA }, stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = ''; const waiting = new Map(); let n = 0;
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); waiting.delete(m.id); } });
  const call = (method, params) => new Promise(res => { const id = ++n; waiting.set(id, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const tool = async (name, args = {}) => { const r = await call('tools/call', { name, arguments: args }); if (r.error) throw new Error(r.error.message); const t = r.result.content[0].text; if (r.result.isError) throw new Error(t); return JSON.parse(t); };
  return { p, tool };
}
const api = async p => (await fetch(base + p)).json();

before(async () => {
  const { ready } = await import('../server.js');
  base = `http://127.0.0.1:${await ready}`;
  mcp = startMcp();
  // servidor espião: a cena não pode chegar à rede
  spy = http.createServer((_, res) => { hits++; res.end('x'); });
  await new Promise(r => spy.listen(0, '127.0.0.1', r)); spyPort = spy.address().port;
});
after(() => { mcp?.p.kill(); spy?.close(); setTimeout(() => process.exit(0), 100); });

test('catálogo de cenas pela API e pelo MCP', async () => {
  const c = await api('/api/scenes');
  assert.equal(c.available, CAN); assert.equal(c.templates.length, SCENES.length); assert.ok(c.templates.every(t => !t.render));
  const m = await mcp.tool('list_scenes');
  assert.ok(m.templates.find(t => t.id === 'lower').transparent);
  assert.ok(m.templates.find(t => t.id === 'bars').fields.some(f => f.key === 'data'));
});

test('HTML próprio: o tempo é o da cena (CSS e código) e não há rede', { skip }, async () => {
  const html = `<style>body{margin:0;background:#000}#b{position:absolute;top:0;left:0;width:20px;height:20px;background:#fff;animation:go 2s linear both}@keyframes go{to{left:600px}}</style>
    <div id="b"></div><div id="c" style="position:absolute;left:0;top:100px;width:640px;height:100px"></div>
    <img src="http://127.0.0.1:${spyPort}/img.png"><script>fetch('http://127.0.0.1:${spyPort}/x').catch(()=>{});
    window.addEventListener('nulls:seek', e => { document.getElementById('c').style.background = e.detail.t < 1 ? 'rgb(255,0,0)' : 'rgb(0,0,255)'; });</script>`;
  const r = await mcp.tool('render_html_scene', { html, seconds: 2, width: 640, height: 360, fps: 25, name: 'teste' });
  const a = await api('/api/assets/' + r.assetId);
  assert.equal(a.status, 'ready'); assert.equal(a.kind, 'video'); assert.equal(a.info.width, 640);
  a.path = path.join(TMP, 'sc-custom.mp4'); fs.writeFileSync(a.path, Buffer.from(await (await fetch(`${base}/api/assets/${r.assetId}/file`)).arrayBuffer()));
  assert.ok(Math.abs(a.info.duration - 2) < 0.1, `duração ${a.info.duration}`);
  assert.ok(near(pixel(a.path, 0.5, 300, 150), [255, 0, 0]), 'código ouve nulls:seek (antes de 1 s)');
  assert.ok(near(pixel(a.path, 1.5, 300, 150), [0, 0, 255]), 'código ouve nulls:seek (depois de 1 s)');
  // a caixa anda 600 px em 2 s: a 1 s está perto de 300 px
  assert.ok(near(pixel(a.path, 1, 310, 10), [255, 255, 255], 60), 'CSS segue o tempo da cena');
  assert.ok(near(pixel(a.path, 1, 100, 10), [0, 0, 0], 60));
  assert.equal(hits, 0, 'a cena não pode pedir nada à rede');
});

test('cena transparente por cima do vídeo, posta no projeto pelo MCP e exportada', { skip }, async () => {
  const bg = path.join(TMP, 'sc-bg.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0xC02020:s=640x360:r=25:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', bg]);
  const [v] = await (await fetch(base + '/api/assets/import-paths', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ paths: [bg] }) })).json();
  for (let i = 0; i < 100 && (await api('/api/assets')).some(x => x.status !== 'ready'); i++) await new Promise(r => setTimeout(r, 200));
  const proj = await mcp.tool('create_project', { name: 'Cenas', assetIds: [v.id] });
  const P0 = await api('/api/projects/' + proj.id);
  assert.equal(P0.width, 1920);
  const r = await mcp.tool('render_scene', { template: 'lower', values: { name: 'Teste', role: 'Função' }, style: 'noite', seconds: 3, projectId: proj.id, at: 0.5, width: 640, height: 360 });
  assert.equal(r.transparent, true); assert.ok(r.placed);
  const a = await api('/api/assets/' + r.assetId);
  assert.match(a.info.pixFmt, /^yuva/, 'ProRes 4444 com alfa'); assert.equal(a.info.width, 640);
  const P = await api('/api/projects/' + proj.id);
  const vids = P.tracks.filter(t => t.kind === 'video');
  assert.equal(vids.length, 2); assert.equal(vids[1].clips[0].assetId, r.assetId, 'a cena fica na pista de cima');
  // pré-visualização no editor: proxy VP9 com alfa
  for (let i = 0; i < 150 && !(await api('/api/assets/' + r.assetId)).proxy; i++) await new Promise(res => setTimeout(res, 200));
  const ex = await mcp.tool('export_project', { projectId: proj.id });
  assert.equal(ex.status, 'done', ex.error); assert.equal(ex.check?.video?.width, 1920, JSON.stringify(ex.check));
  // 1920x1080: o cartão do oráculo (cor #17191e) fica em baixo à esquerda; o resto continua vermelho
  const inCard = pixel(ex.output, 3, 170, 1080 - 150), outside = pixel(ex.output, 3, 1500, 300), before = pixel(ex.output, 0.2, 170, 1080 - 150);
  assert.ok(near(inCard, [0x17, 0x19, 0x1e]), `cartão: ${inCard}`);
  assert.ok(near(outside, [0xC0, 0x20, 0x20]), `fundo à vista: ${outside}`);
  assert.ok(near(before, [0xC0, 0x20, 0x20]), `antes da cena: ${before}`);
});
