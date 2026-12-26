"use strict";
// Roda os GBAs (ou o SNES) numa linha separada (Web Worker), longe da página.
// Assim o navegador não acha que a página "travou" (aviso do Firefox) e a
// tela/som/botões ficam leves. A página manda botões; o worker devolve imagens,
// som, e as mensagens de rede (I = botões, X = conferência de sincronia).
// qual videogame: a página diz pelo endereço (engine-worker.js?sys=snes)
const SNES = /[?&]sys=snes\b/.test(location.search);
const V = (location.search.match(/[?&]v=(\w+)/) || [])[1] || "";   // mesma versão da página
const NO_RB = /[?&]rb=0\b/.test(location.search);   // página aberta com ?semrollback
// SNES: também o Mundo livre (fantasma dos outros e inimigos compartilhados, do snesnet v1.6)
// GBA: o cabo link pela internet (linkhle.js) para o coop do Pokémon Quetzal
importScripts(...(SNES ? ["sncore.js", "ghost-core.js", "objlayout.js", "coop-sync.js"] : ["kncore.js", "linkhle.js", "dianoite.js", "clima.js", "kirbycoop.js", "kirbymundo.js", "nightmare.js", "editorqz.js"]).map(f => f + "?v=" + V));
const Core = SNES ? SnCore : KnCore;

const W = Core.W, H = Core.H, FRAME_BYTES = W * H * 4;
let FPS = SNES ? 60.0988 : 16777216 / 280896;   // o SNES confirma ao abrir a ROM (NTSC/PAL)
const HASH_EVERY = 120;
const SNAP_MS = 1000;   // de quanto em quanto tempo confere se o jogo gravou algo novo

// Save do jogo (o "cartucho"): em rede só o seu; no "Mesmo PC", o de todos.
// Ler o save não mexe na emulação (testado: estado idêntico), então não dessincroniza.
// save sem progresso: nome novo (vazio) ou só o arquivo recém-criado (o AM grava ~8 bytes ao começar)
function semProgresso(b) {
  let n = 0;
  for (let i = 0; i < b.length; i++) if (b[i] !== 0 && b[i] !== 0xFF && ++n > 16) return false;
  return true;
}
function grabSaves() {
  // Kirby num mundo alheio (kirbymundo.js, nightmare.js): o save que vale é o do MEU jogo, parado, nunca o do mundo do host.
  // Amigo novo (meu save sem progresso): fica com o save do mundo em que jogou, senão ele jogava e não guardava nada
  if (run.meu && run.s !== run.meu && !run.net) {
    const meu = run.meu.save(0);
    if (semProgresso(meu)) { run.adotado = run.s.save(0); return [run.adotado.slice()]; }
    return [meu];
  }
  if (run.adotado && run.meu && run.s === run.meu && !run.net && semProgresso(run.meu.save(0))) return [run.adotado.slice()];
  const s = run.meu || run.s;
  return run.net ? [s.save(run.slot)] : [...Array(run.n).keys()].map(i => s.save(i));
}
function sigOf(saves) {
  let h = 2166136261 >>> 0;
  for (const b of saves) { h = Math.imul(h ^ b.length, 16777619) >>> 0; for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 16777619) >>> 0; }
  return h;
}
// Manda o save para a página guardar, mas só quando ele mudou desde a última vez.
function snapshot() {
  if (!run) return;
  run.snapT = performance.now();
  let saves;
  try { saves = grabSaves(); } catch (e) { return; }
  const sig = sigOf(saves);
  if (sig === run.snapSig) return;
  run.snapSig = sig;
  postMessage({ t: "snap", saves }, saves.map(b => b.buffer));
}

// o amigo novo saiu do mundo do host: o jogo dele recomeça (tela título) já com o save que ganhou lá, para continuar de
// onde o mundo estava, sozinho ou como host. O motor parado (sem progresso) sai
async function adota() {
  const r = run;
  if (!r || !r.adotado || !r.kmNovo || !r.meu || !semProgresso(r.meu.save(0))) return;
  const save = r.adotado.slice(), novo = await r.kmNovo(save);
  if (run !== r || r.s !== r.meu) { try { novo.destroy(); } catch (e) {} return; }
  try { r.ks.solta(); } catch (e) {}
  try { r.meu.destroy(); } catch (e) {}
  r.s = r.meu = novo; r.ks = null; r.kmSave = save; r.adotado = null;
  try { r.snapSig = null; } catch (e) {}
  snapshot();
}
let run = null, iv = null;
let audioPort = null;   // canal direto para a linha de áudio do navegador (AudioWorklet), se houver
let keys = [0, 0, 0, 0];
let pending = null;   // botões que chegaram antes do motor terminar de carregar
let view = [0];
// só os GBAs que esta página mostra são desenhados (os outros rodam igual, sem imagem: bem mais leve)
function applyView() {
  if (!run || !run.s.render) return;
  for (let i = 0; i < run.n; i++) run.s.render(i, view.includes(i));
}
// Códigos (GameShark / Action Replay / CodeBreaker): só sozinho ou no "Mesmo PC" (em sala todos os
// aparelhos rodam o mesmo jogo; um código só aqui separaria as partidas). Vale para todos os GBAs daqui.
function setCheats(codes) {
  if (run.net || !run.s.cheats) return postMessage({ t: "cheats", res: null });
  let res = null;
  for (let i = 0; i < run.n; i++) res = run.s.cheats(i, codes);
  postMessage({ t: "cheats", res });
}
const pool = [];   // buffers de imagem reaproveitados (a página devolve depois de desenhar)

function bookPut(slot, frame, k) {
  if (run.net && slot !== run.slot) {
    // já confirmado (repetido pela reserva). Com rollback, botões de quadros que já rodaram com
    // botões supostos ainda servem: são conferidos e, se a suposição errou, o jogo volta e refaz.
    if (frame < (run.rb ? run.confirmed : run.frames)) return;
    const old = run.book.get(frame);
    if (old && old[slot] !== null) return;   // repetido
    noteMargin(slot, frame - run.frames);
  }
  let row = run.book.get(frame);
  if (!row) { row = new Array(run.n).fill(null); run.book.set(frame, row); }
  row[slot] = k;
  const last = run.lastKnown[slot];
  if (!last || frame >= last.frame) run.lastKnown[slot] = { frame, k };
}

// ---------------------------------------------------------------- rollback (só GBA, motor com fotografia)
// Faltam os botões de alguém para o próximo quadro? Em vez de parar, o jogo segue supondo que a pessoa
// continua apertando o que apertava, e tira uma fotografia antes desse quadro (memória do motor, ~0,2 ms).
// Quando os botões de verdade chegam: se a suposição acertou (o comum), nada muda; se errou, volta para a
// fotografia e refaz até o presente, sem repetir o som. Limites para nunca piorar: no máximo alguns quadros
// supostos (passou disso, espera como antes) e, se o aparelho já gasta mais de 12 ms por quadro, nada de
// suposição: fica exatamente como antes (só espera).
const RB_MAX = 8;
function predLimit() {
  const c = run.costAvg;
  if (!run.rb || !c || c > 12) return 0;
  return Math.min(RB_MAX, Math.floor(40 / c));
}
// botões para um quadro em que falta alguém: os que já chegaram e, dos outros, o último que se sabe
function predictRow(row) {
  const out = new Array(run.n);
  for (let i = 0; i < run.n; i++) out[i] = row && row[i] !== null ? row[i] : (run.lastKnown[i] ? run.lastKnown[i].k : 0);
  return out;
}
const sameRow = (a, b) => a.every((k, i) => k === b[i]);
function dropSnap(f) {
  const snap = run.rb.snaps.get(f);
  if (snap) { run.rb.snaps.delete(f); run.rb.spare.push(snap); }
}
// roda um quadro em rede; devolve true se ele ainda pode ser desfeito (botões supostos agora ou antes)
function stepNet(use, full) {
  const f = run.frames, speculative = !full || f > run.confirmed;
  if (!full) {   // botões supostos: fotografia antes, para poder voltar
    const old = run.rb.snaps.get(f);
    run.rb.snaps.set(f, run.s.snapshot(old || run.rb.spare.pop()));
  }
  const t = performance.now();
  espW(use);
  run.s.runFrame(use);
  const dt = performance.now() - t;
  run.costAvg = run.costAvg ? run.costAvg * 0.97 + dt * 0.03 : dt;
  if (speculative) run.used.set(f, use.slice());
  // confirmado: a fotografia dele não serve mais (sem isso, cada volta no tempo deixava ~6 MB presos
  // e a memória do navegador acabava em poucos minutos: "a página parou de funcionar")
  else { run.used.delete(f); dropSnap(f); run.confirmed = f + 1; }
  return speculative;
}
// botão Especial (não é do GBA; o motor só vê os 10 de verdade): o pronto que usa ele (defesa do Meta Knight) lê da
// memória do jogo, um byte por jogador, escrito aqui em cada GBA antes do quadro (em sala também: entra no rollback)
// botão Cutter (bit 0x800, Meta Knight ganha a Cutter): igual, mas só sozinho ou "Mesmo PC" (em sala não viaja)
function espW(k) {
  if (!run.especial && !run.cutter) return;
  for (let i = 0; i < run.n; i++) {
    const ram = run.s.ram(i);
    if (!ram) continue;
    for (let p = 0; p < run.n; p++) {
      if (run.especial) ram.w8(run.especial + p, k[p] & 0x400 ? 1 : 0);
      if (run.cutter) ram.w8(run.cutter + p, k[p] & 0x800 ? 1 : 0);
    }
  }
}
function sendHash() {
  const b = new Uint8Array(13), dv = new DataView(b.buffer);
  dv.setUint8(0, run.slot); dv.setUint32(1, run.frames, true); dv.setBigUint64(5, run.s.hash(), true);
  sendNet("X", b);
}
// confere os quadros supostos com os botões que chegaram; volta e refaz no primeiro que errou
function reconcile() {
  while (run.confirmed < run.frames) {
    const f = run.confirmed, real = run.book.get(f);
    if (!real || real.some(k => k === null)) break;
    const used = run.used.get(f);
    if (used && !sameRow(used, real)) { rollback(f); return; }
    run.used.delete(f); dropSnap(f); run.confirmed++;
  }
}
function rollback(f) {
  const snap = run.rb.snaps.get(f);
  if (!snap) throw new Error("rollback sem fotografia do quadro " + f);   // não deveria acontecer
  run.s.restore(snap);
  const end = run.frames;
  run.frames = f;
  run.rb.count++;
  // refaz até onde estava: sem imagem (a certa sai no próximo quadro) e sem som (esse já tocou)
  while (run.frames < end) {
    const row = run.book.get(run.frames), full = !!row && !row.some(k => k === null);
    const spec = stepNet(full ? row : predictRow(row), full);
    run.s.audio(run.slot);
    run.frames++;
    run.rb.resim++;
    if (!spec && run.frames % HASH_EVERY === 0) sendHash();
  }
}

// Folga com que os botões de cada jogador chegam aqui: quantos quadros ANTES de serem precisos.
// 0 = chegou atrasado (o jogo parou esperando, ou ia parar); 1 = chegou no limite.
// A página junta isso e manda para todos; cada um recebe o que os outros acham dos SEUS botões.
function noteMargin(slot, m) {
  const s = run.marg[slot] || (run.marg[slot] = { min: 99, late: 0, tight: 0, sum: 0, cnt: 0 });
  if (m < s.min) s.min = m;
  if (m <= 0) s.late++; else if (m <= 1) s.tight++;
  s.sum += m; s.cnt++;
  const w = run.mw[slot] || (run.mw[slot] = { sum: 0, cnt: 0 });   // média da janela do autoDelay
  w.sum += m; w.cnt++;
}

// Acerto de compasso. Se um PC começou (ou ficou) uns quadros À FRENTE do outro no tempo, ele vê
// os botões do outro chegando sempre "atrasados" e o outro vê os dele com folga de sobra, mesmo
// com a rede perfeita. Isso não é atraso de rede: é descompasso. Pela folga média dos dois lados:
//   minha folga dos botões dele = atraso dele − rede − adianto
//   folga dele dos meus botões  = meu atraso  − rede + adianto
//   => adianto = (folga dele dos meus − minha folga dos dele − meu atraso + atraso dele) / 2
// Quem está mais de 1 quadro à frente desacelera de leve (o outro não precisa fazer nada).
function leadOver() {
  let lead = 0;
  for (const [slot, r] of Object.entries(run.pm.by)) {
    const w = run.mw[slot];
    if (!w || !w.cnt || !r.cnt) continue;
    lead = Math.max(lead, (r.sum / r.cnt - w.sum / w.cnt - run.delay + r.delay) / 2);
  }
  return lead;
}

// "Atraso dos botões" automático (só o SEU). O atraso decide EM QUAL quadro o seu botão entra;
// todos os PCs recebem essa mesma informação, então não mexe na sincronia.
// Sobe 1 quando os OUTROS dizem que os seus botões chegam atrasados com frequência (3+ vezes)
// ou quase sempre no limite: sobe antes de travar, e só quem está atrasando. Um pico isolado
// (1 atraso) não sobe: mais atraso não evitaria o próximo e deixaria o controle pesado à toa.
// Desce 1 a cada 6 s em que os outros dizem que os seus botões chegam com 3+ quadros de folga
// (com 2 ele fica: descer daria 1, no limite, e logo subiria de novo). Sem relatório dos outros,
// usa o jeito antigo (a própria espera, desce após 20 s calmo). Nos primeiros 5 s da partida não
// sobe: os PCs ainda estão entrando no compasso (um sempre começa um pouco depois do outro).
function autoDelay(now) {
  const w = run.win, pm = run.pm;
  if (now - w.t < 3000) return;
  let up, calm, calmMs;
  const lim = predLimit();
  if (pm.n && lim > 0) {
    // com rollback, botão atrasado não trava: o atraso só precisa cobrir o que a suposição não cobre.
    // Sobe se algum botão chegou depois do limite de suposição (ali o outro teve que esperar);
    // desce quando todos chegaram com 2 quadros de sobra dentro desse limite.
    up = pm.min <= -lim;
    calm = pm.min > 2 - lim;
    calmMs = 6000;
  } else if (pm.n) {
    up = pm.late >= 3 || pm.tight >= 30;
    calm = pm.late === 0 && pm.min >= 3;
    calmMs = 6000;
  } else {
    up = w.waited > 50 || w.events >= 4;
    calm = w.events === 0;
    calmMs = 20000;
  }
  if (now - run.startT < 5000) up = false;
  // adiantado mais de 1 quadro? fica 1 quadro para trás, bem devagar (veja tick). Só começa outro
  // quando o anterior terminou: assim o som nunca fica sem reserva.
  const lead = leadOver();
  if (lead > 1 && run.slew <= 0) run.slew = 1000 / FPS;
  if (up) {
    if (run.delay < 10) run.delay++;
    run.calmT = now;
  } else if (!calm) run.calmT = now;
  else if (now - run.calmT >= calmMs && run.delay > run.minDelay) {
    run.delay--;   // menos atraso = resposta mais rápida (o envio pausa 1 quadro sozinho)
    run.calmT = now;
  }
  run.win = { t: now, waited: 0, events: 0 };
  run.pm = { n: 0, late: 0, tight: 0, min: 99, by: {} };
  run.mw = {};
}

// Mundo livre (SNES): antes de cada quadro, aplica os golpes recebidos e copia os inimigos dos outros
function coopBefore(s, snaps) {
  const st = run.cs[0], g = run.lastG[0];
  for (const h of run.pendingHits.splice(0)) CoopSync.applyHit(st, s, h);
  if (g) CoopSync.before(st, s, g, snaps);
}

function sendNet(kind, bytes) { postMessage({ t: "net", kind, bytes }, [bytes.buffer]); }

// Kirby & The Amazing Mirror em sala (kirbycoop.js): o menu vai do jeito de sempre (todos os GBAs aqui, rollback).
// Na fase, este aparelho passa a seguir só o próprio GBA ("mundos separados", sem esperar ninguém). Troca quando vê a
// fase num quadro já confirmado (igual em todos) ou quando chega a 1ª mensagem de quem já trocou.
function kcLiga() {
  const m = run.s.ram(run.slot);
  if (!m) return;   // memória do GBA ainda não achada: tenta no próximo quadro
  run.kc = KirbyCoop.create({ m, me: run.slot, n: run.n, especial: run.especial, romWrite: (o, b) => run.s.romWrite(o, b),
    send: (b, conf) => postMessage({ t: "kc", bytes: b, conf: !!conf }, [b.buffer]) });
  run.kc.liga();
  // P1: o motor passa a rodar só o GBA dele (os dos amigos aqui viraram enfeite): ~30% menos trabalho por quadro.
  // No GBA do P2 isso piora (o jogo dele fica num laço de espera que o cabo emulado deixava dormir), então ele fica com os dois.
  run.kcSolo = run.slot === 0 && !!run.s.solo && run.s.solo(0);
  run.rb = null; run.waitSince = null; run.book.clear();
  for (const b of run.kcEarly.splice(0)) run.kc.recv(b);
  postMessage({ t: "kcOn", frame: run.frames, solo: run.kcSolo });
}

// Acelerando, o som de TODOS os quadros da rodada é comprimido no tempo real que passou (como no mGBA e no
// My Boy: a música fica mais rápida e mais aguda, na velocidade que o aparelho conseguiu de verdade).
// Cada amostra de saída é a média do trecho que ela cobre (sem isso, comprimir 8x vira chiado).
function ffAudio(bufs, rate, ms) {
  let total = 0;
  for (const b of bufs) total += b.length >> 1;
  const want = Math.round(ms / 1000 * rate);
  if (!total || want <= 0) return null;
  const all = new Int16Array(total * 2);
  let o = 0;
  for (const b of bufs) { all.set(b, o); o += b.length; }
  const f = Math.max(1, total / want), n = Math.floor(total / f), out = new Int16Array(n * 2);
  for (let j = 0; j < n; j++) {
    const a = Math.floor(j * f), e = Math.max(a + 1, Math.min(total, Math.floor((j + 1) * f)));
    let l = 0, r = 0;
    for (let i = a; i < e; i++) { l += all[2 * i]; r += all[2 * i + 1]; }
    out[2 * j] = l / (e - a); out[2 * j + 1] = r / (e - a);
  }
  return { rate, samples: out };
}

// Pokémon Quetzal: relógio e cores de dia e noite, depois de cada quadro (dianoite.js). Nunca na sala por rollback.
function relogio() {
  if (run.dnPed && run.frames >= 120 && run.frames % 60 === 0) {
    const r = run.s.ram(0);
    if (r) { run.dn = DiaNoite.create(r, run.dnPed.modo, run.dnPed.min); run.dnJogo = run.dnPed.modo === "jogo"; run.dnPed = null; }
  }
  if (run.quetzal && run.frames >= 120) LinkHLE.semRocket(run.s.ram(0));   // sem trapaça, a Equipe Rocket não aparece (linkhle.js)
  if (run.quetzal && run.frames >= 120 && !run.rb && !SNES && run.frames % 30 === 0) LinkHLE.campoLivre(run.s);   // com trapaça (Alt): Surf/Mergulhar sem insígnia
  if (run.quetzal && edOrig) edVigia();   // eventos do editor no mapa atual (cópia do save)
  if (run.quetzal && !run.rb && !SNES && run.frames >= 120 && (run.clPed || run.cl)) {   // clima de verdade (clima.js)
    if (!run.cl) { const r = run.s.ram(0); if (r) { const b = edBus(); run.cl = Clima.create(r, { ...b, w8: (a, v) => run.s.romWrite(a - 0x08000000, Uint8Array.of(v)) }); } }
    if (run.cl && run.clPed) { run.cl.alvo(run.clPed.w); run.clPed = null; }
    if (run.cl) run.cl.quadro(run.frames);
  }
  if (run.quetzal && !run.rb && !SNES && run.frames >= 120) { barcoVigia(); barcoOutros(); flutuaVigia(); ondaVigia(); }
  if (!run.dn) return;
  run.dn.quadro();
  if (run.dnJogo && run.frames % 1800 === 0) postMessage({ t: "relogio", min: run.dn.minuto() });
}
function tick() {
  if (!run) return;
  const now = performance.now();
  // acelerar (sozinho, "Mesmo PC" ou no coop do Quetzal pelo cabo): o relógio do jogo anda 'speed' vezes mais rápido.
  // No coop, enquanto o cabo liga ou religa (entrada, espera do treinador, dupla da batalha) volta para 1x: a ligação só
  // funciona com os dois no mesmo ritmo (linkhle.js devagar; teste hack-fonte/coop3/acel/par.js)
  const pedida = run.speed || 1, devagar = () => pedida > 1 && run.hle && run.hle.devagar;
  const speed = devagar() ? 1 : pedida, fps = FPS * speed, cap = 3 * speed;
  if (run.vel !== speed) { run.vel = speed; run.t0 = now - run.frames / fps * 1000; }   // mudou: continua do quadro atual
  const budget = now + 10;   // acelerando: no máximo ~10 ms de trabalho por rodada
  let due = Math.floor((now - run.t0) / 1000 * fps);
  if (due - run.frames > 10 * speed) { run.t0 = now - run.frames / fps * 1000; due = run.frames + 1; }
  let ran = 0;
  const out = [], transfer = [];   // TODOS os quadros (antes: só o último de cada rodada → vídeo pulava)
  const ffBufs = speed > 1 ? [] : null;   // acelerando: som de todos os quadros da rodada
  let ffRate = 0;
  if (speed === 1) run.ffT = null;
  try {
    while (run.frames < due && ran < cap && (speed === 1 || ran === 0 || performance.now() < budget) && !(speed > 1 && devagar())) {
      const tf = performance.now();
      let spec = false;   // quadro rodado com botões supostos (ainda pode ser desfeito)
      if (run.kcPossivel && !run.kc && !run.kcAvisou && run.frames % 30 === 0 && KirbyCoop.conectado(run.s.ram(run.slot))) {
        run.kcAvisou = true; postMessage({ t: "kcConectou" });
      }
      if (run.kcPossivel && !run.kc && (run.kcPede || (run.frames % 30 === 0 && (!run.rb || run.frames === run.confirmed)
          && KirbyCoop.naFase(run.s.ram(run.slot))))) kcLiga();
      if (run.kc) {   // mundos separados: só o meu GBA recebe botões; os dos outros chegam pelo kirbycoop
        const k = new Array(run.n).fill(0);
        k[run.slot] = keys[0] & 0x3FF;
        const m0 = run.s.ram(run.slot);
        run.kc.pre();   // (escreve o Especial dos amigos, que vem no retrato deles)
        if (run.especial) m0.w8(run.especial + run.slot, keys[0] & 0x400 ? 1 : 0);
        run.s.runFrame(k);
        run.kc.post(keys[0] & 0x7FF);
      } else if (run.net) {
        const held = keys[0] | 0;
        while (run.sent <= run.frames + run.delay) {
          bookPut(run.slot, run.sent, held);
          const b = new Uint8Array(7), dv = new DataView(b.buffer);
          dv.setUint8(0, run.slot); dv.setUint32(1, run.sent, true); dv.setUint16(5, held, true);
          sendNet("I", b);
          run.sent++;
        }
        if (run.rb) reconcile();
        const row = run.book.get(run.frames), full = !!row && !row.some(k => k === null);
        let use = full ? row : null;
        if (!use && run.frames - run.confirmed < predLimit()) use = predictRow(row);   // rollback: supõe e segue
        if (!use) { if (run.waitSince === null) run.waitSince = now; break; }
        if (run.waitSince !== null) {
          // Ficou esperando os botões de alguém pela rede. O tempo esperado NÃO é "recuperado"
          // rodando vários quadros de uma vez (isso dava trancos na imagem e buracos no som):
          // o relógio do jogo recomeça daqui: este quadro roda agora e o próximo daqui a 1 quadro.
          // (Antes era "t0 += esperado", mas numa espera de mais de 10 quadros a linha do começo
          // do tick já tinha acertado o t0; somar de novo deixava o jogo parado OUTRA vez o tempo
          // todo que esperou, e o outro PC passava a esperar este: as paradas iam e voltavam.)
          const waited = now - run.waitSince;
          run.t0 = now - (run.frames + 1) / FPS * 1000;
          due = run.frames + 1;
          run.win.waited += waited; run.win.events++;
          run.waitSince = null;
        }
        if (run.rb) spec = stepNet(use, full);
        else { espW(row); run.s.runFrame(row); relogio(); }
        run.book.delete(run.frames - 600);
      } else {
        const k = [];
        for (let p = 0; p < run.n; p++) k.push(keys[p] | 0);
        espW(k);
        if (run.free && SNES) {   // Mundo livre: inimigos dos outros que sumiram há 1,5 s saem; os outros entram neste SNES
          for (const [kk, sn] of Object.entries(run.peerSnaps)) if (run.frames - sn.at > 90) delete run.peerSnaps[kk];
          coopBefore(run.s, Object.values(run.peerSnaps));
        }
        // GBA com o cabo pela internet: o cabo entrega o que chegou antes do quadro e recolhe o que o jogo
        // mandou depois dele (a memória do GBA só é achada quando ela já tem conteúdo, logo no começo)
        if (run.cabo && !run.hle) {
          const ram = run.s.ram(0);
          if (ram) run.hle = LinkHLE.create(run.cabo, ram, run.me, (msg) => {
            const b = LinkHLE.encode(run.me, msg);
            if (b) postMessage({ t: "cabo", bytes: b }, [b.buffer]);
          });
          if (run.hle && run.caboAuto) run.hle.autoLiga();
          if (run.hle && (run.speed || 1) > 1) run.hle.acelerando = true;   // já estava acelerando quando o cabo apareceu
          if (run.hle && run.caboPrio) run.hle.prioridade = run.caboPrio;
          if (run.hle && run.s.romWrite) run.hle.aoCaixas = (at, b) => run.s.romWrite(at, b);
          // alguém saiu no meio da luta pelo cabo: volta para a foto de antes da luta (memória inteira do motor, sem a ROM)
          if (run.hle && run.s.canSnapshot && run.n === 1) {
            run.hle.aoFoto = (reuse) => run.s.snapshot(reuse);
            run.hle.aoVolta = (snap, quem) => { run.s.restore(snap); postMessage({ t: "caboVolta", quem }); };
          }
          if (run.hle) { run.hle.aoCapacete = (v) => postMessage({ t: "capOutro", v }); if (run.capV != null) run.hle.capacete(run.capV); }
          if (run.hle) run.hle.aoBarco = (from, m) => (run.barcoOut || (run.barcoOut = new Map())).set(from, { est: m.est, pos: m.pos, dir: m.dir, t: run.frames });
          if (run.hle) for (const d of run.caboEarly.splice(0)) d.left != null ? run.hle.left(d.left) : run.hle.recv(d.from, d.m);
        }
        if (run.hle && run.meNovo != null && run.hle.troca(run.meNovo)) { run.me = run.meNovo; run.meNovo = null; }
        if (run.hle) { run.hle.pre(); k[0] = run.hle.teclas(k[0]); }
        // Kirby: um mundo só, o do host (kirbymundo.js no Amazing Mirror, nightmare.js no Nightmare in Dream Land). Ele roda
        // o quadro quando há alguém junto
        if (run.solokc && !run.ks && run.s.ram(0)) {
          run.meu = run.s;
          run.ks = (run.solokc === "nd" ? KirbyNightmare : KirbyMundo).create({ motor: run.s, me: run.me, saveInicial: run.kmSave, novo: run.kmNovo, prio: () => run.caboPrio,
            send: (b, conf) => postMessage({ t: "kc", bytes: b, conf: !!conf }, [b.buffer]),
            aviso: (texto) => { postMessage({ t: "km", texto }); if (texto === "voltou") adota(); } });
        }
        let junto = false;
        if (run.ks) {
          junto = run.ks.quadro(keys[0] & 0x7FFF);   // 0x400 Especial, 0x800 Cutter, 0x1000 Meta Knight (Shift), 0x2000 coroa (1) e 0x4000 mini Master Hand (V) viajam junto
          run.s = run.ks.motor();
          if (junto === "espera") break;
        }
        if (!junto) run.s.runFrame(k);
        relogio();
        if (run.hle) run.hle.post();
      }
      // acelerando: só a imagem do último quadro da rodada vai para a tela; o som de todos entra no ffAudio
      if (speed > 1 && run.frames + 1 < due && ran + 1 < cap && performance.now() + (run.busyN ? run.busy / run.busyN : 4) < budget) {
        const a0 = run.s.audio(0); ffBufs.push(a0.samples); ffRate = a0.rate;
        run.frames++; ran++; run.busy += performance.now() - tf; run.busyN++; continue;
      }
      // Mundo livre: onde está o MEU Higgins (e o desenho dele, se for novo) e os inimigos dos quais sou dono
      let g = null, poofs = null;
      if (run.free && SNES) {
        try {
          const c = Ghost.capture(run.s);
          g = c.g;
          if (c.img && !run.sentIds.has(g.id)) {
            run.sentIds.add(g.id);
            postMessage({ t: "gbmp", id: g.id, w: c.img.w, h: c.img.h, px: c.img.px }, [c.img.px.buffer]);
          }
        } catch (e) { g = null; }
        if (g) {
          const peers = Object.values(run.peerSnaps).map(sn => ({ slot: sn.from, room: sn.room, cam: sn.cam }));
          const res = CoopSync.after(run.cs[0], run.s, g, peers);
          run.lastG[0] = g;
          if (res.snap) { const b = CoopSync.encodeSnap(res.snap, run.me); postMessage({ t: "osnap", bytes: b }, [b.buffer]); }
          for (const h of res.hits) { const b = CoopSync.encodeHit(h, run.me); postMessage({ t: "ohit", bytes: b }, [b.buffer]); }
          if (res.kills.length) postMessage({ t: "kills", list: res.kills });
          if (run.frames % 60 === 0) CoopSync.prune(run.cs[0], [g.room, ...peers.map(p => p.room)]);
        }
      }
      // imagem + som DESTE quadro, numerados: a página mostra cada um na hora certa
      const vids = [];
      for (const i of view) {
        if (i >= run.n) continue;
        const buf = pool.pop() || new ArrayBuffer(FRAME_BYTES);
        run.s.video(i, new Uint8Array(buf));
        if (i === 0 && run.cl) run.cl.video(new Uint8Array(buf), run.frames);   // nuvens passando só na água (clima.js)
        vids.push({ i, buf }); transfer.push(buf);
      }
      const a = run.s.audio(run.net ? run.slot : 0);   // som do SEU Kirby (no "Mesmo PC", o do P1)
      if (speed > 1) { ffBufs.push(a.samples); ffRate = a.rate; out.push({ f: run.frames, vids, audio: null }); }
      else if (audioPort) {   // som vai direto para a placa, sem passar pela página
        audioPort.postMessage(a, [a.samples.buffer]);
        out.push({ f: run.frames, vids, audio: null, g, poofs });
      } else {
        transfer.push(a.samples.buffer);
        out.push({ f: run.frames, vids, audio: a, g, poofs });
      }
      run.frames++; ran++;
      run.busy += performance.now() - tf; run.busyN++;
      // acerto de compasso: atrasa o relógio 0,1 ms por quadro (o jogo anda 0,6% mais devagar por
      // ~3 s) até ficar 1 quadro para trás. Precisa ser suave: o som sai no ritmo do jogo, e com
      // 1,5 ms por quadro (9% mais devagar) a reserva de som esvaziava e o som picotava (convidado).
      if (run.slew > 0) { const d = Math.min(run.slew, 0.1); run.t0 += d; run.slew -= d; }
      // conferência de sincronia entre os aparelhos: só de quadros com os botões de verdade de todos
      if (run.net && !run.kc && !spec && run.frames % HASH_EVERY === 0) sendHash();
    }
  } catch (err) {
    clearInterval(iv); iv = null;
    postMessage({ t: "err", msg: "O motor parou: " + (err && err.message || err) });
    return;
  }
  if (ffBufs && ffBufs.length) {
    // tempo real que este som cobre: desde o último som acelerado (no máximo 50 ms: depois de uma pausa não acumula)
    const ms = run.ffT == null ? 1000 / FPS : Math.min(50, now - run.ffT);
    run.ffT = now;
    const fa = ffAudio(ffBufs, ffRate, ms);
    if (fa) {
      if (audioPort) audioPort.postMessage(fa, [fa.samples.buffer]);
      else if (out.length) { out[out.length - 1].audio = fa; transfer.push(fa.samples.buffer); }
    }
  }
  if (out.length) {
    postMessage({ t: "frames", list: out }, transfer);
    run.fpsN += ran;
  }
  if (now - run.fpsT >= 1000) {
    let waiting = [], waitMs = 0;
    if (run.net && run.waitSince !== null && now - run.waitSince > 500) {
      const row = run.book.get(run.frames) || [];
      waiting = [...Array(run.n).keys()].filter(i => row[i] == null);
      waitMs = now - run.waitSince;   // há quanto tempo o jogo está parado esperando (a página encerra aos 30 s)
    }
    // carga do motor: quanto do tempo de 1 quadro (16,7 ms) ele gasta rodando os GBAs (100% = no limite)
    const load = run.busyN ? Math.round(run.busy / run.busyN / (1000 / FPS) * 100) : null;
    postMessage({ t: "status", fps: run.fpsN / ((now - run.fpsT) / 1000), frame: run.frames, waiting, waitMs,
                  delay: run.net ? run.delay : null, load, marg: run.marg, coop: run.ks ? run.ks.resumo() : run.hle ? run.hle.resumo : null, kcs: run.ks ? run.ks.medidas() : null,
                  cabo: run.hle && run.hle.medidas ? run.hle.medidas() : null, kc: run.kc ? run.kc.medidas() : null,
                  rb: run.rb ? { count: run.rb.count, resim: run.rb.resim, limit: predLimit() } : null, luta: lutaDiag() });
    run.fpsT = now; run.fpsN = 0; run.busy = 0; run.busyN = 0; run.marg = {};
    if (run.rb) {
      run.rb.count = 0; run.rb.resim = 0;
      // segurança: fotografia de quadro já confirmado nunca mais é usada; e as de sobra (para reusar) não
      // passam do máximo de quadros supostos
      for (const f of run.rb.snaps.keys()) if (f < run.confirmed) dropSnap(f);
      run.rb.spare.length = Math.min(run.rb.spare.length, RB_MAX + 1);
    }
  }
  if (run.net && !run.kc) autoDelay(now);
  // save para guardar: só sem quadros supostos (um save "do futuro suposto" poderia estar errado)
  if (now - run.snapT >= SNAP_MS && (!run.rb || run.confirmed === run.frames)) snapshot();
}

// Resumo da luta pelo cabo para o log do coop (08/11: a luta dos 3 parou ao vivo e o log não dizia onde). Só com o cabo
// ligado e na tela da batalha do Quetzal: tela atual, o que está pendente (gBattleControllerExecFlags) e a função de
// controle de cada lugar, a equipe em campo (gBattlerPartyIndexes), o comando do script e as tarefas. Lido, nunca escrito.
function lutaDiag() {
  try {
    if (!run || !run.quetzal || !run.hle || !run.hle.resumo || !run.hle.resumo.ligados) return null;
    const m = run.s.ram(0), cb2 = m.r32(0x03002664) >>> 0;
    if (cb2 !== 0x0803F431 && cb2 !== 0x080FB13D && m.r8(0x0203FE00) === 0) return null;
    const h = (v) => (v >>> 0).toString(16), ctl = [], tk = [];
    for (let b = 0; b < 6; b++) ctl.push(h(m.r32(0x0203FA00 + 4 * b)));
    for (let t = 0; t < 16; t++) if (m.r8(0x03005640 + 40 * t + 4)) tk.push(h(m.r32(0x03005640 + 40 * t)));
    const ci = m.r32(0x0202320C) >>> 0;
    return "tela " + h(cb2) + " · pendente " + h(m.r32(0x02023040)) + " · ctl " + ctl.join(" ") + " · em campo " +
      [0, 1, 2, 3, 4, 5].map(b => m.r16(0x0203F400 + 2 * b)).join(",") + " · ausentes " + h(m.r8(0x02023209)) +
      " · script " + h(ci) + " · tarefas " + tk.join(" ") + " · tripla " + m.r8(0x0203FE00) +
      // figura de cada lugar do nosso lado: número, em uso ("-" livre), tile e paleta; caixa de vida idem (08/11: borrão no meio)
      " · figuras " + [0, 2, 4].map(b => { const f = (id) => { if (id >= 64) return id + "?"; const a = 0x02020630 + 0x44 * id; return id + ((m.r8(a + 0x3E) & 1) ? "" : "-") + "t" + (m.r16(a + 4) & 0x3FF) + "p" + (m.r8(a + 5) >> 4); }; return "L" + b + " " + f(m.r8(0x0203F664 + b)) + "/cx " + f(m.r8(0x0203F9F8 + b)); }).join(" ");
  } catch (e) { return null; }
}

// ---------- editor de eventos do Pokémon Quetzal (editorqz.js; a tela fica no editor.js) ----------
// Nunca na sala por rollback (lá todos rodam a mesma ROM). Os eventos são escritas na ROM da partida (romWrite), refeitas
// do zero a cada aplicação: desfaz as anteriores (cabeçalhos originais + faixas livres de volta a 0xFF) e monta de novo.
let edPend = null, edOrig = null, edOrigScr = null, edVig = [], edVigVoo = false, edGuarda = null, edPintOrig = {}, edNovos = [];
const edPode = () => run && run.quetzal && !run.rb && !SNES && run.s.romWrite;
function edBus() {
  const s = run.s, r16 = (a) => s.read16(0, a) & 0xFFFF;
  return { r16, r8: (a) => (r16(a & ~1) >> ((a & 1) * 8)) & 255, r32: (a) => (r16(a) | (r16(a + 2) << 16)) >>> 0 };
}
// Música (aba 🎵 do editor): lista lida uma vez; cabeçalhos mudados -> música original; script de tocar (playbgm) num
// pedaço livre da área do barco (0x09FF1DF0, 16 bytes; o site manda o jogo rodar pelo contexto de script 0x03000EF0).
let edMusLista = null, edMusOrig = new Map();
const MUS_TOCA = 0x09FF1DF0;
function edAplica(m) {
  if (!run) { edPend = m; return; }
  if (!edPode()) return postMessage({ t: "ed-ok", avisos: ["Os eventos não valem nesta partida (sala por rollback)."] });
  const bus = edBus(), escreve = (lista) => { for (const [a, b] of lista) run.s.romWrite(a - 0x08000000, Uint8Array.from(b)); };
  if (edOrig || edGuarda) escreve(EditorQZ.desfazer(bus, edOrig, edOrigScr, edGuarda));
  const ev = { mapas: m.ev && m.ev.mapas || {}, pint: m.ev && m.ev.pint || {}, novos: m.ev && m.ev.novos || [] };
  // pintura e fundos do mar primeiro (o montar dos eventos lê da ROM os cabeçalhos dos mapas novos)
  const mm = EditorQZ.montarMapas(bus, ev);
  escreve(mm.escritas);
  const r = EditorQZ.montar(bus, ev, mm.est);
  escreve(r.escritas);
  r.avisos = [...mm.avisos, ...r.avisos];
  edGuarda = mm.guarda; edPintOrig = mm.pintOrig; edNovos = ev.novos;
  // eventos mudados no editor (reset): o save esquece que eles já sumiram/já deram o item (marca "uma vez" desligada)
  const ramR = run.s.ram(0);
  if (ramR && !m.silencioso) {
    const s1 = ramR.r32(0x030055BC);
    if (s1 >= 0x02000000 && s1 < 0x02040000 - 0x2000)
      for (const l of Object.values(ev.mapas)) for (const e of l) if (e.reset && e.marca) ramR.w8(s1 + (e.marca >> 3), ramR.r8(s1 + (e.marca >> 3)) & ~(1 << (e.marca & 7)));
  }
  edOrig = ev.orig || {}; edOrigScr = ev.origScr || null; edVig = r.vigias || [];
  // músicas dos lugares (aba 🎵 Música): dados.musica = { "g.n": música }. Volta as antigas e grava as novas no cabeçalho +0x10
  for (const [h, v] of edMusOrig) run.s.romWrite(h + 0x10 - 0x08000000, Uint8Array.of(v & 0xFF, v >> 8));
  edMusOrig = new Map();
  for (const [k, id] of Object.entries(m.ev && m.ev.musica || {})) {
    const [g, n] = k.split(".").map(Number), h = EditorQZ.cabecalho(bus, g, n); if (!h || !(id >= 0)) continue;
    edMusOrig.set(h, bus.r16(h + 0x10)); run.s.romWrite(h + 0x10 - 0x08000000, Uint8Array.of(id & 0xFF, id >> 8));
  }
  // O jogo guarda na RAM uma cópia do cabeçalho do mapa atual (gMapHeader 0x02038CB0: +4 eventos, +8 scripts). Se
  // aplicamos com o jogador DENTRO de um mapa editado, essa cópia ainda aponta para a lista velha, que acabou de ser
  // apagada/regravada em outro lugar: as portas liam lixo e ninguém conseguia sair (relato 03/11, Wally no mapa 22.0).
  // Agora a cópia passa a apontar para o cabeçalho de agora (lista nova, ou a original se o mapa não tem mais eventos).
  const ram = run.s.ram(0);
  if (ram) {
    const s1 = ram.r32(0x030055BC);
    if (s1 >= 0x02000000 && s1 < 0x02040000 - 0x2000) {
      const g = ram.r8(s1 + 0x474), n = ram.r8(s1 + 0x475), h = EditorQZ.cabecalho(bus, g, n);
      const w32 = (a, v) => { ram.w16(a, v & 0xFFFF); ram.w16(a + 2, v >>> 16); };
      // fundo do mar seu: o desenho dele pode ter mudado de lugar (as faixas livres são refeitas a cada Salvar)
      const novo = g === 0 && ev.novos.some((x) => x.num === n);
      if (h && (novo || bus.r32(h) === ram.r32(0x02038CB0))) {
        if (novo) w32(0x02038CB0, bus.r32(h));
        w32(0x02038CB4, bus.r32(h + 4)); w32(0x02038CB8, bus.r32(h + 8)); w32(0x02038CBC, bus.r32(h + 0xC));   // +0xC ligações (mergulho)
      }
      if (h) {   // música deste lugar mudou: vale já (cópia do cabeçalho na RAM +0x10) e toca a nova ao salvar
        const mus = bus.r16(h + 0x10);
        if (ram.r16(0x02038CC0) !== mus) { ram.w16(0x02038CC0, mus);
          if (!m.silencioso && ram.r8(0x03000EE8) === 2) { run.s.romWrite(MUS_TOCA - 0x08000000, Uint8Array.of(0x33, mus & 0xFF, mus >> 8, 0x00, 0x02));
            const C = 0x03000EF0; ram.w8(C, 0); ram.w8(C + 1, 1); ram.w16(C + 8, MUS_TOCA & 0xFFFF); ram.w16(C + 10, MUS_TOCA >>> 16); ram.w8(0x03000EE8, 0); } }
      }
    }
  }
  postMessage({ t: "ed-ok", avisos: r.avisos, marcas: ev.mapas, silencioso: !!m.silencioso, usado: r.usado, livre: EditorQZ.LIVRE.reduce((t, [a, b]) => t + b - a, 0) });
}
// O jogo guarda no save uma cópia das pessoas do mapa atual (SaveBlock1 +0x1790, 24 bytes cada) e, ao continuar um jogo
// salvo, usa essa cópia: o evento novo só nasceria depois de sair e voltar ao mapa. A cada 30 quadros: se o mapa carregado
// usa a NOSSA lista (ponteiro de eventos do gMapHeader 0x02038CB4 dentro das faixas do editor) e a cópia está diferente,
// copia a lista certa. O jogo cria quem faltar quando a câmera anda (TrySpawnObjectEvents lê essa cópia).
// Barco da Rota 104 (game.js quetzalBarco; fonte hack-fonte/nuvem/barco/barco.py). Estado no save (variáveis sem uso):
// V_EST 0x409B = 0 no píer, 1 navegando, 0x8000|grupo<<8|num estacionado; V_POS 0x409D = x|y<<8; V_DIR 0x4065 = direção
// do jogador fora da água (o script do barco estacionado lê). A cada quadro: marca do desenho (0x0203FF39) e jogador
// escondido dentro do barco enquanto navega; sem batalhas (encontros selvagens desligados e treinadores sem visão,
// tudo devolvido ao descer); ao descer em terra o barco fica na água de onde você saiu, como objeto
// 0xF0 na lista do mapa (cópia em 0x09FF1F30 com ele no fim, até 50 objetos) e o barco do píer (objeto 7) vai para longe.
// O site manda o jogo rodar scripts pelo contexto global (0x03000EF0; situação 0x03000EE8: 2 = parado).
// Falar com o barco: o jogo só conversa com objeto da mesma altura (barco na água = 1, você na areia = 3), então o barco
// estacionado também ganha uma placa invisível (altura 0 = qualquer) no quadrado dele, na cópia das placas em 0x09FF6780.
const BARCO = { FLAG: 0x0203FF39, V_EST: 0x409B, V_POS: 0x409D, V_DIR: 0x4065, ID: 0xF0, LISTA: 0x09FF1F30, MAXOBJ: 50, PLACAS: 0x09FF6780, MAXPL: 55,
  POE: 0x9FF1C42, TIRA7: 0x9FF1C4B, TIRAF0: 0x9FF1C4F, PARADO: 0x9FF1B6C, PIER: [0, 19], O7: { x: 12, y: 54 } };
// Surf flutuando do personagem 657 (pedido 15/11): o sprite de surf dele (660) é ele com uma aura em volta (QZ_FLUTUA
// no game.js). "Sem aura e vai se criando": fora do mar a tabela de imagens do 660 aponta para ele SEM aura, e desde o
// pulo a aura sobe dos pés à cabeça (5 estágios, romWrite na tabela + o quadro é copiado de novo zerando a espera da
// animação, sprite +0x2C) até os quadros finais. As cores dela (7 e 9 da paleta dele, que ele não usa a pé) também
// clareiam até o azul. Saindo do mar (pulo para a terra: ainda o 660, mas sem a marca 8 de surf, 32 quadros) é o
// contrário: a aura desce da cabeça aos pés e some em SAI quadros; depois as cores voltam às da ROM (paleta 0x08F549D4, também a pé e na moto).
// Lapras: com o 657 em jogo, os modelos do Lapras e do pescoço (vagas 0-2 das tabelas do barco) usam um OAM "apagado",
// então ele nunca aparece, nem no 1º quadro. Barco (vaga 3, marca 0x0203FF39) fica de fora.
// Coop: o boneco de um amigo (objeto 200+vaga) surfando com o 657 usa o mesmo sprite 660; enquanto há um assim na tela
// (e eu não estou surfando com o 657) a tabela fica nos quadros finais, a aura dele ganha as cores azuis e a bolha
// cinza que o coop desenha embaixo dele (0x0825FA95) some.
const FLUTUA = { GFX: 10660, EU: [10657, 10665], PASSOS: 54, SAI: 26, IDX: [7, 9], PAL: 0x08F549D4, REG: 0x09089094, TAB: 0x090F6000,
  EST: 0x090F3000, FIM: 0x090F4E00, OAM: 0x090F6140, OAM_ORIG: 0x090663D8, MODELOS: [0x09FF19A0, 0x09FF19B8, 0x09FF19D0, 0x09FF1A60, 0x09FF1A78, 0x09FF1A90],
  MUS: { SURF: 365, NOVA: 438, ATUAL: 0x03000FF8, PROX: 0x03000FFA, EST: 0x03000FFC },
  DIR: [0, 1, 2, 0, 0, 1, 1, 2, 2], DE: [[56, 104, 168], [72, 128, 192]], PARA: [[40, 88, 200], [136, 200, 248]] };
function flutuaVigia() {
  const ram = run.s.ram(0); if (!ram) return;
  const bus = edBus(), A = 0x08000000; if (bus.r32(FLUTUA.REG + 28) !== FLUTUA.TAB) return;   // ROM sem o QZ_FLUTUA
  const rw = (a, bytes) => run.s.romWrite(a - A, Uint8Array.from(bytes)), u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24];
  const pi = ram.r8(0x02039075) & 0x7F, ob = 0x02038D10 + 0x24 * pi, gfx = ram.r16(ob + 4);
  const sp = 0x02020630 + 0x44 * ram.r8(ob + 0x23), slot = ram.r8(sp + 5) >> 4;
  // Lapras invisível só para quem joga com o 657
  const eu = gfx >= FLUTUA.EU[0] && gfx <= FLUTUA.EU[1], oam = eu ? FLUTUA.OAM : FLUTUA.OAM_ORIG;
  // música do surf (pedido 15/11): com o 657 a do Surf (365) vira a da Câmara Selada (438). O jogo põe a do surf na fila
  // (próxima música 0x03000FFA, estado 6 = a atual sumindo); ao carregar um mapa surfando ela começa direto (atual
  // 0x03000FF8, também na volta da luta): aí troca a atual por 438 com o estado 1 (o jogo toca a atual no quadro
  // seguinte e vai para 2). NÃO usar o estado 6 aqui: ele espera a música sumir e ninguém mandou sumir, a música
  // ficava presa no Surf (e a porta de casa travava esperando ela parar).
  if (eu) {
    if (ram.r16(FLUTUA.MUS.PROX) === FLUTUA.MUS.SURF) ram.w16(FLUTUA.MUS.PROX, FLUTUA.MUS.NOVA);
    else if (ram.r16(FLUTUA.MUS.ATUAL) === FLUTUA.MUS.SURF && ram.r8(FLUTUA.MUS.EST) === 2) { ram.w16(FLUTUA.MUS.ATUAL, FLUTUA.MUS.NOVA); ram.w16(FLUTUA.MUS.PROX, 0); ram.w8(FLUTUA.MUS.EST, 1); }
  }
  for (const m of FLUTUA.MODELOS) { const v = bus.r32(m + 4); if ((v === FLUTUA.OAM || v === FLUTUA.OAM_ORIG) && v !== oam) rw(m + 4, u32(oam)); }
  // estágio da aura: -1 = sem aura (fora do mar), 0..4 crescendo, 5 = final
  const tabela = (e) => {
    if (run.flutuaEst === e) return false; run.flutuaEst = e;
    const b = []; for (let f = 0; f < 9; f++) b.push(...u32(e >= 5 ? FLUTUA.FIM + 512 * f : FLUTUA.EST + 512 * (3 * Math.max(0, e) + FLUTUA.DIR[f])), 0, 2, 0, 0);
    rw(FLUTUA.TAB, b); return true;
  };
  // bonecos dos amigos surfando com o 657
  const fant = [];
  for (let k = 0; k < 16; k++) { const o = 0x02038D10 + 0x24 * k; if ((ram.r8(o) & 1) && ram.r8(o + 8) >= 200 && ram.r8(o + 8) < 208 && ram.r16(o + 4) === FLUTUA.GFX && !(ram.r8(o + 1) & 0x20)) fant.push(0x02020630 + 0x44 * ram.r8(o + 0x23)); }
  const cor = (sl, k, rgb) => { const i = 256 + sl * 16 + FLUTUA.IDX[k], v = (rgb[0] >> 3) | (rgb[1] >> 3) << 5 | (rgb[2] >> 3) << 10; ram.w16(0x020391FC + i * 2, v); ram.w16(0x020395FC + i * 2, v); };
  const devolve = (sl) => FLUTUA.IDX.forEach((c) => { const i = 256 + sl * 16 + c, v = bus.r16(FLUTUA.PAL + c * 2); ram.w16(0x020391FC + i * 2, v); ram.w16(0x020395FC + i * 2, v); });
  const slots = new Set(fant.map((q) => ram.r8(q + 5) >> 4));
  for (const sl of run.flutuaSlots || []) if (!slots.has(sl) && sl !== slot) devolve(sl);
  run.flutuaSlots = slots;
  if (fant.length && !(gfx === FLUTUA.GFX && !ram.r8(BARCO.FLAG))) {
    if (tabela(5)) fant.forEach((q) => ram.w8(q + 0x2C, ram.r8(q + 0x2C) & 0xC0));   // copia o quadro de novo
    for (const sl of slots) FLUTUA.PARA.forEach((c, k) => cor(sl, k, c));
  }
  for (let i = 0; i < 64 && fant.length; i++) {   // bolha cinza embaixo deles
    const q = 0x02020630 + i * 0x44; if (!(ram.r8(q + 0x3E) & 1) || ram.r32(q + 0x1C) !== 0x0825FA95) continue;
    if (fant.some((b) => Math.abs((ram.r16(q + 0x20) << 16 >> 16) - (ram.r16(b + 0x20) << 16 >> 16)) <= 4 && Math.abs((ram.r16(q + 0x22) << 16 >> 16) - (ram.r16(b + 0x22) << 16 >> 16)) <= 20)) { const v = ram.r8(q + 0x3E); if (!(v & 4)) ram.w8(q + 0x3E, v | 4); }
  }
  if (gfx !== FLUTUA.GFX || ram.r8(BARCO.FLAG)) {
    if (!fant.length) tabela(-1);
    if (run.flutua) {   // saiu do mar: as cores da aura voltam às originais
      FLUTUA.IDX.forEach((c) => { const i = 256 + slot * 16 + c, v = bus.r16(FLUTUA.PAL + c * 2); ram.w16(0x020391FC + i * 2, v); ram.w16(0x020395FC + i * 2, v); });
      run.flutua = null;
    }
    return;
  }
  const f = run.flutua || (run.flutua = { t0: run.frames });
  let t = Math.min(1, (run.frames - f.t0) / FLUTUA.PASSOS);
  if (!(ram.r8(0x02039070) & 8)) {   // pulando para a terra: a aura volta ao mar
    if (f.sai == null) f.sai = { f: run.frames, t };
    t = Math.max(0, f.sai.t * (1 - (run.frames - f.sai.f) / FLUTUA.SAI));
  } else f.sai = null;
  const e = t * t * (3 - 2 * t);
  if (tabela(Math.min(5, Math.floor(t * 6)))) ram.w8(sp + 0x2C, ram.r8(sp + 0x2C) & 0xC0);   // copia o quadro de novo já no próximo
  FLUTUA.PARA.forEach((c, k) => {
    const rgb = c.map((x, j) => Math.round(FLUTUA.DE[k][j] + (x - FLUTUA.DE[k][j]) * e) >> 3), v = rgb[0] | rgb[1] << 5 | rgb[2] << 10;
    const i = 256 + slot * 16 + FLUTUA.IDX[k];
    ram.w16(0x020391FC + i * 2, v); ram.w16(0x020395FC + i * 2, v);
  });   // todo quadro: se o jogo recarregar a paleta (menu, luta) volta azul; o dia e noite pinta por cima logo depois
  // garantia: se algum Lapras nascer de outro jeito, some
  const some = (q) => { const v = ram.r8(q + 0x3E); if (!(v & 4)) ram.w8(q + 0x3E, v | 4); };
  for (let i = 0; i < 64; i++) {
    const q = 0x02020630 + i * 0x44; if (!(ram.r8(q + 0x3E) & 1) || ram.r32(q + 0x1C) !== 0x081DCFD9 || ram.r16(q + 0x32) !== pi) continue;
    some(q);
    for (let j = 0; j < 64; j++) { const r = 0x02020630 + j * 0x44; if ((ram.r8(r + 0x3E) & 1) && ram.r32(r + 0x1C) === 0x08296329 && ram.r32(r + 0x20) === ram.r32(q + 0x20)) some(r); }
  }
}
// Ondinhas na água (pedido 16/11): o rastro de ondinhas do lago vale também no mar (game.js QZ_ONDAS muda
// MetatileBehavior_HasRipples 0x080C8CE8). Parado na água (surfando, fora do barco), uma ondinha nasce embaixo de você a
// cada ONDA.CADA quadros (pulsando): script setfieldeffectargument 0..3 + dofieldeffect 5 (FLDEFF_RIPPLE, os mesmos
// argumentos do DoRippleFieldEffect do jogo: x do sprite, y + altura/2 - 2, 151, 3) gravado em ONDA.SCR (faixa zerada
// depois do QZ_FLUTUA) e rodado pelo contexto global de script só com ele parado (0x03000EE8 = 2), dura um quadro.
const ONDA = { FUNC: 0x080C8CE8, NOVA: 0x28063810, SCR: 0x090F6400, CADA: 44, PARADO: 20 };
function ondaVigia() {
  const ram = run.s.ram(0); if (!ram) return;
  const bus = edBus(), o = run.onda || (run.onda = { k: "", t: 0, ult: 0 });
  if (bus.r32(ONDA.FUNC + 4) !== ONDA.NOVA) return;   // ROM sem o QZ_ONDAS
  const pi = ram.r8(0x02039075) & 0x7F, ob = 0x02038D10 + 0x24 * pi, si = ram.r8(ob + 0x23), sp = 0x02020630 + 0x44 * si;
  if (pi >= 16 || si >= 64 || !(ram.r8(ob) & 1) || !(ram.r8(sp + 0x3E) & 1) || ram.r32(0x03002664) !== 0x080C2965 ||
      !(ram.r8(0x02039070) & 8) || ram.r8(BARCO.FLAG)) { o.k = ""; return; }
  const x = ram.r16(sp + 0x20) << 16 >> 16, y = (ram.r16(sp + 0x22) << 16 >> 16) + 14;
  const k = [ram.r16(ob + 0x10), ram.r16(ob + 0x12), x, y].join();
  if (k !== o.k) { o.k = k; o.t = run.frames; o.ult = 0; return; }   // andou: o rastro do jogo cuida
  const parado = run.frames - o.t;
  if (parado < ONDA.PARADO || run.frames - o.ult < ONDA.CADA || ram.r8(0x03000EE8) !== 2 || x < 0 || y < 0 || x > 0x3FFF || y > 0x3FFF) return;
  const scr = ONDA.SCR, z = bus.r8(scr);
  if (z !== 0 && z !== 0x9D) return;   // faixa ocupada por outra coisa: não mexe
  const arg = (i, v) => [0x9D, i, v & 255, v >> 8];
  run.s.romWrite(scr - 0x08000000, Uint8Array.from([...arg(0, x), ...arg(1, y), ...arg(2, 151), ...arg(3, 3), 0x9C, 5, 0, 0x02]));
  const C = 0x03000EF0; ram.w8(C, 0); ram.w8(C + 1, 1); ram.w16(C + 8, scr & 0xFFFF); ram.w16(C + 10, scr >>> 16); ram.w8(0x03000EE8, 0);
  o.ult = run.frames;
}
function barcoVigia() {
  const ram = run.s.ram(0); if (!ram) return;
  const s1 = ram.r32(0x030055BC); if (s1 < 0x02000000 || s1 >= 0x0203E000) return;
  const bus = edBus(), A = 0x08000000, rw = (a, bytes) => run.s.romWrite(a - A, Uint8Array.from(bytes));
  const V = (v) => s1 + 0x1D4 + 2 * (v - 0x4000);
  const b = run.barco || (run.barco = { esp: 0, trein: new Map(), desl: null, orig: null, o7: null, lanc: 0, ag: null });
  const campo = ram.r32(0x03002664) === 0x080C2965, livre = ram.r8(0x03000EE8) === 2;
  const pi = ram.r8(0x02039075) & 0x7F, ob = 0x02038D10 + 0x24 * pi, agua = ram.r8(0x02039070) & 0x18;
  const px = ram.r16(ob + 0x10) - 7, py = ram.r16(ob + 0x12) - 7, mapa = (ram.r8(s1 + 0x474) << 8) | ram.r8(s1 + 0x475);
  const u16 = (v) => [v & 255, (v >> 8) & 255], u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const lanca = (ptr) => { if (!livre || !campo || run.frames - b.lanc < 60) return; b.lanc = run.frames; const C = 0x03000EF0;
    ram.w8(C, 0); ram.w8(C + 1, 1); ram.w16(C + 8, ptr & 0xFFFF); ram.w16(C + 10, ptr >>> 16); ram.w8(0x03000EE8, 0); };
  // o barco em que você navega (sprite do surf, callback 0x081DCFD9) está na tela?
  // (só o meu: o sprite guarda em +0x32 o objeto que ele segue; os barcos dos amigos seguem os bonecos deles)
  let blob = false; for (let i = 0; i < 64 && !blob; i++) { const sp = 0x02020630 + i * 0x44; if ((ram.r8(sp + 0x3E) & 1) && ram.r32(sp + 0x1C) === 0x081DCFD9 && ram.r16(sp + 0x32) === pi) blob = true; }
  const objBarco = (id) => { for (let k = 0; k < 16; k++) { const q = 0x02038D10 + 0x24 * k; if ((ram.r8(q) & 1) && ram.r8(q + 8) === id && ram.r16(q + 4) === 88) return q; } return 0; };
  const esconde = (q, sim) => { const v = ram.r8(q + 1); if (!!(v & 0x20) !== sim) ram.w8(q + 1, sim ? v | 0x20 : v & ~0x20); };
  const cab = (g, n) => { const l = bus.r32(0x08932FB8 + 4 * g); return l >= A ? bus.r32(l + 4 * n) : 0; };
  let est = ram.r16(V(BARCO.V_EST));
  if (campo) { const d = agua ? 0 : ram.r8(ob + 0x18) & 0xF; if (ram.r16(V(BARCO.V_DIR)) !== d) ram.w16(V(BARCO.V_DIR), d); }
  // barco do píer (objeto 7 da Rota 104): longe quando o barco não está lá
  if (!b.o7) { const h = cab(0, 19), ev = h ? bus.r32(h + 4) : 0, n = ev ? bus.r8(ev) : 0, l = ev ? bus.r32(ev + 4) : 0;
    for (let i = 0; i < n && !b.o7; i++) { const o = l + 24 * i; if (bus.r8(o) === 7 && bus.r16(o + 2) === 88) b.o7 = { o, x: bus.r16(o + 4), y: bus.r16(o + 6) }; }
    if (!b.o7) b.o7 = { o: 0 }; }
  if (b.o7.o) { const quer = est ? [0x7FFF, 0x7FFF] : [b.o7.x, b.o7.y];
    if (bus.r16(b.o7.o + 4) !== quer[0]) rw(b.o7.o + 4, [...u16(quer[0]), ...u16(quer[1])]);
    if (est && mapa === 0x0013) for (let i = 0; i < 64; i++) { const o = s1 + 0x1790 + 24 * i;
      if (ram.r8(o) === 7 && ram.r16(o + 2) === 88 && ram.r16(o + 4) !== 0x7FFF) { ram.w16(o + 4, 0x7FFF); ram.w16(o + 6, 0x7FFF); } }
    const o7 = mapa === 0x0013 ? objBarco(7) : 0;
    if (est && o7 && (est !== 1 || blob)) { esconde(o7, true); lanca(BARCO.TIRA7); } }   // embarcando: some só quando o outro já está na tela
  // embarcando no barco estacionado: ele some quando o barco de navegar aparece
  if (est === 1 && blob) { const q = objBarco(BARCO.ID); if (q) { esconde(q, true); lanca(BARCO.TIRAF0); } }
  // navegando
  const navega = est === 1 && agua;
  if (est === 1) {
    if (ram.r8(BARCO.FLAG) === 0) ram.w8(BARCO.FLAG, agua ? 2 : 1);   // save carregado navegando: o desenho já sai como barco
    if (agua) { ram.w8(BARCO.FLAG, 2); ram.w8(ob + 1, ram.r8(ob + 1) | 0x20); b.ag = { mapa, x: px, y: py, d: ram.r8(ob + 0x18) & 0xF }; b.esp = 0; }
    else if (b.ag && ram.r8(BARCO.FLAG) === 2) {   // desceu em terra: o barco fica onde você estava
      ram.w8(ob + 1, ram.r8(ob + 1) & ~0x20); ram.w8(BARCO.FLAG, 0);
      if (b.ag.mapa === mapa) { est = 0x8000 | mapa; ram.w16(V(BARCO.V_POS), b.ag.x | (b.ag.y << 8)); } else est = 0;
      ram.w16(V(BARCO.V_EST), est); b.lanc = 0;
    } else if (campo && livre && ++b.esp > 120) { ram.w8(BARCO.FLAG, 0); est = 0; ram.w16(V(BARCO.V_EST), 0); b.esp = 0; }   // não começou a navegar
  } else if (ram.r8(BARCO.FLAG)) ram.w8(BARCO.FLAG, 0);
  // sem batalhas enquanto navega: 0x0203A720 = sWildEncountersDisabled (lido por 0x0810B6B4 no começo de todo encontro
  // selvagem, inclusive as lutas duplas do mar) e treinadores com tipo 0 (não enxergam); tudo volta ao descer
  if (navega) { if (b.desl == null) b.desl = ram.r8(0x0203A720); ram.w8(0x0203A720, 1); }
  else if (b.desl != null) { ram.w8(0x0203A720, b.desl); b.desl = null; }
  for (let k = 0; k < 16; k++) { const o = 0x02038D10 + 0x24 * k; if (!(ram.r8(o) & 1)) continue;
    const ch = k + ":" + ram.r8(o + 8) + ":" + ram.r8(o + 9) + ":" + ram.r8(o + 10), t = ram.r8(o + 7);
    if (navega && (t === 1 || t === 3)) { b.trein.set(ch, t); ram.w8(o + 7, 0); }
    else if (!navega && t === 0 && b.trein.has(ch)) ram.w8(o + 7, b.trein.get(ch)); }
  if (!navega && b.trein.size) b.trein.clear();
  // os amigos no cabo veem meu barco (mensagem 17 do linkhle): quando muda e a cada 2 s
  if (run.hle && run.hle.barco) {
    const st = { est, pos: ram.r16(V(BARCO.V_POS)), dir: b.ag ? b.ag.d : 1 }, k = st.est + ":" + st.pos + ":" + st.dir;
    if (k !== b.envio || run.frames - (b.envioT || 0) >= 120) { b.envio = k; b.envioT = run.frames; run.hle.barco(st); }
  }
  // estacionado: barco na lista do mapa (ROM e cópia do save) e na tela
  if (est & 0x8000) {
    const g = (est >> 8) & 0x7F, n = est & 0xFF, pos = ram.r16(V(BARCO.V_POS)), bx = pos & 0xFF, by = pos >> 8;
    const h = cab(g, n), ev = h ? bus.r32(h + 4) : 0; if (!ev) return;
    let cnt = bus.r8(ev), lp = bus.r32(ev + 4);
    const dir = b.ag ? b.ag.d : 1, mov = [8, 8, 7, 9, 10][dir] || 8;
    const tpl = [BARCO.ID, 0, ...u16(88), ...u16(bx), ...u16(by), 0, mov, 0, 0, 0, 0, 0, 0, ...u32(BARCO.PARADO), 0, 0, 0, 0];
    const placa = [...u16(bx), ...u16(by), 0, 0, 0, 0, ...u32(BARCO.PARADO)];
    if (lp !== BARCO.LISTA) {
      const nb = bus.r8(ev + 3), pb = bus.r32(ev + 16);
      if (cnt >= BARCO.MAXOBJ || nb >= BARCO.MAXPL) { ram.w16(V(BARCO.V_EST), 0); return; }   // lugar cheio demais: volta para o píer
      b.orig = { ev, cnt, lp, nb, pb };
      const dados = []; for (let i = 0; i < cnt * 24; i++) dados.push(bus.r8(lp + i));
      const pl = []; for (let i = 0; i < nb * 12; i++) pl.push(bus.r8(pb + i));
      rw(BARCO.LISTA, [...dados, ...tpl]); rw(BARCO.PLACAS, [...pl, ...placa]);
      rw(ev, [cnt + 1, bus.r8(ev + 1), bus.r8(ev + 2), nb + 1]); rw(ev + 4, u32(BARCO.LISTA)); rw(ev + 16, u32(BARCO.PLACAS));
      cnt++; lp = BARCO.LISTA;
    } else { const o = lp + 24 * (cnt - 1); if (bus.r16(o + 4) !== bx || bus.r16(o + 6) !== by) { rw(o, tpl); rw(BARCO.PLACAS + 12 * (bus.r8(ev + 3) - 1), placa); } }
    if (mapa === (est & 0x7FFF)) {
      const o = s1 + 0x1790 + 24 * (cnt - 1); if (ram.r16(o + 4) !== bx || ram.r16(o + 6) !== by || ram.r8(o) !== BARCO.ID) tpl.forEach((v, i) => ram.w8(o + i, v));
      const q = objBarco(BARCO.ID);
      if (q) esconde(q, blob);   // descendo: só aparece quando o barco em que você estava some (senão ficavam dois)
      else if (Math.abs(bx - px) <= 7 && Math.abs(by - py) <= 5 && livre && campo && run.frames - b.lanc >= 60) {
        rw(BARCO.POE + 6, [ram.r8(s1 + 0x474), ram.r8(s1 + 0x475)]);   // hideobjectat 0xF0 no mapa de agora: nasce escondido
        lanca(BARCO.POE);
      }
    }
  } else if (b.orig) {   // embarcou: as listas do mapa voltam
    const o = b.orig; rw(o.ev, [o.cnt, bus.r8(o.ev + 1), bus.r8(o.ev + 2), o.nb]); rw(o.ev + 4, u32(o.lp)); rw(o.ev + 16, u32(o.pb)); b.orig = null;
  }
}
// Barcos dos amigos (coop; pedido 15/11 "faz os amigos verem meu barco"). run.barcoOut = vaga -> {est, pos, dir, t}, do
// linkhle (mensagem 17, repetida a cada 2 s; sem notícia por 10 s = esquece). Navegando: o boneco dele (objeto 200+vaga)
// fica escondido e o jogo cria para ele o mesmo barco do surf (dofieldeffect 8 com a marca 0x0203FF39 ligada só nesse
// quadro), que segue o boneco sozinho (o sprite guarda o objeto em +0x32); ao descer, o sprite se apaga (callback =
// DestroySprite 0x08007A60). Estacionado no mapa onde estou: objeto 0xF1+vaga no fim da cópia dos objetos do save
// (SB1+0x1790), com a contagem numa cópia do bloco de eventos do mapa na ROM (0x09FF1C90) apontada pela cópia do
// cabeçalho na RAM (0x02038CB4); ao mudar de mapa o jogo refaz o cabeçalho. Scripts curtos do site em 0x09FF1C70.
const BARCO_OUT = { SCR: 0x09FF1C70, EV: 0x09FF1C90, ID0: 0xF1, FANT: 200 };
function barcoOutros() {
  const ram = run.s.ram(0), b = run.barco; if (!ram || !b) return;
  const s1 = ram.r32(0x030055BC); if (s1 < 0x02000000 || s1 >= 0x0203E000) return;
  const bus = edBus(), A = 0x08000000, rw = (a, bytes) => run.s.romWrite(a - A, Uint8Array.from(bytes));
  const campo = ram.r32(0x03002664) === 0x080C2965, livre = ram.r8(0x03000EE8) === 2;
  const mapa = (ram.r8(s1 + 0x474) << 8) | ram.r8(s1 + 0x475), u16 = (v) => [v & 255, (v >> 8) & 255];
  const pi = ram.r8(0x02039075) & 0x7F, ob = 0x02038D10 + 0x24 * pi, px = ram.r16(ob + 0x10) - 7, py = ram.r16(ob + 0x12) - 7;
  const roda = (bytes) => { if (!livre || !campo || run.frames - (b.lancOut || 0) < 20) return false; b.lancOut = run.frames;
    rw(BARCO_OUT.SCR, bytes); const C = 0x03000EF0, p = BARCO_OUT.SCR;
    ram.w8(C, 0); ram.w8(C + 1, 1); ram.w16(C + 8, p & 0xFFFF); ram.w16(C + 10, p >>> 16); ram.w8(0x03000EE8, 0); return true; };
  const objId = (id) => { for (let k = 0; k < 16; k++) { const q = 0x02038D10 + 0x24 * k; if ((ram.r8(q) & 1) && ram.r8(q + 8) === id) return k; } return -1; };
  const esconde = (q, sim) => { const v = ram.r8(q + 1); if (!!(v & 0x20) !== sim) ram.w8(q + 1, sim ? v | 0x20 : v & ~0x20); };
  // barco de um boneco: sprite com o desenho do barco (0x090454B4) que guarda o objeto k em +0x32 (criado com o comportamento
  // do surf 0x081DCFD9, que eu troco pelo vazio 0x08007E59)
  const blobDe = (k) => { for (let i = 0; i < 64; i++) { const sp = 0x02020630 + i * 0x44, cb = ram.r32(sp + 0x1C);
    if ((ram.r8(sp + 0x3E) & 1) && (cb === 0x081DCFD9 || cb === 0x08007E59) && ram.r32(sp + 0xC) === 0x090454B4 && ram.r16(sp + 0x32) === k) return sp; } return 0; };
  const apaga = (sp) => { ram.w16(sp + 0x1C, 0x7A61); ram.w16(sp + 0x1E, 0x0800); };   // callback = DestroySprite
  const fresco = (st) => run.frames - st.t < 600;
  b.fant = b.fant || new Map();   // vaga -> objeto do boneco dele que tem barco
  const outros = run.barcoOut || new Map();
  // navegando
  for (const v of new Set([...outros.keys(), ...b.fant.keys()])) {
    const st = outros.get(v), k = objId(BARCO_OUT.FANT + v), q = k >= 0 ? 0x02038D10 + 0x24 * k : 0;
    const quer = !!st && fresco(st) && st.est === 1 && k >= 0;
    const velho = b.fant.get(v), sp = velho != null ? blobDe(velho) : 0;
    if (quer) {
      esconde(q, true);
      if (velho != null && velho !== k && sp) apaga(sp);   // o boneco mudou de objeto: refaz
      const meu = blobDe(k);
      if (meu) {
        b.fant.set(v, k);
        // o coop desenha o boneco (sprite em +0x23 do objeto) e uma bolha cinza embaixo dele (comportamento 0x0825FA95):
        // o barco fica parado sozinho (comportamento vazio 0x08007E59) e copia, a cada quadro, a posição, o balanço e a
        // direção dessa bolha, que some. Sem bolha (ainda não surfa no jogo dele): barco escondido.
        if (ram.r32(meu + 0x1C) !== 0x08007E59) { ram.w16(meu + 0x1C, 0x7E59); ram.w16(meu + 0x1E, 0x0800); }
        const gs = 0x02020630 + 0x44 * ram.r8(q + 0x23), gx = ram.r16(gs + 0x20);
        let cz = 0; for (let i = 0; i < 64 && !cz; i++) { const t = 0x02020630 + i * 0x44; if ((ram.r8(t + 0x3E) & 1) && ram.r32(t + 0x1C) === 0x0825FA95 && Math.abs(((ram.r16(t + 0x20) - gx) << 16) >> 16) <= 2) cz = t; }
        const vis = ram.r8(meu + 0x3E);
        if (cz) {
          for (const d of [0x20, 0x22, 0x24, 0x26]) ram.w16(meu + d, ram.r16(cz + d));
          ram.w8(cz + 0x3E, ram.r8(cz + 0x3E) | 4);   // a bolha cinza some
          if (vis & 4) ram.w8(meu + 0x3E, vis & ~4);
          const an = ram.r8(cz + 0x2A);
          if (ram.r8(meu + 0x2A) !== an) { ram.w8(meu + 0x2A, an); ram.w8(meu + 0x2B, 0); ram.w8(meu + 0x2C, ram.r8(meu + 0x2C) & 0x80); ram.w8(meu + 0x3F, (ram.r8(meu + 0x3F) & ~0x10) | 4); }
        } else if (!(vis & 4)) ram.w8(meu + 0x3E, vis | 4);
      }
      if (!meu && ram.r8(BARCO.FLAG) !== 1) {   // cria o barco para o boneco (a marca vale só neste quadro se eu não navego)
        if (roda([0x9D, 0x00, ...u16(ram.r16(q + 0x10)), 0x9D, 0x01, ...u16(ram.r16(q + 0x12)), 0x9D, 0x02, ...u16(k), 0x9C, 0x08, 0x00, 0x02])) {
          if (!ram.r8(BARCO.FLAG)) ram.w8(BARCO.FLAG, 1);
          b.fant.set(v, k);
        }
      }
    } else if (velho != null) {
      if (sp) apaga(sp);
      if (k >= 0) esconde(q, false);
      b.fant.delete(v);
    }
  }
  // estacionados no mapa onde estou
  const R = [...outros].filter(([, st]) => fresco(st) && (st.est & 0x8000) && (st.est & 0x7FFF) === mapa)
    .map(([v, st]) => ({ id: BARCO_OUT.ID0 + v, x: st.pos & 255, y: st.pos >> 8, mov: [8, 8, 7, 9, 10][st.dir] || 8 }));
  const evRam = ram.r32(0x02038CB4);
  if (evRam !== BARCO_OUT.EV) b.evBase = evRam;
  const base = b.evBase;
  if (R.length && base >= A) {
    const n = bus.r8(base);
    if (n + R.length <= 64) {
      const copia = []; for (let i = 0; i < 20; i++) copia.push(bus.r8(base + i)); copia[0] = n + R.length;
      if (copia.some((x, i) => bus.r8(BARCO_OUT.EV + i) !== x)) rw(BARCO_OUT.EV, copia);
      if (evRam !== BARCO_OUT.EV) { ram.w16(0x02038CB4, BARCO_OUT.EV & 0xFFFF); ram.w16(0x02038CB6, BARCO_OUT.EV >>> 16); }
      R.forEach((r, i) => {
        const o = s1 + 0x1790 + 24 * (n + i), tpl = [r.id, 0, ...u16(88), ...u16(r.x), ...u16(r.y), 0, r.mov, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        if (tpl.some((x, j) => ram.r8(o + j) !== x)) tpl.forEach((x, j) => ram.w8(o + j, x));
        const k = objId(r.id);
        if (k >= 0) { const q = 0x02038D10 + 0x24 * k; if (ram.r16(q + 0x10) - 7 !== r.x || ram.r16(q + 0x12) - 7 !== r.y) roda([0x53, r.id, 0x00, 0x02]); }   // mudou de lugar: tira e põe de novo
        else if (Math.abs(r.x - px) <= 8 && Math.abs(r.y - py) <= 6) roda([0x55, r.id, 0x00, 0x02]);   // addobject
      });
    }
  } else if (evRam === BARCO_OUT.EV && base >= A) { ram.w16(0x02038CB4, base & 0xFFFF); ram.w16(0x02038CB6, base >>> 16); }
  // barco estacionado de quem embarcou ou foi embora: tira da tela
  for (let v = 0; v < 8; v++) { const id = BARCO_OUT.ID0 + v; if (R.some((r) => r.id === id)) continue; if (objId(id) >= 0) roda([0x53, id, 0x00, 0x02]); }
}
function edVigia() {
  if (edVig.length && (edVigVoo || run.frames % 8 === 0) && edPode()) { const r = run.s.ram(0); if (r) edVigVoo = EditorQZ.vigiaVoo(r, edVig); }   // voar no fim do "anda junto" (a cada quadro durante o voo)
  if (!edOrig || !Object.keys(edOrig).length || run.frames % 30 || !edPode()) return;
  const ram = run.s.ram(0); if (!ram) return;
  const ev = ram.r32(0x02038CB4);
  if (!EditorQZ.LIVRE.some(([a, b]) => ev >= a && ev < b)) return;
  const bus = edBus(), n = bus.r8(ev), arr = bus.r32(ev + 4), s1 = ram.r32(0x030055BC);
  if (n > 64 || s1 < 0x02000000 || s1 >= 0x02040000 - 0x2000) return;
  for (let i = 0; i < n * 24; i++) { const v = bus.r8(arr + i); if (ram.r8(s1 + 0x1790 + i) !== v) ram.w8(s1 + 0x1790 + i, v); }
}
function edMsg(m) {
  if (m.t === "ed-aplica") return edAplica(m);
  if (!edPode()) return postMessage({ t: "ed-erro", msg: "O editor só funciona no Pokémon Quetzal, fora da sala por rollback." });
  const bus = edBus();
  if (m.t === "ed-mapa") {
    const L = EditorQZ.local(bus), M = EditorQZ.desenhaMapa(bus), h = EditorQZ.cabecalho(bus, L.grupo, L.num);
    if (!M || !h || !L.confere) return postMessage({ t: "ed-erro", msg: "Não consegui ler o mapa agora (está numa tela de menu, batalha ou trocando de lugar?). Feche, ande um pouco e abra de novo." });
    // objetos do jogo (sem os nossos: os nossos vêm do editor)
    const orig = edOrig && edOrig[L.grupo + "." + L.num] || bus.r32(h + 4);
    const objs = EditorQZ.objetos(bus, orig), portas = EditorQZ.dadosMapa(bus, h, orig).portas;
    const buf = M.rgba.buffer, info = Array.from(M.info), antes = info.slice();
    for (const [i, v] of Object.entries(edPintOrig[L.grupo + "." + L.num] || {})) antes[+i] = v;   // como era antes da pintura (borracha)
    postMessage({ t: "ed-mapa", local: L, w: M.w, h: M.h, rgba: buf, info, orig: antes, objs, portas, g0: EditorQZ.grupo0(bus) }, [buf]);
  } else if (m.t === "ed-musicas") {
    if (!edMusLista) edMusLista = EditorQZ.musicas(bus);
    const L = EditorQZ.local(bus), h = EditorQZ.cabecalho(bus, L.grupo, L.num), k = L.grupo + "." + L.num;
    postMessage({ t: "ed-musicas", lista: edMusLista, aqui: k, atual: h ? bus.r16(h + 0x10) : -1, orig: edMusOrig.has(h) ? edMusOrig.get(h) : (h ? bus.r16(h + 0x10) : -1) });
  } else if (m.t === "ed-ouvir") {   // toca uma música no jogo (m.id; -1 = volta a música do lugar)
    const ram = run.s.ram(0), id = m.id >= 0 ? m.id : ram.r16(0x02038CC0);
    if (ram.r8(0x03000EE8) !== 2 || ram.r32(0x03002664) !== 0x080C2965) return postMessage({ t: "ed-erro", msg: "O jogo está ocupado (conversa, menu ou luta). Feche a conversa e tente de novo." });
    run.s.romWrite(MUS_TOCA - 0x08000000, Uint8Array.of(0x33, id & 0xFF, id >> 8, 0x00, 0x02));   // playbgm id, sem guardar; end
    const C = 0x03000EF0; ram.w8(C, 0); ram.w8(C + 1, 1); ram.w16(C + 8, MUS_TOCA & 0xFFFF); ram.w16(C + 10, MUS_TOCA >>> 16); ram.w8(0x03000EE8, 0);
  } else if (m.t === "ed-pecas") {
    const P = EditorQZ.pecas(bus);
    if (!P) return postMessage({ t: "ed-erro", msg: "Não consegui ler as peças deste lugar agora." });
    postMessage({ t: "ed-pecas", ids: P.ids, beh: P.beh, w: P.w, h: P.h, rgba: P.rgba.buffer, ts2: P.ts2, tip: P.tip, objs: P.objs }, [P.rgba.buffer]);
  } else if (m.t === "ed-sprites") {
    const lista = [], bufs = [];
    for (const g of m.ids || []) { const sp = EditorQZ.desenhaSprite(bus, g); if (sp) { lista.push({ gfx: g, w: sp.w, h: sp.h, rgba: sp.rgba.buffer }); bufs.push(sp.rgba.buffer); } }
    postMessage({ t: "ed-sprites", lista }, bufs);
  } else if (m.t === "ed-listas") {
    postMessage({ t: "ed-listas", sprites: EditorQZ.catalogo(bus), treinadores: EditorQZ.treinadores(bus), itens: EditorQZ.itens(bus), especies: EditorQZ.especies(bus) });
  }
}

onmessage = async (ev) => {
  const m = ev.data;
  if (m.t === "start") {
    try {
      const eng = await Core.load(m.module);
      const s = eng.create(m.n, m.rom, m.saves);
      if (s.fps > 30 && s.fps < 90) FPS = s.fps;
      const rom0 = m.rom && m.rom[0] && m.rom[0].length ? m.rom[0] : m.rom;
      run = { n: m.n, net: m.net, slot: m.slot, delay: m.delay || 0, s, frames: 0, sent: m.delay || 0,
              waitSince: null, t0: performance.now(), fpsT: performance.now(), fpsN: 0, book: new Map(),
              win: { t: performance.now(), waited: 0, events: 0 }, calmT: performance.now(), minDelay: Math.min(2, m.delay || 2),
              quetzal: !!rom0 && String.fromCharCode(...rom0.subarray(0xA0, 0xAB)) === "PKM QUETZAL",
              busy: 0, busyN: 0, marg: {}, pm: { n: 0, late: 0, tight: 0, min: 99, by: {} }, mw: {}, slew: 0, startT: performance.now(),
              // rollback: quadros antes de 'confirmed' já rodaram com os botões de verdade de todos
              confirmed: 0, used: new Map(), lastKnown: [], costAvg: 0,
              // Mundo livre (SNES): cada um no seu SNES, sem lockstep; só o fantasma e os inimigos viajam
              free: !!m.free, me: m.me | 0, cs: m.free && SNES ? [CoopSync.create(m.me | 0)] : null, lastG: [], peerSnaps: {},
              pendingHits: [], sentIds: new Set(),
              // GBA: cabo link pela internet (só nos jogos que o linkhle.js conhece)
              cabo: m.free && !SNES ? m.cabo || null : null, hle: null, caboEarly: [], caboAuto: !!m.auto, meNovo: null,
              especial: !SNES && m.especial ? m.especial : 0,   // em sala só vem do Meta Knight (igual em todos)
              cutter: !SNES && !m.net && m.cutter ? m.cutter : 0,   // tecla 1 do Meta Knight: nunca em sala
              rb: m.net && s.canSnapshot && !NO_RB ? { snaps: new Map(), spare: [], count: 0, resim: 0 } : null,
              // Kirby AM em sala: pode trocar para mundos separados na fase (kirbycoop.js)
              kcPossivel: !!m.net && !SNES && m.n >= 2 && !!s.romWrite && typeof KirbyCoop !== "undefined" && KirbyCoop.supports(rom0),
              kc: null, kcPede: false, kcEarly: [],
              // Kirby jogando sozinho com conexão automática: o amigo entra no mundo do host ("am" Amazing Mirror, "nd" Nightmare)
              solokc: !m.solokc || SNES || !s.romWrite ? false : typeof KirbyCoop !== "undefined" && KirbyCoop.supports(rom0) ? "am"
                : typeof KirbyNightmare !== "undefined" && KirbyNightmare.supports(rom0) ? "nd" : false, ks: null };
      run.snapT = performance.now();
      try { run.snapSig = sigOf(grabSaves()); } catch (e) { run.snapSig = null; }
      if (run.net) for (let f = 0; f < run.delay; f++) run.book.set(f, new Array(run.n).fill(0));
      for (const it of (pending || [])) bookPut(...it);
      pending = null;
      if (run.solokc) {   // o convidado abre um motor igual ao do host (mesma ROM, o save com que o host abriu)
        run.kmSave = m.saves && m.saves[0] ? m.saves[0].slice() : new Uint8Array(0);
        const rom = rom0.slice();
        run.kmNovo = async (save) => { const s2 = (await Core.load(m.module)).create(1, rom, [save]); s2.render(0, true); return s2; };
      }
      if (m.cheats) setCheats(m.cheats);
      applyView();
      iv = setInterval(tick, 4);
      postMessage({ t: "started" });
      if (edPend) { const e = edPend; edPend = null; edAplica(e); }
    } catch (err) { postMessage({ t: "err", msg: String(err && err.message || err) }); }
  }
  else if (m.t === "input") { if (run && run.kc) return; if (run) bookPut(m.slot, m.frame, m.keys); else (pending = pending || []).push([m.slot, m.frame, m.keys]); }
  else if (m.t === "keys") keys = m.keys;
  else if (m.t === "speed") {   // acelerar: só fora da sala de passo junto (run.net); o cabo do Quetzal aceita
    if (run && !run.net && m.speed !== (run.speed || 1)) {
      run.speed = m.speed;
      if (run.hle) run.hle.acelerando = m.speed > 1;   // cabo: só a posição mais nova vai para a rede
      run.vel = m.speed; run.t0 = performance.now() - run.frames / (FPS * m.speed) * 1000;   // continua do quadro atual
    }
  }
  else if (m.t === "pm") {   // o que um dos outros achou dos MEUS botões (últimos ~2 s)
    if (run) {
      const pm = run.pm;
      pm.n++; pm.late = Math.max(pm.late, m.late | 0); pm.tight = Math.max(pm.tight, m.tight | 0); pm.min = Math.min(pm.min, m.min);
      const by = pm.by[m.from] || (pm.by[m.from] = { sum: 0, cnt: 0, delay: 0 });
      by.sum += m.sum || 0; by.cnt += m.cnt || 0; by.delay = m.delay | 0;
    }
  }
  else if (m.t === "view") { view = m.view; applyView(); }
  else if (m.t === "cheats") { if (run) setCheats(m.cheats); }
  else if (m.t === "modo") {   // Pokémon Quetzal, tecla Alt; nunca na sala por rollback (lá todos rodam o mesmo jogo)
    if (run && run.quetzal && !run.rb && !SNES) {
      const v = LinkHLE.trocaModo(run.s.ram(0));
      if (v != null) { if (run.hle) run.hle.modo(v); postMessage({ t: "modo", v }); }
    }
  }
  else if (m.t === "moto") {   // Pokémon Quetzal, tecla 0: troca os quadros da moto na ROM da partida; nunca na sala por rollback
    if (run && run.quetzal && !SNES) {
      if (run.rb || !run.s.romWrite || (!m.remoto && run.hle && run.hle.motoAlheia)) postMessage({ t: "moto", v: null });
      else {
        run.s.romWrite(0xF4E7D4, new Uint8Array(m.bytes));
        postMessage({ t: "moto", v: m.v, remoto: !!m.remoto });
        if (!m.remoto) { run.capV = m.v; if (run.hle) run.hle.capacete(m.v); }   // os outros veem a mesma moto
      }
    }
  }
  else if (m.t && m.t.startsWith("ed-")) edMsg(m);   // editor de eventos do Quetzal (editorqz.js)
  else if (m.t === "clima") {   // Pokémon Quetzal: clima de verdade (número do clima do jogo, ou null = o do mapa)
    if (run && run.quetzal && !run.rb && !SNES) run.clPed = { w: m.w == null ? null : m.w };
  }
  else if (m.t === "relogio") {   // Pokémon Quetzal: hora real ou hora do jogo
    if (run && run.quetzal && !run.rb && !SNES) {
      run.dnJogo = m.modo === "jogo";
      if (run.dn) run.dn.modo(m.modo, m.min); else run.dnPed = { modo: m.modo, min: m.min };
    }
  }
  // Mundo livre (SNES): inimigos/golpes/abates dos outros e "manda de novo os desenhos" (alguém entrou)
  else if (m.t === "kill") { if (run && run.free && m.k) CoopSync.addKill(run.cs[0], m.k); }
  else if (m.t === "rooms") {}
  else if (m.t === "resend") { if (run && run.free) run.sentIds.clear(); }
  else if (m.t === "osnap") { if (run && run.free) try { const sn = CoopSync.decodeSnap(new Uint8Array(m.bytes)); sn.at = run.frames; run.peerSnaps[sn.from] = sn; } catch (e) {} }
  else if (m.t === "ohit") { if (run && run.free) try { const h = CoopSync.decodeHit(new Uint8Array(m.bytes)); if (h.to === run.me) run.pendingHits.push(h); } catch (e) {} }
  // cabo pela internet: mensagem de outro jogador, alguém saiu da sala
  else if (m.t === "cabo") {
    const d = run && run.cabo && LinkHLE.decode(new Uint8Array(m.bytes));
    if (d) { if (run.hle) run.hle.recv(d.from, d.m); else if (run.caboEarly.length < 500) run.caboEarly.push(d); }
  }
  else if (m.t === "caboLeft") { if (run && run.cabo) { if (run.hle) run.hle.left(m.from); else run.caboEarly.push({ left: m.from }); } }
  else if (m.t === "caboMe") { if (run && run.cabo) run.meNovo = m.me; }
  else if (m.t === "caboPrio") { if (run && run.solokc) run.caboPrio = m.v; if (run && run.cabo) { run.caboPrio = m.v; if (run.hle) run.hle.prioridade = m.v; } }   // quem manda no coop automático      // coop automático: vaga na sala nova
  else if (m.t === "caboFim") { if (run && run.hle) run.hle.soltaTodos(); }   // coop automático: a sala acabou
  else if (m.t === "ksMe") { if (run && run.solokc) { run.me = m.me; if (run.ks) run.ks.eu(m.me); } }
  else if (m.t === "ksSaiu") { if (run && run.ks) run.ks.saiu(m.from); }
  else if (m.t === "ksFim") { if (run && run.ks) run.ks.solta(); }
  else if (m.t === "kc") {   // retrato/aviso de outro jogador (Kirby, mundos separados): quem ainda não trocou, troca já
    if (run && run.solokc) { if (run.ks) run.ks.recv(new Uint8Array(m.bytes)); }
    else if (run && run.kc) run.kc.recv(new Uint8Array(m.bytes));
    else if (run && run.kcPossivel) { if (run.kcEarly.length < 600) run.kcEarly.push(new Uint8Array(m.bytes)); run.kcPede = true; }
  }
  else if (m.t === "bufs") { for (const b of m.bufs) if (b.byteLength === FRAME_BYTES && pool.length < 48) pool.push(b); }
  else if (m.t === "vs") { if (run && iv) tick(); }   // a tela atualizou: roda o quadro que já está na hora
  else if (m.t === "aport") audioPort = m.port;
  else if (m.t === "snap") snapshot();   // a página pediu (ex.: aba indo para o fundo)
  else if (m.t === "end") {
    clearInterval(iv); iv = null;
    let saves = [];
    if (run) {
      try { saves = grabSaves(); } catch (e) {}
      try { (run.meu || run.s).destroy(); } catch (e) {}
    }
    run = null;
    postMessage({ t: "saves", saves });
  }
};
