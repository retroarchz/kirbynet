# Um mundo só: sub_080332BC (inicia a fase) passa a iniciar com 2 jogadores quando a caixa CAIXA tem o bit 31; o byte
# baixo dela diz qual Kirby este aparelho mostra (0 = host, 1 = convidado).
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'metaknight'))
from thumb import Asm

d = (Path(__file__).resolve().parents[2] / 'roms' / 'Kirby & The Amazing Mirror (USA).gba').read_bytes()
B, BASE, GANCHO, CAIXA = 0x08000000, 0x08F80700, 0x080332CC, 0x0203F990
assert all(x == 0xFF for x in d[BASE - B:BASE - B + 0x100]), 'área não está livre'
assert d[GANCHO - B:GANCHO - B + 8] == bytes.fromhex('000e814609060a0e'), d[GANCHO - B:GANCHO - B + 8].hex()

a = Asm(BASE)
a.ldr_lit('r3', CAIXA); a.ldr_i('r3', 'r3', 0); a.cmpi('r3', 0); a.bc('ge', 'segue')
a.mov('r0', 2); a.ldr_lit('r4', 0x0203AD10); a.str_i('r0', 'r4', 0)          # modo multiplayer do jogo
a.lsl('r0', 'r0', 24); a.movh('r1', 'r3')
a.label('segue')
a.lsr('r0', 'r0', 24); a.movh('r9', 'r0'); a.lsl('r1', 'r1', 24); a.lsr('r2', 'r1', 24)   # as 4 instruções deslocadas
a.ldr_lit('r3', (GANCHO + 8) | 1); a.bx('r3')
a.pool()
codigo = a.build()
assert d[0x33300:0x33302] == bytes.fromhex('0949')
salto = bytes.fromhex('004b1847') + (BASE | 1).to_bytes(4, 'little')
Path(__file__).with_name('junto.json').write_text(json.dumps(
    {'caixa': CAIXA, 'patches': [[0x33300, [0x16, 0xE0]], [BASE - B, list(codigo)], [GANCHO - B, list(salto)]]}, separators=(',', ':')))
print(len(codigo), 'bytes em', hex(BASE))
