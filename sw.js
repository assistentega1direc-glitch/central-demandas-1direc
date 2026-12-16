// Service worker: deixa o app instalável e recebe o "Compartilhar" do WhatsApp
importScripts("./idb.js");

self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener("fetch", function (e) {
  var url = new URL(e.request.url);
  if (e.request.method === "POST" && url.pathname.endsWith("/share-target")) {
    e.respondWith((async function () {
      try {
        var fd = await e.request.formData();
        var arquivos = fd.getAll("files").filter(function (f) { return f && f.size; });
        var texto = [fd.get("title"), fd.get("text"), fd.get("url")].filter(Boolean).join("\n");
        await shareSave({
          texto: texto,
          arquivos: arquivos.map(function (f) { return { name: f.name, type: f.type, blob: f }; }),
          em: Date.now(),
        });
      } catch (err) { /* segue para o app mesmo assim */ }
      return Response.redirect(new URL("./?share=1", self.registration.scope).href, 303);
    })());
  }
});
