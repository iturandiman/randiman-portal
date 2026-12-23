/** Uygulama kabuğu: gezinme, bildirim zili, Hızlı Ekle, çevrimdışı bandı, service worker. */
import { CONFIG } from './config.js';
import { getUser, isLoggedIn, kullaniciGuncelle, login, onAuthChange } from './core/auth.js';
import { el, icon, mount } from './core/dom.js';
import { pushBaslat, pushCikis } from './core/push.js';
import { accessibleRoutes, currentRoute, navigate, oturumDegisti, startRouter } from './core/router.js';
import { diskAc, local, peek, query, subscribe, topluGetir } from './core/store.js';
import { asilEkip, gorevAcabilir, isOrgYetkili, isYK, katilimYoneten } from './core/teams.js';
import { button, bindQuery, busy, confirm, ekranKirli, ekranTaslagiBirak, emptyState, formSheet, kaydedilmemisVar, openSheet, pencereYokken, personMark, toast } from './core/ui.js';

const $ = (id) => document.getElementById(id);
const kabuk = $('kabuk');

// ---------- Ortak veri ----------

async function bootstrap() {
  const b = await query('bootstrap', {}, { ttl: 300000 });
  return b;
}
const eylemBaglami = () => ({
  user: getUser(), route: '', params: {}, query: {}, signal: new AbortController().signal,
  navigate, refresh() {}, bootstrap,
});

// ---------- Hızlı Ekle ----------

const HIZLI = [
  { ad: 'Görev', alt: 'Ekibine iş ata', ikon: 'isler', izin: gorevAcabilir, yukle: () => import('./modules/isler/index.js') },
  { ad: 'Finans hareketi', alt: 'Gelir, harcama veya transfer', ikon: 'finans', izin: isYK, yukle: () => import('./modules/finans.js') },
  { ad: 'Post / Reels fikri', alt: 'Fikir havuzuna ekle', ikon: 'fikir', yukle: () => import('./modules/fikir.js') },
  { ad: 'Atölye ihtiyacı', alt: 'Eksik malzeme ya da alet bildir', ikon: 'anahtar', yukle: () => import('./modules/atolye.js') },
  { ad: 'Atölye katılımı gir', alt: 'Bugün kimler geldi, kaçtan kaça', ikon: 'saat', izin: katilimYoneten, yukle: () => import('./modules/katilim.js') },
  { ad: 'Olası sponsor', alt: 'Firma öner', ikon: 'sponsor', yukle: () => import('./modules/sponsor.js') },
];

function hizliEkle() {
  const sheet = openSheet({
    title: 'Ne eklemek istiyorsun?', size: 'sm',
    body: el('div', { class: 'liste' }, HIZLI.filter((h) => !h.izin || h.izin(getUser())).map((h) =>
      el('button', { type: 'button', class: 'satir', on: { click: (e) => ac(h, e.currentTarget) } },
        el('span', { class: 'satir__ikon' }, icon(h.ikon, { size: 24 })),
        el('span', { class: 'satir__govde' }, el('span', { class: 'satir__baslik' }, h.ad), el('span', { class: 'satir__alt' }, h.alt)),
        el('span', { class: 'satir__ok' }, icon('ileri'))))),
  });
  let kapandi = false;
  sheet.closed.then(() => { kapandi = true; });
  async function ac(h, satir) {
    try {
      // Form seçenekleri de hazır olunca açılır; bu sürede satır meşgul görünür, ikinci dokunuş yok sayılır.
      const m = await busy(satir, () => Promise.all([h.yukle(), bootstrap().catch(() => {})]).then(([modul]) => modul));
      if (!m || kapandi) return;
      sheet.close();
      await m.openCreate(eylemBaglami());
    } catch (err) {
      console.error('Hızlı Ekle açılamadı', err);
      toast(navigator.onLine ? 'Form açılamadı. Tekrar dene.' : 'İnternet bağlantın yok.', { tur: 'danger' });
    }
  }
}

// ---------- Bildirimler ----------

const okunanlar = () => new Set(local.get('bildirim-okunan', []));
const yeniSayisi = () => {
  const o = okunanlar();
  return ((peek('notifications.list') || {}).items || []).filter((b) => !o.has(b.id)).length;
};

function zilCiz() {
  const n = yeniSayisi();
  for (const z of document.querySelectorAll('.zil')) {
    z.setAttribute('aria-label', n ? `Bildirimler, ${n} yeni` : 'Bildirimler');
    const s = z.querySelector('.zil__sayi');
    s.hidden = !n;
    s.textContent = n > 9 ? '9+' : String(n);
  }
}
const zil = () => el('button', { type: 'button', class: 'btn btn--ikon zil', 'aria-label': 'Bildirimler', title: 'Bildirimler', on: { click: bildirimler } },
  icon('zil', { size: 23 }), el('span', { class: 'zil__sayi', hidden: true }));

function bildirimler() {
  const eski = okunanlar(); // açıkken yeni işaretleri kaybolmasın
  const denetim = new AbortController();
  const kutu = el('div');
  const sheet = openSheet({ title: 'Bildirimler', body: kutu, onClose: () => denetim.abort() });
  query('notifications.list', {}, { ttl: 5000 }).catch(() => {}); // zil açılınca en güncel hâli gelsin
  bindQuery(kutu, {
    action: 'notifications.list', signal: denetim.signal,
    render({ items }) {
      local.set('bildirim-okunan', items.map((b) => b.id));
      zilCiz();
      if (!items.length) return emptyState({ ikon: 'zil', baslik: 'Bildirim yok', metin: 'Sana ya da ekibine görev atanınca burada görünür.' });
      return items.map((b) => {
        const icerik = [!eski.has(b.id) && el('span', { class: 'gizli-metin' }, 'Yeni: '), el('b', { class: 'kir' }, b.baslik),
          b.mesaj && el('p', null, b.mesaj), el('time', null, b.tarih)];
        const sinif = ['bildirim', !eski.has(b.id) && 'bildirim--yeni'];
        return /^#\//.test(b.baglanti) ? el('a', { class: sinif, href: b.baglanti }, icerik) : el('div', { class: sinif }, icerik);
      });
    },
  });
  return sheet;
}

// ---------- Gezinme ----------

function sekmeler(user) {
  return [
    { sekme: 'genel', ad: 'Genel', ikon: 'ana', href: '#/genel' },
    { sekme: 'departman', ad: 'Departman', ikon: 'departman', href: '#/departman' },
    null,
    isYK(user)
      ? { sekme: 'finans', ad: 'Finans', ikon: 'finans', href: '#/finans' }
      : isOrgYetkili(user) ? { sekme: 'sirketler', ad: 'Şirketler', ikon: 'sirket', href: '#/sirketler' }
      : { sekme: 'takvim', ad: 'Takvim', ikon: 'takvim', href: '#/isler?gorunum=aylik' },
    { sekme: 'profil', ad: 'Profil', ikon: 'profil', href: '#/profil' },
  ];
}
function etkinSekme(r, user) {
  if (!isYK(user) && isOrgYetkili(user)) return ['sirketler', 'sirket'].includes(r.route) ? 'sirketler' : r.sekme;
  return r.route === 'isler' && r.query.gorunum === 'aylik' && !isYK(user) ? 'takvim' : r.sekme;
}
const logo = (sinif) => el('a', { href: '#/genel', class: 'appbar__logolink', 'aria-label': 'Randıman, genel ekran' },
  el('img', { src: 'assets/logo-beyaz.svg', alt: '', class: sinif, width: '52', height: '30' }));

let cizilen = null; // menü yalnızca kullanıcı değişince yeniden kurulur

function menuKur(user) {
  const rotalar = accessibleRoutes(user);
  const grup = (baslik, sekme) => {
    const l = rotalar.filter((r) => r.sekme === sekme);
    return l.length > 0 && [el('p', { class: 'sidebar__grup' }, baslik), l.map((r) =>
      el('a', { class: 'nav', href: `#/${r.route}`, dataset: { rota: r.route } }, icon(r.ikon), r.route === 'genel' ? 'Genel bakış' : r.route === 'departman' ? 'Departman sayfası' : r.ad))];
  };
  mount($('sidebar'),
    el('div', { class: 'sidebar__ust' }, logo('sidebar__logo'), zil()),
    button({ metin: 'Hızlı ekle', ikon: 'arti', tur: 'ana', onClick: hizliEkle, sinif: 'sidebar__ekle' }),
    el('nav', { class: 'sidebar__nav', 'aria-label': 'Ana gezinme' }, grup('Genel', 'genel'), grup('Departman', 'departman'), grup('Yönetim', 'finans')),
    el('a', { class: 'sidebar__kisi', href: '#/profil', dataset: { rota: 'profil' } }, personMark(user.adSoyad),
      el('span', null, el('b', null, user.adSoyad), el('small', null, `${user.rol} · ${asilEkip(user)}`))));

  mount($('tabbar'), sekmeler(user).map((s) => (s
    ? el('a', { class: 'tab', href: s.href, dataset: { sekme: s.sekme } }, icon(s.ikon), el('span', null, s.ad))
    : el('button', { type: 'button', class: 'tab tab--ekle', 'aria-label': 'Hızlı ekle', on: { click: hizliEkle } },
      el('span', { class: 'tab--ekle__plaka' }, icon('arti'))))));
}

function rotaCiz(r) {
  const user = getUser();
  const acik = !!user && r.kabuk;
  kabuk.dataset.kabuk = acik ? 'acik' : 'kapali';
  $('appbar').hidden = !acik;
  $('tabbar').hidden = !acik;
  if (!acik) { cizilen = null; mount($('sidebar')); return; }

  const kimlik = JSON.stringify(user);
  if (cizilen !== kimlik) { menuKur(user); cizilen = kimlik; }
  mount($('appbar'),
    el('div', { class: 'appbar__sol' }, r.ust
      ? el('a', { class: 'btn btn--sade appbar__geri', href: `#/${r.ust}` }, icon('geri'), el('span', null, r.ustAd))
      : logo('appbar__logo')),
    zil());
  const sekme = etkinSekme(r, user);
  const isaretle = (n, secili) => { if (secili) n.setAttribute('aria-current', 'page'); else n.removeAttribute('aria-current'); };
  document.querySelectorAll('.tab[data-sekme]').forEach((n) => isaretle(n, n.dataset.sekme === sekme));
  document.querySelectorAll('.sidebar [data-rota]').forEach((n) => isaretle(n, n.dataset.rota === (r.route === 'sirket' ? 'sirketler' : r.route)));
  zilCiz();
}

// ---------- Oturum ----------

let abonelikler = [];
function oturumVerisi() {
  abonelikler.forEach((birak) => birak());
  abonelikler = [];
  if (!isLoggedIn() || !CONFIG.API_URL) return;
  abonelikler = [
    subscribe('bootstrap', {}, (b) => kullaniciGuncelle(b.kullanici)),
    subscribe('notifications.list', {}, zilCiz),
  ];
  diskAc(getUser().nickname);
  onYukle();
  // Bildirim SDK'sı ilk ekranla yarışmasın.
  const u = getUser();
  setTimeout(() => { if (getUser() && getUser().nickname === u.nickname) pushBaslat(getUser()); }, 2000);
}

/** İki paralel istek: önce ilk ekranın verisi, yanında diğer listeler. Hatalar ilgili ekranda gösterilir. */
function onYukle() {
  topluGetir(['bootstrap', 'tasks.list', 'notifications.list', 'attendance.mine']);
  topluGetir(['ideas.list', 'needs.list', 'sponsors.list', ...(isYK(getUser()) ? ['finance.list', 'finance.summary'] : [])]);
}
/** Ekran dosyaları boştayken yüklenir; ilk geçişte beklenmez. */
function ekranlariHazirla() {
  const l = [() => import('./modules/isler/index.js'), () => import('./modules/fikir.js'), () => import('./modules/atolye.js'), () => import('./modules/sponsor.js'), () => import('./modules/katilim.js'),
    () => import('./modules/departman.js'), () => import('./modules/profil.js')];
  if (isOrgYetkili(getUser())) l.push(() => import('./modules/sirketler.js'), () => import('./modules/sirket.js'));
  if (isYK(getUser())) l.push(() => import('./modules/finans.js'));
  l.reduce((p, f) => p.then(f).catch(() => {}), Promise.resolve());
}

let sonNickname = (getUser() || {}).nickname;
let yenidenGiriste = false;

/** Form doluyken oturum düşerse yazılanlar silinmeden aynı kişi yeniden girebilir. */
async function yenidenGir(nickname) {
  yenidenGiriste = true;
  const sonuc = await formSheet({
    title: 'Oturumun sona erdi', subtitle: 'Yazdıkların duruyor. Devam etmek için şifreni gir.', size: 'sm', submitText: 'Giriş yap',
    alanlar: [{ ad: 'sifre', etiket: `${nickname} için şifre`, tur: 'password', zorunlu: true, autocomplete: 'current-password' }],
    submit: (d) => login(nickname, d.sifre),
  });
  yenidenGiriste = false;
  if (sonuc) toast('Giriş yapıldı. Formu yeniden gönderebilirsin.');
  else if (!isLoggedIn()) oturumDegisti();
}

onAuthChange((user, { sebep }) => {
  const nickname = sonNickname;
  if (user) sonNickname = user.nickname;
  if (!user) pushCikis();
  if (user && sebep === 'giris') oturumVerisi();
  if (user && sebep === 'guncelleme') pushBaslat(user);
  if (sebep === 'dustu' && nickname && kaydedilmemisVar()) { yenidenGir(nickname); return; }
  // Farklı biri girdiyse öncekinin ekranına dönülmez.
  const baskasi = sebep === 'giris' && !!nickname && user.nickname !== nickname;
  const yenile = () => oturumDegisti({ cikis: sebep === 'cikis' || baskasi });
  if (sebep === 'guncelleme' || (sebep === 'giris' && yenidenGiriste && !baskasi)) pencereYokken('oturum', yenile); else yenile();
  if (sebep === 'dustu') toast('Oturumun sona erdi. Tekrar giriş yap.', { tur: 'warn' });
});

// ---------- Çevrimdışı bandı ----------

function baglantiCiz() {
  const bant = $('bant');
  bant.hidden = navigator.onLine;
  mount(bant, !navigator.onLine && [icon('cevrimdisi'), 'Çevrimdışısın. Kayıt için internet gerekir.']);
}
addEventListener('online', () => {
  baglantiCiz();
  if (!isLoggedIn()) return;
  if (peek('bootstrap')) { onYukle(); return; }
  oturumVerisi();
  if (currentRoute()) pencereYokken('oturum', () => oturumDegisti());
});
addEventListener('offline', baglantiCiz);

// Görevler ve zil, uygulama görünürken kendiliğinden tazelenir; gizliyken istek atılmaz.
const TAZELEME_MS = 30000;
const DONUS_MS = 5000; // uygulamalar arası hızlı gidip gelmede istek yığılmasın
let sonTazeleme = Date.now();
function canliTazele(ttl) {
  if (document.visibilityState !== 'visible' || !navigator.onLine || !isLoggedIn() || !CONFIG.API_URL) return;
  topluGetir(['tasks.list', 'notifications.list'], ttl, true);
}
setInterval(() => canliTazele(TAZELEME_MS / 2), TAZELEME_MS);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  canliTazele(DONUS_MS);
  if (Date.now() - sonTazeleme < 120000) return;
  sonTazeleme = Date.now();
  if (isLoggedIn() && CONFIG.API_URL) topluGetir(['bootstrap'], undefined, true);
  if (swKayit) swKayit.update().catch(() => {});
});

// ---------- Service worker ----------

let swKayit = null;
async function swKur() {
  if (!CONFIG.SERVICE_WORKER || !('serviceWorker' in navigator)) return;
  try {
    swKayit = await navigator.serviceWorker.register('sw.js');
  } catch (err) { console.warn('Service worker kaydedilemedi:', err.message); return; }
  let yenilenecek = false;
  let denetimde = !!navigator.serviceWorker.controller;
  let kapatHaber = () => {};
  if (!swKayit) return;
  const yenile = async () => {
    if (kaydedilmemisVar() && !(await confirm({ title: 'Değişiklikler silinsin mi?', message: 'Yazdıkların kaydedilmedi. Yenilersen kaybolur.', ok: 'Yenile', cancel: 'Forma dön', danger: true }))) { haberVer(); return; }
    ekranTaslagiBirak(); // onaylandı: tarayıcı bir daha sormasın
    // Başka sekme yeni sürüme geçirdiyse bekleyen worker kalmaz; yenilemek yeter.
    if (!swKayit.waiting) { location.reload(); return; }
    yenilenecek = true;
    swKayit.waiting.postMessage({ tur: 'SKIP_WAITING' });
  };
  const haberVer = () => pencereYokken('surum', () => {
    kapatHaber();
    kapatHaber = toast('Yeni sürüm hazır', { tur: 'info', sure: 0, eylem: { metin: 'Yenile', fn: yenile } });
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (yenilenecek) { location.reload(); return; }
    if (!denetimde) { denetimde = true; return; } // ilk kurulum
    // Yeni sürüme başka sekmeden geçildi: eski çekirdek yeni modüllerle karışmasın.
    addEventListener('hashchange', () => { if (!ekranKirli()) location.reload(); });
    haberVer();
  });
  if (swKayit.waiting && navigator.serviceWorker.controller) haberVer();
  swKayit.addEventListener('updatefound', () => {
    const sw = swKayit.installing;
    sw.addEventListener('statechange', () => { if (sw.state === 'installed' && navigator.serviceWorker.controller) haberVer(); });
  });
}

// ---------- Başlat ----------

$('atla').addEventListener('click', () => $('icerik').focus());
baglantiCiz();
oturumVerisi();
if (!isLoggedIn() && local.get('push-temizle')) pushCikis(); // önceki çıkışta SDK'ya ulaşılamamıştı
startRouter({ root: $('icerik'), onRoute: rotaCiz, bootstrap });
setTimeout(() => { if (isLoggedIn()) ekranlariHazirla(); }, 1200);
if (document.readyState === 'complete') swKur(); else addEventListener('load', swKur);
