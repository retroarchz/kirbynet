// entra na Collection Room do arquivo 1 do save sandro da nuvem, com o código das tintas, e tira fotos
const fs = require('fs');
const { abre } = require('./base.js');
const sv = new Uint8Array(Buffer.from(JSON.parse(fs.readFileSync('nuvem/sandro.json')).d, 'base64'));
if (process.env.PRONTO) { const f = fs.readFileSync('../../../game.js', 'utf8'); const t = f.slice(f.indexOf('function amCollectionRoom'), f.indexOf('const CheatPresets'));
  console.log('pronto mudou', new Function(t + '\nreturn amTintas')()(sv)); }
(async () => {
  const W = await abre(1, [sv]);
  if (process.env.ROM) { const f = fs.readFileSync('../../../game.js', 'utf8'); const t = f.slice(f.indexOf('function amCollectionRoom'), f.indexOf('const CheatPresets'));
    const r = new Uint8Array(fs.readFileSync('../../../roms/Kirby & The Amazing Mirror (USA).gba')); console.log('rom mudou', new Function(t + '\nreturn amTintasRom')()(r));
    W.s.romWrite(0x19E14, r.slice(0x19E14, 0x19E18)); }
  if (!process.env.SEM) W.s.cheats(0, ['82038974 3FFF']);
  const passos = JSON.parse(process.env.P || '[]');
  W.play([[400, ''], [6, 'START'], [200, '']]);
  let n = 0;
  for (const [k, e, h] of passos) { W.play([[h || 6, k], [e, '']]); W.shot('cr' + (n++) + '.png'); }
  process.exit(0);
})();
