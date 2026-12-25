# Sonic Unleashed no navegador, com multiplayer e Tails Werehog

Pedido (25/12/2026): gameplay da versão PS3/360, dentro do site, 2 jogadores, o segundo é o Tails Werehog
(cópia do Werehog do Sonic com outro modelo).

## Feito
- `sonic/`: página de teste do aparelho. `sonic/sw.js` põe COOP/COEP (o GitHub Pages não põe), só nessa pasta.
- PC do Sandro (i7-1255U, Iris Xe, 16 GB), Chrome: tem todos os recursos; carga sintética 5,6 ms/quadro em 720p.
  Isso NÃO prevê o FPS do jogo.

## Falta para começar o port
- Arquivos da cópia do usuário: Xbox 360 US ou EU (JP não serve) + title update. O código C++ é gerado do default.xex.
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
