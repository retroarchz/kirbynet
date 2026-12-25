# Cores das habilidades para quem está com a tinta Sapphire: cada paleta que a habilidade carrega (chapéu, arma,
# efeitos do jogador e as cores 12..15 do corpo) ganha uma versão que combina com a Sapphire (azuis, índigo, violeta,
# ciano). Não é a mesma cor: os tons quentes viram chama azul-escura com miolo ciano, verde vira azul-petróleo, rosa
# vira lavanda/azul. Branco, cinza, preto e o contorno ficam como estão. Ajustes à mão por paleta em AJUSTE.
import colorsys, json, os, sys
os.environ.setdefault('AM', os.path.join(os.path.dirname(__file__), '../../roms/Kirby & The Amazing Mirror (USA).gba'))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../metaknight'))
from am import palette

AQUI = os.path.dirname(os.path.abspath(__file__))
GENERICAS = {0, 1, 2, 175}     # corpo do Kirby comum (a tinta já cobre) e 175 (efeitos de todos)

def chapeus():
    # paletas dos chapéus: a 1ª animação de cada habilidade na tabela gUnk_08D60FDC, todas as variantes
    import am
    out = set()
    for hab in range(27):
        p = am.u32(am.R(0x08D60FDC) + 4 * hab)
        if not p: continue
        a = am.u16(am.R(p))
        for v in range(len(am.variants(a))):
            out |= {c[1] for c in am.script(a, v) if c[0] == 'pal'}
    return out

def paletas_das_habilidades():
    # medidas no jogo (teste/paletas.js: fileiras 0 e 4 do jogador 0 usando cada habilidade) + chapéus
    res = json.load(open(os.path.join(AQUI, 'teste', 'paletas.json')))
    medidas = {int(x.split(':')[1]) for v in res.values() for x in v if x.split(':')[0] in ('0', '4')}
    antes = json.load(open(os.path.join(AQUI, 'teste', 'paletas_antes.json')))
    medidas |= {int(x.split(':')[1]) for v in antes.values() for x in v if x.split(':')[0] in ('0', '4')}
    return sorted((medidas | chapeus() | {118}) - GENERICAS)   # 118: outra variante do gorro do Sleep

def matiz(h):
    """matiz (graus) -> matiz da família Sapphire"""
    if h < 60: return 245 - h / 60 * 45              # vermelho -> índigo ... laranja -> azul ... amarelo -> celeste
    if h < 170: return 205 + (h - 60) / 110 * 5      # verde -> azul-celeste (gorro do Sleep, chapéu da Sword, Spark)
    if h < 260: return 210 + (h - 170) / 90 * 40     # ciano/azul -> azul
    if h < 330: return 255 + (h - 260) / 70 * 30     # roxo/magenta -> violeta
    return 285 - (h - 330) / 30 * 40                 # rosa -> lavanda ... vermelho

def cor(c, escurece_quente=0.72):
    r, g, b = ((c & 31) / 31, (c >> 5 & 31) / 31, (c >> 10 & 31) / 31)
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    if s < 0.18 or v < 0.12: return c                   # branco, cinza, preto, contorno
    hg = h * 360
    nh = matiz(hg) / 360
    if hg < 25 or hg > 340: v *= escurece_quente        # fogo vermelho: azul escuro ("azulado escuro")
    if 40 <= hg < 70: s *= 0.75; v = min(1, v * 1.05)   # amarelo: miolo claro, ciano quase branco
    r, g, b = colorsys.hsv_to_rgb(nh, min(1, s), min(1, v))
    return round(r * 31) | round(g * 31) << 5 | round(b * 31) << 10

def sapphire(idx):
    p = palette(idx)
    return [p[0]] + [cor(x) for x in p[1:]]

if __name__ == '__main__':
    L = paletas_das_habilidades()
    print(len(L), L)
