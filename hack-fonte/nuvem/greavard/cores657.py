# Personagem do Sandro (conjunto 657..665: a pé, Mach, Acro, surf 660 e o resto) nas cores do Greavard (pedido 20/12/2026):
# cabelo e roupa (cores 2..5, a mesma escala de cinza) mais escuros puxando para o roxo do corpo do Greavard preto, e o
# cachecol azul (6..9) em tons de roxo/lilás da vela. Só muda a paleta 0x08F549D4 (marca 0x3ADF), que nenhum outro sprite
# usa (conferido: só 657..665). O surf (engine-worker flutuaVigia) pinta as cores 7/9 de azul na aura e devolve lendo a
# ROM, então volta para estas. Os amigos no coop veem igual (a ROM de todos tem a mesma troca).
# Imagem de costas da luta e de frente (20/12, relato "ainda está com as cores antigas" na luta): a mesma paleta, guardada
# comprimida (LZ só de literais, 40 bytes) em 0x09EC51D8 (apontada em 0x084ED950) e 0x09EC7A00 (0x084EF558). Regravadas
# no mesmo formato e tamanho.
# Uso: python cores657.py ROM [ROM2...] -> confere e grava cores657_entradas.txt (QZ_NUVEM.fix) e cores657.png (antes/depois)
import os, struct, sys
AQUI = os.path.dirname(os.path.abspath(__file__))
PAL, TAB, A = 0xF549D4, 0x090EC814 - 0x08000000, 0x08000000
LZ = [0x1EC51D8, 0x1EC7A00]          # paletas da luta (costas e frente), LZ só de literais
NOVO = {2: (26, 22, 34), 3: (44, 38, 58), 4: (70, 60, 92), 5: (104, 90, 134),           # cabelo e roupa
        6: (56, 30, 84), 7: (104, 66, 150), 8: (160, 120, 210), 9: (208, 188, 236)}      # cachecol
c555 = lambda r, g, b: (r >> 3) | (g >> 3) << 5 | (b >> 3) << 10
cor = lambda c: ((c & 31) * 8, (c >> 5 & 31) * 8, (c >> 10 & 31) * 8)

if __name__ == '__main__':
    roms = [open(c, 'rb').read() for c in sys.argv[1:]]
    orig = roms[0][PAL:PAL + 32]
    for r in roms:
        assert r[PAL:PAL + 32] == orig
        u32 = lambda o: struct.unpack_from('<I', r, o)[0]
        usa = [g for g in range(1017) if struct.unpack_from('<H', r, u32(TAB + 4 * g) - A + 2)[0] == 0x3ADF]
        assert usa == [657, 658, 659, 660, 661, 663, 664, 665], usa
    pal = list(struct.unpack_from('<16H', orig))
    for k, v in NOVO.items(): pal[k] = c555(*v)
    novo = struct.pack('<16H', *pal)
    lit = lambda d: bytes([0x10, 32, 0, 0]) + b''.join(b'\x00' + d[k:k + 8] for k in range(0, 32, 8))
    for r in roms:
        for o in LZ: assert r[o:o + 40] == lit(orig), hex(o)
    with open(os.path.join(AQUI, 'cores657_entradas.txt'), 'w', encoding='utf-8') as f:
        f.write(f'    [0x{PAL:X}, "{orig.hex()}", "{novo.hex()}"],   // personagem 657..665 nas cores do Greavard (cabelo/roupa escuros, cachecol roxo); fonte hack-fonte/nuvem/greavard/cores657.py\n')
        for o in LZ:
            f.write(f'    [0x{o:X}, "{lit(orig).hex()}", "{lit(novo).hex()}"],   // personagem nas cores do Greavard: paleta da luta (imagem de costas/frente); fonte hack-fonte/nuvem/greavard/cores657.py\n')
    from PIL import Image
    R = roms[0]; u32 = lambda o: struct.unpack_from('<I', R, o)[0]
    Z, linhas = 4, []
    for gid in (657, 658, 659, 660):
        for P in (list(struct.unpack_from('<16H', orig)), pal):
            row = Image.new('RGB', (3 * 34 * Z, 34 * Z), (120, 170, 120))
            e = u32(TAB + 4 * gid) - A; w, h = struct.unpack_from('<hh', R, e + 8)
            for fq in range(3):
                fr = u32(u32(e + 28) - A + 8 * fq) - A
                for ty in range(h // 8):
                    for tx in range(w // 8):
                        o = fr + (ty * (w // 8) + tx) * 32
                        for y in range(8):
                            for x in range(8):
                                c = R[o + y * 4 + x // 2] >> (4 * (x & 1)) & 15
                                if c: row.paste(cor(P[c]), (fq * 34 * Z + (tx * 8 + x) * Z, (ty * 8 + y) * Z, fq * 34 * Z + (tx * 8 + x + 1) * Z, (ty * 8 + y + 1) * Z))
            linhas.append(row)
    im = Image.new('RGB', (3 * 34 * Z, 34 * Z * len(linhas)))
    for i, r in enumerate(linhas): im.paste(r, (0, i * 34 * Z))
    im.save(os.path.join(AQUI, 'cores657.png'))
    print(novo.hex())
