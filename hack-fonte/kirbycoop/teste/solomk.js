// Meta Knight no coop solo: o A é o Meta Knight (tinta Sapphire), o B é o Kirby. Com o hack aplicado nos dois por
// amAlteracoes (game.js), o B tem de ver o Meta Knight no Kirby do amigo, e o A continua vendo o dele.
const fs = require('fs');
const { abre } = require('./base.js');
const KC = require('../../../kirbycoop.js');
const SITE = 'C:/Users/Sandro/Downloads/kirbynet-site-retroarchz/';
const fonte = fs.readFileSync(SITE + 'game.js', 'utf8').replace(/\r\n/g, '\n');
const trecho = (ini, fim) => fonte.slice(fonte.indexOf(ini), fonte.indexOf(fim, fonte.indexOf(ini)));
const amAlteracoes = new Function(trecho('const AM_METAKNIGHT = [', '\nfunction amMetaKnight').split('// Amazing Mirror: as alterações')[0] +
  trecho('const AM_JOGADORES', '\nfunction amMetaKnight') + trecho('function amMetaKnight', '\n}\n') + '\n}\nreturn amAlteracoes;')();
const ROM = new Uint8Array(fs.readFileSync(SITE + 'roms/Kirby & The Amazing Mirror (USA).gba'));
const MOD = ROM.slice(); amAlteracoes(MOD, true);
const K = { R: 16, L: 32, U: 64, D: 128, A: 1, B: 2, DEF: 0x400, '': 0 };
const K0 = 0x02020EE0, KSZ = 0x1A8;
(async () => {
  const ap = [], kc = [], rede = [];
  let t = 0, manda = true;
  for (let i = 0; i < 2; i++) {
    const W = await abre(1); ap.push(W);
    for (let a = 0; a < ROM.length;) { if (ROM[a] === MOD[a]) { a++; continue; } let z = a; while (z < ROM.length && (ROM[z] !== MOD[z] || ROM[z + 1] !== MOD[z + 1])) z++; W.s.romWrite(a, MOD.slice(a, z)); a = z; }
    const passo = (k) => { const m = W.ram(0); if (m) { m.w8(0x0203F9F0, m.r8(0x0203AD30)); if (i === 0) m.w16(0x0203ADE0, 7); } W.step([k]); };
    for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { for (let j = 0; j < e; j++) passo(''); for (let j = 0; j < 6; j++) passo(k); }
    for (let j = 0; j < 600; j++) passo('');
    kc.push(KC.createSolo({ m: W.ram(0), me: i, romWrite: (o, b) => W.s.romWrite(o, b), send: (b) => { if (manda || i) rede.push([t + 3, 1 - i, b]); } }));
  }
  const estado = (r) => console.log(r, [0, 1].map(i => { const m = ap[i].ram(0); return `${'AB'[i]}: cor K0 ${m.r8(K0 + 0xDF)} cor K1 ${m.r8(K0 + KSZ + 0xDF)} hab K0 ${m.r8(K0 + 0x103)} K1 ${m.r8(K0 + KSZ + 0x103)}`; }).join(' | '));
  const roda = (n, ta, tb) => {
    for (let f = 0; f < n; f++, t++) for (let i = 0; i < 2; i++) {
      const tec = (i ? tb : ta)(f);
      for (let j = 0; j < rede.length;) { if (rede[j][1] === i && rede[j][0] <= t) kc[i].recv(rede.splice(j, 1)[0][2]); else j++; }
      kc[i].pre(); if (i === 0) ap[0].ram(0).w16(0x0203ADE0, 7); if (i === 0) ap[0].ram(0).w8(0x0203FFB8, tec === 'DEF' ? 1 : 0); ap[i].step([tec === 'DEF' ? '' : tec]); kc[i].post(K[tec]);
    }
  };
  const nada = () => '';
  roda(120, (f) => (f < 60 ? 'R' : ''), nada); estado('parados   '); ap[0].shot('mkA1.png'); ap[1].shot('mkB1.png');
  roda(40, (f) => (f % 20 < 4 ? 'B' : ''), nada); roda(6, nada, nada); ap[0].shot('mkA2.png'); ap[1].shot('mkB2.png');
  roda(90, (f) => (f < 45 ? 'L' : ''), (f) => (f < 45 ? 'R' : '')); estado('andando   '); ap[0].shot('mkA3.png'); ap[1].shot('mkB3.png');
  roda(90, (f) => (f < 6 ? 'B' : ''), nada);
  roda(1, (f) => 'B', nada); roda(8, nada, nada); ap[0].shot('mkA5.png'); ap[1].shot('mkB5.png');
  roda(60, nada, nada); roda(30, () => 'DEF', nada); ap[0].shot('mkA6.png'); ap[1].shot('mkB6.png'); console.log('defendendo: A guard', ap[0].ram(0).r8(0x0203FFAC), '| no B, slot 1 guard', ap[1].ram(0).r8(0x0203FFAD), 'botão', ap[1].ram(0).r8(0x0203FFB9));
  roda(30, nada, nada);
  manda = false; roda(300, nada, nada); estado('A sumiu   '); ap[1].shot('mkB4.png');
})().catch(e => { console.error(e); process.exit(1); });
