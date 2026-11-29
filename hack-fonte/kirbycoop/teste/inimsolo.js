// Os inimigos estão iguais nas duas telas? Dois solos na mesma sala; compara posição de cada inimigo (pelo molde) e
// confere que matar num aparelho mata no outro. QUEM bate: B (o A só observa) e depois o contrário.
const { abre } = require('./base.js');
const KC = require('../../../kirbycoop.js');
const K0 = 0x02020EE0, s32 = (m, a) => m.r32(a) | 0, K = { A: 1, B: 2, R: 16, L: 32, U: 64, D: 128, '': 0 };
const SEQ = ['R', 'R', '', 'L', 'R', 'A', 'R', 'L', '', 'R'];
const bichos = (m) => new Map([...KC.objs(m)].filter(([s, o]) => o.tipo <= 0x52 && o.hp > 0 && !(o.fl & 0x1000)).map(([s, o]) => [o.tpl, { x: s32(m, s + 0x40) >> 8, y: s32(m, s + 0x44) >> 8, hp: o.hp, tipo: o.tipo }]));
(async () => {
  const ap = [], kc = [], rede = [];
  let t = 0;
  for (let i = 0; i < 2; i++) {
    const W = await abre(1, process.env.SAVE ? [new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + process.env.SAVE + '.json').d, 'base64'))] : undefined); ap.push(W);
    for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { W.play([[e, '']]); W.play([[6, k]]); }
    W.play([[600 + i * 77, '']]);
    kc.push(KC.createSolo({ m: W.ram(0), me: i, romWrite: (o, b) => W.s.romWrite(o, b), send: (b) => rede.push([t + 3, 1 - i, b]) }));
  }
  // QUEM (0 = o que manda, 1 = o que copia) vai até o inimigo e ataca; o outro só olha
  const QUEM = +(process.env.QUEM || 1), dif = [], sumiu = new Map(); let antes = [new Set(), new Set()];
  for (t = 0; t < +(process.env.Q || 900); t++) {
    for (let i = 0; i < 2; i++) {
      const m = ap[i].ram(0), x = s32(m, K0 + 0x40) >> 8;
      let tec = '';
      if (i !== QUEM && t > 450) tec = t < 750 ? 'R' : '';
      if (i === QUEM) { const v = [...bichos(m).values()].sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0];
        if (!v) tec = t < 400 ? 'R' : ''; else { const d = v.x - x, cheio = m.r32(K0 + 8) & 0x80; tec = cheio ? (t % 20 < 4 ? 'D' : '') : Math.abs(d) > 45 ? (d > 0 ? 'R' : 'L') : (t % 90 < 60 ? 'B' : ''); } }
      for (let j = 0; j < rede.length;) { if (rede[j][1] === i && rede[j][0] <= t) kc[i].recv(rede.splice(j, 1)[0][2]); else j++; }
      kc[i].pre(); ap[i].step([tec]); kc[i].post(K[tec]);
    }
    const a = bichos(ap[0].ram(0)), b = bichos(ap[1].ram(0));
    for (const [tpl, o] of a) if (b.has(tpl)) dif.push(Math.hypot(o.x - b.get(tpl).x, o.y - b.get(tpl).y));
    [a, b].forEach((m, i) => { for (const tpl of antes[i]) if (!m.has(tpl)) { const k = tpl.toString(16).slice(-4) + ' em ' + 'AB'[i]; if (!sumiu.has(k)) sumiu.set(k, t); } antes[i] = new Set(m.keys()); });
  }
  dif.sort((a, b) => a - b);
  console.log('quem só olhava chegou em x', s32(ap[1 - QUEM].ram(0), K0 + 0x40) >> 8, '| moldes vivos lá que o outro matou:', [...bichos(ap[1 - QUEM].ram(0)).keys()].map(k => k.toString(16).slice(-4)).filter(k => [...sumiu.keys()].some(s => s.startsWith(k + ' em ' + 'AB'[QUEM]))).join(' ') || 'nenhum');
  console.log('QUEM ataca:', 'AB'[QUEM], '| inimigos que sumiram (quadro):', [...sumiu].map(([k, q]) => k + ' ' + q).join(', ') || 'nenhum');
  console.log('posição nas duas telas (px): mediana', (dif[dif.length >> 1] || 0).toFixed(0), 'máx', (dif[dif.length - 1] || 0).toFixed(0));
  console.log('vivos no fim: A', bichos(ap[0].ram(0)).size, 'B', bichos(ap[1].ram(0)).size);
  ap[0].shot('inimA.png'); ap[1].shot('inimB.png');
})().catch(e => { console.error(e); process.exit(1); });
