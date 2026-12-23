/* Tema: sayfa çizilmeden önce çalışır (modül değil), açılışta yanlış renk parlamaz. Seçim: 'sistem' | 'acik' | 'koyu'. */
(function () {
  var ANAHTAR = 'rp:tema';
  var sistem = matchMedia('(prefers-color-scheme: light)');
  function secim() {
    try {
      var s = JSON.parse(localStorage.getItem(ANAHTAR));
      return s === 'acik' || s === 'koyu' ? s : 'sistem';
    } catch (e) { return 'sistem'; }
  }
  function uygula() {
    var s = secim();
    var acik = s === 'acik' || (s === 'sistem' && sistem.matches);
    document.documentElement.setAttribute('data-tema', acik ? 'acik' : 'koyu');
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', acik ? '#EFE6D9' : '#141210');
  }
  window.rpTema = {
    secim: secim,
    ayarla: function (s) {
      try { if (s === 'sistem') localStorage.removeItem(ANAHTAR); else localStorage.setItem(ANAHTAR, JSON.stringify(s)); } catch (e) { /* depo kapalı */ }
      uygula();
    },
  };
  sistem.addEventListener('change', uygula);
  addEventListener('storage', function (e) { if (e.key === ANAHTAR || e.key === null) uygula(); });
  uygula();
})();
