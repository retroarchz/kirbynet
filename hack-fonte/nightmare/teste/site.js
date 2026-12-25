// O módulo do site (nightmare.js) com 2 "aparelhos": cada um no seu jogo solo, mensagens com atraso (ATRASO quadros,
// VAR = variação). O A entra na fase 1-1, o B fica no mapa; os dois se acham, o B entra no mundo do A, jogam, e no fim
// o A "perde" o B: os dois voltam ao normal. Compara o jogo dos dois quadro a quadro DO JOGO.
const { abre, K } = require('./base.js');
const { MENU1 } = require('./nav.js');
const KN = require('../../../nightmare.js');
const OBJ = 0x03002790, NJOG = 0x030023AC, LOCAL = 0x03002360;
const ATRASO = +(process.env.ATRASO || 2), VAR = +(process.env.VAR || 0);
const bits = (t) => (t || '').split('|').filter(Boolean).reduce((x, k) => x | K[k], 0);
let semente = +(process.env.SEMENTE || 7); const rnd = () => (semente = (semente * 1103515245 + 12345) >>> 0) / 4294967296;
const estado = (m) => { const v = []; for (let i = 0; i < 4; i++) v.push(m.r16(OBJ + i * 0x90 + 0x48), m.r16(OBJ + i * 0x90 + 0x4A)); v.push(m.r8(NJOG), m.r16(0x02005588), m.r16(0x0200558A)); return v.join(','); };
(async () => {
  let tick = 0; const fila = [];
  const ap = [];
  for (let i = 0; i < 2; i++) {
    const W = await abre(1, []), s = W.s;
    W.play(MENU1.map(([q, k]) => [q, k]));
    const a = { W, s, avisos: [] };
    if (i === 0 && !process.env.HUB) W.play([[300, ''], [12, 'R'], [10, ''], [5, 'U'], [250, '']]);   // A entra na 1-1 (HUB=1: fica no mapa)
    else if (i === 0) W.play([[300, '']]);
    else W.play([[300 + 77, '']]);
    a.kn = KN.create({ motor: s, me: i, saveInicial: new Uint8Array(0), prio: () => [1, 8],
      novo: async (s0) => { const w = await abre(1, [s0]); a.mundo = w; return w.s; },
      send: (b) => fila.push({ em: tick + ATRASO + Math.floor(rnd() * (VAR + 1)), para: 1 - i, b: b.slice() }),
      aviso: (t) => { a.avisos.push(t); console.log('tick', tick, 'aparelho', 'AB'[i], ':', t); } });
    ap.push(a);
  }
  const antesB = Buffer.from(ap[1].s.save(0));
  const fotos = [new Map(), new Map()];
  let esperas = 0, desencontros = 0, copias = 0;
  async function roda(teclas) {
    fila.sort((x, y) => x.em - y.em);
    while (fila.length && fila[0].em <= tick) { const x = fila.shift(); ap[x.para].kn.recv(x.b); }
    for (let i = 0; i < 2; i++) {
      const a = ap[i], r = a.kn.quadro(bits(teclas[i]));
      if (r === false) a.s.runFrame([bits(teclas[i])]);
      if (r === 'espera') { if (i === 1) esperas++; continue; }
      const m = a.kn.motor().ram(0);
      if (a.kn.modo() !== 'solo') fotos[i].set(m.r32(0x0203FF60), estado(m));
    }
    tick++;
    await new Promise((ok) => setImmediate(ok));
  }
  for (let t = 0; t < 3000 && ap[1].kn.modo() !== 'convidado'; t++) await roda(['', '']);
  console.log('modos:', ap.map(a => a.kn.modo()), 'tick', tick);
  if (ap[1].kn.modo() !== 'convidado') throw new Error('não entrou');
  for (let t = 0; t < 150; t++) await roda(['', '']);
  { const g = ap[1].kn.motor().ram(0), h = ap[0].s.ram(0); const L = (m, a) => [0, 1, 2, 3].map(i => m.r16(a + 2 * i)).join(','); console.log('vidas host', L(h, 0x02007D48), 'convidado', L(g, 0x02007D48), 'vida', L(h, 0x02005588), L(g, 0x02005588)); console.log('jogadores host', h.r8(NJOG), 'convidado', g.r8(NJOG), 'local host', h.r8(LOCAL), 'convidado', g.r8(LOCAL), 'modo', h.r16(0x030023D8), g.r16(0x030023D8)); }
  ap[0].W.shot('sA0.png'); ap[1].mundo.shot('sB0.png');
  const SEQ = ['R', 'R|A', 'R', 'L', 'B', '', 'R|A', 'L|A', 'D', 'R', 'U', 'B'];
  const Q = +(process.env.Q || 3000), salas = new Set();
  for (let t = 0; t < Q; t++) {
    let a = SEQ[((t / 41) | 0) % SEQ.length], b = SEQ[((t / 29 + 5) | 0) % SEQ.length];
    if (process.env.PAUSA) {   // o convidado pausa no 300, aperta baixo e A no menu da pausa e despausa no 600
      a = t >= 290 && t < 700 ? '' : a; b = t >= 290 && t < 700 ? ((t >= 300 && t < 303) || (t >= 600 && t < 603) ? 'START' : (t >= 450 && t < 453 ? 'D' : '')) : b;
      if (t === 320 || t === 460 || t === 640) { ap[0].W.shot('pA' + t + '.png'); ap[1].mundo.shot('pB' + t + '.png'); const h = ap[0].s.ram(0); console.log(t, 'sai', h.r8(0x03002438), 'quem pausou', h.r16(0x02004B60), 'modo', h.r16(0x030023D8)); }
    }
    if (process.env.LONGE) { a = t % 50 < 8 ? 'R|A' : 'R'; b = t < 1500 ? (t % 60 < 6 ? 'L|A' : '') : (t % 50 < 8 ? 'R|A' : 'R'); }   // o host vai embora; o convidado fica e depois vai atrás
    await roda([process.env.PORTA && t % 400 < 30 ? 'U' : a, b]);
    if (process.env.LONGE && t % 300 === 299) { const h = ap[0].s.ram(0); console.log(t, 'x host', h.r16(OBJ + 0x48), 'x convidado', h.r16(OBJ + 0x90 + 0x48), 'sala', h.r8(0x03002468)); }
    { const h = ap[0].s.ram(0); salas.add(h.r16(0x030023D8) + ':' + h.r8(0x0300238c) + '-' + h.r8(0x030023ec) + '-' + h.r8(0x03002468)); }
    if (t % 600 === 599) { const md = ap.map(z => z.kn.medidas()); desencontros += md[0].desencontros + md[1].desencontros; copias += md[0].copias; ap[0].W.shot('sA' + (t + 1) + '.png'); ap[1].mundo.shot('sB' + (t + 1) + '.png'); }
  }
  let comuns = 0, dif = 0, prim = -1;
  const ultB = Math.max(...fotos[1].keys());
  for (const [n, a] of fotos[0]) { const b = fotos[1].get(n); if (b === undefined || n >= ultB) continue; comuns++; if (a !== b) { dif++; if (prim < 0) prim = n; } }
  console.log('quadros do jogo comparados', comuns, 'diferentes', dif, prim >= 0 ? '(primeiro ' + prim + ': ' + fotos[0].get(prim) + ' x ' + fotos[1].get(prim) + ')' : '', '| pedidos de nova cópia', desencontros, '| cópias', copias, '| esperas do convidado', esperas);
  console.log('modos/salas do host:', [...salas].join(' '));
  console.log('atraso do convidado no fim (quadros do jogo):', ap[0].s.ram(0).r32(0x0203FF60) - ap[1].kn.motor().ram(0).r32(0x0203FF60));
  // sai o convidado
  ap[0].kn.saiu(1); ap[1].kn.saiu(0);
  for (let t = 0; t < 300; t++) { fila.length = 0; for (const a of ap) if (a.kn.quadro(0) === false) a.s.runFrame([0]); tick++; }
  const ha = ap[0].s.ram(0), hb = ap[1].kn.motor().ram(0);
  console.log('depois de sair: modos', ap.map(a => a.kn.modo()), '| jogadores', ha.r8(NJOG), hb.r8(NJOG), '| B voltou ao motor dele?', ap[1].kn.motor() === ap[1].s, '| save do B intacto?', Buffer.from(ap[1].s.save(0)).equals(antesB));
  ap[0].W.shot('sAfim.png'); ap[1].W.shot('sBfim.png');
})().catch(e => { console.error(e); process.exit(1); });
