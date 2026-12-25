"use strict";
document.getElementById("sys").onchange = e => {
  try { localStorage.setItem("kirbynet.sys", e.target.value); } catch {}
  location.href = "../";
};
const nome = document.getElementById("nome");
try { nome.value = localStorage.getItem("kirbynet.name") || ""; } catch {}
nome.oninput = () => { try { localStorage.setItem("kirbynet.name", nome.value.trim()); } catch {} };
const $ = id => document.getElementById(id);
const achado = {};   // tipo -> arquivo aceito (jogo, atualizacao, extra)
const falta = () => !achado.jogo ? "o jogo" : !achado.atualizacao ? "a atualização (title update)" : "";
$("jogar").onclick = () => {
  if (falta()) { $("msg").textContent = "Escolha " + falta() + "."; $("arq").click(); }
  else $("msg").textContent = "Seus arquivos estão certos, mas o motor do PS3 ainda não está pronto.";
};
$("arq").onchange = async e => {
  const erros = [], arquivos = [...e.target.files];
  e.target.value = "";
  $("msg").textContent = "Conferindo…";
  for (const f of arquivos) {
    let r;
    try { r = await conferir(f); } catch (x) { r = { ok: false, texto: "Não consegui ler: " + (x.message || x) }; }
    if (r.ok) achado[r.tipo] = f; else erros.push(r.texto);
    const li = document.createElement("li"), a = document.createElement("span"), b = document.createElement("span");
    a.textContent = (r.ok ? "✅ " : "❌ ") + f.name; b.textContent = r.texto;
    li.append(a, b); $("r").append(li);
  }
  if (achado.jogo) $("rom").textContent = `${achado.jogo.name}  ·  ${(achado.jogo.size / 1073741824).toFixed(1)} GB`;
  $("msg").textContent = [...erros, falta() ? "Falta " + falta() + ": toque em Jogar para escolher." : "Tudo certo com os arquivos. Falta o motor do PS3."].join(" ");
};
let testado = false;
$("ajuda").onclick = () => { $("dlg-ajuda").showModal(); if (!testado) { testado = true; testar(); } };
$("controles").onclick = () => $("dlg-controles").showModal();
document.querySelectorAll(".fechar").forEach(b => { b.onclick = () => b.closest("dialog").close(); });
