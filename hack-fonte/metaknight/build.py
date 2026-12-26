# Hack "Meta Knight" para Kirby & The Amazing Mirror (USA).
# Jogador humano com a tinta Sapphire (escolhida na Collection Room) vira o Meta Knight:
#  - desenho: o Kirby continua animando por baixo (a lógica do jogo não muda); no fim de sub_0803F46C (anima e
#    desenha o Kirby) entra um desvio para o código novo, que marca o sprite do Kirby e o do chapéu com o bit
#    0x80000 do unk8 (o jogo não copia os desenhos deles para a VRAM nem os mostra) e anima/mostra dois
#    sprites-sombra por jogador (EWRAM livre): o corpo (animação 0x390) e a espada Galaxia (0x391, mesma
#    variante), escolhidos pelas tabelas MAPA (sem espada) / MAPS (com a espada = habilidade Sword);
#  - espada: sacada por padrão (o jogador recebe a habilidade Master do próprio jogo, com os golpes dela:
#    segurar B carrega e soltar dispara a onda);
#  - defesa: segurando L (inclusive correndo ou no ar) ele para na pose de "parry" do Dark Meta Knight e não
#    leva dano (bit 0x8000 das flags, que o jogo já checa); golpe bloqueado toca o som de parry dele;
#    SELECT (Backspace no site) guarda/saca. Ao guardar, ou ao levar dano, a estrela da habilidade não sai
#    (desvio no começo de sub_080A9038); depois de levar dano a espada volta sozinha;
#  - o desenho do golpe da espada do Kirby (objeto à parte) some para o Meta Knight (desvio em sub_080753CC);
#  - paleta do Meta Knight reaplicada a cada quadro (o jogo recarrega a do Kirby ao trocar de habilidade);
#  - HUD: o rostinho das vidas vira o do Meta Knight (blocos 0x18F/0x190/0x19F do BG e cores 1..6 da paleta 15);
#  - Collection Room: a prévia "trocar cor" da Sapphire mostra o Meta Knight.
# Quando o jogador deixa a Sapphire, o bit é tirado e a animação do Kirby recomeça (recarrega os desenhos).
# Uso: python build.py entrada.gba saida.gba [patch.json]
import sys, struct, json
from thumb import Asm
from icon_mk import tiles as icon_tiles, MKPAL

HOOK = 0x08F40000          # espaço livre (0xFF) no fim da ROM, de 0x08F330A8 em diante
HOOK2 = 0x08F41000         # prévia da Collection Room
HOOK3 = 0x08F41200         # estrela da habilidade
HOOK4 = 0x08F41300         # objeto do golpe da espada da Sword (sub_080753CC)
HOOK5 = 0x08F41380         # objeto do golpe da espada da Master (sub_08075EDC)
HOOK6 = 0x08F41100         # golpe bloqueado pela defesa: som de "parry" do Dark Meta Knight
HOOK7 = 0x08F41700         # fim do corte da investida (Master): giro só se apertou B de novo
HOOK8 = 0x08F41800         # sub_0803D280 (confirma uma faixa da paleta de objetos): mantém as cores do Meta Knight
HOOK10 = 0x08F41A00        # brilho do fim da dança da vitória (efeito 0x28F): centralizado no Meta Knight
HOOK9 = 0x08F41900         # estrela de viagem (efeito 0x2DE embaixo do Kirby nas poses 90/91): some para o Meta Knight
DATA = 0x08F41400
MAPA = DATA                # 185: animationIndex -> variante da 0x390 sem espada (0xFF = animação do Kirby)
MAPS = DATA + 0x100        # 185: idem com a espada (habilidade Sword)
BODYT = DATA + 0x200       # 41: blocos de VRAM do corpo em cada variante (a espada vai logo depois)
ICON = DATA + 0x240        # 96: blocos 0x18F, 0x190, 0x19F do rostinho
HUDPAL = DATA + 0x2A0      # 6 cores (1..6 da paleta 15 do BG)
SHADOW = 0x0203FF00        # 4 sprites de 0x28 bytes (corpo)
SWSH = 0x0203FE00          # 4 sprites de 0x28 bytes (espada)
MARK = 0x0203FFA0          # 4 bytes: 1 = o hack marcou o sprite desse jogador
SWOFF = 0x0203FFA4         # 4 bytes: 1 = espada guardada
PREVAB = 0x0203FFA8        # 4 bytes: habilidade no quadro anterior
GUARD = 0x0203FFAC         # 4 bytes: 1 = defendendo (o hack ligou o bit 0x8000 das flags: sem dano)
PARRYCD = 0x0203FFB0       # 4 bytes: quadros até poder tocar o "parry" de novo
HUDSAVED = 0x0203FFB4      # 1 = HUDBAK tem o ícone/cores originais do HUD (o hack trocou)
AGAIN = 0x0203FFBC         # 4 bytes: 1 = apertou B de novo durante o corte da investida (giro inteiro);
                           # 2 = corte único (giro curto, na pose do fim do corte)
# Cutter na tecla 1 (botão "Cutter" do site, bit 0x800: o worker escreve aqui 1 byte por jogador, como o Especial)
CUTKEY = 0x0203FFD0        # 4 bytes: 1 = tecla 1 apertada agora
CUTPREV = 0x0203FFD4       # 4 bytes: tecla 1 no quadro anterior (só ganha a Cutter na hora que aperta)
CUTTER = 6                 # KIRBY_ABILITY_CUTTER
CUTON = 0x0203FFD8         # 4 bytes: 1 = a Cutter da tecla 1 está ligada: se cair (dano...), volta sozinha; só o
                           # Backspace (SELECT com a Cutter) desliga, e aí volta a espada
HUD_NAME = 0x08035E28      # sub_08035E28(habilidade): nome da habilidade no HUD (só do jogador deste aparelho)
# bumerangue da Cutter azul só no Meta Knight: o comando de animação "paleta" (-2) das duas tabelas de comandos
# (gUnk_08D5FDE4 e 0x08D6081C) passa por HOOK11A/B: paleta 139 numa fileira 4..7 (objeto do jogador 0..3) de um
# jogador Meta Knight -> carrega BLUEPAL (mesmas cores, os amarelos viram os azuis/lilases da paleta 442 dele)
HOOK11A, HOOK11B = 0x08F41B00, 0x08F41C00
PALCMD_TABS = [(0x08D5FDE4 + 4, 0x08154011), (0x08D6081C + 4, 0x08155401)]   # entrada do comando -2, original
FAKECMD = 0x0203FFC4       # 12 bytes: cópia do comando -2 com a paleta azul
BLUEPAL = 0x08F4300C       # 32 bytes, (BLUEPAL - PALETTE) múltiplo de 0x20 (o comando conta paletas de 0x20)
CUTTER_PAL = 139
# espada prateada com a Sword copiada (18): a paleta 443 da Galaxia (0x391, poses 0..31) no desenho da espada do hack
# (SWSH + 0x28 * jogador) de um jogador com a habilidade 18 -> SILVERPAL (a Master continua dourada)
GALAXIA_PAL = 443
SILVERPAL = BLUEPAL + 0x20
KIRBYS = 0x02020EE0        # gKirbys (0x1A8 bytes cada)
# Sapphire (pedido do usuário 25/12): habilidades com cores que combinam com a tinta Sapphire, só para quem está com
# ela (e não é o Meta Knight). O comando de paleta das fileiras do jogador (0..3 corpo, 4..7 chapéu/arma/efeitos)
# passa por SAPPH_CODE: se a paleta está na tabela, carrega a versão Sapphire (hack-fonte/sapphire/cores.py)
SAPPH_PALS = 0x08F4310C    # paletas novas, 0x20 cada ((endereço - PALETTE) múltiplo de 0x20)
SAPPH_CODE = 0x08F43C00    # função + tabela {u16 paleta original, u16 nova} terminada em 0xFFFF
SAPPH_TINTA = 7
SWAB = 0x0203FFDC          # 4 bytes: habilidade com que a espada foi desenhada por último (Master/Sword): se mudar, a
                           # animação da espada recomeça e recarrega a paleta (dourada/prateada)
VANISH = 0x0203FFC0        # 4 bytes: dança da vitória: 0 = dançando / guardando o floreio (42), 1 = enrolando na
                           # capa (43), 2 = sumiu (não desenha mais até sair da pose)
# Dança da vitória: variantes novas da 0x390 (corpo, só quadros DE MÁSCARA) e da 0x391 (espada, mesmos números).
# As listas de variantes são copiadas para ANIMLIST com as novas no fim e os ponteiros das duas animações em
# gSpriteTables->anims trocados
DANCE_POSE = 41            # enquanto o Kirby dança: cambalhota, giro da capa, floreio e pose final parada (laço)
VANISH_POSE = 42           # quando a dança acaba (flags & 2 do Kirby): floreio ao contrário, ainda com a espada
CAPE_POSE = 43             # depois: se enrola na capa (sem espada), vira bolinha e some
ANIMLIST = 0x08F42000      # listas de ponteiros + roteiros
DEFKEY = 0x0203FFB8        # 4 bytes: 1 = botão de defesa apertado. Não é botão do GBA (o L é a estrela, o R o
                           # celular, o SELECT a espada): o site escreve aqui o botão "Especial" (tecla C)
HUDBAK = 0x0203FD00        # 96 bytes dos blocos do ícone + 12 bytes das cores 1..6 da paleta 15 do BG
SONG_START = 0x0815011C    # m4aSongNumStart(num)
MASTER_FLAG = 0x0203AD34   # gUnk_0203AD34: 1 = a Master de verdade está liberada (luta final)
KIRBY_PAL = 0x0803E558     # sub_0803E558(jogador): recarrega a paleta da cor do Kirby
SE_DMK_PARRY = 0x1A6
SITE6 = 0x080365A0         # "flags & 0x8000 -> não aplica dano" (r4 = flags, r5 = kirby)
# Investida correndo da Master (estado 0x0805F878, kirby->unk78): o corte (anim 0x76) acaba e o jogo põe o giro
# (0x77, ~32 quadros acertando) e depois a freada (0x78). Aqui: contador = 0 e anim = 0x77
SITE7 = 0x0805F944         # r4 = kirby, r6 = &kirby->animationIndex
# sub_0803D280(início, quantas): copia gObjPalette[início..] para a reserva (0x081592F4(origem, destino, n)). Todo
# efeito que muda a cor do Kirby (dano, piscar, recarregar a tinta) termina aqui, depois do gancho que pinta o Meta
# Knight a cada quadro: sem isso, por alguns quadros ele aparecia com a cor da tinta (Sapphire = azul)
SITE8 = 0x0803D280
# sub_0808EEF4: tarefa da estrela em que o Kirby viaja (efeito 0x2DE, criado por sub_0808EDB8 quando ele entra na
# pose 90/91). Em 0x0808EFF8 "efeito->flags |= 4" (r3 = Kirby dono, r4 = efeito; r0-r2 livres): para o Meta Knight
# também liga 0x400 (EffectObjectPostUpdate não desenha); ele vai voando com a capa virando asas
SITE9 = 0x0808EFF8
# sub_0804C614 (fim da dança): cria o brilho 0x28F e soma o deslocamento da tabela da pose do Kirby
# (gUnk_0834C3C5 / gUnk_0834C3DB), que deixa o brilho fora do centro do Meta Knight. Em 0x0804C6F0 (fim da soma do
# y; r1 = deslocamento y << 8 já pronto, r3 = efeito, r4 = Kirby): para o Meta Knight o brilho vai para a posição do
# Kirby + BRILHO_DX/DY. NÃO usar 0x0804C6F8..0x0804C6FF: 0x0804C6FE é destino de salto (todo quadro com flyTimer != 0;
# o desvio ali travava o jogo no fim da dança). Poses fora das tabelas (165..171) pulam para 0x0804C6F8 sem
# deslocamento: o brilho já fica na posição do Kirby.
SITE10 = 0x0804C6F0
BRILHO_DX, BRILHO_DY = 0, 0  # px (DX para a frente dele)
PAL_COPY = 0x081592F4
SPIN_CONT = 0x0805F94C     # segue o giro (flags do 0x77)
SHAKE = 0x0806FE64         # RequestScreenShake(força 0..3, objeto): tremor da tela
SLASH_SHAKE = 1            # tremor no fim do corte único (o dano do jogo usa 2)
# O corte (0x76) quase não alcança: quem acerta é o giro (0x77), que segue avançando e religa o acerto a cada 5
# quadros. No corte único o giro roda só os últimos quadros (o jogo freia quando o contador passa de 0x20)
SHORT_SPIN = 0x20 - 12
ANIM_STEP = 0x08155128     # sub_08155128(struct Sprite *) -> 0 quando a animação acabou
DISPLAY = 0x0815604C       # DisplaySprite(struct Sprite *)
SET_ANIMS = 0x0806F260     # tabelas de animação da habilidade
SET_PAL = 0x0806EFF8       # paleta do chapéu
SET_OBJ = 0x0806F288       # objeto da habilidade (a Sword cria o da espada)
MK_ANIM, SW_ANIM = 0x390, 0x391
MKPAL_ROM = 0x084BB0EC + 0x20 * 442   # paleta 442 (corpo do Meta Knight)
SWORD_COPIA = 18           # KIRBY_ABILITY_SWORD (copiada de inimigo): desenhada igual à Master (mesmas poses e espada)
SWORD = 26                 # habilidade da espada sacada: KIRBY_ABILITY_MASTER (segurar B carrega e solta a onda)
GRANT = int(__import__('os').environ.get('MK_GRANT', SWORD))   # só para testes: dar outra habilidade
NUM_HUMANS = 0x0203AD30    # gNumHumanPlayers
PAINT = 0x0203AD1C         # gUnk_0203AD1C[jogador]: tinta escolhida (0xFF = nenhuma, a carinha do Kirby)
LOCAL = 0x0203AD3C         # gLocalPlayerId
MAINFLAGS = 0x03002440     # gMainFlags (1/2 = sincronizar paleta BG/OBJ; 0x30000 = paletas em transição)
OBJPAL = 0x03002C60        # gObjPalette
OBJPAL_BAK = 0x02022320    # reserva das paletas de objetos (sub_0803D280 copia para cá): de onde os efeitos (dano,
                           # ser carregado, transições de tela) restauram as cores
BGPAL = 0x030037A0         # gBgPalette
HUDMAP = 0x0600E000 + (18 * 32 + 7) * 2   # entrada do mapa do HUD onde fica o rostinho (0xF18F)
HUDTILE = 0x06004000 + 0x18F * 0x20
HUDTILE2 = 0x06004000 + 0x19F * 0x20
SAPPHIRE = 7               # tinta Sapphire (item 0x108 da Collection Room -> cor 0x108 - 0x101)
# 25/12 (pedido do usuário): o Meta Knight NÃO depende mais da tinta. Cada jogador liga/desliga com Shift no site:
# MKF[jogador] = 1 é Meta Knight. O gancho de cada quadro do kirbymundo (hack-fonte/kirbycoop/mundo.py) troca MKF na
# hora em que o botão (bit 0x1000, que viaja no multiplayer como os outros) é apertado. A tinta volta a ser só cor
MKF, MKON = 0x0203F9F4, 1
PREVIEW = 0x08386AF0       # gUnk_08386AF0[cor]: prévia "trocar cor" da Collection Room ({u16 anim, u8 variante, s8})
SITE = 0x0803F77C          # bl DisplaySprite(r7) + epílogo de sub_0803F46C
SITE2 = 0x081459C6         # sub_08145974: "DisplaySprite(&a1->unk40[0x2B])" (o Kirby "depois" da prévia)
SITE3 = 0x080A9038         # começo de sub_080A9038 (solta a estrela da habilidade)
SITE4 = 0x08075428         # sub_080753CC: "objBase->flags |= kirby->base.flags & 0x2405" (r4 obj, r6 kirby, r7 sprite)
SITE5 = 0x08075F36         # sub_08075EDC: o mesmo (r4 obj, r6 kirby, r8 sprite)
PREV_TILES = 0x083868C8 + 6 * 0x35 + 4   # gUnk_083868C8[0x35][2]: blocos de VRAM dos Kirbys da prévia (9)
PREV_ANIM, PREV_VAR = 0x389, 18            # gUnk_083868C8[0x35]: animação do Kirby da prévia
ITEM_SAPPHIRE = 0x108

FF = 0xFF


def table(entries):
    # sem 0xFF: toda pose do Kirby tem uma do Meta Knight (o padrão é "parado"), senão o desenho do Kirby
    # apareceria em golpes de outras habilidades, ao pegar itens etc.
    t = [0x0] * 185
    for idx, v in entries:
        for i in ([idx] if isinstance(idx, int) else idx): t[i] = v
    return t

# animationIndex do Kirby -> variante do Meta Knight (comum às duas tabelas)
COMMON = [
    ([1, 3, 5, 7, 9, 14, 24, 41], 0x1C),       # agachado
    ([12, 20, 21, 46, 47], 0x1),               # freada / aterrissagem
    ([11, 57], 0x2),                           # andando
    (25, 0x4),                                 # correndo
    (13, 0x6),                                 # deslizando (estocada)
    (15, 0x9),                                 # pulo
    ([16, 45, 61, 109], 0x15),                 # cambalhota / giro
    ([17, 40], 0xD),                           # caindo
    (18, 0xA),
    ([19, 63], 0xB),
    ([22, 23], 0x24),                          # espremido
    ([30, 37, 72], 0x1A),                      # engolindo
    ([32, 33, 34, 35, 62], 0xF),               # flutuando: capa-asas
    (55, 0x1E),                                # levando dano
    ([90, 91], 0xF),                           # viajando na estrela: voando com a capa-asas (a estrela some, hook9)
    (list(range(74, 90)), 0x15),               # girando (canhão / estrela)
    ([93, 94, 100, 101, 102], 0xB),            # segurando item / baú: braços para cima
    (list(range(123, 141)), 0x1E),             # queimando / congelado / choque
    (list(range(154, 185)), DANCE_POSE),       # dança da vitória (sub_0804C410); no fim dela vira VANISH_POSE
    # golpes de outras habilidades (posições vistas no teste com cada uma): cortes sem espada.
    # 53 -> 52 -> 54 são os passos de UM golpe (4+4+5 quadros): a mesma variante para os três, senão o corte
    # do Meta Knight (preparação + meia-lua rosa só no ~8º quadro) recomeçava a cada passo e nunca aparecia
    ([52, 53, 54], 0x16), (103, 0x19), (104, 0x16), (105, 0x17), (108, 0x18), (110, 0x19),
    (111, 0x6), (112, 0x5), (list(range(113, 118)), 0x14), (147, 0x16),
]
MAP_A = table(COMMON + [
    ([26, 27, 28, 31, 36, 38, 43, 106, 107], 0x13),  # aspirando
    ([39, 122], 0x16),                               # soprando / cuspindo estrela -> corte
])
# Com a espada (Master; mesma tabela base da Sword, gUnk_0834C9AC) as posições 26..30 e 39 são "parado" (não
# aspira), 31/36/43 começam/terminam o voo, e de 103 em diante são golpes. Vistos no teste: B = 53/52/54/111,
# segurar B = 121 (carregando), soltar = 113/114 (onda), cima+B = 115..117, correndo+B = 118..120,
# baixo+B no ar = 103.
MAP_S = table(COMMON + [
    ([31, 36, 43], 0xF),                       # começa / termina o voo: capa-asas
    (66, 0x16), (67, 0x17), (68, 0x18),
    (106, 0x16), (107, 0x17), (108, 0x18), (110, 0x19),
    ([104, 105], 0x15),                        # no ar: giro
    (121, 0x0),                                # carregando: parado com a espada (o jogo põe o brilho)
    ([113, 114], 0x16),                        # solta a onda: corte para a frente
    ([115, 116, 117], 0x1B),                   # corte para cima
    (118, 0x5),                                # investida: corte em meia-lua (uma vez só)
    # depois do corte a Master gira acertando (119, ~33 quadros) e freia (120): a meia-lua (~27 quadros)
    # recomeçava em laço e parecia um segundo golpe. Desliza com a espada à frente e freia
    (119, 0x6), (120, 0x1),
])
GUARD_POSE, GUARD_POSE_AIR = 0x8, 0x9            # defesa (L): as poses de "parry" do Dark Meta Knight


def body_tiles():
    sys.path.insert(0, '.')
    from am import script
    out = []
    for v in range(41):
        out.append(max([c[2] for c in script(MK_ANIM, v) if c[0] == 'tiles'] + [0]))
    return bytes(out)


def copyh(a, dst, src, n):
    a.ldr_lit('r0', dst); a.ldr_lit('r1', src); a.mov('r2', n); a.bl('copyh')


def hook():
    a = Asm(HOOK)
    # entrada A: o jogo ia mostrar o Kirby (r0 = r7 = &kirby->base.sprite, r6 = kirby)
    a.label('A'); a.mov('r5', 1); a.b('common')
    # entrada B: o jogo não ia mostrar (piscando, escondido ou marcado por nós)
    a.label('B'); a.mov('r5', 0)
    a.label('common')
    a.movh('r8', 'r5')                     # r8 = mostrar o Kirby? (r8, r9, r10 voltam no epílogo)
    a.movh('r4', 'r7'); a.subi('r4', 0x10) # r4 = kirby
    a.mov('r0', 0x56); a.ldrb_r('r5', 'r4', 'r0')     # r5 = jogador (base.unk56)
    a.ldr_lit('r1', NUM_HUMANS); a.ldrb_i('r1', 'r1', 0)
    a.alu('cmp', 'r5', 'r1'); a.bfar('hs', 'notmk')  # só jogador humano (os ajudantes do computador não)
    a.ldr_lit('r1', MKF); a.ldrb_r('r0', 'r1', 'r5')
    a.cmpi('r0', MKON); a.bfar('ne', 'notmk')    # tinta escolhida na Collection Room: Sapphire
    a.movh('r0', 'r4'); a.movh('r1', 'r5'); a.ldr_lit('r3', __import__('mao').CODIGO | 1); a.bl('callr3')   # mini Master Hand (V): também com ele
    # --- Meta Knight: esconde o Kirby e o chapéu ---
    a.ldr_lit('r1', 0x80000)
    a.ldr_i('r0', 'r7', 8); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r7', 8)
    a.mov('r2', 0xA4); a.add_r('r2', 'r4', 'r2')
    a.ldr_i('r0', 'r2', 8); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r2', 8)
    a.ldr_lit('r1', MARK); a.mov('r0', 1); a.strb_r('r0', 'r1', 'r5')
    # --- investida correndo: B apertado de novo durante o corte (passados 2 quadros) = quer o giro (ver hook7) ---
    a.mov('r0', 0xD4); a.ldrh_r('r0', 'r4', 'r0')
    a.ldr_lit('r2', AGAIN); a.add_r('r2', 'r2', 'r5')
    a.cmpi('r0', 0x76); a.bc('eq', 'dash')
    a.cmpi('r0', 0x77); a.bc('eq', 'dashok')
    a.cmpi('r0', 0x78); a.bc('eq', 'dashok')
    a.mov('r0', 0); a.strb_i('r0', 'r2', 0); a.b('dashok')            # fora da investida: zera
    a.label('dash')
    a.ldrh_i('r0', 'r4', 4); a.cmpi('r0', 2); a.bc('lo', 'dashok')    # o B que começou a investida não conta
    a.ldr_lit('r0', 0x11A); a.ldrh_r('r0', 'r4', 'r0'); a.mov('r1', 2); a.alu('tst', 'r0', 'r1'); a.bc('eq', 'dashok')
    a.mov('r0', 1); a.strb_i('r0', 'r2', 0)
    a.label('dashok')
    # --- espada: SELECT guarda/saca; sacada = habilidade Sword ---
    a.ldr_lit('r0', 0x103); a.ldrb_r('r1', 'r4', 'r0')                 # r1 = habilidade
    a.ldr_lit('r6', SWOFF); a.add_r('r6', 'r6', 'r5')                  # r6 = &guardada[jogador]
    a.ldr_lit('r0', 0x11A); a.ldrh_r('r3', 'r4', 'r0'); a.mov('r0', 4); a.alu('and_', 'r3', 'r0')  # SELECT agora
    a.ldr_lit('r2', PREVAB); a.ldrb_r('r2', 'r2', 'r5')               # habilidade no quadro anterior
    a.cmpi('r3', 0); a.bc('eq', 'nosel')
    a.cmpi('r2', SWORD); a.bc('ne', 'selnotsw')
    a.cmpi('r1', 0); a.bc('eq', 'guardou')                             # o jogo soltou
    a.cmpi('r1', SWORD); a.bc('ne', 'nosel')
    a.mov('r0', 0xD4); a.ldrh_r('r0', 'r4', 'r0'); a.cmpi('r0', 25); a.bc('hi', 'nosel')   # no meio de um golpe: não
    a.mov('r0', 0); a.ldr_lit('r1', 0x103); a.strb_r('r0', 'r4', 'r1')   # o jogo não solta a Master: tira aqui
    a.movh('r0', 'r4'); a.ldr_lit('r3', SET_ANIMS | 1); a.bl('callr3')
    a.movh('r0', 'r4'); a.ldr_lit('r3', SET_PAL | 1); a.bl('callr3')
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r0', 'r0', 0); a.alu('cmp', 'r0', 'r5'); a.bc('ne', 'hud0')
    a.mov('r0', 0); a.ldr_lit('r3', HUD_NAME | 1); a.bl('callr3')               # HUD: "NORMAL"
    a.label('hud0')
    a.mov('r1', 0)
    a.label('guardou')
    a.mov('r0', 1); a.strb_i('r0', 'r6', 0); a.b('nosel')             # guardou
    a.label('selnotsw')
    a.cmpi('r2', CUTTER); a.bc('ne', 'selnc')                           # Backspace com a Cutter: desliga a Cutter
    a.ldr_lit('r3', CUTON); a.mov('r0', 0); a.strb_r('r0', 'r3', 'r5')
    a.label('selnc')
    a.cmpi('r2', 0); a.bc('ne', 'nosel')                               # outra habilidade: o jogo solta ela
    a.ldrb_i('r0', 'r6', 0); a.mov('r3', 1); a.alu('eor', 'r0', 'r3'); a.strb_i('r0', 'r6', 0)
    a.label('nosel')
    a.cmpi('r1', 0); a.bfar('ne', 'swdone')                            # já tem habilidade
    a.mov('r0', 0xD4); a.ldrh_r('r0', 'r4', 'r0'); a.cmpi('r0', 25); a.bfar('hi', 'swdone')  # só parado/andando/pulando
    a.ldr_lit('r2', CUTON); a.ldrb_r('r2', 'r2', 'r5'); a.cmpi('r2', 0); a.bc('eq', 'nocuton')
    a.mov('r0', CUTTER); a.b('give')                                   # a Cutter caiu (dano...): volta a Cutter
    a.label('nocuton')
    a.ldrb_i('r0', 'r6', 0); a.cmpi('r0', 0); a.bfar('ne', 'swdone')   # espada guardada
    a.mov('r0', GRANT)
    a.label('give')
    a.ldr_lit('r1', 0x103); a.strb_r('r0', 'r4', 'r1')
    a.movh('r0', 'r4'); a.ldr_lit('r3', SET_ANIMS | 1); a.bl('callr3')
    a.movh('r0', 'r4'); a.ldr_lit('r3', SET_PAL | 1); a.bl('callr3')
    a.movh('r0', 'r4'); a.ldr_lit('r3', SET_OBJ | 1); a.bl('callr3')
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r0', 'r0', 0); a.alu('cmp', 'r0', 'r5'); a.bc('ne', 'swdone')
    a.ldr_lit('r0', 0x103); a.ldrb_r('r0', 'r4', 'r0')
    a.ldr_lit('r3', HUD_NAME | 1); a.bl('callr3')                               # nome no HUD (espada ou "CUTTER")
    a.label('swdone')
    # --- tecla 1: ganha a Cutter (na hora que aperta; parado/andando/pulando, como a espada) ---
    a.ldr_lit('r2', CUTKEY); a.ldrb_r('r0', 'r2', 'r5')
    a.ldr_lit('r3', CUTPREV); a.ldrb_r('r1', 'r3', 'r5'); a.strb_r('r0', 'r3', 'r5')
    a.cmpi('r0', 0); a.bc('eq', 'nocut')
    a.cmpi('r1', 0); a.bc('ne', 'nocut')
    a.ldr_lit('r0', 0x103); a.ldrb_r('r1', 'r4', 'r0'); a.cmpi('r1', CUTTER); a.bc('eq', 'nocut')
    a.mov('r0', 0xD4); a.ldrh_r('r0', 'r4', 'r0'); a.cmpi('r0', 25); a.bc('hi', 'nocut')
    a.ldr_lit('r1', CUTON); a.mov('r0', 1); a.strb_r('r0', 'r1', 'r5')         # Cutter ligada
    a.mov('r0', CUTTER); a.ldr_lit('r1', 0x103); a.strb_r('r0', 'r4', 'r1')
    a.movh('r0', 'r4'); a.ldr_lit('r3', SET_ANIMS | 1); a.bl('callr3')
    a.movh('r0', 'r4'); a.ldr_lit('r3', SET_PAL | 1); a.bl('callr3')
    a.movh('r0', 'r4'); a.ldr_lit('r3', SET_OBJ | 1); a.bl('callr3')
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r0', 'r0', 0); a.alu('cmp', 'r0', 'r5'); a.bc('ne', 'nocut')
    a.mov('r0', CUTTER); a.ldr_lit('r3', HUD_NAME | 1); a.bl('callr3')        # avisa: "CUTTER" no HUD
    a.label('nocut')
    a.ldr_lit('r0', 0x103); a.ldrb_r('r0', 'r4', 'r0')
    a.ldr_lit('r2', PREVAB); a.strb_r('r0', 'r2', 'r5')
    a.ldr_lit('r2', PARRYCD); a.ldrb_r('r0', 'r2', 'r5'); a.cmpi('r0', 0); a.bc('eq', 'cd0')
    a.subi('r0', 1); a.strb_r('r0', 'r2', 'r5')
    a.label('cd0')
    # --- defesa: segurando o botão de defesa (parado, andando, correndo, pulando ou caindo; ele para). Flags 0x8000 = o jogo não aplica dano (ver 0x080365A6) ---
    a.ldr_lit('r1', DEFKEY); a.ldrb_r('r0', 'r1', 'r5'); a.cmpi('r0', 0)             # DEFKEY[jogador]
    a.bc('eq', 'noguard')
    a.mov('r0', 0xD4); a.ldrh_r('r0', 'r4', 'r0'); a.cmpi('r0', 25); a.bc('hi', 'noguard')   # andando, correndo, pulando...
    a.ldr_i('r0', 'r4', 8); a.ldr_lit('r1', 0x8000); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r4', 8)
    a.mov('r0', 0); a.mov('r1', 0x50); a.strh_r('r0', 'r4', 'r1')                 # para de andar (base.xspeed)
    a.ldr_lit('r1', GUARD); a.mov('r0', 1); a.strb_r('r0', 'r1', 'r5'); a.b('pal')
    a.label('noguard')
    a.ldr_lit('r1', GUARD); a.ldrb_r('r0', 'r1', 'r5'); a.cmpi('r0', 0); a.bc('eq', 'pal')
    a.mov('r0', 0); a.strb_r('r0', 'r1', 'r5')
    a.ldr_i('r0', 'r4', 8); a.ldr_lit('r1', 0x8000); a.alu('bic', 'r0', 'r1'); a.str_i('r0', 'r4', 8)
    a.b('pal')
    a.pool()
    # --- paleta do corpo a cada quadro ---
    # Na reserva sempre (senão o efeito de dano, ser carregado ou a transição de tela restauram as cores do
    # Kirby: com a tinta Sapphire, o Meta Knight ficava azul); na paleta em uso, fora das transições de tela
    a.label('pal')
    a.ldrb_i('r0', 'r7', 0x1F); a.lsl('r0', 'r0', 5); a.ldr_lit('r1', OBJPAL_BAK); a.add_r('r0', 'r0', 'r1')
    a.ldr_lit('r1', MKPAL_ROM); a.mov('r2', 16); a.bl('copyh')
    a.ldr_lit('r0', MAINFLAGS); a.ldr_i('r0', 'r0', 0); a.ldr_lit('r1', 0x30000); a.alu('tst', 'r0', 'r1')
    a.bc('ne', 'nopal')
    a.ldrb_i('r0', 'r7', 0x1F); a.lsl('r0', 'r0', 5); a.ldr_lit('r1', OBJPAL); a.add_r('r0', 'r0', 'r1')
    a.ldr_lit('r1', MKPAL_ROM); a.mov('r2', 16); a.bl('copyh')
    a.ldr_lit('r0', MAINFLAGS); a.ldr_i('r1', 'r0', 0); a.mov('r2', 3); a.alu('orr', 'r1', 'r2'); a.str_i('r1', 'r0', 0)
    # --- HUD do jogador deste aparelho: rostinho e cores ---
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r0', 'r0', 0); a.alu('cmp', 'r0', 'r5'); a.bc('ne', 'nopal')
    a.ldr_lit('r0', HUDMAP); a.ldrh_i('r0', 'r0', 0); a.ldr_lit('r1', 0xF18F); a.alu('cmp', 'r0', 'r1')
    a.bc('ne', 'nopal')
    a.ldr_lit('r2', HUDSAVED); a.ldrb_i('r0', 'r2', 0); a.cmpi('r0', 0); a.bc('ne', 'hudcopy')
    a.mov('r0', 1); a.strb_i('r0', 'r2', 0)                                      # guarda o original uma vez
    copyh(a, HUDBAK, HUDTILE, 32)
    copyh(a, HUDBAK + 64, HUDTILE2, 16)
    copyh(a, HUDBAK + 96, BGPAL + 0xF1 * 2, 6)
    a.label('hudcopy')
    copyh(a, HUDTILE, ICON, 32)
    copyh(a, HUDTILE2, ICON + 64, 16)
    copyh(a, BGPAL + 0xF1 * 2, HUDPAL, 6)
    a.label('nopal')
    # --- piscando (dano): não mostra nada ---
    a.ldr_i('r0', 'r4', 8); a.mov('r1', 0x80); a.lsl('r1', 'r1', 3)
    a.alu('tst', 'r0', 'r1'); a.bfar('ne', 'out')
    # --- sombra do corpo ---
    a.mov('r0', 0x28); a.alu('mul', 'r0', 'r5')
    a.ldr_lit('r6', SHADOW); a.add_r('r6', 'r6', 'r0')                           # r6 = sombra do corpo
    a.ldr_i('r0', 'r7', 0); a.str_i('r0', 'r6', 0)                               # tilesVram
    a.ldrh_i('r0', 'r7', 0x10); a.strh_i('r0', 'r6', 0x10)                       # x
    a.ldrh_i('r0', 'r7', 0x12); a.strh_i('r0', 'r6', 0x12)                       # y
    a.ldrh_i('r0', 'r7', 0x14); a.strh_i('r0', 'r6', 0x14)                       # unk14 (prioridade OAM)
    a.ldrb_i('r0', 'r7', 0x1C); a.strb_i('r0', 'r6', 0x1C)                       # velocidade
    a.ldrb_i('r0', 'r7', 0x1F); a.strb_i('r0', 'r6', 0x1F)                       # palId
    a.ldr_i('r0', 'r7', 8); a.ldr_lit('r1', 0xC4000); a.alu('bic', 'r0', 'r1')   # unk8 do Kirby sem 0x80000/0x40000/0x4000
    a.ldr_i('r2', 'r6', 8); a.mov('r3', 0x40); a.lsl('r3', 'r3', 8); a.alu('and_', 'r2', 'r3')
    a.alu('orr', 'r0', 'r2'); a.str_i('r0', 'r6', 8)                             # + o 0x4000 (parada) da sombra
    a.mov('r0', 0); a.movh('r10', 'r0')                                          # r10 = recomeçou o corpo?
    a.mov('r0', 0xD4); a.ldrh_r('r0', 'r4', 'r0')                                # animationIndex
    a.cmpi('r0', 184); a.bc('ls', 'idxok')
    a.mov('r0', 0)                                                               # fora da tabela: parado
    a.label('idxok')
    a.ldr_lit('r1', MAPA)
    a.ldr_lit('r2', 0x103); a.ldrb_r('r2', 'r4', 'r2'); a.cmpi('r2', SWORD); a.bc('eq', 'usesw')
    a.cmpi('r2', SWORD_COPIA); a.bc('ne', 'nosw')                                # a Sword copiada também
    a.label('usesw')
    a.ldr_lit('r1', MAPS)
    a.label('nosw')
    a.ldrb_r('r1', 'r1', 'r0')
    # giro curto do corte único: continua a pose do corte (meia-lua e espada baixa), sem girar
    a.cmpi('r0', 119); a.bc('ne', 'nofollow')
    a.ldr_lit('r2', AGAIN); a.ldrb_r('r2', 'r2', 'r5'); a.cmpi('r2', 2); a.bc('ne', 'nofollow')
    a.mov('r1', 0x5)
    a.label('nofollow')
    a.ldr_lit('r2', GUARD); a.ldrb_r('r2', 'r2', 'r5'); a.cmpi('r2', 0); a.bc('eq', 'noguardpose')
    a.mov('r1', GUARD_POSE)
    a.cmpi('r0', 15); a.bc('lo', 'noguardpose'); a.cmpi('r0', 19); a.bc('hi', 'noguardpose')
    a.mov('r1', GUARD_POSE_AIR)                                                  # 15..19: no ar
    a.label('noguardpose')
    # a dança do Kirby acabou (flags & 2): agora ele some
    a.cmpi('r1', DANCE_POSE); a.bc('ne', 'nodance')
    a.ldr_i('r2', 'r4', 8); a.mov('r3', 2); a.alu('tst', 'r2', 'r3'); a.bc('eq', 'nodance')
    a.mov('r1', VANISH_POSE)
    a.label('nodance')
    # dança da vitória: depois que a capa fechou e ele sumiu, não desenha mais (até sair da pose)
    a.ldr_lit('r2', VANISH); a.add_r('r2', 'r2', 'r5')
    a.cmpi('r1', VANISH_POSE); a.bc('eq', 'vanchk')
    a.mov('r3', 0); a.strb_i('r3', 'r2', 0); a.b('novan')
    a.label('vanchk')
    a.ldrb_i('r3', 'r2', 0); a.cmpi('r3', 2); a.bfar('eq', 'out')                 # 2 = sumiu
    a.cmpi('r3', 1); a.bc('ne', 'novan'); a.mov('r1', CAPE_POSE)                 # 1 = enrolando na capa
    a.label('novan')
    a.ldr_i('r2', 'r6', 8); a.mov('r3', 0x80); a.lsl('r3', 'r3', 3)              # o Meta Knight é desenhado
    a.alu('eor', 'r2', 'r3'); a.str_i('r2', 'r6', 8)                             # virado para o outro lado
    a.movh('r9', 'r1')                                                           # r9 = variante
    a.ldr_lit('r0', MK_ANIM)
    a.ldrh_i('r2', 'r6', 0xC); a.alu('cmp', 'r2', 'r0'); a.bc('ne', 'change')
    a.ldrb_i('r2', 'r6', 0x1A); a.alu('cmp', 'r2', 'r1'); a.bc('eq', 'step')
    a.label('change')
    a.strh_i('r0', 'r6', 0xC); a.strb_i('r1', 'r6', 0x1A); a.mov('r2', 0xFF); a.strb_i('r2', 'r6', 0x1B)
    a.mov('r0', 1); a.movh('r10', 'r0')
    a.label('step')
    a.movh('r0', 'r6'); a.ldr_lit('r3', ANIM_STEP | 1); a.bl('callr3')
    a.cmpi('r0', 0); a.bc('ne', 'sword')
    a.movh('r1', 'r9'); a.cmpi('r1', VANISH_POSE); a.bc('ne', 'van43')          # acabou o floreio: agora a capa
    a.ldr_lit('r2', VANISH); a.mov('r3', 1); a.strb_r('r3', 'r2', 'r5'); a.b('sword')
    a.label('van43')
    a.cmpi('r1', CAPE_POSE); a.bc('ne', 'vanloop')                               # capa fechou: sumiu, fica sumido
    a.ldr_lit('r2', VANISH); a.mov('r3', 2); a.strb_r('r3', 'r2', 'r5'); a.b('out')
    a.label('vanloop')
    a.mov('r2', 0xFF); a.strb_i('r2', 'r6', 0x1B)                                # acabou: recomeça (laço)
    a.movh('r0', 'r6'); a.ldr_lit('r3', ANIM_STEP | 1); a.bl('callr3')
    a.mov('r0', 1); a.movh('r10', 'r0')
    a.b('sword')
    a.pool()
    # --- espada (só com a habilidade Sword e variante do Meta Knight) ---
    a.label('sword')
    a.movh('r1', 'r9'); a.cmpi('r1', 36); a.bfar('hs', 'disp')                   # 0xFF (Kirby), sem espada e vitória
    a.ldr_lit('r2', 0x103); a.ldrb_r('r2', 'r4', 'r2'); a.cmpi('r2', SWORD); a.bc('eq', 'swlayer')
    a.cmpi('r2', SWORD_COPIA); a.bfar('ne', 'disp')                              # Sword copiada: também com a espada
    a.label('swlayer')
    a.ldr_lit('r3', SWAB); a.add_r('r3', 'r3', 'r5'); a.ldrb_i('r0', 'r3', 0); a.alu('cmp', 'r0', 'r2'); a.bc('eq', 'swabok')
    a.strb_i('r2', 'r3', 0); a.mov('r0', 1); a.movh('r10', 'r0')                 # Master <-> Sword: recomeça a espada
    a.label('swabok')
    a.mov('r0', 0x28); a.alu('mul', 'r0', 'r5')
    a.ldr_lit('r3', SWSH); a.add_r('r3', 'r3', 'r0')                             # r3 = sombra da espada
    a.ldr_lit('r0', BODYT); a.ldrb_r('r0', 'r0', 'r1'); a.lsl('r0', 'r0', 5)
    a.ldr_i('r2', 'r6', 0); a.add_r('r0', 'r0', 'r2'); a.str_i('r0', 'r3', 0)    # VRAM logo depois do corpo
    a.ldrh_i('r0', 'r6', 0x10); a.strh_i('r0', 'r3', 0x10)
    a.ldrh_i('r0', 'r6', 0x12); a.strh_i('r0', 'r3', 0x12)
    a.ldrh_i('r0', 'r6', 0x14); a.strh_i('r0', 'r3', 0x14)
    a.ldrb_i('r0', 'r6', 0x1C); a.strb_i('r0', 'r3', 0x1C)
    a.mov('r0', 0xA4 + 0x1F); a.ldrb_r('r0', 'r4', 'r0'); a.strb_i('r0', 'r3', 0x1F)   # paleta do chapéu
    a.ldr_i('r0', 'r6', 8); a.mov('r2', 0x40); a.lsl('r2', 'r2', 8); a.alu('bic', 'r0', 'r2')
    a.ldr_i('r2', 'r3', 8); a.movh('r8', 'r3'); a.mov('r3', 0x40); a.lsl('r3', 'r3', 8); a.alu('and_', 'r2', 'r3')
    a.movh('r3', 'r8'); a.alu('orr', 'r0', 'r2'); a.str_i('r0', 'r3', 8)        # unk8 do corpo + 0x4000 da espada
    a.ldrh_i('r0', 'r3', 0xC); a.ldr_lit('r2', SW_ANIM); a.alu('cmp', 'r0', 'r2'); a.bc('ne', 'swchg')
    a.ldrb_i('r0', 'r3', 0x1A); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'swchg')
    a.movh('r0', 'r10'); a.cmpi('r0', 0); a.bc('eq', 'swstep')
    a.label('swchg')
    a.strh_i('r2', 'r3', 0xC); a.strb_i('r1', 'r3', 0x1A); a.mov('r0', 0xFF); a.strb_i('r0', 'r3', 0x1B)
    a.label('swstep')
    a.movh('r8', 'r3')
    a.movh('r0', 'r3'); a.ldr_lit('r3', ANIM_STEP | 1); a.bl('callr3')
    a.movh('r0', 'r8'); a.bl('mostra')                                          # espada na frente
    a.label('disp')
    a.movh('r0', 'r6'); a.bl('mostra')
    a.b('out')
    a.pool()
    # mostra(r0 = sprite): só na sala do jogador deste aparelho. O jogo posiciona todo Kirby pela câmera daqui e esconde
    # o que está em outra sala; sem esta conferência o Meta Knight do outro aparecia como fantasma. r4 = kirby
    a.label('mostra')
    a.push([], lr=True)
    a.ldr_lit('r1', LOCAL); a.ldrb_i('r1', 'r1', 0); a.mov('r2', 0xD4); a.lsl('r2', 'r2', 1); a.alu('mul', 'r1', 'r2')
    a.ldr_lit('r2', KIRBYS + 0x60); a.add_r('r1', 'r1', 'r2'); a.ldrh_i('r1', 'r1', 0)
    a.mov('r2', 0x60); a.ldrh_r('r2', 'r4', 'r2'); a.alu('cmp', 'r1', 'r2'); a.bc('ne', 'naosala')
    a.ldr_lit('r3', DISPLAY | 1); a.bl('callr3')
    a.label('naosala')
    a.pop(['r3']); a.bx('r3')
    a.pool()
    # --- Kirby normal ---
    a.label('notmk')
    __import__('coroa').lugar_normal(a)        # chapéu no lugar dele na VRAM (ver coroa.py)
    __import__('aponta').gatilho(a)            # tecla C do Kirby preto: aponta e solta o raio (ver aponta.py)
    # Kirby (não Meta Knight) com a Master fora da luta final: foi o hack que deu (ex.: salvou como Meta Knight
    # e abriu de novo sem a tinta). Tira a espada e volta a ser o Kirby normal.
    a.ldr_lit('r0', 0x103); a.ldrb_r('r0', 'r4', 'r0'); a.cmpi('r0', SWORD); a.bc('ne', 'nomaster')
    a.ldr_lit('r0', MASTER_FLAG); a.ldrb_i('r0', 'r0', 0); a.cmpi('r0', 0); a.bc('ne', 'nomaster')
    a.mov('r0', 0xD4); a.ldrh_r('r0', 'r4', 'r0'); a.cmpi('r0', 25); a.bc('hi', 'nomaster')
    a.mov('r0', 0); a.ldr_lit('r1', 0x103); a.strb_r('r0', 'r4', 'r1')
    a.movh('r0', 'r4'); a.ldr_lit('r3', SET_ANIMS | 1); a.bl('callr3')
    a.movh('r0', 'r4'); a.ldr_lit('r3', SET_PAL | 1); a.bl('callr3')
    a.movh('r0', 'r5'); a.ldr_lit('r3', KIRBY_PAL | 1); a.bl('callr3')
    # voltou a Kirby (Shift): o nome da habilidade no painel deste aparelho volta a ser "NORMAL"
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r0', 'r0', 0); a.alu('cmp', 'r0', 'r5'); a.bc('ne', 'nomaster')
    a.mov('r0', 0); a.ldr_lit('r3', HUD_NAME | 1); a.bl('callr3')
    a.label('nomaster')
    a.ldr_lit('r1', MARK); a.ldrb_r('r0', 'r1', 'r5'); a.cmpi('r0', 0); a.bc('eq', 'show')
    a.mov('r0', 0); a.strb_r('r0', 'r1', 'r5')
    a.ldr_lit('r1', 0x80000)
    a.ldr_i('r0', 'r7', 8); a.alu('bic', 'r0', 'r1'); a.str_i('r0', 'r7', 8)
    a.mov('r2', 0xA4); a.add_r('r2', 'r4', 'r2')
    a.ldr_i('r0', 'r2', 8); a.alu('bic', 'r0', 'r1'); a.str_i('r0', 'r2', 8)
    a.mov('r0', 0xFF); a.strb_i('r0', 'r7', 0x1B); a.strb_i('r0', 'r2', 0x1B)     # recarrega os desenhos
    # devolve o ícone e as cores do HUD (se este aparelho é o desse jogador)
    a.ldr_lit('r0', LOCAL); a.ldrb_i('r0', 'r0', 0); a.alu('cmp', 'r0', 'r5'); a.bc('ne', 'show')
    a.ldr_lit('r2', HUDSAVED); a.ldrb_i('r0', 'r2', 0); a.cmpi('r0', 0); a.bc('eq', 'show')
    a.mov('r0', 0); a.strb_i('r0', 'r2', 0)
    a.ldr_lit('r0', HUDMAP); a.ldrh_i('r0', 'r0', 0); a.ldr_lit('r1', 0xF18F); a.alu('cmp', 'r0', 'r1')
    a.bc('ne', 'show')
    copyh(a, HUDTILE, HUDBAK, 32)
    copyh(a, HUDTILE2, HUDBAK + 64, 16)
    copyh(a, BGPAL + 0xF1 * 2, HUDBAK + 96, 6)
    a.ldr_lit('r0', MAINFLAGS); a.ldr_i('r1', 'r0', 0); a.mov('r2', 1); a.alu('orr', 'r1', 'r2'); a.str_i('r1', 'r0', 0)
    a.label('show')
    a.movh('r0', 'r8'); a.cmpi('r0', 0); a.bc('eq', 'out')
    a.movh('r0', 'r7'); a.ldr_lit('r3', DISPLAY | 1); a.bl('callr3')
    # --- epílogo original de sub_0803F46C ---
    a.label('out')
    a.addsp(4); a.pop(['r3', 'r4', 'r5'])
    a.movh('r8', 'r3'); a.movh('r9', 'r4'); a.movh('r10', 'r5')
    a.pop(['r4', 'r5', 'r6', 'r7']); a.pop(['r0']); a.bx('r0')
    a.label('callr3'); a.bx('r3')
    # copyh: r0 = destino, r1 = origem, r2 = quantas meias-palavras (16 bits)
    a.label('copyh')
    a.label('copyh_l')
    a.ldrh_i('r3', 'r1', 0); a.strh_i('r3', 'r0', 0); a.addi('r0', 2); a.addi('r1', 2)
    a.subi('r2', 1); a.bc('ne', 'copyh_l'); a.bx('lr')
    a.pool()
    return a


def hook2():
    # r4 = a1 (struct Unk_081434F8), r6 = gUnk_08386A50; o "depois" da prévia é a1->unk40[0x2B] (a1 + 0x6F8).
    # Cursor na Sapphire: o "depois" vira o Meta Knight (virado para a direita, como o Kirby); fora dela, volta.
    a = Asm(HOOK2)
    a.mov('r5', 0xDF); a.lsl('r5', 'r5', 3); a.add_r('r5', 'r4', 'r5')
    a.mov('r0', 0x2A); a.ldrb_r('r0', 'r4', 'r0'); a.lsl('r0', 'r0', 2); a.ldrh_r('r0', 'r6', 'r0')
    a.ldr_lit('r1', ITEM_SAPPHIRE); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'notsap')
    a.ldrh_i('r0', 'r5', 0xC); a.ldr_lit('r1', MK_ANIM); a.alu('cmp', 'r0', 'r1'); a.bc('eq', 'disp')
    a.strh_i('r1', 'r5', 0xC); a.mov('r0', 0); a.strb_i('r0', 'r5', 0x1A)
    a.ldr_i('r0', 'r5', 8); a.mov('r1', 0x80); a.lsl('r1', 'r1', 3); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r5', 8)
    a.b('restart')
    a.label('notsap')
    a.ldrh_i('r0', 'r5', 0xC); a.ldr_lit('r1', MK_ANIM); a.alu('cmp', 'r0', 'r1'); a.bc('ne', 'disp')
    a.ldr_lit('r1', PREV_ANIM); a.strh_i('r1', 'r5', 0xC); a.mov('r0', PREV_VAR); a.strb_i('r0', 'r5', 0x1A)
    a.ldr_i('r0', 'r5', 8); a.mov('r1', 0x80); a.lsl('r1', 'r1', 3); a.alu('bic', 'r0', 'r1'); a.str_i('r0', 'r5', 8)
    a.label('restart')
    a.mov('r0', 0xFF); a.strb_i('r0', 'r5', 0x1B)
    # recomeça sem trocar a paleta (bit 0x40000): a da tinta já foi carregada pelo jogo
    a.ldr_lit('r1', 0x40000); a.ldr_i('r0', 'r5', 8); a.alu('orr', 'r0', 'r1'); a.str_i('r0', 'r5', 8)
    a.movh('r0', 'r5'); a.ldr_lit('r3', ANIM_STEP | 1); a.bl('callr3')
    a.ldr_lit('r1', 0x40000); a.ldr_i('r0', 'r5', 8); a.alu('bic', 'r0', 'r1'); a.str_i('r0', 'r5', 8)
    a.label('disp')
    a.movh('r0', 'r5'); a.ldr_lit('r3', DISPLAY | 1); a.bl('callr3')
    a.pop(['r4', 'r5', 'r6']); a.pop(['r0']); a.bx('r0')        # epílogo original de sub_08145974
    a.label('callr3'); a.bx('r3')
    a.pool()
    return a.build()


def hook3():
    # sub_080A9038(kirby, a2) solta a estrela da habilidade (SELECT ou dano). Meta Knight com a Sword: não solta.
    a = Asm(HOOK3)
    a.push(['r4', 'r5'])
    a.mov('r2', 0x56); a.ldrb_r('r2', 'r0', 'r2')
    a.ldr_lit('r3', NUM_HUMANS); a.ldrb_i('r3', 'r3', 0); a.alu('cmp', 'r2', 'r3'); a.bc('hs', 'normal')
    a.ldr_lit('r3', MKF); a.ldrb_r('r3', 'r3', 'r2'); a.cmpi('r3', MKON); a.bc('ne', 'normal')
    a.ldr_lit('r3', 0x103); a.ldrb_r('r3', 'r0', 'r3'); a.cmpi('r3', SWORD); a.bc('eq', 'semestrela')
    a.cmpi('r3', CUTTER); a.bc('ne', 'normal')                       # a Cutter da tecla 1 também some sem estrela
    a.label('semestrela')
    a.pop(['r4', 'r5']); a.bx('lr')                                  # não solta
    a.label('normal')
    a.pop(['r4', 'r5'])
    # as 4 instruções que o desvio tomou o lugar, e volta para SITE3 + 8
    a.push(['r4', 'r5', 'r6', 'r7'], lr=True)
    a.movh('r7', 'r10'); a.movh('r6', 'r9'); a.movh('r5', 'r8')
    a.ldr_lit('r3', (SITE3 + 8) | 1); a.bx('r3')
    a.pool()
    return a.build()


def hide_obj(base, site, spr):
    # O golpe da espada do Kirby (Sword ou Master) é um objeto à parte (sprite em VRAM base+0x400, em cima da
    # Galaxia). Para o Meta Knight: some o desenho (flags 0x400, como quando o Kirby pisca) e não copia blocos
    # (sprite.unk8 0x80000); as áreas de acerto continuam (vêm da animação, que segue rodando).
    a = Asm(base)
    a.ldr_i('r0', 'r6', 8); a.ldr_lit('r2', 0x2405); a.alu('and_', 'r0', 'r2'); a.alu('orr', 'r1', 'r0')  # original
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r6', 'r0')
    a.ldr_lit('r2', NUM_HUMANS); a.ldrb_i('r2', 'r2', 0); a.alu('cmp', 'r0', 'r2'); a.bc('hs', 'done')
    a.ldr_lit('r2', MKF); a.ldrb_r('r2', 'r2', 'r0'); a.cmpi('r2', MKON); a.bc('ne', 'done')
    a.mov('r0', 0x80); a.lsl('r0', 'r0', 3); a.alu('orr', 'r1', 'r0')
    a.movh('r3', spr)
    a.ldr_i('r0', 'r3', 8); a.ldr_lit('r2', 0x80000); a.alu('orr', 'r0', 'r2'); a.str_i('r0', 'r3', 8)
    a.label('done')
    a.str_i('r1', 'r4', 8)
    a.ldr_lit('r0', (site + 10) | 1); a.bx('r0')
    a.pool()
    return a.build()


def site_obj(site, hook):
    s = Asm(site)
    if site % 4 == 0:
        s.ldr_lit('r2', hook | 1); s.bx('r2')          # literal em site+4
    else:
        s.ldr_lit('r2', hook | 1); s.bx('r2'); s.h(0x46C0)   # nop; literal em site+6
    s.pool()
    out = s.build()
    return out + bytes([0xC0, 0x46]) * ((10 - len(out)) // 2)


def hook6():
    # Em 0x080365A0 o jogo testa "flags & 0x8000" para não aplicar dano. Se quem não tomou dano foi o Meta
    # Knight defendendo, toca o "parry" do Dark Meta Knight (no máximo a cada 30 quadros; só no aparelho dele).
    a = Asm(HOOK6)
    a.mov('r0', 0x80); a.lsl('r0', 'r0', 8); a.alu('and_', 'r4', 'r0'); a.cmpi('r4', 0); a.bc('ne', 'blocked')
    a.ldr_lit('r0', (SITE6 + 10) | 1); a.bx('r0')                    # segue para o dano, como antes
    a.label('blocked')
    a.mov('r0', 0x56); a.ldrb_r('r1', 'r5', 'r0')
    a.ldr_lit('r2', GUARD); a.ldrb_r('r0', 'r2', 'r1'); a.cmpi('r0', 0); a.bc('eq', 'skip')
    a.ldr_lit('r2', PARRYCD); a.ldrb_r('r0', 'r2', 'r1'); a.cmpi('r0', 0); a.bc('ne', 'skip')
    a.mov('r0', 30); a.strb_r('r0', 'r2', 'r1')
    a.ldr_lit('r2', LOCAL); a.ldrb_i('r2', 'r2', 0); a.alu('cmp', 'r1', 'r2'); a.bc('ne', 'skip')
    a.ldr_lit('r0', SE_DMK_PARRY); a.ldr_lit('r3', SONG_START | 1); a.bl('callr3')
    a.label('skip')
    a.ldr_lit('r0', 0x080365BA | 1); a.bx('r0')                     # não aplica o dano
    a.label('callr3'); a.bx('r3')
    a.pool()
    return a.build()


def hook7():
    # Meta Knight: correr + B = um corte só (o giro fica curto e na pose do fim do corte: avança acertando, sem
    # girar). Apertando B de novo durante o corte, o giro inteiro da Master vem como antes. O Kirby (e os
    # ajudantes) continuam com o golpe original.
    a = Asm(HOOK7)
    a.mov('r0', 0); a.strh_i('r0', 'r4', 4)                                   # original: contador = 0
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r4', 'r0')
    a.ldr_lit('r1', NUM_HUMANS); a.ldrb_i('r1', 'r1', 0); a.alu('cmp', 'r0', 'r1'); a.bc('hs', 'spin')
    a.ldr_lit('r1', MKF); a.ldrb_r('r1', 'r1', 'r0'); a.cmpi('r1', MKON); a.bc('ne', 'spin')
    a.ldr_lit('r1', AGAIN); a.ldrb_r('r1', 'r1', 'r0'); a.cmpi('r1', 0); a.bc('ne', 'spin')
    a.ldr_lit('r1', AGAIN); a.mov('r2', 2); a.strb_r('r2', 'r1', 'r0')        # corte único
    a.mov('r0', SLASH_SHAKE); a.movh('r1', 'r4'); a.ldr_lit('r3', SHAKE | 1); a.bl('callr3')   # peso: tranco na tela
    a.mov('r0', SHORT_SPIN); a.strh_i('r0', 'r4', 4)                         # giro curto: ainda acerta na frente
    a.label('spin')
    a.mov('r0', 0x77); a.strh_i('r0', 'r6', 0)                                # original: anim = giro
    a.ldr_lit('r0', SPIN_CONT | 1); a.bx('r0')
    a.label('callr3'); a.bx('r3')
    a.pool()
    return a.build()


def hook8():
    a = Asm(HOOK8)
    a.push(['r4', 'r5'], lr=True)
    a.lsl('r0', 'r0', 24); a.h(0x0E04)           # lsrs r4, r0, #24 (início)
    a.lsl('r1', 'r1', 24); a.h(0x0E0D)           # lsrs r5, r1, #24 (quantas)
    a.lsl('r3', 'r4', 1)
    a.ldr_lit('r0', OBJPAL); a.add_r('r0', 'r0', 'r3')
    a.ldr_lit('r1', OBJPAL_BAK); a.add_r('r1', 'r1', 'r3')
    a.alu('mov', 'r2', 'r5') if False else a.add_r('r2', 'r5', 'r5'); a.h(0x0852)   # r2 = r5 (r5*2 >> 1)
    a.ldr_lit('r3', PAL_COPY | 1); a.bl('callr3')                                # o que a função fazia
    # a faixa é a paleta inteira de um jogador Meta Knight? (início = 16 * jogador)
    a.h(0x0920)                                  # lsrs r0, r4, #4 (jogador)
    a.lsl('r1', 'r0', 4); a.alu('cmp', 'r1', 'r4'); a.bc('ne', 'done')
    a.cmpi('r0', 4); a.bc('hs', 'done')
    a.ldr_lit('r1', NUM_HUMANS); a.ldrb_i('r1', 'r1', 0); a.alu('cmp', 'r0', 'r1'); a.bc('hs', 'done')
    a.ldr_lit('r1', MKF); a.ldrb_r('r1', 'r1', 'r0'); a.cmpi('r1', MKON); a.bc('ne', 'done')
    a.ldr_lit('r1', MARK); a.ldrb_r('r1', 'r1', 'r0'); a.cmpi('r1', 0); a.bc('eq', 'done')
    a.lsl('r4', 'r0', 5)
    a.ldr_lit('r0', OBJPAL); a.add_r('r0', 'r0', 'r4'); a.ldr_lit('r1', MKPAL_ROM); a.mov('r2', 16); a.bl('copy')
    a.ldr_lit('r0', OBJPAL_BAK); a.add_r('r0', 'r0', 'r4'); a.ldr_lit('r1', MKPAL_ROM); a.mov('r2', 16); a.bl('copy')
    a.label('done')
    a.pop(['r4', 'r5']); a.pop(['r0']); a.bx('r0')
    a.label('callr3'); a.bx('r3')
    a.label('copy')
    a.ldrh_i('r3', 'r1', 0); a.strh_i('r3', 'r0', 0); a.addi('r0', 2); a.addi('r1', 2)
    a.subi('r2', 1); a.bc('ne', 'copy'); a.bx('lr')
    a.pool()
    return a.build()


def hook9():
    a = Asm(HOOK9)
    a.ldrh_i('r1', 'r4', 6); a.mov('r0', 4); a.alu('orr', 'r1', 'r0')          # original: flags |= 4
    a.cmpi('r3', 0); a.bc('eq', 'done')
    a.ldrb_i('r0', 'r3', 0); a.cmpi('r0', 0); a.bc('ne', 'done')                 # dono é um Kirby
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r3', 'r0')                               # jogador
    a.ldr_lit('r2', NUM_HUMANS); a.ldrb_i('r2', 'r2', 0); a.alu('cmp', 'r0', 'r2'); a.bc('hs', 'done')
    a.ldr_lit('r2', MKF); a.ldrb_r('r0', 'r2', 'r0'); a.cmpi('r0', MKON); a.bc('ne', 'done')
    a.mov('r0', 0x80); a.lsl('r0', 'r0', 3); a.alu('orr', 'r1', 'r0')           # Meta Knight: flags |= 0x400 (escondida)
    a.label('done')
    a.strh_i('r1', 'r4', 6)
    a.ldr_lit('r0', (SITE9 + 8) | 1); a.bx('r0')
    a.pool()
    return a.build()


def hook10():
    a = Asm(HOOK10)
    a.lsl('r1', 'r1', 8); a.ldr_i('r0', 'r3', 0x38); a.add_r('r0', 'r0', 'r1'); a.str_i('r0', 'r3', 0x38)   # original: y += r1 << 8
    a.mov('r0', 0x56); a.ldrb_r('r0', 'r4', 'r0')                               # jogador
    a.ldr_lit('r2', NUM_HUMANS); a.ldrb_i('r2', 'r2', 0); a.alu('cmp', 'r0', 'r2'); a.bc('hs', 'done')
    a.ldr_lit('r2', MKF); a.ldrb_r('r0', 'r2', 'r0'); a.cmpi('r0', MKON); a.bc('ne', 'done')
    a.ldr_lit('r1', BRILHO_DX * 0x100)
    a.ldr_i('r0', 'r4', 8); a.mov('r2', 1); a.alu('tst', 'r0', 'r2'); a.bc('eq', 'dir')
    a.ldr_lit('r1', -BRILHO_DX * 0x100 & 0xFFFFFFFF)                             # virado para a esquerda
    a.label('dir')
    a.ldr_i('r0', 'r4', 0x40); a.add_r('r0', 'r0', 'r1'); a.str_i('r0', 'r3', 0x34)
    a.ldr_lit('r1', BRILHO_DY * 0x100 & 0xFFFFFFFF)
    a.ldr_i('r0', 'r4', 0x44); a.add_r('r0', 'r0', 'r1'); a.str_i('r0', 'r3', 0x38)
    a.label('done')
    a.ldr_lit('r1', (SITE10 + 8) | 1); a.bx('r1')                               # volta em 0x0804C6F8
    a.pool()
    return a.build()


def site10():
    s = Asm(SITE10)
    s.ldr_lit('r0', HOOK10 | 1); s.bx('r0')    # literal em SITE10+4
    s.pool()
    return s.build()


def hook11(base, orig):
    # comando de animação -2 (paleta): r0 = comando, r1 = sprite. Paleta 139 (bumerangue da Cutter) na fileira
    # 4 + jogador de um Meta Knight: chama a original com uma cópia do comando que aponta para BLUEPAL
    from am import PALETTE
    blue_idx, silver_idx = (BLUEPAL - PALETTE) // 0x20, (SILVERPAL - PALETTE) // 0x20
    assert (BLUEPAL - PALETTE) % 0x20 == 0
    a = Asm(base)
    a.push(['r4', 'r5'], lr=True)
    a.movh('r4', 'r0'); a.movh('r5', 'r1')
    a.ldr_lit('r2', SAPPH_CODE | 1); a.bl('callr2'); a.movh('r4', 'r0')          # Sapphire: talvez outra paleta
    a.ldr_i('r2', 'r4', 4); a.cmpi('r2', CUTTER_PAL); a.bc('ne', 'naocut')
    a.ldrb_i('r3', 'r5', 0x1F); a.subi('r3', 4); a.cmpi('r3', 3); a.bc('hi', 'call')   # fileira 4..7
    a.ldr_lit('r2', NUM_HUMANS); a.ldrb_i('r2', 'r2', 0); a.alu('cmp', 'r3', 'r2'); a.bc('hs', 'call')
    a.ldr_lit('r2', MKF); a.ldrb_r('r2', 'r2', 'r3'); a.cmpi('r2', MKON); a.bc('ne', 'call')
    a.ldr_lit('r0', blue_idx); a.b('fake')
    a.label('naocut')
    # espada do hack (SWSH + 0x28 * jogador) de quem está com a Sword copiada: paleta prateada
    a.ldr_lit('r3', GALAXIA_PAL); a.alu('cmp', 'r2', 'r3'); a.bc('ne', 'call')
    a.ldr_lit('r3', SWSH); a.movh('r2', 'r5'); a.sub_r('r3', 'r2', 'r3')          # r3 = sprite - SWSH
    a.cmpi('r3', 0xA0); a.bc('hs', 'call')                                       # não é a espada do hack
    a.mov('r2', 0)
    a.label('div')
    a.cmpi('r3', 0x28); a.bc('lo', 'divok'); a.subi('r3', 0x28); a.addi('r2', 1); a.b('div')
    a.label('divok')                                                             # r2 = jogador
    a.ldr_lit('r0', 0x1A8); a.alu('mul', 'r2', 'r0'); a.ldr_lit('r0', KIRBYS); a.add_r('r0', 'r0', 'r2')
    a.ldr_lit('r3', 0x103); a.ldrb_r('r3', 'r0', 'r3'); a.cmpi('r3', SWORD_COPIA); a.bc('ne', 'call')
    a.ldr_lit('r0', silver_idx)
    a.label('fake')                                                              # cópia do comando com a paleta r0
    a.ldr_lit('r2', FAKECMD); a.str_i('r0', 'r2', 4)
    a.ldr_i('r0', 'r4', 0); a.str_i('r0', 'r2', 0)
    a.ldr_i('r0', 'r4', 8); a.str_i('r0', 'r2', 8)
    a.movh('r4', 'r2')
    a.label('call')
    a.movh('r0', 'r4'); a.movh('r1', 'r5')
    a.ldr_lit('r2', orig); a.bl('callr2')
    a.pop(['r4', 'r5'], pc=True)
    a.label('callr2'); a.bx('r2')
    a.pool()
    code = a.build()
    assert len(code) <= 0x100, hex(len(code))
    return code


def sapphire():
    # r0 = comando de paleta, r1 = sprite -> r0 = o mesmo comando ou FAKECMD com a paleta Sapphire
    sys.path.insert(0, __import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '../sapphire'))
    import cores
    from am import PALETTE
    L = cores.paletas_das_habilidades()
    assert (SAPPH_PALS - PALETTE) % 0x20 == 0
    pals = b''.join(struct.pack('<16H', *cores.sapphire(i)) for i in L)
    assert SAPPH_PALS + len(pals) <= SAPPH_CODE
    novo0 = (SAPPH_PALS - PALETTE) // 0x20
    a = Asm(SAPPH_CODE)
    a.push(['r4', 'r5', 'r6'], lr=True)
    a.movh('r4', 'r0')
    a.ldrb_i('r3', 'r1', 0x1F); a.cmpi('r3', 7); a.bc('hi', 'nao')               # fileiras 0..7 (jogadores)
    a.mov('r2', 3); a.alu('and_', 'r3', 'r2')
    a.ldr_lit('r2', NUM_HUMANS); a.ldrb_i('r2', 'r2', 0); a.alu('cmp', 'r3', 'r2'); a.bc('hs', 'nao')
    a.ldr_lit('r2', MKF); a.ldrb_r('r2', 'r2', 'r3'); a.cmpi('r2', 0); a.bc('ne', 'nao')
    a.ldr_lit('r2', 0x1A8); a.alu('mul', 'r3', 'r2'); a.ldr_lit('r2', KIRBYS + 0xDF)   # kirby->color
    a.ldrb_r('r2', 'r2', 'r3'); a.cmpi('r2', SAPPH_TINTA); a.bc('ne', 'nao')
    a.ldr_i('r2', 'r4', 4)
    a.ldr_lit('r5', 0)                       # placeholder trocado abaixo (endereço da tabela de u16)
    a.movh('r1', 'r5')
    a.label('busca')
    a.ldrh_i('r0', 'r5', 0); a.ldr_lit('r6', 0xFFFF); a.alu('cmp', 'r0', 'r6'); a.bc('eq', 'nao')
    a.alu('cmp', 'r0', 'r2'); a.bc('eq', 'achou'); a.addi('r5', 2); a.b('busca')
    a.label('achou')                         # nova = novo0 + (r5 - tabela) / 2
    a.sub_r('r0', 'r5', 'r1'); a.lsr('r0', 'r0', 1); a.ldr_lit('r1', novo0); a.add_r('r0', 'r0', 'r1')
    a.ldr_lit('r2', FAKECMD); a.str_i('r0', 'r2', 4)
    a.ldr_i('r0', 'r4', 0); a.str_i('r0', 'r2', 0)
    a.ldr_i('r0', 'r4', 8); a.str_i('r0', 'r2', 8)
    a.movh('r0', 'r2'); a.pop(['r4', 'r5', 'r6'], pc=True)
    a.label('nao')
    a.movh('r0', 'r4'); a.pop(['r4', 'r5', 'r6'], pc=True)
    a.pool()
    code = bytearray(a.build())
    tab_at = SAPPH_CODE + ((len(code) + 3) & ~3)
    # troca o literal 0 (placeholder) pelo endereço da tabela
    k = code.find(struct.pack('<I', 0), 4)
    while k % 4: k = code.find(struct.pack('<I', 0), k + 1)
    code[k:k + 4] = struct.pack('<I', tab_at)
    code += b'\xff' * (tab_at - SAPPH_CODE - len(code))
    tab = b''.join(struct.pack('<H', i) for i in L) + struct.pack('<H', 0xFFFF)
    return pals, bytes(code) + tab


def blue_pal():
    from am import palette
    azul = {2: (200, 200, 248), 3: (136, 136, 248), 4: (0, 0, 248), 5: (32, 0, 176), 10: (200, 200, 248),
            11: (136, 136, 248), 12: (112, 96, 216), 13: (96, 64, 176), 14: (64, 0, 88)}   # cores do Meta Knight (442)
    orig = palette(CUTTER_PAL)
    return struct.pack('<16H', *[(azul[i][0] >> 3) | (azul[i][1] >> 3) << 5 | (azul[i][2] >> 3) << 10 if i in azul
                                 else orig[i] for i in range(16)])


def silver_pal():
    from am import palette
    prata = {2: (232, 232, 240), 3: (192, 192, 208), 4: (152, 152, 168), 5: (112, 112, 128), 6: (72, 72, 88),
             8: (248, 248, 248), 10: (40, 40, 48)}   # lâmina e cabo prateados; rubi e rastros rosa iguais
    orig = palette(GALAXIA_PAL)
    return struct.pack('<16H', *[(prata[i][0] >> 3) | (prata[i][1] >> 3) << 5 | (prata[i][2] >> 3) << 10 if i in prata
                                 else orig[i] for i in range(16)])


def site9():
    s = Asm(SITE9)
    s.ldr_lit('r0', HOOK9 | 1); s.bx('r0')     # literal em SITE9+4
    s.pool()
    return s.build()


def site8():
    s = Asm(SITE8)
    s.ldr_lit('r3', HOOK8 | 1); s.bx('r3')     # literal em SITE8+4 (a função inteira vai para o HOOK8)
    s.pool()
    return s.build()


def site7():
    s = Asm(SITE7)
    s.ldr_lit('r0', HOOK7 | 1); s.bx('r0')     # literal em SITE7+4
    s.pool()
    return s.build()


def site6():
    s = Asm(SITE6)
    s.ldr_lit('r0', HOOK6 | 1); s.bx('r0')     # literal em SITE6+4
    s.pool()
    return s.build()


def site(a_addr, b_addr):
    s = Asm(SITE)
    s.ldr_lit('r3', a_addr | 1); s.bx('r3')  # literal em SITE+8
    s.ldr_lit('r3', b_addr | 1); s.bx('r3')  # literal em SITE+12
    s.pool()
    return s.build()


def site2():
    s = Asm(SITE2)
    s.movh('r0', 'r4')                         # 0x081459C6
    s.ldr_lit('r3', HOOK2 | 1); s.bx('r3')     # 0x081459C8, literal em 0x081459CC (no lugar do bl)
    s.pool()
    return s.build()


def site3():
    s = Asm(SITE3)
    s.ldr_lit('r3', HOOK3 | 1); s.bx('r3')     # literal em SITE3+4
    s.pool()
    return s.build()


# Roteiros novos: (variante, posição) do jogo = o mesmo instante no corpo (0x390) e na espada (0x391), que andam
# juntos quadro a quadro; duração em quadros do jogo, um pouco maior que no original (mais fluido).
# 0 parado; 12 cambalhota (corte dourado); 22 giro da capa (rastros rosa); 29 = a capa se abrindo (0..7) e o
# floreio (8..13), com a espada esticada para o lado; 35 (fim) a capa vira bolinha (ele SEM máscara: só os quadros
# de capa). A espada some na 43 (capa fechando).
PARADO = [((0, 0), 10)]
CAMBALHOTA = [((12, i), 3) for i in range(7)]
GIRO = [((22, i), d) for i, d in enumerate([4, 2, 3, 3, 3, 3, 2, 2, 3, 8])]
FLOREIO = [((29, i), d) for i, d in zip(range(8, 14), [4, 3, 3, 3, 3, 10])]
# ~130 quadros de movimento (a dança do Kirby dura ~150) e depois a pose final parada em laço
# a pedido do usuário (28/11): na dança ele faz as 5 primeiras poses da 29 (a capa abrindo, 66..70) UMA vez e fica
# parado na 5ª, SEM espada. No fim a capa fecha (70 -> 66), vira a bolinha (fim da 35) e some.
DANCE_SEQ = [((29, i), 6) for i in range(4)]   # as 5 poses da 29 em ordem, UMA vez (66..69, e a 70 parada)
DANCE_HOLD = (29, 4)
VANISH_SEQ = [((29, 4), 2)]
CAPE_SEQ = [((29, i), 4) for i in range(4, -1, -1)] + [((35, i), d) for i, d in zip(range(16, 23), [4, 4, 4, 3, 3, 4, 6])]


def shows(anim, v):
    # (pal, [((bloco, quantos), quadro), ...]) de uma variante original
    from am import script
    pal, cur, out = None, None, []
    for c in script(anim, v):
        if c[0] == 'pal' and pal is None: pal = c[1:]
        elif c[0] == 'tiles': cur = (c[1], c[2])
        elif c[0] == 'show': out.append((cur, c[2]))
    return pal, out


def roteiro(anim, seq, hold=None, loop=False):
    # seq: [((variante, posição), duração)]. Na espada, variante com um quadro só (0, 29) = o mesmo o tempo todo
    pal = shows(anim, 0)[0]
    b = bytearray(struct.pack('<iiHH', -2, pal[0], pal[1], pal[2]))
    start = len(b) // 4
    last, ntiles = None, 0
    for (v, i), d in seq + ([(hold, 60)] if hold is not None else []):
        sh = shows(anim, v)[1]
        t, f = sh[min(i, len(sh) - 1)]
        if t != last: b += struct.pack('<iiI', -1, *t); last = t
        ntiles = max(ntiles, t[1])
        b += struct.pack('<ii', d, f)
    if loop: b += struct.pack('<ii', -3, len(b) // 4 - start)                    # volta ao começo (laço)
    elif hold is not None: b += struct.pack('<ii', -3, 2)                        # volta 2 palavras: o último quadro
    else: b += struct.pack('<i', -4)
    return bytes(b), ntiles


def anim_patches():
    """[(deslocamento, bytes)] das listas novas e dos ponteiros trocados; e os blocos do corpo nas variantes 41..43."""
    from am import ANIMS, u32
    body = [roteiro(MK_ANIM, DANCE_SEQ, DANCE_HOLD), roteiro(MK_ANIM, VANISH_SEQ), roteiro(MK_ANIM, CAPE_SEQ)]
    sw = [roteiro(SW_ANIM, [((0, 0), 60)], loop=True)] * 2      # a espada não é desenhada na vitória
    out, blob, at = [], bytearray(), ANIMLIST + 4 * 44 * 2
    lists = []
    for anim, n, news in ((MK_ANIM, 41, body), (SW_ANIM, 36, sw)):
        entry = ANIMS - 0x08000000 + 4 * anim
        base = u32(entry) - 0x08000000
        ptrs = [u32(base + 4 * v) for v in range(n)]
        ptrs += [ptrs[0]] * (DANCE_POSE - n)          # espada: 36..40 nunca são usadas
        for r, _ in news:
            ptrs.append(at + len(blob)); blob += r
        ptrs += [ptrs[0]] * (44 - len(ptrs))
        out.append((entry, struct.pack('<I', ANIMLIST + 4 * 44 * len(lists))))
        lists.append(struct.pack('<44I', *ptrs))
    out.append((ANIMLIST - 0x08000000, b''.join(lists) + bytes(blob)))
    assert len(out[-1][1]) < 0x1000
    for (_, nb), (_, ns) in zip(body, sw): assert nb + ns <= 64, (nb, ns)
    return out, bytes(t for _, t in body)


def preto_shadow():
    """Tinta preta (cor 5) com as cores do Shadow Kirby do jogo (paleta 417) e o UFO dela sem o laranja."""
    from am import PALETTE, palette
    base, sk = PALETTE - 0x08000000, palette(417)
    return [(base + 0x20 * 10, struct.pack('<16H', *sk)), (base + 0x20 * 128 + 18, struct.pack('<4H', *sk[9:12], 0x0842)),
            (0x34BBC8, bytes.fromhex('2925'))]   # ícone de vidas: pés


def patches():
    a = hook()
    code = a.build()
    assert len(code) <= HOOK2 - HOOK, hex(len(code))
    st = site(a.labels['A'], a.labels['B'])
    assert len(st) == 16, len(st)
    prev = PREVIEW - 0x08000000 + 4 * SAPPHIRE
    s2, s3, h2, h3 = site2(), site3(), hook2(), hook3()
    s4, h4 = site_obj(SITE4, HOOK4), hide_obj(HOOK4, SITE4, 'r7')
    s5, h5 = site_obj(SITE5, HOOK5), hide_obj(HOOK5, SITE5, 'r8')
    s6, h6 = site6(), hook6()
    s7, h7 = site7(), hook7()
    s8, h8 = site8(), hook8()
    s9, h9 = site9(), hook9()
    s10, h10 = site10(), hook10()
    assert len(s10) == 8 and len(h10) <= 0x100
    assert len(s9) == 8 and len(h9) <= 0x100
    assert len(s8) == 8 and len(h8) <= 0x100
    assert len(s7) == 8 and HOOK7 >= DATA + 0x2B0 and len(h7) <= 0x100
    assert len(s6) == 8 and len(h6) <= HOOK3 - HOOK6
    assert len(s2) == 10 and len(s3) == 8 and len(s4) == 10 and len(s5) == 10
    assert len(h2) <= HOOK6 - HOOK2 and len(h3) <= HOOK4 - HOOK3 and len(h4) <= HOOK5 - HOOK4 and len(h5) <= DATA - HOOK5
    data = bytearray(b'\xff' * 0x2B0)
    data[0:185] = bytes(MAP_A); data[0x100:0x100 + 185] = bytes(MAP_S)
    aps, new_tiles = anim_patches()
    data[0x200:0x200 + 41] = body_tiles()
    data[0x200 + 41:0x200 + 44] = new_tiles                    # BODYT das variantes da dança (41..43)
    data[0x240:0x240 + 96] = b''.join(icon_tiles())
    data[0x2A0:0x2AC] = struct.pack('<6H', *[MKPAL[i] for i in range(1, 7)])
    return [(SITE - 0x08000000, st), (SITE3 - 0x08000000, s3), (SITE4 - 0x08000000, s4), (SITE5 - 0x08000000, s5), (SITE6 - 0x08000000, s6), (SITE7 - 0x08000000, s7), (SITE8 - 0x08000000, s8), (SITE9 - 0x08000000, s9), (SITE10 - 0x08000000, s10),
            (HOOK - 0x08000000, code), (HOOK3 - 0x08000000, h3), (HOOK4 - 0x08000000, h4), (HOOK5 - 0x08000000, h5), (HOOK6 - 0x08000000, h6), (HOOK7 - 0x08000000, h7), (HOOK8 - 0x08000000, h8), (HOOK9 - 0x08000000, h9), (HOOK10 - 0x08000000, h10),
            (DATA - 0x08000000, bytes(data))] + aps + [
            (HOOK11A - 0x08000000, hook11(HOOK11A, PALCMD_TABS[0][1])), (HOOK11B - 0x08000000, hook11(HOOK11B, PALCMD_TABS[1][1])),
            (PALCMD_TABS[0][0] - 0x08000000, struct.pack('<I', HOOK11A | 1)), (PALCMD_TABS[1][0] - 0x08000000, struct.pack('<I', HOOK11B | 1)),
            (BLUEPAL - 0x08000000, blue_pal() + silver_pal())] + [
            (SAPPH_PALS - 0x08000000, sapphire()[0]), (SAPPH_CODE - 0x08000000, sapphire()[1])] + preto_shadow() + [__import__('mao_arte').remendo_paleta(__import__('am').PALETTE)] + __import__('coroa').patches()


if __name__ == '__main__':
    rom = bytearray(open(sys.argv[1], 'rb').read())
    ps = patches()
    for off, data in ps:
        if off >= 0xF330A8: assert all(b == 0xFF for b in rom[off:off + len(data)]), hex(off)
        rom[off:off + len(data)] = data
    open(sys.argv[2], 'wb').write(rom)
    if len(sys.argv) > 3:
        json.dump([[off, data.hex()] for off, data in ps], open(sys.argv[3], 'w'))
    print('ok', [(hex(o), len(d)) for o, d in ps])
