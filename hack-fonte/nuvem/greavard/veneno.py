# Poder oculto do Greavard (1300/1301): ele ADORA veneno. Pedido do usuário (29/11/2026).
#  - Envenenado (normal ou grave), no fim do turno ele GANHA a vida que devia perder (mesma conta do jogo: 1/8 no normal,
#    n/16 crescente no grave). Mostra só "O veneno restaurou um pouco dos PS de Greavard!" (script da Poison Heal sem a
#    plaquinha com o nome da habilidade: é oculta). Com a vida cheia não aparece nada.
#  - Quando a batalha acaba o veneno some (senão ficaria apelão).
#  - Golpe com chance de envenenar (Poison Sting, Sludge Bomb, Poison Fang...) envenena o Greavard SEMPRE (pedido 29/11).
#    Desvio em seteffectwithchance (comando 0x15, 0x08071710) logo depois do cálculo da chance (r3): se o efeito
#    (gBattleScripting+0x2E, sem os bits 0x8000/0x4000) for veneno (2) ou veneno grave (6) e o alvo for Greavard, r3 = 100.
# Onde:
#  - Fim do turno (DoBattlerEndTurnEffects): veneno 0x0804EE3C e grave 0x0804EF0E carregam o script do dano do veneno
#    0x084B1289 (constantes em 0x0804EE48 e 0x0804EF18). As constantes passam a apontar para um script novo que só tem
#    "callnative": se o batalhador (gBattlerAttacker) for Greavard, inverte gBattleMoveDamage e vai para a cura;
#    senão volta para o script original 0x084B1289.
#  - Fim da batalha (HandleEndTurn_FinishBattle 0x08047EE8, roda em vitória/fuga/captura/derrota): desvio que tira
#    o veneno (GetMonData/SetMonData 0x37) dos Greavard do time e refaz as 4 primeiras instruções.
# Uso: python veneno.py ROM [ROM2...] -> confere e grava veneno_entradas.txt e veneno_novo.txt
import os, struct, sys
import possessao as P

AQUI = os.path.dirname(os.path.abspath(__file__))
ONDE = (0x09FFFA00, 0x09FFFB00)        # FF nas duas ROMs
SCRIPT_DANO = 0x084B1289               # BattleScript_PoisonTurnDmg
END2 = 0x084B12AA                      # um "end2" sozinho (alvo de pulo do próprio jogo)
LIT_DANO = [0x4EE48, 0x4EF18]          # constantes com SCRIPT_DANO (veneno e veneno grave)
G_FIM = (0x47EE8, 'f0b5474680b41c48')  # push {r4-r7,lr}; mov r7,r8; push {r7}; ldr r0,[pc,#0x70]
LIT_FIM = 0x08047F60                   # a constante que o ldr acima lê (gBattleOutcome)
LIT_PARTY = 0x08047F70                 # constante com gPlayerParty na mesma função
GETMON, SETMON = 0x0809EAC5, 0x0809F255
DANO = 0x020231E8                      # gBattleMoveDamage
# script da Poison Heal (0x084B12AB) sem "copybyte gBattlerAbility" e sem "call BattleScript_AbilityPopUp"
ONDE2 = (0x09FFFB00, 0x09FFFB90)       # FF nas duas ROMs
G_CHANCE = (0x71734, '1048018829200840')   # ldr r0,[pc,#0x40]; ldrh r1,[r0]; movs r0,#0x29; ands r0,r1
LIT_HIT, LIT_SCRIPTING = 0x08071778, 0x0807177C   # constantes da função (gHitMarker, gBattleScripting)
ASM_CHANCE = f'''
chance:
cmp r3, #0
beq c_fim
ldr r0, ={LIT_SCRIPTING}
ldr r0, [r0]
ldrh r0, [r0, #0x2e]
lsrs r1, r0, #15
bne c_ok
lsrs r1, r0, #14
bne c_fim
c_ok:
lsls r0, r0, #18
lsrs r0, r0, #18
cmp r0, #2
beq c_alvo
cmp r0, #6
bne c_fim
c_alvo:
ldr r0, ={P.TGT}
ldrb r0, [r0]
movs r1, #0x60
muls r0, r1
ldr r1, ={P.L['MONS']}
ldr r1, [r1]
adds r0, r0, r1
ldrh r0, [r0]
ldr r1, =1300
cmp r0, r1
beq c_sim
adds r1, #1
cmp r0, r1
bne c_fim
c_sim:
movs r3, #100
c_fim:
ldr r0, ={LIT_HIT}
ldr r0, [r0]
ldrh r1, [r0]
movs r0, #0x29
ands r0, r1
ldr r2, ={0x0807173C | 1}
bx r2
'''
CURA = bytes.fromhex('10c5011240006401357432020200011000' '0b010c013e')

ASM = f'''
cn:
ldr r0, ={P.ATK}
ldrb r0, [r0]
movs r1, #0x60
muls r0, r1
ldr r1, ={P.L['MONS']}
ldr r1, [r1]
adds r0, r0, r1
ldrh r1, [r0]
ldr r2, =1300
cmp r1, r2
beq cn_g
adds r2, #1
cmp r1, r2
bne cn_normal
cn_g:
ldrh r1, [r0, #0x2a]
ldrh r2, [r0, #0x2e]
ldr r3, ={P.INSTR}
cmp r1, r2
bcs cn_cheio
ldr r1, ={DANO}
ldr r2, [r1]
rsbs r2, r2, #0
str r2, [r1]
ldr r0, =CURA_AT
str r0, [r3]
bx lr
cn_cheio:
ldr r0, ={END2}
str r0, [r3]
bx lr
cn_normal:
ldr r3, ={P.INSTR}
ldr r0, ={SCRIPT_DANO}
str r0, [r3]
bx lr
fim:
push {{r4, r5, lr}}
sub sp, #4
movs r4, #0
f_laco:
ldr r0, ={LIT_PARTY}
ldr r0, [r0]
movs r1, #0x68
muls r1, r4
adds r5, r0, r1
adds r0, r5, #0
movs r1, #0x0b
movs r2, #0
ldr r3, ={GETMON}
bl f_chama
ldr r1, =1300
cmp r0, r1
beq f_g
adds r1, #1
cmp r0, r1
bne f_prox
f_g:
adds r0, r5, #0
movs r1, #0x37
movs r2, #0
ldr r3, ={GETMON}
bl f_chama
movs r1, #0x88
tst r0, r1
beq f_prox
movs r0, #0
str r0, [sp]
adds r0, r5, #0
movs r1, #0x37
mov r2, sp
ldr r3, ={SETMON}
bl f_chama
f_prox:
adds r4, #1
cmp r4, #6
bne f_laco
add sp, #4
pop {{r4, r5}}
pop {{r3}}
mov lr, r3
push {{r4, r5, r6, r7, lr}}
mov r7, r8
push {{r7}}
ldr r0, ={LIT_FIM}
ldr r0, [r0]
ldr r3, ={0x08047EF0 | 1}
bx r3
f_chama:
bx r3
'''


def gera():
    # 1ª passada só para saber onde o script da cura fica (logo depois do código)
    asm = ASM.replace('=CURA_AT', '=0')
    b, e = P.monta(asm, ONDE[0], ONDE[1])
    cura_at = (ONDE[0] + len(b) + 3) & ~3
    for _ in range(3):
        b, e = P.monta(ASM.replace('=CURA_AT', '=%d' % cura_at), ONDE[0], ONDE[1])
        novo = (ONDE[0] + len(b) + 3) & ~3
        if novo == cura_at: break
        cura_at = novo
    script_at = cura_at + len(CURA)
    script = bytes([0xFF]) + struct.pack('<I', e['cn'] | 1)    # callnative (ele mesmo põe o próximo script)
    blob = b + bytes(cura_at - ONDE[0] - len(b)) + CURA + script
    assert ONDE[0] + len(blob) <= ONDE[1], hex(len(blob))
    return blob, e, script_at


if __name__ == '__main__':
    blob, e, script_at = gera()
    fix = [(a, struct.pack('<I', SCRIPT_DANO), struct.pack('<I', script_at), 'fim do turno envenenado: script novo')
           for a in LIT_DANO]
    b2, e2 = P.monta(ASM_CHANCE, ONDE2[0], ONDE2[1])
    fix.append((G_CHANCE[0], bytes.fromhex(G_CHANCE[1]), bytes.fromhex('004a1047') + struct.pack('<I', e2['chance'] | 1),
                'chance de envenenar o Greavard = 100%'))
    fix.append((G_FIM[0], bytes.fromhex(G_FIM[1]), bytes.fromhex('004b1847') + struct.pack('<I', e['fim'] | 1),
                'fim da batalha: tira o veneno'))
    for caminho in sys.argv[1:]:
        rom = open(caminho, 'rb').read()
        for at, o, n, c in fix:
            assert rom[at:at + len(o)] == o, (caminho, c)
        a = ONDE[0] - 0x08000000
        assert rom[a:a + len(blob)] == b'\xff' * len(blob), caminho
        assert rom[0x4B12AB:0x4B12B5] == bytes.fromhex('3190350202043202020141')[:10], caminho
        assert rom[END2 - 0x08000000] == 0x3E, caminho
        for f in (GETMON, SETMON): assert rom[f - 1 - 0x08000000:f - 1 - 0x08000000 + 2] == open(sys.argv[1], 'rb').read()[f - 1 - 0x08000000:f + 1 - 0x08000000]
    with open(os.path.join(AQUI, 'veneno_entradas.txt'), 'w', encoding='utf-8') as f:
        for at, o, n, c in fix:
            f.write(f'    [0x{at:X}, "{o.hex()}", "{n.hex()}"],   // Greavard adora veneno: {c}; fonte hack-fonte/nuvem/greavard/veneno.py' + chr(10))
    with open(os.path.join(AQUI, 'veneno_novo.txt'), 'w', encoding='utf-8') as f:
        f.write(f'    [0x{ONDE[0] - 0x08000000:X}, "{blob.hex()}"],   // Greavard adora veneno: código + script' + chr(10))
        f.write(f'    [0x{ONDE2[0] - 0x08000000:X}, "{b2.hex()}"],   // Greavard adora veneno: chance de envenenar = 100%' + chr(10))
    print(len(blob), 'bytes; script', hex(script_at), 'cn', hex(e['cn']), 'fim', hex(e['fim']))
