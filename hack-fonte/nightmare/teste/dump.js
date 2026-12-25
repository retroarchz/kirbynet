const { fase } = require('./nav.js');
(async () => {
  const W = await fase(); const m = W.ram(0);
  const [a0, n] = (process.env.R || '0x03002700,0x200').split(',').map(Number);
  for (let a = a0; a < a0 + n; a += 16) console.log(a.toString(16), [0, 4, 8, 12].map(o => m.r32(a + o).toString(16).padStart(8, '0')).join(' '));
})();
