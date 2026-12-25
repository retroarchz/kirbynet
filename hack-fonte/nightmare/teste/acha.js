const { fase, despeja } = require('./nav.js');
(async () => {
  const W = await fase();
  const m = W.ram(0);
  const d = [despeja(m)];
  for (const k of ['R', 'R', '', 'L', 'L']) { W.play([[20, k]]); d.push(despeja(m)); }
  const cand = [];
  for (const [reg, len] of [[0x02000000, 0x40000], [0x03000000, 0x8000]]) for (let a = 0; a < len; a += 4) {
    const v = d.map(x => (x.r32(reg + (a & ~3)) >>> (0)) << 0 >> 0);
    if (v[1] > v[0] && v[2] > v[1] && v[3] >= v[2] && v[4] < v[3] && Math.abs(v[2]-v[0]) > 1000 && v[5] < v[4]) cand.push([(reg + a).toString(16), v.join(' ')]);
  }
  console.log(cand.length, cand.slice(0, 60));
  W.shot('acha.png');
})();
