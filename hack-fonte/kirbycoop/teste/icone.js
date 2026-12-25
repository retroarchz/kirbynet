// Paleta 15 do fundo (ícone de vidas) com cada tinta escolhida antes de abrir o arquivo; procura a origem na ROM.
const fs = require('fs'), { abre } = require('./base.js');
const R = fs.readFileSync(__dirname + '/../../../roms/Kirby & The Amazing Mirror (USA).gba');
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d, 'base64'));
const T = +(process.env.TINTA || 5);
(async () => {
  const W = await abre(1, [sv]);
  for (const [n, k] of [[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']])
    for (let q = 0; q < n; q++) { const m = W.ram(0); if (m) m.w16(0x0203ADE0, T); W.step([k]); }
  const m = W.ram(0), p = [...Array(16).keys()].map(k => m.r16(0x030037A0 + 0x1E0 + 2 * k)), h = v => v.toString(16).padStart(4, '0');
  console.log('tinta', T, p.map(h).join(' '));
  for (let n = 7; n >= 2; n--) for (let a = 1; a + n <= 8; a++) {
    const b = Buffer.alloc(2 * n); for (let k = 0; k < n; k++) b.writeUInt16LE(p[a + k], 2 * k);
    const o = []; for (let i = R.indexOf(b); i >= 0 && o.length < 5; i = R.indexOf(b, i + 1)) o.push(i.toString(16));
    if (o.length) { console.log('cores', a, 'a', a + n - 1, 'em', o.join(' ')); if (n > 2) return process.exit(0); }
  }
  process.exit(0);
})();
