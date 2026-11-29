# Compressão "smol" do pokeemerald-expansion (usada pelo Quetzal nas imagens dos Pokémon: cabeçalho com modo 1-6).
# Decodificador copiado do src/decompress.c (mesma ordem de bits e de estados) e codificador próprio que o jogo lê.
# Referência: smol-ref/decompress.c e smol-ref/tANS.cpp (rh-hideout/pokeemerald-expansion).
import struct

TAB = 64


def _tabela(freqs):
    """estado 0..63 -> (símbolo, k, y) como o BuildDecompressionTable do jogo"""
    t = []
    for s in range(16):
        f = freqs[s]
        for j in range(f):
            y = f + j
            k = 0
            while (y << k) < TAB:
                k += 1
            t.append((s, k, (y << k) - TAB))
    assert len(t) == TAB, sum(freqs)
    return t


def _freqs_le(w):
    f = [0] * 16
    for i in range(3):
        for n in range(5):
            f[i * 5 + n] = (w[i] >> (6 * n)) & 63
        f[15] += (w[i] & 0xC0000000) >> (30 - 2 * i)
    return f


def _freqs_pack(f):
    assert sum(f) == TAB and all(0 <= x < 64 for x in f)
    w = [0, 0, 0]
    for i in range(3):
        for n in range(5):
            w[i] |= f[i * 5 + n] << (6 * n)
        w[i] |= ((f[15] >> (2 * i)) & 3) << 30
    return w


class _Bits:
    def __init__(self, data, pos):
        self.d, self.pos = data, pos * 8   # posição em bits

    def le(self, k):
        v = 0
        for i in range(k):
            b = self.pos + i
            v |= ((self.d[b >> 3] >> (b & 7)) & 1) << i
        self.pos += k
        return v


def cabecalho(blob):
    a, b = struct.unpack_from('<II', blob, 0)
    return dict(modo=a & 15, tam=((a >> 4) & 0x3FFF) * 4, sym=a >> 18, estado=b & 63, bits=(b >> 6) & 0x1FFF, lo=b >> 19)


def decodifica(blob):
    h = cabecalho(blob)
    modo, nlo, nsym = h['modo'], h['lo'], h['sym']
    lo_enc = modo in (4, 5, 6)
    sym_enc = modo in (2, 3, 5, 6)
    delta = modo in (3, 6)
    w = struct.unpack_from('<6I', blob, 8)
    pos = 8
    flo = fsym = None
    if modo in (5, 6):
        flo, fsym, pos = _freqs_le(w[0:3]), _freqs_le(w[3:6]), 8 + 24
    elif lo_enc:
        flo, pos = _freqs_le(w[0:3]), 8 + 12
    elif sym_enc:
        fsym, pos = _freqs_le(w[0:3]), 8 + 12
    assert modo != 1, 'modo 1 sem tANS não usado aqui'
    bits = _Bits(blob, pos)
    estado = h['estado']

    def nib(tab):
        nonlocal estado
        s, k, y = tab[estado]
        estado = y + bits.le(k)
        return s

    lo = []
    if lo_enc:
        t = _tabela(flo)
        for _ in range(nlo):
            a = nib(t); b = nib(t)
            lo.append(a | b << 4)
    sym = []
    if sym_enc:
        t = _tabela(fsym)
        cur = 0
        for _ in range(nsym):
            v = 0
            for n in range(4):
                x = nib(t)
                if delta:
                    cur = (cur + x) & 15; x = cur
                v |= x << (4 * n)
            sym.append(v)
    resto = pos + 4 * h['bits']
    if not sym_enc:
        sym = list(struct.unpack_from('<%dH' % nsym, blob, resto)); resto += 2 * nsym
    if not lo_enc:
        lo = list(blob[resto:resto + nlo])
    return instrucoes(lo, sym, h['tam'] // 2), h


def instrucoes(lo, sym, n16):
    out = []
    i = si = 0
    while i < len(lo):
        if lo[i] & 0x80:
            L = (lo[i] & 0x7F) | lo[i + 1] << 7; i += 2
        else:
            L = lo[i] & 0x7F; i += 1
        O = lo[i] & 0x7F
        if lo[i] & 0x80:
            O |= lo[i + 1] << 7; i += 2
        else:
            i += 1
        if L:
            out.append(sym[si]); si += 1
            if O == 1:
                out += [out[-1]] * L
            else:
                for _ in range(L):
                    out.append(out[-O])
        else:
            out += sym[si:si + O]; si += O
    assert len(out) == n16 and si == len(sym), (len(out), n16, si, len(sym))
    return struct.pack('<%dH' % n16, *out)


# ---------------- codificador ----------------
def _num(v):
    assert v < 1 << 15
    return [v] if v < 128 else [(v & 0x7F) | 0x80, v >> 7]


def _lz(p, clo=None, csym=None):
    """p = lista de u16. Devolve (lo, sym) com programação dinâmica. clo/csym = custo em bits de cada nibble
    (lo) e de cada diferença entre nibbles (símbolos); sem eles conta bytes."""
    n = len(p)
    def c_lo(v):
        bs = _num(v)
        return 8 * len(bs) if clo is None else sum(clo[b & 15] + clo[b >> 4] for b in bs)
    def c_sym(v):
        if csym is None: return 16
        c, cur = 0, (v >> 12) & 15   # o 1º nibble depende do símbolo anterior: aproxima com o último deste
        for k in range(4):
            x = (v >> (4 * k)) & 15; c += csym[(x - cur) & 15]; cur = x
        return c
    cs = {v: c_sym(v) for v in set(p)}
    INF = float('inf')
    custo = [INF] * (n + 1); custo[n] = 0; esc = [None] * (n + 1)
    for i in range(n - 1, -1, -1):
        acc = 0
        for k in range(1, min(n - i, 300) + 1):
            acc += cs[p[i + k - 1]]
            c = c_lo(0) + c_lo(k) + acc + custo[i + k]
            if c < custo[i]: custo[i] = c; esc[i] = ('lit', k)
        if i + 1 < n:
            for O in range(1, i + 2):
                L = 0
                while i + 1 + L < n and p[i + 1 + L - O] == p[i + 1 + L]:
                    L += 1
                for l in range(1, L + 1):
                    c = c_lo(l) + c_lo(O) + cs[p[i]] + custo[i + 1 + l]
                    if c < custo[i]: custo[i] = c; esc[i] = ('cp', l, O)
    lo, sym = [], []
    i = 0
    while i < n:
        e = esc[i]
        if e[0] == 'lit':
            lo += _num(0) + _num(e[1]); sym += p[i:i + e[1]]; i += e[1]
        else:
            lo += _num(e[1]) + _num(e[2]); sym.append(p[i]); i += 1 + e[1]
    return lo, sym


def _normaliza(cont):
    """frequências (soma 64) que dão menos bits para estas contagens"""
    import math
    usados = [s for s in range(16) if cont[s]]
    tot = sum(cont)
    f = [0] * 16
    for s in usados: f[s] = max(1, round(cont[s] * TAB / tot))
    while sum(f) > TAB:
        s = max((s for s in usados if f[s] > 1), key=lambda s: f[s] / cont[s]); f[s] -= 1
    while sum(f) < TAB:
        s = min(usados, key=lambda s: f[s] / cont[s]); f[s] += 1
    bits = lambda f: sum(cont[s] * math.log2(TAB / f[s]) for s in usados)
    melhorou = True
    while melhorou:
        melhorou = False
        for a in usados:
            for b in usados:
                if a != b and f[b] > 1 and f[a] < 63:
                    g = f[:]; g[a] += 1; g[b] -= 1
                    if bits(g) < bits(f) - 1e-9: f = g; melhorou = True
    if len(usados) == 1:
        s = usados[0]; f[s] = 63; f[(s + 1) % 16] = 1
    return f


def _custos(nibs, f):
    import math
    return [math.log2(TAB / f[s]) if f[s] else 12 for s in range(16)]


def _codifica_ans(segs, estado_final=0):
    """segs = [(nibbles, freqs)] na ordem que o jogo lê. Devolve (estado inicial, palavras do bitstream)."""
    seq = []
    for nibs, fr in segs:
        t = _tabela(fr)
        por_sim = {}
        for st, (s, k, y) in enumerate(t):
            por_sim.setdefault(s, []).append((st, k, y))
        seq += [(x, por_sim) for x in nibs]
    prox = estado_final
    pedacos = []
    for x, por_sim in reversed(seq):
        for st, k, y in por_sim[x]:
            if y <= prox < y + (1 << k):
                pedacos.append((prox - y, k)); prox = st; break
        else:
            raise ValueError('sem estado')
    inicial = prox
    bits = []
    for v, k in reversed(pedacos):
        for i in range(k):
            bits.append((v >> i) & 1)
    while len(bits) % 32: bits.append(0)   # o jogo lê uma palavra adiante: ela já existe (o que vem depois)
    pal = []
    for i in range(0, len(bits), 32):
        pal.append(sum(b << j for j, b in enumerate(bits[i:i + 32])))
    return inicial, pal


def _monta(p, modo, clo, csym):
    lo, sym = _lz(p, clo, csym)
    nlo = []
    for b in lo: nlo += [b & 15, b >> 4]
    nsym = []
    cur = 0
    for v in sym:
        for n in range(4):
            x = (v >> (4 * n)) & 15
            if modo == 6:
                nsym.append((x - cur) & 15); cur = x
            else:
                nsym.append(x)
    flo = _normaliza([nlo.count(s) for s in range(16)])
    fsym = _normaliza([nsym.count(s) for s in range(16)])
    ini, pal = _codifica_ans([(nlo, flo), (nsym, fsym)])
    a = modo | (len(p) // 2) << 4 | len(sym) << 18
    b = ini | len(pal) << 6 | len(lo) << 19
    assert len(p) // 2 < 1 << 14 and len(sym) < 1 << 14 and len(pal) < 1 << 13 and len(lo) < 1 << 13
    out = struct.pack('<II', a, b) + struct.pack('<6I', *_freqs_pack(flo), *_freqs_pack(fsym)) + struct.pack('<%dI' % len(pal), *pal)
    return out, _custos(nlo, flo), _custos(nsym, fsym)


def codifica(raw, modo=6):
    """raw = bytes do desenho (tamanho múltiplo de 4). Modo 5 ou 6 (lo e símbolos com tANS). O menor de várias voltas."""
    assert modo in (5, 6) and len(raw) % 4 == 0
    p = list(struct.unpack('<%dH' % (len(raw) // 2), raw))
    melhor = None
    clo = csym = None
    for _ in range(4):
        out, clo, csym = _monta(p, modo, clo, csym)
        if melhor is None or len(out) < len(melhor): melhor = out
    dec, _ = decodifica(melhor + bytes(8))
    assert dec == bytes(raw), 'o desenho não volta igual'
    return melhor
