// código "82038974 3FFF" (pronto Todas as cores): com a coleção vazia, as tintas ficam ligadas na memória do jogo
// e o resto (músicas, mapas, vidas) continua como estava; o jogo grava as tintas no save sozinho
const fs = require('fs');
const { abre } = require('./base.js');
const sv = new Uint8Array(Buffer.from(JSON.parse(fs.readFileSync('nuvem/sandro.json')).d, 'base64'));
(async () => {
  const W = await abre(1, [sv]);
  console.log('código aceito?', W.s.cheats(0, ['82038974 3FFF']));
  const T = 0x02038970, ve = (q) => { const m = W.ram(0); console.log(q, 'tintas', m.r32(T + 4).toString(16), 'músicas', m.r32(T + 8).toString(16), 'mapas', m.r32(T + 12).toString(16), 'vidas', m.r16(T + 16)); };
  W.play([[400, ''], [6, 'START'], [200, '']]); ve('menu');
  W.play([[6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [900, '']]); ve('jogando');
  W.shot('tintas2.png');
  process.exit(0);
})();
