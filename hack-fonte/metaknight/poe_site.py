"""Leva os bytes do build.py (json) para AM_METAKNIGHT do game.js: python poe_site.py patch.json [grava]. Só muda o que mudou."""
import json, os, re, sys
from pathlib import Path
p = Path(__file__).resolve().parents[2] / 'game.js'
ps = {o: d for o, d in json.load(open(sys.argv[1]))}; s = p.read_bytes().decode('utf8'); nl = '\r\n' if '\r\n' in s else '\n'
i = s.index('const AM_METAKNIGHT = ['); f = s.index(nl + '];', i); t = s[i:f]; dif, vistos = [], set()
def r(m):
    o = int(m[1], 16); vistos.add(o)
    if o not in ps or ps[o] == m[3]: return m[0]
    dif.append((hex(o), len(m[3]) // 2, len(ps[o]) // 2)); return '[%s, "%s", "%s"]' % (m[1], m[2], ps[o])
t = re.sub(r'\[(0x[0-9A-F]+), "([0-9a-f]*)", "([0-9a-f]*)"\]', r, t)
novos = [o for o in ps if o not in vistos]
velhos = sorted(vistos - set(ps))                                # pedaço que mudou de lugar: se ficar, é escrito por cima do novo
for o in velhos: t = re.sub(r'\r?\n? *\[0x%X, "[0-9a-f]*", "[0-9a-f]*"\],?' % o, '', t, flags=re.I)
print('tirados', [hex(o) for o in velhos])
orig = lambda o: '' if o >= 0xF40000 else open(os.environ['AM'], 'rb').read()[o:o + len(ps[o]) // 2].hex()     # trecho do próprio jogo: o site confere o original
for o in novos: t += nl + '  [0x%X, "%s", "%s"],' % (o, orig(o), ps[o])
print('mudaram', dif, 'novos', [hex(o) for o in novos])
if len(sys.argv) > 2: p.write_bytes((s[:i] + t + s[f:]).encode('utf8')); print('gravado')
