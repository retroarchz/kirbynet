// arquivo 1 novo (0%) do save sandro da nuvem, com o pronto Todas as cores: começar o jogo zera as tintas?
const fs = require('fs');
const { abre } = require('./base.js');
const sv = new Uint8Array(Buffer.from(JSON.parse(fs.readFileSync('nuvem/sandro.json')).d, 'base64'));
const f = fs.readFileSync('../../../game.js', 'utf8'), t = f.slice(f.indexOf('function amCollectionRoom'), f.indexOf('const CheatPresets'));
console.log('pronto mudou', new Function(t + '\nreturn amTintas')()(sv));
(async () => {
  const W = await abre(1, [sv]);
  if (process.env.COD) W.s.cheats(0, ['82038974 3FFF']);
  const T = 0x02038970, ve = (q) => { const m = W.ram(0), s = W.s.save(0); console.log(q, '| memória tintas', m.r32(T + 4).toString(16), '| save cópias', [0, 0x314].map(b => s[b + 0x312] | s[b + 0x313] << 8).map(x => x.toString(16)).join(' ')); };
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, '']]); ve('menu do arquivo 1');
  W.play([[6, 'A'], [200, ''], [6, 'A'], [1500, '']]); ve('jogando');
  W.play([[6, 'START'], [100, '']]); W.shot('nj.png');
  process.exit(0);
})();
