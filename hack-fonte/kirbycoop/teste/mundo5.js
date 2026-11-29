// UM MUNDO SÓ, passo 4 (como o mundo2, mas sincronizado por quadro do jogo): o convidado assume o Kirby 1 com a PRÓPRIA câmera e o mundo continua o mesmo nos dois?
// Os dois motores recebem os mesmos botões do controle (os do host, para o Kirby 0) e REMOTO[1] = botões do convidado.
// Diferença entre eles: só gLocalPlayerId (0 no host, 1 no convidado). HUMANOS=1 não mexe em gNumHumanPlayers.
const { abre } = require('./base.js');
const E = require('../entra.json'), CABO = require('../cabo.json');
const K0 = 0x02020EE0, KSZ = 0x1A8, NH = 0x0203AD30, LOCAL = 0x0203AD3C, s32 = (m, a) => m.r32(a) | 0;
const w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
const salasA = new Set();
const B_ = { A: 1, B: 2, R: 16, L: 32, U: 64, D: 128, '': 0 };
const MP = process.env.MP === '1', D10 = 0x0203AD10, TEC = 0x020382D8;   // modo multiplayer do jogo: botões de cada um na tabela do cabo
const HUM = +(process.env.HUMANOS || 2), Q = +(process.env.Q || 3600);
const SEQ = ['R', 'R', 'B', 'L', 'A', 'R', 'B', 'L', 'U', '', 'D', 'A'];
const KC = require('../../../kirbycoop.js');
const mundo = (m) => JSON.stringify([m.r32(0x030068D8), [0, 1, 2, 3].map(i => { const k = K0 + i * KSZ; return [m.r16(k + 0x60), s32(m, k + 0x40), s32(m, k + 0x44), m.r16(k + 0x100), m.r8(k + 0x103)]; }),
  [...KC.objs(m)].map(([s, o]) => [o.tpl, o.hp, s32(m, s + 0x40)]).sort((a, b) => a[0] - b[0])]);
(async () => {
  const SV = process.env.SAVE ? [new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + process.env.SAVE + '.json').d, 'base64'))] : undefined;
  const A = await abre(1, SV), B = await abre(1, SV);   // o convidado abre um motor novo com o save do host
  const FAN = require('../fantasma.json');
  for (const W of [A, B]) for (const [off, b] of [...CABO.patches, ...E.patches]) W.s.romWrite(off, new Uint8Array(b));
  for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { A.play([[e, '']]); A.play([[6, k]]); }
  A.play([[600, '']]);
  B.play([[300, '']]);
  B.s.restore(A.s.snapshot());                     // o convidado recebe o mundo do host
  const ms = [A.ram(0), B.ram(0)];
  for (const m of ms) { m.w8(NH, HUM); w32(m, E.remoto + 4, 0x80000000); }
  if (process.env.SEMLOCAL !== '1') ms[1].w8(LOCAL, 1);
  if (MP) for (const m of ms) w32(m, D10, (m.r32(D10) | 2) >>> 0);
  // a tela (fundo e câmera) segue o jogador guardado na tarefa de fundo (gUnk_02023354, criada com gLocalPlayerId)
  { const m = ms[1], tar = m.r32(0x02023354), fl = m.r16(tar + 0x12), off = m.r16(tar + 6), st = fl & 0x10 ? 0x02000000 + off * 4 : 0x03000000 + off;
    if (process.env.SEMTELA !== '1') { m.w8(st, 1); } }
  let primeira = -1, salasB = new Set(); const demora = [0, 0];
  for (let t = 0; t < Q; t++) {
    let host = process.env.SALAS ? (t < 900 ? '' : SEQ[((t / 41) | 0) % SEQ.length]) : SEQ[((t / 41) | 0) % SEQ.length];
    let conv = SEQ[((t / 29) | 0) % SEQ.length];
    if (process.env.SOLTO && t >= 900) {   // os dois jogando ao acaso (sorteio do teste, fora do jogo): andam, pulam, atacam, entram em portas
      const sorte = (n) => ['R', 'R', 'R', 'R', 'L', 'L', 'A', 'A', 'B', 'U', 'U', 'D', ''][(Math.imul((n ^ (n >>> 7)) + 0x9E37, 2654435761) >>> 9) % 13];
      host = sorte((t / 23 | 0) + +process.env.SOLTO * 1000); conv = sorte((t / 31 | 0) + +process.env.SOLTO * 7777); }
    if (process.env.SALAS && t < 900) {   // o convidado procura o espelho da sala 801 sozinho (o host fica parado)
      const m = ms[0], k = K0 + KSZ, x = s32(m, k + 0x40) >> 8, an = m.r16(k + 0xD4), ph = t % 90;
      conv = m.r16(k + 0x60) !== 801 ? 'R' : x < 288 ? 'R' : x > 330 ? 'L' : ph < 3 ? 'R' : ph >= 20 && ph < 22 ? 'U' : (ph >= 45 && ph < 47 && an === 33 ? 'B' : '');
    }
    for (const [i, W] of [A, B].entries()) { const m = ms[i], alvo = m.r32(0x0203AD40) + 1; let n = 0;   // 1 quadro DO JOGO
      while (m.r32(0x0203AD40) < alvo) { w32(m, E.remoto, (0x80000000 | B_[host]) >>> 0); w32(m, E.remoto + 4, (0x80000000 | B_[conv]) >>> 0); if (MP) { m.w16(TEC, B_[host]); m.w16(TEC + 2, B_[conv]); } W.step([host]); if (++n > 600) throw new Error('aparelho ' + i + ' parou'); }
      demora[i] += n - 1; }
    salasB.add(ms[1].r16(K0 + KSZ + 0x60)); salasA.add(ms[0].r16(K0 + 0x60));
    if (process.env.CAT) {   // o que diverge: sorteios, os 2 Kirbys humanos, os 2 do computador, inimigos
      const a = JSON.parse(mundo(ms[0])), b = JSON.parse(mundo(ms[1])), g = globalThis.cat || (globalThis.cat = {});
      const ver = (n, x, y) => { if (JSON.stringify(x) !== JSON.stringify(y)) { const c = g[n] || (g[n] = { primeiro: t, quadros: 0 }); c.quadros++; } };
      ver('sorteios', a[0], b[0]); ver('host', a[1][0], b[1][0]); ver('convidado', a[1][1], b[1][1]); ver('computador', [a[1][2], a[1][3]], [b[1][2], b[1][3]]); ver('inimigos', a[2], b[2]);
      if (t === Q - 1) console.log('divergências:', JSON.stringify(g));
    }
    if (primeira < 0 && mundo(ms[0]) !== mundo(ms[1])) primeira = t;
    if (t === 200 || t === Q - 1 || (process.env.SALAS && t === 880)) { A.shot('m2A' + (t === 200 ? 1 : t === 880 ? 3 : 2) + '.png'); B.shot('m2B' + (t === 200 ? 1 : t === 880 ? 3 : 2) + '.png'); }
    if (primeira >= 0 && t === primeira) { const a = JSON.parse(mundo(ms[0])), b = JSON.parse(mundo(ms[1])); console.log('D10', ms[0].r32(D10).toString(16), '| 1a diferença no quadro', t, '\n rng', a[0], b[0], '\n kirbys A', JSON.stringify(a[1]), '\n kirbys B', JSON.stringify(b[1]), '\n objetos A', a[2].length, 'B', b[2].length); }
  }
  console.log('quadros de vídeo a mais (carregando)', demora, globalThis.cat ? '' : '');
  console.log('HUMANOS', HUM, '| mundo (RNG, 4 Kirbys, inimigos):', primeira < 0 ? 'IGUAL nos dois os ' + Q + ' quadros' : 'diferente a partir do quadro ' + primeira);
  console.log('salas do host:', [...salasA].join(','));
  console.log('salas por onde o convidado passou:', [...salasB].join(','), '| fim: host na', ms[0].r16(K0 + 0x60), 'convidado na', ms[0].r16(K0 + KSZ + 0x60), '| travou?', ms[1].r16(K0 + 0x60) === 0);
})().catch(e => { console.error(e); process.exit(1); });
