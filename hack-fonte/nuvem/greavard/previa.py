# Prévias do Greavard (1300) preto: frente da luta (64x64) e seguidor (32x32), a partir dos índices tirados da VRAM.
import struct, sys
from PIL import Image
pr=open('teste/r_pal.bin','rb').read()
def rgb(c): return ((c&31)<<3,(c>>5&31)<<3,(c>>10&31)<<3)
F=list(open('teste/frente_idx.bin','rb').read())
S=list(open('teste/seg_idx.bin','rb').read())
palF=[rgb(c) for c in struct.unpack_from('<16H',pr,0x200+7*32)]
rom=open('../../../roms/PokemonQuetzalPtBrAlpha9v1.gba','rb').read()
palS=[rgb(c) for c in struct.unpack_from('<16H',rom,0xC14500)]
def vela_frente(x,y): return y<=22 and 20<=x<=33   # vela + chama (fica acima da cabeça)
def vela_seg(x,y): return y<=14
def img(idx,w,pal,f,esc):
    im=Image.new('RGB',(w,w),(236,236,240)); im.putdata([pal[v] if v else (236,236,240) for v in idx]); return im.resize((w*esc,w*esc),Image.NEAREST)
# --- versão com pixels: cera ganha cor própria, corpo todo preto
def pixF(idx):
    o=idx[:]
    for i,v in enumerate(idx):
        x,y=i%64,i//64
        if vela_frente(x,y):
            if v in (6,7,10): o[i]=15        # sombra da cera -> cor 15 (cinza da cera)
        else:
            if v==8: o[i]=11                 # pernas/rabo claros -> tons do corpo
            elif v==9: o[i]=10
    return o
pF=palF[:]
NEG={6:(44,42,54),7:(22,20,28),10:(58,56,70),11:(78,76,92),12:(34,32,42),15:(96,112,120)}
for k,c in NEG.items(): pF[k]=c
def pixS(idx):
    o=idx[:]
    for i,v in enumerate(idx):
        x,y=i%32,i//32
        if not vela_seg(x,y) and v in (6,7): o[i]={6:10,7:9}[v]
    return o
pS=palS[:]
for k,c in {8:(22,20,28),9:(44,42,54),10:(70,68,84),11:(18,16,24),12:(18,16,24),13:(30,28,38),14:(30,28,38),15:(34,32,42)}.items(): pS[k]=c
# só paleta (sem mexer nos pixels)
qF=palF[:]
for k,c in {6:(44,42,54),7:(22,20,28),10:(58,56,70),11:(78,76,92),12:(34,32,42)}.items(): qF[k]=c
W=Image.new('RGB',(64*4*2+32*8*2+60,64*4+40),(236,236,240))
W.paste(img(F,64,palF,None,4),(0,0)); W.paste(img(pixF(F),64,pF,None,4),(256,0))
W.paste(img(S,32,palS,None,8),(532,0)); W.paste(img(pixS(S),32,pS,None,8),(788,0))
W.save('teste/previa.png')
Q=Image.new('RGB',(512,256)); Q.paste(img(F,64,qF,None,4),(0,0)); Q.paste(img(pixF(F),64,pF,None,4),(256,0)); Q.save('teste/so_paleta_vs_pixels.png')
