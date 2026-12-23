/* Uygulama kabuğu önbelleği. HER YAYINDA SURUM'u artır; artmazsa kurulu cihazlar eski dosyalarda kalır. */
const SURUM = '1.4.1';
const ONBELLEK = `rp-kabuk-${SURUM}`;

const KABUK = [
  './', 'manifest.json', 'js/tema.js',
  'css/tokens.css', 'css/shell.css', 'css/components.css', 'css/giris.css', 'css/profil.css', 'css/genel.css',
  'css/departman.css', 'css/isler.css', 'css/mail-bulucu.css', 'css/finans.css', 'css/katilim.css',
  'js/config.js', 'js/app.js',
  'js/core/api.js', 'js/core/auth.js', 'js/core/router.js', 'js/core/ui.js', 'js/core/dom.js', 'js/core/dates.js',
  'js/core/teams.js', 'js/core/store.js', 'js/core/sil.js', 'js/core/katilim.js', 'js/core/push.js',
  'js/modules/giris.js', 'js/modules/yeni-uye.js', 'js/modules/profil.js', 'js/modules/genel.js', 'js/modules/fikir.js',
  'js/modules/atolye.js', 'js/modules/katilim.js', 'js/modules/deniz-widget.js', 'js/modules/sponsor.js', 'js/modules/departman.js',
  'js/modules/isler/index.js', 'js/modules/isler/liste.js', 'js/modules/isler/haftalik.js', 'js/modules/isler/aylik.js', 'js/modules/isler/cizelge.js', 'js/modules/sirketler.js', 'js/modules/isler/form.js',
  'js/modules/mail-bulucu/index.js', 'js/modules/mail-bulucu/prompt.js', 'js/modules/mail-bulucu/parser.js',
  'js/modules/sirket.js', 'js/modules/finans.js',
  'assets/logo-beyaz.svg', 'assets/icon-192.png',
  'assets/fonts/anton-latin.woff2', 'assets/fonts/anton-latin-ext.woff2', 'assets/fonts/montserrat-latin.woff2', 'assets/fonts/montserrat-latin-ext.woff2',
];
const GORSELLER = ['assets/icon-512.png', 'assets/deniz-body.png', 'assets/deniz-body-sigh.png', 'assets/deniz-pan.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(ONBELLEK).then(async (c) => {
    // 'reload': tarayıcının HTTP önbelleğindeki eski dosya yeni sürüme karışmasın
    await c.addAll(KABUK.map((u) => new Request(u, { cache: 'reload' })));
    await Promise.allSettled(GORSELLER.map((u) => c.add(new Request(u, { cache: 'reload' }))));
  }));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // Aynı origin'de başka takım siteleri de var: yalnızca kendi eski önbelleklerimiz silinir.
    for (const ad of await caches.keys()) if (ad.startsWith('rp-kabuk-') && ad !== ONBELLEK) await caches.delete(ad);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data && e.data.tur === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const kapsam = new URL(self.registration.scope);
  if (url.origin !== kapsam.origin || !url.pathname.startsWith(kapsam.pathname)) return;
  const yol = url.pathname.slice(kapsam.pathname.length);
  if (yol.startsWith('push/') || yol === 'OneSignalSDKWorker.js' || yol === 'sw.js') return;

  if (request.mode === 'navigate') { e.respondWith(gezinme(request, yol)); return; }
  e.respondWith((async () => {
    const c = await caches.open(ONBELLEK);
    const hazir = await c.match(request, { ignoreSearch: true });
    if (hazir) return hazir;
    const yanit = await fetch(request);
    if (yanit.ok && yanit.type === 'basic' && yol.startsWith('assets/')) c.put(request, yanit.clone());
    return yanit;
  })());
});

/** Sayfa da JS/CSS gibi önbellekten gelir; yoksa yeni index.html eski dosyalarla karışırdı. Güncelleme app.js'teki "Yenile" ile bütün olarak geçer. */
async function gezinme(request, yol) {
  const c = await caches.open(ONBELLEK);
  const kabuk = (yol === '' || yol === 'index.html') && await c.match('./');
  return kabuk || fetch(request);
}
