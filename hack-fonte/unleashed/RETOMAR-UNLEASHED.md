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
