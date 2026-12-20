# Poké Ball comum pega qualquer Pokémon (lendário, chefe, qualquer dificuldade) quando a vida dele está no VERMELHO.
# Pedido do usuário (29/11/2026): ele não gosta de usar as outras bolas.
# Onde: handleballthrow (comando de batalha 0xEF, 0x08087FF0). A chance final fica em r6 e "r6 > 254" captura na hora
# (0x080886B6). Desvio em 0x080886AC (ldr r1 / bx r1 + endereço) para o código novo, que refaz as 4 instruções tiradas
# (limpa o bit 7 de gBattleStruct->... +8) e, se gLastUsedItem == 1 (Poké Ball) e o alvo está com a barra vermelha
# (a mesma conta do jogo: PS*48/PSmáx < 10), põe r6 = 255. Depois segue igual: captura (0x080886BC) ou balança (0x08088804).
# Endereços de gBattleMons/gBattlerTarget/gLastUsedItem são lidos das constantes da própria função (a Coop 3 tem
# gBattleMons em outro lugar). r4 e r5 não são mexidos (o resto da função usa).
# Possuído (pedido 20/12/2026): no turno 2 da Possessao, a Poké Ball jogada no inimigo possuído pega sempre. A rotina 'set' da
# Possessao (greavard/possessao.py) deixa a Bolsa com Poké Ball passar e marca PEGA (0x0203FF2E) = 0x80 | inimigo; aqui a
# marca é lida e apagada a cada Poké Ball. A 'set' apaga a marca no começo de todo turno (nada sobra para outra luta).
# Uso: python captura.py ROM [ROM2...] -> confere e grava entradas.txt (QZ_NUVEM.fix) e novo.txt (QZ_NUVEM.novo)
import os
import re
import struct
import sys
from keystone import Ks, KS_ARCH_ARM, KS_MODE_THUMB

AQUI = os.path.dirname(os.path.abspath(__file__))
ONDE = 0x09FEE680            # livre nas duas ROMs (0x09FEE400-0x09FEE700: fumaça do Greavard e seguidor na moto antes)
DESVIO = 0x886AC
DESVIO_ORIG = bytes.fromhex('8268117a7f200840')   # ldr r2,[r0,#8]; ldrb r1,[r2,#8]; movs r0,#0x7f; ands r0,r1
POKE_BALL = 1

ASM = '''
ldr r2, [r0, #8]
ldrb r1, [r2, #8]
movs r0, #0x7f
ands r0, r1
strb r0, [r2, #8]
ldr r0, L_item
ldr r0, [r0]
ldrh r0, [r0]
cmp r0, #1
bne fim
ldr r0, L_alvo
ldr r0, [r0]
ldrb r3, [r0]
ldr r2, L_pega
ldrb r1, [r2]
movs r0, #0
strb r0, [r2]
movs r0, #0x80
orrs r0, r3
cmp r1, r0
beq pega
adds r0, r3, #0
movs r1, #0x60
muls r0, r1
ldr r1, L_mons
ldr r1, [r1]
adds r0, r0, r1
ldrh r1, [r0, #0x2a]
ldrh r2, [r0, #0x2e]
movs r3, #48
muls r1, r3
movs r3, #10
muls r2, r3
cmp r1, r2
bcs fim
pega:
movs r6, #0xff
fim:
cmp r6, #0xfe
bhi pegou
ldr r0, L_balanca
bx r0
pegou:
ldr r0, L_pegou
bx r0
'''
LITS = ['L_item', 'L_alvo', 'L_mons', 'L_balanca', 'L_pegou', 'L_pega']
VALS = [0x080887A4, 0x08088794, 0x08088790, 0x08088805, 0x080886BD, 0x0203FF2E]   # constantes da função (endereços das variáveis) e voltas


def codigo():
    ks = Ks(KS_ARCH_ARM, KS_MODE_THUMB)
    linhas = ASM.strip().splitlines()
    marc = []
    for i, l in enumerate(linhas):
        m = re.match(r'ldr (r\d), (L_\w+)$', l.strip())
        if m:
            marc.append((i, int(m.group(1)[1:]), m.group(2)))
            linhas[i] = '.short %d' % (0x4FF0 + len(marc) - 1)
    cod = bytearray(ks.asm(chr(10).join(linhas), ONDE)[0])
    base = (ONDE + len(cod) + 3) & ~3
    for k, (i, rd, nome) in enumerate(marc):
        pos = [p for p in range(0, len(cod), 2) if struct.unpack_from('<H', cod, p)[0] == 0x4FF0 + k]
        assert len(pos) == 1, nome
        off = base + 4 * LITS.index(nome) - ((ONDE + pos[0] + 4) & ~3)
        assert 0 <= off < 1024 and off % 4 == 0, (nome, off)
        struct.pack_into('<H', cod, pos[0], 0x4800 | rd << 8 | off // 4)
    # só instruções Thumb de 16 bits (o GBA não tem Thumb-2), menos o bl que não existe aqui
    for p in range(0, len(cod), 2):
        w = struct.unpack_from('<H', cod, p)[0]
        assert (w >> 11) not in (0x1D, 0x1E, 0x1F), ('Thumb-2?', hex(p), hex(w))
    return bytes(cod) + b'\0' * (base - ONDE - len(cod)) + struct.pack('<%dI' % len(VALS), *VALS)


if __name__ == '__main__':
    blob = codigo()
    a = ONDE - 0x08000000
    gancho = bytes.fromhex('00490847') + struct.pack('<I', ONDE | 1)   # ldr r1,[pc,#0]; bx r1; endereço
    for caminho in sys.argv[1:]:
        rom = open(caminho, 'rb').read()
        assert rom[DESVIO:DESVIO + 8] == DESVIO_ORIG, caminho
        assert rom[a:a + len(blob)] == b'\xff' * len(blob), caminho
        assert struct.unpack_from('<I', rom, 0x538F54 + 4 * 0xEF)[0] == 0x08087FF1, caminho
    with open(os.path.join(AQUI, 'entradas.txt'), 'w', encoding='utf-8') as f:
        f.write(f'    [0x{DESVIO:X}, "{DESVIO_ORIG.hex()}", "{gancho.hex()}"],   // Poké Ball pega qualquer um no vermelho: desvio no handleballthrow; fonte hack-fonte/nuvem/captura/captura.py\n')
    with open(os.path.join(AQUI, 'novo.txt'), 'w', encoding='utf-8') as f:
        f.write(f'    [0x{a:X}, "{blob.hex()}"],   // Poké Ball pega qualquer um no vermelho (código)\n')
    from capstone import Cs, CS_ARCH_ARM, CS_MODE_THUMB
    md = Cs(CS_ARCH_ARM, CS_MODE_THUMB)
    for i in md.disasm(blob[:len(blob) - 4 * len(VALS)], ONDE): print(hex(i.address), i.mnemonic, i.op_str)
    print(len(blob), 'bytes')
