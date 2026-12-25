// Segura o B parado (aspirar) e guarda quadros seguidos: node aspira.js <pasta> ; SAVE ; COR  ; ESQ=1 = virado para a esquerda
// VOO=1 = em vez disso voa, solta o ar e cai ; TROCA=1 = confere que o corpo de soltar o ar só vale para o preto sem habilidade
const fs = require('fs'), R = __dirname + '/../../../';
const { abre } = require('./base.js'), KC = require(R + 'kirbycoop.js');
const g = fs.readFileSync(R + 'game.js', 'utf8'), i = g.indexOf('const AM_METAKNIGHT = ['), f = g.indexOf('function amMetaKnight(rom)');
const mk = new Function(g.slice(i, g.indexOf('];', i) + 2) + g.slice(f, g.indexOf('\n}', f) + 2) + 'return amMetaKnight;')();
const orig = new Uint8Array(fs.readFileSync(R + 'roms/Kirby & The Amazing Mirror (USA).gba')), rom = orig.slice(); mk(rom);
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + (process.env.SAVE || 'luan') + '.json').d, 'base64'));
const K0 = 0x02020EE0, COR = +(process.env.COR || 5), w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
(async () => {
  const W = await abre(1, [sv]), s = W.s, P = KC.patches, m = W.ram(0), C = P.chamadas;
  for (const l of [P.patches, P.entra.patches]) for (const [o, b] of l) s.romWrite(o, new Uint8Array(b));
  for (let o = 0; o < rom.length; o += 2) if (rom[o] !== orig[o] || rom[o + 1] !== orig[o + 1]) s.romWrite(o, rom.slice(o, o + 2));
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
  const chama = (fn, a) => { const n = m.r8(C); w32(m, C + 4 + 8 * n, fn | 1); w32(m, C + 8 + 8 * n, a); m.w8(C, n + 1); };
  m.w8(0x0203FFEC, process.env.SEMCOROA ? 0 : 1); m.w8(K0 + 0x103, 0); m.w8(0x0203AD1C, COR); m.w8(K0 + 0xDF, COR); chama(0x0806F260, K0); chama(0x0806EFF8, K0); chama(0x0803E558, 0);
  for (let q = 0; q < 60; q++) W.step(['']); for (let q = 0; q < 12 && process.env.ESQ; q++) W.step(['L']); for (let q = 0; q < 30 && process.env.ESQ; q++) W.step(['']);
  if (process.env.TROCA) {
    const tab = () => { const p = 0x02021590 + 4 * 36; return m.r16(p).toString(16) + '/' + m.r8(p + 2); }, voa = () => { const v = new Set(); for (let t = 0; t < 130; t++) { W.step([t < 70 && t % 14 < 7 ? 'A' : t >= 80 && t < 86 ? 'B' : '']); if (m.r16(K0 + 0xD4) === 36) v.add(m.r16(K0 + 0x10 + 0xC).toString(16) + '/' + m.r8(K0 + 0x10 + 0x1A)); } return [...v].join(); };
    console.log('preto', tab(), 'corpo ao soltar', voa()); m.w8(K0 + 0xDF, 0); for (let q = 0; q < 60; q++) W.step(['']); console.log('rosa', tab(), voa());
    m.w8(K0 + 0xDF, 5); W.step(['']); W.step(['']); console.log('preto de novo', tab(), voa()); m.w8(K0 + 0x103, 1); chama(0x0806F260, K0); for (let q = 0; q < 60; q++) W.step(['']); console.log('com habilidade', tab(), voa()); process.exit(0);
  }
  const out = [], tela = new Uint8Array(153600), log = [];
  for (let t = 0; t < 130; t++) {
    W.step([process.env.VOO ? (t < 70 && t % 14 < 7 ? 'A' : t >= 80 && t < 86 ? 'B' : '') : 'B']); if (!process.env.VOO && !(t < 36 || t >= 44 && t < 68)) continue;
    s.video(0, tela); const sx = m.r16(K0 + 0x20) << 16 >> 16, sy = m.r16(K0 + 0x22) << 16 >> 16, r = Buffer.alloc(9216);
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) { const X = sx - 24 + x, Y = sy - 34 + y; if (X >= 0 && Y >= 0 && X < 240 && Y < 160) Buffer.from(tela.buffer, (Y * 240 + X) * 4, 4).copy(r, (y * 48 + x) * 4); }
    out.push(r); log.push([t, m.r16(K0 + 0xD4), m.r16(K0 + 0xB0).toString(16) + '/' + m.r8(K0 + 0xBE), 'vram ' + m.r32(K0 + 0xA4).toString(16) + ' corpo ' + m.r32(K0 + 0x10).toString(16), 'fl ' + m.r32(K0 + 0xAC).toString(16), 'cur ' + m.r16(K0 + 0xA8), 'pal ' + [...Array(16)].map((_, k) => m.r16(0x03002CE0 + 2 * k).toString(16)).join(' ')]);
  }
  fs.writeFileSync(process.argv[2] + '/asp.bin', Buffer.concat(out)); fs.writeFileSync(process.argv[2] + '/asp.json', JSON.stringify(log));
  for (const l of log) if (l[0] % 3 === 0) console.log(l.join(' | ')); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
