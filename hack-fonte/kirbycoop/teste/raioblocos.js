// O raio do Kirby preto contra os blocos do cenário. node raioblocos.js <pasta> <nome> : fileira com os 8 tipos (F0..F7) na frente dele.
// SALA=121 X=6 Y=6 (LADO=-1): sala de verdade do jogo, em pé nesse bloco. SEMCOROA=1: coroa desligada (nada pode quebrar).
// FIXO=1 segura ele no ar no bloco Y. PAREDE=1 (sala 170): puxa o interruptor depois do tiro (o resto da parede tem de cair).
// A coroa liga pela tecla 1 (0x0203FFE4), como no site.
const fs = require('fs'), R = __dirname + '/../../../', FORA = process.argv[2], NOME = process.argv[3], E = process.env;
const { abre } = require('./base.js'), KC = require(R + 'kirbycoop.js');
const g = fs.readFileSync(process.env.JOGO || R + 'game.js', 'utf8'), i = g.indexOf('const AM_METAKNIGHT = ['), f = g.indexOf('function amMetaKnight(rom)');
const mk = new Function(g.slice(i, g.indexOf('];', i) + 2) + g.slice(f, g.indexOf('\n}', f) + 2) + 'return amMetaKnight;')();
const orig = new Uint8Array(fs.readFileSync(R + 'roms/Kirby & The Amazing Mirror (USA).gba')), rom = orig.slice(); if (!mk(rom)) throw new Error('hack não aplicou');
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + (E.SAVE || 'luan') + '.json').d, 'base64'));
const K0 = 0x02020EE0, C = 0x0203FFB8, NIVEL = 0x02023530, w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); }, s32 = (m, a) => m.r32(a) | 0;
(async () => {
  const W = await abre(1, [sv]), s = W.s, P = KC.patches, m = W.ram(0), Q = P.chamadas;
  for (const l of [P.patches, P.entra.patches]) for (const [o, b] of l) s.romWrite(o, new Uint8Array(b));
  for (let o = 0; o < rom.length; o += 2) if (rom[o] !== orig[o] || rom[o + 1] !== orig[o + 1]) s.romWrite(o, rom.slice(o, o + 2));
  if (E.SALA) for (const de of [801, 803]) s.romWrite(0x9331AC + 0x28 * de, orig.slice(0x9331AC + 0x28 * +E.SALA, 0x9331AC + 0x28 * +E.SALA + 0x28));
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
  const chama = (fn, a) => { const n = m.r8(Q); w32(m, Q + 4 + 8 * n, fn | 1); w32(m, Q + 8 + 8 * n, a); m.w8(Q, n + 1); };
  m.w8(K0 + 0x103, 0); m.w8(0x0203AD1C, 5); m.w8(K0 + 0xDF, 5); chama(0x0806F260, K0); chama(0x0806EFF8, K0); chama(0x0803E558, 0);
  for (let q = 0; q < 60; q++) W.step(['']);
  const larg = m.r16(NIVEL + 0xBC) >> 4, mapa = 0x02024ED0 + 1950 * m.r8(NIVEL + 0x65E), col = (x, y) => m.r8(mapa + y * larg + x);
  if (E.MAPA) { const alt = m.r16(NIVEL + 0xBE) >> 4; for (let y = 0; y < alt; y++) console.log(String(y).padStart(2) + ' ' + Array.from({ length: Math.min(larg, 110) }, (_, x) => { const c = col(x, y); return c === 0 ? '.' : c >= 0xF0 && c < 0xF8 ? String(c - 0xF0) : c >= 0xF8 ? '?' : '#'; }).join('')); process.exit(0); }
  const passo = W.step.bind(W); if (E.FIXO) W.step = (k) => { const x = (+E.X * 16 + 8) << 8, y = (+E.Y * 16 + 8) << 8; if (!solta) for (const [d, v] of [[0x40, x], [0x44, y], [0x48, x], [0x4C, y], [0x50, 0]]) w32(m, K0 + d, v); return passo(k); };
  let solta = false;
  if (E.X) { const x = (+E.X * 16 + 8) << 8, y = (+E.Y * 16 + 8) << 8; for (let q = 0; q < 90; q++) { w32(m, K0 + 0x40, x); w32(m, K0 + 0x44, y); w32(m, K0 + 0x48, x); w32(m, K0 + 0x4C, y); m.w16(K0 + 0x50, 0); m.w16(K0 + 0x52, 0); W.step(['']); } }
  if (+E.LADO < 0) { for (let q = 0; q < 3; q++) W.step(['L']); }
  for (let q = 0; q < 100; q++) W.step(['']);
  m.w8(0x0203FFE4, E.SEMCOROA ? 0 : 1); W.step(['']); m.w8(0x0203FFE4, 0); W.step(['']);
  const kx = s32(m, K0 + 0x40) >> 12, ky = s32(m, K0 + 0x44) >> 12, lado = m.r32(K0 + 8) & 1 ? -1 : 1, alvo = [];
  console.log(NOME, '| sala', m.r16(K0 + 0x60), 'largura', larg, 'Kirby em', kx, ky, 'lado', lado, 'coroa', m.r8(0x0203FFEC), 'desenho', m.r16(K0 + 0xE0));
  if (!E.SALA) {
    const b = [];   // lista da sala: 18 bytes por bloco, tipo 1
    for (let k = 0; k < 8; k++) { const x = kx + lado * (3 + k); alvo.push([x, ky]); m.w8(mapa + ky * larg + x, 0xF0 + k); b.push(1, 0xF0 + k, x, ky, 18, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0); }
    s.romWrite(0xFF0000, new Uint8Array([...b, 0, 0])); w32(m, NIVEL + 0x1E0, 0x08FF0000);
  } else for (let y = Math.max(0, ky - 3); y <= ky + 6; y++) for (let x = kx - 12; x <= kx + 12; x++) if (x >= 0 && x < larg && y >= 0 && col(x, y) >= 0xF0 && col(x, y) <= 0xF7) alvo.push([x, y]);
  const objs = () => [...KC.objs(m)].filter(([, o]) => o.tipo > 0x52).map(([a, o]) => o.tipo.toString(16) + '@' + (s32(m, a + 0x40) >> 12) + ',' + (s32(m, a + 0x44) >> 12)).join(' ');
  console.log('  objetos antes:', objs());
  let bicho = 0; if (E.IX) { const v = [...KC.objs(m)].filter(([, o]) => o.tipo <= 0x52 && o.hp > 0); bicho = (v[0] || [0])[0]; console.log('  inimigos', v.map(([a, o]) => o.tipo.toString(16) + '@' + (s32(m, a + 0x40) >> 12) + ',' + (s32(m, a + 0x44) >> 12)).join(' ')); }
  const poeb = () => { if (bicho && m.r8(bicho) === 1) { w32(m, bicho + 0x40, (+E.IX * 16 + 8) << 8); w32(m, bicho + 0x44, (+E.IY * 16 + 8) << 8); } };
  if (bicho) for (let q = 0; q < 3; q++) { poeb(); W.step(['']); }
  const vb = () => bicho && m.r8(bicho) === 1 ? m.r16(bicho + 0x80) : 0, vb0 = vb(); let bateu = -1;
  const antes = alvo.map(([x, y]) => col(x, y)), tela = new Uint8Array(153600), fotos = [], quando = alvo.map(() => -1);
  s.video(0, tela); fotos.push(Buffer.from(tela));
  let idade = 0, parou = 0; const vivo = () => { const n = m.r8(0x03002E7C); for (let k = 0; k < n; k++) { const T = m.r32(0x03002560 + 4 * k), o = m.r16(T + 6), a = m.r16(T + 0x12) & 0x10 ? 0x02000000 + o * 4 : 0x03000000 + o; if (o && m.r8(a) === 2 && m.r32(a + 0x70) === K0 && m.r8(a + 0x63) === 100 && !(m.r32(a + 8) & 0x1000)) return true; } return false; }; const rota = [];
  let q0 = m.r32(0x03002E7C), tiro = 0, ultimo = 0;
  for (let t = 0; t < 130; t++) {
    if (bateu < 0) { if (!E.SOLTO) poeb(); } m.w8(C, t < 4 ? 1 : 0); W.step(['']); if (bicho && bateu < 0 && vb() !== vb0) { bateu = t; console.log('  inimigo atingido no t', t, 'vida', vb0, '->', vb()); }
    alvo.forEach(([x, y], k) => { if (quando[k] < 0 && col(x, y) !== antes[k]) quando[k] = t; });
    const n = m.r8(0x03002E7C); for (let k = 0; k < n; k++) { const T = m.r32(0x03002560 + 4 * k), o = m.r16(T + 6), a = m.r16(T + 0x12) & 0x10 ? 0x02000000 + o * 4 : 0x03000000 + o; if (o && m.r8(a) === 2 && m.r32(a + 0x70) === K0 && m.r8(a + 0x63) === 100) { if (E.LOG) console.log('   t', t, 'em', s32(m, a + 0x40) >> 8, s32(m, a + 0x44) >> 8, 'tipo', m.r8(0x0203C800 + 128 * m.r8(0x0203CC00) + 2), 'x', (s32(m, a + 0x40) - s32(m, K0 + 0x40)) >> 8, 'flags', (m.r32(a + 8) >>> 0).toString(16), 'parede', m.r8(a + 0x62), m.r8(a + 0x57).toString(16), 'pedra', m.r8(a + 0x88), 'f', m.r32(a + 0x78).toString(16), m.r32(a + 0x7C).toString(16), 'em', a.toString(16)); tiro++; ultimo = (s32(m, a + 0x40) - s32(m, K0 + 0x40)) >> 8; } }
    { const r = 0x0203C800 + 128 * m.r8(0x0203CC00), v = m.r8(r + 8), q = r + 44 + 4 * (v & 7); if (E.LOG && v && v === idade && m.r8(0x0203CC00 + 0) >= 0 && vivo()) parou++; if (E.LOG && v && v !== idade) { idade = v; rota.push(m.r16(q) + ',' + m.r16(q + 2) + (m.r8(r + 2) ? '' : '*')); } }
    if (t % (E.FINO ? 2 : 3) === 0 && t < 66) { s.video(0, tela); fotos.push(Buffer.from(tela)); }
  }
  { const r = 0x0203C800 + 128 * (m.r8(0x0203CC00)); if (E.LOG) console.log('  rota', rota.join(' '), '| quadros em que o jogo engasgou', parou); console.log('  guia: passos', m.r8(r), 'tipo', m.r8(r + 2), 'idade', m.r8(r + 8), 'caminho', Array.from({ length: m.r8(r) }, (_, k) => 'DCEB'[m.r8(r + 20 + k)]).join('')); }
  console.log('  blocos', alvo.map(([x, y], k) => antes[k].toString(16) + '@' + (x - kx) + ',' + (y - ky) + (quando[k] < 0 ? ' FICOU' : ' quebrou t' + quando[k])).join(' | '), '| raio durou', tiro, 'foi até', ultimo, 'px');
  console.log('  objetos depois:', objs());
  if (E.PAREDE) { for (const [a, o] of KC.objs(m)) if (o.tipo === 0x91) { s.romWrite(m.r32(a + 0xB0) - 0x08000000 + 0xF, new Uint8Array([0, 0])); if (E.PAREDE === '2') m.w8(mapa + 6 * larg + 4, 0);  } for (let q = 0; q < 90; q++) W.step(['']); console.log('  interruptor puxado, parede:', [6, 7, 8].map(y => col(4, y).toString(16)).join(' ')); }
  solta = true; const x0 = s32(m, K0 + 0x40); for (let q = 0; q < 40; q++) W.step([lado > 0 ? 'R' : 'L']); console.log('  jogo segue: andou', (s32(m, K0 + 0x40) - x0) >> 8, 'px, vida', m.r8(K0 + 0x100));
  fs.writeFileSync(FORA + '/' + NOME + '.bin', Buffer.concat(fotos)); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
