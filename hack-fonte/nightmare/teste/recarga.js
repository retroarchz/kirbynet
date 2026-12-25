// fase 1-1 solo: anda, depois liga o 2º jogador recarregando a sala atual no lugar do Kirby
const { fase } = require('./nav.js');
const { K } = require('./base.js');
const HELD = 0x03000F98, PRESS = 0x03001EB8, NJOG = 0x030023AC, SAI = 0x03002438, SX = 0x020055E0, SY = 0x0200AEF0, OBJ = 0x03002790;
(async () => {
  const W = await fase(); const m = W.ram(0);
  W.play([[300, ''], [12, 'R'], [10, ''], [5, 'U'], [200, '']]);
  for (let t = 0; t < 240; t++) W.step([t % 40 < 10 ? 'R|A' : 'R']);
  W.play([[60, '']]);
  const x = m.r16(OBJ + 0x48), y = m.r16(OBJ + 0x4A);
  console.log('Kirby em', x, y, 'entrada', m.r16(SX), m.r16(SY), 'sala', m.r8(0x0300238c), m.r8(0x030023ec), m.r8(0x03002468));
  W.shot('v0.png');
  m.w8(NJOG, 2); m.w16(SX, x); m.w16(SY, y); m.w8(0x02006170, 1); m.w8(0x0200af00, m.r8(0x02007d64)); m.w8(0x020069f0, m.r8(0x02007d64)); m.w8(SAI, +(process.env.COD || 3));
  for (let i = 0; i < 6; i++) { W.play([[30, '']]); W.shot('v' + (i + 1) + '.png'); }
  console.log('depois: Kirbys', [0, 1].map(i => m.r16(OBJ + i * 0x90 + 0x48) + ',' + m.r16(OBJ + i * 0x90 + 0x4A)), 'sala', m.r8(0x0300238c), m.r8(0x030023ec), m.r8(0x03002468), 'jog', m.r8(NJOG), 'ativos', m.r8(0x03002340));
  let ant = 0;
  for (let t = 0; t < 60; t++) { const k = K.L; m.w16(HELD + 2, k); m.w16(PRESS + 2, k & ~ant); ant = k; W.step(['']); }
  W.shot('v7.png');
})();
