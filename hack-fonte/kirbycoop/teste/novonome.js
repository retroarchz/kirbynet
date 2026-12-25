// nome novo = save vazio: o Amazing Mirror cria o arquivo e o motor devolve um save para guardar?
const { abre } = require('./base.js');
(async () => {
  const W = await abre(1, [new Uint8Array(0)]);
  const ve = (q) => { const s = W.s.save(0); let n = 0; for (const b of s) if (b !== 0xFF && b !== 0) n++; console.log(q, '| tamanho do save', s.length, '| bytes com dado', n, '| sala', W.ram(0).r16(0x02020EE0 + 0x60)); };
  ve('início');
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, '']]); W.shot('nn0.png'); ve('menu');
  W.play([[6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [1200, '']]); W.shot('nn1.png'); ve('jogando');
  process.exit(0);
})();
