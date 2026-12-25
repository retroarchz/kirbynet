// fotos de cada habilidade atacando, com a tinta Sapphire (SAP=1) ou sem (SAP=0), com o hack do build.py (novo.json)
const fs = require('fs');
const { abre } = require('../../kirbycoop/teste/base.js');
const KC = require('../../../kirbycoop.js');
const NOVO = JSON.parse(fs.readFileSync(__dirname + '/../../metaknight/novo.json'));
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d, 'base64'));
const K0 = 0x02020EE0, PAINT = 0x0203AD1C, SAP = +(process.env.SAP ?? 1);
const w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
(async () => {
  const W = await abre(1, [sv]), s = W.s, P = KC.patches;
  for (const lista of [P.patches, P.entra.patches]) for (const [off, b] of lista) s.romWrite(off, new Uint8Array(b));
  for (const [off, hex] of NOVO) s.romWrite(off, new Uint8Array(Buffer.from(hex, 'hex')));
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
  const m = W.ram(0);
  const chama = (fn, r0) => { const C = P.chamadas, n = m.r8(C); w32(m, C + 4 + 8 * n, fn | 1); w32(m, C + 8 + 8 * n, r0); m.w8(C, n + 1); };
  m.w8(PAINT, SAP ? 7 : 0xFF); m.w8(K0 + 0xDF, SAP ? 7 : 0); m.w8(0x0203F9F4, 0); chama(0x0803E558, 0); W.step(['']); W.step(['']);
  const so = process.env.SO ? process.env.SO.split(',').map(Number) : [...Array(27).keys()].slice(1);
  const fotos = (process.env.T || '25,45,70,95,140,175').split(',').map(Number);
  const inicio = s.snapshot();   // cada habilidade começa do mesmo ponto (senão o Kirby vai parar na borda)
  for (const hab of so) {
    s.restore(inicio); for (let i = 0; i < 2; i++) W.step(['']);
    m.w8(K0 + 0x103, hab); chama(0x0806F260, K0); chama(0x0806EFF8, K0); chama(0x0803E558, 0);
    const seq = [];
    for (let i = 0; i < 20; i++) seq.push(''); for (let i = 0; i < 70; i++) seq.push('B'); for (let i = 0; i < 20; i++) seq.push('');
    for (let i = 0; i < 6; i++) seq.push('R'); for (let i = 0; i < 6; i++) seq.push('R|B'); for (let i = 0; i < 30; i++) seq.push('');
    for (let i = 0; i < 6; i++) seq.push('B'); for (let i = 0; i < 6; i++) seq.push(''); for (let i = 0; i < 6; i++) seq.push('B'); for (let i = 0; i < 30; i++) seq.push('');
    let k = 0;
    for (let t = 0; t < seq.length; t++) { W.step([seq[t]]); if (fotos.includes(t)) W.shot(`f_${SAP}_${hab}_${k++}.png`); }
    for (let i = 0; i < 40; i++) W.step(['']);
  }
  process.exit(0);
})();
