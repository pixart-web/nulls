// IA criativa local: geração de imagem (Ollama ou Apple Image Playground), descrição visual da biblioteca,
// pesquisa semântica de B-roll e montagem de vídeo a partir de um texto (guião → narração → cenas → projeto).
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { BIN } from './bin.js';
import { askLLM, ollamaModel } from './autoclip.js';

const OLLAMA = 'http://127.0.0.1:11434';
async function tags() { try { const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(1500) }); return (await r.json()).models.map(m => m.name); } catch { return []; } }

// ---------- imagem ----------
const imageModelsListed = async () => (await tags()).filter(n => /image|flux|diffusion|sdxl|stable|qwen-image|z-image/i.test(n) && !/embed/i.test(n));
// Ter o modelo descarregado não chega: versões antigas do Ollama recusam gerar imagens. Testa (com cache).
let probeCache = { at: 0, ok: [], unsupported: [] };
async function probeOllamaImage(models) {
  if (Date.now() - probeCache.at < 10 * 60000) return probeCache;
  const ok = [], unsupported = [];
  for (const m of models) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 4000);
    try { const r = await fetch(`${OLLAMA}/api/generate`, { method: 'POST', signal: ctl.signal, body: JSON.stringify({ model: m, prompt: 'teste', stream: false, width: 64, height: 64 }) }); const j = await r.json(); (j.error ? unsupported : ok).push(m); }
    catch { ok.push(m); } // ainda a gerar ao fim de 4 s → suportado
    finally { clearTimeout(t); }
  }
  probeCache = { at: Date.now(), ok, unsupported }; return probeCache;
}
export async function imageModels() { const listed = await imageModelsListed(); return listed.length ? (await probeOllamaImage(listed)).ok : []; }
export async function generatorStatus() {
  const listed = await imageModelsListed();
  const pr = listed.length ? await probeOllamaImage(listed) : { ok: [], unsupported: [] };
  const models = pr.ok;
  const apple = await new Promise(r => { const p = spawn(BIN.helper, ['imagegen', 'teste', '/dev/null'], { stdio: ['ignore', 'ignore', 'pipe'] }); let e = ''; p.stderr.on('data', d => e += d); p.on('close', () => r(!/notSupported/.test(e))); p.on('error', () => r(false)); setTimeout(() => { p.kill(); r(true); }, 2500); });
  return { ollama: models, ollamaUnsupported: pr.unsupported, apple, any: models.length > 0 || apple };
}
export async function generateImage(prompt, out, { width = 1024, height = 1024, style = 'illustration' } = {}) {
  const models = await imageModels();
  if (models.length) { // Ollama (geração de imagem experimental): devolve a imagem em base64
    const r = await fetch(`${OLLAMA}/api/generate`, { method: 'POST', signal: AbortSignal.timeout(600000), body: JSON.stringify({ model: models[0], prompt, stream: false, width, height }) });
    const j = await r.json(); if (j.error) throw new Error(`${models[0]}: ${j.error}`);
    const b64 = j.image || j.images?.[0]; if (!b64) throw new Error(`${models[0]} não devolveu imagem`);
    fs.writeFileSync(out, Buffer.from(b64, 'base64')); return { out, engine: models[0] };
  }
  await new Promise((resolve, reject) => {
    const p = spawn(BIN.helper, ['imagegen', prompt, out, style], { stdio: ['ignore', 'pipe', 'pipe'] }); let e = '';
    p.stderr.on('data', d => e += d); p.on('error', reject);
    p.on('close', c => c === 0 ? resolve() : reject(new Error(/notSupported/.test(e) ? 'Não há gerador de imagens disponível: ativa a Apple Intelligence (Definições → Apple Intelligence) ou instala um modelo de imagem no Ollama.' : e.trim())));
  });
  return { out, engine: 'Apple Image Playground' };
}

// ---------- descrição visual + embeddings ----------
async function visionModel() { const t = await tags(); return ['gemma3:4b-it-qat', 'gemma4:12b-it-qat', 'qwen3.5:9b', 'llava'].find(m => t.includes(m)) || t.find(n => /llava|vision|gemma3|gemma4/.test(n)) || null; }
export async function describeImage(jpgFile) {
  const model = await visionModel(); if (!model) return null;
  const r = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', signal: AbortSignal.timeout(120000), body: JSON.stringify({ model, stream: false, think: false, options: { temperature: 0.2 },
    messages: [{ role: 'user', content: 'Descreve esta imagem numa frase curta em português (o que se vê, lugar, ação, ambiente). Sem introdução.', images: [fs.readFileSync(jpgFile).toString('base64')] }] }) });
  const j = await r.json(); return j.message?.content?.trim().replace(/^["']|["']$/g, '').slice(0, 300) || null;
}
export async function embed(texts) {
  const model = (await tags()).find(n => /bge-m3|nomic-embed|qwen3-embedding|embed/.test(n)); if (!model) return null;
  const r = await fetch(`${OLLAMA}/api/embed`, { method: 'POST', signal: AbortSignal.timeout(60000), body: JSON.stringify({ model, input: texts }) });
  const j = await r.json(); return j.embeddings || null;
}
export const cosine = (a, b) => { let d = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return d / Math.sqrt(x * y || 1); };
export const assetText = a => [a.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '), (a.tags || []).join(' '), a.description || '', a.transcript?.words?.slice(0, 60).map(w => w.w).join(' ') || ''].filter(Boolean).join('. ');

// ---------- guião ----------
export async function writeScript(prompt, { seconds = 45, lang = 'português de Portugal' } = {}) {
  const model = await ollamaModel(); if (!model) throw new Error('A montagem a partir de texto precisa de um modelo de linguagem local (Ollama).');
  const n = Math.max(3, Math.min(12, Math.round(seconds / 6)));
  const res = await askLLM(model, `És argumentista de vídeos curtos. Escreves em ${lang}. Respondes só em JSON válido.`,
    `Tema/pedido: "${prompt}". Escreve um vídeo de cerca de ${seconds} segundos com ${n} cenas. Cada cena tem: narration (1 a 2 frases faladas, naturais) e visual (descrição concreta do que se vê, para procurar imagens: objetos, lugar, ação). Inclui um title curto.\nFormato: {"title":"…","scenes":[{"narration":"…","visual":"…"}]}`);
  if (!res.scenes?.length) throw new Error('A IA não devolveu cenas');
  return { title: res.title || prompt.slice(0, 40), scenes: res.scenes.slice(0, 14), model };
}
