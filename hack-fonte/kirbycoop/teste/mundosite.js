// O módulo do site (kirbymundo.js) com 2 "aparelhos": cada um no seu jogo solo, saves diferentes, mensagens com atraso.
// O B entra no mundo do A, vai para outra área, e no fim o A "perde" o B: os dois voltam ao normal.
const fs = require('fs');
const { abre, K } = require('./base.js');
const KM = require('../../../kirbymundo.js');
const K0 = 0x02020EE0, KSZ = 0x1A8, s32 = (m, a) => m.r32(a) | 0;
const ATRASO = +(process.env.ATRASO || 2);
const save = (n) => new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + n + '.json').d, 'base64'));
const bits = (t) => (t || '').split('|').filter(Boolean).reduce((x, k) => x | K[k], 0);
const estado = (m) => JSON.stringify([0, 1, 2, 3].map(i => { const k = K0 + i * KSZ; return [m.r16(k + 0x60), s32(m, k + 0x40), s32(m, k + 0x44), m.r8(k + 0x103)]; }));
(async () => {
  const nomes = (process.env.SAVES || 'sandro,sandro').split(',');
  let tick = 0; const fila = [];
  const ap = [];
  for (let i = 0; i < 2; i++) {
    const sv = save(nomes[i]), W = await abre(1, [sv]), s = W.s;
    const a = { W, s, sv, avisos: [] };
    for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { W.play([[e, '']]); W.play([[6, k]]); }
    W.play([[600 + i * 77, '']]);
    a.km = KM.create({ motor: s, me: i, saveInicial: sv, prio: () => [1, 8], novo: async (s0) => { const w = await abre(1, [s0]); a.mundo = w; return w.s; },
      send: (b) => fila.push({ em: tick + ATRASO, para: 1 - i, b: b.slice() }), aviso: (t) => { a.avisos.push(t); console.log('tick', tick, 'aparelho', 'AB'[i], ':', t); } });
    ap.push(a);
  }
  const antesB = Buffer.from(ap[1].s.save(0));
  const fotos = [new Map(), new Map()], salas = [new Set(), new Set()];
  let perguntas = 0, esperas = 0, separados = 0, entrou = -1, desencontros = 0, copias = 0;
  async function roda(teclas) {
    while (fila.length && fila[0].em <= tick) { const x = fila.shift(); ap[x.para].km.recv(x.b); }
    for (let i = 0; i < 2; i++) {
      const a = ap[i], r = a.km.quadro(bits(teclas[i]));
      if (r === false) a.s.runFrame([bits(teclas[i])]);
      if (r === 'espera') { if (i === 1) esperas++; continue; }
      const s = a.km.motor(), m = s.ram(0);
      if (a.km.modo() !== 'solo') fotos[i].set(m.r32(0x0203F9E0), estado(m));
    }
    tick++;
    await new Promise((ok) => setImmediate(ok));
  }
  const motorB = () => ap[1].km.motor();
  if (process.env.LONGE) {   // o A vai sozinho para outra área (espelho da sala 801) ANTES do B entrar
    const m = ap[0].s.ram(0);
    for (let t = 0; t < 2400 && !(m.r16(K0 + 0x60) !== 801 && t > 60); t++) {
      const x = s32(m, K0 + 0x40) >> 8, an = m.r16(K0 + 0xD4), ph = t % 90;
      const k = x < 288 ? 'R' : x > 330 ? 'L' : ph < 3 ? 'R' : ph >= 20 && ph < 22 ? 'U' : (ph >= 45 && ph < 47 && an === 33 ? 'B' : '');
      ap[0].s.runFrame([bits(k)]);
    }
    for (let t = 0; t < 400; t++) ap[0].s.runFrame([t < +process.env.LONGE ? bits('R') : 0]);
    console.log('antes de entrar, salas dos 4 Kirbys no A:', [0, 1, 2, 3].map(i => m.r16(K0 + i * KSZ + 0x60) + ' (' + (s32(m, K0 + i * KSZ + 0x40) >> 8) + ',' + (s32(m, K0 + i * KSZ + 0x44) >> 8) + ')').join('  '));
  }
  for (let t = 0; t < 2000 && ap[1].km.modo() !== 'convidado'; t++) { await roda(['', '']); await new Promise((ok) => setTimeout(ok, 2)); }
  console.log('modos:', ap.map(a => a.km.modo()));
  if (process.env.LONGE) {
    for (let t = 0; t < 900 && ap[1].km.modo() !== 'convidado'; t++) await roda(['', '']);
    for (let t = 0; t < +(process.env.DEPOIS || 120); t++) await roda(['', '']);
    { const g = motorB().ram(0); console.log('LOCAL', g.r8(0x0203AD3C), 'tela', g.r8(0x0203AD3C), 'cor dos kirbys', [0, 1].map(i => g.r8(K0 + i * KSZ + 0xDF)), 'fila de chamadas', g.r8(require('../../../kirbycoop.js').patches.chamadas), 'humanos', g.r8(0x0203AD30)); }
    const m = motorB().ram(0);
    console.log('logo depois de entrar:', [0, 1].map(i => m.r16(K0 + i * KSZ + 0x60) + ' (' + (s32(m, K0 + i * KSZ + 0x40) >> 8) + ',' + (s32(m, K0 + i * KSZ + 0x44) >> 8) + ')').join('  convidado '));
    ap[0].W.shot('msA.png'); ap[1].mundo.shot('msB.png');
    for (let t = 0; t < 200; t++) await roda(['', t < 100 ? 'R' : '']);
    console.log('depois de andar:', [0, 1].map(i => s32(motorB().ram(0), K0 + i * KSZ + 0x40) >> 8));
    process.exit(0);
  }
  if (ap[1].km.modo() !== 'convidado') throw new Error('não entrou');
  const SEQ = ['R', 'R', 'B', 'L', 'A', 'R', 'B', 'L', 'U', '', 'D', 'A'];
  const Q = +(process.env.Q || 3600);
  for (let t = 0; t < Q; t++) {
    const m = motorB().ram(0), k = K0 + KSZ, x = s32(m, k + 0x40) >> 8, an = m.r16(k + 0xD4), ph = t % 90;
    let b = m.r16(k + 0x60) !== 801 ? (t < 1200 ? 'R' : SEQ[((t / 29) | 0) % SEQ.length]) : x < 288 ? 'R' : x > 330 ? 'L' : ph < 3 ? 'R' : ph >= 20 && ph < 22 ? 'U' : (ph >= 45 && ph < 47 && an === 33 ? 'B' : '');
    const a = t < 1500 ? '' : SEQ[((t / 41) | 0) % SEQ.length];
    await roda([a, b]);
    const ha = ap[0].s.ram(0); salas[0].add(ha.r16(K0 + 0x60)); salas[1].add(motorB().ram(0).r16(K0 + KSZ + 0x60));
    if (ha.r16(K0 + 0x60) !== ha.r16(K0 + KSZ + 0x60)) separados++;
    if (t % 600 === 599) { const md = ap.map(z => z.km.medidas()); desencontros += md[0].desencontros + md[1].desencontros; copias += md[0].copias; }
    if (t === Q - 1) { ap[0].W.shot('msA.png'); ap[1].mundo.shot('msB.png'); }
  }
  let comuns = 0, dif = 0;
  for (const [n, a] of fotos[0]) { const b = fotos[1].get(n); if (b === undefined || n >= Math.max(...fotos[1].keys())) continue; comuns++; if (a !== b) dif++; }
  console.log('modos no fim:', ap.map(a => a.km.modo()), '| salas host', [...salas[0]].join(','), '| salas convidado', [...salas[1]].join(','), '| ticks em salas diferentes', separados);
  console.log('quadros do jogo comparados', comuns, 'diferentes', dif, '| pedidos de nova cópia', desencontros, '| cópias', copias, '| esperas do convidado', esperas);
  console.log('atraso do convidado no fim (quadros do jogo):', ap[0].s.ram(0).r32(0x0203F9E0) - motorB().ram(0).r32(0x0203F9E0));
  // sai o convidado
  ap[0].km.saiu(1); ap[1].km.saiu(0);
  for (let t = 0; t < 120; t++) { while (fila.length) fila.shift(); for (const a of ap) if (a.km.quadro(0) === false) a.s.runFrame([0]); tick++; }
  const ha = ap[0].s.ram(0), hb = ap[1].km.motor().ram(0);
  console.log('depois de sair: modos', ap.map(a => a.km.modo()), '| humanos', ha.r8(0x0203AD30), hb.r8(0x0203AD30), '| B voltou ao motor dele?', ap[1].km.motor() === ap[1].s, '| save do B intacto?', Buffer.from(ap[1].s.save(0)).equals(antesB), '| salas', ha.r16(K0 + 0x60), hb.r16(K0 + 0x60));
})().catch(e => { console.error(e); process.exit(1); });
