# Só para pesquisa: registra cada comando de paleta (-2) das animações: (fileira, paleta) num anel na EWRAM.
import json, struct, sys
sys.path.insert(0, '../metaknight')
from thumb import Asm
LOG, BASE = 0x0203FA40, 0x08FF0000            # LOG: +0 contagem, +4.. 256 entradas u32 (fileira<<16 | paleta)
TABS = [(0x08D5FDE4 + 4, 0x08154011), (0x08D6081C + 4, 0x08155401)]
out = []
for k, (tab, orig) in enumerate(TABS):
    a = Asm(BASE + 0x80 * k)
    a.push(['r0', 'r1', 'r2', 'r3'])
    a.ldr_i('r2', 'r0', 4); a.ldrb_i('r3', 'r1', 0x1F); a.lsl('r3', 'r3', 16); a.alu('orr', 'r2', 'r3')
    a.ldr_lit('r0', LOG); a.ldr_i('r1', 'r0', 0); a.addi('r1', 1); a.str_i('r1', 'r0', 0)
    a.mov('r3', 255); a.alu('and_', 'r1', 'r3'); a.lsl('r1', 'r1', 2); a.add_r('r0', 'r0', 'r1'); a.str_i('r2', 'r0', 0)
    a.pop(['r0', 'r1', 'r2', 'r3'])
    a.ldr_lit('r2', orig); a.bx('r2')
    a.pool()
    out.append([BASE + 0x80 * k - 0x08000000, list(a.build())])
    out.append([tab - 0x08000000, list(struct.pack('<I', (BASE + 0x80 * k) | 1))])
json.dump({'log': LOG, 'patches': out}, open('logger.json', 'w'))
print('ok')
