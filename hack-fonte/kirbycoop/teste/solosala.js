// Mapas diferentes no solo com os saves reais (Downloads/saves-kirby-teste): o A entra no espelho; o B fica na sala 801
// (o Kirby do A tem de sumir de lá e ir para a sala do A); depois o B também entra (os dois têm de se ver de novo).
const { abre } = require('./base.js');
const KC = require('../../../kirbycoop.js');
const K0 = 0x02020EE0, KSZ = 0x1A8, s32 = (m, a) => m.r32(a) | 0;
const SV = (process.env.SAVES || 'sandro,luan').split(',').map(n => new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + n + '.json').d, 'base64')));
const K = { R: 16, L: 32, U: 64, D: 128, A: 1, B: 2, '': 0 };
(async () => {
  const ap = [], kc = [], rede = [];
  let t = 0;
  for (let i = 0; i < 2; i++) {
    const W = await abre(1, [SV[i]]); ap.push(W);
    W.play([[400, '']]); W.play([[6, 'START']]);
    for (let n = 0; n < 14 && !KC.naFaseSolo(W.ram(0)); n++) { W.play([[200, '']]); W.play([[6, 'A']]); }
    W.play([[400, '']]);
    console.log('AB'[i], 'na fase:', KC.naFaseSolo(W.ram(0)), 'sala', W.ram(0) && W.ram(0).r16(K0 + 0x60), 'x', W.ram(0) && s32(W.ram(0), K0 + 0x40) >> 8);
    W.shot('salaini' + 'AB'[i] + '.png');
    kc.push(KC.createSolo({ m: W.ram(0), me: i, romWrite: (o, b) => W.s.romWrite(o, b), send: (b) => rede.push([t + 3, 1 - i, b]) }));
  }
  const entrou = [-1, -1];
  // anda até o espelho e aperta cima até mudar de sala (mesma busca do porta.js)
  const busca = (i) => {
    const m = ap[i].ram(0), x = s32(m, K0 + 0x40) >> 8, an = m.r16(K0 + 0xD4), ph = t % 90;
    return x < 288 ? 'R' : x > 330 ? 'L' : ph < 3 ? 'R' : ph >= 20 && ph < 22 ? 'U' : (ph >= 45 && ph < 47 && an === 33 ? 'B' : '');
  };
  const ve = (i) => { const m = ap[i].ram(0), o = ap[1 - i].ram(0), me = m.r16(K0 + 0x60), outro = o.r16(K0 + 0x60), vejo = m.r16(K0 + KSZ + 0x60);
    const d = Math.hypot((s32(o, K0 + 0x40) - s32(m, K0 + KSZ + 0x40)) / 256, (s32(o, K0 + 0x44) - s32(m, K0 + KSZ + 0x44)) / 256);
    return `${'AB'[i]} na ${me}, amigo de verdade na ${outro}, o Kirby dele aqui na ${vejo} (${d.toFixed(0)} px)`; };
  const Q = +(process.env.QUADROS || 9000);
  let fimB = -1, start = [0, 0];
  for (; t < Q; t++) {
    for (let i = 0; i < 2; i++) {
      const sala = ap[i].ram(0).r16(K0 + 0x60);
      if (t === 0) start[i] = sala;
      if (entrou[i] < 0 && t > 10 && sala !== start[i] && sala) { entrou[i] = t; console.log(`>> ${'AB'[i]} mudou de sala para ${sala} no t ${t}`); }
      let tec = '';
      if (i === 0) tec = entrou[0] < 0 ? busca(0) : (t % 120 < 60 ? 'R' : 'L');
      else if (entrou[0] >= 0 && t > entrou[0] + 600) tec = entrou[1] < 0 ? busca(1) : (t % 120 < 60 ? 'L' : 'R');
      for (let j = 0; j < rede.length;) { if (rede[j][1] === i && rede[j][0] <= t) kc[i].recv(rede.splice(j, 1)[0][2]); else j++; }
      kc[i].pre(); ap[i].step([tec]); kc[i].post(K[tec]);
    }
    if (entrou[0] >= 0 && (t - entrou[0] === 300 || t - entrou[0] === 590)) { console.log('t', t, '|', ve(0), '|', ve(1)); ap[0].shot('salaA1.png'); ap[1].shot('salaB1.png'); }
    if (entrou[1] >= 0 && (t - entrou[1] === 200 || t - entrou[1] === 500)) { console.log('t', t, '|', ve(0), '|', ve(1)); ap[0].shot('salaA2.png'); ap[1].shot('salaB2.png'); }
    if (entrou[1] >= 0 && t - entrou[1] > 520) break;
  }
  console.log('fim t', t, '|', ve(0), '|', ve(1));
  console.log('A', JSON.stringify(kc[0].medidas())); console.log('B', JSON.stringify(kc[1].medidas()));
  ap[0].shot('salaAf.png'); ap[1].shot('salaBf.png');
})().catch(e => { console.error(e); process.exit(1); });
