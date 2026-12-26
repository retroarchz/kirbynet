// Ajudante da aba PS3. Faz duas coisas, só dentro de /sonic/:
// 1. põe os cabeçalhos que liberam memória dividida entre threads (o GitHub Pages não deixa mandar);
// 2. entrega em pacote/... os arquivos de dentro do jogo que o dono escolheu neste aparelho. Nada sai daqui para a internet.
const VERSAO = 5, PREFIXO = new URL("pacote/", self.registration.scope).pathname;
const CAB = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Resource-Policy": "same-origin" };
const TIPO = { js: "text/javascript", wasm: "application/wasm", json: "application/json" };
let cache = new Map();   // caminho -> arquivo

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("message", e => {
  if (e.data === "versao") e.ports[0].postMessage(VERSAO);
  if (e.data === "pasta") { cache = new Map(); abertos.clear(); e.ports[0].postMessage(true); }
});

// quem tem o jogo é a página (aba.js): pede a ela cada arquivo uma vez. Assim funciona igual no Firefox, no Chrome e no Edge.
async function pergunta(caminho) {
  const paginas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const p of paginas) {
    const r = await new Promise(ok => {
      const c = new MessageChannel(), t = setTimeout(() => ok(null), 20000);
      c.port1.onmessage = e => { clearTimeout(t); ok(e.data); };
      p.postMessage({ quer: caminho }, [c.port2]);
    });
    if (r) return r;
  }
  throw new Error("arquivo não encontrado no jogo: " + caminho);
}
function acha(caminho) {
  if (!cache.has(caminho)) cache.set(caminho, pergunta(caminho).catch(x => { cache.delete(caminho); throw x; }));
  return cache.get(caminho);
}

// arquivo guardado apertado: blocos de 1 MB abertos na hora (os últimos ficam na memória, o jogo lê aos pedaços)
const MB = 1 << 20, abertos = new Map();
function bloco(f, nome, i) {
  const k = nome + ":" + i;
  let p = abertos.get(k);
  if (p) abertos.delete(k);
  else p = new Response(f.arq.slice(i ? f.fins[i - 1] : 0, f.fins[i]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
  abertos.set(k, p);
  p.catch(() => abertos.delete(k));
  if (abertos.size > 48) abertos.delete(abertos.keys().next().value);
  return p;
}
function trecho(f, nome, a, b) {   // bytes [a, b)
  if (!f.fins) return a || b < f.size ? f.slice(a, b) : f;
  return new ReadableStream({
    async pull(c) {
      if (a >= b) return c.close();
      const i = Math.floor(a / MB), d = await bloco(f, nome, i), fim = Math.min(b, (i + 1) * MB);
      c.enqueue(new Uint8Array(d.slice(a - i * MB, fim - i * MB)));
      a = fim;
    }
  });
}

async function doPacote(req, resto) {
  // motor/x -> pagina/x;  PS3_GAME/x -> disco/arquivos/PS3_GAME/x
  const real = resto.startsWith("motor/") ? "pagina/" + resto.slice(6) : "disco/arquivos/" + resto;
  let f;
  try { f = await acha(real); }
  catch (x) { return new Response(String(x), { status: 404, headers: CAB }); }
  const h = { ...CAB, "Content-Type": TIPO[real.split(".").pop()] || "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
  const tam = f.fins ? f.tam : f.size;
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get("Range") || "");
  if (!m) return new Response(trecho(f, real, 0, tam), { headers: { ...h, "Content-Length": String(tam) } });
  const a = +m[1], b = Math.min(m[2] ? +m[2] : tam - 1, tam - 1);
  if (a > b) return new Response(null, { status: 416, headers: { ...h, "Content-Range": `bytes */${tam}` } });
  return new Response(trecho(f, real, a, b + 1), { status: 206, headers: { ...h, "Content-Range": `bytes ${a}-${b}/${tam}`, "Content-Length": String(b - a + 1) } });
}

self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (u.origin === location.origin && u.pathname.startsWith(PREFIXO)) {
    e.respondWith(doPacote(r, decodeURIComponent(u.pathname.slice(PREFIXO.length))));
    return;
  }
  if (r.cache === "only-if-cached" && r.mode !== "same-origin") return;
  e.respondWith(fetch(r).then(resp => {
    if (resp.status === 0) return resp;
    const h = new Headers(resp.headers);
    for (const k in CAB) h.set(k, CAB[k]);
    const semCorpo = [101, 204, 205, 304].includes(resp.status);
    return new Response(semCorpo ? null : resp.body, { status: resp.status, statusText: resp.statusText, headers: h });
  }));
});
