// sozinho (kirbymundo sem amigo): Shift (0x1000) troca Meta Knight <-> Kirby, com o hack como o site aplica
const fs = require('fs');
const { abre, K } = require('./base.js');
const KM = require('../../../kirbymundo.js');
const SITE = 'C:/Users/Sandro/Downloads/kirbynet-site-retroarchz/';
const fonte = fs.readFileSync(SITE + 'game.js', 'utf8').replace(/\r\n/g, '\n');
const trecho = (ini, fim) => fonte.slice(fonte.indexOf(ini), fonte.indexOf(fim, fonte.indexOf(ini)));
const am = new Function(trecho('const AM_METAKNIGHT = [', '\nfunction amMetaKnight').split('// Amazing Mirror: as alterações')[0] +
  trecho('const AM_JOGADORES', '\nfunction amMetaKnight') + trecho('function amMetaKnight', '\n}\n') + '\n}\nreturn amAlteracoes;')();
const ROM = new Uint8Array(fs.readFileSync(SITE + 'roms/Kirby & The Amazing Mirror (USA).gba')), MOD = ROM.slice(); am(MOD, true);
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d, 'base64'));
(async () => {
  const W = await abre(1, [sv]);
  for (let a = 0; a < ROM.length; a += 0x10000) { let d = false; for (let i = a; i < a + 0x10000; i++) if (ROM[i] !== MOD[i]) { d = true; break; } if (d) W.s.romWrite(a, MOD.slice(a, a + 0x10000)); }
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
  const km = KM.create({ motor: W.s, me: 0, send: () => {}, prio: () => [1] });
  const ve = (t) => { const m = W.ram(0); console.log(t, 'MK', m.r8(0x0203F9F4), 'habilidade', m.r8(0x02020EE0 + 0x103)); };
  ve('antes');
  for (let t = 0; t < 600; t++) { const k = (t >= 50 && t < 56) || (t >= 400 && t < 410) ? 0x1000 : 0; if (km.quadro(k) === false) W.s.runFrame([k & 0x3FF]); if (t === 300) { ve(t); W.shot('solo1.png'); } }
  ve('fim'); W.shot('solo2.png');
  process.exit(0);
})();
