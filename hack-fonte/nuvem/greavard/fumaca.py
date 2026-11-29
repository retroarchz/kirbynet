# Fumaça roxa do Greavard se mexendo: a cada quadro, depois que o jogo manda as cores para a tela (TransferPlttBuffer,
# 0x080F19F4), procura nas 16 paletas de sprites (0x05000200) a paleta da luta do Greavard (cores da cera 8/9 e da boca 13)
# e a cada 24 quadros gira as 3 cores da fumaça (vagas 15, 7, 6: o brilho sobe pelos fiapos), pulsa o roxo da boca (vaga 14) e a chama
# da vela clareia e volta (vagas 1-4).
# Só a tela (PRAM) muda, nunca a memória do jogo: igual sozinho e no multiplayer. Parado durante fade de tela.
# Uso: importado por greavard.py (entradas()); "python fumaca.py" mostra o código desmontado.
import re
import struct
from keystone import Ks, KS_ARCH_ARM, KS_MODE_THUMB

ONDE = 0x09FEE400            # espaço livre nas duas ROMs do Quetzal (0x09FEE400-0x09FEE700; ninguém usa)
GANCHO = 0xF19F4             # início do TransferPlttBuffer
GANCHO_ORIG = bytes.fromhex('30b5114c217a8025')
def c555(r, g, b): return (r >> 3) | (g >> 3) << 5 | (b >> 3) << 10

FUMACA = [(208, 160, 248), (152, 88, 216), (96, 48, 152)]     # brilhante, médio, escuro
BOCA = [(176, 104, 232), (192, 120, 240), (216, 152, 248)]    # roxo da boca pulsando
VAGAS = (15, 7, 6)
# chama da vela (vagas 1-4: roxo escuro, roxo claro, rosado, amarelo) clareando e voltando: normal, mais clara, meio
CHAMA = [[(128, 56, 184), (176, 104, 232), (208, 144, 160), (248, 208, 40)],
         [(160, 88, 216), (208, 144, 248), (240, 184, 200), (248, 240, 128)],
         [(144, 72, 200), (192, 120, 240), (224, 160, 176), (248, 224, 80)]]


def cor_vaga(j, fase):
    """o brilho está na vaga j == fase; a que acabou de brilhar fica média"""
    return FUMACA[(fase - j) % 3]


def tabela():
    out = b''
    for f in range(3):
        out += struct.pack('<8H', *[c555(*cor_vaga(j, f)) for j in range(3)], c555(*BOCA[f]), *[c555(*c) for c in CHAMA[f]])
    return out


ASM = '''
push {r4-r7, lr}
bl tramp
ldr r0, L_fade
ldrb r1, [r0, #7]
lsrs r1, r1, #7
bne fim
ldrb r1, [r0, #8]
lsrs r1, r1, #7
bne fim
ldr r2, L_cont
ldr r2, [r2]
lsrs r2, r2, #3
movs r3, #0xFF
ands r2, r3
movs r6, #0
div3:
cmp r2, #3
bcc div3ok
subs r2, #3
adds r6, #1
b div3
div3ok:
movs r2, r6
mod:
cmp r2, #3
bcc modok
subs r2, #3
b mod
modok:
lsls r2, r2, #4
ldr r3, L_tab
adds r3, r3, r2
ldr r4, L_pram
movs r5, #16
laco:
ldrh r0, [r4, #16]
ldr r1, L_w8
cmp r0, r1
bne prox
ldrh r0, [r4, #18]
ldr r1, L_w9
cmp r0, r1
bne prox
ldrh r0, [r4, #26]
ldr r1, L_m13
cmp r0, r1
bne prox
ldrh r0, [r3, #0]
strh r0, [r4, #30]
ldrh r0, [r3, #2]
strh r0, [r4, #14]
ldrh r0, [r3, #4]
strh r0, [r4, #12]
ldrh r0, [r3, #6]
strh r0, [r4, #28]
ldrh r0, [r3, #8]
strh r0, [r4, #2]
ldrh r0, [r3, #10]
strh r0, [r4, #4]
ldrh r0, [r3, #12]
strh r0, [r4, #6]
ldrh r0, [r3, #14]
strh r0, [r4, #8]
prox:
adds r4, #32
subs r5, #1
bne laco
fim:
pop {r4-r7}
pop {r0}
bx r0
tramp:
push {r4, r5, lr}
ldr r4, L_fade
ldrb r1, [r4, #8]
movs r5, #0x80
ldr r0, L_volta
bx r0
'''
LITS = ['L_fade', 'L_cont', 'L_tab', 'L_pram', 'L_w8', 'L_w9', 'L_m13', 'L_volta']


def codigo(w8, w9, m13):
    ks = Ks(KS_ARCH_ARM, KS_MODE_THUMB)
    # o GBA só tem Thumb de 16 bits: "ldr rX, L_..." vira o ldr [pc] de 16 bits montado à mão
    linhas = ASM.strip().splitlines()
    marc = []
    for i, l in enumerate(linhas):
        m = re.match(r'ldr (r\d), (L_\w+)$', l.strip())
        if m:
            marc.append((i, int(m.group(1)[1:]), m.group(2)))
            linhas[i] = '.short %d' % (0x4FF0 + len(marc) - 1)   # marcador único (ldr r7,[pc,#0x3C0+]: não aparece no código)
    cod = bytearray(ks.asm(chr(10).join(linhas), ONDE)[0])
    base_lit = (ONDE + len(cod) + 3) & ~3
    for k, (i, rd, nome) in enumerate(marc):
        pos = [p for p in range(0, len(cod), 2) if struct.unpack_from('<H', cod, p)[0] == 0x4FF0 + k]
        assert len(pos) == 1, nome
        at = ONDE + pos[0]
        alvo = base_lit + 4 * LITS.index(nome)
        off = alvo - ((at + 4) & ~3)
        assert 0 <= off < 1024 and off % 4 == 0, (nome, off)
        struct.pack_into('<H', cod, pos[0], 0x4800 | rd << 8 | off // 4)
    tab_at = base_lit + 4 * len(LITS)
    vals = [0x02039ABC, 0x03002680, tab_at, 0x05000200, w8, w9, m13, 0x080F19FD]
    blob = bytes(cod) + b'\0' * (base_lit - ONDE - len(cod)) + struct.pack('<8I', *vals) + tabela()
    assert len(blob) <= 0x300
    return blob


def entradas(rom, w8, w9, m13):
    blob = codigo(w8, w9, m13)
    a = ONDE - 0x08000000
    assert rom[a:a + len(blob)] == b'\xff' * len(blob)
    assert rom[GANCHO:GANCHO + 8] == GANCHO_ORIG
    gancho = bytes.fromhex('004b1847') + struct.pack('<I', ONDE | 1)
    return [(GANCHO, GANCHO_ORIG, gancho, 'fumaça se mexendo: TransferPlttBuffer chama o código novo')], [(a, blob, 'fumaça se mexendo: gira as cores da fumaça na tela')]


if __name__ == '__main__':
    b = codigo(0x1234, 0x5678, 0x9ABC)
    from capstone import Cs, CS_ARCH_ARM, CS_MODE_THUMB
    md = Cs(CS_ARCH_ARM, CS_MODE_THUMB)
    for i in md.disasm(b, ONDE):
        print(hex(i.address), i.bytes.hex(), i.mnemonic, i.op_str)
        if i.address >= ONDE + 0x80: break
    print(len(b), b.hex())
