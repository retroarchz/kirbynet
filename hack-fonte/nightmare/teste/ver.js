// navega pelo menu do Nightmare com um plano e tira fotos: PLANO="400,|30,START|..." N=1
const { abre } = require('./base.js');
(async () => {
  const n = +(process.env.N || 1), W = await abre(n);
  const plano = (process.env.PLANO || '').split(';').filter(Boolean);
  let foto = 0;
  for (const p of plano) {
    const [q, ...k] = p.split(',');
    if (q === 'F') { W.shot('v' + (foto++) + '.png'); console.log('foto', foto - 1, 'quadro', W.f); continue; }
    for (let i = 0; i < +q; i++) W.step(k.length ? k.map(x => x) : []);
  }
  W.shot('v' + foto + '.png'); console.log('fim quadro', W.f);
})();
