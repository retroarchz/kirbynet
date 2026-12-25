// pesquisa: quais paletas (e em que fileira) cada habilidade carrega enquanto o Kirby usa ela
const fs = require('fs');
const { abre } = require('../../kirbycoop/teste/base.js');
const KC = require('../../../kirbycoop.js');
const LG = JSON.parse(fs.readFileSync(__dirname + '/../logger.json'));
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d, 'base64'));
const K0 = 0x02020EE0;
const w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
const NOMES = ['normal','fire','ice','burning','wheel','parasol','cutter','beam','stone','bomb','throw','sleep','cook','laser','ufo','spark','tornado','hammer','sword','cupid','fighter','magic','smash','mini','crash','missile','master'];
(async () => {
  const W = await abre(1, [sv]), s = W.s;
  const P = KC.patches;
  for (const lista of [P.patches, P.entra.patches, LG.patches]) for (const [off, b] of lista) s.romWrite(off, new Uint8Array(b));
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
  const m = W.ram(0);
  const chama = (fn, r0) => { const C = P.chamadas, n = m.r8(C); w32(m, C + 4 + 8 * n, fn | 1); w32(m, C + 8 + 8 * n, r0); m.w8(C, n + 1); };
  const le = () => { const n = m.r32(LG.log), r = []; return n; };
  const pega = (de) => { const n = m.r32(LG.log), r = []; for (let i = de + 1; i <= n && i > n - 256 ? true : false; i++) {} for (let i = Math.max(de + 1, n - 255); i <= n; i++) r.push(m.r32(LG.log + 4 + 4 * (i & 255))); return r; };
  const res = {};
  const so = process.env.SO ? process.env.SO.split(',').map(Number) : [...Array(27).keys()];
  for (const hab of so) {
    const de = m.r32(LG.log);
    m.w8(K0 + 0x103, hab); chama(0x0806F260, K0); chama(0x0806EFF8, K0); chama(0x0803E558, 0);
    const seq = [[30, ''], [20, 'B'], [30, ''], [60, 'B'], [20, ''], [8, 'R'], [8, 'R|B'], [30, ''], [8, 'U|B'], [30, ''], [6, 'A'], [10, ''], [8, 'D|B'], [40, ''], [8, 'B'], [6, ''], [8, 'B'], [6, ''], [8, 'B'], [60, ''], [100, 'B'], [60, '']];
    const vistos = new Map();
    for (const [n, k] of seq) for (let i = 0; i < n; i++) { W.step([k]); const c = m.r32(LG.log); for (let j = Math.max(de + 1, c - 255); j <= c; j++) { const e = m.r32(LG.log + 4 + 4 * (j & 255)); const key = (e >>> 16) + ':' + (e & 0xFFFF); vistos.set(key, (vistos.get(key) || 0) + 1); } }
    res[NOMES[hab]] = [...vistos.keys()].filter(x => { const f = +x.split(':')[0]; return f >= 4 && f <= 7 || true; }).sort();
    if (process.env.FOTO) W.shot('hab' + hab + '.png');
    console.log(hab, NOMES[hab], res[NOMES[hab]].join(' '));
  }
  fs.writeFileSync(__dirname + '/paletas.json', JSON.stringify(res));
  process.exit(0);
})();
