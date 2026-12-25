// caminho do menu até a fase (1 jogador, save novo) e despejo de memória
const { abre } = require('./base.js');
const MENU1 = [[400, ''], [5, 'START'], [150, ''], [5, 'A'], [150, ''], [5, 'A'], [150, ''], [5, 'A'], [200, ''], [5, 'A'], [200, ''], [5, 'START'], [400, '']];
async function fase(saves) {
  const W = await abre(1, saves);
  W.play(MENU1);
  return W;
}
function despeja(m) {
  const e = Buffer.alloc(0x40000), i = Buffer.alloc(0x8000);
  for (let a = 0; a < 0x40000; a += 4) e.writeUInt32LE(m.r32(0x02000000 + a), a);
  for (let a = 0; a < 0x8000; a += 4) i.writeUInt32LE(m.r32(0x03000000 + a), a);
  return { e, i, r32: (a) => (a >>> 24 === 2 ? e : i).readUInt32LE(a & (a >>> 24 === 2 ? 0x3FFFF : 0x7FFF)) };
}
module.exports = { fase, despeja, MENU1 };
// [espera, tecla]: espera tantos quadros e aperta a tecla por 5 quadros (todos os GBAs juntos)
const MENU2 = [[400, 'START'], [150, 'A'], [150, 'A'], [150, 'A'], [200, 'A'], [60, 'D'], [40, 'A'], [250, 'A'], [250, 'A'], [800, '']];
async function multi(n, saves) {
  const { abre } = require('./base.js');
  const W = await abre(n, saves);
  for (const [q, k] of MENU2) { for (let i = 0; i < q; i++) W.step([]); for (let i = 0; i < 5; i++) W.step(Array(n).fill(k)); }
  return W;
}
module.exports.multi = multi;
