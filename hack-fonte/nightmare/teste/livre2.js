const { abre } = require('./base.js');
const { MENU1, despeja } = require('./nav.js');
(async () => {
  const W = await abre(1); const ds = [];
  for (const [q, k] of MENU1) { for (let i = 0; i < q; i++) { W.step([k]); if (i % 50 === 0 && W.ram(0)) ds.push(despeja(W.ram(0))); } }
  W.ram(0).w8(0x030023AC, 2);
  for (const [q, k] of [[300, ''], [12, 'R'], [10, ''], [5, 'U'], [300, ''], [200, 'R'], [100, 'R|A'], [100, 'B'], [5, 'START'], [100, ''], [5, 'START'], [100, '']]) { for (let i = 0; i < q; i++) { W.step([k]); if (i % 25 === 0) ds.push(despeja(W.ram(0))); } }
  let ini = -1;
  for (let a = 0x3C000; a <= 0x40000; a += 4) {
    const z = a < 0x40000 && ds.every(d => d.e.readUInt32LE(a) === 0);
    if (z && ini < 0) ini = a;
    if (!z && ini >= 0) { if (a - ini >= 0x40) console.log((0x02000000 + ini).toString(16), '-', (0x02000000 + a).toString(16)); ini = -1; }
  }
})();
