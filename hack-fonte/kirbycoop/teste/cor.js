// A cor (tinta) do amigo aparece na minha tela? A escolhe a tinta TINTA (código igual ao do jogo: 0x0203ADE0).
const { abre } = require('./base.js');
const KC = require('../../../kirbycoop.js');
const K = { R: 16, '': 0 }, TINTA = +(process.env.TINTA || 5), K0 = 0x02020EE0, KSZ = 0x1A8;
(async () => {
  const ap = [], kc = [], rede = [];
  let t = 0, manda = true;
  for (let i = 0; i < 2; i++) {
    const W = await abre(1); ap.push(W);
    const passo = (k) => { const m = W.ram(0); if (m && i === 0) m.w16(0x0203ADE0, TINTA); W.step([k]); };
    for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { for (let j = 0; j < e; j++) passo(''); for (let j = 0; j < 6; j++) passo(k); }
    for (let j = 0; j < 600; j++) passo('');
    kc.push(KC.createSolo({ m: W.ram(0), me: i, romWrite: (o, b) => W.s.romWrite(o, b), send: (b) => { if (manda || i) rede.push([t + 3, 1 - i, b]); } }));
  }
  const roda = (n, ta) => { for (let f = 0; f < n; f++, t++) for (let i = 0; i < 2; i++) { const tec = i ? '' : ta(f);
    for (let j = 0; j < rede.length;) { if (rede[j][1] === i && rede[j][0] <= t) kc[i].recv(rede.splice(j, 1)[0][2]); else j++; }
    kc[i].pre(); ap[i].step([tec]); kc[i].post(K[tec]); } };
  const v = (r) => { const a = ap[0].ram(0), b = ap[1].ram(0); console.log(r, '| A: minha cor', a.r8(K0 + 0xDF), '| B: cor do Kirby do amigo', b.r8(K0 + KSZ + 0xDF), 'tinta', b.r8(0x0203AD1D)); };
  roda(150, (f) => (f < 60 ? 'R' : '')); v('junto'); ap[0].shot('corA.png'); ap[1].shot('corB.png');
  manda = false; roda(300, () => ''); v('A saiu'); ap[1].shot('corB2.png');
})().catch(e => { console.error(e); process.exit(1); });
