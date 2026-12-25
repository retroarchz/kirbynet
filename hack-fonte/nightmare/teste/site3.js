// 3 aparelhos (N=3) ou 4: o A é o host, os outros entram um de cada vez; compara todos quadro a quadro do jogo; depois o
// do meio sai e os outros continuam
const { abre, K } = require('./base.js');
const { MENU1 } = require('./nav.js');
const KN = require('../../../nightmare.js');
const OBJ = 0x03002790, NJOG = 0x030023AC, LOCAL = 0x03002360;
const N = +(process.env.N || 3), ATRASO = +(process.env.ATRASO || 3);
const bits = (t) => (t || '').split('|').filter(Boolean).reduce((x, k) => x | K[k], 0);
const estado = (m) => { const v = []; for (let i = 0; i < 4; i++) v.push(m.r16(OBJ + i * 0x90 + 0x48), m.r16(OBJ + i * 0x90 + 0x4A)); v.push(m.r8(NJOG)); return v.join(','); };
(async () => {
  let tick = 0; const fila = [], ap = [];
  for (let i = 0; i < N; i++) {
    const W = await abre(1, []);
    W.play(MENU1); W.play([[300 + 50 * i, '']]);
    if (i === 0) W.play([[12, 'R'], [10, ''], [5, 'U'], [250, '']]);
    const a = { W, s: W.s, ativo: i < 2 };
    a.kn = KN.create({ motor: W.s, me: i, saveInicial: new Uint8Array(0), prio: () => [1, 8, 8, 8],
      novo: async (s0) => { const w = await abre(1, [s0]); a.mundo = w; return w.s; },
      send: (b) => { for (let j = 0; j < N; j++) if (j !== i) fila.push({ em: tick + ATRASO, para: j, b: b.slice() }); },
      aviso: (t) => console.log('tick', tick, 'aparelho', 'ABCD'[i], ':', t) });
    ap.push(a);
  }
  const fotos = ap.map(() => new Map());
  async function roda(teclas) {
    while (fila.length && fila[0].em <= tick) { const x = fila.shift(); if (ap[x.para].ativo) ap[x.para].kn.recv(x.b); }
    for (let i = 0; i < N; i++) {
      const a = ap[i];
      if (!a.ativo) { a.s.runFrame([0]); continue; }
      const r = a.kn.quadro(bits(teclas[i]));
      if (r === false) a.s.runFrame([bits(teclas[i])]);
      if (r === 'espera') continue;
      const m = a.kn.motor().ram(0);
      if (a.kn.modo() !== 'solo') fotos[i].set(m.r32(0x0203FF60), estado(m));
    }
    tick++; await new Promise((ok) => setImmediate(ok));
  }
  const SEQ = ['R', 'R|A', 'R', 'L', 'B', '', 'R|A', 'L|A', 'D', 'R', 'U', 'B'];
  const tecla = (t, i) => SEQ[((t / (23 + 6 * i) + 3 * i) | 0) % SEQ.length];
  for (let t = 0; t < 4000; t++) {
    if (t === 600) for (const a of ap) a.ativo = true;    // os outros chegam no Wi-Fi depois
    if (t === 2600 && N > 2) { ap[1].ativo = false; for (const a of ap) if (a !== ap[1]) a.kn.saiu(1); }   // o B sai
    await roda(ap.map((_, i) => t < 200 || i === 0 && t < 1200 ? '' : tecla(t, i)));
    if (t === 1500 || t === 3900) for (let i = 0; i < N; i++) if (ap[i].mundo || i === 0) (i === 0 ? ap[0].W : ap[i].mundo).shot('t' + 'ABCD'[i] + t + '.png');
  }
  console.log('modos', ap.map(a => a.kn.modo()), 'jogadores no host', ap[0].s.ram(0).r8(NJOG), 'meu Kirby', ap.map(a => a.kn.kirby()));
  for (let i = 1; i < N; i++) {
    let comuns = 0, dif = 0, prim = -1; const ult = Math.max(...fotos[i].keys());
    for (const [n, a] of fotos[0]) { const b = fotos[i].get(n); if (b === undefined || n >= ult) continue; comuns++; if (a !== b) { dif++; if (prim < 0) prim = n; } }
    console.log('host x', 'ABCD'[i], 'quadros comparados', comuns, 'diferentes', dif, prim >= 0 ? 'primeiro ' + prim + ' ' + fotos[0].get(prim) + ' x ' + fotos[i].get(prim) : '');
  }
  const md = ap.map(a => a.kn.medidas()); console.log('cópias', md[0].copias, 'desencontros', md.map(x => x.desencontros));
})().catch(e => { console.error(e); process.exit(1); });
