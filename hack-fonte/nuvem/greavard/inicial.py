# Greavard como inicial na bolsa do professor Birch, para todo mundo (pedido do usuário, 20/12/2026).
# A bolsa do Quetzal é uma tela própria (special 168 -> 0x082B3118): grade 3x3 com 10 páginas de região (L/R).
#  - Páginas: tabela {ponteiro, quantidade} em 0x09999408 (índice = página-1); espécies u16 a partir de 0x09999360.
#    A última página "GEN. 10" (entrada 0x09999450) só tinha 3 (Browt, Pombon, Gecqua: 0x09999402, 3) e o que vem
#    depois dela já é a própria tabela. Ela passa a apontar para uma lista nova com 4: Browt, Pombon, Gecqua e
#    Greavard (1300), que aparece na 4ª casa (embaixo do Browt). A tela já mostra tipo FANT e o fundo roxo sozinha.
#  - Entrega: special 830 (0x08105DB9) dá a espécie de gSpecialVarResult (0x020390CC) no nível 5 e põe o resultado
#    (0 = time, 1 = PC, 2 = não coube) no mesmo lugar. A entrada 830 da tabela de specials (0x082BF2EC + 4*830)
#    passa a apontar para "dar": chama a original e, se foi um Greavard para o time, troca o Smokescreen (108) pela
#    Possessao (688) com o PP da tabela de golpes mais o PP Up da casa (+0x30, o jogo dá 3: 10 -> 16, como no Greavard do save "sandro"). Os poderes ocultos (veneno,
#    status ao contrário) já são da espécie: valem sozinhos. Greavard selvagem continua sem a Possessao.
#  - A variável do rival (0x4023, byte 0x0203F3D0) é a coluna da casa (0-2): com o Greavard fica 0, igual ao Browt.
# Igual nas duas ROMs (Alpha 9 e Coop 3). Uso: python inicial.py ROM [ROM2...] -> confere e grava inicial_entradas.txt
import os, struct, sys
import possessao as P

AQUI = os.path.dirname(os.path.abspath(__file__))
ONDE = (0x09FFA1C0, 0x09FFA270)      # (até 0x09FFA270: dali em diante é a rotina da Poké Ball da possessao.py, R13) FF nas duas ROMs e fora de tudo que o site grava ao abrir: editor de eventos (LIVRE),
                                     # código do cabo (linkhle.js, que usa 0x09FF3510..0x09FF3FEC) e worker (barco, música).
                                     # 1ª versão ficou em 0x09FF3E00 e o linkhle.js gravou por cima: a página virou lixo.
PAG10 = 0x1999450                    # entrada {ponteiro, quantidade} da página GEN. 10
LISTA = [1520, 1523, 1526, 1300]
SPECIAL = 0x2BF2EC + 4 * 830
DAR_ORIG = 0x08105DB9
RESULT = 0x020390CC
LIT_PARTY = 0x08047F70               # constante com gPlayerParty (0x68 B por Pokémon, espécie +0x28, golpes +0x34, PP +0x3C)
GOLPES = 0x0853AD34                  # 24 B por golpe, [5] = PP
GREAVARD, SMOKESCREEN, POSSESSAO = 1300, 108, 688

ASM = f'''
dar:
push {{r4, r5, lr}}
ldr r0, ={RESULT}
ldrh r4, [r0]
ldr r3, ={DAR_ORIG}
bl chama
ldr r0, ={RESULT}
ldrh r0, [r0]
cmp r0, #0
bne fim
ldr r0, ={GREAVARD}
cmp r4, r0
bne fim
ldr r5, ={LIT_PARTY}
ldr r5, [r5]
movs r2, #5
laco:
movs r0, #0x68
muls r0, r2, r0
adds r0, r5, r0
ldrh r1, [r0, #0x28]
cmp r1, #0
bne achou
subs r2, #1
bpl laco
b fim
achou:
cmp r1, r4
bne fim
movs r2, #0
golpe:
lsls r3, r2, #1
adds r3, r0, r3
ldrh r1, [r3, #0x34]
cmp r1, #{SMOKESCREEN}
beq troca
adds r2, #1
cmp r2, #4
bne golpe
b fim
troca:
ldr r1, ={POSSESSAO}
strh r1, [r3, #0x34]
ldr r1, ={GOLPES + 24 * POSSESSAO + 5}
ldrb r1, [r1]
movs r3, #0x30
ldrb r3, [r0, r3]
lsls r4, r2, #1
lsrs r3, r4
movs r4, #3
ands r3, r4
muls r3, r1, r3
movs r4, #205
muls r3, r4, r3
lsrs r3, r3, #10
adds r1, r1, r3
adds r3, r0, r2
adds r3, #0x3c
strb r1, [r3]
fim:
pop {{r4, r5}}
pop {{r0}}
bx r0
chama:
bx r3
'''


def gera():
    lista = struct.pack('<%dH' % len(LISTA), *LISTA)
    cod_at = ONDE[0] + 0x10
    b, e = P.monta(ASM, cod_at, ONDE[1])
    blob = lista + b'\xff' * (0x10 - len(lista)) + b
    fix = [
        (PAG10, struct.pack('<II', 0x09999402, 3), struct.pack('<II', ONDE[0], len(LISTA)), 'página GEN. 10 com o Greavard na 4ª casa'),
        (SPECIAL, struct.pack('<I', DAR_ORIG), struct.pack('<I', e['dar'] | 1), 'special 830 (dá o inicial): Greavard ganha a Possessao'),
    ]
    return blob, fix, e


if __name__ == '__main__':
    blob, fix, e = gera()
    for caminho in sys.argv[1:]:
        rom = open(caminho, 'rb').read()
        for at, o, n, c in fix:
            assert rom[at:at + len(o)] == o, (caminho, c)
        a = ONDE[0] - 0x08000000
        assert rom[a:a + len(blob)] == b'\xff' * len(blob), caminho
        assert struct.unpack_from('<I', rom, LIT_PARTY - 0x08000000)[0] == 0x020235CC, caminho
    with open(os.path.join(AQUI, 'inicial_entradas.txt'), 'w', encoding='utf-8') as f:
        for at, o, n, c in fix:
            f.write(f'    [0x{at:X}, "{o.hex()}", "{n.hex()}"],   // Greavard inicial: {c}; fonte hack-fonte/nuvem/greavard/inicial.py' + chr(10))
        f.write(f'    [0x{ONDE[0] - 0x08000000:X}, "{blob.hex()}"],   // Greavard inicial: lista da GEN. 10 + troca do Smokescreen pela Possessao' + chr(10))
    print(len(blob), 'bytes; dar', hex(e['dar']))
