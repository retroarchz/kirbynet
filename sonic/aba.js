"use strict";
const $ = id => document.getElementById(id);
const diga = t => { $("msg").textContent = t; };
$("sys").onchange = e => {
  try { localStorage.setItem("kirbynet.sys", e.target.value); } catch {}
  location.href = "../";
};
const nome = $("nome");
try { nome.value = localStorage.getItem("kirbynet.name") || ""; } catch {}
nome.oninput = () => { try { localStorage.setItem("kirbynet.name", nome.value.trim()); } catch {} };

// ---- o arquivo do jogo (.sonic): Chrome e Edge lembram dele; o Firefox pede toda vez
const banco = () => new Promise((ok, erro) => {
  const r = indexedDB.open("sonicPS3", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("k");
  r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
});
const pede = q => new Promise((ok, erro) => { q.onsuccess = () => ok(q.result); q.onerror = () => erro(q.error); });
async function lembra(p) { const b = await banco(); await pede(b.transaction("k", "readwrite").objectStore("k").put(p, "pasta")); b.close(); }
async function lembrada() { const b = await banco(), p = await pede(b.transaction("k").objectStore("k").get("pasta")); b.close(); return p; }
// tudo num arquivo só (formato em hack-fonte/unleashed/pc/pacote.py): lê o índice e devolve quem acha cada arquivo dentro dele
async function abre(f) {
  const c = new DataView(await f.slice(0, 24).arrayBuffer());
  if (c.byteLength < 24 || c.getUint32(0) !== 0x4B4E5041) return null;   // "KNPA"
  const i = Number(c.getBigUint64(8, true)), t = Number(c.getBigUint64(16, true));
  if (i + t > f.size) return null;
  const { arquivos } = JSON.parse(await f.slice(i, i + t).text());
  return async caminho => {
    const v = arquivos[caminho];
    return !v ? null : v[2] ? { arq: f.slice(v[0], v[0] + (v[2].at(-1) || 0)), tam: v[1], fins: v[2] } : f.slice(v[0], v[0] + v[1]);
  };
}

// o ajudante pede os arquivos por aqui; "fonte" sabe achar cada um dentro do arquivo escolhido
let fonte = null;
navigator.serviceWorker?.addEventListener("message", async e => {
  if (!e.data?.quer) return;
  let f = null;
  try { f = fonte && await fonte(e.data.quer) || null; } catch {}
  e.ports[0].postMessage(f);
});
navigator.serviceWorker?.startMessages();
// ---- ajudante (sw.js): tem que ser a versão nova e a página precisa estar isolada
const fala = (sw, t) => new Promise(ok => { const c = new MessageChannel(); c.port1.onmessage = e => ok(e.data); setTimeout(() => ok(null), 1500); sw.postMessage(t, [c.port2]); });
const ajudante = (async () => {
  if (!("serviceWorker" in navigator)) return "Este navegador não consegue rodar o PS3.";
  const reg = await navigator.serviceWorker.register("sw.js");
  reg.update().catch(() => {});
  await navigator.serviceWorker.ready;
  for (let i = 0; i < 10; i++) {
    const c = navigator.serviceWorker.controller;
    if (c && await fala(c, "versao") >= 5) {
      if (window.crossOriginIsolated) { sessionStorage.removeItem("sonicIso2"); return ""; }
      if (sessionStorage.getItem("sonicIso2")) return "O navegador bloqueou a memória que o jogo precisa. Atualize o navegador.";
      sessionStorage.setItem("sonicIso2", "1"); location.reload(); return new Promise(() => {});
    }
    await new Promise(r => setTimeout(r, 500));
  }
  return "O ajudante da página não ligou. Recarregue e tente de novo.";
})().catch(x => "O ajudante da página não ligou: " + (x.message || x));

let rodando = false;
async function comeca(daqui, p) {
  if (rodando) return;
  diga("Preparando…");
  const erro = await ajudante;
  if (erro) return diga(erro);
  rodando = true;
  fonte = daqui;
  if (p) await lembra(p).catch(() => {});
  await fala(navigator.serviceWorker.controller, "pasta");
  const teste = await fetch("pacote/PS3_GAME/PARAM.SFO");
  if (!teste.ok) { rodando = false; return diga("Não consegui ler o jogo. Toque em Jogar e escolha o arquivo de novo."); }
  const tela = $("tela"), linhas = window.linhas = [];
  let n = 0, total = 0;
  document.querySelector(".page").hidden = true; tela.hidden = false;
  document.activeElement?.blur();
  $("aviso").textContent = "Carregando o Sonic… leva perto de um minuto até a tela de título.";
  const diz = t => { linhas.push(t); if (linhas.length > 3000) linhas.shift(); if (/FATAL|abort/i.test(t)) $("aviso").textContent = "O jogo parou: " + t; };
  window.Module = {
    print: diz, printErr: diz, discoUrl: "pacote/PS3_GAME/", listaUrl: "pacote/motor/lista.json",
    // a thread de vídeo desenha direto na tela da página (copiar cada quadro custava caro no Firefox)
    telaDireta() { return $("video").transferControlToOffscreen?.(); },
    mostra(b) {
      const v = $("video");
      if (b && (v.width !== b.width || v.height !== b.height)) { v.width = b.width; v.height = b.height; }
      if (b) v.getContext("bitmaprenderer").transferFromImageBitmap(b);
      n++; if (!total++) $("aviso").textContent = "";
    }
  };
  setInterval(() => { $("fps").textContent = total ? n + " fps" : ""; window.fps = n; window.quadros = total; n = 0; }, 1000);
  addEventListener("error", e => diz("FATAL " + e.message));
  const s = document.createElement("script");
  s.src = "pacote/motor/sonic.js"; s.onerror = () => diz("FATAL não achei o motor na pasta");
  document.body.append(s);
}

const NAO_ACHEI = "Esse arquivo não é o jogo. Escolha o Sonic Unleashed.sonic, dentro de kirbynet-site-retroarchz.";
$("pasta").onchange = async e => {
  const a = e.target.files[0]; e.target.value = "";
  const f = a && await abre(a).catch(() => null);
  if (!f) return diga(NAO_ACHEI);
  comeca(f).catch(x => diga("Não deu: " + (x.message || x)));
};
$("jogar").onclick = async () => {
  if (!window.showOpenFilePicker) return $("pasta").click();
  try {
    let p = await lembrada().catch(() => null), f = null;
    if (p?.kind === "file" && await p.requestPermission({ mode: "read" }) === "granted") f = await p.getFile().then(abre).catch(() => null);
    if (!f) {
      [p] = await showOpenFilePicker({ id: "sonic", startIn: "downloads" });
      f = await abre(await p.getFile());
      if (!f) return diga(NAO_ACHEI);
    }
    await comeca(f, p);
  } catch (x) { diga(x.name === "AbortError" ? "Escolha o arquivo do jogo para começar." : "Não deu: " + (x.message || x)); }
};
$("cheia").onclick = () => { $("cheia").blur(); document.fullscreenElement ? document.exitFullscreen() : $("tela").requestFullscreen(); };

let testado = false;
$("ajuda").onclick = () => { $("dlg-ajuda").showModal(); if (!testado) { testado = true; testar(); } };
$("controles").onclick = () => $("dlg-controles").showModal();
document.querySelectorAll(".fechar").forEach(b => { b.onclick = () => b.closest("dialog").close(); });
