/** Ekip, rol ve seçenek sabitleri; yetki ve kimlik kuralları (docs/SOZLESME.md bölüm 3). */
import { CONFIG } from '../config.js';

export const TUM_TAKIM = 'Tüm Takım';
/** Görev ekipleri. Elektronik & Yazılım departmandır ama İş Takip'te ekibi yoktur; apps_script.gs EKIP_ADLARI ile aynı kalmalı. */
export const EKIPLER = [
  { ad: 'Şasi ve Kompozit', kisa: 'Şasi', kod: 'sasi' },
  { ad: 'Taşıt Dinamiği', kisa: 'Taşıt Din.', kod: 'tasit' },
  { ad: 'Güç Aktarım', kisa: 'Güç Akt.', kod: 'guc' },
  { ad: 'Organizasyon', kisa: 'Org.', kod: 'organizasyon' },
  { ad: 'Yönetim Kurulu', kisa: 'YK', kod: 'yk' },
  { ad: TUM_TAKIM, kisa: 'Takım', kod: 'takim' },
];
export const EKIP_ADLARI = EKIPLER.map((e) => e.ad);
export const MEKANIK_EKIPLER = EKIP_ADLARI.slice(0, 3);
export const DEPARTMANLAR = ['Mekanik', 'Elektronik & Yazılım', 'Organizasyon', 'YK'];
export const ROLLER = ['Üye', 'Kaptan', 'YK'];

export const GOREV_DURUMLARI = ['Beklemede', 'Yapılıyor', 'Sorun Yaşandı', 'Tamamlandı', 'İptal'];
export const ONCELIKLER = ['Acil', 'Yüksek', 'Orta', 'Düşük'];
export const KISI_DURUMLARI = ['Mail Atılmadı', 'Mail Atıldı', 'Yanıt Bekleniyor', 'Olumlu', 'Olumsuz'];
export const KASALAR = ['Nakit', 'Maden Vakfı'];
export const HAREKET_TURLERI = ['Gelir', 'Harcama', 'Transfer'];
export const FIS_DURUMLARI = ['Fişli', 'Fişsiz'];
export const FINANS_KATEGORILERI = [
  ...MEKANIK_EKIPLER, 'Elektronik & Yazılım', 'Organizasyon', 'Malzeme', 'Atölye', 'Ulaşım', 'Yarışma ve Kayıt', 'Etkinlik', 'Diğer',
];

/** Sheet'te doğrulama listesi yoksa geçerli olan değerler. */
export const VARSAYILAN_SECENEKLER = {
  fikir: {
    format: ['Reels', 'Post', 'Carousel', 'Story', 'LinkedIn'],
    kategori: ['Atölye', 'Trend / Akım', 'Teknik / Ar-Ge', 'Ekip Kültürü', 'Yarışma', 'Sponsorluk'],
    durum: ['Fikir', 'Planlandı', 'Çekildi', 'Paylaşıldı', 'İptal'],
  },
  ihtiyac: {
    ekip: ['Şasi', 'Taşıt Dinamiği', 'Güç Aktarım', 'Elektronik & Yazılım', 'Organizasyon', 'Genel Atölye'],
    onem: ['Acil', 'Yüksek', 'Orta', 'Düşük'],
    durum: ['Bekliyor', 'Onaylandı', 'Sipariş Verildi', 'Alındı', 'Reddedildi'],
  },
  sponsor: {
    sektor: [
      'Otomotiv ve Otomotiv Yan Sanayi', 'Elektronik ve Yarı İletken', 'Makine ve İmalat',
      'Havacılık ve Savunma', 'Yazılım ve Teknoloji', 'Enerji ve Batarya', 'Lojistik ve Hizmet', 'Genel Sanayi',
    ],
    durum: ['İletişime Geçilmedi', 'İletişime Geçildi', 'Yanıt Bekleniyor', 'Olumlu', 'Olumsuz'],
    oncelik: ['Yüksek', 'Orta', 'Düşük'],
  },
};

// ---------- Yetki (yalnızca görünürlük; güvenlik sunucudadır) ----------

export const isYK = (user) => !!user && user.rol === 'YK';
export const isKaptan = (user) => !!user && user.rol === 'Kaptan';
/** Atölye katılımını giren ve toplamları görenler. */
export const katilimYoneten = (user) => isYK(user) || isKaptan(user);
export const isOrgYetkili = (user) => isYK(user) || (!!user && user.anaDepartman === 'Organizasyon');

/** Ad_Soyad'ı boş üyenin sunucudan gelen adı. */
export const ADSIZ = 'Adsız üye';
/** Kaydı kendisi eklemiş mi? Kesin denetim sunucudadır (aynı adlı iki üye varsa reddeder). */
export const kendiKaydi = (user, ad) => !!user && !!ad && ad !== ADSIZ && normMetin(user.adSoyad) === normMetin(ad);

export function gorunurEkipler(user) {
  if (!user) return [];
  if (isYK(user)) return EKIP_ADLARI.slice();
  const ekipler = Array.isArray(user.ekipler) ? user.ekipler : [];
  return EKIP_ADLARI.filter((ad) => ekipler.includes(ad));
}
export function gorevAcilabilirEkipler(user) {
  if (isYK(user)) return EKIP_ADLARI.slice();
  return isKaptan(user) ? gorunurEkipler(user).filter((ad) => ad !== TUM_TAKIM) : [];
}
export const gorevAcabilir = (user) => gorevAcilabilirEkipler(user).length > 0;
export const gorevTamYetki = (user, gorev) => gorevAcilabilirEkipler(user).includes(gorev.ekip);
export const gorevGuncelleyebilir = (user, gorev) => gorunurEkipler(user).includes(gorev.ekip);

export function asilEkip(user) {
  if (!user) return '';
  if (user.anaDepartman === 'Mekanik') return user.altDepartman || 'Mekanik';
  return user.anaDepartman === 'YK' ? 'Yönetim Kurulu' : user.anaDepartman || '';
}
/** Atölye formunda kullanıcının varsayılan ekip değeri. */
export function ihtiyacEkibi(user) {
  const ekip = asilEkip(user);
  if (ekip === 'Şasi ve Kompozit') return 'Şasi';
  return VARSAYILAN_SECENEKLER.ihtiyac.ekip.includes(ekip) ? ekip : 'Genel Atölye';
}

const DURUM_TONU = {
  'Tamamlandı': 'ok', 'Olumlu': 'ok', 'Alındı': 'ok', 'Paylaşıldı': 'ok', 'Onaylandı': 'ok',
  'Yapılıyor': 'info', 'İletişime Geçildi': 'info', 'Mail Atıldı': 'info', 'Planlandı': 'info', 'Çekildi': 'info', 'Çekilecek': 'info', 'Kurguda': 'info',
  'Yanıt Bekleniyor': 'warn', 'Sipariş Verildi': 'warn',
  'Sorun Yaşandı': 'danger', 'Olumsuz': 'danger', 'Reddedildi': 'danger',
};
export const durumTonu = (durum) => DURUM_TONU[durum] || '';
export const oncelikTonu = (oncelik) => ({ 'Acil': 'danger', 'Yüksek': 'orange' })[oncelik] || '';

// ---------- Metin ve şirket kimliği (sunucudaki karşılığıyla birebir aynı) ----------

const FIRMA_EKLERI = ['as', 'anonim', 'sirketi', 'sirket', 'sti', 'ltd', 'limited', 'san', 'sanayi', 'tic', 'ticaret', 've', 'inc', 'corp', 'co', 'llc', 'gmbh', 'plc', 'ag'];

export function normMetin(s) {
  return String(s == null ? '' : s)
    .replace(/[İIı]/g, 'i').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim();
}

export function fnv1a(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return ('0000000' + (h >>> 0).toString(16)).slice(-8);
}

export function sirketIdUret(ad) {
  const t = normMetin(ad).replace(/&/g, ' ve ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  while (t.length > 1) {
    if (t.length > 2 && t[t.length - 1] === 's' && t[t.length - 2] === 'a') {
      t.pop(); t.pop();
      if (t.length > 1 && t[t.length - 1] === 't') t.pop(); // T.A.Ş.
    } else if (t.length > 3 && t.slice(-3).join(' ') === 'ic ve dis') t.splice(-3); // İç ve Dış Tic.
    else if (FIRMA_EKLERI.indexOf(t[t.length - 1]) >= 0) t.pop();
    else break;
  }
  const slug = t.join('-');
  if (!slug) return normMetin(ad) ? 'f-' + fnv1a(normMetin(ad)) : '';
  return slug.length <= 60 ? slug : slug.slice(0, 51).replace(/-+$/, '') + '-' + fnv1a(slug);
}

const ORTAK_ALANLAR = ['linkedin.com', 'instagram.com', 'facebook.com', 'twitter.com', 'x.com', 'youtube.com', 'google.com', 'wixsite.com', 'blogspot.com', 'wordpress.com', 'github.io', 'linktr.ee'];

export function alanAdi(web) {
  const m = String(web == null ? '' : web).trim().toLowerCase()
    .match(/^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^\/?#@]*@)?([^\/?#:]+)/);
  const p = (m ? m[1] : '').replace(/\.+$/, '').split('.');
  if (p.length < 2 || p.some((x) => !x) || /^\d+$/.test(p[p.length - 1])) return '';
  const ikinci = ['com', 'net', 'org', 'edu', 'gov', 'co', 'gen', 'web', 'info', 'biz', 'bel', 'pol', 'k12', 'av', 'dr', 'ac'];
  const n = p.length > 2 && p[p.length - 1].length === 2 && ikinci.indexOf(p[p.length - 2]) >= 0 ? 3 : 2;
  const alan = p.slice(-n).join('.');
  return ORTAK_ALANLAR.indexOf(alan) >= 0 ? '' : alan;
}

export const whatsappUrl = (mesaj) =>
  `https://wa.me/${CONFIG.WHATSAPP_PHONE}${mesaj ? `?text=${encodeURIComponent(mesaj)}` : ''}`;
