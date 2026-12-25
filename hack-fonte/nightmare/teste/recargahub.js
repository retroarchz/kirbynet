// no mapa (modo 5): recarrega a sala com 2 jogadores pelo código 3
const { fase } = require('./nav.js');
const NJOG = 0x030023AC, SAI = 0x03002438, SX = 0x020055E0, SY = 0x0200AEF0, OBJ = 0x03002790;
(async () => {
  const W = await fase(); const m = W.ram(0);
  W.play([[300, ''], [20, 'L'], [30, '']]);
  const x = m.r16(OBJ + 0x48), y = m.r16(OBJ + 0x4A);
  console.log('modo', m.r16(0x030023D8), 'Kirby', x, y);
  W.shot('v0.png');
  m.w8(NJOG, 2); m.w16(SX, x); m.w16(SY, y); m.w8(0x02006170, 1); m.w8(0x0200af00, m.r8(0x02007d64)); m.w8(0x020069f0, m.r8(0x02007d64)); m.w8(SAI, +(process.env.COD || 3));
  for (let i = 0; i < 5; i++) { W.play([[40, '']]); W.shot('v' + (i + 1) + '.png'); console.log('modo', m.r16(0x030023D8), 'sai', m.r8(SAI), 'Kirbys', [0, 1].map(i => m.r16(OBJ + i * 0x90 + 0x48) + ',' + m.r16(OBJ + i * 0x90 + 0x4A)), 'ativos', m.r8(0x03002340)); }
})();
