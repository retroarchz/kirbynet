// mostra as fileiras 0, 4 e 15 da paleta de objetos com a habilidade HAB (Sapphire), depois de alguns quadros
const fs = require('fs');
const { abre } = require('../../kirbycoop/teste/base.js');
const KC = require('../../../kirbycoop.js');
const NOVO = process.env.LOG ? [] : JSON.parse(fs.readFileSync(__dirname + '/../../metaknight/novo.json'));
const LG = JSON.parse(fs.readFileSync(__dirname + '/../logger.json'));
const sv = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d, 'base64'));
const K0 = 0x02020EE0, OBJ = 0x03002C60;
const w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
(async () => {
  const W = await abre(1, [sv]), s = W.s, P = KC.patches;
  for (const lista of [P.patches, P.entra.patches]) for (const [off, b] of lista) s.romWrite(off, new Uint8Array(b));
  for (const [off, hex] of NOVO) s.romWrite(off, new Uint8Array(Buffer.from(hex, 'hex')));
  if (process.env.LOG) for (const [off, b] of LG.patches) s.romWrite(off, new Uint8Array(b));
  W.play([[400, ''], [6, 'START'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [200, ''], [6, 'A'], [300, ''], [6, 'A'], [300, ''], [6, 'A'], [600, '']]);
  const m = W.ram(0);
  const chama = (fn, r0) => { const C = P.chamadas, n = m.r8(C); w32(m, C + 4 + 8 * n, fn | 1); w32(m, C + 8 + 8 * n, r0); m.w8(C, n + 1); };
  m.w8(0x0203AD1C, 7); m.w8(K0 + 0xDF, +(process.env.COR ?? 7)); chama(0x0803E558, 0); W.step(['']);
  m.w8(K0 + 0x103, +process.env.HAB); chama(0x0806F260, K0); chama(0x0806EFF8, K0); chama(0x0803E558, 0);
  const de = m.r32(LG.log), vis = [];
  for (let i = 0; i < 60; i++) { W.step(['']); const c = m.r32(LG.log); for (let j = Math.max(de + 1, c - 255); j <= c; j++) { const e = m.r32(LG.log + 4 + 4 * (j & 255)); if ((e >>> 16) % 4 === 0) vis.push((e >>> 16) + ':' + (e & 0xFFFF) + '@' + i); } }
  if (process.env.LOG) console.log(vis.join(' '));
  for (const row of [0, 4, 15]) { const c = []; for (let i = 0; i < 16; i++) c.push(m.r16(OBJ + 32 * row + 2 * i).toString(16).padStart(4, '0')); console.log(row, c.join(' ')); }
  process.exit(0);
})();
