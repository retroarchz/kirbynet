# Retomar: Kirby Nightmare in Dream Land — um mundo só (25/12/2026)

Responder SEMPRE em português. Mesmo jeito do Amazing Mirror (`kirbymundo.js`, ver
`hack-fonte/kirbycoop/RETOMAR-KIRBY-COOP.md`, fim): "Jogar sozinho", quem aparece no mesmo Wi-Fi entra no mundo do host,
só os botões viajam. Módulo do site: `nightmare.js` (raiz). Gancho na ROM: `mundo.py` -> `mundo.json` -> `embute.py`
(rodar os dois depois de mudar o mundo.py).

## Como o Nightmare funciona por dentro (achado nesta conversa, sem decompilação pública)

- Ghidra: `Downloads/ghidra-tools/rodar_nd.bat` descompila os endereços de `ghidra/lista.txt` em `ghidra/saida.c`
  (projeto `projnd`, ROM copiada para `ghidra-tools/nd.gba` porque o nome com parênteses quebra o .bat).
  `rom.py`: capstone, `refs(valor)` (quem carrega o literal), `bls(alvo)` (quem chama), `func_start`.
- Mesmo motor do AM, mas os jogadores ficam em LISTAS DE 4 (não numa struct por Kirby):
  - nº de jogadores 0x030023AC (1 no solo), jogador local 0x03002360 (câmera, painel, vida mostrada),
    cabo do jogo 0x0300243C (< 2 = sem cabo), bitmask de ativos 0x03002340.
  - botões segurados 0x03000F98[i], apertados 0x03001EB8[i] (entregues por 0x08002B8C, 1x por quadro do jogo, dentro da
    função de quadro 0x08002D18); 0x08040788 copia para o Kirby (0x03002458[i]).
  - vidas 0x02007D48[i], vida 0x02005588[i] (máx 0x02005580), habilidade 0x02004B50[i].
  - bloco do jogador 0x74 bytes em 0x03002170 + i*0x74; objetos 0x90 bytes em 0x03002790 (32 vagas), x/y no mundo em
    +0x48/+0x4A (+0x42 é de tela e difere entre aparelhos).
- Modos (0x030023D8): 5 = mapa das portas, 8 = dentro de uma fase, 6/7 trocas, 0x16 = fim de jogo, < 5 menus.
  Cada modo é um laço; a sala sai do laço quando 0x03002438 recebe um código: 3 = porta para outra sala da mesma fase,
  1 = porta de fase/mapa, 5 = pausa (quem pausou em 0x02004B60), 6 = morte. Destino: sala 0x03002468, mundo 0x0300238C,
  fase 0x030023EC; entrada x/y 0x020055E0/0x0200AEF0.
- Multiplayer original: cada GBA lê os 4 controles direto do cabo a cada quadro (sem a fila de 5 quadros do AM).
  As telas seguem cada uma o seu Kirby, mas o jogo original NÃO deixa os jogadores se afastarem mais que ~1 tela: a
  câmera do multiplayer (0x08028B8C) põe todos numa caixa em volta do meio deles (0x08029E24, caixa 0x030055F8) e cada um
  fica preso nela (0x03005640[i], 0x0802A42C). Sozinho a caixa é a sala inteira (0x03005628/0x0300562C).
- LIVRE (pedido do usuário, 25/12): mundo.py troca 0x08029E24 por "caixa = sala inteira", igual ao jogo sozinho. Cada um
  anda livre pela sala com a própria câmera; a conta só depende da sala, então continua igual nos aparelhos (teste
  `LONGE=1 node site.js`: 990 px de distância, 2848 quadros iguais). Portas continuam levando todos juntos (o jogo só
  carrega uma sala por vez; salas diferentes ao mesmo tempo seria reescrever o jogo).

## O que o site faz

- Gancho (0x08002B8C -> 0x087E3100, área zerada no fim da ROM): conta os quadros do jogo (0x0203FF60), soma das posições
  dos 32 objetos (0x0203FF68, para ver desencontro; o Nightmare não sorteia a cada quadro) e, ligado (0x0203FF64), põe os
  botões da fila (0x0203FF00, 8 x 12 bytes) nos 4 jogadores. 0x0203FF00+ é livre: o jogo limpa 0x0203BF00-0x0203FF00.
- Entrar: o host põe o nº de jogadores, vidas (+1, porque montar a sala com vida 0 conta como recomeço), e "sai pela porta"
  da própria sala com a entrada onde ele está (código 3 na fase, 1 no mapa). A cópia do motor vai ANTES da sala montar:
  o convidado põe o jogador local = o dele e cada aparelho monta a sala com a sua câmera/painel. Idêntico depois.
- Sair: o host monta a sala de novo com 1 jogador quando der (o Kirby do amigo some). Do meio de 3, os de depois descem.
- Folga do convidado: começa 3 quadros atrás do host; cada falta de linha aumenta (até 12), 4 s sem faltar diminui.
  Mesma folga posta no `kirbymundo.js` do AM (rede com variação 6: engasgos 637 -> 12).

## Testes (simulador, `teste/`)

- `site.js` (2 aparelhos; HUB=1 host no mapa, PORTA=1 passa por portas, PAUSA=1 convidado pausa, ATRASO/VAR/Q).
  Resultados: 3148 quadros do jogo iguais; mapa e porta para a fase juntos; rede 6+6 = 15 esperas; pausa do convidado
  aparece nas duas telas e ele mesmo despausa. A "1 diferença" que às vezes aparece é amostra no meio do quadro que
  monta a sala (não há pedido de cópia nova).
- `site3.js` (N=3): rosa, amarelo e vermelho; o do meio sai e o terceiro vira o amarelo; iguais.
- `worker2.js`: o engine-worker.js do site, 2 de uma vez: 60 fps nos dois, entra no mapa.
- `copia.js`, `recarga.js`, `recargahub.js`, `dois.js`, `local*.js`: os passos da descoberta.

## Não conferido

- Aparelhos reais. Entrar durante luta de chefe (a sala recarrega = chefe recomeça). Sub-jogos. Saves com progresso.
- Fases com tela que anda sozinha (0x0200B078 == 2 limitava o fundo da caixa pelo jogador mais baixo): agora vale a sala.
- O Kirby de cada um tem a cor da vaga (P2 amarelo, P3 vermelho, P4 verde): saindo o do meio, a cor do seguinte muda.
