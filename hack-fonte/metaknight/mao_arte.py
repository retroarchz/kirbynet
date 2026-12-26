"""Desenhos da mini Master Hand (mao.py): as poses da Master Hand do próprio jogo (animação 0x335), reduzidas e passadas para as
cores do corpo do Kirby preto (fileira do jogador, sempre carregada). Mão = 32x24 ou 24x32 (12 blocos); bala = 16x16 (4 blocos)."""
import am
from PIL import Image

ESCALA = .46
# cor do corpo do Kirby preto (paleta 417): 1 preto, 2..11 cinzas, 12..15 creme até branco
CLARO = {15: (255, 255, 255), 14: (212, 226, 244), 13: (182, 176, 224), 2: (146, 162, 194), 4: (112, 122, 150), 6: (66, 80, 98)}
FOGO = {15: (255, 240, 130), 14: (255, 200, 40), 13: (250, 150, 10), 2: (240, 90, 0), 4: (190, 40, 0)}     # a paleta dele não tem laranja: bala branca com cauda cinza


def poses():
    r = {}
    for v in range(25):
        for (_, im), f in zip(am.frames(0x335, v, 345), [c[2] for c in am.script(0x335, v) if c[0] == 'show']): r.setdefault(f, im)
    return r


def reduz(im, w, h, esc, cores, contorno=True):
    """-> grade h x w de números de cor, centrada"""
    im = im.crop(im.getbbox()); W, H = im.size; esc = min(esc, w / W, h / H)
    nw, nh = max(1, round(W * esc)), max(1, round(H * esc))
    p = im.convert('RGBa').resize((nw, nh), Image.BOX).convert('RGBA').load()
    g = [[0] * w for _ in range(h)]; ox, oy = (w - nw) // 2, (h - nh) // 2
    dentro = lambda x, y: 0 <= x < nw and 0 <= y < nh and p[x, y][3] >= 128
    for y in range(nh):
        for x in range(nw):
            if not dentro(x, y): continue
            c = p[x, y][:3]
            if contorno and not all(dentro(x + a, y + b) for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))): v = 1
            elif contorno and sum(c) < 170: v = 1
            else: v = min(cores, key=lambda k: sum((a - b) ** 2 for a, b in zip(cores[k], c)))
            g[oy + y][ox + x] = v
    return g


def todas():
    """{quadro da 0x335: grade}; a forma (32x24 ou 24x32) é a que deixa a mão maior"""
    r = {}
    for f, im in poses().items():
        if f >= 26: continue
        x0, y0, x1, y1 = im.getbbox(); W, H = x1 - x0, y1 - y0
        w, h = (32, 24) if min(32 / W, 24 / H) >= min(24 / W, 32 / H) else (24, 32)
        r[f] = reduz(im, w, h, ESCALA, CLARO)
    for f in (30, 31, 32): r[f] = reduz(poses()[f], 16, 16, .43, FOGO)
    return r


if __name__ == '__main__':
    import sys
    pal = [0x7FE0, 0, 0x4210, 0x3DEF, 0x35AD, 0x2D6B, 0x2529, 0x1CE7, 0x14A5, 0x2529, 0x18C6, 0x1084, 0x3273, 0x4EF7, 0x6BBD, 0x7FFF]
    rgb = [tuple((c >> d & 31) * 255 // 31 for d in (0, 5, 10)) for c in pal]
    W = Image.new('RGB', (9 * 36, 4 * 36), (110, 160, 210))
    for f, g in todas().items():
        for y, l in enumerate(g):
            for x, v in enumerate(l):
                if v: W.putpixel((f % 9 * 36 + 2 + x, f // 9 * 36 + 2 + y), rgb[v])
    W.resize((W.width * 4, W.height * 4), 0).save(sys.argv[1])
