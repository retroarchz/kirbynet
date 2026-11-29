// Referência: no multiplayer ORIGINAL (2 GBAs no cabo do emulador), os dois consoles têm o mesmo mundo quando os jogadores
// estão em salas diferentes? (saves reais na sala 801: o P1 entra no espelho, o P2 fica)
const { abre } = require('./base.js');
const KC = require('../../../kirbycoop.js');
const K0 = 0x02020EE0, KSZ = 0x1A8, s32 = (m, a) => m.r32(a) | 0;
const SV = ['sandro', 'sandro'].map(n => new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + n + '.json').d, 'base64')));
const NAV = [[400], [6, 'START'], [200], [6, 'A'], [200], [6, 'A'], [300], [6, 'A'], [100], [6, 'D'], [40], [6, 'A'], [300], [6, 'A'], [400], [6, 'A']];
(async () => {
  const W = await abre(2, SV);
  for (const p of NAV) for (let i = 0; i < p[0]; i++) W.step(p.length > 1 ? [p[1], p[1]] : []);
  let n = 0;
  while (!KC.naFase(W.ram(0))) { W.step([]); if (++n > 6000) throw new Error('sem fase'); }
  const g = {}, salas = new Set();
  const ver = (nome, t, x, y) => { if (JSON.stringify(x) !== JSON.stringify(y)) { const c = g[nome] || (g[nome] = { primeiro: t, quadros: 0 }); c.quadros++; } };
  // compara no mesmo quadro de JOGO (cada GBA tem o seu contador D)
  const fotos = [new Map(), new Map()];
  for (let t = 0; t < 2400; t++) {
    const m0 = W.ram(0), x = s32(m0, K0 + 0x40) >> 8, an = m0.r16(K0 + 0xD4), ph = t % 90, sala = m0.r16(K0 + 0x60);
    const p1 = sala !== 801 ? (t % 120 < 60 ? 'R' : 'L') : x < 288 ? 'R' : x > 330 ? 'L' : ph < 3 ? 'R' : ph >= 20 && ph < 22 ? 'U' : (ph >= 45 && ph < 47 && an === 33 ? 'B' : '');
    W.step([p1, t % 200 < 40 ? 'L' : '']);
    for (let i = 0; i < 2; i++) {
      const m = W.ram(i);
      fotos[i].set(m.r32(0x020382D0), [m.r32(0x030068D8), [0, 1, 2, 3].map(k => [m.r16(K0 + k * KSZ + 0x60), s32(m, K0 + k * KSZ + 0x40), s32(m, K0 + k * KSZ + 0x44)])]);
    }
    salas.add(m0.r16(K0 + 0x60) + '/' + m0.r16(K0 + KSZ + 0x60));
  }
  let comuns = 0;
  for (const [q, a] of fotos[0]) { const b = fotos[1].get(q); if (!b) continue; comuns++; ver('sorteios', q, a[0], b[0]); ver('jogadores', q, [a[1][0], a[1][1]], [b[1][0], b[1][1]]); ver('computador', q, [a[1][2], a[1][3]], [b[1][2], b[1][3]]); }
  console.log('salas P1/P2 vistas:', [...salas].join(' '), '| quadros de jogo comparados:', comuns);
  console.log('divergências entre os dois consoles:', Object.keys(g).length ? JSON.stringify(g) : 'NENHUMA');
  console.log('erro de cabo?', !!(W.ram(0).r16(0x020382D4) & 0x8000), '| multi', W.ram(0).r8(0x03002558), 'D10', W.ram(0).r32(0x0203AD10).toString(16), W.ram(1).r32(0x0203AD10).toString(16), '| local', W.ram(0).r8(0x0203AD3C), W.ram(1).r8(0x0203AD3C), 'humanos', W.ram(0).r8(0x0203AD30));
})().catch(e => { console.error(e); process.exit(1); });
