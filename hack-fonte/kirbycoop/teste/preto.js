// Tinta preta = Shadow Kirby: aplica o hack como o site (game.js) e compara a paleta em uso com a 417 da ROM.
const fs = require('fs'), R = __dirname + '/../../../';
const { abre } = require('./base.js');
const KC = require(R + 'kirbycoop.js');
const g = fs.readFileSync(R + 'game.js', 'utf8'), i = g.indexOf('const AM_METAKNIGHT = ['), f = g.indexOf('function amMetaKnight(rom)');
const fim = g.indexOf('\n}', f) + 2;
const { amMetaKnight } = new Function(g.slice(i, g.indexOf('];', i) + 2) + g.slice(f, fim) + 'return { amMetaKnight };')();
const rom = new Uint8Array(fs.readFileSync(R + 'roms/Kirby & The Amazing Mirror (USA).gba')), orig = rom.slice();
const novo = process.env.ANTES ? 0 : amMetaKnight(rom);
console.log('hack aplicado:', novo, '| de novo:', process.env.ANTES ? '-' : amMetaKnight(rom.slice()));
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d, 'base64'));
const K0 = 0x02020EE0, w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
(async () => {
  const W = await abre(1, [sv]), s = W.s, P = KC.patches;
  for (const l of [P.patches, P.entra.patches]) for (const [o, b] of l) s.romWrite(o, new Uint8Array(b));
  for (let o = 0; o < rom.length; o += 16) { let d = 0; for (let k = 0; k < 16; k++) if (rom[o + k] !== orig[o + k]) d = 1; if (d) s.romWrite(o, rom.slice(o, o + 16)); }
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
  const m = W.ram(0), chama = (fn, a) => { const C = P.chamadas, n = m.r8(C); w32(m, C + 4 + 8 * n, fn | 1); w32(m, C + 8 + 8 * n, a); m.w8(C, n + 1); };
  const quer = [...Array(16).keys()].map(k => orig[0x4BE50C + 2 * k] | orig[0x4BE50D + 2 * k] << 8);
  const cor = c => { m.w8(0x0203AD1C, c); m.w8(K0 + 0xDF, c); chama(0x0803E558, 0); for (let q = 0; q < 30; q++) W.step(['']); };
  const pal = () => [...Array(16).keys()].map(k => m.r16(0x02022320 + 2 * k));
  console.log('habilidade do save:', m.r8(K0 + 0x103)); m.w8(K0 + 0x103, 0); chama(0x0806F260, K0); chama(0x0806EFF8, K0); for (let q = 0; q < 90; q++) W.step(['']);
  cor(5); const p = pal(); console.log('habilidade agora:', m.r8(K0 + 0x103), 'unkE0', m.r16(K0 + 0xE0));
  console.log('corpo igual ao Shadow Kirby (cores 1..11; 12..15 o jogo troca pelas do chapéu):', p.slice(1, 12).every((v, k) => v === quer[k + 1]), p.map(v => v.toString(16)).join(' '));
  W.shot(`preto_${process.env.ANTES ? "antes_" : ""}normal.png`);
  for (const [n, hab] of [['fogo', 1], ['ufo', 14], ['espada', 18]]) {
    m.w8(K0 + 0x103, hab); chama(0x0806F260, K0); chama(0x0806EFF8, K0); chama(0x0803E558, 0); for (let q = 0; q < 60; q++) W.step(['']);
    W.shot(`preto_${process.env.ANTES ? "antes_" : ""}${n}.png`); console.log(n, pal().map(v => v.toString(16)).join(' '));
  }
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
