# Poder secreto do Greavard do usuário (sem nome, sem faixa de habilidade; no resumo continua a habilidade normal).
# Vale para Greavard (1300) e Houndstone (1301) do LADO DO JOGADOR (os selvagens/adversários continuam normais).
#  1) Quando OUTRO Pokémon baixaria um status dele, o status SOBE (como Contrary, só para quedas causadas por outros) e
#     quem atacou PERDE o mesmo tanto naquele status, em silêncio (sem animação nem texto; mínimo -6):
#     ChangeStatBuffs 0x0808175C (desvio A em 0x08081800, junto do teste da Contrary) e a animação
#     playstatchangeanimation 0x08073814 (desvio B em 0x08073848) vira a seta para cima.
#  2) Quando um ADVERSÁRIO sobe os próprios status, ele ganha o mesmo aumento (Opportunist, habilidade 290, sem a faixa):
#     marcação em ChangeStatBuffs (desvio D 0x08081DD8), despacho 0x08057AB4 (E1 0x08057AD0; E2 0x08057B18 usa o script
#     0x084B2C74 + 11, que pula a faixa e a mensagem da Opportunist) e trava 0x08059D54 (F).
#  3) Quando o status dele VIROU aumento (alguém tentou baixar) ou quando ele COPIA o aumento de um adversário (E2,
#     pedido 29/11), a animação usa a cor da PRECISÃO (roxo). Aviso em
#     0x0203FF33 (RAM livre): A/B ligam ao virar; C/G usam e apagam. Desvios: desvio C 0x080739DC troca o número da animação
#     (base + status; precisão = 6) antes de mandar tocar.
#  4) Speed Boost (pedido 20/12/2026): o aumento do fim do turno marcava a cópia, mas o jogo só confere a Opportunist
#     (AbilityBattleEffects 0x0805202C caso 18) depois de golpe e na entrada; no fim do turno a marca era apagada sem uso.
#     O script do Speed Boost (0x084B1695, apontado em 0x08054220) ganha uma cópia em que o end3 vira callnative SB + end3:
#     SB avança 5 e chama o caso 18, que empilha o script oculto da cópia (com o roxo do aviso 0x0203FF33).
# Endereços de tabelas são lidos das constantes do próprio jogo (a Coop 3 tem gBattleMons e posições em outro lugar).
# Uso: python reverso.py ROM [ROM2...] -> confere e grava reverso_entradas.txt (QZ_NUVEM.fix) e reverso_novo.txt (novo)
import os, re, struct, sys
from keystone import Ks, KS_ARCH_ARM, KS_MODE_THUMB

AQUI = os.path.dirname(os.path.abspath(__file__))
ONDE = 0x09FFC700            # livre nas duas ROMs (depois do código da Ordem 0x09FFC400..C6D0, antes de 0x09FFCA00)
FIM = 0x09FFCA00
GBA = lambda x: x | 0x08000000

GANCHOS = {   # nome: (endereço, bytes originais, registrador do pulo)
    'A': (0x81800, '3bd17e2d2ad14846', 1),
    'B': (0x73848, '002815d17e2c09d1', 3),
    'C': (0x739DC, '434643430e481b18', 3),
    'D': (0x81DD8, '201cd6f71bfd9121', 1),
    'E1': (0x57AD0, '91214900884225d1', 1),
    'E2': (0x57B18, '5a710c4801f0f2f8', 0),
    'F': (0x59D54, 'fef75efd91214900', 1),
    'G': (0x737F8, '917e072008401818', 1),
}
L_MONS, L_POS, L_ATK, L_SCR, L_73A1C, L_SCRIPT_OPP = 0x08088790, 0x0808529C, 0x08081798, 0x08081858, 0x08073A1C, 0x08057B4C
HAB = 0x08058815             # GetBattlerAbility
CUR_INSTR, ABIL_EF = 0x0202320C, 0x0805202D   # gBattlescriptCurrInstr (constante de 0x080897B0), AbilityBattleEffects
SPEEDB, SPEEDB_LIT = 0x084B1695, 0x54220      # script do Speed Boost e a constante que aponta para ele
SCRIPT_OCULTO = 0x084B2C74 + 11

ASM = f'''
A:
cmp r0, #0
beq a1
ldr r1, ={GBA(0x808187A) | 1}
bx r1
a1:
cmp r5, #0x7e
bne a2
mov r0, sb
ldr r1, ={GBA(0x8081808) | 1}
bx r1
a2:
mov r0, sb
lsls r0, r0, #24
bpl a_sai
ldr r0, ={L_ATK}
ldr r0, [r0]
ldrb r0, [r0]
cmp r0, r6
beq a_sai
adds r0, r6, #0
bl eh
cmp r0, #0
beq a_sai
mov r0, sb
movs r1, #0x80
eors r0, r1
mov sb, r0
ldr r4, ={L_SCR}
ldr r4, [r4]
ldrb r0, [r4, #0x1a]
movs r1, #0x80
eors r0, r1
strb r0, [r4, #0x1a]
ldr r0, ={L_ATK}
ldr r0, [r0]
ldrb r0, [r0]
movs r1, #0x60
muls r0, r1, r0
ldr r1, ={L_MONS}
ldr r1, [r1]
adds r0, r0, r1
ldr r1, [sp, #0]
lsls r1, r1, #24
lsrs r1, r1, #24
adds r0, r0, r1
adds r0, #0x18
ldrb r1, [r0]
mov r2, sb
lsls r2, r2, #25
lsrs r2, r2, #28
subs r1, r1, r2
bpl a_dano
movs r1, #0
a_dano:
strb r1, [r0]
ldr r0, =0x0203FF33
movs r1, #1
strb r1, [r0]
ldr r1, ={GBA(0x8081826) | 1}
bx r1
a_sai:
ldr r1, ={GBA(0x808185C) | 1}
bx r1

B:
cmp r0, #0
beq b1
ldr r2, [sp, #8]
ldr r3, ={GBA(0x8073878) | 1}
bx r3
b1:
cmp r4, #0x7e
bne b2
ldr r2, [sp, #8]
ldr r3, ={GBA(0x8073850) | 1}
bx r3
b2:
movs r0, #1
tst r7, r0
beq b_sai
ldr r0, ={L_ATK}
ldr r0, [r0]
ldrb r0, [r0]
cmp r0, r8
beq b_sai
mov r0, r8
bl eh
cmp r0, #0
beq b_sai
movs r0, #1
eors r7, r0
ldr r0, =0x0203FF33
movs r1, #1
strb r1, [r0]
ldr r2, [sp, #8]
ldr r3, ={GBA(0x8073878) | 1}
bx r3
b_sai:
ldr r2, [sp, #8]
ldr r3, ={GBA(0x8073864) | 1}
bx r3

C:
mov r3, r8
muls r3, r0, r3
ldr r0, ={L_73A1C}
ldr r0, [r0]
adds r3, r3, r0
push {{r3}}
ldr r0, =0x0203FF33
ldrb r1, [r0]
cmp r1, #0
beq c_sai
movs r1, #0
strb r1, [r0]
mov r0, r8
bl eh
cmp r0, #0
beq c_sai
mov r0, sl
cmp r0, #0x0f
blo c_sai
cmp r0, #0x15
bhi c2
movs r0, #0x14
b c_poe
c2:
cmp r0, #0x1c
bhi c3
movs r0, #0x1b
b c_poe
c3:
cmp r0, #0x27
blo c_sai
cmp r0, #0x2d
bhi c4
movs r0, #0x2c
b c_poe
c4:
cmp r0, #0x34
bhi c5
movs r0, #0x33
b c_poe
c5:
cmp r0, #0x37
bne c6
movs r0, #0x14
b c_poe
c6:
cmp r0, #0x38
bne c_sai
movs r0, #0x2c
c_poe:
mov sl, r0
c_sai:
pop {{r3}}
ldr r0, ={GBA(0x80739E4) | 1}
bx r0

D:
adds r0, r4, #0
ldr r1, ={HAB}
bl chama_r1
ldr r1, =290
cmp r0, r1
beq d_sim
adds r0, r4, #0
bl eh
cmp r0, #0
beq d_nao
d_sim:
ldr r1, ={GBA(0x8081DE6) | 1}
bx r1
d_nao:
ldr r1, ={GBA(0x8081E90) | 1}
bx r1

E1:
ldr r1, =290
cmp r0, r1
beq e1_sim
mov r0, sl
bl eh
cmp r0, #0
beq e1_nao
e1_sim:
ldr r1, ={GBA(0x8057AD8) | 1}
bx r1
e1_nao:
ldr r1, ={GBA(0x8057B24) | 1}
bx r1

E2:
strb r2, [r3, #5]
mov r0, sl
ldr r1, ={HAB}
bl chama_r1
ldr r1, =290
cmp r0, r1
beq e2_normal
mov r0, sl
bl eh
cmp r0, #0
beq e2_normal
ldr r0, =0x0203FF33
movs r1, #1
strb r1, [r0]
ldr r0, ={SCRIPT_OCULTO}
b e2_chama
e2_normal:
ldr r0, ={L_SCRIPT_OPP}
ldr r0, [r0]
e2_chama:
ldr r1, ={GBA(0x8057B20) | 1}
mov lr, r1
ldr r1, ={GBA(0x8058D04) | 1}
bx r1

F:
ldr r1, ={HAB}
bl chama_r1
ldr r1, =290
cmp r0, r1
beq f_sim
adds r0, r4, #0
bl eh
cmp r0, #0
beq f_nao
f_sim:
ldr r1, ={GBA(0x8059D60) | 1}
bx r1
f_nao:
ldr r1, ={GBA(0x8059D6E) | 1}
bx r1

G:
ldrb r1, [r2, #0x1a]
movs r0, #7
ands r0, r1
adds r0, r3, r0
push {{r0, r2, r3}}
ldr r0, =0x0203FF33
ldrb r1, [r0]
movs r2, #0
strb r2, [r0]
cmp r1, #0
pop {{r0, r2, r3}}
beq g_sai
cmp r3, #0x0f
bne g2
movs r0, #0x15
b g_sai
g2:
cmp r3, #0x27
bne g3
movs r0, #0x2d
b g_sai
g3:
cmp r3, #0x16
bne g4
movs r0, #0x1c
b g_sai
g4:
cmp r3, #0x2e
bne g_sai
movs r0, #0x34
g_sai:
ldr r1, ={GBA(0x8073800) | 1}
bx r1
chama_r1:
bx r1

eh:
ldr r1, ={L_MONS}
ldr r1, [r1]
movs r2, #0x60
muls r2, r0, r2
adds r1, r1, r2
ldrh r1, [r1]
ldr r2, =1300
cmp r1, r2
beq eh_lado
adds r2, #1
cmp r1, r2
bne eh_nao
eh_lado:
ldr r1, ={L_POS}
ldr r1, [r1]
ldrb r1, [r1, r0]
movs r2, #1
tst r1, r2
bne eh_nao
movs r0, #1
bx lr
eh_nao:
movs r0, #0
bx lr

SB:
push {{r4, lr}}
sub sp, #8
ldr r0, ={CUR_INSTR}
ldr r1, [r0]
adds r1, #5
str r1, [r0]
movs r0, #0
str r0, [sp]
movs r0, #18
movs r1, #0
movs r2, #0
movs r3, #0
ldr r4, ={ABIL_EF}
bl chama_r4
add sp, #8
pop {{r4}}
pop {{r0}}
bx r0
chama_r4:
bx r4
'''
NOMES = list(GANCHOS) + ['SB']

def monta():
    ks = Ks(KS_ARCH_ARM, KS_MODE_THUMB)
    linhas = [l.strip() for l in ASM.strip().splitlines() if l.strip()]
    linhas += ['.align 2'] + ['.word %s' % n for n in NOMES]    # tabela com o endereço de cada ponto de entrada
    vals, marc = [], []
    for i, l in enumerate(linhas):
        m = re.match(r'ldr (r\d), =(.+)$', l)
        if m:
            v = int(eval(m.group(2))) & 0xFFFFFFFF
            if v not in vals: vals.append(v)
            marc.append((i, int(m.group(1)[1:]), v))
            linhas[i] = '.short %d' % (0xE800 + len(marc) - 1)   # marcador
    cod = bytearray(ks.asm(chr(10).join(linhas), ONDE)[0])
    n = len(cod) - 4 * len(NOMES)
    entradas = dict(zip(NOMES, struct.unpack_from('<%dI' % len(NOMES), cod, n)))
    base = (ONDE + len(cod) + 3) & ~3
    for k, (i, rd, v) in enumerate(marc):
        pos = [p for p in range(0, n, 2) if struct.unpack_from('<H', cod, p)[0] == 0xE800 + k]
        assert len(pos) == 1, (k, pos)
        off = base + 4 * vals.index(v) - ((ONDE + pos[0] + 4) & ~3)
        assert 0 <= off < 1024 and off % 4 == 0, (hex(v), off)
        struct.pack_into('<H', cod, pos[0], 0x4800 | rd << 8 | off // 4)
    p = 0
    while p < n:   # só Thumb de 16 bits, fora os bl (par F000/F800)
        w = struct.unpack_from('<H', cod, p)[0]
        if (w >> 11) == 0x1E:
            assert (struct.unpack_from('<H', cod, p + 2)[0] >> 11) == 0x1F, hex(p)
            p += 4
            continue
        assert (w >> 11) not in (0x1D, 0x1F), ('Thumb-2?', hex(ONDE + p), hex(w))
        p += 2
    blob = bytes(cod) + bytes(base - ONDE - len(cod)) + struct.pack('<%dI' % len(vals), *vals)
    assert ONDE + len(blob) <= FIM, hex(len(blob))
    for nome, a in entradas.items():
        assert ONDE <= a < ONDE + n and a % 2 == 0, (nome, hex(a))
    return blob, entradas

if __name__ == '__main__':
    blob, ent = monta()
    a = ONDE - 0x08000000
    rom0 = open(sys.argv[1], 'rb').read()
    sb0 = rom0[SPEEDB - 0x08000000:SPEEDB - 0x08000000 + 27]
    assert sb0[0] == 0x89 and sb0[-1] == 0x3F and struct.unpack_from('<I', sb0, 3)[0] == SPEEDB + 26, sb0.hex()
    sbs = ONDE + len(blob)                       # cópia do script logo depois do código
    fim_sbs = sbs + 26 + 5                       # o end3 da cópia
    script = sb0[:3] + struct.pack('<I', fim_sbs) + sb0[7:26] + b'\xff' + struct.pack('<I', ent['SB'] | 1) + b'\x3f'
    blob = blob + script
    assert ONDE + len(blob) <= FIM, hex(len(blob))
    for caminho in sys.argv[1:]:
        assert struct.unpack_from('<I', open(caminho, 'rb').read(), SPEEDB_LIT)[0] == SPEEDB, caminho
    ganchos = []
    for nome, (at, orig, reg) in GANCHOS.items():
        g = struct.pack('<HH', 0x4800 | reg << 8, 0x4700 | reg << 3) + struct.pack('<I', ent[nome] | 1)
        assert at % 4 == 0
        ganchos.append((at, bytes.fromhex(orig), g, nome))
    for caminho in sys.argv[1:]:
        rom = open(caminho, 'rb').read()
        for at, o, g, nome in ganchos:
            assert rom[at:at + 8] == o, (caminho, nome)
        assert rom[a:a + len(blob)] == bytes([0xFF]) * len(blob), caminho
    with open(os.path.join(AQUI, 'reverso_entradas.txt'), 'w', encoding='utf-8') as f:
        for at, o, g, nome in ganchos:
            f.write(f'    [0x{at:X}, "{o.hex()}", "{g.hex()}"],   // poder secreto do Greavard: desvio {nome}; fonte hack-fonte/nuvem/greavard/reverso.py' + chr(10))
        f.write(f'    [0x{SPEEDB_LIT:X}, "{struct.pack("<I", SPEEDB).hex()}", "{struct.pack("<I", sbs).hex()}"],   // poder secreto do Greavard: Speed Boost do inimigo também é copiado (script novo); fonte hack-fonte/nuvem/greavard/reverso.py' + chr(10))
    with open(os.path.join(AQUI, 'reverso_novo.txt'), 'w', encoding='utf-8') as f:
        f.write(f'    [0x{a:X}, "{blob.hex()}"],   // poder secreto do Greavard (código)' + chr(10))
    from capstone import Cs, CS_ARCH_ARM, CS_MODE_THUMB
    md = Cs(CS_ARCH_ARM, CS_MODE_THUMB)
    inv = {v: k for k, v in ent.items()}
    fimcod = len(blob)
    for i in md.disasm(blob[:len(blob) - len(script)], ONDE):
        if i.address in inv: print('--', inv[i.address])
        print(hex(i.address), i.mnemonic, i.op_str)
    print(len(blob), 'bytes', {k: hex(v) for k, v in ent.items()})
