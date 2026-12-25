# uma imagem por habilidade (em cima a cor normal, embaixo a Sapphire) na pasta dada (padrão: Downloads)
import sys
from PIL import Image, ImageChops, ImageDraw
NOMES = ['Normal','Fire','Ice','Burning','Wheel','Parasol','Cutter','Beam','Stone','Bomb','Throw','Sleep','Cook','Laser','UFO','Spark','Tornado','Hammer','Sword','Cupid','Fighter','Magic','Smash','Mini','Crash','Missile','Master']
OUT = (sys.argv[1] if len(sys.argv) > 1 else 'C:/Users/Sandro/Downloads/Kirby Sapphire - habilidades') + '/'
W, H, Z = 120, 80, 1.5
w, h = int(W * Z), int(H * Z)
for hab in range(1, 27):
    im = Image.new('RGB', (110 + 6 * w, 2 * h + 30), (24, 24, 32)); d = ImageDraw.Draw(im)
    d.text((8, 8), f'{hab:02d} {NOMES[hab]}  -  em cima: cor normal | embaixo: Sapphire', fill=(255, 255, 255))
    d.text((8, 30 + h // 2), 'Normal', fill=(255, 200, 200)); d.text((8, 30 + h + h // 2), 'Sapphire', fill=(170, 190, 255))
    for k in range(6):
        a = Image.open(f'teste/f_0_{hab}_{k}.png').convert('RGB'); b = Image.open(f'teste/f_1_{hab}_{k}.png').convert('RGB')
        bb = ImageChops.difference(a, b).getbbox() or (60, 40, 180, 120)
        cx, cy = (bb[0] + bb[2]) // 2, (bb[1] + bb[3]) // 2
        x0, y0 = max(0, min(240 - W, cx - W // 2)), max(0, min(160 - H, cy - H // 2))
        for sap, img in ((0, a), (1, b)):
            im.paste(img.crop((x0, y0, x0 + W, y0 + H)).resize((w, h), Image.NEAREST), (110 + k * w, 30 + sap * h))
    im.save(OUT + f'{hab:02d} {NOMES[hab]}.png')
