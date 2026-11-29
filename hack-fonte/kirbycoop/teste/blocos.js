// Blocos e botões valem para os dois? Dois solos na mesma sala. No A, "quebra" um bloco (a mesma troca que o jogo aplica
// ao quebrar) e liga uma marca permanente; o B tem de ficar igual. TARDE=1: o B só conecta depois de o A já ter quebrado.
const fs = require('fs');
const { abre } = require('./base.js');
const KC = require('../../../kirbycoop.js'), CABO = require('../cabo.json');
const ROM = fs.readFileSync('C:/Users/Sandro/Downloads/kirbynet-site-retroarchz/roms/Kirby & The Amazing Mirror (USA).gba');
const NIVEL = 0x02023530, w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, v >>> 16); };
const info = (m) => { const slot = m.r8(NIVEL + 0x65E), larg = m.r16(NIVEL + 0xBC) >> 4, alt = m.r16(NIVEL + 0xBE) >> 4; return { slot, larg, alt, base: 0x02024ED0 + slot * 0x820, sala: m.r16(0x02020F40) }; };
// trocas possíveis nesta sala, agora (blocos que podem quebrar)
function trocas(m) {
  const p = info(m), r = [];
  let a = m.r32(NIVEL + 0x1E0) - 0x08000000;
  for (let n = 0; n < 600 && a > 0 && a < ROM.length; n++) {
    const t = ROM[a];
    if (t !== 1 && t !== 2) break;
    const col = ROM[a + 1], x = ROM[a + 2], y = ROM[a + 3], para = ROM[a + (t === 1 ? 0x10 : 0x0C)];
    if (x < p.larg && y < p.alt && m.r8(p.base + y * p.larg + x) === col && col !== para) r.push({ x, y, col, para });
    const off = ROM.readUInt16LE(a + 4);
    if (!off) break;
    a += off;
  }
  return r;
}
(async () => {
  const SV = process.env.SAVE ? [new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/' + process.env.SAVE + '.json').d, 'base64'))] : undefined;
  const ap = [], kc = [], rede = [];
  let t = 0, ligado = process.env.TARDE !== '1';
  for (let i = 0; i < 2; i++) {
    const W = await abre(1, SV); ap.push(W);
    for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { W.play([[e, '']]); W.play([[6, k]]); }
    W.play([[600, '']]);
    kc.push(KC.createSolo({ m: W.ram(0), me: i, romWrite: (o, b) => W.s.romWrite(o, b), send: (b) => { if (ligado) rede.push([t + 3, 1 - i, b]); } }));
  }
  const roda = (n) => { for (let f = 0; f < n; f++, t++) for (let i = 0; i < 2; i++) {
    for (let j = 0; j < rede.length;) { if (rede[j][1] === i && rede[j][0] <= t) kc[i].recv(rede.splice(j, 1)[0][2]); else j++; }
    kc[i].pre(); ap[i].step(['']); kc[i].post(0); } };
  roda(120);
  if (process.env.FLORESTA) {   // os dois entram no espelho da sala 801 (mesma busca do solosala.js)
    const entrou = [0, 0];
    for (let n = 0; n < 3000 && !(entrou[0] && entrou[1]); n++, t++) for (let i = 0; i < 2; i++) {
      const m = ap[i].ram(0), x = (m.r32(0x02020F20) | 0) >> 8, an = m.r16(0x02020FB4), ph = n % 90;
      if (m.r16(0x02020F40) !== 801) entrou[i] = 1;
      const tec = entrou[i] ? '' : x < 288 ? 'R' : x > 330 ? 'L' : ph < 3 ? 'R' : ph >= 20 && ph < 22 ? 'U' : (ph >= 45 && ph < 47 && an === 33 ? 'B' : '');
      for (let j = 0; j < rede.length;) { if (rede[j][1] === i && rede[j][0] <= t) kc[i].recv(rede.splice(j, 1)[0][2]); else j++; }
      kc[i].pre(); ap[i].step([tec]); kc[i].post({ R: 16, L: 32, U: 64, B: 2, '': 0 }[tec]);
    }
    roda(150);
    console.log('salas depois do espelho:', ap[0].ram(0).r16(0x02020F40), ap[1].ram(0).r16(0x02020F40));
  }
  const a = ap[0].ram(0), b = ap[1].ram(0), p = info(a), lista = trocas(a);
  console.log('sala', p.sala, '| blocos/trocas possíveis nesta sala:', lista.length, JSON.stringify(lista.slice(0, 6)));
  ap[0].shot('blA0.png');
  const E = require('../entra.json');
  const alvo = lista.slice(0, +(process.env.N || 8));
  for (const [k, x] of alvo.entries()) {   // no A, como se ele tivesse quebrado
    const B = E.blocoq + 8 * 3; w32(a, B, x.x); w32(a, B + 4, x.y);
    a.w8(CABO.chamadas, 0); w32(a, CABO.chamadas + 4, E.quebra); w32(a, CABO.chamadas + 8, B); a.w8(CABO.chamadas, 1);
    kc[0].pre === 0; ap[0].step(['']); kc[0].post(0);
    roda(4);
  }
  a.w8(0x02028BF0 + 3, a.r8(0x02028BF0 + 3) | 0x10);   // botão grande apertado no A
  roda(5);
  if (!ligado) { roda(100); console.log('antes de conectar, B tem igual:', alvo.filter(x => b.r8(info(b).base + x.y * p.larg + x.x) === x.para).length, '/', alvo.length); ligado = true; }
  roda(150);
  const ok = (m) => alvo.filter(x => m.r8(info(m).base + x.y * info(m).larg + x.x) === x.para).length;
  console.log('quebrados: no A', ok(a), '| no B', ok(b), 'de', alvo.length, '| marca permanente no B:', (b.r8(0x02028BF0 + 3) & 0x10) ? 'ligada' : 'não');
  // o A posiciona os dois iguais? confere o mapa inteiro
  let dif = 0; for (let i = 0; i < p.larg * p.alt; i++) if (a.r8(info(a).base + i) !== b.r8(info(b).base + i)) dif++;
  console.log('posições do mapa diferentes entre A e B:', dif);
  ap[0].shot('blA.png'); ap[1].shot('blB.png');
  console.log('A', JSON.stringify(kc[0].medidas()), '\nB', JSON.stringify(kc[1].medidas()));
})().catch(e => { console.error(e); process.exit(1); });
