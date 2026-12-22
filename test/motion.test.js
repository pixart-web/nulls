// Motion design: factos de um site e de uma pasta de projeto, guião validado, e vídeo montado de ponta a ponta.
// Amostras sintéticas (site servido pelo próprio teste, pasta criada no temporário). O render precisa do Electron.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { TMP, ff } from './helpers.js';
import { factsFromHtml, factsFromReadme, factsFromFolder, validateStoryboard, heuristicStoryboard, catalogForLLM } from '../lib/motion.js';
import { canRenderScenes } from '../lib/scene-render.js';

const skip = canRenderScenes() ? false : 'sem Electron (instala as dependências com npm install para testar o render)';
const PAGE = `<!doctype html><html><head><title>Lumen | Fotografia simples</title><meta name="description" content="Organiza, edita e partilha as tuas fotografias sem complicações, no teu Mac.">
<meta name="theme-color" content="#3355ff"><style>body{font:20px sans-serif;margin:0}header{background:#3355ff;color:#fff;padding:60px}</style><script>window.x=1</script></head>
<body><div id="cookie-banner" style="position:fixed;bottom:0;left:0;right:0;height:120px;background:#000;color:#fff">Aceitar cookies?</div>
<header><h1>Fotografia sem complicações</h1></header><main><h2>Mais de 12000 fotógrafos já usam</h2>
<h3>Pesquisa por rostos</h3><h3>Edição não destrutiva</h3><h3>Partilha com um clique</h3><ul><li>Funciona sem internet, tudo no teu Mac</li><li>Política de privacidade</li></ul>
<p>O Lumen junta as tuas fotografias num só sítio e ajuda-te a encontrar qualquer momento em segundos.</p></main></body></html>`;

test('factos de uma página: nome, frase, funcionalidades, números', () => {
  const f = factsFromHtml(PAGE, 'https://www.lumen.example/');
  assert.equal(f.name, 'Lumen'); assert.equal(f.host, 'lumen.example');
  assert.equal(f.tagline, 'Fotografia sem complicações');
  assert.match(f.description, /^Organiza, edita/);
  assert.ok(f.features.includes('Pesquisa por rostos') && f.features.includes('Edição não destrutiva'), JSON.stringify(f.features));
  assert.ok(!f.features.some(x => /privacidade|window\.x/.test(x)), 'sem ligações legais nem código');
  assert.deepEqual(f.numbers[0], { value: 12000, suffix: '', label: 'fotógrafos já usam' });
  assert.equal(f.color, '#3355ff');
});

test('factos de um README e do package.json', () => {
  const md = `# Rio\n\n[![build](https://x/badge.svg)](https://x)\n\nRio é um leitor de feeds rápido e privado, feito para quem lê muito. Sem anúncios.\n\n## Funcionalidades\n\n- Leitura offline — guarda tudo\n- Atalhos de teclado\n- Sincroniza entre aparelhos\n\n## Instalar\n\n- npm i rio\n`;
  const f = factsFromReadme(md, { name: '@org/rio', version: '2.3.0', homepage: 'https://rio.example' });
  assert.equal(f.name, 'rio');
  assert.match(f.tagline, /^Rio é um leitor de feeds rápido e privado/);
  assert.deepEqual(f.features, ['Leitura offline', 'Atalhos de teclado', 'Sincroniza entre aparelhos']);
  assert.equal(f.cta, 'rio.example'); assert.equal(f.version, '2.3.0'); assert.deepEqual(f.numbers, []);
});

test('o guião só aceita modelos e campos que existem', () => {
  const sb = validateStoryboard({ title: 'X', style: 'neon', scenes: [
    { template: 'kinetic', seconds: 99, values: { title: 'Olá', hack: '<script>' }, narration: 'Uma frase.' },
    { template: 'nao-existe', values: {} },
    { template: 'device', values: { image: 'IMG1', device: 'tostadeira' } },
    { template: 'stat', values: { value: 'muitos' } },
  ] }, { images: { IMG1: 'aaaaaaaaaaaa' } });
  assert.equal(sb.style, 'neon'); assert.equal(sb.scenes.length, 3);
  assert.equal(sb.scenes[0].seconds, 10); assert.ok(!('hack' in sb.scenes[0].values)); assert.equal(sb.scenes[0].values.sub, 'Edita, legenda e exporta no teu Mac', 'campos em falta ficam com o valor por omissão');
  assert.equal(sb.scenes[1].values.image, 'aaaaaaaaaaaa'); assert.equal(sb.scenes[1].values.device, 'laptop');
  assert.equal(sb.scenes[2].values.value, 89);
  assert.equal(validateStoryboard({ style: 'inventado', scenes: [] }).style, null);
  assert.match(catalogForLLM(), /- bars \(Gráfico de barras/);
});

test('guião por regras: abre com o nome, mostra a captura e fecha com o endereço', () => {
  const f = { ...factsFromHtml(PAGE, 'https://lumen.example'), imageIds: ['bbbbbbbbbbbb'] };
  const sb = validateStoryboard(heuristicStoryboard(f, { seconds: 30 }));
  const ids = sb.scenes.map(s => s.template);
  assert.equal(ids[0], 'kinetic'); assert.equal(ids.at(-1), 'cta'); assert.ok(ids.includes('device') && ids.includes('bullets') && ids.includes('stat'));
  assert.equal(sb.scenes.find(s => s.template === 'device').values.image, 'bbbbbbbbbbbb');
  assert.equal(sb.scenes.at(-1).values.url, 'lumen.example');
  const total = sb.scenes.reduce((s, x) => s + x.seconds, 0); assert.ok(total > 20 && total < 40, `duração ${total}`);
});

// ---------- de ponta a ponta ----------
const DATA = path.join(TMP, 'data-mo'); fs.mkdirSync(DATA, { recursive: true });
process.env.NULLS_DATA = DATA; process.env.PORT = '0';
let base, site, siteUrl;
const api = async (p, body) => { const r = await fetch(base + p, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j; };
async function job(id) { for (;;) { const j = (await api('/api/jobs')).find(x => x.id === id); if (j && ['done', 'failed', 'cancelled'].includes(j.status)) return j; await new Promise(r => setTimeout(r, 300)); } }
before(async () => {
  const { ready } = await import('../server.js');
  base = `http://127.0.0.1:${await ready}`;
  site = http.createServer((_, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(PAGE); });
  await new Promise(r => site.listen(0, '127.0.0.1', r)); siteUrl = `http://127.0.0.1:${site.address().port}/`;
});
after(() => { site?.close(); setTimeout(() => process.exit(0), 100); });

test('vídeo de lançamento a partir da pasta de um projeto', { skip }, async () => {
  const dir = path.join(TMP, 'projeto-rio'); fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'README.md'), '# Rio\n\nRio é um leitor de feeds rápido e privado, feito para quem lê muito.\n\n## Funcionalidades\n\n- Leitura offline\n- Atalhos de teclado\n- Sincroniza entre aparelhos\n');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'rio', version: '1.0.0', homepage: 'https://rio.example' }));
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=1280x800', '-frames:v', '1', path.join(dir, 'docs', 'screenshot-app.png')]);
  ff(['-f', 'lavfi', '-i', 'color=c=0x22aa66:s=400x400', '-frames:v', '1', path.join(dir, 'docs', 'logo.png')]);
  const f = await factsFromFolder(dir);
  assert.equal(path.basename(f.images[0]), 'screenshot-app.png'); assert.equal(path.basename(f.logo), 'logo.png');
  const j = await job((await api('/api/ai/motion', { folder: dir, seconds: 16, aspect: '9:16', style: 'pastel', useAI: false })).id);
  assert.equal(j.status, 'done', j.error);
  const r = j.result; assert.equal(r.engine, 'regras'); assert.equal(r.style, 'pastel'); assert.equal(r.facts.images, 1);
  const P = await api('/api/projects/' + r.projectId);
  assert.equal(P.width, 1080); assert.equal(P.height, 1920);
  const v = P.tracks.find(t => t.kind === 'video').clips;
  assert.equal(v.length, r.scenes); assert.ok(v.slice(1).every(c => c.transition?.type === 'dissolve'));
  for (let i = 1; i < v.length; i++) assert.ok(Math.abs(v[i].start - (v[i - 1].start + v[i - 1].out)) < 0.01, 'cenas seguidas, sem buracos');
  assert.equal(P.sceneLog[0].template, 'logo', 'abre com o logótipo da pasta');
  const shotScene = P.sceneLog.find(s => s.template === 'device'); assert.ok(shotScene, 'usa a captura');
  const shotAsset = await api('/api/assets/' + shotScene.values.image); assert.equal(shotAsset.linked, true, 'a captura fica ligada, não copiada');
  const ex = await job((await api(`/api/projects/${r.projectId}/export`, { preset: { codec: 'h264' } })).id);
  assert.equal(ex.status, 'done', ex.error);
});

test('vídeo de lançamento a partir de um site (captura do ecrã sem o aviso de cookies)', { skip }, async () => {
  const j = await job((await api('/api/ai/motion', { url: siteUrl, seconds: 14, useAI: false })).id);
  assert.equal(j.status, 'done', j.error);
  assert.equal(j.result.facts.name, 'Lumen'); assert.ok(j.result.facts.features >= 3);
  const P = await api('/api/projects/' + j.result.projectId);
  const dev = P.sceneLog.find(s => s.template === 'device'); assert.ok(dev);
  const cap = await api('/api/assets/' + dev.values.image);
  assert.equal(cap.info.width, 1440); assert.equal(cap.info.height, 900);
  assert.ok(P.sceneLog.at(-1).values.url.startsWith('127.0.0.1'));
  // o cabeçalho azul está no topo da captura, e o aviso de cookies (preto, em baixo) foi escondido
  const px = async (x, y) => { const b = Buffer.from(await (await fetch(`${base}/api/assets/${cap.id}/file`)).arrayBuffer()); const f = path.join(TMP, 'cap.png'); fs.writeFileSync(f, b); const { spawnSync } = await import('node:child_process'); const { BIN } = await import('../lib/bin.js'); return [...spawnSync(BIN.ffmpeg, ['-v', 'error', '-i', f, '-vf', `format=rgb24,crop=1:1:${x}:${y}`, '-f', 'rawvideo', 'pipe:1']).stdout]; };
  const top = await px(700, 40), bottom = await px(700, 850);
  assert.ok(top[2] > 200 && top[0] < 90, `cabeçalho: ${top}`);
  assert.ok(bottom.every(v => v > 200), `sem aviso de cookies: ${bottom}`);
});

test('pedidos inválidos', async () => {
  await assert.rejects(api('/api/ai/motion', {}), /tema|endereço|pasta/);
  await assert.rejects(api('/api/ai/motion', { url: 'file:///etc/passwd' }), /http/);
  await assert.rejects(api('/api/ai/motion', { folder: '/nao/existe' }), /Pasta/);
});

test('pedido livre com imagens geradas: vão para a grelha, não para o ecrã de produto', async () => {
  const { planStoryboard } = await import('../lib/motion.js');
  const sb = await planStoryboard({ prompt: 'Nova padaria. Pão quente todos os dias. Entregas ao domicílio.', facts: { kind: 'prompt', name: '', tagline: '', description: '', features: [], numbers: [], cta: '', imageIds: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'], generated: true }, useAI: false });
  const grid = sb.scenes.find(s => s.template === 'grid');
  assert.ok(grid, sb.scenes.map(s => s.template).join(','));
  assert.deepEqual(grid.values.images, ['aaaaaaaaaaaa', 'bbbbbbbbbbbb']);
  assert.ok(!sb.scenes.some(s => s.template === 'device'));
});
