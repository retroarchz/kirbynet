"""Raios roxos estalando em volta do inimigo preso pelo Kirby preto (aponta.py sem a coroa; quem prende é a ficha do mao.py).
Quatro desenhos de 32x32 (16 blocos cada), nas cores da coroa: 8 branco, 12 lilás, 14 roxo."""
import math, random

LADO, QUADROS, TEMPO = 32, 4, 4        # 4 desenhos de 4 quadros: um efeito dura 16, e a ficha solta outro a cada 16


def desenhos():
    r = []
    for q in range(QUADROS):
        rnd, g = random.Random(40 + q), [[0] * LADO for _ in range(LADO)]
        nucleo = set()
        def risco(pts):
            for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
                n = max(1, round(max(abs(x1 - x0), abs(y1 - y0))))
                for i in range(n + 1): nucleo.add((round(x0 + (x1 - x0) * i / n), round(y0 + (y1 - y0) * i / n)))
        for k in range(3):                       # três arcos em ziguezague, que giram de um desenho para o outro
            a0 = math.tau * (k / 3 + q * .19); pts = []
            for i in range(6):
                a, raio = a0 + i * .27, 11.5 + (2.2 if i % 2 else -2.2) + rnd.uniform(-.8, .8)
                pts.append((15.5 + raio * math.cos(a), 15.5 + raio * math.sin(a)))
            risco(pts)
        a = math.tau * (q * .37 + .1)            # e um raio atravessando o corpo
        ponta = lambda s: (15.5 + s * 9 * math.cos(a), 15.5 + s * 9 * math.sin(a))
        p0, p1 = ponta(-1), ponta(1); nx, ny = -math.sin(a), math.cos(a)
        risco([p0] + [(p0[0] + (p1[0] - p0[0]) * t + nx * d, p0[1] + (p1[1] - p0[1]) * t + ny * d) for t, d in ((.3, 3), (.5, -3), (.7, 2.5))] + [p1])
        nucleo = {(x, y) for x, y in nucleo if 1 <= x < LADO - 1 and 1 <= y < LADO - 1}
        for x, y in nucleo:
            for dx, dy, c in ((1, 0, 14), (-1, 0, 14), (0, 1, 14), (0, -1, 14)):
                if not g[y + dy][x + dx]: g[y + dy][x + dx] = c
        for x, y in nucleo: g[y][x] = 12 if (x + y) % 3 else 8
        r.append(g)
    return r


if __name__ == '__main__':
    import sys
    from PIL import Image
    import am, coroa
    cor = {i: tuple(int(h[k:k + 2], 16) for k in (0, 2, 4)) for i, h in coroa.CORES.items()}
    W = Image.new('RGB', (LADO * QUADROS, LADO), (90, 150, 90))
    for q, g in enumerate(desenhos()):
        for y, l in enumerate(g):
            for x, v in enumerate(l):
                if v: W.putpixel((q * LADO + x, y), cor.get(v, (255, 0, 0)))
    W.resize((W.width * 9, W.height * 9), 0).save(sys.argv[1])
