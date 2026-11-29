// kirbycoop.createSolo como no site: 2 jogos solo independentes ligados por uma rede com ATRASO quadros.
// CENA: anda (padrão) | some (A para de mandar no quadro 600: o computador de B tem de reassumir)
const { abre } = require('./base.js');
const KC = require('../../../kirbycoop.js'), E = require('../entra.json');
const K0 = 0x02020EE0, KSZ = 0x1A8, s32 = (m, a) => m.r32(a) | 0;
const ATRASO = +(process.env.ATRASO || 3), CENA = process.env.CENA || 'anda', Q = +(process.env.QUADROS || 1500);
const K = { R: 16, L: 32, U: 64, D: 128, A: 1, B: 2, '': 0 };
const SEQ = ['R', 'R', 'B', 'L', 'A', 'R', 'B', 'L', 'U', '', 'D', 'A'];
(async () => {
  const ap = [], kc = [], rede = [];
  let t = 0;
  for (let i = 0; i < 2; i++) {
    const W = await abre(1); ap.push(W);
    for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { W.play([[e, '']]); W.play([[6, k]]); }
    W.play([[600 + i * 137, '']]);
    kc.push(KC.createSolo({ m: W.ram(0), me: i, romWrite: (o, b) => W.s.romWrite(o, b), send: (b) => { if (!(CENA === 'some' && i === 0 && t > 600)) rede.push([t + ATRASO, 1 - i, b]); } }));
  }
  const salas = (i) => { const m = ap[i].ram(0); return [0, 1, 2, 3].map(k => m.r16(K0 + k * KSZ + 0x60)).join('/'); };
  const erro = [];
  for (t = 0; t < Q; t++) {
    for (let i = 0; i < 2; i++) {
      const tec = SEQ[((t / (i ? 29 : 37)) | 0) % SEQ.length];
      for (let j = 0; j < rede.length;) { if (rede[j][1] === i && rede[j][0] <= t) kc[i].recv(rede.splice(j, 1)[0][2]); else j++; }
      kc[i].pre(); ap[i].step([tec]); kc[i].post(K[tec]);
    }
    if (t > 60) { const a = ap[0].ram(0), b = ap[1].ram(0); if (a.r16(K0 + 0x60) === b.r16(K0 + KSZ + 0x60)) erro.push(Math.hypot((s32(a, K0 + 0x40) - s32(b, K0 + KSZ + 0x40)) / 256, (s32(a, K0 + 0x44) - s32(b, K0 + KSZ + 0x44)) / 256)); }
    if (t % 300 === 299) console.log('t', t, '| salas A', salas(0), '| B', salas(1), '| REMOTO de B[1]', ap[1].ram(0).r32(E.remoto + 4).toString(16));
  }
  erro.sort((a, b) => a - b);
  console.log('B vendo A (px): mediana', erro[erro.length >> 1].toFixed(1), '90%', erro[erro.length * .9 | 0].toFixed(1), 'amostras', erro.length);
  console.log('A', JSON.stringify(kc[0].medidas())); console.log('B', JSON.stringify(kc[1].medidas()));
  ap[0].shot('solomodA.png'); ap[1].shot('solomodB.png');
})().catch(e => { console.error(e); process.exit(1); });
