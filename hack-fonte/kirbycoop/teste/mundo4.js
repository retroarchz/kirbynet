// UM MUNDO SÓ, passo 3: os dois motores INICIAM a fase com 2 jogadores (desvio do junto.py), sem converter nada.
// Mesmos botões nos dois; só muda qual Kirby cada um mostra. O mundo continua igual com eles em áreas diferentes?
const { abre } = require('./base.js');
const E = require('../entra.json'), CABO = require('../cabo.json'), J = require('../junto.json');
const KC = require('../../../kirbycoop.js');
const K0 = 0x02020EE0, KSZ = 0x1A8, s32 = (m, a) => m.r32(a) | 0;
const w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
const B_ = { A: 1, B: 2, R: 16, L: 32, U: 64, D: 128, '': 0 };
const SEQ = ['R', 'R', 'B', 'L', 'A', 'R', 'B', 'L', 'U', '', 'D', 'A'];
const Q = +(process.env.Q || 3600), SAVE = process.env.SAVE || 'sandro';
const mundo = (m) => [m.r32(0x030068D8), [0, 1, 2, 3].map(i => { const k = K0 + i * KSZ; return [m.r16(k + 0x60), s32(m, k + 0x40), s32(m, k + 0x44), m.r16(k + 0x100), m.r8(k + 0x103)]; }),
  [...KC.objs(m)].map(([s, o]) => [o.tpl, o.hp, s32(m, s + 0x40)]).sort((a, b) => a[0] - b[0] || a[2] - b[2])];
(async () => {
  const SV = [new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + SAVE + '.json').d, 'base64'))];
  const W = [await abre(1, SV), await abre(1, SV)];
  for (const w of W) for (const [off, b] of [...CABO.patches, ...E.patches, ...J.patches]) w.s.romWrite(off, new Uint8Array(b));
  const ms = W.map(w => w.ram(0));
  const passo = (k, host, conv) => W.forEach((w, i) => { const m = ms[i]; w32(m, J.caixa, (0x80000000 | i) >>> 0);
    w32(m, E.remoto, host === null ? 0 : (0x80000000 | B_[host]) >>> 0); w32(m, E.remoto + 4, (0x80000000 | B_[conv]) >>> 0);
    if (globalThis.mp) { m.w16(0x020382D8, B_[host || '']); m.w16(0x020382DA, B_[conv]); } w.step([k]); });
  globalThis.mp = true;
for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { for (let i = 0; i < e; i++) passo('', null, ''); for (let i = 0; i < 6; i++) passo(k, null, ''); }
  for (let i = 0; i < 600; i++) passo('', '', '');
  console.log('na fase:', ms.map(m => KC.naFase(m)), '| humanos', ms.map(m => m.r8(0x0203AD30)), 'local', ms.map(m => m.r8(0x0203AD3C)), 'salas', [0, 1].map(i => ms[0].r16(K0 + i * KSZ + 0x60)));
  console.log('D10', ms.map(m => m.r32(0x0203AD10).toString(16)), 'multi', ms.map(m => m.r8(0x03002558)));
  
  W[0].shot('m4A0.png'); W[1].shot('m4B0.png');
  // cada aparelho avança 1 quadro DO JOGO por vez (contador 0x0203AD40); os botões são do quadro do jogo, não do vídeo
  const FR = 0x0203AD40, g = {}, salas = [new Set(), new Set()], demora = [0, 0]; let separados = 0;
  const quadro = (i, host, conv) => { const m = ms[i], alvo = m.r32(FR) + 1; let n = 0;
    while (m.r32(FR) < alvo) { w32(m, J.caixa, (0x80000000 | i) >>> 0); w32(m, E.remoto, (0x80000000 | B_[host]) >>> 0); w32(m, E.remoto + 4, (0x80000000 | B_[conv]) >>> 0);
      m.w16(0x020382D8, B_[host]); m.w16(0x020382DA, B_[conv]); W[i].step(['']); if (++n > 600) throw new Error('aparelho ' + i + ' parou'); }
    demora[i] += n - 1; };
  console.log('quadro do jogo no começo', ms.map(m => m.r32(FR)));
  for (let t = 0; t < Q; t++) {
    const host = t < 900 ? '' : SEQ[((t / 41) | 0) % SEQ.length];
    let conv = SEQ[((t / 29) | 0) % SEQ.length];
    if (t < 900) {   // o convidado procura o espelho da sala 801 sozinho (o host fica parado)
      const m = ms[0], k = K0 + KSZ, x = s32(m, k + 0x40) >> 8, an = m.r16(k + 0xD4), ph = t % 90;
      conv = m.r16(k + 0x60) !== 801 ? 'R' : x < 288 ? 'R' : x > 330 ? 'L' : ph < 3 ? 'R' : ph >= 20 && ph < 22 ? 'U' : (ph >= 45 && ph < 47 && an === 33 ? 'B' : '');
    }
    quadro(0, host, conv); quadro(1, host, conv);
    const a = mundo(ms[0]), b = mundo(ms[1]);
    const ver = (n, x, y) => { if (JSON.stringify(x) !== JSON.stringify(y)) { const c = g[n] || (g[n] = { primeiro: t, quadros: 0 }); c.quadros++; } };
    ver('sorteios', a[0], b[0]); ver('host', a[1][0], b[1][0]); ver('convidado', a[1][1], b[1][1]); ver('computador', [a[1][2], a[1][3]], [b[1][2], b[1][3]]); ver('inimigos', a[2], b[2]);
    salas[0].add(a[1][0][0]); salas[1].add(a[1][1][0]); if (a[1][0][0] !== a[1][1][0]) separados++;
    if (t === 880 || t === Q - 1) { const n = t === 880 ? 1 : 2; W[0].shot('m4A' + n + '.png'); W[1].shot('m4B' + n + '.png'); }
  }
  console.log('salas do host', [...salas[0]].join(','), '| salas do convidado', [...salas[1]].join(','), '| quadros em salas diferentes', separados, 'de', Q);
  console.log('quadros de vídeo a mais (carregando)', demora);
  console.log('divergências:', Object.keys(g).length ? JSON.stringify(g) : 'NENHUMA');
})().catch(e => { console.error(e); process.exit(1); });
