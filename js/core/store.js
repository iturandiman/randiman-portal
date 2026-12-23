/** Bellek önbelleği (bayat veriyi hemen ver, arkada yenile) ve `rp:` önekli cihaz deposu. */
import { ApiError, api } from './api.js';

const TTL = 60000;
const kayitlar = new Map(); // anahtar → { action, data, value, var, zaman, istek, aboneler }
let kusak = 0; // çıkıştan sonra gelen eski yanıtları ayıklar

const anahtar = (action, data) => `${action}|${JSON.stringify(data || {})}`;

function kayitAl(action, data) {
  const a = anahtar(action, data);
  if (!kayitlar.has(a)) {
    kayitlar.set(a, { action, data: data || {}, value: undefined, var: false, zaman: 0, istek: null, surum: 0, aboneler: new Set() });
  }
  return kayitlar.get(a);
}

// sil.js bağlar: silinmeyi bekleyen kayıtlar okunurken ayıklanır, önbellekte durur.
let suzgec = (action, value) => value;
export function suzgecBagla(fn) { suzgec = fn; }

function yayinla(k) {
  for (const a of [...k.aboneler]) a.fn(suzgec(k.action, k.value));
}
export function yenidenYayinla() {
  for (const k of kayitlar.values()) if (k.var) yayinla(k);
}

function yaz(k, value) {
  k.value = value;
  k.var = true;
  k.zaman = Date.now();
  k.surum++;
  yayinla(k);
  diskPlanla(k.action);
}

/** `sessiz`: ekranda veri varken arka plan yenilemesi başarısız olursa kullanıcı uyarılmaz. */
function getir(k, kaynak, sessiz = false) {
  if (k.istek) return k.istek;
  const g = kusak;
  const surum = k.surum;
  const istek = (kaynak || api(k.action, k.data)).then(
    (value) => {
      if (k.istek === istek) k.istek = null;
      // İstek sürerken yerel güncelleme ya da geçersiz kılma olduysa bu yanıt eskidir.
      if (g === kusak && surum === k.surum) yaz(k, value);
      return value;
    },
    (err) => {
      if (k.istek === istek) k.istek = null;
      if (g === kusak && surum === k.surum && !(sessiz && k.var)) for (const a of [...k.aboneler]) if (a.onError) a.onError(err);
      throw err;
    },
  );
  k.istek = istek;
  return istek;
}

/**
 * Bayat ya da hiç gelmemiş listeleri TEK istekte getirir. Apps Script'in her çağrıda bir saniyeyi bulan
 * gidiş dönüşü böylece bir kez ödenir. Aynı anda bir ekran da isterse bu isteğe katılır.
 */
export function topluGetir(actions, ttl = TTL, sessiz = false) {
  const l = actions.map((a) => kayitAl(a, {})).filter((k) => !k.istek && (!k.var || Date.now() - k.zaman > ttl));
  if (!l.length) return Promise.resolve();
  if (l.length === 1) return getir(l[0], null, sessiz).catch(() => {});
  const yanit = api('toplu', { istekler: l.map((k) => ({ action: k.action })) });
  return Promise.all(l.map((k, i) => getir(k, yanit.then(({ sonuclar }) => {
    const s = sonuclar[i];
    if (s.ok) return s.data;
    throw new ApiError(s.error.code, s.error.message, s.error);
  }), sessiz).catch(() => {})));
}

export function query(action, data = {}, { ttl = TTL, force = false } = {}) {
  const k = kayitAl(action, data);
  if (force || !k.var) return getir(k).then((v) => suzgec(action, v));
  if (Date.now() - k.zaman > ttl) getir(k).catch(() => {});
  return Promise.resolve(suzgec(action, k.value));
}

export function subscribe(action, data, fn, onError) {
  const k = kayitAl(action, data);
  const abone = { fn, onError };
  k.aboneler.add(abone);
  return () => k.aboneler.delete(abone);
}

export const peek = (action, data = {}) => {
  const k = kayitlar.get(anahtar(action, data));
  return k && k.var ? suzgec(action, k.value) : undefined;
};

export const setData = (action, data, value) => yaz(kayitAl(action, data), value);

/** Önbellekteki değeri değiştirir; işlem başarısız olursa çağrılacak geri alma fonksiyonunu döndürür. */
export function mutate(action, data, fn) {
  const k = kayitAl(action, data);
  if (!k.var) return () => {};
  const eski = k.value;
  yaz(k, fn(eski));
  const benim = k.surum;
  return () => { if (k.surum === benim) yaz(k, eski); };
}

/** Aynı aksiyonun, verisi ne olursa olsun, bütün kayıtlarını değiştirir. */
export function mutateHepsi(action, fn) {
  for (const k of kayitlar.values()) if (k.action === action && k.var) yaz(k, fn(k.value));
}

export function invalidate(action) {
  const onek = action.endsWith('.');
  for (const k of kayitlar.values()) {
    if (onek ? !k.action.startsWith(action) : k.action !== action) continue;
    k.zaman = 0;
    k.surum++;
    k.istek = null;
    if (k.aboneler.size) getir(k).catch(() => {});
  }
}

export function clearCache() {
  kusak++;
  kayitlar.clear();
  clearTimeout(diskZaman);
  diskSahibi = '';
  local.remove(DISK);
}

// ---------- Son görülen veri ----------
// Uygulama yeniden açılınca listeler anında görünsün diye cihazda durur; bayat sayılır ve hemen arkadan yenilenir.
// Finans, şirket kişileri ve başkalarının katılımı yazılmaz. Çıkışta ve oturum düşünce silinir.

const DISK = 'onbellek';
const DISK_SURUM = 1; // kayıtların biçimi değişirse artır
const DISK_AKSIYON = ['bootstrap', 'tasks.list', 'notifications.list', 'ideas.list', 'needs.list', 'sponsors.list', 'attendance.mine'];
const DISK_SINIR = 1500000;
let diskSahibi = '';
let diskZaman = 0;

function diskPlanla(action) {
  if (!diskSahibi || !DISK_AKSIYON.includes(action)) return;
  clearTimeout(diskZaman);
  diskZaman = setTimeout(diskeYaz, 400);
}
export function diskeYaz() {
  clearTimeout(diskZaman);
  if (!diskSahibi) return;
  const veri = {};
  for (const a of DISK_AKSIYON) { const k = kayitlar.get(anahtar(a)); if (k && k.var) veri[a] = k.value; }
  try {
    const s = JSON.stringify({ surum: DISK_SURUM, sahip: diskSahibi, veri });
    if (s.length <= DISK_SINIR) localStorage.setItem(ONEK + DISK, s); else localStorage.removeItem(ONEK + DISK);
  } catch { /* depo dolu ya da kapalı: yalnızca hız kaybı */ }
}
/** Oturum açıkken, ilk ekran çizilmeden önce çağrılır. */
export function diskAc(sahip) {
  diskSahibi = sahip;
  const d = local.get(DISK);
  if (!d || d.surum !== DISK_SURUM || d.sahip !== sahip || !d.veri) return;
  for (const a of DISK_AKSIYON) {
    const k = kayitAl(a, {});
    if (!k.var && d.veri[a]) { k.value = d.veri[a]; k.var = true; k.zaman = 0; }
  }
}

// ---------- Cihaz deposu ----------

const ONEK = 'rp:';
const KALICI = ['yeni-uye', 'tema', 'push-kapali']; // çıkışta silinmeyenler
const yedek = new Map(); // gizli sekme ya da dolu depoda bellekte tut

export const local = {
  get(ad, varsayilan = null) {
    try {
      const v = localStorage.getItem(ONEK + ad);
      if (v !== null) return JSON.parse(v);
    } catch { /* depo kapalı ya da kayıt bozuk */ }
    return yedek.has(ad) ? yedek.get(ad) : varsayilan;
  },
  set(ad, deger) {
    try {
      localStorage.setItem(ONEK + ad, JSON.stringify(deger));
      yedek.delete(ad);
    } catch { yedek.set(ad, deger); }
  },
  remove(ad) {
    yedek.delete(ad);
    try { localStorage.removeItem(ONEK + ad); } catch { /* depo kapalı */ }
  },
};

/** Yalnızca bu sekmede, sayfa yeniden yüklenene kadar gereken kayıt. */
export const oturumluk = {
  get(ad) { try { return JSON.parse(sessionStorage.getItem(ONEK + ad)); } catch { return null; } },
  set(ad, deger) { try { sessionStorage.setItem(ONEK + ad, JSON.stringify(deger)); } catch { /* depo kapalı ya da dolu */ } },
  remove(ad) { try { sessionStorage.removeItem(ONEK + ad); } catch { /* depo kapalı */ } },
};
export function clearOturumluk() {
  try { Object.keys(sessionStorage).filter((k) => k.startsWith(ONEK)).forEach((k) => sessionStorage.removeItem(k)); } catch { /* depo kapalı */ }
}

export function clearLocal() {
  clearOturumluk();
  for (const k of [...yedek.keys()]) if (!KALICI.includes(k)) yedek.delete(k);
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(ONEK) && !KALICI.includes(k.slice(ONEK.length)))
      .forEach((k) => localStorage.removeItem(k));
  } catch { /* depo kapalı */ }
}
