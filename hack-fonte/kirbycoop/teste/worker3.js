// amigo NOVO (save vazio) no mundo do host: o save dele vira o do mundo e, ao sair, o jogo dele recomeça com esse save.
// O engine-worker.js DO SITE, dois de uma vez (cada um num contexto próprio), trocando as mensagens "kc" como a sala faz.
const fs = require('fs'), vm = require('vm');
const SITE = 'C:/Users/Sandro/Downloads/kirbynet-site-retroarchz';
const { K } = require('./base.js');
const save = new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d, 'base64'));
const ap = [0, 1].map((i) => {
  const a = { i, msgs: [], status: null, quadros: 0 };
  const c = { console, performance, setInterval, setTimeout, clearInterval, clearTimeout, TextEncoder, TextDecoder, Blob, Response, CompressionStream, DecompressionStream, WebAssembly, location: { search: '?v=1' },
    postMessage: (m) => {
      if (m.t === 'kc') { const b = m.bytes.slice(); setTimeout(() => ap[1 - i].c.onmessage({ data: { t: 'kc', bytes: b.buffer } }), 8); }
      else if (m.t === 'frames') a.quadros += m.list.length;
      else if (m.t === 'status') a.status = m;
      else if (m.t === 'km' || m.t === 'err') { a.msgs.push(m.texto || m.msg); console.log('AB'[i], m.t, m.texto || m.msg); }
      else if (m.t === 'snap') { a.saves = (a.saves || 0) + 1; a.ultimo = m.saves[0]; }
      else if (m.t === 'saves') a.fim = m.saves;
    } };
  c.self = c; vm.createContext(c);
  c.importScripts = (...fs_) => { for (const f of fs_) vm.runInContext(fs.readFileSync(SITE + '/' + f.split('?')[0], 'utf8'), c, { filename: f }); };
  vm.runInContext(fs.readFileSync(SITE + '/engine-worker.js', 'utf8'), c, { filename: 'engine-worker.js' });
  a.c = c; return a;
});
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const tecla = (a, k) => a.c.onmessage({ data: { t: 'keys', keys: [k ? K[k] : 0, 0, 0, 0] } });
(async () => {
  const rom = new Uint8Array(fs.readFileSync(SITE + '/roms/Kirby & The Amazing Mirror (USA).gba'));
  const wasm = fs.readFileSync(SITE + '/kncore.wasm');
  for (const a of ap) {
    await a.c.onmessage({ data: { t: 'start', module: wasm, n: 1, rom: rom.slice(), saves: [a.i === 1 ? new Uint8Array(0) : save.slice()], solokc: true, auto: true, me: a.i, slot: 0 } });
    a.c.onmessage({ data: { t: 'ksMe', me: a.i } }); a.c.onmessage({ data: { t: 'caboPrio', v: [1, 8] } });
  }
  for (const [e, k] of [[400, 'START'], [200, 'A'], [200, 'A'], [200, 'A'], [200, 'A'], [300, 'A'], [300, 'A']]) { await espera(e * 16.7); for (const a of ap) tecla(a, k); await espera(150); for (const a of ap) tecla(a, ''); }
  await espera(14000);
  for (const a of ap) a.quadros = 0;
  tecla(ap[1], 'R'); await espera(2000); tecla(ap[1], 'L'); await espera(1500); tecla(ap[1], 'A'); tecla(ap[0], 'R'); await espera(1500); tecla(ap[0], ''); tecla(ap[1], ''); await espera(1000);
  for (const a of ap) console.log('AB'[a.i], 'quadros em ~6 s:', a.quadros, '| fps', a.status && a.status.fps.toFixed(1), '| coop', JSON.stringify(a.status && a.status.coop), '| modo', a.status && a.status.kcs && a.status.kcs.modo, '| peers', JSON.stringify(a.status && a.status.kcs && a.status.kcs.peers));
  ap[0].c.onmessage({ data: { t: 'ksSaiu', from: 1 } }); ap[1].c.onmessage({ data: { t: 'ksFim' } });
  const conta = (b) => b ? b.reduce((n, x) => n + (x !== 0 && x !== 255 ? 1 : 0), 0) : -1;
  console.log('B no mundo: gravações mandadas', ap[1].saves, '| bytes com dado no último save', conta(ap[1].ultimo));
  await espera(4000);
  console.log('B depois de sair: bytes com dado no último save', conta(ap[1].ultimo), '| igual ao do host?', ap[1].ultimo && Buffer.from(ap[1].ultimo).equals(Buffer.from(save)));
  for (const a of ap) a.c.onmessage({ data: { t: 'end' } });
  await espera(200);
  console.log('save do B no fim: bytes com dado', ap[1].fim[0].reduce((n, x) => n + (x !== 0 && x !== 255 ? 1 : 0), 0), '| tamanhos', ap.map(a => a.fim[0].length));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
