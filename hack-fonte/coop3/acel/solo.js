// Um Quetzal sozinho com o coop automático (cabo armado, ninguém na rede): o devagar tem de ficar desligado. node solo.js ROM
const fs = require("fs"), path = require("path");
const SITE = path.join(__dirname, "../../..");
const { open, K } = require(path.join(SITE, "hack-fonte/metaknight/teste/lib.js"));
const LinkHLE = require(process.env.LINK || path.join(SITE, "linkhle.js"));
const SHA = "cee4fb273fd301762c2dc29d65d83db08f1d68ca"; const fake = { t: 0 };
global.performance = { now: () => fake.t };
(async () => {
  const g = await open(new Uint8Array(fs.readFileSync(process.argv[2])), new Uint8Array(fs.readFileSync(path.join(__dirname, "sandro.sav"))));
  let hle = null, lig = 0, tot = 0;
  for (let f = 0; f < 1500; f++) {
    fake.t += 1000 / 60;
    if (!hle && f > 30) { hle = LinkHLE.create(SHA, g.s.ram(0), 0, () => {}); hle.autoLiga(); hle.acelerando = true; }
    let keys = (f > 400 && f < 900 && f % 60 < 4) ? K.A : 0;
    if (hle) { hle.pre(); keys = hle.teclas(keys); }
    g.run(1, keys);
    if (hle) { hle.post(); if (f > 900) { tot++; if (hle.devagar) lig++; } }
  }
  console.log('quadros depois de entrar no jogo:', tot, 'com a trava ligada:', lig, '| resumo', JSON.stringify(hle.resumo).slice(0, 120));
})();
