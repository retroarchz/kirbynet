const { multi, despeja } = require('./nav.js');
(async () => {
  const W = await multi(2);
  const a = despeja(W.ram(0)), b = despeja(W.ram(1));
  for (const [reg, len] of [[0x03000000, 0x8000], [0x02000000, 0x40000]]) {
    const A = reg === 0x02000000 ? a.e : a.i, B = reg === 0x02000000 ? b.e : b.i;
    let n = 0;
    for (let x = 0; x < len; x++) if (A[x] === 0 && B[x] === 1) { if (n++ < 60) process.stdout.write((reg + x).toString(16) + ' '); }
    console.log('\n', reg.toString(16), 'total 0->1', n);
  }
  console.log('jog', W.ram(0).r8(0x030023AC), W.ram(1).r8(0x030023AC), 'cabo', W.ram(0).r8(0x0300243C), W.ram(1).r8(0x0300243C));
  W.shot('multi.png');
})();
