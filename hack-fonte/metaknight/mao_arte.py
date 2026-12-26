"""Desenhos da mini Master Hand (mao.py): as poses da Master Hand do próprio jogo (animação 0x335), reduzidas. Cores: fileira 14
(paleta 4 do jogo, sempre carregada), nas vagas 10..14, que nenhum desenho do jogo usa (TONS). Mão = 32x24 (12 blocos); bala = 16x16 (4 blocos)."""
import am
from PIL import Image

LADO = 46                    # o quadro de 128x128 do am.render_frame vira 46x46 (0,36 do tamanho da Master Hand)
CENTRO = (20, 31)            # ponto dele que fica na posição da mão: o mesmo em todas as poses, senão ela pula ao trocar de desenho
# 1 preto e 15 branco já são da paleta 4; TONS = o que vai nas vagas 10..14 (mais claros que na original: pequena, a sombra pesava)
PALETA, TONS = 4, {10: (104, 116, 152), 11: (140, 156, 192), 12: (172, 188, 220), 13: (204, 204, 236), 14: (228, 238, 248)}
# cor original mais próxima -> vaga
CLARO = {15: (255, 255, 255), 14: (212, 226, 244), 13: (182, 176, 224), 12: (146, 162, 194), 11: (112, 132, 150), 10: (84, 88, 104)}
FOGO = {15: (255, 240, 130), 14: (255, 200, 40), 13: (250, 150, 10), 12: (240, 90, 0), 11: (190, 40, 0)}     # bala branca com cauda azulada


def cor15(c): return c[0] >> 3 | c[1] >> 3 << 5 | c[2] >> 3 << 10


def remendo_paleta(PALETTE):
    return PALETTE - 0x08000000 + 0x20 * PALETA + 20, b''.join(cor15(TONS[k]).to_bytes(2, 'little') for k in range(10, 15))


def poses():
    r = {}
    for v in range(25):
        for (_, im), f in zip(am.frames(0x335, v, 345), [c[2] for c in am.script(0x335, v) if c[0] == 'show']): r.setdefault(f, im)
    return r


def reduz(im, w, h, cores):
    """-> (grade h x w de números de cor, x e y do CENTRO dentro dela)"""
    p = im.convert('RGBa').resize((LADO, LADO), Image.BOX).convert('RGBA').load()
    dentro = lambda x, y: 0 <= x < LADO and 0 <= y < LADO and p[x, y][3] >= 128
    pts = [(x, y) for y in range(LADO) for x in range(LADO) if dentro(x, y)]
    x0, y0 = min(x for x, _ in pts), min(y for _, y in pts); nw, nh = max(x for x, _ in pts) - x0 + 1, max(y for _, y in pts) - y0 + 1
    assert nw <= w and nh <= h, (nw, nh)
    x0 -= (w - nw) // 2; y0 -= (h - nh) // 2; g = [[0] * w for _ in range(h)]
    for x, y in pts:
        c = p[x, y][:3]
        if not all(dentro(x + a, y + b) for a, b in ((1, 0), (-1, 0), (0, 1), (0, -1))) or cores is CLARO and sum(c) < 170: v = 1
        else: v = min(cores, key=lambda k: sum((a - b) ** 2 for a, b in zip(cores[k], c)))
        g[y - y0][x - x0] = v
    return g, CENTRO[0] - x0, CENTRO[1] - y0


def todas():
    """{quadro da 0x335: (grade, ox, oy)}"""
    r = {f: reduz(im, 32, 24, CLARO) for f, im in poses().items() if f < 26}
    r['s'] = (reduz(poses()[24].rotate(90), 32, 24, CLARO)[0], 16, 12)      # mão de lado, dedos esticados na horizontal: a serra
    for f in (30, 31, 32): r[f] = (reduz(poses()[f], 16, 16, FOGO)[0], 8, 8)
    return r


if __name__ == '__main__':
    import sys
    pal = [0] * 15 + [0x7FFF]
    for k, c in TONS.items(): pal[k] = cor15(c)
    rgb = [tuple((c >> d & 31) * 255 // 31 for d in (0, 5, 10)) for c in pal]
    W = Image.new('RGB', (9 * 36, 4 * 36), (110, 160, 210))
    for f, (g, _, _) in todas().items():
        if f == 's': f = 33
        for y, l in enumerate(g):
            for x, v in enumerate(l):
                if v: W.putpixel((f % 9 * 36 + 2 + x, f // 9 * 36 + 2 + y), rgb[v])
    W.resize((W.width * 4, W.height * 4), 0).save(sys.argv[1])
