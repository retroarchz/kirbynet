// trechos de memória que ficam sempre zerados (menu, mapa, fase, 2 jogadores)
const { abre } = require('./base.js');
const { MENU1, despeja } = require('./nav.js');
(async () => {
  const W = await abre(1); const ds = [];
  for (const [q, k] of MENU1) { for (let i = 0; i < q; i++) W.step([k]); ds.push(despeja(W.ram(0))); }
  W.ram(0).w8(0x030023AC, 2);
  for (const [q, k] of [[300, ''], [12, 'R'], [10, ''], [5, 'U'], [300, ''], [200, 'R'], [100, 'R|A'], [100, 'B'], [5, 'START'], [100, ''], [5, 'START'], [100, '']]) { for (let i = 0; i < q; i++) W.step([k]); ds.push(despeja(W.ram(0))); }
  for (const [reg, nome, len] of [[0x02000000, 'e', 0x40000], [0x03000000, 'i', 0x8000]]) {
    let ini = -1;
    for (let a = 0; a <= len; a += 4) {
      const z = a < len && ds.every(d => d[nome].readUInt32LE(a) === 0);
      if (z && ini < 0) ini = a;
      if (!z && ini >= 0) { if (a - ini >= 0x400) console.log((reg + ini).toString(16), '-', (reg + a).toString(16), (a - ini).toString(16)); ini = -1; }
    }
  }
})();
