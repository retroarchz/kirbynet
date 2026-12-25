// mostra o modo do jogo (0x030023D8) e candidatos a sorteio ao longo do caminho
const { abre } = require('./base.js');
const { MENU1, despeja } = require('./nav.js');
(async () => {
  const W = await abre(1); const m = () => W.ram(0);
  let ult = '';
  const olha = (rot) => { const r = m(); if (!r) return; const v = 'modo ' + r.r16(0x030023D8) + ' sai ' + r.r8(0x03002438) + ' mundo ' + r.r8(0x0300238c) + ' fase ' + r.r8(0x030023ec) + ' sala ' + r.r8(0x03002468) + ' jog ' + r.r8(0x030023AC); if (v !== ult) { console.log(W.f, rot, v); ult = v; } };
  for (const [q, k] of MENU1) for (let i = 0; i < q; i++) { W.step([k]); olha('menu'); }
  for (const [q, k] of [[300, ''], [12, 'R'], [10, ''], [5, 'U'], [300, '']]) for (let i = 0; i < q; i++) { W.step([k]); olha('jogo'); }
  // candidatos a sorteio: palavras que mudam em todos os 8 quadros seguidos e parecem aleatórias
  const ds = []; for (let i = 0; i < 8; i++) { ds.push(despeja(m())); W.step(['']); }
  for (let a = 0; a < 0x8000; a += 4) { const v = ds.map(d => d.i.readUInt32LE(a)); if (new Set(v).size === 8 && v.every(x => x > 0xFFFF)) console.log('cand', (0x03000000 + a).toString(16), v.slice(0, 3).map(x => x.toString(16))); }
  for (let a = 0; a < 0x40000; a += 4) { const v = ds.map(d => d.e.readUInt32LE(a)); if (new Set(v).size === 8 && v.every(x => x > 0xFFFF)) console.log('cand', (0x02000000 + a).toString(16), v.slice(0, 3).map(x => x.toString(16))); }
})();
