// Mini Master Hand do Kirby preto (tecla V). node mao.js <pasta> <caso>: soco | pedra | tiro | agarra | apanha | some | parado | devora (vira e aspira; engole; roleta) | passeio (anda para lá e para cá; mede trancos)
// corda: leva o Kirby para SALA (com plataforma pendurada, tipo 0x7B), bloco TX, TY, e ela serra. SOBE, DESCE = quadros em que ele fica em cima da plataforma
// blocos: SALA, TX, TY como na corda; ela tira os blocos em volta. MK=1 Meta Knight; CALMO=1 tira os inimigos de perto; ANDA=t o Kirby anda a partir de t (ANDAT quadros, PARA=R|L); PISA=x,y fica em pé nesse bloco
// CHEFE=0x3E põe esse chefe; T=quadros; LOG=1; HAB=n habilidade do Kirby; PASSO=n foto a cada n quadros
const fs = require('fs'), R = __dirname + '/../../../', FORA = process.argv[2], CASO = process.argv[3], E = process.env;
const { abre } = require('./base.js'), KC = require(R + 'kirbycoop.js');
const g = fs.readFileSync(E.JOGO || R + 'game.js', 'utf8'), i = g.indexOf('const AM_METAKNIGHT = ['), f = g.indexOf('function amMetaKnight(rom)');
const mk = new Function(g.slice(i, g.indexOf('];', i) + 2) + g.slice(f, g.indexOf('\n}', f) + 2) + 'return amMetaKnight;')();
const orig = new Uint8Array(fs.readFileSync(R + 'roms/Kirby & The Amazing Mirror (USA).gba')), rom = orig.slice(); if (!mk(rom)) throw new Error('hack não aplicou');
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + (E.SAVE || 'luan') + '.json').d, 'base64'));
const K0 = 0x02020EE0, KEY = 0x0203FFF0, LIG = 0x0203FFF4, ST = 0x0203CD00, FI = ST + 0xA0,  w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); }, s32 = (m, a) => m.r32(a) | 0;
(async () => {
  const W = await abre(1, [sv]), s = W.s, P = KC.patches, m = W.ram(0), Q = P.chamadas;
  for (const l of [P.patches, P.entra.patches]) for (const [o, b] of l) s.romWrite(o, new Uint8Array(b));
  for (let o = 0; o < rom.length; o += 2) if (rom[o] !== orig[o] || rom[o + 1] !== orig[o + 1]) s.romWrite(o, rom.slice(o, o + 2));
  if (E.CHEFE) { const r = new Uint8Array(8), d = new DataView(r.buffer); d.setInt16(0, -300, true); d.setInt16(2, -120, true); d.setUint16(4, 400, true); d.setUint16(6, 200, true);
    s.romWrite(0x8B4DCC + 0xC, new Uint8Array([+E.CHEFE])); s.romWrite(0x8B4DCC + 0x1A, r); }
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
  const chama = (fn, a) => { const n = m.r8(Q); w32(m, Q + 4 + 8 * n, fn | 1); w32(m, Q + 8 + 8 * n, a); m.w8(Q, n + 1); };
  m.w8(K0 + 0x103, +(E.HAB || 0)); m.w8(0x0203AD1C, 5); m.w8(K0 + 0xDF, 5); chama(0x0806F260, K0); chama(0x0806EFF8, K0); chama(0x0803E558, 0);
  for (let q = 0; q < 60; q++) W.step(['']);
  const viv = () => [...KC.objs(m)].filter(([, o]) => o.tipo <= 0x52 && o.hp > 0 && !(o.fl & 0x1000));
  const v = () => { m.w8(KEY, 1); W.step(['']); m.w8(KEY, 1); W.step(['']); m.w8(KEY, 0); W.step(['']); };
  const st = () => ({ ev: m.r8(ST), t: m.r8(ST + 1), hp: m.r8(ST + 2), inv: m.r8(ST + 3), cool: m.r8(ST + 4), x: s32(m, ST + 8) - s32(m, K0 + 0x40) >> 8, y: s32(m, ST + 12) - s32(m, K0 + 0x44) >> 8, pose: m.r8(ST + 29), at: m.r8(ST + 30), vr: m.r8(ST + 43), lig: m.r8(LIG) });
  if (CASO === 'corda' || CASO === 'blocos') { const EN = require('../entra.json'), B = EN.bloco, sala = +(E.SALA || 101); m.w16(B, K0 & 0xFFFF); w32(m, B, K0); w32(m, B + 4, sala); w32(m, B + 8, +(E.TX || 5)); w32(m, B + 12, +(E.TY || 5));
    w32(m, Q + 4, EN.leva); w32(m, Q + 8, B); m.w8(Q, 1); for (let q = 0; q < 300; q++) W.step(['']); console.log('na sala', m.r16(K0 + 0x60), 'Kirby em', s32(m, K0 + 0x40) >> 8, s32(m, K0 + 0x44) >> 8); }
  const NV = 0x02023530, larg = m.r16(NV + 0xBC) >> 4, alt = m.r16(NV + 0xBE) >> 4, mapa = 0x02024ED0 + 1950 * m.r8(NV + 0x65E), blk = () => { const r = new Map(); for (let y = 0; y < alt; y++) for (let x = 0; x < larg; x++) { const c = m.r8(mapa + y * larg + x); if (c >= 0xF0 && c <= 0xF7) r.set(x + ',' + y, c.toString(16)); } return r; };
  const calmo = () => { if (E.CALMO) for (const [a, o] of KC.objs(m)) if (o.tipo <= 0x52) { w32(m, a + 0x40, 0x800); w32(m, a + 0x44, 0x800); w32(m, a + 0x48, 0x800); w32(m, a + 0x4C, 0x800); } };
  if (E.MK) { m.w8(0x0203F9F4, 1); for (let q = 0; q < 60; q++) { calmo(); W.step(['']); } }
  let bl0 = blk(); if (CASO === 'blocos') console.log('sala', m.r16(K0 + 0x60), 'blocos na sala', bl0.size, 'Kirby no bloco', s32(m, K0 + 0x40) >> 12, s32(m, K0 + 0x44) >> 12);
  const plat = () => [...KC.objs(m)].filter(([, o]) => o.tipo === 0x7B).map(([a]) => a).filter(a => m.r16(a + 0x60) === m.r16(K0 + 0x60));
  if (!['some', 'parado', 'passeio', 'devora', 'corda', 'blocos'].includes(CASO)) for (let q = 0; q < 1500 && !viv().length; q++) W.step([(q / 300 | 0) % 2 ? (q % 40 < 8 ? 'L|A' : 'L') : (q % 40 < 8 ? 'R|A' : 'R')]);
  for (let q = 0; q < 60; q++) W.step(['']);
  const alvo = (viv()[0] || [0])[0], tela = new Uint8Array(153600), fotos = [], T = +(E.T || 170), PASSO = +(E.PASSO || 6);
  console.log(CASO, '| alvo', alvo.toString(16), alvo && 'tipo ' + m.r8(alvo + 0x82).toString(16) + ' vida ' + m.r16(alvo + 0x80), '| antes', JSON.stringify(st()));
  v(); const n = { soco: 0, pedra: 1, tiro: 2, agarra: 3 }[CASO]; if (E.ELEM) m.w8(FI + 24, E.ELEM - 1); let onde = [], xa0 = 0, ff = '', kb = '';
  let px = 0, py = 0, ux = 0, uy = 0, lado = -1, trancos = 0, trocas = 0, des = 0, viradas = 0, maior = 0; let hv = m.r16(alvo + 0x80), hm = m.r8(ST + 2), ev = -1, eventos = [], k0 = m.r8(K0 + 0x100);
  const lado0 = m.r32(K0 + 8) & 1, P0 = plat()[0] || 0; let py0 = s32(m, P0 + 0x44), pf = 0, xs = [];
  if (CASO === 'corda') console.log('plataformas', plat().map(a => a.toString(16) + ' em ' + (s32(m, a + 0x40) >> 8) + ',' + (s32(m, a + 0x44) >> 8) + ' rotina ' + m.r32(a + 0x78).toString(16) + ' caixa ' + [0x38, 0x39, 0x3A, 0x3B].map(k => m.r8(a + k) << 24 >> 24)).join(' | '));
  for (let t = 0; t < T; t++) {
    if (n !== undefined && m.r8(ST) === 0) m.w8(ST + 5, n + 3 & 255);   // VEZ: o próximo golpe é o do caso
    if (alvo && CASO !== 'apanha' && CASO !== 'corda' && CASO !== 'blocos' && !E.SOLTO && !(E.PARADO && m.r8(FI + 20)) && m.r8(ST) !== 5 && m.r8(alvo) === 1 && (m.r16(alvo + 0x80) << 16) > 0) { w32(m, alvo + 0x40, s32(m, K0 + 0x40) + (+(E.DX || 70) << 8)); w32(m, alvo + 0x44, s32(m, K0 + 0x44) + (+(E.DY || 0) << 8)); }
    if (CASO === 'apanha' && alvo) { m.w8(ST + 4, 200); w32(m, alvo + 0x40, s32(m, ST + 8)); w32(m, alvo + 0x44, s32(m, ST + 12)); }
    if (CASO === 'some' && (t === 60 || t === 100)) v();
    if (E.PAUSA && (t === 60 || t === 200)) { for (let q = 0; q < 6; q++) W.step(['START']); for (let q = 0; q < (t === 60 ? 134 : 0); q++) { W.step(['']); } if (t === 60) { s.video(0, tela); fotos.push(Buffer.from(tela)); for (let q = 0; q < 6; q++) W.step(['START']); for (let q = 0; q < 120; q++) W.step(['']); } }
    if (CASO === 'corda' && E.SOBE && P0 && t >= +E.SOBE && t < +E.DESCE) { w32(m, K0 + 0x40, s32(m, P0 + 0x40)); w32(m, K0 + 0x44, py0 - (8 << 8)); }   // Kirby em cima da plataforma de SOBE a DESCE
    calmo(); if (E.PISA) { const [x, y] = E.PISA.split(',').map(Number); if (t < 5) { w32(m, K0 + 0x40, (x * 16 + 8) << 8); w32(m, K0 + 0x44, (y * 16 - 9) << 8); } }
    if (CASO === 'corda' && t === +E.DESCE) w32(m, K0 + 0x40, s32(m, P0 + 0x40) + (44 << 8));
    W.step([CASO === 'blocos' ? (E.ANDA && t >= +E.ANDA && t < +E.ANDA + +(E.ANDAT || 60) ? E.PARA || 'L' : '') : CASO === 'devora' ? (t < 110 ? '' : t < 113 ? E.VIRA === '0' ? '' : (m.r32(K0 + 8) & 1 || t > 110 && lado0 ? 'R' : 'L') : t < 118 ? '' : t < (+E.SOLTA || 175) ? 'B' : t < 200 ? '' : t < 206 ? 'D' : t < 260 ? '' : t < 264 ? 'A' : '') : CASO === 'passeio' ? (t < 60 ? '' : (t / 170 | 0) % 2 ? (t % 50 < 8 ? 'L|A' : t % 90 < 60 ? 'L' : '') : (t % 50 < 8 ? 'R|A' : t % 90 < 60 ? 'R' : '')) : (CASO === 'parado' && E.ANDA && t > 40) ? (t % 40 < 8 ? 'R|A' : 'R') : E.ASPIRA && t >= +E.ASPIRA && t < +E.ASPIRA + 70 ? 'B' : E.LANCA && t === +E.LANCA ? (m.w8(K0 + 0x103, 0), 'B') : '']);
    { const x = s32(m, ST + 8) / 256, y = s32(m, ST + 12) / 256, vx = x - px, vy = y - py, a = Math.hypot(vx - ux, vy - uy), l = m.r8(ST + 28); if (t > 5) { const d = m.r32(ST + 48); if (d !== des) trocas++; des = d; if (a > 1.5) trancos++; maior = Math.max(maior, a); if (l !== lado) viradas++; } px = x; py = y; ux = vx; uy = vy; lado = l; }
    { const f = m.r8(FI + 20) + '/' + m.r8(FI + 21); if (f !== ff) { eventos.push(t + ':efeito ' + f); ff = f; } }
    if (CASO === 'devora') { const c = [m.r16(K0 + 0xD4), 'boca' + (m.r32(K0 + 8) >> 7 & 1), 'vai' + m.r8(K0 + 0xDD).toString(16), 'asp' + m.r8(K0 + 0xDE), 'hab' + m.r8(K0 + 0x103)], d = c.slice(1).join(' ').replace(/vai[23].|vai1.|vai.$/, 'vai*'); if (d !== kb) { eventos.push(t + ':' + c.join(' ')); kb = d; } }
    if (E.ASPIRA && t === +E.ASPIRA - 1) { w32(m, K0 + 8, m.r32(K0 + 8) & ~1); w32(m, alvo + 0x40, s32(m, K0 + 0x40) + (36 << 8)); w32(m, alvo + 0x44, s32(m, K0 + 0x44)); if (E.LIVRE) m.w8(ST + 4, 250); }
    if (E.ASPIRA && [0, 3, 12, 20].includes(t - E.ASPIRA)) eventos.push(t + ':kirby ' + m.r16(K0 + 0xD4) + ' lado' + (m.r32(K0 + 8) & 1) + ' alvo dx ' + (s32(m, alvo + 0x40) - s32(m, K0 + 0x40) >> 8) + ' 5C ' + m.r32(alvo + 0x5C).toString(16) + ' 68 ' + m.r32(alvo + 0x68).toString(16) + ' fl ' + m.r32(alvo + 8).toString(16) + ' C ' + m.r32(alvo + 0xC).toString(16) + ' fn ' + m.r32(alvo + 0x78).toString(16));
    if (E.ASPIRA) { const c = 'boca' + (m.r32(K0 + 8) >> 7 & 1) + ' vai' + m.r8(K0 + 0xDD).toString(16) + ' asp' + m.r8(K0 + 0xDE); if (c !== kb) { eventos.push(t + ':' + c); kb = c; } }
    if (P0 && CASO === 'corda') { const f = m.r32(P0 + 0x78), y = s32(m, P0 + 0x44); if (f !== pf) { eventos.push(t + ':plataforma ' + f.toString(16)); pf = f; } if (y !== py0 && py0 !== null) { eventos.push(t + ':plataforma CAINDO'); py0 = null; } if (m.r8(ST) === 10) xs.push(s32(m, ST + 8) - s32(m, P0 + 0x40) >> 8); }
    if (CASO === 'blocos') { const b = blk(); for (const [k, c] of bl0) if (b.get(k) !== c) eventos.push(t + ':TIROU ' + k + ' (' + c + ')'); bl0 = b; const qv = m.r8(ST + 152), qf = qv === 255 ? 'na mão' : qv ? 'voando' : 'sem'; if (qf !== kb) { eventos.push(t + ':bloco ' + qf); kb = qf; } }
    const z = st(); if (z.ev !== ev) { eventos.push(t + ':estado ' + z.ev); ev = z.ev; }
    if (z.hp !== hm) { eventos.push(t + ':mao ' + hm + '->' + z.hp); hm = z.hp; }
    if (alvo && m.r16(alvo + 0x80) !== hv) { eventos.push(t + ':alvo ' + (hv << 16 >> 16) + '->' + (m.r16(alvo + 0x80) << 16 >> 16)); hv = m.r16(alvo + 0x80); }
    if (E.LOG && m.r8(FI + 20) === 3 && t % 8 === 0) onde.push(s32(m, alvo + 0x40) - xa0 >> 8); if (m.r8(FI + 20) !== 3) xa0 = s32(m, alvo + 0x40);
    if (E.LOG === '2' && t % 5 === 0) console.log(t, JSON.stringify(z));
    if (t % PASSO === 0) { s.video(0, tela); fotos.push(Buffer.from(tela)); }
  }
  if (xs.length) console.log('   mão - corda (x):', xs.join(' '));
  if (E.CORES) console.log('cores', Array.from({ length: 16 }, (_, k) => m.r16(0x02022320 + 2 * k).toString(16)).join(' '));
  const x0 = s32(m, K0 + 0x40); for (let q = 0; q < 30; q++) W.step(['L']);
  if (E.LOG) console.log('   alvo andou sob efeito', onde.join(' ')); console.log('  ', eventos.join(' | ')); console.log('   trocas de desenho', trocas, 'em', T, 'quadros | trancos', trancos, 'maior', maior.toFixed(1), 'viradas', viradas); console.log('   sala', m.r16(K0 + 0x60), 'marca de vídeo', m.r16(0x030064B0 + 224), 'uso', Array.from({ length: 128 }, (_, k) => m.r16(0x030064B0 + 2 * k)).reduce((a, x) => a + x, 0)); console.log('   fim', JSON.stringify(st()), 'fotos', fotos.length, 'vida do Kirby', k0, m.r8(K0 + 0x100), 'jogo segue', s32(m, K0 + 0x40) !== x0);
  fs.writeFileSync(FORA + '/' + (E.NOME || CASO) + '.bin', Buffer.concat(fotos)); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
