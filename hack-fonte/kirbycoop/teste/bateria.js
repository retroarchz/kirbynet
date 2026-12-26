// telefone do Kirby (R do GBA = S no teclado) apertado 7 vezes no jogo solo: ORIGINAL=1 usa o jogo sem a mudança
const fs = require('fs'), { abre } = require('./base.js'), SITE = __dirname + '/../../../';
const f = fs.readFileSync(SITE + 'game.js', 'utf8').replace(/\r\n/g, '\n'), i = f.indexOf('function amBateria');
const amBateria = new Function(f.slice(i, f.indexOf('\n}\n', i) + 3) + 'return amBateria')();
(async () => {
  const sv = process.env.SAVE; const W = await abre(1, sv ? [new Uint8Array(Buffer.from(require(sv.startsWith('nuvem/') ? './' + sv + '.json' : 'C:/Users/Sandro/Downloads/saves-kirby-teste/' + sv + '.json').d, 'base64'))] : []), rom = new Uint8Array(fs.readFileSync(SITE + 'roms/Kirby & The Amazing Mirror (USA).gba'));
  if (!process.env.ORIGINAL) { console.log('mudou', amBateria(rom)); W.s.romWrite(0x5735A, rom.slice(0x5735A, 0x5735C)); }
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, ''], [60, 'R'], [60, '']]);
  const K = 0x02020EE0, SZ = 0x1A8, m = () => W.ram(0), r = [];
  for (let n = 0; n < 7; n++) {
    const antes = m().r8(K + 0xDC), est = []; let ligou = false;
    m().w16(K + 3 * SZ + 0x60, 101);   // um Kirby em outra sala: com todos juntos o jogo não deixa ligar
    for (let t = 0; t < 420; t++) { W.step([t < 6 ? 'RB' : '']); const e = m().r32(K + 0x78) >>> 0; if (est[est.length - 1] !== e) est.push(e); if (e === 0x08057AD1) ligou = true; if (n === 0 && process.env.FOTO && [30, 90, 200, 400].includes(t)) W.shot('bat' + t + '.png'); }
    r.push(`${n + 1}ª: ${antes}->${m().r8(K + 0xDC)} ${ligou ? 'LIGOU' : 'não ligou'} salas ${[0, 1, 2, 3].map(k => m().r16(K + k * SZ + 0x60)).join(',')} estados ${est.map(x => x.toString(16)).slice(0, 9).join(' ')}`);
  }
  console.log(process.env.ORIGINAL ? 'ORIGINAL' : 'NOVO', '\n' + r.join('\n'));
})();
