# Kirby AM, um mundo só (kirbymundo.js): gancho no GetInput (1 vez por quadro DO JOGO, mesmo quando um quadro demora 2
# de vídeo). Conta os quadros do jogo e, com a BANDEIRA ligada, tira da fila os botões dos 4 Kirbys daquele quadro:
# assim todos os aparelhos aplicam os mesmos botões no mesmo quadro. Depois segue para o gancho do entra.py.
import json, struct, sys
from pathlib import Path
AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parent / 'metaknight'))
from thumb import Asm

d = (AQUI.parents[1] / 'roms' / 'Kirby & The Amazing Mirror (USA).gba').read_bytes()
B, BASE, ENTRADA = 0x08000000, 0x08F80700, 0x08152694
ENTRA = json.loads((AQUI / 'entra.json').read_text())
salto_entra = bytes(ENTRA['patches'][2][1])
assert ENTRA['patches'][2][0] == ENTRADA - B and salto_entra[:4] == bytes([0, 75, 24, 71])
ANTES = struct.unpack('<I', salto_entra[4:])[0]                       # gancho do entra.py (com o bit do Thumb)
assert all(x == 0xFF for x in d[BASE - B:BASE - B + 0x100]), 'área não está livre'

FILA = 0x0203EE00            # 64 x 16 bytes: {u32 quadro, u16 botões[4]}  (botões: 10 do GBA, 0x400 Especial, 0x800 Cutter)
CONTA, LIGADA, SORTEIO = 0x0203F9E0, 0x0203F9E4, 0x0203F9E8
RNG, REMOTO, ESPECIAL, CUTTER = 0x030068D8, 0x0203F900, 0x0203FFB8, 0x0203FFD0
# Meta Knight por botão (Shift no site, bit 0x1000): MKF[i] = 1 é Meta Knight (o hack do metaknight/build.py lê dali),
# MKBTN[i] = botão apertado neste quadro (da fila quando junto; sozinho o kirbymundo.js escreve o do jogador 0),
# MKANT[i] = como estava no quadro anterior. Troca na hora de apertar, igual em todos os aparelhos
# coroa do Kirby preto (tecla 1 no site, bit 0x2000): metaknight/aponta.py liga e desliga
COKEY = 0x0203FFE4
# mini Master Hand do Kirby preto (tecla V no site, bit 0x4000): metaknight/mao.py chama e guarda
MAOKEY = 0x0203FFF0
MKF, MKBTN, MKANT, PALETA_KIRBY = 0x0203F9F4, 0x0203F9F8, 0x0203F9FC, 0x0803E558

a = Asm(BASE)
a.push(['r0', 'r1', 'r2', 'r4', 'r5', 'r6'])
a.ldr_lit('r4', CONTA); a.ldr_i('r5', 'r4', 0); a.addi('r5', 1); a.str_i('r5', 'r4', 0)      # r5 = este quadro
a.ldr_lit('r0', RNG); a.ldr_i('r0', 'r0', 0); a.ldr_lit('r1', SORTEIO); a.str_i('r0', 'r1', 0)
a.ldr_lit('r0', LIGADA); a.ldr_i('r0', 'r0', 0); a.cmpi('r0', 0); a.bc('eq', 'fim')
a.mov('r0', 63); a.alu('and_', 'r0', 'r5'); a.lsl('r0', 'r0', 4); a.ldr_lit('r1', FILA); a.add_r('r4', 'r0', 'r1')
a.ldr_i('r0', 'r4', 0); a.alu('cmp', 'r0', 'r5'); a.bc('ne', 'fim')
a.mov('r6', 0)
a.label('cada')
a.lsl('r0', 'r6', 1); a.addi('r0', 4); a.add_r('r0', 'r0', 'r4'); a.ldrh_i('r2', 'r0', 0)        # r2 = botões do Kirby r6
a.lsl('r0', 'r2', 22); a.lsr('r0', 'r0', 22); a.mov('r1', 1); a.lsl('r1', 'r1', 31); a.alu('orr', 'r0', 'r1')
# só os humanos (0..n-1) recebem botões daqui: os do computador ficam com o 'cérebro' deles (0 = não mexe)
a.ldr_lit('r1', 0x0203AD30); a.ldrb_i('r1', 'r1', 0); a.alu('cmp', 'r6', 'r1'); a.bc('lo', 'humano'); a.mov('r0', 0)
a.label('humano')
a.lsl('r1', 'r6', 2); a.ldr_lit('r5', REMOTO); a.add_r('r1', 'r1', 'r5'); a.str_i('r0', 'r1', 0)
a.lsl('r0', 'r2', 21); a.lsr('r0', 'r0', 31); a.ldr_lit('r1', ESPECIAL); a.strb_r('r0', 'r1', 'r6')
a.lsl('r0', 'r2', 20); a.lsr('r0', 'r0', 31); a.ldr_lit('r1', CUTTER); a.strb_r('r0', 'r1', 'r6')
a.lsl('r0', 'r2', 19); a.lsr('r0', 'r0', 31); a.ldr_lit('r1', MKBTN); a.strb_r('r0', 'r1', 'r6')
a.lsl('r0', 'r2', 18); a.lsr('r0', 'r0', 31); a.ldr_lit('r1', COKEY); a.strb_r('r0', 'r1', 'r6')
a.lsl('r0', 'r2', 17); a.lsr('r0', 'r0', 31); a.ldr_lit('r1', MAOKEY); a.strb_r('r0', 'r1', 'r6')
a.addi('r6', 1); a.cmpi('r6', 4); a.bc('lt', 'cada')
a.label('fim')
# Shift: troca Meta Knight <-> Kirby de quem apertou agora; voltando a Kirby, o jogo recarrega a cor da tinta dele
a.push(['r4', 'r5', 'r6', 'r7'], lr=True)
a.mov('r6', 0)
a.label('mkcada')
a.ldr_lit('r4', MKBTN); a.ldrb_r('r0', 'r4', 'r6'); a.ldr_lit('r5', MKANT); a.ldrb_r('r1', 'r5', 'r6'); a.strb_r('r0', 'r5', 'r6')
a.cmpi('r0', 0); a.bc('eq', 'mkprox'); a.cmpi('r1', 0); a.bc('ne', 'mkprox')
a.ldr_lit('r4', MKF); a.ldrb_r('r0', 'r4', 'r6'); a.mov('r1', 1); a.alu('eor', 'r0', 'r1'); a.strb_r('r0', 'r4', 'r6')
a.cmpi('r0', 0); a.bc('ne', 'mkprox')
a.movh('r0', 'r6'); a.ldr_lit('r3', PALETA_KIRBY | 1); a.bl('mkvia')
a.label('mkprox')
a.addi('r6', 1); a.cmpi('r6', 4); a.bc('lt', 'mkcada')
a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r3']); a.movh('lr', 'r3')
a.pop(['r0', 'r1', 'r2', 'r4', 'r5', 'r6'])
a.ldr_lit('r3', ANTES); a.bx('r3')
a.label('mkvia'); a.bx('r3')
a.pool()
# redesenha(r0 = jogador): cenário e cores da sala em que ELE está, como a troca de sala do jogo faz (kirby.c). Quem
# recebe a cópia do mundo tem na tela o cenário da sala do host; estando em outra sala, ficava tudo embaralhado
a.label('redesenha')
a.push(['r4'], lr=True); a.h(0xB082)                                   # sub sp, #8 (os 2 ponteiros das cores)
a.movh('r4', 'r0'); a.h(0xA900); a.h(0xAA01)                           # r1 = sp, r2 = sp + 4
a.ldr_lit('r3', 0x080008AC | 1); a.bl('via')                           # LoadLevelGfx
a.h(0xA800); a.h(0xA901); a.ldr_lit('r3', 0x0803D250 | 1); a.bl('via')   # cores
a.ldr_lit('r3', 0x08003438 | 1); a.bl('via')
a.ldr_lit('r0', 0x668); a.alu('mul', 'r0', 'r4'); a.ldr_lit('r1', 0x02023530); a.add_r('r0', 'r0', 'r1')
a.ldr_lit('r3', 0x080019F8 | 1); a.bl('via')                           # refaz o desenho
a.h(0xB002); a.pop(['r4']); a.pop(['r0']); a.bx('r0')
a.label('via'); a.bx('r3')
a.pool()
# painel(): o painel da fase como o próprio jogo monta no começo da fase (sub_080338B4), para o jogador local de AGORA:
# setas de cada Kirby, ícone e cor das vidas, nome da rota, sem barra de inimigo. Desfaz o painel antigo (TaskDestroy)
a.label('painel')
a.push([], lr=True)
a.ldr_lit('r0', 0x03000010); a.ldr_i('r0', 'r0', 0); a.ldr_lit('r3', 0x08152C3C | 1); a.bl('via2')
a.ldr_lit('r3', 0x080338B4 | 1); a.bl('via2')
a.pop(['r0']); a.bx('r0')
a.label('via2'); a.bx('r3')
a.pool()
codigo = a.build()
salto = struct.pack('<HHI', 0x4B00, 0x4718, BASE | 1)
saida = {'mkf': MKF, 'mkbtn': MKBTN, 'mkant': MKANT, 'redesenha': a.labels['redesenha'] | 1, 'painel': a.labels['painel'] | 1, 'fila': FILA, 'conta': CONTA, 'ligada': LIGADA, 'sorteio': SORTEIO,
         'patches': [[BASE - B, list(codigo)], [ENTRADA - B, list(salto)]]}
(AQUI / 'mundo.json').write_text(json.dumps(saida, separators=(',', ':')))
print(len(codigo), 'bytes em', hex(BASE))
