// Mede o boneco de quem acelera na tela do outro: N=quadros DUMP=0x02038DE8 (boneco do outro no Quetzal) SAV0/SAV1 (andre.sav nos dois = mesmo mapa).
// Base: par.js. Dois Quetzal ligados pelo linkhle.js (coop automático), um acelerado. node par.js ROM VEL [QUADROS_REAIS] [JUNTA=1]
// Rede simulada: cada mensagem chega ATRASO ticks depois, em ordem. 1 tick = 1 quadro do jogo normal (16,7 ms).
const fs = require("fs"), path = require("path");
const SITE = path.join(__dirname, "../../..");
const { open, K } = require(path.join(SITE, "hack-fonte/metaknight/teste/lib.js"));
const LinkHLE = require(process.env.LINK || path.join(SITE, "linkhle.js"));
const ROM = process.argv[2], VEL = +(process.argv[3] || 8), TICKS = +(process.argv[4] || 3000), JUNTA = process.argv[5] !== "0";
const SHA = "cee4fb273fd301762c2dc29d65d83db08f1d68ca", ATRASO = 3;
let tick = 0; const fake = { t: 0 };
global.performance = { now: () => fake.t };   // relógio = tempo real simulado
(async () => {
  const rom = new Uint8Array(fs.readFileSync(ROM)), sav = new Uint8Array(fs.readFileSync(path.join(__dirname, process.env.SAV0 || "sandro.sav")));
  const P = [];
  for (let me = 0; me < 2; me++) {
    const g = await open(rom.slice(), me ? new Uint8Array(fs.readFileSync(path.join(__dirname, process.env.SAV1 || "andre.sav"))) : sav.slice());
    P.push({ me, g, hle: null, fila: [], env: 0, bytes: 0, juntado: 0 });
  }
  const rede = [];   // {at, to, from, bytes}
  const mkSend = (p) => (msg) => {
    const b = LinkHLE.encode(p.me, msg); if (!b) return;
    p.env++; p.bytes += b.length;
    if (p.me === 0 && acelT >= 0 && acelT === tick - 1 && msg.k === "c" && msg.w[0] === 0xBEBE) console.log("P0BEBE", msg.w.map(x => x.toString(16)).join(" "));
    if (p.me === 1 && acelT >= 0 && msg.k === "c" && msg.w[0] === 0xBEBE && tick - acelT < +(process.env.N || 90)) console.log("BEBE", tick - acelT, p.g.frame, msg.w.map(x => x.toString(16).padStart(4, "0")).join(" "));
    rede.push({ at: tick + ATRASO, to: 1 - p.me, b: new Uint8Array(b) });
  };
  const quadro = (p, keys) => {
    const ram = p.g.s.ram(0);
    if (!p.hle && p.g.frame > 30) {
      p.hle = LinkHLE.create(SHA, ram, p.me, mkSend(p));
      p.hle.autoLiga(); p.hle.prioridade = [0, 1];
    }
    if (p.hle) { p.hle.pre(); keys = p.hle.teclas(keys); }
    p.g.run(1, keys);
    if (p.hle) p.hle.post();
  };
  // liga os dois e passa da tela de título ao mapa (A algumas vezes)
  const roteiro = (p, f) => (f >= 400 && f < 1200 && f % 100 < 4) ? K.A : 0;
  const log = [];
  let ligou = -1, acelT = -1;
  for (tick = 0; tick < TICKS; tick++) {
    fake.t = tick * 1000 / 60;
    for (const m of rede.filter(m => m.at <= tick)) {
      const d = LinkHLE.decode(m.b); if (d && P[m.to].hle) P[m.to].hle.recv(d.from, d.m);
    }
    for (let i = rede.length - 1; i >= 0; i--) if (rede[i].at <= tick) rede.splice(i, 1);
    if (tick % 600 === 0 && ligou < 0) console.log("tick", tick, P.map(p => p.hle ? JSON.stringify(p.hle.resumo) + " cb2=" + p.g.r32(0x03002664).toString(16) : "-").join(" | "));
    const lig = P.every(p => p.hle && p.hle.resumo.ligados === 2 && p.hle.resumo.fase === 0);
    if (lig && ligou < 0) { ligou = tick; console.log("ligados no tick", tick); }
    // depois de ligados por 300 ticks, P1 acelera e anda em quadrado
    const acel = process.env.DESDE ? tick >= +process.env.DESDE : ligou >= 0 && tick >= ligou + 300;
    if (acel && acelT < 0) { acelT = tick; P[1].env = 0; P[1].bytes = 0; P[0].env = 0; if (P[1].hle) P[1].hle.acelerando = JUNTA; }
    for (const p of P) {
      const n = p.me === 1 && acel && !(p.hle && p.hle.devagar) ? VEL : 1;
      for (let k = 0; k < n; k++) {
        let keys = roteiro(p, p.g.frame);
        if (p.me === 1 && acel) { const f = Math.floor(p.g.frame / 64) % 4; keys = [K.RIGHT, K.DOWN, K.LEFT, K.UP][f] | (process.env.CORRE ? K.B : 0); }
        quadro(p, keys);
      }
    }
    if (acel && tick - acelT < +(process.env.N || 90) && process.env.DUMP) {
      const g = P[0].g, o = []; for (let a = +process.env.DUMP; a < +process.env.DUMP + 0x40; a += 2) o.push(g.r16(a).toString(16).padStart(4, "0"));
      const b = +process.env.DUMP;
      console.log("OBJ", tick - acelT, "casa", g.r16(b + 0x10), g.r16(b + 0x12), "antes", g.r16(b + 0x14), g.r16(b + 0x16), "mov", g.r8(b + 0x1C).toString(16), "flags", g.r8(b).toString(16));
    }
    if (acel && [2, 20].includes(tick - acelT)) {
      const g = P[0].g, achou = [];
      for (let a = 0x02000000; a < 0x02040000; a += 2) { const x = g.r16(a), y = g.r16(a + 2);
        if (x === +process.env.AX && (y === +process.env.AY || y === +process.env.AY - 1)) achou.push(a.toString(16) + ":" + y.toString(16)); }
      console.log("ACHOU", tick - acelT, achou.join(" "));
    }
    if (acel && (tick - acelT) % 300 === 0) {
      const r = P.map(p => p.hle.resumo), m0 = P[0].hle.medidas();
      const seg = (tick - acelT) / 60 || 1;
      const fq = P[1].g.frame - (P[1].fq0 || P[1].g.frame); P[1].fq0 = P[1].g.frame; console.log(`P1 ${(fq / 5).toFixed(0)} quadros/s devagar=${P[1].hle.devagar} t+${((tick - acelT) / 60).toFixed(0)}s ligados ${r[0].ligados}/${r[1].ligados} fase ${r[0].fase}/${r[1].fase} | P1 mandou ${(P[1].env / seg).toFixed(0)} msg/s | P0 fila de P1 ${JSON.stringify(m0.fila)} desc ${m0.desc}`);
    }
  }
  return;
  for (const p of P) p.g.shot(path.join(__dirname, `fim${process.env.DESDE ? "B" : "A"}${p.me}.png`));
})();
