// Dois jogos SOLO independentes (um motor de 1 GBA cada). Cada um vê o outro no Kirby 1: botões por entra.py, estado
// copiado (como o espelho do kirbycoop, MENOS o id em +0x56) e fantasma. ATRASO = quadros de rede.
const { abre } = require('./base.js');
const E = require('../entra.json'), FAN = require('../fantasma.json');
const K0 = 0x02020EE0, KSZ = 0x1A8, s32 = (m, a) => m.r32(a) | 0, ATRASO = +(process.env.ATRASO || 3);
const bits = { R: 16, L: 32, U: 64, D: 128, A: 1, B: 2, '': 0 };
const SEQ = ['R', 'R', 'B', 'L', 'A', 'R', 'B', 'L', 'U', '', 'D', 'A'];
async function solo(espera) {
  const W = await abre(1);
  for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { W.play([[e, '']]); W.play([[6, k]]); }
  W.play([[600 + espera, '']]);
  for (const [off, b] of [...E.patches, ...FAN]) W.s.romWrite(off, new Uint8Array(b));
  return W;
}
function espelho(m, kb, b) {
  const cp = (a, z) => { for (let j = a; j < z; j++) if (j !== 0x56) m.w8(kb + j, b[j]); };
  cp(0x04, 0x10); cp(0x38, 0x6C); cp(0x78, 0x7C); cp(0xD0, 0xE8); cp(0xEC, 0x1A8);
  for (const sp of [0x7C, 0xA4]) { cp(sp + 8, sp + 0x10); cp(sp + 0x1A, sp + 0x1B); }
}
(async () => {
  const ap = [await solo(0), await solo(137)];   // jogos em momentos diferentes, como na vida real
  const rede = [], erro = [];
  for (let t = 0; t < +(process.env.QUADROS || 1800); t++) {
    const tec = [SEQ[(t / 37 | 0) % SEQ.length], SEQ[((t / 29 | 0) + 4) % SEQ.length]];
    for (let i = 0; i < 2; i++) {
      const m = ap[i].ram(0), kb = K0 + KSZ;
      while (rede.some(p => p.para === i && p.t <= t)) {
        const p = rede.splice(rede.findIndex(p => p.para === i && p.t <= t), 1)[0];
        m.w16(E.remoto + 4, p.k); m.w16(E.remoto + 6, 0x8000);
        if (m.r16(kb + 0x60) === (p.kb[0x60] | p.kb[0x61] << 8)) espelho(m, kb, p.kb);
      }
      ap[i].step([tec[i]]);
      const snap = new Uint8Array(KSZ); for (let j = 0; j < KSZ; j++) snap[j] = m.r8(K0 + j);
      rede.push({ para: 1 - i, t: t + ATRASO, kb: snap, k: bits[tec[i]] });
    }
    if (t > 60) for (let i = 0; i < 2; i++) {
      const a = ap[1 - i].ram(0), v = ap[i].ram(0);
      if (a.r16(K0 + 0x60) === v.r16(K0 + KSZ + 0x60)) erro.push(Math.hypot((s32(a, K0 + 0x40) - s32(v, K0 + KSZ + 0x40)) / 256, (s32(a, K0 + 0x44) - s32(v, K0 + KSZ + 0x44)) / 256));
      else erro.push(-1);
    }
    if (t % 450 === 449) { ap[0].shot('juntaA.png'); ap[1].shot('juntaB.png');
      console.log('t', t, [0, 1].map(i => { const m = ap[i].ram(0); return 'AB'[i] + ': ' + [0, 1].map(k => `K${k} sala ${m.r16(K0 + k * KSZ + 0x60).toString(16)} (${s32(m, K0 + k * KSZ + 0x40) >> 8},${s32(m, K0 + k * KSZ + 0x44) >> 8}) id ${m.r8(K0 + k * KSZ + 0x56)}`).join(' '); }).join(' || ')); }
  }
  const ok = erro.filter(e => e >= 0).sort((a, b) => a - b);
  console.log('mesma sala:', (100 * ok.length / erro.length).toFixed(0) + '%', '| fora do lugar (px): mediana', ok[ok.length >> 1].toFixed(1), '90%', ok[ok.length * .9 | 0].toFixed(1), 'máx', ok[ok.length - 1].toFixed(1));
})().catch(e => { console.error(e); process.exit(1); });
