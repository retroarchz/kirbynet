// O GitHub Pages não deixa mandar cabeçalhos; este worker põe os dois que
// liberam memória dividida entre threads (só dentro de /sonic/).
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.cache === "only-if-cached" && r.mode !== "same-origin") return;
  e.respondWith(fetch(r).then(resp => {
    if (resp.status === 0) return resp;
    const h = new Headers(resp.headers);
    h.set("Cross-Origin-Opener-Policy", "same-origin");
    h.set("Cross-Origin-Embedder-Policy", "require-corp");
    h.set("Cross-Origin-Resource-Policy", "same-origin");
    const semCorpo = [101, 204, 205, 304].includes(resp.status);
    return new Response(semCorpo ? null : resp.body, { status: resp.status, statusText: resp.statusText, headers: h });
  }));
});
