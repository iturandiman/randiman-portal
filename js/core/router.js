/** Hash yönlendirici: tembel içe aktarma, rol koruması, modül yaşam döngüsü. */
import { getUser } from './auth.js';
import { clear, el } from './dom.js';
import { isOrgYetkili, isYK } from './teams.js';
import { button, closeAllSheets, ekrandanCikilsinMi, ekranKirli, ekranTaslagiBirak, emptyState, skeleton } from './ui.js';

/** izin: 'misafir' | 'herkes' | 'uye' | (user) => boolean */
const ROTALAR = {
  giris: { yukle: () => import('../modules/giris.js'), izin: 'misafir', kabuk: false },
  'yeni-uye': { yukle: () => import('../modules/yeni-uye.js'), izin: 'herkes', kabuk: false },
  genel: { yukle: () => import('../modules/genel.js'), izin: 'uye', ad: 'Genel', ikon: 'ana', sekme: 'genel' },
  fikir: { yukle: () => import('../modules/fikir.js'), izin: 'uye', ad: 'Fikir Havuzu', ikon: 'fikir', sekme: 'genel', ust: 'genel' },
  atolye: { yukle: () => import('../modules/atolye.js'), izin: 'uye', ad: 'Atölye İhtiyaç', ikon: 'anahtar', sekme: 'genel', ust: 'genel' },
  katilim: { yukle: () => import('../modules/katilim.js'), izin: 'uye', ad: 'Atölye Katılımı', ikon: 'saat', sekme: 'genel', ust: 'genel' },
  sponsor: { yukle: () => import('../modules/sponsor.js'), izin: 'uye', ad: 'Sponsor Öner', ikon: 'sponsor', sekme: 'genel', ust: 'genel' },
  departman: { yukle: () => import('../modules/departman.js'), izin: 'uye', ad: 'Departman', ikon: 'departman', sekme: 'departman' },
  isler: { yukle: () => import('../modules/isler/index.js'), izin: 'uye', ad: 'İş Takip', ikon: 'isler', sekme: 'departman', ust: 'departman' },
  sirketler: { yukle: () => import('../modules/sirketler.js'), izin: isOrgYetkili, ad: 'Şirketler', ikon: 'sirket', sekme: 'departman', ust: 'departman' },
  'mail-bulucu': { yukle: () => import('../modules/mail-bulucu/index.js'), izin: isOrgYetkili, ad: 'Mail Bulucu', ikon: 'mail', sekme: 'departman', ust: 'departman' },
  sirket: { yukle: () => import('../modules/sirket.js'), izin: isOrgYetkili, sekme: 'departman', ust: 'sirketler', param: 'id' },
  finans: { yukle: () => import('../modules/finans.js'), izin: isYK, ad: 'Finans', ikon: 'finans', sekme: 'finans' },
  profil: { yukle: () => import('../modules/profil.js'), izin: 'uye', ad: 'Profil', ikon: 'profil', sekme: 'profil' },
};

let kok;
let ayar;
let aktif = null; // { ad, params, query, denetim, modul, temizle, ctx }
let sayac = 0;
let donus = ''; // girişten sonra açılacak adres
let sira = 0; // ekrandaki geçmiş kaydının sırası; geri mi ileri mi gidildiği buradan anlaşılır

const kayitSirasi = () => (history.state && history.state.rpSira != null ? history.state.rpSira : null);
function siraYaz() {
  const s = kayitSirasi();
  if (s != null) { sira = s; return; }
  sira++;
  history.replaceState({ ...history.state, rpSira: sira }, '');
}
/** Geçmişte adım atar; adres değişince döner. */
const gecmisteGit = (adim) => new Promise((bitti) => {
  const son = () => { clearTimeout(zaman); removeEventListener('popstate', son); bitti(); };
  const zaman = setTimeout(son, 600);
  addEventListener('popstate', son);
  history.go(adim);
});

const coz = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

function ayristir(hash) {
  const [yol, sorgu = ''] = hash.replace(/^#\/?/, '').split('?');
  const [ad = '', param = ''] = yol.split('/');
  return { ad: coz(ad), param: coz(param), query: Object.fromEntries(new URLSearchParams(sorgu)) };
}

export function hrefFor(yol, query) {
  const [ad, ...kalan] = String(yol).replace(/^#?\/?/, '').split('/');
  const s = new URLSearchParams(Object.entries(query || {}).filter(([, v]) => v != null && v !== '')).toString();
  return `#/${[ad, ...kalan.map((p) => encodeURIComponent(coz(p)))].join('/')}${s ? `?${s}` : ''}`;
}

export function canAccess(ad, user = getUser()) {
  const r = ROTALAR[ad];
  if (!r) return false;
  if (r.izin === 'herkes') return true;
  if (r.izin === 'misafir') return !user;
  return !!user && (r.izin === 'uye' || r.izin(user));
}

/** Menüde görünen rotalar. */
export const accessibleRoutes = (user) => Object.entries(ROTALAR)
  .filter(([ad, r]) => r.ad && canAccess(ad, user))
  .map(([ad, r]) => ({ route: ad, ad: r.ad, ikon: r.ikon, sekme: r.sekme }));

export const currentRoute = () => (aktif ? { route: aktif.ad, params: aktif.params, query: aktif.query, ...tanimBilgi(aktif.ad) } : null);
const tanimBilgi = (ad) => { const r = ROTALAR[ad] || {}; return { kabuk: r.kabuk !== false, sekme: r.sekme || '', ust: r.ust || '', ustAd: (ROTALAR[r.ust] || {}).ad || '' }; };

export async function navigate(yol, { replace = false, query } = {}) {
  const [temiz, sorgu] = String(yol).split('?');
  const hedef = hrefFor(temiz, query || (sorgu ? Object.fromEntries(new URLSearchParams(sorgu)) : undefined));
  await closeAllSheets(); // açık pencerenin geçmiş kaydı temizlenmeden adres değişmesin
  if (location.hash === hedef) return;
  if (replace) {
    history.replaceState({ rpSira: sira }, '', hedef);
    await uygula();
  } else location.hash = hedef;
}

function birak() {
  if (!aktif) return;
  const eski = aktif;
  aktif = null;
  eski.denetim.abort();
  if (eski.temizle) temizle(eski.temizle);
}
function temizle(fn) {
  try { fn(); } catch (err) { console.error('Modül temizliği başarısız', err); }
}

function baglam(ad, params, query, signal) {
  return {
    user: getUser(), route: ad, params, query, signal, navigate,
    refresh: () => uygula(true),
    bootstrap: ayar.bootstrap,
  };
}

let soruluyor = false;
/** Kaydedilmemiş değişiklik varken adres değişti: aynı geçmiş kaydına dönülür, onaylanırsa gidilir. Geri tuşu sonrasında da olağan çalışır. */
async function cikisiOnayla(hedef) {
  const bu = aktif;
  const s = kayitSirasi();
  const adim = s == null ? 1 : s - sira; // sırasız kayıt yeni açılan bağlantıdır
  if (adim) await gecmisteGit(-adim);
  if (aktif !== bu) return;
  if (location.hash !== bu.adres) history.pushState({ rpSira: sira }, '', bu.adres);
  if (soruluyor) return;
  soruluyor = true;
  const cik = await ekrandanCikilsinMi();
  soruluyor = false;
  if (aktif !== bu) return;
  if (cik) {
    ekranTaslagiBirak();
    if (s != null && adim) await gecmisteGit(adim); else await navigate(hedef.replace(/^#\/?/, '') || 'genel');
  } else if (aktif && aktif.modul && aktif.modul.onQuery) aktif.modul.onQuery(aktif.ctx); // seçilip vazgeçilen tarih geri yazılsın
}

async function uygula(zorla = false) {
  if (!zorla && aktif && ekranKirli()) {
    if (location.hash !== aktif.adres) cikisiOnayla(location.hash);
    return;
  }
  siraYaz();
  const { ad, param, query } = ayristir(location.hash);
  const user = getUser();
  const r = ROTALAR[ad];

  if (!r) { navigate(user ? 'genel' : 'giris', { replace: true }); return; }
  if (!user && r.izin !== 'misafir' && r.izin !== 'herkes') {
    donus = location.hash;
    navigate('giris', { replace: true });
    return;
  }
  if (user && r.izin === 'misafir') {
    const hedef = donus;
    donus = '';
    navigate(hedef ? hedef.replace(/^#\//, '') : 'genel', { replace: true });
    return;
  }

  const params = r.param ? { [r.param]: param } : {};
  if (!zorla && aktif && aktif.ad === ad && JSON.stringify(aktif.params) === JSON.stringify(params)) {
    if (JSON.stringify(aktif.query) === JSON.stringify(query)) return;
    if (aktif.modul && aktif.modul.onQuery) {
      aktif.query = query;
      aktif.adres = location.hash;
      Object.assign(aktif.ctx, { query });
      ayar.onRoute(currentRoute());
      aktif.modul.onQuery(aktif.ctx);
      return;
    }
  }

  birak();
  const benim = ++sayac;
  const denetim = new AbortController();
  const bu = aktif = { ad, params, query, adres: location.hash, denetim, modul: null, temizle: null, ctx: baglam(ad, params, query, denetim.signal) };
  const guncel = () => benim === sayac && aktif === bu;
  ayar.onRoute(currentRoute());
  window.scrollTo(0, 0);

  const kutu = el('div', { dataset: { rota: ad } });
  if (!canAccess(ad, user)) {
    clear(kok).append(kutu);
    kutu.append(emptyState({
      ikon: 'kilit', baslik: 'Bu ekrana erişimin yok', metin: 'Erişmen gerektiğini düşünüyorsan yönetim kuruluna yaz.',
      eylem: button({ metin: 'Genel ekrana dön', href: '#/genel' }),
    }));
    return;
  }
  clear(kok).append(kutu);
  // Hızlı bağlantıda iskelet yanıp sönmesin
  const bekleme = setTimeout(() => { if (guncel() && !kutu.childNodes.length) kutu.append(skeleton('liste')); }, 180);
  try {
    const m = (await r.yukle()).default;
    if (!guncel()) return;
    clear(kutu);
    bu.modul = m;
    document.title = `${typeof m.title === 'function' ? m.title(bu.ctx) : m.title} · İTÜ Randıman`;
    const temizlik = await m.render(kutu, bu.ctx);
    if (typeof temizlik === 'function') { if (guncel()) bu.temizle = temizlik; else temizle(temizlik); }
    if (guncel() && !document.querySelector('.katman')) {
      const h1 = kutu.querySelector('h1');
      if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); }
    }
  } catch (err) {
    if (!guncel()) return;
    console.error(`Ekran açılamadı: ${ad}`, err);
    clear(kutu).append(emptyState({
      ikon: 'uyari', baslik: 'Bu ekran açılamadı',
      metin: navigator.onLine ? 'Beklenmeyen bir hata oluştu. Tekrar deneyebilir ya da başka bir ekrana geçebilirsin.' : 'İnternet bağlantın yok. Bağlanınca tekrar dene.',
      eylem: button({ metin: 'Tekrar dene', ikon: 'yenile', onClick: () => (bu.modul ? uygula(true) : location.reload()) }),
    }));
  } finally { clearTimeout(bekleme); }
}

export function startRouter({ root, onRoute, bootstrap }) {
  kok = root;
  ayar = { onRoute, bootstrap };
  if (history.state && history.state.rpSheet) history.replaceState(kayitSirasi() == null ? null : { rpSira: kayitSirasi() }, ''); // sayfa açık pencereyle yenilendi
  addEventListener('hashchange', () => uygula());
  // Açık pencere içindeki uygulama bağlantıları önce pencereyi kapatır.
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('.katman a[href^="#/"]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    e.preventDefault();
    navigate(a.getAttribute('href').slice(2));
  });
  return uygula();
}

/** Oturum değişince geçerli rotayı baştan değerlendirir. */
export async function oturumDegisti({ cikis = false } = {}) {
  birak();
  await closeAllSheets();
  // Bilerek çıkıldıysa sonraki kullanıcı eski ekrana dönmez; oturum düştüyse dönülür.
  if (cikis) { donus = ''; history.replaceState({ rpSira: sira }, '', '#/giris'); }
  return uygula(true);
}
