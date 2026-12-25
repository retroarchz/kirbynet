// Coroa do Burning de enfeite no Kirby preto: um robô joga (anda, pula, voa, aspira, enche a boca, cospe, engole) e
// guarda um recorte de cada pose. Ao lado roda o mesmo jogo sem a coroa: posição, vida, habilidade e pose têm de ser iguais.
// node coroa.js <pasta das fotos> ; HAB=n = ganha essa habilidade a cada 500 quadros e larga ; SAVE=sandro|luan ; COR=5 ; Q=quadros ; SEM=1 = semente dos botões
const fs = require('fs'), R = __dirname + '/../../../', FORA = process.argv[2];
const { abre } = require('./base.js'), KC = require(R + 'kirbycoop.js');
const g = fs.readFileSync(process.env.JOGO || R + 'game.js', 'utf8'), i = g.indexOf('const AM_METAKNIGHT = ['), f = g.indexOf('function amMetaKnight(rom)');
const amMetaKnight = new Function(g.slice(i, g.indexOf('];', i) + 2) + g.slice(f, g.indexOf('\n}', f) + 2) + 'return amMetaKnight;')();
const orig = new Uint8Array(fs.readFileSync(R + 'roms/Kirby & The Amazing Mirror (USA).gba')), rom = orig.slice(); // JOGO=arquivo: outro game.js
if (!amMetaKnight(rom)) throw new Error('hack não aplicou');
const nome = process.env.SAVE || 'sandro', COR = +(process.env.COR || 5), Q = +(process.env.Q || 3000), SEM = +(process.env.SEM || 1);
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + nome + '.json').d, 'base64'));
const K0 = 0x02020EE0, s32 = (m, a) => m.r32(a) | 0, w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
let sem = SEM * 7919; const rnd = () => (sem = (sem * 1103515245 + 12345) >>> 0) / 4294967296;
async function jogo(semCoroa) {
  const W = await abre(1, [sv]), s = W.s, P = KC.patches;
  for (const l of [P.patches, P.entra.patches]) for (const [o, b] of l) s.romWrite(o, new Uint8Array(b));
  for (let o = 0; o < rom.length; o += 2) if (rom[o] !== orig[o] || rom[o + 1] !== orig[o + 1]) { if (semCoroa && o >= 0x3FA46 && o < 0x3FA50) continue; s.romWrite(o, rom.slice(o, o + 2)); }
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
  const m = W.ram(0), C = P.chamadas, chama = (fn, a) => { const n = m.r8(C); w32(m, C + 4 + 8 * n, fn | 1); w32(m, C + 8 + 8 * n, a); m.w8(C, n + 1); };
  m.w8(0x0203FFEC, process.env.SEMCOROA ? 0 : 1); m.w8(K0 + 0x103, 0); m.w8(0x0203AD1C, COR); m.w8(K0 + 0xDF, COR); chama(0x0806F260, K0); chama(0x0806EFF8, K0); chama(0x0803E558, 0);
  for (let q = 0; q < 60; q++) W.step(['']);
  return { W, m, chama };
}
const bichos = (m) => [...KC.objs(m)].filter(([, o]) => o.tipo <= 0x52 && o.hp > 0 && !(o.fl & 0x1000)).map(([a]) => ({ x: s32(m, a + 0x40) >> 8, y: s32(m, a + 0x44) >> 8 }));
const est = (m) => [m.r16(K0 + 0x60), s32(m, K0 + 0x40), s32(m, K0 + 0x44), m.r8(K0 + 0x103), m.r16(K0 + 0xD4), m.r32(K0 + 8), m.r8(K0 + 0x100)].join();
// o desenho da coroa na memória de vídeo é mesmo o da coroa? (o vento de aspirar já escreveu por cima dela)
const r32 = (o) => (rom[o] | rom[o + 1] << 8 | rom[o + 2] << 16 | rom[o + 3] << 24) >>> 0, TB = (n) => r32(0x3B909C + 4 * n) - 0x08000000;
const C5 = rom[0xF442CC + 10] | rom[0xF442CC + 11] << 8, C13 = rom[0xF442CC + 26] | rom[0xF442CC + 27] << 8;
const blocosDe = new Map(), blocos = (an, va) => { const k = an << 8 | va; if (blocosDe.has(k)) return blocosDe.get(k);
  let p = r32(r32(TB(0) + 4 * an) - 0x08000000 + 4 * va) - 0x08000000; const L = [], T = { [-1]: 3, [-2]: 3 };
  for (let n = 0; n < 200; n++) { const c = r32(p) | 0; if (c >= 0) { p += 8; continue; } if (c === -1) L.push([TB(4) + 32 * r32(p + 4), 32 * r32(p + 8)]); if (!T[c]) break; p += 4 * T[c]; }
  blocosDe.set(k, L); return L; };
const desenhoOk = (s, m, an, va) => { const v = m.r32(K0 + 0xA4); return blocos(an, va).some(([o, n]) => { for (let k = 0; k < n; k += 2) if (s.read16(0, v + k) !== (rom[o + k] | rom[o + k + 1] << 8)) return false; return true; }); };
(async () => {
  const A = await jogo(false), B = await jogo(true), m = A.m, fotos = [], visto = new Map(), cont = {}, tela = new Uint8Array(240 * 160 * 4);
  let nd = 0, ud = -1, cheio0 = 0, tc = 0, dif = -1, rumo = 'R', xa = 0, parado = 0, salas = new Set(), habs = new Set(), comeu = 0, plano = [], erroPal = 0, erroRes = 0, erroPorta = 0, erroDes = {}, ruim = 0, semCh = {};
  for (let t = 0; t < Q; t++) {
    const x = s32(m, K0 + 0x40) >> 8, y = s32(m, K0 + 0x44) >> 8, cheio = m.r32(K0 + 8) & 0x80, hab = m.r8(K0 + 0x103);
    if (cheio && !cheio0) { comeu++; tc = t; } cheio0 = cheio;
    if (process.env.HAB && t % 500 === 200 && !hab && !cheio) for (const J of [A, B]) { J.m.w8(K0 + 0x103, +process.env.HAB); J.chama(0x0806F260, K0); J.chama(0x0806EFF8, K0); J.chama(0x0803E558, 0); }
    let tec = '';
    if (hab) tec = t % 40 < 5 ? 'SELECT' : '';                                    // larga a habilidade
    else if (cheio) { const k = t - tc;                                           // boca cheia: anda, pula, abaixa; cospe ou engole
      tec = k < 40 ? '' : k < 100 ? 'R' : k < 150 ? 'L' : k < 170 ? 'L|A' : k < 230 ? '' : k < 250 ? 'R|A' : k < 300 ? 'R' : (comeu & 1) ? (k % 30 < 4 ? 'B' : '') : (k % 30 < 4 ? 'D' : ''); }
    else { const v = bichos(m).filter(b => Math.abs(b.y - y) < 40).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0], d = v ? v.x - x : 0;
      if (v && Math.abs(d) < 160 && t % 700 < 480) tec = Math.abs(d) > 48 ? (d > 0 ? 'R' : 'L') : (t % 120 < 100 ? 'B' : (d > 0 ? 'R' : 'L'));
      else { if (!plano.length) { const r = rnd(); if (Math.abs(x - xa) < 6) rumo = rumo === 'R' ? 'L' : 'R'; xa = x;
          plano = r < .3 ? Array(50).fill(rumo) : r < .5 ? [...Array(8).fill(rumo + '|A'), ...Array(6).fill(rumo), ...Array(8).fill(rumo + '|A'), ...Array(30).fill(rumo)] : r < .62 ? Array(25).fill('U') : r < .75 ? [...Array(60)].map((_, k) => k % 14 < 6 ? rumo + '|U' : rumo) : r < .82 ? Array(20).fill('D') : r < .9 ? Array(140).fill('B') : Array(20).fill(''); }
        tec = plano.shift(); } }
    A.W.step([tec]); B.W.step([tec]);
    if (est(A.m) !== est(B.m)) { nd++; ud = t; } if (dif < 0 && est(A.m) !== est(B.m)) { dif = t; console.log('DIFERENTE no quadro', t, est(A.m), '|', est(B.m)); }
    const p = m.r16(K0 + 0xD4), e = m.r8(K0 + 0xE0), ch = m.r16(K0 + 0xA4 + 0xC), va = m.r8(K0 + 0xA4 + 0x1A), qd = m.r8(K0 + 0x10 + 0x1A) + ':' + m.r16(K0 + 0x10 + 0x14 + 2);
    salas.add(m.r16(K0 + 0x60)); habs.add(m.r8(K0 + 0x103));
    if (m.r8(K0 + 0x103) === 0 && COR === 5 && p <= 122 && !ch) semCh[p] = 1;
    if (COR === 5 && ch && !m.r8(K0 + 0x103) && !(m.r32(0x03002440) & 0x20000) && (m.r16(0x03002C60 + 0x80 + 10) !== C5 || m.r16(0x03002C60 + 0x80 + 26) !== C13)) { erroPal++; if (m.r16(0x02022320 + 0x80 + 10) !== C5) erroRes++; if (p === 42 || m.r32(K0 + 8) & 0x1000000) erroPorta++; }
    if (ch && COR === 5 && !m.r8(K0 + 0x103) && !(m.r32(K0 + 0xAC) & 0x80000) && !desenhoOk(A.W.s, m, ch, va)) { if (ruim) erroDes[p] = (erroDes[p] || 0) + 1; ruim = 1; } else ruim = 0;   // 1 quadro só = o desenho novo entra na tela no próximo
    const k = (cheio ? 'c' : '') + p, n = cont[k] = (cont[k] || 0) + 1;
    if (n <= 40 && n % 3 === 2 && n < 30) { A.W.s.video(0, tela); const sx = (m.r16(K0 + 0x10 + 0x10) << 16 >> 16), sy = (m.r16(K0 + 0x10 + 0x12) << 16 >> 16), r = Buffer.alloc(48 * 48 * 4);
      for (let yy = 0; yy < 48; yy++) for (let xx = 0; xx < 48; xx++) { const X = sx - 24 + xx, Y = sy - 34 + yy; if (X >= 0 && Y >= 0 && X < 240 && Y < 160) Buffer.from(tela.buffer, (Y * 240 + X) * 4, 4).copy(r, (yy * 48 + xx) * 4); }
      fotos.push([(cheio ? 1000 : 0) + p, n, m.r8(K0 + 0x103)]); (visto.b = visto.b || []).push(r); }
  }
  const nf = FORA + '/coroa_' + nome + '_' + COR + '_' + SEM; fs.writeFileSync(nf + '.bin', Buffer.concat(visto.b)); fs.writeFileSync(nf + '.json', JSON.stringify(fotos));
  console.log(nome, 'cor', COR, 'semente', SEM, '| igual ao jogo sem a coroa:', dif < 0, nd ? `(${nd} quadros, último ${ud})` : '', '| comeu', comeu, '| salas', [...salas].join(), '| habilidades', [...habs].join(), '| poses', Object.keys(cont).join(' '), '| sem coroa nas poses', Object.keys(semCh).join(' ') || 'nenhuma', '| quadros com a cor da coroa errada:', erroPal, `(na reserva ${erroRes}, passando por espelho/porta ${erroPorta})`, '| quadros com o desenho da coroa estragado:', JSON.stringify(erroDes));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
