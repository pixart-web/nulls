// Cenas animadas feitas em HTML e CSS: modelos de plano (títulos, produto, dados, listas, marca, encerramento),
// estilos visuais e o contrato de tempo que deixa renderizar qualquer página fotograma a fotograma.
// Contrato: a página é pausada e levada ao instante t com window.__nulls.seek(t). As animações CSS (e a Web Animations API)
// seguem sozinhas; código próprio pode ouvir o evento «nulls:seek» (detail.t) ou definir window.seek(t).
// Puro: usado pelo editor (pré-visualização num iframe) e pelo servidor (render).

export const SCENE_GROUPS = [['titles', 'Títulos'], ['product', 'Produto'], ['data', 'Dados'], ['text', 'Listas e texto'], ['brand', 'Marca'], ['end', 'Abertura e fecho']];

export const SCENE_STYLES = {
  noite: { label: 'Noite', bg: '#0c0d0f', fg: '#ffffff', muted: '#9aa0aa', accent: '#f5b83d', accent2: '#ff7a59', card: '#17191e', font: '-apple-system, "SF Pro Display", "Helvetica Neue", sans-serif' },
  azul: { label: 'Tecnologia azul', bg: '#04070f', fg: '#e9f0ff', muted: '#8a97b3', accent: '#2f6bff', accent2: '#9fb8ff', card: '#0c1426', font: '-apple-system, "SF Pro Display", "Helvetica Neue", sans-serif' },
  papel: { label: 'Papel', bg: '#f3efe6', fg: '#1b1b1b', muted: '#6b665c', accent: '#d2462a', accent2: '#2a5bd2', card: '#fffdf8', font: 'Georgia, "Times New Roman", serif' },
  neon: { label: 'Néon', bg: '#07021a', fg: '#ffffff', muted: '#b9a7ff', accent: '#ff2bd6', accent2: '#29e7ff', card: '#140a33', font: '"Avenir Next", -apple-system, sans-serif', glow: true },
  brutal: { label: 'Brutalista', bg: '#fff200', fg: '#000000', muted: '#333300', accent: '#000000', accent2: '#ff3b00', card: '#ffffff', font: '"Helvetica Neue", Helvetica, Arial, sans-serif', border: true },
  pastel: { label: 'Pastel', bg: '#fde7ef', fg: '#2a2440', muted: '#6d6487', accent: '#7b61ff', accent2: '#ff8fab', card: '#ffffff', font: '"Avenir Next", -apple-system, sans-serif' },
  metal: { label: 'Metal', bg: '#0a0a0b', fg: '#f4f4f5', muted: '#a1a1aa', accent: '#d4d4d8', accent2: '#3b82f6', card: '#18181b', font: '-apple-system, "SF Pro Display", sans-serif', metal: true },
  marca: { label: 'A minha marca', bg: '#111111', fg: '#ffffff', muted: '#aaaaaa', accent: '#f5b83d', accent2: '#ffffff', card: '#1c1c1c', font: '-apple-system, sans-serif', brand: true },
};

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);
const num = (v, d = 0) => Number.isFinite(Number(v)) ? Number(v) : d;
// «Etiqueta: 42» → { label, value }
const pairs = s => lines(s).map(l => { const m = l.match(/^(.*?)[\s:–-]+(-?[\d.,]+)\s*%?$/); return m ? { label: m[1].trim(), value: num(m[2].replace(',', '.')) } : { label: l, value: 0 }; });

const F = (k, label, type, def, extra = {}) => ({ k, label, type, def, ...extra });

// Cada modelo devolve { css, html }. As durações das animações são em segundos; tudo em rem (1 rem = 10 px a 1080p).
export const SCENES = [
  { id: 'kinetic', group: 'titles', label: 'Título cinético', dur: 4, fields: [F('title', 'Título', 'text', 'Feito para quem cria'), F('sub', 'Subtítulo', 'text', 'Edita, legenda e exporta no teu Mac')],
    render: v => {
      const ws = String(v.title).split(/\s+/).filter(Boolean);
      return { css: `.t{font-size:13rem;font-weight:900;letter-spacing:-.04em;line-height:.95;text-align:center;max-width:150rem}
        .t span{display:inline-block;margin:0 .12em;animation:pop .55s cubic-bezier(.2,1.4,.3,1) both}
        .s{margin-top:4rem;font-size:4.4rem;color:var(--muted);animation:up .8s ease both;animation-delay:${(0.25 + ws.length * 0.16).toFixed(2)}s}
        @keyframes pop{from{opacity:0;transform:translateY(.4em) scale(.6) rotate(-4deg)}to{opacity:1;transform:none}}`,
        html: `<div class="center"><div class="t">${ws.map((w, i) => `<span style="animation-delay:${(0.2 + i * 0.16).toFixed(2)}s">${esc(w)}</span>`).join('')}</div><div class="s">${esc(v.sub)}</div></div>` };
    } },
  { id: 'chapter', group: 'titles', label: 'Separador de capítulo', dur: 3, fields: [F('n', 'Número', 'text', '01'), F('title', 'Título', 'text', 'Primeiros passos')],
    render: v => ({ css: `.n{font-size:6rem;color:var(--accent);font-weight:700;letter-spacing:.2em;animation:up .6s ease both .1s}
      .line{height:.4rem;background:var(--accent);margin:3rem auto;animation:grow .9s cubic-bezier(.7,0,.2,1) both .2s;width:60rem;transform-origin:center}
      .t{font-size:11rem;font-weight:800;animation:up .7s ease both .5s}`,
      html: `<div class="center"><div class="n">${esc(v.n)}</div><div class="line"></div><div class="t">${esc(v.title)}</div></div>` }) },
  { id: 'hero', group: 'product', label: 'Cartão em destaque', dur: 4.5, fields: [F('kicker', 'Etiqueta', 'text', 'NOVO'), F('title', 'Título', 'text', 'Montagem automática'), F('text', 'Texto', 'textarea', 'Corta as hesitações e as pausas por ti, e verifica cada corte.')],
    render: v => ({ css: `.card{position:relative;width:min(110rem,calc(100vw - 12rem));box-sizing:border-box;padding:9rem 10rem;border-radius:4rem;background:var(--card);box-shadow:0 6rem 16rem #0008;overflow:hidden;animation:tilt 1.1s cubic-bezier(.2,.9,.2,1) both}
      .card:after{content:"";position:absolute;inset:-50%;background:linear-gradient(105deg,transparent 40%,#ffffff2a 50%,transparent 60%);animation:sweep 1.6s ease-in-out both 1s}
      .k{display:inline-block;padding:1rem 2.4rem;border-radius:99rem;background:var(--accent);color:var(--bg);font-weight:800;font-size:3rem;letter-spacing:.15em;animation:up .5s ease both .5s}
      .t{font-size:9.5rem;font-weight:800;margin:3rem 0 2rem;animation:up .6s ease both .65s}.x{font-size:4.4rem;line-height:1.35;color:var(--muted);animation:up .6s ease both .8s}
      @keyframes tilt{from{opacity:0;transform:perspective(200rem) rotateX(25deg) translateY(20rem) scale(.9)}to{opacity:1;transform:none}}
      @keyframes sweep{from{transform:translateX(-60%)}to{transform:translateX(60%)}}`,
      html: `<div class="center"><div class="card"><span class="k">${esc(v.kicker)}</span><div class="t">${esc(v.title)}</div><div class="x">${esc(v.text)}</div></div></div>` }) },
  { id: 'device', group: 'product', label: 'Ecrã de produto', dur: 5, fields: [F('image', 'Captura de ecrã', 'image', ''), F('title', 'Título', 'text', 'Tudo num só sítio'), F('device', 'Aparelho', 'select', 'laptop', { options: [['laptop', 'Portátil'], ['phone', 'Telemóvel'], ['browser', 'Janela do navegador']] })],
    render: (v, st, ctx) => {
      const img = v.image ? `url("${ctx.imageUrl(v.image)}")` : 'linear-gradient(135deg,var(--accent),var(--accent2))';
      const phone = v.device === 'phone', browser = v.device === 'browser';
      return { css: `.wrap{display:flex;align-items:center;gap:10rem;padding:0 12rem;height:100%}
        .t{flex:1;min-width:50rem;font-size:8.5rem;font-weight:800;line-height:1.02;animation:right .8s ease both .3s}
        .dev{flex:${phone ? '0 0 38rem' : '0 0 104rem'};aspect-ratio:${phone ? '9/19.5' : '16/10'};border-radius:${phone ? '7rem' : browser ? '2rem' : '2.4rem'};padding:${phone ? '2rem' : browser ? '6rem 1rem 1rem' : '2.4rem'};background:${phone || !browser ? '#1d1f24' : '#e9e9ec'};box-shadow:0 8rem 20rem #000a, inset 0 0 0 .4rem #ffffff22;position:relative;animation:rise 1.2s cubic-bezier(.2,.9,.2,1) both}
        ${browser ? '.dev:before{content:"● ● ●";position:absolute;top:1.8rem;left:3rem;font-size:2.4rem;letter-spacing:.4rem;color:#ff5f57}' : ''}
        .scr{width:100%;height:100%;border-radius:${phone ? '5.4rem' : '1rem'};background:${img} center/cover;animation:kb 5s linear both}
        @keyframes rise{from{opacity:0;transform:translateY(40rem) rotate(${phone ? 8 : 0}deg)}to{opacity:1;transform:none}}
        @keyframes kb{from{background-size:100%}to{background-size:112%}}
        @media (orientation:portrait){.wrap{flex-direction:column;justify-content:center;gap:7rem;padding:0 8rem}.t{flex:none;min-width:0;text-align:center;font-size:9rem}.dev{flex:none;width:${phone ? '56rem' : '92rem'}}}`,
        html: `<div class="wrap"><div class="t">${esc(v.title)}</div><div class="dev"><div class="scr"></div></div></div>` };
    } },
  { id: 'deck', group: 'product', label: 'Baralho a voar', dur: 4.5, fields: [F('items', 'Cartões (um por linha)', 'textarea', 'Cortar\nLegendar\nExportar')],
    render: v => { const it = lines(v.items).slice(0, 5), n = it.length;
      return { css: `.deck{position:relative;width:100%;height:100%}.c{position:absolute;left:50%;top:50%;width:52rem;height:66rem;margin:-33rem 0 0 -26rem;border-radius:3.6rem;background:var(--card);box-shadow:0 5rem 12rem #0009;display:flex;align-items:flex-end;padding:5rem;font-size:7rem;font-weight:800;animation:fly 1s cubic-bezier(.2,.9,.2,1) both}
        .c b{position:absolute;top:4.5rem;left:5rem;font-size:3rem;color:var(--accent);letter-spacing:.2em}
        @keyframes fly{from{opacity:0;transform:translate(0,60rem) rotate(0) scale(.8)}}
        @media (orientation:portrait){.deck{transform:scale(.66)}}`,
        html: `<div class="deck">${it.map((x, i) => { const o = i - (n - 1) / 2; return `<div class="c" style="transform:translate(${o * 44}rem,${Math.abs(o) * 4}rem) rotate(${o * 7}deg);animation-delay:${(0.15 + i * 0.22).toFixed(2)}s"><b>0${i + 1}</b>${esc(x)}</div>`; }).join('')}</div>` }; } },
  { id: 'stat', group: 'data', label: 'Número em grande', dur: 3.5, fields: [F('value', 'Número', 'number', 89), F('suffix', 'Depois do número', 'text', 'K'), F('label', 'Legenda', 'text', 'pessoas já usam')],
    render: v => ({ css: `.v{font-size:30rem;font-weight:900;letter-spacing:-.05em;line-height:1;font-variant-numeric:tabular-nums;animation:up .6s ease both}.v i{font-style:normal;color:var(--accent)}
      .l{font-size:5.5rem;color:var(--muted);animation:up .6s ease both .4s}`,
      html: `<div class="center"><div class="v"><span id="n">0</span><i>${esc(v.suffix)}</i></div><div class="l">${esc(v.label)}</div></div>`,
      js: `const N=${num(v.value)},d=Number.isInteger(N)?0:1;window.addEventListener('nulls:seek',e=>{const p=Math.min(1,Math.max(0,(e.detail.t-.1)/1.6)),k=1-Math.pow(1-p,3);document.getElementById('n').textContent=(N*k).toLocaleString('pt-PT',{minimumFractionDigits:d,maximumFractionDigits:d});});` }) },
  { id: 'bars', group: 'data', label: 'Gráfico de barras', dur: 5, fields: [F('title', 'Título', 'text', 'Tempo de edição (min)'), F('data', 'Dados («nome: valor», um por linha)', 'textarea', 'Antes: 95\nCom cortes rápidos: 60\nCom o Nulls: 22')],
    render: v => { const d = pairs(v.data).slice(0, 8), max = Math.max(1, ...d.map(x => x.value));
      return { css: `.wrap{padding:12rem 16rem;height:100%;display:flex;flex-direction:column;justify-content:center;gap:4.5rem}.h{font-size:7rem;font-weight:800;margin-bottom:2rem;animation:up .6s ease both}
        .r{display:grid;grid-template-columns:44rem 1fr 18rem;align-items:center;gap:3rem;font-size:4.4rem}.r span{color:var(--muted)}
        .b{height:7rem;border-radius:1.4rem;background:linear-gradient(90deg,var(--accent),var(--accent2));transform-origin:left;animation:grow 1.1s cubic-bezier(.2,.9,.2,1) both}
        .r b{font-variant-numeric:tabular-nums;animation:up .5s ease both}
        @media (orientation:portrait){.wrap{padding:0 7rem}.r{grid-template-columns:1fr 14rem;row-gap:1.4rem}.r span{grid-column:1/-1}}`,
        html: `<div class="wrap"><div class="h">${esc(v.title)}</div>${d.map((x, i) => `<div class="r"><span>${esc(x.label)}</span><div class="b" style="width:${(x.value / max * 100).toFixed(1)}%;animation-delay:${(0.4 + i * 0.25).toFixed(2)}s"></div><b style="animation-delay:${(1.1 + i * 0.25).toFixed(2)}s">${esc(x.value)}</b></div>`).join('')}</div>` }; } },
  { id: 'timeline', group: 'data', label: 'Etapas', dur: 5, fields: [F('items', 'Etapas (uma por linha)', 'textarea', 'Gravar\nMontar\nAfinar\nPublicar')],
    render: v => { const it = lines(v.items).slice(0, 6), n = it.length;
      return { css: `.wrap{position:relative;height:100%;display:flex;align-items:center;padding:0 14rem}.ln{position:absolute;left:14rem;right:14rem;top:50%;height:.5rem;background:var(--muted);opacity:.4}
        .ln i{position:absolute;inset:0;background:var(--accent);transform-origin:left;animation:grow ${(0.6 * n).toFixed(1)}s linear both .3s}
        .st{flex:1;position:relative;text-align:center}.st:before{content:"";display:block;width:5rem;height:5rem;margin:0 auto 4rem;border-radius:50%;background:var(--accent);box-shadow:0 0 0 1.2rem var(--bg);animation:pop .5s cubic-bezier(.2,1.4,.3,1) both;animation-delay:inherit}
        .st span{display:block;font-size:5rem;font-weight:700;animation:up .6s ease both;animation-delay:inherit}.st small{display:block;font-size:2.8rem;color:var(--muted);margin-bottom:1rem}
        @keyframes pop{from{transform:scale(0)}}
        @media (orientation:portrait){.wrap{padding:0 5rem}.ln{left:5rem;right:5rem}.st span{font-size:3.8rem}}`,
        html: `<div class="wrap"><div class="ln"><i></i></div>${it.map((x, i) => `<div class="st" style="animation-delay:${(0.3 + i * 0.6).toFixed(2)}s"><small>${i + 1}</small><span>${esc(x)}</span></div>`).join('')}</div>` }; } },
  { id: 'bullets', group: 'text', label: 'Lista de pontos', dur: 5, fields: [F('title', 'Título', 'text', 'O que muda'), F('items', 'Pontos (um por linha)', 'textarea', 'Corta pela fala\nLegendas em segundos\nEfeitos de cinema\nTudo no teu Mac')],
    render: v => ({ css: `.wrap{padding:0 18rem;height:100%;display:flex;flex-direction:column;justify-content:center;gap:4rem}.h{font-size:9rem;font-weight:800;margin-bottom:2rem;animation:up .6s ease both}
      .i{display:flex;align-items:center;gap:4rem;font-size:6rem;animation:right .6s cubic-bezier(.2,.9,.2,1) both}.i:before{content:"";flex:0 0 2.6rem;height:2.6rem;border-radius:.8rem;background:var(--accent)}`,
      html: `<div class="wrap"><div class="h">${esc(v.title)}</div>${lines(v.items).slice(0, 7).map((x, i) => `<div class="i" style="animation-delay:${(0.5 + i * 0.45).toFixed(2)}s">${esc(x)}</div>`).join('')}</div>` }) },
  { id: 'quote', group: 'text', label: 'Citação', dur: 5, fields: [F('quote', 'Citação', 'textarea', 'Finalmente um editor que corta as hesitações por mim.'), F('author', 'Autor', 'text', 'Ana, criadora de conteúdos')],
    render: v => ({ css: `.q{max-width:140rem;font-size:8rem;line-height:1.2;font-weight:600;text-align:center;animation:up 1s ease both .2s}.q:before{content:"“";display:block;font-size:22rem;line-height:.6;color:var(--accent);animation:pop .6s ease both}
      .a{margin-top:5rem;font-size:4.2rem;color:var(--muted);animation:up .7s ease both 1.2s}@keyframes pop{from{opacity:0;transform:scale(.4)}}`,
      html: `<div class="center"><div class="q">${esc(v.quote)}</div><div class="a">— ${esc(v.author)}</div></div>` }) },
  { id: 'code', group: 'text', label: 'Código a escrever', dur: 6, fields: [F('file', 'Nome do ficheiro', 'text', 'montagem.js'), F('code', 'Código', 'textarea', "const plano = planAutoEdit(palavras);\napplyCuts(projeto, plano.ranges);\nexportar(projeto, 'h264');")],
    render: v => ({ css: `.win{width:min(150rem,calc(100vw - 10rem));border-radius:2.6rem;background:#0d1117;box-shadow:0 6rem 16rem #000a;overflow:hidden;animation:up .7s ease both}.bar{padding:2.4rem 3.4rem;background:#161b22;color:#8b949e;font:3rem ui-monospace,Menlo,monospace}
      .bar:before{content:"● ● ●  ";color:#ff5f57}pre{margin:0;padding:5rem 5.4rem;font:4.2rem/1.55 ui-monospace,"SF Mono",Menlo,monospace;color:#e6edf3;white-space:pre-wrap;min-height:40rem}
      .k{color:#ff7b72}.s{color:#a5d6ff}.f{color:#d2a8ff}.c{display:inline-block;width:.6em;height:1.1em;vertical-align:-.15em;background:var(--accent)}`,
      html: `<div class="center"><div class="win"><div class="bar">${esc(v.file)}</div><pre id="code"></pre></div></div>`,
      js: `const SRC=${JSON.stringify(String(v.code || ''))};const hl=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/('[^']*'?|"[^"]*"?)/g,'<span class=s>$1</span>').replace(/\\b(const|let|function|return|await|async|if|else|for|import|from)\\b/g,'<span class=k>$1</span>').replace(/\\b([a-zA-Z_]+)(?=\\()/g,'<span class=f>$1</span>');
        window.addEventListener('nulls:seek',e=>{const n=Math.max(0,Math.floor((e.detail.t-.6)*28));document.getElementById('code').innerHTML=hl(SRC.slice(0,n))+'<span class=c style="opacity:'+(Math.floor(e.detail.t*2.2)%2?0:1)+'"></span>';});` }) },
  { id: 'lower', group: 'brand', label: 'Oráculo (nome e função)', dur: 5, alpha: true, fields: [F('name', 'Nome', 'text', 'Ana Silva'), F('role', 'Função', 'text', 'Realizadora')],
    render: v => ({ css: `.lt{position:absolute;left:10rem;bottom:14rem;display:flex;align-items:stretch;gap:2.4rem}.bar{width:1.2rem;background:var(--accent);transform-origin:bottom;animation:growy .5s cubic-bezier(.2,.9,.2,1) both .1s}
      .box{padding:2.6rem 4rem;background:var(--card);clip-path:inset(0 100% 0 0);animation:wipe .7s cubic-bezier(.7,0,.2,1) forwards .3s}.n{font-size:6.4rem;font-weight:800}.r{font-size:3.6rem;color:var(--muted);margin-top:.6rem}
      @keyframes wipe{to{clip-path:inset(0 0 0 0)}}@keyframes growy{from{transform:scaleY(0)}}`,
      html: `<div class="lt"><div class="bar"></div><div class="box"><div class="n">${esc(v.name)}</div><div class="r">${esc(v.role)}</div></div></div>` }) },
  { id: 'logo', group: 'brand', label: 'Revelação do logótipo', dur: 3.5, fields: [F('image', 'Logótipo (imagem)', 'image', ''), F('text', 'Nome (se não houver imagem)', 'text', 'NULLS'), F('tag', 'Frase', 'text', 'Edição de vídeo, no teu Mac')],
    render: (v, st, ctx) => ({ css: `.lg{height:30rem;max-width:120rem;object-fit:contain;animation:reveal 1.2s cubic-bezier(.7,0,.2,1) both .2s}.tx{font-size:20rem;font-weight:900;letter-spacing:.06em;animation:reveal 1.2s cubic-bezier(.7,0,.2,1) both .2s}
      .tg{margin-top:4rem;font-size:4.8rem;color:var(--muted);animation:up .8s ease both 1.3s}.glow{position:absolute;width:120rem;height:40rem;border-radius:50%;background:radial-gradient(var(--accent) 0,transparent 65%);opacity:.0;animation:glow 2s ease both .8s}
      @keyframes reveal{from{clip-path:inset(0 50% 0 50%);filter:blur(2rem);opacity:0}to{clip-path:inset(0 0 0 0);filter:none;opacity:1}}@keyframes glow{40%{opacity:.35}to{opacity:.12}}`,
      html: `<div class="center"><div class="glow"></div>${v.image ? `<img class="lg" src="${ctx.imageUrl(v.image)}">` : `<div class="tx">${esc(v.text)}</div>`}<div class="tg">${esc(v.tag)}</div></div>` }) },
  { id: 'grid', group: 'brand', label: 'Grelha de fotos', dur: 5, fields: [F('images', 'Imagens', 'images', []), F('title', 'Título', 'text', 'Os nossos projetos')],
    render: (v, st, ctx) => { const ims = (v.images || []).slice(0, 6); const n = Math.max(ims.length, 6);
      return { css: `.g{position:absolute;inset:6rem;display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(2,1fr);gap:3rem}.g i{border-radius:2.4rem;background:center/cover;animation:zoom 1s cubic-bezier(.2,.9,.2,1) both}
        .h{position:absolute;left:0;right:0;bottom:8rem;text-align:center;font-size:10rem;font-weight:900;text-shadow:0 1rem 5rem #000c;animation:up .8s ease both 1.6s}@keyframes zoom{from{opacity:0;transform:scale(1.25)}}`,
        html: `<div class="g">${Array.from({ length: n }, (_, i) => `<i style="background-image:${ims[i] ? `url('${ctx.imageUrl(ims[i])}')` : `linear-gradient(${40 + i * 50}deg,var(--accent),var(--accent2))`};animation-delay:${(0.1 + i * 0.15).toFixed(2)}s"></i>`).join('')}</div><div class="h">${esc(v.title)}</div>` }; } },
  { id: 'split', group: 'end', label: 'Antes / depois', dur: 4, fields: [F('a', 'Antes', 'text', 'Antes'), F('b', 'Depois', 'text', 'Depois'), F('imageA', 'Imagem antes', 'image', ''), F('imageB', 'Imagem depois', 'image', '')],
    render: (v, st, ctx) => ({ css: `.p{position:absolute;inset:0;display:flex;align-items:flex-end;padding:8rem;font-size:8rem;font-weight:900;background:center/cover}.a{background-color:var(--card)}
      .b{background-color:var(--accent);color:var(--bg);clip-path:inset(0 0 0 100%);animation:wipeL 1.4s cubic-bezier(.7,0,.2,1) forwards 1s;justify-content:flex-end}.ln{position:absolute;top:0;bottom:0;width:.6rem;background:#fff;left:100%;animation:ln 1.4s cubic-bezier(.7,0,.2,1) forwards 1s}
      @keyframes wipeL{to{clip-path:inset(0 0 0 50%)}}@keyframes ln{to{left:50%}}`,
      html: `<div class="p a" style="${v.imageA ? `background-image:url('${ctx.imageUrl(v.imageA)}')` : ''}">${esc(v.a)}</div><div class="p b" style="${v.imageB ? `background-image:url('${ctx.imageUrl(v.imageB)}')` : ''}">${esc(v.b)}</div><div class="ln"></div>` }) },
  { id: 'cta', group: 'end', label: 'Encerramento com chamada', dur: 4, fields: [F('title', 'Título', 'text', 'Experimenta hoje'), F('button', 'Botão', 'text', 'Descarregar'), F('url', 'Endereço', 'text', 'nulls.app')],
    render: v => ({ css: `.t{font-size:12rem;font-weight:900;animation:up .7s ease both .1s}.btn{margin-top:6rem;padding:3.4rem 7rem;border-radius:99rem;background:var(--accent);color:var(--bg);font-size:5rem;font-weight:800;animation:pop .6s cubic-bezier(.2,1.4,.3,1) both .7s, pulse 1.2s ease-in-out infinite 1.6s}
      .u{margin-top:4rem;font-size:4rem;color:var(--muted);animation:up .6s ease both 1.1s}@keyframes pop{from{opacity:0;transform:scale(.5)}}@keyframes pulse{50%{transform:scale(1.05)}}`,
      html: `<div class="center"><div class="t">${esc(v.title)}</div><div class="btn">${esc(v.button)}</div><div class="u">${esc(v.url)}</div></div>` }) },
];

export const sceneDef = id => SCENES.find(s => s.id === id) || null;
export const sceneDefaults = id => Object.fromEntries((sceneDef(id)?.fields || []).map(f => [f.k, f.def]));

// Guião de tempo injetado em todas as páginas (modelos e HTML próprio)
export const TIME_RUNTIME = `(()=>{const N=window.__nulls={t:0,seek(t){N.t=t;for(const a of document.getAnimations()){try{a.pause();a.currentTime=t*1000;}catch(e){}}
window.dispatchEvent(new CustomEvent('nulls:seek',{detail:{t}}));if(typeof window.seek==='function')window.seek(t);return t;}};
const go=()=>N.seek(N.t);if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',go);else go();})();`;

function styleVars(st, { brand } = {}) {
  const s = { ...st };
  // cores da marca: [texto, destaque, (fundo)]
  if (st.brand && brand) { const c = brand.colors || []; if (c[0]) s.fg = c[0]; s.accent = c[1] || c[0] || s.accent; s.accent2 = c[2] || s.accent2; if (c[3]) s.bg = c[3]; if (brand.font) s.font = `"${brand.font}", ${s.font}`; }
  return s;
}

// Página completa de um modelo. ctx: { W, H, transparent, brand, imageUrl(assetId) → URL }
export function buildSceneHtml(id, values = {}, styleId = 'noite', ctx = {}) {
  const def = sceneDef(id); if (!def) throw new Error(`Cena desconhecida: ${id}`);
  const v = { ...sceneDefaults(id), ...values };
  const st = styleVars(SCENE_STYLES[styleId] || SCENE_STYLES.noite, ctx);
  const W = ctx.W || 1920, H = ctx.H || 1080;
  const transparent = ctx.transparent ?? !!def.alpha;
  const out = def.render(v, st, { imageUrl: ctx.imageUrl || (x => x), W, H });
  const glow = st.glow ? 'text-shadow:0 0 2rem var(--accent),0 0 6rem var(--accent2);' : '';
  const metal = st.metal ? 'background-image:radial-gradient(120% 80% at 50% 0%,#2a2a30 0,var(--bg) 60%);' : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
:root{--bg:${st.bg};--fg:${st.fg};--muted:${st.muted};--accent:${st.accent};--accent2:${st.accent2};--card:${st.card};--font:${st.font}}
html{font-size:${(Math.min(W, H) / 1080 * 10).toFixed(4)}px}
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:${transparent ? 'transparent' : 'var(--bg)'}}
body{color:var(--fg);font-family:var(--font);-webkit-font-smoothing:antialiased;position:relative;${transparent ? '' : metal}${glow}}
${st.border ? '.card,.win,.c,.box,.dev{border:.6rem solid #000;box-shadow:1.6rem 1.6rem 0 #000!important;border-radius:0!important}' : ''}
.center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 8rem}
@keyframes up{from{opacity:0;transform:translateY(6rem)}to{opacity:1;transform:none}}
@keyframes right{from{opacity:0;transform:translateX(-10rem)}to{opacity:1;transform:none}}
@keyframes grow{from{transform:scaleX(0)}}
${out.css}</style></head><body>${out.html}<script>${TIME_RUNTIME}${out.js || ''}</script></body></html>`;
}

// HTML próprio (por exemplo escrito por um agente): junta o guião de tempo e fixa o tamanho
export function wrapCustomHtml(html, { W = 1920, H = 1080, transparent = false } = {}) {
  let s = String(html || '');
  if (!/<html[\s>]/i.test(s)) s = `<!doctype html><html><head><meta charset="utf-8"></head><body>${s}</body></html>`;
  const head = `<style>html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;${transparent ? 'background:transparent!important;' : ''}}</style>`;
  s = /<head[^>]*>/i.test(s) ? s.replace(/<head[^>]*>/i, m => m + head) : s.replace(/<html[^>]*>/i, m => m + '<head>' + head + '</head>');
  const rt = `<script>${TIME_RUNTIME}</script>`;
  return /<\/body>/i.test(s) ? s.replace(/<\/body>/i, rt + '</body>') : s + rt;
}
