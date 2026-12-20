# Roubo do Pokémon do treinador pela Possessao (pedido do usuário, 20/12/2026).
# No turno 2 da Possessao, a Poké Ball jogada no Pokémon POSSUÍDO de um treinador pega (como na luta selvagem, ver
# possessao.py 'item' e captura/captura.py): ele vai para o time (ou PC, como sempre no jogo), aparece
# "O treinador <nome> acaba de perder um Pokémon!" e o treinador manda o próximo. Se ele ficar sem nenhum, a luta acaba
# como vitória normal (texto de derrota e dinheiro). Sem a Possessao o treinador continua bloqueando a bola.
#  - T (desvio em 0x0808801C, no teste "luta de treinador" do handleballthrow 0x08087FF0): treinador + PEGA (0x0203FF2E)
#    igual a 0x80|alvo + sem cabo (BATTLE_TYPE_LINK: no coop pelo cabo a luta roda nos dois GBAs e os dois receberiam o
#    Pokémon) -> ROUBO (0x0203FF2F) = PEGA, o dono original vira o jogador (id e nome, como captura normal) e segue como
#    luta selvagem (0x08088070). Senão o caminho original (bloqueio do treinador).
#  - GCB (desvio em GetCatchingBattler 0x08087FC8): com PEGA ou ROUBO ligado devolve o possuído (o jogo pega o inimigo da
#    esquerda se estiver vivo: numa luta dupla seria o outro).
#  - Script da captura (0x084B3F5B): o trysetcaughtmondexflags em 0x084B3F83 vira goto NOVO. Sem ROUBO faz o mesmo de
#    antes. Com ROUBO: registra na Pokédex SEM a tela da Pokédex nem o apelido (as duas desmontam os gráficos da luta, que
#    aqui continua), PCCHK guarda se o time está cheio (CHEIO 0x0203FF2D), givecaughtmon (time ou PC), "foi para o PC" se
#    estava cheio, callnative ROUBA (PS 0 pelo SetMonData campo 57 no time do treinador e em gBattleMons, gHitMarker
#    "desmaiou" no batalhador, texto na janela, apaga ROUBO), waitmessage e finishaction. O fim do turno do jogo
#    (HandleFaintedMonActions) faz o resto: troca do treinador ou vitória com dinheiro. A experiência já vem da captura
#    (getexp do script), sem repetir.
#  - A rotina 'set' da Possessao apaga PEGA e ROUBO no começo de todo turno.
# Uso: python roubo.py ROM [ROM2...] -> confere e grava roubo_entradas.txt (fix + novo)
import os, struct, sys
import possessao as P

AQUI = os.path.dirname(os.path.abspath(__file__))
ONDE = (0x09FFADB0, 0x09FFAF00)      # código: antiga rotina 'set' (foi para 0x09FF8070): FF nas duas ROMs, fora do que o site grava
ONDE2 = (0x09FF8220, 0x09FF8300)     # script + texto: FF (a Coop 3 tem código dela em 0x09FF8200..0x09FF8217; LIVRE do editor começa em 0x09FF8300)
PEGA, ROUBO, CHEIO = 0x0203FF2E, 0x0203FF2F, 0x0203FF2D
L_PARTY = 0x08047F70                 # constante com gPlayerParty (espécie +0x28)
T_AT, T_ORIG = 0x8801C, bytes.fromhex('0068082108400028')       # ldr r0,[r0]; movs r1,#8; ands r0,r1; cmp r0,#0
GCB_AT = 0x87FC8                     # GetCatchingBattler: push {lr}; movs r0,#1; bl GetBattlerAtPosition
SCR_AT, SCR_ORIG = 0x4B3F83, bytes.fromhex('f1933f4b08')         # trysetcaughtmondexflags (depois vem a tela da Pokédex e o apelido)
TABELA_PC = 0x09254D80               # gCaughtMonStringIds (printfromtable do script original)
L_FLAGS, L_ALVO, L_IDX, L_MONS = 0x08088064, 0x08088060, 0x080887B4, 0x08088790   # constantes do handleballthrow
INIMIGOS, SB2, INSTR, HITMARKER = 0x02023AAC, 0x030055C0, 0x0202320C, 0x02023274
SETMON, POS = 0x0809F255, 0x080F7859  # SetMonData, GetBattlerAtPosition
OT_ID, OT_NOME = 1, 7                 # MON_DATA_OT_ID, MON_DATA_OT_NAME
MON_PS = 57                           # MON_DATA_HP: no Quetzal o PS atual fica no box (GetMonData 0x0809EAC4); +0x5A é o PS máximo


GCB_ASM = f'''
GCB:
push {{lr}}
ldr r1, ={PEGA}
ldrb r0, [r1]
lsls r2, r0, #24
bmi _gcb_tem
ldrb r0, [r1, #1]
lsls r2, r0, #24
bmi _gcb_tem
movs r0, #1
ldr r3, ={POS}
bl _gchama
ldr r1, =0x08087FD1
bx r1
_gcb_tem:
movs r1, #7
ands r0, r1
pop {{r1}}
bx r1

_gchama:
bx r3
'''
GCB_ONDE = (0x09FFA2B0, 0x09FFA300)    # depois da rotina 'item' da possessao.py (R13, até 0x09FFA2A4): FF

PC_ASM = f'''
PCCHK:
ldr r0, ={INSTR}
ldr r1, [r0]
adds r1, #5
str r1, [r0]
ldr r0, ={L_PARTY}
ldr r0, [r0]
adds r0, #0x28
movs r1, #0
movs r2, #6
_pc_laco:
ldrh r3, [r0]
cmp r3, #0
beq _pc_vazio
adds r1, #1
_pc_vazio:
adds r0, #0x68
subs r2, #1
bne _pc_laco
movs r0, #0
cmp r1, #6
bne _pc_grava
movs r0, #1
_pc_grava:
ldr r1, ={CHEIO}
strb r0, [r1]
bx lr
'''
PC_AT = 0x09FF8290                   # PCCHK, depois do script e do texto (ONDE2)


def gera(rom0):
    texto = P.ascii_pt('O treinador ')[:-1] + bytes([0xFD, 0x1D]) + P.ascii_pt(' acaba de\nperder um Pokémon!')
    asm = lambda novo_at, texto_at: f'''
T:
ldr r0, ={L_FLAGS}
ldr r0, [r0]
ldr r0, [r0]
movs r1, #8
tst r0, r1
beq _t_selvagem
movs r1, #2
tst r0, r1
bne _t_bloqueia
ldr r1, ={PEGA}
ldrb r2, [r1]
ldr r3, ={L_ALVO}
ldr r3, [r3]
ldrb r3, [r3]
movs r0, #0x80
orrs r0, r3
cmp r0, r2
bne _t_bloqueia
strb r2, [r1, #1]
push {{r4}}
ldr r0, ={L_IDX}
ldr r0, [r0]
lsls r3, r3, #1
ldrh r0, [r0, r3]
movs r1, #0x68
muls r0, r1
ldr r4, ={INIMIGOS}
adds r4, r4, r0
ldr r2, ={SB2}
ldr r2, [r2]
adds r2, #0x0a
adds r0, r4, #0
movs r1, #{OT_ID}
ldr r3, ={SETMON}
bl _chama_r3
ldr r2, ={SB2}
ldr r2, [r2]
adds r0, r4, #0
movs r1, #{OT_NOME}
ldr r3, ={SETMON}
bl _chama_r3
pop {{r4}}
_t_selvagem:
ldr r0, =0x08088071
bx r0
_t_bloqueia:
ldr r0, =0x08088027
bx r0

ROUBA:
push {{r4, lr}}
ldr r0, ={INSTR}
ldr r1, [r0]
adds r1, #5
str r1, [r0]
ldr r0, ={ROUBO}
ldrb r4, [r0]
movs r1, #0
strb r1, [r0]
movs r1, #7
ands r4, r1
ldr r0, ={L_MONS}
ldr r0, [r0]
movs r1, #0x60
muls r1, r4
adds r0, r0, r1
movs r1, #0
strh r1, [r0, #0x2a]
ldr r0, ={L_IDX}
ldr r0, [r0]
lsls r1, r4, #1
ldrh r0, [r0, r1]
movs r1, #0x68
muls r0, r1
ldr r1, ={INIMIGOS}
adds r0, r0, r1
sub sp, #4
movs r1, #0
str r1, [sp]
mov r2, sp
movs r1, #{MON_PS}
ldr r3, ={SETMON}
bl _chama_r3
add sp, #4
ldr r0, ={HITMARKER}
ldr r1, [r0]
movs r2, #1
lsls r2, r2, #28
lsls r2, r4
orrs r1, r2
str r1, [r0]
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
bl _chama_r3
ldr r0, =0x02022D84
movs r1, #0
ldr r3, =0x081D7021
bl _chama_r3
pop {{r4}}
pop {{r0}}
bx r0
_chama_r3:
bx r3
'''
    W = lambda v: struct.pack('<I', v)
    novo_at = ONDE2[0]
    texto_at = novo_at + 60
    cod, e = P.monta(asm(novo_at, texto_at), ONDE[0], ONDE[1])
    assert ONDE[0] + len(cod) <= ONDE[1], hex(len(cod))
    n = novo_at
    script = (bytes([0x29, 0x00]) + W(ROUBO) + bytes([0x00]) + W(n + 50)          # sem roubo -> caminho original
              + bytes([0xF1]) + W(n + 16)                                          # registra na Pokédex (sem a tela)
              + bytes([0xFF]) + W(PC_AT | 1)                                  # time cheio? (antes de entregar)
              + bytes([0xF0])                                                      # givecaughtmon (time ou PC)
              + bytes([0x29, 0x00]) + W(CHEIO) + bytes([0x00]) + W(n + 41)
              + bytes([0x13]) + W(TABELA_PC) + bytes([0x12, 0x40, 0x00])           # "foi para o PC"
              + bytes([0xFF]) + W(e['ROUBA'] | 1) + bytes([0x12, 0x40, 0x00, 0xF6])  # perdeu um Pokémon; finishaction
              + SCR_ORIG + bytes([0x28]) + W(0x08000000 + SCR_AT + 5))             # original e volta
    assert len(script) == 60, len(script)
    pcb, _ = P.monta(PC_ASM, PC_AT, ONDE2[1])
    gcb, eg = P.monta(GCB_ASM, GCB_ONDE[0], GCB_ONDE[1])
    e['GCB'] = eg['GCB']
    assert texto_at + len(texto) <= PC_AT, hex(texto_at + len(texto))
    dados = script + texto + b'\xff' * (PC_AT - texto_at - len(texto)) + pcb
    assert ONDE2[0] + len(dados) <= ONDE2[1], hex(len(dados))
    blob = (cod, dados, gcb)
    gcb_orig = rom0[GCB_AT:GCB_AT + 8]
    assert gcb_orig[:4] == bytes.fromhex('00b50120'), gcb_orig.hex()
    pulo = lambda reg, alvo: struct.pack('<HH', 0x4800 | reg << 8, 0x4700 | reg << 3) + struct.pack('<I', alvo | 1)
    fix = [
        (T_AT, T_ORIG, pulo(0, e['T']), 'desvio T: Poké Ball no possuído do treinador'),
        (GCB_AT, gcb_orig, pulo(1, e['GCB']), 'desvio GetCatchingBattler: o possuído'),
        (SCR_AT, SCR_ORIG, bytes([0x28]) + struct.pack('<I', novo_at), 'script da captura -> roubo (sem Pokédex nem apelido)'),
    ]
    return blob, fix, e, novo_at


if __name__ == '__main__':
    rom0 = open(sys.argv[1], 'rb').read()
    blob, fix, e, novo_at = gera(rom0)
    for caminho in sys.argv[1:]:
        rom = open(caminho, 'rb').read()
        for at, o, n, c in fix:
            assert rom[at:at + len(o)] == o, (caminho, c)
        for (o0, _), b in zip((ONDE, ONDE2, GCB_ONDE), blob):
            a = o0 - 0x08000000
            assert rom[a:a + len(b)] == b'\xff' * len(b), (caminho, hex(o0))
        u = lambda x: struct.unpack_from('<I', rom, x - 0x08000000)[0]
        assert u(L_FLAGS) == 0x02022FBC and u(L_ALVO) == 0x02023205 and u(0x080887B8) == INIMIGOS, caminho
        assert u(0x08264484) == SB2 and u(0x080897B0) == INSTR, caminho
        assert u(L_PARTY) == 0x020235CC, caminho
    with open(os.path.join(AQUI, 'roubo_entradas.txt'), 'w', encoding='utf-8') as f:
        for at, o, n, c in fix:
            f.write(f'    [0x{at:X}, "{o.hex()}", "{n.hex()}"],   // Roubo do treinador: {c}; fonte hack-fonte/nuvem/greavard/roubo.py' + chr(10))
        f.write(f'    [0x{ONDE[0] - 0x08000000:X}, "{blob[0].hex()}"],   // Roubo do treinador: código' + chr(10))
        f.write(f'    [0x{ONDE2[0] - 0x08000000:X}, "{blob[1].hex()}"],   // Roubo do treinador: script, texto e PCCHK' + chr(10))
        f.write(f'    [0x{GCB_ONDE[0] - 0x08000000:X}, "{blob[2].hex()}"],   // Roubo do treinador: GetCatchingBattler devolve o possuído' + chr(10))
    print(len(blob[0]), len(blob[1]), len(blob[2]), 'bytes', {k: hex(v) for k, v in e.items() if k.isupper()}, 'script', hex(novo_at))
