# Nulls - Video Editor

App de Mac para gravar, editar, recortar com IA, melhorar, legendar e converter vídeo. Funciona 100% no computador, sem serviços pagos de IA. A especificação completa do produto está em [docs/ESPECIFICACAO.md](docs/ESPECIFICACAO.md).

## Instalar

Abre `dist/Nulls-Video-Editor-<versão>-arm64.dmg` e arrasta a app para Aplicações. Precisa de um Mac com Apple Silicon e macOS 13 ou mais recente.

Tudo vem dentro da app: FFmpeg, ffprobe, whisper.cpp com o modelo de voz multilingue, e o `nulls-helper` (Apple Vision + CoreText). Não precisa de Homebrew.

O ComfyUI e o MiniMax H3 são opcionais e servem para gerar vídeo (e imagem, no caso do ComfyUI). O ComfyUI liga-se pelo endereço configurado em Definições, com workflows exportados em "API format" e marcadores como `{{prompt}}`. O MiniMax é pago por vídeo e envia o texto e as imagens de partida para os servidores da MiniMax.

O Ollama é opcional. Se estiver a correr com um modelo instalado, o recorte por IA usa-o para escolher e justificar os momentos e para traduzir. Sem ele, o recorte usa a análise de sinais e a tradução fica indisponível.

## Módulos

| Módulo | O que faz |
|---|---|
| **Biblioteca** | Vídeo, áudio, imagens, legendas, fontes e LUTs, com importação por caminho (sem cópia). Deteção de duplicados, pastas vigiadas, proxies automáticos para formatos pesados, religação de ficheiros movidos, etiquetas e pesquisa pelo que é dito. |
| **Editor multipista** | Pistas de vídeo, áudio, texto e efeitos. Modos de mistura e máscaras livres. Corte ao fotograma, divisão, edição com deslocação dos clips seguintes, snapping, marcadores, grupos e bloqueio. Desfazer/refazer, copiar/colar, gravação automática fiável (só mostra «Guardado» quando a última edição está gravada, e não exporta se a gravação falhar), versões e cópias de segurança diárias. Velocidade, inversão, congelamento, câmara lenta suave por interpolação, escala/posição/rotação/opacidade/recorte, Ken Burns, PiP e ecrã dividido. Fades, correção de cor por clip, LUT, chroma key, estabilização e reenquadramento inteligente. **Recorte visual** (tecla C): escolhe com o rato a parte da imagem que fica, por exemplo para tirar a barra do navegador, e preenche o quadro ou ajusta o projeto ao recorte. **Acrescentar imagens** (tecla I): entre planos em ecrã inteiro, por cima do vídeo ou como logótipo num canto, com duração e zoom lento. **50 transições** entre vídeos e imagens (fundidos, limpezas, empurrar, formas, zoom) e **animações** de entrada, saída e contínuas (deslizar, cair, vórtice, ressalto, pulsar…), com pré-visualização animada. **39 efeitos visuais** numa pista própria (cinema 35 mm, anamórfico, VHS, Super 8, glitch, separação RGB, prisma, brilho, fugas de luz, reflexo de lente, neblina, **chuva, neve, poeira, fagulhas e bokeh**, pintura a óleo, cor única, correção seletiva, nitidez, tremer, arrasto, esboço, banda desenhada, flash…): galeria com miniaturas animadas, pesquisa, categorias e favoritos, aplicação com um clique ou por arrastamento, e intensidade e afinação de cada efeito no inspetor, com «Comparar com o original». **Fotogramas-chave** (◇ ao lado de escala, posição, rotação, opacidade e intensidade dos efeitos) com **editor de curvas** (linear, suave, entrada, saída, degrau e Bézier com pegas). **Assistente de edição**: pede por palavras («põe legendas de 2 palavras», «efeito neve em todo o vídeo», «formato vertical») e o assistente aplica, num só passo que ⌘Z desfaz; usa o modelo local do Ollama e, sem ele, regras em português. Interface com barra de ícones e painéis redimensionáveis (arrastar a margem; duplo clique repõe). **Multicâmara** com sincronização pelo som, cortes em direto (teclas 1–9) e automáticos por quem fala. **Medidores** (forma de onda, RGB, vetorscópio, histograma). **Sincronização por forma de onda**, **cortes ao ritmo da música**, **seguimento de objetos** para gráficos e texto, **desfocagem de rostos e matrículas**, **modelos animados** da marca, **biblioteca de efeitos sonoros** e **reprodução fluida** (pré-visualização acelerada por hardware). |
| **Montagem automática** | Um só passo a partir da fala: tira muletas («hum», «tipo» isolado — sem cortar o artigo «um»), arranques falhados, tomadas repetidas e pausas, com micro-fades em cada corte. Pré-visualiza a lista de cortes com o motivo, verifica que nenhum corta uma palavra que fica, e pode aplicar um look de cor e legendas rápidas. |
| **Analisar** | Lê um vídeo de referência plano a plano: cortes, duração de cada plano, ritmo (lento → frenético), gancho, cores dominantes, luz, movimento, texto no ecrã (Apple Vision), fala e música (BPM, cortes na batida). Exporta tudo em **VIDEO.md**, um formato que um agente de IA pode ler, e **recria a montagem com os teus clips**: os mesmos tempos, os textos nos mesmos sítios, o look mais próximo e a tua música. |
| **Cenas animadas** | Separador «Cenas» no editor: 16 planos de motion design feitos em HTML e CSS (título cinético, separador, cartão em destaque, ecrã de produto, baralho, número a contar, gráfico de barras, etapas, lista, citação, código a escrever, oráculo, logótipo, grelha de fotos, antes/depois, chamada final) em 8 estilos (incluindo o da marca), com pré-visualização animada. Também aceita **HTML próprio**. Cada cena é desenhada fotograma a fotograma pelo Chromium da app, isolada e sem rede, e entra na biblioteca como vídeo (com transparência, em ProRes 4444, para ficar por cima do vídeo). |
| **Transcrição e legendas** | whisper.cpp local com tempos por palavra e identificação de intervenientes. Edição pelo texto: selecionar palavras e cortar; remover muletas, silêncios e tomadas repetidas. Legendas animadas com destaque da palavra atual (5 estilos), censura por dicionário, SRT/VTT. |
| **Clips IA** | Encontra os melhores momentos a partir da fala, do volume, das mudanças de cena e do movimento. Aceita um pedido em linguagem natural e ordena os momentos com justificação, gancho e CTA. Cria projetos 9:16, 1:1, 4:5 ou 16:9 já reenquadrados e legendados. |
| **Reenquadramento** | Câmara virtual que segue o rosto ou o objeto em destaque (Apple Vision), com zona morta, suavização, cortes de cena e ajuste manual. |
| **Gravar** | Ecrã, janela ou região, webcam (ou placa de captura/VHS), microfone e áudio do sistema, cada um em pista separada. Contagem decrescente, pausa, agendamento, atalho global ⌘⇧R, desenho em direto, capturas de ecrã e destaque de cliques e atalhos.. **Teleponto** que segue a voz, fica por cima e não aparece na gravação. |
| **Melhorar** | Análise automática e correção de luz, cor, ruído e nitidez. Upscale até 4K, áudio normalizado para TV/redes e **voz de estúdio** (redução de ruído com RNNoise, de-esser, equalização e compressão). |
| **Converter** | Arrastar ficheiros e mudar o formato em lote: vídeo para MP3/M4A/WAV/AIFF/FLAC/Opus, vídeo para MP4/MOV/MKV/WebM/AVI/WMV/MPEG-2, áudio para áudio. Guarda na pasta escolhida com o nome original. Presets por canal e dispositivo, compressão para um tamanho alvo, remux sem perdas, extração de áudio, GIF e fotogramas, união sem recodificação quando compatível, escolha de faixa de áudio. |
| **Criar com IA** | Geração de vídeo com ComfyUI (local/rede, workflows próprios) ou MiniMax H3 (nuvem, pago, chave no Porta-chaves); vídeo a partir de texto (guião, narração, cenas e legendas), geração de imagem (com gerador local disponível), descrição visual da biblioteca e pesquisa semântica de B-roll, locução, tradução, dobragem e remoção de fundo. **Motion design e vídeos de lançamento**: a partir de um tema, de um site (a app abre-o, captura o ecrã e lê o texto) ou da pasta de um projeto (README, package.json e capturas), escreve o guião em cenas animadas, com narração e música opcionais, e monta um projeto editável; com o ComfyUI disponível, pode **gerar imagens para as cenas** (só local, nunca serviços pagos). Workflows ComfyUI de **som** (efeitos sonoros por IA) e **vídeo → vídeo** (ex.: correção do olhar para a câmara). |
| **Discos** | DVD-Video, CD de áudio e discos de dados (CD/DVD/Blu-ray) em ISO ou gravados no gravador do Mac; importação de discos sem proteção. |
| **Equipa** | Contas, papéis, espaços e subequipas, acesso pela rede local, estados de revisão e links de revisão revogáveis. |
| **Marcas** | Logótipo, cores, intro/final, música, estilo de legendas e vocabulário para a transcrição. Aplicação a um projeto ou a vários. |
| **Exportação** | Presets master, redes (−14 LUFS), TV (ProRes, −23 LUFS), HEVC e leve. Capa e SRT automáticos, exportação em lote, XML para Premiere/Resolve e pacote com os ficheiros originais.. **HDR** (HLG ou PQ, HEVC 10 bits) e conversão automática HDR↔SDR. |
| **Automação** | API HTTP local, linha de comandos (`node bin/nulls.mjs help`), **servidor MCP** para agentes de IA (Claude Code e outros: Definições → Agentes de IA), webhooks, registo de atividade e restauro de versões. |

## Agentes de IA (MCP)

O Nulls tem um servidor MCP (`bin/nulls-mcp.mjs`) que deixa um agente editar vídeo com a app: importar, transcrever, criar projetos, fazer a montagem automática, pôr efeitos e legendas, encontrar momentos, analisar uma referência e recriá-la, criar cenas animadas (modelos ou HTML próprio), fazer um vídeo de lançamento, exportar e medir o resultado. O comando para o Claude Code está em Definições → Agentes de IA. O servidor liga-se à app aberta ou, se não houver, arranca o motor sozinho.

## Desenvolvimento

```bash
npm install          # Electron + electron-builder
npm start            # versão web em http://localhost:4420
npm run app          # app desktop em modo de desenvolvimento
npm run vendor       # compila o nulls-helper e embute ffmpeg/whisper em vendor/
npm run dist         # vendor + DMG em dist/
npm test             # testes (sincronização, ritmo, HDR, multicâmara, cópias…)
npm run release      # publica o DMG como versão no GitHub (a app avisa quando há uma nova)
```

Os modelos ficam em `vendor/models/`: ggml-small-q5_1 (whisper.cpp) e cb.rnnn (RNNoise, para a voz de estúdio; descarregado pelo `npm run vendor`).

## Notas técnicas

- O FFmpeg do Homebrew não tem drawtext/libass. Os títulos e legendas são desenhados em PNG pelo `nulls-helper` (CoreText) e compostos com `overlay`/`concat`.
- A pesquisa de discos montados corre em processos separados com limite de tempo: um volume que não responde bloquearia o servidor.
- `colorbalance` com `pl=1` corrompe a cor quando há pixels no limite, por isso não é usado.
- O FFmpeg 9 não aceita `-filter_complex_script`. Usa-se a sintaxe `-/filter_complex <ficheiro>`.
- As cenas em HTML são desenhadas numa janela fora do ecrã do Electron: a página é pausada e levada a cada instante (`window.__nulls.seek(t)`; as animações CSS seguem sozinhas, código próprio ouve o evento `nulls:seek`), e cada fotograma vai para o FFmpeg. Fora da app (`npm start`, testes), arranca o Electron do projeto num processo à parte (`desktop/scene-worker.mjs`).
- Alguns modelos do Ollama não suportam JSON estruturado. O cliente tenta o modo estruturado e, se falhar, recorre ao texto livre.
