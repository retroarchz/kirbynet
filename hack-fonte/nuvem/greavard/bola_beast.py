# Bola do Greavard: a Dusk Ball (saída roxa) passa a usar o DESENHO da Beast Ball com as cores do Greavard
# (bola preta com detalhes em roxo neon). A folha da Dusk aponta para a imagem da Beast
# (mesma imagem, nada copiado) e a paleta nova fica onde era a imagem antiga da Dusk. A Beast Ball continua igual.
# Uso: python bola_beast.py ROM [ROM_SAIDA] -> imprime as entradas do QZ_NUVEM.fix e grava prévia/ROM de teste
import sys, os, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bolas_sprite import le, imagem, c555, lz77_comp, lz77_dec, FOLHAS, PALETAS
DUSK, BEAST = 9, 25
# bola preta (o azul da Beast vira tons de preto) e o que era dourado/amarelo vira roxo neon, contrastando
CORES = {1: (255, 210, 255), 2: (28, 24, 36), 3: (54, 48, 68), 4: (40, 36, 52), 5: (70, 64, 88), 6: (98, 92, 118),
         7: (240, 120, 255), 8: (192, 72, 248), 9: (128, 32, 184), 11: (84, 80, 100), 12: (16, 14, 22)}
def entradas(rom):
    pd, qd, _, _ = le(rom, DUSK)
    pb, qb, idx, pal = le(rom, BEAST)
    pal = pal[:]
    for k, c in CORES.items(): pal[k] = c555(*c)
    np_ = lz77_comp(struct.pack('<16H', *pal))
    # a paleta nova (LZ) não cabe nos 36 bytes da antiga: vai para o lugar da imagem antiga da Dusk (só a tabela a usava)
    assert len(np_) <= qd - pd
    assert lz77_dec(np_)[:32] == struct.pack('<16H', *pal)
    e = [(FOLHAS + 8 * DUSK, rom[FOLHAS + 8 * DUSK:FOLHAS + 8 * DUSK + 4], struct.pack('<I', pb + 0x08000000), 'Dusk Ball usa o desenho da Beast Ball'),
         (pd, rom[pd:pd + len(np_)], np_, 'paleta com as cores do Greavard (no lugar da imagem antiga da Dusk)'),
         (PALETAS + 8 * DUSK, rom[PALETAS + 8 * DUSK:PALETAS + 8 * DUSK + 4], struct.pack('<I', pd + 0x08000000), 'Dusk Ball usa essa paleta')]
    return e, idx, pal
if __name__ == '__main__':
    rom = bytearray(open(sys.argv[1], 'rb').read())
    e, idx, pal = entradas(rom)
    imagem(idx, pal, 10).save(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'teste', 'bola_beast_greavard.png'))
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bola_entradas.txt'), 'w', encoding='utf-8') as f:
        for at, o, n, c in e:
            f.write(f'    [0x{at:X}, "{o.hex()}", "{n.hex()}"],   // bola do Greavard: {c}; fonte hack-fonte/nuvem/greavard/bola_beast.py\n')
    if len(sys.argv) > 2:
        for at, o, n, c in e: rom[at:at + len(n)] = n
        open(sys.argv[2], 'wb').write(rom)
    print('ok')
