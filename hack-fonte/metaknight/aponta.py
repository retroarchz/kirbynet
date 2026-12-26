"""Kirby preto (tinta 5), sem habilidade: tecla C (botão Especial, DEFKEY do build.py) = aponta o dedo e solta um raio roxo
que derrota com um toque. A tecla já chega por jogador (sozinho e no multiplayer), então nada muda no site.
- gatilho(): em build.hook, no ramo do Kirby normal: apertou agora + pose comum -> kirby->stateFn = estado
- estado: 6 quadros de preparo (pose 53), raio, 20 apontando (pose 52), volta ao normal. As poses 52/53 são das habilidades;
  sem habilidade ninguém usa, então a tabela de poses do jogador (RAM POSES) é escrita na hora
- raio: o tiro da habilidade Laser (sub_0807BCE0) com desenho nosso, sem ricochete, e poder PODER
- dano: em sub_0809AA10 ("vida -= dano"), golpe com poder PODER tira a vida toda. Quem é imune de verdade (dano <= 0:
  braços do Mega Titan...) continua imune
- sem a coroa (tecla 1 desligada): sem raio e sem dano; o inimigo comum mais perto na tela fica preso em raios roxos (mao.raios)
Os desenhos entram como variantes novas da animação 0x157 (coroa.py, que chama variantes())."""
import struct
from thumb import Asm
import guia, mao

COR, PRETO, PODER = 0xDF, 5, 100
DEFKEY, ANTES = 0x0203FFB8, 0x0203FFE0      # ANTES: 4 bytes, tecla no quadro anterior
CODIGO, LIMITE = 0x08F4A000, 0x08F4A800
POSES, PASSO = 0x02021590, 185 * 4          # gUnk_02021590[jogador][pose] = {u16 animação, u8 variante, u8}
PARADO, NO_AR, LASER = 0x0803FE74, 0x08044EA8, 0x0807BCE0
NUM_TASKS, TASK_PTRS = 0x03002E7C, 0x03002560
SITIO, VOLTA = 0x0809AEE8, 0x0809AEF6
ANIM = 0x157
TIRO, FIM = 6, 26
# tecla 1 liga/desliga a coroa (e com ela o raio e o sopro); sem apertar, é o Kirby preto comum. 4 bytes por jogador:
# COKEY = tecla agora (mundo.py / kirbymundo.js), COANT = no quadro anterior, COROA = 1 ligada
COKEY, COANT, COROA = 0x0203FFE4, 0x0203FFE8, 0x0203FFEC
# blocos do cenário: gCollisionAttributes[bloco]: 0x1000 = quebrável (bits 20-23 = golpe que exige: 2 corte, 3 martelo, 4 Pedra,
# as pretas), 0x40 = só cai na reação em cadeia dos blocos-bomba. O raio quebra todos (sub_08036CBC, desvio em BLOCO)
ATRIB, GETCOL, ACERTOU = 0x082D88B8, 0x080023E4, 0x08084BD8
# parede de interruptor (LeverWallAction): ao puxar, procura o próprio bloco (F2) numa busca sem fim; se o raio já o quebrou, o
# jogo TRAVA (visto no teste, sala 170 PAREDE=2). Por isso só roda se o bloco ainda está lá
PAREDE, PAREDE_LIT = 0x0802544C, 0x08025648
BLOCO, BLOCO_ORIG, BLOCO_QUEBRA, BLOCO_NAO = 0x080370EC, 0x080370F4, 0x08037148, 0x080372DA
# e, por onde passa, também estilhaça as pedras pretas logo acima e abaixo (quase sempre são chão, teto ou tampa de poço) e as
# pedras grandes de empurrar (a lista delas por sala: PEDRAS, quantas: NPEDRAS). FUNDO: até onde o estouro se espalha por quadro
# (a sala 737 tem 208 juntas), ESTOUROS: desenhos por quadro
NIVEL, NIVEL_T, PEDRAS, NPEDRAS = 0x02023530, 0x668, 0x02022EC0, 0x02022F40
ACHABLOCO, TIRABLOCO, EFEITO, TOCA, LOCAL = 0x080025AC, 0x08001408, 0x0808AE30, 0x0815011C, 0x0203AD3C
FUNDO, ESTOUROS = 4, 8

# o toquinho do braço, por cima do Kirby parado (animação 0, quadro 0), até o punho da luva; espaço = deixa como está
BRACO = {7: (18, '111'), 8: (17, '3341'), 9: (17, '3341'), 10: (17, '4441'), 11: (18, '111')}

# luva fazendo "arminha", como o Master Hand do jogo (animação 0x335, quadro 12): polegar, indicador e dedos fechados.
# Cores da coroa (coroa.CORES): 8 branco, 5 claro, 6 sombra, 7 sombra forte, 1 contorno
MAO = """
....111.........
...18851........
...18861........
...18861111111..
.11888888888851.
185888555555561.
18588711111111..
1858718851......
1858877771......
1658718851......
.11677661.......
...11111........""".split()


# chama da coroa durante o tiro (16 de largura; a última linha encosta na joia, y = 62 na tela de am.py). Mesmo degradê da
# coroa: E borda ... 9/8 miolo. baixa e junta = preparo; estouro e estouro2 = disparo, jogada para trás; alta e fina = acalma
CHAMAS = {
    'baixa': """
........11......
.....1.1DE11.1..
....1111DDD1111.""",
    'junta': """
........1.......
.......1E1......
.......1DE1.....
.......1DDE1....
.....1.1DCD1.1..
....1111DCD1111.""",
    'estouro': """
.11.............
1DE11..1........
.1DDE11E1..1....
..1DCDDDE11E1...
..1EDCBCDEDE1...
...1EDBABDE1....
....1DCBABD1....
....1EDBABCE1...
.....1DCBACD11..
....11EDCACD111.""",
    'estouro2': """
1E1.............
.1...1..........
....1E1...1.....
...1EDE1.1E1....
...1DCCDE1E1....
...1EDBCDDE1....
....1DCBCDE1....
....1EDBABD1....
.....1DCBAD1....
.....1EDBCD1.1..
....1111DCD1111.""",
    'alta': """
.......1........
......1E1.......
......1DE1......
.......1DDE1....
.......1DCDE1...
.....1.1DCD1.1..
....1111DCD1111.""",
    'fina': """
.........1......
........1E1.....
.......1DE1.....
.......1DDE1....
.....1.1DDE1.1..
....1111DDD1111.""",
    'parada': """
......1111......
.......EDE1.....
.....1.1DDE1.1..
....1111DDD1111.""",
}
# desenhos de coroa + luva: (chama, coroa para baixo, canto da luva)
CENAS = (('baixa', 1, 54, 62), ('junta', 1, 53, 61), ('estouro', -1, 55, 62), ('estouro2', 0, 57, 64), ('alta', 0, 57, 65), ('fina', 0, 57, 65), ('parada', 0, 57, 65))
# tempo: (quadros, desenho, pixels para trás). O corpo dá o mesmo coice
PREPARO = ((2, 0, 1), (4, 1, 2))
DISPARO = ((2, 2, 3), (1, 2, 2), (2, 3, 1), (1, 3, 0), (3, 4, 0), (3, 5, 0), (3, 4, 0), (3, 5, 0), (60, 6, 0))


def corpo(agacha=False):
    """32x32: o Kirby parado com o braço apontando (cores do corpo); canto = (48 - 13, 72 - 19) no desenho de am.py"""
    import am
    vr = bytearray(0x400)
    for c in am.script(0, 0):
        if c[0] == 'tiles': o = am.R(am.TILES4) + 32 * c[1]; vr[:32 * c[2]] = am.ROM[o:o + 32 * c[2]]
        elif c[0] == 'show': im = am.render_frame(0, c[2], bytes(vr), list(range(16)), 96); break
    x0, y0, x1, y1 = im.getbbox()
    g = [[0] * 32 for _ in range(32)]
    for y in range(y0, y1):
        for x in range(x0, x1):
            p = im.getpixel((x, y))
            if p[3]: g[y - 53][x - 35] = p[0] // 8
    for l, (c, t) in BRACO.items():
        for i, v in enumerate(t):
            if v != ' ': g[y0 - 53 + l][x0 - 35 + c + i] = int(v, 16)
    if agacha: k = y0 - 53 + 4; g = [[0] * 32] + g[:k] + g[k + 1:]        # preparo: 1 linha mais baixo, pés no lugar
    return g


# soltar o ar do voo: no jogo é o quadro de boca escancarada do aspirar; no Kirby preto são dois quadros soprando (boca em
# "o"): ainda cheio (animação 7, quadro 0) e já caindo (4, 7). VSOPRO = variante da 0x157 (conferida em coroa.py)
TEMPO_SOPRO, VSOPRO = (4, 4), 52


def sopro():
    import am
    r = []
    for a, v, q, bx, by, boca in ((7, 1, 0, 52, 69, ('.11.', '1881', '1881', '.11.')), (4, 2, 7, 47, 72, ('.11.', '1881', '.11.'))):
        vr = bytearray(0x800)
        for c in am.script(a, v):
            if c[0] == 'tiles': o = am.R(am.TILES4) + 32 * c[1]; vr[:32 * c[2]] = am.ROM[o:o + 32 * c[2]]
            elif c[0] == 'show' and c[2] == q: im = am.render_frame(a, q, bytes(vr), list(range(16)), 96); break
        g = [[im.getpixel((32 + x, 54 + y))[0] // 8 if im.getpixel((32 + x, 54 + y))[3] else 0 for x in range(32)] for y in range(32)]
        for y, l in enumerate(boca):
            for x, c in enumerate(l):
                if c != '.': g[by - 54 + y][bx - 32 + x] = int(c, 16)
        r.append(g)
    return r


# só a luva (coroa desligada): os 5 lugares diferentes dela; LUVA[k] = qual usar na cena k
LUGARES = sorted({(x, y) for _, _, x, y in CENAS})
LUVA = [LUGARES.index((x, y)) for _, _, x, y in CENAS]


def luvas():
    r = []
    for x0, y0 in LUGARES:
        g = [[0] * 32 for _ in range(32)]
        for y, l in enumerate(MAO):
            for x, v in enumerate(l):
                if v != '.' and x0 - 40 + x < 32: g[y0 - 48 + y][x0 - 40 + x] = int(v, 16)
        r.append(g)
    return r


def maos():
    """CENAS: desenhos de 32x32 com a coroa e a luva (cores da coroa). Canto = (40, 48) no desenho de am.py; o corpo parado
    vai de (38, 63) a (58, 81)"""
    import am
    vr = bytearray(0x400)
    for c in am.script(ANIM, 0):
        if c[0] == 'tiles': o = am.R(am.TILES4) + 32 * c[1]; vr[:32 * c[2]] = am.ROM[o:o + 32 * c[2]]
        elif c[0] == 'show': im = am.render_frame(ANIM, c[2], bytes(vr), list(range(16)), 96); break
    r = []
    for chama, desce, x0, y0 in CENAS:
        g = [[0] * 32 for _ in range(32)]
        for y in range(15, 24):                   # faixa e joia da coroa de parado
            for x in range(17):
                q = im.getpixel((40 + x, 48 + y))
                if q[3]: g[y + desce][x] = q[0] // 8
        for m, xm, ym in ((CHAMAS[chama].split(), 0, 15 - len(CHAMAS[chama].split()) + desce), (MAO, x0 - 40, y0 - 48)):
            for y, l in enumerate(m):
                for x, v in enumerate(l):
                    if v != '.' and xm + x < 32: g[ym + y][xm + x] = int(v, 16)
        r.append(g)
    return r


def blocos(g):
    return b''.join(bytes(g[by + y][bx + x] | g[by + y][bx + x + 1] << 4 for y in range(8) for x in range(0, 8, 2))
                    for by in range(0, len(g), 8) for bx in range(0, len(g[0]), 8))


def desenhos():
    # raio: os pedacinhos do guia.py, em duas fases que se alternam (ele estala)
    return blocos(corpo()) + blocos(corpo(True)) + b''.join(blocos(g) for fase in (0, 1) for g in guia.desenhos(fase)) + \
        b''.join(blocos(g) for g in maos() + sopro() + luvas())


QUADROS = []


def variantes(bloco, quadro, pal):
    """bloco = número do 1º bloco de desenhos(); quadro(oams, w, h, ox, oy) cria um quadro; pal = cores da coroa.
    -> [corpo no disparo, raio, coroa + luva no preparo, coroa + luva no disparo, corpo no preparo]"""
    c = [quadro([(0, 0x8000, 0)], 32, 32, 13 + d, 19) for d in range(4)]
    # raio: guia.py desenha estes quadros um a um ao longo do caminho (a animação só troca os blocos)
    QUADROS[:] = [quadro([(0x4000, 0, 0)], 16, 8, 8, 4), quadro([(0x8000, 0, 2)], 8, 16, 4, 8), quadro([(0, 0x4000, 4)], 16, 16, 8, 8),
                  quadro([(0x4000, 0, 8)], 16, 8, 8, 4), quadro([(0x8000, 0, 10)], 8, 16, 4, 8), quadro([(0, 0x4000, 12)], 16, 16, 8, 8)]
    mao = [quadro([(0, 0x8000, 0)], 32, 32, 8 + d, 24) for d in range(4)]
    ti = lambda b, n: struct.pack('<iiI', -1, bloco + b, n)
    cor = struct.pack('<iiHH', -2, pal, 16, 0)
    fim = struct.pack('<i', -4)
    corpos = lambda b, tempo: ti(b, 16) + b''.join(struct.pack('<ii', n, c[d]) for n, _, d in tempo) + fim
    def coroas(tempo, base=64, qual=None):
        qual = qual or list(range(len(CENAS)))
        r, ult = cor, None
        for n, k, d in tempo:
            k = qual[k]
            if k != ult: r += ti(base + 16 * k, 16); ult = k
            r += struct.pack('<ii', n, mao[d])
        return r + fim
    dois = b''.join(ti(32 + 16 * (k & 1), 16) + struct.pack('<ii', 3, QUADROS[0]) for k in range(24)) + fim
    L = 64 + 16 * (len(CENAS) + len(TEMPO_SOPRO))
    s, n = quadro([(0, 0x8000, 0)], 32, 32, 16, 18), 64 + 16 * len(CENAS)
    solta = b''.join(ti(n + 16 * k, 16) + struct.pack('<ii', q, s) for k, q in enumerate(TEMPO_SOPRO)) + fim
    return [corpos(0, DISPARO), dois, coroas(PREPARO), coroas(DISPARO), corpos(16, PREPARO), solta, coroas(PREPARO, L, LUVA), coroas(DISPARO, L, LUVA)]


def gatilho(a):
    # r4 = kirby, r5 = jogador (0..3); r0..r3 livres
    # tecla 1: apertou agora -> liga/desliga
    a.ldr_lit('r1', COKEY); a.ldrb_r('r0', 'r1', 'r5'); a.addi('r1', 4); a.ldrb_r('r2', 'r1', 'r5'); a.strb_r('r0', 'r1', 'r5')
    a.cmpi('r0', 0); a.bc('eq', 'semum'); a.cmpi('r2', 0); a.bc('ne', 'semum')
    a.addi('r1', 4); a.ldrb_r('r0', 'r1', 'r5'); a.mov('r2', 1); a.alu('eor', 'r0', 'r2'); a.strb_r('r0', 'r1', 'r5')
    a.label('semum')
    # corpo de soltar o ar: preto sem habilidade usa o nosso; se deixou de ser, volta ao do jogo
    a.ldr_lit('r0', PASSO); a.alu('mul', 'r0', 'r5'); a.ldr_lit('r1', POSES + 4 * 36); a.add_r('r1', 'r1', 'r0')
    a.ldr_lit('r2', ANIM | VSOPRO << 16)
    a.mov('r0', COR); a.ldrb_r('r0', 'r4', 'r0'); a.cmpi('r0', PRETO); a.bc('ne', 'sopro0')
    a.ldr_lit('r0', 0x103); a.ldrb_r('r0', 'r4', 'r0'); a.cmpi('r0', 0); a.bc('ne', 'sopro0')
    a.ldr_lit('r0', COROA); a.ldrb_r('r0', 'r0', 'r5'); a.cmpi('r0', 0); a.bc('eq', 'sopro0')
    a.str_i('r2', 'r1', 0); a.b('soprook')
    a.label('sopro0'); a.ldr_i('r0', 'r1', 0); a.alu('cmp', 'r0', 'r2'); a.bc('ne', 'soprook')
    a.ldr_lit('r0', 6 | 7 << 16); a.str_i('r0', 'r1', 0)
    a.label('soprook')
    a.ldr_lit('r1', DEFKEY); a.ldrb_r('r0', 'r1', 'r5')
    a.ldr_lit('r1', ANTES); a.ldrb_r('r2', 'r1', 'r5'); a.strb_r('r0', 'r1', 'r5')
    a.cmpi('r0', 0); a.bc('eq', 'semdedo'); a.cmpi('r2', 0); a.bc('ne', 'semdedo')
    a.mov('r0', COR); a.ldrb_r('r0', 'r4', 'r0'); a.cmpi('r0', PRETO); a.bc('ne', 'semdedo')
    a.ldr_lit('r0', 0x103); a.ldrb_r('r0', 'r4', 'r0'); a.cmpi('r0', 0); a.bc('ne', 'semdedo')
    a.ldr_lit('r0', 0x100); a.ldrb_r('r0', 'r4', 'r0'); a.cmpi('r0', 0); a.bc('eq', 'semdedo')     # sem vida
    a.mov('r0', 0xD4); a.ldrh_r('r0', 'r4', 'r0'); a.cmpi('r0', 24); a.bc('hi', 'semdedo')         # parado, andando, pulando
    a.ldr_i('r0', 'r4', 8); a.ldr_lit('r1', 0x08000F80); a.alu('tst', 'r0', 'r1'); a.bc('ne', 'semdedo')   # boca cheia, cena
    a.ldr_i('r0', 'r4', 0x58); a.mov('r1', 2); a.alu('tst', 'r0', 'r1'); a.bc('ne', 'semdedo')     # na água não
    a.ldr_i('r0', 'r4', 8); a.alu('bic', 'r0', 'r1'); a.str_i('r0', 'r4', 8)
    a.mov('r0', 0); a.strh_i('r0', 'r4', 4); a.mov('r1', 0xD6); a.strh_r('r0', 'r4', 'r1')
    a.mov('r1', 0xD8); a.strb_r('r0', 'r4', 'r1')
    a.ldr_lit('r0', CODIGO | 1); a.mov('r1', 0x78); a.add_r('r1', 'r4', 'r1'); a.str_i('r0', 'r1', 0)
    a.label('semdedo')
    a.movh('r0', 'r4'); a.movh('r1', 'r5'); a.ldr_lit('r3', mao.CODIGO | 1); a.bl('callr3')              # mini Master Hand (tecla V, mao.py)


def varre(a):
    """Todo quadro do raio (r0): pedras grandes perto dele e pedras pretas acima/abaixo. r4 raio, r5 jogador, r6 estouros"""
    sp = lambda op, r, k: a.h(op | r << 8 | k)   # 0x9000 guarda / 0x9800 lê [sp + 4k]
    a.label('varre')
    a.mov('r1', 0x8A); a.ldrb_r('r2', 'r0', 'r1'); a.cmpi('r2', 0); a.bc('eq', 'eraio')             # "puft": dura 4 quadros parado
    a.addi('r2', 1); a.strb_r('r2', 'r0', 'r1'); a.cmpi('r2', 5); a.bc('lo', 'pufta'); a.ldr_i('r1', 'r0', 8); a.mov('r2', 0x10); a.lsl('r2', 'r2', 8); a.alu('orr', 'r1', 'r2'); a.str_i('r1', 'r0', 8)
    a.label('pufta'); a.mov('r0', 0); a.bx('lr')
    a.label('eraio')
    a.push(['r4', 'r5', 'r6', 'r7'], lr=True); a.h(0xB082)
    a.movh('r4', 'r0'); a.mov('r1', 0x56); a.ldrb_r('r5', 'r4', 'r1'); a.mov('r6', 0)
    a.movh('r1', 'r5'); a.ldr_lit('r3', guia.CODIGO | 1); a.bl('chama3')                             # anda pelo caminho e desenha
    a.mov('r1', 0x88); a.ldrb_r('r0', 'r4', 'r1'); a.cmpi('r0', 0); a.bc('eq', 'sempedra'); a.subi('r0', 1); a.strb_r('r0', 'r4', 'r1')
    a.label('sempedra')                                                                             # +0x88 = 2 ao quebrar pedra grande: a batida nela só é vista no quadro seguinte
    a.ldr_lit('r0', NIVEL_T); a.alu('mul', 'r0', 'r5'); a.ldr_lit('r1', NIVEL + 0x65E); a.ldrb_r('r0', 'r0', 'r1')
    a.ldr_lit('r1', NPEDRAS); a.add_r('r1', 'r1', 'r0'); sp(0x9000, 1, 0)
    a.lsl('r0', 'r0', 5); a.ldr_lit('r2', PEDRAS); a.add_r('r2', 'r2', 'r0'); sp(0x9000, 2, 1)
    a.ldrb_i('r7', 'r1', 0); a.lsl('r7', 'r7', 2)
    a.label('pedra')
    a.cmpi('r7', 0); a.bfar('eq', 'pretas'); a.subi('r7', 4)
    sp(0x9800, 2, 1); a.add_r('r2', 'r2', 'r7'); a.ldr_i('r3', 'r2', 0); a.cmpi('r3', 0); a.bc('eq', 'pedra')
    a.mov('r0', 0x82); a.ldrb_r('r0', 'r3', 'r0')                                                   # a lista também tem portas e plataformas: só pedras
    for tp in guia.PEDRAS: a.cmpi('r0', tp); a.bc('eq', 'epedra')
    a.b('pedra')
    a.label('epedra')
    for eixo, lado, folga in ((0x40, 0x3E, 16), (0x44, 0x3F, 8)):
        a.ldr_i('r0', 'r3', eixo); a.ldr_i('r1', 'r4', eixo); a.sub_r('r0', 'r0', 'r1'); a.h(0x1200)  # asr r0, r0, #8
        a.mov('r1', lado); a.ldrb_r('r1', 'r3', 'r1'); a.addi('r1', folga); a.add_r('r0', 'r0', 'r1'); a.lsl('r1', 'r1', 1)
        a.alu('cmp', 'r0', 'r1'); a.bc('hi', 'pedra')
    a.ldr_i('r0', 'r3', 8); a.mov('r1', 0x80); a.lsl('r1', 'r1', 5); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r3', 8)   # some
    sp(0x9800, 1, 0); a.ldrb_i('r0', 'r1', 0); a.subi('r0', 1); a.strb_i('r0', 'r1', 0)                 # e sai da lista já (a última ocupa a vaga)
    a.lsl('r0', 'r0', 2); sp(0x9800, 1, 1); a.add_r('r1', 'r1', 'r0'); a.ldr_i('r0', 'r1', 0); a.str_i('r0', 'r2', 0)
    a.mov('r0', 0); a.str_i('r0', 'r1', 0)
    a.mov('r0', 2); a.mov('r1', 0x88); a.strb_r('r0', 'r4', 'r1')
    a.ldr_i('r0', 'r3', 0x40); a.ldr_i('r1', 'r3', 0x44); a.bl('estouro'); a.b('pedra')
    a.label('pretas')
    a.ldr_i('r0', 'r4', 0x40); a.lsr('r0', 'r0', 12); a.ldr_i('r1', 'r4', 0x44); a.lsr('r1', 'r1', 12); sp(0x9000, 0, 0); sp(0x9000, 1, 1)
    for lado in ('cima', 'baixo'):   # o vizinho; se ali está vazio, também o seguinte
        soma = a.subi if lado == 'cima' else a.addi
        sp(0x9800, 0, 0); sp(0x9800, 1, 1); soma('r1', 1); a.mov('r2', FUNDO); a.bl('derruba')
        sp(0x9800, 0, 0); sp(0x9800, 1, 1); soma('r1', 1); a.bl('qual'); a.cmpi('r0', 0); a.bc('ne', lado)
        sp(0x9800, 0, 0); sp(0x9800, 1, 1); soma('r1', 2); a.mov('r2', FUNDO); a.bl('derruba')
        a.label(lado)
    a.label('som')
    a.cmpi('r6', 0); a.bc('eq', 'varreu')
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r0', 'r0', 0); a.ldr_lit('r1', 0x1A8); a.alu('mul', 'r0', 'r1'); a.ldr_lit('r1', 0x02020EE0 + 0x60); a.ldrh_r('r0', 'r0', 'r1')
    a.mov('r1', 0x60); a.ldrh_r('r1', 'r4', 'r1'); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'varreu')
    a.ldr_lit('r0', 0x1FE); a.ldr_lit('r3', TOCA | 1); a.bl('chama3')
    a.label('varreu')
    a.mov('r0', 0); a.addsp(8); a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r1']); a.bx('r1')
    a.label('chama3'); a.bx('r3')
    a.label('chama7'); a.bx('r7')
    a.pool()
    # bloco (r0 = x, r1 = y) -> r0; fora da sala = 0xFF
    a.label('qual')
    a.push([], lr=True)
    a.ldr_lit('r2', NIVEL_T); a.alu('mul', 'r2', 'r5'); a.ldr_lit('r3', NIVEL + 0xBC); a.add_r('r3', 'r3', 'r2')
    a.ldrh_i('r2', 'r3', 0); a.lsr('r2', 'r2', 4); a.alu('cmp', 'r0', 'r2'); a.bc('hs', 'fora')
    a.ldrh_i('r2', 'r3', 2); a.lsr('r2', 'r2', 4); a.alu('cmp', 'r1', 'r2'); a.bc('hs', 'fora')
    a.movh('r2', 'r1'); a.movh('r1', 'r0'); a.movh('r0', 'r5'); a.ldr_lit('r3', GETCOL | 1); a.bl('chama3')
    a.lsl('r0', 'r0', 24); a.lsr('r0', 'r0', 24); a.b('qualfim')
    a.label('fora'); a.mov('r0', 0xFF)
    a.label('qualfim'); a.pop(['r1']); a.bx('r1')
    # derruba a pedra preta em (r0, r1) e as encostadas nela, até r2 passos. r7 = x | y << 8 | passos << 16
    a.label('derruba')
    a.push(['r7'], lr=True)
    a.lsl('r7', 'r0', 24); a.lsr('r7', 'r7', 24); a.lsl('r1', 'r1', 24); a.lsr('r3', 'r1', 16); a.alu('orr', 'r7', 'r3'); a.lsl('r2', 'r2', 16); a.alu('orr', 'r7', 'r2')
    a.lsr('r1', 'r1', 24); a.lsl('r0', 'r7', 24); a.lsr('r0', 'r0', 24); a.bl('qual'); a.cmpi('r0', 0xF7); a.bfar('ne', 'caiu')
    a.lsl('r1', 'r7', 24); a.lsr('r1', 'r1', 24); a.lsl('r2', 'r7', 16); a.lsr('r2', 'r2', 24); a.movh('r0', 'r5'); a.ldr_lit('r3', ACHABLOCO | 1); a.bl('chama3')
    a.movh('r1', 'r0'); a.movh('r0', 'r5'); a.mov('r2', 0); a.push(['r7']); a.ldr_lit('r7', TIRABLOCO | 1); a.mov('r3', 0); a.bl('chama7'); a.pop(['r7'])
    a.lsl('r0', 'r7', 24); a.lsr('r0', 'r0', 12); a.lsl('r1', 'r7', 16); a.lsr('r1', 'r1', 24); a.lsl('r1', 'r1', 12)
    a.mov('r2', 0x80); a.lsl('r2', 'r2', 4); a.add_r('r0', 'r0', 'r2'); a.add_r('r1', 'r1', 'r2'); a.bl('estouro')
    a.lsr('r2', 'r7', 16); a.bc('eq', 'caiu')
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        a.lsl('r0', 'r7', 24); a.lsr('r0', 'r0', 24); a.lsl('r1', 'r7', 16); a.lsr('r1', 'r1', 24); a.lsr('r2', 'r7', 16); a.subi('r2', 1)
        for r, d in (('r0', dx), ('r1', dy)):
            if d: (a.addi if d > 0 else a.subi)(r, 1)
        a.bl('derruba')
    a.label('caiu'); a.pop(['r7']); a.pop(['r1']); a.bx('r1')
    # estouro do jogo em (r0, r1)
    a.label('estouro')
    a.addi('r6', 1); a.cmpi('r6', ESTOUROS); a.bc('hi', 'semdesenho')
    a.push(['r0', 'r1', 'r7'], lr=True)
    a.movh('r0', 'r4'); a.mov('r1', 0); a.ldr_lit('r2', 0x28D); a.mov('r3', 0); a.ldr_lit('r7', EFEITO | 1); a.bl('chama7')
    a.pop(['r1', 'r2', 'r7']); a.cmpi('r0', 0); a.bc('eq', 'semefeito'); a.str_i('r1', 'r0', 0x34); a.str_i('r2', 'r0', 0x38)
    a.label('semefeito'); a.pop(['r1']); a.bx('r1')
    a.label('semdesenho'); a.bx('lr')
    a.pool()


def codigo(vcorpo, vraio, vprep, acha):
    a = Asm(CODIGO)
    # --- estado (r0 = kirby) ---
    a.push(['r4', 'r5'], lr=True); a.movh('r4', 'r0')
    a.ldrh_i('r5', 'r4', 4)
    a.ldr_i('r0', 'r4', 0x58); a.mov('r1', 2); a.alu('tst', 'r0', 'r1'); a.bfar('ne', 'fim')
    a.cmpi('r5', FIM); a.bfar('hs', 'fim')
    a.mov('r0', 0); a.mov('r1', 0x50); a.strh_r('r0', 'r4', 'r1')                                   # parado
    a.cmpi('r5', 16); a.bc('hs', 'cai'); a.mov('r1', 0x52); a.strh_r('r0', 'r4', 'r1')               # no ar: segura um pouco
    a.label('cai')
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r4', 'r0'); a.ldr_lit('r1', PASSO); a.alu('mul', 'r0', 'r1')
    a.ldr_lit('r1', POSES + 4 * 52); a.add_r('r1', 'r1', 'r0')
    a.ldr_lit('r0', ANIM | vcorpo << 16); a.str_i('r0', 'r1', 0); a.ldr_lit('r0', ANIM | vprep << 16); a.str_i('r0', 'r1', 4)
    a.mov('r0', 53); a.cmpi('r5', TIRO); a.bc('lo', 'pose'); a.mov('r0', 52)
    a.label('pose')
    a.mov('r1', 0xD4); a.strh_r('r0', 'r4', 'r1')
    a.addi('r5', 1); a.strh_i('r5', 'r4', 4)
    a.cmpi('r5', TIRO + 1); a.bfar('ne', 'sai')
    # --- sem a coroa: nada de raio; o inimigo comum mais perto na tela (busca do guia.py) fica preso em raios roxos (mao.raios) ---
    a.mov('r0', 0); a.push(['r0'])
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r4', 'r0'); a.ldr_lit('r1', COROA); a.ldrb_r('r0', 'r1', 'r0'); a.cmpi('r0', 0); a.bc('ne', 'raio')
    a.movh('r0', 'r4'); a.ldr_lit('r3', acha | 1); a.bl('callr3'); a.pop(['r1']); a.mov('r1', 0x56); a.ldrb_r('r1', 'r4', 'r1'); a.lsl('r1', 'r1', 5); a.ldr_lit('r2', mao.RAIOS + mao.F_NOVO); a.add_r('r1', 'r1', 'r2'); a.str_i('r0', 'r1', 0); a.b('sai')
    # --- raio ---
    a.label('raio')
    a.movh('r0', 'r4'); a.ldr_lit('r3', LASER | 1); a.bl('callr3')
    a.ldr_lit('r0', NUM_TASKS); a.ldrb_i('r0', 'r0', 0); a.subi('r0', 1); a.lsl('r0', 'r0', 2)      # a tarefa que acabou de nascer
    a.ldr_lit('r1', TASK_PTRS); a.add_r('r0', 'r0', 'r1'); a.ldr_i('r0', 'r0', 0)
    a.ldrh_i('r1', 'r0', 6); a.ldrh_i('r0', 'r0', 0x12); a.mov('r2', 0x10); a.alu('tst', 'r0', 'r2'); a.bc('ne', 'ewram')
    a.mov('r0', 3); a.b('soma')
    a.label('ewram'); a.lsl('r1', 'r1', 2); a.mov('r0', 2)
    a.label('soma'); a.lsl('r0', 'r0', 24); a.add_r('r5', 'r0', 'r1')
    a.pop(['r2'])                                                                                  # r2 = alvo do "puft"
    a.ldrb_i('r0', 'r5', 0); a.cmpi('r0', 2); a.bfar('ne', 'sai')
    a.push(['r2'])
    a.ldr_i('r0', 'r5', 0x70); a.alu('cmp', 'r0', 'r4'); a.bc('eq', 'emeu'); a.pop(['r2']); a.b('sai')
    a.label('emeu')
    a.mov('r0', PODER); a.mov('r1', 0x63); a.strb_r('r0', 'r5', 'r1')
    a.ldr_lit('r0', 0x20000407); a.str_i('r0', 'r5', 0x68)                                          # elétrico, força máxima (7)
    a.movh('r1', 'r5'); a.addi('r1', 0x78); a.mov('r0', 0); a.str_i('r0', 'r1', 12)                                                                        # nem a regra "sem a habilidade Laser, some"
    a.ldr_lit('r0', 'varre'); a.str_i('r0', 'r1', 0)                                                # no lugar da troca de desenho do laser
    a.ldr_lit('r0', 'acerta'); a.str_i('r0', 'r1', 4)                                               # quebrou bloco: segue em frente
    a.ldr_lit('r0', 'bate'); a.str_i('r0', 'r1', 8)                                                 # bateu na parede: some (sem ricochete)
    a.ldr_i('r0', 'r5', 8); a.mov('r1', 4); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r5', 8)         # animação repete
    a.ldr_lit('r0', ANIM); a.strh_i('r0', 'r5', 0x1C)
    a.movh('r1', 'r5'); a.addi('r1', 0x20); a.mov('r0', vraio); a.strb_i('r0', 'r1', 0xA); a.mov('r0', 0xFF); a.strb_i('r0', 'r1', 0xB)
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r4', 'r0'); a.addi('r0', 4); a.strb_i('r0', 'r1', 0xF)        # cores da coroa
    a.pop(['r2']); a.cmpi('r2', 0); a.bfar('eq', 'sai')
    for d in (0x40, 0x44): a.ldr_i('r0', 'r2', d); a.str_i('r0', 'r5', d); a.str_i('r0', 'r5', d + 8)
    a.mov('r0', 0); a.str_i('r0', 'r5', 0x50); a.mov('r0', 1); a.mov('r1', 0x8A); a.strb_r('r0', 'r5', 'r1')
    a.ldr_i('r0', 'r5', 8); a.lsl('r0', 'r0', 1); a.lsr('r0', 'r0', 1); a.ldr_lit('r1', 0x500); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r5', 8)   # invisível, sem tocar em parede nem bloco
    a.ldr_lit('r0', 0x1FE); a.ldr_lit('r3', TOCA | 1); a.bl('callr3')
    a.b('sai')
    a.label('fim')
    a.ldr_i('r0', 'r4', 8); a.mov('r1', 0x60); a.ldr_lit('r3', PARADO | 1); a.alu('tst', 'r0', 'r1'); a.bc('eq', 'volta'); a.ldr_lit('r3', NO_AR | 1)
    a.label('volta'); a.movh('r0', 'r4'); a.bl('callr3')
    a.label('sai')
    a.pop(['r4', 'r5']); a.pop(['r0']); a.bx('r0')
    a.label('callr3'); a.bx('r3')
    a.pool()
    # --- bateu (r0 = raio): igual ao laser numa parede ---
    a.label('bate')
    a.mov('r1', 0x88); a.ldrb_r('r1', 'r0', 'r1'); a.cmpi('r1', 0); a.bc('ne', 'segue')              # era a pedra que acabou de sumir
    a.movh('r1', 'r0'); a.addi('r1', 0x57); a.ldrb_i('r1', 'r1', 0); a.lsl('r1', 'r1', 2); a.ldr_lit('r2', ATRIB); a.add_r('r1', 'r1', 'r2')
    a.ldr_i('r1', 'r1', 0); a.ldr_lit('r2', 0x1040); a.alu('tst', 'r1', 'r2'); a.bc('ne', 'segue')    # bloco: ele quebra neste mesmo quadro
    a.ldr_i('r1', 'r0', 8); a.ldr_lit('r2', 0x40800); a.alu('orr', 'r1', 'r2'); a.str_i('r1', 'r0', 8)
    a.label('segue'); a.mov('r0', 0); a.bx('lr')
    # --- acertou (r0 = raio): 0x40000 = bicho ou parede, acaba como o laser; só 0x80000 = bloco quebrado, continua ---
    a.label('acerta')
    a.ldr_i('r1', 'r0', 8); a.mov('r2', 0x88); a.ldrb_r('r2', 'r0', 'r2'); a.cmpi('r2', 0); a.bc('ne', 'passa')
    a.ldr_lit('r2', 0x40000); a.alu('tst', 'r1', 'r2'); a.bc('ne', 'acaba')
    a.label('passa'); a.ldr_lit('r2', 0xC0000); a.alu('bic', 'r1', 'r2'); a.str_i('r1', 'r0', 8); a.mov('r0', 0); a.bx('lr')
    a.label('acaba'); a.ldr_lit('r3', ACERTOU | 1); a.bx('r3')
    a.pool()
    # --- bloco: r2 = atributos do bloco, r6 = golpe ---
    a.label('bloco')
    a.movh('r0', 'r6'); a.addi('r0', 0x63); a.ldrb_i('r0', 'r0', 0); a.cmpi('r0', PODER); a.bc('eq', 'tudo')
    a.movh('r0', 'r2'); a.mov('r4', 0x80); a.lsl('r4', 'r4', 5); a.alu('and_', 'r0', 'r4'); a.ldr_lit('r3', BLOCO_ORIG | 1); a.bx('r3')
    a.label('tudo')
    a.ldr_lit('r0', 0x1040); a.ldr_lit('r3', BLOCO_QUEBRA | 1); a.alu('tst', 'r0', 'r2'); a.bc('ne', 'vai'); a.ldr_lit('r3', BLOCO_NAO | 1)
    a.label('vai'); a.bx('r3')
    a.pool()
    # --- parede de interruptor (r0 = objeto) ---
    a.label('parede')
    a.push(['r0'], lr=True)
    a.ldr_i('r1', 'r0', 0x40); a.lsr('r1', 'r1', 12); a.ldr_i('r2', 'r0', 0x44); a.lsr('r2', 'r2', 12)
    a.addi('r0', 0x56); a.ldrb_i('r0', 'r0', 0); a.ldr_lit('r3', GETCOL | 1); a.bl('chama3')
    a.lsl('r1', 'r0', 24); a.lsr('r1', 'r1', 24); a.pop(['r0']); a.pop(['r2']); a.movh('lr', 'r2')
    a.cmpi('r1', 0xF2); a.bc('ne', 'nada'); a.ldr_lit('r3', PAREDE | 1); a.bx('r3')
    a.label('nada'); a.bx('lr')
    a.pool()
    varre(a)
    # --- dano: r2 = &vida - 0x80, [sp] = golpe, [sp + 4] = dano ---
    a.label('dano')
    a.addi('r2', 0x80); a.h(0x9801); a.lsl('r1', 'r0', 24); a.h(0x1609)          # ldr r0,[sp,#4]; asr r1,r1,#24
    a.ldrh_i('r0', 'r2', 0); a.cmpi('r1', 0); a.bc('le', 'tira')
    a.h(0x9B00); a.addi('r3', 0x60); a.ldrb_i('r3', 'r3', 3); a.cmpi('r3', PODER); a.bc('ne', 'tira')   # ldr r3,[sp]
    a.movh('r0', 'r1')
    a.label('tira')
    a.sub_r('r0', 'r0', 'r1'); a.strh_i('r0', 'r2', 0); a.ldr_lit('r3', VOLTA | 1); a.bx('r3')
    a.pool()
    a.lits = []
    for i, it in enumerate(a.items):                                            # literal 'bate' -> endereço
        if it[0] == 'word' and it[1] in ('bate', 'acerta', 'varre'): a.items[i] = ('word', a.labels[it[1]] | 1)
    b = a.build()
    assert len(b) <= LIMITE - CODIGO, hex(len(b))
    return b, a.labels


def patches(vcorpo, vraio, vprep, vmao):
    g, og = guia.monta(QUADROS)
    b, onde = codigo(vcorpo, vraio, vprep, og['acha'])
    m = mao.monta(vmao, og, onde)
    assert len(g) <= guia.LIMITE - guia.CODIGO, hex(len(g))
    return [(CODIGO - 0x08000000, b), (SITIO - 0x08000000, struct.pack('<HHI', 0x4900, 0x4708, onde['dano'] | 1)),
            (BLOCO - 0x08000000, struct.pack('<HHI', 0x4800, 0x4700, onde['bloco'] | 1)), (PAREDE_LIT - 0x08000000, struct.pack('<I', onde['parede'] | 1)),
            (guia.CODIGO - 0x08000000, g), (guia.TIPO - 0x08000000, guia.tipos()), (mao.CODIGO - 0x08000000, m)]
