# Pokémon que segue continua com o jogador na Mach/Acro Bike (Quetzal; vale nas duas ROMs).
# O jogo tirava o seguidor em 4 lugares e não sabia andar na velocidade máxima da Mach:
#  - PlayerAvatarTransition Mach (0x080CBEC0) e Acro (0x080CBEF0) chamavam RemoveFollowers (0x082672B4) ao montar;
#  - atualização por quadro (0x082678BC) tirava o seguidor se IsPlayerOnBike (0x08266E50);
#  - criação do seguidor (0x08266E84) recusava criar na bike (ex.: ao trocar de mapa montado);
#  - cópia do passo do jogador (0x0826B624, switch 0x0826B780 por movementActionId-4): WALK_FASTER 0x2D-0x30 (Mach no
#    máximo) e 0x29-0x2C (passo da Acro) caíam no "não faz nada" e o seguidor ficava parado. Agora vai para um trecho novo que chama a mesma rotina dos
#    outros passos (0x080DCA48) com velocidade 2 (6 quadros por casa; o seguidor não aceita a 3, trava no meio do passo).
# Uso: python seguidor_moto.py ROM [ROM2...]  -> confere as ROMs e grava entradas.txt (QZ_NUVEM.fix) e novo.txt (QZ_NUVEM.novo)
import os
import struct
import sys

AQUI = os.path.dirname(os.path.abspath(__file__))
ONDE = 0x09FEE600            # livre nas duas ROMs (depois do código da fumaça do Greavard, 0x09FEE400)
TABELA = 0x26B780            # switch da cópia do passo: entrada k = ação 4+k
NOP2 = 'c046c046'
FIX = [
    (0xCBEC4, '9bf1f6f9', NOP2, 'Mach: não tira o seguidor ao montar'),
    (0xCBEF4, '9bf1def9', NOP2, 'Acro: não tira o seguidor ao montar'),
    (0x2678DE, 'fff7b7fa', '0020c046', 'atualização por quadro: não tira o seguidor na bike'),
    (0x266EAE, 'fff7cfff', '0020c046', 'cria o seguidor também na bike'),
]
for acao in range(0x29, 0x31):   # 0x29-0x2C passo da Acro; 0x2D-0x30 Mach no máximo (baixo/cima/esquerda/direita)
    FIX.append((TABELA + 4 * (acao - 4), struct.pack('<I', 0x0826B8C4).hex(), struct.pack('<I', ONDE + (0x20 if acao >= 0x2D else 0)).hex(),
                f'passo 0x{acao:X} da {"Acro" if acao < 0x2D else "Mach no máximo"}: seguidor anda junto, rápido'))

# trecho novo (Thumb, montado à mão; constantes alinhadas em 4)
STUB = bytes.fromhex(
    '0020'      # 00 movs r0, #0
    '0090'      # 02 str r0, [sp]          (5º argumento = 0)
    '201c'      # 04 adds r0, r4, #0       objeto do seguidor
    '4146'      # 06 mov r1, r8            sprite
    '3a1c'      # 08 adds r2, r7, #0       direção
    '0223'      # 0A movs r3, #2           velocidade: mais rápida (WALK_FASTER)
    '024d'      # 0C ldr r5, [pc, #8]      -> 0x18
    '00f002f8'  # 0E bl 0x16
    '0248'      # 12 ldr r0, [pc, #8]      -> 0x1C
    '0047'      # 14 bx r0                 volta para o fim da função (0x0826B8CC)
    '2847'      # 16 bx r5
) + struct.pack('<II', 0x080DCA49, 0x0826B8CD)
assert len(STUB) == 0x20
# 2ª cópia em ONDE+0x20 para a Mach no máximo: velocidade 3 (4 quadros por casa, igual ao jogador). O jogo grava a
# velocidade também em obj+0x22, que para o seguidor é o "modo" da animação e não aceita 3 (ele trava no meio do passo):
# depois da chamada o modo volta para 2.
MACH = bytes.fromhex(
    '0020'      # 00 movs r0, #0
    '0090'      # 02 str r0, [sp]
    '201c'      # 04 adds r0, r4, #0
    '4146'      # 06 mov r1, r8
    '3a1c'      # 08 adds r2, r7, #0
    '0323'      # 0A movs r3, #3           velocidade 3: 4 quadros por casa
    '044d'      # 0C ldr r5, [pc, #16]     -> 0x20
    '00f006f8'  # 0E bl 0x1E
    '211c'      # 12 adds r1, r4, #0
    '2231'      # 14 adds r1, #0x22
    '0220'      # 16 movs r0, #2
    '0870'      # 18 strb r0, [r1]         modo da animação = 2
    '0248'      # 1A ldr r0, [pc, #8]      -> 0x24
    '0047'      # 1C bx r0
    '2847'      # 1E bx r5
) + struct.pack('<II', 0x080DCA49, 0x0826B8CD)
assert len(MACH) == 0x28
STUB = STUB + MACH


if __name__ == '__main__':
    a = ONDE - 0x08000000
    for caminho in sys.argv[1:]:
        rom = open(caminho, 'rb').read()
        for at, o, n, c in FIX:
            assert rom[at:at + len(o) // 2].hex() == o, (caminho, hex(at), rom[at:at + 4].hex())
        assert rom[a:a + len(STUB)] == b'\xff' * len(STUB), caminho
    with open(os.path.join(AQUI, 'seguidor_entradas.txt'), 'w', encoding='utf-8') as f:
        for at, o, n, c in FIX:
            f.write(f'    [0x{at:X}, "{o}", "{n}"],   // seguidor na moto: {c}\n')
    with open(os.path.join(AQUI, 'seguidor_novo.txt'), 'w', encoding='utf-8') as f:
        f.write(f'    [0x{a:X}, "{STUB.hex()}"],   // seguidor na moto: passo mais rápido (Mach no máximo); fonte hack-fonte/nuvem/moto/seguidor_moto.py\n')
    print('ok', len(FIX), 'trocas')
