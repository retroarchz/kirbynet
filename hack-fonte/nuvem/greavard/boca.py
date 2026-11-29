# Cara de cão perverso do Greavard (64x64), aplicada DEPOIS de pintar de preto (índices da paleta nova):
# 5 preto, 6/10/11 pelo, 8 branco-lilás (presas), 13 vermelho escuro, 14 vermelho, 4 amarelo e 2/1 roxos da chama.
# estilo: 'aberta' (como no jogo), 'rosnando' (boca aberta escura cheia de presas) ou 'sorriso' (sorriso maldoso fechado).

def _p(o, pts, v):
    for x, y in pts: o[y * 64 + x] = v


def _olho_frente(o):
    # sobrancelha brava descendo para o focinho (ele olha para a esquerda) e olho fino amarelo com brilho roxo
    _p(o, [(22, 26), (21, 26), (20, 27), (19, 27), (18, 28), (17, 28), (16, 29)], 5)
    _p(o, [(19, 28), (20, 28)], 4)
    _p(o, [(21, 28), (21, 27)], 2)
    _p(o, [(18, 29), (19, 29), (20, 29), (21, 29)], 5)


def _frente(o, estilo):
    M = [(x, y) for y in range(32, 43) for x in range(10, 31) if o[y * 64 + x] in (13, 14)]   # vão da boca
    cols = {}
    for x, y in M: cols.setdefault(x, []).append(y)
    if estilo == 'rosnando':
        for x, y in M: o[y * 64 + x] = 13                       # sem língua: tudo vermelho bem escuro
        for x, ys in cols.items():
            if x >= 27: _p(o, [(x, y) for y in ys if y > min(ys)], 5)   # garganta preta lá no fundo
        def presa(x, y0, d, n):                                  # presa triangular: base larga, ponta fina
            for k in range(n):
                _p(o, [(x, y0 + d * k)], 8)
                if k < n - 1: _p(o, [(x + 1, y0 + d * k)], 9)
        for x in (15, 18, 21, 24):                               # de cima, penduradas no beiço
            if x in cols: presa(x, min(cols[x]), 1, 3 if x in (15, 21) else 2)
        for x in (16, 19, 22):                                   # de baixo, para cima
            if x in cols: presa(x, max(cols[x]), -1, 2 if x != 19 else 3)
    else:
        for x, y in M: o[y * 64 + x] = 10 if (x + 2 * y) % 4 else 11   # fecha a boca com pelo
        for x, y in ((14, 35), (14, 36), (13, 37), (13, 38)): o[y * 64 + x] = 5
        linha = [(x, 39) for x in range(14, 19)] + [(19, 38), (20, 38), (21, 37), (22, 37), (23, 36), (24, 36), (25, 35), (26, 34), (27, 33)]
        for i, (x, y) in enumerate(linha):                        # sorriso de orelha a orelha com dentes em zigue-zague
            _p(o, [(x, y)], 5)
            if 15 <= x <= 25:
                _p(o, [(x, y - 1)], 8 if i % 2 == 0 else 5)
                _p(o, [(x, y + 1)], 8 if i % 2 == 1 else 5)
                _p(o, [(x, y - 2)], 11)
                _p(o, [(x, y + 2)], 6)
        _p(o, [(26, 33), (27, 32), (28, 32)], 5)                 # canto da boca sobe bem
    _olho_frente(o)


def _costas(o, estilo):
    # a cabeça aparece de lado à direita (olha para a direita); a boca aberta fica entre a cabeça e o peito
    caixa = [(x, y) for y in range(41, 49) for x in range(44, 60)]
    for x, y in caixa:
        v = o[y * 64 + x]
        if v in (13, 14): o[y * 64 + x] = 13 if estilo == 'rosnando' else 5
    _p(o, [(52, 44), (49, 46), (50, 43), (47, 46)], 8)   # presas
    _p(o, [(52, 45), (50, 44)], 9)
    # olho bravo do lado da cara
    _p(o, [(50, 37), (51, 37), (52, 38), (53, 38)], 5)
    _p(o, [(51, 38), (52, 39)], 4)
    _p(o, [(50, 38), (51, 39)], 2)


# 'roxa': boca aberta como no jogo, por dentro roxa (paleta 13/14 em greavard.py), baba roxa pingando e fumaça roxa
# saindo. A fumaça usa as vagas 15, 7 e 6 em sequência ao longo de cada fiapo; fumaca.py gira essas 3 cores na tela e o
# brilho sobe. Para sobrarem essas vagas: sombra da cera 15 -> 9, cinza claro de baixo 7 -> 12, pelo mais escuro 6 -> 10.
FUMACA_VAGAS = (15, 7, 6)
JUNTA = {15: 9, 7: 12, 6: 10}
FIAPOS_FRENTE = [[(10, 37), (9, 36), (9, 35), (8, 34), (8, 33), (9, 32), (10, 31), (10, 30), (9, 29)],
                 [(7, 38), (6, 37), (6, 36), (5, 35), (5, 34), (6, 33), (7, 32), (7, 31)]]
FIAPOS_COSTAS = [[(49, 44), (50, 43), (51, 43), (51, 42), (52, 42), (52, 41), (53, 40)],
                 [(56, 41), (57, 40), (57, 39), (58, 38), (58, 37), (57, 36), (57, 35), (58, 34)],
                 [(59, 40), (60, 39), (60, 38), (61, 37), (60, 36), (60, 35)]]


def _fiapos(o, fiapos):
    for f in fiapos:
        for k, (x, y) in enumerate(f):
            if o[y * 64 + x] == 0: o[y * 64 + x] = FUMACA_VAGAS[k % 3]


def _roxa_frente(o):
    for x, y, v in ((11, 41, 14), (11, 42, 14), (11, 43, 2), (11, 44, 14), (11, 45, 2), (12, 43, 14),   # baba do canto
                    (17, 42, 14), (17, 43, 2), (20, 42, 14), (20, 43, 14), (20, 44, 2)):                   # e a que escorre
        if o[y * 64 + x] == 0 or x != 11: _p(o, [(x, y)], v)
    _fiapos(o, FIAPOS_FRENTE)


def _roxa_costas(o):
    _p(o, [(48, 47), (48, 48)], 14); _p(o, [(48, 49)], 2)                                                   # baba
    _fiapos(o, FIAPOS_COSTAS)


def boca(idx, estilo, nome):
    if estilo == 'aberta':
        return idx[:]
    o = list(idx)
    if estilo == 'roxa':
        o = [JUNTA.get(v, v) for v in o]
        (_roxa_frente if nome == 'frente' else _roxa_costas)(o)
        return o
    (_frente if nome == 'frente' else _costas)(o, estilo)
    return o
