# junta as fotos: cada habilidade numa linha, sem Sapphire em cima e com Sapphire embaixo (recorte em volta do Kirby)
import sys
from PIL import Image, ImageDraw
NOMES = ['normal','fire','ice','burning','wheel','parasol','cutter','beam','stone','bomb','throw','sleep','cook','laser','ufo','spark','tornado','hammer','sword','cupid','fighter','magic','smash','mini','crash','missile','master']
habs = [int(x) for x in sys.argv[1].split(',')] if len(sys.argv) > 1 else list(range(1, 27))
CX = (40, 30, 240, 150)
w, h = CX[2] - CX[0], CX[3] - CX[1]
im = Image.new('RGB', (70 + 6 * w, len(habs) * 2 * h), (30, 30, 30)); d = ImageDraw.Draw(im)
for y, hab in enumerate(habs):
    d.text((2, y * 2 * h + 4), NOMES[hab], fill=(255, 255, 255))
    for sap in (0, 1):
        for k in range(6):
            try: f = Image.open(f'teste/f_{sap}_{hab}_{k}.png').convert('RGB').crop(CX)
            except FileNotFoundError: continue
            im.paste(f, (70 + k * w, (2 * y + sap) * h))
im.save(sys.argv[2] if len(sys.argv) > 2 else 'teste/folha.png')
