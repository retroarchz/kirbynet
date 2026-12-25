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

# braço direito esticado com o dedo, por cima do Kirby parado (animação 0, quadro 0); espaço = deixa como está
BRACO = {7: (15, '11111111'),
         8: (13, '33333333331111'),
         9: (13, '333333333333331'),
         10: (13, '44444444441111'),
         11: (15, '11111111')}


def corpo():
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
    return g


def raio():
    """64x8: raio roxo com miolo branco, cabeça à direita (cores da coroa: F branco, 9 a E do claro ao escuro)"""
    g = [[0] * 64 for _ in range(8)]
    for x in range(64):
        t = x / 63
        h = .4 + 3.3 * min(1, t * 1.35) ** .8
        if x > 58: h *= (1 - ((x - 58) / 6) ** 2) ** .5
        for y in range(8):
            d = abs(y - 3.5) / h if h > .3 else 9
            if d > 1: continue
            tons = (15, 9, 11, 12, 13, 14)
            k = d * 4.2 + (1 - t) * 2.2 + (.8 if (x * 5 + y * 3) % 11 == 0 and t < .7 else 0)
            g[y][x] = tons[min(5, int(k))]
    return g


def blocos(g):
    return b''.join(bytes(g[by + y][bx + x] | g[by + y][bx + x + 1] << 4 for y in range(8) for x in range(0, 8, 2))
                    for by in range(0, len(g), 8) for bx in range(0, len(g[0]), 8))


def desenhos():
    r = raio()      # duas metades de 32x8: os blocos de cada uma ficam seguidos
    return blocos(corpo()) + blocos([l[:32] for l in r]) + blocos([l[32:] for l in r])


def variantes(bloco, quadro):
    """bloco = número do 1º bloco de desenhos(); quadro(oams, w, h, ox, oy) cria um quadro. -> [corpo, raio]"""
    c = quadro([(0, 0x8000, 0)], 32, 32, 13, 19)
    curto = quadro([(0x4000, 0x4000, 4)], 32, 8, 0, 4)
    longo = quadro([(0x4000, 0x4000, 0), (0x4000, 0x4000 | 32, 4)], 64, 8, 32, 4)
    um = struct.pack('<iiI', -1, bloco, 16) + struct.pack('<iii', 4, c, -4)
    dois = struct.pack('<iiI', -1, bloco + 16, 8) + struct.pack('<iiiii', 3, curto, 4, longo, -4)
    return [um, dois]


def gatilho(a):
    # r4 = kirby, r5 = jogador (0..3); r0..r3 livres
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


def codigo(vcorpo, vraio):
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
    a.ldr_lit('r0', ANIM | vcorpo << 16); a.str_i('r0', 'r1', 0); a.ldr_lit('r0', 6 | 2 << 16); a.str_i('r0', 'r1', 4)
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


def patches(vcorpo, vraio):
    b, dano = codigo(vcorpo, vraio)
    return [(CODIGO - 0x08000000, b), (SITIO - 0x08000000, struct.pack('<HHI', 0x4900, 0x4708, dano | 1))]
