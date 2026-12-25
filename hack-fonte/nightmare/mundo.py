# Kirby Nightmare in Dream Land, um mundo só (nightmare.js): gancho na função que entrega os botões aos jogadores
# (0x08002B8C, 1 vez por quadro DO JOGO, chamada pela função de quadro 0x08002D18 em todos os laços do jogo).
# Conta os quadros do jogo, guarda uma soma das posições dos objetos (para ver desencontro) e, com a BANDEIRA ligada,
# tira da fila os botões dos 4 jogadores daquele quadro: segurados em 0x03000F98[i], apertados = novos - anteriores
# em 0x03001EB8[i]. Assim todos os aparelhos aplicam os mesmos botões no mesmo quadro do jogo.
# O jogo solo continua com o cabo desligado (0x0300243C < 2): o ramo do cabo (SIO) nunca roda.
import json, struct, sys
from pathlib import Path
AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parent / 'metaknight'))
from thumb import Asm

d = (AQUI.parents[1] / 'roms' / 'Kirby - Nightmare in Dream Land (USA).gba').read_bytes()
B, BASE, ENTRADA = 0x08000000, 0x087E3100, 0x08002B8C
assert all(x == 0 for x in d[BASE - B - 0x78:BASE - B + 0x200]), 'área não está livre'
# as 4 primeiras instruções (8 bytes) da função vão para o nosso código: push {r4-r7,lr}; mov r7,r8; push {r7}; sub sp,#4
DESLOCADAS = d[ENTRADA - B:ENTRADA - B + 8]
assert DESLOCADAS == bytes([0xF0, 0xB5, 0x47, 0x46, 0x80, 0xB4, 0x81, 0xB0]), DESLOCADAS.hex()

# memória livre (sempre zerada no jogo: o buffer de 16 KB em 0x0203BF00 termina em 0x0203FF00)
FILA = 0x0203FF00            # 8 x 12 bytes: {u32 quadro, u16 botões[4]}
CONTA, LIGADA, SORTEIO, ANT = 0x0203FF60, 0x0203FF64, 0x0203FF68, 0x0203FF6C   # ANT = 4 x u16 (segurados antes)
HELD, PRESS, OBJ = 0x03000F98, 0x03001EB8, 0x03002790
NFILA, NOBJ = 8, 32

a = Asm(BASE)
a.push(['r4', 'r5', 'r6', 'r7'], lr=True)
a.ldr_lit('r0', HELD); a.ldr_lit('r1', ANT)                       # guarda os segurados de antes (4 x u16)
a.ldr_i('r2', 'r0', 0); a.str_i('r2', 'r1', 0); a.ldr_i('r2', 'r0', 4); a.str_i('r2', 'r1', 4)
a.bl('original')
a.ldr_lit('r4', CONTA); a.ldr_i('r5', 'r4', 0); a.addi('r5', 1); a.str_i('r5', 'r4', 0)      # r5 = este quadro
# soma das posições (x | y << 16) dos objetos, misturada (x33)
a.ldr_lit('r0', OBJ + 0x48); a.mov('r1', 0); a.mov('r2', NOBJ)
a.label('soma')
a.ldr_i('r3', 'r0', 0); a.add_r('r1', 'r1', 'r3'); a.lsl('r3', 'r1', 5); a.add_r('r1', 'r1', 'r3')
a.addi('r0', 0x90); a.subi('r2', 1); a.bc('ne', 'soma')
a.ldr_lit('r0', SORTEIO); a.str_i('r1', 'r0', 0)
a.ldr_lit('r0', LIGADA); a.ldr_i('r0', 'r0', 0); a.cmpi('r0', 0); a.bc('eq', 'fim')
a.mov('r0', NFILA - 1); a.alu('and_', 'r0', 'r5'); a.mov('r1', 12); a.alu('mul', 'r0', 'r1')
a.ldr_lit('r1', FILA); a.add_r('r4', 'r0', 'r1')
a.ldr_i('r0', 'r4', 0); a.alu('cmp', 'r0', 'r5'); a.bc('ne', 'fim')
a.mov('r6', 0)
a.label('cada')
a.lsl('r0', 'r6', 1)
a.add_r('r1', 'r4', 'r0'); a.ldrh_i('r2', 'r1', 4)                  # r2 = botões do jogador r6 neste quadro
a.ldr_lit('r3', ANT); a.ldrh_r('r3', 'r3', 'r0')                    # r3 = segurados antes
a.ldr_lit('r7', HELD); a.strh_r('r2', 'r7', 'r0')
a.alu('bic', 'r2', 'r3')
a.ldr_lit('r7', PRESS); a.strh_r('r2', 'r7', 'r0')
a.addi('r6', 1); a.cmpi('r6', 4); a.bc('lt', 'cada')
a.label('fim')
a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r0']); a.bx('r0')
a.pool()
# a função original: as instruções deslocadas e o resto dela (volta para o 'bl' acima)
a.label('original')
for i in range(0, 8, 2): a.h(struct.unpack_from('<H', DESLOCADAS, i)[0])
a.ldr_lit('r3', (ENTRADA + 8) | 1); a.bx('r3')
a.pool()
codigo = a.build()
salto = struct.pack('<HHI', 0x4B00, 0x4718, BASE | 1)   # ldr r3,[pc,#0]; bx r3; .word gancho
assert ENTRADA % 4 == 0
# LIVRE: no multiplayer o jogo junta todos numa caixa em volta do ponto do meio deles (0x08029E24: meio +-0x50/0x78,
# dentro da sala) e ninguém sai dela (cada um fica preso a ~1 tela dos outros; a câmera de cada um também). Sozinho, a caixa
# é a sala inteira. A função passa a fazer igual ao jogo sozinho: caixa = limites da sala (0x03005628 x, 0x0300562C y).
# A conta continua igual em todos os aparelhos (só depende da sala): cada um anda livre pela sala com a própria câmera
LIVRE, SALA_LIM, CAIXA = 0x08029E24, 0x03005628, 0x030055F8
l = Asm(LIVRE)
l.ldr_lit('r0', SALA_LIM); l.ldr_i('r1', 'r0', 0); l.ldr_i('r2', 'r0', 4)
l.ldr_lit('r0', CAIXA); l.str_i('r1', 'r0', 0); l.str_i('r2', 'r0', 4); l.bx('lr')
l.pool()
livre = l.build()
assert len(livre) <= 0xC0
saida = {'fila': FILA, 'nfila': NFILA, 'conta': CONTA, 'ligada': LIGADA, 'sorteio': SORTEIO,
         'patches': [[BASE - B, list(codigo)], [ENTRADA - B, list(salto)], [LIVRE - B, list(livre)]]}
(AQUI / 'mundo.json').write_text(json.dumps(saida, separators=(',', ':')))
print(len(codigo), 'bytes em', hex(BASE))
