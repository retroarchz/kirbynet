"""Kirby preto (tinta 5), sem habilidade: tecla C (botão Especial, DEFKEY do build.py) = aponta o dedo e solta um raio roxo
que derrota com um toque. A tecla já chega por jogador (sozinho e no multiplayer), então nada muda no site.
- gatilho(): em build.hook, no ramo do Kirby normal: apertou agora + pose comum -> kirby->stateFn = estado
- estado: 6 quadros de preparo (pose 53), raio, 20 apontando (pose 52), volta ao normal. As poses 52/53 são das habilidades;
  sem habilidade ninguém usa, então a tabela de poses do jogador (RAM POSES) é escrita na hora
- raio: o tiro da habilidade Laser (sub_0807BCE0) com desenho nosso, sem ricochete, e poder PODER
- dano: em sub_0809AA10 ("vida -= dano"), golpe com poder PODER tira a vida toda. Quem é imune de verdade (dano <= 0:
  braços do Mega Titan...) continua imune
Os desenhos entram como variantes novas da animação 0x157 (coroa.py, que chama variantes())."""
import struct
from thumb import Asm

COR, PRETO, PODER = 0xDF, 5, 100
DEFKEY, ANTES = 0x0203FFB8, 0x0203FFE0      # ANTES: 4 bytes, tecla no quadro anterior
CODIGO, LIMITE = 0x08F47600, 0x08F47A00
POSES, PASSO = 0x02021590, 185 * 4          # gUnk_02021590[jogador][pose] = {u16 animação, u8 variante, u8}
PARADO, NO_AR, LASER = 0x0803FE74, 0x08044EA8, 0x0807BCE0
NUM_TASKS, TASK_PTRS = 0x03002E7C, 0x03002560
SITIO, VOLTA = 0x0809AEE8, 0x0809AEF6
ANIM = 0x157
TIRO, FIM = 6, 26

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


def raio(fase):
    """64x8: relâmpago em ziguezague com ponta de flecha à direita; as duas fases se alternam e ele estala"""
    g = [[0] * 64 for _ in range(8)]
    nos = ((0, 4), (9, 2), (15, 5), (25, 1), (32, 5), (42, 2), (48, 5), (56, 3), (63, 3)) if fase == 0 else \
          ((0, 3), (7, 5), (14, 2), (22, 5), (30, 2), (39, 5), (46, 2), (55, 4), (63, 3))
    for (xa, ya), (xb, yb) in zip(nos, nos[1:]):
        for x in range(xa, xb + 1):
            y = round(ya + (yb - ya) * (x - xa) / (xb - xa))
            for d, c in ((-2, 14), (2, 14), (-1, 12), (1, 12), (0, 8)):
                if abs(d) == 2 and x < 20: continue
                if 0 <= y + d < 8 and (g[y + d][x] == 0 or c < g[y + d][x]): g[y + d][x] = c
    for x in range(54, 64):                       # ponta
        h = (63 - x) * .45
        for y in range(8):
            d = abs(y - 3.5)
            g[y][x] = 8 if d <= h - 1.6 else 12 if d <= h - .7 else 14 if d <= h + .3 else 0
    return g


def blocos(g):
    return b''.join(bytes(g[by + y][bx + x] | g[by + y][bx + x + 1] << 4 for y in range(8) for x in range(0, 8, 2))
                    for by in range(0, len(g), 8) for bx in range(0, len(g[0]), 8))


def desenhos():
    # raio em duas metades de 32x8: os blocos de cada uma ficam seguidos
    return blocos(corpo()) + blocos(corpo(True)) + b''.join(blocos([l[:32] for l in r]) + blocos([l[32:] for l in r]) for r in (raio(0), raio(1))) + \
        b''.join(blocos(g) for g in maos() + sopro())


def variantes(bloco, quadro, pal):
    """bloco = número do 1º bloco de desenhos(); quadro(oams, w, h, ox, oy) cria um quadro; pal = cores da coroa.
    -> [corpo no disparo, raio, coroa + luva no preparo, coroa + luva no disparo, corpo no preparo]"""
    c = [quadro([(0, 0x8000, 0)], 32, 32, 13 + d, 19) for d in range(4)]
    # o tiro nasce no meio do Kirby e anda ~8 pixels por quadro: até passar da mão, só a metade da frente, a partir do dedo
    ponta, curto = quadro([(0x4000, 0x4000, 4)], 32, 8, -16, 8), quadro([(0x4000, 0x4000, 4)], 32, 8, 0, 8)
    longo = quadro([(0x4000, 0x4000, 0), (0x4000, 0x4000 | 32, 4)], 64, 8, 32, 8)
    mao = [quadro([(0, 0x8000, 0)], 32, 32, 8 + d, 24) for d in range(4)]
    ti = lambda b, n: struct.pack('<iiI', -1, bloco + b, n)
    cor = struct.pack('<iiHH', -2, pal, 16, 0)
    fim = struct.pack('<i', -4)
    corpos = lambda b, tempo: ti(b, 16) + b''.join(struct.pack('<ii', n, c[d]) for n, _, d in tempo) + fim
    def coroas(tempo):
        r, ult = cor, None
        for n, k, d in tempo:
            if k != ult: r += ti(48 + 16 * k, 16); ult = k
            r += struct.pack('<ii', n, mao[d])
        return r + fim
    dois = ti(32, 8) + struct.pack('<iiii', 2, ponta, 5, curto) + b''.join(ti(32 + 8 * (k & 1), 8) + struct.pack('<ii', 3, longo) for k in range(20)) + fim
    s, n = quadro([(0, 0x8000, 0)], 32, 32, 16, 18), 48 + 16 * len(CENAS)
    solta = b''.join(ti(n + 16 * k, 16) + struct.pack('<ii', q, s) for k, q in enumerate(TEMPO_SOPRO)) + fim
    return [corpos(0, DISPARO), dois, coroas(PREPARO), coroas(DISPARO), corpos(16, PREPARO), solta]


def gatilho(a):
    # r4 = kirby, r5 = jogador (0..3); r0..r3 livres
    # corpo de soltar o ar: preto sem habilidade usa o nosso; se deixou de ser, volta ao do jogo
    a.ldr_lit('r0', PASSO); a.alu('mul', 'r0', 'r5'); a.ldr_lit('r1', POSES + 4 * 36); a.add_r('r1', 'r1', 'r0')
    a.ldr_lit('r2', ANIM | VSOPRO << 16)
    a.mov('r0', COR); a.ldrb_r('r0', 'r4', 'r0'); a.cmpi('r0', PRETO); a.bc('ne', 'sopro0')
    a.ldr_lit('r0', 0x103); a.ldrb_r('r0', 'r4', 'r0'); a.cmpi('r0', 0); a.bc('ne', 'sopro0')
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


def codigo(vcorpo, vraio, vprep):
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
    # --- raio ---
    a.movh('r0', 'r4'); a.ldr_lit('r3', LASER | 1); a.bl('callr3')
    a.ldr_lit('r0', NUM_TASKS); a.ldrb_i('r0', 'r0', 0); a.subi('r0', 1); a.lsl('r0', 'r0', 2)      # a tarefa que acabou de nascer
    a.ldr_lit('r1', TASK_PTRS); a.add_r('r0', 'r0', 'r1'); a.ldr_i('r0', 'r0', 0)
    a.ldrh_i('r1', 'r0', 6); a.ldrh_i('r0', 'r0', 0x12); a.mov('r2', 0x10); a.alu('tst', 'r0', 'r2'); a.bc('ne', 'ewram')
    a.mov('r0', 3); a.b('soma')
    a.label('ewram'); a.lsl('r1', 'r1', 2); a.mov('r0', 2)
    a.label('soma'); a.lsl('r0', 'r0', 24); a.add_r('r5', 'r0', 'r1')
    a.ldrb_i('r0', 'r5', 0); a.cmpi('r0', 2); a.bfar('ne', 'sai')
    a.ldr_i('r0', 'r5', 0x70); a.alu('cmp', 'r0', 'r4'); a.bfar('ne', 'sai')
    a.mov('r0', PODER); a.mov('r1', 0x63); a.strb_r('r0', 'r5', 'r1')
    a.ldr_lit('r0', 0x20000403); a.str_i('r0', 'r5', 0x68)                                          # elétrico: pega até o Mega Titan
    a.movh('r1', 'r5'); a.addi('r1', 0x78); a.mov('r0', 0); a.str_i('r0', 'r1', 0)                   # sem a troca de desenho do laser
    a.str_i('r0', 'r1', 12)                                                                        # nem a regra "sem a habilidade Laser, some"
    a.ldr_lit('r0', 'bate'); a.str_i('r0', 'r1', 8)                                                 # bateu na parede: some (sem ricochete)
    a.ldr_i('r0', 'r5', 8); a.mov('r1', 4); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r5', 8)         # animação repete
    a.ldr_lit('r0', ANIM); a.strh_i('r0', 'r5', 0x1C)
    a.movh('r1', 'r5'); a.addi('r1', 0x20); a.mov('r0', vraio); a.strb_i('r0', 'r1', 0xA); a.mov('r0', 0xFF); a.strb_i('r0', 'r1', 0xB)
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r4', 'r0'); a.addi('r0', 4); a.strb_i('r0', 'r1', 0xF)        # cores da coroa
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
    a.ldr_i('r1', 'r0', 8); a.ldr_lit('r2', 0x40800); a.alu('orr', 'r1', 'r2'); a.str_i('r1', 'r0', 8); a.mov('r0', 0); a.bx('lr')
    a.pool()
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
        if it[0] == 'word' and it[1] == 'bate': a.items[i] = ('word', a.labels['bate'] | 1)
    b = a.build()
    assert len(b) <= LIMITE - CODIGO, hex(len(b))
    return b, a.labels['dano']


def patches(vcorpo, vraio, vprep):
    b, dano = codigo(vcorpo, vraio, vprep)
    return [(CODIGO - 0x08000000, b), (SITIO - 0x08000000, struct.pack('<HHI', 0x4900, 0x4708, dano | 1))]
