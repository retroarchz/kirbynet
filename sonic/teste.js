"use strict";
const linhas = [];
function mostra(nome, ok, texto) {
  linhas.push({ nome, ok, texto });
  const li = document.createElement("li"), a = document.createElement("span"), b = document.createElement("span");
  a.textContent = (ok === true ? "✅ " : ok === false ? "❌ " : "ℹ️ ") + nome;
  b.textContent = texto;
  li.append(a, b);
  document.getElementById("l").append(li);
}
const valida = b => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, ...b])); } catch { return false; } };

// Primeira visita: instala o worker dos cabeçalhos e recarrega uma única vez.
async function isola() {
  if (window.crossOriginIsolated) { sessionStorage.removeItem("sonicIso"); return true; }
  if (!("serviceWorker" in navigator) || sessionStorage.getItem("sonicIso")) return false;
  try {
    await navigator.serviceWorker.register("sw.js");
    await navigator.serviceWorker.ready;
    sessionStorage.setItem("sonicIso", "1");
    location.reload();
    return null;
  } catch { return false; }
}

// Carga sintética: 1500 desenhos (450 mil triângulos de ~5 px) + 8 camadas de tela em 1280x720,
// umas 10 pinturas por pixel. Serve para comparar aparelhos, não prevê o FPS do jogo.
async function placa() {
  if (!navigator.gpu) return { erro: "sem WebGPU" };
  const ad = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!ad) return { erro: "nenhuma placa liberada" };
  const bc = ad.features.has("texture-compression-bc");
  const dev = await ad.requestDevice();
  const i = ad.info || {};
  const nome = [i.vendor, i.architecture, i.description].filter(Boolean).join(" ") || "sem nome";
  const mod = dev.createShaderModule({ code: `
    @vertex fn v(@builtin(vertex_index) k:u32,@builtin(instance_index) n:u32)->@builtin(position) vec4f{
      let t=f32(k/3u)*0.37+f32(n)*0.11; let a=f32(k%3u)*2.094+t;
      return vec4f(sin(t)*0.9+cos(a)*0.004,cos(t*1.7)*0.9+sin(a)*0.004,0.5,1.0);}
    @vertex fn t(@builtin(vertex_index) k:u32)->@builtin(position) vec4f{
      return vec4f(f32((k<<1u)&2u)*2.0-1.0,f32(k&2u)*2.0-1.0,0.5,1.0);}
    @fragment fn f(@builtin(position) p:vec4f)->@location(0) vec4f{
      var c=p.xyz*0.01; for(var j=0;j<8;j++){c=sin(c.yzx*1.7+c)*0.9+0.1;} return vec4f(c,0.1);}` });
  const alvo = { module: mod, entryPoint: "f", targets: [{ format: "rgba8unorm", blend: { color: { srcFactor: "src-alpha", dstFactor: "one-minus-src-alpha" }, alpha: {} } }] };
  const cria = e => dev.createRenderPipelineAsync({ layout: "auto", vertex: { module: mod, entryPoint: e }, fragment: alvo });
  const [malha, tela] = await Promise.all([cria("v"), cria("t")]);
  const tex = dev.createTexture({ size: [1280, 720], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT });
  const vista = tex.createView();
  const quadro = () => {
    const e = dev.createCommandEncoder();
    const p = e.beginRenderPass({ colorAttachments: [{ view: vista, loadOp: "clear", storeOp: "store" }] });
    p.setPipeline(malha); for (let d = 0; d < 1500; d++) p.draw(900, 1, 0, d);
    p.setPipeline(tela); p.draw(3, 8);
    p.end(); dev.queue.submit([e.finish()]);
  };
  for (let q = 0; q < 5; q++) quadro();
  await dev.queue.onSubmittedWorkDone();
  const t0 = performance.now();
  for (let q = 0; q < 40; q++) { quadro(); if (q % 2) await dev.queue.onSubmittedWorkDone(); }
  const ms = (performance.now() - t0) / 40;
  dev.destroy();
  return { nome, bc, ms, soft: !!(i.isFallbackAdapter || /swiftshader|llvmpipe|basic render/i.test(nome)) };
}

const isolado = isola();   // já na abertura, para não recarregar com arquivos escolhidos
async function testar() {   // só roda quando alguém abre o "?"
  const iso = await isolado;
  if (iso === null) return;
  mostra("Várias threads com memória dividida", iso, iso ? "liberado" : "bloqueado");
  const simd = valida([1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
  mostra("Contas rápidas (SIMD)", simd, simd ? "tem" : "não tem");
  const m64 = valida([5, 3, 1, 4, 1]);
  mostra("Memória de 64 bits", m64 ? true : null, m64 ? "tem" : "não tem (limite de 4 GB)");
  let mem = false;
  try { new WebAssembly.Memory({ initial: 256, maximum: 65536, shared: true }); mem = true; } catch {}
  mostra("Reservar até 4 GB para o jogo", mem, mem ? "conseguiu" : "não conseguiu");
  mostra("Processador", null, (navigator.hardwareConcurrency || "?") + " threads");
  if (navigator.deviceMemory) mostra("Memória informada pelo navegador", null, "cerca de " + navigator.deviceMemory + " GB (pode ser mais)");
  let espaco = null;
  try { const q = await navigator.storage.estimate(); espaco = (q.quota - q.usage) / 1e9; } catch {}
  if (espaco !== null) mostra("Espaço para guardar o jogo (10 GB)", espaco >= 10, espaco.toFixed(0) + " GB");
  let g;
  try { g = await placa(); } catch (e) { g = { erro: String(e.message || e) }; }
  if (g.erro) mostra("Placa de vídeo (WebGPU)", false, g.erro);
  else {
    mostra("Placa de vídeo (WebGPU)", !g.soft, g.nome);
    mostra("Texturas no formato do Xbox 360", g.bc ? true : null, g.bc ? "direto na placa" : "precisa converter");
    mostra("Desenho de teste em 720p", g.ms < 33, g.ms.toFixed(1) + " ms por quadro");
  }
  const base = iso && simd && mem && !g.erro && !g.soft;
  const v = document.getElementById("v");
  const forte = base && g.ms < 16 && g.bc && (espaco === null || espaco >= 10);
  v.className = forte ? "sim" : base ? "talvez" : "nao";
  v.textContent = forte ? "Tem tudo o que o jogo precisa. A velocidade real só dá para saber com o jogo."
    : base ? "Tem o básico, mas algum ponto abaixo pode atrapalhar."
    : "Do jeito que está, não roda. Tente o Chrome ou o Edge atualizado num PC.";
  const c = document.getElementById("c");
  c.hidden = false;
  c.onclick = async () => {
    const t = [v.textContent, ...linhas.map(l => `${l.ok === true ? "OK" : l.ok === false ? "FALTA" : "-"} ${l.nome}: ${l.texto}`), navigator.userAgent].join("\n");
    try { await navigator.clipboard.writeText(t); c.textContent = "Copiado!"; } catch { prompt("Copie:", t); }
  };
  document.documentElement.dataset.pronto = "1";
}
