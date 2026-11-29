// Com o desvio de entra.py: o Kirby 1 do jogo solo obedece a REMOTO[1]; o Kirby 0 continua no controle.
const { abre } = require('./base.js');
const E = require('../entra.json');
const K0 = 0x02020EE0, KSZ = 0x1A8, REM1 = E.remoto + 4;
(async () => {
  const W = await abre(1);
  for (const [espera, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { W.play([[espera, '']]); W.play([[6, k]]); }
  W.play([[600, '']]);
  const m = W.ram(0), x = (i) => m.r32(K0 + i * KSZ + 0x40) >> 8, y = (i) => m.r32(K0 + i * KSZ + 0x44) >> 8;
  console.log('RAM livre antes:', [0, 1, 2, 3].map(i => m.r32(E.remoto + 4 * i)));
  for (const [off, b] of E.patches) W.s.romWrite(off, new Uint8Array(b));
  const mostra = (r) => console.log(r, [0, 1, 2, 3].map(i => `K${i} (${x(i)},${y(i)}) t${m.r16(K0 + i * KSZ + 0x118).toString(16)}`).join(' | '));
  const remoto = (k) => { m.w16(REM1, k); m.w16(REM1 + 2, 0x8000); };
  mostra('início    ');
  for (let j = 0; j < 60; j++) W.step(['R']); mostra('eu direita');
  for (let j = 0; j < 60; j++) { remoto(0x10); W.step(['']); } mostra('amigo dir ');
  for (let j = 0; j < 60; j++) { remoto(0x20); W.step(['R']); } mostra('cruzado   '); W.shot('manda2.png');
  let alto = 999; for (let j = 0; j < 60; j++) { remoto(j < 20 ? 1 : 0); W.step(['']); alto = Math.min(alto, y(1)); } console.log('pulo do K1: y mínimo', alto);
})().catch(e => { console.error(e); process.exit(1); });
