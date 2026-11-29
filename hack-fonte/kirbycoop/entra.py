# Kirby AM: o amigo ASSUME um Kirby do computador no jogo SOLO (sem sala nem menu de multiplayer).
# sub_0803F324 lê os botões de cada Kirby; no ramo do jogo solo (0x0803F3A0) o Kirby 0 lê o controle e os outros leem o
# cérebro do computador. Desvio: se REMOTO[id] tem o bit 31, os botões são os 16 bits de baixo (vieram do amigo).
import json, struct, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'metaknight'))
from thumb import Asm

ROM = Path(__file__).resolve().parents[2] / 'roms' / 'Kirby & The Amazing Mirror (USA).gba'
d = ROM.read_bytes()
B = 0x08000000
LE, VOLTA = 0x0803F3A0, 0x0803F3C2
TECLAS, CEREBRO = 0x03002E90, 0x02038590
REMOTO = 0x0203F900          # 4 x u32, um por Kirby
BASE = 0x08F80400
assert all(x == 0xFF for x in d[BASE - B:BASE - B + 0x80]), 'área não está livre'
assert d[LE - B:LE - B + 8] == bytes.fromhex('0125211c56310878'), 'ROM diferente da esperada'

a = Asm(BASE)
a.mov('r5', 1)
a.movh('r1', 'r4'); a.addi('r1', 0x56); a.ldrb_i('r1', 'r1', 0)      # r1 = id do Kirby
a.lsl('r0', 'r1', 2); a.ldr_lit('r2', REMOTO); a.add_r('r0', 'r0', 'r2'); a.ldr_i('r3', 'r0', 0)
a.cmpi('r3', 0); a.bc('lt', 'remoto')
a.cmpi('r1', 0); a.bc('ne', 'cpu')
a.ldr_lit('r0', TECLAS); a.ldrh_i('r3', 'r0', 0); a.b('volta')
a.label('cpu')
a.mov('r0', 0xF4); a.alu('mul', 'r0', 'r1'); a.ldr_lit('r2', CEREBRO); a.add_r('r0', 'r0', 'r2'); a.addi('r0', 0x9E)
a.ldrh_i('r3', 'r0', 0); a.b('volta')
a.label('remoto')
a.lsl('r3', 'r3', 16); a.lsr('r3', 'r3', 16)
a.label('volta')
a.ldr_lit('r0', VOLTA | 1); a.bx('r0')
a.pool()
codigo = a.build()

# no lugar da leitura original: ldr r0,[pc,#0]; bx r0; .word BASE|1
salto = struct.pack('<HHI', 0x4800, 0x4700, BASE | 1)
saida = {'remoto': REMOTO, 'patches': [[BASE - B, list(codigo)], [LE - B, list(salto)]]}
Path(__file__).with_name('entra.json').write_text(json.dumps(saida, separators=(',', ':')))
print(len(codigo), 'bytes em', hex(BASE))
