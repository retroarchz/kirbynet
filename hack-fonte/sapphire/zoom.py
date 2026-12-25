# close: recorte em volta do que muda entre sem/com Sapphire (o Kirby e os efeitos dele), aumentado 3x
import sys
from PIL import Image, ImageChops, ImageDraw
NOMES = ['normal','fire','ice','burning','wheel','parasol','cutter','beam','stone','bomb','throw','sleep','cook','laser','ufo','spark','tornado','hammer','sword','cupid','fighter','magic','smash','mini','crash','missile','master']
habs = [int(x) for x in sys.argv[1].split(',')]
W, H, Z = 96, 64, 3
im = Image.new('RGB', (60 + 6 * W * Z, len(habs) * 2 * H * Z), (30, 30, 30)); d = ImageDraw.Draw(im)
for y, hab in enumerate(habs):
    d.text((2, y * 2 * H * Z + 4), NOMES[hab], fill=(255, 255, 255))
    for k in range(6):
        try: a = Image.open(f'teste/f_0_{hab}_{k}.png').convert('RGB'); b = Image.open(f'teste/f_1_{hab}_{k}.png').convert('RGB')
        except FileNotFoundError: continue
        bb = ImageChops.difference(a, b).getbbox() or (72, 48, 168, 112)
        cx, cy = (bb[0] + bb[2]) // 2, (bb[1] + bb[3]) // 2
        x0, y0 = max(0, min(240 - W, cx - W // 2)), max(0, min(160 - H, cy - H // 2))
        for sap, img in ((0, a), (1, b)):
            im.paste(img.crop((x0, y0, x0 + W, y0 + H)).resize((W * Z, H * Z), Image.NEAREST), (60 + k * W * Z, (2 * y + sap) * H * Z))
im.save(sys.argv[2])
