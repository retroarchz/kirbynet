// pronto "Todas as cores" (game.js amTintas): o jogo aceita o save e a coleção liga só as 14 tintas
const fs = require('fs');
const { abre, K } = require('./base.js');
const fonte = fs.readFileSync('../../../game.js', 'utf8');
const t = fonte.slice(fonte.indexOf('function amCollectionRoom'), fonte.indexOf('const CheatPresets'));
const { amTintas } = new Function(t + '\nreturn { amTintas };')();
// tira tintas, músicas, mapas e vidas do save (como quem ainda não pegou nada), refazendo as somas
function zera(save) {
  const dv = new DataView(save.buffer);
  for (let base = 0; base + 0x320 <= save.length; base += 4) {
    const c1 = dv.getUint16(base + 0x18, true);
    if (dv.getUint16(base + 0x1A, true) !== (~c1 & 0xFFFF) || dv.getUint16(base + 0x1C, true) !== (-c1 & 0xFFFF)) continue;
    let d = 0;
    for (let i = 2; i < 9; i++) { const at = base + 0x30E + 2 * i; d -= dv.getUint16(at, true); dv.setUint16(at, 0, true); }
    const s = (c1 + d) & 0xFFFF; dv.setUint16(base + 0x18, s, true); dv.setUint16(base + 0x1A, ~s & 0xFFFF, true); dv.setUint16(base + 0x1C, -s & 0xFFFF, true);
  }
  return save;
}
const save = (n) => (process.env.ZERA ? zera : (x) => x)( new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + n + '.json').d, 'base64')));
(async () => {
  for (const nome of (process.env.SAVES || 'sandro').split(',')) {
    for (const liga of [false, true]) {
      const sv = save(nome); const mud = liga ? amTintas(sv) : 0;
      const W = await abre(1, [sv]);
      W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
      const m = W.ram(0), T = 0x02038970;
      W.shot(liga ? 'tintas_com.png' : 'tintas_sem.png'); console.log(nome, liga ? 'COM o pronto' : 'sem', '| cópias mudadas', mud, '| espelho', m.r32(T).toString(16), 'tintas', m.r32(T + 4).toString(16), 'músicas', m.r32(T + 8).toString(16), 'mapas/baús', m.r32(T + 12).toString(16), 'vidas', m.r16(T + 16).toString(16), '| arquivo aberto?', m.r16(0x02020EE0 + 0x60));
      if (liga) { const sv2 = sv.slice(); console.log('  aplicar de novo muda?', amTintas(sv2)); }
    }
  }
  process.exit(0);
})();
