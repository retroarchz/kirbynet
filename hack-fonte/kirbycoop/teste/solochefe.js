// Chefe no solo (createSolo): o 1º Waddle Dee da sala 803 vira chefe (como no chefe.js). Os dois batem; compara a vida e
// a posição nas duas telas. B liga a conexão no quadro CHEGA (chega com a luta andando).
const { abre } = require('./base.js');
const KC = require('../../../kirbycoop.js');
const K0 = 0x02020EE0, s32 = (m, a) => m.r32(a) | 0;
const K = { A: 1, B: 2, SELECT: 4, R: 16, L: 32, U: 64, D: 128, '': 0 };
const CHEFE = +(process.env.CHEFE || 0x38), Q = +(process.env.Q || 3000), CHEGA = +(process.env.CHEGA || 0);
function chefe(m) {
  for (const [s, ob] of KC.objs(m)) if (ob.tipo === CHEFE) return { x: s32(m, s + 0x40) >> 8, y: s32(m, s + 0x44) >> 8, hp: ob.hp, apagado: !!(ob.fl & 0x1000) };
  return null;
}
(async () => {
  const ap = [], kc = [], rede = [];
  let t = 0;
  const ret = new Uint8Array(8), dv = new DataView(ret.buffer);
  dv.setInt16(0, -300, true); dv.setInt16(2, -120, true); dv.setUint16(4, 400, true); dv.setUint16(6, 200, true);
  for (let i = 0; i < 2; i++) {
    const W = await abre(1); ap.push(W);
    W.s.romWrite(0x88B4DCC - 0x08000000 + 0xC, new Uint8Array([CHEFE])); W.s.romWrite(0x88B4DCC - 0x08000000 + 0x1A, ret);
    for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { W.play([[e, '']]); W.play([[6, k]]); }
    W.play([[600, '']]);
    kc.push(KC.createSolo({ m: W.ram(0), me: i, romWrite: (o, b) => W.s.romWrite(o, b), send: (b) => rede.push([t + 3, 1 - i, b]) }));
  }
  const dist = [], difHp = [];
  for (t = 0; t < Q; t++) {
    for (let i = 0; i < 2; i++) {
      const m = ap[i].ram(0), c = chefe(m), x = s32(m, K0 + 0x40) >> 8;
      let tec = 'R';
      if (c) { const dx = c.x - x; tec = Math.abs(dx) > 30 ? (dx > 0 ? 'R' : 'L') : (t % 24 < 6 ? (dx > 0 ? 'R' : 'L') : 'B'); }
      if (i === 1 && t < CHEGA) tec = '';
      for (let j = 0; j < rede.length;) { if (rede[j][1] === i && rede[j][0] <= t) { const b = rede.splice(j, 1)[0][2]; if (t >= CHEGA) kc[i].recv(b); } else j++; }
      kc[i].pre(); ap[i].step([tec]); kc[i].post(K[tec]);
    }
    const a = chefe(ap[0].ram(0)), b = chefe(ap[1].ram(0));
    if (a && b && t > CHEGA + 120) { dist.push(Math.hypot(a.x - b.x, a.y - b.y)); difHp.push(Math.abs(a.hp - b.hp)); }
    if (t % 300 === 0) console.log('t', t, '| A', a ? `x${a.x} vida ${a.hp}` : 'sem chefe', '| B', b ? `x${b.x} vida ${b.hp}` : 'sem chefe');
  }
  dist.sort((p, q) => p - q); difHp.sort((p, q) => p - q);
  if (dist.length) console.log('chefe nas duas telas (px): mediana', dist[dist.length >> 1].toFixed(1), '90%', dist[dist.length * .9 | 0].toFixed(1), '| diferença de vida: mediana', difHp[difHp.length >> 1], '90%', difHp[difHp.length * .9 | 0], 'amostras', dist.length);
  const fa = chefe(ap[0].ram(0)), fb = chefe(ap[1].ram(0));
  console.log('fim: A', JSON.stringify(fa), 'B', JSON.stringify(fb));
  console.log('A', JSON.stringify(kc[0].medidas())); console.log('B', JSON.stringify(kc[1].medidas()));
  ap[0].shot('solochefeA.png'); ap[1].shot('solochefeB.png');
})().catch(e => { console.error(e); process.exit(1); });
