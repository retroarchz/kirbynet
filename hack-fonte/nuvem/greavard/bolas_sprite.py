# Desenhos das bolas na luta (Quetzal): folhas LZ 16x16 x 3 quadros em 0x085C6120 {ptr,tam,tag 55000+k}, paletas LZ em
# 0x085C61F8 {ptr,tag}. Índice k = bola k+1 (0 = Poké Ball, 9 = Dusk Ball). Uso: funções para ler e desenhar.
import struct, sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'sirfetchd'))
from lzc import lz77_dec, lz77_comp
FOLHAS, PALETAS = 0x5C6120, 0x5C61F8
def rgb(c): return ((c & 31) << 3, (c >> 5 & 31) << 3, (c >> 10 & 31) << 3)
def c555(r, g, b): return (r >> 3) | (g >> 3) << 5 | (b >> 3) << 10
def le(rom, k):
    p = struct.unpack_from('<I', rom, FOLHAS + 8 * k)[0] - 0x08000000
    q = struct.unpack_from('<I', rom, PALETAS + 8 * k)[0] - 0x08000000
    raw = lz77_dec(rom, p); pal = list(struct.unpack('<16H', lz77_dec(rom, q)[:32]))
    idx = []   # 3 quadros de 16x16 (2x2 blocos)
    for f in range(len(raw) // 128):
        q16 = [0] * 256
        for t in range(4):
            for y in range(8):
                for x in range(8):
                    b = raw[f * 128 + t * 32 + y * 4 + x // 2]
                    q16[((t // 2) * 8 + y) * 16 + (t % 2) * 8 + x] = b >> 4 if x & 1 else b & 15
        idx.append(q16)
    return p, q, idx, pal
def junta(idx):
    out = bytearray()
    for q16 in idx:
        for t in range(4):
            for y in range(8):
                for x in range(0, 8, 2):
                    a = q16[((t // 2) * 8 + y) * 16 + (t % 2) * 8 + x]; b = q16[((t // 2) * 8 + y) * 16 + (t % 2) * 8 + x + 1]
                    out.append(a | b << 4)
    return bytes(out)
def imagem(idx, pal, esc=6, fundo=(236, 236, 240)):
    from PIL import Image
    im = Image.new('RGB', (16 * len(idx) + 4 * (len(idx) - 1), 16), fundo)
    for f, q16 in enumerate(idx):
        for i, v in enumerate(q16):
            if v: im.putpixel((f * 20 + i % 16, i // 16), rgb(pal[v]))
    return im.resize((im.width * esc, im.height * esc), Image.NEAREST)
if __name__ == '__main__':
    from PIL import Image
    rom = open(sys.argv[1], 'rb').read()
    nomes = ['Poke', 'Great', 'Ultra', 'Master', 'Premier', 'Heal', 'Net', 'Nest', 'Dive', 'Dusk', 'Timer', 'Quick', 'Repeat', 'Luxury', 'Level', 'Lure', 'Moon', 'Friend', 'Love', 'Fast', 'Heavy', 'Dream', 'Safari', 'Sport', 'Radiant', 'Beast', 'Cherish']
    ims = [imagem(le(rom, k)[2], le(rom, k)[3], 4) for k in range(27)]
    W = Image.new('RGB', (4 * ims[0].width + 60, 7 * 70), (255, 255, 255))
    for k, im in enumerate(ims): W.paste(im, ((k % 4) * (im.width + 15), (k // 4) * 70))
    W.save(sys.argv[2])
    p, q, idx, pal = le(rom, 9)
    for f in range(3):
        print('quadro', f)
        for y in range(16): print(''.join('.' if v == 0 else '%x' % v for v in idx[f][y * 16:y * 16 + 16]))
    print([rgb(c) for c in pal])
