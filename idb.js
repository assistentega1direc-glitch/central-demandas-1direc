// Guarda temporariamente o que chega pelo "Compartilhar" do WhatsApp
(function (g) {
  function abrir() {
    return new Promise(function (ok, erro) {
      var r = indexedDB.open("central-share", 1);
      r.onupgradeneeded = function () { r.result.createObjectStore("itens"); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { erro(r.error); };
    });
  }
  function op(modo, fn) {
    return abrir().then(function (db) {
      return new Promise(function (ok, erro) {
        var tx = db.transaction("itens", modo);
        var req = fn(tx.objectStore("itens"));
        tx.oncomplete = function () { ok(req && req.result); };
        tx.onerror = function () { erro(tx.error); };
      });
    });
  }
  g.shareSave = function (dados) { return op("readwrite", function (s) { return s.put(dados, "ultimo"); }); };
  g.shareLoad = function () { return op("readonly", function (s) { return s.get("ultimo"); }); };
  g.shareClear = function () { return op("readwrite", function (s) { return s.delete("ultimo"); }); };
})(self);
