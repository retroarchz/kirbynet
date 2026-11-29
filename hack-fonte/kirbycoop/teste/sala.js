// Jogo solo: levar um Kirby para outra sala com a rotina do jogo (sub_0805BDF4) funciona? Kirby 1 vai e volta; depois o 0.
const { abre } = require('./base.js');
const E = require('../entra.json'), CABO = require('../cabo.json'), FAN = require('../fantasma.json');
const K0 = 0x02020EE0, KSZ = 0x1A8;
const w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
(async () => {
  const W = await abre(1);
  for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { W.play([[e, '']]); W.play([[6, k]]); }
  W.play([[600, '']]);
  for (const [off, b] of [...CABO.patches, ...FAN, ...E.patches]) W.s.romWrite(off, new Uint8Array(b));
  const m = W.ram(0);
  m.w8(CABO.caixa, 0); m.w8(CABO.chamadas, 0);
  const mostra = (r) => console.log(r, [0, 1, 2, 3].map(i => { const k = K0 + i * KSZ; return `K${i} sala ${m.r16(k + 0x60)} (${m.r32(k + 0x40) >> 8},${m.r32(k + 0x44) >> 8}) st ${m.r32(k + 0x78).toString(16)}`; }).join(' | '));
  const leva = (i, sala, x, y) => { const B = E.bloco + i * 16; w32(m, B, K0 + i * KSZ); w32(m, B + 4, sala); w32(m, B + 8, x); w32(m, B + 12, y);
    w32(m, CABO.chamadas + 4, E.leva); w32(m, CABO.chamadas + 8, B); m.w8(CABO.chamadas, 1); };
  mostra('início');
  leva(1, 801, 10, 8); W.step(['']); console.log('caixa atendida:', m.r8(CABO.chamadas) === 0);
  for (const n of [30, 200]) { W.play([[n, '']]); mostra('K1 levado +' + n); } W.shot('sala1.png');
  W.play([[120, 'R']]); mostra('eu andando');
  leva(1, 803, 5, 8); W.play([[200, '']]); mostra('K1 de volta'); W.shot('sala2.png');
  leva(0, 801, 10, 8); for (const n of [60, 300]) { W.play([[n, '']]); mostra('EU levado +' + n); } W.shot('sala3.png');
  W.play([[90, 'R']]); mostra('eu andando lá'); W.shot('sala4.png');
})().catch(e => { console.error(e); process.exit(1); });
