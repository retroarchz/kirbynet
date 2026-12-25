"use strict";
document.getElementById("sys").onchange = e => {
  try { localStorage.setItem("kirbynet.sys", e.target.value); } catch {}
  location.href = "../";
};
const achado = { jogo: false, atualizacao: false };
document.getElementById("arq").onchange = async e => {
  const saida = document.getElementById("r");
  for (const f of [...e.target.files]) {
    let r;
    try { r = await conferir(f); } catch (x) { r = { ok: false, texto: "Não consegui ler: " + (x.message || x) }; }
    if (r.ok) achado[r.tipo] = true;
    const li = document.createElement("li"), a = document.createElement("span"), b = document.createElement("span");
    a.textContent = (r.ok ? "✅ " : "❌ ") + f.name; b.textContent = r.texto;
    li.append(a, b); saida.append(li);
  }
  document.getElementById("falta").textContent = achado.jogo && achado.atualizacao ? "Você já tem os dois arquivos obrigatórios."
    : achado.jogo ? "Falta a atualização do jogo (title update)." : achado.atualizacao ? "Falta o jogo." : "Ainda faltam o jogo e a atualização.";
  e.target.value = "";
};
