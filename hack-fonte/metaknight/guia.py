# Raio teleguiado do Kirby preto: acha o alvo mais perto (inimigo, botão, pedra, bloco, porta) andando SÓ pelo espaço aberto da
# sala, segue o caminho dobrando nas esquinas e deixa um rastro de relâmpago. Chamado por aponta.varre todo quadro do raio.
#
# Busca em largura no mapa de blocos (0x02024ED0 + 1950 * nível, largura em NIVEL + 0xBC), até LIM passos. Quem ganha: inimigo/
# botão/pedra; um bloco quebrável só ganha se estiver FOLGA passos mais perto; sem nenhum deles, a porta fechada; por último, os
# blocos do chão onde ele pisa. Sem alvo: vai reto, como antes.
import struct
from thumb import Asm

CODIGO, LIMITE = 0x08F4A800, 0x08F4B800
TIPO = 0x08F4B800            # 256 bytes: 0 aberto, 1 parede, 2 quebrável, 3 ladeira (só se o alvo está nela)
PAI, TAM = 0x0203B000, 1952  # de onde se chegou em cada bloco: 1..4 = direção + 1, 5 = começo, 0x7E porta, 0x7F parede, 0x80 | n = alvo n
FILAB, FILAB_N = 0x0203B800, 1000   # u32: posição | x << 16 | passos << 24
REC, REC_T = 0x0203C800, 128        # 8 fichas (2 raios por jogador)
CONTA = 0x0203CC00
# invencíveis: nem o raio procura, nem o "puft" pega (Gordo, bomba do Dark Mind, canhão Shotzo)
INVENCIVEL = (0x06, 0x30, 0x35)
SO_BICHO = 40                # ficha + 40 = 2: mini Master Hand (mao.py), o mesmo que 1 mas também chefes; 1: "puft" (sem a coroa), só inimigo COMUM que está na tela; bloco vira parede
CAMERA = 0x14                # câmera do jogador no nível, sem o tremor (igual em todos os aparelhos)
PEDRAS = (0x79, 0x7D, 0x7E, 0x88, 0x89)
LIM2 = 5                    # se o alvo saiu do lugar, procura de novo só aqui perto
LIM, FOLGA, VIDA, RASTRO, VEL = 20, 3, 60, 8, 0x800
MAPA, NIVEL, NIVEL_T, LISTA = 0x02024ED0, 0x02023530, 0x668, 0x02022F50
SPRITE, GETSLOT, LOCAL, TREME, KIRBYS = 0x0815604C, 0x08002888, 0x0203AD3C, 0x0203AD18, 0x02020EE0
TELA = 0x0C                  # posição da câmera no nível
BOTAO_SOLTO, PORTA_NIVEL = 0x08119981, 0x65E
# ficha: 0 quantos, 1 passo, 2 tipo (0 reto, 1 objeto, 2 bloco, 3 porta), 3 buscas, 4 x e 6 y do próximo ponto, 8 idade, 9 última
# direção, 10/11 bloco atual, 12 porta, 16/18 centro do alvo, 20.. direções, 44.. rastro (8 x {x, y})


def tipos():
    from am import R, u32
    b = bytearray()
    for i in range(256):
        a = u32(R(0x082D88B8 + 4 * i))
        b.append(2 if a & 0x1040 else 1 if a & 0x200 else 3 if a >> 28 else 0)
    return bytes(b)


LONGE = set()                # desvios condicionais que não alcançam (256 bytes): viram bfar na próxima tentativa


class A(Asm):
    def bc(self, cond, lab):
        n = self.nbc = getattr(self, 'nbc', -1) + 1
        self.items.append(('bc', (cond, lab)))
        self.onde = getattr(self, 'onde', {}); self.onde[len(self.items) - 1] = n
        if n in LONGE:
            inv = dict(eq='ne', ne='eq', hs='lo', lo='hs', hi='ls', ls='hi', mi='pl', pl='mi', ge='lt', lt='ge', gt='le', le='gt')[cond]
            skip = '_longe%d' % n
            self.items[-1] = ('bc', (inv, skip)); self.b(lab); self.label(skip)
    def asr(self, d, m, n): self.h(0x1000 | n << 6 | int(m[1:]) << 3 | int(d[1:]))
    def reg(self, op, d, n, m): self.h(op | int(m[1:]) << 6 | int(n[1:]) << 3 | int(d[1:]))
    def ldrsb(self, d, n, m): self.reg(0x5600, d, n, m)
    def ldrsh(self, d, n, m): self.reg(0x5E00, d, n, m)
    def ldr_r(self, d, n, m): self.reg(0x5800, d, n, m)
    def neg(self, d, m): self.h(0x4240 | int(m[1:]) << 3 | int(d[1:]))
    def spw(self, d, k): self.h(0x9000 | int(d[1:]) << 8 | k)
    def spr(self, d, k): self.h(0x9800 | int(d[1:]) << 8 | k)
    def subsp(self, n): self.h(0xB080 | n >> 2)
    def addspr(self, d, k): self.h(0xA800 | int(d[1:]) << 8 | k)
    def addh(self, d, m):
        d, m = int(d[1:]), int(m[1:]); self.h(0x4400 | (d >> 3) << 7 | (m >> 3) << 6 | (m & 7) << 3 | d & 7)
    def cmph(self, d, m):
        d, m = int(d[1:]), int(m[1:]); self.h(0x4500 | (d >> 3) << 7 | (m >> 3) << 6 | (m & 7) << 3 | d & 7)
    def nivel(self, d, t):          # d = nível do jogador r5 + deslocamento 0
        self.ldr_lit(d, NIVEL_T); self.alu('mul', d, 'r5'); self.ldr_lit(t, NIVEL); self.add_r(d, d, t)
    def altos(self, entra):
        if entra:
            for i in range(4): self.movh('r%d' % i, 'r%d' % (8 + i))
            self.push(['r0', 'r1', 'r2', 'r3'])
        else:
            self.pop(['r0', 'r1', 'r2', 'r3'])
            for i in range(4): self.movh('r%d' % (8 + i), 'r%d' % i)


def codigo(q):
    """q = números dos quadros: (H, V, D, ponta H, ponta V, ponta D)"""
    a = A(CODIGO)
    # ===== guia(r0 = raio, r1 = jogador) =====
    a.push(['r4', 'r5', 'r6', 'r7'], lr=True); a.movh('r4', 'r0'); a.movh('r5', 'r1')
    a.mov('r1', 0x89); a.ldrb_r('r0', 'r4', 'r1'); a.cmpi('r0', 0); a.bc('ne', 'tem')
    a.ldr_lit('r1', CONTA); a.ldrb_r('r0', 'r1', 'r5'); a.mov('r2', 1); a.alu('eor', 'r0', 'r2'); a.strb_r('r0', 'r1', 'r5')
    a.lsl('r1', 'r5', 1); a.add_r('r0', 'r0', 'r1'); a.addi('r0', 1); a.mov('r1', 0x89); a.strb_r('r0', 'r4', 'r1'); a.bl('ficha')
    a.mov('r0', 0); a.movh('r1', 'r7'); a.mov('r2', REC_T // 4)
    a.label('zera'); a.str_i('r0', 'r1', 0); a.addi('r1', 4); a.subi('r2', 1); a.bc('ne', 'zera')
    a.ldr_i('r0', 'r4', 8); a.mov('r1', 1); a.alu('and_', 'r0', 'r1'); a.lsl('r0', 'r0', 1); a.strb_i('r0', 'r7', 9)     # direção: 0 direita, 2 esquerda
    a.ldr_i('r0', 'r4', 8); a.mov('r1', 4); a.lsl('r1', 'r1', 8); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r4', 8)        # 0x400: o jogo não desenha; nós desenhamos
    a.bl('plano')
    # o Kirby vira para o lado em que o raio vai
    a.movh('r2', 'r7'); a.addi('r2', 20); a.ldrb_i('r1', 'r7', 0)
    a.label('vira'); a.cmpi('r1', 0); a.bc('eq', 'vive'); a.ldrb_i('r0', 'r2', 0); a.addi('r2', 1); a.subi('r1', 1); a.mov('r3', 1); a.alu('tst', 'r0', 'r3'); a.bc('ne', 'vira')
    a.lsr('r0', 'r0', 1); a.ldr_i('r2', 'r4', 0x70); a.ldr_i('r1', 'r2', 8); a.alu('bic', 'r1', 'r3'); a.alu('orr', 'r1', 'r0'); a.str_i('r1', 'r2', 8); a.b('vive')
    a.label('tem'); a.bl('ficha')
    a.label('vive')
    a.ldrb_i('r0', 'r7', 8); a.addi('r0', 1); a.strb_i('r0', 'r7', 8); a.cmpi('r0', VIDA); a.bc('ls', 'novo')
    a.ldr_i('r0', 'r4', 8); a.mov('r1', 0x10); a.lsl('r1', 'r1', 8); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r4', 8); a.b('rastro')
    a.label('novo'); a.ldrb_i('r0', 'r7', 2); a.cmpi('r0', 0); a.bfar('eq', 'rastro')
    a.label('mira')
    a.ldrh_i('r2', 'r7', 4); a.lsl('r2', 'r2', 8); a.ldr_i('r0', 'r4', 0x40); a.sub_r('r2', 'r2', 'r0')          # r2 = falta x, r3 = falta y (8.8)
    a.ldrh_i('r3', 'r7', 6); a.lsl('r3', 'r3', 8); a.ldr_i('r0', 'r4', 0x44); a.sub_r('r3', 'r3', 'r0')
    a.ldr_lit('r1', 0x400); a.add_r('r0', 'r2', 'r1'); a.lsl('r1', 'r1', 1); a.alu('cmp', 'r0', 'r1'); a.bc('hi', 'anda')
    a.lsr('r0', 'r1', 1); a.add_r('r0', 'r3', 'r0'); a.alu('cmp', 'r0', 'r1'); a.bc('hi', 'anda')
    # chegou no ponto
    a.ldrb_i('r0', 'r7', 1); a.addi('r0', 1); a.strb_i('r0', 'r7', 1); a.ldrb_i('r1', 'r7', 0); a.alu('cmp', 'r0', 'r1'); a.bc('hs', 'fimcaminho')
    a.bl('passo'); a.b('mira')
    a.label('fimcaminho')
    a.ldrb_i('r0', 'r7', 2); a.cmpi('r0', 3); a.bc('eq', 'porta'); a.cmpi('r0', 1); a.bc('ne', 'reto')
    a.ldrb_i('r0', 'r7', 3); a.addi('r0', 1); a.strb_i('r0', 'r7', 3); a.cmpi('r0', 4); a.bc('hs', 'reto')      # o inimigo andou: procura de novo
    a.bl('plano'); a.ldrb_i('r0', 'r7', 2); a.cmpi('r0', 0); a.bc('ne', 'mira')
    a.label('reto')
    a.mov('r0', 0); a.strb_i('r0', 'r7', 2); a.ldrb_i('r0', 'r7', 9); a.bl('delta'); a.lsl('r2', 'r0', 11); a.lsl('r3', 'r1', 11); a.b('anda')
    a.label('porta')                                                                                            # liga a chave da sala que a porta lê
    a.mov('r0', 0); a.strb_i('r0', 'r7', 2)
    a.nivel('r0', 'r1'); a.ldr_lit('r1', PORTA_NIVEL); a.ldrb_r('r2', 'r0', 'r1')
    a.ldr_i('r0', 'r7', 12); a.addi('r0', 0xB0); a.ldr_i('r0', 'r0', 0); a.ldrb_i('r1', 'r0', 4); a.mov('r0', 0); a.ldr_lit('r3', GETSLOT | 1); a.bl('chama')
    a.mov('r1', 1); a.str_i('r1', 'r0', 0)
    a.ldr_i('r0', 'r4', 8); a.ldr_lit('r1', 0x40800); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r4', 8); a.b('rastro')
    a.label('anda')
    for r_ in ('r2', 'r3'):
        a.ldr_lit('r0', VEL); a.alu('cmp', r_, 'r0'); a.bc('le', 'max' + r_); a.movh(r_, 'r0'); a.label('max' + r_)
        a.neg('r0', 'r0'); a.alu('cmp', r_, 'r0'); a.bc('ge', 'min' + r_); a.movh(r_, 'r0'); a.label('min' + r_)
    a.mov('r0', 0x50); a.strh_r('r2', 'r4', 'r0'); a.neg('r3', 'r3'); a.mov('r0', 0x52); a.strh_r('r3', 'r4', 'r0')
    # ----- rastro: guarda onde está e desenha os últimos RASTRO pontos -----
    a.label('rastro')
    a.ldrb_i('r0', 'r7', 8); a.mov('r1', RASTRO - 1); a.alu('and_', 'r0', 'r1'); a.lsl('r0', 'r0', 2); a.addi('r0', 44); a.add_r('r0', 'r0', 'r7')
    a.ldr_i('r1', 'r4', 0x40); a.lsr('r1', 'r1', 8); a.strh_i('r1', 'r0', 0); a.ldr_i('r1', 'r4', 0x44); a.lsr('r1', 'r1', 8); a.strh_i('r1', 'r0', 2)
    a.bl('desenha')
    a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r0']); a.bx('r0')
    a.label('chama'); a.bx('r3')
    a.label('ficha'); a.subi('r0', 1); a.lsl('r0', 'r0', 7); a.ldr_lit('r7', REC); a.add_r('r7', 'r7', 'r0'); a.bx('lr')
    # delta(r0 = direção) -> r0 = dx, r1 = dy (0 direita, 1 cima, 2 esquerda, 3 baixo)
    a.label('delta')
    a.mov('r1', 0); a.cmpi('r0', 0); a.bc('eq', 'd0'); a.cmpi('r0', 1); a.bc('eq', 'd1'); a.cmpi('r0', 2); a.bc('eq', 'd2')
    a.mov('r0', 0); a.mov('r1', 1); a.bx('lr')
    a.label('d0'); a.mov('r0', 1); a.bx('lr')
    a.label('d1'); a.mov('r0', 0); a.mov('r1', 1); a.neg('r1', 'r1'); a.bx('lr')
    a.label('d2'); a.mov('r0', 1); a.neg('r0', 'r0'); a.bx('lr')
    a.pool()

    # ===== passo: próximo ponto do caminho (r4 raio, r5 jogador, r7 ficha); junta esquina em diagonal se o outro canto está aberto =====
    a.label('passo')
    a.push(['r4', 'r5', 'r6'], lr=True)
    a.ldrb_i('r6', 'r7', 1); a.movh('r2', 'r7'); a.addi('r2', 20); a.ldrb_r('r0', 'r2', 'r6'); a.strb_i('r0', 'r7', 9); a.movh('r4', 'r0')
    a.addi('r6', 1); a.ldrb_i('r1', 'r7', 0); a.alu('cmp', 'r6', 'r1'); a.bc('hs', 'simples')
    a.ldrb_r('r3', 'r2', 'r6'); a.movh('r0', 'r3'); a.alu('eor', 'r0', 'r4'); a.mov('r1', 1); a.alu('tst', 'r0', 'r1'); a.bc('eq', 'simples')
    a.addi('r6', 1); a.ldrb_i('r1', 'r7', 0); a.ldrb_i('r0', 'r7', 2); a.cmpi('r0', 2); a.bc('lo', 'pode'); a.alu('cmp', 'r6', 'r1'); a.bc('hs', 'simples')
    a.label('pode')
    a.push(['r3']); a.movh('r0', 'r3'); a.bl('delta'); a.ldrb_i('r2', 'r7', 10); a.add_r('r0', 'r0', 'r2'); a.ldrb_i('r2', 'r7', 11); a.add_r('r1', 'r1', 'r2'); a.bl('tipode'); a.pop(['r3'])
    a.cmpi('r0', 0); a.bc('ne', 'simples')
    a.strb_i('r3', 'r7', 9); a.push(['r4']); a.movh('r0', 'r3'); a.bl('move'); a.pop(['r4']); a.ldrb_i('r0', 'r7', 1); a.addi('r0', 1); a.strb_i('r0', 'r7', 1)
    a.label('simples'); a.movh('r0', 'r4'); a.bl('move')
    a.ldrb_i('r0', 'r7', 10); a.lsl('r0', 'r0', 4); a.addi('r0', 8); a.strh_i('r0', 'r7', 4); a.ldrb_i('r0', 'r7', 11); a.lsl('r0', 'r0', 4); a.addi('r0', 8); a.strh_i('r0', 'r7', 6)
    # último ponto de um objeto: o centro dele, não o do bloco
    a.ldrb_i('r0', 'r7', 2); a.cmpi('r0', 1); a.bc('ne', 'passou'); a.ldrb_i('r0', 'r7', 1); a.addi('r0', 1); a.ldrb_i('r1', 'r7', 0); a.alu('cmp', 'r0', 'r1'); a.bc('lo', 'passou')
    a.ldr_i('r0', 'r7', 16); a.str_i('r0', 'r7', 4)
    a.label('passou'); a.pop(['r4', 'r5', 'r6']); a.pop(['r0']); a.bx('r0')
    a.label('move')
    a.push([], lr=True); a.bl('delta'); a.ldrb_i('r2', 'r7', 10); a.add_r('r2', 'r2', 'r0'); a.strb_i('r2', 'r7', 10); a.ldrb_i('r2', 'r7', 11); a.add_r('r2', 'r2', 'r1'); a.strb_i('r2', 'r7', 11)
    a.pop(['r0']); a.bx('r0')
    # tipode(r0 = x, r1 = y) -> r0 = TIPO do bloco
    a.label('tipode')
    a.nivel('r2', 'r3'); a.movh('r3', 'r2'); a.addi('r3', 0xBC); a.ldrh_i('r3', 'r3', 0); a.lsr('r3', 'r3', 4); a.alu('mul', 'r1', 'r3'); a.add_r('r1', 'r1', 'r0')
    a.ldr_lit('r3', PORTA_NIVEL); a.ldrb_r('r2', 'r2', 'r3'); a.ldr_lit('r3', 1950); a.alu('mul', 'r2', 'r3'); a.ldr_lit('r3', MAPA); a.add_r('r2', 'r2', 'r3')
    a.ldrb_r('r1', 'r2', 'r1'); a.ldr_lit('r3', TIPO); a.ldrb_r('r0', 'r3', 'r1'); a.bx('lr')
    a.pool()

    # ===== plano: acha o alvo e escreve o caminho na ficha =====
    # pilha: 0 bloco 1 bloco do chão 2 porta 3 limite 4 começo da linha do chão 5 fim dela 6 raio 7 jogador 8 ficha 9 fim da fila 10 frente
    a.label('plano')
    a.push(['r4', 'r5', 'r6', 'r7'], lr=True); a.altos(True); a.subsp(48)
    a.spw('r4', 6); a.spw('r5', 7); a.spw('r7', 8)
    a.mov('r0', 0); a.strb_i('r0', 'r7', 0); a.strb_i('r0', 'r7', 1); a.strb_i('r0', 'r7', 2); a.mov('r1', 0); a.subi('r1', 1); a.spw('r1', 0); a.spw('r1', 1); a.spw('r1', 2)
    a.mov('r1', LIM); a.ldrb_i('r0', 'r7', 3); a.cmpi('r0', 0); a.bc('eq', 'longo'); a.mov('r1', LIM2); a.label('longo'); a.spw('r1', 3)
    a.ldr_lit('r1', PAI); a.ldr_lit('r2', TAM // 16); a.mov('r3', 0); a.mov('r4', 0); a.mov('r5', 0)
    a.label('limpa'); a.h(0xC139); a.subi('r2', 1); a.bc('ne', 'limpa')                                          # stmia r1!, {r0, r3, r4, r5}
    a.spr('r5', 7); a.nivel('r6', 'r0')                                                                          # r6 = nível
    a.movh('r0', 'r6'); a.addi('r0', 0xBC); a.ldrh_i('r1', 'r0', 0); a.lsr('r1', 'r1', 4); a.movh('r9', 'r1'); a.ldrh_i('r2', 'r0', 2); a.lsr('r2', 'r2', 4); a.alu('mul', 'r2', 'r1'); a.movh('r10', 'r2')
    a.ldr_lit('r0', PORTA_NIVEL); a.ldrb_r('r6', 'r6', 'r0'); a.ldr_lit('r0', 1950); a.alu('mul', 'r0', 'r6'); a.ldr_lit('r1', MAPA); a.add_r('r0', 'r0', 'r1'); a.movh('r8', 'r0')
    # --- alvos com corpo: r6 = lista, r7 = número ---
    a.lsl('r6', 'r6', 8); a.ldr_lit('r0', LISTA); a.add_r('r6', 'r6', 'r0'); a.mov('r7', 0)
    a.label('objeto')
    a.lsl('r0', 'r7', 2); a.ldr_r('r4', 'r6', 'r0'); a.cmpi('r4', 0); a.bfar('eq', 'comeca')
    a.mov('r0', 0x82); a.ldrb_r('r0', 'r4', 'r0')
    a.spr('r1', 8); a.addi('r1', SO_BICHO); a.ldrb_i('r1', 'r1', 0); a.cmpi('r1', 0); a.bc('eq', 'todos')
    a.cmpi('r0', 0x36); a.bc('eq', 'outro0'); a.cmpi('r0', 0x52); a.bc('hi', 'outro0'); a.cmpi('r1', 2); a.bc('eq', 'comchefe'); a.cmpi('r0', 0x37); a.bc('hi', 'outro0')
    a.label('comchefe')                                                                     # 0x36 Shadow Kirby, 0x38 em diante subchefes, chefes e objetos
    a.ldrb_i('r1', 'r4', 0); a.cmpi('r1', 1); a.bc('ne', 'outro0')
    a.ldr_i('r1', 'r4', 8); a.ldr_lit('r2', 0x1200); a.alu('tst', 'r1', 'r2'); a.bc('ne', 'outro0')
    a.mov('r3', 0x60); a.spr('r2', 6); a.ldrh_r('r2', 'r2', 'r3'); a.ldrh_r('r1', 'r4', 'r3'); a.alu('cmp', 'r1', 'r2'); a.bc('ne', 'outro0')
    a.nivel('r2', 'r1')
    for eixo, cam, tam in ((0x40, CAMERA, 240), (0x44, CAMERA + 4, 160)):
        a.ldr_i('r1', 'r4', eixo); a.ldr_i('r3', 'r2', cam); a.sub_r('r1', 'r1', 'r3'); a.asr('r1', 'r1', 8); a.cmpi('r1', tam); a.bc('hs', 'outro0')
    a.b('todos')
    a.label('outro0'); a.b('outro')
    a.label('todos')
    a.cmpi('r0', 0x71); a.bc('ne', 'naoporta')
    a.mov('r0', 0xB4); a.ldrb_r('r0', 'r4', 'r0'); a.mov('r1', 2); a.alu('tst', 'r0', 'r1'); a.bfar('ne', 'outro')
    a.ldr_i('r0', 'r4', 0x44); a.asr('r0', 'r0', 8); a.subi('r0', 8); a.bl('lugar'); a.bc('hs', 'outro1'); a.mov('r1', 0x7E); a.strb_r('r1', 'r3', 'r0')
    a.movh('r1', 'r9'); a.sub_r('r0', 'r0', 'r1'); a.bc('mi', 'outro1'); a.mov('r1', 0x7E); a.strb_r('r1', 'r3', 'r0')
    a.spr('r0', 8); a.str_i('r4', 'r0', 12)
    a.label('outro1'); a.b('outro')
    a.label('naoporta')
    for t in INVENCIVEL: a.cmpi('r0', t); a.bc('eq', 'outro1')
    a.cmpi('r0', 0x52); a.bc('hi', 'naobicho'); a.mov('r1', 0x80); a.ldrsh('r1', 'r4', 'r1'); a.cmpi('r1', 0); a.bc('gt', 'serve'); a.b('outro')
    a.label('naobicho')
    for t in PEDRAS: a.cmpi('r0', t); a.bc('eq', 'pedrona')
    a.cmpi('r0', 0x6D); a.bc('eq', 'botao'); a.cmpi('r0', 0x86); a.bc('ne', 'outro1')
    a.label('botao'); a.mov('r1', 0x78); a.ldr_r('r1', 'r4', 'r1'); a.ldr_lit('r2', BOTAO_SOLTO); a.alu('cmp', 'r1', 'r2'); a.bc('ne', 'outro')
    a.label('serve')                                                                                            # o golpe do raio (0x400) pega nele?
    a.ldr_i('r1', 'r4', 0x5C); a.mov('r2', 4); a.lsl('r2', 'r2', 8); a.spr('r3', 8); a.addi('r3', SO_BICHO); a.ldrb_i('r3', 'r3', 0); a.cmpi('r3', 2); a.bc('ne', 'raioele'); a.lsl('r2', 'r2', 2)   # a mão bate com 0x1000
    a.label('raioele'); a.alu('tst', 'r1', 'r2'); a.bc('ne', 'outro')
    a.label('pedrona')
    a.mov('r1', 0x3D); a.ldrsb('r0', 'r4', 'r1'); a.mov('r1', 0x3F); a.ldrsb('r1', 'r4', 'r1'); a.add_r('r0', 'r0', 'r1'); a.asr('r0', 'r0', 1); a.ldr_i('r1', 'r4', 0x44); a.asr('r1', 'r1', 8); a.add_r('r0', 'r0', 'r1')
    a.bl('lugar'); a.bc('hs', 'outro'); a.mov('r1', 0x80); a.alu('orr', 'r1', 'r7'); a.strb_r('r1', 'r3', 'r0')
    a.label('outro'); a.addi('r7', 1); a.cmpi('r7', 31); a.bc('hi', 'comeca'); a.b('objeto')
    # lugar(r0 = y em pixels; r4 = objeto) -> r0 = posição no mapa, r3 = PAI, carry ligado = fora da sala
    a.label('lugar')
    a.asr('r0', 'r0', 4); a.bc('mi', 'fora'); a.movh('r1', 'r9'); a.alu('mul', 'r0', 'r1'); a.ldr_i('r2', 'r4', 0x40); a.asr('r2', 'r2', 12); a.alu('cmp', 'r2', 'r1'); a.bc('hs', 'fora')
    a.add_r('r0', 'r0', 'r2'); a.ldr_lit('r3', PAI); a.movh('r1', 'r10'); a.alu('cmp', 'r0', 'r1'); a.bx('lr')
    a.label('fora'); a.mov('r0', 0); a.cmpi('r0', 0); a.bx('lr')
    a.pool()
    # --- busca: r4 = PAI, r5 = bloco atual, r6 = próximo da fila, r11 = fim da fila ---
    a.label('comeca')
    a.spr('r4', 6); a.ldr_i('r0', 'r4', 0x44); a.asr('r0', 'r0', 8); a.bl('lugar'); a.bfar('hs', 'saiplano')
    a.spr('r7', 8); a.ldr_i('r1', 'r4', 0x40); a.lsr('r1', 'r1', 12); a.strb_i('r1', 'r7', 10); a.ldr_i('r2', 'r4', 0x44); a.lsr('r2', 'r2', 12); a.strb_i('r2', 'r7', 11)
    a.addi('r2', 1); a.movh('r5', 'r9'); a.alu('mul', 'r2', 'r5'); a.spw('r2', 4); a.add_r('r2', 'r2', 'r5'); a.spw('r2', 5)
    a.movh('r4', 'r3'); a.lsl('r1', 'r1', 16); a.alu('orr', 'r1', 'r0')
    a.ldrb_r('r2', 'r4', 'r0'); a.cmpi('r2', 0x80); a.bc('lo', 'longe')
    a.bl('centro'); a.ldr_i('r0', 'r7', 16); a.str_i('r0', 'r7', 4); a.mov('r0', 1); a.strb_i('r0', 'r7', 2); a.b('saiplano')   # já está em cima dele
    a.label('longe')
    a.mov('r2', 5); a.strb_r('r2', 'r4', 'r0'); a.ldr_lit('r6', FILAB); a.str_i('r1', 'r6', 0); a.movh('r0', 'r6'); a.addi('r0', 4); a.movh('r11', 'r0')
    a.ldr_lit('r0', FILAB + 4 * FILAB_N); a.spw('r0', 9); a.ldrb_i('r0', 'r7', 9); a.spw('r0', 10)
    a.label('tira')
    a.cmph('r6', 'r11'); a.bc('hs', 'acabou'); a.h(0xCE20)                                                       # ldmia r6!, {r5}
    a.lsr('r0', 'r5', 24); a.spr('r1', 3); a.alu('cmp', 'r0', 'r1'); a.bc('hs', 'acabou')
    a.mov('r7', 0)
    a.label('lado')                                                                                             # ordem: frente, cima, trás, baixo
    a.mov('r3', 1); a.alu('and_', 'r3', 'r7'); a.bc('ne', 'vert'); a.spr('r3', 10); a.add_r('r3', 'r3', 'r7'); a.mov('r0', 3); a.alu('and_', 'r3', 'r0'); a.b('temlado')
    a.label('vert'); a.movh('r3', 'r7')
    a.label('temlado')
    a.lsl('r1', 'r5', 16); a.lsr('r1', 'r1', 16); a.lsl('r2', 'r5', 8); a.lsr('r2', 'r2', 24)                       # r1 = posição, r2 = x
    a.cmpi('r3', 0); a.bc('eq', 'pd'); a.cmpi('r3', 1); a.bc('eq', 'pc'); a.cmpi('r3', 2); a.bc('eq', 'pe')
    a.movh('r0', 'r9'); a.add_r('r1', 'r1', 'r0'); a.cmph('r1', 'r10'); a.bc('hs', 'prox1'); a.b('viu')
    a.label('pd'); a.addi('r1', 1); a.addi('r2', 1); a.cmph('r2', 'r9'); a.bc('hs', 'prox1'); a.b('viu')
    a.label('pc'); a.movh('r0', 'r9'); a.sub_r('r1', 'r1', 'r0'); a.bc('mi', 'prox1'); a.b('viu')
    a.label('pe'); a.subi('r1', 1); a.subi('r2', 1); a.bc('mi', 'prox1'); a.b('viu')
    a.label('prox1'); a.b('proximo')
    a.label('viu')                                                                                              # r1 = vizinho, r2 = x dele, r3 = direção
    a.ldrb_r('r0', 'r4', 'r1'); a.cmpi('r0', 0); a.bc('eq', 'virgem'); a.cmpi('r0', 0x80); a.bc('hs', 'alvo'); a.cmpi('r0', 0x7E); a.bc('ne', 'prox1')
    a.addi('r3', 1); a.strb_r('r3', 'r4', 'r1'); a.spr('r0', 2); a.cmpi('r0', 0); a.bc('ge', 'prox1'); a.spw('r1', 2); a.b('proximo')
    a.label('virgem')
    a.movh('r0', 'r8'); a.ldrb_r('r0', 'r0', 'r1'); a.push(['r1']); a.ldr_lit('r1', TIPO); a.ldrb_r('r0', 'r1', 'r0'); a.pop(['r1'])
    a.cmpi('r0', 0); a.bc('ne', 'fechado')
    a.addi('r3', 1); a.strb_r('r3', 'r4', 'r1')
    a.lsl('r2', 'r2', 16); a.alu('orr', 'r1', 'r2'); a.lsr('r0', 'r5', 24); a.addi('r0', 1); a.lsl('r0', 'r0', 24); a.alu('orr', 'r1', 'r0')
    a.movh('r0', 'r11'); a.spr('r2', 9); a.alu('cmp', 'r0', 'r2'); a.bc('hs', 'proximo'); a.str_i('r1', 'r0', 0); a.addi('r0', 4); a.movh('r11', 'r0'); a.b('proximo')
    a.label('fechado')
    a.cmpi('r0', 2); a.bc('ne', 'muro'); a.spr('r0', 8); a.addi('r0', SO_BICHO); a.ldrb_i('r0', 'r0', 0); a.cmpi('r0', 0); a.bc('eq', 'bloco')
    a.label('muro'); a.mov('r0', 0x7F); a.strb_r('r0', 'r4', 'r1'); a.b('proximo')
    a.label('bloco')
    a.addi('r3', 1); a.strb_r('r3', 'r4', 'r1'); a.mov('r2', 0)
    a.spr('r0', 4); a.alu('cmp', 'r1', 'r0'); a.bc('lo', 'normal'); a.spr('r0', 5); a.alu('cmp', 'r1', 'r0'); a.bc('hs', 'normal')
    a.spr('r0', 1); a.cmpi('r0', 0); a.bc('ge', 'proximo'); a.spw('r1', 1); a.b('proximo')                             # chão onde ele pisa
    a.label('normal'); a.spr('r0', 0); a.cmpi('r0', 0); a.bc('ge', 'proximo'); a.spw('r1', 0)
    a.lsr('r0', 'r5', 24); a.addi('r0', 1 + FOLGA); a.spr('r2', 3); a.alu('cmp', 'r0', 'r2'); a.bc('hs', 'proximo'); a.spw('r0', 3)
    a.label('proximo'); a.addi('r7', 1); a.cmpi('r7', 4); a.bc('hs', 'tira1'); a.b('lado')
    a.label('tira1'); a.b('tira')
    a.pool()
    a.label('alvo')
    a.movh('r2', 'r0'); a.push(['r1']); a.movh('r0', 'r8'); a.ldrb_r('r0', 'r0', 'r1'); a.ldr_lit('r1', TIPO); a.ldrb_r('r0', 'r1', 'r0'); a.pop(['r1']); a.cmpi('r0', 1); a.bc('eq', 'proximo')
    a.addi('r3', 1); a.strb_r('r3', 'r4', 'r1'); a.push(['r1']); a.h(0x9F09); a.bl('centro'); a.pop(['r1'])   # ldr r7, [sp, #36] = ficha
    a.mov('r3', 1); a.b('volta')
    a.label('acabou')
    a.spr('r7', 8)
    for k, tipo in ((0, 2), (2, 3), (1, 2)): a.mov('r3', tipo); a.spr('r1', k); a.cmpi('r1', 0); a.bc('ge', 'volta')
    a.label('saiplano1'); a.b('saiplano')
    # --- do alvo (r1) até o começo: r3 = tipo, r7 = ficha; conta, depois escreve de trás para a frente ---
    a.label('volta')
    a.strb_i('r3', 'r7', 2); a.movh('r6', 'r1'); a.mov('r5', 0)
    a.label('conta'); a.ldrb_r('r0', 'r4', 'r1'); a.cmpi('r0', 5); a.bc('eq', 'contou'); a.addi('r5', 1); a.bl('atras'); a.b('conta')
    a.label('contou')
    a.movh('r1', 'r6'); a.movh('r6', 'r5'); a.cmpi('r3', 3); a.bc('ne', 'todo'); a.subi('r6', 1)                       # porta: para um bloco antes
    a.label('todo'); a.strb_i('r6', 'r7', 0)
    a.label('escreve'); a.cmpi('r5', 0); a.bc('eq', 'escreveu'); a.subi('r5', 1); a.ldrb_r('r0', 'r4', 'r1'); a.subi('r0', 1); a.movh('r2', 'r7'); a.addi('r2', 20); a.strb_r('r0', 'r2', 'r5'); a.addi('r0', 1); a.bl('atras'); a.b('escreve')
    a.label('escreveu')
    a.spr('r4', 6); a.spr('r5', 7); a.cmpi('r6', 0); a.bc('eq', 'parado'); a.bl('passo'); a.b('saiplano')
    a.label('parado'); a.ldr_i('r0', 'r4', 0x40); a.lsr('r0', 'r0', 8); a.strh_i('r0', 'r7', 4); a.ldr_i('r0', 'r4', 0x44); a.lsr('r0', 'r0', 8); a.strh_i('r0', 'r7', 6)
    a.label('saiplano'); a.addsp(48); a.altos(False); a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r0']); a.bx('r0')
    # atras(r0 = direção + 1, r1 = posição) -> r1 = de onde veio
    a.label('atras')
    a.cmpi('r0', 1); a.bc('eq', 'a0'); a.cmpi('r0', 2); a.bc('eq', 'a1'); a.cmpi('r0', 3); a.bc('eq', 'a2')
    a.movh('r2', 'r9'); a.sub_r('r1', 'r1', 'r2'); a.bx('lr')
    a.label('a0'); a.subi('r1', 1); a.bx('lr')
    a.label('a1'); a.movh('r2', 'r9'); a.add_r('r1', 'r1', 'r2'); a.bx('lr')
    a.label('a2'); a.addi('r1', 1); a.bx('lr')
    # centro(r2 = 0x80 | número, r7 = ficha): guarda o meio do alvo (+16, +18) e quem é ele (+12) na ficha
    a.label('centro')
    a.push(['r4', 'r5'], lr=True)
    a.lsl('r2', 'r2', 27); a.lsr('r2', 'r2', 25); a.movh('r0', 'r8'); a.ldr_lit('r1', MAPA); a.sub_r('r0', 'r0', 'r1')   # nível = (mapa - MAPA) / 1950
    a.mov('r4', 0); a.ldr_lit('r1', 1950)
    a.label('divide'); a.cmpi('r0', 0); a.bc('eq', 'dividiu'); a.sub_r('r0', 'r0', 'r1'); a.addi('r4', 1); a.b('divide')
    a.label('dividiu'); a.lsl('r4', 'r4', 8); a.add_r('r4', 'r4', 'r2'); a.ldr_lit('r0', LISTA); a.ldr_r('r4', 'r4', 'r0')
    a.ldr_i('r0', 'r4', 0x40); a.asr('r0', 'r0', 8); a.strh_i('r0', 'r7', 16)
    a.mov('r1', 0x3D); a.ldrsb('r0', 'r4', 'r1'); a.mov('r1', 0x3F); a.ldrsb('r1', 'r4', 'r1'); a.add_r('r0', 'r0', 'r1'); a.asr('r0', 'r0', 1); a.ldr_i('r1', 'r4', 0x44); a.asr('r1', 'r1', 8); a.add_r('r0', 'r0', 'r1'); a.strh_i('r0', 'r7', 18); a.str_i('r4', 'r7', 12)
    a.pop(['r4', 'r5']); a.pop(['r0']); a.bx('r0')
    a.pool()

    # ===== desenha: r4 raio, r7 ficha. Pontos do rastro, do mais velho ao mais novo; pilha 0..9 = sprite, 10 = base x, 11 = base y =====
    a.label('desenha')
    a.push(['r4', 'r5', 'r6', 'r7'], lr=True); a.subsp(52); a.spw('r7', 12)
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r5', 'r0', 0); a.ldr_lit('r1', 0x1A8); a.alu('mul', 'r1', 'r5'); a.ldr_lit('r0', KIRBYS + 0x60); a.ldrh_r('r0', 'r0', 'r1'); a.mov('r1', 0x60); a.ldrh_r('r1', 'r4', 'r1')
    a.alu('cmp', 'r0', 'r1'); a.bfar('ne', 'desenhou')
    a.nivel('r0', 'r1'); a.ldr_lit('r2', TREME)
    a.ldr_i('r1', 'r0', TELA); a.asr('r1', 'r1', 8); a.mov('r3', 0); a.ldrsb('r3', 'r2', 'r3'); a.sub_r('r1', 'r1', 'r3'); a.spw('r1', 10)
    a.ldr_i('r1', 'r0', TELA + 4); a.asr('r1', 'r1', 8); a.mov('r3', 1); a.ldrsb('r3', 'r2', 'r3'); a.sub_r('r1', 'r1', 'r3'); a.spw('r1', 11)
    a.movh('r0', 'r4'); a.addi('r0', 0x10); a.addspr('r1', 0)
    for _ in range(2): a.h(0xC86C); a.h(0xC16C)                                                                  # ldmia r0!, {r2, r3, r5, r6}; stmia r1!, o mesmo
    a.h(0xC80C); a.h(0xC10C)
    a.ldrb_i('r6', 'r7', 8); a.movh('r5', 'r6'); a.subi('r5', RASTRO - 2); a.cmpi('r5', 2); a.bc('ge', 'risco'); a.mov('r5', 2)       # r5 = ponto, r6 = último
    a.label('risco')
    a.alu('cmp', 'r5', 'r6'); a.bc('hi', 'desenhou')
    a.movh('r0', 'r5'); a.bl('ponto'); a.movh('r2', 'r0'); a.movh('r3', 'r1'); a.push(['r2', 'r3']); a.movh('r0', 'r5'); a.subi('r0', 1); a.bl('ponto'); a.pop(['r2', 'r3'])   # r0,r1 = antes; r2,r3 = agora
    a.push(['r4', 'r5'])
    a.sub_r('r4', 'r2', 'r0'); a.sub_r('r5', 'r3', 'r1')                                                          # quanto andou
    a.add_r('r0', 'r0', 'r2'); a.asr('r0', 'r0', 1); a.add_r('r1', 'r1', 'r3'); a.asr('r1', 'r1', 1); a.bl('risca')
    a.pop(['r4', 'r5']); a.spr('r7', 12); a.addi('r5', 1); a.b('risco')
    a.label('desenhou'); a.addsp(52); a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r0']); a.bx('r0')
    a.label('ponto')
    a.mov('r1', RASTRO - 1); a.alu('and_', 'r0', 'r1'); a.lsl('r0', 'r0', 2); a.addi('r0', 44); a.add_r('r1', 'r0', 'r7'); a.ldrh_i('r0', 'r1', 0); a.ldrh_i('r1', 'r1', 2); a.bx('lr')
    # risca(r0, r1 = meio; r2, r3 = fim; r4, r5 = quanto andou); a pilha tem r4, r5 empurrados: sprite em sp + 12 (lr) + ...
    a.label('risca')
    a.push([], lr=True)                                                                                         # [sp] lr, 4 r4, 8 r5 (contador), 12.. sprite
    a.spr('r7', 2); a.alu('cmp', 'r7', 'r6'); a.bc('ne', 'corpo'); a.movh('r0', 'r2'); a.movh('r1', 'r3')               # o último é a ponta da flecha
    a.label('corpo')
    # em cima do próprio Kirby não desenha: sai da ponta do dedo (ou de cima da coroa), sem cobrir a luva
    a.spr('r2', 1); a.ldr_i('r2', 'r2', 0x70); a.ldr_i('r3', 'r2', 0x44); a.asr('r3', 'r3', 8); a.sub_r('r3', 'r1', 'r3'); a.addi('r3', 12); a.cmpi('r3', 24); a.bc('hi', 'longedele')
    a.ldr_i('r3', 'r2', 0x40); a.asr('r3', 'r3', 8); a.sub_r('r3', 'r0', 'r3'); a.addi('r3', 21); a.cmpi('r3', 42); a.bc('ls', 'riscou')
    a.label('longedele')
    a.spr('r2', 13); a.sub_r('r0', 'r0', 'r2'); a.spr('r2', 14); a.sub_r('r1', 'r1', 'r2')
    a.addspr('r3', 3); a.strh_i('r0', 'r3', 0x10); a.strh_i('r1', 'r3', 0x12)
    a.mov('r0', 0); a.alu('cmp', 'r4', 'r0'); a.bc('ge', 'dxp'); a.mov('r0', 4); a.label('dxp'); a.cmpi('r5', 0); a.bc('ge', 'dyp'); a.addi('r0', 8); a.label('dyp')   # espelhos: 4 = x, 8 = y (<< 8)
    a.movh('r1', 'r4'); a.alu('orr', 'r1', 'r5'); a.bc('eq', 'riscou')                                             # parado
    a.cmpi('r4', 0); a.bc('ge', 'ax'); a.neg('r4', 'r4'); a.label('ax'); a.cmpi('r5', 0); a.bc('ge', 'ay'); a.neg('r5', 'r5'); a.label('ay')
    a.mov('r2', 2); a.lsl('r1', 'r5', 1); a.alu('cmp', 'r4', 'r1'); a.bc('le', 'naoh'); a.mov('r2', 0); a.label('naoh')
    a.lsl('r1', 'r4', 1); a.alu('cmp', 'r5', 'r1'); a.bc('le', 'naov'); a.mov('r2', 1); a.label('naov')
    a.alu('cmp', 'r7', 'r6'); a.bc('ne', 'meio'); a.addi('r2', 3); a.b('poe')
    a.label('meio')                                                                                             # ziguezague: um sim, um não, espelhado
    a.cmpi('r2', 2); a.bc('eq', 'poe'); a.mov('r0', 1); a.alu('and_', 'r0', 'r7'); a.lsl('r0', 'r0', 2); a.cmpi('r2', 0); a.bc('ne', 'poe'); a.lsl('r0', 'r0', 1)
    a.label('poe')
    a.lsl('r0', 'r0', 8); a.ldr_i('r1', 'r3', 8); a.mov('r4', 12); a.lsl('r4', 'r4', 8); a.alu('bic', 'r1', 'r4'); a.alu('orr', 'r1', 'r0'); a.str_i('r1', 'r3', 8)
    assert list(q) == list(range(q[0], q[0] + 6)); a.ldr_lit('r0', q[0]); a.add_r('r0', 'r0', 'r2'); a.str_i('r0', 'r3', 4)
    a.movh('r0', 'r3'); a.ldr_lit('r3', SPRITE | 1); a.bl('chama')
    a.label('riscou'); a.pop(['r0']); a.bx('r0')
    a.pool()

    # ===== acha(r0 = kirby) -> r0 = inimigo COMUM mais perto (a mesma busca do raio, por caminho aberto), ou 0 =====
    # A ficha fica na pilha: a busca só usa os primeiros 44 bytes. O Kirby vira para o lado do inimigo.
    a.label('acha2'); a.mov('r1', 2); a.b('busca')                                                               # para a mini mão: também chefes, e o Kirby não vira
    a.label('acha'); a.mov('r1', 1)
    a.label('busca')
    a.push(['r4', 'r5', 'r6', 'r7'], lr=True); a.movh('r3', 'r1'); a.subsp(48); a.movh('r4', 'r0'); a.mov('r1', 0x56); a.ldrb_r('r5', 'r4', 'r1'); a.addspr('r7', 0)
    a.mov('r0', 0); a.movh('r1', 'r7'); a.mov('r2', 12)
    a.label('zera2'); a.str_i('r0', 'r1', 0); a.addi('r1', 4); a.subi('r2', 1); a.bc('ne', 'zera2')
    a.mov('r1', SO_BICHO); a.strb_r('r3', 'r7', 'r1')
    a.ldr_i('r0', 'r4', 8); a.mov('r1', 1); a.alu('and_', 'r0', 'r1'); a.lsl('r0', 'r0', 1); a.strb_i('r0', 'r7', 9)
    a.bl('plano')
    a.mov('r0', 0); a.ldrb_i('r1', 'r7', 2); a.cmpi('r1', 1); a.bc('ne', 'achou')
    a.ldr_i('r0', 'r7', 12); a.mov('r1', SO_BICHO); a.ldrb_r('r1', 'r7', 'r1'); a.cmpi('r1', 2); a.bc('eq', 'achou'); a.ldr_i('r1', 'r0', 0x40); a.ldr_i('r2', 'r4', 0x40); a.mov('r3', 1); a.alu('cmp', 'r1', 'r2'); a.bc('eq', 'achou'); a.bc('lt', 'esq'); a.ldr_i('r1', 'r4', 8); a.alu('bic', 'r1', 'r3'); a.b('virou')
    a.label('esq'); a.ldr_i('r1', 'r4', 8); a.alu('orr', 'r1', 'r3')
    a.label('virou'); a.str_i('r1', 'r4', 8)
    a.label('achou'); a.addsp(48); a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r1']); a.bx('r1')
    a.pool()
    return a


def monta(q):
    while True:
        a, pc, novos = codigo(q), CODIGO, set()
        for i, (k, v) in enumerate(a.items):
            if k == 'bc' and not -256 <= a.labels[v[1]] - pc - 4 < 256: novos.add(a.onde[i])
            pc += a._size((k, v))
        if not novos: return a.build(), a.labels
        LONGE.update(novos)


def desenhos(fase):
    """16 blocos: pedaço deitado (16x8), em pé (8x16), diagonal (16x16) e as três pontas de flecha, para a direita / baixo"""
    def onda(x, y):             # deitado: sem tampa nas pontas (os pedaços emendam); de -A a +A em 8 pixels, o próximo vem espelhado
        if not 3 <= x <= 12: return 0
        u = (x - 3.5) / 8; c = A * (2 * u - 1) + (B if .3 < u < .7 else 0); return cor(abs(y - 3.5 - c))
    def reta(x, y):             # diagonal, também sem tampa
        u = (x + y - 7) / 16; return cor(abs(x - y) / 2 ** .5 + (.35 if fase else 0)) if -.12 <= u <= 1.12 else 0
    cor = lambda d: 8 if d < .8 else 12 if d < 1.8 else 14 if d < 2.8 else 0
    A, B = (1, .4) if fase == 0 else (.5, -.8)
    faz = lambda f, w, h: [[f(x, y) for x in range(w)] for y in range(h)]
    vira = lambda g: [list(l) for l in zip(*g)]
    def flecha(n, tam, deita):      # triângulo com a ponta em n; o mais claro no meio
        g = [[0] * tam for _ in range(8 if deita else 16)]
        for y in range(len(g)):
            for x in range(tam):
                u, v = (12.5 - x, abs(y - 3.5)) if deita else (((24.5 - x - y) / 2 ** .5), abs(x - y) / 2 ** .5)
                if u < 0 or u > (9 if deita else 11): continue
                k = min(u * (.5 if deita else .6) - v, (8.6 if deita else 10.6) - u)
                g[y][x] = 0 if k < -.5 else 14 if k < .6 else 12 if k < 2 else 8
        return g
    h, d = faz(onda, 16, 8), faz(reta, 16, 16)
    return [h, vira(h), d, flecha(0, 16, True), vira(flecha(0, 16, True)), flecha(0, 16, False)]
