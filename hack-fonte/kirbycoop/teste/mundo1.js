// UM MUNDO SÓ (o do host), passo 1: o jogo exato passa de um motor para outro (foto do motor) e os dois continuam
// idênticos com os mesmos botões? E qual o tamanho da foto para mandar pela rede?
const zlib = require('zlib');
const { abre } = require('./base.js');
const SEQ = ['R', 'R|A', 'R', 'B', 'L', 'L|A', 'A', 'D', 'R|B', 'U', 'L', 'B', '', 'R'];
(async () => {
  const A = await abre(1);
  for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { A.play([[e, '']]); A.play([[6, k]]); }
  A.play([[600, '']]);
  for (let t = 0; t < 900; t++) A.step([SEQ[(t / 31 | 0) % SEQ.length]]);
  let ini = performance.now();
  const foto = A.s.snapshot();
  const total = foto.keep.reduce((s, [a, b]) => s + b - a, 0), bytes = foto.buf.subarray(0, total);
  console.log('foto:', (total / 1048576).toFixed(1), 'MB em', (performance.now() - ini).toFixed(0), 'ms');
  for (const nivel of [1, 6]) { ini = performance.now(); const z = zlib.deflateRawSync(bytes, { level: nivel }); console.log(' comprimida (nível ' + nivel + '):', (z.length / 1048576).toFixed(2), 'MB em', (performance.now() - ini).toFixed(0), 'ms'); }
  // B: um motor novo que jogou outra coisa (nada a ver)
  const B = await abre(1);
  B.play([[300, '']]); B.play([[6, 'START']]); B.play([[100, '']]);
  console.log('mesmos pedaços de memória nos dois:', JSON.stringify(foto.keep) === JSON.stringify(B.s.snapshot().keep));
  B.s.restore(foto);
  const igual = () => A.s.hash() === B.s.hash();
  console.log('logo depois de restaurar: iguais?', igual());
  let primeira = -1;
  for (let t = 0; t < 3600; t++) { const k = SEQ[(t / 17 | 0) % SEQ.length]; A.step([k]); B.step([k]); if (t % 60 === 59 && !igual() && primeira < 0) primeira = t; }
  console.log('1 minuto com os mesmos botões:', primeira < 0 ? 'IGUAIS o tempo todo' : 'diferentes a partir do quadro ' + primeira);
  A.shot('m1A.png'); B.shot('m1B.png');
})().catch(e => { console.error(e); process.exit(1); });
