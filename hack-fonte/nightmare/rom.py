# utilidades para ler a ROM do Nightmare (thumb) com capstone
import struct
from pathlib import Path
from capstone import Cs, CS_ARCH_ARM, CS_MODE_THUMB, CS_MODE_ARM
ROMP = Path(__file__).resolve().parents[2] / 'roms' / 'Kirby - Nightmare in Dream Land (USA).gba'
d = ROMP.read_bytes()
B = 0x08000000
cs = Cs(CS_ARCH_ARM, CS_MODE_THUMB); cs.detail = False
csa = Cs(CS_ARCH_ARM, CS_MODE_ARM)
u32 = lambda a: struct.unpack_from('<I', d, a - B)[0]
u16 = lambda a: struct.unpack_from('<H', d, a - B)[0]
def lits(v):
    """endereços (alinhados) da ROM onde o valor de 32 bits aparece"""
    b = struct.pack('<I', v); out = []; i = d.find(b)
    while i >= 0:
        if i % 4 == 0: out.append(B + i)
        i = d.find(b, i + 1)
    return out
def refs(v, back=0x400):
    """instruções ldr rX,[pc,#] que carregam o literal v"""
    res = []
    for L in lits(v):
        for a in range(max(B, L - back), L, 2):
            h = u16(a)
            if h >> 11 == 0b01001:
                tgt = ((a + 4) & ~3) + (h & 0xFF) * 4
                if tgt == L: res.append(a)
    return res
def dis(a, n=40, arm=False):
    out = []
    for i in (csa if arm else cs).disasm(d[a - B:a - B + n * 4], a):
        out.append(f'{i.address:08x}: {i.mnemonic} {i.op_str}')
        if len(out) >= n: break
    return '\n'.join(out)
def func_start(a):
    """procura o push {...lr} anterior"""
    while a > B:
        a -= 2
        h = u16(a)
        if h & 0xFF00 == 0xB500: return a
    return None
def bls(target):
    """chamadas bl para target"""
    out = []
    for i in range(0, len(d) - 4, 2):
        h1 = d[i] | d[i+1] << 8
        if h1 & 0xF800 != 0xF000: continue
        h2 = d[i+2] | d[i+3] << 8
        if h2 & 0xF800 != 0xF800: continue
        off = ((h1 & 0x7FF) << 12) | ((h2 & 0x7FF) << 1)
        if off & 0x400000: off -= 0x800000
        if B + i + 4 + off == target: out.append(B + i)
    return out
