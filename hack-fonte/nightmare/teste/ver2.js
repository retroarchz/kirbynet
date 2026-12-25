// a partir da fase: PLANO como em ver.js
const { fase } = require('./nav.js');
(async () => {
  const W = await fase(); const m = W.ram(0);
  if (process.env.J) m.w8(0x030023AC, +process.env.J);
  let foto = 0;
  for (const p of (process.env.PLANO || '').split(';').filter(Boolean)) {
    const [q, ...k] = p.split(',');
    if (q === 'F') { W.shot('v' + (foto++) + '.png'); continue; }
    if (q === 'P') { console.log('jog', m.r8(0x030023AC), 'cabo', m.r8(0x0300243C)); continue; }
    for (let i = 0; i < +q; i++) W.step(k);
  }
  W.shot('v' + foto + '.png');
})();
