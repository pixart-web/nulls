// Vídeos em motion design a partir de um pedido, de um site ou da pasta de um projeto.
// 1) junta os factos (título, frase, funcionalidades, números, capturas), 2) escreve um guião de cenas com modelos da
// biblioteca de cenas (com a IA local se houver; senão com regras), 3) o servidor renderiza e monta o projeto.
import fs from 'node:fs/promises';
import path from 'node:path';
import { SCENES, SCENE_STYLES, sceneDef, sceneDefaults } from '../public/js/shared/scenes.js';
import { ollamaModel, askLLM } from './autoclip.js';

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => { s = clean(s); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…'; };
const decode = s => String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const text = h => clean(decode(String(h || '').replace(/<[^>]+>/g, ' ')));
const uniq = list => { const seen = new Set(); return list.filter(x => { const k = x.toLowerCase(); if (!x || seen.has(k)) return false; seen.add(k); return true; }); };

// ---------- factos de uma página web ----------
export function factsFromHtml(html, url = '') {
  const h = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ');
  const meta = name => { const m = h.match(new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*>`, 'i')); return m ? decode(m[0].match(/content=["']([^"']*)["']/i)?.[1] || '') : ''; };
  const all = tag => [...h.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))].map(m => text(m[1])).filter(Boolean);
  let host = ''; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { }
  const title = clean(meta('og:site_name') || meta('og:title') || text(h.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]) || host);
  const h1 = all('h1'), h2 = all('h2'), h3 = all('h3');
  const items = all('li').filter(x => x.length >= 12 && x.length <= 90 && !/©|cookie|privacidade|privacy|login|entrar/i.test(x));
  const paras = all('p').filter(x => x.length > 40);
  const numbers = [...h2, ...h3, ...paras].map(s => s.match(/(\d[\d.,]*)\s*(%|\+|k|K|M|mil|milhões)?\s+([A-Za-zÀ-ÿ][^.!?]{3,40})/)).filter(Boolean).slice(0, 3)
    .map(m => ({ value: Number(m[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')), suffix: m[2] || '', label: cut(m[3], 40) })).filter(n => Number.isFinite(n.value) && n.value > 0);
  return {
    kind: 'site', source: url, name: cut(title.split(/\s[|–—-]\s/)[0], 40) || host, host,
    tagline: cut(h1[0] || meta('og:title') || title, 70), description: cut(meta('description') || meta('og:description') || paras[0] || '', 160),
    features: uniq([...h3, ...items, ...h2.slice(1)]).filter(x => x.length >= 6 && x.length <= 80).slice(0, 6).map(x => cut(x, 48)),
    numbers, quote: '', color: meta('theme-color') || '', cta: host ? host : '', images: [],
  };
}

// ---------- factos da pasta de um projeto (README, package.json, capturas) ----------
// Leituras assíncronas e com prazo: uma pasta num disco externo lento não pode encravar o servidor.
const withTimeout = (p, ms = 4000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('A pasta demorou demasiado a responder')), ms))]);
export function factsFromReadme(md, pkg = {}) {
  const lines = String(md || '').split('\n');
  const heading = lines.map(l => l.match(/^#\s+(.+)/)?.[1]).find(Boolean);
  const strip = s => clean(String(s || '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`>#]/g, '').replace(/<[^>]+>/g, ''));
  let para = '';
  for (let i = 0, buf = []; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*$/.test(l)) { if (buf.length) { const p = strip(buf.join(' ')); if (p.length > 30 && !/^(\[!|https?:)/.test(p)) { para = p; break; } buf = []; } continue; }
    if (/^(#|\s*[-*+]\s|\s*\d+\.\s|```|<|\||!\[|\[!\[)/.test(l)) { buf = []; continue; }
    buf.push(l);
  }
  // funcionalidades: listas debaixo de um título que fale disso; senão a primeira lista
  const lists = []; let cur = null, under = '';
  for (const l of lines) {
    const hm = l.match(/^#{2,4}\s+(.+)/); if (hm) { under = hm[1]; cur = null; continue; }
    const m = l.match(/^\s{0,3}[-*+]\s+(.+)/);
    if (m) { if (!cur) { cur = { under, items: [] }; lists.push(cur); } cur.items.push(strip(m[1].split(/\s[—–-]\s|:\s/)[0])); } else if (l.trim()) cur = null;
  }
  const featList = lists.find(x => /feature|funcionalidad|o que faz|what it does|highlights|destaques|caracter/i.test(x.under)) || lists.find(x => x.items.length >= 3) || { items: [] };
  const name = clean(pkg.productName || pkg.name || strip(heading) || '').replace(/^@[^/]+\//, '');
  return {
    kind: 'project', source: '', name: cut(name, 40), host: '',
    tagline: cut(pkg.description || para.split(/(?<=[.!?])\s/)[0] || '', 70), description: cut(para || pkg.description || '', 160),
    features: uniq(featList.items.filter(x => x.length >= 3 && x.length <= 80)).slice(0, 6).map(x => cut(x, 48)),
    numbers: [], version: pkg.version || '', quote: '', color: '',
    cta: clean(String(pkg.homepage || (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url) || '').replace(/^git\+|\.git$/g, '').replace(/^https?:\/\/(www\.)?/, '')), images: [],
  };
}
export async function factsFromFolder(dir) {
  const st = await withTimeout(fs.stat(dir)); if (!st.isDirectory()) throw new Error('Escolhe uma pasta');
  const read = async f => { try { return await withTimeout(fs.readFile(path.join(dir, f), 'utf8')); } catch { return null; } };
  const names = await withTimeout(fs.readdir(dir));
  const readme = names.find(n => /^readme(\.(md|markdown|txt))?$/i.test(n));
  let pkg = {}; try { pkg = JSON.parse(await read('package.json') || '{}'); } catch { }
  const facts = factsFromReadme(readme ? await read(readme) : '', pkg);
  if (!facts.name) facts.name = path.basename(dir);
  // capturas e logótipo: pastas habituais, imagens com nomes que o digam
  const images = [];
  for (const sub of ['', 'docs', 'doc', 'screenshots', 'assets', 'images', 'img', 'media', 'public', 'public/brand', '.github']) {
    let list; try { list = await withTimeout(fs.readdir(path.join(dir, sub))); } catch { continue; }
    for (const n of list) if (/\.(png|jpe?g|webp)$/i.test(n)) images.push(path.join(dir, sub, n));
    if (images.length > 60) break;
  }
  const score = f => (/screen|captura|shot|preview|demo|hero|ui|app/i.test(path.basename(f)) ? 2 : 0) + (/logo|icon|brand|marca/i.test(path.basename(f)) ? -1 : 0);
  facts.logo = images.find(f => /logo|brand|marca/i.test(path.basename(f))) || null;
  facts.images = images.filter(f => f !== facts.logo && !/favicon|badge|icon-\d|apple-touch/i.test(path.basename(f))).sort((a, b) => score(b) - score(a)).slice(0, 4);
  facts.source = dir;
  return facts;
}

// ---------- guião de cenas ----------
const pick = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => keys.includes(k)));
// Valida o que a IA (ou quem for) propôs: só modelos e campos que existem, textos curtos, tempos razoáveis.
export function validateStoryboard(sb, { maxScenes = 12, images = {} } = {}) {
  const scenes = [];
  for (const s of (Array.isArray(sb?.scenes) ? sb.scenes : [])) {
    const def = sceneDef(s?.template); if (!def) continue;
    const keys = def.fields.map(f => f.k);
    const values = { ...sceneDefaults(def.id), ...pick(s.values, keys) };
    for (const f of def.fields) {
      if (f.type === 'image') values[f.k] = images[values[f.k]] ?? (typeof values[f.k] === 'string' && /^[a-f0-9]{12}$/.test(values[f.k]) ? values[f.k] : '');
      else if (f.type === 'images') values[f.k] = (Array.isArray(values[f.k]) ? values[f.k] : []).map(x => images[x] ?? x).filter(x => /^[a-f0-9]{12}$/.test(x));
      else if (f.type === 'number') values[f.k] = Number.isFinite(Number(values[f.k])) ? Number(values[f.k]) : f.def;
      else if (f.type === 'select') values[f.k] = f.options.some(([v]) => v === values[f.k]) ? values[f.k] : f.def;
      else values[f.k] = String(values[f.k] ?? '').slice(0, f.type === 'textarea' ? 400 : 90);
    }
    const seconds = Math.max(2, Math.min(10, Number(s.seconds) || def.dur));
    scenes.push({ template: def.id, values, seconds, narration: cut(s.narration || '', 220) });
    if (scenes.length >= maxScenes) break;
  }
  return { title: cut(sb?.title || '', 60), style: SCENE_STYLES[sb?.style] ? sb.style : null, scenes };
}

// Sem IA: um vídeo de lançamento clássico a partir dos factos
export function heuristicStoryboard(f, { seconds = 30 } = {}) {
  const sc = [];
  // imagens geradas (fotografias) vão para a grelha; uma captura de ecrã vai para o ecrã de produto
  const shot = f.generated ? null : f.imageIds?.[0], more = f.generated ? f.imageIds || [] : f.imageIds?.slice(1) || [];
  if (f.logoId) sc.push({ template: 'logo', values: { image: f.logoId, text: f.name, tag: f.tagline }, narration: `${f.name}. ${f.tagline}` });
  else sc.push({ template: 'kinetic', values: { title: f.name || f.tagline, sub: f.name ? f.tagline : '' }, narration: [f.name, f.tagline].filter(Boolean).join('. ') });
  // o cartão não repete a frase de abertura: se a descrição começa por ela, mostra só o resto
  const lead = String(f.tagline || '').replace(/…$/, '');
  const rest = lead && f.description.startsWith(lead) ? clean(f.description.slice(lead.length).replace(/^[.!?,;:\s]+/, '')) : f.description;
  if (f.description) sc.push({ template: 'hero', values: { kicker: f.kind === 'project' ? (f.version ? `VERSÃO ${f.version}` : 'O PROJETO') : 'NOVO', title: rest ? f.tagline || f.name : f.name, text: rest || f.description }, narration: f.description });
  if (shot) sc.push({ template: 'device', values: { image: shot, title: f.features[0] || f.tagline || f.name, device: 'browser' }, narration: f.features[0] ? `${f.features[0]}.` : '' });
  if (f.features.length >= 2) sc.push({ template: 'bullets', values: { title: 'O que faz', items: f.features.slice(0, 5).join('\n') }, narration: `Com ${f.name || 'isto'}: ${f.features.slice(0, 3).join(', ')}.` });
  if (f.numbers?.[0]) sc.push({ template: 'stat', values: { value: f.numbers[0].value, suffix: f.numbers[0].suffix, label: f.numbers[0].label }, narration: '' });
  if (more.length >= 2) sc.push({ template: 'grid', values: { images: more, title: f.name }, narration: '' });
  sc.push({ template: 'cta', values: { title: f.kind === 'project' ? 'Experimenta já' : 'Descobre mais', button: f.kind === 'project' ? 'Começar' : 'Visitar', url: f.cta || f.host || '' }, narration: f.cta ? `Visita ${f.cta.split('/')[0]}.` : '' });
  // ajusta à duração pedida
  const base = sc.reduce((s, x) => s + sceneDef(x.template).dur, 0), k = Math.max(0.7, Math.min(1.6, seconds / base));
  for (const x of sc) x.seconds = +(sceneDef(x.template).dur * k).toFixed(1);
  return { title: f.name ? `${f.name} — lançamento` : 'Vídeo', style: null, scenes: sc };
}

// catálogo compacto para o modelo de linguagem
export function catalogForLLM() {
  return SCENES.map(s => `- ${s.id} (${s.label}, ~${s.dur}s): ${s.fields.map(f => `${f.k}${f.type === 'textarea' ? ' [linhas separadas por \\n]' : f.type === 'number' ? ' [número]' : f.type === 'image' ? ' [imagem: usa "IMG1", "IMG2"…]' : f.type === 'images' ? ' [lista de "IMG1"…]' : f.type === 'select' ? ` [${f.options.map(o => o[0]).join('|')}]` : ''}`).join(', ')}`).join('\n');
}

export async function planStoryboard({ prompt = '', facts = null, seconds = 30, lang = 'português de Portugal', narration = true, model: pref, useAI = true } = {}) {
  const imgs = Object.fromEntries((facts?.imageIds || []).map((id, i) => [`IMG${i + 1}`, id]));
  if (facts?.logoId) imgs.LOGO = facts.logoId;
  const model = useAI ? await ollamaModel(pref) : null;
  const prompted = facts?.generated && !facts.name; // pedido livre + imagens geradas
  if (!model) {
    if (facts && !prompted) return { ...validateStoryboard(heuristicStoryboard(facts, { seconds })), engine: 'regras' };
    // pedido livre sem IA: título + pontos + fecho com o próprio texto
    const parts = String(prompt).split(/(?<=[.!?])\s+|\n+/).map(clean).filter(Boolean);
    return { ...validateStoryboard(heuristicStoryboard({ kind: 'prompt', name: cut(parts[0] || prompt, 40), tagline: cut(parts[1] || '', 70), description: cut(parts.slice(2).join(' '), 160), features: parts.slice(1, 6).map(x => cut(x, 48)), numbers: [], cta: '', imageIds: facts?.imageIds || [], generated: !!facts?.generated }, { seconds })), engine: 'regras' };
  }
  const n = Math.max(3, Math.min(10, Math.round(seconds / 4.5)));
  const ctx = prompted ? `Imagens disponíveis (geradas para este vídeo; usa-as em cenas com imagem): ${Object.keys(imgs).join(', ')}` : facts ? `Factos (usa-os, não inventes números nem funcionalidades):\n${JSON.stringify({ nome: facts.name, frase: facts.tagline, descricao: facts.description, funcionalidades: facts.features, numeros: facts.numbers, endereco: facts.cta || facts.host, imagens: Object.keys(imgs) })}` : '';
  const res = await askLLM(model, `És realizador de vídeos de motion design (estilo lançamento de produto). Escreves em ${lang}. Respondes só em JSON válido.`,
    `${prompt ? `Pedido: "${prompt}".\n` : 'Faz um vídeo de lançamento.\n'}${ctx}\n\nModelos de cena disponíveis (template e campos):\n${catalogForLLM()}\n\nEstilos: ${Object.keys(SCENE_STYLES).join(', ')}.\n\n` +
    `Escreve ~${seconds} segundos com ${n} cenas. Começa com um gancho forte (kinetic ou logo), varia os modelos, acaba com cta. Textos curtos para o ecrã (títulos até 6 palavras). Português europeu, não do Brasil (descarregar, não baixar; ecrã, não tela; telemóvel, não celular). Não inventes endereços, preços, números nem nomes de lojas que não estejam no pedido ou nos factos: se não houver endereço, deixa url vazio.` +
    `${narration ? ' Cada cena tem narration: 1 frase falada natural, que acompanha (não repete à letra) o texto no ecrã.' : ' narration vazia.'}` +
    ` Formato: {"title":"…","style":"um dos estilos","scenes":[{"template":"…","seconds":4,"values":{…},"narration":"…"}]}`, { timeout: 240000 });
  const sb = validateStoryboard(res, { images: imgs });
  if (!sb.scenes.length) { if (facts) return { ...validateStoryboard(heuristicStoryboard(facts, { seconds })), engine: 'regras' }; throw new Error('A IA não devolveu cenas utilizáveis'); }
  return { ...sb, engine: model };
}
