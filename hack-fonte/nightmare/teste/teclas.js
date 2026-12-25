// endereços de 16 bits que repetem os botões apertados (o "movementState" do Kirby e cópias)
const { fase, despeja } = require('./nav.js');
(async () => {
  const W = await fase(); const m = W.ram(0);
  const seq = [['R', 0x10], ['R|B', 0x12], ['L', 0x20], ['U', 0x40], ['L|B', 0x22]];
  const ds = [];
  for (const [k] of seq) { W.play([[6, k]]); ds.push(despeja(m)); }
  for (const [reg, len] of [[0x02000000, 0x40000], [0x03000000, 0x8000]]) for (let a = 0; a < len; a += 2) {
    const ok = ds.every((d, i) => ((d.r32(reg + (a & ~3)) >>> ((a & 2) * 8)) & 0x3FF) === seq[i][1]);
    if (ok) console.log((reg + a).toString(16));
  }
})();
