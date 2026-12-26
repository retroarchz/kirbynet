# Sonic Unleashed no navegador, com multiplayer e Tails Werehog

Pedido (25/12/2026): gameplay da versão PS3/360, dentro do site, 2 jogadores, o segundo é o Tails Werehog
(cópia do Werehog do Sonic com outro modelo).

## Feito
- `sonic/`: página de teste do aparelho. `sonic/sw.js` põe COOP/COEP (o GitHub Pages não põe), só nessa pasta.
- PC do Sandro (i7-1255U, Iris Xe, 16 GB), Chrome: tem todos os recursos; carga sintética 5,6 ms/quadro em 720p.
  Isso NÃO prevê o FPS do jogo.
- Aba "PS3 (em teste)" no seletor do site: abre `sonic/`. `sonic/conferir.js` reconhece ISO/pacote de 360 (US/EU/JP),
  title update e DLC, e avisa se for PS3, PS2 ou Wii. Testado só com arquivos montados, não com o jogo real.
- `pc/UnleashedRecomp-Windows.zip`: v1.0.3 oficial, fora do git. Ainda não foi aberto.

## Decisão do Sandro (25/12): primeiro o jogo NORMAL rodando, só depois modificar
1. Recompiled no PC com os arquivos dele (vê se o PC aguenta). 2. Jogo normal no navegador. 3. Modificações.

## MUDANÇA (25/12, noite): usar a cópia de PS3, a pedido do Sandro (não pedir mais a de 360)
- Existe conversor: github.com/sp00nznet/ps3recomp (MIT; PPU e SPU -> C). O README diz que roda jogo só no Windows (D3D12);
  Linux/macOS ainda não com jogo comercial. Não achei versão dele para navegador nem projeto de Sonic Unleashed de PS3.
- **MELHOR BASE para o navegador: github.com/Caliko06/f1-championship-edition-browser** (F1 Championship Edition, PS3 -> WASM; site
  f1champs.cc). Traz conversor PPU/SPU, gráficos RSX -> WebGL2 (rsx_gl.cpp), som, leitura do disco aos poucos e multiplayer.
  Só li, não rodei. MIT, mas a base dele (mauricristiano95-hub/F1_CE_PS3) não tem licença: resolver antes de publicar código dela.
- aw514844-star/UnleashedRecomp-Web-Browser: a árvore do código só tem páginas de teste para navegador (webtest/), nenhum arquivo WASM/WebGPU.
- itzzace/gta4-web segue ativo (112 estrelas, 22/12).
- Referência de navegador: snuri00/ps2-web-recomp (PS2 -> WASM + WebGPU). Só vi na busca, não li o código.
- Em `pc/` (fora do git): `ps3recomp/`, `rpcs3/` (v0.0.44-20783, sha256 conferido com o do GitHub), `jogo/EBOOT.elf` (aberto pelo
  `rpcs3 --decrypt`), `disco/` (ISO em extração).
- EBOOT.elf: ELF64 PPC, entrada 0x2628D28, código 0x10000 + 0x25669C8 (~39 MB), dados 0x2580000.
- **Andamento (25/12, noite), tudo em `pc/` (fora do git):**
  - `disco/arquivos/` = disco aberto (abre_iso.py; o tar do Windows não abre essa ISO). `emsdk/` 7.0.5 e `venv/` (cmake, ninja).
  - `sonic-web/src` = cópia do F1 com o conversor ajustado: seções (.text 2, stubs 5, .opd 26), várias TOCs, 3 instruções VMX novas.
    `python tools/recomp.py` (PYTHONUTF8=1) -> 145.957 funções, 365 arquivos, 201 MB, nenhum salto perdido.
  - `runtime/sonic_ligas.cpp` (no lugar das partes do F1), `sonic_hle.cpp` (funções do PS3 que faltavam), cellResc no fim de hle_gcm.cpp.
  - Compilar: `bash sonic-web/compila.sh` (motor.txt = lista do motor; saída em saida/compila.txt). Usar SEMPRE o caminho de amb.sh:
    outro jeito de escrever o caminho do emsdk faz o Emscripten apagar as bibliotecas.
- **RODA NO NAVEGADOR (25/12, noite):** logos, Havok, tela de título e menu (NEW GAME), com teclado. Lento: 4 a 13 quadros/s no menu
  (900 desenhos por quadro), 50+ nas telas leves, medido no Chrome sem janela. Som sai, com falhas.
  - Testar: `node foto.js 30 60` (abre Chrome próprio, fotos em saida/webN.png, registro em saida/web.log). `TECLAS="54:Enter,64:Space"`,
    `OPC="?F1CE_LOG_CONSOLE=1"`, `JS="..."`. Para jogar: `python pagina/serve.py` e abrir http://127.0.0.1:8097 (Enter = Start, Espaço = ✕).
  - Recompilar motor: `bash web.sh arquivo...` (navegador) e `bash testa.sh 30 arquivo...` (sem tela, node; SONIC_DBG=1 = mais registro).
    Mudou kernel.h: recompilar tudo (`xargs -P 8 -L 1 bash ../obj/um.sh < ../obj/tudo.txt` em sonic-web/src).
  - Consertos que valem lembrar: viewport 0x0A20 = posição e 0x0A30 = tamanho (o motor do F1 lia trocado: tela preta);
    sys_vm precisa dos 256 MB inteiros (USER 288 MB, RSX em 0x27000000, motor em 0x37000000); fila LFQueue sentido 3 = descompactar,
    sentido 2 = entrega normal; cellSpursAttachLv2EventQueue liga porta a fila (física); a fila do som é esperada em
    cellAudioSetNotifyEventQueue; tarefas dormem até receber sinal; EventFlag 0 = OU, 1 = E; texturas/arquivos com o nome real do disco.
  - Falta: velocidade; saves (cellSaveDataFixedLoad2/Save2/ListAutoLoad/ListAutoSave); TaskExitCodeGet; sys_spu_image_import;
    trocar o objeto de teste ppu_077 pelo limpo; compilar ppu_184 com otimização.
- **No site (aba PS3, sonic/):** Sandro usa FIREFOX. Jogar pede a pasta JOGO-SONIC (raiz do projeto, fora do git, feita por
  pc/pasta_jogo.py com ligações, sem gastar espaço; web.sh refaz). sonic/sw.js pede cada arquivo à página (aba.js) e entrega ao jogo em
  `pacote/...`. Nada do jogo nem do motor vai para o GitHub. Teste no Firefox: fotoff.js (URL=http://127.0.0.1:8098/sonic/ PASTA=...).
  Para a nuvem: trocar só a origem em pergunta() do sw.js. Escolher a pasta na janela fica para o Sandro.
  Teclas: WASD andar, IJKL câmera, setas menu, Espaço/Z ✕, X ○, F □, C △, Enter Start.
- Ordem: 1. velocidade e saves. 2. hospedar trancado só para ele. 3. dois jogadores e Tails Werehog (só quando ele pedir).

## Caminho antigo (Xbox 360): o que faltava
- Arquivos da cópia do usuário: Xbox 360 US ou EU (JP não serve) + title update. O código C++ é gerado do default.xex.
- 25/12: o `Sonic Unleashed.7z` da pasta Downloads NÃO serve: é a ISO de PS2 (SLUS_218.46, 4,68 GB, sem default.xex).
- 25/12 (noite): `Sonic Unleashed(1).7z` (7,57 GB) é a ISO de PS3 americana (BLUS-30244, 8,35 GB). Amostra do começo do disco
  legível (PNG, DDS, vídeos sem criptografia; EBOOT.BIN é SELF). Não serve para o Recompiled, que só lê o default.xex de 360.
  Serviria para um emulador de PS3 no PC; não testado.
- Emscripten, clang e cmake não estão instalados neste PC.

## Bases (lidas, não rodadas)
- hedge-dev/UnleashedRecomp: port nativo (GPL-3.0). Não aceita código de IA: o nosso fica separado.
- itzzace/gta4-web: GTA IV de 360 em WASM + WebGPU (GPL-3.0). Melhor referência para a parte gráfica.
- kiniykun/sonicgen: Sonic Generations em WASM, incompleto.
- Jagoinin/Sonic-Unleashed-recompile-2-4-player-split-screen: vários jogos no mesmo PC trocam a pose por memória
  compartilhada. Só lê SonicRoot.model de Sonic.ar (sem Werehog); inimigos separados. Há acusação pública de cópia
  do trabalho do NextinFRFX (não verificada): esclarecer antes de publicar algo baseado nele.

## Ordem
1. Gerar o código e compilar para WASM. 2. Tela de título. 3. Fase da noite.
4. Pose do amigo por WebRTC (já usado em game.js/sitenet.js). 5. Tails Werehog. 6. Inimigos do host.

Nunca pôr arquivos do jogo nem código gerado dele no repositório.

## PRÓXIMO: 60 FPS (pedido do Sandro em 25/12/2026, adiado por ele para outro dia)

Prioridade dele: "PRIORIZE O 60FPS". Nada foi otimizado ainda; só o medidor ficou pronto, e nenhum perfil foi gravado (parou no meio).

- **Números de hoje:** menu 4 a 13 quadros por segundo no Chrome (cerca de 900 desenhos por quadro); telas leves 50 ou mais.
  No Firefox os logos ficaram entre 1 e 17. Há travadas ao montar shaders e carregar (um quadro de 7,7 s com 14 programas novos).
- **PC dele:** i7-1255U (2 núcleos fortes + 8 fracos) e vídeo integrado Iris Xe. Não prometer 60 antes de medir.
- **Começar por aqui**, em `hack-fonte/unleashed/pc/`:
  1. `bash liga_perfil.sh` liga a versão com nome das funções em `pagina/perfil/` (8 s; já feita uma vez). Refazer se o motor mudar.
  2. `TECLAS="50:Enter" node perfil.js 58 6` abre `pagina/perfil.html` no Chrome sem janela e grava `saida/perfil.txt`
     (quanto cada thread trabalha e em quais funções). O perfil.js ainda não rodou até o fim: conferir se funciona.
  3. Decidir pelo resultado se o limite é a CPU do jogo, o interpretador de SPU ou os desenhos (rsx_gl.cpp).
- **Candidatos, todos por confirmar no perfil:** ppu_184 compilado sem otimização (-O0); ppu_077 vem de obj/dbg_a.cpp; ligação em -O1;
  código de depuração em rsx_gl.cpp; SPU interpretado (traduzir os programas mais usados); juntar desenhos; guardar shaders prontos;
  resolução menor (F1CE_SCALE, hoje 1280x720).
- Também falta: save (cellSaveDataFixedLoad2/Save2) e som picotando.
- Medir também no Firefox (fotoff.js), que é o navegador que ele usa.

## 60 FPS: feito em 26/12/2026 (Firefox agora igual ao Chrome)

Firefox antes -> depois: logos 13-26 -> 60; carregamento 14-19 -> 120-165; titulo 10-15 -> ~27; menu -> ~40;
menu pesado (921 desenhos) 10-15 -> 17; filme 14 -> ~26 (o filme e de 30). Falta: logo em video 6-8, menu pesado.

- `relogio.cpp` (novo): no Windows, Atomics.wait com prazo dorme 15,6 ms mesmo pedindo 0,02 ms (medir em `pagina/sono.html`).
  Uma thread acorda cada espera na hora; ligado por `-Wl,--wrap=emscripten_futex_wait` e `emscripten_thread_sleep`. Gasta um nucleo.
- Imagem direta: a thread de video desenha na tela da pagina (`telaDireta` em aba.js, `web_pede_tela` em hle_gcm.cpp), no maximo
  2 quadros na frente. `?copia` na pagina de teste volta ao jeito antigo.
- FOTO TRAVA O FIREFOX: captureScreenshot durante a montagem dos efeitos trava o video 10 s por vez. Medir com `SEMFOTO=1 node fotoff.js`.
- F1CE_MSAA=1 (sem suavizacao) por padrao em pre_sonic.js. Meia resolucao quase nao ajuda (28 -> 30).
- Efeitos: lista guardada no navegador; da 2a abertura em diante sao montados no comeco e somem os 10-15 s parados no titulo.
- `sinal_linha` so olha a lista se a linha for de tarefa dormindo (era 31% da thread principal); registro repetido corta em 60 linhas.
- SPU: `aot.sh` traduz `spu/blocos*.txt` (gravar mais com F1CE_SPU_DUMP_BLOCKS). Perfil: `perfil.js`/`le_perfil.py` (Chrome), `perfilff.js`/`le_ff.py` (Firefox).
- Proximo: no menu pesado ninguem esta cheio, e fila de esperas (jogo -> SPU `linha_cadeia` -> leitor de comandos -> video);
  no logo em video, duas tarefas presas em `spu_aotc_133` (decodificador). 60 de verdade no jogo pede mexer no limite de 30 dele.

### Continuacao 26/12 de madrugada (titulo 28 -> 41 no Firefox, medido NA BATERIA)

- ANTES DE MEDIR: conferir a tomada (`Win32_Battery` BatteryStatus 1 = na bateria). Na bateria tudo cai e as medidas nao se comparam.
- Jogo num arquivo so: `pacote.py` gera `Sonic Unleashed.sonic` (7,9 GB, fora do Git); `web.sh` troca so o motor dentro dele (6 s).
  A pagina le o indice e o sw.js abre os blocos na hora. Os filmes ja sao comprimidos: apertar mais quase nao diminui.
- Nem o RPCS3 tem ajuste de 60 para este jogo: no PS3 ele roda sem trava. O que limita e so a velocidade do motor.
- Ajustes oficiais do RPCS3 que aliviam (enderecos da versao 1.02; a nossa e a 1.00, achar os equivalentes): borrao de movimento
  0xe234e8, desfoque 0xe5d7c4, sombras 0xe0464c, reflexos 0xe1eef0 (cada um vira `li r0,0`).
- Trabalhos graficos em paralelo (`Equipe` em hle_spurs.cpp, SONIC_SPUS=n) e preparo sem copiar 256 KB (188 -> 35 ms por segundo).
- Tradutor SPU separa os trechos por programa (`separa`): misturados, os grupos nunca valiam. Esse foi o ganho grande.
- Busca de nome de animacao e de chave (sub_01520990 em ppu_309.cpp): era 12-18% da thread principal.
- Ferramentas: `mede.sh "PARAMETROS" segundos "teclas"`; `SONIC_TRACO=segundos` + `traco.py` (linha do tempo de 200 ms); `arvore.py`, `ocupa.py`.
- Menu pesado (921 desenhos, 19): o jogo prepara ~19 ms, trabalhos ~8, programa de desenho ~8, um depois do outro. Proximo: encurtar esses tres.

### 26/12 de manha, na tomada

- MESMO motor, titulo a 59-65 logo apos ligar o carregador e a 31-44 depois de horas de teste (modo Equilibrado, nucleos a ~2 GHz de 4,7 e
  uso total baixo). Descartado como causa: trava nova x antiga (40 x 40), relogio (37 x 38), EcoQoS (`qos.ps1`). FALTA testar o modo de
  energia "Melhor desempenho" (configuracao do usuario: pedir antes de mudar). So comparar A/B seguido, nunca com medida de outra hora.
- Filmes .sfd sao gravados a 29,97: a meta neles e 30. Estavam em 20-26; as threads do CRI disputavam uma lwmutex e dormiam a cada troca.
  `sys_lwmutex_*` (hle_sys.cpp) agora e CAS + insistencia de 25 us antes de dormir (SONIC_INSISTE=0 desliga): 28-40.
- `relogio.cpp`: esperas de 1 ms ou mais usam um worker com mensagem + setTimeout(1) (passo de 1,6 ms no Firefox); so gira nas curtas
  (SONIC_BARATO=0 desliga). Sem ganho de fps medido; a ideia e nao esquentar um nucleo a toa.
- `espera_ff.py INI ATE`: em que cada thread ESPERA (relogio de parede), do perfil do `perfilff.js`. Foi o que achou a trava.
- Passagem titulo -> menu (921 desenhos): 34 com a maquina solta, 17 presa. Video do logo: 3-6 por uns 8 s (spu_aotc_133), proximo alvo.
- Desligar borrao/desfoque/sombras na 1.00: classes CFxMotionBlur, CFxDepthOfField, CFxShadowMap, CFxReflectionMap no EBOOT.

### 26/12 à tarde: vídeos lisos e começo sem travar (NA BATERIA, 35%)

Antes -> depois no Firefox: começo 2-6 -> 33-37; vídeo do logo 8 -> 60; filme da história 26-33 -> ~56-60; título ~38-41 (bateria); aviso de save (~800 desenhos) 14-24.

- Filmes: `filmes.py` converte os 28 .sfd para H.264 (`disco/.../FILMES`, fora do Git) + .sfd leve (mesmo som, imagem quase vazia). O navegador
  decodifica na placa (`Module.filmeWeb` em pre_sonic.js) e `filme_web.cpp` troca a imagem na textura. Sem WebCodecs usa o original.
- `sub_00C3F2C8` (CMovieDisplayer) dormia ~120 ms por quadro na conversão de cores em SPU: `sonic_quadro_filme` pula e carimba o número do quadro.
  ATENÇÃO: a chamada foi posta À MÃO em `generated/ppu_204.cpp` (0xC3F340); se traduzir de novo, repor:
  `if (!sonic_quadro_filme(c)) sub_00A63468(c);`
- Shaders: o Firefox compila cada um PARADO (GetLinkResult, sem paralelo nem cache). Eram ~15 s no começo, o pior 3,5 s. Agora `translate_fp(..., var)`
  gera leitura de textura enxuta conforme os registradores (sem sombra/gama/troca de canal quando não usa): ~7x mais rápido. SONIC_SEM_VARIANTE=1 volta;
  SONIC_MEDE_LINK=1 mede. Banco novo `programas2.bin`; preparo adiantado só em tela de carregamento (`prelink_step`).
- Aquecer funções (SONIC_AQUECE) não ajuda: desligado. A otimização do Firefox só vem após ~10 milhões de chamadas.
- `pacote.py` agora também acrescenta arquivos novos do disco; `pasta_jogo.py` refaz o lista.json. `func.py ENDERECO` mostra uma função do jogo.
- PRÓXIMO (título e menus): num quadro de 33 ms o jogo espera ~18 ms a tarefa 8 (programa de desenho, `spu_aotc_27`, ~1800 comandos por quadro);
  a placa está folgada. Caminho: reescrever em C++ a leitura de comandos dessa tarefa (47f0 -> 9730 -> dd60 -> 9788). Jogo em si: não medido ainda.

## RETOMAR AQUI (adiado pelo Sandro em 26/12/2026)

Ele testou o motor novo e disse que NÃO está com fluidez de jogo. Meta dele: **60 fps CAPADO** (travado em 60, sem oscilar). Quer pesquisa a fundo
antes de mexer ("falta saber os lugares certos pra buscar"). Não disse em que parte nem quantos fps viu. Ordem sugerida:

1. Medir a FASE em si, na tomada (nunca foi medida), com quadro a quadro (ms), não só a média: a oscilação é o que ele sente.
2. Pesquisar em código, não em fórum: UnleashedRecomp (como solta a lógica dos 30 e o que troca no desenho), RPCS3 (tarefas SPURS e
   leitura de comandos), outros jogos de PS3 recompilados, documentação do SPURS/GCM.
3. Tarefa 8 (`spu_aotc_27`): reescrever em C++ a leitura de comandos (~18 ms de espera num quadro de 33 ms no título).
4. Ritmo fixo: limitar a 60 com intervalo igual entre quadros; as telas de carregamento passam de 200 sem precisar.
5. Desligar borrão, desfoque, sombras e reflexos se ainda faltar.
