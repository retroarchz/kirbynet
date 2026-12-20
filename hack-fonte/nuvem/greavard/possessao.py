# Golpe "Possessao" do Greavard (no lugar do golpe Z 857, que não existe no Quetzal). Pedido do usuário (29/11/2026).
#  Turno 1 (prioridade +5): Greavard entra no corpo do alvo (animação do Memento). Falha em Psíquico ou se já está possuindo.
#    Guarda golpes/PP do Greavard e copia os do inimigo para ele; o inimigo perde a ação deste turno em silêncio (0xD).
#  Turno 2: o menu LUTAR mostra os golpes do inimigo. Depois que todos escolhem (desvio no começo de
#    SetActionsAndBattlersTurnOrder 0x080469FC):
#      golpe de cura do inimigo  -> o Greavard usa e cura ELE (o PP sai do golpe dele naquela posição); inimigo não age
#      outro golpe de status (Swords Dance, Growl, Sand Attack...) -> o inimigo usa de verdade (obedece); Greavard não age
#        (Growl no Greavard vira aumento pelo poder secreto)
#      ataque -> o inimigo usa o golpe nele mesmo (perde vida); Greavard não age
#      status contra o adversário que NÃO baixa status (Thunder Wave, Toxic, Sleep Powder, Confuse Ray...) -> nele mesmo
#        também (pedido 29/11: Pichu paralisou o Greavard). Os que baixam status (efeitos 18-24, 57-63, 128, 200, 287)
#        continuam no Greavard, onde o poder secreto vira aumento. Veneno (Toxic 33, Poison Powder/Gas 65,
#        Venom Drench 288) também vai no Greavard, que adora veneno. Classificação: rotina "classe" (R8).
#      Fugir, Bolsa, Pokémon -> os dois não fazem nada ("<inimigo> ficou parado, possuído!"), menos a Poké Ball: é jogada
#        e pega sempre (PEGA, ver abaixo)
#  chosenMovePositions = gBattleStruct + 0x61 (Alpha 9) ou - 0x5C (Coop 3): posbase lê a instrução do jogo em 0x0804A2C4.
#  Pergunta "O que X vai fazer?" (desvio em 0x08091782): possuindo, X = o inimigo (apelido dele, sem "selvagem").
#  Fim do turno (desvio em BattleTurnPassed 0x08044608): devolve os golpes/PP do Greavard (caso da cura).
# Estado na EWRAM limpa a cada batalha pelo Protetor (0x0203FF60..FF): FF74 estado (bits0-1: 1 escolhendo, 2 curando;
# bits2-4 Greavard, bits5-7 inimigo), FF75 posição da cura, FF76.. 4 golpes guardados, FFE9.. 4 PP, FFED espécie do inimigo.
# Endereços de variáveis lidos das constantes do jogo (a Coop 3 move as tabelas da batalha).
# Uso: python possessao.py ROM [ROM2...] -> confere e grava possessao_entradas.txt e possessao_novo.txt
import os, re, struct, sys
from keystone import Ks, KS_ARCH_ARM, KS_MODE_THUMB

AQUI = os.path.dirname(os.path.abspath(__file__))
MV = 688                      # Veevee Volley (golpe de parceiro do Let's Go): ninguém aprende no Quetzal. O 857 (golpe Z)
                              # aparecia na luta como "um mov. FANTASMA"
EF = 0x18D                    # efeito sem nenhum golpe
ANIM_MEMENTO = 0x084939DA
MOVES, NOMES, ANIMS, EFEITOS = 0x53AD34, 0x5188DA, 0x46AB1C, 0x4A9994
DESC_CURTA, DESC_LONGA = 0x12DB0A4, 0x12DBDE4
FALHOU, FIM_GOLPE = 0x084AEE8C, 0x084ACFBC
INSTR, ATK, TGT = 0x0202320C, 0x02023204, 0x02023205
L = dict(MONS=0x08088790, ACT=0x08046A4C, ORD=0x08046A48, BYT=0x08046A50, CNT=0x08046A44, CMV=0x08044518,
         BS=0x08046B88, CUR=0x08047398, SIDE=0x0808529C)   # BS: ponteiro de gBattleStruct (+0x61 = chosenMovePositions)
EST, SLOTK, SMOV, SPP, SESP = 0x0203FF74, 0x0203FF75, 0x0203FF76, 0x0203FFE9, 0x0203FFED
CD, CD_PP = 0x0203FF7E, 0x0203FF7F
# Poké Ball no possuído (pedido 20/12/2026): no turno 2, Bolsa com Poké Ball (gLastUsedItem == 1, constante ITEM_LIT do
# handleballthrow) não é mais "ficou parado": a bola é jogada, o inimigo perde a vez e PEGA = 0x80 | inimigo faz a captura
# (hack-fonte/nuvem/captura/captura.py) dar 100%. A 'set' apaga PEGA e ROUBO (PEGA+1, roubo.py) no começo de todo turno. Byte livre (0x0203FF20..2F).
PEGA, ITEM_LIT = 0x0203FF2E, 0x080887A4
R13 = (0x09FFA270, 0x09FFA2B0)       # (0x09FFA2B0.. é do roubo.py) rotina 'item' (a R2 não tinha mais espaço); FF e fora do que o site grava
ITEM_ASM = f'''
item:
cmp r0, #1
bne i_nao
ldr r0, ={ITEM_LIT}
ldr r0, [r0]
ldrh r0, [r0]
cmp r0, #1
bne i_nao
ldr r0, ={PEGA}
movs r1, #0x80
orrs r1, r7
strb r1, [r0]
ldr r0, ={L['ACT']}
ldr r0, [r0]
movs r1, #0x0d
strb r1, [r0, r7]
movs r0, #1
bx lr
i_nao:
movs r0, #0
bx lr
'''   # descanso: bits0-3 contador (2 -> 1 -> 0), bits4-6 batalhador; PP guardado
R7 = (0x09FFFC00, 0x09FFFE00)        # descanso, pulo da vez, mensagem do descanso (FF)
# Mensagem do descanso (pedido 29/11): escolher a Possessao no turno de descanso mostra "Possuir desgasta <nome>!
# Aguarde um turno!" em vez de "Não tem PP restante". TrySetCantSelectMoveBattleScript põe o script de sem PP
# (0x084B0A79, constante 0x0804CD64) em gSelectionBattleScripts[r5] (constante 0x0804CD60, muda no Coop 3) quando o golpe
# r6 está sem PP: desvio em 0x0804CD18 troca pelo script novo (printselectionstring 0x7FFF) se r6 = Possessao e o descanso
# está no turno 1. BufferStringBattle (0x081D5BCC) deixava texto vazio para número > 744 (a tabela vai até 744): agora
# esse caminho escreve a mensagem nova.
G_SEL = (0x4CD18, '1148a90009181148')   # ldr r0,=gSelectionBattleScripts; lsls r1,r5,#2; adds r1,r0; ldr r0,=script sem PP
G_TXT = (0x1D5BD4, '0149ff2008700ae0842d0202')   # (id > 744) ldr r1,=gDisplayedStringBattle; movs r0,#0xff; strb; b fim; literal
ID_DESCANSO = 0x7FFF   # 745 o Quetzal já usa ("Uma presença sombria..."); acima de 744 sem uso chega no caminho do texto vazio
R1 = (0x09FE8B00, 0x09FE8C00)    # verificação, curas, devolve (FF nas duas ROMs)
R2 = (0x09FF8070, 0x09FF8200)    # desvio das escolhas do turno 2 (FF). Era 0x09FFADB0..0x09FFAF00: cresceu com a Poké Ball (20/12)
R3 = (0x09FFF860, 0x09FFF900)    # desvio do fim do turno + descrição curta (FF)
R9 = (0x09FFFB90, 0x09FFFC00)    # script roubo (FF; o veneno.py usa até 0x09FFFB64)
R10 = (0x09FFF9A0, 0x09FFFA00)   # rotina pune (FF; o R6 usa até 0x09FFF96C, o veneno começa em 0x09FFFA00)
# Castigo (pedido 29/11): depois do aumento roxo do Greavard, o mesmo status do inimigo CAI 2 níveis ("caiu
# drasticamente"), com a animação e o texto normais da queda. "pune" põe sStatChanger (0x0202350A) = status | 0x90
# (-2) e o atacante de volta no inimigo (guardado em CD_PP pelo "rouba"); o script segue com statbuffchange no próprio.
SSTAT = 0x0202350A
R8 = (0x09FECE00, 0x09FED000)    # classe, attackcanceler, escudo, tipos, rouba (FF; antes 0x09FFFE80, ficou pequeno)
# Tipos no golpe em si mesmo (pedido 29/11: "fraqueza conta, resistência e imunidade não"): o attackcanceler troca a
# marca 0x80|inimigo por 0x40|inimigo ("golpe em si mesmo em andamento", apagada no fim do turno pelo esfria).
# GetTypeModifier (0x080680CC; tabela 0x08538110, 20 tipos, u32 0x1000 = 1x) tem o fim desviado em 0x08068118: com a
# marca 0x40 e atacante = alvo = o marcado, valor menor que 0x1000 (½, ¼ por tipo, 0) vira 0x1000; 2x continua.
G_TIPO = (0x68118, '8918086830bc02bc')   # adds r1,r1,r2; ldr r0,[r1]; pop {r4,r5}; pop {r1}
# Ataque escolhido no turno 2 (pedido 29/11: "o meu pokemon não ganha nenhuma vantagem"): o inimigo usa o golpe de ataque
# NELE MESMO. O desvio das escolhas põe o golpe como no caso de status e marca CD_PP = 0x80 | inimigo (CD_PP só guarda o
# PP do descanso depois, no fim do turno). O comando 0x00 (attackcanceler, tabela 0x08538F54, igual nas duas ROMs) passa
# por "atkc": se quem ataca é o inimigo marcado, apaga a marca e põe gBattlerTarget = ele mesmo.
TAB_CMD0 = 0x538F54
ATKC_ORIG = 0x0806C245
R4 = (0x09FFFE00, 0x09FFFE80)    # descrição longa (FF); antes 0x09FFC988, que o reverso.py passou a usar
R5 = (0x09A8643C, 0x09A8653C)    # aplicação + tabela + script: lugar da imagem/paleta antigas da Dusk Ball (sem uso
                                 # desde bola_beast.py; não é FF, vai como troca com os bytes originais)
R6 = (0x09FFF910, 0x09FFF9A0)    # nome na pergunta "O que ... vai fazer?" (FF)
G_NOME = (0x91782, '0f49fd2008700720')   # dentro do pedido de ação do jogador (0x08091748): monta gBattleTextBuff1
G_SET = (0x469FC, 'f0b557464e464546')  # push {r4-r7,lr}; mov r7,sl; mov r6,sb; mov r5,r8
G_FIM = (0x44608, 'f0b54f464646c0b4')  # push {r4-r7,lr}; mov r7,sb; mov r6,r8; push {r6,r7}
CURAS = [105, 135, 208, 303, 456, 355, 234, 235, 236, 659, 156, 256, 668, 791]   # golpes que curam quem usa


def ascii_pt(s):
    t = {' ': 0, 'é': 0x1B, 'ê': 0x1C, 'á': 0x17, 'ã': 0x32, 'ç': 0x19, 'ó': 0x23, 'í': 0x6F, '.': 0xAD, ',': 0xB8, '!': 0xAB, '\n': 0xFE}   # conferidos no texto da ROM
    out = bytearray()
    for ch in s:
        if 'A' <= ch <= 'Z': out.append(0xBB + ord(ch) - 65)
        elif 'a' <= ch <= 'z': out.append(0xD5 + ord(ch) - 97)
        else: out.append(t[ch])
    return bytes(out) + b'\xff'


def monta(asm, onde, fim, extra=b''):
    ks = Ks(KS_ARCH_ARM, KS_MODE_THUMB)
    linhas = [l.split('@')[0].strip() for l in asm.strip().splitlines()]
    linhas = [l for l in linhas if l]
    rotulos = [l[:-1] for l in linhas if l.endswith(':') and not l.startswith('_')]
    linhas += ['.align 2'] + ['.word %s' % r for r in rotulos]
    vals, marc = [], []
    for i, l in enumerate(linhas):
        m = re.match(r'ldr (r\d), =(.+)$', l)
        if m:
            v = int(eval(m.group(2), globals())) & 0xFFFFFFFF
            if v not in vals: vals.append(v)
            marc.append((i, int(m.group(1)[1:]), v))
            linhas[i] = '.short %d' % (0xE800 + len(marc) - 1)
    cod = bytearray(ks.asm(chr(10).join(linhas), onde)[0])
    n = len(cod) - 4 * len(rotulos)
    ender = dict(zip(rotulos, struct.unpack_from('<%dI' % len(rotulos), cod, n)))
    cod = cod[:n]
    base = (onde + len(cod) + 3) & ~3
    for k, (i, rd, v) in enumerate(marc):
        pos = [p for p in range(0, n, 2) if struct.unpack_from('<H', cod, p)[0] == 0xE800 + k]
        assert len(pos) == 1, (k, pos)
        off = base + 4 * vals.index(v) - ((onde + pos[0] + 4) & ~3)
        assert 0 <= off < 1024 and off % 4 == 0, (hex(v), off)
        struct.pack_into('<H', cod, pos[0], 0x4800 | rd << 8 | off // 4)
    p = 0
    while p < n:
        w = struct.unpack_from('<H', cod, p)[0]
        if (w >> 11) == 0x1E:
            assert (struct.unpack_from('<H', cod, p + 2)[0] >> 11) == 0x1F, hex(p); p += 4; continue
        assert (w >> 11) not in (0x1D, 0x1F), ('Thumb-2?', hex(onde + p), hex(w)); p += 2
    blob = bytes(cod) + bytes(base - onde - len(cod)) + struct.pack('<%dI' % len(vals), *vals)
    blob += extra
    assert onde + len(blob) <= fim, (hex(onde), hex(len(blob)))
    return blob, ender


# ---------------- comum: r0 = batalhador -> r0 = endereço em gBattleMons ----------------
MON = '''
posbase:
ldr r0, =L['BS']
ldr r0, [r0]
ldr r0, [r0]
ldr r1, =0x0804A2C4
ldrh r1, [r1]
movs r2, #0xff
ands r2, r1
lsrs r1, r1, #8
cmp r1, #0x30
beq pb_soma
subs r0, r0, r2
bx lr
pb_soma:
adds r0, r0, r2
bx lr
mon:
ldr r1, =L['MONS']
ldr r1, [r1]
movs r2, #0x60
muls r0, r2, r0
adds r0, r0, r1
bx lr
'''

# ---------------- área 1: verificação e aplicação (chamadas pelo script, callnative = avança 5) ----------------
def r1_asm(tab_at):
    return MON + DEVOLVE + f'''
checa:
push {{r4, r5, lr}}
ldr r0, ={EST}
ldrb r0, [r0]
movs r1, #3
tst r0, r1
bne ch_falha
ldr r0, ={TGT}
ldrb r4, [r0]
ldr r0, ={ATK}
ldrb r5, [r0]
ldr r0, =L['SIDE']
ldr r0, [r0]
ldrb r1, [r0, r4]
ldrb r2, [r0, r5]
eors r1, r2
movs r2, #1
tst r1, r2
beq ch_falha
adds r0, r4, #0
bl mon
adds r0, #0x20
ldrb r1, [r0, #2]
cmp r1, #14
beq ch_falha
ldrb r1, [r0, #3]
cmp r1, #14
beq ch_falha
ldrb r1, [r0, #4]
cmp r1, #14
beq ch_falha
ldr r1, ={INSTR}
ldr r0, [r1]
adds r0, #5
str r0, [r1]
pop {{r4, r5}}
pop {{r0}}
bx r0
ch_falha:
ldr r1, ={INSTR}
ldr r0, ={FALHOU}
str r0, [r1]
pop {{r4, r5}}
pop {{r0}}
bx r0

ecura:
ldr r1, ={tab_at}
ec_l:
ldrh r2, [r1]
cmp r2, #0
beq ec_nao
cmp r2, r0
beq ec_sim
adds r1, #2
b ec_l
ec_sim:
movs r0, #1
bx lr
ec_nao:
movs r0, #0
bx lr
'''


def r5_asm():
    return f'''aplica:
push {{r4, r5, r6, r7, lr}}
ldr r0, ={ATK}
ldrb r6, [r0]
ldr r0, ={TGT}
ldrb r7, [r0]
adds r0, r6, #0
bl mon5
adds r4, r0, #0
adds r0, r7, #0
bl mon5
adds r5, r0, #0
ldr r2, ={SMOV}
movs r3, #0
ap_m:
adds r1, r3, #0
adds r1, #0x0c
ldrb r0, [r4, r1]
strb r0, [r2, r3]
ldrb r0, [r5, r1]
strb r0, [r4, r1]
adds r3, #1
cmp r3, #8
bne ap_m
ldr r2, ={SPP}
movs r3, #0
ap_p:
adds r1, r3, #0
adds r1, #0x25
ldrb r0, [r4, r1]
strb r0, [r2, r3]
ldrb r0, [r5, r1]
strb r0, [r4, r1]
adds r3, #1
cmp r3, #4
bne ap_p
ldrb r0, [r5, #0]
ldr r2, ={SESP}
strb r0, [r2, #0]
ldrb r0, [r5, #1]
strb r0, [r2, #1]
lsls r0, r7, #5
lsls r1, r6, #2
orrs r0, r1
movs r1, #1
orrs r0, r1
ldr r2, ={EST}
strb r0, [r2]
ldr r0, =L['CNT']
ldr r0, [r0]
ldrb r4, [r0]
ldr r0, =L['CUR']
ldr r0, [r0]
ldrb r5, [r0]
ldr r0, =L['BYT']
ldr r2, [r0]
ldr r0, =L['ORD']
ldr r3, [r0]
ap_o:
adds r5, #1
cmp r5, r4
bge ap_fim
ldrb r0, [r2, r5]
cmp r0, r7
bne ap_o
movs r0, #0x0d
strb r0, [r3, r5]
b ap_o
ap_fim:
ldr r1, ={INSTR}
ldr r0, [r1]
adds r0, #5
str r0, [r1]
pop {{r4, r5, r6, r7}}
pop {{r0}}
bx r0


mon5:
ldr r1, =L['MONS']
ldr r1, [r1]
movs r2, #0x60
muls r0, r2, r0
adds r0, r0, r1
bx lr
'''


def r2_asm(ecura, mon_end, dev_end, pos_end, pula, classe, ecura2, item):
    return f'''
set:
push {{r4, r5, r6, r7, lr}}
ldr r0, ={PEGA}
movs r1, #0
strb r1, [r0]
strb r1, [r0, #1]
ldr r0, ={EST}
ldrb r4, [r0]
movs r0, #3
ands r0, r4
cmp r0, #1
beq s_vai
b s_orig
s_vai:
lsrs r6, r4, #2
movs r0, #7
ands r6, r0
lsrs r7, r4, #5
lsls r0, r6, #4
adds r0, #2
ldr r1, ={CD}
strb r0, [r1]
adds r0, r6, #0
bl {mon_end}
adds r4, r0, #0
ldrh r0, [r4]
ldr r1, =1300
cmp r0, r1
beq s_g
adds r1, #1
cmp r0, r1
bne s_zera
s_g:
adds r0, r7, #0
bl {mon_end}
adds r5, r0, #0
ldr r2, ={SESP}
ldrb r0, [r2]
ldrb r1, [r2, #1]
lsls r1, r1, #8
orrs r0, r1
ldrh r1, [r5]
cmp r0, r1
bne s_nada
ldr r0, =L['ACT']
ldr r0, [r0]
ldrb r0, [r0, r6]
cmp r0, #0
bne s_item
bl {pos_end}
ldrb r3, [r0, r6]
lsls r0, r3, #1
adds r0, r0, r4
ldrh r2, [r0, #0x0c]
push {{r2, r3}}
ldr r0, =0x{(MOVES + 0x08000000):08X}
movs r1, #24
muls r1, r2, r1
adds r0, r0, r1
bl {ecura2}
pop {{r2, r3}}
cmp r0, #0
beq s_naocura
ldr r0, ={SPP}
ldrb r0, [r0, r3]
adds r1, r4, #0
adds r1, #0x25
strb r0, [r1, r3]
ldr r0, ={SLOTK}
strb r3, [r0]
ldr r0, ={EST}
ldrb r1, [r0]
movs r2, #3
bics r1, r2
movs r2, #2
orrs r1, r2
strb r1, [r0]
ldr r0, =L['ACT']
ldr r0, [r0]
movs r1, #0x0d
strb r1, [r0, r7]
b s_orig
s_naocura:
push {{r2}}
bl {dev_end}
pop {{r2}}
ldr r0, =0x{(MOVES + 0x08000000):08X}
movs r1, #24
muls r1, r2, r1
adds r0, r0, r1
bl {classe}
cmp r0, #0
bne s_ataque
movs r3, #0
s_busca:
lsls r0, r3, #1
adds r0, r0, r5
ldrh r0, [r0, #0x0c]
cmp r0, r2
beq s_achou
adds r3, #1
cmp r3, #4
bne s_busca
b s_nada2
s_achou:
ldr r0, =L['ACT']
ldr r0, [r0]
movs r1, #0
strb r1, [r0, r7]
movs r1, #0x0d
strb r1, [r0, r6]
ldr r0, =L['CMV']
ldr r0, [r0]
lsls r1, r7, #1
strh r2, [r0, r1]
bl {pos_end}
strb r3, [r0, r7]
b s_zera
s_ataque:
ldr r0, ={CD_PP}
movs r1, #0x80
orrs r1, r7
strb r1, [r0]
movs r3, #0
b s_busca
s_item:
bl {item}
cmp r0, #0
beq s_nada
bl {dev_end}
b s_zera
s_nada:
bl {dev_end}
s_nada2:
bl {pula}
cmp r0, #0
bne s_orig
ldr r0, =L['ACT']
ldr r0, [r0]
movs r1, #0x0d
strb r1, [r0, r6]
strb r1, [r0, r7]
s_zera:
ldr r0, ={EST}
movs r1, #0
strb r1, [r0]
s_orig:
pop {{r4, r5, r6, r7}}
pop {{r3}}
mov lr, r3
push {{r4, r5, r6, r7, lr}}
mov r7, sl
mov r6, sb
mov r5, r8
ldr r3, ={0x08046A04 | 1}
bx r3


'''


def r3_asm(mon_end, dev_end, esfria):
    return f'''fim:
push {{r4, lr}}
ldr r0, ={EST}
ldrb r1, [r0]
movs r2, #3
ands r2, r1
cmp r2, #2
bne f_orig
movs r2, #0
strb r2, [r0]
lsrs r0, r1, #2
movs r1, #7
ands r0, r1
bl {mon_end}
adds r4, r0, #0
ldrh r0, [r4]
ldr r1, =1300
cmp r0, r1
beq f_g
adds r1, #1
cmp r0, r1
bne f_orig
f_g:
bl {dev_end}
ldr r0, ={SLOTK}
ldrb r3, [r0]
adds r1, r4, #0
adds r1, #0x25
ldrb r0, [r1, r3]
cmp r0, #0
beq f_orig
subs r0, #1
strb r0, [r1, r3]
f_orig:
pop {{r4}}
pop {{r3}}
mov lr, r3
push {{r4, r5, r6, r7, lr}}
mov r7, sb
mov r6, r8
push {{r6, r7}}
ldr r3, ={esfria | 1}
bx r3
'''


NOME_ASM = f'''
nome:
adds r2, r5, #0
ldr r0, ={EST}
ldrb r0, [r0]
movs r3, #3
ands r3, r0
cmp r3, #1
bne n_ok
lsrs r3, r0, #2
movs r4, #7
ands r3, r4
cmp r3, r5
bne n_ok
lsrs r2, r0, #5
n_ok:
ldr r1, =0x02022F14
movs r0, #0xfd
strb r0, [r1]
movs r0, #7
strb r0, [r1, #1]
strb r2, [r1, #2]
ldr r3, =0x080917C4
ldr r3, [r3]
lsls r0, r2, #1
adds r0, r0, r3
ldrh r0, [r0]
strb r0, [r1, #3]
movs r0, #0xff
strb r0, [r1, #4]
ldr r0, =0x09254E14
ldr r3, =0x081D5C05
bl n_chama
ldr r0, =0x080917A3
bx r0
n_chama:
bx r3
'''


# Descanso (pedido 29/11: "usei um turno, não posso usar de novo"): no turno 2 o desvio das escolhas marca CD = 2.
# No fim de cada turno (depois do fim da Possessao, antes de seguir BattleTurnPassed em 0x08044610):
#   CD 2 -> guarda o PP da Possessao do Greavard e põe 0 (o menu recusa: "não há PP"), CD = 1
#   CD 1 -> devolve o PP guardado, CD = 0. Só mexe em gBattleMons (o time não muda: o PP só vai para o time no ppreduce).
AUMENTOS = []   # (antes: lista de aumentos de vários status pelo caminho da cura; agora todos vão pelo roubo geral)
# Aumento de UM status (efeitos 10-17, 49-55; Withdraw, Swords Dance...): o INIMIGO usa o golpe (texto e animação dele),
# mas o script "roubo" (marca 0x20|inimigo, trocado no attackcanceler) põe o Greavard como atacante antes do
# statbuffchange e liga o roxo: só o Greavard sobe, em roxo (pedido 29/11). Os de vários status ficam como abaixo.
# Aumento do próprio status escolhido no turno 2 (pedido 29/11: "ele não ganha defesa, quem ganha sou somente eu"):
# vai pelo caminho da cura, o GREAVARD usa o golpe (PP sai da posição dele) e o inimigo não age. Aumentos = golpes de
# alvo próprio com efeito 10-17, 49-55 ou da lista AUMENTOS (Dragon Dance, Calm Mind, Bulk Up, Quiver Dance, Coil...).
# Fora: Belly Drum e Clangorous Soul (gastam vida), Geomancy (2 turnos), Protect/Substitute/Baton Pass/Teleport (ficam
# com o inimigo, que usa nele mesmo).


def atkc_asm(ecura, tab_aum, roubo=0):
    return f'''
ecura2:
ldrb r1, [r0, #11]
cmp r1, #2
bne e2_cura
ldrb r1, [r0, #8]
cmp r1, #0x10
bne e2_cura
ldrh r1, [r0]
ldr r2, ={tab_aum}
e2_l:
ldrh r3, [r2]
cmp r3, #0
beq e2_cura
cmp r3, r1
beq e2_sim
adds r2, #2
b e2_l
e2_sim:
movs r0, #1
bx lr
e2_cura:
ldrh r0, [r0]
ldr r1, ={ecura | 1}
bx r1
classe:
ldrb r1, [r0, #11]
cmp r1, #2
bne cl_sim
ldrb r1, [r0, #8]
cmp r1, #0x10
beq cl_proprio
ldrh r0, [r0]
cmp r0, #33
beq cl_nao
cmp r0, #18
blo cl_sim
cmp r0, #24
bls cl_nao
cmp r0, #57
blo cl_sim
cmp r0, #63
bls cl_nao
cmp r0, #65
beq cl_nao
cmp r0, #128
beq cl_nao
cmp r0, #200
beq cl_nao
ldr r1, =287
cmp r0, r1
beq cl_nao
adds r1, #1
cmp r0, r1
beq cl_nao
cl_sim:
movs r0, #1
bx lr
cl_proprio:
ldrh r1, [r0]
cmp r1, #109
beq cl_escudo
cmp r1, #124
beq cl_nao
cmp r1, #148
beq cl_nao
ldr r1, ={CD_PP}
movs r3, #0x20
orrs r3, r7
strb r3, [r1]
cl_nao:
movs r0, #0
bx lr
cl_escudo:
ldr r1, ={ESCUDO}
movs r3, #0x80
orrs r3, r6
strb r3, [r1]
b cl_nao
atkc:
ldr r0, ={ESCUDO}
ldrb r1, [r0]
lsrs r2, r1, #7
beq ac_marca
movs r2, #7
ands r1, r2
ldr r2, ={TGT}
ldrb r2, [r2]
cmp r2, r1
bne ac_marca
ldr r2, ={ATK}
ldrb r2, [r2]
eors r2, r1
lsls r2, r2, #31
beq ac_marca
ldr r2, ={L_MOVEATUAL}
ldr r2, [r2]
ldrh r2, [r2]
movs r3, #24
muls r2, r3
ldr r3, =0x{(MOVES + 0x08000000):08X}
adds r2, r2, r3
ldrb r2, [r2, #8]
cmp r2, #0x10
beq ac_marca
cmp r2, #0x20
bhi ac_marca
movs r2, #0
strb r2, [r0]
ldr r0, ={L_PROT}
ldr r0, [r0]
movs r2, #20
muls r2, r1
adds r0, r0, r2
ldrb r2, [r0]
movs r3, #1
orrs r2, r3
strb r2, [r0]
ldr r3, ={R12[0] | 1}
bx r3
ac_marca:
ldr r0, ={CD_PP}
ldrb r1, [r0]
lsrs r2, r1, #5
cmp r2, #1
bne ac_ataque
movs r2, #7
ands r1, r2
ldr r2, ={ATK}
ldrb r2, [r2]
cmp r1, r2
bne ac_ataque
ldr r3, ={INSTR}
ldr r3, [r3]
ldr r1, =0x084AD488
cmp r3, r1
beq ac_roubo
movs r1, #0x30
orrs r1, r2
strb r1, [r0]
b ac_orig
ac_roubo:
movs r1, #0
strb r1, [r0]
ldr r0, ={INSTR}
ldr r1, ={roubo}
str r1, [r0]
bx lr
ac_ataque:
movs r2, #0x80
tst r1, r2
beq ac_orig
movs r2, #7
ands r1, r2
ldr r2, ={ATK}
ldrb r2, [r2]
cmp r1, r2
bne ac_orig
movs r1, #0x40
orrs r1, r2
strb r1, [r0]
ldr r0, ={TGT}
strb r2, [r0]
ac_orig:
ldr r0, ={ATKC_ORIG}
bx r0
rouba:
ldr r0, ={CD}
ldrb r0, [r0]
lsrs r0, r0, #4
movs r1, #7
ands r0, r1
ldr r1, ={ATK}
ldrb r2, [r1]
ldr r3, ={CD_PP}
strb r2, [r3]
strb r0, [r1]
ldr r0, =0x0203FF33
movs r1, #1
strb r1, [r0]
ldr r1, ={INSTR}
ldr r0, [r1]
adds r0, #5
str r0, [r1]
bx lr
tipo:
adds r1, r1, r2
ldr r0, [r1]
movs r1, #0x80
lsls r1, r1, #5
cmp r0, r1
bhs t_fim
ldr r2, ={CD_PP}
ldrb r2, [r2]
lsrs r3, r2, #6
cmp r3, #1
bne t_fim
movs r3, #7
ands r2, r3
ldr r3, ={ATK}
ldrb r3, [r3]
cmp r2, r3
bne t_fim
ldr r3, ={TGT}
ldrb r3, [r3]
cmp r2, r3
bne t_fim
adds r0, r1, #0
t_fim:
pop {{r4, r5}}
pop {{r1}}
bx r1
'''


PUNE = f'''
pune:
ldr r0, ={SSTAT}
ldrb r1, [r0]
movs r2, #7
ands r1, r2
adds r1, #0x90
strb r1, [r0]
ldr r0, ={CD_PP}
ldrb r0, [r0]
ldr r1, ={ATK}
strb r0, [r1]
ldr r1, ={INSTR}
ldr r0, [r1]
adds r0, #5
str r0, [r1]
bx lr
'''


ESCUDO = 0x0203FF67   # escudo guardado: 0x80 | batalhador do Greavard (livre: a Ordem usa +6 e +8.. de 0x0203FF60)
# Escudo (pedido 29/11): Protect/Detect e família (efeito 109) escolhidos no turno 2: o inimigo usa e se protege
# (nada muda) e o Greavard GUARDA o escudo. No attackcanceler de um golpe do outro lado que mire o Greavard
# (alvo do golpe 0, 4, 8 ou 0x20), o escudo é gasto: liga o "protegido" do Greavard (gProtectStructs, constante
# 0x08080694; bit 0 do byte 0, o mesmo do Protect) e o jogo mostra "Greavard se protegeu!". Não gasta turno.
L_PROT, L_MOVEATUAL = 0x08080694, 0x08080658
R11 = (0x09FECA00, 0x09FECD00)   # roubo geral: ppreduce, moveend, escolha do castigo + script (FF)
R12 = (0x09FECD00, 0x09FECE00)   # animação do escudo guardado (FF)
# Animação do escudo (pedido 29/11): quando o escudo guardado bloqueia, antes do golpe do inimigo toca a animação do
# Protect NO Greavard: guarda golpe/atacante/alvo/instrução em SMOV (livre fora do turno 2), põe Protect (182) com
# atacante = alvo = Greavard e roda "09 0A FF volta"; "volta" devolve tudo e o attackcanceler original segue.
PROTECT = 182
# Roubo geral (pedido 29/11: "em vez de mapear golpes, se for de status"): golpe de status no próprio usuário (menos cura,
# Baton Pass, Teleport) escolhido no turno 2. O attackcanceler marca CD_PP = 0x30|inimigo; depois do ppreduce (desvio do
# comando 0x03) o atacante vira o Greavard, o roxo liga e os níveis do Greavard são guardados em SMOV (livre: os golpes
# já foram devolvidos); SLOTK = 0x08|inimigo (castigo pendente). O texto "X usou Y!" já saiu com o nome do inimigo; o
# efeito e a animação vão para o Greavard. No moveend (desvio do comando 0x49) roda o script do castigo: para cada
# status que o Greavard ganhou, o inimigo perde 2 ("baixou muito"), um por vez.
PPRED_ORIG, MVEND_ORIG = 0x0806D831, 0x08073C45
MVEND_CADEIA = 0x09FF11C1   # o moveend já é desviado pelo Tempo do Imperador (Protetor Glacial): o nosso chama o dele.
                            # No game.js a nossa troca da tabela tem que vir DEPOIS da dele (a última vence).
def escudo_asm(script_at, texto_at=0):
    return f'''
escanim:
ldr r0, ={SMOV}
ldr r2, ={L_MOVEATUAL}
ldr r2, [r2]
ldrh r3, [r2]
strh r3, [r0]
ldr r3, ={ATK}
ldrb r3, [r3]
strb r3, [r0, #2]
ldr r3, ={TGT}
ldrb r3, [r3]
strb r3, [r0, #3]
ldr r3, ={INSTR}
ldr r3, [r3]
strh r3, [r0, #4]
lsrs r3, r3, #16
strh r3, [r0, #6]
movs r3, #{PROTECT}
strh r3, [r2]
ldr r3, ={ATK}
strb r1, [r3]
ldr r3, ={TGT}
strb r1, [r3]
push {{lr}}
ldr r0, =0x0806F2E8
ldr r0, [r0]
movs r1, #1
strb r1, [r0, #7]
ldr r0, =0x02022D6C
movs r1, #0
strh r1, [r0]
strh r1, [r0, #2]
ldr r0, ={texto_at}
ldr r3, =0x081D5C05
bl es_chama
ldr r0, =0x02022D84
movs r1, #0
ldr r3, =0x081D7021
bl es_chama
ldr r3, ={INSTR}
ldr r0, ={script_at}
str r0, [r3]
pop {{r0}}
bx r0
es_chama:
bx r3
volta:
ldr r0, ={SMOV}
ldr r2, ={L_MOVEATUAL}
ldr r2, [r2]
ldrh r3, [r0]
strh r3, [r2]
ldrb r3, [r0, #2]
ldr r2, ={ATK}
strb r3, [r2]
ldrb r3, [r0, #3]
ldr r2, ={TGT}
strb r3, [r2]
ldrh r3, [r0, #4]
ldrh r2, [r0, #6]
lsls r2, r2, #16
orrs r3, r2
ldr r2, ={INSTR}
str r3, [r2]
bx lr
'''


GERAL = f'''
ppred:
push {{r4, lr}}
ldr r0, ={INSTR}
ldr r4, [r0]
ldr r3, ={PPRED_ORIG}
bl g_chama
ldr r0, ={INSTR}
ldr r0, [r0]
cmp r0, r4
beq pp_fim
ldr r0, ={CD_PP}
ldrb r1, [r0]
lsrs r2, r1, #3
cmp r2, #6
bne pp_fim
movs r2, #7
ands r1, r2
ldr r2, ={ATK}
ldrb r3, [r2]
cmp r1, r3
bne pp_fim
movs r3, #0
strb r3, [r0]
ldr r0, ={SLOTK}
movs r3, #8
orrs r3, r1
strb r3, [r0]
ldr r0, ={CD}
ldrb r0, [r0]
lsrs r0, r0, #4
movs r3, #7
ands r0, r3
strb r0, [r2]
movs r1, #0x60
muls r1, r0
ldr r2, ={L['MONS']}
ldr r2, [r2]
adds r2, r2, r1
adds r2, #0x18
ldr r3, ={SMOV}
movs r1, #0
pp_l:
ldrb r0, [r2, r1]
strb r0, [r3, r1]
adds r1, #1
cmp r1, #8
bne pp_l
ldr r0, =0x0203FF33
movs r1, #1
strb r1, [r0]
pp_fim:
pop {{r4}}
pop {{r0}}
bx r0
g_chama:
bx r3
mvend:
ldr r0, ={SLOTK}
ldrb r1, [r0]
lsrs r2, r1, #3
cmp r2, #1
bne mv_orig
ldr r0, ={INSTR}
ldr r1, ={{castigo}}
str r1, [r0]
bx lr
mv_orig:
ldr r0, ={MVEND_CADEIA}
bx r0
pick:
push {{r4, r5, lr}}
ldr r0, ={CD}
ldrb r0, [r0]
lsrs r0, r0, #4
movs r1, #7
ands r0, r1
movs r1, #0x60
muls r0, r1
ldr r1, ={L['MONS']}
ldr r1, [r1]
adds r4, r0, r1
adds r4, #0x18
ldr r5, ={SMOV}
movs r2, #1
pk_l:
ldrb r0, [r4, r2]
ldrb r1, [r5, r2]
cmp r0, r1
bhi pk_achou
adds r2, #1
cmp r2, #8
bne pk_l
ldr r0, ={SLOTK}
movs r1, #0
strb r1, [r0]
ldr r0, =0x0203FF33
strb r1, [r0]
ldr r0, ={INSTR}
ldr r1, ={FIM_GOLPE}
str r1, [r0]
pop {{r4, r5}}
pop {{r0}}
bx r0
pk_achou:
strb r0, [r5, r2]
adds r2, #0x90
ldr r0, ={SSTAT}
strb r2, [r0]
ldr r0, ={SLOTK}
ldrb r0, [r0]
movs r1, #7
ands r0, r1
ldr r1, ={ATK}
strb r0, [r1]
ldr r1, ={INSTR}
ldr r0, [r1]
adds r0, #5
str r0, [r1]
pop {{r4, r5}}
pop {{r0}}
bx r0
'''


ESFRIA = f'''
esfria:
push {{r4, r5}}
ldr r0, ={CD_PP}
ldrb r1, [r0]
cmp r1, #0x20
blo e_marca
movs r1, #0
strb r1, [r0]
e_marca:
ldr r0, ={SLOTK}
ldrb r1, [r0]
cmp r1, #8
blo e_marca2
movs r1, #0
strb r1, [r0]
e_marca2:
ldr r0, ={EST}
ldrb r1, [r0]
movs r2, #3
ands r2, r1
cmp r2, #3
bne e_cd
movs r1, #0
strb r1, [r0]
e_cd:
ldr r2, ={CD}
ldrb r0, [r2]
movs r1, #0x0f
ands r1, r0
beq e_fim
lsrs r0, r0, #4
movs r3, #0x60
muls r0, r3
ldr r3, ={L['MONS']}
ldr r3, [r3]
adds r4, r0, r3
movs r3, #0
e_busca:
lsls r0, r3, #1
adds r0, r0, r4
ldrh r0, [r0, #0x0c]
ldr r5, ={MV}
cmp r0, r5
beq e_achou
adds r3, #1
cmp r3, #4
bne e_busca
movs r0, #0
strb r0, [r2]
b e_fim
e_achou:
adds r4, #0x25
ldr r5, ={CD_PP}
cmp r1, #2
bne e_volta
ldrb r0, [r4, r3]
strb r0, [r5]
movs r0, #0
strb r0, [r4, r3]
ldrb r0, [r2]
subs r0, #1
strb r0, [r2]
b e_fim
e_volta:
ldrb r0, [r4, r3]
cmp r0, #0
bne e_zera
ldrb r0, [r5]
strb r0, [r4, r3]
e_zera:
movs r0, #0
strb r0, [r2]
e_fim:
pop {{r4, r5}}
ldr r3, ={0x08044610 | 1}
bx r3
'''


# Pulo da vez durante a possessão (ataque/Fugir/Bolsa/Pokémon no turno 2): antes os dois só perdiam a vez (0xD) sem
# nada na tela e parecia que o turno não tinha passado. Agora o Greavard "usa" a Possessao em modo pulo (estado 3):
# o script novo começa com "pre", que nesse modo só escreve "<inimigo> / ficou parado, possuído!" e termina o golpe
# (sem "usou", sem PP). Fora desse modo segue o script antigo. A mensagem é escrita direto na janela (expande +
# BattlePutTextOnWindow; gBattle_BG0_X/Y 0x02022D6C/6E = 0 para a janela aparecer no lugar do menu) e liga gBattleCommunication[7] (constante 0x0806F2E8) para o waitmessage esperar.
def r7_extra(posbase, texto_at, pulo_at, script_velho, sel_script=0):
    return f'''
pula:
push {{lr}}
movs r3, #0
p_busca:
lsls r0, r3, #1
adds r0, r0, r4
ldrh r0, [r0, #0x0c]
ldr r1, ={MV}
cmp r0, r1
beq p_achou
adds r3, #1
cmp r3, #4
bne p_busca
movs r0, #0
pop {{r1}}
bx r1
p_achou:
ldr r0, ={L['ACT']}
ldr r0, [r0]
movs r1, #0
strb r1, [r0, r6]
movs r1, #0x0d
strb r1, [r0, r7]
ldr r0, ={L['CMV']}
ldr r0, [r0]
lsls r1, r6, #1
ldr r2, ={MV}
strh r2, [r0, r1]
push {{r3}}
bl {posbase}
pop {{r3}}
strb r3, [r0, r6]
ldr r0, ={EST}
ldrb r1, [r0]
movs r2, #3
orrs r1, r2
strb r1, [r0]
movs r0, #1
pop {{r1}}
bx r1
pre:
ldr r0, ={EST}
ldrb r1, [r0]
movs r2, #3
ands r2, r1
cmp r2, #3
bne pr_normal
movs r1, #0
strb r1, [r0]
push {{lr}}
ldr r0, =0x0806F2E8
ldr r0, [r0]
movs r1, #1
strb r1, [r0, #7]
ldr r0, =0x02022D6C
movs r1, #0
strh r1, [r0]
strh r1, [r0, #2]
ldr r0, ={texto_at}
ldr r3, =0x081D5C05
bl pr_chama
ldr r0, =0x02022D84
movs r1, #0
ldr r3, =0x081D7021
bl pr_chama
ldr r1, ={INSTR}
ldr r0, ={pulo_at}
str r0, [r1]
pop {{r0}}
bx r0
pr_normal:
ldr r1, ={INSTR}
ldr r0, ={script_velho}
str r0, [r1]
bx lr
pr_chama:
bx r3
selpp:
ldr r0, =0x0804CD60
ldr r0, [r0]
lsls r1, r5, #2
adds r1, r1, r0
ldr r0, =0x0804CD64
ldr r0, [r0]
ldr r2, ={MV}
cmp r6, r2
bne sp_volta
ldr r2, ={CD}
ldrb r2, [r2]
lsls r2, r2, #28
lsrs r2, r2, #28
cmp r2, #1
bne sp_volta
ldr r0, ={sel_script}
sp_volta:
ldr r2, =0x0804CD21
bx r2
'''


DEVOLVE = f'''
devolve:
ldr r2, ={SMOV}
movs r3, #0
dv_m:
ldrb r0, [r2, r3]
adds r1, r3, #0
adds r1, #0x0c
strb r0, [r4, r1]
adds r3, #1
cmp r3, #8
bne dv_m
ldr r2, ={SPP}
movs r3, #0
dv_p:
ldrb r0, [r2, r3]
adds r1, r3, #0
adds r1, #0x25
strb r0, [r4, r1]
adds r3, #1
cmp r3, #4
bne dv_p
bx lr


'''


def textos():
    curta = ascii_pt('Possui o alvo. No turno\nseguinte você escolhe o golpe.')
    longa = ascii_pt('O Greavard entra no corpo do alvo\ne ele perde a vez. No turno\nseguinte você escolhe o golpe dele.')
    return curta, longa


def gera(rom):
    curas_ef = sorted({struct.unpack_from('<H', rom, MOVES + 24 * m)[0] for m in CURAS} - {0})   # 0 = fim da tabela
    b5, e5 = monta(r5_asm(), R5[0], R5[1])
    tab_at = (R5[0] + len(b5) + 1) & ~1
    tab = struct.pack('<%dH' % (len(curas_ef) + 1), *curas_ef, 0)
    b1, e1 = monta(r1_asm(tab_at), R1[0], R1[1])
    script_at = tab_at + len(tab)
    script = (bytes([0x00, 0x02, 0x03, 0xFF]) + struct.pack('<I', e1['checa'] | 1) + bytes([0x09, 0x0A, 0xFF])
              + struct.pack('<I', e5['aplica'] | 1) + bytes([0x28]) + struct.pack('<I', FIM_GOLPE))
    b5 = b5 + bytes(tab_at - R5[0] - len(b5)) + tab + script
    assert R5[0] + len(b5) <= R5[1], hex(len(b5))
    texto = bytes([0xFD, 0x10, 0xFE]) + ascii_pt('ficou parado, possuído!')
    pulo = bytes([0x12, 0x90, 0x00, 0x28]) + struct.pack('<I', FIM_GOLPE)          # waitmessage; goto fim do golpe
    desc_txt = ascii_pt('Possuir desgasta ')[:-1] + bytes([0xFD, 0x0F]) + ascii_pt('!\nAguarde um turno!')[:-1] + bytes([0xFB, 0xFF])   # FB = espera o botão (igual ao texto de sem PP)
    sel = bytes([0x11]) + struct.pack('<H', ID_DESCANSO) + bytes([0x44])           # printselectionstring 745; endselectionscript
    asm7 = lambda t, p, sl: ESFRIA + r7_extra(e1['posbase'], t, p, script_at + 1, sl)
    t_at = p_at = sel_at = 0
    for _ in range(5):
        b7, e7 = monta(asm7(t_at, p_at, sel_at), R7[0], R7[1])
        t2 = (R7[0] + len(b7) + 3) & ~3
        p2 = t2 + len(texto)
        s2 = p2 + len(pulo) + 6
        if (t2, p2, s2) == (t_at, p_at, sel_at): break
        t_at, p_at, sel_at = t2, p2, s2
    novo_script = p_at + len(pulo)
    novo = bytes([0x00, 0xFF]) + struct.pack('<I', e7['pre'] | 1)                     # attackcanceler; callnative pre
    desc_at = sel_at + len(sel)
    b7 = b7 + bytes(t_at - R7[0] - len(b7)) + texto + pulo + novo + sel + desc_txt
    assert R7[0] + len(b7) <= R7[1], hex(len(b7))
    assert R7[0] + len(b7) <= R7[1], hex(len(b7))
    script_at = novo_script
    tab_aum = struct.pack('<%dH' % (len(AUMENTOS) + 1), *AUMENTOS, 0)
    s8, t8 = R9[0], 0
    for _ in range(5):
        b8, e8 = monta(atkc_asm(e1['ecura'], t8, s8), R8[0], R8[1])
        n8 = (R8[0] + len(b8) + 1) & ~1
        if n8 == t8: break
        t8 = n8
    b8 = b8 + bytes(t8 - R8[0] - len(b8)) + tab_aum
    assert R8[0] + len(b8) <= R8[1], hex(len(b8))
    b10, e10 = monta(PUNE, R10[0], R10[1])
    cast_at = 0
    for _ in range(4):
        b11, e11 = monta(GERAL.replace('{castigo}', str(cast_at)), R11[0], R11[1])
        n11 = (R11[0] + len(b11) + 3) & ~3
        if n11 == cast_at: break
        cast_at = n11
    Wc = lambda v: struct.pack('<I', v)
    a_an = cast_at + 5 + 7 + 11 + 5
    castigo = (bytes([0xFF]) + Wc(e11['pick'] | 1)
               + bytes([0x89, 0x01, 0x40]) + Wc(cast_at)
               + bytes([0x29, 0x03]) + Wc(0x020233A1) + bytes([0x02]) + Wc(a_an)
               + bytes([0x28]) + Wc(cast_at))
    assert cast_at + len(castigo) == a_an
    castigo += (bytes([0x47, 0x45, 0x01, 0x00]) + Wc(0x02023500)
                + bytes([0x13]) + Wc(0x09254C9A) + bytes([0x12, 0x40, 0x00])
                + bytes([0x28]) + Wc(cast_at))
    b11 = b11 + bytes(cast_at - R11[0] - len(b11)) + castigo
    assert R11[0] + len(b11) <= R11[1], hex(len(b11))
    gera.ppred, gera.mvend = e11['ppred'], e11['mvend']
    txt12 = bytes([0xFD, 0x0F]) + ascii_pt(' usou a\nproteção guardada!')
    sc12 = tx12 = 0
    for _ in range(5):
        b12, e12 = monta(escudo_asm(sc12, tx12), R12[0], R12[1])
        n12 = R12[0] + len(b12)
        m12 = n12 + 12
        if (n12, m12) == (sc12, tx12): break
        sc12, tx12 = n12, m12
    assert e12['escanim'] == R12[0]
    # anima o Protect no Greavard, espera o texto, volta
    b12 = b12 + bytes([0x09, 0x0A, 0x12, 0x40, 0x00, 0xFF]) + struct.pack('<I', e12['volta'] | 1) + bytes(2) + txt12
    assert R12[0] + len(b12) <= R12[1], hex(len(b12))
    # o inimigo "usa" o golpe (texto, PP, animação nele); antes do aumento o atacante vira o Greavard (roxo)
    W = lambda v: struct.pack('<I', v)
    FIM, COM = 0x084ACFBC, 0x020233A1             # fim do golpe; gBattleCommunication+5 (texto escolhido)
    base = R9[0]
    # 0: inimigo "usa"; 5: rouba; 10: aumento no Greavard; 17: se não é "não sobe mais" -> anima; 28: pausa; 31: texto
    a_anim, a_txt, a_pune = base + 36, base + 44, base + 52
    roubo = (bytes([0x00, 0x02, 0x03, 0x09, 0x0A, 0xFF]) + W(e8['rouba'] | 1)
             + bytes([0x89, 0x01, 0x40]) + W(a_pune)
             + bytes([0x29, 0x01]) + W(COM) + bytes([0x02]) + W(a_anim)
             + bytes([0x39, 0x20, 0x00, 0x28]) + W(a_txt))
    assert base + len(roubo) == a_anim
    roubo += bytes([0x47, 0x45, 0x01, 0x00]) + W(0x02023500)                      # animação de status no Greavard (roxo)
    assert base + len(roubo) == a_txt
    roubo += bytes([0x13]) + W(0x09254C8E) + bytes([0x12, 0x40, 0x00])           # "X de Greavard subiu!"
    assert base + len(roubo) == a_pune
    a_anim2 = a_pune + 5 + 7 + 11 + 5
    roubo += (bytes([0xFF]) + W(e10['pune'] | 1)
              + bytes([0x89, 0x01, 0x40]) + W(FIM)                                  # -2 no próprio inimigo
              + bytes([0x29, 0x03]) + W(COM) + bytes([0x02]) + W(a_anim2)          # texto 0/1 = caiu -> anima
              + bytes([0x28]) + W(FIM))
    assert base + len(roubo) == a_anim2
    roubo += (bytes([0x47, 0x45, 0x01, 0x00]) + W(0x02023500)
              + bytes([0x13]) + W(0x09254C9A) + bytes([0x12, 0x40, 0x00])          # "X de Applin caiu drasticamente!"
              + bytes([0x28]) + W(FIM))
    b9 = roubo
    assert R9[0] + len(b9) <= R9[1], hex(len(b9))
    assert R8[0] + len(b8) <= R8[1], hex(len(b8))
    gera.atkc = e8['atkc']
    gera.tipo = e8['tipo']
    b13, e13 = monta(ITEM_ASM, R13[0], R13[1])
    b2, e2 = monta(r2_asm(e1['ecura'], e1['mon'], e1['devolve'], e1['posbase'], e7['pula'], e8['classe'], e8['ecura2'], e13['item']), R2[0], R2[1])
    curta, longa = textos()
    b3, e3 = monta(r3_asm(e1['mon'], e1['devolve'], e7['esfria']), R3[0], R3[1])
    curta_at = R3[0] + len(b3)
    b3 = b3 + curta
    assert R3[0] + len(b3) <= R3[1], hex(len(b3))
    b4 = longa
    assert R4[0] + len(b4) <= R4[1], hex(len(b4))
    b6, e6 = monta(NOME_ASM, R6[0], R6[1])
    assert R6[0] + len(b6) <= R6[1], hex(len(b6))
    blocos = [(R1, b1), (R2, b2), (R3, b3), (R4, b4), (R6, b6), (R7, b7), (R8, b8), (R9, b9), (R10, b10), (R11, b11), (R12, b12), (R13, b13)]
    gera.extra = (e7['selpp'], desc_at)
    return blocos, (R5, b5), script_at, e2, e3, curta_at


if __name__ == '__main__':
    rom0 = open(sys.argv[1], 'rb').read()
    blocos, (r5, b5), script_at, e2, e3, curta_at = gera(rom0)
    dados = struct.pack('<H', EF) + bytes([0, 7, 0, 10, 0, 0, 0, 0, 5, 2]) + bytes(12)
    nome = ascii_pt('Possessao')
    nome = nome + bytes([0xFF]) * (17 - len(nome))
    fix = [
        (MOVES + 24 * MV, None, dados, 'dados do golpe 688 -> Possessao (Fantasma, status, PP 10, prioridade +5)'),
        (NOMES + 17 * MV, None, nome, 'nome'),
        (ANIMS + 4 * MV, None, struct.pack('<I', ANIM_MEMENTO), 'animação = a do Memento'),
        (EFEITOS + 4 * EF, None, struct.pack('<I', script_at), 'efeito 0x18D -> script da Possessao'),
        (DESC_CURTA + 4 * MV, None, struct.pack('<I', curta_at), 'descrição curta'),
        (DESC_LONGA + 4 * MV, None, struct.pack('<I', R4[0]), 'descrição longa'),
        (G_SET[0], bytes.fromhex(G_SET[1]), bytes.fromhex('004b1847') + struct.pack('<I', e2['set'] | 1), 'desvio: escolhas do turno 2'),
        (G_NOME[0], bytes.fromhex(G_NOME[1]) + rom0[G_NOME[0] + 8:G_NOME[0] + 10], bytes.fromhex('01490847c046') + struct.pack('<I', R6[0] | 1), 'desvio: nome do inimigo em "O que ... vai fazer?"'),
        (G_SEL[0], bytes.fromhex(G_SEL[1]), bytes.fromhex('00480047') + struct.pack('<I', gera.extra[0] | 1), 'desvio: mensagem do descanso no lugar de sem PP'),
        (G_TXT[0], bytes.fromhex(G_TXT[1]), bytes.fromhex('014e09e0') + bytes.fromhex(G_TXT[1])[4:8] + struct.pack('<I', gera.extra[1]), 'texto 745 = mensagem do descanso'),
        (G_TIPO[0], bytes.fromhex(G_TIPO[1]), bytes.fromhex('00480047') + struct.pack('<I', gera.tipo | 1), 'tipos: no golpe em si mesmo só a fraqueza conta'),
        (TAB_CMD0 + 4 * 0x03, struct.pack('<I', PPRED_ORIG), struct.pack('<I', gera.ppred | 1), 'ppreduce: roubo geral troca o atacante'),
        (TAB_CMD0 + 4 * 0x49, struct.pack('<I', MVEND_ORIG), struct.pack('<I', gera.mvend | 1), 'moveend: castigo do roubo geral'),
        (TAB_CMD0, struct.pack('<I', ATKC_ORIG), struct.pack('<I', gera.atkc | 1), 'attackcanceler: inimigo possuído ataca a si mesmo'),
        (G_FIM[0], bytes.fromhex(G_FIM[1]), bytes.fromhex('004b1847') + struct.pack('<I', e3['fim'] | 1), 'desvio: fim do turno'),
        (r5[0] - 0x08000000, None, b5, 'aplicação + tabela de curas + script (lugar da Dusk Ball antiga)'),
    ]
    for caminho in sys.argv[1:]:
        rom = open(caminho, 'rb').read()
        for at, o, n, c in fix:
            if o is not None: assert rom[at:at + len(o)] == o, (caminho, c)
        assert rom[r5[0] - 0x08000000:r5[0] - 0x08000000 + len(b5)] == rom0[r5[0] - 0x08000000:r5[0] - 0x08000000 + len(b5)], caminho
        for (a, f), b in blocos:
            assert rom[a - 0x08000000:a - 0x08000000 + len(b)] == bytes([0xFF]) * len(b), (caminho, hex(a))
    with open(os.path.join(AQUI, 'possessao_entradas.txt'), 'w', encoding='utf-8') as f:
        for at, o, n, c in fix:
            o = rom0[at:at + len(n)] if o is None else o
            f.write(f'    [0x{at:X}, "{o.hex()}", "{n.hex()}"],   // Possessao: {c}; fonte hack-fonte/nuvem/greavard/possessao.py' + chr(10))
    with open(os.path.join(AQUI, 'possessao_novo.txt'), 'w', encoding='utf-8') as f:
        for (a, fm), b in blocos:
            f.write(f'    [0x{a - 0x08000000:X}, "{b.hex()}"],   // Possessao: código/texto' + chr(10))
    print('tamanhos', [len(b) for _, b in blocos], len(b5), 'script', hex(script_at), 'set', hex(e2['set']), 'fim', hex(e3['fim']))
