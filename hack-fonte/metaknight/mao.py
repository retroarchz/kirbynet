"""Mini Master Hand do Kirby preto (tecla V no site): companheira que flutua atrás dele, como o Chao (Cheese) da Cream no Sonic
Advance 2: vai sozinha no inimigo mais perto e volta. Golpes da Master Hand do jogo: soco lateral, soco de pedra, tiro de dedo e
agarrão. NÃO é invencível: tem HPMAX de vida, inimigos e tiros a machucam; derrotada, só volta depois de se recuperar guardada.
Corda com plataforma pendurada (objeto 0x7B): sem inimigo por perto, ela serra a corda uns 3 segundos e meio e a plataforma cai.
Nunca com um Kirby em cima (embaixo costuma ser buraco): não começa, e se ele subir no meio continua serrando até ele sair.
Blocos: com o Kirby parado 2 segundos perto de blocos quebráveis (qualquer tipo, até os de metal), ela tira um por um, de cima para
baixo: desce, agarra, sobe com ele e joga fora. Só os que dá para alcançar pelo ar, nunca o que está debaixo de um Kirby; inimigo vem antes.
Vale para o Kirby preto e para o Meta Knight. Bate em chefes também, com dano normal (soco 3, pedra 4, bala 1, agarrão 4; inimigo comum tem 2, chefe 30 a 80).

Tudo roda no gancho de cada quadro do Kirby (chamado por aponta.gatilho) e o estado fica em ESTADO: igual em todos os aparelhos no
multiplayer. O golpe é o "puft" do aponta.py: o tiro do Laser invisível em cima do alvo, com o poder do golpe."""
import struct
import guia, mao_arte, raio_arte
from guia import A, SO_BICHO, INVENCIVEL

CODIGO, LIMITE = 0x08F4C000, 0x08F4E000
BLOCOS, BLOCOS_FIM = 0x08F4E000, 0x08F51000
ESTADO, TAM = 0x0203CD00, 0xC0
MAOKEY, LIGADA = 0x0203FFF0, 0x0203FFF4      # 1 byte por jogador: tecla V agora (mundo.py / kirbymundo.js); mão chamada
VRAM, VHEAP, SEG0 = 0x06017800, 0x030064B0, 112   # 16 blocos por jogador no fim da memória de vídeo, reservados na lista do jogo
ANIM = 0x157
HPMAX, HPMIN, CURA = 6, 3, 250
SOM_SOCO, SOM_TIRO, SOM_CHAO, SOM_GARRA, SOM_DOR, SOM_SAI = 0x176, 0x177, 0x199, 0x19A, 304, 0x1FE
KIRBYS, LOCAL, TREME = 0x02020EE0, 0x0203AD3C, 0x0203AD18
PASSO_ANIM, MOSTRA, SOM, TREMOR, EFEITO, LASER = 0x08155128, 0x0815604C, 0x0815011C, 0x0806FE64, 0x0808AE30, 0x0807BCE0
FILEIRA, NCORES = 14, 0x02022EA0              # cores: fileira 14 (mao_arte.TONS); com 7 paletas de bicho na sala o jogo a ocupa: aí, a do Kirby
NUM_TASKS, TASK_PTRS = 0x03002E7C, 0x03002560
# campos do estado
EV, T, HP, INV, COOL, VEZ, CUR, X, Y, VX, VY, ALVO, LADO, POSE, ATIVA, REL, SALA, NOVA, VR = 0, 1, 2, 3, 4, 5, 6, 8, 12, 16, 20, 24, 28, 29, 30, 31, 40, 42, 43
SPR, SPRB, BALAS, NBALAS, TECLA, FOLGA = 44, 84, 124, 3, 0x9C, 0x9D     # bala: x, y (pixels), vida, lado; TECLA = V no quadro anterior; FOLGA = quadros sem se machucar depois de acertar
LADOK, VIROU, LADOG = 32, 33, 34     # lado em que segue o Kirby, há quantos quadros ele virou, lado do alvo em que ela golpeia (fixo)
SEGUE, SOCO, PEDRA, TIRO, AGARRA, SEGURA, OLA, DOR, FIM, ENGOL, SERRA, BUSCA, CARREGA = range(13)
# blocos: qual (coluna, linha), há quantos quadros o Kirby está parado e onde; bloco na mão: x, y (pixels), QV 0 nada, 255 na mão,
# 1..VOO voando, QL lado. BGS / FUNDO0 = desenhos do cenário, para ela carregar o bloco de verdade (cores mais próximas da fileira dela)
BX, BY, PARADO, PX, PY, QX, QY, QV, QL = 35, 36, 37, 38, 39, 148, 150, 152, 153
ESPERA, SOBE, SOLTA, VOO = 120, 36, 48, 22
MKF, NIVEL, NIVEL_T, TIRABLOCO, BGPAL, OBJPAL = 0x0203F9F4, 0x02023530, 0x668, 0x08001408, 0x030037A0, 0x03002C60
COLS, LINS = 13, 11             # janela em volta do Kirby
# poses: [(quadros, quadro da 0x335)], em laço; 'p' = de pedra. Parada, ela só respira: o Sandro achou frenético o ciclo de 8 dedos do jogo
# o relógio da animação (sprite + 0x16) é s16 em 1/256 de quadro: mais de 127 quadros num desenho estoura e ele passa na hora.
# E ninguém pode zerar esse campo a cada quadro, senão a animação corre a 60 desenhos por segundo
SEGURE = lambda f: [(120, f)] * 3
POSES = {'I': [(50, 0), (14, 1), (14, 2), (26, 3), (14, 2), (14, 1)], 'P': [(9, 8), *SEGURE(9)], 'S': [*SEGURE('p')], 'G': [(16, 11), *SEGURE(12)],
         'R': [*SEGURE(12)], 'A': [*SEGURE(14)], 'F': [*SEGURE(16)], 'O': [(20, 22), (20, 23)], 'D': [*SEGURE(20)], 'B': [*SEGURE(30)], 'C': [*SEGURE('s')]}
assert all(q <= 127 for p in POSES.values() for q, _ in p)
NOMES = list(POSES)
NRAIO = len(NOMES)            # variante dos raios, logo depois das poses
NQUAD = NRAIO + 1             # e a do bloco carregado: sem desenho na ROM, quem o põe na memória de vídeo é 'pinta'
# efeito em cima do inimigo comum (campos a partir de estado + FICHA): alvo, rotina dele guardada, último em quem ela bateu, lista da
# sala, vida, força de contato, fase, tipo, relógio, cor, tipo das balas, poder
FICHA = 0xA0
F_ALVO, F_ROTINA, F_BATIDO, F_LISTA, F_VIDA, F_CONTATO, F_FASE, F_TIPO, F_T, F_COR, F_ELEM, F_PODER = 0, 4, 8, 12, 16, 18, 20, 21, 22, 23, 24, 25
# segunda ficha igual, só do Kirby preto apontando sem a coroa (aponta.py): ele escreve o alvo em F_NOVO e a ficha o prende, sem tirar
# vida, com raios roxos (raio_arte.py) por DURA[RAIO] quadros. Vale para os dois jeitos de jogar: a memória é a mesma em todos os aparelhos
RAIOS, F_NOVO, SOM_RAIO = 0x0203D000, 28, 0xB5      # 32 bytes por jogador
PANCADA, GELO, FOGO, CHOQUE, TONTO, EMPURRA, CORTE, RAIO = range(8)
DURA = {GELO: 150, FOGO: 110, CHOQUE: 90, TONTO: 80, EMPURRA: 24, RAIO: 240}
TIPO68 = {PANCADA: 0x20001007, GELO: 0x20000207, FOGO: 0x20000107, CHOQUE: 0x20000407, TONTO: 0x20001007, EMPURRA: 0x20001007, CORTE: 0x20002003}   # +0x68 do golpe
RASTRO = {GELO: (0x29E, 0), FOGO: (0x297, 1), CHOQUE: (0x29D, 0)}      # desenhos do jogo que saem de quem leva gelo / fogo / choque
VISUAL = {GELO: 0x0809EB90, FOGO: 0x0809E424, CHOQUE: 0x0809E79C}
MACHUCADO = (0x0809B6A8, 0x0809B93C, 0x0809BBB0, 0x0809BEF8, 0x0809C180)   # rotinas do inimigo levando golpe
# corda: objeto 0x7B, posição = onde ela prende na plataforma, caixa de acerto = a corda. Só cai com golpe que corta (0x2000)
PLATAFORMA, PENDURADA = 0x7B, 0x0811FB54     # tipo; rotina dela enquanto está inteira
CHEGA, CORTA, VAIVEM = 50, 250, 20             # quadros: chegar ao lado da corda, serrar até aqui (T é de 1 byte), ida e volta
PERTO_X, PERTO_Y = 112, 88
SOM_SERRA, SOM_CORTOU = 0xC1, 0x1FE
ASPIRANDO, BOCA = (0x1A, 0x1B, 0x6A, 0x6B), 0x080547C4


def variantes(novo, tiles4):
    """-> (variantes da animação 0x157, blocos). novo = coroa.patches.novo"""
    g = mao_arte.todas(); cinza = {15: 12, 14: 12, 13: 11, 12: 11, 11: 10, 10: 10, 1: 1}
    g['p'] = ([[cinza.get(v, 0) for v in l] for l in g[10][0]],) + g[10][1:]
    base, blocos, onde = (BLOCOS - tiles4 + 31) // 32, b'', {}

    def oito(g, x0, y0): return b''.join(bytes(g[y0 + y][x0 + x] | g[y0 + y][x0 + x + 1] << 4 for x in range(0, 8, 2)) for y in range(8))
    for f in dict.fromkeys(f for p in POSES.values() for _, f in p):
        d, ox, oy = g[f]; h, w = len(d), len(d[0])
        partes = {(32, 24): [(0, 0, 32, 16, 0x4000, 0x8000), (0, 16, 32, 8, 0x4000, 0x4000)], (24, 32): [(0, 0, 16, 32, 0x8000, 0x8000), (16, 0, 8, 32, 0x8000, 0x4000)],
                  (16, 16): [(0, 0, 16, 16, 0, 0x4000)]}[w, h]
        oams, n = [], 0; onde[f] = [base + len(blocos) // 32]
        for x, y, pw, ph, a0, a1 in partes:
            oams.append((a0 | y, a1 | x, n)); n += pw * ph // 64
            blocos += b''.join(oito(d, x + 8 * i, y + 8 * j) for j in range(ph // 8) for i in range(pw // 8))
        onde[f] += [n, novo(oams, w, h, ox, oy)]
    vs = []
    for p in POSES.values():
        b, ult = b'', None
        for q, f in p:
            t, n, fr = onde[f]
            if f != ult: b += struct.pack('<iiI', -1, t, n); ult = f
            b += struct.pack('<ii', q, fr)
        vs.append(b + struct.pack('<i', -4))
    b = b''
    for g in raio_arte.desenhos():                  # última variante: raios em volta do inimigo preso (cores: fileira da coroa)
        t = base + len(blocos) // 32
        blocos += b''.join(oito(g, 8 * i, 8 * j) for j in range(4) for i in range(4))
        b += struct.pack('<iiI', -1, t, 16) + struct.pack('<ii', raio_arte.TEMPO, novo([(0, 0x8000, 0)], 32, 32, 16, 16))
    vs.append(b + struct.pack('<i', -4))
    vs.append(struct.pack('<iii', 120, novo([(0, 0x4000, 0)], 16, 16, 8, 8), -4))
    assert tiles4 + 32 * base + len(blocos) <= BLOCOS_FIM, hex(len(blocos))
    return vs, (tiles4 + 32 * base, blocos)


class M(A):
    """atalhos: r4 = kirby, r5 = jogador, r6 = estado, r7 = alvo"""
    def lb(self, d, o): self.ldrb_i(d, 'r6', o) if o < 32 else (self.mov(d, o), self.ldrb_r(d, 'r6', d))
    def sb(self, d, o, t='r3'): self.strb_i(d, 'r6', o) if o < 32 else (self.mov(t, o), self.strb_r(d, 'r6', t))
    def pbi(self, v, o): self.mov('r0', v); self.sb('r0', o)
    def str_r(self, d, n, m): self.reg(0x5000, d, n, m)
    def far(self, cond, lab): self.bfar(cond, lab)
    def chama(self, alvo): self.ldr_lit('r3', alvo | 1); self.bl('via3')


def codigo(var, acha2, tipode):
    """var = número da 1ª variante nova; acha2, tipode = rotinas do guia.py"""
    a = M(CODIGO); n = [0]
    pose = lambda c: a.pbi(var + NOMES.index(c), POSE)
    def novo():
        n[0] += 1; return 'm%d' % n[0]
    def muda(e): a.pbi(e, EV); a.pbi(0, T)
    def volta(cool=70): muda(SEGUE); a.pbi(cool, COOL); a.b('andou')
    def acertou():                            # segura a pose do golpe um instante, recuando, e só então volta
        a.bl('treme'); a.pbi(60, FOLGA); a.bl('rebate'); muda(FIM); a.b('andou')
    def som(k): a.ldr_lit('r0', k); a.bl('som')

    # ===== mao(r0 = kirby, r1 = jogador), todo quadro =====
    a.push(['r4', 'r5', 'r6', 'r7'], lr=True); a.movh('r4', 'r0'); a.movh('r5', 'r1')
    a.mov('r0', TAM); a.alu('mul', 'r0', 'r5'); a.ldr_lit('r6', ESTADO); a.add_r('r6', 'r6', 'r0')
    a.lb('r0', NOVA); a.cmpi('r0', 0x5A); a.bc('eq', 'jatem')                                           # primeira vez: vida cheia
    a.mov('r0', 0); a.movh('r1', 'r6'); a.mov('r2', TAM // 4)
    a.label('zera'); a.str_i('r0', 'r1', 0); a.addi('r1', 4); a.subi('r2', 1); a.bc('ne', 'zera')
    a.ldr_lit('r1', RAIOS); a.lsl('r2', 'r5', 5); a.add_r('r1', 'r1', 'r2'); a.mov('r2', 8)
    a.label('zerar'); a.str_i('r0', 'r1', 0); a.addi('r1', 4); a.subi('r2', 1); a.bc('ne', 'zerar')
    a.pbi(0x5A, NOVA); a.pbi(HPMAX, HP); a.pbi(1, VEZ)
    a.label('jatem'); a.bl('ficha'); a.bl('raios')
    # tecla V: apertou agora -> chama / guarda. Fraca demais (derrotada há pouco) não vem
    a.ldr_lit('r1', MAOKEY); a.ldrb_r('r0', 'r1', 'r5'); a.mov('r2', TECLA); a.ldrb_r('r1', 'r6', 'r2'); a.strb_r('r0', 'r6', 'r2')
    a.cmpi('r0', 0); a.bc('eq', 'semv'); a.cmpi('r1', 0); a.bc('ne', 'semv')
    a.bl('dono'); a.bc('eq', 'semv')
    a.ldr_lit('r2', LIGADA); a.ldrb_r('r0', 'r2', 'r5'); a.cmpi('r0', 0); a.bc('ne', 'desliga')
    a.lb('r0', HP); a.cmpi('r0', HPMIN); a.bc('lo', 'semv'); a.mov('r0', 1); a.b('trocou')
    a.label('desliga'); a.lb('r0', EV); a.cmpi('r0', ENGOL); a.bc('eq', 'semv'); a.mov('r0', 0)       # indo para a boca: V não vale
    a.label('trocou'); a.strb_r('r0', 'r2', 'r5')
    a.label('semv')
    a.bl('dono'); a.bc('eq', 'guardada')
    a.ldr_lit('r2', LIGADA); a.ldrb_r('r0', 'r2', 'r5'); a.cmpi('r0', 0); a.far('ne', 'chamada')
    # --- guardada: some com um estouro e vai se recuperando ---
    a.label('guardada')
    a.lb('r0', ATIVA); a.cmpi('r0', 0); a.bc('eq', 'descansa')
    a.pbi(0, QV); a.pbi(0, ATIVA); a.bl('solta'); a.bl('estouro'); som(SOM_SAI)
    a.label('descansa')
    a.ldrh_i('r0', 'r6', CUR); a.addi('r0', 1); a.strh_i('r0', 'r6', CUR); a.cmpi('r0', CURA); a.bc('lo', 'fim1')
    a.mov('r0', 0); a.strh_i('r0', 'r6', CUR); a.lb('r0', HP); a.cmpi('r0', HPMAX); a.bc('hs', 'fim1'); a.addi('r0', 1); a.sb('r0', HP)
    a.label('fim1'); a.b('fim2')
    a.pool()
    # --- chamada ---
    a.label('chamada')
    a.ldr_lit('r0', 0x100); a.ldrb_r('r0', 'r4', 'r0'); a.cmpi('r0', 0); a.bc('eq', 'fim1')              # Kirby sem vida: parada
    a.lb('r0', ATIVA); a.cmpi('r0', 0); a.bc('ne', 'viva')
    a.pbi(1, ATIVA); a.pbi(0, INV); a.pbi(40, FOLGA); a.pbi(100, COOL); a.pbi(0, QV); muda(OLA)
    a.mov('r0', 0)
    for k in range(NBALAS): a.mov('r1', BALAS + 8 * k + 4); a.strb_r('r0', 'r6', 'r1')
    a.bl('perto'); a.bl('estouro'); som(SOM_SAI)
    a.mov('r0', 0xFF); a.mov('r1', SPR + 0x1B); a.strb_r('r0', 'r6', 'r1')
    a.label('viva')
    # trocou de sala ou ficou longe demais: vai para junto do Kirby
    a.mov('r1', 0x60); a.ldrh_r('r0', 'r4', 'r1'); a.ldrh_i('r1', 'r6', SALA); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'puxa')
    for lim, l in ((320, 'puxa'), (170, 'larga')):
        for c, o in ((0x40, X), (0x44, Y)):
            a.ldr_i('r0', 'r4', c); a.ldr_i('r1', 'r6', o); a.sub_r('r0', 'r0', 'r1'); a.asr('r0', 'r0', 8); a.ldr_lit('r1', lim); a.add_r('r0', 'r0', 'r1'); a.lsl('r1', 'r1', 1); a.alu('cmp', 'r0', 'r1'); a.bc('hi', l)
    a.b('junto')
    a.label('larga'); a.lb('r0', EV); a.cmpi('r0', SEGUE); a.bc('eq', 'junto'); muda(SEGUE); a.pbi(60, COOL); a.b('junto')
    a.label('puxa')
    a.lb('r0', EV); a.cmpi('r0', ENGOL); a.bc('ne', 'puxa1'); a.bl('desaspira'); a.label('puxa1'); a.pbi(0, QV); a.bl('perto'); muda(SEGUE); a.pbi(90, COOL); a.mov('r0', 0)
    for k in range(NBALAS): a.mov('r1', BALAS + 8 * k + 4); a.strb_r('r0', 'r6', 'r1')
    a.label('junto')
    for o in (INV, COOL, FOLGA):
        z = novo(); a.lb('r0', o); a.cmpi('r0', 0); a.bc('eq', z); a.subi('r0', 1); a.sb('r0', o); a.label(z)
    a.mov('r2', 0)                                                                                          # parado há quanto tempo?
    for c, o in ((0x40, PX), (0x44, PY)):
        z = novo(); a.ldr_i('r0', 'r4', c); a.lsl('r0', 'r0', 16); a.lsr('r0', 'r0', 24); a.lb('r1', o); a.alu('cmp', 'r0', 'r1'); a.bc('eq', z); a.sb('r0', o); a.mov('r2', 1); a.label(z)
    a.cmpi('r2', 0); a.bc('eq', 'parado1'); a.pbi(0, PARADO); a.b('parado2')
    a.label('parado1'); a.lb('r0', PARADO); a.cmpi('r0', ESPERA); a.bc('hs', 'parado2'); a.addi('r0', 1); a.sb('r0', PARADO)
    a.label('parado2')
    a.lb('r0', REL); a.addi('r0', 1); a.sb('r0', REL); a.lb('r0', T); a.addi('r0', 1); a.sb('r0', T)
    a.lb('r0', EV)
    for e, l in ((SOCO, 'soco'), (PEDRA, 'pedra'), (TIRO, 'tiro'), (AGARRA, 'agarra'), (SEGURA, 'segura'), (OLA, 'ola'), (DOR, 'dor'), (FIM, 'fimgolpe'), (ENGOL, 'engol'), (SERRA, 'serra'), (BUSCA, 'busca'), (CARREGA, 'carrega')): a.cmpi('r0', e); a.far('eq', l)

    # ===== segue o Kirby e procura inimigo =====
    a.label('segue')
    pose('I'); a.bl('junta'); a.bl('comida'); a.bc('ne', 'vaiboca')
    a.lb('r0', COOL); a.cmpi('r0', 0); a.bc('ne', 'segue1')
    a.lb('r0', REL); a.mov('r1', 7); a.alu('and_', 'r0', 'r1'); a.alu('cmp', 'r0', 'r5'); a.bc('ne', 'segue1')
    a.ldr_i('r0', 'r4', 8); a.ldr_lit('r1', 0x08000000); a.alu('tst', 'r0', 'r1'); a.bc('ne', 'segue1')      # cena
    a.lb('r0', VEZ); a.lsr('r0', 'r0', 1); a.bc('lo', 'kbicho'); a.bl('corda'); a.cmpi('r0', 0); a.bc('ne', 'achoucorda')   # corda e inimigo por perto: uma vez cada
    a.label('kbicho'); a.movh('r0', 'r4'); a.chama(acha2); a.cmpi('r0', 0); a.bc('ne', 'achou')
    a.bl('corda'); a.cmpi('r0', 0); a.bc('ne', 'achoucorda')
    a.lb('r0', PARADO); a.cmpi('r0', ESPERA); a.bc('lo', 'segue1'); a.lb('r0', QV); a.cmpi('r0', 0); a.bc('ne', 'segue1')
    a.bl('blocos'); a.cmpi('r0', 0); a.bc('eq', 'segue1'); muda(BUSCA); a.b('andou')
    a.label('achoucorda'); a.str_i('r0', 'r6', ALVO); a.movh('r7', 'r0'); a.lb('r0', VEZ); a.addi('r0', 1); a.sb('r0', VEZ); a.mov('r0', SERRA); a.b('comecou')
    a.label('achou')
    a.str_i('r0', 'r6', ALVO); a.movh('r7', 'r0')
    a.lb('r0', VEZ); a.addi('r0', 1); a.sb('r0', VEZ); a.mov('r1', 3); a.alu('and_', 'r0', 'r1')
    a.cmpi('r0', 3); a.bc('ne', 'golpeia'); a.mov('r1', 0x82); a.ldrb_r('r1', 'r7', 'r1'); a.cmpi('r1', 0x37); a.bc('ls', 'golpeia'); a.mov('r0', 0)   # chefe não se agarra
    a.label('golpeia'); a.addi('r0', SOCO); a.label('comecou'); a.sb('r0', EV); a.pbi(0, T)
    a.mov('r2', 0); a.ldr_i('r0', 'r7', 0x40); a.ldr_i('r1', 'r6', X); a.alu('cmp', 'r1', 'r0'); a.bc('lt', 'ladog'); a.mov('r2', 1); a.label('ladog'); a.mov('r1', LADOG); a.strb_r('r2', 'r6', 'r1')
    a.label('segue1'); a.b('andou')
    a.label('fim2'); a.b('fim')                                                                             # meio do caminho: o desvio não alcança direto
    a.label('ola')
    pose('O'); a.bl('junta'); a.bl('comida'); a.bc('ne', 'vaiboca'); a.lb('r0', T); a.cmpi('r0', 78); a.bc('lo', 'segue1'); muda(SEGUE); a.b('andou')
    a.label('vaiboca')
    muda(ENGOL); a.mov('r1', 0xDE); a.ldrb_r('r0', 'r4', 'r1'); a.addi('r0', 1); a.strb_r('r0', 'r4', 'r1'); som(SOM_GARRA); a.b('andou')
    a.label('engol')                                                                                        # puxada para a boca, se debatendo
    pose('O'); a.bl('aspira'); a.bc('eq', 'escapou')
    a.ldr_i('r0', 'r4', 0x40); a.ldr_i('r1', 'r4', 0x44); a.mov('r2', 4); a.bl('vai')
    a.lb('r0', T); a.cmpi('r0', 40); a.bc('hs', 'nhac'); a.cmpi('r0', 8); a.bc('lo', 'engol1')
    a.ldr_i('r0', 'r4', 0x40); a.ldr_i('r1', 'r6', X); a.sub_r('r0', 'r0', 'r1'); a.mov('r1', 14); a.lsl('r1', 'r1', 8); a.add_r('r0', 'r0', 'r1'); a.lsl('r1', 'r1', 1); a.alu('cmp', 'r0', 'r1'); a.bc('hi', 'engol1')
    a.label('nhac')
    a.lb('r1', REL); a.mov('r0', 15); a.alu('and_', 'r1', 'r0'); a.addi('r1', 0x21); a.push(['r1']); a.movh('r0', 'r4'); a.mov('r1', 0x1B); a.chama(BOCA)   # 0x1B = "sorteie"; o jogo cuida da boca cheia
    a.pop(['r1']); a.mov('r2', 0xDD); a.ldrb_r('r0', 'r4', 'r2'); a.lsr('r0', 'r0', 7); a.bc('ne', 'nhac1'); a.strb_r('r1', 'r4', 'r2')   # começa a roleta num lugar diferente
    a.label('nhac1'); a.ldr_lit('r1', LIGADA); a.mov('r0', 0); a.strb_r('r0', 'r1', 'r5'); a.strh_i('r0', 'r6', CUR); a.sb('r0', ATIVA); a.sb('r0', HP); a.bl('solta'); a.b('fim')
    a.label('escapou'); a.bl('desaspira'); volta()
    a.label('engol1'); a.b('andou')
    a.label('desaspira'); a.mov('r1', 0xDE); a.ldrb_r('r0', 'r4', 'r1'); a.cmpi('r0', 0); a.bc('eq', 'desasp1'); a.subi('r0', 1); a.strb_r('r0', 'r4', 'r1'); a.label('desasp1'); a.bx('lr')
    # aspira() -> ne = o Kirby está aspirando. comida() -> ne = e a mão está na frente dele, ao alcance, e ele se virou para ela de propósito
    a.label('aspira')
    a.ldr_lit('r1', 0x103); a.ldrb_r('r0', 'r4', 'r1'); a.cmpi('r0', 0); a.bc('ne', 'aspnao'); a.mov('r1', 0xD4); a.ldrh_r('r0', 'r4', 'r1')
    for k in ASPIRANDO: a.cmpi('r0', k); a.bc('eq', 'aspsim')
    a.label('aspnao'); a.mov('r0', 0); a.cmpi('r0', 0); a.bx('lr')
    a.label('aspsim'); a.mov('r0', 1); a.cmpi('r0', 0); a.bx('lr')
    a.label('comida')
    a.push([], lr=True); a.bl('aspira'); a.bc('eq', 'cnao')
    a.ldr_i('r2', 'r4', 8); a.mov('r3', 1); a.alu('and_', 'r2', 'r3'); a.lb('r0', LADOK); a.alu('cmp', 'r0', 'r2'); a.bc('eq', 'cnao')
    a.ldr_i('r0', 'r6', X); a.ldr_i('r1', 'r4', 0x40); a.sub_r('r0', 'r0', 'r1'); a.cmpi('r2', 0); a.bc('eq', 'cdir'); a.neg('r0', 'r0'); a.label('cdir'); a.asr('r0', 'r0', 8); a.cmpi('r0', 52); a.bc('hi', 'cnao')
    a.ldr_i('r0', 'r6', Y); a.ldr_i('r1', 'r4', 0x44); a.sub_r('r0', 'r0', 'r1'); a.asr('r0', 'r0', 8); a.addi('r0', 40); a.cmpi('r0', 64); a.bc('hi', 'cnao')
    a.mov('r0', 1); a.b('cfimc'); a.label('cnao'); a.mov('r0', 0)
    a.label('cfimc'); a.pop(['r1']); a.cmpi('r0', 0); a.bx('r1')
    a.label('dor')                                                                                          # recua, freando
    pose('D'); a.bl('freia'); a.lb('r0', T); a.cmpi('r0', 28); a.bc('lo', 'segue1'); volta()
    a.label('fimgolpe')
    a.bl('freia'); a.lb('r0', T); a.cmpi('r0', 22); a.bc('lo', 'segue1'); volta(130)
    a.pool()

    # ===== soco lateral: recua ao lado do alvo e avança =====
    a.label('soco')
    pose('P'); a.bl('vale'); a.far('eq', 'desiste')
    a.lb('r0', T); a.cmpi('r0', 44); a.bc('hs', 'soca')
    a.mov('r2', 42); a.bl('aolado'); a.mov('r2', 5); a.bl('vai'); a.b('andou')
    a.label('soca')
    a.cmpi('r0', 84); a.far('hs', 'desiste')
    a.bl('centro'); a.mov('r2', 4); a.bl('vai'); a.bl('encosta'); a.bc('eq', 'soco1')
    a.mov('r0', 3); a.mov('r1', EMPURRA); a.bl('golpe'); som(SOM_SOCO); acertou()
    a.label('soco1'); a.b('andou')
    # ===== soco de pedra: sobe em cima do alvo, vira pedra e cai =====
    a.label('pedra')
    a.lb('r0', T); a.cmpi('r0', 50); a.bc('hs', 'cai')
    pose('P'); a.bl('vale'); a.far('eq', 'desiste'); a.bl('centro'); a.ldr_lit('r3', 46 << 8); a.sub_r('r1', 'r1', 'r3'); a.mov('r2', 5); a.bl('vai'); a.b('andou')
    a.label('cai')
    pose('S'); a.lb('r0', T); a.cmpi('r0', 50); a.bc('ne', 'caindo'); a.mov('r1', 0); a.str_i('r1', 'r6', VX); a.str_i('r1', 'r6', VY)
    a.label('caindo'); a.cmpi('r0', 62); a.bc('lo', 'soco1'); a.cmpi('r0', 120); a.far('hs', 'desiste')     # um instante parada, virando pedra
    a.ldr_i('r0', 'r6', VY); a.addi('r0', 0x48); a.str_i('r0', 'r6', VY); a.ldr_i('r1', 'r6', Y); a.add_r('r1', 'r1', 'r0'); a.str_i('r1', 'r6', Y)
    a.bl('vale'); a.bc('eq', 'chao'); a.bl('encosta'); a.bc('eq', 'chao')
    a.mov('r0', 4); a.mov('r1', TONTO); a.bl('golpe'); som(SOM_SOCO); acertou()
    a.label('chao')
    a.mov('r0', 8); a.bl('piso'); a.cmpi('r0', 1); a.bc('ne', 'soco1'); som(SOM_SOCO); acertou()
    a.pool()
    # ===== tiro de dedo: três balas =====
    a.label('tiro')
    a.lb('r0', T); a.cmpi('r0', 118); a.bc('lo', 'tiro0'); volta(130); a.label('tiro0')
    a.bl('vale'); a.bc('ne', 'mirando'); a.lb('r0', T); a.cmpi('r0', 46); a.far('lo', 'desiste'); a.b('atira')
    a.label('mirando'); a.mov('r2', 62); a.bl('aolado'); a.mov('r2', 5); a.bl('vai')
    a.label('atira')
    a.lb('r0', T)
    for k in range(NBALAS): a.cmpi('r0', 46 + 22 * k); a.bc('eq', 'bala%d' % k)
    a.cmpi('r0', 1); a.bc('ne', 'mesmoel'); a.movh('r2', 'r6'); a.addi('r2', FICHA); a.ldrb_i('r1', 'r2', F_ELEM); a.addi('r1', 1); a.cmpi('r1', CHOQUE); a.bc('ls', 'poeel'); a.mov('r1', GELO)
    a.label('poeel'); a.strb_i('r1', 'r2', F_ELEM)
    a.label('mesmoel'); a.cmpi('r0', 46); a.bc('hs', 'tiro1'); pose('G')
    a.label('tiro1'); a.b('andou')
    for k in range(NBALAS): a.label('bala%d' % k); a.mov('r2', BALAS + 8 * k); a.b('dispara')
    a.label('dispara')                                                                                      # r2 = ficha da bala
    a.add_r('r2', 'r2', 'r6'); a.lb('r1', LADO); a.strb_i('r1', 'r2', 5); a.mov('r0', 48); a.strb_i('r0', 'r2', 4)
    a.ldr_i('r0', 'r6', X); a.asr('r0', 'r0', 8); a.cmpi('r1', 0); a.bc('eq', 'bdir'); a.subi('r0', 28); a.label('bdir'); a.addi('r0', 14); a.strh_i('r0', 'r2', 0)
    a.ldr_i('r0', 'r6', Y); a.asr('r0', 'r0', 8); a.strh_i('r0', 'r2', 2)
    pose('R'); a.ldr_lit('r0', 0x200); a.lb('r1', LADO); a.cmpi('r1', 0); a.bc('ne', 'coice'); a.neg('r0', 'r0'); a.label('coice'); a.str_i('r0', 'r6', VX); som(SOM_TIRO); a.b('andou')
    # ===== agarrão: pega o inimigo comum, levanta e bate no chão =====
    a.label('agarra')
    pose('A'); a.bl('vale'); a.far('eq', 'desiste'); a.lb('r0', T); a.cmpi('r0', 100); a.far('hs', 'desiste')
    a.bl('centro'); a.mov('r2', 5); a.bl('vai'); a.bl('encosta'); a.bc('eq', 'tiro1'); muda(SEGURA); a.str_i('r0', 'r6', VX); a.str_i('r0', 'r6', VY); som(SOM_GARRA); a.b('andou')
    a.label('segura')
    pose('F'); a.bl('vale'); a.far('eq', 'desiste')
    a.lb('r0', T); a.cmpi('r0', 40); a.bc('hs', 'arremessa')
    a.mov('r0', 0); a.subi('r0', 22); a.bl('piso'); a.cmpi('r0', 0); a.bc('ne', 'leva')                       # teto: não sobe mais
    a.ldr_i('r0', 'r6', Y); a.lb('r2', T); a.mov('r1', 40); a.sub_r('r1', 'r1', 'r2'); a.lsl('r1', 'r1', 3); a.addi('r1', 0x20); a.sub_r('r0', 'r0', 'r1'); a.str_i('r0', 'r6', Y); a.b('leva')     # sobe freando
    a.label('arremessa')
    a.cmpi('r0', 76); a.bc('hs', 'bateu'); a.mov('r0', 14); a.bl('piso'); a.cmpi('r0', 0); a.bc('ne', 'bateu')
    a.ldr_i('r1', 'r6', VY); a.addi('r1', 0x50); a.str_i('r1', 'r6', VY); a.ldr_i('r0', 'r6', Y); a.add_r('r0', 'r0', 'r1'); a.str_i('r0', 'r6', Y)
    a.label('leva')
    a.ldr_i('r0', 'r6', X); a.str_i('r0', 'r7', 0x40); a.str_i('r0', 'r7', 0x48); a.ldr_i('r0', 'r6', Y); a.ldr_lit('r1', 0x400); a.add_r('r0', 'r0', 'r1'); a.str_i('r0', 'r7', 0x44); a.str_i('r0', 'r7', 0x4C)
    a.mov('r0', 0); a.str_i('r0', 'r7', 0x50); a.b('andou')
    a.label('bateu'); a.mov('r0', 4); a.mov('r1', TONTO); a.bl('golpe'); som(SOM_CHAO); acertou()
    a.label('desiste'); volta()
    a.pool()

    # ===== corda: encosta de lado e serra, para lá e para cá; no fim, um golpe que corta =====
    a.label('serra')
    pose('C'); a.bl('vale'); a.far('eq', 'desiste')
    a.lb('r0', T); a.cmpi('r0', CORTA); a.bc('hs', 'corta'); a.cmpi('r0', CHEGA); a.bc('hs', 'serrando')
    a.mov('r2', 12); a.bl('aolado'); a.mov('r2', 5); a.bl('vai'); a.b('andou')
    a.label('serrando')
    a.subi('r0', CHEGA); a.label('kresto'); a.cmpi('r0', VAIVEM); a.bc('lo', 'kfase'); a.subi('r0', VAIVEM); a.b('kresto')
    a.label('kfase'); a.push(['r0']); a.cmpi('r0', 0); a.bc('ne', 'kmudo'); som(SOM_SERRA); a.bl('farpa')
    a.label('kmudo'); a.pop(['r0']); a.mov('r2', 12); a.cmpi('r0', VAIVEM // 2); a.bc('hs', 'kvai'); a.mov('r2', 0)
    a.label('kvai'); a.bl('aolado'); a.mov('r2', 3); a.bl('vai'); a.b('andou')
    a.label('corta')
    a.bl('emcima'); a.bc('eq', 'kcorta'); a.pbi(CORTA - VAIVEM, T); a.b('andou')                             # tem gente em cima: mais uma serrada
    a.label('kcorta'); a.mov('r0', 1); a.mov('r1', CORTE); a.bl('golpe'); som(SOM_CORTOU); acertou()
    a.pool()

    # ===== blocos: desce e agarra; sobe com ele; joga fora =====
    a.label('busca')
    pose('A'); a.lb('r0', T); a.cmpi('r0', 70); a.far('hs', 'desiste')
    a.bl('cbloco'); a.push(['r0', 'r1']); a.mov('r2', 0); a.ldr_i('r3', 'r6', X); a.alu('cmp', 'r0', 'r3'); a.bc('ge', 'blado'); a.mov('r2', 1); a.label('blado')
    a.lb('r0', T); a.cmpi('r0', 1); a.bc('ne', 'blado1'); a.sb('r2', LADO)
    a.label('blado1'); a.pop(['r0', 'r1']); a.push(['r0', 'r1']); a.mov('r2', 5); a.bl('vai'); a.pop(['r0', 'r1'])
    for r_, o in (('r0', X), ('r1', Y)):
        a.ldr_i('r2', 'r6', o); a.sub_r('r2', 'r2', r_); a.asr('r2', 'r2', 8); a.addi('r2', 5); a.cmpi('r2', 10); a.bc('hi', 'busca1')
    a.lb('r0', BX); a.lb('r1', BY); a.bl('pisa'); a.far('ne', 'desiste')
    a.lb('r0', BX); a.lb('r1', BY); a.bl('acha'); a.cmpi('r0', 0); a.far('eq', 'desiste')
    a.push(['r0']); a.bl('pinta'); a.pop(['r1']); a.movh('r0', 'r5'); a.mov('r2', 0); a.mov('r3', 0); a.push(['r7']); a.ldr_lit('r7', TIRABLOCO | 1); a.bl('via7'); a.pop(['r7'])
    a.pbi(255, QV); muda(CARREGA); a.mov('r0', 0); a.str_i('r0', 'r6', VX); a.str_i('r0', 'r6', VY); som(SOM_GARRA)
    a.label('busca1'); a.b('andou')
    a.label('carrega')
    a.lb('r0', T); a.cmpi('r0', SOLTA); a.bc('hs', 'cfeito'); a.cmpi('r0', SOBE); a.bc('hs', 'cjoga')
    pose('F'); a.bl('cbloco'); a.ldr_i('r2', 'r4', 0x44); a.alu('cmp', 'r1', 'r2'); a.bc('lt', 'csobe'); a.movh('r1', 'r2')
    a.label('csobe'); a.ldr_lit('r2', 40 << 8); a.sub_r('r1', 'r1', 'r2'); a.mov('r2', 5); a.bl('vai'); a.b('andou')
    a.label('cjoga'); pose('A'); a.bl('freia'); a.b('andou')
    a.label('cfeito'); muda(SEGUE); a.pbi(4, COOL); a.b('andou')
    a.pool()

    # ===== depois de andar: balas, dano, desenho =====
    a.label('andou')
    a.bl('voa'); a.bl('quadra')
    a.lb('r0', INV); a.lb('r1', FOLGA); a.alu('orr', 'r0', 'r1'); a.bc('ne', 'desenha1'); a.lb('r0', EV)
    for e in (PEDRA, SEGURA, OLA, DOR, FIM, ENGOL): a.cmpi('r0', e); a.bc('eq', 'desenha1')
    a.cmpi('r0', SOCO); a.bc('ne', 'apanha'); a.lb('r0', T); a.cmpi('r0', 44); a.bc('hs', 'desenha1')
    a.label('apanha')
    a.bl('machuca'); a.cmpi('r0', 0); a.bc('eq', 'desenha1')
    a.movh('r7', 'r0'); a.lb('r1', EV); a.cmpi('r1', AGARRA); a.bc('ne', 'doeu'); a.ldr_i('r1', 'r6', ALVO); a.alu('cmp', 'r0', 'r1'); a.bc('eq', 'desenha1')   # indo agarrar: encostar no alvo é o golpe
    a.label('doeu'); a.pbi(64, INV); a.lb('r0', HP); a.subi('r0', 1); a.sb('r0', HP); a.cmpi('r0', 0); a.bc('eq', 'derrota')
    a.ldr_i('r0', 'r7', 0x40); a.ldr_i('r1', 'r6', X); a.ldr_lit('r2', 0x1C0); a.alu('cmp', 'r1', 'r0'); a.bc('ge', 'recua'); a.neg('r2', 'r2')
    a.label('recua'); a.str_i('r2', 'r6', VX); a.mov('r0', 0); a.str_i('r0', 'r6', VY); muda(DOR); som(SOM_DOR)
    a.label('desenha1'); a.b('desenha')
    a.label('derrota')
    a.ldr_lit('r1', LIGADA); a.mov('r0', 0); a.strb_r('r0', 'r1', 'r5'); a.strh_i('r0', 'r6', CUR); a.sb('r0', ATIVA); a.bl('solta'); a.bl('estouro'); som(SOM_CHAO); a.bl('treme')
    a.label('fim')
    a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r0']); a.bx('r0')
    a.label('via3'); a.bx('r3')
    a.pool()

    # ===== desenho =====
    a.label('desenha')
    a.bl('reserva'); a.cmpi('r0', 0); a.bc('eq', 'fim')
    a.movh('r0', 'r6'); a.addi('r0', SPR); a.lb('r1', POSE); a.bl('anima')
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r0', 'r0', 0); a.ldr_lit('r1', 0x1A8); a.alu('mul', 'r0', 'r1'); a.ldr_lit('r1', KIRBYS + 0x60); a.ldrh_r('r0', 'r1', 'r0'); a.ldrh_i('r1', 'r6', SALA)
    a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'fim')                                                               # só na sala do jogador deste aparelho
    a.ldr_i('r0', 'r4', 8); a.ldr_lit('r1', 0x400); a.alu('tst', 'r0', 'r1'); a.far('ne', 'fim')              # Kirby escondido (porta, cena): ela também
    a.lb('r0', INV); a.mov('r1', 8); a.alu('tst', 'r0', 'r1'); a.bc('ne', 'sembrilho')                       # machucada: pisca
    a.movh('r0', 'r6'); a.addi('r0', SPR); a.ldr_i('r1', 'r6', X); a.asr('r1', 'r1', 8); a.ldr_i('r2', 'r6', Y); a.asr('r2', 'r2', 8)
    a.lb('r3', HP); a.cmpi('r3', 2); a.bc('hi', 'firme'); a.lb('r3', REL); a.lsl('r3', 'r3', 27); a.lsr('r3', 'r3', 31); a.add_r('r1', 'r1', 'r3')   # fraca: treme
    a.label('firme'); a.lb('r3', LADO); a.bl('poe')
    a.label('sembrilho')
    a.mov('r7', 0)
    a.label('dbala')
    a.movh('r2', 'r6'); a.addi('r2', BALAS); a.add_r('r2', 'r2', 'r7'); a.ldrb_i('r0', 'r2', 4); a.cmpi('r0', 0); a.bc('eq', 'dprox')
    a.ldrb_i('r3', 'r2', 5); a.ldrh_i('r1', 'r2', 0); a.ldrh_i('r2', 'r2', 2); a.push(['r1', 'r2', 'r3'])
    a.movh('r0', 'r6'); a.addi('r0', SPRB); a.mov('r1', var + NOMES.index('B')); a.bl('anima')
    a.pop(['r1', 'r2', 'r3']); a.movh('r0', 'r6'); a.addi('r0', SPRB); a.bl('poe')
    a.label('dprox'); a.addi('r7', 8); a.cmpi('r7', 8 * NBALAS); a.bc('lo', 'dbala')
    a.lb('r0', QV); a.cmpi('r0', 0); a.bc('eq', 'semquad'); a.movh('r0', 'r6'); a.addi('r0', SPRB); a.mov('r1', var + NQUAD); a.bl('anima')
    a.movh('r0', 'r6'); a.addi('r0', QX); a.ldrh_i('r1', 'r0', 0); a.ldrh_i('r2', 'r0', QY - QX); a.mov('r3', 1); a.movh('r0', 'r6'); a.addi('r0', SPRB); a.bl('poe')
    a.label('semquad'); a.b('fim')
    # anima(r0 = sprite, r1 = variante): troca de pose recomeça; no fim, repete
    a.label('anima')
    a.push(['r7'], lr=True); a.movh('r7', 'r0')
    a.movh('r2', 'r6'); a.addi('r2', SPR); a.ldr_lit('r0', VRAM); a.lsl('r3', 'r5', 9); a.add_r('r0', 'r0', 'r3'); a.alu('cmp', 'r7', 'r2'); a.bc('eq', 'avram'); a.ldr_lit('r2', 0x180); a.add_r('r0', 'r0', 'r2')
    a.label('avram'); a.str_i('r0', 'r7', 0)
    a.ldr_lit('r0', ANIM); a.strh_i('r0', 'r7', 0xC); a.mov('r0', 0x10); a.strb_i('r0', 'r7', 0x1C); a.mov('r2', FILEIRA); a.ldr_lit('r0', NCORES); a.ldrb_i('r0', 'r0', 0); a.cmpi('r0', 7); a.bc('lo', 'temcor'); a.movh('r2', 'r5'); a.label('temcor'); a.strb_i('r2', 'r7', 0x1F)
    a.ldrh_i('r0', 'r4', 0x10 + 0x14); a.subi('r0', 0x40); a.strh_i('r0', 'r7', 0x14)
    a.ldrb_i('r0', 'r7', 0x1A); a.alu('cmp', 'r0', 'r1'); a.bc('eq', 'mesma'); a.strb_i('r1', 'r7', 0x1A); a.mov('r0', 0xFF); a.strb_i('r0', 'r7', 0x1B)
    a.label('mesma'); a.movh('r0', 'r7'); a.chama(PASSO_ANIM); a.cmpi('r0', 0); a.bc('ne', 'animou')
    a.mov('r0', 0xFF); a.strb_i('r0', 'r7', 0x1B); a.movh('r0', 'r7'); a.chama(PASSO_ANIM)
    a.label('animou'); a.pop(['r7']); a.pop(['r0']); a.bx('r0')
    # poe(r0 = sprite, r1 = x, r2 = y em pixels da sala, r3 = lado): mostra pela câmera do jogador deste aparelho
    a.label('poe')
    a.push(['r5', 'r7'], lr=True); a.movh('r7', 'r0'); a.push(['r1', 'r2', 'r3'])
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r5', 'r0', 0); a.nivel('r0', 'r1'); a.ldr_lit('r2', TREME); a.pop(['r1'])
    for eixo in (0, 1):
        a.ldr_i('r3', 'r0', guia.TELA + 4 * eixo); a.asr('r3', 'r3', 8); a.sub_r('r1', 'r1', 'r3'); a.mov('r3', eixo); a.ldrsb('r3', 'r2', 'r3'); a.add_r('r1', 'r1', 'r3'); a.strh_i('r1', 'r7', 0x10 + 2 * eixo)
        a.pop(['r1'])                                                                                       # y; depois o lado
    a.mov('r0', 1); a.alu('eor', 'r1', 'r0'); a.lsl('r1', 'r1', 10)                                          # os desenhos olham para a esquerda
    a.ldr_i('r0', 'r4', 0x18); a.mov('r2', 3); a.lsl('r2', 'r2', 12); a.alu('and_', 'r0', 'r2'); a.alu('orr', 'r0', 'r1'); a.ldr_i('r2', 'r7', 8); a.mov('r1', 0x40); a.lsl('r1', 'r1', 8); a.alu('and_', 'r2', 'r1'); a.alu('orr', 'r0', 'r2'); a.str_i('r0', 'r7', 8)
    a.movh('r0', 'r7'); a.chama(MOSTRA); a.pop(['r5', 'r7']); a.pop(['r0']); a.bx('r0')
    a.pool()

    # ===== memória de vídeo: 4 segmentos do fim, marcados na lista do jogo (gVramHeapState). r0 = 1: é nossa =====
    a.label('reserva')
    a.push(['r4', 'r5', 'r7'], lr=True)
    a.ldr_lit('r4', VHEAP); a.lsl('r5', 'r5', 2); a.addi('r5', SEG0); a.lsl('r7', 'r5', 1); a.add_r('r7', 'r7', 'r4')   # r5 = segmento, r7 = marca dele
    a.lb('r0', VR); a.cmpi('r0', 0); a.bc('eq', 'procura'); a.ldrh_i('r0', 'r7', 0); a.cmpi('r0', 4); a.bc('eq', 'minha')
    a.label('procura')
    a.mov('r1', 0)
    a.label('pvaga'); a.alu('cmp', 'r1', 'r5'); a.bc('hs', 'pfim'); a.lsl('r2', 'r1', 1); a.ldrh_r('r2', 'r4', 'r2'); a.cmpi('r2', 0); a.bc('ne', 'psalta'); a.mov('r2', 1)
    a.label('psalta'); a.add_r('r1', 'r1', 'r2'); a.b('pvaga')
    a.label('pfim'); a.bc('ne', 'ocupada')
    for k in range(4): a.ldrh_i('r2', 'r7', 2 * k); a.cmpi('r2', 0); a.bc('ne', 'ocupada')
    a.mov('r0', 4); a.strh_i('r0', 'r7', 0); a.pbi(1, VR)
    a.mov('r0', 0xFF); a.mov('r1', SPR + 0x1B); a.strb_r('r0', 'r6', 'r1'); a.mov('r1', SPRB + 0x1B); a.strb_r('r0', 'r6', 'r1')
    a.label('minha'); a.mov('r0', 1); a.b('rfim')
    a.label('ocupada'); a.pbi(0, VR); a.mov('r0', 0)
    a.label('rfim'); a.pop(['r4', 'r5', 'r7']); a.pop(['r1']); a.bx('r1')
    a.label('solta')
    a.push([], lr=True); a.lb('r0', VR); a.cmpi('r0', 0); a.bc('eq', 'soltou'); a.pbi(0, VR)
    a.lsl('r1', 'r5', 3); a.ldr_lit('r2', VHEAP + 2 * SEG0); a.add_r('r1', 'r1', 'r2'); a.ldrh_i('r0', 'r1', 0); a.cmpi('r0', 4); a.bc('ne', 'soltou'); a.mov('r0', 0); a.strh_i('r0', 'r1', 0)
    a.label('soltou'); a.pop(['r0']); a.bx('r0')

    # ===== movimento =====
    # vai(r0, r1 = destino; r2 = 6 mansa, 5 normal, 4 pancada): mola com freio. A velocidade continua de um quadro para o outro,
    # então ela acelera, faz curva e para sem trancos
    a.label('vai')
    a.push([], lr=True); a.push(['r1']); a.mov('r3', X); a.bl('eixo'); a.pop(['r0']); a.mov('r3', Y); a.bl('eixo'); a.pop(['r0']); a.bx('r0')
    a.label('eixo')                                                                                         # r0 destino, r2 suavidade, r3 campo (velocidade em +8)
    a.push(['r2', 'r4']); a.add_r('r4', 'r6', 'r3'); a.ldr_i('r1', 'r4', 0); a.sub_r('r0', 'r0', 'r1'); a.h(0x4100 | 2 << 3 | 0)   # asr r0, r2
    a.ldr_i('r1', 'r4', 8); a.add_r('r1', 'r1', 'r0'); a.asr('r0', 'r1', 2); a.sub_r('r1', 'r1', 'r0')
    a.ldr_lit('r2', 0x500); a.alu('cmp', 'r1', 'r2'); a.bc('le', 'emax'); a.movh('r1', 'r2'); a.label('emax'); a.neg('r2', 'r2'); a.alu('cmp', 'r1', 'r2'); a.bc('ge', 'emin'); a.movh('r1', 'r2'); a.label('emin')
    a.str_i('r1', 'r4', 8); a.ldr_i('r0', 'r4', 0); a.add_r('r0', 'r0', 'r1'); a.str_i('r0', 'r4', 0); a.pop(['r2', 'r4']); a.bx('lr')
    a.label('freia')                                                                                        # desliza e vai parando
    for p_, v_ in ((X, VX), (Y, VY)): a.ldr_i('r0', 'r6', v_); a.ldr_i('r1', 'r6', p_); a.add_r('r1', 'r1', 'r0'); a.str_i('r1', 'r6', p_); a.asr('r1', 'r0', 3); a.sub_r('r0', 'r0', 'r1'); a.str_i('r0', 'r6', v_)
    a.bx('lr')
    a.label('rebate')                                                                                       # recuo macio depois do golpe
    a.ldr_lit('r0', 0x120); a.lb('r1', LADO); a.cmpi('r1', 0); a.bc('ne', 'reb1'); a.neg('r0', 'r0'); a.label('reb1'); a.str_i('r0', 'r6', VX)
    a.ldr_lit('r0', 0xC0); a.neg('r0', 'r0'); a.str_i('r0', 'r6', VY); a.bx('lr')
    # lugar(): r0, r1 = atrás e acima do Kirby, subindo e descendo devagar. Só muda de lado se ele ficou virado 40 quadros (dá tempo de aspirá-la)
    a.label('lugar')
    a.ldr_i('r2', 'r4', 8); a.mov('r3', 1); a.alu('and_', 'r2', 'r3'); a.lb('r0', LADOK); a.mov('r1', 0); a.alu('cmp', 'r0', 'r2'); a.bc('eq', 'lconta')
    a.lb('r1', VIROU); a.addi('r1', 1); a.cmpi('r1', 40); a.bc('lo', 'lconta'); a.mov('r3', 0xD4); a.ldrh_r('r3', 'r4', 'r3'); a.cmpi('r3', 0x1A); a.bc('eq', 'lespera'); a.cmpi('r3', 0x1B); a.bc('eq', 'lespera'); a.mov('r1', 0); a.sb('r2', LADOK); a.b('lconta')
    a.label('lespera'); a.mov('r1', 40)
    a.label('lconta'); a.sb('r1', VIROU); a.lb('r2', LADOK); a.sb('r2', LADO)
    a.lb('r3', REL); a.lsl('r3', 'r3', 25); a.lsr('r3', 'r3', 25); a.cmpi('r3', 64); a.bc('lo', 'sobe'); a.mov('r0', 127); a.sub_r('r3', 'r0', 'r3')
    a.label('sobe'); a.lsl('r3', 'r3', 4)                                                                    # 0..4 pixels, 2 segundos ida e volta
    a.ldr_i('r1', 'r4', 0x44); a.ldr_lit('r0', 20 << 8); a.sub_r('r1', 'r1', 'r0'); a.add_r('r1', 'r1', 'r3')
    a.ldr_lit('r3', 22 << 8); a.cmpi('r2', 0); a.bc('ne', 'lesq'); a.neg('r3', 'r3')
    a.label('lesq'); a.ldr_i('r0', 'r4', 0x40); a.add_r('r0', 'r0', 'r3'); a.bx('lr')
    a.label('junta'); a.push([], lr=True); a.bl('lugar'); a.mov('r2', 5); a.bl('vai'); a.pop(['r0']); a.bx('r0')
    a.label('perto')
    a.push([], lr=True); a.ldr_i('r0', 'r4', 8); a.mov('r1', 1); a.alu('and_', 'r0', 'r1'); a.sb('r0', LADOK); a.bl('lugar'); a.mov('r2', 0); a.str_i('r2', 'r6', VX); a.str_i('r2', 'r6', VY); a.str_i('r0', 'r6', X); a.str_i('r1', 'r6', Y); a.mov('r1', 0x60); a.ldrh_r('r0', 'r4', 'r1'); a.strh_i('r0', 'r6', SALA); a.pop(['r0']); a.bx('r0')
    # centro() -> r0, r1 = meio do alvo r7. aolado(r2 = pixels): ao lado dele, do lado em que a mão está; vira a mão para ele
    a.label('centro')
    a.mov('r1', 0x39); a.ldrsb('r1', 'r7', 'r1'); a.mov('r0', 0x3B); a.ldrsb('r0', 'r7', 'r0'); a.add_r('r1', 'r1', 'r0'); a.lsl('r1', 'r1', 8); a.ldr_i('r0', 'r7', 0x44); a.add_r('r1', 'r1', 'r0')
    a.ldr_i('r0', 'r7', 0x40); a.bx('lr')
    a.label('aolado')
    a.push([], lr=True); a.bl('centro'); a.lsl('r2', 'r2', 8); a.lb('r3', LADOG); a.cmpi('r3', 0); a.bc('ne', 'adir')
    a.sub_r('r0', 'r0', 'r2'); a.mov('r2', 0); a.b('avira')
    a.label('adir'); a.add_r('r0', 'r0', 'r2'); a.mov('r2', 1)
    a.label('avira'); a.sb('r2', LADO); a.pop(['r3']); a.bx('r3')
    # piso(r0 = pixels abaixo do meio da mão) -> r0 = tipo do bloco (guia.TIPO: 0 aberto, 1 parede)
    a.label('piso')
    a.push([], lr=True); a.ldr_i('r1', 'r6', Y); a.asr('r1', 'r1', 8); a.add_r('r1', 'r1', 'r0'); a.asr('r1', 'r1', 4); a.ldr_i('r0', 'r6', X); a.asr('r0', 'r0', 12); a.bl('bloco'); a.pop(['r1']); a.bx('r1')
    a.label('bloco')                                                                                        # (r0, r1) em blocos; fora da sala = parede
    a.push([], lr=True); a.nivel('r2', 'r3'); a.addi('r2', 0xBC); a.ldrh_i('r3', 'r2', 0); a.lsr('r3', 'r3', 4); a.alu('cmp', 'r0', 'r3'); a.bc('hs', 'bfora'); a.ldrh_i('r3', 'r2', 2); a.lsr('r3', 'r3', 4); a.alu('cmp', 'r1', 'r3'); a.bc('hs', 'bfora')
    a.bl(tipode); a.b('bfim')
    a.label('bfora'); a.mov('r0', 1)
    a.label('bfim'); a.pop(['r1']); a.bx('r1')
    a.pool()

    # ===== alvos =====
    # lista(): r0 = objetos da sala do Kirby
    a.label('lista')
    a.nivel('r0', 'r1'); a.ldr_lit('r1', guia.PORTA_NIVEL); a.ldrb_r('r0', 'r0', 'r1'); a.lsl('r0', 'r0', 8); a.ldr_lit('r1', guia.LISTA); a.add_r('r0', 'r0', 'r1'); a.bx('lr')
    # vivo(r7) -> flag eq = não serve: inimigo ou chefe com vida, na sala, sem estar sendo engolido
    a.label('vivo')
    a.ldrb_i('r0', 'r7', 0); a.cmpi('r0', 1); a.bc('ne', 'morto'); a.mov('r0', 0x82); a.ldrb_r('r0', 'r7', 'r0'); a.cmpi('r0', 0x52); a.bc('hi', 'morto')
    for t in INVENCIVEL + (0x36,): a.cmpi('r0', t); a.bc('eq', 'morto')
    a.mov('r0', 0x80); a.ldrsh('r0', 'r7', 'r0'); a.cmpi('r0', 0); a.bc('le', 'morto'); a.ldr_i('r0', 'r7', 8); a.ldr_lit('r1', 0x1200); a.alu('tst', 'r0', 'r1'); a.bc('ne', 'morto')
    a.mov('r0', 0x60); a.ldrh_r('r0', 'r7', 'r0'); a.ldrh_i('r1', 'r6', SALA); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'morto')
    a.mov('r0', 1); a.cmpi('r0', 0); a.bx('lr')
    a.label('morto'); a.mov('r0', 0); a.cmpi('r0', 0); a.bx('lr')
    # vale() -> eq = o alvo sumiu; senão r7 = alvo (o ponteiro só vale se ainda está na lista da sala)
    a.label('vale')
    a.push([], lr=True); a.ldr_i('r7', 'r6', ALVO); a.bl('lista'); a.mov('r2', 32)
    a.label('vlista'); a.ldr_i('r1', 'r0', 0); a.cmpi('r1', 0); a.bc('eq', 'vnao'); a.alu('cmp', 'r1', 'r7'); a.bc('eq', 'vsim'); a.addi('r0', 4); a.subi('r2', 1); a.bc('ne', 'vlista')
    a.label('vnao'); a.mov('r0', 0); a.b('vfim')
    a.label('vsim'); a.lb('r0', EV); a.cmpi('r0', SERRA); a.bc('eq', 'vcorda'); a.bl('vivo'); a.b('vfim')
    a.label('vcorda'); a.bl('inteira')
    a.label('vfim'); a.pop(['r1']); a.cmpi('r0', 0); a.bx('r1')
    # inteira(r7) -> ne = plataforma ainda pendurada pela corda, na sala
    a.label('inteira')
    a.ldrb_i('r0', 'r7', 0); a.cmpi('r0', 1); a.bc('ne', 'kcaiu'); a.mov('r0', 0x82); a.ldrb_r('r0', 'r7', 'r0'); a.cmpi('r0', PLATAFORMA); a.bc('ne', 'kcaiu')
    a.mov('r0', 0x78); a.ldr_r('r0', 'r7', 'r0'); a.ldr_lit('r1', PENDURADA | 1); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'kcaiu'); a.ldr_i('r0', 'r7', 8); a.ldr_lit('r1', 0x1200); a.alu('tst', 'r0', 'r1'); a.bc('ne', 'kcaiu')
    a.mov('r0', 0x60); a.ldrh_r('r0', 'r7', 'r0'); a.ldrh_i('r1', 'r6', SALA); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'kcaiu')
    a.mov('r0', 1); a.cmpi('r0', 0); a.bx('lr')
    a.label('kcaiu'); a.mov('r0', 0); a.cmpi('r0', 0); a.bx('lr')
    # emcima(r7) -> ne = algum Kirby da sala em cima da plataforma ou no ar logo acima dela
    a.label('emcima')
    a.push(['r4', 'r5'], lr=True); a.ldr_lit('r4', KIRBYS); a.mov('r5', 4)
    a.label('ekirby')
    a.mov('r0', 0x60); a.ldrh_r('r0', 'r4', 'r0'); a.ldrh_i('r1', 'r6', SALA); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'eprox')
    a.ldr_i('r0', 'r4', 0x40); a.ldr_i('r1', 'r7', 0x40); a.sub_r('r0', 'r0', 'r1'); a.asr('r0', 'r0', 8); a.addi('r0', 26); a.cmpi('r0', 52); a.bc('hi', 'eprox')
    a.ldr_i('r0', 'r4', 0x44); a.ldr_i('r1', 'r7', 0x44); a.sub_r('r0', 'r0', 'r1'); a.asr('r0', 'r0', 8); a.addi('r0', 60); a.cmpi('r0', 64); a.bc('hi', 'eprox')
    a.mov('r0', 1); a.b('efim')
    a.label('eprox'); a.ldr_lit('r0', 0x1A8); a.add_r('r4', 'r4', 'r0'); a.subi('r5', 1); a.bc('ne', 'ekirby'); a.mov('r0', 0)
    a.label('efim'); a.pop(['r4', 'r5']); a.pop(['r1']); a.cmpi('r0', 0); a.bx('r1')
    # dono() -> ne = este jogador pode ter a mão: Kirby preto ou Meta Knight
    a.label('dono')
    a.mov('r0', 0xDF); a.ldrb_r('r0', 'r4', 'r0'); a.cmpi('r0', 5); a.bc('eq', 'dsim'); a.ldr_lit('r0', MKF); a.ldrb_r('r0', 'r0', 'r5'); a.cmpi('r0', 1); a.bc('eq', 'dsim')
    a.mov('r0', 0); a.cmpi('r0', 0); a.bx('lr')
    a.label('dsim'); a.mov('r0', 1); a.cmpi('r0', 0); a.bx('lr')
    # cbloco() -> r0, r1 = meio do bloco escolhido
    a.label('cbloco')
    a.mov('r2', 0x80); a.lsl('r2', 'r2', 4); a.lb('r0', BX); a.lsl('r0', 'r0', 12); a.add_r('r0', 'r0', 'r2'); a.lb('r1', BY); a.lsl('r1', 'r1', 12); a.add_r('r1', 'r1', 'r2'); a.bx('lr')
    # pisa(r0, r1 = bloco) -> ne = algum Kirby da sala em cima dele
    a.label('pisa')
    a.push(['r4', 'r5', 'r7'], lr=True); a.lsl('r5', 'r0', 4); a.addi('r5', 8); a.lsl('r7', 'r1', 4); a.ldr_lit('r4', KIRBYS); a.mov('r3', 4)
    a.label('pkirby')
    a.mov('r0', 0x60); a.ldrh_r('r0', 'r4', 'r0'); a.ldrh_i('r1', 'r6', SALA); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'pprox')
    a.ldr_i('r0', 'r4', 0x40); a.asr('r0', 'r0', 8); a.sub_r('r0', 'r0', 'r5'); a.addi('r0', 15); a.cmpi('r0', 30); a.bc('hi', 'pprox')
    a.ldr_i('r0', 'r4', 0x44); a.asr('r0', 'r0', 8); a.sub_r('r0', 'r7', 'r0'); a.addi('r0', 8); a.cmpi('r0', 48); a.bc('hi', 'pprox')
    a.mov('r0', 1); a.b('pisafim')
    a.label('pprox'); a.ldr_lit('r0', 0x1A8); a.add_r('r4', 'r4', 'r0'); a.subi('r3', 1); a.bc('ne', 'pkirby'); a.mov('r0', 0)
    a.label('pisafim'); a.pop(['r4', 'r5', 'r7']); a.pop(['r1']); a.cmpi('r0', 0); a.bx('r1')
    # acha(r0, r1 = bloco) -> r0 = ficha dele na lista da sala, ou 0. A busca do jogo (0x080025AC) não termina se ele não está lá
    a.label('acha')
    a.push(['r4', 'r7']); a.movh('r4', 'r0'); a.movh('r7', 'r1'); a.nivel('r2', 'r3'); a.movh('r3', 'r2'); a.addi('r3', 0xBC); a.ldrh_i('r3', 'r3', 0); a.lsr('r3', 'r3', 4); a.alu('mul', 'r1', 'r3'); a.add_r('r1', 'r1', 'r0')
    a.mov('r0', 0xF0); a.lsl('r0', 'r0', 1); a.ldr_r('r0', 'r2', 'r0')                                       # +0x1E0: a lista
    a.ldr_lit('r3', guia.PORTA_NIVEL); a.ldrb_r('r2', 'r2', 'r3'); a.ldr_lit('r3', 1950); a.alu('mul', 'r2', 'r3'); a.ldr_lit('r3', guia.MAPA); a.add_r('r2', 'r2', 'r3'); a.ldrb_r('r1', 'r2', 'r1')
    a.cmpi('r1', 0xF0); a.bc('lo', 'anao'); a.cmpi('r1', 0xF7); a.bc('hi', 'anao')
    a.label('aficha')
    a.ldrb_i('r2', 'r0', 0); a.cmpi('r2', 0); a.bc('eq', 'anao'); a.cmpi('r2', 1); a.bc('ne', 'aoutra')
    for k, r_ in ((2, 'r4'), (3, 'r7'), (1, 'r1')): a.ldrb_i('r2', 'r0', k); a.alu('cmp', 'r2', r_); a.bc('ne', 'aoutra')
    a.ldrb_i('r2', 'r0', 16); a.cmpi('r2', 0xF0); a.bc('hs', 'anao'); a.b('afim')                            # no lugar fica outro bloco: não mexe
    a.label('aoutra'); a.ldrh_i('r2', 'r0', 4); a.cmpi('r2', 0); a.bc('eq', 'anao'); a.add_r('r0', 'r0', 'r2'); a.b('aficha')
    a.label('anao'); a.mov('r0', 0)
    a.label('afim'); a.pop(['r4', 'r7']); a.bx('lr')
    a.pool()
    # blocos() -> r0 = 1 e BX, BY = o bloco a tirar: o mais alto; na mesma altura, o mais perto do Kirby. Na pilha, uma máscara por linha da
    # janela (com uma linha vazia em cada ponta): ar, blocos e até onde dá para chegar pelo ar saindo do Kirby
    AR, BL, VEM, X0, Y0, LIN = 0, 2 * (LINS + 2), 4 * (LINS + 2), 80, 84, 88
    a.label('blocos')
    a.push(['r4', 'r5', 'r6', 'r7'], lr=True); a.subsp(92)
    a.h(0x466B); a.mov('r0', 0); a.mov('r1', 20)                                                            # mov r3, sp
    a.label('blimpa'); a.str_i('r0', 'r3', 0); a.addi('r3', 4); a.subi('r1', 1); a.bc('ne', 'blimpa')
    a.ldr_i('r0', 'r4', 0x40); a.asr('r0', 'r0', 12); a.subi('r0', COLS // 2); a.spw('r0', X0 // 4); a.ldr_i('r0', 'r4', 0x44); a.asr('r0', 'r0', 12); a.subi('r0', LINS // 2); a.spw('r0', Y0 // 4)
    a.mov('r0', 0); a.spw('r0', LIN // 4)
    a.label('blinha'); a.mov('r4', 0); a.mov('r6', 0); a.mov('r7', 0)
    a.label('bcol')
    a.spr('r0', X0 // 4); a.add_r('r0', 'r0', 'r4'); a.spr('r1', Y0 // 4); a.spr('r2', LIN // 4); a.add_r('r1', 'r1', 'r2'); a.bl('bloco'); a.mov('r1', 1); a.h(0x4080 | 4 << 3 | 1)     # lsl r1, r4
   
    a.cmpi('r0', 1); a.bc('eq', 'bsegue'); a.cmpi('r0', 2); a.bc('eq', 'bquebra'); a.alu('orr', 'r7', 'r1'); a.b('bsegue')
    a.label('bquebra'); a.alu('orr', 'r6', 'r1')
    a.label('bsegue'); a.addi('r4', 1); a.cmpi('r4', COLS); a.bc('lo', 'bcol')
    a.spr('r2', LIN // 4); a.lsl('r1', 'r2', 1); a.h(0x466B); a.add_r('r3', 'r3', 'r1'); a.strh_i('r7', 'r3', AR + 2); a.strh_i('r6', 'r3', BL + 2)
    a.addi('r2', 1); a.spw('r2', LIN // 4); a.cmpi('r2', LINS); a.bc('lo', 'blinha')
    a.mov('r7', 24)
    a.label('binunda'); a.h(0x466B); a.addi('r3', VEM + 2 * (LINS // 2 + 1)); a.ldrh_i('r0', 'r3', 0); a.mov('r1', 1 << COLS // 2); a.alu('orr', 'r0', 'r1'); a.strh_i('r0', 'r3', 0)
    a.h(0x466B); a.addi('r3', 2); a.mov('r4', LINS)
    a.label('bespalha'); a.movh('r2', 'r3'); a.addi('r2', VEM); a.ldrh_i('r0', 'r2', 0); a.lsl('r1', 'r0', 1); a.lsr('r6', 'r0', 1); a.alu('orr', 'r0', 'r1'); a.alu('orr', 'r0', 'r6')
    a.ldrh_i('r1', 'r2', 2); a.alu('orr', 'r0', 'r1'); a.subi('r2', 2); a.ldrh_i('r1', 'r2', 0); a.alu('orr', 'r0', 'r1'); a.ldrh_i('r1', 'r3', AR); a.alu('and_', 'r0', 'r1'); a.strh_i('r0', 'r2', 2)
    a.addi('r3', 2); a.subi('r4', 1); a.bc('ne', 'bespalha'); a.subi('r7', 1); a.bc('ne', 'binunda')
    a.mov('r0', 0); a.spw('r0', LIN // 4); a.spr('r4', 23); a.spr('r6', 25)                                 # r4 e r6 de volta (guardados logo acima dos 92 bytes)
    a.label('bescolhe')
    a.spr('r0', LIN // 4); a.lsl('r0', 'r0', 1); a.h(0x466B); a.add_r('r3', 'r3', 'r0'); a.movh('r2', 'r3'); a.addi('r2', VEM); a.ldrh_i('r0', 'r2', 2); a.lsl('r1', 'r0', 1); a.lsr('r7', 'r0', 1); a.alu('orr', 'r7', 'r1')
    a.ldrh_i('r1', 'r2', 0); a.alu('orr', 'r7', 'r1'); a.ldrh_i('r1', 'r2', 4); a.alu('orr', 'r7', 'r1'); a.ldrh_i('r1', 'r3', BL + 2); a.alu('and_', 'r7', 'r1'); a.bc('eq', 'bnalinha')
    for d in [s * k for k in range(COLS // 2 + 1) for s in ((-1, 1) if k else (1,))]:                          # do Kirby para fora
        z = novo(); a.lsr('r0', 'r7', COLS // 2 + d + 1) if COLS // 2 + d + 1 else None; a.bc('lo', z); a.mov('r0', COLS // 2 + d); a.bl('bserve'); a.bc('ne', 'bachou'); a.label(z)
    a.label('bnalinha'); a.spr('r0', LIN // 4); a.addi('r0', 1); a.spw('r0', LIN // 4); a.cmpi('r0', LINS); a.bc('lo', 'bescolhe')
    a.mov('r0', 0); a.b('bfimb')
    a.label('bachou'); a.mov('r0', 1)
    a.label('bfimb'); a.h(0xB000 | 92 // 4); a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r1']); a.bx('r1')
    a.label('bserve')                                                                                       # r0 = coluna da janela -> ne = serve (e já anota)
    a.push([], lr=True); a.spr('r1', X0 // 4 + 1); a.add_r('r0', 'r0', 'r1'); a.spr('r1', Y0 // 4 + 1); a.spr('r2', LIN // 4 + 1); a.add_r('r1', 'r1', 'r2'); a.sb('r0', BX); a.sb('r1', BY)
    a.bl('pisa'); a.bc('ne', 'bnserve'); a.lb('r0', BX); a.lb('r1', BY); a.bl('acha'); a.b('bsfim')
    a.label('bnserve'); a.mov('r0', 0)
    a.label('bsfim'); a.pop(['r1']); a.cmpi('r0', 0); a.bx('r1')
    a.pool()
    # quadra(): o bloco na mão acompanha a mão; solto (jogado, ou ela levou um golpe), voa em arco e estoura
    a.label('quadra')
    a.push(['r7'], lr=True); a.movh('r7', 'r6'); a.addi('r7', QX); a.ldrb_i('r0', 'r7', QV - QX); a.cmpi('r0', 0); a.bc('eq', 'qfim'); a.cmpi('r0', 255); a.bc('ne', 'qvoa')
    a.ldr_i('r0', 'r6', X); a.asr('r0', 'r0', 8); a.strh_i('r0', 'r7', 0); a.ldr_i('r0', 'r6', Y); a.asr('r0', 'r0', 8); a.addi('r0', 11); a.strh_i('r0', 'r7', 2)
    a.lb('r0', EV); a.cmpi('r0', CARREGA); a.bc('ne', 'qsolta'); a.lb('r0', T); a.cmpi('r0', SOBE); a.bc('lo', 'qfim')
    a.label('qsolta'); a.mov('r0', VOO); a.strb_i('r0', 'r7', QV - QX); a.mov('r2', 0); a.ldr_i('r0', 'r6', X); a.ldr_i('r1', 'r4', 0x40); a.alu('cmp', 'r0', 'r1'); a.bc('ge', 'qlado'); a.mov('r2', 1)
    a.label('qlado'); a.strb_i('r2', 'r7', QL - QX); som(SOM_TIRO); a.b('qfim')                              # para longe do Kirby
    a.label('qvoa'); a.subi('r0', 1); a.strb_i('r0', 'r7', QV - QX); a.cmpi('r0', 0); a.bc('eq', 'qestoura')
    a.mov('r1', VOO); a.sub_r('r1', 'r1', 'r0'); a.lsr('r1', 'r1', 1); a.subi('r1', 4); a.ldrh_i('r0', 'r7', 2); a.add_r('r0', 'r0', 'r1'); a.strh_i('r0', 'r7', 2)
    a.ldrh_i('r0', 'r7', 0); a.addi('r0', 3); a.ldrb_i('r1', 'r7', QL - QX); a.cmpi('r1', 0); a.bc('eq', 'qdir'); a.subi('r0', 6); a.label('qdir'); a.strh_i('r0', 'r7', 0); a.b('qfim')
    a.label('qestoura'); a.movh('r0', 'r4'); a.mov('r1', 0); a.ldr_lit('r2', 0x28D); a.mov('r3', 0); a.push(['r7']); a.ldr_lit('r7', EFEITO | 1); a.bl('via7'); a.pop(['r7']); a.cmpi('r0', 0); a.bc('eq', 'qsom')
    a.ldrh_i('r1', 'r7', 0); a.lsl('r1', 'r1', 8); a.str_i('r1', 'r0', 0x34); a.ldrh_i('r1', 'r7', 2); a.lsl('r1', 'r1', 8); a.str_i('r1', 'r0', 0x38)
    a.label('qsom'); som(SOM_SAI)
    a.label('qfim'); a.pop(['r7']); a.pop(['r0']); a.bx('r0')
    a.pool()
    # pinta(): copia o desenho do bloco (BX, BY) do cenário para a memória de vídeo dela. Só no aparelho de quem está na sala
    # pilha: 0..3 tabela das 16 cores, 4 mapa (canto do bloco), 5 passo da linha, 6 desenhos do cenário, 7 destino, 8 número do quadradinho, 9 cores, 10 diferença anterior
    a.label('pinta')
    a.push(['r4', 'r5', 'r6', 'r7'], lr=True); a.subsp(44)
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r2', 'r0', 0); a.ldr_lit('r1', 0x1A8); a.alu('mul', 'r1', 'r2'); a.ldr_lit('r0', KIRBYS + 0x60); a.ldrh_r('r0', 'r0', 'r1'); a.ldrh_i('r1', 'r6', SALA); a.alu('cmp', 'r0', 'r1'); a.far('ne', 'tfim')
    a.lb('r0', VR); a.cmpi('r0', 0); a.far('eq', 'tfim')
    a.ldr_lit('r0', NIVEL_T); a.alu('mul', 'r0', 'r2'); a.ldr_lit('r1', NIVEL + 0xC4); a.ldr_r('r0', 'r0', 'r1'); a.spw('r0', 6)
    a.lsl('r0', 'r5', 9); a.ldr_lit('r1', VRAM + 0x180); a.add_r('r0', 'r0', 'r1'); a.spw('r0', 7)
    a.nivel('r7', 'r0'); a.movh('r0', 'r7'); a.addi('r0', 0xBC); a.ldrh_i('r0', 'r0', 0); a.lsr('r0', 'r0', 3); a.lsl('r0', 'r0', 1); a.spw('r0', 5)       # bytes por linha
    a.lb('r1', BY); a.lsl('r1', 'r1', 1); a.alu('mul', 'r1', 'r0'); a.lb('r0', BX); a.lsl('r0', 'r0', 2); a.add_r('r1', 'r1', 'r0'); a.ldr_lit('r0', 0x198); a.ldr_r('r0', 'r7', 'r0'); a.add_r('r1', 'r1', 'r0'); a.spw('r1', 4)
    # tabela: para cada cor do bloco, a mais parecida da fileira da mão
    a.ldrh_i('r0', 'r1', 0); a.lsr('r0', 'r0', 12); a.lsl('r0', 'r0', 5); a.ldr_lit('r1', BGPAL); a.add_r('r4', 'r0', 'r1')
    a.mov('r0', FILEIRA); a.ldr_lit('r1', NCORES); a.ldrb_i('r1', 'r1', 0); a.cmpi('r1', 7); a.bc('lo', 'tcor'); a.movh('r0', 'r5'); a.label('tcor'); a.lsl('r0', 'r0', 5); a.ldr_lit('r1', OBJPAL); a.add_r('r0', 'r0', 'r1'); a.spw('r0', 9)
    a.mov('r0', 0); a.spw('r0', 0); a.mov('r5', 1)
    a.label('tcada'); a.lsl('r0', 'r5', 1); a.ldrh_r('r6', 'r4', 'r0'); a.ldr_lit('r7', 0x7FFFFFFF); a.spw('r7', 8); a.mov('r7', 1)      # r6 = cor; r7 = candidata; [8] = melhor distância
    a.label('tcand')
    a.spr('r0', 9); a.lsl('r1', 'r7', 1); a.ldrh_r('r2', 'r0', 'r1'); a.mov('r3', 0)
    for d in (0, 5, 10):
        a.lsl('r0', 'r6', 27 - d); a.lsr('r0', 'r0', 27); a.lsl('r1', 'r2', 27 - d); a.lsr('r1', 'r1', 27); a.sub_r('r0', 'r0', 'r1'); a.spr('r1', 10); a.spw('r0', 10); a.sub_r('r1', 'r0', 'r1'); a.push(['r1']); a.movh('r1', 'r0'); a.alu('mul', 'r0', 'r1'); a.add_r('r3', 'r3', 'r0'); a.pop(['r0'])
        if d: a.movh('r1', 'r0'); a.alu('mul', 'r0', 'r1'); a.lsl('r0', 'r0', 2); a.add_r('r3', 'r3', 'r0')     # o tom pesa mais que a claridade: cinza continua cinza
    a.spr('r0', 8); a.alu('cmp', 'r3', 'r0'); a.bc('ge', 'tpior'); a.spw('r3', 8); a.h(0x4668); a.strb_r('r7', 'r0', 'r5')      # mov r0, sp
    a.label('tpior'); a.addi('r7', 1); a.cmpi('r7', 16); a.bc('lo', 'tcand')
    a.addi('r5', 1); a.cmpi('r5', 16); a.bc('lo', 'tcada')
    # os 4 quadradinhos
    a.mov('r0', 0); a.spw('r0', 8)
    a.label('tquad')
    a.spr('r1', 4); a.spr('r0', 8); a.lsr('r2', 'r0', 1); a.spr('r3', 5); a.alu('mul', 'r2', 'r3'); a.add_r('r1', 'r1', 'r2'); a.mov('r2', 1); a.alu('and_', 'r0', 'r2'); a.lsl('r0', 'r0', 1); a.ldrh_r('r6', 'r1', 'r0')
    a.lsl('r0', 'r6', 22); a.lsr('r0', 'r0', 17); a.spr('r1', 6); a.add_r('r4', 'r0', 'r1'); a.mov('r5', 0)      # r6 = casa do mapa, r4 = desenho, r5 = linha
    a.label('tlinha')
    a.movh('r0', 'r5'); a.lsr('r1', 'r6', 12); a.bc('lo', 'tnormal'); a.mov('r1', 7); a.alu('eor', 'r0', 'r1'); a.label('tnormal'); a.lsl('r0', 'r0', 2); a.ldr_r('r0', 'r4', 'r0'); a.mov('r7', 0); a.mov('r3', 8)
    a.push(['r4', 'r5'])
    a.label('tponto')                                                                                       # r0 = 8 pontos, r7 = saída
    a.lsr('r1', 'r6', 11); a.bc('lo', 'tdireto'); a.lsl('r1', 'r0', 28); a.lsr('r1', 'r1', 28); a.lsr('r0', 'r0', 4); a.b('tpega')      # espelhado
    a.label('tdireto'); a.lsr('r1', 'r0', 28); a.lsl('r0', 'r0', 4)
    a.label('tpega'); a.h(0x466A); a.addi('r2', 8); a.ldrb_r('r1', 'r2', 'r1'); a.lsl('r7', 'r7', 4); a.alu('orr', 'r7', 'r1'); a.subi('r3', 1); a.bc('ne', 'tponto')
    a.pop(['r4', 'r5']); a.spr('r1', 7); a.str_i('r7', 'r1', 0); a.addi('r1', 4); a.spw('r1', 7)
    a.addi('r5', 1); a.cmpi('r5', 8); a.bc('lo', 'tlinha')
    a.spr('r0', 8); a.addi('r0', 1); a.spw('r0', 8); a.cmpi('r0', 4); a.bc('lo', 'tquad')
    a.label('tfim'); a.h(0xB000 | 44 // 4); a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r0']); a.bx('r0')
    a.pool()
    # corda() -> r0 = plataforma pendurada perto do Kirby e sem parede entre ele e a corda, ou 0
    a.label('corda')
    a.push(['r7'], lr=True); a.bl('lista'); a.movh('r2', 'r0'); a.mov('r3', 32)
    a.label('klista')
    a.ldr_i('r7', 'r2', 0); a.cmpi('r7', 0); a.bc('eq', 'knada'); a.push(['r2', 'r3']); a.bl('inteira'); a.bc('eq', 'kprox'); a.bl('emcima'); a.bc('ne', 'kprox')
    a.bl('centro')
    for r_, c, lim in (('r0', 0x40, PERTO_X), ('r1', 0x44, PERTO_Y)):
        a.ldr_i('r2', 'r4', c); a.sub_r(r_, r_, 'r2'); a.ldr_lit('r2', lim << 8); a.add_r('r3', r_, 'r2'); a.lsl('r2', 'r2', 1); a.alu('cmp', 'r3', 'r2'); a.bc('hi', 'kprox')
    a.push(['r4', 'r6', 'r7']); a.asr('r0', 'r0', 3); a.asr('r1', 'r1', 3); a.push(['r0', 'r1'])               # 8 passos em linha reta
    a.ldr_i('r6', 'r4', 0x44); a.ldr_i('r4', 'r4', 0x40); a.mov('r7', 8)
    a.label('kpasso')
    a.h(0x9800); a.add_r('r4', 'r4', 'r0'); a.h(0x9901); a.add_r('r6', 'r6', 'r1'); a.asr('r0', 'r4', 12); a.asr('r1', 'r6', 12); a.bl('bloco')
    a.cmpi('r0', 1); a.bc('eq', 'kparede'); a.cmpi('r0', 2); a.bc('eq', 'kparede'); a.subi('r7', 1); a.bc('ne', 'kpasso')
    a.pop(['r0', 'r1']); a.pop(['r4', 'r6', 'r7']); a.pop(['r2', 'r3']); a.movh('r0', 'r7'); a.b('kfim')
    a.label('kparede'); a.pop(['r0', 'r1']); a.pop(['r4', 'r6', 'r7'])
    a.label('kprox'); a.pop(['r2', 'r3']); a.addi('r2', 4); a.subi('r3', 1); a.bc('ne', 'klista')
    a.label('knada'); a.mov('r0', 0)
    a.label('kfim'); a.pop(['r7']); a.pop(['r1']); a.bx('r1')
    a.pool()
    # caixa(r0, r1 = ponto 8.8; r2, r3 = folga em pixels; r7 = objeto) -> r0 = 1 se o ponto está na caixa de acerto dele + folga
    a.label('caixa')
    a.push(['r4', 'r5'], lr=True)
    for eixo, (c, m) in enumerate(((0x38, 0x3A), (0x39, 0x3B))):
        p, f = ('r0', 'r2') if not eixo else ('r1', 'r3')
        a.ldr_i('r4', 'r7', 0x40 + 4 * eixo); a.sub_r('r4', p, 'r4'); a.asr('r4', 'r4', 8)
        a.mov('r5', c); a.ldrsb('r5', 'r7', 'r5')
        if not eixo:                                                                                        # virado para a esquerda: caixa espelhada
            a.push(['r0', 'r1']); a.ldr_i('r0', 'r7', 8); a.mov('r1', 1); a.alu('tst', 'r0', 'r1'); a.pop(['r0', 'r1']); a.bc('eq', 'semesp'); a.neg('r4', 'r4'); a.label('semesp')
        a.sub_r('r4', 'r4', 'r5'); a.mov('r5', m); a.ldrsb('r5', 'r7', 'r5'); a.sub_r('r4', 'r4', 'r5')          # distância até o meio
        a.add_r('r5', 'r5', f); a.add_r('r4', 'r4', 'r5'); a.lsl('r5', 'r5', 1); a.alu('cmp', 'r4', 'r5'); a.bc('hi', 'cfora')
    a.mov('r0', 1); a.b('cfim'); a.label('cfora'); a.mov('r0', 0)
    a.label('cfim'); a.pop(['r4', 'r5']); a.pop(['r1']); a.bx('r1')
    a.label('encosta')
    a.push([], lr=True); a.ldr_i('r0', 'r6', X); a.ldr_i('r1', 'r6', Y); a.mov('r2', 6); a.mov('r3', 6); a.bl('caixa'); a.pop(['r1']); a.cmpi('r0', 0); a.bx('r1')
    # machuca() -> r0 = inimigo ou tiro que encostou na mão, ou 0
    a.label('machuca')
    a.push(['r7'], lr=True); a.bl('lista'); a.movh('r2', 'r0'); a.mov('r3', 32)
    a.label('mlista')
    a.ldr_i('r7', 'r2', 0); a.cmpi('r7', 0); a.bc('eq', 'mnada'); a.push(['r2', 'r3'])
    a.mov('r0', 0x82); a.ldrb_r('r0', 'r7', 'r0'); a.cmpi('r0', 0x52); a.bc('hi', 'mtiro'); a.mov('r0', 0x80); a.ldrsh('r0', 'r7', 'r0'); a.cmpi('r0', 0); a.bc('le', 'mprox'); a.b('mpode')
    a.label('mtiro'); a.cmpi('r0', 0x9B); a.bc('lo', 'mprox')
    for t in (0xA3, 0xA4, 0xA5, 0xB1): a.cmpi('r0', t); a.bc('eq', 'mprox')                                    # estrelas não machucam
    a.label('mpode')
    a.mov('r0', 0x60); a.ldrh_r('r0', 'r7', 'r0'); a.ldrh_i('r1', 'r6', SALA); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'mprox')
    a.ldr_i('r0', 'r7', 8); a.ldr_lit('r1', 0x1200); a.alu('tst', 'r0', 'r1'); a.bc('ne', 'mprox')
    a.ldr_i('r0', 'r7', 0x68); a.mov('r1', 7); a.alu('tst', 'r0', 'r1'); a.bc('eq', 'mprox'); a.mov('r0', 0x63); a.ldrsb('r0', 'r7', 'r0'); a.cmpi('r0', 0); a.bc('le', 'mprox')   # agora ele machuca?
    a.ldr_i('r0', 'r6', X); a.ldr_i('r1', 'r6', Y); a.mov('r2', 8); a.mov('r3', 6); a.bl('caixa'); a.cmpi('r0', 0); a.bc('eq', 'mprox')
    a.pop(['r2', 'r3']); a.movh('r0', 'r7'); a.b('mfim')
    a.label('mprox'); a.pop(['r2', 'r3']); a.addi('r2', 4); a.subi('r3', 1); a.bc('ne', 'mlista')
    a.label('mnada'); a.mov('r0', 0)
    a.label('mfim'); a.pop(['r7']); a.pop(['r1']); a.bx('r1')
    a.pool()

    # ===== balas: 4 pixels por quadro; param em parede ou bloco (sem quebrar) =====
    a.label('voa')
    a.push(['r4', 'r7'], lr=True); a.movh('r0', 'r8'); a.push(['r0'])
    a.mov('r0', 0)
    a.label('vbala')
    a.movh('r8', 'r0'); a.movh('r1', 'r6'); a.addi('r1', BALAS); a.add_r('r1', 'r1', 'r0'); a.push(['r1'])
    a.ldrb_i('r0', 'r1', 4); a.cmpi('r0', 0); a.bc('eq', 'vprox'); a.subi('r0', 1); a.strb_i('r0', 'r1', 4)
    a.ldrh_i('r0', 'r1', 0); a.addi('r0', 3); a.ldrb_i('r2', 'r1', 5); a.cmpi('r2', 0); a.bc('eq', 'vdir'); a.subi('r0', 6); a.label('vdir'); a.strh_i('r0', 'r1', 0)
    a.bl('rastro'); a.h(0x9900); a.ldrh_i('r0', 'r1', 0); a.ldrh_i('r1', 'r1', 2); a.lsr('r0', 'r0', 4); a.lsr('r1', 'r1', 4); a.bl('bloco'); a.cmpi('r0', 1); a.bc('eq', 'vsome'); a.cmpi('r0', 2); a.bc('eq', 'vsome')
    a.bl('lista'); a.movh('r2', 'r0'); a.mov('r3', 32)
    a.label('vobj')
    a.ldr_i('r7', 'r2', 0); a.cmpi('r7', 0); a.bc('eq', 'vprox'); a.push(['r2', 'r3']); a.bl('vivo'); a.bc('eq', 'vseg')
    a.h(0x9A02); a.ldrh_i('r0', 'r2', 0); a.lsl('r0', 'r0', 8); a.ldrh_i('r1', 'r2', 2); a.lsl('r1', 'r1', 8); a.mov('r2', 6); a.mov('r3', 5); a.bl('caixa'); a.cmpi('r0', 0); a.bc('eq', 'vseg')   # ldr r2, [sp, #8] = a bala
    a.pop(['r2', 'r3']); a.h(0x9A00)                                                                        # ldr r2, [sp]
    a.mov('r0', 0); a.strb_i('r0', 'r2', 4); a.bl('elem'); a.mov('r0', 1); a.bl('golpe'); a.b('vprox')
    a.label('vseg'); a.pop(['r2', 'r3']); a.addi('r2', 4); a.subi('r3', 1); a.bc('ne', 'vobj'); a.b('vprox')
    a.label('vsome'); a.h(0x9900); a.mov('r0', 0); a.strb_i('r0', 'r1', 4)                                    # ldr r1, [sp]
    a.label('vprox')
    a.pop(['r1']); a.movh('r0', 'r8'); a.addi('r0', 8); a.cmpi('r0', 8 * NBALAS); a.bc('lo', 'vbala')
    a.pop(['r0']); a.movh('r8', 'r0'); a.pop(['r4', 'r7']); a.pop(['r0']); a.bx('r0')
    a.pool()

    # ===== golpe(r0 = poder): o tiro do Laser, invisível, nasce no meio do alvo r7 e dura 4 quadros (aponta.varre) =====
    a.label('golpe')
    a.push(['r5', 'r6'], lr=True); a.push(['r1']); a.bl('prepara'); a.pop(['r5']); a.cmpi('r0', 0); a.bc('eq', 'gfim'); a.movh('r6', 'r0'); a.push(['r5'])
    a.movh('r0', 'r4'); a.chama(LASER)
    a.ldr_lit('r0', NUM_TASKS); a.ldrb_i('r0', 'r0', 0); a.subi('r0', 1); a.lsl('r0', 'r0', 2); a.ldr_lit('r1', TASK_PTRS); a.ldr_r('r0', 'r1', 'r0')
    a.ldrh_i('r1', 'r0', 6); a.ldrh_i('r0', 'r0', 0x12); a.mov('r2', 0x10); a.alu('tst', 'r0', 'r2'); a.bc('ne', 'gew'); a.mov('r0', 3); a.b('gsoma')
    a.label('gew'); a.lsl('r1', 'r1', 2); a.mov('r0', 2)
    a.label('gsoma'); a.lsl('r0', 'r0', 24); a.add_r('r5', 'r0', 'r1'); a.pop(['r2'])
    a.ldrb_i('r0', 'r5', 0); a.cmpi('r0', 2); a.bc('ne', 'gfim'); a.ldr_i('r0', 'r5', 0x70); a.alu('cmp', 'r0', 'r4'); a.bc('ne', 'gfim')
    a.mov('r1', 0x63); a.strb_r('r6', 'r5', 'r1'); a.ldr_lit('r0', 0x20001007)                                 # pancada, força máxima
    for k in (GELO, FOGO, CHOQUE, CORTE): z = novo(); a.cmpi('r2', k); a.bc('ne', z); a.ldr_lit('r0', TIPO68[k]); a.label(z)
    a.str_i('r0', 'r5', 0x68)
    a.movh('r1', 'r5'); a.addi('r1', 0x78); a.ldr_lit('r0', 'varre'); a.str_i('r0', 'r1', 0); a.ldr_lit('r0', 'acerta'); a.str_i('r0', 'r1', 4); a.ldr_lit('r0', 'bate'); a.str_i('r0', 'r1', 8); a.mov('r0', 0); a.str_i('r0', 'r1', 12)
    a.bl('centro')
    a.str_i('r0', 'r5', 0x40); a.str_i('r0', 'r5', 0x48); a.str_i('r1', 'r5', 0x44); a.str_i('r1', 'r5', 0x4C)
    a.mov('r0', 0); a.str_i('r0', 'r5', 0x50); a.mov('r0', 1); a.mov('r1', 0x8A); a.strb_r('r0', 'r5', 'r1')
    a.ldr_i('r0', 'r5', 8); a.lsl('r0', 'r0', 1); a.lsr('r0', 'r0', 1); a.ldr_lit('r1', 0x500); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r5', 8)
    a.label('gfim'); a.pop(['r5', 'r6']); a.pop(['r0']); a.bx('r0')
    a.pool()

    # ===== efeitos no inimigo comum: nenhum golpe dela mata de primeira =====
    # elem() -> r1 = tipo das balas desta rajada
    a.label('elem'); a.movh('r1', 'r6'); a.addi('r1', FICHA); a.ldrb_i('r1', 'r1', F_ELEM); a.bx('lr')
    # rastro(): faíscas do tipo da bala r8 enquanto ela voa
    a.label('rastro')
    a.push(['r7'], lr=True); a.h(0x9F02)                                                                    # ldr r7, [sp, #8] = a bala
    a.ldrb_i('r0', 'r7', 4); a.mov('r1', 7); a.alu('and_', 'r0', 'r1'); a.bc('ne', 'rfora'); a.bl('elem')
    for k, (an, va) in RASTRO.items(): z = novo(); a.cmpi('r1', k); a.bc('ne', z); a.ldr_lit('r2', an); a.mov('r3', va); a.b('rfaz'); a.label(z)
    a.b('rfora')
    a.label('rfaz'); a.push(['r7']); a.movh('r0', 'r4'); a.mov('r1', 0); a.ldr_lit('r7', EFEITO | 1); a.bl('via7'); a.pop(['r7']); a.cmpi('r0', 0); a.bc('eq', 'rfora')
    a.ldrh_i('r1', 'r7', 0); a.lsl('r1', 'r1', 8); a.str_i('r1', 'r0', 0x34); a.ldrh_i('r1', 'r7', 2); a.lsl('r1', 'r1', 8); a.str_i('r1', 'r0', 0x38)
    a.label('rfora'); a.pop(['r7']); a.pop(['r0']); a.bx('r0')
    # prepara(r0 = poder, r1 = tipo, r6 = estado) -> r0 = poder, ou 0 = não precisa do golpe. Só mexe em inimigo comum: ele leva o golpe com
    # 100 de vida (assim o jogo faz a reação de quem sobrevive) e a ficha devolve a vida certa, nunca menos que 1. Morre só se já estava
    # com 1, já tinha apanhado dela e o golpe não é bala
    a.label('prepara')
    a.push(['r5'], lr=True)
    a.push(['r0', 'r1']); a.movh('r5', 'r6'); a.addi('r5', FICHA)
    a.mov('r0', 0x82); a.ldrb_r('r0', 'r7', 'r0'); a.cmpi('r0', 0x37); a.far('hi', 'pnormal')
    a.ldrb_i('r0', 'r5', F_FASE); a.cmpi('r0', 1); a.bc('eq', 'pnormal')                                     # o golpe anterior ainda está chegando
    a.cmpi('r0', 0); a.bc('eq', 'plivre'); a.ldr_i('r0', 'r5', F_ALVO); a.alu('cmp', 'r0', 'r7'); a.bc('ne', 'plarga')
    a.h(0x9801); a.cmpi('r0', CHOQUE); a.bc('hi', 'plarga')                                                 # r0 = tipo. Bala em quem já está sob efeito: só renova
    a.strb_i('r0', 'r5', F_TIPO); a.mov('r1', 0); a.strb_i('r1', 'r5', F_T); a.bl('visual'); a.pop(['r0', 'r1']); a.mov('r0', 0); a.b('pfimp')
    a.label('plarga'); a.bl('larga_ef')
    a.label('plivre')
    a.mov('r2', 0x80); a.ldrsh('r0', 'r7', 'r2'); a.cmpi('r0', 90); a.bc('ge', 'pnormal')                     # a mão do outro jogador está batendo agora
    a.strh_i('r0', 'r5', F_VIDA); a.cmpi('r0', 1); a.bc('ne', 'ppoupa'); a.ldr_i('r1', 'r5', F_BATIDO); a.alu('cmp', 'r1', 'r7'); a.bc('ne', 'ppoupa'); a.h(0x9801); a.cmpi('r0', TONTO); a.bc('hs', 'pnormal')
    a.label('ppoupa')
    a.mov('r0', 100); a.strh_r('r0', 'r7', 'r2'); a.str_i('r7', 'r5', F_ALVO); a.str_i('r7', 'r5', F_BATIDO)
    a.push(['r5']); a.mov('r5', 0x56); a.ldrb_r('r5', 'r4', 'r5'); a.bl('lista'); a.pop(['r5']); a.str_i('r0', 'r5', F_LISTA)
    a.h(0x9801); a.strb_i('r0', 'r5', F_TIPO); a.h(0x9800); a.strb_i('r0', 'r5', F_PODER); a.mov('r0', 1); a.strb_i('r0', 'r5', F_FASE); a.mov('r0', 0); a.strb_i('r0', 'r5', F_T)
    a.label('pnormal'); a.pop(['r0', 'r1'])
    a.label('pfimp'); a.pop(['r5']); a.pop(['r1']); a.bx('r1')
    a.pool()
    # visual(r7 = alvo, r5 = ficha): gelo, chama, faísca ou estrelinha saindo dele
    a.label('visual')
    a.push([], lr=True); a.ldrb_i('r1', 'r5', F_TIPO); a.movh('r0', 'r7')
    for k, fn in VISUAL.items(): z = novo(); a.cmpi('r1', k); a.bc('ne', z); a.chama(fn); a.b('visfim'); a.label(z)
    a.cmpi('r1', RAIO); a.bc('ne', 'vtonto')
    a.mov('r1', 16); a.ldr_lit('r2', ANIM); a.mov('r3', var + NRAIO); a.push(['r7']); a.ldr_lit('r7', EFEITO | 1); a.bl('via7'); a.pop(['r7']); a.cmpi('r0', 0); a.bc('eq', 'visfim')
    a.ldr_lit('r2', RAIOS); a.sub_r('r1', 'r5', 'r2'); a.lsr('r1', 'r1', 5); a.addi('r1', 4); a.movh('r2', 'r0'); a.addi('r2', 0x20); a.strb_i('r1', 'r2', 0xB)   # roxo: fileira da coroa de quem apontou
    a.push(['r0']); a.bl('centro'); a.pop(['r2']); a.str_i('r0', 'r2', 0x34); a.str_i('r1', 'r2', 0x38); a.b('visfim')
    a.label('vtonto'); a.cmpi('r1', TONTO); a.bc('ne', 'visfim'); a.mov('r1', 0); a.ldr_lit('r2', 0x2A3); a.mov('r3', 0); a.push(['r7']); a.ldr_lit('r7', EFEITO | 1); a.bl('via7'); a.pop(['r7']); a.cmpi('r0', 0); a.bc('eq', 'visfim')
    a.ldr_i('r1', 'r0', 0x38); a.ldr_lit('r2', 14 << 8); a.sub_r('r1', 'r1', 'r2'); a.str_i('r1', 'r0', 0x38)
    a.label('visfim'); a.pop(['r0']); a.bx('r0')
    # tira(r7, r5): devolve cor, animação e contato. larga_ef(r5): encerra o efeito de onde estiver
    a.label('tira')
    a.movh('r1', 'r7'); a.addi('r1', 0x20); a.ldrb_i('r0', 'r5', F_COR); a.strb_i('r0', 'r1', 0xF); a.mov('r0', 0x10); a.strb_i('r0', 'r1', 0xC)
    a.mov('r1', 0x68); a.ldr_r('r0', 'r7', 'r1'); a.ldrh_i('r2', 'r5', F_CONTATO); a.alu('orr', 'r0', 'r2'); a.str_r('r0', 'r7', 'r1'); a.bx('lr')
    a.label('larga_ef')
    a.push(['r7'], lr=True); a.ldrb_i('r0', 'r5', F_FASE); a.cmpi('r0', 3); a.bc('ne', 'lzera'); a.ldr_i('r7', 'r5', F_ALVO); a.bl('noseu'); a.bc('eq', 'lzera')
    a.mov('r2', 0x78); a.ldr_r('r0', 'r7', 'r2'); a.ldr_lit('r1', 'nulo'); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'lcor'); a.ldr_i('r0', 'r5', F_ROTINA); a.str_r('r0', 'r7', 'r2'); a.mov('r0', 0); a.str_i('r0', 'r7', 0x50)
    a.label('lcor'); a.bl('tira')
    a.label('lzera'); a.mov('r0', 0); a.strb_i('r0', 'r5', F_FASE); a.pop(['r7']); a.pop(['r0']); a.bx('r0')
    a.label('veloc')                                                                                        # r0 = velocidade lateral; quem cai continua caindo, quem voa fica parado no ar
    a.movh('r1', 'r7'); a.addi('r1', 0x40); a.strh_i('r0', 'r1', 0x10); a.ldr_i('r2', 'r7', 8); a.lsr('r2', 'r2', 6); a.bc('hs', 'vcai'); a.mov('r2', 0); a.strh_i('r2', 'r1', 0x12); a.label('vcai'); a.bx('lr')
    # noseu(r7) -> eq = o inimigo não está mais na lista da sala dele (o ponteiro não vale mais)
    a.label('noseu')
    a.ldr_i('r0', 'r5', F_LISTA); a.mov('r2', 32)
    a.label('nlista'); a.ldr_i('r1', 'r0', 0); a.cmpi('r1', 0); a.bc('eq', 'nfora'); a.alu('cmp', 'r1', 'r7'); a.bc('eq', 'nachou'); a.addi('r0', 4); a.subi('r2', 1); a.bc('ne', 'nlista')
    a.label('nfora'); a.mov('r0', 0); a.cmpi('r0', 0); a.bx('lr')
    a.label('nachou'); a.ldrb_i('r0', 'r7', 0); a.cmpi('r0', 1); a.bc('ne', 'nfora'); a.mov('r0', 1); a.cmpi('r0', 0); a.bx('lr')
    a.label('nulo'); a.bx('lr')                                                                             # rotina do inimigo sob efeito: não pensa, não ataca
    a.pool()
    # raios(r4 = kirby, r5 = jogador): a ficha do apontar sem coroa. Alvo novo: solta o anterior e prende este; o mesmo: recomeça o tempo
    a.label('raios')
    a.push(['r5', 'r6', 'r7'], lr=True); a.ldr_lit('r6', RAIOS); a.lsl('r0', 'r5', 5); a.add_r('r6', 'r6', 'r0')
    a.ldr_i('r7', 'r6', F_NOVO); a.cmpi('r7', 0); a.bc('eq', 'rsegue'); a.mov('r0', 0); a.str_i('r0', 'r6', F_NOVO); a.ldr_lit('r0', SOM_RAIO); a.bl('som')
    a.bl('lista'); a.movh('r5', 'r6'); a.push(['r0'])
    a.ldrb_i('r0', 'r5', F_FASE); a.cmpi('r0', 0); a.bc('eq', 'rprende'); a.ldr_i('r1', 'r5', F_ALVO); a.alu('cmp', 'r1', 'r7'); a.bc('ne', 'rlarga')
    a.pop(['r0']); a.mov('r0', 0); a.strb_i('r0', 'r5', F_T); a.b('rsegue')
    a.label('rlarga'); a.bl('larga_ef')
    a.label('rprende'); a.pop(['r0']); a.str_i('r0', 'r5', F_LISTA); a.str_i('r7', 'r5', F_ALVO); a.mov('r0', RAIO); a.strb_i('r0', 'r5', F_TIPO); a.mov('r0', 0); a.strb_i('r0', 'r5', F_T); a.mov('r0', 2); a.strb_i('r0', 'r5', F_FASE)
    a.label('rsegue'); a.subi('r6', FICHA); a.bl('ficha')
    a.pop(['r5', 'r6', 'r7']); a.pop(['r0']); a.bx('r0')
    # ficha(r6 = estado): todo quadro. fase 1 = golpe chegando; 2 = reação do jogo; 3 = sob efeito
    a.label('ficha')
    a.push(['r4', 'r5', 'r7'], lr=True); a.movh('r5', 'r6'); a.addi('r5', FICHA)
    a.ldrb_i('r4', 'r5', F_FASE); a.cmpi('r4', 0); a.far('eq', 'ffim')
    a.ldr_i('r7', 'r5', F_ALVO); a.bl('noseu'); a.far('eq', 'fzera')
    a.ldrb_i('r3', 'r5', F_T); a.addi('r3', 1); a.strb_i('r3', 'r5', F_T)
    a.cmpi('r4', 2); a.bc('eq', 'fase2'); a.far('hi', 'fase3')
    # fase 1
    a.mov('r2', 0x80); a.ldrsh('r0', 'r7', 'r2'); a.cmpi('r0', 0); a.far('le', 'fzera'); a.cmpi('r0', 100); a.bc('ne', 'fchegou')
    a.cmpi('r3', 8); a.far('lo', 'ffim'); a.ldrh_i('r0', 'r5', F_VIDA); a.strh_r('r0', 'r7', 'r2'); a.b('fzera1')      # não acertou
    a.label('fchegou'); a.mov('r1', 100); a.sub_r('r1', 'r1', 'r0'); a.ldrh_i('r0', 'r5', F_VIDA); a.sub_r('r0', 'r0', 'r1'); a.cmpi('r0', 1); a.bc('ge', 'fvida'); a.mov('r0', 1)
    a.label('fvida'); a.strh_r('r0', 'r7', 'r2'); a.mov('r0', 2); a.strb_i('r0', 'r5', F_FASE); a.mov('r0', 0); a.strb_i('r0', 'r5', F_T); a.b('ffim1')
    a.label('fzera1'); a.b('fzera')
    a.label('ffim1'); a.b('ffim')
    # fase 2: espera o jogo terminar a reação, e só então segura o inimigo
    a.label('fase2')
    a.cmpi('r3', 100); a.bc('hi', 'fzera1'); a.mov('r2', 0x80); a.ldrsh('r0', 'r7', 'r2'); a.cmpi('r0', 0); a.bc('le', 'fzera1')
    a.ldr_i('r0', 'r7', 8); a.ldr_lit('r1', 0x01001200); a.alu('tst', 'r0', 'r1'); a.bc('ne', 'ffim1')
    a.mov('r2', 0x78); a.ldr_r('r0', 'r7', 'r2')
    for fn in MACHUCADO: a.ldr_lit('r1', fn | 1); a.alu('cmp', 'r0', 'r1'); a.bc('eq', 'ffim1')
    a.ldrb_i('r1', 'r5', F_TIPO); a.cmpi('r1', 0); a.bc('eq', 'fzera1'); a.ldr_lit('r2', 'nulo'); a.alu('cmp', 'r0', 'r2'); a.bc('ne', 'fsolto'); a.cmpi('r1', RAIO); a.bc('eq', 'ffim1'); a.b('fzera1')
    a.label('fsolto'); a.movh('r1', 'r2'); a.mov('r2', 0x78)   # já preso pela outra mão
    a.str_i('r0', 'r5', F_ROTINA); a.str_r('r1', 'r7', 'r2')
    a.movh('r1', 'r7'); a.addi('r1', 0x20); a.ldrb_i('r0', 'r1', 0xF); a.strb_i('r0', 'r5', F_COR)
    a.mov('r1', 0x68); a.ldr_r('r0', 'r7', 'r1'); a.mov('r2', 7); a.movh('r3', 'r0'); a.alu('and_', 'r3', 'r2'); a.strh_i('r3', 'r5', F_CONTATO); a.alu('bic', 'r0', 'r2'); a.str_r('r0', 'r7', 'r1')   # preso não machuca ninguém
    a.mov('r0', 3); a.strb_i('r0', 'r5', F_FASE); a.mov('r0', 0); a.strb_i('r0', 'r5', F_T); a.b('ffim2')
    a.label('ffim2'); a.b('ffim')
    a.pool()
    # fase 3
    a.label('fase3')
    a.mov('r2', 0x78); a.ldr_r('r0', 'r7', 'r2'); a.ldr_lit('r1', 'nulo'); a.alu('cmp', 'r0', 'r1'); a.bc('eq', 'fpreso')
    a.bl('tira'); a.b('fzera2')                                                                             # levou outro golpe ou está sendo aspirado: o jogo cuida dele
    a.label('fpreso')
    a.ldrb_i('r4', 'r5', F_TIPO)
    for k, d in DURA.items(): z = novo(); a.cmpi('r4', k); a.bc('ne', z); a.cmpi('r3', d); a.far('hs', 'facaba'); a.label(z)
    a.cmpi('r4', EMPURRA); a.bc('eq', 'fempurra')
    a.cmpi('r3', 1); a.bc('eq', 'fvis'); a.mov('r0', 15); a.alu('tst', 'r3', 'r0'); a.bc('ne', 'fsemvis')
    a.label('fvis'); a.push(['r3']); a.bl('visual'); a.pop(['r3'])
    a.label('fsemvis')
    a.movh('r1', 'r7'); a.addi('r1', 0x20); a.ldrb_i('r2', 'r5', F_COR); a.mov('r0', 0)                       # r0 = velocidade, r2 = cor
    a.cmpi('r4', TONTO); a.bc('eq', 'fvel'); a.cmpi('r4', FOGO); a.bc('eq', 'ffogo')
    a.strb_i('r0', 'r1', 0xC)                                                                               # gelo e choque: o desenho para
    a.cmpi('r4', CHOQUE); a.bc('eq', 'fchoque'); a.cmpi('r4', RAIO); a.bc('eq', 'fraio')
    a.cmpi('r3', DURA[GELO] - 36); a.bc('lo', 'fvel'); a.lsr('r4', 'r3', 3); a.bc('lo', 'fvel')                # gelo derretendo: pisca
    a.mov('r2', 15); a.b('fvel')
    a.label('fraio'); a.mov('r0', 0x80); a.lsr('r4', 'r3', 2); a.bc('lo', 'fvel'); a.neg('r0', 'r0'); a.b('fvel')                # treme no lugar
    a.label('fchoque'); a.mov('r0', 0x80); a.lsr('r4', 'r3', 2); a.bc('lo', 'fch1'); a.neg('r0', 'r0'); a.label('fch1'); a.lsr('r4', 'r3', 4); a.bc('lo', 'fvel'); a.mov('r2', 15); a.b('fvel')
    a.label('ffogo')                                                                                        # quem anda no chão corre de um lado para o outro
    a.mov('r4', 0x62); a.ldrb_r('r4', 'r7', 'r4'); a.lsr('r4', 'r4', 3); a.bc('lo', 'fvel'); a.ldr_i('r4', 'r7', 8); a.lsr('r4', 'r4', 1); a.lsl('r4', 'r4', 1); a.mov('r0', 0x90); a.lsl('r0', 'r0', 1)
    a.push(['r1']); a.lsr('r1', 'r3', 6); a.pop(['r1']); a.bc('lo', 'ffdir'); a.neg('r0', 'r0'); a.addi('r4', 1); a.label('ffdir'); a.str_i('r4', 'r7', 8)
    a.label('fvel'); a.strb_i('r2', 'r1', 0xF); a.bl('veloc'); a.b('ffim')
    a.label('fempurra')                                                                                     # soco: escorrega para longe da mão, freando
    a.mov('r0', DURA[EMPURRA]); a.sub_r('r0', 'r0', 'r3'); a.lsl('r0', 'r0', 5); a.mov('r1', LADOG); a.ldrb_r('r1', 'r6', 'r1'); a.cmpi('r1', 0); a.bc('eq', 'fedir'); a.neg('r0', 'r0'); a.label('fedir'); a.bl('veloc'); a.b('ffim')
    a.label('facaba'); a.bl('larga_ef'); a.b('ffim')
    a.label('fzera2'); a.b('fzera')
    a.label('fzera'); a.mov('r0', 0); a.strb_i('r0', 'r5', F_FASE)
    a.label('ffim'); a.pop(['r4', 'r5', 'r7']); a.pop(['r0']); a.bx('r0')
    a.pool()
    # som(r0): só para quem está na sala
    a.label('som')
    a.push(['r0'], lr=True); a.ldr_lit('r0', LOCAL); a.ldrb_i('r0', 'r0', 0); a.ldr_lit('r1', 0x1A8); a.alu('mul', 'r0', 'r1'); a.ldr_lit('r1', KIRBYS + 0x60); a.ldrh_r('r1', 'r1', 'r0'); a.mov('r2', 0x60); a.ldrh_r('r2', 'r4', 'r2'); a.pop(['r0'])
    a.alu('cmp', 'r1', 'r2'); a.bc('ne', 'mudo'); a.chama(SOM)
    a.label('mudo'); a.pop(['r0']); a.bx('r0')
    a.label('treme'); a.push([], lr=True); a.mov('r0', 1); a.movh('r1', 'r4'); a.chama(TREMOR); a.pop(['r0']); a.bx('r0')
    a.label('estouro')
    a.push(['r7'], lr=True); a.movh('r0', 'r4'); a.mov('r1', 0); a.ldr_lit('r2', 0x28D); a.mov('r3', 0); a.ldr_lit('r7', EFEITO | 1); a.bl('via7'); a.cmpi('r0', 0); a.bc('eq', 'semef')
    a.ldr_i('r1', 'r6', X); a.str_i('r1', 'r0', 0x34); a.ldr_i('r1', 'r6', Y); a.str_i('r1', 'r0', 0x38)
    a.label('semef'); a.pop(['r7']); a.pop(['r0']); a.bx('r0')
    a.label('farpa')                                                                                        # faísca na corda (r7), na altura da mão
    a.push(['r7'], lr=True); a.movh('r0', 'r4'); a.mov('r1', 0); a.ldr_lit('r2', 0x2A3); a.mov('r3', 0); a.ldr_lit('r7', EFEITO | 1); a.bl('via7'); a.pop(['r7']); a.cmpi('r0', 0); a.bc('eq', 'semfarpa')
    a.ldr_i('r1', 'r7', 0x40); a.str_i('r1', 'r0', 0x34); a.ldr_i('r1', 'r6', Y); a.str_i('r1', 'r0', 0x38)
    a.label('semfarpa'); a.pop(['r0']); a.bx('r0')
    a.label('via7'); a.bx('r7')
    a.pool()
    return a


def monta(var, onde_guia, onde_aponta):
    velho, guia.LONGE = guia.LONGE, set()
    try:
        while True:
            a, pc, novos = codigo(var, onde_guia['acha2'], onde_guia['tipode']), CODIGO, set()
            for i, (k, v) in enumerate(a.items):
                if k == 'bc' and not -256 <= a.labels[v[1]] - pc - 4 < 256: novos.add(a.onde[i])
                pc += a._size((k, v))
            if not novos: break
            guia.LONGE.update(novos)
    finally: guia.LONGE = velho
    for i, it in enumerate(a.items):
        if it[0] == 'word' and it[1] in ('varre', 'acerta', 'bate'): a.items[i] = ('word', onde_aponta[it[1]] | 1)
        if it == ('word', 'nulo'): a.items[i] = ('word', a.labels['nulo'] | 1)
    b = a.build(); assert len(b) <= LIMITE - CODIGO, hex(len(b))
    return b
