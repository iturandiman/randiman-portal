/**
 * AI yanıtından kişi çıkarma. Projenin hiçbir dosyasına bağlı değildir; yalnızca tarayıcının DOMParser'ını kullanır.
 *
 *   ayristir(hamMetin) → { kisiler: Kisi[], uyarilar: string[] }
 *   Kisi: { adSoyad, eposta, gorev, kaynak, telefon, linkedin, neden, supheli }
 *     neden: satır kaydedilemiyorsa Türkçe açıklaması, kaydedilebiliyorsa ''
 *     supheli: yanıtta e-postanın tahmin edildiği yazıyorsa true
 *
 * Güvenlik: ayrıştırılan belge etkisizdir (betik çalışmaz, görsel yüklenmez). Düğümleri sayfaya hiç eklenmez,
 * yalnızca metin ve nitelik okunur. Sonuç düz metindir; ekrana textContent ile basılmalıdır.
 * Tüm düzenli ifadeler sınırlı tekrar kullanır; e-postalar '@' konumundan taranır, bu yüzden süre girdiyle doğrusaldır.
 */
export const EN_COK_KARAKTER = 1000000;
export const EN_COK_KISI = 200;
export const SINIR = { adSoyad: 120, eposta: 160, gorev: 160, kaynak: 40, telefon: 40, linkedin: 300 };
export const KAYNAKLAR = ['Clay', 'Lusha', 'Apollo'];
const ALANLAR = Object.keys(SINIR);

// ================= Metin temizliği =================

// Görünmeyen ve yazı yönünü çeviren karakterler ekranda adresi farklı gösterebilir.
const GORUNMEZ = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
const AYRAC = '\u0001'; // kaldırılan biçim etiketinin (<b>, <strong>…) yeri; yalnızca iç kullanım

const duz = (v) => String(v == null ? '' : v).replace(GORUNMEZ, '').replace(/\s+/g, ' ').trim();
const etiketsiz = (v) => String(v == null ? '' : v).replace(/<[^<>]{0,300}>/g, ' ');

/** Karşılaştırma için: küçük harf, Türkçe harfler sadeleşmiş, yalnızca harf ve rakam. */
const norm = (s) => String(s == null ? '' : s).slice(0, 400)
  .replace(/[İIı]/g, 'i').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();

const BOS = new Set(['n a', 'na', 'yok', 'none', 'null', 'undefined', 'nan', 'unknown', 'bilinmiyor', 'belirtilmemis', 'dogrulanamadi', 'bos', 'empty', 'not available', 'mevcut degil']);
const SONUCSUZ = /\b(bulunamadi|bulunmadi|bulunamamistir|sonuc yok|kayit yok|not found|no results?|no contacts?)\b/;
const bosMu = (s) => { const n = norm(s); return (n ? BOS.has(n) : !/[\p{L}\p{N}]/u.test(s)) || (n.length < 120 && SONUCSUZ.test(n)); };

// ================= E-posta =================

const YEREL = /[\p{L}\p{N}.!'*+_~-]/u;
const ALAN_KR = /[\p{L}\p{N}.*-]/u;

/** "ad [at] firma [dot] com" yazımını düzeltir. */
const gizlemeCoz = (s) => s
  .replace(/\s{0,3}[[({]\s{0,3}(?:at|et|kuyruklu ?a)\s{0,3}[\])}]\s{0,3}/gi, '@')
  .replace(/\s{0,3}[[({]\s{0,3}(?:dot|nokta|punto)\s{0,3}[\])}]\s{0,3}/gi, '.');

/** Metindeki "x@y" parçaları: [{ deger, bas, son }]. Her '@' için en çok 64 + 190 karakter okunur. */
function epostaTara(metin) {
  const sonuc = [];
  let i = metin.indexOf('@');
  let onceki = 0;
  while (i >= 0 && sonuc.length < 5000) {
    let a = i;
    while (a > onceki && i - a < 64 && YEREL.test(metin[a - 1])) a--;
    let b = i + 1;
    while (b < metin.length && b - i < 190 && ALAN_KR.test(metin[b])) b++;
    while (a < i && /[.'*_!-]/.test(metin[a]) && !/^\*+@/.test(metin.slice(a, i + 1))) a++;
    while (b > i + 1 && /[.*-]/.test(metin[b - 1])) b--;
    if (a < i && b > i + 1) {
      sonuc.push({ deger: metin.slice(a, b).toLowerCase(), bas: a, son: b });
      onceki = b;
    }
    i = metin.indexOf('@', Math.max(b, i + 1));
  }
  return sonuc;
}

const yuzdeCoz = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/** mailto: adresinin alıcı kısmı; konu ve gövde atılır. */
const mailtoCoz = (href) => yuzdeCoz(href.replace(/^\s*mailto:/i, '').split('?')[0]);

/** Cloudflare'in gizlediği e-posta: ilk bayt anahtar, kalanı onunla XOR'lanmış metin. */
function cfCoz(hex) {
  if (!/^(?:[0-9a-f]{2}){4,250}$/i.test(hex || '')) return '';
  const k = parseInt(hex.slice(0, 2), 16);
  let s = '';
  for (let i = 2; i < hex.length; i += 2) s += `%${(parseInt(hex.slice(i, i + 2), 16) ^ k).toString(16).padStart(2, '0')}`;
  const c = yuzdeCoz(s);
  return c.includes('@') ? c : '';
}

/** Bir e-posta alanındaki adresler. Adres yoksa ama metin varsa geçersiz sayılmak üzere metnin kendisi döner. */
function epostaAlani(ham) {
  let s = duz(ham).normalize('NFKC');
  if (/^mailto:/i.test(s)) s = mailtoCoz(s);
  s = gizlemeCoz(s).replace(/\s{0,3}@\s{0,3}/g, '@');
  if (!s.includes('@')) {
    const m = /^([\w.+-]{1,64}) (?:at|et) ([\w-]{1,63}(?: ?(?:dot|nokta|\.) ?[\w-]{1,63}){1,5})$/i.exec(s);
    if (m) s = `${m[1]}@${m[2].replace(/ ?(?:dot|nokta|\.) ?/gi, '.')}`;
  }
  // Tek parça adres olduğu gibi alınır; içindeki alışılmadık karakter sessizce kesilip başka adrese dönüşmesin.
  const tek = s.replace(/^[<("'[`]+|[>)"'\].,;:`]+$/g, '');
  if (/^[^\s@<>(),;:"\\]{1,100}@[^\s@<>(),;:"\\]{1,190}$/.test(tek)) return [tek.toLowerCase()];
  const bulunan = [...new Set(epostaTara(s).map((x) => x.deger))];
  if (bulunan.length) return bulunan;
  s = duz(etiketsiz(s));
  return s && !bosMu(s) ? [s.slice(0, SINIR.eposta).toLowerCase()] : [];
}

/** Adres sorunluysa Türkçe nedeni, değilse ''. */
export function epostaSorunu(e) {
  if (!e.includes('@')) return 'E-posta geçersiz: @ işareti yok.';
  if (e.length > SINIR.eposta) return `E-posta ${SINIR.eposta} karakterden uzun.`;
  if (e.includes('*')) return 'E-posta gizlenmiş (yıldızlı). Tam adresi yaz.';
  const [yerel, alan, fazla] = e.split('@');
  if (fazla !== undefined || !yerel || !alan) return 'E-posta geçersiz.';
  if (/[^\x21-\x7e]/.test(e)) return 'E-postada boşluk, Türkçe harf ya da özel karakter var.';
  if (!/^[a-z0-9!#$%&'+/=?^_`{|}~.-]+$/i.test(yerel) || /^\.|\.\.|\.$/.test(yerel)) return 'E-posta geçersiz: @ işaretinden öncesi hatalı.';
  const parca = alan.split('.');
  if (parca.length < 2) return 'E-posta geçersiz: alan adı eksik (örnek: firma.com).';
  if (parca.some((p) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(p)) || !/^(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/i.test(parca[parca.length - 1])) {
    return 'E-posta geçersiz: alan adı hatalı.';
  }
  return '';
}

/** Kullanıcının elle yazdığı adresi de aynı kurallarla düzeltir. */
export const epostaDuzelt = (v) => epostaAlani(v)[0] || '';

// ================= LinkedIn, telefon, kaynak =================

/** Yalnızca https linkedin.com adresi; değilse ''. */
export function linkedinDuzelt(v) {
  let s = duz(v);
  if (!s || s.length > 1000) return '';
  if (/^(?:[\w-]{1,20}\.)?linkedin\.com\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return '';
    if (!/^(?:[a-z0-9-]+\.)?linkedin\.com$/.test(u.hostname) || u.pathname.length < 2) return '';
    const temiz = `https://${u.hostname}${u.pathname}`;
    return temiz.length <= SINIR.linkedin ? temiz : '';
  } catch { return ''; }
}

const LINKEDIN = /(?:^|[^\w-])((?:https?:\/\/)?(?:[a-z0-9-]{1,20}\.)?linkedin\.com\/[^\s<>"'|,;)\]\u0001]{1,400})/i;
const linkedinBul = (s) => { const m = LINKEDIN.exec(s); return m ? m[1] : ''; };
const ADRES = /(?:https?:\/\/|www\.)[^\s<>"'|\u0001]{1,600}/gi;
const TELEFON = /(?:\+|\(|\b0|\b[1-9])\d[\d ().\/-]{5,22}\d/;
const rakam = (s) => s.replace(/\D/g, '').length;

/** Serbest metindeki telefon. Tarih ve sıra numarası karışmasın diye + ya da 0 ile başlaması beklenir. */
function telefonBul(s) {
  const m = TELEFON.exec(s);
  if (!m || rakam(m[0]) < 8 || rakam(m[0]) > 15 || /^\d{1,2}[./-]\d{1,2}[./-]\d{4}/.test(m[0])) return '';
  return /^[+(0]/.test(m[0]) ? m[0].trim() : '';
}

function kaynakDuzelt(v) {
  const s = duz(etiketsiz(v));
  const bulunan = KAYNAKLAR.filter((k) => new RegExp(`\\b${k}\\b`, 'i').test(s));
  return bulunan.length ? bulunan.join(', ') : s;
}

// ================= Başlık eşleme =================

const TAM_BASLIK = {
  adSoyad: ['ad soyad', 'adi soyadi', 'ad soyadi', 'isim', 'isim soyisim', 'isim soyad', 'adi', 'ad', 'name', 'full name', 'fullname', 'kisi', 'kisi adi', 'yetkili', 'yetkili kisi', 'ilgili kisi', 'contact', 'contact name', 'contact person', 'person', 'employee', 'calisan', 'first name', 'firstname', 'ad ve soyad', 'name surname'],
  soyad: ['soyad', 'soyadi', 'soyisim', 'surname', 'last name', 'lastname', 'family name'],
  eposta: ['e posta', 'eposta', 'email', 'e mail', 'mail', 'posta', 'e posta adresi', 'eposta adresi', 'mail adresi', 'email address', 'e mail address', 'work email', 'is e postasi', 'kurumsal e posta'],
  gorev: ['gorev', 'gorevi', 'unvan', 'unvani', 'gorev unvan', 'unvan gorev', 'pozisyon', 'pozisyonu', 'rol', 'rolu', 'role', 'title', 'job title', 'position', 'role title', 'meslek', 'designation'],
  kaynak: ['kaynak', 'source', 'veri kaynagi', 'data source', 'arac', 'tool', 'provider', 'saglayici'],
  telefon: ['telefon', 'tel', 'phone', 'telefon numarasi', 'phone number', 'mobile', 'mobile phone', 'gsm', 'cep', 'cep telefonu', 'telefon no', 'direct phone', 'work phone', 'is telefonu'],
  linkedin: ['linkedin', 'linkedin url', 'linkedin profili', 'linkedin profile', 'linkedin adresi', 'linkedin linki', 'linkedin baglantisi', 'linkedin link', 'profil', 'profile', 'profile url'],
};
const BASLIK = new Map(Object.entries(TAM_BASLIK).flatMap(([alan, l]) => l.map((b) => [b, alan])));
const ILGISIZ = /\b(sirket|firma|kurum|company|organization|domain|alan adi|durum\w*|status|skor|score|guven|confidence|dogrula\w*|verif\w*|tarih|date|sayi\w*|count)\b/;
const DIGER_BASLIK = new Set(['no', 'sira', 'sira no', 'id', 'not', 'notlar', 'notes', 'note', 'web', 'website', 'web sitesi', 'departman', 'department', 'sehir', 'city', 'konum', 'location', 'aciklama']);

function baslikAlani(metin) {
  const n = norm(metin);
  if (!n || n.length > 45) return '';
  if (BASLIK.has(n)) return BASLIK.get(n);
  if (ILGISIZ.test(n)) return '';
  const kelime = n.split(' ');
  if (kelime.length > 4) return '';
  if (kelime.includes('linkedin')) return 'linkedin';
  if (kelime.some((k) => k === 'email' || k === 'eposta' || k === 'mail') || n.includes('e posta')) return 'eposta';
  if (kelime.some((k) => k === 'telefon' || k === 'phone')) return 'telefon';
  if (kelime.some((k) => k === 'unvan' || k === 'unvani' || k === 'pozisyon' || k === 'title')) return 'gorev';
  return '';
}
const baslikMi = (metin) => !!baslikAlani(metin) || DIGER_BASLIK.has(norm(metin)) || (norm(metin).length <= 30 && ILGISIZ.test(norm(metin)));

/** Hücreler başlık satırıysa sütun → alan eşlemesi, değilse null. */
function baslikSatiri(hucreler, hepsiTh) {
  const dolu = hucreler.filter((h) => duz(h));
  if (!dolu.length || hucreler.some((h) => h.includes('@'))) return null;
  const esleme = hucreler.map(baslikAlani);
  const adet = esleme.filter(Boolean).length;
  if (!(adet >= 2 || (adet === 1 && (hepsiTh || hucreler.length === 1)))) return null;
  // "Ali Mail" gibi bir kişi satırı başlık sanılmasın: hücrelerin çoğu başlık olmalı.
  if (dolu.filter(baslikMi).length * 2 <= dolu.length) return null;
  const kullanilan = new Set();
  return esleme.map((a) => { if (!a || kullanilan.has(a)) return ''; kullanilan.add(a); return a; });
}

// ================= Ad ve unvan sezgisi =================

const UNVAN = /\b(mudur\w*|uzman\w*|sef|sefi|direktor\w*|koordinator\w*|yonetici\w*|sorumlu\w*|baskan\w*|muhendis\w*|asistan\w*|temsilci\w*|danisman\w*|ortagi?|kurucu\w*|lider\w*|manager|director|head|lead|leader|specialist|officer|engineer|coordinator|president|founder|partner|assistant|executive|consultant|analyst|representative|buyer|supervisor|recruiter|ceo|cto|cfo|coo|cmo|chro|hr|vp|satin alma|insan kaynaklari|pazarlama|kurumsal iletisim|marketing|sales|purchasing|procurement|human resources|public relations)\b/;
const unvanGibi = (s) => UNVAN.test(norm(s));
const BAGLAC = /^(?:de|da|van|von|der|bin|el|al|di|la|ibn)$/;
const AD_DEGIL = /\b(iste|asagida|kisi\w*|liste\w*|tablo\w*|sonuc\w*|bulunan|toplam|email|mail|telefon|iletisim|contacts?|results?|here|sirket\w*|firma\w*|holding|sanayi|a s|ltd|kurumsal|merhaba|the|and|ve|ile|icin)\b/;

/** Serbest metinde kişi adı: 2-5 kelime, her biri büyük harfle başlar, unvan ya da genel kelime içermez. */
function adGibi(s) {
  if (s.length < 4 || s.length > 60 || unvanGibi(s) || AD_DEGIL.test(norm(s)) || baslikMi(s)) return false;
  const k = s.split(' ');
  if (k.length < 2 || k.length > 5) return false;
  return k.every((w) => BAGLAC.test(w) || (/^\p{Lu}[\p{L}\p{M}.'’-]*$/u.test(w)));
}
const kisaMetin = (s) => s.length <= 100 && !/[.:!?]$/.test(s) && /\p{L}{2}/u.test(s) && s.split(' ').length <= 12;

const SUPHE = /\b(tahmini|tahminen|guess\w*|estimated|inferred|unverified|kaliptan|formatindan|turetil\w*|varsayi\w*|dogrulanma(?:di|mis|yan)|dogrulanama\w*|teyit edilme\w*|not verified|not confirmed|unconfirmed)\b/;
/** Görev adında da geçebilen sözcükler; unvan içeren hücrede aranmaz ("Talep Tahmin Uzmanı"). */
const SUPHE_ZAYIF = /\b(tahmin|tahmin edil\w*|muhtemel\w*|olasi|kalip|pattern|extrapolated|predicted|likely|catch all|risky)\b/;
const supheliMi = (s) => {
  const t = String(s == null ? '' : s).slice(0, 2000);
  const m = norm(epostaTara(t).reduceRight((x, e) => x.slice(0, e.bas) + x.slice(e.son), t));
  return SUPHE.test(m) || (SUPHE_ZAYIF.test(m) && !UNVAN.test(m));
};

// ================= Satır → kişi =================

const adTemizle = (s) => {
  let t = etiketsiz(s).replace(ADRES, ' ');
  const link = linkedinBul(t);
  if (link) t = t.replace(link, ' ');
  for (const e of epostaTara(t).reverse()) t = t.slice(0, e.bas) + t.slice(e.son);
  return duz(t.replaceAll(AYRAC, '')).replace(/^[\s"'(<,;:–—-]+|[\s"')>,;:–—-]+$/g, '');
};

/** Ham alanlardan kişi kayıtları; e-posta alanında birden çok adres varsa her biri ayrı satır olur. */
function kisiYap(h) {
  const linkHam = duz(h.linkedin);
  const linkedin = linkedinDuzelt(/\s/.test(linkHam) ? linkedinBul(linkHam) : linkHam);
  const temel = {
    // "Full Name" sütunu soyadı zaten içeriyorsa yinelenmez.
    adSoyad: adTemizle([h.adSoyad, h.soyad && !` ${norm(h.adSoyad || '')}`.endsWith(` ${norm(h.soyad)}`) && h.soyad].filter(Boolean).join(' ')),
    gorev: duz(etiketsiz(h.gorev).replaceAll(AYRAC, '')),
    kaynak: kaynakDuzelt(h.kaynak),
    telefon: duz(etiketsiz(h.telefon)).replace(/^(?:tel|phone|telefon)\s?:\s?/i, ''),
    linkedin,
    supheli: supheliMi(h.eposta) || !!h.supheli,
    linkedinAtildi: !!linkHam && !linkedin && !bosMu(linkHam),
  };
  for (const a of ['adSoyad', 'gorev', 'kaynak', 'telefon']) if (bosMu(temel[a])) temel[a] = '';
  if (!/\d/.test(temel.telefon)) temel.telefon = '';
  // Şablondaki örnek satır ya da yinelenen başlık: dolu değerlerin hepsi başlık adıdır.
  const dolu = [h.adSoyad, h.eposta, h.gorev, h.kaynak, h.telefon, h.linkedin].map(duz).filter(Boolean);
  if (dolu.length && dolu.every(baslikMi)) return [];
  const adresler = epostaAlani(h.eposta);
  return (adresler.length ? adresler : ['']).map((eposta) => ({ ...temel, eposta }))
    .filter((k) => k.adSoyad || k.eposta || k.telefon || k.linkedin);
}

/** Başlığı bilinmeyen parçalardan alan sezer. kati: düz metinde yalnızca ad biçimindeki parça ad sayılır. */
function sezgi(hucreler, kati = false) {
  const h = { adSoyad: '', eposta: '', gorev: '', kaynak: '', telefon: '', linkedin: '', supheli: false };
  const metinler = [];
  for (const ham of hucreler.flatMap((x) => x.split('\n'))) {
    const s = duz(gizlemeCoz(ham));
    if (s && supheliMi(s)) h.supheli = true; // "Doğrulanamadı" boş değer sayılır ama adres için uyarıdır
    if (!s || bosMu(s)) continue;
    const adresler = epostaTara(s);
    if (adresler.length && !h.eposta) h.eposta = adresler.map((x) => x.deger).join(' ');
    if (!h.linkedin) h.linkedin = linkedinBul(s);
    let kalan = adTemizle(s);
    const tel = telefonBul(kalan);
    if (tel) { if (!h.telefon) h.telefon = tel; kalan = duz(kalan.replace(tel, ' ')); }
    if (!/\p{L}{2}/u.test(kalan) || adresler.length > 1) continue;
    if (/^(?:clay|lusha|apollo)(?:\.io)?$/i.test(kalan)) { if (!h.kaynak) h.kaynak = kalan; continue; }
    if (baslikMi(kalan) || (adresler.length && /^(?:mail|e-?posta|gönder|yaz|send|email)\b/i.test(kalan))) continue;
    metinler.push(kalan);
  }
  let ad = metinler.findIndex((m) => adGibi(m));
  if (ad < 0 && !kati) ad = metinler.findIndex((m) => !unvanGibi(m) && m.length <= 60);
  if (ad >= 0) {
    h.adSoyad = metinler[ad];
    const kalan = metinler.filter((_, i) => i !== ad);
    h.gorev = kalan.find(unvanGibi) || kalan.find(kisaMetin) || '';
  } else if (metinler.length) h.gorev = metinler.find(unvanGibi) || '';
  return h;
}

/**
 * Izgara (HTML, Markdown, sekmeli ya da CSV tablo) → kişiler.
 * satirlar: [{ hucreler: string[], th: bool, veri: data-* alanları | null }]
 */
function tabloOku(satirlar) {
  const kisiler = [];
  let esleme = null;
  let baslikVar = false;
  const dikey = !satirlar.slice(0, 6).some((s) => baslikSatiri(s.hucreler, s.th)) && dikeyMi(satirlar);
  if (dikey) return { kisiler: dikeyOku(satirlar), baslikVar: true };

  for (const s of satirlar) {
    if (!s.veri) {
      const b = baslikSatiri(s.hucreler, s.th);
      if (b) { esleme = b; baslikVar = true; continue; }
      if (s.th && !s.hucreler.some((h) => h.includes('@'))) continue; // tablo başlığı ya da ara başlık
    }
    const dolu = s.hucreler.filter((h) => duz(h));
    if (!dolu.length && !s.veri) continue;
    let h = {};
    if (esleme) {
      esleme.forEach((alan, i) => { if (alan) h[alan] = s.hucreler[i] || ''; });
      if (dolu.length === 1 && !s.veri && !dolu[0].includes('@')) continue; // "Toplam 3 kişi" gibi birleşik satır
      // "Kişi" sütununda ad ve unvan alt alta yazılmış olabilir.
      const adSatirlari = (h.adSoyad || '').split('\n').map((x) => x.trim()).filter(Boolean);
      if (adSatirlari.length > 1 && !esleme.includes('gorev') && unvanGibi(adSatirlari[1])) {
        h.adSoyad = adSatirlari[0];
        h.gorev = adSatirlari[1];
      }
      const eslesmeyen = s.hucreler.filter((_, i) => !esleme[i]);
      const ek = sezgi(eslesmeyen);
      if (!epostaVar(h.eposta)) {
        const tumu = gizlemeCoz(s.hucreler.filter((_, i) => esleme[i] !== 'eposta').join('\n'));
        const bul = epostaTara(tumu).map((x) => x.deger).join(' ');
        if (bul) h.eposta = bul;
      }
      if (!duz(h.linkedin)) h.linkedin = linkedinBul(s.hucreler.join('\n'));
      if (!esleme.includes('telefon')) h.telefon = ek.telefon;
      if (!esleme.includes('kaynak')) h.kaynak = ek.kaynak;
      if (!esleme.includes('adSoyad') && !esleme.includes('soyad')) h.adSoyad = ek.adSoyad;
      if (!esleme.includes('gorev') && !h.gorev) h.gorev = unvanGibi(ek.gorev) ? ek.gorev : '';
      h.supheli = ek.supheli;
    } else {
      h = sezgi(s.hucreler);
      if (!s.veri && !h.eposta && !h.telefon && !h.linkedin) continue;
    }
    // Nitelik bilerek boş bırakıldıysa hücreden sezilen değer onun yerine geçmez.
    if (s.veri && !esleme) for (const a of ALANLAR) if (a !== 'eposta' && s.veri[a] !== undefined) h[a] = '';
    if (s.veri) h = { ...h, ...Object.fromEntries(Object.entries(s.veri).filter(([a, v]) => duz(v) && !(a === 'eposta' && !epostaVar(v) && epostaVar(h.eposta)))) };
    kisiler.push(...kisiYap(h));
  }
  return { kisiler, baslikVar };
}
const epostaVar = (v) => epostaAlani(v).some((e) => e.includes('@'));

/** Her satırı "Alan | Değer" olan tablo. */
const dikeyMi = (satirlar) => {
  const iki = satirlar.filter((s) => s.hucreler.length === 2 && !s.veri);
  return iki.length === satirlar.length && iki.filter((s) => baslikAlani(s.hucreler[0])).length >= 2;
};
function dikeyOku(satirlar) {
  const kayitlar = [];
  let h = {};
  for (const { hucreler: [b, v] } of satirlar) {
    const alan = baslikAlani(b);
    if (!alan) continue;
    if (alan in h) { kayitlar.push(h); h = {}; }
    h[alan] = v;
  }
  kayitlar.push(h);
  return kayitlar.flatMap(kisiYap);
}

// ================= HTML =================

const ATLA = new Set(['script', 'style', 'template', 'noscript', 'iframe', 'object', 'embed', 'svg', 'math', 'head', 'title', 'textarea', 'select', 'noembed', 'noframes', 'xmp', 'canvas', 'audio', 'video']);
const BLOK = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'br', 'caption', 'dd', 'div', 'dl', 'dt', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'tfoot', 'thead', 'tr', 'ul']);
const EN_DERIN = 600;

/** Düğümün görünen metni. Gizli e-posta ve LinkedIn bağlantıları metne eklenir. */
function metinTopla(dugum, parcalar = [], derin = 0) {
  if (dugum.nodeType === 3) { parcalar.push(dugum.data.replace(/\s+/g, ' ')); return parcalar; }
  if (dugum.nodeType !== 1 && dugum.nodeType !== 9) return parcalar;
  const ad = dugum.localName;
  if (ATLA.has(ad) || derin > EN_DERIN) return parcalar;
  const cf = dugum.getAttribute && cfCoz(dugum.getAttribute('data-cfemail'));
  if (cf) { parcalar.push(` ${cf} `); return parcalar; }
  const blok = BLOK.has(ad);
  if (blok) parcalar.push('\n');
  else if (ad === 'td' || ad === 'th') parcalar.push('\t');
  for (let c = dugum.firstChild; c; c = c.nextSibling) metinTopla(c, parcalar, derin + 1);
  if (ad === 'a') {
    const href = (dugum.getAttribute('href') || '').slice(0, 2000).trim();
    if (/^mailto:/i.test(href)) {
      const adres = mailtoCoz(href);
      if (!dugum.textContent.toLowerCase().includes(adres.toLowerCase())) parcalar.push(` ${adres} `);
    } else if (/^[^#]{0,200}\/cdn-cgi\/l\/email-protection#/.test(href)) {
      if (!dugum.querySelector('[data-cfemail]')) parcalar.push(` ${cfCoz(href.split('#')[1])} `);
    } else if (LINKEDIN.test(href)) parcalar.push(` ${href} `);
  }
  if (blok) parcalar.push('\n');
  return parcalar;
}
const metinAl = (dugum) => metinTopla(dugum).join('');

const VERI_ADLARI = {
  adSoyad: ['data-name', 'data-fullname', 'data-full-name', 'data-ad', 'data-adsoyad', 'data-ad-soyad'],
  eposta: ['data-email', 'data-mail', 'data-e-mail', 'data-eposta', 'data-e-posta'],
  gorev: ['data-role', 'data-job-title', 'data-gorev', 'data-unvan'],
  kaynak: ['data-source', 'data-kaynak'],
  telefon: ['data-phone', 'data-tel', 'data-telefon'],
  linkedin: ['data-linkedin'],
};
const VERI_SECICI = [...VERI_ADLARI.adSoyad, ...VERI_ADLARI.eposta].map((a) => `[${a}]`).join(',');
const TUM_VERI_SECICI = Object.values(VERI_ADLARI).flat().map((a) => `[${a}]`).join(',');

function veriOku(dugum, h = {}) {
  for (const [alan, adlar] of Object.entries(VERI_ADLARI)) {
    for (const ad of adlar) {
      const v = dugum.getAttribute(ad);
      if (v != null && !(h[alan] || '').trim()) h[alan] = v;
    }
  }
  return h;
}
const atlananda = (dugum) => !!dugum.closest('svg,math,noscript,textarea,select');

/** Tablolar ve data-* nitelikli öğeler. */
function yapiOku(belge) {
  const kisiler = [];
  let baslikVar = false;

  for (const tablo of belge.querySelectorAll('table')) {
    if (atlananda(tablo)) continue;
    const satirlar = [];
    for (const tr of tablo.rows) {
      if (tr.querySelector('table')) continue; // yerleşim satırı; içteki tablo ayrıca okunur
      const hucreler = [];
      let hepsiTh = tr.cells.length > 0;
      for (const c of tr.cells) {
        if (c.localName !== 'th') hepsiTh = false;
        if (hucreler.length >= 60) break;
        hucreler.push(metinAl(c).trim());
        for (let i = 1; i < Math.min(c.colSpan, 20); i++) hucreler.push('');
      }
      const veri = {};
      if (tr.matches(VERI_SECICI) || tr.querySelector(VERI_SECICI)) {
        veriOku(tr, veri);
        for (const n of tr.querySelectorAll(TUM_VERI_SECICI)) veriOku(n, veri);
      }
      satirlar.push({ hucreler, th: hepsiTh, veri: Object.keys(veri).length ? veri : null });
    }
    if (!satirlar.length) continue;
    const s = tabloOku(satirlar);
    for (const k of s.kisiler) kisiler.push(k);
    baslikVar = baslikVar || s.baslikVar;
  }

  const gruplar = new Map();
  for (const n of belge.querySelectorAll(VERI_SECICI)) {
    if (n.closest('tr') || atlananda(n)) continue;
    const h = veriOku(n);
    const kendisi = h.adSoyad !== undefined && (h.eposta !== undefined || h.telefon !== undefined || h.linkedin !== undefined);
    const kap = kendisi ? n : (n.parentElement && n.parentElement.closest('li,article,section,div,p,dl')) || n;
    if (gruplar.has(kap)) continue;
    const veri = veriOku(kap);
    if (!kendisi) for (const x of kap.querySelectorAll(TUM_VERI_SECICI)) veriOku(x, veri);
    gruplar.set(kap, veri);
  }
  for (const veri of gruplar.values()) {
    if (veri.eposta === undefined && veri.telefon === undefined && veri.linkedin === undefined && veri.gorev === undefined) continue;
    for (const k of kisiYap(veri)) kisiler.push(k);
  }
  return { kisiler, baslikVar };
}

/**
 * Tablo dışı HTML: tek kişiye ait en büyük kapsayıcıları (li, div kartı, p) ayrı ayrı okur.
 * Dönüş her düğüm için { epostalar: en çok 2, metin }; bulunan kişiler `kisiler`e eklenir.
 */
function kartOku(kok, kisiler) {
  const say = (dugum, derin) => {
    if (dugum.nodeType === 3) {
      const metin = dugum.data;
      return { dugum, adres: metin.includes('@') ? new Set(epostaTara(metin).slice(0, 2).map((x) => x.deger)) : new Set() };
    }
    if (dugum.nodeType !== 1 || ATLA.has(dugum.localName) || derin > EN_DERIN) return { dugum, adres: new Set() };
    const cocuklar = [];
    const adres = new Set();
    const ekle = (l) => { for (const e of l) if (adres.size < 3) adres.add(e); };
    for (let c = dugum.firstChild; c; c = c.nextSibling) {
      const s = say(c, derin + 1);
      if (s.adres.size) { cocuklar.push(s); ekle(s.adres); }
    }
    if (dugum.localName === 'a' || dugum.hasAttribute('data-cfemail')) ekle(epostaTara(metinAl(dugum)).slice(0, 2).map((x) => x.deger));
    return { dugum, adres, cocuklar };
  };
  const cikar = (s) => {
    if (!s.adres.size) return;
    const oge = s.dugum.nodeType === 1;
    if (oge && s.adres.size > 1 && s.cocuklar.length) {
      const ayri = s.cocuklar.every((c) => c.dugum.nodeType === 1 && BLOK.has(c.dugum.localName)
        && (c.adres.size > 1 || c.dugum.localName === 'li' || metinOku(metinAl(c.dugum)).some((k) => k.adSoyad)));
      if (ayri) { s.cocuklar.forEach(cikar); return; }
    }
    for (const k of metinOku(metinAl(s.dugum))) kisiler.push(k);
  };
  cikar(say(kok, 0));
  // E-postası olmayan ama LinkedIn'i olan liste öğeleri
  for (const li of kok.querySelectorAll('li')) {
    if (atlananda(li) || li.querySelector('li,table')) continue;
    const metin = metinAl(li);
    if (metin.includes('@') || !LINKEDIN.test(metin)) continue;
    const h = sezgi(parcala(metin), true);
    if (h.adSoyad) kisiler.push(...kisiYap(h));
  }
}

// ================= Düz metin, Markdown, CSV =================

const parcala = (s) => s.split(/\s[-–—]+\s|[|\t\n;,•·()<>\u0001]|:\s/).map(duz).filter(Boolean);
const madde = (s) => s.replace(/^\s*#{1,6}\s+/, '').replace(/^[\s\u0001*]*(?:[-*+•▪◦‣–—]+|\d{1,3}[.)])\s+/, '').replace(/^#{1,6}\s+/, '');

/** Ayraçlı satırı hücrelere böler; tırnak içindeki ayraç korunur. */
function ayracliBol(satir, ayrac) {
  const hucreler = [];
  let h = '';
  let tirnak = false;
  for (const c of satir) {
    if (c === '"' && ayrac !== '|') tirnak = !tirnak;
    else if (c === ayrac && !tirnak) { hucreler.push(h); h = ''; } else h += c;
  }
  hucreler.push(h);
  if (ayrac === '|') {
    if (!hucreler[0].trim()) hucreler.shift();
    if (hucreler.length && !hucreler[hucreler.length - 1].trim()) hucreler.pop();
  }
  return hucreler.map((x) => x.trim());
}

const cizgiMi = (s) => /^[\s|:+=-]{3,}$/.test(s) && s.includes('-');

/** Metindeki ayraçlı tabloyu bulur; tablo yoksa null. */
function metinTablosu(satirlar) {
  for (const ayrac of ['|', '\t', ';', ',']) {
    const adaylar = [];
    let baslikli = false;
    for (const s of satirlar) {
      if (!s.includes(ayrac) || cizgiMi(s)) continue;
      const hucreler = ayracliBol(s, ayrac);
      if (hucreler.length < 2) continue;
      const b = baslikSatiri(hucreler, false);
      if (b) baslikli = true;
      // Virgül ve noktalı virgül düz cümlede de geçer; tablo sayılması için önce başlık satırı gerekir.
      if (ayrac !== '|' && ayrac !== '\t' && !baslikli) continue;
      adaylar.push({ hucreler, th: false, veri: null });
    }
    if (baslikli ? adaylar.length : adaylar.filter((a) => a.hucreler.length >= 3 || ayrac === '\t').length >= 2) return tabloOku(adaylar);
  }
  return null;
}

/** "E-posta: x" biçimindeki etiketli satır → [alan, değer]. */
function etiketliSatir(s) {
  const i = s.search(/[:：]/);
  if (i < 1 || i > 40) return null;
  const alan = /[,|]|\s[-–—]\s/.test(s.slice(0, i)) ? '' : baslikAlani(s.slice(0, i));
  return alan ? [alan, s.slice(i + 1).trim()] : null;
}

function metinOku(ham) {
  const metin = gizlemeCoz(ham)
    .replace(/\[([^[\]\n]{0,300})\]\(([^()\s]{1,600})\)/g, (_, a, b) => { // Markdown bağlantısı
      const adres = /^mailto:/i.test(b) ? mailtoCoz(b) : b;
      return a.toLowerCase().includes(adres.toLowerCase()) ? a : `${a} ${adres}`;
    })
    .replace(/mailto:([^\s?<>"']{1,300})(?:\?[^\s<>"']{0,1000})?/gi, (_, a) => ` ${yuzdeCoz(a)} `)
    .replace(/\*\*|__|`/g, AYRAC);
  const satirlar = metin.split(/\r\n?|\n/).slice(0, 50000);
  const tablo = metinTablosu(satirlar.map((s) => s.replaceAll(AYRAC, '')));
  if (tablo && (tablo.kisiler.length || tablo.baslikVar)) return tablo.kisiler;

  const kisiler = [];
  let kayit = null; // { etiket: {}, parca: [], eposta: [] }
  let ara = false; // son satırdan sonra boşluk geçti mi
  const yeni = () => ({ etiket: {}, parca: [], eposta: [], supheli: false });
  const bitir = () => {
    if (kayit && (kayit.eposta.length || kayit.etiket.eposta || (kayit.etiket.adSoyad && (kayit.etiket.telefon || kayit.etiket.linkedin)))) {
      const s = sezgi(kayit.parca, true);
      kisiler.push(...kisiYap({ ...s, ...kayit.etiket, eposta: kayit.etiket.eposta || kayit.eposta.join(' '), supheli: kayit.supheli || s.supheli }));
    }
    kayit = null;
  };
  const doluMu = () => kayit && (kayit.eposta.length > 0 || !!kayit.etiket.eposta);

  for (const ham1 of satirlar) {
    const yeniMadde = madde(ham1) !== ham1;
    const s = madde(ham1).trim();
    if (!s.replaceAll(AYRAC, '').trim() || cizgiMi(s)) { ara = true; continue; }
    const sade = duz(s.replaceAll(AYRAC, ''));
    // "E-posta: x, Telefon: y" aynı satırda olabilir.
    const etiketli = etiketliSatir(sade) ? sade.split(/\s?[,;|·]\s?(?=[\p{L}\p{N}/ -]{2,25}:)/u).map(etiketliSatir) : [];
    if (etiketli.length) {
      for (const [alan, deger] of etiketli.filter(Boolean)) {
        if (kayit && (alan in kayit.etiket || (alan === 'adSoyad' && doluMu()) || (alan === 'eposta' && kayit.eposta.length))) bitir();
        kayit = kayit || yeni();
        kayit.etiket[alan] = deger;
      }
      ara = false;
      continue;
    }
    const adresler = epostaTara(s).filter((x) => /[.*]/.test(x.deger.split('@')[1]));
    if (adresler.length) {
      if (doluMu() || (kayit && ara && yeniMadde)) bitir();
      // Satırın kendi adı varsa önceki başlık (ör. şirket adı) bu kişiye ait değildir.
      if (kayit && !Object.keys(kayit.etiket).length && parcala(s.slice(0, adresler[0].bas)).some(adGibi)) kayit = null;
      // Satırda birden çok adres varsa her adresin önündeki metin o kişiye aittir.
      let bas = 0;
      adresler.forEach((x, i) => {
        if (i > 0) bitir();
        kayit = kayit || yeni();
        const son = i === adresler.length - 1 ? s.length : x.son;
        kayit.parca.push(...parcala(s.slice(bas, x.bas)), ...parcala(s.slice(x.son, son)));
        kayit.eposta.push(x.deger);
        if (supheliMi(s)) kayit.supheli = true;
        bas = x.son;
      });
    } else {
      const parcalar = parcala(s);
      const adVar = parcalar.some(adGibi);
      if (doluMu()) {
        // Adresten sonraki satır: yeni bir ad başlıyorsa yeni kişi, değilse aynı kişinin ek bilgisi.
        const eksik = !sezgi(kayit.parca, true).adSoyad && !kayit.etiket.adSoyad;
        if (adVar && !(eksik && !ara)) bitir();
        else if (ara && !telefonBul(sade) && !LINKEDIN.test(sade)) bitir();
      } else if (kayit && adVar && !Object.keys(kayit.etiket).length && (ara || kayit.parca.some(adGibi))) kayit = null;
      if (/:$/.test(sade) || sade.length > 200) { ara = false; continue; } // giriş cümlesi
      kayit = kayit || yeni();
      kayit.parca.push(...parcalar);
      if (kayit.parca.length > 60) kayit = null;
    }
    ara = false;
  }
  bitir();
  return kisiler;
}

// ================= Birleştirme ve denetim =================

/** Kayıt kuralı (docs/SOZLESME.md 1.9): e-posta ya da ad + telefon/LinkedIn. Sorun yoksa '' döner. */
export function kisiSorunu(k) {
  if (k.eposta) return epostaSorunu(k.eposta);
  if (!k.adSoyad) return 'Ad ve e-posta boş.';
  return k.telefon || k.linkedin ? '' : 'E-posta yok. E-posta, telefon ya da LinkedIn ekle.';
}

function toparla(ham, uyarilar) {
  const epostali = new Map();
  const adli = new Map();
  const liste = [];
  let birlesen = 0;
  let kirpilan = 0;
  let linkAtilan = 0;
  for (const k of ham) {
    if (k.linkedinAtildi) linkAtilan++;
    for (const a of ['adSoyad', 'gorev', 'kaynak', 'telefon']) {
      if (k[a].length > SINIR[a]) { k[a] = k[a].slice(0, SINIR[a]).replace(/[\ud800-\udbff]$/, '').trim(); kirpilan++; }
    }
    const ad = norm(k.adSoyad) || k.adSoyad.toLowerCase();
    const eski = k.eposta ? epostali.get(k.eposta) : ad && adli.get(ad);
    if (eski) {
      for (const a of ALANLAR) if (!eski[a] && k[a]) eski[a] = k[a];
      eski.supheli = eski.supheli || k.supheli;
      birlesen++;
      continue;
    }
    if (k.eposta) epostali.set(k.eposta, k);
    if (ad && !adli.has(ad)) adli.set(ad, k);
    liste.push(k);
  }
  if (birlesen) uyarilar.push(`Yanıtta yinelenen ${birlesen} satır birleştirildi.`);
  if (kirpilan) uyarilar.push(`${kirpilan} alan izin verilenden uzundu, kısaltıldı.`);
  if (linkAtilan) uyarilar.push(`${linkAtilan} LinkedIn bağlantısı linkedin.com adresi olmadığı için alınmadı.`);
  if (liste.length > EN_COK_KISI) {
    uyarilar.push(`Yanıtta ${liste.length} kişi var. İlk ${EN_COK_KISI} kişi alındı; kalanları kaydettikten sonra ayrıca yapıştır.`);
    liste.length = EN_COK_KISI;
  }
  return liste.map((k) => {
    const kisi = Object.fromEntries(ALANLAR.map((a) => [a, k[a] || '']));
    return { ...kisi, neden: kisiSorunu(kisi), supheli: !!k.supheli };
  });
}

// ================= Giriş =================

const HTML_ETIKETI = /<\/?(?:html|body|table|thead|tbody|tr|td|th|ul|ol|li|dl|dt|dd|div|section|article|p|span|a|br|h[1-6]|pre|script|img|svg|iframe|template|style)(?=[\s>/])/i;
// Kapanmayan biçim etiketleri ayrıştırıcıda her blokta yeniden açılır ve belgeyi büyütür; yalnızca yerleri işaretlenir.
const BICIM_ETIKETI = /<\/?(?:b|i|u|s|em|strong|small|big|font|code|tt|strike|nobr|mark)(?:\s[^<>]{0,300})?>/gi;

/** ``` bloklarının içi; blok yoksa ''. */
function kodBlogu(metin) {
  const parca = metin.split('```');
  if (parca.length < 2) return '';
  return parca.filter((_, i) => i % 2 === 1)
    .map((p) => p.replace(/^[a-z]{0,12}[ \t]*(?:\r?\n|$)/i, '').replace(/^(?:html|xml)(?=\s*<)/i, ''))
    .join('\n');
}

// <body> ile başlamak, baştaki <noscript> gibi öğelerin içeriğinin görünür metne karışmasını önler.
const belgeYap = (html) => new DOMParser().parseFromString(`<body>${html}`, 'text/html');

/**
 * Binlerce kapanmamış öğe tarayıcının ayrıştırıcısını dakikalarca meşgul edebilir; gerçek yanıtlarda derinlik 30'u geçmez.
 * Kapanış etiketi yazılmayabilen ve içeriksiz öğeler sayılmaz.
 */
const SAYILMAZ = new Set(['li', 'p', 'td', 'th', 'tr', 'tbody', 'thead', 'tfoot', 'dt', 'dd', 'option', 'a', 'br', 'hr', 'img', 'input', 'meta', 'link', 'col', 'wbr', 'area', 'base', 'embed', 'source', 'track', 'param', 'html', 'body', 'head']);
function cokDerin(html) {
  const acik = new Map();
  let derinlik = 0;
  for (const m of html.matchAll(/<(\/?)([a-z][a-z0-9-]{0,30})/gi)) {
    const ad = m[2].toLowerCase();
    if (SAYILMAZ.has(ad)) continue;
    const n = acik.get(ad) || 0;
    if (!m[1]) { acik.set(ad, n + 1); if (++derinlik > 300) return true; } else if (n) { acik.set(ad, n - 1); derinlik--; }
  }
  return false;
}

/** Word ya da sohbet kopyasında nitelik tırnakları “kıvrık” olabilir. */
const tirnakDuzelt = (html) => html.replace(/<[a-z][^<>]*>/gi, (e) => (/[“”„]/.test(e) ? e.replace(/=\s*[“”„]([^“”„"]*)[“”„]/g, '="$1"') : e));

function oku(ham, derin) {
  let html = tirnakDuzelt(ham).replace(/<([^\s<>"'=/]{1,64}@[^\s<>"'=/]{1,190})>/g, ' $1 ') // "Ad Soyad <ad@firma.com>"
    .replace(BICIM_ETIKETI, (e) => (/\sdata-/i.test(e) ? e : AYRAC));
  if (!HTML_ETIKETI.test(html)) {
    const metin = html.includes('&') ? belgeYap(html.replace(/</g, '&lt;')).body.textContent : html;
    if (derin < 3 && metin !== html && (HTML_ETIKETI.test(metin) || /&(?:amp;)?lt;/.test(metin))) return oku(metin, derin + 1); // &lt;table&gt;
    const tablo = metinTablosu(metin.replace(/\*\*|[`\u0001]/g, '').split(/\r\n?|\n/).slice(0, 50000));
    return { kisiler: metinOku(metin), bosTablo: !!tablo && tablo.baslikVar && !tablo.kisiler.length, metin };
  }
  // <table> olmadan yapıştırılan <tr> satırlarını ayrıştırıcı atar.
  const tr = html.search(/<tr[\s>]/i);
  const tablo = html.search(/<table[\s>]/i);
  if (tr >= 0 && (tablo < 0 || tablo > tr)) html = `${html.slice(0, tr)}<table>${html.slice(tr)}`;

  if (cokDerin(html)) return { kisiler: [], bosTablo: false, cokDerin: true, metin: '' };
  const belge = belgeYap(html);
  const yapi = yapiOku(belge);
  const metin = metinAl(belge.body);
  if (yapi.kisiler.length) return { kisiler: yapi.kisiler, bosTablo: false, metin };
  if (derin < 3 && HTML_ETIKETI.test(metin)) return oku(metin, derin + 1); // <pre>&lt;table&gt;…
  if (yapi.baslikVar) return { kisiler: [], bosTablo: true, metin };
  const kisiler = [];
  kartOku(belge.body, kisiler);
  return { kisiler, bosTablo: false, metin };
}

export function ayristir(hamMetin) {
  const ham = String(hamMetin == null ? '' : hamMetin);
  const uyarilar = [];
  if (!ham.trim()) return { kisiler: [], uyarilar };
  if (ham.length > EN_COK_KARAKTER) {
    return { kisiler: [], uyarilar: ['Metin çok uzun (1 milyon karakterin üstünde). Yalnızca tabloyu ya da daha kısa bir bölümü yapıştır.'] };
  }
  const kod = kodBlogu(ham);
  let sonuc = kod.trim() ? oku(kod, 0) : null;
  if (!sonuc || (!sonuc.kisiler.length && !sonuc.bosTablo && !sonuc.cokDerin)) sonuc = oku(ham.replaceAll('```', '\n'), 0);

  if (sonuc.cokDerin) return { kisiler: [], uyarilar: ['Yapıştırılan HTML bozuk: çok sayıda etiket kapanmamış. Yapay zekadan yalnızca tabloyu yeniden iste.'] };

  const kisiler = toparla(sonuc.kisiler, uyarilar);
  // Tablo dışında (ör. açıklama cümlesinde) geçen adresler eklenmez ama gizlenmez de.
  const alinan = new Set(sonuc.kisiler.map((k) => k.eposta));
  const disarida = [...new Set(epostaTara(ham.includes('```') ? ham : sonuc.metin).map((x) => x.deger))]
    .filter((e) => !alinan.has(e) && !epostaSorunu(e));
  if (disarida.length && (sonuc.bosTablo || kisiler.length)) {
    uyarilar.push(`Tablonun dışında geçen ${disarida.length} e-posta listeye eklenmedi: ${disarida.slice(0, 3).join(', ')}${disarida.length > 3 ? '…' : ''}`);
  }
  if (!kisiler.length && /^\s*[[{]/.test(kod.trim() || ham)) uyarilar.unshift('Yanıt JSON biçiminde. Yapay zekadan aynı kişileri HTML tablo olarak iste.');
  if (sonuc.bosTablo) uyarilar.unshift('Tablo boş: yapay zeka doğrulanmış kişi bulamamış.');
  return { kisiler, uyarilar };
}
