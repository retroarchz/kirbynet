// Tecla C do Kirby preto (aponta e solta o raio). node aponta.js <pasta> <caso>: inimigo | forte | amigo | ar | esquerda | cor | habilidade | segura
// SEMCOROA=1 PRESO=1: o inimigo fica preso em raios roxos (T=400); DE_NOVO=t aponta outra vez; ANDA=1 o Kirby encosta nele; ASPIRA=t aspira
const fs = require('fs'), R = __dirname + '/../../../', FORA = process.argv[2], CASO = process.argv[3];
const { abre } = require('./base.js'), KC = require(R + 'kirbycoop.js');
const g = fs.readFileSync(R + 'game.js', 'utf8'), i = g.indexOf('const AM_METAKNIGHT = ['), f = g.indexOf('function amMetaKnight(rom)');
const mk = new Function(g.slice(i, g.indexOf('];', i) + 2) + g.slice(f, g.indexOf('\n}', f) + 2) + 'return amMetaKnight;')();
const orig = new Uint8Array(fs.readFileSync(R + 'roms/Kirby & The Amazing Mirror (USA).gba')), rom = orig.slice(); if (!mk(rom)) throw new Error('hack não aplicou');
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + (process.env.SAVE || 'sandro') + '.json').d, 'base64'));
const K0 = 0x02020EE0, KSZ = 0x1A8, C = 0x0203FFB8, w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); }, s32 = (m, a) => m.r32(a) | 0;
if (process.env.FORCA) for (let o = 0xF4A000; o < 0xF4A800; o += 4) if (rom[o] === 7 && rom[o + 1] === 4 && rom[o + 2] === 0 && rom[o + 3] === 0x20) { rom[o] = +process.env.FORCA; console.log('força', rom[o]); }
(async () => {
  const W = await abre(1, [sv]), s = W.s, P = KC.patches, m = W.ram(0), Q = P.chamadas;
  for (const l of [P.patches, P.entra.patches]) for (const [o, b] of l) s.romWrite(o, new Uint8Array(b));
  for (let o = 0; o < rom.length; o += 2) if (rom[o] !== orig[o] || rom[o + 1] !== orig[o + 1]) s.romWrite(o, rom.slice(o, o + 2));
  if (process.env.CHEFE) {   // o 1º Waddle Dee da sala 803 vira esse chefe (como no solochefe.js); use SAVE=luan
    const r = new Uint8Array(8), d = new DataView(r.buffer); d.setInt16(0, -300, true); d.setInt16(2, -120, true); d.setUint16(4, 400, true); d.setUint16(6, 200, true);
    s.romWrite(0x8B4DCC + 0xC, new Uint8Array([+process.env.CHEFE])); s.romWrite(0x8B4DCC + 0x1A, r); }
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
  const chama = (fn, a) => { const n = m.r8(Q); w32(m, Q + 4 + 8 * n, fn | 1); w32(m, Q + 8 + 8 * n, a); m.w8(Q, n + 1); };
  const cor = CASO === 'cor' ? 0 : 5, hab = CASO === 'habilidade' ? 1 : 0;
  m.w8(0x0203FFEC, process.env.SEMCOROA ? 0 : 1); m.w8(K0 + 0x103, hab); m.w8(0x0203AD1C, cor); m.w8(K0 + 0xDF, cor); chama(0x0806F260, K0); chama(0x0806EFF8, K0); chama(0x0803E558, 0);
  for (let q = 0; q < 60; q++) W.step(['']);
  if (CASO === 'esquerda') { for (let q = 0; q < 14; q++) W.step(['L']); for (let q = 0; q < 30; q++) W.step(['']); }
  if (CASO === 'ar') { W.step(['A']); for (let q = 0; q < 14; q++) W.step(['A']); }
  const vivos = () => [...KC.objs(m)].filter(([, o]) => o.tipo <= 0x52 && o.hp > 0 && !(o.fl & 0x1000));
  if (!['amigo', 'cor', 'habilidade', 'ar', 'esquerda'].includes(CASO)) for (let q = 0; q < 1500 && !vivos().length; q++) W.step([(q / 300 | 0) % 2 ? (q % 40 < 8 ? 'L|A' : 'L') : (q % 40 < 8 ? 'R|A' : 'R')]);
  for (let q = 0; q < 200 && (m.r16(K0 + 0xD4) !== 0 || q < 20); q++) W.step(['']);
  const lado = m.r32(K0 + 8) & 1 ? -1 : 1, viv = () => [...KC.objs(m)].filter(([, o]) => o.tipo <= 0x52 && o.hp > 0 && !(o.fl & 0x1000));
  const alvo = CASO === 'amigo' ? 0 : (viv()[0] || [0])[0];
  console.log(CASO, process.env.CHEFE || '', '| inimigos na sala', viv().length, 'alvo', alvo.toString(16), 'tipo', alvo && m.r8(alvo + 0x82).toString(16));
  const poe = () => { const x = s32(m, K0 + 0x40) + (process.env.DX ? process.env.DX * 256 : lado * 0x3800), y = s32(m, K0 + 0x44) + (process.env.DY || 0) * 256;   // DX, DY: alvo em outro lugar (teleguiado)
    if (CASO === 'amigo') { w32(m, K0 + KSZ + 0x40, x); w32(m, K0 + KSZ + 0x44, y); } else if (alvo) { w32(m, alvo + 0x40, x); w32(m, alvo + 0x44, y); } };
  if (CASO === 'forte' && alvo) m.w16(alvo + 0x80, 900);
  const vida = () => CASO === 'amigo' ? (m.r8(K0 + KSZ + 0x100) << 24 >> 24) : alvo ? (m.r16(alvo + 0x80) << 16 >> 16) : null;
  const v0 = vida(), minha = m.r8(K0 + 0x100), tela = new Uint8Array(153600), fotos = [], log = [], poses = new Set(); let vv = v0, bateu = -1, tiros = 0, tem = false;
  // TAPA=F0 (ou outro bloco, em hexa): cerca o alvo com esse bloco; ABRE=1 deixa a casa de cima aberta
  const anel = []; if (process.env.TAPA) { poe(); const N = 0x02023530, L = m.r16(N + 0xBC) >> 4, M = 0x02024ED0 + 1950 * m.r8(N + 0x65E), ax = s32(m, alvo + 0x40) >> 12, ay = s32(m, alvo + 0x44) >> 12;
    for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if ((x || y) && !(process.env.ABRE && !x && y < 0)) { const e = M + (ay + y) * L + ax + x; m.w8(e, parseInt(process.env.TAPA, 16)); anel.push(e); } }
  const FR = 0x0203D000, ev = []; let ult = '', xs = [], pres = 0;
  for (let t = 0; t < +(process.env.T || 110); t++) {
    if (bateu < 0 && t % 45 < 40 && !process.env.SOLTO && !(process.env.PRESO && t > 8)) poe();
    m.w8(C, t < (CASO === 'segura' ? 100 : 4) || (process.env.VEZES && t % 45 < 4) || (process.env.DE_NOVO && t >= +process.env.DE_NOVO && t < +process.env.DE_NOVO + 4) ? 1 : 0); W.step([process.env.ANDA && t > 60 && t < 130 ? (lado > 0 ? 'R' : 'L') : process.env.ASPIRA && t >= +process.env.ASPIRA && t < +process.env.ASPIRA + 70 ? 'B' : '']);
    if (process.env.PRESO) { const q = 'fase ' + m.r8(FR + 20) + ' vida ' + vida() + ' contato ' + (m.r32(alvo + 0x68) & 7) + ' minha ' + m.r8(K0 + 0x100) + ' boca ' + (m.r32(K0 + 8) >> 7 & 1); if (q !== ult) { ev.push(t + ': ' + q); ult = q; } if (m.r8(FR + 20) === 3) { pres++; xs.push(s32(m, alvo + 0x40) >> 8); } }
    const p = m.r16(K0 + 0xD4); poses.add(p);
    if (process.env.LOG) { const n = m.r8(0x03002E7C); for (let k = 0; k < n; k++) { const T = m.r32(0x03002560 + 4 * k), o = m.r16(T + 6), a = m.r16(T + 0x12) & 0x10 ? 0x02000000 + o * 4 : 0x03000000 + o; if (o && m.r8(a) === 2 && m.r32(a + 0x70) === K0) console.log(t, a.toString(16), 'x', s32(m, a + 0x40) - s32(m, K0 + 0x40) >> 8, 'vx', m.r16(a + 0x50).toString(16), 'fl', m.r32(a + 8).toString(16), 'u62', m.r8(a + 0x62).toString(16), 'u5c', m.r32(a + 0x5C).toString(16), 'u58', m.r32(a + 0x58).toString(16), 'u6c', m.r32(a + 0x6C).toString(16), 'an', m.r16(a + 0x1C).toString(16), m.r8(a + 0x2A), 'poder', m.r8(a + 0x63), [0x78, 0x7C, 0x80, 0x84].map(z => m.r32(a + z).toString(16)).join()); } } if (p === 52 && !tem) tiros++; tem = p === 52;
    if (process.env.VEZES && vida() !== vv) { log.push(t + ':' + vida()); vv = vida(); } if (bateu < 0 && vida() !== v0) { bateu = t; log.push(['vida', v0, '->', vida(), 'no quadro', t].join(' ')); }
    if (t < (process.env.VEZES || process.env.PRESO ? 9e9 : 44) && t % (process.env.VEZES ? 15 : process.env.PRESO ? 5 : 2) === 0) { s.video(0, tela); fotos.push(Buffer.from(tela)); }
  }
  if (anel.length) console.log('blocos em volta do alvo que ficaram', anel.filter(e => m.r8(e) === parseInt(process.env.TAPA, 16)).length, 'de', anel.length);
  const x0 = s32(m, K0 + 0x40); for (let q = 0; q < 30; q++) W.step([lado > 0 ? 'L' : 'R']);
  console.log(process.env.CHEFE || '', log.join(' | ') || 'vida não mudou', '| poses', [...poses].join(), '| tiros', tiros, '| minha vida', minha, '->', m.r8(K0 + 0x100), '| anda depois', s32(m, K0 + 0x40) !== x0, '| ainda existe', alvo ? viv().some(([a]) => a === alvo) : '-');
  if (process.env.PRESO) console.log(ev.join(' | '), '\n   quadros preso', pres, 'x do inimigo de', Math.min(...xs), 'a', Math.max(...xs));
  fs.writeFileSync(FORA + '/' + (process.env.NOME || '') + CASO + (process.env.CHEFE || '') + '.bin', Buffer.concat(fotos)); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
