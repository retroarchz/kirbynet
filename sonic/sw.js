// Ajudante da aba PS3. Faz duas coisas, só dentro de /sonic/:
// 1. põe os cabeçalhos que liberam memória dividida entre threads (o GitHub Pages não deixa mandar);
// 2. entrega em pacote/... os arquivos da pasta que o dono escolheu neste aparelho. Nada sai daqui para a internet.
const VERSAO = 3, PREFIXO = new URL("pacote/", self.registration.scope).pathname;
const CAB = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Cross-Origin-Resource-Policy": "same-origin" };
const TIPO = { js: "text/javascript", wasm: "application/wasm", json: "application/json" };
let cache = new Map();   // caminho -> arquivo

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("message", e => {
  if (e.data === "versao") e.ports[0].postMessage(VERSAO);
  if (e.data === "pasta") { cache = new Map(); e.ports[0].postMessage(true); }
});

// quem tem a pasta é a página (aba.js): pede a ela cada arquivo uma vez. Assim funciona igual no Firefox, no Chrome e no Edge.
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
  throw new Error("arquivo não encontrado na pasta: " + caminho);
}
function acha(caminho) {
  if (!cache.has(caminho)) cache.set(caminho, pergunta(caminho).catch(x => { cache.delete(caminho); throw x; }));
  return cache.get(caminho);
}

async function doPacote(req, resto) {
  // motor/x -> pagina/x;  PS3_GAME/x -> disco/arquivos/PS3_GAME/x
  const real = resto.startsWith("motor/") ? "pagina/" + resto.slice(6) : "disco/arquivos/" + resto;
  let f;
  try { f = await acha(real); }
  catch (x) { return new Response(String(x), { status: 404, headers: CAB }); }
  const h = { ...CAB, "Content-Type": TIPO[real.split(".").pop()] || "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get("Range") || "");
  if (!m) return new Response(f, { headers: { ...h, "Content-Length": String(f.size) } });
  const a = +m[1], b = Math.min(m[2] ? +m[2] : f.size - 1, f.size - 1);
  if (a > b) return new Response(null, { status: 416, headers: { ...h, "Content-Range": `bytes */${f.size}` } });
  return new Response(f.slice(a, b + 1), { status: 206, headers: { ...h, "Content-Range": `bytes ${a}-${b}/${f.size}`, "Content-Length": String(b - a + 1) } });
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
