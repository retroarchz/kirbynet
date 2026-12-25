# Põe o gancho do mundo único (mundo.py -> mundo.json) dentro do nightmare.js do site (rodar depois de mudar o mundo.py)
import re
from pathlib import Path
aqui = Path(__file__).resolve().parent
site = aqui.parents[1] / 'nightmare.js'
s = site.read_bytes().decode('utf-8')
novo = re.sub(r'/\*MUNDO\*/.*?/\*FIM\*/', lambda _: '/*MUNDO*/' + (aqui / 'mundo.json').read_text() + '/*FIM*/', s, flags=re.S)
site.write_bytes(novo.encode('utf-8'))
print('nightmare.js atualizado')
