# Capa do Meta Knight parado (vitória): o jogo não tem quadro dele parado com a capa à mostra, então a capa é
# desenhada aqui, atrás do corpo do quadro 0, com a barra ondulando em N quadros. Cores da paleta 442.
# Uso: AM=rom.gba python capa.py  -> capa_previa.png (4x) e capa_previa.gif
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from am import frames
from PIL import Image

N = 6                        # quadros do balanço
OUT, ESC, MEIO, CLARO = (0, 0, 0, 255), (64, 0, 88, 255), (32, 0, 176, 255), (0, 0, 248, 255)
BRANCO = {(248, 248, 248), (200, 200, 248)}
TOPO = {(248, 248, 248), (200, 200, 248), (248, 248, 0), (248, 176, 0), (184, 144, 0)}   # ombreira branca e dourado


def capa(k, body):
    """Imagem RGBA (mesmo tamanho do corpo) só com a capa do quadro k (atrás do corpo, sem o corpo)."""
    x0, y0, x1, y1 = body.getbbox()
    W, H = body.size
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = img.load()
    ombro_y = y0 + 6                       # a capa sai dos ombros
    chao = y1 - 1                          # a barra quase no chão
    fase = 2 * math.pi * k / N
    # lado de trás = direita do desenho (ele olha para a esquerda; o jogo espelha quando precisa)
    for y in range(ombro_y, chao + 1):
        t = (y - ombro_y) / max(1, chao - ombro_y)               # 0 nos ombros, 1 na barra
        onda = math.sin(fase - t * 2.2) * (1.0 + 3.0 * t)        # a onda cresce para baixo
        esq = x0 + 4 - int(t * 2)                                # borda da frente (escondida pelo corpo)
        dir_ = int(x1 - 6 + 4 + t * 9 + onda)                    # borda de trás, abrindo e ondulando
        for x in range(esq, dir_ + 1):
            px[x, y] = MEIO
        for x in (dir_, dir_ - 1):
            if x >= esq: px[x, y] = CLARO if t < 0.6 else MEIO
        # dobra escura no meio da capa
        dob = int(x1 - 4 + t * 4 + onda * 0.5)
        if esq <= dob <= dir_: px[dob, y] = ESC
    # barra ondulada: últimas linhas sobem e descem
    for x in range(x0 + 2, x1 + 12):
        if px[x, chao][3]:
            off = int(round(math.sin(fase + x * 0.7) * 0.8))
            if off < 0: px[x, chao] = (0, 0, 0, 0)
    # contorno preto
    a = img.copy(); ap = a.load()
    for y in range(H):
        for x in range(W):
            if ap[x, y][3]: continue
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                xx, yy = x + dx, y + dy
                if 0 <= xx < W and 0 <= yy < H and ap[xx, yy][3] and ap[xx, yy] != OUT:
                    px[x, y] = OUT; break
    return img


K = 8                        # quadros dele se cobrindo com a capa


def cobrir():
    """K quadros: a capa vem de trás (direita do desenho) e cobre o corpo como uma cortina, até ele ficar todo
    enrolado (último quadro). Sem espada."""
    body = frames(0x390, 0)[0][1]
    out = []
    for j in range(1, K + 1):
        im = capa(j % N, body)
        im.alpha_composite(body)
        x0, y0, x1, y1 = im.getbbox()
        e = j / K
        e = 1 - (1 - e) ** 2                                   # começa rápido e assenta devagar
        px = im.load(); orig = im.copy().load()
        for y in range(y0, y1):
            borda = int(round(x1 - (x1 - x0 + 2) * e + math.sin(y * 0.6 + j) * 1.2))   # borda da frente ondulada
            for x in range(x0, x1):
                c = orig[x, y]
                if not c[3] or x < borda: continue
                if c == OUT and not (borda < x): px[x, y] = OUT; continue
                viz = [orig[x + dx, y + dy] for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))]
                if any(v[3] == 0 for v in viz): px[x, y] = OUT                 # contorno de fora
                elif x == borda: px[x, y] = OUT                                # borda da capa
                elif x <= borda + 1: px[x, y] = CLARO                          # dobra clara na borda
                elif y < y0 + 8 and c[:3] in TOPO and (x > (x0 + x1) // 2 or c[:3] not in BRANCO): continue   # ombreira/dourado à mostra
                elif (x + int(math.sin(y * 0.35) * 1.5)) % 5 == 0 and y > y0 + 6: px[x, y] = ESC   # pregas caindo
                elif y <= y0 + 9 and x > borda + 2: px[x, y] = CLARO if (x + y) % 3 == 0 else MEIO   # brilho em cima
                else: px[x, y] = MEIO
        out.append(im)
    return out


def quadros():
    body = frames(0x390, 0)[0][1]
    sw = frames(0x391, 0)[0][1]
    out = []
    for k in range(N):
        im = capa(k, body)
        im.alpha_composite(body)
        out.append((im, sw))
    return out


if __name__ == '__main__':
    qs = quadros() + [(c, None) for c in cobrir()]
    fr = []
    for im, sw in qs:
        sw = None
        x = Image.new('RGBA', im.size, (170, 200, 240, 255)); x.alpha_composite(im)
        if sw: x.alpha_composite(sw)
        fr.append(x.crop((34, 68, 98, 110)).resize((64 * 5, 42 * 5), Image.NEAREST))
    tira = Image.new('RGBA', (fr[0].width * len(fr), fr[0].height))
    for i, f in enumerate(fr): tira.paste(f, (i * f.width, 0))
    d = os.path.dirname(os.path.abspath(__file__))
    tira.save(os.path.join(d, 'teste', 'fotos-danca', 'capa_previa.png'))
    fr[0].save(os.path.join(d, 'teste', 'fotos-danca', 'capa_previa.gif'), save_all=True, append_images=fr[1:], duration=100, loop=0)
