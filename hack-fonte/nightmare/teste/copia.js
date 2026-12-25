// host liga o 2º jogador (recarga da sala), tira foto do motor; o convidado restaura num motor novo com câmera no P2.
// Os dois recebem os mesmos botões: o jogo continua igual nos dois?
const { fase, despeja } = require('./nav.js');
const { abre, K } = require('./base.js');
const HELD = 0x03000F98, PRESS = 0x03001EB8, NJOG = 0x030023AC, SAI = 0x03002438, SX = 0x020055E0, SY = 0x0200AEF0, OBJ = 0x03002790, LOCAL = 0x03002360;
const bits = (t) => (t || '').split('|').filter(Boolean).reduce((x, k) => x | K[k], 0);
(async () => {
  const A = await fase(); const m = A.ram(0);
  A.play([[300, ''], [12, 'R'], [10, ''], [5, 'U'], [200, '']]);
  for (let t = 0; t < 120; t++) A.step([t % 40 < 10 ? 'R|A' : 'R']);
  A.play([[30, '']]);
  const x = m.r16(OBJ + 0x48), y = m.r16(OBJ + 0x4A);
  m.w8(NJOG, 2); m.w16(SX, x); m.w16(SY, y); m.w8(0x02006170, 1); m.w8(0x0200af00, m.r8(0x02007d64)); m.w8(0x020069f0, m.r8(0x02007d64)); m.w8(SAI, 3);
  if (!process.env.DEPOIS) A.play([[120, '']]);
  const foto = A.s.snapshot();
  const B = await abre(1); B.s.restore(foto); const g = B.ram(0) || (B.s._ram = null, B.ram(0));
  if (!process.env.MESMO) g.w8(LOCAL, 1);
  const P = [A, B];
  if (process.env.DEPOIS) { A.play([[120, '']]); B.play([[120, '']]); }
  let ant = [0, 0], dif = 0, primeira = -1;
  const seq = process.env.LONGE ? ['R', 'R|A', 'R', 'R', 'R|A', 'R'] : ['R', 'R|A', 'R', 'L', 'B', '', 'R|A', 'L|A', 'D', 'R'];
  const Q = +(process.env.Q || 1500);
  for (let t = 0; t < Q; t++) {
    const k0 = process.env.LONGE ? (t < 200 ? 0 : bits(seq[((t / 37) | 0) % seq.length]) & ~K.R | K.L * (t % 200 < 100 ? 1 : 0)) : bits(seq[((t / 37) | 0) % seq.length]), k1 = bits(seq[((t / 23 + 3) | 0) % seq.length]);
    for (const W of P) { const r = W.ram(0); r.w16(HELD + 2, k1); r.w16(PRESS + 2, k1 & ~ant[1]); }
    ant[1] = k1;
    for (const W of P) W.s.runFrame([k0]);
    const ea = [m, g].map(r => { const v = []; for (let i = 0; i < 12; i++) v.push(r.r16(OBJ + i * 0x90 + 0x48), r.r16(OBJ + i * 0x90 + 0x4A)); return v.join(','); });
    if (ea[0] !== ea[1]) { dif++; if (primeira < 0) primeira = t; }
    if (t % 300 === 0) { A.shot('cA' + t + '.png'); B.shot('cB' + t + '.png'); }
  }
  console.log('quadros diferentes', dif, 'de', Q, 'primeira', primeira);
  const da = despeja(m), db = despeja(g);
  let n = 0; const lista = [];
  for (let a = 0; a < 0x8000; a += 4) if (da.i.readUInt32LE(a) !== db.i.readUInt32LE(a)) { n++; if (lista.length < 40) lista.push((0x03000000 + a).toString(16)); }
  console.log('palavras diferentes na IWRAM', n, lista.join(' '));
  n = 0; lista.length = 0;
  for (let a = 0; a < 0x40000; a += 4) if (da.e.readUInt32LE(a) !== db.e.readUInt32LE(a)) { n++; if (lista.length < 40) lista.push((0x02000000 + a).toString(16)); }
  console.log('palavras diferentes na EWRAM', n, lista.join(' '));
  { const l2 = []; for (let a = 0x2000; a < 0x5000; a += 2) if (da.i.readUInt16LE(a) !== db.i.readUInt16LE(a)) l2.push((0x03000000 + a).toString(16)); console.log('IWRAM 0x3002000-0x3005000 diferentes:', l2.join(' ')); }
  console.log('Kirbys A', [0, 1].map(i => m.r16(OBJ + i * 0x90 + 0x48)), 'B', [0, 1].map(i => g.r16(OBJ + i * 0x90 + 0x48)));
  A.shot('cAfim.png'); B.shot('cBfim.png');
})();
