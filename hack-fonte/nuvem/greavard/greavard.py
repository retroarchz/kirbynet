# Greavard (1300) preto, a vela (cera e chama) fica como está: gera as entradas do QZ_NUVEM (game.js) e prévias.
# Tudo no mesmo lugar da ROM (não sobra espaço livre): frente e costas regravadas na compressão smol (smol.py),
# seguidor (pacote FFP2, quadros crus + pedaços de troca) e ícone mudam pixel a pixel, paletas no lugar.
# Uso: python greavard.py ROM [pasta_previas]
import sys, os, struct
AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import smol
from boca import boca
BOCA = os.environ.get('BOCA', 'roxa')   # aberta, roxa, rosnando, sorriso
rom = open(sys.argv[1], 'rb').read()
ESP = 1300
def c555(r, g, b): return (r >> 3) | (g >> 3) << 5 | (b >> 3) << 10
def rgb(c): return ((c & 31) << 3, (c >> 5 & 31) << 3, (c >> 10 & 31) << 3)
ent = []   # (endereço, original, novo, comentário)

def para_idx(raw, w, h):
    o = [0] * (w * h); tw = w // 8
    for t in range(len(raw) // 32):
        for y in range(8):
            for x in range(8):
                b = raw[t * 32 + y * 4 + x // 2]
                o[((t // tw) * 8 + y) * w + (t % tw) * 8 + x] = b >> 4 if x & 1 else b & 15
    return o
def para_raw(idx, w, h):
    tw = w // 8; out = bytearray(w * h // 2)
    for i, v in enumerate(idx):
        x, y = i % w, i // w; t = (y // 8) * tw + x // 8
        p = t * 32 + (y % 8) * 4 + (x % 8) // 2
        out[p] |= v << 4 if x & 1 else v
    return bytes(out)

def area_vela(idx, w, h, chama=(1, 2, 3, 4), abaixo=3, lado=2):
    """retângulo da vela: da chama até `abaixo` linhas depois do fim dela"""
    pts = [(i % w, i // w) for i, v in enumerate(idx) if v in chama]
    x0 = min(p[0] for p in pts) - lado; x1 = max(p[0] for p in pts) + lado
    y1 = max(p[1] for p in pts) + abaixo
    return lambda x, y: x0 <= x <= x1 and y <= y1

# ---------------- luta: frente e costas (paleta 16 cores compartilhada) ----------------
# cores: 1-4 chama, 5 contorno, 13/14 boca; 8/9 = branco/cinza claro da cera (e das pernas, que viram corpo);
# corpo de cima 6,10,11 vira preto (7, a sombra mais escura, vira o contorno 5); a parte de baixo, que era branca
# (8 e 9 fora da vela, mais o 12), vira cinza escuro em 2 tons: 7 (claro) e 12 (escuro); 15 = sombra da cera.
def pinta_luta(idx, vela):
    o = idx[:]
    for i, v in enumerate(idx):
        x, y = i % 64, i // 64
        if vela(x, y):
            if v in (6, 7, 10, 12): o[i] = 15
        else:
            if v == 8: o[i] = 7
            elif v == 9: o[i] = 12
            elif v == 7: o[i] = 5
    return o
PAL_PTR = 0x4E35D4 + 8 * ESP
pal_at = struct.unpack_from('<I', rom, PAL_PTR)[0] - 0x08000000
pal_orig_lz = rom[pal_at:pal_at + 40]
assert pal_orig_lz[:4] == bytes([0x10, 32, 0, 0]) and all(pal_orig_lz[4 + 9 * k] == 0 for k in range(4)), 'paleta não é LZ só de literais'
pal = list(struct.unpack('<16H', smol_pal := bytes(b for k in range(4) for b in pal_orig_lz[5 + 9 * k:13 + 9 * k])))
LUTA = {6: (32, 30, 40), 10: (46, 44, 56), 11: (62, 60, 74), 7: (112, 112, 120), 12: (84, 84, 92),
        8: (184, 164, 208), 9: (128, 108, 160), 15: (80, 66, 108)}   # cera lilás: clara em cima (luz da chama), escura embaixo
if BOCA == 'roxa':   # boca por dentro roxa, como a chama; vagas 15/7/6 = fumaça (fumaca.py gira essas cores na tela)
    import fumaca
    LUTA.update({13: (64, 24, 96), 14: fumaca.BOCA[0]})
    for j, k in enumerate(fumaca.VAGAS): LUTA[k] = fumaca.cor_vaga(j, 0)
for k, v in LUTA.items(): pal[k] = c555(*v)
dados = struct.pack('<16H', *pal)
pal_lz = bytes([0x10, 32, 0, 0]) + b''.join(b'\0' + dados[k:k + 8] for k in range(0, 32, 8))
ent.append((pal_at, pal_orig_lz, pal_lz, 'paleta da luta (frente, costas, resumo, Pokédex)'))

luta = {}
for nome, tabela, vaga in (('frente', 0x4F7FC8, 660), ('costas', 0x4DF11C, 668)):
    at = struct.unpack_from('<I', rom, tabela + 8 * ESP)[0] - 0x08000000
    raw, h = smol.decodifica(rom[at:at + vaga])
    idx = para_idx(raw, 64, 64)
    novo_idx = pinta_luta(idx, area_vela(idx, 64, 64, abaixo=(8 if nome == 'frente' else 9), lado=(2 if nome == 'frente' else 6)))
    novo_idx = boca(novo_idx, BOCA, nome)   # cara de cão perverso (boca.py)
    blob = smol.codifica(para_raw(novo_idx, 64, 64), h['modo'])
    assert len(blob) <= vaga, (nome, len(blob), vaga)
    orig = rom[at:at + vaga]
    ent.append((at, orig, blob + orig[len(blob):], f'imagem {nome} (smol, {len(blob)} de {vaga} bytes)'))
    luta[nome] = (idx, novo_idx)

# ---------------- seguidor no mapa ----------------
# pacote FFP2 em 0xC13C58: 3 quadros crus (baixo, cima, lado) e 3 pedaços de troca (andando) {nº faixas, nº blocos,
# faixas (bloco, quantos), blocos de 32 bytes alinhados em 4}. A paleta vem logo depois (0xC14500).
FFP = 0xC13C58
assert rom[FFP:FFP + 4] == b'FFP2'
tot = struct.unpack_from('<I', rom, FFP + 8)[0]
n = rom[FFP + 15]
offs = [struct.unpack_from('<I', rom, FFP + 16 + 4 * i)[0] for i in range(n)]
pac = bytearray(rom[FFP:FFP + tot])
# branco da parte de baixo (6, 7 fora da vela) -> cinza escuro em 2 tons nas vagas 12 e 14, que tinham a mesma cor da 15
def pinta_seg(idx, vela):
    o = []
    for i, v in enumerate(idx):
        if v in (12, 14): v = 15
        elif v in (6, 7) and not vela(i % 32, i // 32): v = {6: 12, 7: 14}[v]
        o.append(v)
    return o
base = None
seg_prev = []
for i, o in enumerate(offs):
    p = o & 0x7FFFFFFF
    if not o & 0x80000000:   # quadro inteiro
        raw = bytes(pac[p:p + 512]); idx = para_idx(raw, 32, 32)
        vela = area_vela(idx, 32, 32); base = (idx, vela)
        novo = pinta_seg(idx, vela); pac[p:p + 512] = para_raw(novo, 32, 32)
        seg_prev.append((idx, novo))
    else:                    # pedaço de troca sobre o último quadro inteiro
        nf, nb = struct.unpack_from('<HH', pac, p)
        fx = [(pac[p + 4 + 2 * k], pac[p + 5 + 2 * k]) for k in range(nf)]
        q = p + ((4 + 2 * nf + 3) & ~3)
        quadro = para_raw(base[0], 32, 32)
        quadro = bytearray(quadro); qs = q
        for t0, c in fx:
            for t in range(t0, t0 + c): quadro[t * 32:t * 32 + 32] = pac[qs:qs + 32]; qs += 32
        idx = para_idx(bytes(quadro), 32, 32); novo = para_raw(pinta_seg(idx, base[1]), 32, 32)
        seg_prev.append((idx, para_idx(novo, 32, 32)))
        for t0, c in fx:
            for t in range(t0, t0 + c): pac[q:q + 32] = novo[t * 32:t * 32 + 32]; q += 32
ent.append((FFP, rom[FFP:FFP + tot], bytes(pac), 'seguidor no mapa (quadros)'))
SEG_PAL = FFP + tot
seg = list(struct.unpack_from('<16H', rom, SEG_PAL))
SEG = {6: (184, 164, 208), 7: (128, 108, 160), 10: (62, 60, 74), 9: (46, 44, 56), 8: (32, 30, 40), 15: (26, 24, 34), 12: (112, 112, 120), 14: (84, 84, 92),
       11: (30, 28, 38), 13: (18, 16, 24)}
for k, v in SEG.items(): seg[k] = c555(*v)
ent.append((SEG_PAL, rom[SEG_PAL:SEG_PAL + 32], struct.pack('<16H', *seg), 'seguidor no mapa (paleta)'))

# ---------------- ícone do time (paleta 2 de ícones, compartilhada: muda o desenho) ----------------
ICO = struct.unpack_from('<I', rom, 0x11CA724 + 4 * ESP)[0] - 0x08000000
assert rom[0x11CC980 + ESP] == 2
ico_orig = rom[ICO:ICO + 0x400]
ico_idx = para_idx(ico_orig, 32, 64)
ICO_COR = {5: 14, 4: 15, 14: 15, 3: 1, 2: 1}   # azul (corpo) -> cinza bem escuro/quase preto; brancos de baixo -> cinza
vi = [area_vela(ico_idx[:1024], 32, 32, chama=(8, 9, 11, 12)), area_vela(ico_idx[1024:], 32, 32, chama=(8, 9, 11, 12))]
ICO_CERA = {3: 12, 1: 11, 5: 11}   # cera lilás (paleta 2 tem os roxos da chama)
ico_novo_idx = [ICO_COR.get(v, v) if not vi[i // 1024](i % 32, (i // 32) % 32) else ICO_CERA.get(v, v) for i, v in enumerate(ico_idx)]
ent.append((ICO, ico_orig, para_raw(ico_novo_idx, 32, 64), 'ícone do time'))

novos = []
if BOCA == 'roxa':
    assert pal[1:5] == [fumaca.c555(*c) for c in fumaca.CHAMA[0]], 'a chama da tabela tem de começar igual à da paleta'
    fx, novos = fumaca.entradas(rom, pal[8], pal[9], pal[13])
    ent += fx
with open(os.path.join(AQUI, 'entradas_novo.txt'), 'w', encoding='utf-8') as f:
    for at, data, c in novos:
        f.write(f'    [0x{at:X}, "{data.hex()}"],   // Greavard: {c}' + chr(10))
with open(os.path.join(AQUI, 'entradas.txt'), 'w', encoding='utf-8') as f:
    for at, o, nv, c in ent:
        assert len(o) == len(nv)
        f.write(f'    [0x{at:X}, "{o.hex()}",\n               "{nv.hex()}"],   // Greavard: {c}\n')
for at, o, nv, c in ent: print(hex(at), len(o), c)

if len(sys.argv) > 2:
    from PIL import Image
    out = sys.argv[2]; os.makedirs(out, exist_ok=True)
    FUNDO = (236, 236, 240)
    pal0 = [rgb(c) for c in struct.unpack('<16H', smol_pal)]; pal1 = [rgb(c) for c in pal]
    sp0 = [rgb(c) for c in struct.unpack_from('<16H', rom, SEG_PAL)]; sp1 = [rgb(c) for c in seg]
    ip = [rgb(c) for c in struct.unpack_from('<16H', rom, 0x1FDE6D0)]
    def img(idx, w, h, cs, esc):
        im = Image.new('RGB', (w, h)); im.putdata([cs[v] if v else FUNDO for v in idx]); return im.resize((w * esc, h * esc), Image.NEAREST)
    for nome, (a, b) in luta.items():
        im = Image.new('RGB', (520, 256), FUNDO); im.paste(img(a, 64, 64, pal0, 4), (0, 0)); im.paste(img(b, 64, 64, pal1, 4), (264, 0))
        im.save(f'{out}/{nome}.png')
    im = Image.new('RGB', (len(seg_prev) * 136, 272), FUNDO)
    for k, (a, b) in enumerate(seg_prev):
        im.paste(img(a, 32, 32, sp0, 4), (k * 136, 0)); im.paste(img(b, 32, 32, sp1, 4), (k * 136, 136))
    im.save(f'{out}/seguidor.png')
    im = Image.new('RGB', (264, 520), FUNDO); im.paste(img(ico_idx, 32, 64, ip, 4), (0, 0)); im.paste(img(ico_novo_idx, 32, 64, ip, 4), (136, 0)); im.save(f'{out}/icone.png')
