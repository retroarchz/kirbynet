// navegador cheio (localStorage com limite): o save de um nome novo tem que entrar, apagando cópias e saves já na nuvem
const fs = require('fs');
const LIM = 700000;
const mapa = new Map();
const usado = () => [...mapa].reduce((n, [k, v]) => n + k.length + v.length, 0);
global.localStorage = {
  getItem: (k) => mapa.has(k) ? mapa.get(k) : null,
  setItem: (k, v) => { const ant = mapa.get(k); mapa.set(k, String(v)); if (usado() > LIM) { ant == null ? mapa.delete(k) : mapa.set(k, ant); const e = new Error('QuotaExceededError'); throw e; } },
  removeItem: (k) => mapa.delete(k), key: (i) => [...mapa.keys()][i], get length() { return mapa.size; } };
global.toast = (t) => console.log('AVISO:', t);
global.sha1Hex = () => 'x'; global.enc = (s) => s; global.crypto = { getRandomValues: (a) => a };
const enviados = [];
global.fetch = async (url, o) => { enviados.push(JSON.parse(o.body).d.length); return { ok: true, json: async () => null }; };
const src = fs.readFileSync(__dirname + '/../../../cloud.js', 'utf8') + '\nglobal.Cloud = Cloud; global.lsGet = lsGet; global.lsSet = lsSet;';
eval(src);
const ROM = 'a'.repeat(40), ROM2 = 'b'.repeat(40), grande = 'Q'.repeat(170000);
// enche: luan e sandro (já na nuvem) com .bak e .antes, e um teste ainda NÃO enviado
for (const [n, r, nuvem] of [['luan', ROM, 1], ['sandro', ROM2, 1], ['teste1', ROM, 0]]) {
  localStorage.setItem(`kirbynet.save.${n}.${r}`, grande);
  if (n !== 'teste1') localStorage.setItem(`kirbynet.save.${n}.${r}.bak`, grande.slice(0, 60000));
  localStorage.setItem(`kirbynet.savet.${n}.${r}`, JSON.stringify(nuvem ? { t: 5, synced: 5 } : { t: 9, synced: 0 }));
}
console.log('usado antes', usado(), 'de', LIM);
const ok = lsSet(`kirbynet.save.novo.${ROM}`, 'N'.repeat(+(process.env.N || 170000)));
console.log('nome novo guardou?', ok, '| ficou:', [...mapa.keys()].filter(k => k.startsWith('kirbynet.save.')).map(k => k.split('.').slice(2, 3).join('') + (k.endsWith('.bak') ? '.bak' : '')).join(', '));
console.log('save não enviado (teste1) continua?', mapa.has(`kirbynet.save.teste1.${ROM}`));
// nem cabe (maior que tudo): vai direto para a nuvem
(async () => {
  Cloud.changed('novo2', ROM, 'Z'.repeat(900000));
  await new Promise(r => setTimeout(r, 1700));
  console.log('subiu direto para a nuvem, tamanho', enviados.pop());
})();
