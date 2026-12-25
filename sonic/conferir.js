"use strict";
// Reconhece os arquivos do Sonic Unleashed sem enviar nem copiar nada: lê só pedaços do arquivo.
// Devolve { ok, tipo: "jogo"|"atualizacao"|"extra"|null, texto }.
const SETOR = 2048, MARCA = "MICROSOFT*XBOX*MEDIA";
const INICIOS = [0, 0xFB20, 0x20600, 0x2080000, 0xFD90000];   // onde a partição do jogo pode começar
const DO_JOGO = ["default.xex", "Sonic.ar.00", "#ActD_Africa.ar.00", "#ActD_EggmanLand.ar.00"];
const le = async (f, de, n) => new Uint8Array(await f.slice(de, de + n).arrayBuffer());
const ascii = b => String.fromCharCode(...b);
const utf16 = b => { let s = ""; for (let i = 0; i + 1 < b.length; i += 2) { const c = b[i] << 8 | b[i + 1]; if (!c) break; s += String.fromCharCode(c); } return s; };
const contem = (b, t) => { fora: for (let i = 0; i <= b.length - t.length; i++) { for (let j = 0; j < t.length; j++) if (b[i + j] !== t.charCodeAt(j)) continue fora; return true; } return false; };

async function listaRaiz(f, base) {
  const v = new DataView((await le(f, base + 32 * SETOR + 20, 8)).buffer);
  const setor = v.getUint32(0, true), tam = v.getUint32(4, true);
  if (tam < 13 || tam > 32 << 20) return null;
  const d = await le(f, base + setor * SETOR, tam), dv = new DataView(d.buffer);
  const nomes = new Map(), fila = [0], vistos = new Set();
  while (fila.length) {
    const p = fila.pop();
    if (vistos.has(p) || p + 14 > d.length) continue;
    vistos.add(p);
    const n = d[p + 13];
    if (p + 14 + n > d.length) continue;
    nomes.set(ascii(d.subarray(p + 14, p + 14 + n)).toLowerCase(), { em: base + dv.getUint32(p + 4, true) * SETOR, tam: dv.getUint32(p + 8, true) });
    for (const o of [0, 2]) { const k = dv.getUint16(p + o, true); if (k && k !== 0xFFFF) fila.push(k * 4); }
  }
  return nomes;
}
async function regiao(f, xex) {
  const c = await le(f, xex.em, 24);
  if (c.length < 24 || ascii(c.subarray(0, 4)) !== "XEX2") return null;
  const seg = new DataView(c.buffer).getUint32(16);
  const r = await le(f, xex.em + seg + 0x178, 4);
  return r.length === 4 ? new DataView(r.buffer).getUint32(0) : null;
}
async function conferir(f) {
  const nao = texto => ({ ok: false, tipo: null, texto });
  if (/\.(zip|rar|7z)$/i.test(f.name)) return nao("Está compactado. Extraia primeiro e escolha o arquivo de dentro.");
  for (const base of INICIOS) {
    if (ascii(await le(f, base + 32 * SETOR, 20)) !== MARCA) continue;
    const nomes = await listaRaiz(f, base);
    if (!nomes) return nao("É um disco de Xbox, mas a lista de arquivos está danificada.");
    const faltam = DO_JOGO.filter(n => !nomes.has(n.toLowerCase()));
    if (faltam.length === DO_JOGO.length || (faltam.length && !nomes.has("sonic.ar.00"))) return nao("É um disco de Xbox 360, mas de outro jogo.");
    if (faltam.length) return nao("Parece o Sonic Unleashed, mas faltam arquivos: " + faltam.join(", "));
    const r = await regiao(f, nomes.get("default.xex"));
    if (r === null) return nao("Parece o Sonic Unleashed, mas o programa do jogo não abre. A cópia pode estar danificada.");
    const us = r & 0xFF, eu = r & 0xFF0000;
    if (!us && !eu) return nao("É o Sonic Unleashed japonês. Precisa ser o americano ou o europeu.");
    return { ok: true, tipo: "jogo", texto: "Sonic Unleashed de Xbox 360, " + (us && eu ? "americano e europeu" : us ? "americano" : "europeu") + ". É a versão certa." };
  }
  const cab = await le(f, 0, 0x1800), m = ascii(cab.subarray(0, 4));
  if (["CON ", "LIVE", "PIRS"].includes(m) && cab.length === 0x1800) {
    const tipo = new DataView(cab.buffer).getUint32(0x344);
    const nome = (utf16(cab.subarray(0x411, 0x511)) + " " + utf16(cab.subarray(0x1691, 0x1711))).trim();
    if (!/sonic\s*unleashed/i.test(nome)) return nao("É um pacote de Xbox 360 de outro jogo" + (nome ? ": " + nome : "") + ".");
    if (tipo === 0xB0000) return contem(await le(f, 0, 4 << 20), "default.xexp")
      ? { ok: true, tipo: "atualizacao", texto: "Atualização (title update) do Sonic Unleashed." }
      : nao("É uma atualização do Sonic Unleashed, mas sem o arquivo principal dela.");
    if (tipo === 0x4000 || tipo === 0x7000) return { ok: true, tipo: "jogo", texto: "Sonic Unleashed copiado do Xbox 360. A região só o instalador confere." };
    if (tipo === 2) return { ok: true, tipo: "extra", texto: "DLC do Sonic Unleashed (opcional, melhora a luz)." };
    return nao("É do Sonic Unleashed, mas não é o jogo, a atualização nem uma DLC.");
  }
  if (contem(await le(f, SETOR, 64), "PlayStation3")) return nao("É um disco de PS3. A jogabilidade é a mesma, mas o port só lê o de Xbox 360.");
  if (/^PLAYSTATION/.test(ascii(await le(f, 0x8008, 11)))) return nao("É um disco de PS2 ou PS1. Essa versão tem outras fases.");
  const w = new DataView((await le(f, 0x18, 4)).buffer);
  if (w.byteLength === 4 && w.getUint32(0) === 0x5D1C9EA3) return nao("É um disco de Wii. Essa versão tem outras fases.");
  return nao("Não reconheci este arquivo.");
}
if (typeof module !== "undefined") module.exports = { conferir };
