// jogo solo com 2 jogadores: o 2º Kirby recebe botões escritos em 0x03000F98[1] (segurados) e 0x03001EB8[1] (apertados)
const { fase } = require('./nav.js');
const { K } = require('./base.js');
const HELD = 0x03000F98, PRESS = 0x03001EB8;
(async () => {
  const W = await fase(); const m = W.ram(0);
  m.w8(0x030023AC, 2);
  W.play([[300, ''], [12, 'R'], [10, ''], [5, 'U'], [130, '']]);
  let ant = 0, foto = 0;
  const dois = (k, n) => { for (let i = 0; i < n; i++) { m.w16(HELD + 2, k); m.w16(PRESS + 2, k & ~ant); ant = k; W.step(['']); } };
  dois(K.R, 40); W.shot('v' + foto++ + '.png');
  dois(K.R | K.A, 3); dois(K.R, 20); W.shot('v' + foto++ + '.png');
  dois(0, 30); dois(K.B, 2); dois(0, 20); W.shot('v' + foto++ + '.png');
  dois(K.B, 60); W.shot('v' + foto++ + '.png');
  dois(0, 30); W.shot('v' + foto++ + '.png');
})();
