// jogo solo com 2 jogadores: depois de entrar, troca o jogador local para 1 (a câmera segue o amarelo?)
const { fase } = require('./nav.js');
const { K } = require('./base.js');
const HELD = 0x03000F98, PRESS = 0x03001EB8, LOCAL = 0x03002360;
(async () => {
  const W = await fase(); const m = W.ram(0);
  m.w8(0x030023AC, 2);
  if (process.env.ANTES) m.w8(LOCAL, 1);
  W.play([[300, ''], [12, 'R'], [10, ''], [5, 'U'], [130, '']]);
  if (!process.env.ANTES) m.w8(LOCAL, 1);
  let ant = 0, foto = 0;
  const dois = (k, n) => { for (let i = 0; i < n; i++) { m.w16(HELD + 2, k); m.w16(PRESS + 2, k & ~ant); ant = k; W.step(['']); } };
  dois(0, 2); W.shot('v' + foto++ + '.png');
  for (let j = 0; j < 5; j++) { for (let t = 0; t < 80; t++) dois(t % 30 < 12 ? K.R | K.A : K.R, 1); W.shot('v' + foto++ + '.png'); }
})();
