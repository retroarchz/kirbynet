"""Coroa do Burning de enfeite no Kirby preto (tinta 5): só o desenho, a habilidade continua NORMAL (aspira, enche a
boca, estufa). O jogo escolhe o chapéu em sub_0803F790; o ramo "habilidade NORMAL" (0x0803FA46) desvia para CODIGO,
que põe a animação da coroa pela pose e liga kirby->unkE0 (+0xE0, "chapéu sem habilidade": recurso do jogo que nunca é
usado), que faz sub_0803F46C e as trocas de sala desenharem o chapéu. unkE0: 4 * nvar = boca vazia, + 1 = boca cheia.
As poses que o Burning nunca faz (engolir, cuspir, aspirar forte, cansado, boca cheia, cambalhota do dano) usam
variantes novas da animação 0x157, com a coroa posta quadro a quadro (POS)."""
import struct
from thumb import Asm

SITIO, VOLTA = 0x0803FA46, 0x0803FA88
CODIGO = 0x08F44100
PALETA = CODIGO + 0x1CC       # cores da coroa preta ((endereço - PALETTE) múltiplo de 0x20)
TABS = CODIGO + 0x200         # 2 x 185 x {u16 animação, u8 variante, u8 0}
DADOS = TABS + 2 * 185 * 4
LIMITE = 0x08F4A000
ANIM_STEP, SALVA_PAL = 0x08155128, 0x0803D280      # passo da animação (carrega a paleta); copia a paleta para a reserva
MAINFLAGS, RESERVA = 0x03002440, 0x02022320        # 0x20000 = paleta de objetos sendo transformada (sala escura, clarão)
MKF, COR, PRETO = 0x0203F9F4, 0xDF, 5
ANIM, BURNING, NORMAL, CHEIA = 0x157, 3, 0x0834C5D4, 0x0834C8B8
PALS = 0x0834C5D0             # gUnk_0834C5D0: animação de onde sai a paleta do chapéu sem habilidade (nunca usada)

# platina com chama roxa. A chama é um degradê da borda (14) ao centro (8): manter a ordem do escuro para o claro, senão
# vira chuvisco (era o defeito das cores anteriores). 7/6/5 = metal escuro, médio e claro; 4 = sombra
CORES = {4: '282840', 5: 'F8F8FF', 6: 'B0B8D8', 7: '585C88', 8: 'FFFFFF', 9: 'F8E8FF', 10: 'E8D0FF', 11: 'D898FF', 12: 'B050F8',
         13: '8820E0', 14: '5008A0'}
# Poses de aspirar: o vento (animação 0x14, sub_08088AC8) carrega 11 blocos em VRAM +0x200, onde fica o chapéu. Nelas a
# coroa (no máximo 4 blocos) vai para +0x380; nas outras fica em +0x200
VENTO = (26, 27, 29, 106, 107)

# coroas: (animação, quadro) do Burning. p frente, t inclinada, c vista de baixo, b costas
COROAS = {'p': (0x157, 0), 't': (0x15A, 7), 'c': (0x144, 3), 'b': (0x141, 3)}
# coroa nossa para aspirar (16x16, um número de cor por pixel): a faixa é um arco que abraça o alto da cabeça, com as pontas,
# a joia e a chama subindo, sem nada caindo para trás (o usuário não quis o "rabo de cavalo"). i, j, k = a chama tremendo
DESENHOS = {
    'i': '''
................
................
................
........1.......
.......1E1......
..1....1DE1..1..
.151..1DCDE1151.
.1551DCB8BCD1551
.15651DB8BD15651
1556651DBD156651
1566755111557661
1711777666777171
171..1117111.171
11.....111....11
................
................''',
    'j': '''
................
.....11.........
......1E1.......
......1DE1......
......1DDE1.....
..1..1EDCD1..1..
.151.1DCBCD1151.
.1551DCB8BCD1551
.15651DB8BD15651
1556651DBD156651
1566755111557661
1711777666777171
171..1117111.171
11.....111....11
................
................''',
    'k': '''
................
.......1........
.......1E1......
......1EDE1.....
.....1EDCD1.....
..1..1DCBD1..1..
.151.1DCBCE1151.
.1551DCB8BCD1551
.15651DB8BD15651
1556651DBD156651
1566755111557661
1711777666777171
171..1117111.171
11.....111....11
................
................''',
}
DES = 0x08F47A00          # onde ficam (os blocos são contados a partir de TILES4)
# (animação do corpo, quadro) -> (coroa, dx, dy)
POS = {
    # aspirar (aqui dx, dy = canto do desenho na tela de am.py): o rosto sobe para o topo da cabeça e a coroa escorrega para trás, sem tapar olhos nem boca
    (6, 0): ('p', 0, 0), (6, 1): ('p', 0, 1), (6, 2): ('i', 39, 53), (6, 3): ('j', 39, 51), (6, 4): ('k', 39, 51), (6, 5): ('i', 39, 51),
    (6, 17): ('i', 39, 50), (6, 18): ('j', 39, 48), (6, 19): ('k', 39, 46), (6, 22): ('j', 39, 49), (6, 25): ('j', 39, 49), (6, 26): ('k', 39, 48), (6, 27): ('j', 39, 49), (6, 28): ('k', 39, 48),
    (6, 11): ('p', 0, 3), (6, 12): ('p', -1, 7), (6, 13): ('p', 0, 6), (6, 14): ('p', 0, -5), (6, 15): ('p', 0, 4),
    (6, 16): ('p', 0, 3), (6, 20): ('p', 2, -5), (6, 21): ('p', 3, -6), (6, 23): ('p', 0, -3),
    (6, 24): ('p', 0, -2),
    (6, 29): ('p', 0, 4), (6, 30): ('p', 0, 6), (6, 31): ('p', 0, 3), (6, 32): ('p', 0, 2),
    (6, 6): ('p', 2, -3), (6, 7): ('p', 2, -2), (6, 8): ('p', 2, -2), (6, 9): ('p', 1, -4), (6, 10): ('p', 2, -3),
    (0x61, 0): ('p', 0, 1), (0x61, 1): ('p', 0, 1), (0x61, 2): ('p', -2, -4), (0x61, 3): ('p', 0, -4),
    (0x61, 4): ('p', 0, -4), (0x61, 5): ('p', 2, -4),
    (0xE, 0): ('p', 1, -3), (0xE, 1): ('p', 1, -2), (0xE, 2): ('p', -5, -2), (0xE, 3): ('p', 0, -2), (0xE, 4): ('p', -6, -2),
    (0xE, 5): ('p', 0, -2), (0x21, 2): ('p', 0, -2), (0x21, 0): ('b', 0, -4), (0xE, 6): ('b', 0, -4), (0x37, 0): ('p', -2, -6),
    (0xD, 0): ('p', 4, -3), (0xD, 1): ('p', 4, -2), (0xD, 2): ('p', 4, -1), (0xD, 3): ('p', 3, -2), (0xD, 4): ('p', 2, -4),
    (0xD, 5): ('p', 1, -5), (0xD, 6): ('p', 2, -4), (0xD, 7): ('p', 2, -3), (0xD, 8): ('p', 3, -2), (0xD, 9): ('p', 4, -1),
    (0xD, 10): ('p', 4, -2), (0xD, 11): ('p', 4, -2), (0xD, 12): ('p', 4, -3), (0xD, 13): ('p', 4, -3), (0xD, 14): ('p', 4, -3),
    (0xD, 15): ('p', 4, -2),
    (0xC, 0): ('p', 3, -4), (0xC, 1): ('p', 2, -5), (0xC, 2): ('p', 2, -2), (0xC, 3): ('p', 2, -2), (0xC, 4): ('p', 3, -4),
    (0xC, 5): ('p', 2, -5), (0xC, 6): ('p', 2, -3), (0xC, 7): ('p', 2, 1),
    (0xA, 9): ('t', 1, -4), (0xA, 10): ('t', 0, -5), (0xA, 11): ('t', 2, -5),
    (0x2C, 16): ('t', 2, -5), (0x2C, 17): ('t', 2, -5), (0x2C, 18): ('t', 1, -4), (0x2C, 19): ('t', 1, -4)}
# escada: variante da coroa 0x150 (chifres em chama) em cada quadro do corpo (animação 9)
ESCADA = {0: 4, 1: 6, 2: 8, 3: 10, 4: 3, 5: 5, 6: 7, 7: 9, 8: 11, 9: 2, 10: 12, 11: 13, 12: 14}
TOMBO = (0, 1, 2, 1, 5, 6, 5, 0, 1, 2, 1, 0, 5, 6, 5)       # cambalhota do dano (animação 0xB) = quadro da 0x2C/0x167
POR_QUADRO = (26, 27, 28, 29, 30, 31, 37, 38, 43, 45, 46, 55, 103, 106, 107, 122)        # poses de boca vazia com variante nova
SEM_COROA = (54, 104, 105) + tuple(range(56, 74)) + tuple(range(108, 122))   # golpes de habilidade e óculos
# poses do Kirby de boca cheia (sub_0806E4EC, flags & 0x80): pose -> posição na lista CHEIA
MAPA_CHEIA = [(0, 0), (2, 1), (4, 2), (6, 3), (8, 4), (10, 5), (48, 6), (49, 6), (50, 6), (51, 7), (11, 8), (12, 9), (25, 10),
              (15, 11), (16, 12), (17, 13), (18, 14), (19, 15), (20, 16), (41, 17), (39, 18), (47, 19)]


def patches():
    import am, aponta, mao
    from am import R, ROM, u16, u32, script, ANIMS, ATTRS, OAMDATA
    tab = lambda p: [(u16(R(p) + 4 * i), ROM[R(p) + 4 * i + 2]) for i in range(185)]
    normal, burning = tab(NORMAL), tab(u32(R(0x08D60FDC) + 4 * BURNING))
    lista = lambda i: (u16(R(CHEIA) + 4 * i), ROM[R(CHEIA) + 4 * i + 2])
    nvar = len(am.variants(ANIM))
    usados = 1 + max(c[2] for v in range(nvar) for c in script(ANIM, v) if c[0] == 'show')
    aba, oba = R(u32(R(ATTRS) + 4 * ANIM)), R(u32(R(OAMDATA) + 4 * ANIM))
    attrs = bytearray(ROM[aba:aba + 12 * usados])
    noam = max(am.frame_attr(ANIM, f)['oam'] + am.frame_attr(ANIM, f)['n'] for f in range(usados))
    oam = bytearray(ROM[oba:oba + 6 * noam])
    quadros, feitas = {}, {}
    cores = list(am.palette(107))
    for i, h in CORES.items(): cores[i] = sum((int(h[k:k + 2], 16) >> 3) << d for k, d in ((0, 0), (2, 5), (4, 10)))
    pal = (PALETA - am.PALETTE) // 0x20
    assert (PALETA - am.PALETTE) % 0x20 == 0 and PALETA + 0x20 <= TABS
    # a 1ª variante nova (nvar) só carrega a paleta: usada por codigo() e, como unkE0 / 4, pela troca de sala do jogo
    variantes = [struct.pack('<iiHH', -2, pal, 16, 0) + struct.pack('<iiIiii', -1, 20321, 4, 4, 0, -4)]

    des = (DES - am.TILES4 + 31) // 32
    desenhos = b''
    for d in DESENHOS.values():
        desenhos += aponta.blocos([[int(c.replace('.', '0'), 16) for c in l] for l in d.split()])
    nossos = len(desenhos) // 32; desenhos += aponta.desenhos()

    def blocos(anim, f):
        for v in range(len(am.variants(anim))):
            t = None
            for c in script(anim, v):
                if c[0] == 'tiles': t = (c[1], c[2])
                elif c[0] == 'show' and c[2] == f: return t
        raise KeyError((anim, f))

    def quadro(anim, f, dx, dy):
        k = (anim, f, dx, dy)
        if k not in quadros:
            a = am.frame_attr(anim, f)
            assert f < 1 << 28 and (dx == dy == 0 or not a['hflip'] and not a['vflip'])
            o = R(u32(R(OAMDATA) + 4 * anim)) + 6 * a['oam']
            quadros[k] = len(attrs) // 12
            attrs.extend(struct.pack('<HHHHhh', len(oam) // 6 | a['hflip'] << 14 | a['vflip'] << 15, a['n'], a['w'], a['h'], a['ox'] - dx, a['oy'] - dy))
            oam.extend(ROM[o:o + 6 * a['n']])
        return quadros[k]

    def variante(corpo):                      # mesma linha do tempo do corpo -> variante nova da 0x157
        if corpo in feitas: return feitas[corpo]
        b, ult = bytearray(struct.pack('<iiHH', -2, pal, 16, 0)), None
        for c in script(*corpo):
            if c[0] != 'show': continue
            if corpo[0] == 9:                 # escada: a chama segue mexendo enquanto o corpo fica no mesmo quadro
                cs, t, resto = script(0x150, ESCADA[c[2]]), None, c[1]
                while resto > 0:
                    for d in cs:
                        if d[0] == 'tiles': t = (d[1], d[2])
                        elif d[0] == 'show' and resto > 0:
                            n = min(d[1], resto); resto -= n
                            if t != ult: b += struct.pack('<iiI', -1, *t); ult = t
                            b += struct.pack('<ii', n, quadro(0x150, d[2], 0, 0))
                continue
            if corpo[0] == 0xB: n, dx, dy = (0x167, TOMBO[c[2]]), 0, 0
            else: n, dx, dy = POS[corpo[0], c[2]]; nome = n; n = COROAS.get(n, COROAS['p'])
            t = blocos(*n) if corpo[0] == 0xB or nome in COROAS else (des + 4 * list(DESENHOS).index(nome), 4)
            if t != ult: b += struct.pack('<iiI', -1, *t); ult = t
            if corpo[0] != 0xB and nome in DESENHOS:
                k = (nome, dx, dy)
                if k not in quadros: quadros[k] = novo([(0, 0x4000, 0)], 16, 16, 48 - dx, 72 - dy)
                q = quadros[k]
            else: q = quadro(*n, dx, dy)
            b += struct.pack('<ii', c[1], q)
        b += struct.pack('<i', -4)
        feitas[corpo] = nvar + len(variantes); variantes.append(bytes(b))
        return feitas[corpo]

    def novo(oams, w, h, ox, oy):             # quadro com desenho nosso (Kirby apontando e o raio)
        attrs.extend(struct.pack('<HHHHhh', len(oam) // 6, len(oams), w, h, ox, oy))
        for o in oams: oam.extend(struct.pack('<HHH', *o))
        return len(attrs) // 12 - 1

    vazia = [(0, 0) if i in SEM_COROA or i > 122 else burning[i] for i in range(185)]
    for p in POR_QUADRO: vazia[p] = (ANIM, variante(normal[p]))
    cheia = list(vazia)
    for p, k in MAPA_CHEIA: cheia[p] = (ANIM, variante(lista(k)))
    for p in range(74, 90): cheia[p] = (ANIM, variante((0x2C, {76: 17, 81: 17, 82: 17, 83: 17, 88: 18, 85: 19, 89: 20}.get(p, 16))))

    dedo = nvar + len(variantes); variantes.extend(aponta.variantes(des + nossos, novo, pal))
    vazia[52], vazia[53] = (ANIM, dedo + 3), (ANIM, dedo + 2)      # apontando: coroa de parado e a luva, num desenho só
    cheia[52] = cheia[53] = (0, 0)
    # soltar o ar do voo (pose 36): corpo soprando (aponta.SOPRO, posto pelo gatilho) e a coroa oficial de voar e de cair
    b = struct.pack('<iiHH', -2, pal, 16, 0)
    for n, (a, v) in zip(aponta.TEMPO_SOPRO, ((0x147, 1), (0x14A, 2))):
        f = next(c[2] for c in script(a, v) if c[0] == 'show')
        b += struct.pack('<iiI', -1, *blocos(a, f)) + struct.pack('<ii', n, quadro(a, f, 0, 0))
    assert dedo + 5 == aponta.VSOPRO, dedo + 5
    vazia[36] = (ANIM, nvar + len(variantes)); variantes.append(b + struct.pack('<i', -4))
    vmao = nvar + len(variantes); vs, (at_mao, blocos_mao) = mao.variantes(novo, am.TILES4); variantes.extend(vs)   # mini Master Hand

    # dados: listas da animação 0x157 (as originais + as novas) no fim da ROM
    n = nvar + len(variantes)
    assert n < 256
    pont, corpo_v = [u32(R(u32(R(ANIMS) + 4 * ANIM)) + 4 * v) for v in range(nvar)], bytearray()
    for b in variantes: pont.append(DADOS + 4 * n + len(corpo_v)); corpo_v += b
    dados = struct.pack('<%dI' % n, *pont) + bytes(corpo_v)
    at_attrs = DADOS + len(dados); dados += bytes(attrs)
    at_oam = DADOS + len(dados); dados += bytes(oam)
    assert at_attrs % 4 == 0 and at_oam % 2 == 0 and DADOS + len(dados) <= DES and am.TILES4 + 32 * des + len(desenhos) <= LIMITE
    for p in VENTO:
        for a, v in (vazia[p], cheia[p]):
            cs = script(a, v) if v < nvar else None
            b = variantes[v - nvar] if cs is None else None
            n = max(c[2] for c in cs if c[0] == 'tiles') if cs else max(struct.unpack_from('<I', b, k + 8)[0] for k in range(0, len(b) - 8, 4) if b[k:k + 4] == b'\xff' * 4)
            assert n <= 4, (p, n)
    tabs = b''.join(struct.pack('<HBB', a, v, 0) for t in (vazia, cheia) for a, v in t)
    cod, z = codigo(cores, nvar), lambda p: p - 0x08000000
    assert len(cod) <= PALETA - CODIGO, hex(len(cod))
    sitio = struct.pack('<HHHI', 0x4900 | 1, 0x4708, 0x46C0, CODIGO | 1)      # ldr r1, =CODIGO; bx r1
    return [(z(SITIO), sitio), (z(PALS), struct.pack('<HH', ANIM, ANIM)), (z(CODIGO), cod), (z(PALETA), struct.pack('<16H', *cores)), (z(TABS), tabs + dados), (z(am.TILES4) + 32 * des, desenhos),
            (z(ANIMS) + 4 * ANIM, struct.pack('<I', DADOS)), (z(ATTRS) + 4 * ANIM, struct.pack('<I', at_attrs)),
            (z(OAMDATA) + 4 * ANIM, struct.pack('<I', at_oam))] + aponta.patches(dedo, dedo + 1, dedo + 4, vmao) + [(z(at_mao), blocos_mao)]


def lugar_normal(a):
    # em build.hook (todo quadro, depois do desenho; r4 = kirby, r5 = jogador): fora das poses de aspirar o chapéu volta
    # para +0x200, mesmo se o ramo NORMAL não rodou (caiu na água aspirando, copiou habilidade)
    a.mov('r0', 0xD4); a.ldrh_r('r0', 'r4', 'r0')
    for p in VENTO: a.cmpi('r0', p); a.bc('eq', 'lugarok')
    a.lsl('r1', 'r5', 11); a.ldr_lit('r0', 0x06010200); a.add_r('r1', 'r1', 'r0'); a.mov('r0', 0xA4); a.add_r('r0', 'r0', 'r4')
    a.str_i('r1', 'r0', 0)
    a.label('lugarok')


def codigo(cores, nvar):
    # r4 = &animationIndex, r6 = sprite do chapéu, ip = kirby; volta em VOLTA com r0 = variante (r0..r3 e r5 livres)
    a = Asm(CODIGO)
    a.movh('r2', 'r12'); a.mov('r3', 0)
    a.mov('r0', COR); a.ldrb_r('r0', 'r2', 'r0'); a.cmpi('r0', PRETO); a.bc('ne', 'grava')
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r2', 'r0'); a.ldr_lit('r1', MKF); a.ldrb_r('r0', 'r1', 'r0')
    a.cmpi('r0', 0); a.bc('ne', 'grava')                       # Meta Knight
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r2', 'r0'); a.ldr_lit('r1', 0x0203FFEC); a.ldrb_r('r0', 'r1', 'r0')
    a.cmpi('r0', 0); a.bc('ne', 'ligada')                      # tecla 1 (aponta.COROA) desligada: só a luva, se está apontando
    a.ldrh_i('r0', 'r4', 0); a.subi('r0', 52); a.cmpi('r0', 1); a.bc('hi', 'grava')
    a.label('ligada')
    a.mov('r3', 4 * nvar); a.ldr_i('r0', 'r2', 8); a.mov('r1', 0x80); a.alu('tst', 'r0', 'r1'); a.bc('eq', 'grava')
    a.mov('r3', 4 * nvar + 1)
    a.label('grava')
    a.mov('r0', 0xE0); a.strb_r('r3', 'r2', 'r0')
    a.mov('r0', 0); a.cmpi('r3', 0); a.bc('eq', 'fim')
    a.ldr_lit('r1', TABS); a.cmpi('r3', 4 * nvar); a.bc('eq', 'tab')
    a.ldr_lit('r1', TABS + 185 * 4)
    a.label('tab')
    a.ldrh_i('r0', 'r4', 0); a.lsl('r0', 'r0', 2); a.add_r('r1', 'r1', 'r0')
    a.ldrh_i('r3', 'r1', 0); a.ldrb_i('r5', 'r1', 2)
    a.cmpi('r3', 0); a.bc('eq', 'pronto')
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r2', 'r0'); a.ldr_lit('r1', 0x0203FFEC); a.ldrb_r('r0', 'r1', 'r0'); a.cmpi('r0', 0); a.bc('ne', 'comcoroa'); a.addi('r5', 4)   # +4 = as mesmas, só com a luva
    a.label('comcoroa')
    # cores da coroa na fileira 4 + jogador: o jogo só as carrega ao trocar de sala; confere e recarrega se for preciso
    a.ldr_lit('r0', MAINFLAGS); a.ldr_i('r0', 'r0', 0); a.ldr_lit('r1', 0x20000); a.alu('tst', 'r0', 'r1'); a.bc('eq', 'confere')
    a.ldrh_i('r0', 'r6', 0xC); a.ldr_lit('r1', 0x141); a.sub_r('r0', 'r0', 'r1'); a.cmpi('r0', 0x170 - 0x141); a.bc('hi', 'carrega')
    a.b('pronto')                                              # com a paleta transformada: só quando a coroa aparece
    a.label('confere')
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r2', 'r0'); a.addi('r0', 4); a.lsl('r0', 'r0', 5)
    a.ldr_lit('r1', RESERVA); a.add_r('r1', 'r1', 'r0')
    a.ldrh_i('r0', 'r1', 2 * 5); a.ldr_lit('r2', cores[5]); a.alu('cmp', 'r0', 'r2'); a.bc('ne', 'carrega')
    a.ldrh_i('r0', 'r1', 2 * 13); a.ldr_lit('r2', cores[13]); a.alu('cmp', 'r0', 'r2'); a.bc('eq', 'pronto')
    a.label('carrega')
    a.movh('r2', 'r12'); a.push(['r2', 'r3', 'r4'], lr=True); a.h(0xB080 | 0x28 // 4)      # sub sp, #0x28: struct Sprite
    a.movh('r4', 'r13'); a.mov('r0', 0x56); a.ldrb_r('r0', 'r2', 'r0'); a.addi('r0', 4); a.strb_i('r0', 'r4', 0x1F)
    a.mov('r0', 6); a.lsl('r0', 'r0', 24); a.str_i('r0', 'r4', 0)
    a.mov('r0', 0); a.str_i('r0', 'r4', 0x10); a.str_i('r0', 'r4', 0x14); a.mov('r0', nvar); a.strb_i('r0', 'r4', 0x1A)
    a.mov('r0', 0xFF); a.strb_i('r0', 'r4', 0x1B); a.mov('r0', 0x10); a.strb_i('r0', 'r4', 0x1C)
    a.ldr_lit('r0', ANIM); a.strh_i('r0', 'r4', 0xC); a.mov('r0', 8); a.lsl('r0', 'r0', 16); a.str_i('r0', 'r4', 8)
    a.movh('r0', 'r4'); a.ldr_lit('r3', ANIM_STEP | 1); a.bl('callr3')
    a.ldrb_i('r0', 'r4', 0x1F); a.lsl('r0', 'r0', 4); a.mov('r1', 0x10); a.ldr_lit('r3', SALVA_PAL | 1); a.bl('callr3')
    a.addsp(0x28); a.pop(['r2', 'r3', 'r4']); a.pop(['r0']); a.movh('r14', 'r0'); a.movh('r12', 'r2')
    a.label('pronto')
    a.movh('r0', 'r5')
    a.label('fim')
    a.strh_i('r3', 'r6', 0xC); a.movh('r5', 'r0')
    a.movh('r2', 'r12'); a.mov('r0', 0x56); a.ldrb_r('r0', 'r2', 'r0'); a.lsl('r0', 'r0', 11)
    a.ldr_lit('r1', 0x06010200); a.add_r('r1', 'r1', 'r0')
    a.cmpi('r3', 0); a.bc('eq', 'lugar'); a.ldrh_i('r0', 'r4', 0)
    for p in VENTO: a.cmpi('r0', p); a.bc('eq', 'vento')
    a.b('lugar')
    a.label('vento'); a.addi('r1', 0xC0); a.addi('r1', 0xC0)
    a.label('lugar')
    a.str_i('r1', 'r6', 0); a.movh('r0', 'r5')
    a.ldr_lit('r1', VOLTA | 1); a.bx('r1')
    a.label('callr3'); a.bx('r3')
    a.pool()
    return a.build()
