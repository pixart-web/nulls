# Nulls - Video Editor — Especificação

Plataforma desktop para gravar, editar, converter e publicar vídeo. O recorte automático por IA está integrado na mesma linha de tempo da edição manual, da captura e da conversão.

Este documento é o resumo da especificação de engenharia. A especificação completa inclui 35 requisitos funcionais, o organigrama, a arquitetura, o modelo de dados e os testes de aceitação. As funcionalidades foram mapeadas a partir dos catálogos públicos de produtos de referência no mercado de edição de vídeo e de recorte automático por IA.

> **Estado de implementação (v0.4.0):** 13 dos 14 módulos implementados; a publicação nas redes fica de fora por decisão do dono do produto. Ver [Estado atual](#estado-atual-v040).

## Funcionalidades da plataforma

| Módulo | Funcionalidades |
|---|---|
| **Importação e biblioteca** | Vídeo, áudio, fotografias, legendas, fontes e LUTs. Importação em lote, pastas vigiadas, importação automática de fontes autorizadas, deteção de duplicados, proxies e recuperação de ligações a ficheiros movidos. |
| **Gravação e captura** | Monitor, janela ou região, webcam, microfone e áudio do sistema em pistas separadas. Gravação agendada, atalhos, pausa, contagem decrescente, desenho em direto, destaque de cliques e teclas, capturas de ecrã e digitalização de VHS com equipamento compatível. |
| **Editor multipista** | Corte ao fotograma, divisão, união, edição com deslocação automática dos clips seguintes, marcadores, agrupamento e bloqueio. Crop, rotação, alteração de velocidade, reprodução inversa, congelamento, animação por fotogramas-chave e pré-visualização. |
| **Imagem e efeitos** | Transições, títulos, stickers, sobreposições, máscaras, picture-in-picture, ecrã dividido, modos de mistura, chroma key, seguimento de objetos, remoção de fundo, correção de cor, LUTs, estabilização e redução de ruído visual. Montagem automática de fotos e vídeos com música e templates editáveis. |
| **Áudio** | Gravação de voz, mistura, equalização, compressão, normalização, fades, redução automática da música durante a fala, extração de áudio e sincronização. Limpeza de ruído, vento, eco, silêncios, muletas verbais e tomadas repetidas. |
| **Transcrição e legendas** | Transcrição multilingue com tempos por palavra e identificação de intervenientes. Seleção de frases para cortar ou reorganizar o vídeo. Legendas animadas, destaques, emojis, estilos por interveniente, censura por dicionário e exportação SRT/VTT. |
| **Recorte automático por IA** | Deteção de momentos a partir da fala, imagem, som e atividade em cena. Pesquisa por tema, intervalo, duração ou instrução em linguagem natural. Sugestões de gancho e CTA, ordenação com justificação e refinamento por novo pedido. Abrange entrevistas, webinars, desporto, gameplay e vídeo sem diálogo. |
| **Reenquadramento** | Versões 9:16, 1:1, 16:9 e formatos personalizados. Seguimento do orador ou objeto, layouts para entrevistas e ecrã partilhado, mudanças por cena, margens de segurança e correções manuais. |
| **IA criativa e idiomas** | Pesquisa e inserção de B-roll da biblioteca, geração local de imagens e vídeo, locução, tradução, dobragem, síntese de efeitos sonoros, correção de contacto visual e aumento de resolução. As operações propostas ficam disponíveis para revisão. |
| **Marca e recursos** | Identidades por cliente, logótipos, cores, fontes, vocabulário, introduções, finais, música, efeitos, templates e bibliotecas privadas. Aplicação individual ou em lote. |
| **Conversor e utilitários** | Conversão e compressão em lote de vídeo, áudio e imagem. Presets por canal e dispositivo, controlo de resolução e codecs, união sem recodificação quando compatível, extração de fotogramas, GIFs e gestão de faixas. Leitor integrado e ferramentas históricas de CD/DVD/Blu-ray para suportes compatíveis e sem proteção. |
| **Renderização e exportação** | Ficheiros individuais ou em lote, perfis até 4K nos formatos validados, capas, legendas e exportação XML para fluxos Premiere Pro e DaVinci Resolve. O pacote inclui os meios de origem e espaço para ajustar os cortes. |
| **Publicação e métricas** | Calendário, publicação imediata ou agendada, múltiplos perfis, títulos, descrições, hashtags e capas por canal. Histórico, estado por publicação, métricas disponíveis e tendências com indicação da fonte. |
| **Equipa e automação** | Espaços de trabalho, subequipas, permissões, comentários com marca temporal, revisão, aprovação e partilha revogável. API própria, CLI, webhooks, integração com CMS, automações internas, autosave, auditoria e restauro. |

O documento identifica o comportamento esperado de cada módulo e os pontos que dependem de validação: a qualidade dos modelos, os formatos e a disponibilidade por sistema operativo.

## Como tudo funciona no mesmo projeto

Por exemplo, gravas uma entrevista com câmara e microfone, corriges a cor e limpas o áudio na linha de tempo. O motor de IA encontra os momentos com potencial para clips, explica a seleção e cria versões verticais. Cada clip abre como uma sequência editável ligada ao original. Podes recuperar segundos antes do corte, corrigir uma palavra, ajustar o enquadramento, inserir B-roll e aplicar a identidade do cliente. Depois da aprovação, exportas o vídeo longo e agendas os clips a partir do mesmo projeto.

## Como fica autónomo

A arquitetura usa um núcleo multimédia partilhado para a pré-visualização e a exportação. A aplicação inclui as bibliotecas de captura, edição, conversão e inferência, além de modelos com instalação offline. Os efeitos, transições e templates são recursos nativos. A edição, a legendagem, a IA local e a renderização funcionam sem plugins externos e sem APIs pagas de IA.

A publicação depende do destino:
- Enviar um vídeo para o Instagram ou obter métricas do YouTube exige ligação, autorização da conta e suporte da API oficial. Os conectores são implementados dentro da plataforma.
- Agendar com o computador desligado exige um servidor próprio opcional, onde o trabalho corre.
- Para canais sem publicação direta, a aplicação gera um pacote com vídeo, capa, texto e legendas.

## Estado atual (v0.6.0)

| Módulo | Estado | Notas |
|---|---|---|
| Importação e biblioteca | ✅ | Lote, pastas vigiadas, ligação por caminho, duplicados, proxies, religação, descrição visual por IA, pesquisa pelo que é dito e pelo que se vê. |
| Gravação e captura | ✅ | **Teleponto** (segue a voz, espelho, sempre por cima e excluído da captura na app), Ecrã/janela/região, webcam, micro, áudio do sistema, agendamento, pausa, contagem, atalho global, desenho em direto, capturas, placas de captura/VHS, **destaque de cliques e atalhos de teclado** (sobreposições editáveis; o texto escrito só com autorização explícita). |
| Editor multipista | ✅ | Todas as operações listadas, com **recorte visual** da imagem e **acrescentar imagens** (botão Imagem, tecla I): entre planos em ecrã inteiro (empurra o resto do vídeo; a música fica), por cima do vídeo ou como logótipo num canto (PNG transparente sem fundo), com duração, «até ao fim do vídeo», imagem inteira ou a preencher e zoom lento. **Transições** entre vídeos e imagens (50, em 5 grupos: fundidos, limpezas, empurrar e cobrir, formas, zoom e desfocagem; pré-visualização animada, aplicar a todos os cortes ou aleatórias; o clip anterior continua por baixo, com o último fotograma se o vídeo acabar). **Animações** de clip: 16 de entrada, 16 de saída, 7 contínuas e 6 de panorâmica/zoom, iguais no visor e na exportação. **Efeitos** (29, em 8 categorias: cinema, cor, retro, distorção, luz, movimento, artístico, redes sociais) numa pista «Efeitos» que se aplica a todo o vídeo por baixo, durante o tempo do clip de efeito (os textos e as legendas ficam por cima): galeria com miniaturas animadas, pesquisa, favoritos, clique ou arrastamento, intensidade e parâmetros próprios, ligar/desligar e comparar com o original. A exportação usa filtros do FFmpeg; o visor aproxima-os com filtros CSS/SVG. |
| Imagem e efeitos | ✅ | Inclui **modos de mistura** (ecrã, multiplicar, sobrepor, luz suave, clarear, escurecer, adicionar, diferença) e **máscaras livres** (elipse, retângulo, retângulo arredondado, forma desenhada à mão, com borda suave e inversão). Inclui **seguimento de objetos** (Apple Vision) para gráficos e texto, **desfocagem de rostos e objetos seguidos**, **câmara lenta por interpolação**, **medidores de cor**, **HDR** (HLG/PQ, exportação HEVC 10 bits e conversão HDR↔SDR) e **multicâmara**. |
| Áudio | ✅ | **Sincronização por forma de onda**, **voz de estúdio**, ducking com níveis, **deteção de ritmo e cortes à batida**, **biblioteca de 20 efeitos sonoros** sintetizados localmente. |
| Transcrição e legendas | ✅ | Inclui **identificação de intervenientes** local (impressão vocal MFCC + tom, agrupamento automático ou pelo número indicado), nomes e cores editáveis, legendas com cor por interveniente. |
| Recorte automático por IA | ✅ | — |
| Reenquadramento | ✅ | — |
| IA criativa e idiomas | 🟡 | **Geração de vídeo com ComfyUI** (local ou na rede, qualquer workflow de vídeo exportado em API format; também imagem com o workflow incluído) e **MiniMax H3 / Hailuo 03** (nuvem, pago: texto→vídeo e imagem→vídeo até 2K, 4–15 s, com som), usáveis também nas cenas do vídeo a partir de texto. Locução, tradução, dobragem, **descrição visual da biblioteca e pesquisa semântica de B-roll**, **vídeo a partir de texto** (guião → narração → cenas da biblioteca ou imagens geradas → projeto editável), **geração de imagem** quando existe um gerador local (modelo de imagem do Ollama ou Apple Image Playground). Workflows ComfyUI de **som** (efeitos sonoros por IA) e **vídeo → vídeo** (ex.: correção do olhar com LivePortrait); a correção do olhar depende do workflow importado. A geração de vídeo depende de um ComfyUI com modelos de vídeo ou de uma conta MiniMax. |
| Marca e recursos | ✅ | — |
| Conversor e utilitários | ✅ | **Conversão de formato em lote** com ficheiros arrastados diretamente para o ecrã: vídeo para MP3, M4A, WAV, AIFF, FLAC, Apple Lossless ou Opus; vídeo para MP4, MOV, MKV, WebM, AVI, WMV ou MPEG-2; áudio para outro formato de áudio. Guarda na pasta escolhida com o nome original, sem substituir ficheiros, e recusa com o motivo o que não serve (ex.: vídeo sem som para MP3). Inclui **DVD-Video** (autoplay, PAL/NTSC), **CD de áudio**, **discos de dados CD/DVD/Blu-ray** em ISO, gravação com o gravador do Mac e **importação de DVD, Blu-ray e CD sem proteção**. |
| Renderização e exportação | ✅ | — |
| Publicação e métricas | ⛔ | Fora do âmbito, por decisão. |
| Equipa e automação | ✅ | **Contas e papéis** (administrador, editor, revisor, visualizador), **espaços de trabalho com subequipas**, acesso opcional pela rede local com login, **estados de revisão** (rascunho, em revisão, alterações pedidas, aprovado), **links de revisão revogáveis** com prazo, comentários com autor e marca temporal, API, CLI, webhooks, versões e registo de atividade com o autor de cada ação. |
| Fiabilidade | ✅ | Gravação automática por revisões (as gravações correm uma de cada vez e «Guardado» só aparece quando a última edição chegou ao disco), exportação e pré-visualização bloqueadas se a gravação falhar, **cópia do projeto no momento em que se carrega em Exportar** (o que se edita depois não entra), escrita atómica, **cópias de segurança diárias** com restauro, recuperação automática se o estado ficar corrompido, **testes automáticos com CI** no GitHub e **aviso de novas versões**. |
