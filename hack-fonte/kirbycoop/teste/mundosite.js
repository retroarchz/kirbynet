// O módulo do site (kirbymundo.js) com 2 "aparelhos": cada um no seu jogo solo, saves diferentes, mensagens com atraso.
// O B entra no mundo do A, vai para outra área, e no fim o A "perde" o B: os dois voltam ao normal.
const fs = require('fs');
const { abre, K } = require('./base.js');
const KM = require('../../../kirbymundo.js');
const K0 = 0x02020EE0, KSZ = 0x1A8, s32 = (m, a) => m.r32(a) | 0;
const ATRASO = +(process.env.ATRASO || 2), VAR = +(process.env.VAR || 0);   // VAR = variação da rede (quadros)
let semente = 7; const rnd = () => (semente = (semente * 1103515245 + 12345) >>> 0) / 4294967296;
let comMK = (W) => W;
if (process.env.MK) {   // o host joga de Meta Knight (tinta Sapphire), com o hack que o site aplica (game.js)
  const SITE = 'C:/Users/Sandro/Downloads/kirbynet-site-retroarchz/';
  const fonte = fs.readFileSync(SITE + 'game.js', 'utf8').replace(/\r\n/g, '\n');
const trecho = (ini, fim) => fonte.slice(fonte.indexOf(ini), fonte.indexOf(fim, fonte.indexOf(ini)));
const am = new Function(trecho('const AM_METAKNIGHT = [', '\nfunction amMetaKnight').split('// Amazing Mirror: as alterações')[0] +
  trecho('const AM_JOGADORES', '\nfunction amMetaKnight') + trecho('function amMetaKnight', '\n}\n') + '\n}\nreturn amAlteracoes;')();
  const ROM = new Uint8Array(fs.readFileSync(SITE + 'roms/Kirby & The Amazing Mirror (USA).gba')), MOD = ROM.slice(); am(MOD, true);
  const dif = []; for (let a = 0; a < ROM.length;) { if (ROM[a] === MOD[a]) { a++; continue; } let z = a; while (z < ROM.length && (ROM[z] !== MOD[z] || ROM[z + 1] !== MOD[z + 1])) z++; dif.push([a, MOD.slice(a, z)]); a = z; }
  comMK = (W) => { for (const [a, b] of dif) W.s.romWrite(a, b); return W; };
}
const save = (n) => new Uint8Array(Buffer.from(require(n.startsWith('nuvem/') ? './' + n + '.json' : 'C:/Users/Sandro/Downloads/saves-kirby-teste/' + n + '.json').d, 'base64'));
const KK = { ...K, MK: 0x1000, ESP: 0x400, COR: 0x2000, MAO: 0x4000 };
const bits = (t) => (t || '').split('|').filter(Boolean).reduce((x, k) => x | KK[k], 0);
const estado = (m) => JSON.stringify([0, 1, 2, 3].map(i => { const k = K0 + i * KSZ; return [m.r16(k + 0x60), s32(m, k + 0x40), s32(m, k + 0x44), m.r8(k + 0x103)]; }));
(async () => {
  const nomes = (process.env.SAVES || 'sandro,sandro').split(',');
  let tick = 0; const fila = [];
  const ap = [];
  for (let i = 0; i < 2; i++) {
    const sv = save(nomes[i]), W = comMK(await abre(1, [sv])), s = W.s;
    const a = { W, s, sv, avisos: [] };
    for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { for (let j = 0; j < e + 6; j++) { const m = W.ram(0); if (m && process.env.TINTA_B && i === 1) { m.w16(0x0203ADE0, +process.env.TINTA_B); m.w8(0x0203AD1C, +process.env.TINTA_B); } if (m && process.env.TINTA_A && i === 0) { m.w16(0x0203ADE0, +process.env.TINTA_A); m.w8(0x0203AD1C, +process.env.TINTA_A); } if (m && process.env.MK) { m.w8(0x0203F9F0, 4); if (i === 0 && !process.env.TINTA_A || process.env.MK === '2') m.w16(0x0203ADE0, 7); } W.step([j < e ? '' : k]); } }
    W.play([[600 + i * 77, '']]);
    a.km = KM.create({ motor: s, me: i, saveInicial: sv, prio: () => [1, 8], novo: async (s0) => { const w = comMK(await abre(1, [s0])); a.mundo = w; return w.s; },
      send: (b) => fila.push({ em: tick + ATRASO + Math.floor(rnd() * (VAR + 1)), para: 1 - i, b: b.slice() }), aviso: (t) => { a.avisos.push(t); console.log('tick', tick, 'aparelho', 'AB'[i], ':', t); } });
    ap.push(a);
  }
  const antesB = Buffer.from(ap[1].s.save(0));
  const fotos = [new Map(), new Map()], salas = [new Set(), new Set()];
  let perguntas = 0, esperas = 0, separados = 0, entrou = -1, desencontros = 0, copias = 0;
  async function roda(teclas) {
    fila.sort((x, y) => x.em - y.em);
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
  if (process.env.DEDO === '2') { for (let t = 0; t < 12; t++) await roda(['', t > 2 && t < 8 ? 'COR' : '']); console.log('coroa no jogo do convidado antes de entrar', ap[1].s.ram(0).r8(0x0203FFEC)); }   // já entra de coroa
  for (let t = 0; t < 2000 && ap[1].km.modo() !== 'convidado'; t++) { await roda(['', '']); await new Promise((ok) => setTimeout(ok, 2)); }
  console.log('modos:', ap.map(a => a.km.modo()));
  if (process.env.LONGE) {
    for (let t = 0; t < 900 && ap[1].km.modo() !== 'convidado'; t++) await roda(['', '']);
    for (let t = 0; t < +(process.env.DEPOIS || (process.env.BARRA ? 1 : 120)); t++) await roda(['', '']);
    { const g = motorB().ram(0); console.log('LOCAL', g.r8(0x0203AD3C), 'tela', g.r8(0x0203AD3C), 'cor dos kirbys', [0, 1].map(i => g.r8(K0 + i * KSZ + 0xDF)), 'fila de chamadas', g.r8(require('../../../kirbycoop.js').patches.chamadas), 'humanos', g.r8(0x0203AD30)); }
    console.log('depois de entrar, salas dos 4 Kirbys:', [0, 1, 2, 3].map(i => motorB().ram(0).r16(K0 + i * KSZ + 0x60)).join(' '));
    const m = motorB().ram(0);
    if (process.env.BARRA) {   // canto de baixo: nome da rota ou barra do inimigo, nos dois aparelhos
      const le = (g) => { const t = g.r32(0x03000010), fl = g.r16(t + 0x12), off = g.r16(t + 6), st = fl & 0x10 ? 0x02000000 + off * 4 : 0x03000000 + off;
        return 'alvo ' + g.r32(st + 0x1C).toString(16) + ' vida ' + g.r8(st + 9) + '/' + g.r8(st + 10) + ' some ' + g.r8(st + 15) + ' c=' + g.r8(st + 12) + ' grupo ' + g.r8(0x03000514).toString(2); };
      let antes = '';
      for (let t = 0; t < 900; t++) { await roda(['', '']); const v = 'host [' + le(ap[0].s.ram(0)) + ']  convidado [' + le(motorB().ram(0)) + ']';
        if (v !== antes) { console.log(t, v); antes = v; } }
      ap[0].W.shot('msA.png'); ap[1].mundo.shot('msB.png'); process.exit(0);
    }
    if (process.env.SETA) {   // mesma sala, o B se afasta: a seta na borda aponta para o host
      for (let t = 0, n = 0; t < 700; t++) {
        await roda(['', t % 40 < 10 ? 'R|A' : 'R']);
        if (t % 100 === 99) { const g = motorB().ram(0); console.log('foto', n, 'habilidades', [0,1,2,3].map(i => g.r8(K0 + i * KSZ + 0x103)).join(','), 'tintas', [0,1,2,3].map(i => g.r8(0x0203AD1C + i)).join(','), 'x host', s32(g, K0 + 0x40) >> 8, 'x B', s32(g, K0 + KSZ + 0x40) >> 8, 'salas', g.r16(K0 + 0x60), g.r16(K0 + KSZ + 0x60)); ap[0].W.shot('sA' + n + '.png'); ap[1].mundo.shot('sB' + n + '.png'); n++; }
      }
      process.exit(0);
    }
    console.log('logo depois de entrar:', [0, 1].map(i => m.r16(K0 + i * KSZ + 0x60) + ' (' + (s32(m, K0 + i * KSZ + 0x40) >> 8) + ',' + (s32(m, K0 + i * KSZ + 0x44) >> 8) + ')').join('  convidado '));
    ap[0].W.shot('msA.png'); ap[1].mundo.shot('msB.png');
    for (let t = 0; t < 200; t++) await roda(['', t < 100 ? 'R' : '']);
    console.log('depois de andar:', [0, 1].map(i => s32(motorB().ram(0), K0 + i * KSZ + 0x40) >> 8));
    process.exit(0);
  }
  if (ap[1].km.modo() !== 'convidado') throw new Error('não entrou');
  if (process.env.CORES) {   // a cor de cada um (a que escolheu no save dele) nas duas telas
    for (let t = 0; t < 120; t++) await roda(['', '']);
    for (const [nome, m] of [['host', ap[0].s.ram(0)], ['convidado', motorB().ram(0)]]) console.log(nome, '| cor dos Kirbys', [0, 1].map(i => m.r8(K0 + i * KSZ + 0xDF)).join(','), '| tinta', [0, 1].map(i => m.r8(0x0203AD1C + i)).join(','));
    console.log('tinta escolhida no jogo de cada um', ap.map(a => a.s.ram(0).r8(0x0203ADE0)).join(','));
    ap[0].W.shot('corA.png'); ap[1].mundo.shot('corB.png'); process.exit(0);
  }
  if (process.env.SAFIRA) {   // os dois de Sapphire: o host com Fire (1) e o convidado com Burning (3), atacando; as cores
    // novas das habilidades têm que sair nas duas telas, iguais
    const CH = 0x0203F8D0, w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
    const chama = (m, fn, r0) => { const n = m.r8(CH); w32(m, CH + 4 + 8 * n, fn | 1); w32(m, CH + 8 + 8 * n, r0); m.w8(CH, n + 1); };
    let n = 0;
    for (let t = 0; t < 700; t++) {
      if (t === 60 || t === 64) for (const m of [ap[0].s.ram(0), motorB().ram(0)]) for (const [i, hab] of [[0, 1], [1, +(process.env.HAB1 ?? 3)]].filter(([i]) => i === (t === 60 ? 0 : 1))) {
        m.w8(K0 + i * KSZ + 0x103, hab); const cor = i ? +(process.env.COR1 ?? 7) : 7; m.w8(K0 + i * KSZ + 0xDF, cor); m.w8(0x0203AD1C + i, cor); chama(m, 0x0806F260, K0 + i * KSZ); chama(m, 0x0806EFF8, K0 + i * KSZ); chama(m, 0x0803E558, i); }
      const a = t > 100 && t < 400 ? (t % 60 < 30 ? 'B' : '') : '';
      const b = t > 250 && t < 600 ? (t % 80 < 10 ? 'B' : (t % 80 < 40 ? 'L' : '')) : '';
      await roda([a, b]);
      if ([120, 140, 270, 300, 330, 420].includes(t)) { const g = motorB().ram(0); console.log(t, 'tintas', g.r8(K0 + 0xDF), g.r8(K0 + KSZ + 0xDF), 'habilidades', g.r8(K0 + 0x103), g.r8(K0 + KSZ + 0x103)); ap[0].W.shot('sfA' + n + '.png'); ap[1].mundo.shot('sfB' + n + '.png'); n++; }
    }
    let comuns = 0, dif = 0;
    for (const [q, a] of fotos[0]) { const b = fotos[1].get(q); if (b === undefined || q >= Math.max(...fotos[1].keys())) continue; comuns++; if (a !== b) { dif++; console.log('diferente no quadro', q); } }
    console.log('quadros comparados', comuns, 'diferentes', dif, '| pedidos de nova cópia', ap.map(z => z.km.medidas().desencontros));
    process.exit(0);
  }
  if (process.env.MAO) {   // tecla V: a mini Master Hand do convidado preto (TINTA_B=5) procura e bate; as duas cópias têm de concordar
    const SM = 0x0203CD00 + 0xC0, LM = 0x0203FFF4, mem = [new Map(), new Map()], evs = new Set(), habs = new Set(), efs = new Set(), DEV = process.env.MAO === 'devora', MV = process.env.MAO === 'duas'; let virado = 0, hits = 0, hp0 = {};
    const BLO = process.env.MAO === 'blocos', CO = process.env.MAO === 'corda' || BLO;   /* blocos: sala 537, ela tira os blocos perto dele; VIRAMK=1 o convidado vira Meta Knight antes */ let qv = 0; const viu = [new Map(), new Map()], levado = [0, 0];   // corda: o convidado vai para a sala 147 e a mão dele serra a plataforma
    if (CO) { const EN = require('../entra.json'); for (const x of [ap[0].s, motorB()]) for (const [o, b] of EN.patches) if (o + 0x08000000 <= EN.leva && EN.leva < o + 0x08000000 + b.length) x.romWrite(o, new Uint8Array(b)); qv = Math.max(ap[0].s.ram(0).r32(0x0203F9E0), motorB().ram(0).r32(0x0203F9E0)) + 60; }
    for (let t = 0; t < 1500; t++) {
      const olha = () => motorB().ram(0).r32(0x02020EE0 + 0x1A8 + 8) & 1; if (DEV && t === 140) virado = olha();
      if (DEV && t >= 90) await roda(['', t < 140 ? '' : t < 144 ? (virado ? 'R' : 'L') : t < 148 ? '' : t < 200 ? 'B' : t < 230 ? '' : t < 238 ? 'D' : t < 300 ? '' : t < 306 ? 'A' : '']);
      else if (CO) await roda(['', t >= 420 && t < 426 ? 'MAO' : process.env.VIRAMK && t >= 380 && t < 384 ? 'MK' : '']);
      else await roda([MV && t >= 20 && t < 26 ? 'MAO' : MV && t >= 90 && t < 1200 ? ((t / 300 | 0) % 2 ? (t % 40 < 8 ? 'L|A' : 'L') : (t % 40 < 8 ? 'R|A' : 'R')) : t > 700 && t < 900 ? 'L' : '', (t >= 20 && t < 26) || (t >= 1300 && t < 1306) ? 'MAO' : t < 90 ? '' : t < 1200 ? ((t / 300 | 0) % 2 ? (t % 40 < 8 ? 'L|A' : 'L') : (t % 40 < 8 ? 'R|A' : 'R')) : '']);
      if (CO) [ap[0].s.ram(0), motorB().ram(0)].forEach((m, i) => { const q = m.r32(0x0203F9E0), W3 = (a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); }, EN = require('../entra.json'), CH = 0x0203F8D0;
        if (q === qv && !levado[i]) { levado[i] = 1; const B = EN.bloco + 16; W3(B, K0 + KSZ); W3(B + 4, BLO ? 537 : 147); W3(B + 8, BLO ? 28 : 17); W3(B + 12, BLO ? 4 : 9); W3(CH + 4, EN.leva); W3(CH + 8, B); m.w8(CH, 1); }
        const pl = [...require(__dirname + '/../../../kirbycoop.js').objs(m)].filter(([, o]) => o.tipo === 0x7B).map(([a]) => a.toString(16) + ':' + m.r32(a + 0x78).toString(16) + ':' + (s32(m, a + 0x44) >> 8)).join(' '); let bs = ''; if (BLO && process.env.CALMO && levado[i]) for (const [a, o] of require(__dirname + '/../../../kirbycoop.js').objs(m)) if (o.tipo <= 0x52) for (const d of [0x40, 0x44, 0x48, 0x4C]) W3(a + d, 0x800);
        if (BLO) { const N1 = 0x02023530 + 0x668, lg = m.r16(N1 + 0xBC) >> 4, mp = 0x02024ED0 + 1950 * m.r8(N1 + 0x65E); if (m.r16(N1 + 0x5F8) === 537) bs = [[30, 6], [31, 6], [30, 7], [31, 7]].map(([x, y]) => m.r8(mp + y * lg + x).toString(16)).join(',') + ' mk' + m.r8(0x0203F9F5) + (m.r8(SM + 152) ? ' bloco' : ''); }
        viu[i].set(q, m.r8(SM) + ' ' + pl + bs); });
      if (BLO && [600, 660].includes(t)) { ap[0].W.shot('blA' + t + '.png'); ap[1].mundo.shot('blB' + t + '.png'); }
      [ap[0].s.ram(0), motorB().ram(0)].forEach((m, i) => { let h = ''; for (let k = 0; k < 44; k += 4) h += m.r32(SM + k).toString(16) + ','; for (let k = 0xA0; k < 0xBC; k += 4) h += m.r32(SM + k).toString(16) + ','; for (let k = 0xA0; k < 0xBC; k += 4) h += m.r32(SM - 0xC0 + k).toString(16) + ','; h += m.r8(LM + 1) + ' hab ' + m.r8(0x02020EE0 + 0x1A8 + 0x103) + ' boca ' + m.r8(0x02020EE0 + 0x1A8 + 0xDD); for (const [a, o] of require(__dirname + '/../../../kirbycoop.js').objs(m)) if (o.tipo <= 0x52) h += ' ' + [a, m.r32(a + 0x40), m.r32(a + 0x44), m.r16(a + 0x80), m.r32(a + 0x78)].map(x => x.toString(16)).join('/'); habs.add(i + ':' + m.r8(0x02020EE0 + 0x1A8 + 0x103)); efs.add(m.r8(SM + 0xB4) + '/' + m.r8(SM + 0xB5)); mem[i].set(m.r32(0x0203F9E0), h); if (!i) { evs.add(m.r8(SM)); for (const [a, o] of require(__dirname + '/../../../kirbycoop.js').objs(m)) if (o.tipo <= 0x52) { if (hp0[a] > o.hp) hits++; hp0[a] = o.hp; } } });
      if ([80, 400, 800].includes(t)) { ap[0].W.shot('maoA' + t + '.png'); ap[1].mundo.shot('maoB' + t + '.png'); }
      if ([60, 1290, 1400].includes(t)) console.log(t, 'chamada no host', ap[0].s.ram(0).r8(LM), ap[0].s.ram(0).r8(LM + 1), '| no convidado', motorB().ram(0).r8(LM), motorB().ram(0).r8(LM + 1));
    }
    if (CO) { let c = 0, x = 0; for (const [q, a] of viu[0]) if (viu[1].has(q)) { c++; if (viu[1].get(q) !== a) x++; }
      console.log('levado', levado.join(), '| sala do convidado', motorB().ram(0).r16(K0 + KSZ + 0x60), '| plataforma + mão: quadros comparados', c, 'diferentes', x); viu.forEach((v, i) => { let u = ''; const l = []; for (const [q, a] of v) { const z = a.split(':').slice(0, 2).join(':'); if (z !== u) { l.push(q - qv + '=' + z); u = z; } } console.log(i ? 'convidado' : 'host', l.join(' | ')); }); }
    const difs = {}; let n = 0, d = 0, e = 0; for (const [q, a] of mem[0]) if (mem[1].has(q)) { n++; if (mem[1].get(q) !== a) { d++; const u = a.split(/[ ,\/]/), w = mem[1].get(q).split(/[ ,\/]/); u.forEach((z, k) => { if (z !== w[k]) { const c = k + ':' + ((parseInt(z, 16) ^ parseInt(w[k], 16)) >>> 0).toString(16); difs[c] = (difs[c] || 0) + 1; } }); if (d < 3) console.log('mão diferente', q, a, mem[1].get(q)); } }
    for (const [q, a] of fotos[0]) if (fotos[1].has(q) && fotos[1].get(q) !== a) e++;
    console.log('campos diferentes (campo:bits)', JSON.stringify(difs).slice(0, 400));
    console.log('habilidades do convidado vistas (tela:hab)', [...habs].join(' '), '| efeitos', [...efs].join(' '));
    console.log('estados da mão', [...evs].join(), '| inimigos atingidos', hits, '| quadros da mão comparados', n, 'diferentes', d, '| Kirbys diferentes', e, '| pedidos de nova cópia', ap.map(z => z.km.medidas().desencontros).join());
    process.exit(0);
  }
  if (process.env.DEDO) {   // tecla C: o convidado de tinta preta (TINTA_B=5) aponta e solta o raio; as duas cópias têm de concordar
    const KB = K0 + KSZ, tiro = (m) => { const n = m.r8(0x03002E7C); for (let k = 0; k < n; k++) { const T = m.r32(0x03002560 + 4 * k), o = m.r16(T + 6), a = m.r16(T + 0x12) & 0x10 ? 0x02000000 + o * 4 : 0x03000000 + o; if (o && m.r8(a) === 2 && m.r32(a + 0x70) === KB && m.r8(a + 0x63) === 100) return 1; } return 0; };
    const c = [[0, 0], [0, 0]], puft = [0, 0], sumiu = [0, 0]; let hostApontou = 0, q0 = 0;
    const CO = 0x0203FFEC, N1 = 0x02023530 + 0x668, W32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); }, motores = () => [ap[0].s, motorB()];
    const coroas = (r) => console.log(r, '| coroa na tela do host', motores()[0].ram(0).r8(CO), motores()[0].ram(0).r8(CO + 1), '| na do convidado', motores()[1].ram(0).r8(CO), motores()[1].ram(0).r8(CO + 1), '| desenho', motores().map(s => s.ram(0).r16(KB + 0xE0)).join());
    const presoV = [new Map(), new Map()];   // PUFT: sem a coroa, o inimigo fica preso em raios roxos nas duas telas
    let onde = null; const mapa = (m, x) => 0x02024ED0 + 1950 * m.r8(N1 + 0x65E) + onde[1] * (m.r16(N1 + 0xBC) >> 4) + x, blocos = () => motores().map(s => Array.from({ length: 5 }, (_, k) => s.ram(0).r8(mapa(s.ram(0), onde[0] + onde[2] * (2 + k))).toString(16)).join(' ')).join('  /  ');
    coroas('começo');
    for (let t = 0; t < 500; t++) {
      if (t === 60) for (const s of motores()) {   // blocos na frente do convidado, nas duas cópias: os cinco tipos mais duros
        const m = s.ram(0), lado = m.r32(KB + 8) & 1 ? -1 : 1, L = []; onde = [s32(m, KB + 0x40) >> 12, s32(m, KB + 0x44) >> 12, lado];
        [0xF7, 0xF4, 0xF5, 0xF6, 0xF7].forEach((b, k) => { const x = onde[0] + lado * (2 + k); m.w8(mapa(m, x), b); L.push(1, b, x, onde[1], 18, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0); });
        s.romWrite(0xFF0000, new Uint8Array([...L, 0, 0])); W32(m, N1 + 0x1E0, 0x08FF0000); }
      if (t === 90) { coroas('antes do tiro'); console.log('blocos antes (host / convidado)', blocos()); }
      if (t === 190) console.log('blocos depois', blocos());
      if (t === 440) coroas('apertou 1 de novo');
      if (process.env.PUFT && t === 440) { const tem = () => motores().every(q => [...require(__dirname + '/../../../kirbycoop.js').objs(q.ram(0))].some(([, o]) => o.tipo <= 0x37 && o.tipo !== 6 && o.hp > 0));
        let q = 0; for (; q < 1200 && !tem(); q++) await roda(['', (q / 300 | 0) % 2 ? (q % 40 < 8 ? 'L|A' : 'L') : (q % 40 < 8 ? 'R|A' : 'R')]); for (let k = 0; k < 30; k++) await roda(['', '']); console.log('puft: andou', q, 'quadros até achar inimigo'); }
      if (process.env.PUFT && t >= 440) motores().forEach((q, i) => {   // coroa desligada: o inimigo comum posto na frente do convidado (ou em PX, PY pixels dele) some nas duas telas
        const m = q.ram(0), v = [...require(__dirname + '/../../../kirbycoop.js').objs(m)].filter(([, o]) => o.tipo <= 0x37 && o.tipo !== 6); if (t === 440) { puft[i] = (v.find(([, o]) => o.hp > 0) || [0])[0]; console.log('puft: alvo', puft[i].toString(16), v.length, 'quadro', m.r32(0x0203F9E0)); if (!i) q0 = m.r32(0x0203F9E0) + 5; }
        const b = puft[i]; if (!b) return; const vivo = m.r8(b) === 1 && (m.r16(b + 0x80) << 16) > 0 && !(m.r32(b + 8) & 0x1000);
        const qd = m.r32(0x0203F9E0); if (vivo && qd >= q0 && qd < q0 + 45) { W32(m, b + 0x40, s32(m, KB + 0x40) + (process.env.PX ? process.env.PX * 256 : (m.r32(KB + 8) & 1 ? -1 : 1) * 40 * 256)); W32(m, b + 0x44, s32(m, KB + 0x44) + (process.env.PY || 0) * 256); W32(m, b + 0x60, m.r16(KB + 0x60) | m.r16(b + 0x62) << 16); } else if (!vivo && !sumiu[i]) { sumiu[i] = qd; console.log('puft: sumiu na tela', i ? 'do convidado' : 'do host', 'no quadro', qd - q0); } });
      await roda([t >= 300 && t < 306 ? 'ESP' : '', (process.env.DEDO !== '2' && t >= 20 && t < 26) || (t >= 400 && t < 406) ? 'COR' : (t >= 100 && t < 106) || (t >= 200 && t < 206) || (process.env.PUFT && t >= 458 && t < 464) ? 'ESP' : '']);
      [ap[0].s.ram(0), motorB().ram(0)].forEach((m, i) => { if (m.r16(KB + 0xD4) === 52) c[i][0]++; c[i][1] += tiro(m); if (m.r16(K0 + 0xD4) === 52) hostApontou++; });
      if (process.env.PUFT) motores().forEach((q, i) => { const m = q.ram(0), F = 0x0203D020, a = m.r32(F), f = m.r8(F + 20); presoV[i].set(m.r32(0x0203F9E0), f ? [f, m.r8(F + 22), a.toString(16), m.r32(a + 0x40), m.r32(a + 0x44), m.r16(a + 0x80), m.r32(a + 0x78).toString(16)].join(' ') : '0'); });
      if (process.env.PUFT && t === 480) { ap[0].W.shot('presoA.png'); ap[1].mundo.shot('presoB.png'); }
      if (t === 118) { ap[0].W.shot('dedoA.png'); ap[1].mundo.shot('dedoB.png'); }
    }
    let comuns = 0, dif = 0; for (const [q, a] of fotos[0]) { const b = fotos[1].get(q); if (b === undefined || q >= Math.max(...fotos[1].keys()) || q >= Math.max(...fotos[0].keys())) continue; comuns++; if (a !== b) { dif++; if (dif < 4) console.log('diferente no quadro', q, a, b, '| comparados de', Math.min(...fotos[1].keys()), 'a', Math.max(...fotos[1].keys())); } }
    console.log('convidado preto: quadros apontando / com raio | tela do host', c[0].join('/'), '| tela dele', c[1].join('/'), '| host de outra cor apontou', hostApontou, '| quadros comparados', comuns, 'diferentes', dif, '| pedidos de nova cópia', ap.map(z => z.km.medidas().desencontros).join(), '| cores', [K0, KB].map(k => ap[0].s.ram(0).r8(k + 0xDF)).join());
    if (process.env.PUFT) { let c = 0, x = 0, f3 = [0, 0]; for (const [q, a] of presoV[0]) if (presoV[1].has(q)) { c++; if (presoV[1].get(q) !== a) { x++; if (x < 4) console.log('preso diferente', q, a, '/', presoV[1].get(q)); } } presoV.forEach((v, i) => { for (const a of v.values()) if (a[0] === '3') f3[i]++; });
      console.log('preso em raios: quadros comparados', c, 'diferentes', x, '| quadros preso host/convidado', f3.join('/')); }
    if (process.env.DEDO === '2') { for (let t = 0; t < 20; t++) await roda(['', t > 5 && t < 10 ? 'COR' : '']); coroas('ligou outra vez'); ap[0].km.saiu(1); ap[1].km.saiu(0);
      for (let t = 0; t < 60; t++) { fila.length = 0; for (const a of ap) if (a.km.quadro(0) === false) a.s.runFrame([0]); tick++; }
      console.log('depois de sair: coroa no jogo do convidado', ap[1].s.ram(0).r8(CO), '| no host (vagas 0,1)', ap[0].s.ram(0).r8(CO), ap[0].s.ram(0).r8(CO + 1)); }
    process.exit(0);
  }
  if (process.env.SHIFT) {   // Shift = Meta Knight: o host aperta, depois o convidado, depois o host de novo (volta a Kirby)
    const MKF = 0x0203F9F4;
    const ve = (t) => { const h = ap[0].s.ram(0), g = motorB().ram(0);
      console.log(t, '| MK no host', [h.r8(MKF), h.r8(MKF + 1)].join(','), 'no convidado', [g.r8(MKF), g.r8(MKF + 1)].join(','), '| habilidades host', h.r8(K0 + 0x103), h.r8(K0 + KSZ + 0x103), 'convidado', g.r8(K0 + 0x103), g.r8(K0 + KSZ + 0x103), '| tinta host', h.r8(0x0203AD1C)); };
    ve('antes');
    let n = 0;
    for (let t = 0; t < 1500; t++) {
      const a = (t >= 100 && t < 106) || (t >= 900 && t < 906) ? 'MK' : (t > 200 && t < 400 ? (t % 40 < 8 ? 'B' : 'R') : '');
      const b = t >= 500 && t < 506 ? 'MK' : (t > 600 && t < 800 ? (t % 40 < 8 ? 'B' : 'L') : '');
      await roda([a, b]);
      if ([150, 450, 650, 850, 1000, 1490].includes(t)) { ve(t); ap[0].W.shot('kA' + n + '.png'); ap[1].mundo.shot('kB' + n + '.png'); n++; }
    }
    let comuns = 0, dif = 0;
    for (const [q, a] of fotos[0]) { const b = fotos[1].get(q); if (b === undefined || q >= Math.max(...fotos[1].keys())) continue; comuns++; if (a !== b) { dif++; if (dif === 1) console.log('primeiro diferente: quadro', q, 'primeiro comparado', Math.min(...fotos[1].keys()), a, b); } }
    const md = ap.map(z => z.km.medidas());
    console.log('quadros comparados', comuns, 'diferentes', dif, '| pedidos de nova cópia', md[0].desencontros + md[1].desencontros);
    // o convidado sai: volta para o jogo dele Meta Knight, como estava no mundo do host
    ap[0].km.saiu(1); ap[1].km.saiu(0);
    for (let t = 0; t < 60; t++) { while (fila.length) fila.shift(); for (const a of ap) if (a.km.quadro(0) === false) a.s.runFrame([0]); tick++; }
    console.log('depois de sair: MK no jogo do convidado', ap[1].s.ram(0).r8(MKF), '| no host (vagas 0,1)', ap[0].s.ram(0).r8(MKF), ap[0].s.ram(0).r8(MKF + 1));
    ap[1].W.shot('kBsolo.png');
    process.exit(0);
  }
  if (process.env.LIGA) {   // telefone (R do GBA): o host liga e depois o convidado, várias vezes; a bateria não pode acabar
    const v = [[], []], ligs = new Set();
    for (let t = 0; t < 3600; t++) {
      const p = t % 450; for (const q of [ap[0].s, motorB()]) { const m = q.ram(0); if (m.r32(0x0203F9E0) % 450 === 15) m.w16(K0 + 3 * KSZ + 0x60, 101); for (const k of [0, 1]) if (m.r32(K0 + k * KSZ + 0x78) >>> 0 === 0x08057AD1) ligs.add((q === ap[0].s ? 'host' : 'conv') + ' vê P' + (k + 1) + ' ligar ' + (t / 450 | 0)); }
      await roda([p >= 20 && p < 26 && (t / 450 | 0) % 2 === 0 ? 'RB' : '', p >= 20 && p < 26 && (t / 450 | 0) % 2 === 1 ? 'RB' : '']);
      if (p === 445) [ap[0].s.ram(0), motorB().ram(0)].forEach((m, i) => v[i].push([m.r8(K0 + 0xDC), m.r8(K0 + KSZ + 0xDC)].join('/')));
    }
    let comuns = 0, dif = 0; for (const [q, a] of fotos[0]) { const b = fotos[1].get(q); if (b === undefined || q >= Math.max(...fotos[1].keys())) continue; comuns++; if (a !== b) { dif++; console.log('diferente no quadro', q, 'de', Math.min(...fotos[1].keys()), a, b); } }
    console.log([...ligs].join(' | ')); console.log('bateria host/convidado na tela do host', v[0].join(' '), '| na do convidado', v[1].join(' '), '| quadros comparados', comuns, 'diferentes', dif); process.exit(0);
  }
  const SEQ = ['R', 'R', 'B', 'L', 'A', 'R', 'B', 'L', 'U', '', 'D', 'A'];
  const Q = +(process.env.Q || 3600);
  for (let t = 0; t < Q; t++) {
    const m = motorB().ram(0), k = K0 + KSZ, x = s32(m, k + 0x40) >> 8, an = m.r16(k + 0xD4), ph = t % 90;
    let b = m.r16(k + 0x60) !== 801 ? (t < 1200 ? 'R' : SEQ[((t / 29) | 0) % SEQ.length]) : x < 288 ? 'R' : x > 330 ? 'L' : ph < 3 ? 'R' : ph >= 20 && ph < 22 ? 'U' : (ph >= 45 && ph < 47 && an === 33 ? 'B' : '');
    const a = t < 1500 ? '' : SEQ[((t / 41) | 0) % SEQ.length];
    if (process.env.MAOSALA && t >= 20 && t < 26) b = 'MAO';   // a mini mão do convidado (TINTA_B=5) atravessa as portas com ele
    await roda([a, b]);
    const ha = ap[0].s.ram(0); salas[0].add(ha.r16(K0 + 0x60)); salas[1].add(motorB().ram(0).r16(K0 + KSZ + 0x60));
    if (ha.r16(K0 + 0x60) !== ha.r16(K0 + KSZ + 0x60)) separados++;
    if (t % 600 === 599) { const md = ap.map(z => z.km.medidas()); desencontros += md[0].desencontros + md[1].desencontros; copias += md[0].copias; }
    if (process.env.MAOSALA && t % 300 === 299) { const le = (g) => [g.r16(k + 0x60), g.r16(0x0203CDC0 + 40), g.r8(0x0203CDC0 + 30), g.r8(0x0203CDC0 + 43), g.r8(0x0203CDC0 + 2), s32(g, 0x0203CDC8) - s32(g, k + 0x40) >> 8, s32(g, 0x0203CDCC) - s32(g, k + 0x44) >> 8].join(' '); console.log(t, 'sala do Kirby / da mão, ativa, vídeo, vida, dx, dy | host', le(ap[0].s.ram(0)), '| convidado', le(motorB().ram(0))); }
    if (t === Q - 1) { ap[0].W.shot('msA.png'); ap[1].mundo.shot('msB.png'); }
  }
  let comuns = 0, dif = 0;
  for (const [n, a] of fotos[0]) { const b = fotos[1].get(n); if (b === undefined || n >= Math.max(...fotos[1].keys())) continue; comuns++; if (a !== b) dif++; }
  console.log('modos no fim:', ap.map(a => a.km.modo()), '| salas host', [...salas[0]].join(','), '| salas convidado', [...salas[1]].join(','), '| ticks em salas diferentes', separados);
  console.log('quadros do jogo comparados', comuns, 'diferentes', dif, '| pedidos de nova cópia', desencontros, '| cópias', copias, '| esperas do convidado', esperas);
  console.log('atraso do convidado no fim (quadros do jogo):', ap[0].s.ram(0).r32(0x0203F9E0) - motorB().ram(0).r32(0x0203F9E0));
  if (process.env.FANTASMA) {   // o Kirby do B (outra sala) na mesma posição do meu: ele não pode aparecer na minha tela
    const W = ap[0].W, m = W.ram(0);
    for (let t = 0; t < 4; t++) { for (const [o, d] of [[0x40, -50 * 256], [0x44, -30 * 256]]) { const v = (s32(m, K0 + o) + d) >>> 0; m.w16(K0 + KSZ + o, v & 0xFFFF); m.w16(K0 + KSZ + o + 2, v >>> 16); } W.s.runFrame([0]); }
    console.log('salas no A:', m.r16(K0 + 0x60), m.r16(K0 + KSZ + 0x60)); W.shot('fant.png'); process.exit(0);
  }
  // sai o convidado
  ap[0].km.saiu(1); ap[1].km.saiu(0);
  for (let t = 0; t < 120; t++) { while (fila.length) fila.shift(); for (const a of ap) if (a.km.quadro(0) === false) a.s.runFrame([0]); tick++; }
  const ha = ap[0].s.ram(0), hb = ap[1].km.motor().ram(0);
  console.log('depois de sair: modos', ap.map(a => a.km.modo()), '| humanos', ha.r8(0x0203AD30), hb.r8(0x0203AD30), '| B voltou ao motor dele?', ap[1].km.motor() === ap[1].s, '| save do B intacto?', Buffer.from(ap[1].s.save(0)).equals(antesB), '| salas', ha.r16(K0 + 0x60), hb.r16(K0 + 0x60));
})().catch(e => { console.error(e); process.exit(1); });
