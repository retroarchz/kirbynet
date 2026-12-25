# folha com as paletas (16 cores cada) que as habilidades carregam, para olhar o desenho de cada uma
import json, os, sys
os.environ.setdefault('AM', '../../roms/Kirby & The Amazing Mirror (USA).gba')
sys.path.insert(0, '../metaknight')
from am import palette, script
from PIL import Image, ImageDraw
def rgb(c): return ((c & 31) * 255 // 31, (c >> 5 & 31) * 255 // 31, (c >> 10 & 31) * 255 // 31)
res = json.load(open('teste/paletas.json'))
idx = sorted({int(x.split(':')[1]) for v in res.values() for x in v if x.split(':')[0] in ('0', '4')})
sap = [c for c in script(0x15, 7) if c[0] == 'pal']
print('sapphire:', sap)
linhas = [('SAPPH', sap[0][1])] + [(str(i), i) for i in idx]
im = Image.new('RGB', (60 + 16 * 18, 18 * len(linhas)), (40, 40, 40)); d = ImageDraw.Draw(im)
for y, (nome, p) in enumerate(linhas):
    d.text((2, y * 18 + 3), nome, fill=(255, 255, 255))
    for i, c in enumerate(palette(p)):
        d.rectangle([60 + i * 18, y * 18, 60 + i * 18 + 16, y * 18 + 16], fill=rgb(c))
im.save('teste/paletas.png'); print(len(idx), idx)
