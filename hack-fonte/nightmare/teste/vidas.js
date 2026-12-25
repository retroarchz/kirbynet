const { fase } = require('./nav.js');
(async () => {
  const W = await fase(); const m = W.ram(0);
  W.play([[300, ''], [12, 'R'], [10, ''], [5, 'U'], [250, '']]);
  const L = (a) => [0, 1, 2, 3].map(i => m.r16(a + 2 * i)).join(',');
  console.log('vidas', L(0x02007D48), 'vida', L(0x02005588), 'máx', m.r16(0x02005580));
  // procura o número mostrado (2) e o que muda ao morrer: listas de 4 x u16 perto
  for (const a of [0x02007D40, 0x02007D50, 0x020055C0]) console.log(a.toString(16), L(a));
})();
