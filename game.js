"use strict";
// Motor de partida no navegador (host, convidados e "Mesmo PC").
// Os GBAs rodam em WebAssembly (kncore.wasm). Em rede, só os botões viajam
// (lockstep: um frame só anda quando há botões de todos).

const Play = { mod: null, run: null, net: null };

// ------------------------------------------------------------------ utilidades
function sha1Hex(bytes) {
  // SHA-1 próprio: em páginas http:// pelo IP o navegador não libera o crypto.subtle.
  const ml = bytes.length, withPad = ((ml + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(withPad);
  buf.set(bytes); buf[ml] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(withPad - 4, (ml * 8) >>> 0); dv.setUint32(withPad - 8, Math.floor(ml / 0x20000000));
  let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
  const w = new Uint32Array(80);
  for (let off = 0; off < withPad; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 80; i++) { const x = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]; w[i] = (x << 1) | (x >>> 31); }
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      const f = i < 20 ? (b & c) | (~b & d) : i < 40 ? b ^ c ^ d : i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = i < 20 ? 0x5A827999 : i < 40 ? 0x6ED9EBA1 : i < 60 ? 0x8F1BBCDC : 0xCA62C1D6;
      const t = (((a << 5) | (a >>> 27)) + f + e + k + w[i]) >>> 0;
      e = d; d = c; c = (b << 30) | (b >>> 2); b = a; a = t;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map(x => x.toString(16).padStart(8, "0")).join("");
}

async function unzipGba(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Esse .zip parece estar corrompido.");
  let p = dv.getUint32(eocd + 16, true);
  const count = dv.getUint16(eocd + 10, true);
  for (let n = 0; n < count; n++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    if (!SYS.romRe.test(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + csize);
    if (method === 0) return { name: name.split("/").pop(), bytes: data.slice() };
    if (method !== 8) throw new Error(`Formato de .zip não suportado. Extraia o ${SYS.romExt} e escolha ele.`);
    const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
    return { name: name.split("/").pop(), bytes: new Uint8Array(out) };
  }
  throw new Error(`Não achei nenhum jogo de ${SYS.name} dentro do .zip.`);
}

function b64enc(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64dec(s) { const b = atob(s || ""); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }

// O motor (WebAssembly) é compilado uma vez aqui e entregue ao worker de cada partida.
async function loadEngine() {
  if (!Play.mod) {
    const bytes = await (await fetch(SYS.wasm + "?v=" + ASSET_V)).arrayBuffer();
    await WebAssembly.compile(bytes);          // confere que o navegador aceita o motor
    Play.mod = bytes;
  }
  return Play.mod;
}

// ------------------------------------------------------------------ som
// Toca o áudio do SEU Kirby. Não interfere na partida (o som não entra na sincronia).
//
// v0.8.2 — dois caminhos, escolhidos sozinhos:
//  • AudioWorklet (PC do host em localhost, ou convidado com a flag do Chrome): o motor manda
//    o som DIRETO para a linha de áudio do navegador (MessagePort worker → worklet), sem passar
//    pela página. Engasgo de tela não chega no som e a folga pode ser bem curta (20–30 ms).
//    Lá dentro: filtro "soft" 10 kHz na taxa do jogo, conversão 65.536 Hz → placa de som com
//    interpolação cúbica e ajuste de velocidade de no máx. 0,5% (afinação igual à do jogo).
//  • Blocos agendados (convidado em http://IP, onde o navegador não libera o AudioWorklet):
//    cada quadro vira um bloco agendado no relógio da placa de som, com folga adaptativa.
// Nos dois, a folga começa curta e só cresce se o PC engasgar de verdade (o jogo parado
// esperando a rede não conta), e volta a encurtar depois de um tempo liso.
const WORKLET_SRC = `
class KnOut extends AudioWorkletProcessor {
  constructor() {
    super();
    this.N = 32768; this.M = this.N - 1;
    this.A = new Float32Array(this.N); this.B = new Float32Array(this.N);
    this.wr = 4; this.rd = 4;
    this.src = 65536; this.ratio = this.src / sampleRate; this.adj = 1;
    this.tMin = 0.012; this.tMax = 0.08; this.target = 0.018;
    this.playing = false; this.g = 0; this.lastIn = -1; this.calm = 0; this.under = 0; this.q = 0;
    this.z = new Float64Array(8);
    this.setLP();
    this.port.onmessage = (e) => {
      const d = e.data;
      if (d.port) d.port.onmessage = (ev) => this.feed(ev.data);
      else if (d.reset) { this.rd = this.wr; this.playing = false; }
    };
  }
  setLP() {   // passa-baixa 10 kHz, Q 0,5, na taxa do jogo
    const w = 2 * Math.PI * 10000 / this.src, a = Math.sin(w) / (2 * 0.5), c = Math.cos(w), a0 = 1 + a;
    this.b0 = (1 - c) / 2 / a0; this.b1 = (1 - c) / a0; this.b2 = this.b0; this.a1 = -2 * c / a0; this.a2 = (1 - a) / a0;
  }
  feed(m) {
    if (m.rate && m.rate !== this.src) { this.src = m.rate; this.ratio = this.src / sampleRate; this.setLP(); }
    const s = m.samples, n = s.length >> 1, z = this.z, M = this.M;
    const b0 = this.b0, b1 = this.b1, b2 = this.b2, a1 = this.a1, a2 = this.a2;
    for (let i = 0; i < n; i++) {
      const xl = s[2 * i] / 32768, xr = s[2 * i + 1] / 32768;
      const yl = b0 * xl + b1 * z[0] + b2 * z[1] - a1 * z[2] - a2 * z[3];
      z[1] = z[0]; z[0] = xl; z[3] = z[2]; z[2] = yl;
      const yr = b0 * xr + b1 * z[4] + b2 * z[5] - a1 * z[6] - a2 * z[7];
      z[5] = z[4]; z[4] = xr; z[7] = z[6]; z[6] = yr;
      const k = this.wr & M; this.A[k] = yl; this.B[k] = yr; this.wr++;
    }
    // fila grande demais (aba no fundo / som desligado): volta para a folga normal
    if (this.wr - this.rd > 0.25 * this.src) { this.rd = this.wr - this.target * this.src; }
    this.lastIn = currentTime;
  }
  process(inputs, outputs) {
    const out = outputs[0], L = out[0], R = out[1] || out[0], n = L.length;
    const ts = this.target * this.src;
    const fill = this.wr - this.rd;
    if (!this.playing) {
      if (fill >= ts) { this.playing = true; this.g = 0; }
      else { L.fill(0); if (R !== L) R.fill(0); this.report(); return true; }
    }
    // fila acumulou muito (soluço da saída de áudio do PC)? em vez de ficar atrasado por
    // vários segundos, pula o excesso de uma vez, com fade de ~1,5 ms (sem estalo)
    if (!this.jump && fill > ts + 0.045 * this.src) { this.jump = true; this.jumps = (this.jumps || 0) + 1; }
    const want = 1 + Math.max(-0.005, Math.min(0.005, ((fill - ts) / this.src) * 0.25));
    this.adj += (want - this.adj) * 0.02;
    const step = this.ratio * this.adj, M = this.M, A = this.A, B = this.B;
    for (let i = 0; i < n; i++) {
      if (this.wr - this.rd < 3) {
        for (; i < n; i++) { L[i] = 0; R[i] = 0; }
        this.playing = false;
        // só conta como engasgo do PC se o som vinha chegando normal (último pedaço há < 25 ms).
        // Se o jogo parou (esperando a rede), faltar som é normal e a folga NÃO cresce.
        if (currentTime - this.lastIn < 0.025) {
          this.under++; this.target = Math.min(this.tMax, this.target + 0.004); this.calm = currentTime;
        }
        break;
      }
      const i0 = Math.floor(this.rd), t = this.rd - i0;
      const k0 = (i0 - 1) & M, k1 = i0 & M, k2 = (i0 + 1) & M, k3 = (i0 + 2) & M;
      L[i] = this.g * this.herm(A[k0], A[k1], A[k2], A[k3], t);
      R[i] = this.g * this.herm(B[k0], B[k1], B[k2], B[k3], t);
      if (this.jump) {
        this.g -= 1 / 64;
        if (this.g <= 0) { this.g = 0; this.jump = false; this.rd = this.wr - this.target * this.src; }
      } else if (this.g < 1) this.g = Math.min(1, this.g + 1 / 128);
      this.rd += step;
    }
    if (currentTime - this.calm > 4 && this.target > this.tMin) { this.target = Math.max(this.tMin, this.target - 0.002); this.calm = currentTime; }
    this.report();
    return true;
  }
  herm(x0, x1, x2, x3, t) {
    const c1 = 0.5 * (x2 - x0), c2 = x0 - 2.5 * x1 + 2 * x2 - 0.5 * x3, c3 = 0.5 * (x3 - x0) + 1.5 * (x1 - x2);
    return ((c3 * t + c2) * t + c1) * t + x1;
  }
  report() {
    if (++this.q % 8) return;
    this.port.postMessage({ fill: (this.wr - this.rd) / this.src, target: this.target, under: this.under, jumps: this.jumps || 0, playing: this.playing });
  }
}
registerProcessor("kn-out", KnOut);
`;

const Sound = {
  ctx: null, bus: null, hp: null, rate: 65536,
  mode: "sched",       // "worklet" quando o navegador libera
  wl: null, wlInfo: { fill: 0, target: 0.025, under: 0, playing: false }, wlFill: 0.03, attached: null, worker: null,
  // caminho de blocos agendados
  TARGET: 0.035, T_MIN: 0.025, T_MAX: 0.10,
  next: 0, fadeIn: true, lastPush: 0, stalled: false, calmSince: 0,
  stats: { chunks: 0, underruns: 0, drops: 0 },
  on: (() => { try { return localStorage.getItem("kirbynet.sound") !== "off"; } catch (e) { return true; } })(),
  ensure() {
    if (!this.on) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const ctx = this.ctx = new AC({ latencyHint: "interactive" });
        // "soft": passa-baixa 10 kHz (tira o chiado do PCM de 8 bits, como o filtro do próprio
        // GBA) e passa-alta 20 Hz (tira o deslocamento DC que faz "tec" quando o som para/volta).
        const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 10000; lp.Q.value = 0.5;
        const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 20; hp.Q.value = 0.5;
        const vol = ctx.createGain(); vol.gain.value = 0.9;
        lp.connect(hp); hp.connect(vol); vol.connect(ctx.destination);
        this.bus = lp; this.hp = hp;
        if (ctx.audioWorklet && window.MessageChannel) {
          const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: "text/javascript" }));
          ctx.audioWorklet.addModule(url).then(() => {
            const node = new AudioWorkletNode(ctx, "kn-out", { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
            node.connect(hp);   // o passa-baixa já é feito dentro do worklet
            node.port.onmessage = (e) => {
              this.wlInfo = e.data;
              this.wlFill += (e.data.fill - this.wlFill) * 0.1;
            };
            this.wl = node; this.mode = "worklet";
            if (this.worker) this.attach(this.worker);
          }).catch((err) => console.warn("AudioWorklet indisponível, usando blocos agendados", err));
        }
      }
      if (this.ctx.state === "suspended") this.ctx.resume();
    } catch (e) {}
  },
  // liga o som do motor (worker) direto no worklet
  attach(worker) {
    this.worker = worker;
    if (!this.wl || this.attached === worker) return;
    const ch = new MessageChannel();
    this.wl.port.postMessage({ port: ch.port1 }, [ch.port1]);
    worker.postMessage({ t: "aport", port: ch.port2 }, [ch.port2]);
    this.attached = worker;
  },
  reset() {
    this.next = 0; this.fadeIn = true;
    if (this.wl) this.wl.port.postMessage({ reset: true });
  },
  // Atraso atual entre o motor gerar o som e ele sair da caixa (ms), no caminho worklet.
  latencyMs() {
    if (!this.ctx || this.ctx.state !== "running" || !this.on) return null;
    if (this.mode !== "worklet" || this.attached !== this.worker || !this.wlInfo.playing) return null;
    return (this.wlFill + (this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)) * 1000 + 3;
  },
  // Caminho de blocos: recebe o som de UM quadro, agenda e devolve quando ele vai tocar.
  push(a) {
    if (!a || !this.on || !this.ctx || this.ctx.state !== "running") return null;
    if (a.rate) this.rate = a.rate;
    const now = performance.now();
    if (now - this.lastPush > 30) this.stalled = true;   // o jogo ficou parado (rede): não é culpa do PC
    this.lastPush = now;
    return this.schedule(a.samples);
  },
  schedule(s) {
    const ctx = this.ctx, n = s.length >> 1, t = ctx.currentTime;
    if (!n) return null;
    if (this.next < t + 0.010) {               // fila vazia: refaz a folga
      if (this.next) {
        this.stats.underruns++;
        if (!this.stalled) this.TARGET = Math.min(this.T_MAX, this.TARGET + 0.006);
      }
      this.next = t + this.TARGET;
      this.fadeIn = true;
      this.calmSince = t;
    } else if (t - this.calmSince > 6 && this.TARGET > this.T_MIN) {
      this.TARGET = Math.max(this.T_MIN, this.TARGET - 0.005);
      this.calmSince = t;
    }
    this.stalled = false;
    const ahead = this.next - t;
    if (ahead > this.TARGET + 0.045) { this.stats.drops++; this.fadeIn = true; return null; }   // acumulou: descarta este bloco
    const buf = ctx.createBuffer(2, n, this.rate);
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    for (let i = 0; i < n; i++) { L[i] = s[2 * i] / 32768; R[i] = s[2 * i + 1] / 32768; }
    if (this.fadeIn) {
      const f = Math.min(256, n);
      for (let i = 0; i < f; i++) { const g = i / f; L[i] *= g; R[i] *= g; }
      this.fadeIn = false;
    }
    const pr = 1 + Math.max(-0.005, Math.min(0.005, (ahead - this.TARGET) * 0.1));
    const src = ctx.createBufferSource();
    src.buffer = buf; src.playbackRate.value = pr;
    src.connect(this.bus);
    src.start(this.next);
    const at = this.next;
    this.next += n / this.rate / pr;
    this.stats.chunks++;
    return at;
  },
  toggle() {
    this.on = !this.on;
    try { localStorage.setItem("kirbynet.sound", this.on ? "on" : "off"); } catch (e) {}
    this.reset();
    if (this.on) this.ensure(); else if (this.ctx) this.ctx.suspend();
    updateSoundButton();
  },
};
// ------------------------------------------------------------------ tela cheia: como preencher o monitor
// O GBA é 3:2 e o monitor costuma ser 16:9, por isso sobravam faixas pretas dos lados.
//  Esticar  — ocupa o monitor inteiro (a imagem fica ~18% mais larga; em pixel art quase não se nota)
//  Original — proporção do GBA, com faixas pretas
//  Bordas desfocadas — proporção do GBA, e as laterais mostram o próprio jogo, desfocado
// Troca no botão 🖼️ ou na tecla F3 (funciona dentro da tela cheia). Fica lembrado neste navegador.
const Fit = {
  modes: ["stretch", "keep", "blur"],
  names: { stretch: "Esticar", keep: "Original", blur: "Bordas desfocadas" },
  mode: (() => { try { const v = localStorage.getItem("kirbynet.fit"); return ["stretch", "keep", "blur"].includes(v) ? v : "stretch"; } catch (e) { return "stretch"; } })(),
  bg: null, n: 0,
  apply() {
    const st = $("stage");
    if (st) for (const m of this.modes) st.classList.toggle("fit-" + m, m === this.mode);
    const b = $("btn-fit");
    if (b) b.textContent = "🖼️ " + this.names[this.mode];
  },
  cycle() {
    this.mode = this.modes[(this.modes.indexOf(this.mode) + 1) % this.modes.length];
    try { localStorage.setItem("kirbynet.fit", this.mode); } catch (e) {}
    this.apply();
    toast("Tela cheia: " + this.names[this.mode] + "  (F3 troca)");
  },
  // copia o quadro (bem pequeno) para o fundo desfocado — barato, e só quando esse modo está na tela
  paint(canvas) {
    if (!this.bg || !(document.fullscreenElement || document.body.classList.contains("touchui")) || (this.n++ & 1)) return;
    if (this.mode !== "blur" && !(this.mode === "stretch" && Object.keys(canvases).length > 1)) return;
    this.bg.drawImage(canvas, 0, 0, this.bg.canvas.width, this.bg.canvas.height);
  },
};

function updateSoundButton() { const b = $("btn-sound"); if (b) b.textContent = Sound.on ? "🔊 Som" : "🔇 Mudo"; }
for (const ev of ["pointerdown", "keydown", "touchstart"]) addEventListener(ev, () => Sound.ensure(), { passive: true });

// ------------------------------------------------------------------ controles de toque (celular/tablet)
const Touch = {
  mask: 0, pointers: new Map(),
  // o Edge do Xbox diz que é "toque" (o cursor do controle), mas lá é TV + controle
  isTouch: !/Xbox/i.test(navigator.userAgent) && (matchMedia("(pointer: coarse)").matches || "ontouchstart" in window),
  shown: null,
};
function touchKeysAt(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return 0;
  const pad = el.closest && el.closest("#dpad");
  if (pad) {
    const r = pad.getBoundingClientRect(), dx = (x - r.left - r.width / 2) / (r.width / 2), dy = (y - r.top - r.height / 2) / (r.height / 2);
    let m = 0;
    if (dx < -0.3) m |= BIT.Esquerda; if (dx > 0.3) m |= BIT.Direita;
    if (dy < -0.3) m |= BIT.Cima; if (dy > 0.3) m |= BIT.Baixo;
    return m;
  }
  const b = el.closest && el.closest("[data-k]");
  return b ? keyBits(b.dataset.k) : 0;
}
// Cada botão da tela pode mandar outro botão do videogame (ex.: o X da tela vira L) ou nenhum ("-"),
// escolhido em Controles. O botão continua com o nome e o lugar dele; só muda o que ele faz.
// Fica lembrado neste navegador, separado para GBA e SNES.
const TouchMap = {
  map: (() => { try { return JSON.parse(localStorage.getItem(SYS.touchMap)) || {}; } catch (e) { return {}; } })(),
  // botões da tela deste videogame (data-k), na ordem da página
  keys() { return [...document.querySelectorAll("#touch [data-k]")].map(b => b.dataset.k).filter(k => k === "AB" ? !SYS.oneScreen : BUTTONS.includes(k)); },
  set(k, to) {
    if (!to || to === k) delete this.map[k]; else this.map[k] = to;
    try { localStorage.setItem(SYS.touchMap, JSON.stringify(this.map)); } catch (e) {}
  },
  reset() { this.map = {}; try { localStorage.removeItem(SYS.touchMap); } catch (e) {} },
};
// "AB" = os dois botões juntos (atalho dos emuladores); "-" = sem função
function keyBits(k) { const t = TouchMap.map[k] || k; return t === "AB" ? BIT.A | BIT.B : (BIT[t] || 0); }
function toggleMenu(open) {
  document.body.classList.toggle("menuopen", open == null ? !document.body.classList.contains("menuopen") : open);
}
function touchUpdate() {
  let m = 0;
  for (const v of Touch.pointers.values()) m |= v;
  const fresh = m & ~Touch.mask;
  if (fresh && navigator.vibrate) navigator.vibrate(8);
  Touch.mask = m;
  if (Play.run) sendKeys(Play.run);   // toque também vai na hora
  document.querySelectorAll("#touch [data-k]").forEach(b => {
    const bits = keyBits(b.dataset.k);
    b.classList.toggle("on", (m & bits) === bits && bits !== 0);
  });
  const d = $("dpad");
  for (const [dir, cls] of [["Cima", "up"], ["Baixo", "down"], ["Esquerda", "left"], ["Direita", "right"]])
    d.querySelector("." + cls).classList.toggle("on", !!(m & BIT[dir]));
}
function touchInit() {
  const t = $("touch");
  const onPtr = (e) => {
    e.preventDefault();
    // botão ☰: abre/fecha as opções (Som, Tela cheia, Sair…)
    if (e.target.closest && e.target.closest(".tmenu")) return;   // o ☰ abre no "click" (abaixo)
    if (e.type === "pointerdown" && document.body.classList.contains("menuopen")) toggleMenu(false);
    if (e.type === "pointerup" || e.type === "pointercancel") Touch.pointers.delete(e.pointerId);
    else Touch.pointers.set(e.pointerId, touchKeysAt(e.clientX, e.clientY));
    touchUpdate();
  };
  for (const ev of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) t.addEventListener(ev, onPtr);
  t.addEventListener("contextmenu", (e) => e.preventDefault());
  t.querySelector(".tmenu").addEventListener("click", (e) => { e.stopPropagation(); toggleMenu(); });
  // escolheu uma opção do menu ou tocou no jogo: fecha o menu
  document.querySelector("#game .gamebar").addEventListener("click", (e) => { if (e.target.closest("button")) setTimeout(() => toggleMenu(false), 0); });
  $("stage").addEventListener("pointerdown", () => toggleMenu(false));
  try { const v = localStorage.getItem("kirbynet.touch"); Touch.shown = v === null ? Touch.isTouch : v === "on"; } catch (e) { Touch.shown = Touch.isTouch; }
  applyTouch();
}
function applyTouch() {
  document.body.classList.toggle("touchui", !!Touch.shown);
  $("touch").classList.toggle("hidden", !Touch.shown);
  const b = $("btn-touch"); if (b) b.textContent = Touch.shown ? "📱 Esconder toque" : "📱 Botões de toque";
}
function toggleTouch() {
  Touch.shown = !Touch.shown;
  try { localStorage.setItem("kirbynet.touch", Touch.shown ? "on" : "off"); } catch (e) {}
  Touch.pointers.clear(); touchUpdate(); applyTouch();
}

function showOnly(id) {
  for (const s of ["menu", "lobby", "game", "guest"]) $(s).classList.toggle("hidden", s !== id);
}

// ------------------------------------------------------------------ rede
// Entra numa sala. cb: onLobby(names, slot), onStart(info), onError(msg)
// url: endereço ws://, ou um objeto que se comporta como WebSocket (siteSocket: entrar pelo código)
function netJoin(url, hello, cb) {
  const ws = typeof url === "string" ? new WebSocket(url) : url;
  ws.binaryType = "arraybuffer";
  const net = { ws, cb, slot: 0, sink: null, early: [], gotError: false };
  Play.net = net;
  const json = (u8) => JSON.parse(new TextDecoder().decode(u8));
  net.send = (kind, payload) => {
    if (ws.readyState !== 1) return;
    const body = typeof payload === "string" ? new TextEncoder().encode(payload) : (payload || new Uint8Array(0));
    if (kind === "I") rtcInput(body);   // os botões vão também pelo canal rápido
    const out = new Uint8Array(1 + body.length);
    out[0] = kind.charCodeAt(0); out.set(body, 1);
    ws.send(out);
  };
  const stop = () => {
    clearInterval(net.pingIv); clearInterval(net.rtcIv);
    for (const p of Object.values(net.peers)) try { p.pc.close(); } catch (e) {}
  };
  net.close = () => { net.closed = true; stop(); try { ws.close(); } catch (e) {} if (Play.net === net) Play.net = null; };

  // Botões que chegaram (de qualquer canal) -> motor. Repetido não faz mal: o motor só anota.
  const deliver = (slot, frame, keys) => {
    if (net.sink) net.sink(slot, frame, keys); else net.early.push([slot, frame, keys]);
  };

  // ---------------- canal rápido (WebRTC, por UDP), direto de navegador para navegador
  // O WebSocket é TCP: se o Wi-Fi perde um pacote, ele segura todos os botões seguintes até
  // reenviar o perdido. No canal rápido não há reenvio nem fila: cada pacote leva os botões dos
  // últimos RTC_REPEAT quadros, então se um se perde o próximo já traz. O WebSocket continua
  // mandando tudo também (reserva): vale o que chegar primeiro. Se o canal rápido não abrir
  // (rede que bloqueia), o jogo segue só pelo WebSocket, como antes.
  const RTC_REPEAT = 8;
  net.peers = {};    // slot -> { pc, dc, sendDesc }
  const mine = [];   // meus últimos botões: [quadro, botões], em sequência
  const seen = [];   // slot -> maior quadro já entregue
  let lastRtc = 0;
  const signal = (to, obj) => {
    const body = new TextEncoder().encode(JSON.stringify(obj));
    const b = new Uint8Array(1 + body.length);
    b[0] = to; b.set(body, 1);
    net.send("R", b);
  };
  const openDcs = () => Object.values(net.peers).map(p => p.dc).filter(dc => dc.readyState === "open");
  // Mundo livre (SNES): fantasma pelo canal rápido para quem tem o canal aberto (perder um não faz mal:
  // vem outro no quadro seguinte). Se falta o canal com alguém (entrou depois, outra rede), a sala leva
  // também, um sim outro não (30 por segundo é suficiente); quem tem o canal ignora essa cópia (dcFresh).
  // Assim um jogador sem canal não deixa os outros mais lentos entre si (3 ou 4 na sala).
  const fast = (tag, body) => {
    const dcs = openDcs();
    if (dcs.length) {
      const b = new Uint8Array(1 + body.length); b[0] = tag; b.set(body, 1);
      for (const dc of dcs) try { dc.send(b); } catch (e) {}
    }
    return dcs.length >= (net.nPeers || 1);   // todos têm canal?
  };
  let ghostN = 0;
  net.ghost = (body) => {
    if (fast(71, body) ? ++ghostN % 20 : ++ghostN % 2) return;   // todos com canal: pela sala só de vez em quando (reserva)
    net.send("G", body);
  };
  // inimigos dos quais eu sou o dono: pelo canal rápido (todo quadro), pela sala 1 em cada 2 se falta canal
  // Kirby (mundos separados): retrato do meu Kirby a cada quadro pelo canal rápido (perder um não faz mal); avisos de
  // inimigo (conf) e quem ainda não tem canal com todos: pela sala, que entrega tudo e em ordem
  net.kc = (body, conf) => { if (!conf && fast(77, body)) return; net.send("M", body); };
  let objN = 0;
  net.objs = (body) => {
    if (fast(79, body) ? ++objN % 30 : ++objN % 2) return;
    net.send("O", body);
  };
  // a cópia da sala chega depois da do canal rápido: se o canal com esse jogador está trazendo, ela é
  // velha e faria o boneco/inimigo voltar para trás por um instante
  const dcAt = { 71: [], 79: [] };   // tipo -> slot -> quando chegou pelo canal rápido
  const dcFresh = (tag, slot) => performance.now() - (dcAt[tag][slot] || -1e9) < 300;
  function rtcPacket() {
    const b = new Uint8Array(7 + 2 * mine.length), dv = new DataView(b.buffer);
    b[0] = 73; b[1] = net.slot;   // "I"
    dv.setUint32(2, mine[mine.length - 1][0], true);
    b[6] = mine.length;
    mine.forEach(([, k], i) => dv.setUint16(7 + 2 * i, k, true));
    return b;
  }
  function rtcSend() {
    const dcs = openDcs();
    if (!dcs.length || !mine.length) return;
    const b = rtcPacket();
    for (const dc of dcs) try { dc.send(b); } catch (e) {}
    lastRtc = performance.now();
  }
  function rtcInput(body) {
    const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
    mine.push([dv.getUint32(1, true), dv.getUint16(5, true)]);
    if (mine.length > RTC_REPEAT) mine.shift();
    rtcSend();
  }
  // Parado esperando alguém? Reenvia o último pacote: se ele se perdeu, ninguém fica preso.
  net.rtcIv = setInterval(() => { if (performance.now() - lastRtc > 15) rtcSend(); }, 15);

  function rtcRecv(from, u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8[0] === 73) {          // "I": botões dos últimos quadros de um jogador
      const slot = u8[1], last = dv.getUint32(2, true), cnt = u8[6];
      for (let i = 0; i < cnt; i++) {
        const f = last - cnt + 1 + i;
        if (f > (seen[slot] ?? -1)) { seen[slot] = f; deliver(slot, f, dv.getUint16(7 + 2 * i, true)); }
      }
    } else if (u8[0] === 79) {   // "O": inimigos de outro jogador (Mundo livre)
      dcAt[79][from] = performance.now();
      if (net.onObjSnap) net.onObjSnap(u8.subarray(1));
    } else if (u8[0] === 71) {   // "G": fantasma de outro jogador (Mundo livre)
      dcAt[71][from] = performance.now();
      if (net.onGhost) net.onGhost(u8.subarray(1));
    } else if (u8[0] === 77) {   // "M": Kirby de outro jogador (mundos separados)
      if (net.onKc) net.onKc(u8.subarray(1));
    } else if (u8[0] === 80) {   // "P": ping -> devolve como "p"
      const b = u8.slice(); b[0] = 112;
      const p = net.peers[from];
      if (p && p.dc.readyState === "open") try { p.dc.send(b); } catch (e) {}
    } else if (u8[0] === 112) {  // "p": resposta do meu ping
      gotPong(dv.getUint32(1, true), "udp");
    }
  }
  function makePeer(slot, offer) {
    const pc = new RTCPeerConnection({ iceServers: [] });   // mesma rede: não precisa de servidor STUN
    const dc = pc.createDataChannel("botoes", { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 });
    dc.binaryType = "arraybuffer";
    dc.onmessage = (ev) => rtcRecv(slot, new Uint8Array(ev.data));
    dc.onopen = () => { console.log(`canal rápido aberto com P${slot + 1}`); rtcSend(); };
    // manda a descrição já com os endereços (na rede local isso leva bem menos de 1 s)
    const sendDesc = async () => {
      await new Promise(ok => {
        if (pc.iceGatheringState === "complete") return ok();
        const t = setTimeout(ok, 2000);
        pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === "complete") { clearTimeout(t); ok(); } };
      });
      signal(slot, { sdp: pc.localDescription });
    };
    const peer = net.peers[slot] = { pc, dc, sendDesc };
    if (offer) pc.createOffer().then(o => pc.setLocalDescription(o)).then(sendDesc)
      .catch(e => console.warn("canal rápido", e));
    return peer;
  }
  function dropPeer(slot) {
    const p = net.peers[slot];
    if (!p) return;
    delete net.peers[slot];
    try { p.pc.close(); } catch (e) {}
  }
  async function onSignal(from, msg) {
    try {
      // proposta nova de quem já tinha canal = ele saiu e voltou (Mundo livre): começa do zero
      if (msg.sdp.type === "offer") dropPeer(from);
      const peer = net.peers[from] || makePeer(from, false);
      await peer.pc.setRemoteDescription(msg.sdp);
      if (msg.sdp.type === "offer") {
        await peer.pc.setLocalDescription(await peer.pc.createAnswer());
        await peer.sendDesc();
      }
    } catch (e) { console.warn("canal rápido", e); }
  }
  // Na partida: quem tem o número menor chama cada um dos outros. Quem entra no meio (Mundo livre)
  // chama todos que já estão jogando.
  function rtcStart(info) {
    if (typeof RTCPeerConnection === "undefined") return;
    for (let s = info.late ? 0 : net.slot + 1; s < info.n; s++) if (s !== net.slot && info.names[s] != null) makePeer(s, true);
  }

  // Medidor da rede: ping 4x por segundo até o P1 pelo canal rápido (se aberto), senão até o
  // host pelo WebSocket. A cada 2 s manda um resumo dos últimos 10 s (normal = mediana, pior,
  // picos acima de 50 ms = 3 quadros, canal); o host repassa para todos e cada um vê no rodapé
  // a rede de todo mundo (net.q[slot]). O tempo inclui a página ocupada.
  net.q = {};
  net.load = null;   // { cpu: motor %, page: página % } deste aparelho (vem do status do motor)
  let margAcc = {};  // slot -> folga dos botões dele aqui, desde o último relatório
  // status do motor (1x por segundo): guarda a carga e soma a folga de cada um até o relatório
  net.status = (m) => {
    net.load = { cpu: m.load, page: m.page, fps: m.fps };
    net.delay = m.delay;
    for (const [s, v] of Object.entries(m.marg || {})) {
      const a = margAcc[s] || (margAcc[s] = { min: 99, late: 0, tight: 0, sum: 0, cnt: 0 });
      a.min = Math.min(a.min, v.min); a.late += v.late; a.tight += v.tight; a.sum += v.sum; a.cnt += v.cnt;
    }
  };
  // Pelo canal rápido (UDP) um ping pode se PERDER (não há reenvio): sem resposta em 1 s ele
  // conta como perdido, não como "ainda esperando" (antes virava um pico falso de vários
  // segundos). Vários perdidos seguidos = a rede ficou muda esse tempo (gap).
  const pings = new Map(), samples = [], losses = [];   // pings: seq -> { t, udp }
  let pingSeq = 0, lastReport = performance.now(), via = "tcp", lostRun = 0;
  function gotPong(seq, how) {
    const p = pings.get(seq);
    if (p == null) return;
    pings.delete(seq);
    via = how; lostRun = 0;
    samples.push({ t: performance.now(), rtt: performance.now() - p.t });
  }
  net.pingIv = setInterval(() => {
    const now = performance.now();
    const b = new Uint8Array(5), dv = new DataView(b.buffer);
    dv.setUint32(1, ++pingSeq, true);
    const p1 = net.slot !== 0 && net.peers[0];
    const udp = !!(p1 && p1.dc.readyState === "open");
    pings.set(pingSeq, { t: now, udp });
    if (udp) { b[0] = 80; try { p1.dc.send(b); } catch (e) {} }
    else net.send("P", b.subarray(1));
    for (const [s, p] of pings) {
      if (p.udp && now - p.t > 1000) { pings.delete(s); losses.push({ t: now, run: ++lostRun }); }
      else if (now - p.t > 10000) pings.delete(s);
    }
    while (samples.length && now - samples[0].t > 10000) samples.shift();
    while (losses.length && now - losses[0].t > 10000) losses.shift();
    if (now - lastReport < 2000 || !samples.length) return;
    lastReport = now;
    const rtts = samples.map(x => x.rtt).sort((a, b) => a - b);
    // ping pelo WebSocket ainda sem resposta também conta: um "cochilo" longo aparece já
    let worst = rtts[rtts.length - 1];
    for (const p of pings.values()) if (!p.udp) worst = Math.max(worst, now - p.t);
    const ld = net.load || {};
    net.send("Q", JSON.stringify({ med: Math.round(rtts[rtts.length >> 1]), max: Math.round(worst),
                                   spikes: rtts.filter(r => r >= 50).length, via,
                                   lost: losses.length, gap: Math.max(0, ...losses.map(l => l.run)) * 250,
                                   cpu: ld.cpu ?? -1, page: ld.page ?? -1, fps: ld.fps != null ? Math.round(ld.fps) : -1, delay: net.delay ?? -1, marg: margAcc }));
    margAcc = {};
  }, 250);

  ws.onopen = () => { net.opened = true; net.send("H", JSON.stringify(hello)); };
  ws.onmessage = (ev) => {
    net.ouviu = performance.now();
    const u8 = new Uint8Array(ev.data), kind = String.fromCharCode(u8[0]), data = u8.subarray(1);
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (kind === "W") net.slot = json(data).slot;
    else if (kind === "L") cb.onLobby(json(data).players, net.slot);
    else if (kind === "S") { const info = json(data); net.nPeers = info.names.filter(Boolean).length - 1; if (info.rtc) rtcStart(info); cb.onStart(info); }
    else if (kind === "J") {   // alguém entrou/saiu no meio da partida (Mundo livre)
      const j = json(data);
      net.nPeers = j.names.filter(Boolean).length - 1;
      if (j.left != null) { dropPeer(j.left); delete seen[j.left]; }
      const run = Play.run;
      if (run) {
        const quemSaiu = j.left != null && run.names && run.names[j.left];
        run.names = j.names; run.worldN = j.names.length;
        S.players = j.names; renderGame(S, false);
        run.worker.postMessage({ t: "resend" });   // manda de novo os desenhos do meu boneco para quem chegou
        if (run.cabo && j.left != null) run.worker.postMessage({ t: "caboLeft", from: j.left });   // o jogo sai do coop com ele
        if (run.solokc && j.left != null) run.worker.postMessage({ t: "ksSaiu", from: j.left });   // o computador reassume o Kirby dele
        if (run.auto) AutoCoop.mudou(j);
        else if (run.kcOn) toast(j.left == null ? "📶 Reconectado: estão todos juntos de novo."
          : `📶 ${quemSaiu || "P" + (j.left + 1)} perdeu a conexão. O jogo continua; volta sozinho.`);
        else if (j.left == null) toast("Alguém entrou na partida!");
        else toast(`P${j.left + 1} saiu. Pode entrar de novo pela sala que aparece no site.`);
      }
    }
    else if (kind === "G") { if (net.onGhost && !dcFresh(71, data[0])) net.onGhost(data); }
    else if (kind === "F") { if (net.onGhostBmp) net.onGhostBmp(data); }
    else if (kind === "K") { if (net.onKill) try { net.onKill(json(data)); } catch (e) {} }
    else if (kind === "O") { if (net.onObjSnap && !dcFresh(79, data[0])) net.onObjSnap(data); }
    else if (kind === "C") { if (net.onCabo) net.onCabo(data); }   // cabo link pela internet (GBA)
    else if (kind === "M") { if (net.onKc) net.onKc(data); }   // Kirby, mundos separados (kirbycoop.js)
    else if (kind === "A") { if (net.onHit) net.onHit(data); }
    else if (kind === "I") {
      // sempre entrega (mesmo se o canal rápido já trouxe): é a reserva para quando ele perde vários
      const slot = dv.getUint8(0), f = dv.getUint32(1, true);
      if (f > (seen[slot] ?? -1)) seen[slot] = f;
      deliver(slot, f, dv.getUint16(5, true));
    }
    else if (kind === "R") onSignal(data[0], json(data.subarray(1)));
    else if (kind === "P") gotPong(dv.getUint32(0, true), "tcp");
    else if (kind === "Q") {
      const q = json(data);
      net.q[q.slot] = q;
      // o que esse jogador achou dos MEUS botões -> motor (atraso automático)
      const mine = q.slot !== net.slot && q.marg && q.marg[net.slot];
      if (mine && net.onMarg) net.onMarg({ ...mine, from: q.slot, delay: q.delay });
    }
    else if (kind === "D") { if (Play.run && !Play.run.kcOn) { Play.run.desync = dv.getUint32(0, true); S.desync = Play.run.desync; renderGame(S, false); } }
    else if (kind === "E") { net.gotError = true; cb.onError(json(data).msg); net.close(); }
  };
  ws.onclose = (ev) => {
    console.warn(`conexão com a sala fechou (código ${ev.code}${ev.reason ? ", " + ev.reason : ""})`);
    stop();
    if (net.closed || net.gotError) return;
    net.closed = true;
    if (Play.net === net) Play.net = null;
    cb.onError(Play.run ? "A conexão com o host caiu."
      : net.opened ? "A sala fechou a conexão logo depois de entrar (veja a janela preta do host)."
      : ev.reason || "Não consegui falar com a sala (o host fechou ou a rede caiu).");
  };
  return net;
}

// ------------------------------------------------------------------ partida
// Os GBAs rodam em engine-worker.js (linha separada). Aqui só ficam tela, som e botões.
// opts: { n, rom, romSha1, saves[], names[], net (ou null), slot, delay,
//         onSave(saves[], fechandoAba) — grava o save; onEnd(saves[]) — partida acabou }
function startRun(opts) {
  if (opts.free) {
    // Mundo livre: cada um joga o seu jogo, com o seu save; o motor anda sozinho (sem lockstep).
    // SNES: vê o fantasma dos outros. GBA (Pokémon Quetzal): o cabo link vai pela internet (linkhle.js)
    const mine = opts.saves[opts.slot];
    opts = { ...opts, worldN: opts.n, n: 1, saves: [mine && mine.length ? mine : new Uint8Array(0)] };
    if (SYS.id === "gba" && typeof LinkHLE !== "undefined" && LinkHLE.supports(opts.romSha1)) opts.cabo = opts.romSha1;
  }
  // Coop automático (Quetzal pelo site): é uma partida sozinho de verdade, com prontos e tudo. Só o cabo fica pronto, e
  // quem aparece no mesmo Wi-Fi é ligado em paralelo (AutoCoop, em sitenet.js), sem parar o jogo.
  opts = { ...opts, auto: !!opts.auto && autoCoopServe(opts.romSha1) };
  if (opts.auto) { if (kirbyMundo(opts.romSha1)) opts.solokc = true; else opts.cabo = opts.romSha1; }
  // ?semrollback no endereço da página: sala sem rollback (só espera, como antes) — para comparar
  const worker = new Worker(`engine-worker.js?sys=${SYS.id}&v=${ASSET_V}${/[?&]semrollback\b/.test(location.search) ? "&rb=0" : ""}`);
  const run = { ...opts, worker, desync: null, raf: 0, lastKeys: "",
                queue: [], base: null, avOff: null, lagS: null, k: null, vsync: 1000 / 60, lastTs: 0,
                stat: { shown: 0, skipped: 0, idle: 0, gaps: 0, lastF: null, audioLag: null },
                pageBusy: 0, pageT: performance.now() };
  Play.run = run;
  PadMode.set(true);
  if (XBOX) toast("🎮 Controle só no jogo. Para usar o cursor (botão Sair): L3+R3 juntos.");
  run.lastMsg = performance.now() + 10000;   // folga para o motor carregar
  worker.onmessage = (ev) => {
    const t = run.lastMsg = performance.now();
    onWorker(run, ev.data);
    run.pageBusy += performance.now() - t;   // carga da página: receber quadros, som, desenhar
  };
  worker.onerror = (ev) => onWorker(run, { t: "err", msg: "O motor parou: " + (ev.message || "erro") });
  const roms = opts.rom.slice();   // cópia: a original continua aqui para uma próxima partida
  Cheats.game = romGameCode(opts.rom);
  run.cheatList = Cheats.usable(run) ? Cheats.load() : [];   // os códigos deste jogo, ligados na partida
  const cheats = Cheats.usable(run) ? Cheats.codes(run.cheatList).concat(CheatPresets.codes()) : [];
  // prontos que mudam o save (ex.: Collection Room): entram já no save e ele é guardado na hora
  const patched = Cheats.usable(run) ? CheatPresets.apply(opts.saves) : null;
  if (patched) { run.saves = opts.saves = patched; persistSaves(run, patched, false); }   // sem aviso: acontece sozinho
  // prontos que mudam a ROM (ex.: Meta Knight): só na cópia desta partida, sozinho ou "Mesmo PC"
  if (Cheats.usable(run)) CheatPresets.applyRom(roms);
  // Amazing Mirror em sala: o Meta Knight vale para TODOS os aparelhos (a ROM tem que ser igual em todos; sem a tinta
  // Sapphire o jogo é o mesmo do original). Quem escolher a Sapphire na Collection Room antes do multiplayer vira o MK.
  const mkSala = !!run.net && !run.free && SYS.id === "gba" && Cheats.game === "B8KE" && amMetaKnight(roms) === 1;
  run.mkSala = mkSala;
  if (run.net && SYS.id === "gba" && Cheats.game === "B8KE") amBateria(roms);   // em sala também (todos com a mesma ROM)
  const amSolo = !run.net && SYS.id === "gba" && Cheats.game === "B8KE";
  if (amSolo) amAlteracoes(roms, run.solokc);
  quetzalTipos(roms);   // ajustes fixos do Quetzal: valem sempre (também online, todos iguais)
  quetzalMato(roms);   // Cubchoo no mato da Rota 117 (antes de quetzalNuvem: vale mesmo se o hack não entrar)
  quetzalBarco(roms);   // barco da Rota 104 pergunta se quer manobrar
  quetzalFlutua(roms);   // surf do 657: ele flutua com aura azul, sem o Lapras
  quetzalOndas(roms);   // rastro de ondinhas também no mar (como no lago)
  run.moto = quetzalNuvem(roms);   // deu certo: a tecla 0 pode trocar o desenho da moto
  worker.postMessage({ t: "start", module: Play.mod, n: run.n, rom: roms, saves: opts.saves,
                       net: !!run.net && !run.free, free: !!run.free || (run.auto && !run.solokc), auto: run.auto, solokc: !!run.solokc, me: run.slot | 0, slot: run.free ? 0 : run.slot,
                       cabo: run.cabo || null, especial: amSolo ? AM_MK_ESPECIAL : Cheats.usable(run) ? CheatPresets.especial() : mkSala ? AM_MK_ESPECIAL : 0,
                       cutter: amSolo ? AM_MK_CUTTER : Cheats.usable(run) ? CheatPresets.cutter() : 0,
                       delay: run.delay || 0, cheats: cheats.length ? cheats : null }, [roms.buffer]);
  $("btn-cheats").classList.toggle("hidden", !Cheats.usable(run));
  // editor de eventos do Quetzal (editor.js): os eventos desta pessoa entram na ROM da partida; nunca na sala por rollback
  const edPode = !!run.moto && !(run.net && !run.free) && typeof Editor !== "undefined";
  $("btn-eventos").classList.toggle("hidden", !edPode);
  if (edPode) Editor.inicio(run, opts.romSha1);
  $("relogio-linha").classList.toggle("hidden", !run.moto);
  $("clima-linha").classList.toggle("hidden", !run.moto || (run.net && !run.free));
  Relogio.rotulo(); ClimaReal.rotulo();
  if (run.cabo && run.net) run.net.onCabo = (u8) => { const b = u8.slice(); run.worker.postMessage({ t: "cabo", bytes: b.buffer }, [b.buffer]); };
  if (run.free && !run.cabo) ghostInit(run);
  if (run.free && !run.cabo && run.net) {
    run.net.onKill = (k) => run.worker.postMessage({ t: "kill", k });
    run.net.onObjSnap = (u8) => { const b = u8.slice(); run.worker.postMessage({ t: "osnap", bytes: b.buffer }, [b.buffer]); };
    run.net.onHit = (u8) => { const b = u8.slice(); run.worker.postMessage({ t: "ohit", bytes: b.buffer }, [b.buffer]); };
  }
  if (run.net && !run.free) {
    run.net.sink = (slot, frame, keys) => worker.postMessage({ t: "input", slot, frame, keys });
    run.net.onMarg = (r) => worker.postMessage({ t: "pm", ...r });
    run.net.onKc = (u8) => { const b = u8.slice(); worker.postMessage({ t: "kc", bytes: b.buffer }, [b.buffer]); };
    for (const it of run.net.early) run.net.sink(...it);
    run.net.early = [];
  }
  S = { screen: "game", mode: run.net ? "net" : "local", n: run.n, my: run.slot, players: run.names,
        view_all: !run.net, desync: null, free: !!run.free, cabo: !!run.cabo };
  showOnly("game");
  renderGame(S, true);
  syncView();
  Sound.ensure(); Sound.attach(worker); Sound.reset(); updateSoundButton();
  run.raf = requestAnimationFrame((t) => present(run, t));   // desenha no compasso da tela
  // botões: lidos aqui (teclado/joystick/toque só existem na página) e mandados ao worker
  run.keyIv = setInterval(() => sendKeys(run), 4);
  sendKeys(run);
}

// Acelerar (como o fast forward dos emuladores). Sozinho, "Mesmo PC" ou no coop do Quetzal pelo cabo (cada um no seu ritmo).
// Em sala de passo junto, todos os aparelhos rodam o jogo no mesmo passo, então um não pode correr na frente dos outros.
// PC: segurar Espaço · Xbox / controle: segurar RT · celular: botão ⏩ no menu ☰ (liga/desliga)
// A velocidade é escolhida no botão ao lado (2x a 16x, como o My Boy) e fica lembrada aqui.
// Se o aparelho não aguentar, o jogo roda o mais rápido que ele conseguir.
const FF_SPEEDS = [2, 4, 8, 16];
const Turbo = { locked: false, warned: false,
  speed: (() => { try { const v = +localStorage.getItem("kirbynet.ff"); return FF_SPEEDS.includes(v) ? v : 8; } catch (e) { return 8; } })() };
function turboHeld() {
  if (down.has("Space") || Turbo.locked) return true;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  return [...pads].some(p => p && p.buttons[7] && (p.buttons[7].pressed || p.buttons[7].value > 0.5));
}
function updateTurboButton() {
  const b = $("btn-ff"); if (b) b.textContent = Turbo.locked ? "⏩ Acelerando" : "⏩ Acelerar";
  const v = $("btn-ffx"); if (v) v.textContent = `Velocidade ${Turbo.speed}x`;
}
function cycleTurboSpeed() {
  Turbo.speed = FF_SPEEDS[(FF_SPEEDS.indexOf(Turbo.speed) + 1) % FF_SPEEDS.length];
  try { localStorage.setItem("kirbynet.ff", Turbo.speed); } catch (e) {}
  updateTurboButton();
  const run = Play.run;
  if (run && run.ff) { run.ff = Turbo.speed; run.worker.postMessage({ t: "speed", speed: Turbo.speed }); }
}
// em coop automático o turbo só para enquanto o cabo estiver ligado (ou ligando) com alguém: desconectou, cada um acelera
// o seu. run.coop = último resumo do cabo (linkhle.resumo), chega no status 1 vez por segundo
const emGrupo = (run) => !!run.net || !!(run.link && run.link.nPeers > 0 && run.coop && (run.coop.ligados > 1 || run.coop.fase || run.coop.amigos));
// O cabo do Quetzal (linkhle.js) deixa cada um acelerar: no mapa o cabo leva estado, não os botões de cada quadro, e enquanto ele
// liga ou religa o worker volta sozinho para 1x (teste hack-fonte/coop3/acel/par.js). Sala de passo junto (run.net) e o coop do
// Kirby continuam sem acelerar
const semTurbo = (run) => !!run.net || (emGrupo(run) && !run.cabo);
function toggleTurbo() {
  if (Play.run && semTurbo(Play.run)) return toast("⏩ Acelerar não funciona com o cabo ligado: desconecte no COOP do menu.");
  Turbo.locked = !Turbo.locked; updateTurboButton();
  if (Play.run) sendKeys(Play.run);
}
function sendKeys(run) {
  const want = !cheatsOpen() && turboHeld();   // Espaço digitado no código não acelera
  if (semTurbo(run)) {
    if (want && down.has("Space") && !Turbo.warned) { Turbo.warned = true; toast("⏩ Acelerar não funciona com o cabo ligado: desconecte no COOP do menu."); }
    if (run.ff) { run.ff = 0; run.worker.postMessage({ t: "speed", speed: 1 }); }
  } else if ((want ? Turbo.speed : 0) !== (run.ff || 0)) {
    run.ff = want ? Turbo.speed : 0;
    run.worker.postMessage({ t: "speed", speed: want ? Turbo.speed : 1 });
  }
  // janela de códigos aberta: nenhum botão vai para o jogo (digitar o código não aperta nada)
  // em sala só os botões do GBA viajam (o Especial só serve aos prontos; em sala, só ao Meta Knight do Amazing Mirror)
  const k = run.net ? [maskFor(0) & (run.mkSala ? 0x7FF : 0x3FF)] : [...Array(run.n).keys()].map(p => cheatsOpen() ? 0 : maskFor(p));
  if (run.kcOn) {   // Kirby, mundos separados: o log conta se a página está vendo botão (teclado ou controle)
    const a = run.kcTec || (run.kcTec = { n: 0, bot: 0, tecl: 0, foco: 0 });
    a.n++; if (k[0]) a.bot++; if (down.size) a.tecl++; if (document.hasFocus()) a.foco++;
  }
  const sig = k.join(",");
  if (sig === run.lastKeys) return;
  run.lastKeys = sig;
  run.worker.postMessage({ t: "keys", keys: k });
}

function syncView() {
  const run = Play.run;
  if (run) run.worker.postMessage({ t: "view", view: Object.keys(canvases).map(Number) });
}

// ------------------------------------------------------------------ imagem + som, com o mínimo de atraso
// v0.8.2: a imagem sai O MAIS CEDO POSSÍVEL (resposta rápida ao botão) e só espera o som se
// ele ficar mais de AV_TOL atrás. Com o som rápido (worklet), a imagem quase nunca espera.
// O motor anda no compasso da tela: a cada atualização (vsync) a página pede o quadro que já
// está na hora, junto com os botões mais frescos. Cada quadro chega numerado e entra numa fila
// curta, e nenhum é pulado por causa de timer (só o descompasso natural 59,73 × 60 Hz).
const FRAME_MS = 1000 / SYS.fps;   // um quadro: 16,74 ms no GBA (59,73 por segundo), 16,64 ms no SNES (60,1)
const JITTER_MS = 6;                          // folga para a chegada dos quadros variar um pouco
const AV_TOL = 40;                            // ms que a imagem pode ir à frente do som (ITU: só se nota após ~125 ms)
const MAX_WAIT_VS = 3;                        // a imagem nunca espera mais que 3 atualizações (~50 ms): resposta rápida

function audioToPerf(run, at) {
  // relógio da placa de som -> relógio da página (já contando o atraso da saída de áudio)
  const ctx = Sound.ctx;
  let off;
  const ts = ctx.getOutputTimestamp && ctx.getOutputTimestamp();
  if (ts && ts.performanceTime > 0) off = ts.performanceTime - ts.contextTime * 1000;
  else off = performance.now() - (ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0)) * 1000;
  if (run.avOff == null || Math.abs(off - run.avOff) > 40) run.avOff = off;
  else run.avOff += (off - run.avOff) * 0.02;   // suaviza (a medida vem em degraus)
  return at * 1000 + run.avOff;
}

function dueFor(run, f, at) {
  // relógio "ideal" do jogo: quadro f deveria existir em base + f * 16,74 ms
  const now = performance.now(), ideal = f * FRAME_MS;
  const late = run.base == null ? 0 : now - (run.base + ideal);
  if (run.base == null || late < 0 || late > 30) run.base = now - ideal;    // adiantou ou o jogo esperou a rede: reancora
  else run.base += late * 0.01;                                             // acompanha devagar
  const emuDue = run.base + ideal + JITTER_MS;
  // quando o som deste quadro vai sair da caixa
  let aDue = null;
  const lat = Sound.latencyMs();
  if (lat != null) aDue = now + lat;                     // worklet: atraso medido da fila de som
  else if (at != null) aDue = audioToPerf(run, at);      // blocos agendados: instante exato
  const lag = aDue == null ? null : aDue - now;
  run.stat.audioLag = lag;
  if (lag == null || lag < 0 || lag > 400) return emuDue;
  // Quanto a imagem precisa esperar para o som não ficar mais de AV_TOL atrás. Usamos uma média
  // e arredondamos para um número INTEIRO de atualizações de tela, com margem para não ficar
  // trocando: espera que varia um pouquinho a cada quadro faz a imagem tremer (repete/pula).
  run.lagS = run.lagS == null ? lag : run.lagS + (lag - run.lagS) * 0.02;
  const want = Math.max(0, run.lagS - AV_TOL) / run.vsync;
  if (run.k == null || Math.abs(want - run.k) > 0.75) run.k = Math.min(MAX_WAIT_VS, Math.round(want));
  return emuDue + run.k * run.vsync;
}

function recycle(run, fr) {
  const bufs = fr.vids.map(v => v.buf);
  if (bufs.length) run.worker.postMessage({ t: "bufs", bufs }, bufs);
}

// Desenha o quadro mais novo que já está na hora de aparecer até 'showAt'.
function drawDue(run, showAt) {
  let pick = null;
  while (run.queue.length && run.queue[0].due <= showAt) {
    if (pick) { recycle(run, pick); run.stat.skipped++; }
    pick = run.queue.shift();
  }
  if (!pick) return false;
  for (const v of pick.vids) {
    const c = canvases[v.i];
    if (c) c.ctx.putImageData(new ImageData(new Uint8ClampedArray(v.buf), W, H), 0, 0);
  }
  // Mundo livre: os bonecos dos outros por cima da minha tela, e o "puf" de inimigo derrotado por outro
  if (run.free && pick.g) { run.myG = pick.g; const c0 = canvases[0]; if (c0) drawGhosts(run, c0.ctx, pick.g); }
  if (pick.poofs) {
    const now = performance.now();
    (run.puffs = run.puffs || []);
    pick.poofs.forEach((list) => { for (const p of list || []) run.puffs.push({ e: 0, x: p.x, y: p.y, t: now }); });
  }
  if (run.puffs && run.puffs.length) drawPuffs(run);
  const first = pick.vids.length && canvases[pick.vids[0].i];
  if (first) Fit.paint(first.ctx.canvas);
  run.stat.shown++;
  if (run.stat.lastF != null && pick.f !== run.stat.lastF + 1) run.stat.gaps++;
  run.stat.lastF = pick.f;
  recycle(run, pick);
  return true;
}

function present(run, ts) {
  if (Play.run !== run) return;
  run.raf = requestAnimationFrame((t) => present(run, t));
  const t0 = performance.now();
  try { presentStep(run, ts); } finally { run.pageBusy += performance.now() - t0; }
}
function presentStep(run, ts) {
  if (run.lastTs) { const dt = ts - run.lastTs; if (dt > 4 && dt < 40) run.vsync += (dt - run.vsync) * 0.05; }
  run.lastTs = ts;
  // botões frescos + "roda o quadro que já está na hora" (não depende da precisão dos timers)
  // vigia: o motor manda notícia pelo menos 1x por segundo (mesmo esperando a rede). Se sumir
  // por 6 s, ele travou: encerra com aviso em vez de congelar em silêncio (o save já está guardado).
  if (!run.hung && ts - run.lastMsg > 6000 && !document.hidden) {
    run.hung = true;
    onWorker(run, { t: "err", msg: "O jogo travou (o motor parou de responder)." });
    return;
  }
  sendKeys(run);
  run.worker.postMessage({ t: "vs" });
  if (!drawDue(run, ts + run.vsync)) run.stat.idle++;   // aparece na próxima atualização da tela
}

// Códigos (GameShark / Action Replay / CodeBreaker): botão "?" discreto no canto da tela do jogo.
// Só GBA, sozinho ou no "Mesmo PC" (em sala, um código só num aparelho separaria as partidas).
// Ficam guardados neste navegador, por jogo (pelo código do cartucho, ex. B8KE), e entram sozinhos
// na próxima partida desse jogo.
const AM_MK_ESPECIAL = 0x0203FFB8;   // Meta Knight: 1 byte por jogador = botão Especial (defesa) apertado
const AM_MK_CUTTER = 0x0203FFD0;     // Meta Knight: 1 byte por jogador = botão Cutter (tecla 1) apertado: ganha a Cutter
const Cheats = {
  game: "",   // código do cartucho da partida atual
  key() { return "kirbynet.cheats." + this.game; },
  load() {
    let v; try { v = JSON.parse(localStorage.getItem(this.key())); } catch (e) {}
    if (!Array.isArray(v)) return [];
    // Amazing Mirror: código da coleção (CodeBreaker "42038970 FFFF / 00000009 0002" e parecidos, que escrevem em
    // gTreasures 0x02038970..0x02038983) forçava TUDO a cada quadro, mapas inclusive, por cima do pronto "Todas as
    // cores". A coleção agora é só pelos prontos: o código sai da lista (pedido do usuário)
    if (this.game === "B8KE") {
      const limpa = v.filter(c => !/\b[0-9A-F]203(897[0-9A-F]|898[0-3])\b/i.test(String(c && c.code || "").replace(/\s+/g, " ")));
      if (limpa.length !== v.length) { v = limpa; this.save(v); }
    }
    return v;
  },
  save(list) { try { localStorage.setItem(this.key(), JSON.stringify(list)); } catch (e) {} },
  usable(run) { return SYS.id === "gba" && !run.net; },
  // o que vai para o motor: só os ligados e com algo escrito
  codes(list) { return list.filter(c => c.on && c.code.trim()).map(c => c.code); },
};
// Prontos para usar, por jogo: é só ligar. Mudam o SAVE ao abrir o jogo, porque há coisas que o jogo
// só lê do save (a Collection Room do Amazing Mirror): com código comum elas só aparecem depois que o
// jogo grava sozinho. O save mudado é guardado na hora, então fica valendo também na sala.
// Prontos com "rom" mudam a ROM (a cópia que vai para o motor) ao abrir o jogo, como um hack de ROM.
const CHEAT_PRESETS = {
  B8KE: [{ id: "colecao", name: "Collection Room completa (tintas, músicas, mapas e vidas; o espelho não)", patch: amCollectionRoom, exclui: ["tintas"] },
         { id: "tintas", name: "Todas as cores (as 14 tintas; mapas, músicas e vidas ficam só os que você achou)", patch: amTintas, rom: amTintasRom, exclui: ["colecao"], padrao: true },
         // 25/12: o Meta Knight não é mais pronto nem tinta Sapphire: em qualquer aparelho, Shift troca Kirby <-> Meta Knight
         // (app.js maskFor bit 0x1000; hack sempre aplicado no amAlteracoes; troca no gancho do kirbycoop/mundo.py)
        ],
};
// Kirby & The Amazing Mirror (USA): 25/12: quem aperta Shift vira o Meta Knight e apertando de novo volta a Kirby, em
// qualquer aparelho e no multiplayer (antes era a tinta Sapphire; agora a Sapphire é só cor). Desenhos
// do próprio jogo: corpo 0x390 e espada Galaxia 0x391). Espada sacada = habilidade Master do jogo (golpes com dano;
// segurar B carrega e soltar dispara a onda); SELECT (Backspace) guarda/saca, sem soltar estrela; depois de levar
// dano ela volta. Especial segurado (tecla C / LT; parado, correndo ou no ar) = defesa com a pose de "parry" do Dark Meta Knight
// (sem dano: bit 0x8000 das flags; golpe bloqueado toca o som de parry dele). Saindo da Sapphire (ou abrindo
// o jogo sem ela), o Kirby perde a Master que o hack deu e o HUD volta ao original. Ícone de vidas com o rosto
// dele, prévia "trocar cor" da Sapphire mostrando o Meta Knight. Viajando na estrela ele vai voando com as asas (a estrela some). Na dança da vitória ele abre a capa (5 poses) e fica parado; no fim a capa fecha, vira bolinha e some. O Kirby continua rodando por baixo: o fim da
// função que anima e mostra o Kirby (0x0803F77C) desvia para o código novo no fim da ROM (0x08F40000).
// Testado: sem a Sapphire, 12.000 quadros com os mesmos botões dão o mesmo jogo que a ROM original; com ela,
// 12.000 quadros de botões aleatórios (golpes, SELECT, dano) sem travar.
// Fonte do código novo: hack-fonte/metaknight (build.py gera estes bytes). Devolve 1 se mudou a ROM.
const AM_METAKNIGHT = [
  [0x3F77C, "16f166fc01b038bc9846a146aa46f0bc", "014b1847014b18470100f4080500f408"],
  [0xA9038, "f0b557464e464546", "004b18470112f408"],
  [0x75428, "b068104a10400143a160", "004a10470113f408c046"],
  [0x75F36, "b0680e4a10400143a160", "014a1047c0468113f408"],
  [0x365A0, "802000020440002c", "004800470111f408"],
  [0x5F944, "0020a08077203080", "004800470117f408"],
  [0x3D280, "00b5031c0a1c1b06", "004b18470118f408"],
  [0x8EFF8, "e18804200843e080", "004800470119f408"],
  [0x4C6F0, "0902986b40189863", "00480047011af408"],
  [0xF40000, "", "012500e00025a8463c1c103c5620255c704909788d4200d3b6e26f49485d012800d0b1e26d49b8680843b860a422a2189068084390606a4901204855d420205a684a5219762806d077280ed078280cd00020107009e0a088022806d36248205a0221084201d0012010706048215c604e76196048235a042003405f4a525d002b2bd01a2a1ed1002919d01a2925d1d420205a192821d8002058496054201c584b00f044fb201c574b00f040fb56480078a84203d10020554b00f038fb0021012030700ae0062a02d1514b00205855002a03d13078012358403070002900d026e0d420205a192800d921e04a4a525d002a01d0062004e03078002800d017e01a2045496054201c454b00f010fb201c444b00f00cfb201c434b00f008fb42480078a84204d14148205c414b00f0fffa414a505d414b595d5855002823d0002921d13e48215c06291dd0d420205a192819d83b490120485506203a496054201c3a4b00f0e4fa201c394b00f0e0fa201c384b00f0dcfa37480078a84203d10620364b00f0d4fa3548205c354a5055354a505d002801d0013850553349485d00280ed0d420205a19280ad8a06830490843a0600020502160522e49012048555ee02d49485d00285ad000204855a0682a498843a06053e030ad0302f4f9030200000800a0ff0302bcff03021a01000003010000a4ff03021a010000a8ff03020301000061f20608f9ef06083cad0302295e0308d8ff0302d8ff03020301000061f20608f9ef060889f206083cad030203010000295e0308d0ff0302d4ff030203010000d8ff03020301000061f20608f9ef060889f206083cad0302295e030803010000a8ff0302b0ff0302b8ff030200800000acff0302acff030200800000f87f4001644940186449102200f051fa634800686349084239d1f87f4001624940186249102200f044fa614801680322114301605f480078a84228d15e4800885e49884223d15e4a1078002810d1012010705c485c49202200f02bfa5b485c49102200f026fa5b485b49062200f021fa5a485b49202200f01cfa5a485a49102200f017fa59485a49062200f012faa0688021c900084200d002e228206843554e361838683060388a3082788a7082b88ab082387f3077f87ff077b8684e498843b26840231b021a401043b06000208246d420205ab82800d900204849484aa25c1a2a01d0122a00d14649095c772804d1454a525d022a00d10521444a525d002a05d008210f2802d3132800d80921292904d1a26802231a4200d02a213c4a52192a2902d00023137006e01378022b00d1b6e1012b00d12b21b2688023db005a40b26089463348b289824202d1b27e8a4205d0b081b176ff22f27601208246301c2d4b00f0a5f900285ed149462a2903d12a4a0123535557e02b2903d1284a022353558de1ff22f276301c264b00f090f90120824648e0c046202302022ce84b084024000300000300602c00032ce84b08402400033cad03028ee400068ff10000b4ff030200fd0302e071000640fd0302e073000660fd030282390003e07100064016f408e07300068016f40882390003a016f40800ff030200400c000014f408030100000015f408bcff0302acff0302c0ff03029003000029511508c0ff0302c0ff0302295115084946242900d345e0244aa25c1a2a02d0122a00d03ee0224b5b191878904202d01a7001208246282068431e4b1b181e48405c4001326880181860308a1882708a5882b08a9882307f1877c320205cd877b0684022120290439a68984640231b021a404346104398609889104a904205d1987e884202d15046002803d09a819976ff20d8769846181c094b00f0fdf8404600f010f8301c00f00df8ede003010000dcff030200fe03020016f408910300002951150800b508490978d42252005143064a891809886022a25a914202d1044b00f0daf808bc18473cad0302400f02024d601508d420205a1a280dd01b280bd01d2809d06a2807d06b2805d0e90266480918a420001901606449485d04314a5d4855002806d0002a04d10431485d0122504048555e4868435e4909185e4adf20205c052809d15d48205c002805d15c48405d002801d00a6004e00868904201d1584808605849485d58494a5d4855002826d0002a24d1df20205c052820d15448205c00281cd15348205c002818d0d420205a182814d8a0684f49084210d1a06d022108420cd1a0688843a0600020a080d6216052d82160544848782161180860201c291c464b00f067f84648205c1a281ed14548007800281ad1d420205a192816d8002041496054201c414b00f054f8201c404b00f050f8281c3f4b00f04cf83e480078a84203d100203d4b00f044f83c49485d002830d0002048553a49b8688843b860a422a218906888439060ff20f876d07635480078a8421ed1344a107800281ad000201070324800883249884213d132483249202200f01ff831483249102200f01af831483149062200f015f8304801680122114301604046002803d0381c2d4b00f008f801b038bc9846a146aa46f0bc01bc004718470b88038002300231013af9d1704700020106e4ff0302e4020000201602025701340003010000ecff030206000700b8ff0302e0ff03020301000000010000800f000801a0f40801c0f4080301000034ad03020301000061f20608f9ef060859e503083cad0302295e0308a0ff0302000008003cad0302b4ff03028ee400068ff10000e071000600fd0302e073000640fd03028239000360fd0302402400034d601508"],
  [0xF41200, "", "30b45622825c0b4b1b789a420bd20a4b9b5c012b07d1094bc35c1a2b01d0062b01d130bc704730bcf0b557464e464546034b184730ad0302f4f903020301000041900a08"],
  [0xF41300, "", "b0680c4a104001435620305c0a4a127890420bd2094a125c012a07d18020c00001433b1c9868064a10439860a16005480047c0460524000030ad0302f4f903020000080033540708"],
  [0xF41380, "", "b0680c4a104001435620305c0a4a127890420bd2094a125c012a07d18020c000014343469868064a10439860a16005480047c0460524000030ad0302f4f9030200000800415f0708"],
  [0xF41100, "", "802000020440002c01d10c4800475620295c0b4a505c00280dd00a4a505c002809d11e205054084a1278914203d10748074b00f002f8074800471847ab650308acff0302b0ff03023cad0302a60100001d011508bb650308"],
  [0xF41700, "", "0020a0805620205c0d490978884211d20c49095c01290dd10b49095c002909d10a4902220a540120211c094b00f006f81420a08077203080064800471847c04630ad0302f4f90302bcff0302bcff030265fe06084df90508"],
  [0xF41800, "", "30b50006040e09060d0e63001948c0181949c9186a195208184b00f022f820090101a1421ad1042818d215490978884214d21449095c012910d11349095c00290cd04401114800191149102200f00af8104800191049102200f004f830bc01bc004718470b88038002300231013af9d17047c046602c000320230202f592150830ad0302f4f90302a0ff0302602c00032ce84b08202302022ce84b08"],
  [0xF41900, "", "e18804200143002b0fd0187800280cd15620185c064a1278904206d2054a105c012802d18020c0000143e1800248004730ad0302f4f9030201f00808"],
  [0xF41A00, "", "0902986b401898635620205c0b4a1278904210d20a4a105c01280cd10949a0680122104200d00849206c401858630749606c4018986306490847c04630ad0302f4f90302000000000000000000000000f9c60408"],
  [0xF41400, "", "001c001c001c001c001c000201061c09150d0a0b010124241c04131313001a130f0f0f0f131a13160d1c001300150101000000001616161e0002000000150f0b00000000000000001a00151515151515151515151515151515150f0f000b0b00000000000b0b0b19161713131815190605141414141400000000161e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e0000000000001600000000000029292929292929292929292929292929292929292929292929292929292929ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff001c001c001c001c001c000201061c09150d0a0b010124241c04000000001a0f0f0f0f0f0f1a00000d1c000f00150101000000001616161e0002000000150f0b00001617180000001a00151515151515151515151515151515150f0f000b0b00000000000b0b0b1915151617181519060516161b1b1b05060100001e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e1e0000000000001600000000000029292929292929292929292929292929292929292929292929292929292929ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff140f10100c100c140f10101414140f3810100c101010101010100f1010141410141014140814140c0c141414ffffffffffffffffffffffffffffffffffffffff000000007000707797075755877adda197688d11b7ca111a70c9111100cb11110000000077070007557d707918d86778a8216679a8886c7b8a88bc07aa88bc0000c77179002d7179707aa1777071171100371411003373120044447700777700526a6d5d7f551828007c2b7effffffff"],
  [0x4493B4, "2c274408", "0020f408"],
  [0x4493B8, "0c394408", "b020f408"],
  [0xF42000, "", "bc154408e015440804164408b416440864174408ec1744085c184408a8184408cc184408f018440814194408381944085c194408f81944081c1a4408401a4408c81a4408ec1a4408101b4408341b4408a81b4408181c4408c81c4408981d4408cc1e44087c1f44080420440878204408e82044081021440840224408642244083c23440860234408fc23440820244408fc2544082026440844264408d4264408002744086021f408d821f408fc21f408d0274408f427440818284408c828440878294408002a4408942a4408e02a4408102b4408342b4408582b44087c2b4408a02b44083c2c4408602c4408842c4408e82c4408182d4408482d44086c2d4408e02d4408942e4408a42f4408bc3044088032440878334408183444088c3444084035440814364408383644085c364408f8364408a837440808384408ac384408d0274408d0274408d0274408d0274408d0274408fc22f4082423f408d0274408feffffffba01000010000000ffffffffac990100100000000600000042000000ffffffffbc990100140000000600000043000000ffffffffd0990100100000000600000044000000ffffffffe0990100100000000600000045000000fffffffff0990100140000003c00000046000000fdffffff02000000feffffffba01000010000000fffffffff0990100140000000200000046000000fcfffffffeffffffba01000010000000fffffffff0990100140000000400000046000000ffffffffe0990100100000000400000045000000ffffffffd0990100100000000400000044000000ffffffffbc990100140000000400000043000000ffffffffac990100100000000400000042000000ffffffff9f9c01000c000000040000006f000000ffffffffab9c0100060000000400000070000000ffffffffb19c0100060000000400000071000000ffffffffab9c0100060000000300000070000000ffffffffb19c0100060000000300000071000000ffffffffb79c0100040000000400000072000000ffffffffbb9c0100060000000600000073000000fcfffffffeffffffbb01000010000000ffffffffc99c01000c0000003c00000000000000fdffffff05000000feffffffbb01000010000000ffffffffc99c01000c0000003c00000000000000fdffffff05000000"],
  [0xF41B00, "", "30b5041c0d1c1d4a00f036f8041c62688b2a0dd1eb7f043b032b27d8184a1278934223d2174ad25c012a1fd1164816e0164b9a421ad1164b2a1cd31aa02b15d20022282b02d3283b0132fae71148424311488018114bc35c122b07d11048114a506020681060a0689060141c201c291c0d4a00f001f830bd1047c046013cf40830ad0302f4f90302f9430500bb01000000fe0302a8010000e00e020203010000fa430500c4ff030211401508"],
  [0xF41C00, "", "30b5041c0d1c1d4a00f036f8041c62688b2a0dd1eb7f043b032b27d8184a1278934223d2174ad25c012a1fd1164816e0164b9a421ad1164b2a1cd31aa02b15d20022282b02d3283b0132fae71148424311488018114bc35c122b07d11048114a506020681060a0689060141c201c291c0d4a00f001f830bd1047c046013cf40830ad0302f4f90302f9430500bb01000000fe0302a8010000e00e020203010000fa430500c4ff030201541508"],
  [0xD5FDE8, "11401508", "011bf408"],
  [0xD60820, "01541508", "011cf408"],
  [0xF4300C, "", "e07f0000397f317e007c04585c7bb872f5692d29397f317e8e6d0c59082cff7f933e0000bd7b186b7356ce41292d1614ff7f1f00a5181f7f5f765f69f768ff7f"],
  [0xF4310C, "", "0038e058ff7fba7f547f887e487e207d207dad592859e558ff7fff7fff7fff7f243a6044207d207d207d007de07ca0588058207d207d207d5677997bdf6fff7f603500005f7b9c7e5b7ed779cc4c67402224777c10680640a07d2055a87eff7fa07b00009f779c7e5b7ed779cc4c67402224777c10680640ff7fff7fff7fff7f461a00005f7b9c7e5b7ed779cc4c67402224777c106806405677997bdf6fff7fe07f0000bc7f597f927eab7d0765e06d8055e034747fac7e837d80584044ff7fe07f0000007e805de0380e7f6776a048a87e487e207d8058005402480138ff7fe67f0000007e805de0380e7f6776a048a87e487e207d8058005402480138ff7fe07f00005f7b9c7e5b7ed779cc4c67402224777c10680640547fa87e0a7eff7f461a0000bc7f597f927eab7d0765e06d8055e034747fac7e837d80584044ff7fb33a00005f7b9c7e5b7ed779cc4c67402224777c106806405677997bdf6fff7fe07f0000bc7f597f927eab7d0765a36d2051a030747fb07ec875857d4044ff7fe07f00005f7b9c7e5b7ed779cc4c67402224777c10680640ff7fff7fff7fff7fe67f0000005801500144325a8c59687e207d604440307b6fd65a3146c630ff7fe67f0000887e076aa048bd7f397fd57a0e7eac7dc640d97e377e127ec361ff7f06420000887e076aa048bd7f397fd57a0e7eac7dc640d97e377e127ec361ff7fe67f0000887e076aa048bd7f397fd57a0e7eac7da75cd97e377e127ec361ff7fa05600005f7b9c7e5b7ed779cc4c67402224777c10680640ff7fff7fff7fff7fe07f0000187b946a315ace4d6b3da5280071a04cc579cc4c8658107e017cff7fa05600005f7b9c7e5b7ed779cc4c67402224777c10680640205520552055ff7fe67f00005f7b9c7e5b7ed779cc4c67402224777c10680640ff7fff7fff7fff7fe67f00008f7ec77d2279c2540658044c033800243b7f5662714dc8302a59ff7fe07f00008f7ec77d2279c2540658044c033800243b7f5662714dc830857dff7fe67f00008f7ec77d2279c2540658044c033800243b7f5662714dc830857dff7fe07f0000207de268a450337b67762731987ff07a6876c06d805d2049a038ff7fe07f0000207de268a450337b67762731987ff07a6876c06d805d2049a038ff7fe17f0000207de268a450337b67762731987ff07a6876c06d805d2049a038ff7f6f3500005f7b9c7e5b7ed779cc4c67402224777c10680640c06df07a814cff7f461a0000207de268a450887e076aa0488c7280610c5a404d003dba7f013034776f350000207de268a450887e076aa048f07ac06d9066805d2049ba7f0130ff7f461a0000207de268a450887e076aa048286a80610c5a2049e038ba7f0130ad72461a0000207de268a450887e076aa048e46580610c5a2049e034ba7f0130266e461a0000207de268a450887e076aa048806180610c5a2045c02cba7f0130c06de07f0000547f887e086e81380658254c244023309c7ed779cc4ce06d217dff7fe67f0000547f887e086e81380658254c244023309c7ed779cc4ce06d217dff7f405600005f7b9c7e5b7ed779cc4c67402224777c10680640547f887e407dff7f40560000547f887e086e81380658044c023801288e59ca580658e06d217dff7fe07f0000887e6075c659296ac56560592049c0306a355a7fb67e117e8e7dff7f461a00005f7b9c7e5b7ed779cc4c67402224777c10680640bd7f5b7ff87eff7fe07f0000207da07c8524c87e607d6038767f527fc87e807de07c20580044ff7fe07f221ca87e887e487e207d6058024c01400e7f6776a048000000000000ff7fe67f0544747f527f517fc87e687e607d007d977f6776a048000000000000ff7fe07f0124607da05820580258025001440134887e6776a048000000000000a87ee07f221c207da07c407c0e7f6776a048a87e887e487e207d6058024c0140ff7fe07f00009f779c7e5b7ed779cc4c67402224777c106806402048d375017cff7fe07f00009f779c7e5b7ed779cc4c67402224777c106806402048d375017cff7fa07b00005f7b9c7e5b7ed779cc4c67402224777c106806402048d375017cff7fe07f00005f7b9c7e5b7ed779cc4c67402224777c106806402048d375017cff7f407300003773e17c20487d67716a2649a324c06d2049805d887eff7fff7fff7fe07f00003773e17c20487d67716a2649a324c06d2049805d887eff7fff7fff7fa05600005f7b9c7e986ad779cc4c67402224487e207d6050004006581042ff7f605600005f7b9c7e1863d779cc4c67402224487e207d6050004006581042ff7fe07f0000787ff07e487e60695c7bb772f369c824547fa87ea77626664551ff7fe07f00005677887e496a086e8138c3240658054c043c5051d479ee6c0964ff7fe07f0000297e617d2171e05880386024105aba7f3773915e777c887eff7fff7fe07f00005f7b9c7e5b7ed779cc4c67402224777c10680640284da97d917eff7f40730000297e617d2171e05880386024105aba7f3773915e777c887eff7fff7fe07f00009f779c7e5b7ed779cc4c67402224777c1068064000342a550258ff7f867f00009f779c7e5b7ed779cc4c67402224777c1068064000342a550258ff7fe07fa07dbc7f597f927eab7d0765e06d8055e034747fac7e837d80584044ff7f867f0000bc7f597f927eab7d0765e06d8055e034747fac7e837d80584044ff7f002200005f7b9c7e5b7ed779cc4c67402224777c106806405677997bdf6fff7f00220000ff7f1873104e8c3d987feb7e6876425941282958827d4a3500000000461a000010428c312925a87ea6594445317f8059ff7f5a7ad77903582224747f2449000010428c312925a87ea6594445317f8059ff7f5a7a0358817da07da07de67f00005f7b9c7e5b7ed779cc4c67402224777c10680640a87e887e487eff7fe67f00005f7b9c7e5b7ed779cc4c67402224777c10680640a87e887e487eff7f932e00005f7b9c7e5b7ed779cc4c67402224777c10680640a87e887e487eff7f932e00009f7ffd7ed775c54ca03c4f51576a1c7f887ea87e807d856d005dff7fc05100005f7b9c7e5b7ed779cc4c67402224157c106806404071987f887eff7fe07f00005f7b9c7e5b7ed779cc4c67402224777c106806404071987f887eff7fe07f00005f7b9c7e5b7ed779cc4c67402224157c106806404071987f887eff7fe07fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fe07fff7fb67c567c157c1174b67cda7d335a0f58987c5b7eff7fff7fff7fc858461aff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7fff7f00020000987f307f8c7e827dc43c0258024c013c747fac7e837d80584044ff7fa04600005f7b9c7e5b7ed779cc4c67402224777c10680640d07e607dca7dff7fe07f0000bc7f377f927eab7d0765a36d2051a030747fb07ec875857d4044ff7fe07f0000bc7f377f927eab7d07658379e06c8050747fb07ec875857d4044ff7fe07f0000bc7f377f927eab7d0765a36d2051a030747fb07ec875857d4044ff7f003e00005f7b9c7e5b7ed779cc4c67402224777c106806405677997bdf6fff7f867f00009f779c7e5b7ed779cc4c67402224777c106806405677997bdf6fff7f713200005f7b9c7e5b7ed779cc4c67402224777c106806400e7e2b7e797fff7fe07f0000bc7fd77e947eab7d0765b772f369c824547f5a7f947e517a4551ff7fe67f00005f7b9c7e5b7ed779cc4c67402224777c106806405677997bdf6fff7f"],
  [0xF43C00, "", "70b5041ccb7f072b26d803221340134a1278934220d2124ad25c002a1cd1114a5343114ad25c072a16d162680f4d291c28880f4eb0420fd0904201d00235f7e7681a40080b4940180b4a506020681060a0689060101c70bd201c70bd30ad0302f4f90302a8010000bf0f02027c3cf408ffff000001440500c4ff0302130014001e001f0022002300270028002e003000360039003b003c004100420043004600480049004c004d004e004f005300540056005700580059005a005b005c005f00600061006200650068006b006c006d006e006f0071007200730075007600770078007b008b008d008f009000910095009600970098009b009c009d009e00a100a200a500a600a700a800aa00ab00ac00ad00b000b700b800b900ba00bb00bd00bf00c000a001ffff"],
  // tinta preta (cor 5) = as 16 cores do Shadow Kirby do próprio jogo (paleta 417); a original tinha pés e bochechas
  // laranja. A segunda linha é o UFO dessa tinta (o mesmo laranja)
  [0x4BB22C, "e07f00001042ce398c314a290821e71ca5147f06ff0159015c4b9d5bdf6fff7f", "e07f00001042ef3dad356b2d2925e71ca5142925c618841039675a6b9c73f75e"],
  [0x4BC0FE, "7f06ff0159017400", "2925c61884104208"],
  [0x34BBC8, "ff01", "2925"],   // pés do ícone de vidas dessa tinta (tabela 0x0834BB20, 16 cores por tinta)
  // tinta preta: a coroa do Burning de enfeite, sem a habilidade (hack-fonte/metaknight/coroa.py)
  [0x3FA46, "6546e0352978081c0028", "01490847c0460141f408"],
  [0x34C5D0, "4a004a00", "57015701"],
  [0xF44100, "", "62460023df20105c052815d15620105c4449085c00280fd15620105c4249085c002803d120883438012805d8282390688021084200d02923e02013540020002b53d03a49282b00d039492088800009180b888d78002b47d05620105c3549085c002800d10435344800683449084205d0b0893349401a2f280ed835e05620105c043040012f49091848892f4a904203d1488b2e4a904227d062461cb58ab06c465620105c0430e0770620000620600020206160610a20a076ff20e076102020772348a08108200004a060201c214b00f028f8e07f000110211f4b00f022f80ab01cbc01bc86469446281cb381051c62465620105cc00219490918002b0dd020881a2808d01b2806d01d2804d06a2802d06b2800d001e0c031c0313160281c104908471847f4f90302ecff03020043f408e445f408ecff030240240003000002004101000020230202ff7f000091700000570100002951150881d203080002010689fa0308"],
  [0xF442CC, "", "e07f0000a07ea07da520ff7ff66e6b45ff7fbf7f5d7f7b7e567d91702a50ff7f"],
  [0xF44300, "", "570100005701010057010200570103005701040057010500570106005701070057010800570109006d0100005a0100005a01010054010000540101004a0100004a0101004a0102004a0103004a0104004a0105004a0106005d0100005d0101005d0102005101000057010b0057010c0057010c0057010d0057010e0057010f0047010000470101004701020047010200570137005701100057011100570100004a0102005701010041010000570112000000000057011300570114005a0101004d0100004d0101004d0102004d010300570132005701310000000000570115000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000006701000067010100670102006701030067010400670105006701060067010700670108006701090067010a0067010b0067010c0067010d0067010e0067010f00690100006901000070010000000000000000000070010000700100006c0100006c0101006c0102000000000000000000000000005701160000000000000000005701170057011800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000057011900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000057011a005701010057011b005701030057011c005701050057011d005701070057011e005701090057011f00570122005701230054010000540101005701250057012600570127005701280057012800570128004a0106005d0100005d0101005d0102005701240057010b0057010c0057010c0057010d0057010e0057010f0047010000470101004701020047010200440101005701100057011100570128004a01020057012900410100005701120000000000570113005701140057012300570120005701200057012000570121000000000000000000000000005701150000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000057012a0057012a0057012b0057012a0057012a0057012a0057012a0057012b0057012b0057012b0057012a0057012c0057012a0057012a0057012d0057012e00690100006901000070010000000000000000000070010000700100006c0100006c0101006c01020000000000000000000000000057011600000000000000000057011700570118000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000570119000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000c4ea3f08e8ea3f080ceb3f0830eb3f0854eb3f0878eb3f089ceb3f08c0eb3f08e4eb3f0808ec3f08d049f408f449f408344af4086c4af408904af408e84af408504bf408ac4bf408084cf408404cf408904df408044ef408404ff4088c4ff408c44ff408fc4ff4083850f4085c50f4088050f408a450f408c850f408ec50f4081851f4083c51f4086051f408fc51f4082052f408bc52f408e852f4081c53f4084853f4088453f408a853f408cc53f408f053f4081454f4083854f4085c54f408b454f4089856f408d056f4087c57f4089c57f408c857f4080058f4087c58f408b458f4085859f4088459f4089c59f408c859f408f459f408205af408385af408645af4087c5af408feffffff8f44050010000000ffffffff614f0000040000000400000000000000fcfffffffeffffff8f44050010000000ffffffff614f0000040000000400000009000000020000000a000000ffffffff6644050004000000020000000b000000fcfffffffeffffff8f44050010000000ffffffff6a44050004000000030000000c000000ffffffff6e44050004000000030000000d000000fcfffffffeffffff8f44050010000000ffffffff614f0000040000000200000009000000fcfffffffeffffff8f44050010000000ffffffff6644050004000000020000000e000000ffffffff614f000004000000020000000f000000020000001000000002000000100000000200000011000000020000000f000000fcfffffffeffffff8f44050010000000ffffffff614f0000040000000200000009000000020000000a000000ffffffff66440500040000000200000012000000ffffffff6a440500040000000200000013000000ffffffff6e440500040000000200000014000000fcfffffffeffffff8f44050010000000ffffffff614f00000400000002000000150000000200000016000000040000001700000002000000180000000200000019000000020000001800000008000000190000000200000015000000fcfffffffeffffff8f44050010000000ffffffff614f000004000000010000001a000000010000001b000000ffffffff6a440500040000000b0000001c000000ffffffff614f000004000000010000001d000000010000001e000000fcfffffffeffffff8f44050010000000ffffffff6a440500040000000600000013000000ffffffff66440500040000000200000012000000fcfffffffeffffff8f44050010000000ffffffff6d4f000009000000020000001f000000ffffffff764f00000c0000000200000020000000ffffffff824f00000c0000000200000021000000ffffffff8e4f00000c0000000200000022000000ffffffff9a4f00000c0000000200000023000000ffffffffa64f00000c0000000200000024000000ffffffffb24f00000c0000000200000025000000ffffffffbe4f00000c0000000200000026000000ffffffff6d4f0000090000000200000027000000ffffffff764f00000c0000000200000028000000ffffffff824f00000c0000000200000029000000ffffffff8e4f00000c000000020000002a000000ffffffff9a4f00000c000000020000002b000000ffffffffa64f00000c000000020000002c000000ffffffffb24f00000c000000020000002d000000ffffffffbe4f00000c000000020000002e000000fcfffffffeffffff8f44050010000000ffffffffca4f000009000000020000002f000000ffffffffd34f0000090000000200000030000000ffffffffdc4f0000090000000200000031000000ffffffffe54f0000090000000200000032000000ffffffffdc4f0000090000000200000031000000fcfffffffeffffff8f44050010000000ffffffffa1520000040000000100000033000000ffffffffa5520000040000000100000034000000ffffffffa9520000040000000100000035000000ffffffffa5520000040000000100000034000000ffffffffad520000040000000100000036000000ffffffffb1520000040000000100000037000000ffffffffad520000040000000100000036000000ffffffffa1520000040000000100000033000000ffffffffa5520000040000000100000034000000ffffffffa9520000040000000100000035000000ffffffffa5520000040000000100000034000000ffffffffa1520000040000000100000033000000ffffffffad520000040000000100000036000000ffffffffb1520000040000000100000037000000ffffffffad520000040000000100000036000000fcfffffffeffffff8f44050010000000ffffffff614f000004000000020000000a000000020000000a000000020000003800000002000000390000000200000039000000020000003a000000fcfffffffeffffff8f44050010000000ffffffff6a44050004000000030000001c000000ffffffff6e44050004000000030000003b000000fcfffffffeffffff8f44050010000000ffffffff6a44050004000000030000001c000000ffffffff6e44050004000000030000003b000000fcfffffffeffffff8f44050010000000ffffffff614f000004000000040000001900000008000000170000000400000015000000080000003c000000fcfffffffeffffff8f44050010000000ffffffff614f000004000000010000003d000000fcfffffffeffffff8f44050010000000ffffffff614f000004000000010000003e000000fcfffffffeffffff8f44050010000000ffffffff614f000004000000010000003f000000fcfffffffeffffff8f44050010000000ffffffff614f000004000000010000001e000000fcfffffffeffffff8f44050010000000ffffffff614f0000040000000100000040000000fcfffffffeffffff8f44050010000000ffffffff614f00000400000004000000410000000400000041000000fcfffffffeffffff8f44050010000000ffffffffc14e0000040000000100000042000000fcfffffffeffffff8f44050010000000ffffffff614f000004000000010000001e000000fcfffffffeffffff8f44050010000000ffffffff614f0000040000000200000043000000030000004400000002000000450000000200000046000000030000003a0000000500000047000000030000003a000000020000000f00000002000000460000000300000045000000020000004400000002000000440000000300000043000000050000004300000003000000430000000200000044000000fcfffffffeffffff8f44050010000000ffffffff614f0000040000000100000010000000fcfffffffeffffff8f44050010000000ffffffff614f0000040000000200000043000000020000004400000002000000450000000200000046000000020000003a0000000200000047000000020000003a000000020000000f00000002000000460000000200000045000000020000004400000002000000440000000200000043000000020000004300000002000000430000000200000044000000fcfffffffeffffff8f44050010000000ffffffff614f0000040000000200000048000000010000001a000000fcfffffffeffffff8f44050010000000ffffffff614f0000040000000200000048000000020000001a000000020000000f000000fcfffffffeffffff8f44050010000000ffffffff614f00000400000004000000100000000400000010000000fcfffffffeffffff8f44050010000000ffffffff7f510000040000000200000049000000020000004a0000000200000049000000020000004b000000fcfffffffeffffff8f44050010000000ffffffff614f000004000000010000004c000000fcfffffffeffffff8f44050010000000ffffffff7f51000004000000020000004b000000fcfffffffeffffff8f44050010000000ffffffff7f51000004000000020000004b000000fcfffffffeffffff8f44050010000000ffffffff7f510000040000000200000049000000fcfffffffeffffff8f44050010000000ffffffff7f510000040000000200000049000000fcfffffffeffffff8f44050010000000ffffffff7f510000040000000200000049000000fcffffffffffffff72440500100000000200000050000000010000004f000000020000004e000000010000004d000000030000004d000000030000004d000000030000004d000000030000004d0000003c0000004d000000fcffffffffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000ffffffff92440500100000000300000051000000ffffffffa2440500100000000300000051000000fcfffffffeffffff8f44050010000000ffffffffb2440500100000000200000058000000ffffffffc2440500100000000400000059000000fcfffffffeffffff8f44050010000000ffffffffd244050010000000020000005a0000000100000059000000ffffffffe24405001000000002000000580000000100000057000000fffffffff2440500100000000300000057000000ffffffff02450500100000000300000057000000fffffffff2440500100000000300000057000000ffffffff02450500100000000300000057000000ffffffff12450500100000003c00000057000000fcffffffffffffff8244050010000000020000004e000000040000004f000000fcffffffffffffff2245050010000000040000005b000000ffffffff3245050010000000040000005b000000fcfffffffeffffff8f44050010000000ffffffff52450500100000000200000058000000ffffffff42450500100000000400000059000000fcfffffffeffffff8f44050010000000ffffffff6245050010000000020000005a0000000100000059000000ffffffff724505001000000002000000580000000100000057000000ffffffff824505001000000003000000570000000300000057000000030000005700000003000000570000003c00000057000000fcfffffffeffffff8f44050010000000ffffffff034f000006000000040000005c000000ffffffff474f000004000000040000005d000000fcffffffffffffff564705000c0000000d0000005e000000ffffffff624705000c0000000b0000005f000000ffffffff6e4705000c0000000900000060000000ffffffff7a4705000c0000000b00000061000000ffffffff864705000c0000000d00000062000000ffffffff924705000c0000000b00000063000000ffffffff9e4705000c0000000900000064000000ffffffffaa4705000c0000000b00000065000000fcffffffffffffffb64705000c0000000900000066000000ffffffffc24705000c000000fa00000067000000fcffffffffffffffce4705000c000000fa00000068000000fcffffffffffffffda4705000c0000000a00000069000000ffffffffe64705000c000000fa0000006a000000fcfffffffffffffff24705000c000000090000006b000000ffffffffe64705000c000000fa0000006a000000fcfffffffffffffffe4705000c0000000a0000006c000000ffffffff0a4805000c000000fa0000006d000000fcffffffffffffff164805000c000000fa0000006e000000fcffffffffffffff224805000c0000000c0000006f000000ffffffff2e4805000c0000000e00000070000000fcffffffffffffff3a4805000c000000fa00000071000000fcffffffffffffff46480500040000000400000072000000ffffffff4a480500040000000400000073000000ffffffff4e480500040000000400000074000000fcffffff000001001000100008000f00010001001000100008000900020001001000100009000e00030001001000100009000800040001001000100007000e00050001001000100007000800060001001000100009000d00070001001000100008000800080001001000100007000d00090001001000100008000f000a0001001000100008000e000b00010010001000090013000c00010010001000090015000d00010010001000090015000e00010010001000090015000f0001001000100006001200100001001000100006001100110001001000100007001300120001001000100009001600130001001000100009001800140001001000100009001a00150001001000100008000c00160001001000100009000800170001001000100008000900180001001000100008001400190001001000100008000b001a00010010001000060014001b00010010001000050015001c00010010001000090017001d00010010001000080012001e00010010001000080011001f000400180018000800170023000200200018000a00160025000200200018000d00160027000200200018000c001200294002001800200010001b002b400200180020000f001b002d4002001800200010001b002f400200180020000f001b003140040018001800100017003540020020001800160016003740020020001800130016003940020020001800140012003b0002001800200008001b003d0002001800200009001b003f0002001800200008001b00410002001800200009001b0043000400180018000a00170047000400180018000b0017004b000400180018000b0017004f000400180018000b00180053000100100010000c000c00540001001000100010000b0055400100100010001100080056800100100010000b00000057c00100100010000800ffff58000100100010000a0013005900010010001000080013005a00010010001000060013005b00010010001000090018005c0001001000100008000d005d00010010001000070012005e00010010001000070011005f000100100010000d00110060000100100010000e00110061000100100010000a00150062000100100010000800140063000100100010000400120064000100100010000400110065000100100010000400100066000100100010000500110067000100100010000700140068000100100010000500130069000100100010000c0012006a000100100010000d0013006b000100100010000b0013006c0001001000100006000e006d000100200020000d0013006e000100200020000e0013006f000100200020000f00130070000100200020001000130071000100100008000800040072000100080010000400080073000100100010000800080074000100100008000800040075000100080010000400080076000100100010000800080077000100200020000800180078000100200020000900180079000100200020000a0018007a000100200020000b0018007b00010020002000100012007c000200180010000d0017007e0001001000100009000f007f000200200018000f000b0081000200200018000f00090083000200200018000e00080085000200200018000d00070087000200200018000c00080089000200200018000e0008008b000200200018000f0008008d000200200018000f000a008f000200200018000d00090091000200200018000d00090093000200200018000d00090095000200200018000f000b00970002002000180010000d0099000200200018000b000e009b000200200018000e000b009d000200200018000c000c009f000200200018000e000700a1000200200018000d000e00a3000200200018000a000f00a5000200200018000b000e00a70001001000100008000800a80001001000100008000800a90001001000100008000800000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000104000000400008010000600100010000800004000800000104000400800004000800000104000400800004000800000104000400800008000800000008010400800008000800000008010400800008000800000008010400800008000800000008010400800000000400000104000000400008010000600100010000800004000800000104000400800004000800000104000400800004000800000104000400800008000800000008010400800008000800000008010400800008000800000008010400800008000800000008010400800000000400000104000000400008010000600100010000800000000400000104000000400008010000600100010000800000000400000104000000400008010000600100010000800000000400000104000000400008010000600100010000800000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000400000000000800000000000800000000000800000000000800000004000000000008000000200000000400400004000000800008000000a00000000400c00000000800000000000800000000000800000000000800000000000800000000000400000008010000400000000400000004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800004000800000104000400800000000400000000000400000000000400000"],
  [0xF4B800, "", "00030303030303030303030303010000030303030303030303030303000000000000010101010101000000000000000000000000030303030303030303030303030303030303030300000303030303030100000000000000000001000001000000000000000000010101010101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002020202020202020000000000000000"],
  [0xF4A800, "", "f0b5041c0d1c8921605c002830d16449485d0122504048556900401801308921605400f0a5f80020391c202208600431013afbd1a0680121084040007872a068042109020843a06000f030f93a1c1432397800290ed010780132013901231842f7d14008226f916899430143916001e000f07ef8387a013038723c2805d9a068102109020843a06060e0b878002800d15ce0ba881202206c121afb881b02606c1b1a40495018490088423ad848081818884236d87878013078703978884202d200f082f8e5e7b878032813d0012809d1f8780130f870042804d200f0e7f8b8780028d6d10020b870787a00f046f8c202cb0216e00020b8702b4868432b4940182b49425cf868b030006801790020294b00f02df801210160a06827490843a06014e02648824200dd021c4042824200da021c2348834200dd031c4042834200da031c502022525b4252202352387a0721084080002c30c019216c090a0180616c090a418000f0ccfaf0bc01bc004718470138c001134f3f1870470021002806d0012806d0022808d000200121704701207047002001214942704701204042704700cc03020004000068060000303502025e0600008928000800080400000800000008000000c8030270b57e783a1c1432905d7872041c013639788e4222d2935d181c6040012108421cd001363978b878022801d38e4215d208b4181cfff7bdffba7a8018fa7a891800f02ff808bc002808d17b7210b4181c00f01cf810bc787801307870201c00f015f8b87a00010830b880f87a00010830f880b878012806d1787801303978884201d33869786070bc01bc004700b5fff790ffba7a1218ba72fa7a5218fa7201bc00470a4a6a430a4bd218131cbc331b881b0959430918074bd25c074b5a43074bd218515c064b585c7047c04668060000303502025e0600009e070000d04e020200b8f408f0b54046494652465b460fb48cb0069407950897002038707870b870002101390091019102911421f878002800d0052103915d495d4a00230024002539c1013afcd1079d5a4e6e435a483618301cbc30018809098946428812094a4392465648365c564870435649401880463602554836180027b8003458002c00d1aee08220205c089928310978002926d0362823d0522821d8022901d037281dd8217801291ad1a168484a114216d16023069ad25ae15a914210d1454a6a4345495218216c5369c91a0912f02906d2616c9369c91a0912a02900d200e051e0712815d1b420205c0221084200d049e0606c0012083800f049f808d27e2119544946401a03d47e2119540898c46039e00628fcd03028fad03528f8d0522804d88021615e002913dc2ce079281bd07d2819d07e2817d0882815d0892813d06d2801d08628e3d178216158234a914219d1e16d04221202089b28331b78022b00d1920011420ed13d2160563f21615640184010616c0912401800f008f802d280213943195401371f2f2bd876e700110ad449464843226c12138a4204d280180f4b514688427047002000287047c04600b003027a00000068060000303502025e0600009e070000d04e0202502f02020012000068060000303502028199110800b00302069c606c0012fff7d0ff00d3f1e0089f216c090bb972626c120bfa7201324d466a430492521905921c1c09040143225c802a06d300f0f6f8386978600120b870d7e005222254434e3160301c0430834641480990787a0a905e4500d392e020ce280e0399884200d38ce0002701233b4004d10a9bdb190320034000e03b1c2904090c2a02120e002b08d0012b0bd0022b0dd04846091851450dd20de0013101324a4508d208e04846091a04d404e00139013a00d400e047e0605c00280ad080284ed27e28f7d10133635402980028f2da029139e04046405c02b42049085c02bc00280fd10133635412041143280e0130000601435846099a904225d201600430834621e0022804d1089828300078002802d07f20605417e00133635400220498814207d30598814204d2019800280bda019109e00098002806da0091280e0430039a904200d203900137042f00d28de782e7c04600b80302a0c7030200b8f408021c02b44046405c3f49085c02bc0128ead00133635402b4099f00f053f802bc01230de0089f02230099002908da03230299002904da02230199002900da28e0bb700e1c0025605c052803d0013500f029f8f8e7311c2e1c032b00d1013e3e70002d09d0013d605c01383a1c14325055013000f017f8f3e7069c079d002e02d0fff7aefd05e0206c000ab880606c000af8800cb00fbc8046894692469b46f0bc01bc0047012806d0022806d0032807d04a46891a7047013970474a46891870470131704730b5d206520e40460f49401a00240f49002802d0401a0134fae72402a4180c482458206c001238823d2160563f21615640184010616c091240187882fc6030bc01bc004700b8f408d04e02029e070000502f0202f0b58db00c9750480578504969435048405a6021615a884200d039e04d4868434d4940184d4ac16809120023d356c91a0a91016909120123d356c91a0b91201c103000a96cc86cc16cc86cc10cc80cc13e7a351c063d022d00da0225b54217d8281c00f019f8021c0b1c0cb4281c013800f012f80cbc30b4141a5d1a80184010c918491000f010f830bc0c9f0135e5e70db0f0bc01bc00470721084080002c30c11908884988704700b5029fb74201d1101c191c019a126f536c1b12cb1a0c33182b05d8136c1b12c31a15332a2b39d90d9a801a0e9a891a03ab188259820020844200da0420002d00da0830211c294328d0002c00da6442002d00da6d42022269008c4200dd002261008d4200dd0122b74201d1033207e0022a05d0012038408000002a00d14000000299680c242402a143014399600a4880185860181c094bfff795fc01bc00473cad0302a8010000400f0202680600003035020218ad0302510000004d601508022100e00121f0b50b1c8cb0041c5621655c00af0020391c0c2208600431013afbd128217b54a0680121084040007872fff708fd0020b978012910d1f8682821795c02290bd0016c226c0123914206d002dba168994301e0a1681943a1600cb0f0bc02bc0847c046"],
  [0x25648, "4d540208", "21a2f408"],
  [0xF4A000, "", "30b5041ca588a06d0221084200d08ae01a2d00d387e0002050216052102d01d2522160525620205c454948434549091845480860454848603520062d00d33420d42160520135a580072d00d074e0002001b45620205c3e49085c002809d1201c3c4b00f06cf802bc01b4002801d101bc62e0201c384b00f062f83848007801388000374940180068c188408a1022104201d1032001e0890002200006451804bc2878022800d047e004b4286fa04201d004bc41e06420632168542a48a866291c78310020c860284808602848486028488860a86804210843a8602648a883291c203130208872ff20c8725620205c0430c87304bc002a00d11ee0106c2864a864506c6864e8640020286501208a216854a8684000400818490843a8601748184b00f00df808e0a0686021164b084200d0154b201c00f003f830bc01bc00471847e40200006016020257012f0057013300ecff03026db0f408e1bc07087c2e0003602500030704002051a2f408b5a1f4088da1f4085701000000050000fe0100001d01150875fe0308a94e04088821415c00290dd1011c5731097889000d4a891809680d4a114203d181680c4a114381600020704781688822825c002a02d1084a114204d1074a9143816000207047064b1847c046b8882d0840100000000804000000040000000c00d94b0808301c63300078642805d0101c802464012040044b18470448044b104200d1044b1847c046f57003084010000049710308db72030801b5016c090b426c120b56300078064b00f0bff80106090e01bc04bc9646f22901d1024b18477047e52300084d5402088a21425c002a0ad001324254052a04d38168102212021143816000207047f0b582b0041c5621655c0026291c4e4b00f098f88821605c002801d0013860544b4868434b49405c4b490918009140014a4a121801920f78bf00002f00d140e0043f019ad2191368002bf6d08220185c792808d07d2806d07e2804d0882802d0892800d0e9e7186c216c401a00123e21595c1031401849008842ded8586c616c401a00123f21595c0831401849008842d3d89868802149010843986000990878013808708000019909180868106000200860022088216054186c596c00f0c7f8bbe7206c000b616c090b00900191009801990139042200f065f800980199013900f047f8002805d1009801990239042200f058f8009801990131042200f052f800980199013100f034f8002805d1009801990231042200f045f8002e0dd00f4800780f4948430f49405a6021615a884203d10d480e4b00f005f8002002b0f0bc02bc084718473847c04601a8f408680600008e3b0202402f0202c02e02023cad0302a8010000400f0202fe0100001d01150800b5404a6a43404b9b181a88120990420cd25a881209914208d20a1c011c281c3a4bfff7d6ff0006000e00e0ff2002bc084780b507063f0e09060b0c1f4312041743090e3806000efff7dafff72800d041e03906090e3a04120e281c2c4bfff7b8ff011c281c002280b42a4f0023fff7b1ff80bc3806000b3904090e0903802212018018891800f029f83a0c23d03806000e3904090e3a0c013a0130fff7c9ff3806000e3904090e3a0c013a0138fff7c0ff3806000e3904090e3a0c013a0131fff7b7ff3806000e3904090e3a0c013a0139fff7aeff80bc02bc08470136082e0ed883b5201c00210b4a00230b4ffff771ff86bc002801d04163826302bc08477047c04668060000ec350202e5230008ad250008091400088d02000031ae080880320198010609161088002905dd009b6033db78642b00d1081c401a1080014b1847c046f7ae0908"],
  [0x370EC, "101c802464012040", "00480047eda1f408"],
  // tinta preta sem habilidade: Especial (tecla C / LT) aponta o dedo e solta um raio que derrota com um toque (hack-fonte/metaknight/aponta.py)
  [0x9AEE8, "8032019801060916", "0049084701a5f408"],
  [0xF47A0C, "", "000000000000000000000000000000000000001000010010101500d11055d1bc000000000000000000000000010000001e000000ed011000dc1e5101b8dc5115106515bd516556d1516657157111776771011011110000100000000000000000b81d6515db5166151155671666771717171110171100001100000000000000000000000000001001000000e1000000d1000000d1000110de101510cd1055d1bc0000000000000000010000001e000000ed010000dc011000cb1d5101b8dc5115106515bd516556d1516657157111776771011011110000100000000000000000b81d6515db516615115567166677171717111017110000110000000000000000000000000000001000000010000000e1000010de000110cd101510cd1055d1bc00000000000000001e000000ed010000dc010000db011000cb1e5101b8dc5115106515bd516556d1516657157111776771011011110000100000000000000000b81d6515db516615115567166677171717111017110000110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000001100000051000010310000000000000000001111111171661761353353343333333333677333338ff30000000000000000000000001100000016010000431800003515000038730100000000000000000000000000000000000000000000000000000000000000000000001135000061430010383300103333001035540010575500001168000010aa33331763333316533399153333333333343333634533333355343333565545443163010031431111913433143343331433434414336316113375180055b6010000000000000000000000000000000000000000000000000000000000000000000000919200109b990010abaa000011110000000000000000000000000000000099565555996a5565aaba11bb111100110000000000000000000000000000000075991900ab998901abaa8b0111111100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000011000010310000000000000000000000000011111111716617613533533433333333338ff30000000000000000000000000000000011000000160100004318000038730100000000000000000000000000000000000000000000000000000000000000000000001135000061430010383300103333001035540010575500001168000010aa33331763333316533399153333333333343333634533333355343333565545443163010031431111913433143343331433434414336316113375180055b6010000000000000000000000000000000000000000000000000000000000000000000000919200109b990010abaa000011110000000000000000000000000000000099565555996a5565aaba11bb111100110000000000000000000000000000000075991900ab998901abaa8b011111110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000e00e0000c0ecee0080c8cc0080888800c0cc8800e0eecc000000ee000000000000000000000000eeee0e00cccc0c00888808008c8c0800cece0c00e0e00e00000000000000000000000000ce88ec00ce88ec00e08cec00e08cc80ee08cc80e00cec80e00ce88ec00cec80e00ce88ec00ce88ec00000000000000000000000000000000000000000000ec000080c80e008c88ec00ce88c800e08c880000ce8800000000000000000000000000000000000000000e000000ec000000c80e00000000e08c000000ce000000e0000000000000000000000000000000000000000088ec000088c80e008c88ec00ce88c800e08c080000ce000000000000000000000000ee0e0000ceec0000cecc0000ce880000ce880000cecc0000ceec0000ee0e000000000e000000ec0e0000ccec0e00ccec0e00ec0e00000e0000000000000000000000000000000000000000000000eeeeeeeececcccecce8cc8ece08cc80ee0cccc0e00ceec0000ceec0000e00e0000e00e000000000000000000000000000000000000000000000000e0000000ee0000e0ce0000eecc00e0ce8c00eecc88e0000000ee000000ce0e0000cc0e0000cc0e0000c80e0000c8ec000088ec0000e0ce8c88eecccc8c00eeeecc000000ee0000000000000000000000000000000088ec000088ec0000cccc0e00eecc0e0000ee0e00000000000000000000000000000000ee00e0eecc00c0cc880080888800c0cccc00e0eeee00000000000000000e000000ec000000c8ee0e0088cc0c00cc880800eecc0c0000ee0e0000000000000000000000000000000000e08cec00e08cec00e08cec00ce88ec00ce88ec00ce88ec00e08cec0000cec80e00cec80e00cec80e00000000000000000000000000000000000000000000ec000080cc0e00ccc8ec00ce8ccc00e0ccc80000ce8c00000000000000000000000000000000000000000e000000ec000000cc0e00000000e0cc000000ce000000e00000000000000000000000000000000000000000c8ec00008ccc0e00ccc8ec00ce8ccc00e0cc080000ce000000000000000000000000ee0e0000ceec0000cecc0000ce880000ce880000cecc0000ceec0000ee0e000000000e000000ec0e0000ccec0e00ccec0e00ec0e00000e0000000000000000000000000000000000000000000000eeeeeeeececcccecce8cc8ece08cc80ee0cccc0e00ceec0000ceec0000e00e0000e00e000000000000000000000000000000000000000000000000e0000000ee0000e0ce0000eecc00e0ce8c00eecc88e0000000ee000000ce0e0000cc0e0000cc0e0000c80e0000c8ec000088ec0000e0ce8c88eecccc8c00eeeecc000000ee0000000000000000000000000000000088ec000088ec0000cccc0e00eecc0e0000ee0e0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000101000001111000000000000000000000000000000000000000011000000ed111000dd1d110100000000000000000000000000000000000000000000000000110100108815000000000000000000000000000000000000000000000000000000000000000000001061e100105fd6001075d5107159e671567601517601007101000000000000bcec6101dbdd5f07dbda7511bcec5681de0e6781000010810000008100000061108816001088161181888888858855558578111185178815857877178517881500000000111100008858010055650100111100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000061776601101111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000100000001000001010000011110000000000000000010000001e000000ed010000dd1e0000cd1d1000cd1d110100000000000000000000000000000000000000001011000081580100816801000000000000000000000000000000000000000000000000000000000000000000001061e100105fd6001075d5107159e671567601517601007101000000000000bcec6101dbdd5f11dbda1558bcec1658de0e17580000105800001056000000118168111188888888885855558817111178815801887777017881580176671600110100008815000055160000110100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000111101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010010000d11e011010dd1ee100d1dcdd000000000000000000000000000000000000000000000000011000001ee101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000e1cdcb0010deab0000d1bc0000e1bd000010cd000011de001061e100105fd6eded0100db1e0000ba1d0000baec0100abdc1100acdc1101bcec6101dbdd5f0700000000000000000000000000000000000000000000000000101100008158010000000000000000000000000000000000000000000000000000000000000000001075d5107159e6715676015176010071010000000000000000000000000000dbda7501bcec5617de0e6715000010160000001100000010000000100000001000816801008168111188888858885855588817115878815858887777567881580000000011110100888815005555160011110100010000000100000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001176671600111101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000e1010000100010000000e1010010de1e00000000000000000000000000000000000000000000000000010000101e0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010cddc0010decb0000d1bc0000e1bd000010cd000010de00001111001061e11e1e0000dd1e0000dc1e0000ba1d0000ab1d0000cb1d1000cd1d1101bcec61010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000105fd6001075d5107159e67156760151760100710100000000000000000000dbdd5f07dbda7501bcec5617de0e671500001016000000110000000000000000000010110000815800008168000081680011888810588858105888171058788100000000010000000100000011111101888888155555551611111101580100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010588877105678810011766700001111000000000000000000000000000000007701000058010000160000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000e1000000d100000010000000100000101000001111001061e100000000010000001e000000dd1e0000cded0100cd1d1000cd1d1101bcec61010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000105fd6001075d5107159e67156760151760100710100000000000000000000dbdd5f07dbda7501bcec5617de0e671500001016000000110000000000000000000000000000101100008158000081680000816800118888105888581058881700000000000000000100000001000000111111018888881555555516111111010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010587881105888771056788100117667000011110000000000000000000000005801000077010000580100001600000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000100000101000001111001061e10000000010000000e1010000ed010000dd1e0000dd1e1000dd1d1101bcec61010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000105fd6001075d5107159e67156760151760100710100000000000000000000dbdd5f07dbda7501bcec5617de0e671500001016000000110000000000000000000000000000101100008158000081680000816800118888105888581058881700000000000000000100000001000000111111018888881555555516111111010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010587881105888771056788100117667000011110000000000000000000000005801000077010000580100001600000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000000e00000101000001111001061e100000000000000000000000011000000ed010000dd1e1000dd1d1101bcec61010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000105fd6001075d5107159e67156760151760100710100000000000000000000dbdd5f07dbda7501bcec5617de0e67150000101600000011000000000000000000000000000010110000815800008168000081680011888810588858105888170000000000000000010000000100000011111101888888155555551611111101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001058788110588877105678810011766700001111000000000000000000000000580100007701000058010000160000000100000000000000000000000000000000000000000000000000000000000000000000100000008100000061000000410000000000000000000000000000000011010000561711113373564433433333000000000000000000000000000000000000111111116154446557333333535600000000000000000000000000000000010000001800000015000000130000000000004100001051000010680000114600007134000061340000513300005133343333334434333345333333333333333333333333333333333333333333333333333353333333333373355733f3377f33733117336331163353311593391331160000001501000064010000431100003316000033150000331400005914000000005133000051330000613400007145000080550000b1560000a15b0000916a333333333333333333333333333333334433333355454444555555555555555533338118333381183333133133334333333333434444445555555555555555553314000033140000431500005416000055180000650100008501000018000000000091a9000091990000a199000011ab0000101100000000000000000000000066555555ba675555ba1111b11b000010010000000000000000000000000000005555558655558611bbbb1100aa8a01001111000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001100001058000010350000103300001034000010460000106100001111111178663375353333533333333333333343333333443343445433f311010000761111113375578533333653333353433333534438843365311f331600000000000000000100000001000000010000000100000001000000000000000000001100000010000000100000001000000000000000000000000000000000563533734633336357349349514534137165886881b89ab9109a29991099999931173316411633161114491788315411113363884644869958659a9978a8999900000000000000000000000000000000010000001b000000190000001b0000000000000000000000000000000000000000000000000000000000000000000000109a99a910a8ba18001111010000000000000000000000000000000000000000189b99ba11abba11001111000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001011000081580100816801000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000110000105800001058000010580000105800001056000000118168111188888888885855558817111178815801887777017881580176671600110100008815000055160000110100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000111101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011010010881500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000008100000081000000810000008100000061108816001088161181888888858855558578111185178815857877178517881500000000111100008858010055650100111100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000061776601101111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001011000081580100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000001000000010000000100000001000816801008168111188888858885855588817115878815858887777567881580000000011110100888815005555160011110100010000000100000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001176671600111101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000101100008158000081680000816800118888105888581058881710587881000000000100000001000000111111018888881555555516111111015801000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000105888771056788100117667000011110000000000000000000000000000000077010000580100001600000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000101100008158000081680000816800118888105888581058881700000000000000000100000001000000111111018888881555555516111111010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010587881105888771056788100117667000011110000000000000000000000005801000077010000580100001600000001000000000000000000000000000000"],
  [0x448AD0, "2cec3f08", "c848f408"],
  [0x478F20, "f00d4608", "bc5af408"],
  [0x4BA79C, "02594908", "3860f408"],
  [0xF4C000, "", "f0b5041c0d1ca0206843274e36182a20305c5a280dd00020311c282208600431013afbd15a202a23f0540620b070012070711e49485d9c22b15cb054002810d000290ed1df20205c05280ad1184a505d002804d1b078032803d3012000e000205055df20205c052804d1124a505d002800d023e0b07f002808d00020b07700f096fb00f0d5fd0c4800f0b9fdf0880130f080fa2806d30020f080b078062801d20130b07084e2c04600cd0302f0ff0302f4ff0302f4ff0302fe0100007548205c0028efd0b07f00281ad10120b0772820f070822030710620307000207070002080217054882170549021705400f0dcfb00f09efd684800f082fdff20472170546021605a318d88422ed1206cb168401a0012624940184900884225d8606cf168401a00125e494018490088421cd8206cb168401a00125b4940184900884209d8606cf168401a0012574940184900884200d818e03078002815d000203070002070703c2030710ee000f09efb00203070002070705a2030710020802170548821705490217054f078002801d00138f0703079002801d0013830719d20305c002802d001389d23f054f07f0130f0777078013070703078012800d17be0022800d1a6e0032800d1fbe0042800d13ae1052800d153e1062800d136e0072800d13fe0082800d14ae03820707700f055fb3079002828d1f07f07210840a84223d1a0682a4908421fd1201c294b00f0d4f9002819d0b061071c70790130707103210840032804d18221795c372900d9002001303070002070700022386cb168814200db0122222172546be13f20707700f024fb70784e28f7d300203070002070705fe14020707700f0d7fa70781c28ebd300203070002070707820307151e100f0cbfa70781628dfd30020307000207070e620307145e100010000fe0100004001000040010000aa000000aa0000000000000869b0f4083920707700f080fb00d11fe170782c2806d22a2200f00afb052200f080fa25e1542800d312e100f0f7fa042200f077fa00f0a8fb11d0032000f048fc2f4800f084fc00f093fc3c209d23f05400f098fa082030700020707008e107e1707832280dd23920707700f04ffb00d1eee000f0d3fa234bc91a052200f051faf6e03a2070777078322802d10021316171613e28e3d3782800d3d9e0706948307061f1680918f16000f030fb14d000f06bfb11d0042000f00bfc134800f047fc00f056fc3c209d23f05400f05bfa0820307000207070cbe0082000f0b9fa0128bdd10a4800f033fc00f042fc3c209d23f05400f047fa0820307000207070b7e076010000002e000076010000760100007078762806d30020307000207070e6203071a5e000f0f2fa04d170782e2800d28ee005e03e2200f07bfa052200f0f1f970782e2808d0442808d05a2808d02e2801d23b2070778be07c2203e0842201e08c22ffe79219317f517130201071b0680012002900d01c380e301080f068001250803c207077ff2047217054344800f0defb6de03d20707700f0b8fa00d157e07078642800d353e000f038fa052200f0b8f900f0e9faced0052030700020707030617061274800f0c2fb51e03e20707700f09cfa00d13be0707828280ed20020163800f035fa002815d1f06872782821891ac9002031401af0600ce04c2815d20e2000f025fa002810d1716950317161f0684018f060b0683864b864f068124940187864f8640020386521e0042000f04ffb0e4800f08bfb00f09afb3c209d23f05400f09ff908203070002070700fe000203070002070707820307108e0c046770100009a010000000400009901000000f0e0faf0789d21715c084331d1307802282ed005282cd006282ad0072828d0082826d0012802d170782c2821d200f07dfa00281dd0071c3178042902d1b169884216d05020f070b0780138b070002810d0386cb168104a814200da524232610020706107203070002070700b4800f036fb19e00a4900204855f080b07700f006f900f045fb074800f029fb00f038fbf0bc01bc00471847c001000030010000f4ff03029901000000f0baf80028efd0301c2c30717f00f03bf84b4800784b4948434b49085a318d8842e1d1a0684949084200d0dce7f078042108420fd1301c2c30b1680912f2681212b378022b03d8f37f9b07db0fc918337f00f044f80027321c7c32d219107900280dd05379118852880eb4301c5430412100f009f80ebc301c543000f02ff80837182fe8d3afe780b5071c321c2c322f486b02c018974201d02e4a801838602d48b88110203877fd770020f882a08c4038b882b87e884202d0b976ff20f876381c264bfff793ff002805d1ff20f876381c234bfff78bff80bc01bc0047a0b5071c0eb41f4805781f4868431f4940181f4a02bcc3681b12c91a0023d356c918398202bc03691b12c91a0123d356c918798202bc012041408902a0690322120310400843ba68402109020a401043b860381c104bfff75bffa0bc01bc0047c0463cad0302a8010000400f02020004000000780106800100005701000029511508295115083cad0302680600003035020218ad03024d601508b0b57f4cad0070356f003f192b20305c002802d03888042820d00021a94206d24a00a25a002a00d101228918f6e717d13a88002a14d17a88002a11d1ba88002a0ed1fa88002a0bd10420388001202b23f054ff20472170546f217054012003e000202b23f0540020b0bc02bc084700b52b20305c00280ad000202b23f054e900604a89180888042801d10020088001bc004700b502b4082300f006f801bc0c2300f002f801bc004714b4f4182168401a1041a16809188810091a534a914200dd111c5242914200da111ca16020684018206014bc70473069b1680918b160c110401a30617069f1680918f160c110401a706170474548317f002900d1404230614348404270617047a26801231a402020305c0021904207d02121715c0131122902d300212023f2542123f1542022b25c3277f37f5b065b0e402b01d37f20c31a1b01616c3348091ac918334b002a00d15b42206cc018704700b5fff7d5ff0622fff797ff01bc004700b5a068012108402023f054fff7c8ff002232617261b060f1606021605a308501bc0047392179563b20385609180902786c0918386c704700b5fff7f3ff12022223f35c002b02d1801a002201e080180122327708bc184700b5f168091209180911b068001300f002f802bc084700b5104a6a43104bd218bc3213881b09984206d253881b09994202d2fef79af800e0012002bc0847c046b0640003906500030005000020010000c00000000014000000160000680600003035020259486843594940185949405c0002594940187047387801281bd18220385c522817d8062815d0302813d0352811d036280fd08020385e00280bddb8684e49084207d16020385a318d884202d101200028704700200028704700b5b769fff7d0ff20220168002904d0b94204d00430013af7d1002001e0fff7cdff02bc0028084730b53c6c041b241238257d5703b4b8680121084203bc00d06442641b3a257d57641bad1864196d00ac420fd87c6c0c1b241239257d57641b3b257d57641bed1864196d00ac4201d8012000e0002030bc02bc084700b5b068f16806220623fff7cfff02bc0028084780b5fff789ff021c20231768002f33d00cb48220385c522804d88020385e002826dd09e09b2823d3a32821d0a4281fd0a5281dd0b1281bd06020385a318d884216d1b8681349084212d1b86e072108420ed06320385600280addb068f16808220623fff799ff002802d00cbc381c04e00cbc0432013bc8d1002080bc02bc084768060000303502025e060000502f0202001200000012000090b5404601b400208046311c7c31091802b40879002837d001380871088803304a79002a00d006380880498800090909fff7fffe012824d0022822d0fff720ff021c20231768002f1ed00cb4fff722ff12d0029a108800025188090206220523fff74eff002807d00cbc009a00201071012000f013f807e00cbc0432013be1d102e000990020087102bc404608301828bad301bc804690bc01bc004760b5061c201c334bfff715fd324800780138800031490858c188408a1022104201d1032001e089000220000645182878022821d1286fa0421ed163216e542848a866291c78312748086027484860274888600020c860fff779fe2864a8646964e9640020286501208a216854a868400040081f490843a86060bc01bc004701b51c4800781c4948431c49095a6022a25a01bc914202d11a4bfff7cdfc01bc004700b50120211c174bfff7c5fc01bc004780b5201c0021144a0023144f00f009f8002803d0b1684163f168816380bc01bc00473847e1bc07087c2e0003602500030710002051a2f408b5a1f4088da1f408000500003cad0302a8010000400f02021d01150865fe06088d02000031ae0808"],
  [0xF4D80C, "", "000000000000000000000000000000000000000000000010000000e1000000210000000000000000000000000000000010111101f1ffff1fffded2ff2d4444d20000000000000000000000000000000000000000010000001e010000fe1e0000000000000000000000000000000000000000000000000000000000000000000000000021000011ff0000f1ef000041420000212d00002144000010410000001022224444de222d44444444444444444464111144140000410100001000000010e2ef010044ff1f0044feef0144fdff1d64fdff4f44feff4fe4fffe4efeffd24200000000000000000000000011000000e4010000e6010000e6010000f4010000000000000000000000000000000000000000000000000000000000000000000000000021000000d1000000100000000000000000000000000000000000000000fe2e2242222142241110641400001101000000000000000000000000000000001e0000001d0000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000010111111f1effdffff2e2422000000000000000000000000000000000000000011000000ff010000fe1f00000000000000000000000000000000000000000000000000000000000000000000000000f1000010fe0000102d000000d1000010fd000010ed0000004100000010df4444444e224444244444444d661144621600414401001014000010110000d1d4ff110044ffef1144feff4244feff4d44feff4de4efff42fedf2242ff2d2d2400000000010000001d000000f4010000f4010000f20100001e0000001d000000000000000000000000000000000000000000000000000000000000000000000000000021000000110000000000000000000000000000000000000000000000002d11642411001111000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011111011ffefe1fffffe000000000000000000000000000000000000000000000000010000001f01000000000000000000000000000000000000000000000000000000000000000000000000001000000010000000f1000000f1000000f1000000d10000001000000010ffde2de2ef4444444f4444444e46444442441164441600414e1610e24e14d1fffe1f1111f2ff4ef4f4ffdf24f4ffdf44f2ffdf44feff2ed4ff2d22d4ef2d64120000000001000000010000001f0000001f00000001000000010000000000000000000010000000000000000000000000000000000000000000000000000000001101d1ff0000211d0000100100000000000000000000000000000000000000002e111101110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010110110e1ff1f41fefeff00000000000000000000000000000000000000000000000011001101ef11e41e00000000000000000000000000000000000000000000000000000000000000000000000000000010000000100000001000000010000000100000001000000000f1ef22e2fe4d4424ff444424ff4444d4ff4e46e4fd2f44fe224dfeff1121ffefffef421effff4df2ffff4df4ffff4df4ffef4214ef2242122e4d440112111100000000000100000001000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010dd1d000011010000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010111110f1ffef0000000000000000000000000000000000000000000000000000010011111d000000000000000000000000000000000000000000000000000000000000000000000000000000001000000010000000100000001000000010000000100000001021fffffee4ef44fdf22e66f2fe4e66f2f22f64fde4ef22fe2424feff44fdffdeff4de401ffdf241fffff621effef621effdf621eff2d641e2e424601221114000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011d2dd2d00111111000000000000000000000000000000000000000000000000110001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010110010e1ff00000000000000000000000000000000000000000000000011000001ff111112000000000000000000000000000000000000000000000000000000000100000000000000000000000000001000000041000000410000001100000000000000000021feee10d4ef4441f42f4624f42f46d2e42f46e222ef62112e2dd400d146fefeff2ee4f4ffef44f4ffff64f2ffef62f2ffdf62fdff2e64ffde2246ef221114010000001f0000001e0000001e0000001e0000001e00000001000000000000000000000000000000000000000000000000000000000000000000000000000000001021dd00001011000000000000000000000000000000000000000000000000dd1100011100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000010ff0011f1ff000000000000000000000000000000000000000011010000ff1f0100eeff1f11000000000000000000000000000000000000000000000000000000001100000000000011000010440000104400001041000000100000000000000000000000001142fe2e4d4dff622dedef44d2edef46d1ddff1110e21f10101111e1000000e144feff4d44feff4f44feff2f44feff2e46feef22e4ff2e42ffdf2244ef1d111412000000e6010000e6010000e6010000e6010000140000001200000001000000000000000000000000000000000000000000000000000000000000000000000000000021000000100000000000000000000000000000000000000000000000001201000101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010111011f1ff41feffff0000000000000000000000000000000000000000010000001f010000fe1f010000000000000000000000000000000000000000000000000000000000000000000000001000000041000010440000104200001014000010010000000000000000e4ff4e44f4ef6444fd4e464412111144010000410000006100000010000000d1e4ff1e0044ffef1144feff4d44fdff4f64fdff4f24feff2ee2efdd22ff2fd242000000000100000014000000e6010000e6010000e6010000f40100001d0000000000000000000000000000000000000000000000000000000000000000000000000000d100000011000000000000000000000000000000000000000000000000de126424120111140100000100000000000000000000000000000000000000001200000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000001000000000000000000000000000000000000010011011f11ff1ef2d22ff4d24fe000000000000000000000000000000000000000011000000ed110000ffef0100000000000000000000000000000000000000000000000000000000000000000000000010000000f1000000f1000000e100000021000000210000004100000021df46feff2ee6ffff4ef2ff2d2ffddf442fd26244d44444242d4424ee446411d1ffff0100feff1f11e4ffdf24e2ffdf24d4fe2f24d2ee2de4eede42e41d4146120000000001000000010000001f0000001f0000000100000001000000000000000000001000000010000000000000000000000000000000000000000000000000221200104144010010110100000000000000000000000000000000000000000001101101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000001000000000000000000000000000000000000011110010ffff11f1eeeeeff24fd400000000000000000000000000000000010000001f010000ff1e0000ffef0110000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000004efe4e2641ff424621422264d1dd4d4421224244e1ff4e642122442410dd42e4ffff1dd1feff2fe6e4ffdfe644ed2ee624ffdfe6f2ff2ee6ffef2226de2212410100000001000000010000000100000001000000010000000100000001000000000000000000000000000000000000000000000000000000000000000000000010ee4d2410116414000011010000000000000000000000000000000000000000d212011011010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000100000000000000000000000000000000000001111001033331131333333335355000000000000000000000000000000000100000013010000331300003333011000000000000000000000000000000000000000000000000000000000000000000000001000000010000000000000000000000000000000000000000000000000533353565533655651655565313354654155555531335355414455451044544533331441343343364533433655345446353353363433533633335436335315510100000001000000010000000100000001000000010000000100000001000000000000000000000000000000000000000000000000000000000000000000000010335355101155550000111100000000000000000000000000000000000000005515011011010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000010fe0000000000000000000000000000000000000011101111f4e1ffffe4efddd24400000000000000000000000000000000010000001f110000ffff0100edfe1f000000000000000000000000000000000000000000000000000000000000000000000010ee00001044000021ed0000f1ef000011110000000000000000000000004d4444d2242242eeeeeeddef6244e2ef4122e22ef12d2442f14d4444e1ee422444f2ef0144e2ff0144edff01d4feff1f24eeffdf44e2ee2e4424dd4deede4244000000000000000000000000110000002401000024010000d4010000e4010000000000000000000000000000000000000000000000000000000000000000000041dd4ed110661610001101000000000000000000000000000000000000000000ffff4d4411114424000041460000101100000000000000000000000000000000fe0100001d0000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010110000101f0000f11f0000f11f0000f12f0100e1ef0100000000000000000000000000000000000000000000000000000000000000000000000000001011000010ff00001022000010440010f1ff0010d12200001011000010111111f1fefeeffffe244222e4444444f4ffffeff22dd22dd21146d2dd11f4ff1edee2ff1fefffffffefffffffdfffffff2ffdffff4224feff4444e2ef00000000000000000100000001000000010000001f1100004e12000044f2010000000000000000000000000000000000000000000000000000000000000000000021ffff0041dddd001024220010feff001011410000001000000000000000004ee2ffff4dfdffdf44edee22422222421611116101000010000000000000000064fe0100241f0000e41f0000d201000014000000010000000000000000000000000000000000000000001011000010df000010ff000010fd000000d1000000100000000011010000f41e0000d4ff010042fd1e004fe2ef01ef44fd1ee22ee4ef000000000000000000000000000000000000000000000000000000000100001100000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000004100001044000010fd000000e100000041d1ff24fe10fe42fd21d4e2fffe42feefe44fd2e222ef44f22fed44f22d4624f21e0010eedf01f1ffdf12fddeeee2ff12fffeef01ffff1f00ffff1f00ffff1f00010000001d000000010000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000044e4effd21e2ffff102dfeff00d1d2ee00101141000000100000001000000000ffff6e01ffff241ffedef41e2d24ff0144f41f00462201001111000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000001000000010000000100000000000000000000000000011000011ff1101ffef4e1e224422ff464244fe000000000000000000000000000000000000000011000000ff010000fe1f01000000000000000000000000000000000000000000000000000000000000000000000010e1000010ff0000104400000021000000e1000000100000001000000010ffff4d44deee4d4446224444feef4e444e244244d4ef4244ee11114411000041e4ff1e00d4ffdf01d4ffff14d4ffefe424fe2ffe24ed2eefe2eedd4fe2ffe26e000000000000000011000000df0100004d010000160100006101000061010000000000000000000000000000000000000000000000000000000000000000000000000011000000000000000000000000000000000000000000000000000000002222d412111121120000104400000011000000000000000000000000000000001600000016000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000000000000000000001000000000000000000000000011110101fdef141ee1eed4ef1041d4ff616644ed0000000000000000000000000000000000000000010000001f000000ff0100000000000000000000000000000000000000000000000000000000000000000000000000f1000000e10000001000000041000000e1000000610000001000000010efde44262e2e4e24666644d4dd2d44e4de4d44d444224424fe1d6144110110d4ff1e0000ff1f0000ffff1101ffefd21dff2eee2deee24e61d2f214662ffd616600000000000000000000000000000000010000000100000001000000010000000000000000000000000000000000000000000000000000000000000000000000000000d1000000210000001000000000000000000000000000000000000000002fed611642dd6114114466010011140000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000011001111ff11fe2eff2e24e4df000000000000000000000000000000000000000011000000fe010000e21f010000000000000000000000000000000000000000000000000000000000000000000000001000000010000000100000001000000010000000100000001000000000fd2f2642e2ef24444444d24422422444fdef444424424444e2ef4444e1de4444e4ff1201fdff4e01fdff4f1fe2ff4e1f24ed4e1fe2ff4d1efede440122d246010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000041224411e1ef11001011000000000000000000000000000000000000000000001111110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000001000000010000000d1000000000010000000e1110100e1ff1f1161fdffff2e46e2edff6d2442d4de4400000000000000000000000000000000010000001f000000ef010000fe0100000000000000000000000000000000000000000000000000000000000000000000000000d100000041000000110000000000000000000000000000000000000000dd42ed424444d44d414444441041444400104444001044440000414400004144e21f00002412000044ff010044fe1f0044e2de014244d201dd44dd12dd2ded2d000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000104400001044000000410000001000000000000000000000000000000000fdffff22f4ffefd424ee2ee4414444ee10642411001111000000000000000000010000000100000001000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000d10000111000101e1010412fe1e1442fe6f142dfe4e142dfe4f44ddfe4e44deee4110000001e0000001f0000001e0000001f0000001f0000001e0000001f0000000000000000000000000000000000000000000000000000000000000000000000000000d100000010000000100000000000000000000000000000000000000000dd4efde42e2ee2d22edde2ff21e2ffffd1feef2df1ff4d44e1ee4de210fe2ffdde0100002e011111de16f2df2e44fe1e4424fe01edfeef01ffff1e00ffef01000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010feeffd10e2efed00d1dfd200112e2400004144000010660000001100000000ffdf0100ffde1400dd2d120022441e0044e41e0046ed010014110000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000000000011000010ed010000f11f0000d1ef101166e4e1ef4ef2fd4d4eee0000000010010000e11f0000f61f0000e41f001144ed11fe64ed66fe24ff66fd0000000000000000000000000000000000000000010000000100000001000000000000000000000000000000000000000000000000000000000000000000001011412edf0010dd2e00d1fede0021eeff10de44d2f1dfd2fef12efeffe2edffffe6ef61fef24ee4efde244f14ffedd41eeedee41fef4dd41fffddee1fffffef1201000000010000000000000000000000000000000000000000000000000000000000000000000010000000d1000000e100000010000000000000000000000000d1fdffff44f2ffef42242d22df44dd12fede420111ee4d140011110100000000dfde4201421411001201000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011110010eeee00d1ffef00d1feee10df222200000000000000000000000011110000ddde0100de2e1201deee1d00e2eedd0110feffef10ffffef10d1dddd0010111100000000000000000000000000000000edde1100dd1d0000dd010000110100000000000000000000000000000000000000000000000000000000000000000000001011110010ffff00f1feff00e1eeee0000000000000000000000000011000011ee1100efeede01eeedde012ddd2d0110feffff10feefff001111110000000000000000000000000000000000000000eeee2d01eeee1d00efee1100111100000000000000000000000000000000000000000000000000000000000000000000000000000010111100e1ffef00e1ffee0000000000000000000000000000000011110000ffef1100dee21200defd1d0010df222210ffffeee1feeeef101111110000000000000000000000000000000022fddd012dff2e012dfd1e011111010000000000000000000000000000000000"],
];
// Amazing Mirror: as alterações do usuário passam TODAS por aqui, sozinho ou junto. Alteração nova entra nesta função;
// o que for por jogador (botão, estado na memória) também tem de viajar para o amigo (kirbycoop.js, MK_ESTADO).
// junto: o amigo ocupa um Kirby "do computador"; o hack conta jogadores em gNumHumanPlayers (só os humanos viram
// Meta Knight), então os literais dele passam a ler um byte nosso (o kirbycoop escreve 4 enquanto se joga a fase).
const AM_JOGADORES = 0x0203F9F0;
// bateria do telefone (tecla R do GBA, S no teclado) que nunca acaba: a ligação tirava 1 da bateria (sub_080572A0,
// subs r1,#1); agora deixa sempre em 3, cheia. Vale para todos os jogadores
function amBateria(rom) {
  const at = 0x5735A;
  if (rom[at] !== 0x01 || rom[at + 1] !== 0x39 || rom[at - 2] !== 0x01 || rom[at - 1] !== 0x78) return 0;
  rom[at] = 0x03; rom[at + 1] = 0x21;   // movs r1,#3
  return 1;
}
function amAlteracoes(rom, junto) {
  amBateria(rom);
  amMetaKnight(rom);   // já aplicado antes (pronto do "?")? não muda nada
  if (!junto) return;
  const v = new DataView(rom.buffer, rom.byteOffset, rom.byteLength);
  for (let at = 0xF40000; at + 4 <= Math.min(0xF44000, rom.length); at += 4) if (v.getUint32(at, true) === 0x0203AD30) v.setUint32(at, AM_JOGADORES, true);
}
function amMetaKnight(rom) {
  const hex = (h) => Uint8Array.from(h.match(/../g), (b) => parseInt(b, 16));
  // confere antes de mudar: os trechos originais nos lugares dos desvios/tabelas e espaço livre (0xFF) no código novo
  for (const [at, orig, data] of AM_METAKNIGHT) {
    const want = orig ? hex(orig) : null, n = data.length / 2;
    if (at + n > rom.length) return 0;
    for (let i = 0; i < n; i++) if (rom[at + i] !== (want ? want[i] : 0xFF)) return 0;
  }
  for (const [at, , data] of AM_METAKNIGHT) rom.set(hex(data), at);
  return 1;
}
// Kirby & The Amazing Mirror (USA): cada arquivo tem 2 cópias no save. Em cada cópia, 3 somas de
// conferência (+0x18: soma, ~soma, -soma das palavras de 16 bits) e a coleção em 9 palavras (+0x30E),
// as mesmas que o código CodeBreaker "42038970 FFFF / 00000009 0002" liga (gTreasures + 0x10 na memória). Testado: o
// jogo aceita o save e mostra a Collection Room cheia, igual a quando ele mesmo grava com o código ligado.
// As 2 primeiras palavras são os PEDAÇOS DO ESPELHO (gTreasures.shardField): ficam como estão, o espelho a pessoa
// monta jogando (antes o pronto completava o espelho a cada abertura, mesmo com o save apagado). As outras 7:
// tintas, músicas/partituras, baús grandes e vidas.
// Devolve quantas cópias mudaram (0 = já estava tudo liberado ou não é save desse jogo).
function amCollectionRoom(save) {
  return amColecao(save, [[2, 0xFFFF], [3, 0xFFFF], [4, 0xFFFF], [5, 0xFFFF], [6, 0xFFFF], [7, 0xFFFF], [8, 0xFFFF]]);
}
// "Todas as cores": as 14 tintas liberadas e o RESTO da coleção igual ao que a pessoa achou jogando. O pronto antigo
// (Collection Room completa) gravava tudo no save e não voltava atrás; aqui mapas, músicas e vidas são refeitos pelos
// baús que ela abriu de verdade (gTreasures.chestFields, save +0x2FE: 1 bit por baú). O que cada baú guarda vem das
// listas de objetos da ROM (tipos 0x80/0x81, conteúdo em subtype1, nº do baú em unk11): 6 = vida, 0x0A..0x13 = mapa
// (baú grande), 0x14..0x21 = tinta, 0x28..0x32 = música. Muda só o save ao abrir o jogo: não pesa nada no jogo
const AM_BAUS = [   // gerado das listas de objetos da ROM (84 baús)
  10,41,3,0,0,11,2,23,1,4,0,48,2,33,0,12,30,3,99,0,3,45,17,0,4,24,3,42,2,0,0,3,28,0,4,4,0,20,2,14,4,0,0,32,0,25,6,40,5,47,2,19,22,0,43,49,0,31,27,13,3,26,0,6,5,99,50,4,16,6,29,4,0,18,99,5,44,99,5,15,21,46,0,6];
function amTintas(save) {
  const dv = new DataView(save.buffer, save.byteOffset, save.byteLength);
  let changed = 0;
  for (let base = 0; base + 0x320 <= save.length; base += 4) {
    const c1 = dv.getUint16(base + 0x18, true);
    if (dv.getUint16(base + 0x1A, true) !== (~c1 & 0xFFFF) || dv.getUint16(base + 0x1C, true) !== (-c1 & 0xFFFF)) continue;
    let musicas = 0, mapas = 0, vidas = 0;
    AM_BAUS.forEach((item, n) => {
      if (!((save[base + 0x2FE + (n >> 3)] >> (n & 7)) & 1)) return;
      if (item === 6) vidas++;
      else if (item >= 0x0A && item <= 0x13) mapas |= 1 << (item - 0x0A);
      else if (item >= 0x28 && item <= 0x32) musicas |= 1 << (item - 0x28);
    });
    // palavras 2..8: tintas (u32), músicas (u32), mapas (u32), vidas (u16). 0 e 1 = pedaços do espelho: não mexe
    const quer = [0x3FFF, 0, musicas, 0, mapas, 0, vidas];
    let delta = 0;
    quer.forEach((v, j) => { const at = base + 0x30E + 2 * (j + 2); delta += v - dv.getUint16(at, true); dv.setUint16(at, v, true); });
    if (!delta) continue;
    const s = (c1 + delta) & 0xFFFF;
    dv.setUint16(base + 0x18, s, true); dv.setUint16(base + 0x1A, ~s & 0xFFFF, true); dv.setUint16(base + 0x1C, -s & 0xFFFF, true);
    changed++;
  }
  return changed;
}
// e no próprio jogo: HasSprayPaint (0x08019E14, só a Collection Room pergunta) responde "tem" para as 14 tintas. Vale
// em qualquer arquivo, também num arquivo apagado ou começado depois de abrir o jogo (o save só muda ao abrir). Não
// pesa nada: troca 4 bytes da ROM. Devolve 1 se mudou a ROM
function amTintasRom(rom) {
  const at = 0x19E14, orig = [0x00, 0xB5, 0x00, 0x06, 0x00, 0x0E];
  if (rom.length < at + 8 || orig.some((b, i) => rom[at + i] !== b)) return 0;
  rom.set([0x01, 0x20, 0x70, 0x47], at);   // movs r0, #1; bx lr
  return 1;
}
// liga os bits [palavra da coleção (0..8), máscara] nas 2 cópias de cada arquivo e refaz as somas de conferência
function amColecao(save, bits) {
  const dv = new DataView(save.buffer, save.byteOffset, save.byteLength);
  let changed = 0;
  for (let base = 0; base + 0x320 <= save.length; base += 4) {
    const c1 = dv.getUint16(base + 0x18, true);
    if (dv.getUint16(base + 0x1A, true) !== (~c1 & 0xFFFF) || dv.getUint16(base + 0x1C, true) !== (-c1 & 0xFFFF)) continue;
    let delta = 0;
    for (const [i, mask] of bits) {   // 0 e 1 = pedaços do espelho: nenhum pronto mexe
      const at = base + 0x30E + 2 * i, v = dv.getUint16(at, true), n = v | mask;
      delta += n - v;
      dv.setUint16(at, n, true);
    }
    if (!delta) continue;
    const s = (c1 + delta) & 0xFFFF;
    dv.setUint16(base + 0x18, s, true); dv.setUint16(base + 0x1A, ~s & 0xFFFF, true); dv.setUint16(base + 0x1C, -s & 0xFFFF, true);
    changed++;
  }
  return changed;
}
const CheatPresets = {
  key() { return "kirbynet.cheatp." + Cheats.game; },
  list() { return CHEAT_PRESETS[Cheats.game] || []; },
  // ligados neste navegador. Pronto com "padrao" vale sem ninguém marcar (até a pessoa desmarcar), e desliga os que
  // ele exclui: o usuário quer as cores do Amazing Mirror sempre, em qualquer aparelho, e nunca a coleção inteira
  on() {
    let o; try { o = JSON.parse(localStorage.getItem(this.key())) || {}; } catch (e) { o = {}; }
    for (const p of this.list()) if (p.padrao && !((p.id + ".visto") in o)) {
      o[p.id] = true; o[p.id + ".visto"] = 1;
      for (const e of p.exclui || []) o[e] = false;
      try { localStorage.setItem(this.key(), JSON.stringify(o)); } catch (e) {}
    }
    return o;
  },
  // dois que não combinam ligados (marcados antes do exclui existir): vale o de baixo na lista
  vencido(p, on) {
    const l = this.list(), i = l.indexOf(p);
    return l.some((x, j) => j > i && on[x.id] && x.exclui && x.exclui.includes(p.id));
  },
  // marcar um pronto desmarca os que não combinam com ele (exclui), ex.: "Todas as cores" x "Collection Room completa"
  set(id, v) {
    const o = this.on(); o[id] = v;
    const p = this.list().find(x => x.id === id);
    if (v && p && p.exclui) for (const e of p.exclui) o[e] = false;
    try { localStorage.setItem(this.key(), JSON.stringify(o)); } catch (e) {}
  },
  // ao abrir o jogo: aplica os ligados nos saves (cópias). Devolve os saves novos ou null se nada mudou.
  apply(saves) {
    const on = this.on();
    let changed = 0;
    const out = saves.map(s => {
      if (!s || !s.length) return s;
      const c = s.slice();
      for (const p of this.list()) if (on[p.id] && p.patch && !this.vencido(p, on)) changed += p.patch(c);
      return c;
    });
    return changed ? out : null;
  },
  // ao abrir o jogo: aplica os ligados que mudam a ROM (na cópia que vai para o motor)
  // pronto ligado que usa o botão Especial: o endereço (na memória do jogo) onde o worker escreve se ele
  // está apertado, um byte por jogador. 0 = nenhum
  // códigos fixos dos prontos ligados (vão depois dos códigos da pessoa)
  codes() {
    const on = this.on();
    return this.list().filter(p => on[p.id] && p.codes).flatMap(p => p.codes);
  },
  especial() {
    const on = this.on();
    for (const p of this.list()) if (on[p.id] && p.especial) return p.especial;
    return 0;
  },
  // idem para o botão Cutter (tecla 1)
  cutter() {
    const on = this.on();
    for (const p of this.list()) if (on[p.id] && p.cutter) return p.cutter;
    return 0;
  },
  applyRom(rom) {
    const on = this.on();
    let changed = 0;
    for (const p of this.list()) if (on[p.id] && p.rom && !this.vencido(p, on)) changed += p.rom(rom);
    return changed;
  },
};
function cheatPresetsRender() {
  const box = $("cheats-presets"), list = CheatPresets.list(), on = CheatPresets.on();
  box.classList.toggle("hidden", !list.length);
  box.innerHTML = list.length ? `<p><b>Prontos para este jogo</b></p>` : "";
  for (const p of list) {
    const el = document.createElement("label");
    el.className = "check cheat-preset";
    el.innerHTML = `<input type="checkbox"> <span></span>`;
    el.querySelector("span").textContent = p.name;
    const cb = el.querySelector("input");
    cb.checked = !!on[p.id];
    cb.onchange = () => {
      CheatPresets.set(p.id, cb.checked);
      if (cb.checked && p.exclui) cheatPresetsRender();
      $("cheats-msg").textContent = cb.checked ? "Toque em Sair e abra o jogo de novo para valer." : "";
    };
    box.appendChild(el);
  }
}
// Pokémon Quetzal: tabela de espécies em 0x548C04 (0x24 bytes cada, nº nacional; tipos em +6/+7: Ghost 0x07,
// Dark 0x11). Duskull, Dusclops e Dusknoir viram Ghost/Dark. Só muda se o Duskull estiver lá com os status e tipos originais.
const QZ_TIPOS = [
  [0x54BDF0, "14285a191e5a0707", "14285a191e5a0711"],   // Duskull (#355): Ghost/Ghost -> Ghost/Dark
  [0x54BE14, "284682193c820707", "284682193c820711"],   // Dusclops (#356)
  [0x54CF18, "2d64872d41870707", "2d64872d41870711"],   // Dusknoir (#477)
  [0x5505A8, "3e875f4144520101", "3e875f4144520c11"],   // Sirfetch'd (#865): Fighting -> Grass/Dark
];
function quetzalTipos(rom) {
  if (String.fromCharCode(...rom.subarray(0xA0, 0xAB)) !== "PKM QUETZAL") return 0;
  const hex = (h) => Uint8Array.from(h.match(/../g), (b) => parseInt(b, 16));
  let changed = 0;
  for (const [at, orig, data] of QZ_TIPOS) {
    const want = hex(orig);
    if (at + want.length > rom.length || want.some((b, i) => rom[at + i] !== b)) continue;
    rom.set(hex(data), at);
    changed++;
  }
  return changed;
}
// Pokémon Quetzal, Acro Bike: parado, B + lado (pulo de lado) ou pulinho segurando B + direção sobe em pedras e cercas
// da lista e pula de pedra em pedra no mar; em cima delas fica a altura do chão (o mar continua bloqueado). Cada pedra
// do mar (bloco 2x2) conta como uma só: o desenho fica no centro dela e o pulo vai para a pedra vizinha mais perto,
// mesmo um quadrado acima ou abaixo. A pé: segurando a seta para a pedra/cerca e apertando X (B), dá o pulinho do
// barranco para cima dela, sem poeira (item em cima da pedra bloqueia: pega com A antes). Em cima de cerca/pedra anda
// por cima para os lados e só desce com X + direção. O Pokémon que segue some na água.
// Só as peças conferidas (hack-fonte/nuvem/acro/acro.py).
// Pokémon Quetzal: habilidade nova 319 "Nuvem Tóxica": ao entrar na batalha mostra o balão da habilidade, toca a
// animação do Haze em roxo (neblina roxa, os Pokémon viram silhuetas roxas), envenena (e tem a Merciless escondida).
// O Razor Leaf da Arboliva solta folhas roxas (de outro Pokémon continua verde).
// Habilidade nova 320 "Distúrbio" (Dusknoir): ao entrar a terra treme e, enquanto ele estiver em campo, o céu da
// batalha vira as nuvens escuras do fundo de animação 73 (as nuvens andam), o chão fica em penumbra e as bordas
// escurecem numa vinheta suave (o fundo é redesenhado pixel a pixel).
// todos os adversários (o próprio jogo confere imunidade: tipos Poison/Steel, Immunity, já com status, Safeguard...).
// Molde: o caso da Intimidate no switch "ao entrar" (tabela 0x08052608, índice habilidade-2, até a 309) e o script
// dela (0x084B18F8). A tabela é copiada para 0x09FFE400 indo até a 319; GetAbilityName (0x080A5628) desvia para
// devolver o nome; as descrições (curta 0x085371B0, longa 0x085376AC) ganham a entrada 319. Fonte: hack-fonte/nuvem.
// Testado no motor: com a habilidade, envenena os dois adversários e a batalha segue; sem ninguém com ela, 1600
// quadros com os mesmos botões dão as mesmas telas da ROM original. Devolve 1 se mudou a ROM.
const QZ_NUVEM = {
  fix: [   // [endereço, original, novo]
    // alvo "eu ou aliado" (Protetor Glacial): o cursor gira por todos os aliados, senão o 3º jogador nunca aparece; fonte: hack-fonte/nuvem/protetor/protetor.py
    [0x8E2A8, "2078022148402070", "00480047a108ff09"],
    [0x8E3C8, "2078022148402070", "00480047a508ff09"],
    [0x8EA9C, "02207040cef79cfd002801d001229146", "7847c04600c09fe51cff2fe10177ff09"],   // Protetor Glacial em aliado também em quem não é o mestre do cabo; fonte: hack-fonte/nuvem/protetor/alvo_aliado.py
    // entrada na luta: o menu sobe assim que o Pokémon aparece, sem esperar o grito (os 4 controles, vale pelo cabo); fonte: hack-fonte/nuvem/grito.py
    [0x901A0, "63f05cfd", "0020c046"], [0x94F80, "5ef06cfe", "0020c046"], [0x999BC, "5af04ef9", "0020c046"], [0x20B17C, "e8f66efd", "0020c046"],
    [0x8FED0, "63f0c4fe", "0020c046"], [0x94B94, "5ff062f8", "0020c046"], [0x9967A, "5af0effa", "0020c046"], [0x20AE10, "e8f624ff", "0020c046"], [0x20BC70, "e7f6f4ff", "0020c046"], [0x20BAA6, "e8f6d9f8", "0020c046"],   // idem na apresentação do começo da luta
    [0x52600, "33010000", "3f010000"],                   // último índice do switch: 0x133 -> 0x13E (habilidades 319 e 320)
    // Mach e Acro Bike do personagem 657: moto da Cynthia com a cabeça dele; fonte: hack-fonte/nuvem/moto/gerar.py
    [0xF4E7D4, "00000000000000000000000000000000", "000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001221001042430000000000000000000000000000000000000000222200004424000044230100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000031344220444424103344344143344422422444104aa2441021ba431041bbb13432140022444302444334014434341434443424a443a401b43b130114bb1401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003061bab63061d1aa1031841d10541412303313510034515500112255005144526bab1603aa1d1603d14813012141450115313303551543005522110025441500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010442400104514000051210000102100001041000000210000002100000010424401004154010012150000120100001401000012000000120000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000010440000113300000000000000000000000000000000000000001101000044010000331100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000104344003144440032434410334454214344553233553410223223101222224434010044441300443423004444330145443412544533233323220122224101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001011212200816411006148481031214421313311101133330021313300413233221211011146180046881600541213011133131233331101331312003313140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001014330010c11500005121000010210000104100000021000000210000001033410100511c0100121500001201000014010000120000001200000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000102202001045233410544444000000000000000000000000000000000000000000000000120000004412000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000304234440011424410443444413544225124544452a4424530b43b4300bd1b3b44331101343311133333320333333313323323113223221124221211b32a11140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000510000104500d36aab0030adaa0010d81d1031311351153151253143445231131124155154b42a6106da1d840641486800113133034414330322513333115233334144311300000000000000000000000000000000000000000000000011010000551500000000101100002011000012440020414100101410001024140000415500001011414555151244542111414415414144541514441524141521450111001100000012111133224114551244511521115121125515352211155400004155000010114501000011000000110200004421000010140000121400004501000011000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000333300301221001342430000000000000000000000000000000000000000222200004424030044233100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000031344220444424103344344143344422422444104aa2441021ba431041bbb13432140022444302444334014434341434443424a443a401b43b130114bb1401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000061bab60061d1aa1031841d10541412003313511034515500112255005144526bab1600aa1d2600d1481301214145011531330055154301552211002544150000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001044240010451400005121000010410000102100000021000000410000001042440100415401001215000014010000120100001200000014000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001221001042430000000000000000000000000000000000000000222200004424000044230100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000031344220444424103344344143344422422444104aa2441021ba431041bbb13432140022444302444334014434341434443424a443a401b43b130114bb1401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000061bab60061d1aa1031841d10541412003313511034515500112255005144526bab1600aa1d2600d14813012141450115313300551543015522110025441500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010442400104514000051410000102100001021000000410000002100000010424401004154010014150000120100001201000014000000120000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000010440000113300000000000000000000000000000000000000001101000044010000331100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000104344003144440032434410334454214344553233553410223223101222224434010044441300443423004444330145443412544533233323220122224101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001011212200816411006148481031214421314311103133330031333300333333221211011146180046881600541213011134131233331301333312003333140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003033330010431500005141000010210000102100000041000000210000001033430100511401001415000012010000120100001400000012000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001100001044000011330000000000000000000000000000000000000000110100004401000033110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010434400314444003243441033445421434455323355341022322310122222443401004444130044342300444433014544341254453323332322012222410100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000101121220081641100614848103121442131431110313333002133330041333322121101114618004688160054121301113413123333130133331300333333000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000103433001041150000512100001041000010210000002100000041000000103333030051340100121400004401000042010000120000001400000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000102202001045233410544444000000000000000000000000000000000000000000000000120000004412000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000304234440011424410443444413544225124544452a4424530b43b4300bd1b3b44331101343311133333320333333313323323113223221124221211b32a11140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000510000104500d36aab0030adaa0010d81d1031311351153151253143445231131124155154b42a6106da1d84064148680011313303441433032251333311553333414431130000000000000000000000000000000000000000000000001101000055150000000010110000201100001255002041510010141000102451000041550000101141455515124454211141441541414454151444152114152145011100110000001211413322411455124451152111514112441534221115520000415500001011450100001140540011024550442100451014000021140000450100001100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000102202001045233410544444000000000000000000000000000000000000000000000000120000004412000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000304234440011424410443444413544225124544452a4424530b43b4300bd1b3b44331101343311133333320333333313323323113223221124221211b32a11140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000510000104500d36aab0030adaa0010d81d1031311351153151253143445231131124155154b42a6106da1d8406414868001131330344143303225133331155333341443113000000000000000000000000000000000000000000000000110100005515000000001011000020110000125500204151001014100010245100004155000010114145551512445421114144154141445415144415211415214501110011000000121141332241145512445115211151411244153422111552000041550000101145010000110005001152440544215054101400002114000045010000110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001221001042430031344200000000000000000000000000000000222200004424000044230100343214000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000020444424103344344143344422422444104aa2441021ba431041bbb13061bab622444302444334014434341434443424a443a401b43b130114bb14016bab1603000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003061d1aa1031841d105521111044135510355155001122550051445200104424aa1d1603d1481301111255015531440155155301552211002544150042440100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010451400005121000011210000104100000021000000210000001000000000415401001215000012110000140100001200000012000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001221001042430031344220444424103344344143344400000000222200004424000044230100343214002244430244433401443434140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000022422444104aa2441021ba431041bbb13061bab61064d1aa1031841d1031515534443424a443a401b43b130114bb14016bab1603aa1d4601d148130155151301000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001015225500514452001044240010451400105121001012210000514100005121552251012544150042440100415401001215010012210100141500001215000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010210000001100000021000000210000001000000000000000000000000012010000110000001200000012000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001221001042430000000000000000000000000000000000000000222200004424000044230100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000031344220444424103344344143344422422444104aa2441021ba431041bbb13432140022444302444334014434341434443424a443a401b43b130114bb1401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003061bab63061d1aa1031841d10541312303113511015215500112255005144526bab1603aa1d1603d1481301213145011531130355125101552211002544150000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001045240000511400001021000000410000002100000021000000100000000042540100411500001201000014000000120000001200000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000001221001042430000000000000000000000000000000000000000222200004424000044230100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000031344220444424103344344143344422422444104aa2441021ba431041bbb13432140022444302444334014434341434443424a443a401b43b130114bb1401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003061bab63061d1aa1031841d30311312103513510011215500514452005144246bab1603aa1d1603d148130121311303153153015512110025441500424415000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000104514000051210000104100000021000000210000001000000000000000004154010012150000140100001200000012000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000010440000113300104344000000000000000000000000000000001101000044010000331100004434010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003144440032434410334454214344553233553410223223101222221011212244441300443423004444330145443412544533233323220122224101221211010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000816411106148484133214410323311004133330011333300413333001031331146180046881601541233141133230133331400333311003333140033130100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000311300005121000010210000004100000021000000210000001000000000311300001215000012010000140000001200000012000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001100001044000011330010434400000000000000000000000000000000110100004401000033110000443401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000314444003243441033445421434455323355341022322310122222101121224444130044342300444433014544341254453323332322012222410122121101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001081641141614848103221440031331100113333001133330010313300004115114618014688161454122301113313003333110033331100341301005114000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000051210000102100000041000000210000002100000010000000000000000012150000120100001400000012000000120000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001100001044000011330000000000000000000000000000000000000000110100004401000033110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010434400314444003243441033445421434455323355341022322310122222443401004444130044342300444433014544341254453323332322012222410100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000101121220081641110614848413121441034331100113333001133330011343322121101114618004688160154121314113343013333110033331100354311000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000104115001051210000112100001041000000210000002100000010000000005114010012150100121100001401000012000000120000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001100001044000000000000000000000000000000000000000000000000110100004401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011330010434400314444003243441033445421434455323355341022322333110000443401004444130044342300444433014544341254453323332322010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010122222101121220081641110614848004133130031334100111354002141152222410122121101114618004688160131331400143313004531110051141200000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010512100001121000010410000002100000021000000100000000000000000121501001211000014010000120000001200000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000102202001045233410544444304234440011424400000000000000000000000000000000120000004412000044331101343311130000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010443444413544225124544452a4424530b43b4300bd1b3b00d36aab0030adaa3333320333333313323323113223221124221211b32a1114b42a6106da1d8406000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000510000104500001011000020110010d81d10313113511531512531434452311311241551544145551512445411414868331111333345513133555415334451253111554531545514214144111403000000330000003303000033030000330000000300000011010000441400000000124400205141001015100010251400005144000010110000000000000000114144155141445415154415241515215401112011000000000000000000000012114141214114541244411512115121124415350011155400005144000010115501000011000000110200004421000010150000121500005401000011000000000000000000000000000000000000000000000000000000000000000000000000000000000000002122000051344223414544442344434410214444414443340000000000000000000000000100000024010000341311003313310133233300000000000000000000000000000000000000000000000000000000000000000000000010000000100000002000000000000000000000000000000000000000105443243245424524452a542443bb3344d0bbb13330adb64a00d3aaaa1181dd1133333301333312013322120122221101ab124101ab126603dd41683384843633000000000000000000000000000000000000000000000000030000003300000000000051000010250000514400001141000012110020411400124411205141515511334112335515153344555211114454441511415454111154111115441512141233331154313345511533445125311155550155554501545514214144111433030000330300003300000003000000000000000000000011010000441400001015101510251424005144540010111100000000000000000000000000000000154454211544152101511122001001200000000000000000000000000000000012114141224114541244411512115141104415350011155200005144000010115501000011000000110200004421000010150000411500005401000011000000000000000000000000000000000000000000000000000010000000100000001000000000000000000000000000000000000000002202000045233412544444440000000000000000000000000000000000000000000000000000000012000000000000000000000000000000000000000000000000000000000000000000000000000030000000000000001000000041000000510000005200000030000000004234444411424434443444333544223324544432a4424532b43b4324bd1b3bb3331101003311130033320300333313003323110023221100221211002a11140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000510000102500005144d36aabb430adaada10d81d4111311111551155451233441415331151521155152a6136001d84363348683333415133331455353341551433154441331111145400000000000000000300000033000000330100004314000055010000110000000000101100002011000012440020514100101510001025140000514400001011544454211244441511414454511144151515152124151100540100001100000012444115221151212141153512441554001151440000101100000000000000001102000044210000101500001215000054010000110000000000000000000000000000000000000000000021000000510000004100000023000000100000004100000000000000002200000034422301454444244443443421444433444334330000000000000000000000000000000001000000131100001331010023330000000000000000000000000000000000000000000000000000000000000000000000001054000010450000204500000043000000d000000030000000000000000043243233424524332a542433bb334422bbb133abadb64aabd3aaaadd81dd118433330100331201002212010022110100124101001266030041683303843633330000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000051000010250000514410331111101354510041155511135145551144141233115115334115521155151235333314553333514531334414345311414115114451212211153522411554130100004314000055010000110000001102000044210000101500001215000000001011000020110000124400205141001015100010251400005144000010115444441511444454114144155111442115155101241510005401000011000000111451441501101101000000000000000000000000000000000000000000000054010000110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001221001042430031344220444424103344344143344400000000222200004424000044230100343214002244430244433401443434140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000022422444104aa2441021ba431041bbb13061bab63061d1aa1031841d3031515534443424a443a401b43b130114bb14016bab1603aa1d1603d1481301551513030000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010152255005144520010442400104514001051210010122100005141000051215522510125441500424401004154010012150100122101001415000012150000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000102100000011000000210000004100000010000000000000000000000000120100001100000012000000140000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001221001042430031344220444424103344344143344400000000222200004424000044230100343214002244430244433401443434140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000022422444104aa2441021ba431041bbb13061bab63061d1aa1031841d3031515534443424a443a401b43b130114bb14016bab1603aa1d1603d14813015515130300000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000101522550051445200104424001045140010512100101221000051410000512155225101254415004244010041540100121501001221010014150000121500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001021000000110000004100000021000000100000000000000000000000001201000011000000140000001200000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001100001044000011330010434400314444000000000000000000000000110100004401000033110000443401004444130000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003243441033445421434455323355341022322310122222101121220081641144342300444433014544341254453323332322012222410122121101114618000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010614848413321441032331100413333001133330041333300103133000031134688160154123314113323013333140033331100333314003313010031130000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000512100001041000000210000002100000041000000100000000000000000121500001401000012000000120000001400000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000110000104400001133001043440031444400000000000000000000000011010000440100003311000044340100444413000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000324344103344542143445532335534102232231012222210112122008164114434230044443301454434125445332333232201222241012212110111461800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001061484841332144103233110041333300113333004133330010313300003113468816015412331411332301333314003333110033331400331301003113000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000051410000102100000021000000410000002100000010000000000000000014150000120100001200000014000000120000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000002122000051344223414544442344434410214444414443340000000000000000000000000100000024010000341311003313310133233300000000000000000000000000000000000000000000000000000000000000000000000010000000100000002000000000000000000000000000000000000000105443243245424524452a542443bb3344d0bbb13330adb64a00d3aaaa1181dd1133333301333312013322120122221101ab124101ab126603dd41683384843633000000000000000000000000000000000000000000000000030000003300000000000051000010250000514400001141000012110020411400124411205141515511334112335515153344555211114454441511415454111154111115441512141233331154313345511533445125311155550155554501545514214144111433030000330300003300000003000000000000000000000011010000441400001015101510251424005144540010111100000000000000000000000000000000154454211544152101511122001001200000000000000000000000000000000012114141224114541244411512115141104415350011155200005144000010115501000011405400110245504421004510150000411500005401000011000000000000000000000000000000000000000000000000000000000000000000000000000000000000002122000051344223414544442344434410214444414443340000000000000000000000000100000024010000341311003313310133233300000000000000000000000000000000000000000000000000000000000000000000000010000000100000002000000000000000000000000000000000000000105443243245424524452a542443bb3344d0bbb13330adb64a00d3aaaa1181dd1133333301333312013322120122221101ab124101ab126603dd41683384843633000000000000000000000000000000000000000000000000030000003300000000000051000010250000514400001141000012110020411400124411205141515511334112335515153344555211114454441511415454111154111115441512141233331154313345511533445125311155550155554501545514214144111433030000330300003300000003000000000000000000000011010000441400001015101510251424005144540010111100000000000000000000000000000000154454211544152101511122001001200000000000000000000000000000000012114141224114541244411512115141104415350011155200005144000010115501000011000500115244054421505410150000411500005401000011000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001221001042430000000000000000000000000000000000000000222200004424000044230100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000031344220444424103344344143344422422444104aa2441021ba431041bbb13432140022444302444334014434341434443424a443a401b43b130114bb1401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003061bab63061d1aa1031841d10541412303313510034515500112255005144526bab1603aa1d1603d14813012141450115313303551543005522110025441500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010442400104514000051210000102100001041000000210000002100000010424401004154010012150000120100001401000012000000120000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000010440000113300000000000000000000000000000000000000001101000044010000331100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000104344003144440032434410334454214344553233553410223223101222224434010044441300443423004444330145443412544533233323220122224101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001011212200816411006148481031214421313311101133330021313300413233221211011146180046881600541213011133131233331101331312003313140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001014330010c11500005121000010210000104100000021000000210000001033410100511c0100121500001201000014010000120000001200000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000102202001045233410544444000000000000000000000000000000000000000000000000120000004412000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000304234440011424410443444413544225124544452a4424530b43b4300bd1b3b44331101343311133333320333333313323323113223221124221211b32a11140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000510000104500d36aab0030adaa0010d81d1031311351153151253143445231131124155154b42a6106da1d840641486800113133034414330322513333115233334144311300000000000000000000000000000000000000000000000011010000551500000000101100002011000012440020414100101410001024140000415500001011414555151244542111414415414144541514441524141521450111001100000012111133224114551244511521115121125515352211155400004155000010114501000011000000110200004421000010140000121400004501000011000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000333300301221001342430000000000000000000000000000000000000000222200004424030044233100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000031344220444424103344344143344422422444104aa2441021ba431041bbb13432140022444302444334014434341434443424a443a401b43b130114bb1401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000061bab60061d1aa1031841d10541412003313511034515500112255005144526bab1600aa1d2600d1481301214145011531330055154301552211002544150000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001044240010451400005121000010410000102100000021000000410000001042440100415401001215000014010000120100001200000014000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001221001042430000000000000000000000000000000000000000222200004424000044230100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000031344220444424103344344143344422422444104aa2441021ba431041bbb13432140022444302444334014434341434443424a443a401b43b130114bb1401000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000061bab60061d1aa1031841d10541412003313511034515500112255005144526bab1600aa1d2600d14813012141450115313300551543015522110025441500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010442400104514000051410000102100001021000000410000002100000010424401004154010014150000120100001201000014000000120000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000010440000113300000000000000000000000000000000000000001101000044010000331100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000104344003144440032434410334454214344553233553410223223101222224434010044441300443423004444330145443412544533233323220122224101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001011212200816411006148481031214421314311103133330031333300333333221211011146180046881600541213011134131233331301333312003333140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003033330010431500005141000010210000102100000041000000210000001033430100511401001415000012010000120100001400000012000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001100001044000011330000000000000000000000000000000000000000110100004401000033110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010434400314444003243441033445421434455323355341022322310122222443401004444130044342300444433014544341254453323332322012222410100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000101121220081641100614848103121442131431110313333002133330041333322121101114618004688160054121301113413123333130133331300333333000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000103433001041150000512100001041000010210000002100000041000000103333030051340100121400004401000042010000120000001400000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000102202001045233410544444000000000000000000000000000000000000000000000000120000004412000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000304234440011424410443444413544225124544452a4424530b43b4300bd1b3b44331101343311133333320333333313323323113223221124221211b32a11140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000510000104500d36aab0030adaa0010d81d1031311351153151253143445231131124155154b42a6106da1d84064148680011313303441433032251333311553333414431130000000000000000000000000000000000000000000000001101000055150000000010110000201100001255002041510010141000102451000041550000101141455515124454211141441541414454151444152114152145011100110000001211413322411455124451152111514112441534221115520000415500001011450100001140540011024550442100451014000021140000450100001100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000102202001045233410544444000000000000000000000000000000000000000000000000120000004412000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000304234440011424410443444413544225124544452a4424530b43b4300bd1b3b44331101343311133333320333333313323323113223221124221211b32a11140000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000510000104500d36aab0030adaa0010d81d1031311351153151253143445231131124155154b42a6106da1d840641486800113133034414330322513333115533334144311300000000000000000000000000000000000000000000000011010000551500000000101100002011000012550020415100101410001024510000415500001011414555151244542111414415414144541514441521141521450111001100000012114133224114551244511521115141124415342211155200004155000010114501000011000500115244054421505410140000211400004501000011000000"],
    [0xF549D4, "0e530000c51807258b390f46e5342951a96a78739b3e9f5bff7f6f29593a0000", "0e5300004310851ce82c6d4167280d49f469fa769b3e9f5bff7f6f29593a0000"],   // personagem 657..665 nas cores do Greavard (cabelo/roupa escuros, cachecol roxo); fonte hack-fonte/nuvem/greavard/cores657.py
    [0x1EC51D8, "10200000000e530000c5180725008b390f46e534295100a96a78739b3e9f5b00ff7f6f29593a0000", "10200000000e5300004310851c00e82c6d4167280d4900f469fa769b3e9f5b00ff7f6f29593a0000"],   // personagem nas cores do Greavard: paleta da luta (imagem de costas/frente); fonte hack-fonte/nuvem/greavard/cores657.py
    [0x1EC7A00, "10200000000e530000c5180725008b390f46e534295100a96a78739b3e9f5b00ff7f6f29593a0000", "10200000000e5300004310851c00e82c6d4167280d4900f469fa769b3e9f5b00ff7f6f29593a0000"],   // personagem nas cores do Greavard: paleta da luta (imagem de costas/frente); fonte hack-fonte/nuvem/greavard/cores657.py
    [0x52604, "08260508", "00e4ff09"],                   // tabela do switch -> 0x09FFE400
    [0xA5628, "00b50004010c0b1c", "0049084761efb409"],   // GetAbilityName -> 0x09FFE080
    [0x247C4C, "b0715308", "00eaff09"], [0x284704, "b0715308", "00eaff09"], [0x284748, "b0715308", "00eaff09"],
    [0x297700, "ac765308", "00f0ff09"],
    [0xF40AC, "e8b94608", "00f6ff09"],                   // animações gerais -> 0x09FFF600 (com a 60, "Haze roxo")
    [0x46AC48, "fc854908", "00f8ff09"],                   // animação do Razor Leaf -> 0x09FFF800 (folhas roxas se for a Arboliva)
    // a Nuvem Tóxica também tem o efeito da Merciless (crítico garantido em alvo envenenado), sem mostrar: o teste da
    // Merciless no cálculo de crítico (0x0806DB9C) reescrito no mesmo espaço para aceitar 196 ou 319
    [0x6DB98, "0b4b9c460898c42814d17800c0194001614650314018006888210840002809d0",
              "0b4b9c460898c42802d0ff38402811d17800c0194001c018006d8821084009d0"],
    // Arboliva (espécie 1259) é a dona da Nuvem Tóxica: Seed Sower/-/Harvest -> Nuvem Tóxica nas 3, e o desenho novo
    // do usuário (folhas roxas pontiagudas, tronco magenta): imagem de frente e paleta (a de costas usa a mesma paleta)
    [0x553D28, "0d0100008b00", "3f013f013f01"],
    [0x4FA720, "b0e4b509", "00c0fe09"],                   // imagem de frente -> 0x09FEC000
    [0xBFC57C, "a86600002c1f071ae40c1757ff7b8a259327460c192a8b1cf1283519aa100000",
               "a866000093602b300410fc62ff7b882cfa780408b8480d2056382c2c230c0000"],   // seguidor no mapa: paleta roxa
    [0x11CCE6B, "01", "02"],                              // ícone: usa a paleta 2 de ícones (tem roxos)
    // Sirfetch'd (865) preto e dourado com olhos dourados brilhando; fonte: hack-fonte/nuvem/sirfetchd/sirfetchd.py
    [0x1C66E58, "10200000005353651d8e223437004208af35ff7fd75a004b29e410062e721900f75e7d0a3f17ff7f", "10200000005353651d8e22343700000085186b31c720006310e410062e2e0d000825f6093e27bf43"],   // paleta da luta (frente, costas, resumo, Pokédex): preto e dourado, cor 15 = olhos brilhando; a shiny não muda
    [0x4F9AD0, "aceeb409", "88c5fe09"],   // imagem de frente com olhos novos (sobrancelha brava + olho dourado) -> logo depois da Arboliva
    [0xBC4F1C, "7f0022194b29a3258c2d2100f41d4d165616111f3f1b1036944e944e9c739c73", "7f0022196310a325851821002e0d4d16f609111f3e27a61cc72008256b316b31"],   // seguidor no mapa: paleta preta e dourada
    [0x1D51EFC, "00000f0000f0f50000f0f500004ff500004ff400005ff400f054f400f045f5000000000000000000000000000000000000000000000000000000f0f000003fef0000000000000000000000000000000000000000ff000000f3000000330f00000000000000000000000000000000000000000000000000000000000000000000f055f400f044f500005f540f005f550f005f540f005f540f003f340f00f023f300003f2e00f033e300003fe30000ff3300f0333300ef322300ff2eeef0c3efff330f00f0e3f200cf23f200cf330ff0cc33f3f0ccee230fcf32e20fcfffe2f45f000000000f0000000f0000000f000000fc000000fc000f00fcf0f400cc4ff40000f033f300f033f200f023f200002fe200f02e3e003fe222003fe32e00f0e3e2f0eeaa32aeaaaaaaaee99e99e22ee2ee2e2e3e32e33ee323e2e33332e2e332333c224e55eae2ee543ee244ee3323eec533e34e5533e344543323ee442322e2e4e545f400ceee0f00cccef50fccce450fececf500e5e54e0f5ee5e50f44eef400003ff22e00ff0fff000000f0000000cf000000ff0000000000000000000000003ef3ef22ce0ff0eecc0f9f99ff00f0ff0000000000000000000000000000000022222f4ef2f2f04ffef900f09faa0f00fffa0f00000f00000000000000000000444efe00e4440f00f4440f000f4f0f0000f00000000000000000000000000000000000000000f00000005f0f00005f0f00f0540f00f0440f00f0450f004f450f000000000000000000000000000000000000000000000000000000000000f0f0000000000000000000000000000000000000000000000000ff000000f30000000000000000000000000000000000000000000000000000000000000000000000005f540f005f450f004f540f00f045f500f055f500f045f500f045f500f043f300003fef00003f2e00f033e300003fe30000ff3300f0333300ef322300ff2eee330f0000330f000fe3f2f0fc23f2f0fc330fcffc33f3cfcceef3ffcc32eeffcc00000000000000000000000000000000000000000f0000000ff000000f4f0f0000003f3200003f3300003f2300003f220000f0220000efe200f0232e00f033eeff93efffffeeaa32aeaaaaaaaee99e99ee2ee2eee32e3e32323ee32322ee3332ff4effc539e25455eaee4ee53e4ee4ce33e35ecc33ee54c5334e445533e34ee4fc440f005e440f00ecfe0000ec5cff00ec5cf400ce5e0f005eeef400555efe0000003f2e00f023ef0000fff000000000000000f0000000f000000000000000002eee3233e2f3ef2eeffc9fe9cffcf0fffc0f00000f000000000000000000000023224e4e2222ef44fef9f0449faa0f4ffffa0ff0000f00000000000000000000e44e0f00e4e40f004ef400004ff40000f0f40000000f00000000000000000000", "00000f0000f0f50000f0f500004ff500004ff400005ff400f054f400f045f5000000000000000000000000000000000000000000000000000000f0f000001fff0000000000000000000000000000000000000000ff000000f1000000110f00000000000000000000000000000000000000000000000000000000000000000000f055f400f044f500005f540f005f550f005f540f005f540f001f140f00f0e1f100001fef00f011f100001ff10000ff1100f0111100ff1ee100ffeffff0c1ffff110f00f0f1fe00cfe1fe00cf110ff0cc11f1f0ccffe10fcf1efe0fcffffef45f000000000f0000000f0000000f000000fc000000fc000f00fcf0f400cc4ff40000f011f100f011fe00f0e1fe0000effe00f0ef1f001ffeee001ff1ef00f0f1fef0ffaa1eafaaaaaaaff99f99feeffeffefef1f1ef11ff1e1fef1111efef11e111cee4f55fafeff541ffe44ff11e1ffc511f14f5511f1445411e1ff44e1eefef4f545f400cfff0f00cccff50fcccf450ffcfcf500f5f54f0f5ff5f50f44fff400001ffeef00ff0fff000000f0000000cf000000ff0000000000000000000000001ff1ffeecf0ff0ffcc0f9f99ff00f0ff00000000000000000000000000000000eeeeef4ffefef04ffff900f09faa0f00fffa0f00000f00000000000000000000444fff00f4440f00f4440f000f4f0f0000f00000000000000000000000000000000000000000f00000005f0f00005f0f00f0540f00f0440f00f0450f004f450f000000000000000000000000000000000000000000000000000000000000f0f0000000000000000000000000000000000000000000000000ff000000f10000000000000000000000000000000000000000000000000000000000000000000000005f540f005f450f004f540f00f045f500f055f500f045f500f045f500f041f100001fff00001fef00f011f100001ff10000ff1100f0111100ff1ee100ffefff110f0000110f000ff1fef0fce1fef0fc110fcffc11f1cfccfff1ffcc1effffcc00000000000000000000000000000000000000000f0000000ff000000f4f0f0000001f1e00001f1100001fe100001fee0000f0ee0000fffe00f0e1ef00f011ffff91ffffffffaa1eafaaaaaaaff99f99ffeffefff1ef1f1e1e1ff1e1eeff111eff4fffc519fe5455faff4ff51f4ff4cf11f15fcc11ff54c5114f445511f14ff4fc440f005f440f00fcff0000fc5cff00fc5cf400cf5f0f005ffff400555fff0000001fef00f0e1ff0000fff000000000000000f0000000f00000000000000000efff1e11fef1ffeffffc9ff9cffcf0fffc0f00000f0000000000000000000000e1ee4f4feeeeff44fff9f0449faa0f4ffffa0ff0000f00000000000000000000f44f0f00f4f40f004ff400004ff40000f0f40000000f00000000000000000000"],   // ícone do time: o desenho troca de cor dentro da paleta 1 de ícones (compartilhada)
    // Greavard (1300) preto em cima e cinza escuro embaixo (onde era branco), vela de cera lilás e chama como era; boca aberta
    // roxa por dentro com baba e fumaça roxa. Frente e costas regravadas na compressão smol no mesmo lugar, seguidor (quadros e
    // paleta), ícone; a fumaça sobe, a boca pulsa e a chama clareia pelo código novo em 0x09FEE400 (só cores na tela).
    // fonte: hack-fonte/nuvem/greavard/greavard.py
    [0x1C681C8, "10200000005353f05cb6755a52005f172104cc3d482900ff7ff7625052166b00935aab1877290000",
               "10200000005353f05cb6755a52005f172104736dcc4c00976ab051a51ce724004a2d6830b6759a7e"],   // Greavard: paleta da luta (frente, costas, resumo, Pokédex)
    [0x1B64614, "062028057b2760049d91104242200801411004011b210c4383200442c13008012e28f2febba6b2a67cbc87cd43d784622508590494ac89c0449e54b87a6c8d4457c24f03ce13d5edac8989ead676a98af57225aa5c892a6789130242b860716e76dfcfde0272cc244fbdf7fddac4b2057141320b2b4f6436a81582d07d4813190e445ac9fba5bcc2c82df58ebdfb5d83265acabdbb977edfdaef04a0f5bf93bec9c12787d121700c7ce0b284fbb205509730e5ce052107d9e0f10f634029396337496378bb7b72851c7a52856a4a9c728f629b146cb406b620e0eff009eff00fdee17b76060377067ee753af90ff74eb258b9c46b8a265b2887a00d41b6d52449e8eb6df89df501d6fa449cfd7bec917494828b99c37bb67fbae7cb6ef9e9070121d07014d622a614cbaf5396412541912c78c4ae65ea577852656447629254e5973f0f4c2278b82d38d7376017f75a9188f225cd55d29940d9e7915a8c751418cfbce6b2af3d6b4926f25d1630774dd292b20969cb47c471de5b1911b8b539860509883c079567710b6d17d41dcc73722b9544925b9544b352dd9a2745176d9f071548918b7fc7cedf29c88d492a848a6682152d5604b2b8a8f4c3198b84513b7d1bcae333b15829baf823cead498886b34eeaa4cef5167e31b68b0443024f79a0a95c5be768f74d1fb4edaeae9497a1119422d64349f54714d322a4481e6a588acf3468ecbf52d819e4d8c4fac2b915049d57cfd3987da709defd1600e950580eea2367964a0e5bc825028a68047a3e62c6c21874a42ce212f48f2ee7df33ebff2d0f2fbc3a33edd224d272f890a5e0d08f333d0e5735cb94efd69d273f7c856f60f6b05bbc7e5d4936b93457e11d1285c9a2e709e4a3d5765995e51f0f32d0236ee099868547850ba235869740bebcc060000",
               "06202005fc2338059d7210418120080141100001df1004c18530040303110401700d987ac55a4809043816e491828248e8d932e75ca0a4184e7fc3358c8f41652b3f3e68fd36a0019a845ce81e7591b2fdccc1c94e5c8121bc923feaf37a1410457e13ab77796a5a3fd0c3f18614ba6a00c21d1119685e00e67af64020b1bd66df08777611b40e7b445de181f2bf7b71bd74ee01e4d3f0bdfbfc050ff445f8bd8baf6f51e4f7d2f9374d3223d5597fc47d4c08f58f10ba0ea156529b70d1d1833074380243f684cbe0ff0fe611b5ef9cb07b6a37e844a7208728608b14198b144d1629940a1413a307c056a8e26a43d62c3d49b25d8102d1da0273d5dfef8473fdef777eb5f4000adb845f20046201644ab10304e2fdff7bd8f67f07a13bbf833027e096a6958c4aec63a78f45479d2b200d4c54e1fea9cc9cd616f60b72a178a91f0b325c5ccb8ad1ba2a5c60241d15e3054e71643d310486da6a50a07866393435b101e801045c0502beed78e79a071ffbbe941180c7bd4863f4d22cf47bcb768785b61c8131cb4937edffa70a8953a701f0c335d4d68042530b80f1ff170887a00878318018203f97c9da6413c7ac2436af1d600f9a06b00526a1b3e551209a5a0b9e622a5213fbc80399d2215bd5c8ec1a3aaed7fbc6de03aa28301a887e6306e1ef78fdc77daaf0e6f4084097e2e1ce73071e5befdecfd2b51878c710e1567020e322ecf22230830c1ee3220f88c187c88b30e3b8894c043e571fc3f43a909bc59345624fd6b518bf5bb1802d5264ece0c999e59009c18708f9c4faffd3250695ee12832e7f85c6800d08afff4c322c62094346ca43162dfe07d273f7c856f60f6b05bbc7e5d4936b93457e11d1285c9a2e709e4a3d5765995e51f0f32d0236ee099868547850ba235869740bebcc060000"],   // Greavard: imagem frente (smol, 604 de 660 bytes)
    [0x1C2DD04, "06208c05f12718066081104181200801411004011f2108824210044182300c012f24cac6f635a92304f874f38f90afd997f4e714bae4186fbb573fa67965a6176fcfb7cd1b90e091fccdddabee51e2257cd1044df64582e3412295155eefe9f1d4ebcd574e3e69527caadd54fee47391848f12a47d14a51de97ffca75aaa2d020fb6dd3cd9616cbdda3c5edc3db1083564a322139fa4b1bb27ea9ea83bea35590e08d860459b077dde3d98b22904dc07e5bde5b4777d02f4dd6740773548a8a08b99363a1824e77d2af3e44c2c4953f741d3ffc1f151623e10cc3ee21506a23822508a80079068f92eb9e28915ae741345c78bc67e43e7ef3073b4b143c4a15cc6571491a437b26abcaf69d03921b6406251427217273f319ed2a81833eae12b86889377bc7384d72ef0f292b325b50f46e362aeb5b2882ab9c2642a851b8a05aa272753cabc15442543a1a0893a82e0ea91ac8a0652e4ef8f73a8e5382f692e06df75710268f45f7820e0ed389018c7f88ac67e24c9c0448ef720003ed271be0335497e1920adb08ae8d38f986921d24d40ba5991e9af1c340f229a68a289a86d229a42b3a0701e452b5fd127e6328fd8e6874c921ad9aab66820295234b1d1d484f68300a1ee35515e89b5eab6ac5aa72aeb2c911151caa374b73db6ae2df33a67d5c0d5aa628c5cb33e69cd09c37419318e38218fec439b0e669cb218cee3d953ce300bdaead5af69b70414d8e195bebc269abbe2ba5842ffad7efc7ec43640600978a54fa4bc8a68d143b216d15185855e8131c39dd09d0fd434ce946805ae9c03179664c1810b0b6c1023e488a091f2288ec439e2e60e511c2acf8fc1726d7997ff774c0a1d2e976248c90af90745a5ed3168f0d8479d9aca0844df08a48c40544e5466a4444979cbab73f256230a3d7794ed8094f430ec3d02",
               "0620e804b22118075f720c4181200401411004016211044183100441021104016f904b43a1dc9e4f1adaeaf4cf8772138ef32bc70e88f92a2ba653b24bc210c0191cfce5302daa58ef56dc60e2b7362dd61685c7e925a36c6dca3d1c2f07acb1c7122d602444f068136110dba33bef2b6b17865b3d1d88fab505b3d619ae575c47cdda770d11da258f6c6d7b455107ba0f40b6e986167670453a8002ea96a346e2e154e2e6b3c595f2b7790e181e3877ff6deefaa53fb512c3f139bd771fedbb378eb2fa8d276337cf914cc9998bf6c99178eabadf249e628a56c17241e8d608fd27fafc600919841c921230c6647c93a03f072b35e95bd0aa23e33b8ad37db4af1e3af9ca99922dd370d5e3bec6c49e7b0ed85b804cca826fca5bd15b02981e20b402a0b378b62d39949328c5d2a2a7458b59007963340bc68d1f6d3bf2e9fc38884ffb380d115b1801de15b37c8920d7f181378670eb35184a4971ec81142924eb1874cc29a2cadb4277e791124fb53016f5366dd5aeb9e361172a25ef5aa8546cb0492d272e8c24bd94657a61911c75839ba44cd5e264d7b8a6ea9a77ba6e439ca38bf19c2db010d80227b87242300cab6454cae765b0bf982fa2f868e9a9978c8513763035417e0e93dbe92db557bc39d3c9b3d66369fb65b9b334ab16ccb65fab8c62eb05b53feb1fced638dec5ae4aedaa2464657d36a6ad491a43100e5f26a8c3190c22ce7f0b4c728be574bd25eae9e9882037ccf01d0e00a0054c1e38a492e0aa1bb6551456b4217748bc0ec7ad7bcb010000009d0fd434ce946805ae9c03179664c1810b0b6c1023e488a091f2288ec439e2e60e511c2acf8fc1726d7997ff774c0a1d2e976248c90af90745a5ed3168f0d8479d9aca0844df08a48c40544e5466a4444979cbab73f256230a3d7794ed8094f430ec3d02"],   // Greavard: imagem costas (smol, 568 de 668 bytes)
    [0xC13C58, "46465032b9b9afcda8080000000202062800000028020080b0020000b0040080bc050000bc0700800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000210000003100001034000000410000551600505967009595780000000001000000120000002301000014000000615500007695050087595900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000f00058aa998095aaaa7885a98958989995508a59a9af8a95aa6f5aa9de67569fea99aa8500aaaa5908989a5887599989859a95a805aa59a8faed9aa5f6aef96576000000000000000000000000000000000000000000000000000000000f0000000000005000000000000000000000000000000000000000000000000000000000678ffa98758fa98a759595995098599500a8aa5800686708008088000000000089aff876a89af85799595957599589058577870000880800000000000000000005000000000000000000000000000000000000000000000000000000000000000200040005020d0200000000000000100000002100001032000000410000551600505967009595780100000012000000130000004301000014000000615500007695050087595900678ffa98758fa98a75959599509859950078775800808800000000000000000089aff876a89af857995959575995890585aa8a0080768600008808000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000010000001200000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000210000103200000041000050160000506700008578005099890095aa991300000043010000140000006105000076050000875800009899050099aa590000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000c0000000500000000050a9abaa50baaaaaa5baa9aaac8a99996cba8888675ca87a675caa7a7585aaa8aaba9a05aaaaab05aa9aab5a9999a8ca8788abc6768ac57676aac57689aa585700000000000000000000000000000000000000000c000000050000000000000000000000000000000000000000000000000000000000000000000000000000007595aa9a506599aa005876990098656500505759005066050000550000000000a8aa5957aa9956059967850056568900557708000055000000000000000000000000000000000000000000000000000000000000000000000000000000000000040008000102050209020d0200000000000000000000000000000000000000000000000000000010000000210000000000000000000000000000000000000000000000000000000001000000000000310000103400000041000050160000506700008578005099890095aa991200000023010000140000006105000076050000875800009899050099aa590050a9abaa50baaaaaa5baa9aaac8a99996cba8878675ca867675caa677585aa98aaba9a05aaaaab05aa9aab5a9999a8ca8888abc6a78ac576a7aac5768aaa58577595aa8a506599aa005876990098656500807755000055000000000000000000a9aa5957aa9956059967850056568900957505005066050000550000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001012000021130010324300004114005016610050677600007557005589980000000000000000010000000000000005000000050000000000000005000070000000000000000000000000000000000000000000000000000000000700000000000000000000000000000000000055000050ed000050aa000050af000050f950aa9a99959aaaa985899a89aa889889aaaa8f89aaffaff8ffafaa99aaaa9a59b9000068ba000068aa05808aaa5a0098aaf655956af6aa596f77af9a6f77a5aa0700000008000000000000000800000008000000080000000500000005000000000000950000005000000000000000000000000000000000000000000000000099aa9995959959995055659700505677000095550000686600008055000000007f57aa9a75a5999957996776766665955665555555506556000058050000000055000000760500005600000055000000000000000000000000000000000000000300070006020a020d03000000000000000000000100000000000000050000000500000000000000050000000000000000000000000000000000000000000000000000000000000077000000b9000080ba000000aa050000aa5a0080aaf655956af6aa596f77af9a6f77a5aa7600000068080000a8080000890000000800000008000000050000000500000099aa9995959959995055659700505677009995558066560000580500000000007f57aa9a75a59999579967767666659556655595555085660000005800000000550000007605000056000000550000005a000000560000000500000000000000",
               "46465032b9b9afcda8080000000202062800000028020080b0020000b0040080bc050000bc0700800000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000210000003100001034000000410000551600505967009595780000000001000000120000002301000014000000615500007695050087595900000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000f00058aa998095aaaae885a98958989995508a59a9af8a95aacf5aa9dfce5c9ffa99aa8500aaaa5908989a588e599989859a95a805aa59a8fafd9aa5fcaff9c5ec000000000000000000000000000000000000000000000000000000000f0000000000005000000000000000000000000000000000000000000000000000000000ce8ffa98e58fa98ae59595995098599500a8aa5800c8ce08008088000000000089aff8eca89af85e9959595e5995890585ee8e0000880800000000000000000005000000000000000000000000000000000000000000000000000000000000000200040005020d0200000000000000100000002100001032000000410000551600505967009595780100000012000000130000004301000014000000615500007695050087595900ce8ffa98e58fa98ae59595995098599500e8ee5800808800000000000000000089aff8eca89af85e9959595e5995890585aa8a0080ec8c00008808000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000010000001200000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000210000103200000041000050160000506700008578005099890095aa991300000043010000140000006105000076050000875800009899050099aa590000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000f0000000500000000050a9abaa50baaaaaa5baa9aaaf8a9999cfba8888ce5fa8eace5faaeae585aaa8aaba9a05aaaaab05aa9aab5a9999a8fa8e88abfcec8af5ececaaf5ec89aa585e00000000000000000000000000000000000000000f00000005000000000000000000000000000000000000000000000000000000000000000000000000000000e595aa9a50c599aa0058ec990098c5c500505e590050cc050000550000000000a8aa595eaa995c0599ce85005c5c890055ee08000055000000000000000000000000000000000000000000000000000000000000000000000000000000000000040008000102050209020d0200000000000000000000000000000000000000000000000000000010000000210000000000000000000000000000000000000000000000000000000001000000000000310000103400000041000050160000506700008578005099890095aa991200000023010000140000006105000076050000875800009899050099aa590050a9abaa50baaaaaa5baa9aaaf8a9999cfba88e8ce5fa8cece5faacee585aa98aaba9a05aaaaab05aa9aab5a9999a8fa8888abfcae8af5ecaeaaf5ec8aaa585ee595aa8a50c599aa0058ec990098c5c50080ee55000055000000000000000000a9aa595eaa995c0599ce85005c5c890095e5050050cc0500005500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010120000211300103243000041140050166100506776000075570055899800000000000000000100000000000000050000000500000000000000050000e0000000000000000000000000000000000000000000000000000000000e00000000000000000000000000000000000055000050fd000050aa000050af000050f950aa9a99959aaaa985899a89aa889889aaaa8f89aaffaff8ffafaa99aaaa9a59b90000c8ba0000c8aa05808aaa5a0098aafc5595cafcaa59cfeeaf9acfeea5aa0e00000008000000000000000800000008000000080000000500000005000000000000950000005000000000000000000000000000000000000000000000000099aa9995959959995055c59e00505cee000095550000c8cc0000805500000000ef5eaa9ae5a599995e99ceececccc5955cc555555550c55c000058050000000055000000ec0500005c00000055000000000000000000000000000000000000000300070006020a020d030000000000000000000001000000000000000500000005000000000000000500000000000000000000000000000000000000000000000000000000000000ee000000b9000080ba000000aa050000aa5a0080aafc5595cafcaa59cfeeaf9acfeea5aaec000000c8080000a8080000890000000800000008000000050000000500000099aa9995959959995055c59e00505cee0099955580cc5c000058050000000000ef5eaa9ae5a599995e99ceececccc5955cc55595555085cc000000580000000055000000ec0500005c000000550000005a0000005c0000000500000000000000"],   // Greavard: seguidor no mapa (quadros)
    [0xC14500, "0e53335d166a5e37996e0000bd77d75e8a395152166ba518c6200721c620c620",
               "0e53335d166a5e37996e0000976ab0516414a51ce7246310ce3d420c4a2d6310"],   // Greavard: seguidor no mapa (paleta)
    [0x1D71AFC, "000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000b00000000000000000000000000000000000000000000000000b000000bc00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000cb0000b09c0000b08c0000001f0000f0330000005f00f0ff33005f5535b8000000c90b0000c90b0000f1000000330f00f0f500003ff300003f55ffff54000000000000000000000000000000000f0000000f0000000f0000000f000000000000000000000000000000000000f0000000f0000000f0000000f000000000f0555455f0e55554ef5eee55ff55455e554544e44ff4f414f55f5f4f5f454444555e55fe555e55f45ef545f4e4f544f535fee455331322ff3133f1f431f32ffe000000000000000000000000000000000f0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000f0444efef0f4f1f1000f0f0f0000000000000000000000000000000000000000eef3f00fe2ff0000ff00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000b0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000cb000000cb0000b09c0000b08c0000001f0000f0330000005f00f0ff330b000000b8000000c90b0000c90b0000f1000000330f0000f50000f0f300003f0000000000000000000000000000000000000000ff000000f3000000f300000000000000000000000000000000000000000000f0000000f0000000f0000000f0005f5535f0555455f0e55554ef5eee55ff55455e554544e44ff4f414fdafaf4f55ffff54555e55fe555e55f45ef545f4e4f544f535fee455331322ff3133f1f40f000000000000000000000000000000000000000f0000000000000000000000000000f000000000000000000000000000000000000000000000000000000000d55a5a445f454444f0444efef0f4f1f1000f0f0f00000000000000000000000031f32ffeeef3f00f15ff0000ff000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
               "000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000b00000000000000000000000000000000000000000000000000b000000bc00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000cb0000b09c0000b08c000000bf0000f0cc000000bf00f0ff1100efee1eb8000000c90b0000c90b0000fb000000cc0f00f0fb00001ff100001feeffffef000000000000000000000000000000000f0000000f0000000f0000000f000000000000000000000000000000000000f0000000f0000000f0000000f000000000f0eeefeef0feeeefffefffeeffeefeefeefeffffffffff1ffeefefffeffeffffeeefeeffeeefeeffeffefefffffefffe1effffee111111ff1111f1ff11f11fff000000000000000000000000000000000f0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000f0fffffff0fff1f1000f0f0f0000000000000000000000000000000000000000fff1f00ff1ff0000ff00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000b0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000cb000000cb0000b09c0000b08c000000bf0000f0cc000000bf00f0ff110b000000b8000000c90b0000c90b0000fb000000cc0f0000fb0000f0f100001f0000000000000000000000000000000000000000ff000000f1000000f100000000000000000000000000000000000000000000f0000000f0000000f0000000f000efee1ef0eeefeef0feeeefffefffeeffeefeefeefeffffffffff1ffdafafffeeffffefeeefeeffeeefeeffeffefefffffefffe1effffee111111ff1111f1ff0f000000000000000000000000000000000000000f0000000000000000000000000000f000000000000000000000000000000000000000000000000000000000deeaeaffeffefffff0fffffff0fff1f1000f0f0f00000000000000000000000011f11ffffff1f00f1eff0000ff000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"],   // Greavard: ícone do time
    [0xF19F4, "30b5114c217a8025",
               "004b184701e4fe09"],   // Greavard: fumaça se mexendo: TransferPlttBuffer chama o código novo
    // Pokémon que segue continua junto na Mach/Acro Bike (antes sumia); fonte: hack-fonte/nuvem/moto/seguidor_moto.py
    [0xCBEC4, "9bf1f6f9", "c046c046"],   // seguidor na moto: Mach: não tira o seguidor ao montar
    [0xCBEF4, "9bf1def9", "c046c046"],   // seguidor na moto: Acro: não tira o seguidor ao montar
    [0x2678DE, "fff7b7fa", "0020c046"],   // seguidor na moto: atualização por quadro: não tira o seguidor na bike
    [0x266EAE, "fff7cfff", "0020c046"],   // seguidor na moto: cria o seguidor também na bike
    [0x26B814, "c4b82608", "00e6fe09"],   // seguidor na moto: passo 0x29 da Acro: seguidor anda junto, rápido
    [0x26B818, "c4b82608", "00e6fe09"],   // seguidor na moto: passo 0x2A da Acro: seguidor anda junto, rápido
    [0x26B81C, "c4b82608", "00e6fe09"],   // seguidor na moto: passo 0x2B da Acro: seguidor anda junto, rápido
    [0x26B820, "c4b82608", "00e6fe09"],   // seguidor na moto: passo 0x2C da Acro: seguidor anda junto, rápido
    [0x26B824, "c4b82608", "20e6fe09"],   // seguidor na moto: passo 0x2D da Mach no máximo: seguidor anda junto, rápido
    [0x26B828, "c4b82608", "20e6fe09"],   // seguidor na moto: passo 0x2E da Mach no máximo: seguidor anda junto, rápido
    [0x26B82C, "c4b82608", "20e6fe09"],   // seguidor na moto: passo 0x2F da Mach no máximo: seguidor anda junto, rápido
    [0x26B830, "c4b82608", "20e6fe09"],   // seguidor na moto: passo 0x30 da Mach no máximo: seguidor anda junto, rápido
    // Poké Ball comum pega qualquer Pokémon (lendário ou não) com a vida no vermelho; fonte: hack-fonte/nuvem/captura/captura.py
    [0x886AC, "8268117a7f200840", "0049084781e6fe09"],   // Poké Ball pega qualquer um no vermelho: desvio no handleballthrow; fonte hack-fonte/nuvem/captura/captura.py
    // Bola do Greavard: a Dusk Ball (saída roxa) com o desenho da Beast Ball, preta com roxo neon; fonte hack-fonte/nuvem/greavard/bola_beast.py
    [0x5C6168, "1464a809", "4476a809"],   // bola do Greavard: Dusk Ball usa o desenho da Beast Ball; fonte hack-fonte/nuvem/greavard/bola_beast.py
    [0x1A86414, "108001002800006001bb00024400b000626600b02232004b022262006b2296801c00404400044634", "1020000000ff7f5f7f6310c620008518082d6c39fe7d00387d905c00004a31082208000010010000"],   // bola do Greavard: paleta com as cores do Greavard (no lugar da imagem antiga da Dusk); fonte hack-fonte/nuvem/greavard/bola_beast.py
    [0x5C6240, "1865a809", "1464a809"],   // bola do Greavard: Dusk Ball usa essa paleta; fonte hack-fonte/nuvem/greavard/bola_beast.py
    // Poder secreto do Greavard/Houndstone do jogador (sem nome): queda causada por outro vira aumento e quem atacou perde o mesmo (oculto), copia aumentos dos adversários, brilho roxo
    [0x81800, "3bd17e2d2ad14846", "0049084701c7ff09"],   // poder secreto do Greavard: desvio A; fonte hack-fonte/nuvem/greavard/reverso.py
    [0x73848, "002815d17e2c09d1", "004b184779c7ff09"],   // poder secreto do Greavard: desvio B; fonte hack-fonte/nuvem/greavard/reverso.py
    [0x739DC, "434643430e481b18", "004b1847bdc7ff09"],   // poder secreto do Greavard: desvio C; fonte hack-fonte/nuvem/greavard/reverso.py
    [0x81DD8, "201cd6f71bfd9121", "004908471fc8ff09"],   // poder secreto do Greavard: desvio D; fonte hack-fonte/nuvem/greavard/reverso.py
    [0x57AD0, "91214900884225d1", "004908473fc8ff09"],   // poder secreto do Greavard: desvio E1; fonte hack-fonte/nuvem/greavard/reverso.py
    [0x57B18, "5a710c4801f0f2f8", "0048004757c8ff09"],   // poder secreto do Greavard: desvio E2; fonte hack-fonte/nuvem/greavard/reverso.py
    [0x59D54, "fef75efd91214900", "0049084787c8ff09"],   // poder secreto do Greavard: desvio F; fonte hack-fonte/nuvem/greavard/reverso.py
    [0x737F8, "917e072008401818", "00490847a5c8ff09"],   // poder secreto do Greavard: desvio G; fonte hack-fonte/nuvem/greavard/reverso.py
    [0x54220, "95164b08", "d0c9ff09"],   // poder secreto do Greavard: Speed Boost do inimigo também é copiado (script novo); fonte hack-fonte/nuvem/greavard/reverso.py
    // Greavard adora veneno (oculto): envenenado ganha a vida que devia perder; golpe com chance de envenenar sempre envenena ele; o veneno some no fim da batalha
    [0x4EE48, "89124b08", "f6faff09"],   // Greavard adora veneno: fim do turno envenenado: script novo; fonte hack-fonte/nuvem/greavard/veneno.py
    [0x4EF18, "89124b08", "f6faff09"],   // Greavard adora veneno: fim do turno envenenado: script novo; fonte hack-fonte/nuvem/greavard/veneno.py
    [0x71734, "1048018829200840", "004a104701fbff09"],   // Greavard adora veneno: chance de envenenar o Greavard = 100%; fonte hack-fonte/nuvem/greavard/veneno.py
    [0x47EE8, "f0b5474680b41c48", "004b184743faff09"],   // Greavard adora veneno: fim da batalha: tira o veneno; fonte hack-fonte/nuvem/greavard/veneno.py
    [0x1999450, "0294990903000000", "c0a1ff0904000000"],   // Greavard inicial: página GEN. 10 com o Greavard na 4ª casa; fonte hack-fonte/nuvem/greavard/inicial.py
    [0x2BFFE4, "b95d1008", "d1a1ff09"],   // Greavard inicial: special 830 (dá o inicial): Greavard ganha a Possessao; fonte hack-fonte/nuvem/greavard/inicial.py
    // Golpe Possessao do Greavard (no lugar do Veevee Volley 688, que ninguém aprende): entra no inimigo e, no turno seguinte, você escolhe o golpe dele
    [0x53EDB4, "770001000014000000000000000000010000008000000000", "8d010007000a000000000502000000000000000000000000"],   // Possessao: dados do golpe 688 -> Possessao (Fantasma, status, PP 10, prioridade +5); fonte hack-fonte/nuvem/greavard/possessao.py
    [0x51B68A, "d0d9d9ead9d900d0e3e0e0d9edff000000", "cae3e7e7d9e7e7d5e3ffffffffffffffff"],   // Possessao: nome; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x46B5DC, "111f4808", "da394908"],   // Possessao: animação = a do Memento; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x4A9FC8, "fed24a08", "bbfdff09"],   // Possessao: efeito 0x18D -> script da Possessao; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x12DBB64, "a2722c09", "c4f8ff09"],   // Possessao: descrição curta; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x12DC8A4, "a67b2d09", "00feff09"],   // Possessao: descrição longa; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x469FC, "f0b557464e464546", "004b18477180ff09"],   // Possessao: desvio: escolhas do turno 2; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x91782, "0f49fd20087007204870", "01490847c04611f9ff09"],   // Possessao: desvio: nome do inimigo em "O que ... vai fazer?"; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x4CD18, "1148a90009181148", "004800471bfdff09"],   // Possessao: desvio: mensagem do descanso no lugar de sem PP; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x1D5BD4, "0149ff2008700ae0842d0202", "014e09e008700ae0c5fdff09"],   // Possessao: texto 745 = mensagem do descanso; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x68118, "8918086830bc02bc", "0048004753cffe09"],   // Possessao: tipos: no golpe em si mesmo só a fraqueza conta; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x538F60, "31d80608", "01cafe09"],   // Possessao: ppreduce: roubo geral troca o atacante; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x538F54, "45c20608", "8bcefe09"],   // Possessao: attackcanceler: inimigo possuído ataca a si mesmo; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x44608, "f0b54f464646c0b4", "004b184761f8ff09"],   // Possessao: desvio: fim do turno; fonte hack-fonte/nuvem/greavard/possessao.py
    [0x1A8643C, "0b003333010b003633b50049000300008b3679004b88790000b0349400b03544b0002933402e20019753b800009788b50059530b005d5500033310658074c001aa001d80307fb03293004b8379e9c01c2083107f3900039738007f004b58950080b5bb00045bbbbb004b0003b043a000033360875985b500bb075b0800bbbb0007100300bf7055003b8087002b88bb0080d2103b0003b80003bbb200032291000f3b22001c00bb88000350bb10430b00038b00bb2bb3301e22000f101900b0007f107bb6b07f3b201c10675b1037107fb482207f443b0b003b407f001020000000ff7f0000ae414a310046276622d3479f120012015f019031082120", "f0b52748067827480778301c00f041f8041c381c00f03df8051c234a0023191c0c31605cd054685c60540133082bf6d11e4a0023191c2531605cd054685c60540133042bf6d12878194a1070687850707801b100084301210843164a107016480068047815480068057815480268154803680135a54205da505db842f9d10d205855f6e71049086805300860f0bc01bc00470e490968602250434018704700bf043202020532020276ff0302e9ff0302edff030274ff0302446a040898730408506a0408486a04080c320202908708082000250081008200830098009d00c700e8008c01b7010000000203ff4f8bfe09090aff3d64a80928bccf4a08"],   // Possessao: aplicação + tabela de curas + script (lugar da Dusk Ball antiga); fonte hack-fonte/nuvem/greavard/possessao.py
    // Caçador (habilidade 321, Sirfetch'd): floresta com bases de musgo enquanto ele estiver em campo e adversários
    // presos (não trocam nem fogem); fonte: hack-fonte/nuvem/cacador/cacador.py
    [0x1B4EEAC, "0620ec07f83548046061144441200401411004015d21080241200c4242300c02f4e8883e4f2955d36bd3ee50b61923a3ce0fb2298167d9b3a2b6ee35adda67bfc375a49a8aa265d3e607d89d6cefc4c7b3dc78603d21b2bb1d2e999561a1c839ba9ae9a9edf4e3539d6e759ad2f477cdf63d587d30a934fb68d6c1a089a91cd94cb631f842020919b922f67e1fdbfd4dad476a0be1d44e3835efa7de8eea711102f55cb892b908d424c008dc79c008b14ad3dfc7faf4f7b13efd7d6cedef5359f6403d4ee1ec1a3bacd4c12aa28da8db4a5f7f5c9322f0bf17e06fe1a1fca444631e1ea480477798692238d7de82b8b5da6c21616e2fcc6ffefa0199e7fb2ff7e6cc9d88916b69854623af48c112074433207a180d7974de1ea28d602646de6af1a41ed0ef03686e46cf7ebe9f1662af52ac17fbab48f0b83a7f0e8830477ed713feae090c148a13a058ffe5790f9977e43923e3dcddc147e60e8428a257cf6efa8d36544affaea809d564ed98f27c988128b48895ff6b32ecac02bb2299e6027d15d2c8d4e58091668c1e124af3a62b276aece312f4ec94feebd2bc9f6f13ab6591355212b00b3a085c635026b43dc3634f8951b89012537799955f72a5d108fe2e85057f60be199008e31fa4176914a023c968d0e442ee48a1b6e46640edf0485bf2a30ffe586ee491ba04b2c0f2376284ba04146a274db545e8ccd6ae98255a6017d003581328d50840060acb485848c7c838efb700cfb493fbe796bdffe65d94f8e72ee86bee54b24b5c24d8a59976eb325652a72fb6a46ea10cb9bf2df883a27442caff5a10821c5e34fa342351a39435290763f2255fe5e1a15e94bd28af73028c7d1960ec9cc0f8771958e09c40083c6f1331b9614283e678148e07e13334923469950b175c04fc70e85da3490535ebb7637649af5fec7ad91f7bcd94a0d2e3be081dac774023771f47e30e66cac854b7d61ee50d70d63d6c417a1498aa4d299d0aa62eabd2871cd080b89a11e9b22d236056475f550ca8620043925f4e72a44d503ac9a282175d112a90122ecb1b703a45a4541503a890e0450de03cbc2abc800918cd2498843f9935bd5549a08a048c3aec9a5df782bc2db95ef7724baee8935b6eb1961e7a2a625d73d40077a4ae23758d970b57a989e7ea9ab35cac10ae220ed800f1",
               "bdd519d5d8e3e6ffcae6d9e2d8d900e3e700e6ddead5dde700e2d500dae0e3e6d9e7e8d5adffbbe300d9e2e8e6d5e6b800d500dae0e3e6d9e7e8d500d7d9e6d7d500d5fed6d5e8d5e0dcd500d900e2d9e2dce9e100dde2dde1dddbe3fed7e3e2e7d9dbe9d900e8e6e3d7d5e600e3e900dae9dbdde6adffc8dde2dbe91be100d9e7d7d5e4d500d8e300bdd519d5d8e3e6abff9a918c87827f7c7a787674737271707070707172737476787a7c7f82878c919a00000104090c034a914201d10348704703490847c04641010000aceeb40981e0ff0930b5051c0ff0dbfa002806d1281c0749074b00f00af8002804d1281c00210022044b184730bc02bc0847184741010000798a0508058b050800b5054b00f006f8044908680530086001bc00471847c046bde5b5090c32020215170800ef2700a3270361e8b5090500050298492009020510001a00ffff02009600199b00c0040a02984920090205e0ff1400010001008c00199b00c0040a0298492009020520001600010000008200199b00c0040a02984920090205f0ff1900ffff03007800199b00c00428004f2700af27009b2700972703256b180805059b2700000a000a0088060a010c0c0819a1003f0284a6200902060000e0ff0000000033030a000284a6200902060000200004000000cdfc0a000361131408050501000400000006000100197b003f040a19a000c002c0c22009810500000a00c000b000280002c0c22009810500000a0040fff000280002c0c22009810500000a00c00060ff280002c0c22009810500000a0040ff90ff280002c0c22009810500000a00a0003000280002c0c22009810500000a0020ffe0ff280002c0c22009810500000a00700080ff2800050b030d0401080000ff91980808760136394000ffb9efb409450140003502020a2e05320202002c0532020204320202016ef1b4097601376ef1b4097600616ef1b409450041003502020a2f05320202012d0532020244300202014af1b4093107350202043202020110f502124000760f62ffb19808083920003f00000ff0cdf9002816d10c480068554669005144c9000b18187c800700280bdb08480570187c0221084318740648064900f004f806488746064887460847c0330508043202022cf1b409058d0508ae83050804860508"],   // Caçador (habilidade 321): nome, fuga, entrada, script, animações e textos (no lugar da imagem antiga do Sirfetch'd)
    [0x1B5E4B0, "06202009fe40a80721810c4342100801411004015d41048242100442c11004041069b471ea51511bc386eb8b95aa03888e3909ac9fc341121b6bec4bb1b1b4a5373c50e5ecc7cb161bcd42e6e811db0c16c37061f31fd2adce66183f5203a7878549c13252e9ea919dcc7e9dcd20d1eef88c2f6bcce1210545752ec9edc51f8abc341599136eb834ea9d3950343191f1992ff3e7502f8bec496cc69d340d69b29c026611f8adb0b12119def5fd16ac7b2ffba8ef27f48714f1549cfb459b7374c99dcde4fbdb45ed4997daf32a4f6215c893c0f82013b5d068909a509bc4e6106fce70530423d662cacd5ed17102242540e3b140d5ec9581b92af39b2290f98d0599d239d5641c61cd3bc2c68d26012f4480091979027900f3276acfece7b567825562346989319a57c13dd9a3566beda2ee2d2130867851be8c88d682e7e9d129053c70bf2100fb1b9e8fc8f977f86eaf1d9916005f995885b7fbaa548d9aa6121fe9561f4b13ae60d5f3c01227674919e0759e7cd76c16cda6b52a9d646a632d3d7171bc392d5fcf2576a3253251c8202c25b02a24489804626e1281119619c72b3238267b541d31c9abb5848498774dd72d7b419c10a4bd35457b677f87d6fa02e19baf0ef21ee146a3a1842054485bfe93072f469b5800342e5a4c2bed286ddb37f3afc9dcf20b9fe977e8e1ee37d4989fce7fdf3786995be40f9b5b343ae450ba16f5b6f22f694f51e6ee30daba5a3281aca3220af451a790094a66241d4705c7dd663c840ce1208304691ea0e3b5caf8cbf6ed6c2e6470c52f92cc3948928309f0a6dd96c6f793bc24d1283a56ac16ba7f43bd0b60e9da63e3d9fc92c8d8d5e836eb6f315dd1f868d424235cfabf69e3b2285e2c8b7424a3077aeeae85e476e991db21d6afdba3f2753ce248cf3df17ea5d0734fb8aaa87fd313f0ff30807f1303fcb757f66641e94582126f077a256aa20246a5db24b59a80db4b6f8002a50327bab4848c1884aa596504cdc0899b7409fd923aef915c5e6f24afe80560ef05c068409e530ccfe4df7d12002629f027b022f5ab500b608b5f20299ff81b3130d9935f94dd8bfba773e0048c9560555131022c4acb84fbb5ff6630527eb8bd52fbfd966863fd9659d0de934bffc1a83d30e24799a81b0bd697a1bbc6beb407917f003463f17f0ac71ffa8086ce841f315f1c992f8e085d77e775bf22552845cf6ff20d1375044550c329a291bda244e6117bdbc709d8f76988cdea68152a7b9f1752f6c2bea2a85c03c50154da29006cb2ac362a97b15a09a7d57b1970acd82b039e919cb07c2426cbd7927d5a1d6c05a7e882e488ab77d50a7f86f87523fe84ccd70bf623b2a175924b750e551296a9a20e2c069647cdca32d4ecb2726da12198c0e8ec96e0f972b1f5856efb591dedbf7e3a8257301abb9dfe51cdd05f1e91f1c5eff7fae6c5eef81cfef9fc2dcf76cf27efe1de469d57d7",
               "f0b5071c00f038f8002820d000f027f8002820d000f044f8041c00f032f8051c002c0fd0002d16d1b900c919c9003d48091808893c2802d2013008810be000f025f908e0002d02d0374b00f007f8381c364b00f003f8f0bc01bc00471847344800683449884205d133480078002801d10120704700207047304800780221084070472f480088000b0c28f1d0f2e72d4800780828eed2bc21c14001200840704730b429480078082803d2bc21c140c90718d126480078c00714d12548006825490978254c254d002200290cd0438d002b05d0038ca34205d0ab4200d1012260300139f1e70022101c30bc70471c4910221c4b0879002804d00868984201d1081c70472831013af4d10020704700b5fff7edff002804d114480321144bfff79eff01bc0047405600036dc003089dae0f086426000331f40308e59e0302992a000300d00006c02f0202c02f0202ffff0302c8db060844300202400100004101000040560003b1e4b509b1e4b509b1ad0f0810b53f4bfff772fffff77eff002812d03c4800683c4988420dd03c4988420ad03b49884207d0fff783ff002803d0fff7b5ff00f073f810bc01bc004700210822090103071b0f19430009013af8d1081c7047f6b584b0cd1a4ed4202d4cda02952c4e765d2c4fbf1b3f19361900960197d31db34240dbba423edc00241319009dab4236db019eb34233dc5d1bf61ab54200dd351c029e1f27bf1bbe4200dd3e1c0f27002d1fd0002e1dd00527022d1add012e18dd0327042d15dd029e1b2e12da0e27dd00ed1a0d264e43ad192d070ad009279d00ed184e007618ad19ed06ed0e072d00d00c27a5000f26ae40b043af4038430134082cc1d304b0f6bc08bc1847a7eafe0964260003d9de03084dd20308bd9904083eefb4095f010000f0b544464d4656465f46f0b43648374911df3748374911df3748384911df38483849002283588b500432202afad33648824600208046002081464046400149464018400031490f5abe05760c304976180025380502d50721491b00e0291c89007058790501d5fff75bff4146c90049194a46d20030230024fff75dff6523254cfff759ff5146086004318a460135082ddfd34846013081461e28ced34046013080460e28c7d31c4800210022131c1e2b00d31e3b1e244c431b19184c23434c01a41864000353164d2d1943530132202aecd301310e29e8d3f0bca046a946b246bb46f0bc01bc0047483af60900c00102c458f60900f801029c58f6097c9303027c9303027c9703020080000600f8010200c0010290ffffff00d0000600c000000008000010b5041c0c480d4900220b68834204d004310132102af8d307e011018031803107482022074bfff741fe201c064bfff73dfe10bc01bc0047ef270000f00c0003ace8b5096d190f08a9430f080000af264c1e0a1ac8158611450d040dc308a208000000000000000000000000"],   // Caçador: floresta com bases de musgo, tarefa e desvio do fundo (no lugar da imagem antiga da Arboliva)
    [0x58AFC, "30b5051c00210022",
               "004b184781efb409"],   // IsAbilityPreventingEscape: Caçador do outro lado prende sempre
    [0x5505C0, "500000007100",
               "410141014101"],   // Sirfetch'd: Caçador nas 3 vagas
    [0x1C67B6C, "102000000053530716e30cb42b00b32721042c1b8b1800260cf124ff7b8a25001757192a3519aa0c",
               "102000000053532b300410fa78001a79000093600d200004085638ff7b882c00fc62b8482c2c230c"],   // Arboliva: paleta nova no lugar da antiga (era 0x09FFF700)
    [0x46B370, "28564708",
               "94e9ff09"],   // animação do Sacred Sword -> script com a espada verde do Sirfetch'd
    [0x482E98, "009a27001527005128004c280a000c0c0803fd6818080a050300030000000f0000000519bf00c0022c5e20090202000000000416032d6018080207152702000200f27f100000000000050b00040100ac2700aa27004a270073280a010c0c081987003f0260c520090204000000000d00500103e1541808050302000100140004180228c620090202000000000228c620090202000001000228c620090202000002000228c620090202000003000501ac2701aa271988003f0210b02009810500000a00000000ff0a000228b0200902032800e0ff00000405036113140802050100000003000a000100050b010d0031280e9b3048080131280500d627038514140805050400080000002800010003851414080505050008000000280001000385141408050506000800000028000100038514140805050700080000002800010003851414080505080008000000280001000e07304808052c0003fd6818080a05030003000f0000000000050d0b0108",
               "ac27aa2788791209d4324c0800000000d4952009a9d417080f48006802880f498a4210d10e480068017889000d480068091808684022104308600b490968086801300860704710b5084909680b6808480068084a1047c046ac5d0808c5020000f05d0808ec5d0808a85d0808a85d0808ac5d0808895d08081d0100100000aeed4a082b047432020200020000aeed4a082a00e2310202c50285ed4a082828ed4a0811442f4808a12f4808050800ac2700aa270a000c0c0803fd6818080a050300030000000f000000050b000a010c0c081987003f0260c520090204000000000d00500103e154180805030200010014000418050b010d03fd6818080a05030003000f0000000000050800ac2700aa270097270031280a030c0c08198700c002982e4808020214000000041402b8aa20090204000000000100000003611314080505010006000000080001001988003f0e9b304808036113140802050100000003000a000100050b030d2c0001312808"],   // Behemoth Blade em 2 turnos (no lugar da animação antiga): desvio do 'no ar', script do efeito e animação nova
    [0x46B630, "982e4808",
               "392f4808"],   // animação do Behemoth Blade -> a nova de dois turnos
    [0x85D80, "10b509490b680948",
               "004b1847b12e4808"],   // setsemiinvulnerablebit: Behemoth Blade fica no ar
    [0x4A9BEC, "10ed4a08",
               "102f4808"],   // efeito 'dois turnos fora de alcance' -> script que aceita o Behemoth Blade
    [0x53EFAC, "5d016408640500000000000000000001",
               "96006408640500000000000000000081"],   // Behemoth Blade: efeito do Fly (dois turnos) e marca de dois turnos
    [0x1D676FC, "00000000000000000000000000000000000000000000000000000000000f00000000000000000000000000f00000005f0000f05400f0ff5500f0454500f0555500000000ff000000f5000000f5000000f40000000fff0000fff5000055f400000000000000000000000000000000000000000000000000000000000000000000f0fc0000f04c0f00f045fc00f04ffc007ff7f50fdff7c50ff05f55fcf05455fc0000ef5e000fcfecf0f5bbbbf045b1bb5f44bc1bf055b4cb005fc4440ff04555440f0000fe000000ccff0000cb540f00c754ff004455f40045450f0055f5000000000000000000000000000000000f0000f0fc0000f0fc0000f0f500f04f450ff045554400ff5f55007ff155f071f755f01dfffc00ff00ef000000df000000f00f4f5e55fc4f5e5ec5e4e5eeffe4e5ec17efcee977ff9cc9fef09ee90f00ef9e4e0f0000fef40000e5f40ff0e544ffcfe5ffcc54fe174f55ff775ff5dffff4f5f04c550ff05cf50fcf557ff754557ffd5555ff0fff55cc0f17cfff0077ff0000000000000000000000000000000000000000000000000000000000000000000000f09999f09fe9e99f99efe9f0fff0990000009f0000009f000000f000000000f9ff0ffcf900ff0f990f00009ef90000fe0f00000f0000000000000000000000fd0f0000ff0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000f00000005f0000f05400f0ff5500f045450000000000000000ff000000f5000000f5000000f40000000fff0000fff50000000000000000000000000000000000000000000000000000000000000000000000000000000f0000f0fc0000f04c0f00f045fc00f04ffc007ff7f50fdff7c50f00f055550000ef5e000fcfecf0f5bbbbf045b1bb5f44bc1bf055b4cb005fc44455f40000440f0000fe000000ccff0000cb540f00c754ff004455f40045450f00000000000000000000000000000000000000000000000f0000f0fc0000f0fc00f05f55fcf05455fcf045554400ff5f55007ffd55f07ff755f0fdfffc00ff00ff00f045550ff05e550f4f5e5efcefe5eec5e4e5ecffe4cee9d7ff9cc977ff9ee955f500004e0f0000fef40000e5f40f00e5440ff0e544fccf4effc454fe174f5500f0f500f04f450ff04c550ff05cf50fcf557ff754557ffd5555f40fff55cc0f000000df000000f0000000000000000000000000000000000000000000000000ff00ef9e0ff09999f09fe9e99f99efe9f0fff0990000009f0000009f000000f0ff775ff5dfffe4f5f9ff4efc990fff0f9ef90000fe0f00000f0000000000000017cfff0077ff0000fd0f0000ff00000000000000000000000000000000000000",
                "00000000000000000000000000000000000000000000000000000000000f00000000000000000000000000f0000000bf0000f0bd00f0ffbb00f0dbdb00f0bbbb00000000ff000000fb000000fb000000fd0000000fff0000fffb0000bbfd00000000000000000000000000000000000000000000000000000000000000000000f0f20000f0d20f00f0dbf200f0dff200affafb0faffa2b0ff0bfbbf2f0bdbbf20000efbe000f2fe2f0fb3333f0db3133bfdd3213f0bb3d2300bf2ddd0ff0dbbbdd0f0000fe00000022ff000023bd0f002abdff00ddbbfd00dbdb0f00bbfb000000000000000000000000000000000f0000f0f20000f0f20000f0fb00f0dfdb0ff0dbbbdd00ffbfbb00aff1bbf0a1fabbf01afff200ff00ef000000af000000f00fdfbebbf2dfbebe2bedebeeffedebe21aef2eedaaffd22dfef0deed0f00efdede0f0000fefd0000ebfd0ff0ebddff2febff22bdfe1adfbbffaabffbaffffdfbf0d2bb0ff0b2fb0f2fbbaffabdbbaffabbbbff0fffbb220f1a2fff00aaff0000000000000000000000000000000000000000000000000000000000000000000000f0ddddf0dfededdfddefedf0fff0dd000000df000000df000000f000000000fdff0ff2fd00ff0fdd0f0000defd0000fe0f00000f0000000000000000000000fa0f0000ff0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000f0000000bf0000f0bd00f0ffbb00f0dbdb0000000000000000ff000000fb000000fb000000fd0000000fff0000fffb0000000000000000000000000000000000000000000000000000000000000000000000000000000f0000f0f20000f0d20f00f0dbf200f0dff200affafb0faffa2b0f00f0bbbb0000efbe000f2fe2f0fb3333f0db3133bfdd3213f0bb3d2300bf2dddbbfd0000dd0f0000fe00000022ff000023bd0f002abdff00ddbbfd00dbdb0f00000000000000000000000000000000000000000000000f0000f0f20000f0f200f0bfbbf2f0bdbbf2f0dbbbdd00ffbfbb00affabbf0affabbf0fafff200ff00ff00f0dbbb0ff0bebb0fdfbebef2efebee2bedebe2ffed2eedaaffd22daaffdeedbbfb0000de0f0000fefd0000ebfd0f00ebdd0ff0ebddf22fdeff2dbdfe1adfbb00f0fb00f0dfdb0ff0d2bb0ff0b2fb0f2fbbaffabdbbaffabbbbfd0fffbb220f000000af000000f0000000000000000000000000000000000000000000000000ff00efde0ff0ddddf0dfededdfddefedf0fff0dd000000df000000df000000f0ffaabffbafffedfbfdffdef2dd0fff0fdefd0000fe0f00000f000000000000001a2fff00aaff0000fa0f0000ff00000000000000000000000000000000000000"],   // ícone redesenhado com as cores da paleta 2
    // Distúrbio (habilidade 320, Dusknoir): desvio em DrawMainBattleBackground e as 3 vagas do Dusknoir
    [0x3C06C, "30b5084801680848", "004b184721e6b509"],
    [0x54CF30, "2e0000007700", "400140014001"],
    // Distúrbio por rodada: desvio no fim de rodada, tabela de textos da batalha (+1 texto) e limite 744 -> 748
    [0x53E52, "0d480188832900d19de2", "01480047c04649e9ff09"],
    [0x1C87AC, "f03f2509", "00b2fe09"],
    [0x1C8880, "f03f2509", "00b2fe09"],
    [0x1C88C4, "f03f2509", "00b2fe09"],
    [0x1C8958, "f03f2509", "00b2fe09"],
    [0x1C8B30, "f03f2509", "00b2fe09"],
    [0x1C8BAC, "f03f2509", "00b2fe09"],
    [0x1C8BEC, "f03f2509", "00b2fe09"],
    [0x1C8C30, "f03f2509", "00b2fe09"],
    [0x1C8C64, "f03f2509", "00b2fe09"],
    [0x1C8C90, "f03f2509", "00b2fe09"],
    [0x1C92A4, "f03f2509", "00b2fe09"],
    [0x1C9380, "f03f2509", "00b2fe09"],
    [0x1C93C8, "f03f2509", "00b2fe09"],
    [0x1C945C, "f03f2509", "00b2fe09"],
    [0x1C94DC, "f03f2509", "00b2fe09"],
    [0x1C951C, "f03f2509", "00b2fe09"],
    [0x1C9630, "f03f2509", "00b2fe09"],
    [0x1C969C, "f03f2509", "00b2fe09"],
    [0x1C96E4, "f03f2509", "00b2fe09"],
    [0x1C972C, "f03f2509", "00b2fe09"],
    [0x1C9764, "f03f2509", "00b2fe09"],
    [0x1C9794, "f03f2509", "00b2fe09"],
    [0x1D5BCC, "ba20", "be20"],
    [0x1D5C00, "f03f2509", "00b2fe09"],
    [0x1D6CA8, "f03f2509", "00b2fe09"],
    [0x4AF6C2, "3920001050", "2820effe09"],   // fala do Distúrbio no lugar da Salvaguarda
    [0x4B0145, "3920001050", "283ceffe09"],   // fala do Distúrbio no lugar da Salvaguarda
    [0x4B3A37, "3920001050", "2854effe09"],   // fala do Distúrbio no lugar da Salvaguarda
    [0x4D31C, "f0b557464e464546", "004b18470910ff09"],   // Distúrbio e Protetor Glacial
    [0x46B5C0, "c3174808", "00fffe09"],   // Distúrbio e Protetor Glacial
    [0x4A99CC, "6cd44a08", "acf2fe09"],   // Distúrbio e Protetor Glacial
    [0x51B613, "bce9eeeeed00bce9eeeeff000000000000", "cae6e3e8d9e8e3e600c1e0d5d7ddd5e0ff"],   // Distúrbio e Protetor Glacial
    [0x538F58, "55d40608", "0110ff09"],   // Distúrbio e Protetor Glacial
    [0x538F70, "c9df0608", "59a6ff09"],   // Distúrbio e Protetor Glacial
    [0x53917C, "21200808", "fda7ff09"],   // Distúrbio e Protetor Glacial
    [0x53921C, "194e0808", "5da8ff09"],   // Distúrbio e Protetor Glacial
    [0x53ED0C, "06003c0d6414640000000001000000000000008000000000", "0e00000f0005000090000702000003120000000000000000"],   // Distúrbio e Protetor Glacial
    [0x5B4F18, "34f45508", "40fffe09"],   // Distúrbio e Protetor Glacial
    [0xE15AC, "8ef1fafa0006002803d02078022108432070", "00480047817fff09c046c046c046c046c046"],   // L troca a bike em movimento: leitura do botão -> 0x09FF7F80; fonte: hack-fonte/nuvem/moto/troca.py
    [0x2CA8C, "10b5054c201cfff7", "00480047617fff09"],   // relógio do jogo lê 0x0203FF58 (dianoite.js)
    [0x12DC884, "ee782d09", "007fff09"],   // descrição longa do Protetor Glacial (tela de detalhes), texto em 0x1FF7F00
    [0x12DBB44, "11712c09", "a0fffe09"],   // Distúrbio e Protetor Glacial
    [0x538F7C, "2de80608", "95a6ff09"],   // Distúrbio e Protetor Glacial
    [0x93446, "03b038bc9846a146aa46", "014b1847c046c113ff09"],   // Tempo do Imperador
    [0x538F80, "4de80608", "f911ff09"],   // Tempo do Imperador
    [0x539078, "453c0708", "c111ff09"],   // Tempo do Imperador
    [0x539078, "453c0708", "6bcafe09"],   // Possessao: moveend: castigo do roubo geral; fonte hack-fonte/nuvem/greavard/possessao.py   (depois da do Tempo do Imperador: a última vence; a nossa chama a dele)
    [0x8801C, "0068082108400028", "00480047b1adff09"],   // Roubo do treinador: desvio T: Poké Ball no possuído do treinador; fonte hack-fonte/nuvem/greavard/roubo.py
    [0x87FC8, "00b501206ff044fc", "00490847b1a2ff09"],   // Roubo do treinador: desvio GetCatchingBattler: o possuído; fonte hack-fonte/nuvem/greavard/roubo.py
    [0x4B3F83, "f1933f4b08", "282082ff09"],   // Roubo do treinador: script da captura -> roubo (sem Pokédex nem apelido); fonte hack-fonte/nuvem/greavard/roubo.py
    [0x539088, "656a0708", "3513ff09"],   // Tempo do Imperador
    [0x5391A0, "d9290808", "b512ff09"],   // Tempo do Imperador
    [0x46654, "f0b5474680b4071c", "004b18476dc4ff09"],   // Ordem e escudo Nv. 2
    [0x284704, "b0715308", "00eaff09"],   // Ordem e escudo Nv. 2
    [0x284748, "b0715308", "00eaff09"],   // Ordem e escudo Nv. 2
    [0x46B5C4, "71184808", "60ccff09"],   // Ordem e escudo Nv. 2
    [0x51B624, "cdddeeeee0ed00cde0ddd8d9ff00000000", "c9e6d8d9e1ffffffffffffffffffffffff"],   // Ordem e escudo Nv. 2
    [0x539190, "d5210808", "95c4ff09"],   // Ordem e escudo Nv. 2
    [0x53ED24, "04003c0a6414640000000000000000010000088000000000", "1c0000000005000000000002000009061000100003000000"],   // Ordem e escudo Nv. 2
    [0x12DBB48, "42712c09", "60cbff09"],   // Ordem e escudo Nv. 2
    [0x18CAB0, "201cfff7a5ff02e0", "004800470140ff09"],   // Acro Bike: pulinho com a roda levantada sobe em pedra/cerca; fonte: hack-fonte/nuvem/acro/acro.py
    [0x18CAFC, "281cfff7affe17e0", "004800471940ff09"],   // Acro Bike: pulo de lado sobe em pedra/cerca
    [0xDAE8C, "0f23281c1840e17a", "004800475140ff09"],   // Acro Bike: em cima da pedra/cerca fica a altura do chão (mar continua bloqueado)
    [0xCAD60, "00b5011c2e200a5e", "004b18479142ff09"],   // Acro Bike: em cima da pedra do mar o desenho fica no centro dela
    [0xCB58C, "281c00f05bfe8ce0", "00480047a940ff09"],   // a pé: virado para a pedra/cerca, Z dá o pulinho para cima dela
    [0xDC4F4, "00b5011c2e200a5e", "004b1847dd46ff09"],   // o Pokémon que segue some na água enquanto o jogador está nas pedras
    [0xCB798, "f0b557464e464546e0b481b081460998", "10b4024ca44610bc6047c046fd40ff09"],   // em cima da cerca/pedra anda por cima e só desce com Z
  ],
  novo: [
    [0x1FFADB0, "3748006800680821084225d00221084224d134490a78344b1b681b788020184390421bd14a7010b4304800685b00c05a682148432e4c24182e4a12680a32201c01212d4b00f04af82a4a1268201c0721294b00f043f810bc284800472848004710b52848016805310160274804780021017007210c402548006860216143401800214185194800686100405a682148431749401881b0002100916a463921164b00f01cf801b01a48016801221207a24011430160174800680121c17116480021018041801548164b00f008f815480021154b00f003f810bc01bc0047184700bf648008082eff030260800808b4870808ac3a0202c055000355f2090871800808278008080c3202022fff03029087080874320202e8f206086c2d02025c82ff09055c1d08842d020221701d08"],   // Roubo do treinador: código
    [0x1FF8220, "29002fff0302005282ff09f13082ff09ff9182ff09f029002dff0302004982ff0913804d2509124000ff11aeff09124000f6f1933f4b0828883f4b08c900e8e6d9dde2d5d8e3e600fd1d00d5d7d5d6d500d8d9fee4d9e6d8d9e600e9e100cae3df1be1e3e2abffffffffffffffffffff0b480168053101600a4800682830002106220388002b00d001316830013af8d10020062900d1012003490870704700bf0c320202707f04082dff0302"],   // Roubo do treinador: script, texto e PCCHK
    [0x1FFA2B0, "00b509490878020608d44878020605d40120064b00f006f8054908470721084002bc0847184700bf2eff030259780f08d17f0808"],   // Roubo do treinador: GetCatchingBattler devolve o possuído
    [0x1FFA1C0, "f005f305f6051405ffffffffffffffff30b51d4804881d4b00f034f81a48008800282cd11a48844229d11a4d2d680522682050432818018d002902d1013af7d51de0a1421bd100225300c318998e6c2903d00132042af7d111e00f4999860f4909783023c35c5400e340032423404b43cd2463439b0ac91883183c33197030bc01bc0047184700bfcc900302b95d100814050000707f0408b0020000b9ed5308"],   // Greavard inicial: lista da GEN. 10 + troca do Smokescreen pela Possessao
    [0x1FE8B00, "2f48006800682f490988ff220a40090a302901d0801a7047801870472a4909686022504340187047284a0023d05c191c0c3160540133082bf8d1254a0023d05c191c253160540133042bf8d1704730b520480078032108421fd11f4804781f4805781f480068015d425d51400122114213d0201cfff7d2ff203081780e290cd0c1780e2909d001790e2906d0154908680530086030bc01bc004712491248086030bc01bc004711490a88002a05d0824201d00231f8e7012070470020704700bf886b0408c4a204089087080876ff0302e9ff030274ff030205320202043202029c5208080c3202028cee4a080c65a809"],   // Possessao: código/texto
    [0x1FF8070, "f0b54d480021017041704c48047803202040012800d085e0a6080720064067093001023046490870301cf0f73ffd041c20884449884202d0013188426fd1381cf0f734fd051c404a10785178090208432988884258d13d480068805d00284cd1f0f716fd835d5800001982890cb43848182151434018f4f78bfe0cbc002812d03448c05c211c2531c854334803702b480178032291430222114301702b4800680d21c1553ee004b4f0f706fd04bc2848182151434018f4f77ffe002817d10023580040198089904203d00133042bf7d11ce01e4800680021c1550d2181551f48006879004252f0f7d3fcc35517e01c488021394301700023e2e702f081f8002802d0f0f7d9fc0ae0f0f7d6fc07f083fd002807d10d4800680d218155c155074800210170f0bc08bc9e46f0b557464e4645460c4b184700bf2eff030274ff03027eff030214050000edff03024c6a040834ad5308e9ff030275ff0302184504087fff0302056a0408"],   // Possessao: código/texto
    [0x1FFA270, "01280ed1084800680088012809d10748802139430170064800680d21c155012070470020704700bfa48708082eff03024c6a0408"],   // Possessao: código/texto
    [0x1FFF860, "10b51448017803220a40022a19d100220270880807210840e9f750f9041c20880d49884202d0013188420ad1e9f74cf90a480378211c2531c85c002801d00138c85410bc08bc9e46f0b54f464646c0b4034b184774ff03021405000075ff030201fcff09cae3e7e7e9dd00e300d5e0eae3ad00c8e300e8e9e6e2e3fee7d9dbe9dde2e8d900eae3d71c00d9e7d7e3e0dcd900e300dbe3e0e4d9adff"],   // Possessao: código/texto
    [0x1FFFE00, "c900c1e6d9d5ead5e6d800d9e2e8e6d500e2e300d7e3e6e4e300d8e300d5e0eae3fed900d9e0d900e4d9e6d8d900d500ead9eead00c8e300e8e9e6e2e3fee7d9dbe9dde2e8d900eae3d71c00d9e7d7e3e0dcd900e300dbe3e0e4d900d8d9e0d9adff"],   // Possessao: código/texto
    [0x1FFF910, "2a1c1048007803230340012b05d1830807242340ab4200d142090b49fd200870072048708a70094b1b685000c0180088c870ff2008710648064b00f002f806480047184774ff0302142f0202c4170908144e2509055c1d08a3170908"],   // Possessao: código/texto
    [0x1FFFC00, "30b44f480178202901d3002101704d480178082901d3002101704b48017803220a40032a01d100210170484a10780f21014025d0000960235843454b1b68c4180023580000198089424da84205d00133042bf6d10020107012e02534384d022907d1e05c28700020e05410780138107006e0e05c002801d12878e0540020107030bc354b184700b500235800001980893049884205d00133042bf6d1002002bc08472e480068002181550d21c1552c4800687100274a425208b4e8f721ff08bc835521480178032211430170012002bc08471d48017803220a40032a18d10021017000b51f4800680121c1711e480021018041801d481e4b00f00ef81d4800211d4b00f009f81d491d48086001bc00471a491c480860704718471b480068a90009181a4800680b4a964206d1074a12781207120f012a00d11548164a104700bf7fff030275ff030274ff03027eff030290870808b0020000114604084c6a040818450408e8f206086c2d020298fdff09055c1d08842d020221701d080c320202b3fdff092565a80960cd040864cd0408c1fdff0921cd0408fd10fedaddd7e3e900e4d5e6d5d8e3b800e4e3e7e7e96fd8e3abff12900028bccf4a0800ffd3fcff0911ff7f44cae3e7e7e9dde600d8d9e7dbd5e7e8d500fd0fabfebbdbe9d5e6d8d900e9e100e8e9e6e2e3abfbff"],   // Possessao: código/texto
    [0x1FECE00, "c17a02290dd1017a10290ad101885d4a1388002b05d08b4201d00232f8e701207047008858490847c17a022919d1017a102918d00088212820d0122811d318281cd939280dd33f2818d9412816d0802814d0c82812d04d4988420fd0013188420cd00120704701886d2909d07c2905d0942903d0464920233b430b70002070474449802333430b70f8e742480178ca0923d007221140404a12788a421dd13f4a12784a40d20718d03d4a1268128818235a433c4bd218127a102a0ed0202a0cd8002202703848006814224a438018027801231a430270354b18472d4801784a09012a14d1072211402c4a127891420ed12f4b1b682f498b4203d030211143017013e0002101702a482b4901607047802211420ad007221140204a1278914204d14021114301701c480270244800472448007800090721084018490a78144b1a70087020480121017019490868053008607047891808688021490188420fd20c4a12789309012b0ad107231a400b4b1b789a4204d1084b1b789a4200d1081c30bc02bc0847c8cffe09a78bfe091f0100007fff030267ff030205320202043202025806080834ad53089406080801cdfe090c32020288d44a0890fbff0945c206087eff030233ff03020000"],   // Possessao: código/texto
    [0x1FFFB90, "000203090aff2fcffe09890140c4fbff092901a133020202b4fbff0939200028bcfbff094745010000350202138e4c2509124000ffa1f9ff09890140bccf4a082903a133020202e0fbff0928bccf4a084745010000350202139a4c250912400028bccf4a08"],   // Possessao: código/texto
    [0x1FFF9A0, "07480178072211409031017005480078054908700549086805300860704700bf0a3502027fff0302043202020c320202"],   // Possessao: código/texto
    [0x1FECA00, "10b538480468384b00f02ef835480068a04226d035480178ca08062a21d107221140334a137899421bd100230370314808230b430370304800780009072318401070602141432d4a1268521818322c4b0021505c585401310829fad129480121017010bc01bc0047184722480178ca08012a03d11b482449016070472348004730b51d480078000907210840602148431a49096844181834194d0122a05ca95c88420dd80132082af8d1124800210170144801700b481649016030bc01bc0047a8549032134802700a4800780721084007490870034908680530086030bc01bc004700bf0c32020231d806087fff03020432020275ff03027eff03029087080876ff030233ff030218cbfe09c111ff09bccf4a080a350202ff81cafe0989014018cbfe092903a13302020234cbfe092818cbfe094745010000350202139a4c25091240002818cbfe09"],   // Possessao: código/texto
    [0x1FECD00, "1f48204a1268138803801f4b1b7883701e4b1b78c3701e4b1b6883801b0cc380b6231380184b1970184b197000b5194800680121c17118480021018041801748174b00f00af817480021174b00f005f80f4b1648186001bc004718470848094a1268038813808378074a1370c378074a13708388c28812041343054a1360704776ff03025806080804320202053202020c320202e8f206086c2d0202bccdfe09055c1d08842d020221701d08b0cdfe09090a124000ff5dcdfe090000fd0f00e9e7e3e900d5fee4e6e3e8d91932e300dbe9d5e6d8d5d8d5abff"],   // Possessao: código/texto
    [0x1FFFA00, "2a480078602148432949096840180188284a914202d0013291420ed1418dc28d254b914206d225490a6852420a602448186070472348186070471f4b22481860704730b581b0002420480068682161434518281c0b2100221d4b00f025f81549884202d00131884210d1281c37210022174b00f019f88821084207d000200090281c37216a46134b00f00ef80134062cdad101b030bc08bc9e46f0b5474680b40d4800680d4b1847184700bf0432020290870808140500000c320202e8310202e0faff09aa124b0889124b08707f0408c5ea090855f20908607f0408f17e040810c50112400064013574320202000110000b010c013eff01faff09"],   // Greavard adora veneno: código + script
    [0x1FFFB00, "002b1bd011480068c08dc10b01d1810b14d18004800c022801d006280ed10c480078602148430b490968401800880a49884202d00131884200d1642307480068018829200840064a104700bf7c170708053202029087080814050000781707083d170708"],   // Greavard adora veneno: chance de envenenar = 100%
    [0x1FFC700, "002801d0944908477e2d02d1484693490847484600062dd5914800680078b04228d0301c00f0dcf8002823d048468021484081468b4c2468a07e80214840a0768748006800786021484387490968401800990906090e4018183001784a465206120f891a00d5002101708048012101707f4908477f490847002802d0029a7e4b18477e2c02d1029a7c4b18470120074211d073480068007840450cd0404600f09ff8002807d001204740704801210170029a714b1847029a714b184743464343704800681b1808b468480178002923d000210170404600f083f800281cd050460f2819d3152801d8142014e01c2801d81b2010e027280fd32d2801d82c200ae0342801d8332006e0372801d1142002e0382801d12c20824608bc5b480047201c5a4900f05cf85a49884204d0201c00f057f8002801d057490847574908475449884204d0504600f04bf8002801d053490847534908475a7150464c4900f03ff84b49884209d0504600f03af8002804d03e48012101704b4801e04b4800684b498e464b490847414900f029f84049884204d0201c00f024f8002801d04549084745490847917e0720084018180db42f4801780022027000290dbc0ed00f2b01d115200ae0272b01d12d2006e0162b01d11c2002e02e2b00d13420384908470847214909686022424389180988344a914202d00132914207d132490968095c0122114201d1012070470020704710b582b02d48016805310160002000901220002100220023294c00f004f802b010bc01bc0047204700c7ff0978c7ff09bcc7ff091ec8ff093ec8ff0956c8ff0986c8ff09a4c8ff090cc9ff097b1808080918080898170808581808089087080833ff0302271808085d1808087938070851380708653807081c3a0708e53907081588050822010000e71d0808911e0808d97a0508257b05087f2c4b084c7b0508217b0508058d0508619d05086f9d050801380708140500009c5208080c3202022d200508890140efc9ff09416b164b08474501000035020210c200124000ff0dc9ff093f"],   // poder secreto do Greavard (código)
    [0x1FEE680, "8268117a7f2008401072124800680088012819d1104800680378134a1178002010708020184381420dd0181c602148430a4909684018418dc28d302359430a235a43914200d2ff26fe2e01d80448004704480047a4870808948708089087080805880808bd8608082eff0302"],   // Poké Ball pega qualquer um no vermelho (código)
    [0x1FEE600, "00200090201c41463a1c0223024d00f002f802480047284749ca0d08cdb8260800200090201c41463a1c0323044d00f006f8211c22310220087002480047284749ca0d08cdb82608"],   // seguidor na moto: passo mais rápido (Mach no máximo); fonte hack-fonte/nuvem/moto/seguidor_moto.py
    [0x1FEE400, "f0b500f03ef82248c179c90936d1017ac90933d11f4a1268d208ff231a400026032a02d3033a0136fae73200032a01d3033afbe71201184b9b18184c1025208a1749884217d1608a1649884213d1608b154988420fd11888e0835888e0819888a081d888a083188960805889a0809889e080d88920812034013de0d1f0bc01bc004730b5024c217a8025084800470000bc9a030280260003b0e4fe0900020005976a0000b051000068300000fd190f089a7ecc4c736db675f05cb6755a525f17736d9a7ecc4cf879746d5a7efe66df43cc4c736d9a7e7b7e3265f8799c5a9f2b"],   // Greavard: fumaça se mexendo: gira as cores da fumaça na tela
    [0x1FFE910, "0948007860214843084909684018c08d0009002800d101200549086005490868053008607047c04605320202c8db0608e83102020c3202020a4801880a4b994201d00a4b18470a4b00f00af8002805d10848094b00f004f8084b9f46084b9f461847c046023202024101000061ebfe093fe5b50968efff09058d0508167e050804860508"],   // Caçador, fim de rodada: desvio (321 -> floresta ataca; o resto segue para o Distúrbio) e dano de 1/16
    [0x1FFEF20, "fd1000dae3dd00d5e8d5d7d5d8e3fee4d9e0d500dae0e3e6d9e7e8d5abff004f271984003f036113140805050100000002002f0001000ed75747080ed75747080ed7574708052f087601363920002e0532020200760137bbefff09760061bbefff09ff3998080800bbefff091e006200bbefff09450042003502020aff11e9ff093574320202000110000b000c0010f602124000190000000000002f05320202012d05320202443002020174efff09760f62390f003f"],   // Caçador, fim de rodada: texto, animação 66 (folhas do Leaf Tornado sem o redemoinho) e script
    [0x1FFE994, "009a27001527005128004c280321f5ff0905000521070100b5e9ff0913345647080a000c0c0819bf00c0022c5e20090202000000000416032d6018080207152702000200ea33100000000000135f564708"],   // Sacred Sword: script (tarefa da cor; se for o Sirfetch'd, clarão verde)
    [0x1FEBDC0, "9f18c11a4323a82fc327cc37662bc933c62f221f8427852b821fa423aa33a52754463f027f06bf0ee62f5f1fe13bff2fff7f3f35df499f623f77000000000000"],   // Sacred Sword do Sirfetch'd: paletas verdes da espada (0x2851) e do brilho (0x2715)
    [0x1FFF520, "30b5051c1e4c0020e0811e480078602148431d490968401800881c49884227d10120e0811a481b4900220b68834204d004310132102af8d307e011018031803115482022154b00f01af81548154900220b68834204d004310132102af8d307e011018031803110482022104b00f007f8281c0f4b00f003f830bc01bc00471847069f03021e9f0302c8db06086103000051280000f00c0003c0bdfe096d190f0815270000f00c0003e0bdfe096d190f08a9430f08"],   // Sacred Sword do Sirfetch'd com espada verde: paletas, tarefa e script (os outros Pokémon seguem no azul)
    [0x1FF4000, "201c002100f028fc002803d1201c0b4b00f012f80a480047281c012100f01cfc022807d0002803d1281c064b00f004f805480047054800471847c04601ca1808bfca180861c8180835cb180805cb1808114a50794006400e242148430f494018a04213d1012d05d11178182001420dd10b480047002d09d1208a618a00f092f800f0a1f8002801d0e57a2d090f23281c1840e17a034a104770900302108d0302afae0d0895ae0d080120064203d10a490878002808d0094980200870281c022100f0cafb002803d1281c054b00f002f8044800471847c0463fff03023fff030249c20c08afb60c08f0b557464e464546e0b481b081460998264f3847f0b581b0041c0d1c161c1f1c0698009022488446201c291c321c3b1c00f032f80006070e00f02ff8a04226d1208a618a00f03af8009000f048f800281dd0009800f090f8002818d12804000c3104090c00f02af8009000f038f800280ad0009800f080f8002808d1002f06d0032f04d8002702e0002f00d10227381c01b0f0bc02bc08476047064840794006400e24214843044940187047a9b70c08e940ff0970900302108d0302284a1368984209d25368994206d213685943091849189268505a70470020c043704710b48005800d1f49096880229200904201d2096900e049691c4a1368002b09d08b4202d19488844201d00832f5e7012010bc7047002010bc704770b4144a1023144e76797606760e24246643124c3619b2420fd0147801252c420bd0147ad12c08d0148a844205d1548a8c4202d1002070bc70472432013bead1012070bc7047c04600560003b08c0302c463ff09108d030270900302108d030210b5041cfff7afff00280dd0a005800dca490a88002a07d0824201d00431f8e7488810bc02bc0847002010bc02bc0847f0b5041c2e21625e24214a43c0495518281c211cbf4ac04b00f00ef900f00df900f0acf9bd4a1078002809d028788021084205d0e87802218843e87000201070288a698afff766ff071c810a0322114202d1010b01290ad8fff76dff002806d04221605c3f229043022210436054381c8105890da8225200891a00262e2904d9fc225200891a092902d8fff7a1ff061ca34a1088a34a1178802901d1002106e00123184200d02921002900d0013911709d4f386800218e4202d1002800d1b8e0002810d0208cb988401a0004001406300c2808d8608cf988401a0004001406300c2800d807e000203860a08cb8813881e08cf8817881a08c3989884200d0b881e08c7989884200d0f881884a1078002823d0012801d003201ee005200221795600290ad0218cbb88994206d0804b1b78c91a0f23194200d104200321795600290ad0618cfb88994206d07a4b5b78c91a0f23194200d104201070774a1178033901290dd902217856002809d0228c02db0138013201e00130013a2284022178546e4a1178033901290bd90021785631060916884205d001db013800e001300021785400217856022179564018b9894018a0843881624a1178033901290dd903217856002809d0628c02db0138013201e00130013a6284032178545a4a1178033901290bd90121785631040916884205d001db013800e001300121785401217856032179564018f9894018e0847881208cb880608cf8804c4a1078032804d30121052800d1022111707888002801d11070ffe7f0bc01bc0047184700b543480078002800d061e0288a698afff763fe8005800d3f49401a092806d8012181403d4a114200d130e016e01730112800d906e001218140384a114200d125e00be0f5214900401a092800d91ee001218140334a114200d118e0324800780121084200d112e0e0682f49884200d00de02e4b1878002800d029e0012018702c4aa06810602b48a06000200fe02a4b1878002800d11be000201870284a1068a060287e0f2108400138032108402a21605400202b2160542c21605c8022104060543f21605c1022904304221043605400bd2850ff09108d030285ad0c0869710d083dff03028e2600033fff030240ff03023bff030230ff030230ff03023bff03023bff03023bff03023bff03023bff03023eff03027501000003030000030003000303000070900302dc0306093aff030234ff03029052ff093aff030234ff0302284b187800281fd1274a1178002948d0264800780123184202d10020107040e0234b244ae0681060a06850602248e0600139890021484058a06001211970204a5056e08400201be001301870202802d81c490a56e284242823d3002018701a4a1068e0605068a0601849087800220a700138032108402a21625c002a00d0101c2a21605400202b2160542c21605c8022104060543f21605c1022904304221043605470473eff03023cff0302709003023eff030250ff03024453ff091053ff092053ff092053ff0950ff03023cff0302f0b5041c2e21625e24214a4352495518281c211c514a524bfff7e8fe514a127808231a4200d084e0288a698afff74cfd000b012804d13e21605a04221043605249480078002800d173e048480178012900d06ee0417924225143454a8e1830780221084200d064e0c0210840402800d15fe028780221084200d05ae0c0210840402800d155e0288a318a401a4043698a728a891a49434018012800d146e0307e0f2108400138032800d942e04000314909180a7812061216308a821a4b781b061b16708ac31a1b0413431f1c308a718a00f032f8002800d12be0381c0004000c391c090c00f028f8002800d121e0381c0004000c391c090cfff714fd002800d117e0381c0004000c298a421a2882a8821201218c89182184381c000c698a421a6882e8821201618c89186184124800210170f0bc01bc004710b5fff7c5fc041cfff7d3fc002803d1201c00f0cbfb00e0002010bc02bc0847108d030219c50d0869710d087090030232ff030270900302108d03022050ff0932ff0302f0b542464b460cb452465b460cb4041c88460138032800d916e14000814909180e78360636164f783f063f167e4d6d796d066d0e242045437c482d18288a8246698a8b46fff782fcfff791fc814650465946fff77bfcfff7d7fc002800d027e1504680195946c919fff770fc01b4fff77efc02bc002808d1484600284ed0081c00f072fb002849d032e0081cfff7bcfc00282dd001b450465946fff757fcfff7b3fc021c08bc002a22d0504611060916002900dd0130514689191d062d16002d00dd0131884211d1584611040916002900dd01305946c9191d042d16002d00dd0131884202d100f050fb17e000f04dfb504680195946c919fff756fc00280dd04046002804d0022800d1b7e002209ce0201c474b00f0a7f8012096e05046801980195946c919c919fff710fc021c01b4fff71dfc02bc00280fd1484600282bd00020c043814227d0880a0322104223d1080b022820d30f281ed05046801980195946c919c919fff71ffc002814d0404600280bd0022803d100f007fb00f076f8201c2c4b00f06ff801205ee0201c2a4b00f069f8012058e050468019801980195946c919c919c919fff7d0fb01b4fff7defb02bc002807d14846002844d0081c00f0d2fa00283fd050468019801980195946c919c919c919fff7e6fb002833d000f0d3fa154800794421484314494218144b00201860108c9880508cd880908c18819881d08c5881d8818ab05046801907905846c01908900220099000f090fa4ae2c0462050ff0970900302108d03023dc40c0865c30c0861c40c08709003023006020240ff03020020002802d0064901220a700cbc92469b460cbc90469946f0bc02bc0847184732ff0302e87802210843e8700a4901200870704700f085fafff7f4ff0a20074bfff7edff201c064bfff7e9ff0221054bfff7e5ff0120d4e73dff0302853d0f08e9730d083dc10c088ab0010609165246002900da013a0092010409165a46002900da013a0192002e0dd00098002e00dd013003900590584604900199884200d1013106910ce00198002f00dd013004900690504603900099884200d101310591039804998019c919fff71cfb0990fff72afb002804d1099800f022fa00280ed0039804998019c919fff73afb002806d0039807900498089001200990b8e1059806998019c919fff7fdfa0990fff70bfb002804d1099800f003fa00280ed0059806998019c919fff71bfb002806d005980790069808900120099099e1039804998019c9198019c919fff7dcfa0990fff7eafa002804d1099800f0e2f9002810d0039804998019c9198019c919fff7f8fa002806d003980790049808900220099076e1059806998019c9198019c919fff7b9fa0990fff7c7fa002804d1099800f0bff9002810d0059806998019c9198019c919fff7d5fa002806d005980790069808900220099053e1039804998019c9198019c9198019c919fff794fa0990fff7a2fa002804d1099800f09af9002816d0039804998019c9198019c9198019c919fff7aefa00280ad00398801907900498c01908900220099000f06ef928e1059806998019c9198019c9198019c919fff769fa0990fff777fa002804d1099800f06ff9002816d0059806998019c9198019c9198019c919fff783fa00280ad00598801907900698c01908900220099000f043f9fde04046012800d1f7e0002e02d10098049901e003980199002e01d1013800e001398019c91907900891fff732fa0990fff740fa002805d1099800f038f9002800d11fe007980899fff751fa002800d118e007985146401a704308995a46891a794340180138012800d90be001300990002e02d15846089001e05046079000f027f9bce0002e02d10098049901e003980199002e01d1023000e002318019c91907900891fff7f5f90990fff703fa002805d1099800f0fbf8002800d11fe007980899fff714fa002800d118e007985146401a704308995a46891a794340180138012800d90be001300990002e02d15846089001e05046079000f0eaf87fe0002e02d10098049901e003980199002e01d1013800e001398019c9198019c91907900891fff7b6f90990fff7c4f9002805d1099800f0bcf8002800d11fe007980899fff7d5f9002800d118e007985146401a704308995a46891a794340180138012800d90be001300990002e02d15846089001e05046079000f0abf840e0002e02d10098049901e003980199002e01d1023000e002318019c9198019c91907900891fff777f90990fff785f9002805d1099800f07df8002800d11fe007980899fff796f9002800d118e007985146401a704308995a46891a794340180138012800d90be001300990002e02d15846089001e05046079000f06cf801e00ab0c7e5384b07985246121a1201002158568018585402215856801a585408985a46121a1201012158568018585403215856801a58540798089928826982a882e98209980ab001280dd14046002804d0022800d1b8e502209de5201c234bfff7a8fd012097e54046002809d0022801d1fff7a2fd201c1e4bfff79bfd01208ae5201c1c4bfff795fd012084e51a49012008701a4800794421484319494018194a018c1170418c51704046022801d116490c7070470021c94388420ad0810a0322114206d1010b022903d30f2901d001207047002070470d4d6d796d066d0e242045430b482d18704740ff03023dc40c0865c30c0861c40c083bff0302709003023006020230ff03023cff030270900302108d0302000100ffff0001005001080852010808540108085101f8085301f808580108f85c0108f85901f8f8640108086c0108f85a0108f85b01f8f8750108087601f8087d0108f87e01f8f85e0108085f01f8086e0108f86f01f8f8620108086a0108f86301f8086b01f8f8480308084903f808500308f85103f8f8000000000000020001000300020004000300050004000500050005000600040007000400ffff00000000420001004300020044000300450004004500050045000600440007004400ffff000008000200090003000a0004000b0005000c0005000d0005000e0004000f000400ffff00009c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff099c50ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09c050ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff09e450ff090a000100ffff00008852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff098852ff090852ff090852ff098851ff090851ff0900fefcfbf9f8f6f5f4f3f2f2f1f1f0f0f0f0f0f1f1f2f2f3f4f5f6f8f9fbfcfe00000000c453ff0900010000c454ff0900010000c455ff0900010000c456ff0900010000c457ff0900010000c458ff0900010000c459ff0900010000c45aff0900010000c45bff0900010000c45cff0900010000c45dff0900010000c45eff0900010000c45fff0900010000c460ff0900010000c461ff0900010000c462ff09000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011110010324300103342003144240000000000000000001001001021120031431400443413004433131132434423114344443233444433332443113333440031b2440031ba460010adbd0011d1aa444433334444341144434401a43a340114db1d00dbab0100eb1a00005a140000104b54a5b1bb53b510eb519400115383001045110010330100001100000000004554010055b41b0045e41e00341401003115000031130000100100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000010330000114400104344003133441131334300000000000000000100000013010000441300004434110144544412443434233222333332333333223333231122322300212242102722ad1078231d1088881424321111324434014333440123bb34011bbb14006aeb0100e41e0000450100000081465a001041bb0000104d00000041000000100000000000000000000000001400000013000000140000001400000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001111001022440021343200312433000000000000000000000000110000002301000045140000541211003234781111433433332333e344323333333233ae333223ba3322333d112332221032324323338167ab524a68bb9e8c78ba1b1c781d4a1418424513015415430188111300003133220010111100000010000000000000000000000000000000000000000088780100441700004401000011000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100100108117005177ad000000000000000000000000000000000000000000000000110100009c150100107446a50071431d102243eb2132435b223244a4333344443333444443344344bc5b160111747817badb8767a4ab8e8844a5728844e4821144447301344443011144333300413443001044330000113300000011000000000000000000000000444413003443140033430100331300001101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000011810010788800000000000000000000000000000000000000001100000078110000613311000081173310875145718758328788ccaa8888bc4e81581bbb7118bebb4314a4ab3332330134243213444422334434241344443433444433334444433433334314111432ad001122320000212200001021000000100000000000000000000000003323440133431400224301003113000010010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000101100008178000000000000000000000000000000000000000000000000000000001100000000108748007166b1116733be7667b7ea8887bbbb88e71b3b88d7223284183233a4110000bb4301005b441400443434012a34421443344344444343443444431141183233101122220000212200001022000000110000000000000000000000003334440123322301223312003233010031130000100100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000110000102201001035120011454310344444000000000000000000000000000000000000000011000000230100004413000000113344104443445144244444444422442a543441ba324410ba224400a1b33a44330110343311313333323333333333323333133223220123221200ab2211000010aaea0000e1aa000010510000b1540000a15e000010110000000000000000ee227801dd787801448718003416010011010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000110000103311001034431011454431433444000000000000000000000000000000001100000023110000443401004434131010114244104434445134542353e4434441a4314510b42b4200e12b3b0010deaa343313313333333333333333323333123223220124222201b32a1201ae2e72160000d1ee0000314d000010b3000010b200001044000010240000411400001001da4d7817457488014b7111003b1100001a000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000010231100104443001143441144344443444423000000000000000000000000011000001321010044230100244314003344231141434444104224443142a244103aba430031bbbb0010bab60000d1aa001084134443332234343313d4322301b42a120014eb12006bdb0100aa1d01004144120000b155a500b15dc50010518400102511000041130000100100000000000000005542bb015512bb01571511003145010010130000104301000011000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000310000114400114244114344443343444411313343000000001100000033010000441200004434010044341300343323113333233310444323514444341044bb430041bb4100a1baa60010e1ee000010440000008133333333323333123233220124221201aa227617de62881731878801866418000000003100000010000000410000001000000000000000000000000000000000bb150100ae1d0000d40100001400000001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000001031001141441167363477883232000000000000000000000000110000003411000044230100234313003333340188a725ea88b4ecbb88b1b1ab8831b5dd711344241014544400318158001014873333421432332344ee332343ab3e2333dd33231222232213e5223213223223010010866700001185000000110000000000000000000000000000000000000000211211001101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001011001041b50041a5cc0000000000000000000000000000000000000000111100003d8701005a7418001157451176774dea88e8be4a87a1ab4481e65a448133444471434444103443345d347701be442201be3b3301bb4434124444342244443433444433344334431410333344003133220010313300001011000000000000000000000000000000003432440132441400331301001101000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010110010317300312233000000000000000000000000000000000000000011110000878701003371180010334243312344443343424423424444334344443334445441344323103332334465870134857611aecb1588a4cb6588abb19577bbe19111ed3a7111ba2d314400412343001034220000311300001001000000000000000000000000000000003312421122321100121100000100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000001141000000000000000000000000000000000000000011110000768701004d871800001044b5004144b5104543a4413444b3444444e4433334444144444410443333bb237601bb6a7601edbb7811bbbd8b77ebba7e8823e2427833238167332351111033232200313322001033230000111300000001000000000000000000000000222211002212000022010000110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001100001143001043440110334400000000000000001001000021120000431400004444110144544414444444231331333333333333333333332133332310223223102222321021224a712722aa44231111443254012244431543254a1553235b1423b14b01b3b11b00aaaa01006188d2ed10878836007127440010112200000011000000000000000000000000ee1e000011010000451e0000ae1a00004112000010010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010110000213200003144001033441111334400000000000000000000010011111200433215004444151144444433442411113333333333333333233333232122332310222232002122ba002122ba107721ed344244113254434443344e5544234a4433b24b14b3b11b01bdba1e00aade010010888934006178bb001011bb000010ad00000011000000000000000000000000d1140000841600004e0100004501000052010000411400002112000010010000d4927808e2000000d492780880000000d492780881000000d492780882000000d492780888000000d492780871000000d49278088a000000d492780890000000d492780879000000d492780892000000d492780850010000d492780851010000d492780852010000d492780853010000d492780854010000d492780858010000d492780859010000d49278085c010000d492780864010000d49278086c010000d49278085a010000d49278085b010000d49278085e010000d49278085f010000d49278086e010000d49278086f010000d492780894010000d492780862010000d49278086a010000d492780863010000d49278086b010000d492780875010000d492780876010000d49278087d010000d49278087e010000d492780872010000d492780874010000d49278087a010000d49278087b010000d49278087c010000d492780882010000d492780884010000d4927808b4000000d4927808890000004c937808800200004c937808820200004c937808880200004c9378088a0200004c937808910200004c937808920200007c937808480300007c937808490300007c937808500300007c937808510300000000000000000000"],   // Acro Bike sobe em pedras e cercas
    [0x1FF08A0, "054a00e0054a2078023005490978884200d30020207010477de308089de4080844300202"],   // cursor do alvo "eu ou aliado"
    [0x1FF7700, "154800680221084207d102207040134b00f020f800281bd018e010b4002410480078844210d2b4420cd0201c70400121084207d10b4800780121a140084201d110bc03e00134eae710bc01e001229146054800471847c046bc2f0202ddd505084430020209320202adea0808"],   // Protetor Glacial: tela de alvo abre se há aliado presente (luta pelo cabo)
    [0x1FF7F80, "154800f028f80006002803d02078022108432070114b124a19780620084202d10020107015e080208000284201d001201070107800280cd0002f04d0022f08d14846002805d1002010706078012108436070044800470047a5fb2608709003025fff0302bf150e08"],   // L troca a bike em movimento
    [0x1FF7F60, "0448054902788a704278ca7082780a717047c04658ff0302f8540003"],   // relógio do jogo
    [0x1FF7F00, "cae6e3e8d9dbd900d500e7dd00e3e900e9e100d5e0ddd5d8e300d8d900e8e9d8e300e4e3e600a400e6e3d8d5d8d5e7ad00c1d9e0e300d90017dbe9d500e6d9dae3e619d5e13600dae3dbe300d900e0e9e8d5d8e3e600e5e9d9d6e6d5e1adff"],   // texto longo do Protetor Glacial   // [endereço, bytes] em área livre (0xFF)
    [0x1FFE000, "0c480068554669005144c9000b18187c800700280bdb08480570187c0221084318740648064900f004f806488746064887460847c03305080432020200e1ff09058d0508ae83050804860508"],
    [0x1FFE080, "00b50004010c0b1c0648814204d00130814204d004480047044802bc0847044802bc08473f01000031560a0800e2ff0900e9fe09"],
    [0x1FFE100, "ff9198080876013639400045013c003502020a760f622e05320202002c0532020204320202015be1ff097601375be1ff097600615be1ff091d00000000015be1ff092e1e350202022e1f350202002e1c350202022e1d35020200162f05320202012d0532020244300202011ce1ff0931073502020432020201760f62ffb19808083930003f"],
    [0x1FFE200, "c8e9ead9e100ce23ecddd7d5ff"],   // "Nuvem Tóxica"
    [0x1FFE220, "bfe2ead9e2d9e2d500e3e700e6ddead5dde700d5e300d9e2e8e6d5e6adff"],
    [0x1FFE260, "bbe300d9e2e8e6d5e600d9e100d7e3e1d6d5e8d9b800e7e3e0e8d5fee9e1d500e2e9ead9e100e823ecddd7d500e5e9d900d9e2ead9e2d9e2d5fee8e3d8e3e700e3e700dde2dde1dddbe3e7adff"],
    // animação "Haze roxo" (script do Haze 0x084988F2 escurecendo para roxo), paleta roxa da neblina e a tarefa que
    // roda a neblina do Haze (0x0817AF3C), troca a paleta e põe o adversário da frente como alvo da animação
    [0x1FFE2C0, "0519f600000341e3ff090500041e03fd6818080a051e000200000010009258045a03fd6818080a051e00010010000000925808"],
    [0x1FFE300, "0000397d397d397dae48f3601569166dd050397d397d397df25816713879397d"],
    [0x1FFE340, "10b584b00c4900f015f868460b4900f011f86846017a090109482022094b00f00af80948017801225140417004b010bc01bc0047084718473daf17084d790f0800e3ff096d190f081e9f0302"],
    // Razor Leaf: tarefa (atacante = Arboliva -> paletas das folhas 0x274F/0x27B0 viram roxas; vaga achada em
    // sSpritePaletteTags 0x03000CF0), script (carrega os
    // gráficos como o original, roda a tarefa e segue no script original) e as duas paletas roxas
    [0x1FFF740, "70b5061c1b480078602148431a490968401800881949884219d1194800f01ef8102807d201018031803116482022164b00f01ff8154800f011f8102807d201018031803112482022124b00f012f8301c114b00f00ef870bc01bc00470f4900220b68834203d004310132102af8d3101c704718471e9f0302c8db0608eb0400004f27000020f8ff096d190f08b027000040f8ff096d190f08a9430f08f00c0003"],
    [0x1FFF800, "004f2700b0270097270341f7ff0905001305864908"],
    [0x1FFF820, "127b5a7d1871f564d358904c4e402b345f0e9f09df041f001300000000000000"],
    [0x1FFF840, "5446ff7f2b344e40904cd358f56418715a7d1254535874609668d76c19753a7d"],
    // Arboliva nova: imagem de frente 64x64 (4bpp, LZ77 só com literais) e paleta; fonte: hack-fonte/nuvem/arboliva_frente.png
    // Arboliva nova: imagem de frente 64x64 (4bpp, LZ77 só com literais) e paleta; fonte: hack-fonte/nuvem/arboliva_frente.png
    [0x1FEC000, "100008003000004001f001a0000020400a20092002000032024020000332203322332a0033314332336143320063666600e7ae00b200430200433302003400b300003424000033610b00030032132222c1c05340f00003350000503300000015440050624300400b0014f30f0050145420003f00033431540014004454004144530046216451303510b1000000780a00003b34008843001044000000b043e0bb2044806059e00b0002b0230000231083004422340226441310034423401df001abd50052201d4210dc26000314000b001300002277002097009900d2dd9df0d9dd0199326666166666700140520003796566669987800003276666313434a241440066444402003600fb20660200030800001622080100124400083f621300003512165033231100503386115066662100501166610015816500505005fa446605a5006116555311f1625300886244566633640f006666110566115100091151052000f63100016c010010334400204310ff00640000126600212200660042636b34664405246666362480a22600030498666656dd000add200ab30a003201973100eb36402300ddf200009979050200dd9957009d000850022999995077920003720077007577770050555855019b1101a30003785279002766167757663677b700f35591080117610003116110e65624014986000302100300fb1150330213230049c5aaaa1500a5aaaa25acaaaa5040aa0003aca5aa5055ac105a50ac0017a2aaaa5500c50f35aaca5d11aa14aa5c21000351000305aa00cc5c5155cc1556ca0022610205204414051400324401ad34000314008500fc00102b12020f11010b5523014e9900eb97008a75009358510003b6109b400311999904795799992900037257097777725700e2055100e210111105200300729999502001e79f00039b929999007f279977752777770050777755005555115a67015c2911f30003770003579200f4151100581161000311526612e74300ff26000003228001f7232082162420610866431261107f15f1aa00ca5011c2cc5061d1008d0065261c0035630062581844616642440044264114448c266600056226210066125100004612020016110500201311054216118205642411111600e31300f7086400202001ef2266020a48126682003e68618656052266669f9901ee9d01ee800003999966f6979966005197991611759715a50342570003e90501f7570003408731ff9977050029725c05130055e31b01fc500311210027665592991220dd029d29d2dd9979012277800153f7797777b227222c77155085121112300118112011210002126151056200562643f4446244c800324284ac6c42c8ba00ba21a2eba021ac4b00cb22b044e9c5bc4424d424014744121003116600466b11116b31161800b0251321accb3216080dcb2c1342d277661604d29d1151dd10039911085199991800df5211780079111151771511111075271100151811559933575500e730eb775701de00e79e10075505e0e3f001f0010312f738bf50503cf00104be3fa5003000ff400df001cfdf4d4400cfeb9dd6cf5cdddd00505adeedb0b0e5ee0a0005e5ee0091ee015eee00bbc85c38ebc52cfc00eea5bc0dee25ba0c015e50fa005e000500034400200305557500c15577a541a7a0d05f222700e705301cff15acf001f001f001f001f001f001f001e0f00110e33003809e0000e800990000efdd0000df00ed00f0defd00f0dd26fffe0021ee0b029f1003b20a0000ddfe0003ed049ffd4f5e0003ee5f9049f001f001f001fcf001f001f001f001f001f6dbf0df0000ffdfddf0dddd5ec0043b3234dfddcff0dd5d00bcdfddb5bcdd5ecb00bc5e05cb050500cb6005335e1109efeee5ddef00eefcddfeee5cdeed00efcbefddfecbf5de04dd500055de11f35f0582011ffe5555eeee20015e65550057126ddd0f73b805422be0d2a5f001f00100"],   // (LZ comprimido: o mesmo desenho em 1416 bytes, para caber o Sirfetch'd logo depois)
    // Sirfetch'd preto e dourado: imagem de frente com olhos novos; fonte: hack-fonte/nuvem/sirfetchd
    [0x1FEC588, "100008003f0000c001f001f001f001f001f001f5f001f001f001f00110000331000650330006330007110010320042103222042122420000332304003342004f0000060042a036f001f001f001f8f001f001f001f001f001500500180065560008f0df5500310050661533506646338800e623003100df2323049600060023c0df046036f00101ff2005f001f001f001f001f001f001f0018020e350666600506766cc000b0003776600fb100b650001556666656646230003004265665604776677004756667547567677000466564700666655b610df1071f3f003130004500333ab00f032500313012313c08af001f5f001f001f001f001400003f011d480400358000080bb000020bbee00f6664464666600ff846644668768f40088448888b6bbbb6b00bbdbeebeeeeeeeee0066866605768878560044886766ff68666600786666964488789600bbcb7c46bbbb67469440fb40050003990008a909080000919a0003aa99000611a9aa992310e700f833a00003310003243393991400323322312313a22216339329109c9020373003aa7a9aa003f0c900b80003f8300380404c3011880880f8ff8f10f8ffff2001cfffcf4400f8cf4477c84c7577000080ebee00f84f440088ffff4c8cfccf4c00cff8cc0444c8445c00c444cc65c44ccf658010e3b4bbbbbb47d4dd00dd74474444647777087766556511f8676655007566eedb6b76bbdd016476dd44677644012bcc00020215566620030001199110aaaa1400e8471191a9007714119955479911009919a1aaa4aaaaaa0094a9aaaa2a3231a910aa2a39010e333199331033312200032a32139300aa321333aa2292338010e3a99a0900931941020033a24a002300032220aa4a0013440093aa09f0115aa34251c3510bc874577700c8747745445777f400657645cf5676f4fc006645cf4f45f4ff7400cfff4f77c44c5f6604cfc45f66ff00034fc400ff657444c475777733475400e61001476602d020d2d52004300177000375001c740003b0100f673016400a777576776577001e2003771400ff4610038401037614a9aa1010774400941a77774444774748770101393320039a223200aa4aaa221a141a1a0244a11a9a11aa000daa00a94a33a94a003992014a0029a2490049010c0042a1aa04a2a9aa0422aa14000344910021e7040040f84004b4c8b40400b48bb44bbbbb40bb024bbb00b44b44111afc00ff4474fcff0440fc09cf0400cc020d4404b4738c00e20444444011f001bb409400c3007400034000030054900003d444000304b0bbdd0604dbdddd0451271047770044d5044440dd0400808003754777947447770345404455470000480003404791b3a91aa94a914a00a9411114a914144186000304404040138f4003aa1a04440001ee3003413003a1fc1003100fc0b6f001f001f001b0ddb80066eb000800d7f001edeedd014ddeebde44b4ee014e5c4d20b9b01097501f20e7d4dd004db0deddbeebeeee00eddeebeebd44d4def7102c75dd40091011de0008516ef00198f001a404906cf001000000"],
    // Distúrbio: céu de nuvens, chão em penumbra e vinheta suave pixel a pixel (código, tabela de brilho por pixel,
    // pontilhado, tabelas de saída, faixa das nuvens, paletas, textos, desvio do fundo; fonte: hack-fonte/nuvem/build.py
    // e o modelo vinheta_ref.py)
    [0x1FE4800, "f0b5071c81000918c900434e7618434b00f081f800f069f800281fd100f057f8002816d000f046f8002840d000f054f800280ed03a4b00f06ef83a4b00f06bf80020308138483060381c384b00f063f82de0381c364b00f05ef828e000f037f80028f6d000f026f8002820d000f034f8002803d1308900f071f818e0b089013003280bd3002071890131052905d3002132890132ff231a4032817181b0810a224243131c0a337089318900f097fbf0bc01bc00471f4800681f49884205d11f480078002801d101207047002070471c4800780221084070471a4800888005800d19498842f1d10120704718480078c007ebd11748006817490978174a0029e4d0038c934202d1438d002b02d160300139f4e701207047184740560003e1ebfe0981eefe096dc0030801edfe0901edfe099dae0f086426000331f40308e59e0302992a000300d000060e010000ffff0302c8db06084430020240010000f0b541464a4653460fb4594602b4a8b0234c0025a02620888005400c214909180a1c20320b780f271f400120b84005431f090120b840054301319142f2d30234013ee8d120950126281cf0400121084201d0154817e07400144fe41920881f21014042091f231a40830a1f273b40092779437a437b43090912091b0952019b0211431943081c7400094fe4192080094fe4192080203420800136102ed4d30be000d0000600800006631000003c9203023c920302000400001a481b491b4a03680b60043004319042f9d3002000216a465218106004312029f9d3154c092500267000205a8005400c124909180a1c20320b780f271f407f006846c0190788013707801f097f006846c01907880137078001319142ecd301361e2ee1d34034013dddd109e00080000600c0010200a0000640d1000600c001020020229023902490259026900026002e33d02098f040012108422ed17100684640180588002d28d07100264840180488229840192290211c1f221140694323984018239061091f2211406943249840182490a10a1f22114069432598401825901f21214062091f231a408918a20a1a4089182698814200d926910136102ec6d32298002804d1104823900a2026900fe000242398229906df04432498229906df400104432598229906df8002044323942699002901d101212691044806df249006e0c0463c92030263100000004002002f4830490022835a8b522f4c6418a35202320c2af7d32d482399269a0a2300f0d1fa2b48702120222a4bfff7c2fe2a482a490022835a8b520232294b9a42f9d328482949002281500432202afbd32748274900225300c1520132264b9a42f9d3254800225300c1520132244b9a42f9d3002671002248401804881f21214062091f231a408918a20a1a408918002e08d02098f0400122104203d124980622092302e0184801220423414308a8b400015118a882551ca883550136102ed9d323e0c07afe095c9303020004000068930302607afe096d190f0800d0000600f0010280030000e0bf00062222222200d00006ffb10000c001000000d80006c00100003c920302991900000f4c002528090f490f5c002608a8b10040587843000c0f212940401800091ca9895d884200d9081c18a9895d4018207001340136102ee9d30135280ae2d003e000e00102807afe0905202290a34826900020239022984001239940184000a049085a2590002027902298c000279942180320104080009b4f3f18382a02d36f20801a00e0101c78214843974e3618239800250f2805d3c000e821081a3618012501e0c00036182598c10a01221140279a002902d00721891a0a1c92008005400c80188a490b582598800a0121084229d0002000011907090f08431b0900011907090f08431b0900011907090f08431b0900011907090f08431b0900011907090f08431b0900011907090f08431b0900011907090f08431b0900011907090f08431b09031c724a002d5fd10024307800013978401800011907090f40181b09105c0443707800017978401800011907090f40181b09105c00010443b0780001b978401800011907090f40181b09105c00020443f0780001f978401800011907090f40181b09105c00030443307900013978401800011907090f40181b09105c00040443707900017978401800011907090f40181b09105c00050443b0790001b978401800011907090f40181b09105c00060443f0790001f978401800011907090f4018105c000704435ee00024f07900013978401800011907090f40181b09105c0443b07900017978401800011907090f40181b09105c0001044370790001b978401800011907090f40181b09105c0002044330790001f978401800011907090f40181b09105c00030443f07800013978401800011907090f40181b09105c00040443b07800017978401800011907090f40181b09105c0005044370780001b978401800011907090f40181b09105c0006044330780001f978401800011907090f4018105c000704432698279989004450279801302790082800d2d5e62698203026902398013023901e2800d2c2e62298013022900e2800d2bae60be00080000600f00102407afe090060fe0900c0010200e001020024201c299900221e2300f037f80134052cf6d3154c0025052d04d21e276f4313483f1805e02f1c053f1e20474311483f180026381c1e2e00d28019a9017200891860520c4a891860520136202ef1d301350e2de0d328b002bc8b460fbc884691469a46f0bc01bc0047c04600d000060e71000000b0000000080000f0b55a4604b484b08b460390514602b49a4602921e2141438918474a89184901464a89180191002003900498c00003994218f0205043424e36180298c00036180299c90058460918ff200140d0013d4b1b18c80880001c5804304006400e18584907c90ecc402022521a90400443231c354a0024307800011907090f40181b09105c0443707800011907090f40181b09105c00010443b07800011907090f40181b09105c00020443f07800011907090f40181b09105c00030443307900011907090f40181b09105c00040443707900011907090f40181b09105c00050443b07900011907090f40181b09105c00060443f07900011907090f4018105c000704430198039989004450039801300390082800d28ae70198203001900298013002905146884200d27ee702bc8a4604b004bc9346f0bc01bc00470e01000000800006008cfe0900d0fe09007bfe09f0b544464d4656465f46f0b482b0041c0d1c161c1f1c1f20284069091f2211404018a90a114040188046391c01394843002800d101208146400882460020834600200090281c1f21084070435946484351464018494606df1f2800d91f2000990143009168091f21084070435946484351464018494606df1f2800d91f204001009901430091a80a1f21084070435946484351464018494606df1f2800d91f2080020099014300910098594649006052084a12195052584601308346b84200d2bee702b0f0bca046a946b246bb46f0bc01bc004700040000"],
    [0x1FE6000, "02020202020202020202020202020202020202020202020202020202020202030303030303030303030304040404040404040404040404040405050505050505050505050505050606060606060606060606060606060606060606070707070707070707070707070707070707070707070707070707070702020202020202020202020202020202020202020202020202020202030303030303030303030404040404040404040404040404040505050505050505050505050506060606060606060606060606060606060707070707070707070707070707070707070707070707070707070707070707070707070702020202020202020202020202020202020202020202020202030303030303030303030404040404040404040404040404050505050505050505050505050606060606060606060606060606060707070707070707070707070707070707070707070707070808080808080808080808080808080808080802020202020202020202020202020202020202020202020303030303030303030304040404040404040404040404050505050505050505050505060606060606060606060606060607070707070707070707070707070707070707080808080808080808080808080808080808080808080808080808080802020202020202020202020202020202020202020303030303030303030304040404040404040404040404050505050505050505050506060606060606060606060606070707070707070707070707070707070708080808080808080808080808080808080808080808080808080808080808080808080802020202020202020202020202020202020203030303030303030304040404040404040404040404050505050505050505050506060606060606060606060607070707070707070707070707070708080808080808080808080808080808080808080808080808080808080808080808080909090909090902020202020202020202020202020202030303030303030303040404040404040404040404050505050505050505050606060606060606060606060707070707070707070707070707080808080808080808080808080808080808080808080808090909090909090909090909090909090909090909090902020202020202020202020202020303030303030303030404040404040404040404050505050505050505050606060606060606060606070707070707070707070707070808080808080808080808080808080808080808080909090909090909090909090909090909090909090909090909090909090902020202020202020202020203030303030303030404040404040404040404040505050505050505050506060606060606060606070707070707070707070707080808080808080808080808080808080808080909090909090909090909090909090909090909090909090909090a0a0a0a0a0a0a0a0a0a020202020202020202020303030303030303040404040404040404040405050505050505050505060606060606060606060707070707070707070707080808080808080808080808080808080809090909090909090909090909090909090909090a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a02020202020202020303030303030303040404040404040404040405050505050505050506060606060606060606070707070707070707070708080808080808080808080808080809090909090909090909090909090909090a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a02020202020203030303030303030404040404040404040404050505050505050505060606060606060606070707070707070707070708080808080808080808080808080909090909090909090909090909090a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0202020203030303030303030404040404040404040404050505050505050506060606060606060606070707070707070707070808080808080808080808080808090909090909090909090909090a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b020202030303030303030404040404040404040404050505050505050506060606060606060607070707070707070707080808080808080808080808080909090909090909090909090a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0203030303030303030404040404040404040405050505050505050606060606060606060707070707070707070808080808080808080808080809090909090909090909090a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0303030303030304040404040404040404050505050505050506060606060606060607070707070707070708080808080808080808080809090909090909090909090a0a0a0a0a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0303030303040404040404040404040505050505050505060606060606060606070707070707070708080808080808080808080809090909090909090909090a0a0a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0303030304040404040404040404050505050505050606060606060606060707070707070707080808080808080808080808090909090909090909090a0a0a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0303040404040404040404040505050505050505060606060606060607070707070707070808080808080808080808090909090909090909090a0a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0304040404040404040405050505050505050606060606060606070707070707070708080808080808080808080909090909090909090a0a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d040404040404040404050505050505050606060606060606070707070707070708080808080808080808080909090909090909090a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d040404040404040505050505050505060606060606060707070707070707080808080808080808080809090909090909090a0a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e04040404040405050505050505060606060606060607070707070707070808080808080808080809090909090909090a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0404040404050505050505050606060606060607070707070707070808080808080808080809090909090909090a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0f0f0f0f0f0f040404050505050505050506060606060606070707070707070808080808080808080809090909090909090a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f04040505050505050506060606060606060707070707070708080808080808080809090909090909090a0a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f040505050505050506060606060606070707070707070708080808080808080809090909090909090a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f05050505050505060606060606060707070707070708080808080808080809090909090909090a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0505050505050606060606060607070707070707080808080808080808090909090909090a0a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f05050505050606060606060607070707070707080808080808080808090909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f050505050606060606060607070707070708080808080808080809090909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f05050506060606060607070707070707080808080808080808090909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f050506060606060607070707070707080808080808080808090909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0506060606060606070707070707080808080808080808090909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f06060606060606070707070707080808080808080808090909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0d0d0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f060606060606070707070707080808080808080808090909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0606060606070707070707070808080808080808090909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f06060606070707070707070808080808080808090909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f060606060707070707070808080808080808090909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0606060707070707070808080808080808090909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f06060707070707070708080808080808080909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f06060707070707070808080808080808090909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f060707070707070808080808080808090909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0607070707070708080808080808080909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0707070707070808080808080808090909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f07070707070708080808080808080909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f07070707070708080808080808090909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f070707070708080808080808080909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f070707070708080808080808080909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f070707070708080808080808090909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0707070708080808080808080909090909090a0a0a0a0a0a0a0b0b0b0b0b0b0b0c0c0c0c0c0c0c0d0d0d0d0d0d0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0707070708080808080808080909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0d0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0707070708080808080808080909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0e0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0707070708080808080808080909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0707070708080808080808080909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0707070708080808080808080909090909090a0a0a0a0a0a0b0b0b0b0b0b0b0b0c0c0c0c0c0c0d0d0d0d0d0d0e0e0e0e0e0e0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f"],
    [0x1FE7A40, "0008020a0c040e06030b01090f070d05"],
    [0x1FE7A60, "000000002104420c63108414a518c620e7240829292d4a356b398c3dad41ce49"],
    [0x1FE7A80, "0004090d11151a1e22262b2f33373c40"],
    [0x1FE7AC0, "0000000021044208420c6310"],
    [0x1FE7B00, "010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010101010102010101010101010101010101010101020101010101010101010101010101020201010101010101010101010101010202020101010101010101010101010102020202010101010101010101010101020202020201010101010101010101010202020202020101010101010101010102020202020201010101010101010101020202020202020101010101010101010202020202020202020101010101010102020202020202020202010101010101020202020202020202020201010101010202020202020202020202010101010102020202020201010101010101010101020302020202010101010101010101010203020202020101010101010101010102030202020202010101010101010101020302020202020101010101010101010203020202020202010101010101010102030202020202020101010101010101030302020202020202010101010101010303030202020202020101010101010103030302020202020201010101010101030303020202020202020101010101010303030202020202020201010101010103030303020202020202020101010101030303030202020202020201010101010303030303020202020202010101010103030303030202020202020101010101030303020202020201010101010101010303030202020202010101010101010103030303020202020101010101010101030403030202020202010101010101010304030302020202020101010101010103040303020202020201010101010101030403030302020202020101010101010304030303020202020201010101010103040303030202020202010101010101030403030303020202020201010101010304030303030202020202010101010103040303030302020202020101010101040403030303020202020201010101010404040303030302020202010101010104040403030303020202020101010101040404030303030202020201010101010304030303020202020101010101010104040303030202020201010101010101040404030303020202010101010101010404040303030202020201010101010104040403030302020202010101010101040504030303020202020101010101010405040303030202020201010101010104050403030303020202020101010101040504030303030202020201010101010405040403030302020202010101010104050404030303020202020101010101040504040303030302020201010101010405040403030303020202010101010104050404030303030202020101010101040504040403030302020201010101010405040404030303030202010101010104050404030302020202010101010101040504040303030202020101010101010405040403030302020201010101010104050404030303020202010101010101040504040303030202020101010101010405040403030302020202010101010105050404040303030202020101010101050605040403030302020201010101010506050404030303020202010101010105060504040303030202020101010101050605040403030302020201010101010506050404040303030202010101010105060504040403030302020101010101050605040404030303020201010101010506050404040303030202010101010105060504040403030302020101010101050605040403030302020101010101010506050404030303020201010101010105060504040403030202020101010101050605040404030302020201010101010506050504040303020202010101010105060505040403030202020101010101050705050404030303020201010101010507050504040303030202010101010106070505040403030302020101010101060705050404030303020201010101010607060504040403030202010101010106070605040404030302020101010101060706050504040303030201010101010607060505040403030302010101010106070605050404030303020101010101060706050504040303030201010101010607060504040303020202010101010106070605040403030202020101010101060706050404030303020201010101010607060504040303030202010101010106070605050404030302020101010101060706050504040303020201010101010607060505040403030202010101010106070605050404030302020101010101060806050504040303020201010101010608060505040403030302010101010106080605050404030303020101010101060806060505040403030201010101010608060605050404030302010101010107080606050504040303020101010101070806060505040403030201010101010708070605050404030302010101010106080605050404030302020101010101070806060504040303020201010101010708060605040403030202010101010107080606050404030302020101010101070807060505040303020201010101010708070605050403030202010101010107080706050504040303020101010101070807060505040403030201010101010708070605050404030302010101010107080706050504040303020101010101070907060505040403030201010101010709070605050404030302010101010107090706060504040303020101010101070907060605040403030201010101010709070606050504040303010101010107090706060505040403030101010101070907060505040303020201010101010709070605050404030202010101010107090706050504040302020101010101070907060505040403030201010101010709070606050404030302010101010107090706060504040303020101010101080907060605040403030201010101010809070606050404030302010101010108090707060505040303020101010101080908070605050403030201010101010809080706050504040302010101010108090807060505040403020101010101080a0807060505040403030101010101080a0807060605040403030101010101080a0807060605040403030101010101080a0807060605040403030101010101080a0807060504040303020101010101080a0807060505040303020101010101080a0807060505040303020101010101080a0807060505040303020101010101080a0807060605040303020101010101080a0807060605040403020101010101080a0807060605040403020101010101080a0807060605040403020101010101090a0807060605040403020101010101090a0807060605040403030101010101090b0807070605040403030101010101090b0907070605050403030101010101090b0908070605050403030101010101090b0908070605050403030101010101090b0908070605050403030101010101090b0908070605050404030101010101090b0807060605040303020101010101090b0907070605040403020101010101090b0907070605040403020101010101090b0908070605040403020101010101090b0908070605040403020101010101090b0908070605040403020101010101090b0908070605050403020101010101090b0908070605050403030101010101090b0908070605050403030101010101090b0908070605050403030101010101090b0908070605050403030101010101090b0908070606050403030101010101090c09080707060504040301010101010a0c09080707060504040301010101010a0c09080707060504040301010101010a0c0908070706050404030101010101090c0908070605040403020101010101090c09080706050504030201010101010a0c09080706050504030201010101010a0c09080706050504030201010101010a0c09080706050504030201010101010a0c09080707060504030301010101010a0c0a080707060504030301010101010a0c0a080707060504030301010101010a0c0a080707060504030301010101010a0c0a080807060504040301010101010a0c0a090807060504040301010101010a0c0a090807060504040301010101010a0c0a090807060504040301010101010a0c0a090807060505040301010101010a0d0a090807060505040301010101010a0d0a090807060505040301010101010a0d0a090707060504030201010101010a0d0a090807060504030201010101010a0d0a090807060504030201010101010a0d0a090807060504030301010101010a0d0a090807060504030301010101010a0d0a090807060504030301010101010a0d0a090807060504040301010101010b0d0a090807060504040301010101010b0d0a090807060504040301010101010b0d0a090807060505040301010101010b0d0a090807060505040301010101010b0d0b090807060505040301010101010b0d0b090807060605040301010101010b0d0b090807060605040301010101010b0d0b090808060605040301010101010b0d0b090808070605040301010101010b0e0b090807060504030301010101010b0e0b090807060504030301010101010b0e0b090807060504040301010101010b0e0b090807060504040301010101010b0e0b090807060505040301010101010b0e0b0a0808060505040301010101010b0e0b0a0808060605040301010101010b0e0b0a0908060605040301010101010b0e0b0a0908070605040301010101010c0e0b0a0908070605040301010101010c0e0b0a0908070605040301010101010c0e0b0a0908070605040301010101010c0e0b0a0908070605040301010101010c0e0c0a0908070605040301010101010c0e0c0a0908070605040301010101010c0f0c0a0908070605040301010101010c0e0b0a0908060505040301010101010c0f0b0a0908060605040301010101010c0f0c0a0908070605040301010101010c0f0c0a0908070605040301010101010c0f0c0a0908070605040301010101010c0f0c0a0908070605040301010101010c0f0c0a0908070605040301010101010c0f0c0a0908070605040301010101010c0f0c0a0908070605040301010101010c0f0c0a0908070605040301010101010c0f0c0a0908070605040301010101010c0f0c0b0908070605040301010101010c0f0c0b0908070605040301010101010d0f0c0b0908070605040301010101010d0f0c0b0909070605040401010101010d0f0c0b0a0907060505040101010101"],
    [0x1FE8C00, "2028222a2028222a2028222a2028222a2028222a2028222a2028222a2028223a3038323a3038323a3038424a4048424a4048424a4048424a4058525a5058525a5058525a5058526a6068626a6068626a6068626a6068626a6068627a7078727a7078727a7078727a7078727a7078727a7078727a7078727a7078727a7078727a7078727a7078727a7078727a7078727a7078727a7068626a6068626a6068626a6068626a6068626a6058525a5058525a5058525a5058524a4048424a4048424a4048424a4048323a3038323a3038323a3028222a2028222a2028222a2028222a2028222a2028222a2028222a2028222a2c242e262c242e262c242e262c242e262c242e262c242e262c242e263c343e363c343e363c344e464c444e464c444e464c444e464c545e565c545e565c545e565c546e666c646e666c646e666c646e666c646e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c747e767c646e666c646e666c646e666c646e666c645e565c545e565c545e565c545e464c444e464c444e464c444e464c443e363c343e363c343e362c242e262c242e262c242e262c242e262c242e262c242e262c242e26232b2129232b2129232b2129232b2129232b2129232b2129233b3139333b3139333b3149434b4149434b4149434b4149435b5159535b5159535b5159535b6169636b6169636b6169636b6169637b7179737b7179737b7179737b7179737b7179737b7179738b8189838b8189838b8189838b8189838b8189838b8189838b8189838b8189838b8189838b8179737b7179737b7179737b7179737b7179737b7179737b7169636b6169636b6169636b6169636b5159535b5159535b5159535b5149434b4149434b4149434b4149433b3139333b3139333b3129232b2129232b2129232b2129232b2129232b2129232b21292f272d252f272d252f272d252f272d252f272d252f272d353f373d353f373d353f474d454f474d454f474d454f475d555f575d555f575d555f576d656f676d656f676d656f676d657f777d757f777d757f777d757f777d757f777d858f878d858f878d858f878d858f878d858f878d858f878d858f878d858f878d858f878d858f878d858f878d858f878d858f878d858f878d858f777d757f777d757f777d757f777d757f777d756f676d656f676d656f676d656f675d555f575d555f575d555f574d454f474d454f474d454f474d353f373d353f373d353f272d252f272d252f272d252f272d252f272d252f272d252028222a2028222a2028222a2028222a2028222a3038323a3038323a3038424a4048424a4048424a4048425a5058525a5058525a5058626a6068626a6068626a6068627a7078727a7078727a7078727a7078727a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a8088828a7078727a7078727a7078727a7078727a7068626a6068626a6068626a6068525a5058525a5058525a5048424a4048424a4048424a4048323a3038323a3038323a2028222a2028222a2028222a2028222a2028222a2c242e262c242e262c242e262c242e262c243e363c343e363c343e464c444e464c444e464c444e465c545e565c545e565c545e666c646e666c646e666c646e767c747e767c747e767c747e767c748e868c848e868c848e868c848e868c848e868c848e868c848e868c848e868c848e868c949e969c949e969c949e969c949e868c848e868c848e868c848e868c848e868c848e868c848e868c848e868c848e868c847e767c747e767c747e767c747e767c646e666c646e666c646e666c545e565c545e565c545e564c444e464c444e464c444e464c343e363c343e363c342e262c242e262c242e262c242e262c242e26232b2129232b2129232b2129232b2129333b3139333b3139334b4149434b4149434b4149435b5159535b5159535b5169636b6169636b6169636b6179737b7179737b7179737b7179738b8189838b8189838b8189838b8189838b8189838b8189839b9199939b9199939b9199939b9199939b9199939b9199939b9199939b9199939b9199939b9199939b9199939b9189838b8189838b8189838b8189838b8189838b8189838b8179737b7179737b7179737b7179736b6169636b6169636b6169635b5159535b5159535b5149434b4149434b4149434b4139333b3139333b3139232b2129232b2129232b2129232b21292f272d252f272d252f272d252f273d353f373d353f373d454f474d454f474d454f475d555f575d555f575d556f676d656f676d656f676d757f777d757f777d757f777d758f878d858f878d858f878d858f878d858f878d858f979d959f979d959f979d959f979d959f979d959f979d959f979d959f979d959f979d959f979d959f979d959f979d959f979d959f979d959f979d959f979d858f878d858f878d858f878d858f878d858f878d857f777d757f777d757f777d757f676d656f676d656f676d655f575d555f575d555f574d454f474d454f474d454f373d353f373d353f372d252f272d252f272d252f272d252028222a2028222a2028222a3038323a3038323a4048424a4048424a4048424a5058525a5058525a5058626a6068626a6068626a7078727a7078727a7078727a8088828a8088828a8088828a8088828a8088829a9098929a9098929a9098929a9098929a9098929a9098929a9098a2aaa0a8a2aaa0a8a2aaa0a8a2aaa0a8a2aaa0a8929a9098929a9098929a9098929a9098929a9098929a9098929a9088828a8088828a8088828a8088828a8088828a7078727a7078727a7078727a6068626a6068626a6068525a5058525a5058525a4048424a4048424a4048424a3038323a3038323a2028222a2028222a2028222a2c242e262c242e262c243e363c343e363c344e464c444e464c444e464c545e565c545e565c545e666c646e666c646e666c747e767c747e767c747e768c848e868c848e868c848e868c848e868c949e969c949e969c949e969c949e969c949e969ca4aea6aca4aea6aca4aea6aca4aea6aca4aea6aca4aea6aca4aea6aca4aea6aca4aea6aca4aea6aca4aea6aca4ae969c949e969c949e969c949e969c949e969c949e868c848e868c848e868c848e868c848e867c747e767c747e767c747e666c646e666c646e666c545e565c545e565c545e464c444e464c444e464c443e363c343e363c342e262c242e262c242e26232b2129232b2129333b3139333b3139434b4149434b4149434b4159535b5159535b5159636b6169636b6169636b7179737b7179737b7179738b8189838b8189838b8189838b8189939b9199939b9199939b9199939b919993aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba1a9a3aba199939b9199939b9199939b9199939b9199838b8189838b8189838b8189838b8179737b7179737b7179737b6169636b6169636b6169535b5159535b5159534b4149434b4149434b4149333b3139333b3139232b2129232b21292f272d252f273d353f373d353f374d454f474d454f474d454f575d555f575d555f576d656f676d656f676d757f777d757f777d757f778d858f878d858f878d858f878d859f979d959f979d959f979d959f979da5afa7ada5afa7ada5afa7ada5afa7ada5afa7ada5afa7ada5bfb7bdb5bfb7bdb5bfb7bdb5bfb7bdb5bfb7bdb5bfb7bdb5afa7ada5afa7ada5afa7ada5afa7ada5afa7ada5afa7ada5af979d959f979d959f979d959f979d958f878d858f878d858f878d858f877d757f777d757f777d757f676d656f676d656f675d555f575d555f575d454f474d454f474d454f473d353f373d353f372d252f272d252028222a3038323a3038323a4048424a4048424a4048425a5058525a5058526a6068626a6068626a6078727a7078727a7078728a8088828a8088828a8088828a8098929a9098929a9098929a9098a2aaa0a8a2aaa0a8a2aaa0a8a2aaa0a8a2aaa0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2aaa0a8a2aaa0a8a2aaa0a8a2aaa0a8a2aaa0a8929a9098929a9098929a9098928a8088828a8088828a8088828a8078727a7078727a7078726a6068626a6068626a6058525a5058525a5048424a4048424a4048424a3038323a3038323a2028222a2c242e363c343e363c344e464c444e464c444e464c545e565c545e565c646e666c646e666c647e767c747e767c747e768c848e868c848e868c848e868c949e969c949e969c949e969ca4aea6aca4aea6aca4aea6aca4aea6acb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bcb4bea6aca4aea6aca4aea6aca4aea6aca4ae969c949e969c949e969c949e868c848e868c848e868c848e867c747e767c747e767c746e666c646e666c646e565c545e565c545e464c444e464c444e464c443e363c343e363c242e26233b3139333b3139334b4149434b4149434b4159535b5159535b5169636b6169636b6169737b7179737b7179738b8189838b8189838b8189838b9199939b9199939b919993aba1a9a3aba1a9a3aba1a9a3aba1a9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9a3aba1a9a3aba1a9a3aba1a9a3aba199939b9199939b9199939b8189838b8189838b8189838b8179737b7179737b7179636b6169636b6169635b5159535b5159534b4149434b4149434b4139333b3139333b31293f373d353f373d454f474d454f474d454f575d555f575d555f676d656f676d656f677d757f777d757f777d858f878d858f878d858f878d959f979d959f979d959f97ada5afa7ada5afa7ada5afa7adb5bfb7bdb5bfb7bdb5bfb7bdb5bfb7bdb5bfb7bdb5bfb7bdc5cfc7cdc5cfc7cdc5cfc7cdc5cfc7cdc5cfc7cdc5cfc7cdc5cfc7cdc5cfc7cdc5cfb7bdb5bfb7bdb5bfb7bdb5bfb7bdb5bfb7bdb5bfb7bdb5bfa7ada5afa7ada5afa7ada5afa79d959f979d959f979d959f878d858f878d858f878d858f777d757f777d757f776d656f676d656f676d555f575d555f575d454f474d454f474d454f373d353f373d353038323a3048424a4048424a4048425a5058525a5058526a6068626a6068626a7078727a7078727a8088828a8088828a8088828a9098929a9098929a909892aaa0a8a2aaa0a8a2aaa0a8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2cac0c8c2cac0c8c2cac0c8c2cac0c8c2cac0c8c2cac0c8c2cac0c8c2cac0c8c2cac0c8c2cac0c8c2cac0c8c2cac0c8c2cac0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8b2bab0b8a2aaa0a8a2aaa0a8a2aaa098929a9098929a9098929a8088828a8088828a8088828a7078727a7078727a6068626a6068626a6058525a5058525a5048424a4048424a4048423a3038323a3c343e364c444e464c444e464c445e565c545e565c646e666c646e666c647e767c747e767c748e868c848e868c848e868c849e969c949e969c949e96aca4aea6aca4aea6aca4aeb6bcb4beb6bcb4beb6bcb4beb6bcb4beb6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6ccc4cec6bcb4beb6bcb4beb6bcb4beb6bcb4beb6bca4aea6aca4aea6aca4aea69c949e969c949e969c948e868c848e868c848e868c847e767c747e767c746e666c646e666c646e565c545e565c544e464c444e464c444e463c343e36333b4149434b4149434b4149535b5159535b5159636b6169636b6169737b7179737b7179838b8189838b8189838b8199939b9199939b919993aba1a9a3aba1a9a3aba1b9b3bbb1b9b3bbb1b9b3bbb1b9b3bbb1c9c3cbc1c9c3cbc1c9c3cbc1c9c3cbc1c9c3cbc1d9d3dbd1d9d3dbd1d9d3dbd1d9d3dbd1d9d3dbd1d9d3dbd1d9d3dbd1d9d3dbd1d9d3cbc1c9c3cbc1c9c3cbc1c9c3cbc1c9c3cbc1c9c3bbb1b9b3bbb1b9b3bbb1b9b3bbb1b9b3aba1a9a3aba1a9a3aba199939b9199939b9199938b8189838b8189838b8189737b7179737b7179636b6169636b6169535b5159535b5159434b4149434b4149434b31393f474d454f474d454f475d555f575d555f576d656f676d656f677d757f777d757f778d858f878d858f878d858f979d959f979d959f97ada5afa7ada5afa7ada5bfb7bdb5bfb7bdb5bfb7bdb5bfb7bdc5cfc7cdc5cfc7cdc5cfc7cdc5cfc7cdd5dfd7ddd5dfd7ddd5dfd7ddd5dfd7ddd5dfd7ddd5dfd7ddd5dfd7ddd5dfd7ddd5dfd7ddd5dfd7ddd5dfd7ddd5dfd7ddd5dfc7cdc5cfc7cdc5cfc7cdc5cfc7cdc5cfb7bdb5bfb7bdb5bfb7bdb5bfb7bdb5afa7ada5afa7ada5afa79d959f979d959f979d858f878d858f878d858f877d757f777d757f776d656f676d656f675d555f575d555f574d454f474d454f474d354048424a4048424a4058525a5058525a6068626a6068626a7078727a7078727a8088828a8088828a8088829a9098929a9098929aa0a8a2aaa0a8a2aaa0b8b2bab0b8b2bab0b8b2bab0b8b2cac0c8c2cac0c8c2cac0c8c2cac0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2dad0d8d2cac0c8c2cac0c8c2cac0c8c2cac0b8b2bab0b8b2bab0b8b2bab0b8b2aaa0a8a2aaa0a8a2aa9098929a9098929a9088828a8088828a8088828a7078727a7078727a6068626a6068626a5058525a5058524a4048424a4048424a4c444e464c444e565c545e565c545e666c646e666c647e767c747e767c748e868c848e868c848e868c949e969c949e969ca4aea6aca4aea6aca4aeb6bcb4beb6bcb4beb6bcb4beb6ccc4cec6ccc4cec6ccc4cec6dcd4ded6dcd4ded6dcd4ded6dcd4ded6dcd4eee6ece4eee6ece4eee6ece4eee6ece4eee6ece4eee6ece4eee6ece4eee6ece4eee6ece4ded6dcd4ded6dcd4ded6dcd4ded6dcd4ded6ccc4cec6ccc4cec6ccc4cec6bcb4beb6bcb4beb6bcb4beb6bca4aea6aca4aea6aca4ae969c949e969c949e868c848e868c848e868c847e767c747e767c746e666c646e666c545e565c545e565c444e464c444e46434b4149434b5159535b5159536b6169636b6169637b7179737b7179738b8189838b8189838b8199939b9199939b91a9a3aba1a9a3aba1a9b3bbb1b9b3bbb1b9b3bbb1b9c3cbc1c9c3cbc1c9c3cbc1c9d3dbd1d9d3dbd1d9d3dbd1d9d3dbd1e9e3ebe1e9e3ebe1e9e3ebe1e9e3ebe1e9e3ebe1e9e3ebe1e9e3ebe1e9e3ebe1e9e3ebe1e9e3ebe1e9e3ebe1e9e3ebe1e9e3dbd1d9d3dbd1d9d3dbd1d9d3dbd1d9c3cbc1c9c3cbc1c9c3cbc1c9b3bbb1b9b3bbb1b9b3bbb1b9a3aba1a9a3aba1a9a39b9199939b9199938b8189838b8189838b8179737b7179737b7169636b6169636b6159535b5159535b4149434b41494f474d454f575d555f575d556f676d656f676d757f777d757f777d858f878d858f878d858f979d959f979d959fa7ada5afa7ada5afa7bdb5bfb7bdb5bfb7bdb5bfb7cdc5cfc7cdc5cfc7cdc5dfd7ddd5dfd7ddd5dfd7ddd5dfe7ede5efe7ede5efe7ede5efe7ede5efe7ede5efe7ede5efe7fdf5fff7fdf5fff7fdf5fff7ede5efe7ede5efe7ede5efe7ede5efe7ede5efe7ede5efe7edd5dfd7ddd5dfd7ddd5dfd7ddd5cfc7cdc5cfc7cdc5cfc7bdb5bfb7bdb5bfb7bdb5bfb7ada5afa7ada5afa7ad959f979d959f979d858f878d858f878d858f777d757f777d757f676d656f676d655f575d555f575d454f474d454048425a5058525a5058526a6068626a6068727a7078727a7088828a8088828a8088829a9098929a909892aaa0a8a2aaa0a8a2aab0b8b2bab0b8b2bab0b8b2cac0c8c2cac0c8c2cac0d8d2dad0d8d2dad0d8d2dad0e8e2eae0e8e2eae0e8e2eae0e8e2eae0e8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8e2eae0e8e2eae0e8e2eae0e8e2eae0e8e2dad0d8d2dad0d8d2dad0d8d2cac0c8c2cac0c8c2cac0b8b2bab0b8b2bab0b8b2baa0a8a2aaa0a8a2aaa098929a9098929a9088828a8088828a8088827a7078727a7078626a6068626a6058525a5058525a5048424a4c445e565c545e565c646e666c646e666c747e767c747e768c848e868c848e868c949e969c949e969ca4aea6aca4aea6aca4beb6bcb4beb6bcb4beb6ccc4cec6ccc4cec6ccc4ded6dcd4ded6dcd4ded6dce4eee6ece4eee6ece4eee6ece4eef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fce4eee6ece4eee6ece4eee6ece4eed6dcd4ded6dcd4ded6dcd4cec6ccc4cec6ccc4cec6bcb4beb6bcb4beb6bcb4aea6aca4aea6aca4ae969c949e969c949e868c848e868c848e867c747e767c747e666c646e666c646e565c545e565c544e46435b5159535b5159636b6169636b6179737b7179737b7189838b8189838b8189939b9199939b9199a3aba1a9a3aba1a9b3bbb1b9b3bbb1b9b3bbc1c9c3cbc1c9c3cbc1d9d3dbd1d9d3dbd1d9d3dbe1e9e3ebe1e9e3ebe1e9e3ebf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbe1e9e3ebe1e9e3ebe1e9e3ebd1d9d3dbd1d9d3dbd1d9d3cbc1c9c3cbc1c9c3cbb1b9b3bbb1b9b3bbb1b9a3aba1a9a3aba1a9939b9199939b9199838b8189838b8189837b7179737b7179736b6169636b6169535b5159535b51495f575d555f575d656f676d656f677d757f777d757f878d858f878d858f879d959f979d959f97ada5afa7ada5afa7bdb5bfb7bdb5bfb7bdb5cfc7cdc5cfc7cdc5cfd7ddd5dfd7ddd5dfd7dde5efe7ede5efe7ede5efe7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7ede5efe7ede5efe7ede5efd7ddd5dfd7ddd5dfd7ddc5cfc7cdc5cfc7cdc5bfb7bdb5bfb7bdb5bfb7ada5afa7ada5afa79d959f979d959f978d858f878d858f878d757f777d757f776d656f676d656f575d555f575d555058525a5058626a6068626a6078727a7078727a8088828a8088828a8098929a9098929aa0a8a2aaa0a8a2aab0b8b2bab0b8b2bab0b8c2cac0c8c2cac0c8c2dad0d8d2dad0d8d2dae0e8e2eae0e8e2eae0e8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8e2eae0e8e2eae0e8e2ead0d8d2dad0d8d2dad0c8c2cac0c8c2cac0c8b2bab0b8b2bab0b8b2baa0a8a2aaa0a8a2aa9098929a9098928a8088828a8088828a7078727a7078726a6068626a6068525a5058525a5c545e565c646e666c646e667c747e767c747e868c848e868c848e869c949e969c949ea6aca4aea6aca4beb6bcb4beb6bcb4beb6ccc4cec6ccc4cec6ccd4ded6dcd4ded6dce4eee6ece4eee6ece4eef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fce4eee6ece4eee6ece4eed6dcd4ded6dcd4dec6ccc4cec6ccc4cec6bcb4beb6bcb4beb6bcb4aea6aca4aea6ac949e969c949e968c848e868c848e868c747e767c747e766c646e666c646e565c545e56535b5159636b6169636b6179737b7179738b8189838b8189838b9199939b9199939ba1a9a3aba1a9a3bbb1b9b3bbb1b9b3bbb1c9c3cbc1c9c3cbc1d9d3dbd1d9d3dbd1e9e3ebe1e9e3ebe1e9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9e3ebe1e9e3ebe1e9e3dbd1d9d3dbd1d9d3cbc1c9c3cbc1c9c3bbb1b9b3bbb1b9b3bbb1a9a3aba1a9a3ab9199939b9199939b8189838b8189838b8179737b7179736b6169636b6169535b51595f575d656f676d656f777d757f777d758f878d858f878d858f979d959f979d95afa7ada5afa7adb5bfb7bdb5bfb7bdb5bfc7cdc5cfc7cdc5cfd7ddd5dfd7ddd5dfe7ede5efe7ede5efe7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7ede5efe7ede5efe7edd5dfd7ddd5dfd7ddc5cfc7cdc5cfc7cdb5bfb7bdb5bfb7bdb5bfa7ada5afa7ada59f979d959f979d858f878d858f878d857f777d757f777d656f676d656f575d555058626a6068626a7078727a7078728a8088828a8088828a9098929a909892aaa0a8a2aaa0a8b2bab0b8b2bab0b8b2cac0c8c2cac0c8c2dad0d8d2dad0d8d2eae0e8e2eae0e8e2eaf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2fae0e8e2eae0e8e2eae0d8d2dad0d8d2dad0c8c2cac0c8c2cac0b8b2bab0b8b2bab0b8a2aaa0a8a2aaa098929a9098929a8088828a8088828a8078727a7078727a6068626a6068525a5c646e666c646e667c747e767c748e868c848e868c848e969c949e969c94aea6aca4aea6acb4beb6bcb4beb6bcb4cec6ccc4cec6ccd4ded6dcd4ded6dce4eee6ece4eee6ecf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fee6ece4eee6ece4eed6dcd4ded6dcd4dec6ccc4cec6ccc4beb6bcb4beb6bcb4bea6aca4aea6aca49e969c949e969c848e868c848e868c847e767c747e766c646e666c646e56636b6169636b6179737b7179738b8189838b8189838b9199939b919993aba1a9a3aba1a9b3bbb1b9b3bbb1b9b3cbc1c9c3cbc1c9d3dbd1d9d3dbd1d9e3ebe1e9e3ebe1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3ebe1e9e3ebe1e9d3dbd1d9d3dbd1d9c3cbc1c9c3cbc1b9b3bbb1b9b3bbb1b9a3aba1a9a3aba199939b9199939b8189838b8189838b8179737b7179736b6169636b61696f676d656f677d757f777d758f878d858f878d858f979d959f979d95afa7ada5afa7adb5bfb7bdb5bfb7bdc5cfc7cdc5cfc7cdd5dfd7ddd5dfd7ede5efe7ede5efe7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7ede5efe7ede5efe7ddd5dfd7ddd5dfc7cdc5cfc7cdc5cfb7bdb5bfb7bdb5bfa7ada5afa7ada59f979d959f979d858f878d858f878d857f777d757f776d656f676d656068626a6078727a7078727a8088828a8088828a9098929a909892aaa0a8a2aaa0b8b2bab0b8b2bab0b8c2cac0c8c2cac0d8d2dad0d8d2dae0e8e2eae0e8e2eaf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2faf0f8f2fae0e8e2eae0e8e2ead0d8d2dad0d8d2cac0c8c2cac0c8b2bab0b8b2bab0b8b2aaa0a8a2aaa098929a9098929a8088828a8088828a7078727a7078726a6068626a6c646e667c747e767c747e868c848e868c848e969c949e969c94aea6aca4aea6bcb4beb6bcb4beb6bcc4cec6ccc4cec6dcd4ded6dcd4dee6ece4eee6ece4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4fef6fcf4eee6ece4eee6ecd4ded6dcd4ded6ccc4cec6ccc4ceb6bcb4beb6bcb4beb6aca4aea6aca49e969c949e969c848e868c848e868c747e767c747e766c646e66636b6169737b7179737b8189838b8189838b9199939b919993aba1a9a3aba1a9b3bbb1b9b3bbb1b9c3cbc1c9c3cbc1d9d3dbd1d9d3dbe1e9e3ebe1e9e3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1f9f3fbf1e9e3ebe1e9e3ebd1d9d3dbd1d9d3cbc1c9c3cbc1c9b3bbb1b9b3bbb1b9a3aba1a9a3aba199939b9199939b8189838b8189838b7179737b7179636b61696f676d757f777d757f878d858f878d858f979d959f979d95afa7ada5afa7adb5bfb7bdb5bfb7bdc5cfc7cdc5cfc7ddd5dfd7ddd5dfe7ede5efe7ede5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5fff7fdf5efe7ede5efe7edd5dfd7ddd5dfd7cdc5cfc7cdc5cfb7bdb5bfb7bdb5bfa7ada5afa7ada59f979d959f979d858f878d858f878d757f777d757f676d65"],
    [0x1FED000, "11111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111112121222221111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111112222231211111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111112122323333222111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111122223333323121211111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111121212132323343333333222121111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111111121222222333333333332323121211111111111111111111111111111111111111111111111111111111111111111111111121212111111111111111111111111111111111111111111111111111111111111111212121111111111121212121111111111111111111111111111111111111111111111111212121212121212122223233333333333333333332222221212121212121211111111111111111111111111111111111111111111111111111111112121211111111111111111111111111111111111111111111111111111111111112121212111111111112221212111111111111111111111111111111111111111111111112121212121222222223333333333333333333332323221212121212222212111111111111111111111111111111111111111111111111212121223222222111111111111111111111111111112111111111111111111111111121212232222222212221223232322221111111111111112121212221111111111111112121212232323222323232333333433343334333433343333333323232323233322222111111111111111111111111111111111111111111111111122222232322121111111111111111111111111111111211111111111111111111111222233323232222222223232323231212111111111111111222222212111111111111111222233323232323233333333333333333333333333333333333333333333333232212111111111111111111111111111111111111112121212222323233333322221111111111111111111111112122222221111111111111112121223233333333333332333333333333322222212121212122323233222221212121212122323233333333333333333333333333333333333333333333333333333333333333222221111111111111111111111111111111111111121222222223333333232312121111111111111111111111122222222212121211111112122222233333333333333333333333333323232322122222222323333323221212122222333333333333333333333333333333333333333333333333333333333333333333333323221212111111111111111111111111221111111122323232333333433333333222212121111111111121212122323333333222322222222232323343334333433343334333433343333333333332323233333343333333323333334344544443434333433343334343433343334333433343334333433343334333433343333333222221212111211121112121212122121212122323333333333333333333232322121211111111111212222333333323333334342323232333333333333333333333333333333333333333333333333333333333333333444444444545454434333333333333333434333333333333333333333333333333333333333333333323232212121212121212111222222222222111333333333333333333333333333222222121212121223232333333333343545454444333333333333333334343444333333333333333433333333333333333333333434454555555555555544444433343434343444443333333333333333333333343434343433333333333333333323232323222222222222232332322222233333333333333333333333333232323221222222222233333333333334444454545443433333333333333444445343433333333333333333333333333333333333344445555555555555545454434343434444444454434333333333333333333333334443434333333333333333333333434343433332323233333333232323343434343433343334333433333333333333332333333433343334343545555555555444443334343434354656555444443434343444443434333433343334343435454556565655555555555545454445454545555554444434343434343434343445454544443434333433343434344545454545444443333333333333344333334443434343333333333333333344434333333333333333333334455555555554545343434333444446566665645453434444444454434333333333333333444455555555656565555555555454545555555555545454544344434343444444445454545454434343433343434444545455545454545343433333343435443435454544443434333434343434354544444334333333333334343545555555555555554444444445465767777766655555454545554544444433343334343445455556565766665555555555555556566655555555555555554555555555565656555555555545444444444445454555555555555555554444333344445553444444545454434343444344444444555454434343333333333444445555555555555454545454544556667777777675656454545455545454444343434344444455555556666675656555555555556666666565555555555555556665666666666665656555555555555554545454555555555555555454545444444545454545455555555555454545565555455555555555444444443444454545555555555555555555555555565768777877777776666555555555555555555545454545555556565767777766666656565667676777766666565656676767677767777777777766666666566666666666555655565656565656555555554444555555545555555555545555566666656555555555555454545444444454555555555555555555555555555556677777777777767675656555555555666565656555555555555566667777767666666566666677777676767666666666767777777777777777767676666666767676767665656565556565666565555554555545555555555655565556565657677776666655555555555555554555455555565656555555555555555656576767777877787777777766665656566767676767666666565656566767777777777767676767677777777777777767777777777877787778777777777777777777777777777766666666666767676666555555555555666555656565556566666677767675656555555555656565545555555555556565555555555555555566677777777777777777767676656666677777767676767666666666777777777776777676767777777777777776777777777777777777777777777777777777777777777777767676666666767676766565555555555656666766666666676767787778777776666666566766666656555655565667666666665656565656676778777877787778777877777777676778788888777777777777677777797878777877777777777877787778777877787778777877787878777877787879887877787879788887777777777777777777766666555566666776767676767676777777777777777676666666767676756565555566666676766666656666666667777777777777777777777777777777777788889787777777777777777778878787777777777777777777777777777777777777777777778787777777778897878787878888989787777777777777777776766566665667677777777777777777787778777877777777777777777777766666666767677777776767676767777778777877787778777877787777777778798999988878787777777878798989888877787778777878787878777878787888787878787879888877787879899988898889898a999988877778777877787777777766667777777777777777777777777777777777777777777777777787868676666677777777777677777787777777777777777787878777777777777777898999a8988787778777878889999998978777777777777787878777777788889887878788878897978777778999a9989898999999a9a8978787777777777777777777888877777777787879787877787778777877787778777877787879899987877777777877787778788989988889787978797889898988787778777878798a9aaaaa99998888888989899a9aaaa998898888787978798989888989898a9a99999999899a9a99999888898a9aaaaa9a9a9aaaaaaaa9999889787878787879788989988998988797777788878787777777777777778787777777777889999997978777777777777778888999a998988888878888999898978787777777888999aaaaa9a9a99898989999999aaaa9a9a89897888788888999999898999999aaa9a9a99999a9a9a9a9a8989999aaaaaaa9aaaaaaaaaaa9a9a898978787878788889999aaaa9999888878798989888877787778787878898888787878898a9a9aa99888777877787878798a9aaaaaaa99999999999a9a9a99998888787878898a9aaaaaaaaaaaaa9a9a9a9a9aaaaaaaaaaa99999989898a9a9a9aaa9a9a9aaaaaaaaaaaaaaaaaaaaaaaaa9a9aaaaaaaaaaaaaaaaaaaaaaaaaaa999999898989899a9aaaaaaaaaa9a997788989999797878777777788889898878788889999aaaaa9a89787877777778888999aaaa9a9a9a9a9a9a9aaaaaaa9a998988788889999aaaaaaaaaaaaaaa9aaaaaaaaaaaaaaaaaaa9a9a9999999aaaaaaaaa9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9a9a999999999aaaaaaaaaaaaaaaa98898a9aaaa9998988888889899a9a999999999a9aaaaaaaaaa9999988797879898a9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9999999a9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa89999aaa9a9a89898988899999aa9a9a9a9a9aaaaaaaaaaaaa9a9a898888888999aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9a9a9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9aaaaaaaaaaa9999999a9a9a9aaaaaaaaaaaaaaaaaaaaaaaaaaaa99999999a9a9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9a9a9a9a9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9a9a9a9a9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa9aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
    [0x1FEE700, "30b5041c10490022104d0b79002b02d00b68ab4208d028310132102af5d3281c03210b4b00f00ef8f6f7d6f8002802d10020f6f713f9201c064b00f003f830bc01bc00471847c046405600030148fe09b1ad0f08a9430f08"],
    [0x1FEE800, "0c480068554669005144c9000b18187c800700280bdb08480570187c0221084318740648064900f004f806488746064887460847c03305080432020280e8fe09058d0508ae83050804860508"],
    [0x1FEE880, "ffc1bffe0976013639400045013d003502020a10e902124000760f623920003f"],
    [0x1FEE8C0, "0301e7fe09050003e1541808050305000500320003e1541808050304000500320019ea00000508"],
    [0x1FEE900, "bedde7e827e6d6dde3ff"],
    [0x1FEE920, "bfe7d7e9e6d9d7d900e300d71be900d5e300d9e2e8e6d5e6adff"],
    [0x1FEE960, "bbe300d9e2e8e6d5e6b800d500e8d9e6e6d500e8e6d9e1d900d900e3fed71be900daddd7d500d7e3d6d9e6e8e300d8d900e2e9ead9e2e7fed9e7d7e9e6d5e700d9e2e5e9d5e2e8e300d9e7e8ddead9e600e017adff"],
    [0x1FEE9E0, "7d10ce456b3529310829e724c61ca51884146310420c00000000000000000000"],
    [0x1FEEA00, "6310"],
    [0x1FEEA40, "1d4b00f02ff8f5f750ff002828d0f5f73eff002824d019480068194988421fd0184988421cd01849884219d017490022174b0879002802d0086898420dd028310132102af5d3181c0321124b00f00af881000918c900104809180889f5f75eff01bc0047184700b50c4b9e4630b50c4801680c480c4b184701a4ff0964260003d9de03084dd20308bd990408405600030148fe09b1ad0f084056000341eafe09bc2f020202093f0275c00308"],
    [0x1FEBE00, "7601363920002e05320202007601377bbefe097600617bbefe09ff39980808007bbefe091e0062007bbefe09310035020204320202013101350202053202020145013e003502020aff01bffe093574320202000110000b000c00102d00124000ff41bffe0980073574320202000110000b010c01190000000000002f05320202012d0532020244300202010cbefe09760f62390f003f"],
    [0x1FEBF00, "0948007860214843084909684018c08dc008002800d101200549086005490868053008607047c04605320202c8db0608e83102020c320202"],
    [0x1FEEB00, "cfe1d500e4e6d9e7d9e219d500e7e3e1d6e6ddd500d7e3d6e6d9fee300d7d5e1e4e300d8d900d6d5e8d5e0dcd5abff"],
    [0x1FEBF40, "f0b519480478194805681948037800260027381c6040012108400ad015490978b94205d0602078434019408d002800d0013601379f42ecd3002e00d10126602060434019c08d010940084018311c06df002800d10120084908600849086805300860f0bc01bc004704320202c8db06084430020205320202e83102020c320202"],
    [0x1FEBFC0, "064800782c2148430549096840180221c1770449086805300860704704320202742c05080c320202"],
    [0x1FEEB60, "0e4801880e4b994205d0832901d10d4b9f460d4b9f460d4800682c2151434018c17f002901d00a4b9f460321c1770948094b00f002f8094b9f4618470232020240010000984305085c3e0508742c05080486050800befe09058d0508167e0508"],
    [0x1FEEBE0, "f0b51e4c24681e4d2d6800260027ff221c480078874211d2e85d01210840b0420ad1602078430019018c174b994203d1418d002900d03a1c0137e9e71348b100401813497301c91803682027ff2a05d03b430360c8238b71ca7108e03b4206d08a79be2a03d3bb43036000228a710136022ecbd3f0bc01bc0047c046c8db06089c52080844300202400100008032020288320202"],
    [0x1FEEC80, "03817c1f08050000a327002f270301eefe0905000a032a0119bd00c00ef8ecfe090c080819cc003f036113140802050100050000000f000100034d2514080505fafffaff0f0001000100050c0c0803611314080205010000000200190001000ef98a490805040f0e1ed74908050b030d04010ef8ecfe09080f"],
    [0x1FEED00, "f0b5071c81000918c900284e7618284b00f04af8274800780221084000283cd02548006825490978254a00290ad0038c934202d1438d002b02d160300139f4e72c250be01f4800681f49884229d11f480078002825d1358901353581ac08053400231b485900405ac106c90e614309098205d20e62431209520111434204d20e6243120992021143124a5800121811800133202be5d32c2d03d3381c0e4b00f003f8f0bc01bc00471847c04640560003e1ebfe09992a0003c8db060844300202400100006426000331f40308e59e03023c9203023c9603029dae0f08"],
    [0x1FEEE00, "10b5041c0d4900220d480b68834204d004310132102af8d307e011018031803108482022084b00f007f8201c074b00f003f810bc01bc00471847c046f00c0003a327000060eefe096d190f08a9430f08"],
    [0x1FEEE60, "54463f357f41df493f569f62ff6e5f77ff7f3f35df499f623f77aa0275330000"],
    [0x1FEEE80, "0e480f49002281500432202afbd30d480d4900220d4b815202329a42fbd30c480022815202329a42fbd30a4801880a48002281520232402afbd37047e0bf00062222222200d00006ffb100008003000000d80006609703023c960302"],
    [0x1FEEB30, "c900bedde7e827e6d6dde300d8dde7e7dde4e3e900d500d5e1d9d519d5abff"],
    [0x1FEEEE0, "0948007809490968085c0121084040010749401880790522be2800d30d2205490868801808607047053202029c520808883202020c320202"],
    [0x1FEEF20, "392000ffe1eefe091050002833effe0910ea021240002896f64a08"],
    [0x1FEEF3C, "392000ffe1eefe09105000284feffe0910ea021240003e"],
    [0x1FEEF54, "392000ffe1eefe091050002867effe0910ea0212400028533a4b08"],
    [0x1FEF000, "fd1000dae3dd00d9e2eae3e0e8e300e4d9e0e3fecae6e3e8d9e8e3e600c1e0d5d7ddd5e0abff"],
    [0x1FEF030, "c900cae6e3e8d9e8e3e600c1e0d5d7ddd5e000d7e6d9e7d7d9e9abff"],
    [0x1FEF060, "c900cae6e3e8d9e8e3e600c1e0d5d7ddd5e0fed6e0e3e5e9d9e3e900e300dbe3e0e4d9abff"],
    [0x1FEF090, "c900cae6e3e8d9e8e3e600c1e0d5d7ddd5e000d8d9e6e6d9e8d9e9abff"],
    [0x1FEF0C0, "c900cae6e3e8d9e8e3e600c1e0d5d7ddd5e000e7d900d8d9e7dad9eeabff"],
    [0x1FEF100, "020339200010ed0212400028bccf4a08"],
    [0x1FEFF00, "1998000008"],
    [0x1FEFF40, "b50001002d000100cb0003009a000600c40009004d020c006a010f00a9020f000c021200a3001500af001800cc001b0029031e00250021009c0024003b00270049012a00ffff0000"],
    [0x1FFA400, "30b545480068454988421ed0444988421bd04449884218d000f066fb00281bd1414c002500232078002801d0013360730020e070a073e07310340135062df2d3002b09d000f061fb06e038490020002288540132a02afbd3354b00f003f830bc01bc00471847000132494018704760214843314909684018704730490968085c0121084070472e480088182148432d494018704700b5fff7f6ff807802bc084700b529480068273000783f21084002d1fff7e9ffc07802bc084730b5051cfff7d2ff041c207800280bd0281cfff7cfff418d002905d0c16c6268914201d1201c00e0002030bc02bc084700210170174a831a1b091649cb5cdb095b00807800018018037370471349086013490a8801231a430a807047c04664260003d9de03084dd20308bd99040880ff030260ff03021110ff0980ff0302c8db06089c520808e231020234ad53082c35020280ff030260ff03020c32020272320202f0b5304800214170c1702f4d2d782f4e3678b54250d0281cfff7a1ff00284bd0041c281cfff77bff071c301cfff777ffb84203d1fff780ff00283dd0fff782ff0a2810d001280ed00f2805d00b2803d01f48fff7aaff32e020780128f8d11d481d4908602be02078012807d1fff764ff002818d01948013545701de0184f7e5d802ee5d2fff758ff01213c2803d30221782800d30321761a7e55002e03dd1148114908600be0fff74dff01280f4800d10f481049086002e00f4bfff725fff0bc01bc0047e0ff0302053202020432020200f1fe0920f1fe090c320202e0ff030260ff0302f4f1fe090c32020240f1fe0944f2fe090c32020279c5ff0910b50b4bfff702ff0a4c607800280cd000216170e070084c2068002805dd0a2106df002800d10120206010bc01bc0047c9df0608e0ff0302e831020230b5124c2568124bfff7e2fe2068a84218d0104bd878002814d00021d9700138051cfff700ff00280cd0fff714ff2068094bfff7cdfefff7e9fe0128074800d10748206030bc01bc0047c0460c3202022de80608e0ff030231c2040888f1fe0914f2fe0900b509480078fff7dcfe002801d0fff7f0fe06490a8801231a430a80044908680530086001bc004705320202723202020c3202021d490a8801231a430a801c49086805300860704730b5041cfff793fe051c184a137a002b02d10134147202e00c21a976697730bc01bc0047124a107a12490b68002802d11a330b60704701380f4a107005330b60704700b50d4a107a002111720138fff76efe0c2181764177094908680530086001bc0047723202020c320202e0ff0302e0ff03020c32020205320202e0ff03020c32020200b50a480078fff776fe002803d0022101700521417006490a8801231a430a80044908680530086001bc004705320202723202020c32020270b500250026281cfff759fe002807d00178012904d10221017005214170012601350a4800788542edd3002e07d0084c2068084bfff718fe0748206002e0074bfff712fe70bc01bc0047c046443002020c32020231c20408b8f1fe092120080870b500250026144c2468281cfff727fe002809d0a80021582022114204d1114321500122aa40164301350c4800788542ebd30b4bfff7e8fd00250122aa40164204d0a80021582022914321500135062df3d370bc01bc0047542a040844300202194e080810b511480078041cfff7cdfd017b002908d08268201c04b4fff7c9fd04bcc16c91420ad009480078fff7e7fd002804d1074908680530086002e006480649086010bc01bc0047c04604320202053202020c3202027df1fe090c320202f0b5234d2d78234e3678281cfff79dfd041c0120207003206070a6700020e07303201d49485503201c494855281cfff790fdc06c6060301cfff787fd071c02203873301cfff785fdc06cb860301c144bfff77afd00280dd002212170052161700021104a5155022804d10f4980224a557f223a7300f0aaf8002801d100f0b7f80a49086805300860f0bc01bc0047c0460532020204320202e9ff030260ff030249c4ff09e9ff030260ff03020c3202023a4b7046586000f018f8002803d00120374b5b681847374b9e46f0b557464e464546354b1847354909688978344a002901d00121917053681847f0b5314c32480068807800284cd1a078002802d00020a07020702078002843d1012020700025281cfff71afd017b002901d0013901730135062df4d3002500260027281cfff70cfd041c217800291dd0281cfff72ffd002803d1201cfff742fd14e01b4a515d002907d001395155002903d10127281cfff760fe617801396170002903d1201cfff72dfd01260135062dd7d31048002e02d11048002f04d00f4bfff7ddfc012000e00020f0bc02bc0847c046e0ff0302e0ff0302f3a9ff0925d304082c350202e0ff0302e0ff03022c350202e9ff0302c4f1fe097cf2fe09c58c05080c4900220c4b0879002802d00868984205d028310132102af5d3002070470120704700b505480421054bfff7a7fc01bc0047c0464056000341abff0941abff09b1ad0f08"],
    [0x1FFAF00, "00b0ff090004107a00b4ff090004137a00b8ff090008117a00c0ff090004127ac0afff09107a0000107a107a88afff09d4324c0800000000e0324c08597e0008137a107aa8afff09d4324c0800000000e0324c08597e0008117a107aa0afff09d4324c0800000000e0324c08597e0008127a107a88afff09d4324c0800000000e0324c08597e0008008000c0000c0000280a28280000000011feec09fff8eb00000000c0000c0000008000c00008000000000000000000000000000000000000ff7f4b72567b347bba7fde7ff27a997f000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"],
    [0x1FFB000, "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010010000101400000000000000000000000000000000000000000000000000000000110100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001044000010240000102400001024000010240000102400001024000010244414110142444414222242442222224522225224222245222252242222452222000000001100000044111100444444112222444422222222222222222222225200000000000000000000000011000000441100004414000045120000441200000000102400001024000010540000104400001024000010240000102400001024522422224522222224222222222222222222222222222222222222222222225222222245222252242222452222522422224522225224222245222222242222224212000042120000421200004212000042120000421200004212000042120000000010240000102400001024000010240000102400001024000010240000105422222245222252242222452222522422224522225224222245222222242222222222222222222222222222222222222222222222222222222222222222222222421200004212000042120000421200004212000042120000421200004212000000001044000010240000102100000010000000000000000000000000000000002222222222222222222222221122222200112122000010110000000000000000222222222222222222222222222222222222223221222233101132330000113142120000421300004213000043130000431300004313000043130000431300000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000001113000000110000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000011000000411100004144000041220000412200000000000000000000000000000000110000004411110044444411222244440000000000000000000000000000000000000000000000001100000044111100000000000000000000000000000000000000000000000000000000000000000000004122000041220000412200004122000041220000415200004145000041242222452222522422224522225224222245222222242222222222222222222222444444112222444422225224222245222252242222452222522422224522222211000000441101004444010022240100222401002224010022240100222401000000412200004122000041220000412200004122000041220000412200004122222222522222224522225224222245222252242222452222522422224522222224222222222222222222222222222222222222222222222222222222222222222224010022240100222401002224010022240100223401002234010032340100000011510000001000000000000000000000000000000000000000000000000024222222111122220000111100000000000000000000000000000000000000002222222222222232212222331011313300001011000000000000000000000000333401003334010033340100333401001134010000110100000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000001000000000000000000000000000010000101500005115000051550100452515000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000005100001045000051440000514400104544005144441045444410454444442552014425520144252215442522524425225244252222442522224425222200000000000000000000000001000000010000001500000052010000221500000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100100001015010051541511514454555144444451444444000000000000001000000051000010450000104511005144551145444455444451444444454444444444444444444444444444444444444444444444444444444425222244252222442522224425222244252222442522224425222244232222221500002252010022221500222215002222520122222215222222522222225200000000000000000000000000000000000000100000005101001145011155440000000000000000001000001011000051150000451500004415000044540100000000100000001000000010000000510000005100000051000010450000104545444444454444444544444444444444444444444444444444444444444443444454444444542222445422224454222244542222445422224454222244542222442422222222222222222222222222222222222222222222222222222222222222332222223323222233332222333323223333332233333322333333223333332222222222222222222222322222223322223233232233333332333333333333155544445344444453444444534444445344444453444444534444445344444444540100445401004454010044540100445301003453010033530100335301000000514400005144001045440010454400104544001045440010454400005144443433444433334444333343343333433333633333336633333366363363663644542222445422224454222244542222445422224454222243542222435422222222222222222222222222222222222266666666666666666666666666666666223333332233333322333333223333336666666666666666666666666666666633333333333333333333333333333333666636336666363366663633666636335344443453444433534434335344343353443363533433635334336653346366335301006343150066431500664315006643150066431500664315006643150000005144000051440000514400005144000051440000514400001045000010453366666634666666346666663466666634666666346666663466666634636666335422223354222236532222365322226653222266532222665322226653222266666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666636336666363366663633666636336666363366663633666636336666363353346366533466665334666653346666533466665334666653346666533466666643150066431500664315006643150066431500664315006643150066431500000010450000104500001045000010450000104500000051000000510000005134636666346366663463666644636666446366664463666644636666443333336653222266532222665322226653222266532222665322226653222233532222666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666666363366663633666636336666363366663633666636336666363366663633533466665334666653346666533466665334666653346666533466665334663666431500664315006643150066431500664315006643150066431500334315000000775100777717707777777777777777777777707777770077777700007777454444445145444417514544771751557777171177777777777777777777777744542222445422224454222255555555111111117777777777777777777777776666666666666666666666665555555511111111777777777777777777777777666666666666666666666666555555551111111177777777777777777777777766663633666636336666363355555555111111117777777777777777777777775334364353344454534455155555117111117777777777777777777777777777545511001511770071777707777777777777777777777707777777007777000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000011000010150000105500000000000000000000000000000000000000000000000000000000010000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000001001000010150100005155000051450010454500104545005144450051444510454445104544450100000015000000150000005401000054010000441500004415000044540100000000000000000000000000000000000000000000000000000000000000000000105515001045540010454400104544001045220010452200104522001045225144444551444445454424254422222522222225222222252222222522222225445401004444150044441511224454552242544422225244222252332222523300000000110100005501000054010000540100005301000053010000331500000010452200104522001045220010452200104533000051330000513400005164222222252222232522332325333323253333232533332625336626256666262522225233222253333333533333335333333353333333563366665633666656333315000033150000331500003315000033150000331500003315000033150000000051640000516400001025000010250000104500000051007077170077777766662625666626256666262566662625666626253466262545342625514423256666563366665633666656336666563366665633666656336666563366665633331500003315000033150000335301003353010033530100335301003353710070777777777777777777777777777777707777770077777700707777000000771745242577514425771755557777111177777777777777777777777777777777666656336666563335335353515555151711117177777777777777777777777733547107531571771571777771777777777777077777770077770700770000000000000000000000000000000000000000000000000000000000000000000000007777770000000000000000000000000000000000000000000000000000000077777700000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"],
    [0x1FEFFA0, "bfe7d7e9d8e300d8d900dbd9e0e300e4e3e600a4fee6e3d8d5d8d5e7ad00c0e3dbe300d8d9e6e6d9e8d9b8fee0e9e8d5d8e3e600e5e9d9d6e6d5adff"],
    [0x1FEF120, "0203090affc5a7ff0939200010ec0212400028bccf4a08"],
    [0x1FEFF08, "c900e1d9d8e300d8e300e4d9e6dddbe300d8d9ddece3e9fefd1000e1d5dde700dae3e6e8d9abff"],
    [0x1FEF140, "0203090afff9a6ff0939200010ee0212400028bccf4a08"],
    [0x1FEF178, "020339200010e50012400028bccf4a08"],
    [0x1FEF188, "39200010ee021240003c"],
    [0x1FEF1B8, "39200010ec021240003c"],
    [0x1FEF1C4, "39200010ef02124000ff65a7ff092e0b3502020048002400ff83a7ff0910f0021240003e"],
    [0x1FEF1F4, "0203090aff2da7ff0939200010f30212400028bccf4a08"],
    // Tempo do Imperador: código, sprite de costas e fundo de gelo; fonte: hack-fonte/nuvem/protetor/imperador.py
    [0x1FF1000, "004b1847db12ff09004b18477913ff09004b1847ed14ff09184729490022002806d00b68834204d004310132032af8d30322101c704710b5041c09f01efa002809d1201c09f013fa01881e4a914202d1418d002900d1002010bc02bc084730b5002419480078844226d2201cfff7e3ff00281fd0051ce86cfff7cfff032819d1124800780121a14008420fd1a87e0c2810d1687f0c280dd1688d30214843ea8d0a214a43904205d2012100e00221201c013002e00134d4e7002030bc04bc1047f0ff03026502000044300202efff030230b5041c0d1c224801780122a2409143017020480022835c002b04d00132032af9d3002015e080232b438354151c201c09f0b5f9c16caa0017488150174801780470174802780f231a4009010a430270012030bc02bc084710b5124800881249884211d11148007809f099f9041ce06cfff76bff032807d20d49095c0f221140022901d1201c00e0002010bc02bc0847efff0302fcff0302f0ff030205320202ffff0302e23102024901000004320202fcff030270b5041c0b4a555c0f200540201c09f06cf9061c0c20b0767077022d07d17076f0763077301c211c034bfff733ff70bc01bc0047fcff03025bc6ff0910b52e480068002810d1fff748ff00280cd00138fff77cff002807d0284c2068284bfff719ff2848206002e0274bfff713ff10bc01bc004770b525480068002835d1244800684078002830d122480088292108422bd1214c2478201cfff70bff002824d0051ce86cfff7f7fe03281ed11b4e0121a1401b4a1078084202d00020306014e06b8de88d834210d1012b0ed9686d154908420ad13068984207db013b3360124a10780121a14008431070104bfff7d2fe70bc01bc0047c046403002020c32020231c204080024ff09453c0708403002020c3202027232020205320202e8310202efff030200000001efff03024de8060830b5fff737ff041c002803d02c342578ff202070144bfff7a5fe002c00d0257030bc01bc004730b50024fff723ff002811d00e4800780e4909682c22424389180c4a12788a760c4c2468800024182568182028432060094bfff784fe002c00d0256030bc01bc0047d929080805320202742c050804320202542a04085da5ff0930b51b4c25681b4bfff76cfe2068a84215d06878184bfff765fe041c174bfff761fe201cfff76dfe002808d0c06cfff75afe032803d2011c201cfff709ff30bc01bc004700b5fff770fe00280bd00138fff7a4fe002806d009480a4bfff742fe08bc0120184708bc9e46074b1847c0460c320202656a0708e1b9040831c5ff098024ff09c58c0508cda9ff09381c514600f007f803b038bc9846a146aa461a4b184730b5041c0d1c281c09f04cf8002807d12068fff717fe032802d2281c00f003f830bc01bc004710b5041c0f490968095d89000e4800680068091849680d4811df21010c4809180c4820220c4bfff7f9fd210180310b4820220b4bfff7f2fd10bc01bc0047c046513409089c520808f43b09080026ff09000100006c29ff096d190f086c29ff096d190f081648174912df1748174912df1748184912df184818490022835a8b520232602afad316490022835a8b520232602afad3704700b512490022124b0879002802d00868984208d028310132102af5d3181c04210d4bfff7b0fd01bc0047a02bff0900800006ec29ff0900d00006ec29ff0900d800068c29ff093c9203023c96030240560003011eff09b1ad0f0800b51b4800780121084201d0fff7b2ff18480178002901d0fff7c5ff01bc004770b5154c2478201c08f0abff051ce86cfff77dfd061c011c201cfff72dfe0f49895d0f221140e88d022904d0192148432f30302106df6a8d801a0021081a08490860084908680530086070bc01bc0047ffff0302fcff030205320202fcff0302e83102020c32020200b51748007808f078ffc06cfff74bfd1449095c0f221140134b18680530022900d00630186001bc004700b50f4908780f2202400a7000090d4908700d490022885c7f23184088540132032af8d3fff766ff094908680530086001bc0047c04605320202fcff03020c320202ffff030205320202fcff03020c320202f0b5071c81000918c900384e7618384c247838480068005d44214843364942183589002d06d11088344908431080a82033490880281c202d01d34020401b4008304908800f2800d90f200101084300022d490880202d2bd1201c08f010ff406d2a4908421dd1201cfff7d0fe28490968095d890027480068006809184b6826480068005d442148432449401880888005400c2349401823490b604860224888608868fff7e5fe2149087801221043087001353581402d15d91d480068005d442148431c49421810881b498843108000201a4908801a4908801a490880381c1a4bfff7a2fcf0bc01bc0047c0464056000305320202e87c0308300602020010000050000004540000044c000004000000019c520808f43b0908e87c03083006020200000106d400000400020084ffff0302e87c0308300602020010000050000004540000044c000004a9430f08"],
    [0x1FF1E00, "f0b5071c81000918c900354e76183548007802210840002804d1381c324b00f05df858e03589002d3bd1304800683049884250d12f48007800284cd1002400252d480078844211d2201cfff7f4f800280ad0c06cfff7e1f8032805d22749095c0906002900db01250134e9e72448017801220a40aa422ed0002d0ed1fe2211400170204b00f02af81f4b00f027f81f4803211f4b00f022f81de0a8201d490880002501353581281c102d01d92020401b19490880102d06d1fff7d2fa17490878012210430870202d05d3002030811449088014490880f0bc01bc00471847c04640560003992a00039dae0f086426000331f40308e59e030244300202fcff0302ffff030281eefe096dc0030801edfe09b1ad0f085000000454000004ffff03025000000454000004"],
    [0x1FF2400, "ff0d15ff0939200010f10212400045003f003502020a3574320202000100010b000c00387432020200010001ff7515ff0910f202124000ff9f15ff093c"],
    [0x1FF2480, "ff0d15ff0939200010f10212400045003f003502020a3574320202000100010b000c00387432020200010001ff7515ff0910f202124000ff9f15ff093e"],
    [0x1FF2500, "1998000003f115ff0905000508"],
    [0x1FF2540, "c900ced9e1e4e300d8e300c3e1e4d9e6d5d8e3e600d8d9fefd1000d7e3e1d919e3e9abff"],
    [0x1FF2580, "fd1000d5dbe3e6d500d8e3e1dde2d5fee300cddcd9d9e600bde3e0d8abff"],
    [0x1FF2600, "100008003e0000f001f013f025f037e049c0ef4003f06240740cf07cf08ef0a0f0b2fef0c4f0d6f0e8f0faf10cf11e7130fe080000f044013f4dc00000c016c0ddd031c0c400bf32d0422e34e023003444df253333d44c20333310e3e400c00cd4000dcf0c73ed3c0c4400ec330d3744630e730134b3ce3443c44ef17fa131910d0198c3e0ef0ef19ffef1b1f1c3f1d5f1e7f1f9f20b121d7e00980000bf8900e0ab00a900e088a800e09900b800e077bb00009f00c70000becb68ff6c0033b8c4edeeab4c8b0047cbbb99b98c899801998c998989988900040099988a43d7ef44ee00ce34e43433443d370033433b983443b4b9004b4399997978b99900998999ed4e44d33600443333447b33438700994944999999479b1099993700077999b99b6d9b1223110bd4110f02ac3301185743011534011937f11df2cef2e0e5f2f2f3048316e08c03239e03275aaf032bbe400b12dbe0101c9a448900b18988880003999b1288989900099a99000587b200139c101400d09988010d99109899aa002599a9889900988888a988a88898028898988989ff0134fc008f9998fbeebb99e800f17e99f8e1dbbbe900ef649979feb798bb01c7bb770f0000c8020c54fb03a8ce03acf7124fed000100e7dd0f00ddde1225fef3c1f3d3f3e5f3f7f409f41ba42dd0a013e3be01b0e0bb99880010ce9b98012a880000ee00bce0dec59b5e127a039912226db49801d01003c001031116b99988b8ec980079b8cb9899772b9b007bb722b9b9bbbbbb00b99ceb99cbcb1ec900fdee11eedf1111160011ed111111111d15001111d57dec00007c9a01f8bcb40007034d7d40036cbf100343f441f4cff4e1f4f3f5058517552f05231e05275f052bf0d52f0022521d4a22c622220055d52222565d222204ee5d5555000003e055800003dacd5544b42ae100442612e122221211b4500325000b001e120022565c001111e1221111e55d00152110ae25d2cee208fe0fc001015bc10e0020d02203fd3c33c4003c0043c1003734c100430014c1003411c100130011d4001321eb004e7f44f41ef5cff5e1f5f3f605f61732efc041f772041211aa5e551550d100ee6500f255dddddd6add9653101366010b5c010f5d55c5f01f1204e1251003e1002b93000cddddb2d3c0fff6a1f6b3fff6c5f6d7f6e9f6fbf70df71ff731f743fff755f767f779f78bf79df7aff7c1f7d3c0f7e557f7000000"],
    [0x1FF296C, "ff7fff7f9b7f947f727fd576d1728c6a8d6a8c6a8d6a6c666841a41821040000"],
    [0x1FF298C, "00002a6aee6e317354779877797bbb7b327f557f787f987f9b7fdc7fdd7fff7f0000e46887692a6aee6e317354779877bb7bff7f0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"],
    [0x1FF29EC, "10800300000020012002200330000430052006300730e0f00ff01f902f082009300a00300b300c300d200e38300ff00ff01fa02f1020110030122013301420150e30163017f00ff01fa02f18002019301a201b201c03201d301e301ff00ff01f80a02f20302130223023002024202530263027e0f00ff01fa02f283029302a00302b202c302d302e38302ff00ff01fa02f302031002032203320342035042036203720b00f38200039203a203b203c20003d203e203f2040200041204220432044205845402f46f0016013472048002049204a204b204c00204d204e204f20500020512052205320540820552056203b5720580c2059205af00700175b20005c205d205e205f20016020612062206300050064206520662067201068206920376a206b20186c206df00720176e206f0020702071207220730020742075207620770020782079207a207b8040377c207d207e207ff7f007f017f027003710f001f013f025a060378020018120822083082084208500018620870e208820894019f005b0178a00208b208c208d208e00208f20902091209200209320942095209600209720982099209a03209b209c209df0074017"],
    [0x1FF2BA0, "10c013000011111111515555552055770004f7ff57555520ffff7003f5ff44143202224444212245000355800007574524227f57150a22ff7f17200322f00112a000143100183322223233002255552524555582003455258953559189105515997003919999710077888818878888885481000331700348000b44830a88887777600157000b550277775f5577f700ae5fc000ae00b7685555726756005552775655127756052588775785000382000700815877771355575530751100dc10033151757500711757377755711303773517317773000310e3ab3003555003f5010e75111211160a99893844200399000788004844898843447837004334773743337727003353444455554454e100030143000a15535555006fd8200320423500e310031191990a89111179000377200315001177885511711848008388981889889938248998000399790112779121997900037777937910ed3e55551003309760ab10a320a277007737117779371399007753379937753779a601215701255575013000037706117377113100060003134333400373777731400350e7c0f007405f273253772722cb017710037752018f253061206518553333f00190135555715618000338011a310266100373e30115026d10037599f1417840e3f4317601db501381ff7701b277338300cf3391197133023b00f5539940893730037513400302d30375111955151750e710ef7d33f00302f512fd130111b6151003bd030e15023330031121700391027f0019557797195573970277517399775100ffff810002ff33f3ff3ff30006e00009000a301533f333223f363353001f100313112b102f53f09133a0f72080107b11515115281151039b5501d98933130089883333818833130211817791391102201308771799191003995115001999311319193193001931339319333399a5500379012379330207534003aa90c951034917215d37021533c0700300a81171379177770088957787589513990659199399992003016d992999792003950007559902699d32f655458003615114571202202c22310003110007000c221200311322121111221204212222217200d255557c1304801003148800f21003152204225151755702281799a932bd37209b33004a3357004f3c5715015000030207020f9977d6020a10039704529910034002796e170308100319500300f8001411017717157177177100e6115175991003991511124dc04003000f577799995987f710e3047603ae02bf11002f8292049c5078053b4503ff453343446044130b92af778788771200227533125275532100755f5353f55ff3551af55ff505622003f50007880378377989773703f50165900006993900c089717999c004210529355755311177015511737957157700035087008a8700138711317308873353751457797711021171887877710545185e8800419800b810fb104920e351207797053998117577980033758799558588991055879800039999ffff055f77ffff7f0003ff100361f70007a002775757770004bb002357001b6003002e5f202a1529cb24a300d75fff1003ff20035047e310e3d053a0637f7377007e4003e4208710835003ff35033f55531955ff7f068b1003ff5701356e5f00a610037f3041f05f70c533557530033500077501707f1003e0605df01f401fbffff79b8808ff898888e11fbd9988c100161001988898aacc711f10b7999b4018888899aa00a9cacccccccc666688211fb5bb9950198898a944aa10196c66662001f5df37bdbb603601bcaa201d1039202032c6bb02cf5055aaaa401dec02eeeee6eeeeee0006eeda12ead01fce007a001ccc0022cecef01f1097eeee10431020032ebbd0f03f003fce103eeceebbdb725d07a100eb209d888800d5acd130a120456c121f99bb5b10239c30a39a89602310e2521f99fb2c5ff50132b920c72047ac9a61660122d21f8899dbff115b841163ccaa8988f21ffff749fb02a788b900038898f25ad1f26c12d289000288ff9f01cfc101d30006888b8888a801ded4100311cdca0002cc0002cca88a013acaccc600d9c601a4c639cca9418e11cb01cec66e00b47f6c01da001d91a711aa5116900731e6bfb01a6c9015d037504f716331e721b3ef4077701d201fce201ef07d522a31ebf9f09d605f1209f0bc5229cecc0060ff2252f0e032c8b0f81119112111401132f740cf3027c02b22eb9a10ed12eb42f2f6031a20e5207b1367ac120b0004c6d7000402338a019aac2049018814afc51205120a8888f9023b98123f04f98a8888b80003987fa03423f71007f7f7f7f7776f7f04640a547f100b1007002000179f047a7f7f2010001a1a73202b0a7cff64a6101f00401027401f2a9a247f4017fd305e3ab1503f1263126b1273f7044f777f02831015008b891adb0408140c00cccacc66e6a8cc6c5fe602866c228b02932303436c1183d3120b13f76c220fecee429b6277ff41a433d821d5b218324530475003f2b4ffb04ff2d4f2e6f2f8729ef31492bb1364fb350d3003f33d4376e2386c10130222ff150d2003050e150f151380df231b410af61327400f04dc30dc9a83b414d78afe04de226b127315e31243124b0ca179c905f20cad797f00067798423fff4233f0056cb85211d0281cce1cd2f040f1c03ef03f9b1406a377779b1d2778b7f08a09c506a3554f77b799bf1d4fd79b53224706ab165d16d616c3fb004a0c7d309f241d066faa102306bb8956e177b7bb0ca177779223db16f236258827230092bb16ac2003f3448316c3572516dbeece41b1f01fc708ca001feeee6630031579f01fed757f3533c03fbb559b4550ac774d0d8898bb7b037f751bac16bbf667c106d320ff321a9a16b347f6b97d990037613f06a3680f00187dd17f8c1233b977778032b2317575cd1da5096657771dae00075700128f2e7f5757550dc2301f522cb01ffb302b503ff01f701f4f3f75305f3edf8c106b4545452bb3900754543954549007f01f501fb499f03ffc403f48f3f05f203768f3f07f4545cf98f3f09f454598f3f0bf201f68d3c7f0df005f5b545458d3f0ff30ff0d99bb4b45f0bfb11f99004790512f4444d00133893433608920ff401fb444449b8876440a539873017fd50146aa53a9ef233339a3da53ec399865bd5a530a6efe64e855df1a1f1a531a8a45fbd5ffcee67a134547c8c5aae5b550f653a57faa466a457ac03f0ab4c077a656ba53f7442b886b5a530aeeacb5da35c1da53eb4abb0b2230ca4d02e08801a89a53d295f752ef4b01c088b9000388789800037873f1df31e9983344063488983333f1ff61ff337f340ff0f21f501d3ffff23f32490e4ef0103ef05f605d301f000000"],
    // Tempo do Imperador: código, sprite de costas e fundo de gelo; fonte: hack-fonte/nuvem/protetor/imperador.py
    // Ordem e escudo Nv. 2; fonte: hack-fonte/nuvem/protetor/ordem.py
    [0x1FEF214, "39200010f4021240003c"],
    [0x1FEF244, "0203090afff9a6ff0939200010f40212400028bccf4a08"],
    [0x1FEF27C, "392000ff65a7ff092e0b3502020048002400ff83a7ff0910f0021240003e"],
    [0x1FEF2AC, "000203ffc1a8ff09090aff1da9ff0939200010eb0212400028bccf4a08"],
    [0x1FFAB40, "f0b5071c00250026281cfff78cfc041c281cfff7b2fc00282bd1e078002848d00136013800f088f8021ce17b002909d110882f4b98432f4b184310802e482f4b188011210139e1731020401a000208432b4b188000292cd12a48002303802a480380101c294b00f041f80020e07060731fe00136e07800280bd0617b2278914215d0013800f058f8214b00f02ff80020e070617b2278914201d02020a073627300f04ff800f057f8e070002801d000f07af80135062d00d2a6e7002e13d11548154b00f013f81548154b00f00ff81548154b00f00bf81548154b00f007f8381c144b00f003f8f0bc01bc004718472047000c000000040000403f000050000004520000045000000452000004617a0008617a0008107a000095940008137a000095940008117a000095940008127a0000959400089dae0f08442148433b494018704700b5281cfff7f8fb217801394900401802bc084730b5041ce00034494018051ce888334bfff7c1ff3349884203d1281c324bfff7baff3148324bfff7b6ff1820604330494018304b1b5d002100222f4cfff7acff402801d3002000e0013030bc02bc0847c0b5e0780138fff7c4ff061c28480068405dfff7beff071cfff7c0ff400024494318388c19780906091640183084788c597809060916401870841e480078002807d13e22b85c04231840b15c99430143b154a07b002812d00138a0733188164a002808d01143318040080101084300021349088003e09143318011490880c0bc01bc0047c0463006020200afff0919950008ffff00002594000820afff094596000828afff0990afff0975750008e87c030898afff09e59e0302001000004c0000044c000004"],
    [0x1FFC400, "184760214843144909684018704713490968085c012108407047114909684000085a70470f490022002806d00b68834205d004310132032af8d3002070470a49885c0f210840704700b5fff7daffc06cfff7e8ff02bc0847c8db06089c52080838300308f0ff0302fcff030203b5fff7ebff021c03bc08bc022a01d1072018479e46f0b5474680b4071c014b1847c0465d66040810b5094bfff7b2ff084800880849884206d1084c20680849884201d10748206010bc01bc0047c046d5210808e2310202aa0200000c32020279024b0840cbff0930b5124c2478201cfff791ff051ce88d4008698d884201d3081c01380c490860201cfff78aff002808d0201cfff78bff01218140074a13780b431370064908680530086030bc01bc0047c04605320202e831020266ff03020c32020230b5041cfff76bff002815d06508ad000b482d1800202860201cfff766ff01218140084a13780b4206d08b431370201cfff74fffc06c286030bc01bc0047c04668ff030266ff030230b5214c2478201cfff745ff002834d01e480078fff73fff00282ed1610889001b4809180d68002d27d0201cfff72dffc06ca84221d1174d2d686879a9790840ff281ad0144bfff71fff0004000c642106df462911d2114a10880121084310806878a97809020843e978090408432979090608430a49086002e00a4bfff704ff30bc01bc0047c046043202020532020268ff03020c320202d1690a08723202020c32020255d406084200121991812218253205231370214a12682c236b43d218137f042181400b43137770470022510009198b89834202d00132042af7d3101c7047f0b5041c0d1c1548fff7efff042820d11448fff7eaff061c042806d11248fff7e4ff061c042800d103260327032e00d10227301c0d49fff7c6ff381c0c49fff7c2ff013fb74200d1013f381c0949fff7bafff0bc01bc0047c046742c0508aa020000a90200004901000049010000aa020000a9020000"],
    [0x1FFCA00, "10b5041c0d4900220d480b68834204d004310132102af8d307e011018031803108482022084b00f007f8201c074b00f003f810bc01bc00471847c046f00c000345270000c0caff096d190f08a9430f08"],
    [0x1FFCAC0, "0000ff7ff97ff47fef7fea7fe57f047f437e827dc17c007c004c000000000000"],
    [0x1FFCB00, "090ae2005800003affd5c4ff093574320202000100010c003874320202000100013c"],
    [0x1FFCB40, "4100cbff09287e024b08"],
    [0x1FFCB60, "c900c3e1e4d9e6d5d8e3e600d9ece4e9e0e7d500e3fed5e0eae3b800e5e9d900e4d9e6d8d900e1d9e8d5d8d9fed8d500eaddd8d500d900eae3e0e8d500d9e6e6d5e2d8e3adff"],
    [0x1FFCC00, "c900cae6e3e8d9e8e3e600c1e0d5d7ddd5e000e6d5d7dce3e9abff"],
    [0x1FFCC30, "c900cae6e3e8d9e8e3e600c1e0d5d7ddd5e000e5e9d9d6e6e3e9abff"],
    // Ordem e escudo Nv. 2; fonte: hack-fonte/nuvem/protetor/ordem.py
    [0x1FFCC60, "0045270301caff0905000a0028000c08080274a92009020501000100000008000400050321091e08020200000200034d2514080505fbfffbff0a00000001000e875b4908040a0385141408020501000100000009000100040a0274a92009020501000100080000000400050379221408050201000200050b000d05041408"],
  ],
  // tabelas copiadas da própria ROM: [de, para, entradas copiadas, total, valor das que faltam, valores finais]
  tabelas: [
    [0x52608, 0x1FFE400, 308, 320, 0x08058604, [0x09FFE000, 0x09FEE800, 0x09B4F1A0]],   // switch "ao entrar" (habilidade - 2)
    [0x5371B0, 0x1FFEA00, 319, 322, 0, [0x09FFE220, 0x09FEE920, 0x09B4EEB4]],   // descrição curta
    [0x5376AC, 0x1FFF000, 319, 322, 0, [0x09FFE260, 0x09FEE960, 0x09B4EED2]],   // descrição longa
    [0x46B9E8, 0x1FFF600, 60, 67, 0, [0x09FFE2C0, 0x09FEE8C0, 0x09FEEC80, 0x09FF2500, 0x09B4EFD8, 0x09B4EFDB, 0x09FFEF3E]],   // animações gerais: 60 "Haze roxo", 61 Distúrbio, 62 dreno, 63 Imperador
    [0x1253FF0, 0x1FEB200, 733, 747, 0, [0x09FEEB00, 0x09FEEB30, 0x09FEF000, 0x09FEF030, 0x09FEF060, 0x09FEF090, 0x09FEF0C0, 0x09FEFF08, 0x09FF2540, 0x09FF2580, 0x09FFCC00, 0x09FFCC30, 0x09B4EF23, 0x09FFEF20]],   // textos da batalha + Distúrbio (2) + Protetor Glacial (6) + Imperador (2)
  ],
};
// Tecla 0 no Quetzal: moto do personagem 657 com ou sem capacete. Os dois desenhos ficam em arquivos e só vêm ao usar;
// a escolha fica neste navegador e nunca vale na sala por rollback (lá todos rodam a mesma ROM).
const Moto = {
  chave: "kn-moto-capacete", dados: {}, avisar: false,
  ligado() { try { return localStorage.getItem(this.chave) === "1"; } catch { return false; } },
  async ler(nome) {
    if (!this.dados[nome]) {
      const r = await fetch(`hack-fonte/nuvem/moto/${nome}.bin?v=${ASSET_V}`);
      if (!r.ok) throw new Error("sem arquivo");
      const b = new Uint8Array(await r.arrayBuffer());
      if (b.length !== 0x4800) throw new Error("tamanho errado");
      this.dados[nome] = b;
    }
    return this.dados[nome].slice();
  },
  // remoto: veio do dono da moto pelo cabo. Só muda o desenho aqui, não a escolha guardada neste navegador
  async aplica(run, v, remoto) {
    if (!run || !run.moto) return;
    try { const b = await this.ler(v ? "capacete" : "moto"); run.worker.postMessage({ t: "moto", v, remoto: !!remoto, bytes: b.buffer }, [b.buffer]); }
    catch { if (this.avisar) toast("Não deu para trocar agora, tente de novo."); this.avisar = false; }
  },
  troca() { const run = Play.run; if (run && run.moto) { this.avisar = true; this.aplica(run, !this.ligado()); } },
  feito(v) {
    if (v == null) { if (this.avisar) toast("O capacete é só de quem está nessa moto."); this.avisar = false; return; }
    try { localStorage.setItem(this.chave, v ? "1" : "0"); } catch {}
    this.avisar = false;
  },
};
// Relógio do dia e noite no Quetzal: hora real do aparelho ou hora do jogo (um dia passa em uma hora).
const Relogio = {
  ler(k, d) { try { return localStorage.getItem(k) || d; } catch { return d; } },
  gravar(k, v) { try { localStorage.setItem(k, v); } catch {} },
  modo() { return this.ler("kn-relogio", "real"); },
  rotulo() { $("btn-relogio").textContent = this.modo() === "jogo" ? "⏳ Hora do jogo" : "🕐 Hora real"; },
  enviar(run) { if (run && run.moto) run.worker.postMessage({ t: "relogio", modo: this.modo(), min: +this.ler("kn-relogio-min", "720") }); },
  troca() { this.gravar("kn-relogio", this.modo() === "jogo" ? "real" : "jogo"); this.rotulo(); this.enviar(Play.run); },
};
// Clima de verdade no Quetzal (clima.js): o tempo de agora onde a pessoa está (open-meteo.com, sem chave) vira o clima do
// jogo fora de casa: nublado, chuva, tempestade com raios, neblina, neve. Lugar: GPS do aparelho (o navegador pergunta uma
// vez); sem permissão, a cidade pela internet (ipwho.is), que pode errar: o botão 📍 grava a cidade escrita pela pessoa. Confere de novo a cada 15 minutos.
const ClimaReal = {
  w: null, quando: 0, timer: null,
  modo() { return Relogio.ler("kn-clima", "real"); },
  cidade() { try { return JSON.parse(Relogio.ler("kn-clima-cidade", "null")); } catch { return null; } },
  rotulo() {
    $("btn-clima").textContent = this.modo() === "jogo" ? "🎮 Clima do jogo" : "🌦️ Clima real";
    const c = this.cidade(); $("btn-clima-onde").textContent = c ? "📍 " + c.nome : "📍 Sua cidade";
  },
  troca() { Relogio.gravar("kn-clima", this.modo() === "jogo" ? "real" : "jogo"); this.rotulo(); this.inicio(Play.run); },
  // a pessoa escreve a cidade (o lugar pela internet pode dar outra cidade, ex.: São Paulo); vazio = descobrir sozinho
  async escolher() {
    const c = this.cidade(), nome = prompt("Sua cidade (para o clima do jogo ser o daí). Deixe vazio para descobrir sozinho:", c ? c.nome : "");
    if (nome === null) return;
    if (!nome.trim()) { try { localStorage.removeItem("kn-clima-cidade"); } catch {} }
    else try {
      const j = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&name=${encodeURIComponent(nome.trim())}`)).json();
      const r = j && j.results && j.results[0];
      if (!r) return alert("Não achei essa cidade. Tente só o nome (ex.: Campinas).");
      Relogio.gravar("kn-clima-cidade", JSON.stringify({ nome: r.name + (r.admin1 ? " - " + r.admin1 : ""), lat: r.latitude, lon: r.longitude }));
    } catch { return alert("Sem internet agora para achar a cidade."); }
    this.w = null; this.rotulo(); this.inicio(Play.run);
  },
  manda(run, w) { if (run && run.moto && run.worker) run.worker.postMessage({ t: "clima", w }); },
  // lugar: cidade escrita > GPS do aparelho > cidade pela internet (pode errar a cidade)
  async lugar() {
    const cid = this.cidade(); if (cid) return cid;
    try { const c = JSON.parse(Relogio.ler("kn-clima-lugar", "null")); if (c && c.gps && Date.now() - c.t < 6 * 3600e3) return c; } catch {}
    let c = null;
    if (navigator.geolocation) c = await new Promise((ok) => navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude, gps: true }), () => ok(null), { timeout: 15000, maximumAge: 3600e3 }));
    if (c) { c.t = Date.now(); Relogio.gravar("kn-clima-lugar", JSON.stringify(c)); return c; }
    try { const j = await (await fetch("https://ipwho.is/")).json(); if (j && j.success && j.latitude != null) c = { lat: j.latitude, lon: j.longitude }; } catch {}
    return c;
  },
  // A previsão (open-meteo) é conta de computador e às vezes põe trovoada onde está sol (15/11: chuva a 5 km dali).
  // Por isso a chuva vem do radar de verdade (RainViewer) e as nuvens de dia do satélite; a previsão fica para o resto.
  async radar(lat, lon) {
    const j = await (await fetch("https://api.rainviewer.com/public/weather-maps.json")).json();
    const fr = j && j.radar && j.radar.past && j.radar.past[j.radar.past.length - 1];
    if (!fr || Date.now() / 1000 - fr.time > 40 * 60) return null;
    const z = 7, n = 2 ** z, xt = (lon + 180) / 360 * n, yt = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n;
    const x = Math.floor(xt), y = Math.floor(yt), px = Math.floor((xt - x) * 256), py = Math.floor((yt - y) * 256);
    const img = async (u) => {
      const bm = await createImageBitmap(await (await fetch(u)).blob());
      const cv = document.createElement("canvas"); cv.width = cv.height = 256;
      const g = cv.getContext("2d"); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, 256, 256).data;
    };
    const cob = await img(`${j.host}/v2/coverage/0/256/${z}/${x}/${y}/0/0_0.png`);
    if (cob[(py * 256 + px) * 4 + 3] > 128) return null;          // nenhum radar alcança esse lugar
    const nivel = async (q) => {
    const d = await img(`${j.host}${q.path}/256/${z}/${x}/${y}/2/0_0.png`);
    const v = [];   // chuva nos 9 pixels em volta (1 pixel = 1,2 km): 0 nada, 1 azul chuva, 2 amarelo forte, 3 laranja/vermelho tempestade
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {   // 2 pixels já pegava a chuva de Vila Velha (15/11)
      const X = Math.min(255, Math.max(0, px + dx)), Y = Math.min(255, Math.max(0, py + dy)), k = (Y * 256 + X) * 4;
      if (d[k + 3] < 200) { v.push(0); continue; }                // transparente ou garoa fraquinha
      // azuis (claro ou escuro) e bege da garoa = chuva; só amarelo de verdade = forte; laranja/vermelho/roxo (vermelho alto, verde baixo) = tempestade.
      // (16/11: o azul claro 6cd1eb tem vermelho 108 e verde 209 e virava "forte" com chuva fraca no aeroporto de Vitória)
      const r = d[k], g = d[k + 1], bl = d[k + 2];
      v.push(r >= 180 && g < 150 ? 3 : bl >= r || bl > 100 ? 1 : g >= 200 ? 2 : 3);
    }
    // chuva (1) se chove em pelo menos 3 dos 9 (pegava a chuva de Vila Velha a 2 pixels, 15/11); a força é a do MEIO
    // (mediana) e não a pior: 16/11 a borda de uma tempestade a 1 km fazia o jogo trovejar com "Chuva leve" no MSN.
    v.sort((p, q) => p - q);
    return v[4] > 0 ? v[4] : v[6] > 0 ? 1 : 0;
    };
    // Chuva aparece já na primeira leitura; chuva forte/tempestade só se a leitura de 10 min antes também era forte
    // (16/11: a tempestade chegando pintou amarelo/vermelho em cima dele enquanto o MSN dizia "Chuva leve").
    const agora = await nivel(fr), antes = j.radar.past[j.radar.past.length - 2];
    if (agora < 2 || !antes) return Math.min(agora, 1);
    return Math.max(1, Math.min(agora, await nivel(antes)));
  },
  async satelite(lat, lon) {   // sol direto / sol total da última hora medida (só de dia)
    const j = await (await fetch(`https://satellite-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&past_days=1&forecast_days=1&models=satellite_radiation_seamless&hourly=shortwave_radiation,direct_radiation&timeformat=unixtime`)).json();
    const h = j && j.hourly; if (!h || !h.time) return null;
    for (let i = h.time.length - 1; i >= 0; i--) {
      const t = h.time[i], tot = h.shortwave_radiation[i], dir = h.direct_radiation[i];
      if (tot == null || dir == null || t * 1000 > Date.now()) continue;
      if (Date.now() - t * 1000 > 2.5 * 3600e3 || tot < 150) return null;   // velho demais, noite ou sol muito baixo
      const r = dir / tot; return r >= 0.6 ? 2 : r >= 0.3 ? 1 : 11;
    }
    return null;
  },
  async tempo() {
    const c = await this.lugar(); if (!c) return null;
    const lat = (+c.lat).toFixed(2), lon = (+c.lon).toFixed(2), nada = () => null;
    const [j, radar, sol] = await Promise.all([
      fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=weather_code,cloud_cover`).then((r) => r.json()),
      this.radar(+c.lat, +c.lon).catch(nada), this.satelite(lat, lon).catch(nada)]);
    const a = j && j.current; if (!a) return null;
    this.medido = { prev: a.weather_code, nuvens: a.cloud_cover, radar, sol };
    return Clima.doTempo(a.weather_code, a.cloud_cover, { radar, sol });
  },
  async inicio(run) {
    clearTimeout(this.timer);
    if (!run || !run.moto || (run.net && !run.free)) return;   // só Quetzal; nunca na sala por rollback
    if (this.modo() === "jogo") return this.manda(run, null);
    try {
      if (this.w == null || Date.now() - this.quando > 15 * 60e3) { const w = await this.tempo(); if (w != null) { this.w = w; this.quando = Date.now(); } }
      if (this.w != null && Play.run === run) this.manda(run, this.w);
    } catch (e) { console.warn("clima:", e.message); }
    this.timer = setTimeout(() => { if (Play.run === run) this.inicio(run); }, 15 * 60e3);
  },
};
// Encontros no mato mudados a pedido (07/11/2026): o Cubchoo também aparece no mato da Rota 117 (onde fica a história do
// Wally), no lugar do Drowzee (vaga 2 da tabela = 10% dos encontros), níveis 13-14. Lista de mato da 0.32 em 0x0917A2A0
// (4 bytes por vaga: nível mín., máx., espécie u16); igual na Alpha 9 e na Coop 3. Muda na memória ao abrir o jogo, então o
// arquivo da ROM (e o sha1 dos saves) continua o mesmo. Só troca se a vaga ainda for o Drowzee original.
const QZ_MATO = [[0x117A2A0 + 4 * 2, "0e0e6000", "0d0e6502"]];   // [onde, original, novo] — 0x265 = 613 = Cubchoo
function quetzalMato(rom) {
  if (String.fromCharCode(...rom.subarray(0xA0, 0xAB)) !== "PKM QUETZAL") return;
  const hex = (h) => Uint8Array.from(h.match(/../g), (b) => parseInt(b, 16));
  for (const [at, orig, novo] of QZ_MATO) { const o = hex(orig); if (o.every((b, i) => rom[at + i] === b)) rom.set(hex(novo), at); }
}
// Barco do Sr. Briney na Rota 104 (mapa 0.19; pedido 15/11): do píer (12,52), A virado para a água (12,53) pergunta
// "Você consegue manobrar esse barco sozinho, gostaria de tentar?". SIM: você anda para dentro do barco (como na cena do
// Sr. Briney), fica escondido nele e o Surf do jogo começa ALI MESMO (sem pulo) com o desenho do BARCO no lugar do Pokémon
// (marca 0x0203FF39).
// Navegando não há batalhas; ao descer em terra o barco fica estacionado ali (engine-worker barcoVigia). Fonte e explicação: hack-fonte/nuvem/barco/barco.py (gera fix/novo).
// A placa invisível (bg event 12 bytes: x, y, altura, tipo 0 = script) só vale na altura 4 do píer: surfando (altura 1)
// por perto não pergunta. A lista de placas do mapa é copiada para B.placas com ela no fim.
const QZ_BARCO = { mapa: [0, 19], barco: { id: 7, gfx: 88, x: 12, y: 54 }, placa: [12, 53, 4], script: 0x1FF1B20, placas: 0x1FF18A0,
  fix: [[2710132, "00b50004020c0021", "004b18473119ff09"], [2710200, "84769709", "6019ff09"], [2710400, "84769709", "6019ff09"], [2711300, "84769709", "6019ff09"], [2710336, "9c769709", "8019ff09"], [2711236, "9c769709", "8019ff09"], [2710500, "d4789709", "a019ff09"], [2710592, "d4789709", "a019ff09"], [2711400, "d4789709", "a019ff09"], [2711492, "d4789709", "a019ff09"], [2710600, "64799709", "601aff09"], [2711500, "64799709", "601aff09"], [2711980, "64799709", "601aff09"], [1137308, "201cc1f745fb207e0009c1f7b5fc", "00490847611dff09c046c046c046"], [2711040, "2ff63afd002833d0164c211d", "014b1847c046c046c11cff09"]],
  novo: [[33495840, "6a219b40000006056a1bff090f006018ff090905210d8000000601691bff09684fff00531cff0951000059ff0000134fff005c1cff09510000169b400100110139ff03029c09006c02686c026a216540000006016a1bff090f006018ff090905210d8000000601691bff096821654001000601ba1bff0921654002000601d81bff0921654003000601f61bff0921654004000601141cff096c024fff00561cff0951000059ff0000004fff005c1cff0951000005321cff094fff005a1cff0951000059ff0000004fff00581cff0951000005321cff094fff005e1cff0951000059ff0000004fff00641cff0951000005321cff094fff00621cff0951000059ff0000004fff00601cff0951000005321cff09169b400100110139ff03029c09006c0255f00059f0000000025307000253f000020808fe08fe00fe09fe01fe0afe02fe0bfe03fe"], [33495136, "d0e3d71c00d7e3e2e7d9dbe9d900e1d5e2e3d6e6d5e600d9e7e7d900d6d5e6d7e3fee7e3eedde2dce3b800dbe3e7e8d5e6ddd500d8d900e8d9e2e8d5e6acff"], [33495344, "00b5064b1b78002b02d0032002bc08470004020c0021024b1847c04639ff03027d5a2908"], [33496416, "201c1b4b00f033f81a480078002827d0208a6881608aa8811120e0726078202108436070144a10231078012108420ed0908858280bd1108a218a884207d1508a618a884203d150782021084350702432013be9d1207e0009084b00f008f804e0207e0009064b00f002f8064b184718472d710d0839ff0302108d030205720d0815740d08ab5a1108"], [33496256, "07480078002808d1064b00f008f8002803d0054c211d054b1847054b1847184739ff030279580c0830a703020d5e2908715e2908"], [33495392, "342fa008bc1400009039a008be1400009c51a008c41400000000000005110000"], [33495424, "542fa008bd140000b039a008bf140000bc51a008c51400000000000005110000"], [33495456, "ffffbc14d8630609c478970964759709e0324c08d9cf1d08ffffbd14d8630609c478970964759709e0324c08d9cf1d08ffffbe14d8630609c4789709c4759709e0324c08d9cf1d08ffffbf14d8630609c4789709c4759709e0324c08d9cf1d08ffffc414d8630609c478970924769709e0324c08d9cf1d08ffffc514d8630609c478970924769709e0324c08d9cf1d08ffff0511d86306099c5f0609b4540409e0324c08d9cf1d08ffff0511d86306099c5f0609b4540409e0324c08d9cf1d08"], [33495648, "ffffbc14d8630609c478970994759709e0324c0829632908ffffbd14d8630609c478970994759709e0324c0829632908ffffbe14d8630609c4789709f4759709e0324c0829632908ffffbf14d8630609c4789709f4759709e0324c0829632908ffffc414d8630609c478970954769709e0324c0829632908ffffc514d8630609c478970954769709e0324c08296329080000bc14d8630609c478970994759709e0324c08296329080000bc14d8630609c478970994759709e0324c0829632908"]] };
function quetzalBarco(rom) {
  if (String.fromCharCode(...rom.subarray(0xA0, 0xAB)) !== "PKM QUETZAL") return;
  const dv = new DataView(rom.buffer, rom.byteOffset, rom.byteLength), A = 0x08000000, B = QZ_BARCO;
  const p = (a) => { const v = a - A; return v >= 0 && v + 4 <= rom.length ? v : -1; };
  const hex = (h) => Uint8Array.from(h.match(/../g), (b) => parseInt(b, 16));
  const grupo = p(dv.getUint32(0x932FB8 + 4 * B.mapa[0], true)); if (grupo < 0) return;
  const h = p(dv.getUint32(grupo + 4 * B.mapa[1], true)); if (h < 0) return;
  const ev = p(dv.getUint32(h + 4, true)); if (ev < 0) return;
  const n = rom[ev], lista = p(dv.getUint32(ev + 4, true)); if (lista < 0) return;
  let achou = -1;   // o barco tem que estar no lugar de sempre
  for (let i = 0; i < n; i++) { const o = lista + 24 * i; if (rom[o] === B.barco.id && dv.getUint16(o + 2, true) === B.barco.gfx && dv.getInt16(o + 4, true) === B.barco.x && dv.getInt16(o + 6, true) === B.barco.y) achou = o; }
  const nb = rom[ev + 3], bgs = p(dv.getUint32(ev + 16, true)), tam = 12 * (nb + 1);
  if (achou < 0 || (nb && bgs < 0)) return;
  // confere tudo antes de mudar (metade do mod aplicada quebraria o surf)
  for (const [at, orig] of B.fix) { const o = hex(orig); if (o.some((b, i) => rom[at + i] !== b)) return; }
  const livre = (at, k) => at + k <= rom.length && rom.subarray(at, at + k).every((b) => b === 0xFF);
  for (const [at, d] of B.novo) if (!livre(at, d.length / 2)) return;
  if (!livre(B.placas, tam)) return;
  for (const [at, d] of B.novo) rom.set(hex(d), at);
  for (const [at, , d] of B.fix) rom.set(hex(d), at);
  if (nb) rom.copyWithin(B.placas, bgs, bgs + 12 * nb);
  const q = B.placas + 12 * nb; rom.fill(0, q, q + 12);
  dv.setInt16(q, B.placa[0], true); dv.setInt16(q + 2, B.placa[1], true); rom[q + 4] = B.placa[2]; dv.setUint32(q + 8, B.script + A, true);
  rom[ev + 3] = nb + 1; dv.setUint32(ev + 16, B.placas + A, true);
  dv.setUint16(achou + 20, 0, true);   // sem marca: o "removeobject" ao embarcar não esconde o barco do píer para sempre (o site cuida)
}
// Surf do personagem 657 (pedido 15/11): ele flutua no mar sem o Lapras, com uma AURA AZUL em volta (ideia tirada da
// moça do sprite 379, sem a pokébola). Numa faixa zerada no fim de uma tabela de sprites (nada aponta para lá):
// ele flutua de mãos um pouco levantadas (levitação; braços em scratchpad flutua/maos.py).
// 0x090F3000 a aura crescendo dos pés à cabeça (5 estágios x 3 direções, o 1º sem aura), 0x090F4E00 os 9 quadros
// finais 32x32 (parado e com faíscas; as cores 7 e 9 da paleta dele = aura), 0x090F6000 a tabela de imagens e
// 0x090F6140 um OAM "apagado" para o Lapras nascer invisível (o worker troca nos modelos só para o 657). O registro do sprite 660 (surf do 657) passa a usar esses quadros e as animações do 379. O
// engine-worker flutuaVigia faz a aura aparecer aos poucos desde o pulo e some com o Lapras. Fonte: scratchpad flutua/gera.py.
const QZ_FLUTUA = { reg: 0x1089094, orig: "ffffdf3aff1100022000200090010000d06306095c64060924620609dc030609e0324c08",
  novo: "ffffdf3aff1100022000200090010000d8630609b06406099c5f060900600f09e0324c08", dados: 0x10F3000,
  b64: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABIhABBCQwAAAAAAAAAAAAAAAAAAAAAAAAAAIiIAAEQkAABEIwEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAxNEIgREQkEDNENEFDNEQiQiREEEqiRAAhukMAQbuxNDIUACJEQwJEQzQBRDQ0FDRENCSkQ6QBtDsTABS7FAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAWC6tktk0apKNIQdEURTtRATUcUAElKEABAlEQAQURRrqwYQqh1GtNFIQ6RbNUQRXBUxAUglIQARUgEAQRUBAAAAAAACAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEDMBAAARAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAzAQAAEQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEQAAEEQAABEzAAAAAAAAAAAAAAAAAAAAAAAAAAARAQAARAEAADMRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABBDRAAxREQAMkNEEDNEVCFDRFUyM1U0ECIyIwAaIiJENAEAREQTAEQ0IwBERDMBRUQ0ElRFMyMzIyIBIiKhAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAABESEiTYRkEUpkSEgR1DOIEBNVZgARQ1UAEDQRABBBNSISERARRkjURohGpIQzTRFVVTEBVTQRABFDAQBSFAEAAAAAAAIAAAACAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQMwEAABEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEDMBAAARAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQIgIAEEUjNBBUREQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASAAAARBIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwQjREABFCRBBENERBNUQiUSRURFKkQkUwtDtDAL0bO0QzAQE0MxEDMzMyAzMzMwMyMyMBMiMiASQiEgCzKhEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABDQaquxAa2qoUvYHRARQUgAADE0AAASMQAAQqEAABBFtCphBtodhAZBSGgASIEGABNBCAATYQYAGgIAABQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQMgAAABEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABIhABBCQwAAAAAAAAAAAAAAAAAAAAAAAAAAIiIAAEQkAABEIwEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAxNEIgREQkEDNENEFDNEQiQiREEEqiRAAhukMAQbuxNDIUACJEQwJEQzQBRDQ0FDRENCSkQ6QBtDsTABS7FAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAIAAAkAAAAAAAAAAAAAAAAAAAAAAAAWC6tktk0apKNIQdEURTtRkTUcUJElKEcBclEZAXURRrqwYQqh1GtNFIQ6RbNUQRXBUxkUglIZARUnGXQRVxAAAAAAACAAAAAgAAAAkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQFzNxkHcRdwB5d5cAkJkJAAAAAAAAAAAAAAAAAAAAABczcQl3EXcJeXeXAJCZCQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEQAAEEQAABEzAAAAAAAAAAAAAAAAAAAAAAAAAAARAQAARAEAADMRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABBDRAAxREQAMkNEEDNEVCFDRFUyM1U0ECIyIwAaIiJENAEAREQTAEQ0IwBERDMBRUQ0ElRFMyMzIyIBIiKhAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAAAgAAAAAAAAAAkAAACQAAAAAAAAAAABESEiTYRkEUpkSEgR1DOIEBNVZgARQ1VwFzQRkBdBNSISERARRkjURohGpIQzTRFVVTEBVTQRCRFDcQdSFHEJAAAAAAIAAAACAAAAAAAAAJkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXM3GQdxF3AHl3lwCQmQkAAAAAAAAAAAAAAAAAAAAAFzNxCXcRdwl5d5cAkJkJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQIgIAEEUjNBBUREQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASAAAARBIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAwQjREABFCRBBENERBNUQiUSRURFKkQkUwtDtDAL0bO0QzAQE0MxEDMzMyAzMzMwMyMyMBMiMiASQiEgCzKhEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAAAAAAAAAAAAAAAAAAAAABDQaquxAa2qoUvYHRARQUgAmTE0CZkSMQBwQqEAcBdFtCphBtodhAZBSGgASIEGCRNBCAATYZYAGnJ3ABR3mQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXMgCQdxEAAHl3AACQmQAAAAAAAAAAAAAAAAAAAAASlwAAcZcAAHcJAACZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABIhABBCQwAAAAAAAAAAAAAAAAAAAAAAAAAAIiIAAEQkAABEIwEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAxNEIgREQkEDNENEFDNEQiQiREEEqiRJAhukMAQbuxNDIUACJEQwJEQzQBRDQ0FDRENCSkQ6QBtDsTCRS7FJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAnAAAAJwAAkHcAAAB5AAAAkAAAAAAAAAAAAWC6tktk0apKNIQdEURTtRcTUcV3ElKEeRclEZAXURRrq5YZqh1GtNFIQ6RbNUQRXBUxcUglIXcRUnGXQRVxCQkJAAByAAAAcgAAAHcJAACXAAAACQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQFzNxkHcRdwB5d5cAkJkJAAAAAAAAAAAAAAAAAAAAABczcQl3EXcJeXeXAJCZCQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEQAAEEQAABEzAAAAAAAAAAAAAAAAAAAAAAAAAAARAQAARAEAADMRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJABBDRAAxREQAMkNEEDNEVCFDRFUyM1U0ECIyIwAaIiJENAEAREQTAEQ0IwBERDMBRUQ0ElRFMyMzIyKRIiKhAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAJAAAAAACQkAAAACcAAJAnAACQdwAAAHkAAACQAAAAAAAAAAABESEiTYRkEUpkSEgR1DOIFxNVZncRQ1V5FzQRkBdBNSISERkRRkjURohGpIQzTRFVVTFxVTQRdxFDcZdSFHEJkAAAAHIJAAByAAAAdwkAAJcAAAAJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXM3GQdxF3AHl3lwCQmQkAAAAAAAAAAAAAAAAAAAAAFzNxCXcRdwl5d5cAkJkJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQIgIAEEUjNBBUREQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASAAAARBIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAAAwQjREABFCRBBENERBNUQiUSRURFKkQkU5tDtDCb0bO0QzAQE0MxEDMzMyAzMzMwMyMyMBMiMiASQiEpCzKhEJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQAAAAkAAAAAAAAAAAAAcAAAAHkAAAB5AAAAkAAAAAAAAAAAAAAAABDQaquxca2qoUvYHRcRQUh3dzE0mXkSMQB5QqEAeRdFtCphBtodhHZBSGh3SIF2lxNBeAkTYXYJGnJ3CRR3mQAJAAAAAAAAAAkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXMgCQdxEAAHl3AACQmQAAAAAAAAAAAAAAAAAAAAASlwAAcZcAAHcJAACZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABIhABBCQwAAAAAAAAAAAAAAAAAAAAAAAAAAIiIAAEQkAABEIwEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAJAAAAAAAAAAcAAAAHAAAACQAAAAeQAxNEIgREQkGTNENEFDNEQiQiREF0qiRHchukN3QbuxNDIUACJEQwJEQzQBRDQ0FDRENCSkQ6RxtDsTdxS7FHcAAAAAAAAAAJkAAAAAAAAAlwAAAAcAAAAJAAAAlwAAAAAAkHcAAJAnAACQJwAAkHcAAAB5AAAAkAAAAAAAAAAAcWe6tktk0apKNIQdEURTtRcTUcV3ElKEeRclEZAXURRrq3YXqh1GtNFIQ6RbNUQRXBUxcUglIXcRUnGXQRVxCXcJAAByCQAAcgkAAHcJAACXAAAACQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQFzNxkHcRdwB5d5cAkJkJAAAAAAAAAAAAAAAAAAAAABczcQl3EXcJeXeXAJCZCQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEQAAEEQAABEzAAAAAAAAAAAAAAAAAAAAAAAAAAARAQAARAEAADMRAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAJAAAAB5AAAAeQAAAHkAAAB5ABBDRAkxRESZMkNEGTNEVCFDRFUyM1U0FyIyI3caIiJENAEAREQTAEQ0IwlERDMBRUQ0ElRFMyMzIyJxIiKhdwAAAAAAAAAACQAAAAAAAACXAAAABwAAAJcAAACXAAAAAACQdwAAkCcAAJAnAACQdwAAAHkAAACQAAAAAAAAAABxESEiTYRkEUpkSEgR1DOIFxNVZncRQ1V5FzQRkBdBNSISERcRRkjURohGpIQzTRFVVTFxVTQRdxFDcZdSFHEJdwkAAHIJAAByCQAAdwkAAJcAAAAJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXM3GQdxF3AHl3lwCQmQkAAAAAAAAAAAAAAAAAAAAAFzNxCXcRdwl5d5cAkJkJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQIgIAEEUjNBBUREQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASAAAARBIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQAAAHAAAABwAAAAeQAAAJAwQjREABFCRBlENERBNUQiUSRURFKkQkU3tDtDd70bO0QzAQE0MxGTMzMykzMzM5MyMyNxMiMicSQiEnezKhF3AAAAAAAAAAAAAAAACQAAAAAAAAAAAAAACQAAAAkAAAAAAAB5AAAAeQAAAHkAAAB5AAAAkAAAAAAAAAAAAAAAABfXaquxca2qoUvYHRcRQUh3dzE0mXkSMQB5QqEAeRdFtCphdtodhHZBSGh3SIF2lxNBeAkTYXYJGnJ3CRR3mQAJAAAACQAAAAkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXMgCQdxEAAHl3AACQmQAAAAAAAAAAAAAAAAAAAAASlwAAcZcAAHcJAACZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAJmQCZmQCQCRIheRdCQwAAAAAAAAAAAAAAAAAAAAAAAAkAIiIAAEQkAABEI3EHAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAHkAAAB5AAAAeQAAAHkAAACQAAAAeXcxNEInREQkFzNENEFDNEQiQiREF0qiRHchukN3QbuxNDIUdyJEQ3JEQzRxRDQ0FDRENCSkQ6RxtDsTdxS7FHcAAAAACQAAAJcAAACXAAAAlwAAAJcAAAAJAAAAlwAAAAAAkHcAAJAnAACQJwAAkHcAAAB5AAAAkAAAAAAAAAAAcWe6tktk0apKNIQdEURTtRcTUcV3ElKEeRclEZAXURRrq3YXqh1GtNFIQ6RbNUQRXBUxcUglIXcRUnGXQRVxCXcJAAByCQAAcgkAAHcJAACXAAAACQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQFzNxkHcRdwB5d5cAkJkJAAAAAAAAAAAAAAAAAAAAABczcQl3EXcJeXeXAJCZCQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAAEQAAGUQAdxEzAAAAAAAAAAAAAAAAAAAAAJkACQARkQkARAGQADMRdwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAHkAAAB5AAAAeQAAAHkAAAB5eRdDRHkxRER3MkNEFzNEVCFDRFUyM1U0FyIyI3caIiJENHEHREQTl0Q0I3dERDNxRUQ0ElRFMyMzIyJxIiKhdwAAAAAAAAAACQAAAJcAAACXAAAAlwAAAJcAAACXAAAAAACQdwAAkCcAAJAnAACQdwAAAHkAAACQAAAAAAAAAABxESEiTYRkEUpkSEgR1DOIFxNVZncRQ1V5FzQRkBdBNSISERcRRkjURohGpIQzTRFVVTFxVTQRdxFDcZdSFHEJdwkAAHIJAAByCQAAdwkAAJcAAAAJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXM3GQdxF3AHl3lwCQmQkAAAAAAAAAAAAAAAAAAAAAFzNxCXcRdwl5d5cAkJkJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAAAAAAAAAAAAAAAAAAAAAAAAAAAJCQkJAQIgIJEEUjNBdUREQAAAAAAAAAAAAAAAAAAAAAAAAAAACQAAASkJkARBJ3dwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAJAAAAB5AAAAeQAAAHkAAAB5AAAAeQAAAJA3QjREdxFCRBdENERBNUQiUSRURFKkQkU3tDtDd70bO0QzcXE0MxFzMzMyczMzM3MyMyNxMiMicSQiEnezKhF3AAAAAAkAAAAJAAAACQAAAAkAAAAJAAAACQAAAAkAAAAAAAB5AAAAeQAAAHkAAAB5AAAAkAAAAAAAAAAAAAAAABfXaquxca2qoUvYHRcRQUh3dzE0mXkSMQB5QqEAeRdFtCphdtodhHZBSGh3SIF2lxNBeAkTYXYJGnJ3CRR3mQAJAAAACQAAAAkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXMgCQdxEAAHl3AACQmQAAAAAAAAAAAAAAAAAAAAASlwAAcZcAAHcJAACZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQAJCZeQB5d3eQdxIheRdCQwAAAAAAAAAAAAAAAJmZCQB3d5cAIiKXAEQkdwlEI3GXAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQAAAAkAAAAHkAAAB5AAAAeQAAAHkAAACQAAAAeXcxNEInREQkFzNENEFDNEQiQiREF0qiRHchukN3QbuxNDIUdyJEQ3JEQzRxRDQ0FDRENCSkQ6RxtDsTdxS7FHcJAAAACQAAAJcAAACXAAAAlwAAAJcAAAAJAAAAlwAAAAAAkHcAAJAnAACQJwAAkHcAAAB5AAAAkAAAAAAAAAAAcWe6tktk0apKNIQdEURTtRcTUcV3ElKEeRclEZAXURRrq3YXqh1GtNFIQ6RbNUQRXBUxcUglIXcRUnGXQRVxCXcJAAByCQAAcgkAAHcJAACXAAAACQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQFzNxkHcRdwB5d5cAkJkJAAAAAAAAAAAAAAAAAAAAABczcQl3EXcJeXeXAJCZCQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkJkAAHl3AJB3EQB5F0SQdxEzAAAAAAAAAAAAAAAAmZkAAHd3CQARcQkARHGXADMRdwkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAHkAAAB5AAAAeQAAAHkAAAB5eRdDRHkxRER3MkNEFzNEVCFDRFUyM1U0FyIyI3caIiJENHGXREQTl0Q0I3dERDNxRUQ0ElRFMyMzIyJxIiKhdwAAAAAAAAAACQAAAJcAAACXAAAAlwAAAJcAAACXAAAAAACQdwAAkCcAAJAnAACQdwAAAHkAAACQAAAAAAAAAABxESEiTYRkEUpkSEgR1DOIFxNVZncRQ1V5FzQRkBdBNSISERcRRkjURohGpIQzTRFVVTFxVTQRdxFDcZdSFHEJdwkAAHIJAAByCQAAdwkAAJcAAAAJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXM3GQdxF3AHl3lwCQmQkAAAAAAAAAAAAAAAAAAAAAFzNxCXcRdwl5d5cAkJkJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQAAAAkAAAAJAAAACQAAAAAAAAAAAAAAAAmZmZAHd3d5kXInJ3F0UjNBdUREQAAAAAAAAAAAAAAAAAAAAAmQkAAHeXCQASd5eZRBJ3dwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAAAAAAAAkAAAAJAAAAB5AAAAeQAAAHkAAAB5AAAAeQAAAJA3QjREdxFCRBdENERBNUQiUSRURFKkQkU3tDtDd70bO0QzcXE0MxFzMzMyczMzM3MyMyNxMiMicSQiEnezKhF3CQAAAAkAAAAJAAAACQAAAAkAAAAJAAAACQAAAAkAAAAAAAB5AAAAeQAAAHkAAAB5AAAAkAAAAAAAAAAAAAAAABfXaquxca2qoUvYHRcRQUh3dzE0mXkSMQB5QqEAeRdFtCphdtodhHZBSGh3SIF2lxNBeAkTYXYJGnJ3CRR3mQAJAAAACQAAAAkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXMgCQdxEAAHl3AACQmQAAAAAAAAAAAAAAAAAAAAASlwAAcZcAAHcJAACZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAAAAAACQAJCZeQl5d3eXdxIheRdCQwAAAAAAAAAAAAAJAJmZCQB3d5cAIiKXCUQkd5lEI3GXAAAAAAAAAAAAAAAAAAAAAAkAAAAHAAAAAAAAAAkAAAAAAACQAAAAkAAAAHkAAAB5AAAAeQAAAHkAAACQAAAAeXcxNEInREQkFzNENEFDNEQiQiREF0qiRHchukN3QbuxNDIUdyJEQ3JEQzRxRDQ0FDRENCSkQ6RxtDsTdxS7FHcJAAAACQAAAJcAAACXAAAAlwAAAJcAAAAJAAAAlwAAAAAAkHcAAJAnAACQJwAAkHcAAAB5AAAAkAAAAJAAAAAAcWe6tktk0apKNIQdEURTtRcTUcV3ElKEeRclEZkXURRrq3YXqh1GtNFIQ6RbNUQRXBUxcUglIXcRUnGXQRVxmXcJAAByCQAAcgkAAHcJAACXAAAAeQAAAAkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQFzNxkHcRdwB5d5cAkJkJAAAAAAAAAAAAAAAAAAAAABczcQl3EXcJeXeXAJCZCQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAAAAAAAAAAkAAAAAAJkAkJl5kHl3d5l3EiF5F0JDAAAAAAAAAACQAAAAmZkJkHd3l5AiIpeQRCR3eUQjcZcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAAAACQAAAAeQAAAHkAAAB5AAAAeQAAAJcAAAB5dzE0QidERCQXM0Q0QUM0RCJCJEQXSqJEdyG6Q3dBu7E0MhR3IkRDckRDNHFENDQUNEQ0JKRDpHG0OxN3FLsUdwkAAAAJAAAAlwAAAJcAAACXAAAAlwAAAAkAAACXAAAAAACQdwAAkCcAAJAnAACQdwAAAHkAAACQAAAAkAAAAABxZ7q2S2TRqko0hB0RRFO1FxNRxXcSUoR5FyURmRdRFGurdheqHUa00UhDpFs1RBFcFTFxSCUhdxFScZdBFXGZdwkAAHIJAAByCQAAdwkAAJcAAAAJAAAACQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXM3GQdxF3AHl3lwCQmQkAAAAAAAAAAAAAAAAAAAAAFzNxCXcRdwl5d5cAkJkJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQmQAAeXcAkHcRAHkXRJB3ETMAAAAAAAAAAAAAAACZmQAAd3cJABFxCQBEcZcAMxF3CQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQAAAAeQAAAHkAAAB5AAAAeQAAAHl5F0NEeTFERHcyQ0QXM0RUIUNEVTIzVTQXIjIjdxoiIkQ0cZdERBOXRDQjd0REM3FFRDQSVEUzIzMjInEiIqF3AAAAAAAAAAAJAAAAlwAAAJcAAACXAAAAlwAAAJcAAAAAAJB3AACQJwAAkCcAAJB3AAAAeQAAAJAAAAAAAAAAkHERISJNhGQRSmRISBHUM4gXE1VmdxFDVXkXNBGQF0E1IhIRFxFGSNRGiEakhDNNEVVVMXFVNBF3EUNxl1IUcQl3CQAAcgkAAHIJAAB3CQAAlwAAAAkAAAAAAAAAkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkBczcZB3EXeQeXeXAJCZCQAAAAAAAAAAAAAAAAAAAAAXM3EJdxF3CXl3lwCQmQkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJCZAAB5dwCQdxEAeRdEkHcRMwAAAAAAAAAAAAAAAJmZAAB3dwkAEXEJAERxlwAzEXcJAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAAAAB5AAAAeQAAAHkAAAB5AAAAeXkXQ0R5MUREdzJDRBczRFQhQ0RVMjNVNBciMiN3GiIiRDRxl0REE5dENCN3REQzcUVENBJURTMjMyMicSIioXcAAAAAAAAAAAkAAACXAAAAlwAAAJcAAACXAAAAlwAAAAAAkHcAAJAnAACQJwAAkHcAAAB5AAAAkAAAAAAAAAAAcREhIk2EZBFKZEhIEdQziBcTVWZ3EUNVeRc0EZAXQTUiEhEXEUZI1EaIRqSEM00RVVUxcVU0EXcRQ3GXUhRxCXcJAAByCQAAcgkAAHcJAACXAAAACQAAAAAAAAAJAAAAAAAAkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQFzNxkHcRdwB5d5cAkJkJAAAAAAAAAAAAAAAAAAAAABczcQl3EXeZeXeXAJCZCQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAJAAAACQAAAAkAAAAAAAAAAAAAAAAJmZmQB3d3eZFyJydxdFIzQXVEREAAAAAAAAAAAAAAAAAAAAAJkJAAB3lwkAEneXmUQSd3cAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAmQAAAAAAAJAAAACQAAAAeQAAAHkAAAB5AAAAeQAAAHkAAACQN0I0RHcRQkQXRDREQTVEIlEkVERSpEJFN7Q7Q3e9GztEM3FxNDMRczMzMnMzMzNzMjMjcTIjInEkIhJ3syoRdwkAAAAJAAAAmQAAAHkJAAAJlwkACXAJAAmXAAAJcAkAAAAAeQAAAHkAAAB5AAAAeQAAAJAAAAAAAAAAAAAAAAAX12qrsXGtqqFL2B0XEUFId3cxNJl5EjEAeUKhAHkXRbQqYXbaHYR2QUhod0iBdpcTQXgJE2F2mRpydwkUd5kACXAJAAmXAAB5CQAAlwAAAAkACQCZCQAAAAAAAAkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQFzIAkHcRAAB5dwAAkJkAAAAAAAAAAAAAAAAAAAAAEpcJAHGXAAl3CQAAmQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACQAAAAkAAAAJAAAACQAAAAAAAAAAAAAAAAmZmZAHd3d5kXInJ3F0UjNBdUREQAAAAAAAAAAAAAAAAAAAAAmQkAAHeXmQkSd5eZRBJ3dwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAAAAAAAAkAAAAJAAAAB5AAAAeQAAAHkAAAB5AAAAeQAAAJA3QjREdxFCRBdENERBNUQiUSRURFKkQkU3tDtDd70bO0QzcXE0MxFzMzMyczMzM3MyMyNxMiMicSQiEnezKhF3CQAAAJkAAAB5CQAACZcAAAlwCQAJcJkACXAJAAmXAAAAAAB5AAAAeQAAAHkAAAB5AAAAkAAAAAAAAAAAAAAAABfXaquxca2qoUvYHRcRQUh3dzE0mXkSMQB5QqEAeRdFtCphdtodhHZBSGh3SIF2lxNBeJkTYXYJGnJ3mRR3mQAJcAkACXAJAAmXAACXCQAACQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJAXMgCQdxEAAHl3AACQmQAAAAAAAAAAAAAAAAAAAAASl5mZcZcAAHcJAACZAAAAAAAAAAAAAAAAAAAAAAAAAAkAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE4PCQACAAAAUA8JAAIAAABSDwkAAgAAAFQPCQACAAAAVg8JAAIAAABYDwkAAgAAAFoPCQACAAAAXA8JAAIAAABeDwkAAgAAAE4PCQACAAAATg8JAAIAAABODwkAAgAAAE4PCQACAAAATg8JAAIAAABODwkAAgAAAE4PCQACAAAATg8JAAIAAABODwkAAgAAAE4PCQACAAAATg8JAAIAAABODwkAAgAAAE4PCQACAAAATg8JAAIAAABODwkAAgAAAE4PCQACAAAATg8JAAIAAABODwkAAgAAAE4PCQACAAAATg8JAAIAAABODwkAAgAAAE4PCQACAAAATg8JAAIAAABODwkAAgAAAE4PCQACAAAATg8JAAIAAABODwkAAgAAAE4PCQACAAAATg8JAAIAAABODwkAAgAAAE4PCQACAAAAAgCAAAgAAA==" };
function quetzalFlutua(rom) {
  if (String.fromCharCode(...rom.subarray(0xA0, 0xAB)) !== "PKM QUETZAL") return;
  const hex = (h) => Uint8Array.from(h.match(/../g), (b) => parseInt(b, 16)), F = QZ_FLUTUA, o = hex(F.orig);
  if (!o.every((b, i) => rom[F.reg + i] === b)) return;
  const d = Uint8Array.from(atob(F.b64), (c) => c.charCodeAt(0));
  if (F.dados + d.length > rom.length || rom.subarray(F.dados, F.dados + d.length).some((b) => b !== 0)) return;   // a faixa tem que estar zerada
  rom.set(d, F.dados); rom.set(hex(F.novo), F.reg);
}
// Rastro de ondinhas no mar (pedido 16/11): MetatileBehavior_HasRipples (0x080C8CE8) só aceitava lago 0x10, poça 0x16 e
// água funda de Sootopolis 0x14. Agora aceita toda água 0x10-0x16 menos a cachoeira 0x13, e as correntezas 0x50-0x53
// (mesmos 28 bytes, sem push: lsl/lsr; sub #0x10; cmp #6; bls água; sub #0x40; cmp #3; bls sim; não: 0; bx lr; água:
// cmp #3; beq não; sim: 1; bx lr). Igual na Alpha 9 e na Coop 3. O engine-worker ondaVigia faz pulsar parado.
const QZ_ONDAS = [[0xC8CE8, "00b50006000e102803d0162801d0142801d1012000e0002002bc0847", "0006000e1038062804d94038032803d9002070470328fbd001207047"]];
function quetzalOndas(rom) {
  if (String.fromCharCode(...rom.subarray(0xA0, 0xAB)) !== "PKM QUETZAL") return;
  const hex = (h) => Uint8Array.from(h.match(/../g), (b) => parseInt(b, 16));
  for (const [at, orig, novo] of QZ_ONDAS) { const o = hex(orig); if (o.every((b, i) => rom[at + i] === b)) rom.set(hex(novo), at); }
}
function quetzalNuvem(rom) {
  if (String.fromCharCode(...rom.subarray(0xA0, 0xAB)) !== "PKM QUETZAL") return 0;
  const hex = (h) => Uint8Array.from(h.match(/../g), (b) => parseInt(b, 16));
  const dv = new DataView(rom.buffer, rom.byteOffset, rom.byteLength);
  const livre = (at, n) => { if (at + n > rom.length) return false; for (let i = 0; i < n; i++) if (rom[at + i] !== 0xFF) return false; return true; };
  // confere tudo antes de mudar qualquer coisa (metade do hack aplicada travaria a batalha)
  for (const [at, orig] of QZ_NUVEM.fix) { const o = hex(orig); if (o.some((b, i) => rom[at + i] !== b)) return 0; }
  for (const [at, data] of QZ_NUVEM.novo) if (!livre(at, data.length / 2)) return 0;
  for (const [, to, , total] of QZ_NUVEM.tabelas) if (!livre(to, total * 4)) return 0;
  for (const [from, to, n, total, falta, nova] of QZ_NUVEM.tabelas) {
    for (let i = 0; i < total; i++) { const k = i - (total - nova.length); dv.setUint32(to + 4 * i, i < n ? dv.getUint32(from + 4 * i, true) : k >= 0 ? nova[k] : falta, true); }
  }
  for (const [at, data] of QZ_NUVEM.novo) rom.set(hex(data), at);
  for (const [at, , data] of QZ_NUVEM.fix) rom.set(hex(data), at);
  return 1;
}
function romGameCode(rom) {
  const id = String.fromCharCode(...rom.subarray(0xAC, 0xB0)).replace(/[^0-9A-Za-z]/g, "");
  return id || "rom";
}
function cheatsRead() {
  return [...$("cheats-list").querySelectorAll(".cheat")].map(el => ({
    name: el.querySelector(".cheat-name").value.trim(), code: el.querySelector("textarea").value,
    on: el.querySelector("input[type=checkbox]").checked }));
}
function cheatsRender(list) {
  const box = $("cheats-list");
  box.innerHTML = "";
  for (const c of list) {
    const el = document.createElement("div");
    el.className = "cheat";
    el.innerHTML = `<div class="row"><label class="check"><input type="checkbox"> Ligado</label>
      <input class="cheat-name" maxlength="40" placeholder="Nome (ex.: Tudo liberado)"><button class="ghost">Apagar</button></div>
      <textarea spellcheck="false" autocomplete="off" autocapitalize="characters" placeholder="Cole o código aqui, ex.:\nXXXXXXXX YYYYYYYY"></textarea>
      <div class="sub cheat-msg"></div>`;
    el.querySelector("input[type=checkbox]").checked = c.on;
    el.querySelector(".cheat-name").value = c.name || "";
    el.querySelector("textarea").value = c.code || "";
    el.querySelector("button").onclick = () => { el.remove(); $("cheats-msg").textContent = "Aperte Aplicar para valer."; };
    box.appendChild(el);
  }
  if (!list.length) box.innerHTML = `<p class="sub">Nenhum código ainda. Aperte “+ Novo código”.</p>`;
}
function openCheats() {
  const run = Play.run;
  if (!run || !Cheats.usable(run)) return;
  $("cheats-game").textContent = ` (${Cheats.game})`;
  $("cheats-msg").textContent = "";
  cheatsRender(Cheats.load());
  cheatPresetsRender();
  $("cheats").classList.remove("hidden");
  sendKeys(run);   // com a janela aberta, o jogo não recebe botões (digitar não aperta nada)
}
function closeCheats() {
  $("cheats").classList.add("hidden");
  if (document.activeElement) document.activeElement.blur();
  if (Play.run) sendKeys(Play.run);
}
function cheatsOpen() { return !$("cheats").classList.contains("hidden"); }
function applyCheats() {
  const run = Play.run;
  const list = cheatsRead().filter(c => c.name || c.code.trim());
  Cheats.save(list);
  cheatsRender(list);
  if (!run || !Cheats.usable(run)) return;
  run.cheatList = list;
  $("cheats-msg").textContent = "Aplicando…";
  run.worker.postMessage({ t: "cheats", cheats: Cheats.codes(list).concat(CheatPresets.codes()) });
}
// resposta do motor: para cada código ligado, 0 = entrou ou o número da linha que ele não entendeu
function cheatsResult(run, res) {
  if (Play.run !== run || !cheatsOpen()) {
    if (res && res.some(r => r)) toast("❓ Algum código não foi entendido pelo motor.");
    return;
  }
  if (!res) { $("cheats-msg").textContent = "Este motor não aceita códigos."; return; }
  const list = run.cheatList || [];
  const els = [...$("cheats-list").querySelectorAll(".cheat")];
  let k = 0, bad = 0;
  list.forEach((c, i) => {
    const msg = els[i] && els[i].querySelector(".cheat-msg");
    if (!c.on || !c.code.trim()) { if (msg) msg.textContent = ""; return; }
    const r = res[k++];
    if (r) bad++;
    if (msg) { msg.textContent = r ? `Linha ${r} não foi entendida (confira se copiou certinho). Esse código não entrou no jogo.` : "✔ Ligado"; msg.classList.toggle("bad", !!r); }
  });
  $("cheats-msg").textContent = bad ? "" : "✔ Pronto!";
}
$("btn-cheats").onclick = openCheats;
$("btn-relogio").onclick = () => Relogio.troca();
$("btn-clima").onclick = () => ClimaReal.troca();
$("btn-clima-onde").onclick = () => ClimaReal.escolher();
$("cheats-close").onclick = closeCheats;
$("cheats-apply").onclick = applyCheats;
$("cheats-add").onclick = () => {
  const list = cheatsRead();
  list.push({ name: "", code: "", on: true });
  cheatsRender(list);
  const t = $("cheats-list").querySelectorAll("textarea");
  t[t.length - 1].focus();
};
$("cheats").addEventListener("click", (e) => { if (e.target === $("cheats")) closeCheats(); });   // tocou fora da janela
const WAIT_MAX_MS = 30000;   // esperando os botões de alguém há mais que isso: a partida para com aviso
function onWorker(run, m) {
  if (m.t === "frames") {
    if (Play.run !== run) { for (const fr of m.list) recycle(run, fr); return; }
    for (const fr of m.list) {
      const at = Sound.push(fr.audio);
      run.queue.push({ f: fr.f, vids: fr.vids, g: fr.g, poofs: fr.poofs, due: dueFor(run, fr.f, at) });
      if (run.free && fr.g) ghostSend(run, fr.g);
    }
    while (run.queue.length > 24) { recycle(run, run.queue.shift()); run.stat.skipped++; }   // aba no fundo
    drawDue(run, performance.now() + run.vsync * 0.5);   // já pronto? desenha agora (entra no próximo vsync)
  }
  else if (m.t === "net") { if (run.net) run.net.send(m.kind, m.bytes); }
  else if (m.t === "km") {   // Kirby, um mundo só (kirbymundo.js, nightmare.js)
    if (m.texto === "entrou") toast("🌍 Você entrou no mundo do host. Seu jogo ficou guardado.");
    else if (m.texto === "voltou") toast("↩ Voltou para o seu jogo.");
    else console.warn("mundo do Kirby:", m.texto);
  }
  else if (m.t === "kc") { const n = run.net || run.link; if (n && n.kc) n.kc(new Uint8Array(m.bytes), m.conf); }   // Kirby: mundos separados e jogo solo junto
  else if (m.t === "kcConectou") { if (Play.run === run) toast("🌍 Conectados! Os mundos separados ligam sozinhos assim que a fase começar."); }
  else if (m.t === "kcOn") {
    run.kcOn = true; run.desync = null; S.desync = null; S.kc = true; KcLog.liga(run, m.frame, m.solo);
    if (typeof SiteRoom !== "undefined" && SiteRoom.on && !SiteRoom.auto) SiteRoom.mundos();   // sou o dono da sala
    if (Play.run === run) { renderGame(S, false); toast("🌍 Mundos separados: cada um roda o próprio GBA, sem esperar ninguém."); }
  }
  else if (m.t === "cabo") { const n = run.net || run.link; if (n) n.send("C", new Uint8Array(m.bytes)); }   // cabo pela internet
  // Mundo livre: inimigos dos quais sou dono, golpes nos dos outros, abates e o desenho do meu boneco
  else if (m.t === "osnap") { if (run.net && run.net.objs) run.net.objs(new Uint8Array(m.bytes)); }
  else if (m.t === "ohit") { if (run.net) run.net.send("A", new Uint8Array(m.bytes)); }
  else if (m.t === "kills") { if (run.net) for (const k of m.list) run.net.send("K", JSON.stringify(k)); }
  else if (m.t === "gbmp") ghostBmpOut(run, m);
  else if (m.t === "status") {
    run.coop = m.coop;
    if (run.ff && semTurbo(run)) { Turbo.locked = false; updateTurboButton(); sendKeys(run); }   // o cabo ligou: para de acelerar
    // carga da página: parte do tempo gasta pelo kirbynet na linha principal (desenho, som, botões)
    const now = performance.now();
    m.page = Math.round(run.pageBusy / Math.max(1, now - run.pageT) * 100);
    run.pageBusy = 0; run.pageT = now;
    // coop pelo cabo (run.link): também manda a carga e o fps deste aparelho para os outros verem no log de atraso
    { const nl = run.net || run.link; if (nl && nl.status) nl.status(m); }
    if (Play.run === run) showStatus(m);
    // alguém caiu (internet, celular bloqueado, navegador fechado) sem a conexão fechar: em vez de ficar
    // esperando para sempre, a partida para com aviso aos 30 s (o save de cada um já está guardado).
    // Quem criou a sala pelo site decide e avisa todos com o nome certo; os outros só param sozinhos
    // 5 s depois (se quem caiu foi o próprio host), senão o primeiro a sair viraria o "culpado" na sala.
    const host = typeof SiteRoom !== "undefined" && SiteRoom.on && SiteRoom.running;
    if (Play.run === run && run.net && m.waiting.length && m.waitMs >= WAIT_MAX_MS + (host ? 0 : 5000)) {
      const who = m.waiting.map(i => `P${i + 1}` + (run.names && run.names[i] ? ` (${run.names[i]})` : "")).join(", ");
      const msg = `${who} parou de responder há mais de 30 s (caiu a internet ou fechou o jogo). A partida parou.`;
      if (host) SiteRoom.end(msg); else onWorker(run, { t: "err", msg });
    }
  }
  else if (m.t === "err") {
    if (Play.run !== run) return;
    endRun();
    const msg = m.msg + (run.savedAt ? ` O save automático das ${run.savedAt.toLocaleTimeString("pt-BR")} está guardado.` : "");
    if (run.net) { run.net.close(); run.net.cb.onError(msg); } else toast(msg);
  }
  else if (m.t === "cheats") cheatsResult(run, m.res);
  else if (m.t === "modo") toast(m.v ? "↩ Voltou" : "✓ Pronto");
  else if (m.t && m.t.startsWith("ed-") && typeof Editor !== "undefined") Editor.recebe(m);   // editor de eventos (editor.js)
  else if (m.t === "moto") { if (!m.remoto) Moto.feito(m.v); }
  else if (m.t === "capOutro") Moto.aplica(run, !!m.v, true);
  else if (m.t === "caboVolta") {   // alguém saiu no meio da luta pelo cabo: o jogo voltou para antes dela
    const quem = typeof CaboLog !== "undefined" ? CaboLog.nome(run, m.quem) : "Alguém";
    if (typeof CaboLog !== "undefined") CaboLog.linhas.push(`${CaboLog.hora()} ↩ ${quem} saiu no meio da luta: voltei para antes de falar com o treinador`);
    if (Play.run === run) toast(`↩ ${quem} saiu da luta. Voltaram para antes dela: falem com o treinador de novo.`);
  }
  else if (m.t === "relogio") Relogio.gravar("kn-relogio-min", String(m.min));
  else if (m.t === "started") { Relogio.enviar(run); ClimaReal.inicio(run); if (Moto.ligado()) Moto.aplica(run, true); }   // volta com o capacete escolhido
  else if (m.t === "snap") persistSaves(run, m.saves, false);   // o jogo gravou algo novo
  else if (m.t === "saves") finishRun(run, m.saves);
}

// Guarda o save (convidado: neste navegador; host / "Mesmo PC": na pasta saves do PC).
// É chamado sozinho sempre que o jogo grava, ao sair, se der erro e ao fechar a aba.
function persistSaves(run, saves, unload) {
  if (!saves || !saves.length || !saves.some(b => b && b.length)) return;
  run.lastSaves = saves;
  try { if (run.onSave) run.onSave(saves, !!unload); run.savedAt = new Date(); }
  catch (e) { console.warn("save", e); }
}

// Termina a partida e entrega os saves (todos no "Mesmo PC"; só o seu em rede)
function endRun() {
  const run = Play.run;
  if (!run) return;
  AutoCoop.desliga();
  Play.run = null;
  $("cheats").classList.add("hidden");
  Turbo.locked = false; Turbo.warned = false; updateTurboButton();   // a próxima partida começa normal
  PadMode.set(false);
  clearInterval(run.keyIv);
  if (run.raf) cancelAnimationFrame(run.raf);
  if (document.fullscreenElement) document.exitFullscreen();
  run.worker.postMessage({ t: "end" });
  run.endTimer = setTimeout(() => finishRun(run, []), 3000);   // se o motor não responder
}
function finishRun(run, saves) {
  if (run.finished) return;
  run.finished = true;
  clearTimeout(run.endTimer);
  run.worker.terminate();
  persistSaves(run, saves, false);   // vazio (motor não respondeu)? fica valendo o último salvo automático
  if (run.onEnd) run.onEnd(saves || []);
}

// Fechou a aba / o navegador / recarregou no meio da partida:
// 1) o navegador pergunta "Sair do site?" (dá tempo de o save mais novo chegar);
// 2) ao sair de fato, o último save é gravado mais uma vez, por garantia.
addEventListener("beforeunload", (e) => {
  const run = Play.run;
  if (!run) return;
  run.worker.postMessage({ t: "snap" });
  e.preventDefault();
  e.returnValue = "";
});
addEventListener("pagehide", () => {
  const run = Play.run;
  if (run && run.lastSaves) persistSaves(run, run.lastSaves, true);
});
// celular trocando de app / aba indo para o fundo: salva já, antes que o sistema feche a página
document.addEventListener("visibilitychange", () => {
  if (document.hidden && Play.run) Play.run.worker.postMessage({ t: "snap" });
});

function toggleRunView() {
  if (!Play.run) return;
  S.view_all = !S.view_all;
  renderGame(S, false);
  syncView();
}

// ------------------------------------------------------------------ Mundo livre: o fantasma dos outros
// Cada um roda o seu SNES. A cada quadro mandamos onde está o NOSSO Higgins (tipo de tela, sala,
// posição no mundo e qual desenho) e, quando o desenho é novo, os pixels dele (uma vez só).
// Quem recebe desenha o Higgins do outro por cima da própria tela, se estiverem na mesma sala.
const GHOST_STALE_MS = 1500;   // sem notícia do outro há 1,5 s: some
function ghostInit(run) {
  run.ghosts = {};      // slot -> { g, t, bmps: Map(id -> canvas) }
  run.ghostBmps = {};   // slot -> Map(id -> canvas)
  run.myBmps = new Map();   // meus desenhos já enviados (para reenviar se alguém pedir no futuro)
  const net = run.net;
  if (!net) return;
  net.onGhost = (u8) => {
    if (u8.length < 20) return;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), slot = u8[0];
    if (slot === run.slot) return;
    const fl = u8[3];
    run.ghosts[slot] = { t: performance.now(), g: { mode: u8[1], room: Array.from(u8.subarray(12, 20)), vis: fl & 1, dark: (fl >> 1) & 1,
      wx: dv.getInt16(4, true), wy: dv.getInt16(6, true), id: dv.getUint32(8, true) } };
  };
  net.onGhostBmp = (u8) => {
    if (u8.length < 7) return;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const slot = u8[0], id = dv.getUint32(1, true), w = u8[5], h = u8[6];
    if (slot === run.slot || u8.length < 7 + w * h * 4) return;
    const cv = (typeof OffscreenCanvas !== "undefined") ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
    cv.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(u8.slice(7, 7 + w * h * 4).buffer), w, h), 0, 0);
    const m = run.ghostBmps[slot] || (run.ghostBmps[slot] = new Map());
    m.set(id, cv);
    if (m.size > 400) m.delete(m.keys().next().value);
  };
}
function ghostSend(run, g) {
  if (!run.net || !run.net.ghost) return;
  // 20 bytes: jogador, tipo de tela, -, flags, x, y, desenho, assinatura da sala (8)
  const b = new Uint8Array(20), dv = new DataView(b.buffer);
  b[0] = run.slot; b[1] = g.mode; b[2] = 0; b[3] = (g.vis ? 1 : 0) | (g.dark ? 2 : 0);
  for (let i = 0; i < 8; i++) b[12 + i] = (g.room && g.room[i]) | 0;
  dv.setInt16(4, Math.max(-32768, Math.min(32767, g.wx)), true); dv.setInt16(6, Math.max(-32768, Math.min(32767, g.wy)), true);
  dv.setUint32(8, g.id >>> 0, true);
  run.net.ghost(b);
}
function bmpCanvas(m) {
  const cv = (typeof OffscreenCanvas !== "undefined") ? new OffscreenCanvas(m.w, m.h) : Object.assign(document.createElement("canvas"), { width: m.w, height: m.h });
  cv.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(m.px.buffer, m.px.byteOffset, m.w * m.h * 4).slice(), m.w, m.h), 0, 0);
  return cv;
}
function ghostBmpOut(run, m) {
  // guarda o MEU desenho também: se o fantasma de alguém ficar por cima de mim, eu sou redesenhado na frente
  const mine = run.selfBmps || (run.selfBmps = new Map());
  mine.set(m.id, bmpCanvas(m));
  if (mine.size > 400) mine.delete(mine.keys().next().value);
  if (!run.net || m.w > 255 || m.h > 255) return;
  const b = new Uint8Array(7 + m.px.length), dv = new DataView(b.buffer);
  b[0] = run.slot; dv.setUint32(1, m.id >>> 0, true); b[5] = m.w; b[6] = m.h;
  b.set(new Uint8Array(m.px.buffer, m.px.byteOffset, m.px.byteLength), 7);
  run.net.send("F", b);
}
function drawGhosts(run, ctx, me, ghosts = run.ghosts, bmps = run.ghostBmps, selfBmps = run.selfBmps) {
  const now = performance.now();
  // onde está o MEU Higgins nesta tela (para ele ficar sempre na frente dos fantasmas)
  const mine = me.vis && selfBmps && selfBmps.get(me.id);
  const mx = me.wx - me.camX, my = me.wy - me.camY;
  let covered = false;
  const labels = [];
  for (const [slot, o] of Object.entries(ghosts || {})) {
    if (now - o.t > GHOST_STALE_MS || !Ghost.visibleHere(me, o.g)) continue;
    const bmp = bmps[slot] && bmps[slot].get(o.g.id);
    if (!bmp) continue;
    const x = o.g.wx - me.camX, y = o.g.wy - me.camY, w = bmp.width, h = bmp.height;
    const color = ["#9b87ff", "#4fd18b", "#ff5a5a", "#ffc94a"][slot] || "#fff";
    if (x + w < 0 || y + h < 0 || x > W || y > H) {
      // mesma sala, mas fora da tela: uma setinha na borda apontando para ele
      const cx = Math.max(6, Math.min(W - 6, x + w / 2)), cy = Math.max(6, Math.min(H - 6, y + h / 2));
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
      continue;
    }
    ctx.drawImage(bmp, x, y);
    if (mine && x < mx + mine.width && x + w > mx && y < my + mine.height && y + h > my) covered = true;
    labels.push(["P" + (+slot + 1), Math.round(x + w / 2), Math.max(7, Math.round(y) - 3), color]);
  }
  // fantasma em cima de mim? eu volto para a frente (antes parecia que eu ficava "piscando")
  if (covered) ctx.drawImage(mine, mx, my);
  // etiquetas "P2" por último, para nunca ficarem escondidas
  ctx.font = "bold 8px monospace"; ctx.textAlign = "center"; ctx.textBaseline = "bottom";
  for (const [label, lx, ly, color] of labels) {
    ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(lx - 8, ly - 9, 16, 9);
    ctx.fillStyle = color; ctx.fillText(label, lx, ly);
  }
}
// Rodapé: onde estão os outros ("P2 aqui", "P2 em outra sala", "P2 numa luta")
function ghostSummary(run) {
  const me = run.myG, now = performance.now(), out = [];
  for (let s = 0; s < (run.worldN || 1); s++) {
    if (s === run.slot) continue;
    const o = run.ghosts && run.ghosts[s];
    let where;
    if (!o || now - o.t > GHOST_STALE_MS) where = "sem sinal";
    else if (o.g.mode === Ghost.MODE_BATTLE) where = "numa luta no mar";
    else if (me && Ghost.visibleHere(me, o.g)) where = "aqui com você";
    else if (o.g.mode === Ghost.MODE_MAP) where = "no mapa";
    else where = "em outra sala";
    out.push(`P${s + 1} ${where}`);
  }
  return out.length ? out.join(" · ") : "Mundo livre";
}

// "Puf": uma estrelinha de 8 pontas que cresce e some em ~0,35 s
function drawPuffs(run) {
  const now = performance.now();
  run.puffs = run.puffs.filter(p => now - p.t < 350);
  for (const p of run.puffs) {
    const c = canvases[p.e]; if (!c) continue;
    const ctx = c.ctx, k = (now - p.t) / 350, R = 4 + 10 * k;
    ctx.save();
    ctx.globalAlpha = 1 - k;
    ctx.strokeStyle = "#fff6c2"; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let a = 0; a < 8; a++) {
      const an = a * Math.PI / 4, r1 = a % 2 ? R * 0.5 : R;
      ctx.moveTo(p.x + Math.cos(an) * r1 * 0.3, p.y - 12 + Math.sin(an) * r1 * 0.3);
      ctx.lineTo(p.x + Math.cos(an) * r1, p.y - 12 + Math.sin(an) * r1);
    }
    ctx.stroke();
    ctx.restore();
  }
}
