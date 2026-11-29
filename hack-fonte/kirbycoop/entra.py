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
CABO = 0x08F80201         # função do cabo.py (MultiSioMain nova)
ENTRADA, LEVAR = 0x08152694, 0x0805BDF4
BLOCO = 0x0203F920        # 4 x 16 bytes: argumentos do leva
BLOCOQ = 0x0203F960       # 4 x 8 bytes: {x, y} do quebra
NIVEL, COLISAO, APLICA = 0x02023530, 0x02024ED0, 0x08001408   # gCurLevelInfo[0], mapa de colisão, sub_08001408
assert all(x == 0xFF for x in d[BASE - B:BASE - B + 0x200]), 'área não está livre'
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

# gancho do GetInput (0x08152694, 1 vez por quadro, também no jogo solo): atende a caixa de correio do cabo.py (mortes e
# chamadas) e segue a função original
a.label('gancho')
a.push(['r0', 'r1', 'r2'], lr=True)
a.ldr_lit('r3', CABO); a.bl('via_r3')
a.pop(['r0', 'r1', 'r2']); a.pop(['r3']); a.movh('lr', 'r3')
for k in range(4): a.h(struct.unpack_from('<H', d, ENTRADA - B + 2 * k)[0])     # push/mov deslocados
a.ldr_lit('r3', (ENTRADA + 8) | 1); a.bx('r3')
a.label('via_r3'); a.bx('r3')
a.pool()
# leva(r0 = bloco {Kirby, sala, x, y}): chama sub_0805BDF4 (a rotina do jogo que leva um Kirby para outra sala)
a.label('leva')
a.push(['r4'], lr=True)
a.ldr_i('r3', 'r0', 12); a.ldr_i('r2', 'r0', 8); a.ldr_i('r1', 'r0', 4); a.ldr_i('r0', 'r0', 0)
a.ldr_lit('r4', LEVAR | 1); a.bl('via_r4')
a.pop(['r4']); a.pop(['r0']); a.bx('r0')
a.label('via_r4'); a.bx('r4')
a.pool()
# quebra(r0 = bloco {x, y}): procura na lista de trocas da MINHA sala (gCurLevelInfo[0].unk1E0) o "como fica" do bloco
# (x, y) com a colisão atual e aplica com sub_08001408, como quando se quebra um bloco. O sub_080025AC do jogo faz a
# mesma busca sem fim nenhum: numa posição sem troca ele travaria; aqui a busca para no fim da lista
a.label('quebra')
a.push(['r4', 'r5', 'r6', 'r7'], lr=True)
a.ldr_i('r4', 'r0', 0); a.ldr_i('r5', 'r0', 4)                      # x, y
a.ldr_lit('r6', NIVEL)
a.ldr_lit('r0', NIVEL + 0xBC); a.ldrh_i('r1', 'r0', 0); a.lsr('r1', 'r1', 4)      # blocos por linha
a.alu('mul', 'r1', 'r5'); a.add_r('r1', 'r1', 'r4')                             # posição
a.ldr_lit('r0', NIVEL + 0x65E); a.ldrb_i('r2', 'r0', 0)                          # mapa em uso
a.ldr_lit('r0', 0x820); a.alu('mul', 'r2', 'r0'); a.ldr_lit('r0', COLISAO); a.add_r('r2', 'r2', 'r0')
a.ldrb_r('r7', 'r2', 'r1')                                                       # r7 = colisão atual ali
a.ldr_lit('r0', NIVEL + 0x1E0); a.ldr_i('r1', 'r0', 0)                           # r1 = 1a troca
a.ldr_lit('r3', 600)
a.label('busca')
a.lsr('r0', 'r1', 24); a.cmpi('r0', 8); a.bc('ne', 'fimq')                       # só ponteiro da ROM
a.ldrb_i('r0', 'r1', 0); a.cmpi('r0', 1); a.bc('lo', 'fimq'); a.cmpi('r0', 2); a.bc('hi', 'fimq')
a.ldrb_i('r0', 'r1', 1); a.alu('cmp', 'r0', 'r7'); a.bc('ne', 'proxq')
a.ldrb_i('r0', 'r1', 2); a.alu('cmp', 'r0', 'r4'); a.bc('ne', 'proxq')
a.ldrb_i('r0', 'r1', 3); a.alu('cmp', 'r0', 'r5'); a.bc('ne', 'proxq')
a.mov('r0', 0); a.mov('r2', 0); a.mov('r3', 0); a.ldr_lit('r4', APLICA | 1); a.bl('via_r4'); a.b('fimq')
a.label('proxq')
a.ldrh_i('r0', 'r1', 4); a.cmpi('r0', 0); a.bc('eq', 'fimq'); a.add_r('r1', 'r1', 'r0')
a.subi('r3', 1); a.bc('ne', 'busca')
a.label('fimq')
a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r0']); a.bx('r0')
a.pool()
codigo = a.build()

# no lugar da leitura original: ldr r0,[pc,#0]; bx r0; .word BASE|1
salto = struct.pack('<HHI', 0x4800, 0x4700, BASE | 1)
gancho = struct.pack('<HHI', 0x4B00, 0x4718, a.labels['gancho'] | 1)
saida = {'remoto': REMOTO, 'leva': a.labels['leva'] | 1, 'bloco': BLOCO, 'quebra': a.labels['quebra'] | 1, 'blocoq': BLOCOQ,
         'patches': [[BASE - B, list(codigo)], [LE - B, list(salto)], [ENTRADA - B, list(gancho)]]}
Path(__file__).with_name('entra.json').write_text(json.dumps(saida, separators=(',', ':')))
print(len(codigo), 'bytes em', hex(BASE))
