/**
 * İTÜ Randıman Ana Takım Portalı: merkezi sunucu (Google Apps Script, V8).
 *
 * Kurulum README.md'dedir. Davranışın bağlayıcı tanımı docs/SOZLESME.md'dir.
 * Elle çalıştırılacak fonksiyonlar: setup(), tetikleyiciKur(), gunlukHatirlatma().
 *
 * Bu dosya herkese açık bir repoda durur. Üye ve finans dosyasının kimliği, imza anahtarı ve
 * OneSignal REST anahtarı buraya YAZILMAZ; yalnızca Proje Ayarları > Komut Dosyası Özellikleri'nde tutulur.
 */

// ===================================================================================
// 1. Sabitler
// ===================================================================================

const SAAT_DILIMI = 'Europe/Istanbul';
const OTURUM_GUN = 30;
const KILIT_BEKLEME_MS = 20000;
const GIRIS_DENEME = 5;
const GIRIS_PENCERE_SN = 900;
const TEKRAR_SN = 600;
const SECENEK_SN = 600;
const EN_BUYUK_GOVDE = 1000000;
const ONESIGNAL_UCU = 'https://api.onesignal.com/notifications';

const TUM_TAKIM = 'Tüm Takım';
const YONETIM = 'Yönetim Kurulu';
/** Görev ekipleri. Elektronik & Yazılım departmandır ama İş Takip'te ekibi yoktur; js/core/teams.js EKIPLER ile aynı kalmalı. */
const EKIP_ADLARI = ['Şasi ve Kompozit', 'Taşıt Dinamiği', 'Güç Aktarım', 'Organizasyon', YONETIM, TUM_TAKIM];
const MEKANIK_EKIPLER = EKIP_ADLARI.slice(0, 3);
const DEPARTMANLAR = ['Mekanik', 'Elektronik & Yazılım', 'Organizasyon', 'YK'];
const ROLLER = ['Üye', 'Kaptan', 'YK'];

const GOREV_DURUMLARI = ['Beklemede', 'Yapılıyor', 'Sorun Yaşandı', 'Tamamlandı', 'İptal'];
const ONCELIKLER = ['Acil', 'Yüksek', 'Orta', 'Düşük'];
const KISI_DURUMLARI = ['Mail Atılmadı', 'Mail Atıldı', 'Yanıt Bekleniyor', 'Olumlu', 'Olumsuz'];
const KASALAR = ['Nakit', 'Maden Vakfı'];
const HAREKET_TURLERI = ['Gelir', 'Harcama', 'Transfer'];
const FIS_DURUMLARI = ['Fişli', 'Fişsiz'];
const SORUN_SUSTURMA_DK = 30;
const HATIRLATMA_FARKLARI = [1, -1]; // 1 gün kala sorumluya, 1 gün geçince kaptana
const KATILIM_EN_COK_DK = 16 * 60;
const KATILIM_EN_COK_KISI = 100;

/** `id` yalnızca takımın zaten bildiği üç dosyada yazılıdır; diğerleri Script Property'den okunur. */
const DOSYALAR = {
  fikir: { ad: 'Fikir Havuzu dosyası', id: '1kyseBEuLI3OXshclKqT-wZ5Xcb-_0IIcP86AC2T8MJA' },
  atolye: { ad: 'Atölye İhtiyaç dosyası', id: '1a_8D3wXsIZ1qp4dDSxPFtJMCNTY5N6Mq3ID2ZRj1cng' },
  sponsor: { ad: 'Sponsor listesi dosyası', id: '19iSR-H1-pmBy93JZtO6AytGsCfd40bIhh3Hg5nJTslw' },
  uyeler: { ad: 'Üyeler dosyası', ozellik: 'UYELER_SHEET_ID', yeniAd: 'Randıman Üyeler (ÖZEL - paylaşma)' },
  portal: { ad: 'Portal dosyası', ozellik: 'PORTAL_SHEET_ID', yeniAd: 'Randıman Portal (İşler ve Bildirimler)' },
  finans: { ad: 'Finans dosyası', ozellik: 'FINANS_SHEET_ID', yeniAd: 'Randıman Finans (yalnızca YK)' },
};

/**
 * Sekmeler sütun KONUMUYLA okunur; `alanlar` sırası Sheet'teki sütun sırasıdır.
 *   zaman / tarih : sunucunun ürettiği ya da doğruladığı tarih sütunları (metin koruması eklenmez)
 *   saat          : "HH:mm" sütunları; elle girilmiş saat hücresi de metne çevrilir
 *   ham           : biçimi doğrulanmış, korumasız yazılan sütunlar
 *   para          : hücrede TL, bellekte kuruş
 *   secim         : açılır liste sütunları ve Sheet'te liste yoksa geçerli değerler
 *   kimlik        : ID sütunu olmayan sekmelerde satırı tanıtan metin
 */
const SEKMELER = {
  fikir: {
    dosya: 'fikir', ad: 'Fikir Havuzu', zaman: ['tarih'],
    alanlar: ['tarih', 'oneren', 'baslik', 'format', 'kategori', 'detay', 'link', 'materyal', 'durum'],
    secim: {
      format: ['Reels', 'Post', 'Carousel', 'Story', 'LinkedIn'],
      kategori: ['Atölye', 'Trend / Akım', 'Teknik / Ar-Ge', 'Ekip Kültürü', 'Yarışma', 'Sponsorluk'],
      durum: ['Fikir', 'Planlandı', 'Çekildi', 'Paylaşıldı', 'İptal'],
    },
    kimlik: (v) => 'F-' + sha256Hex_([v.tarih, v.oneren, v.baslik].join('|')).slice(0, 10), ayrac: '-',
  },
  ihtiyac: {
    dosya: 'atolye', ad: 'İhtiyaçlar', tarih: ['tarih'],
    alanlar: ['tarih', 'ihtiyac', 'ekip', 'onem', 'aciklama', 'link', 'kisi', 'durum'],
    secim: {
      ekip: ['Şasi', 'Taşıt Dinamiği', 'Güç Aktarım', 'Elektronik & Yazılım', 'Organizasyon', 'Genel Atölye'],
      onem: ['Acil', 'Yüksek', 'Orta', 'Düşük'],
      durum: ['Bekliyor', 'Onaylandı', 'Sipariş Verildi', 'Alındı', 'Reddedildi'],
    },
    kimlik: (v) => 'I-' + sha256Hex_([v.tarih, v.kisi, v.ihtiyac].join('|')).slice(0, 10), ayrac: '-',
  },
  sponsor: {
    dosya: 'sponsor', ad: 'Firma Listesi', tarih: ['tarih'],
    alanlar: ['firma', 'sektor', 'web', 'faaliyet', 'urun', 'baglanti', 'destek', 'kisi', 'unvan', 'eposta', 'telefon', 'kaynak',
      'iletisimKaynak', 'tarih', 'arastiran', 'durum', 'oncelik', 'notlar'],
    secim: {
      sektor: ['Otomotiv ve Otomotiv Yan Sanayi', 'Elektronik ve Yarı İletken', 'Makine ve İmalat', 'Havacılık ve Savunma',
        'Yazılım ve Teknoloji', 'Enerji ve Batarya', 'Lojistik ve Hizmet', 'Genel Sanayi'],
      durum: ['İletişime Geçilmedi', 'İletişime Geçildi', 'Yanıt Bekleniyor', 'Olumlu', 'Olumsuz'],
      oncelik: ['Yüksek', 'Orta', 'Düşük'],
    },
    kimlik: (v) => sirketIdUret(v.firma), ayrac: '--',
  },
  kisiler: {
    dosya: 'sponsor', ad: 'Sirket_Kisileri', tarih: ['tarih'], zaman: ['sonGuncelleme'],
    alanlar: ['id', 'sirketId', 'sirket', 'adSoyad', 'eposta', 'gorev', 'kaynak', 'telefon', 'linkedin', 'durum', 'not', 'ekleyen', 'tarih', 'sonGuncelleme'],
    basliklar: ['ID', 'Sirket_ID', 'Sirket', 'Ad_Soyad', 'E_posta', 'Gorev', 'Kaynak', 'Telefon', 'LinkedIn', 'Iletisim_Durumu', 'Not', 'Ekleyen', 'Tarih', 'Son_Guncelleme'],
  },
  uyeler: {
    dosya: 'uyeler', ad: 'Uyeler',
    alanlar: ['nickname', 'sifre', 'adSoyad', 'anaDepartman', 'altDepartman', 'rol', 'aktif'],
    basliklar: ['Nickname', 'Sifre', 'Ad_Soyad', 'Ana_Departman', 'Alt_Departman', 'Rol', 'Aktif'],
    acilir: { anaDepartman: DEPARTMANLAR, altDepartman: MEKANIK_EKIPLER, rol: ROLLER, aktif: ['Evet', 'Hayır'] },
  },
  isler: {
    dosya: 'portal', ad: 'Isler', tarih: ['sonTarih', 'bitisTarihi', 'baslangic'], zaman: ['sonGuncelleme'], ham: ['puanlama'],
    alanlar: ['id', 'ekip', 'gorev', 'aciklama', 'sorumlular', 'atayan', 'sonTarih', 'durum', 'bitisTarihi', 'oncelik', 'not', 'puanlama',
      'denetleyen', 'geriBildirim', 'sonGuncelleme', 'baslangic'],
    basliklar: ['ID', 'Ekip', 'Görev', 'Açıklama', 'Sorumlular', 'Atayan', 'Son_Tarih', 'Durum', 'Bitiş_Tarihi', 'Öncelik', 'Not', 'Puanlama',
      'Denetleyen', 'Geri_Bildirim', 'Son_Güncelleme', 'Başlangıç_Tarihi'],
  },
  bildirimler: {
    dosya: 'portal', ad: 'Bildirimler', zaman: ['tarih'],
    alanlar: ['id', 'tarih', 'tur', 'baslik', 'mesaj', 'hedefTur', 'hedef', 'baglanti', 'olusturan'],
    basliklar: ['ID', 'Tarih', 'Tur', 'Baslik', 'Mesaj', 'Hedef_Tur', 'Hedef', 'Baglanti', 'Olusturan'],
  },
  katilim: {
    dosya: 'portal', ad: 'Katilim', tarih: ['tarih'], zaman: ['kayitZamani'], saat: ['giris', 'cikis'],
    alanlar: ['id', 'nickname', 'kisi', 'ekip', 'tarih', 'giris', 'cikis', 'not', 'ekleyen', 'kayitZamani'],
    basliklar: ['ID', 'Nickname', 'Kisi', 'Ekip', 'Tarih', 'Giris', 'Cikis', 'Not', 'Ekleyen', 'Kayit_Zamani'],
  },
  finans: {
    dosya: 'finans', ad: 'Finans', tarih: ['tarih'], zaman: ['kayitZamani', 'iptalZamani'], para: ['tutar'],
    alanlar: ['id', 'tarih', 'tur', 'kaynakKasa', 'hedefKasa', 'tutar', 'fisDurumu', 'kategori', 'aciklama', 'yapan', 'fisLinki', 'ekleyen',
      'kayitZamani', 'durum', 'iptalEden', 'iptalZamani', 'iptalNedeni'],
    basliklar: ['ID', 'Tarih', 'Tur', 'Kaynak_Kasa', 'Hedef_Kasa', 'Tutar', 'Fis_Durumu', 'Kategori', 'Aciklama', 'Yapan', 'Fis_Linki', 'Ekleyen',
      'Kayit_Zamani', 'Durum', 'Iptal_Eden', 'Iptal_Zamani', 'Iptal_Nedeni'],
  },
};

/**
 * Tek yetki noktası. Burada olmayan aksiyon UNKNOWN_ACTION döner.
 *   yetki : 'acik' (oturumsuz) | 'uye' | 'orgYk' | 'gorevAcan' | 'yoneten' | 'yk'; veri okunmadan önce denetlenir
 *   yaz   : true ise script kilidi altında çalışır
 *   tekrar: true ise istekId ile yinelenen istek ilk yanıtı alır
 */
const AKSIYONLAR = {
  'auth.login': { yetki: 'acik', fn: girisYap_ },
  'auth.me': { yetki: 'uye', fn: (d, u) => ({ kullanici: kullaniciCikti_(u) }) },
  'bootstrap': { yetki: 'uye', fn: acilis_ },
  'notifications.list': { yetki: 'uye', fn: bildirimListe_ },
  'toplu': { yetki: 'uye', fn: topluOku_ },

  'ideas.list': { yetki: 'uye', fn: fikirListe_ },
  'ideas.create': { yetki: 'uye', yaz: true, tekrar: true, fn: fikirEkle_ },
  'ideas.update': { yetki: 'orgYk', yaz: true, fn: fikirGuncelle_ },

  'ideas.delete': { yetki: 'uye', yaz: true, fn: fikirSil_ },

  'needs.list': { yetki: 'uye', fn: ihtiyacListe_ },
  'needs.create': { yetki: 'uye', yaz: true, tekrar: true, fn: ihtiyacEkle_ },
  'needs.update': { yetki: 'yk', yaz: true, fn: ihtiyacGuncelle_ },

  'needs.delete': { yetki: 'uye', yaz: true, fn: ihtiyacSil_ },

  'sponsors.list': { yetki: 'uye', fn: sponsorListe_ },
  'sponsors.create': { yetki: 'uye', yaz: true, tekrar: true, fn: sponsorEkle_ },
  'sponsors.update': { yetki: 'orgYk', yaz: true, fn: sponsorGuncelle_ },

  'sponsors.delete': { yetki: 'uye', yaz: true, fn: sponsorSil_ },

  'tasks.list': { yetki: 'uye', fn: gorevListe_ },
  'tasks.create': { yetki: 'gorevAcan', yaz: true, tekrar: true, fn: gorevEkle_ },
  'tasks.update': { yetki: 'uye', yaz: true, fn: gorevGuncelle_ },

  'tasks.delete': { yetki: 'gorevAcan', yaz: true, fn: gorevSil_ },

  'attendance.mine': { yetki: 'uye', fn: katilimBenim_ },
  'attendance.day': { yetki: 'yoneten', fn: katilimGunu_ },
  'attendance.save': { yetki: 'yoneten', yaz: true, fn: katilimKaydet_ },
  'attendance.summary': { yetki: 'yoneten', fn: katilimToplam_ },
  'attendance.person': { yetki: 'yoneten', fn: katilimKisi_ },

  'mailFinder.company': { yetki: 'orgYk', fn: sirketGetir_ },
  'mailFinder.save': { yetki: 'orgYk', yaz: true, tekrar: true, fn: kisileriKaydet_ },
  'mailFinder.updateContact': { yetki: 'orgYk', yaz: true, fn: kisiGuncelle_ },

  'mailFinder.bulkStatus': { yetki: 'orgYk', yaz: true, fn: kisiTopluDurum_ },

  'mailFinder.deleteContact': { yetki: 'orgYk', yaz: true, fn: kisiSil_ },

  'finance.summary': { yetki: 'yk', fn: () => ({ ozet: finansOzet_(), sheetUrl: 'https://docs.google.com/spreadsheets/d/' + dosyaId_('finans') + '/edit' }) },
  'finance.list': { yetki: 'yk', fn: finansListe_ },
  'finance.create': { yetki: 'yk', yaz: true, tekrar: true, fn: finansEkle_ },
  'finance.void': { yetki: 'yk', yaz: true, fn: finansIptal_ },
  'finance.delete': { yetki: 'yk', yaz: true, fn: finansSil_ },
};

// ===================================================================================
// 2. Giriş noktaları ve istek akışı
// ===================================================================================

/** Kullanıcıya olduğu gibi gösterilebilen hata. */
class ApiHata_ extends Error {
  constructor(kod, mesaj, ek) {
    super(mesaj);
    this.zarf = Object.assign({ code: kod, message: mesaj }, ek);
  }
}

/** Bir çalıştırma boyunca açılan dosyalar ve okunan tablolar; her girişte sıfırlanır. */
let ISTEK = null;
function istekBaslat_() { ISTEK = { ozellik: null, dosya: {}, tablo: {}, secenek: {} }; }

function doGet() {
  return jsonCikti_({ ok: true, data: { servis: 'randiman-portal' } });
}

function doPost(e) {
  istekBaslat_();
  let aksiyonAdi = '?';
  try {
    const govde = govdeOku_(e);
    if (!Object.prototype.hasOwnProperty.call(AKSIYONLAR, govde.action)) throw new ApiHata_('UNKNOWN_ACTION', 'Bilinmeyen işlem.');
    aksiyonAdi = govde.action;
    return jsonCikti_({ ok: true, data: aksiyonCalistir_(aksiyonAdi, govde) });
  } catch (err) {
    if (err instanceof ApiHata_) return jsonCikti_({ ok: false, error: err.zarf });
    // Ayrıntı yalnızca proje sahibinin gördüğü yürütme günlüğüne gider; istek gövdesi yazılmaz.
    console.error('[' + aksiyonAdi + '] ' + (err && err.stack ? err.stack : err));
    return jsonCikti_({ ok: false, error: { code: 'SERVER', message: 'Beklenmeyen bir hata oluştu. Biraz sonra tekrar dene.' } });
  }
}

function jsonCikti_(nesne) {
  return ContentService.createTextOutput(JSON.stringify(nesne)).setMimeType(ContentService.MimeType.JSON);
}

function govdeOku_(e) {
  const metin = e && e.postData && typeof e.postData.contents === 'string' ? e.postData.contents : '';
  let g = null;
  if (metin && metin.length <= EN_BUYUK_GOVDE) { try { g = JSON.parse(metin); } catch (err) { g = null; } }
  if (!nesneMi_(g) || typeof g.action !== 'string') throw new ApiHata_('BAD_REQUEST', 'İstek okunamadı.');
  return { action: g.action, token: typeof g.token === 'string' ? g.token : '', data: nesneMi_(g.data) ? g.data : {} };
}

function aksiyonCalistir_(ad, govde) {
  const tanim = AKSIYONLAR[ad];
  const d = govde.data;
  if (tanim.yetki === 'acik') return tanim.fn(d);

  const u = oturumDogrula_(govde.token);
  yetkiDenetle_(tanim.yetki, u);
  if (!tanim.yaz) return tanim.fn(d, u);

  const istekAnahtari = tanim.tekrar ? istekAnahtari_(d, u, ad) : '';
  const sonuc = kilitle_(() => {
    const eski = istekAnahtari && onbellekOku_(istekAnahtari);
    if (eski) return { veri: eski };
    const veri = tanim.fn(d, u);
    // Kilit dışında yapılacak iş (push) yanıta yazılmaz, ayrı taşınır.
    const sonra = ISTEK.sonra || null;
    SpreadsheetApp.flush();
    if (istekAnahtari) onbellekYaz_(istekAnahtari, veri);
    return { veri: veri, sonra: sonra };
  });
  if (sonuc.sonra) {
    sonuc.sonra(sonuc.veri);
    if (istekAnahtari) onbellekYaz_(istekAnahtari, sonuc.veri);
  }
  return sonuc.veri;
}

/**
 * Birden çok okuma aksiyonunu tek yürütmede çalıştırır; oturum ve dosyalar bir kez okunur.
 * Her parça kendi yetkisinden geçer, birinin hatası diğerlerini bozmaz. Yazan ve oturumsuz aksiyonlar kabul edilmez.
 */
function topluOku_(d, u) {
  const l = d.istekler;
  if (!Array.isArray(l) || !l.length || l.length > 8) throw new ApiHata_('BAD_REQUEST', 'İstek okunamadı.');
  return { sonuclar: l.map((x) => {
    const ad = nesneMi_(x) && typeof x.action === 'string' ? x.action : '';
    const tanim = Object.prototype.hasOwnProperty.call(AKSIYONLAR, ad) ? AKSIYONLAR[ad] : null;
    try {
      if (!tanim || tanim.yaz || tanim.yetki === 'acik' || ad === 'toplu') throw new ApiHata_('UNKNOWN_ACTION', 'Bilinmeyen işlem.');
      yetkiDenetle_(tanim.yetki, u);
      return { ok: true, data: tanim.fn(nesneMi_(x.data) ? x.data : {}, u) };
    } catch (err) {
      if (err instanceof ApiHata_) return { ok: false, error: err.zarf };
      console.error('[toplu:' + ad + '] ' + (err && err.stack ? err.stack : err));
      return { ok: false, error: { code: 'SERVER', message: 'Beklenmeyen bir hata oluştu. Biraz sonra tekrar dene.' } };
    }
  }) };
}

function yetkiDenetle_(yetki, u) {
  const izinli = yetki === 'uye'
    || (yetki === 'orgYk' && orgYkMi_(u))
    || (yetki === 'yk' && u.rol === 'YK')
    || (yetki === 'yoneten' && (u.rol === 'YK' || u.rol === 'Kaptan'))
    || (yetki === 'gorevAcan' && gorevKapsami_(u).length > 0);
  if (!izinli) throw new ApiHata_('FORBIDDEN', 'Bu işlem için yetkin yok.');
}

function kilitle_(fn) {
  const kilit = LockService.getScriptLock();
  if (!kilit.tryLock(KILIT_BEKLEME_MS)) throw new ApiHata_('BUSY', 'Sunucu şu anda yoğun. Birkaç saniye sonra tekrar dene.');
  try { return fn(); } finally { kilit.releaseLock(); }
}

// ---------- istekId ile tekrar koruması ----------

function istekAnahtari_(d, u, aksiyon) {
  const id = hamDeger_(d, 'istekId');
  if (id == null || id === '') return '';
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(id)) gecersiz_('istekId', 'İstek kimliği geçersiz.');
  return 'istek:' + sha256Hex_([normMetin(u.nickname), aksiyon, id].join('\n'));
}

/** CacheService değeri 100 KB ile sınırlı olduğu için uzun yanıtlar parçalanır. */
function onbellekYaz_(anahtar, veri) {
  const s = JSON.stringify(veri);
  const parca = {};
  let n = 0;
  for (let i = 0; i < s.length; i += 30000) parca[anahtar + ':' + (n++)] = s.slice(i, i + 30000);
  parca[anahtar] = String(n);
  try { CacheService.getScriptCache().putAll(parca, TEKRAR_SN); } catch (err) { console.warn('Tekrar koruması yazılamadı: ' + err.message); }
}
function onbellekOku_(anahtar) {
  const c = CacheService.getScriptCache();
  const n = Number(c.get(anahtar)) || 0;
  if (!n) return null;
  let s = '';
  for (let i = 0; i < n; i++) {
    const p = c.get(anahtar + ':' + i);
    if (p == null) return null;
    s += p;
  }
  return JSON.parse(s);
}

// ===================================================================================
// 3. Oturum ve yetki
// ===================================================================================

function girisYap_(d) {
  const nickname = metinAl_(d, 'nickname', 'Nickname', { zorunlu: true, enCok: 60 });
  const sifre = metinDegeri_(d, 'sifre', 'Şifre').trim();
  if (!sifre) gecersiz_('sifre', 'Şifre zorunlu.');
  if (sifre.length > 100) gecersiz_('sifre', 'Şifre en fazla 100 karakter olabilir.');
  const gizli = tokenAnahtari_();

  // Deneme, şifreye bakılmadan önce kilit altında sayılır; paralel istekler sınırı aşamaz.
  // Gerçek üyenin sayacı Script Properties'te durur: önbellek rastgele adlarla doldurulup kilit düşürülemez.
  const u = uyeBul_(nickname);
  const depo = girisDeposu_(!!u);
  const anahtar = 'giris:' + sha256Hex_(normMetin(nickname)).slice(0, 32);
  kilitle_(() => girisDenemesiSay_(depo, anahtar));

  const uygun = esitSabit_(sifreIzi_('giris', sifre, gizli), sifreIzi_('giris', u ? u.sifre : '', gizli));
  if (!u || !u.sifre || !uygun || !u.aktif) throw new ApiHata_('INVALID_CREDENTIALS', 'Nickname veya şifre hatalı.');
  depo.sil(anahtar);

  const simdi = Math.floor(Date.now() / 1000);
  const bitis = simdi + OTURUM_GUN * 86400;
  return {
    token: tokenUret_({ n: u.nickname, p: sifreIzi_(u.nickname, u.sifre, gizli), t: simdi, e: bitis }, gizli),
    gecerlilik: tarihYaz_(new Date(bitis * 1000)),
    kullanici: kullaniciCikti_(u),
  };
}

function girisDeposu_(uyeMi) {
  if (uyeMi) {
    const p = PropertiesService.getScriptProperties();
    return { oku: (a) => p.getProperty(a), yaz: (a, v) => p.setProperty(a, v), sil: (a) => p.deleteProperty(a) };
  }
  const c = CacheService.getScriptCache();
  return { oku: (a) => c.get(a), yaz: (a, v) => c.put(a, v, GIRIS_PENCERE_SN), sil: (a) => c.remove(a) };
}

function girisDenemesiSay_(depo, anahtar) {
  const simdi = Math.floor(Date.now() / 1000);
  let k = null;
  try { k = JSON.parse(depo.oku(anahtar) || 'null'); } catch (err) { k = null; }
  if (!k || !Array.isArray(k.l)) k = { l: [], k: 0 };
  if (k.k > simdi) throw new ApiHata_('RATE_LIMITED', 'Çok fazla hatalı deneme. ' + Math.ceil((k.k - simdi) / 60) + ' dakika sonra tekrar dene.', { detay: { bekleSn: k.k - simdi } });
  k.l = k.l.filter((t) => t > simdi - GIRIS_PENCERE_SN && !k.k);
  k.k = 0;
  k.l.push(simdi);
  if (k.l.length >= GIRIS_DENEME) k.k = simdi + GIRIS_PENCERE_SN;
  depo.yaz(anahtar, JSON.stringify(k));
}

function tokenAnahtari_() {
  const s = ozellik_('TOKEN_SECRET');
  if (s.length < 32) throw yapilandirmaHatasi_('TOKEN_SECRET eksik ya da çok kısa; setup() çalıştırılmalı.');
  return s;
}

function tokenUret_(govde, gizli) {
  const g = b64url_(Utilities.base64EncodeWebSafe(JSON.stringify(govde), Utilities.Charset.UTF_8));
  return g + '.' + imza_(g, gizli);
}
const b64url_ = (s) => s.replace(/=+$/, '');
const imza_ = (g, gizli) => b64url_(Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(g, gizli, Utilities.Charset.UTF_8)));

/** Şifrenin geri çevrilemeyen izi; şifre değişince eski oturumlar düşer. */
function sifreIzi_(nickname, sifre, gizli) {
  return hex_(Utilities.computeHmacSha256Signature(nickname + '\n' + sifre, gizli, Utilities.Charset.UTF_8)).slice(0, 16);
}

/** Token'ı ve Uyeler satırını her istekte yeniden doğrular. Hangi adımın düştüğü istemciye söylenmez. */
function oturumDogrula_(token) {
  const dustu = () => new ApiHata_('AUTH_REQUIRED', 'Oturumun geçersiz ya da süresi dolmuş. Tekrar giriş yap.');
  if (token.length > 2000 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw dustu();
  const gizli = tokenAnahtari_();
  const parca = token.split('.');
  if (!esitSabit_(parca[1], imza_(parca[0], gizli))) throw dustu();

  let t = null;
  try {
    const dolgulu = parca[0] + '==='.slice((parca[0].length + 3) % 4);
    t = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(dolgulu)).getDataAsString('UTF-8'));
  } catch (err) { t = null; }
  if (!nesneMi_(t) || typeof t.n !== 'string' || typeof t.p !== 'string' || typeof t.e !== 'number' || t.e * 1000 <= Date.now()) throw dustu();

  const u = uyeBul_(t.n);
  if (!u || !u.aktif || !u.sifre || !esitSabit_(t.p, sifreIzi_(u.nickname, u.sifre, gizli))) throw dustu();
  return u;
}

/** Süresi, ilk farkın yerine göre değişmeyen karşılaştırma. */
function esitSabit_(a, b) {
  let fark = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) fark |= a.charCodeAt(i) ^ (b.length ? b.charCodeAt(i % b.length) : 0);
  return fark === 0;
}

// ---------- Üyeler ----------

const ADSIZ = 'Adsız üye'; // Ad_Soyad boşsa giriş adı ortak tablolara yazılmasın

/** Önbelleğe alınmaz: pasifleştirme ve şifre değişikliği bir sonraki istekte geçerlidir. */
function uyeler_() {
  if (!ISTEK.uyeler) {
    ISTEK.uyeler = tabloOku_('uyeler').kayitlar.map((k) => k.veri).filter((v) => normMetin(v.nickname)).map((v) => ({
      nickname: v.nickname, sifre: v.sifre, adSoyad: v.adSoyad || ADSIZ,
      anaDepartman: v.anaDepartman, altDepartman: v.altDepartman,
      rol: ROLLER.indexOf(v.rol) >= 0 ? v.rol : 'Üye',
      aktif: ['true', 'evet', 'e', '1', 'x', 'aktif'].indexOf(normMetin(v.aktif)) >= 0,
    }));
  }
  return ISTEK.uyeler;
}
function uyeBul_(nickname) {
  const n = normMetin(nickname);
  return n ? uyeler_().find((u) => normMetin(u.nickname) === n) || null : null;
}

function kullaniciCikti_(u) {
  return { nickname: u.nickname, adSoyad: u.adSoyad, anaDepartman: u.anaDepartman, altDepartman: u.altDepartman, rol: u.rol, ekipler: gorunurEkipler_(u) };
}

const orgYkMi_ = (u) => u.rol === 'YK' || u.anaDepartman === 'Organizasyon';

function gorunurEkipler_(u) {
  if (u.rol === 'YK') return EKIP_ADLARI.slice();
  let e = [];
  if (u.anaDepartman === 'Mekanik') {
    if (MEKANIK_EKIPLER.indexOf(u.altDepartman) >= 0) e = [u.altDepartman];
    else if (!u.altDepartman && u.rol === 'Kaptan') e = MEKANIK_EKIPLER.slice();
  } else if (DEPARTMANLAR.indexOf(u.anaDepartman) >= 0) e = [asilEkip_(u)].filter((x) => EKIP_ADLARI.indexOf(x) >= 0);
  return e.concat(TUM_TAKIM);
}
/** Kullanıcının görev açabildiği ve tam düzenleyebildiği ekipler. */
function gorevKapsami_(u) {
  if (u.rol === 'YK') return EKIP_ADLARI.slice();
  return u.rol === 'Kaptan' ? gorunurEkipler_(u).filter((e) => e !== TUM_TAKIM) : [];
}
function asilEkip_(u) {
  if (u.anaDepartman === 'Mekanik') return u.altDepartman || 'Mekanik';
  return u.anaDepartman === 'YK' ? YONETIM : u.anaDepartman;
}

function acilis_(d, u) {
  const kapsam = gorevKapsami_(u);
  const mekanikMi = kapsam.some((e) => MEKANIK_EKIPLER.indexOf(e) >= 0);
  const kisiler = kapsam.length
    ? uyeler_().filter((x) => x.aktif && x.adSoyad !== ADSIZ).map((x) => ({ adSoyad: x.adSoyad, ekip: asilEkip_(x) }))
      .filter((x) => u.rol === 'YK' || kapsam.indexOf(x.ekip) >= 0 || (x.ekip === 'Mekanik' && mekanikMi))
    : [];
  const secenekler = {};
  for (const ad of ['fikir', 'ihtiyac', 'sponsor']) {
    try { secenekler[ad] = secenekOku_(ad); } catch (err) {
      console.warn(SEKMELER[ad].ad + ' seçenekleri okunamadı, varsayılanlar kullanıldı: ' + err.message);
      secenekler[ad] = SEKMELER[ad].secim;
    }
  }
  const yanit = { kullanici: kullaniciCikti_(u), bugun: bugun_(), kisiler: kisiler, secenekler: secenekler };
  // Adres herkese açık repoda durmaz; yalnızca YK ve kaptanlara gider. Klasörün kendi Drive izni ayrıca geçerlidir.
  if (u.rol === 'YK' || u.rol === 'Kaptan') yanit.ykDrive = ozellik_('YK_DRIVE_URL');
  return yanit;
}

// ===================================================================================
// 4. Dosya, tablo ve hücre
// ===================================================================================

function ozellik_(ad) {
  if (!ISTEK.ozellik) ISTEK.ozellik = PropertiesService.getScriptProperties().getProperties();
  return String(ISTEK.ozellik[ad] || '').trim();
}

/** Ayrıntı günlüğe, genel bir cümle kullanıcıya gider. */
function yapilandirmaHatasi_(ayrinti) {
  console.error('[CONFIG] ' + ayrinti);
  return new ApiHata_('CONFIG', 'Portalın sunucu ayarları eksik ya da bir dosyaya erişilemiyor. Portal yöneticisine haber ver.');
}

function dosyaId_(anahtar) {
  const t = DOSYALAR[anahtar];
  const id = t.id || ozellik_(t.ozellik);
  if (!id) throw yapilandirmaHatasi_(t.ozellik + ' tanımlı değil; setup() çalıştırılmalı.');
  return id;
}

function dosyaAc_(anahtar) {
  if (!ISTEK.dosya[anahtar]) {
    const id = dosyaId_(anahtar);
    try { ISTEK.dosya[anahtar] = SpreadsheetApp.openById(id); } catch (err) { throw yapilandirmaHatasi_(DOSYALAR[anahtar].ad + ' açılamadı.'); }
  }
  return ISTEK.dosya[anahtar];
}

function sekmeAc_(anahtar) {
  const t = SEKMELER[anahtar];
  const s = dosyaAc_(t.dosya).getSheetByName(t.ad);
  if (!s) throw yapilandirmaHatasi_(DOSYALAR[t.dosya].ad + ' içinde "' + t.ad + '" sekmesi yok.');
  return s;
}

const icinde_ = (liste, x) => !!liste && liste.indexOf(x) >= 0;

/**
 * Sekmeyi bir kez, toplu okur. `kayitlar` yukarıdan aşağıdır: { satir, veri, id }.
 * Yalnızca açılır liste sütunu dolu olan satır boş sayılır (önceden doldurulmuş durum sütunları).
 */
function tabloOku_(anahtar) {
  if (ISTEK.tablo[anahtar]) return ISTEK.tablo[anahtar];
  const tanim = SEKMELER[anahtar];
  const sekme = sekmeAc_(anahtar);
  // İçe aktarılmış dosyalarda ayar boş (null) olabilir; Sheets o durumda hücreleri GMT ile yorumlar.
  const tz = dosyaAc_(tanim.dosya).getSpreadsheetTimeZone() || 'GMT';
  const t = { tanim: tanim, sekme: sekme, kayitlar: [], sayac: {}, sonSatir: 1 };
  const son = sekme.getLastRow();
  const satirlar = son > 1 ? sekme.getRange(2, 1, son - 1, tanim.alanlar.length).getValues() : [];
  satirlar.forEach((r, i) => {
    const veri = {};
    let dolu = false;
    tanim.alanlar.forEach((ad, j) => {
      veri[ad] = icinde_(tanim.saat, ad) ? saatOku_(r[j], () => sekme.getRange(i + 2, j + 1).getDisplayValue()) : hucreOku_(r[j], ad, tanim, tz);
      if (r[j] !== '' && String(r[j]).trim() !== '' && !(tanim.secim && tanim.secim[ad])) dolu = true;
    });
    if (!dolu) return;
    if (tanim.secim && !veri.durum) veri.durum = tanim.secim.durum[0];
    t.sonSatir = i + 2;
    t.kayitlar.push(kimlikVer_(t, { satir: i + 2, veri: veri }));
  });
  ISTEK.tablo[anahtar] = t;
  return t;
}

function hucreOku_(v, ad, tanim, tz) {
  if (icinde_(tanim.para, ad)) return typeof v === 'number' ? Math.round(v * 100) : paraCoz_(v);
  const zamanli = icinde_(tanim.zaman, ad);
  const s = hucreMetin(v, tz, zamanli);
  return zamanli || icinde_(tanim.tarih, ad) ? tarihDuzelt_(s) : s;
}

/**
 * Saat hücresi → "HH:mm"; anlaşılamazsa hücredeki metin. Sheets saati 30.12.1899 tarihli Date olarak verir ve o günün
 * İstanbul saati GMT+01:56'dır; dönüşüm dakika kaydırabildiği için hücrede görünen metin okunur.
 */
function saatOku_(v, goster) {
  if (typeof v === 'number' && v >= 0 && v < 1) return gunSaati_(Math.round(v * 1440));
  const s = v instanceof Date ? String(goster()).trim() : hucreMetin(v);
  let m = s.match(/(?:^|\s)(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(AM|PM|ÖÖ|ÖS)?$/i);
  if (!m && /^\d{1,2}$/.test(s)) m = [s, s, '00'];
  if (m) {
    const ek = String(m[3] || '').toUpperCase();
    const saat = ek ? (+m[1] % 12) + (ek === 'PM' || ek === 'ÖS' ? 12 : 0) : +m[1];
    if (saat < 24 && +m[2] < 60) return gunSaati_(saat * 60 + +m[2]);
    if (saat === 24 && +m[2] === 0) return '00:00';
  }
  return /^0[.,]\d+$/.test(s) ? gunSaati_(Math.round(Number(s.replace(',', '.')) * 1440)) : s;
}

function kimlikVer_(t, kayit) {
  if (!t.tanim.kimlik) { kayit.id = kayit.veri.id || ''; return kayit; }
  const temel = t.tanim.kimlik(kayit.veri);
  const n = (t.sayac['k:' + temel] || 0) + 1;
  t.sayac['k:' + temel] = n;
  kayit.temelId = temel;
  kayit.id = n === 1 ? temel : temel + t.tanim.ayrac + n;
  return kayit;
}

function hucreYaz_(v, ad, tanim) {
  if (icinde_(tanim.para, ad)) return v / 100;
  if (icinde_(tanim.tarih, ad) || icinde_(tanim.zaman, ad) || icinde_(tanim.ham, ad)) return v;
  return metinHucre(v);
}

/** Son dolu satırın altına topluca ekler ve eklenen kayıtları döndürür. */
function tabloEkle_(t, veriler) {
  const ilk = t.sonSatir + 1;
  const eksik = ilk + veriler.length - 1 - t.sekme.getMaxRows();
  if (eksik > 0) t.sekme.insertRowsAfter(t.sekme.getMaxRows(), eksik);
  t.sekme.getRange(ilk, 1, veriler.length, t.tanim.alanlar.length)
    .setValues(veriler.map((v) => t.tanim.alanlar.map((ad) => hucreYaz_(v[ad], ad, t.tanim))));
  t.sonSatir += veriler.length;
  const yeni = veriler.map((v, i) => kimlikVer_(t, { satir: ilk + i, veri: v }));
  t.kayitlar.push.apply(t.kayitlar, yeni);
  return yeni;
}

/** Yalnızca değişen hücrelere yazar; diğer hücrelerdeki elle yapılmış değişiklik ve formül korunur. */
function tabloGuncelle_(t, kayit, degisen) {
  t.tanim.alanlar.forEach((ad, j) => {
    if (!Object.prototype.hasOwnProperty.call(degisen, ad) || degisen[ad] === kayit.veri[ad]) return;
    t.sekme.getRange(kayit.satir, j + 1).setValue(hucreYaz_(degisen[ad], ad, t.tanim));
    kayit.veri[ad] = degisen[ad];
  });
  return kayit;
}

function kayitBul_(t, id) {
  const k = t.kayitlar.find((x) => x.id === id);
  if (!k) throw new ApiHata_('NOT_FOUND', 'Kayıt bulunamadı. Listeyi yenileyip tekrar dene.');
  return k;
}
const idAl_ = (d) => metinAl_(d, 'id', 'Kayıt', { zorunlu: true, enCok: 100 });

function numara_(id) {
  const m = String(id).match(/^[A-Z]-(\d{1,9})$/);
  return m ? Number(m[1]) : 0;
}
/** Silinen numara yeniden verilmez: eski bildirim ve bağlantılar başka kaydı göstermesin. */
const enBuyukNo_ = (t, onek) => t.kayitlar.reduce((m, k) => Math.max(m, k.id.slice(0, 2) === onek ? numara_(k.id) : 0), Number(ozellik_('SON_NO_' + onek[0])) || 0);
function sonrakiNo_(t, onek) { return enBuyukNo_(t, onek) + 1; }
const NUMARALI = ['G-', 'M-', 'B-', 'V-'];
function silinenNoSakla_(t, kayitlar) {
  NUMARALI.forEach((onek) => {
    const n = kayitlar.reduce((m, k) => Math.max(m, k.id.slice(0, 2) === onek ? numara_(k.id) : 0), 0);
    if (!n || n < enBuyukNo_(t, onek)) return; // daha büyüğü tabloda duruyor
    PropertiesService.getScriptProperties().setProperty('SON_NO_' + onek[0], String(n));
    ISTEK.ozellik['SON_NO_' + onek[0]] = String(n);
  });
}
const noYaz_ = (onek, n) => onek + ('0000' + n).slice(-Math.max(4, String(n).length));

/** En yeni önce; eşitlikte alttaki satır daha yenidir. `anahtar` kayıttan sayı üretir. */
function yenidenEskiye_(kayitlar, anahtar) {
  return kayitlar.map((k) => ({ k: k, a: anahtar(k) })).sort((x, y) => y.a - x.a || y.k.satir - x.k.satir).map((x) => x.k);
}

/** Sheet'teki açılır liste değerleri; yoksa varsayılanlar. */
function secenekOku_(anahtar) {
  if (ISTEK.secenek[anahtar]) return ISTEK.secenek[anahtar];
  const tanim = SEKMELER[anahtar];
  const c = CacheService.getScriptCache();
  const hazir = c.get('secenek:' + anahtar);
  if (hazir) return (ISTEK.secenek[anahtar] = JSON.parse(hazir));

  const sekme = sekmeAc_(anahtar);
  const kurallar = sekme.getMaxRows() > 1 ? sekme.getRange(2, 1, 1, tanim.alanlar.length).getDataValidations()[0] : [];
  const sonuc = {};
  for (const ad of Object.keys(tanim.secim)) {
    const l = kuralDegerleri_(kurallar[tanim.alanlar.indexOf(ad)]);
    sonuc[ad] = l.length ? l : tanim.secim[ad];
  }
  c.put('secenek:' + anahtar, JSON.stringify(sonuc), SECENEK_SN);
  return (ISTEK.secenek[anahtar] = sonuc);
}
function kuralDegerleri_(kural) {
  if (!kural) return [];
  const tur = String(kural.getCriteriaType());
  let l = [];
  if (tur === 'VALUE_IN_LIST') l = Array.from(kural.getCriteriaValues()[0]);
  else if (tur === 'VALUE_IN_RANGE') kural.getCriteriaValues()[0].getValues().forEach((r) => { l = l.concat(Array.from(r)); });
  return l.map((x) => String(x).trim()).filter((x, i, hepsi) => x && hepsi.indexOf(x) === i);
}
/** Sunucunun kendiliğinden yazdığı değer; Sheet'teki liste onu içermiyorsa listenin ilk öğesi. */
const varsayilanSec_ = (liste, tercih) => (liste.indexOf(tercih) >= 0 ? tercih : liste[0]);

// ---------- Hücre metni (SOZLESME 3.6) ----------

/** Sheets'in formül, sayı, tarih ("Ocak 2026") ya da mantıksal değere çevirebileceği metin. */
const cevrilebilir = (s) => /^[^\p{L}]|\d/u.test(s) || /^(true|false|doğru|yanl[ıi]ş)$/i.test(s);
function metinHucre(v) {
  const s = String(v == null ? '' : v).replace(/\u0000/g, '');
  return s && cevrilebilir(s) ? "'" + s : s;
}
function hucreMetin(v, tz, zamanli) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, zamanli ? 'dd.MM.yyyy HH:mm' : 'dd.MM.yyyy');
  const s = String(v == null ? '' : v);
  return (s[0] === "'" && cevrilebilir(s.slice(1)) ? s.slice(1) : s).trim();
}

// ===================================================================================
// 5. Metin, kimlik, tarih yardımcıları
// ===================================================================================

const nesneMi_ = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

/** Apps Script bayt dizileri işaretlidir (-128…127). */
const hex_ = (baytlar) => baytlar.map((b) => ('0' + (b & 255).toString(16)).slice(-2)).join('');
const sha256Hex_ = (s) => hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));

// normMetin, sirketIdUret ve alanAdi js/core/teams.js ile birebir aynıdır; biri değişirse öbürü de değişmelidir.
const FIRMA_EKLERI = ['as', 'anonim', 'sirketi', 'sirket', 'sti', 'ltd', 'limited', 'san', 'sanayi', 'tic', 'ticaret', 've', 'inc', 'corp', 'co', 'llc', 'gmbh', 'plc', 'ag'];
const ORTAK_ALANLAR = ['linkedin.com', 'instagram.com', 'facebook.com', 'twitter.com', 'x.com', 'youtube.com', 'google.com', 'wixsite.com', 'blogspot.com', 'wordpress.com', 'github.io', 'linktr.ee'];

function normMetin(s) {
  return String(s == null ? '' : s)
    .replace(/[İIı]/g, 'i').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim();
}
function fnv1a_(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return ('0000000' + (h >>> 0).toString(16)).slice(-8);
}
function sirketIdUret(ad) {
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
  if (!slug) return normMetin(ad) ? 'f-' + fnv1a_(normMetin(ad)) : '';
  return slug.length <= 60 ? slug : slug.slice(0, 51).replace(/-+$/, '') + '-' + fnv1a_(slug);
}
function alanAdi(web) {
  const m = String(web == null ? '' : web).trim().toLowerCase()
    .match(/^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^\/?#@]*@)?([^\/?#:]+)/);
  const p = (m ? m[1] : '').replace(/\.+$/, '').split('.');
  if (p.length < 2 || p.some((x) => !x) || /^\d+$/.test(p[p.length - 1])) return '';
  const ikinci = ['com', 'net', 'org', 'edu', 'gov', 'co', 'gen', 'web', 'info', 'biz', 'bel', 'pol', 'k12', 'av', 'dr', 'ac'];
  const n = p.length > 2 && p[p.length - 1].length === 2 && ikinci.indexOf(p[p.length - 2]) >= 0 ? 3 : 2;
  const alan = p.slice(-n).join('.');
  return ORTAK_ALANLAR.indexOf(alan) >= 0 ? '' : alan;
}

const tarihYaz_ = (tarih) => Utilities.formatDate(tarih, SAAT_DILIMI, 'dd.MM.yyyy');
const bugun_ = () => tarihYaz_(new Date());
const simdi_ = () => Utilities.formatDate(new Date(), SAAT_DILIMI, 'dd.MM.yyyy HH:mm');

/** 'gg.aa.yyyy[ HH:mm]' → 1970-01-01'den bu yana gün sayısı; geçersizse null. */
function gunNo_(metin) {
  const m = String(metin).match(/^(\d{2})\.(\d{2})\.(\d{4})(?: \d{2}:\d{2})?$/);
  if (!m || +m[3] < 1900 || +m[3] > 2200) return null;
  const t = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  return t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[1] ? t.getTime() / 86400000 : null;
}
function zamanSirasi_(metin) {
  const g = gunNo_(metin);
  if (g == null) return -1;
  const s = metin.match(/(\d{2}):(\d{2})$/);
  return g * 1440 + (s ? +s[1] * 60 + +s[2] : 0);
}
/** Gece yarısından beri geçen dakika → "HH:mm" */
const gunSaati_ = (dk) => ('0' + Math.floor(dk % 1440 / 60)).slice(-2) + ':' + ('0' + dk % 60).slice(-2);
/** "HH:mm" → dakika; geçersizse null. */
function dakika_(s) {
  const m = String(s).match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return m ? +m[1] * 60 + +m[2] : null;
}
/**
 * Elle yazılmış 5.1.2027, 05/01/2027 ya da 2027-01-05 biçimlerini gg.aa.yyyy'ye çevirir. Excel'den metin
 * biçimli sütuna yapıştırılan tarih seri numarasına (46378) dönüşebilir; o da çevrilir.
 */
function tarihDuzelt_(s) {
  if (/^[3-7]\d{4}([.,]\d+)?$/.test(s)) return Utilities.formatDate(new Date((parseInt(s, 10) - 25569) * 86400000), 'UTC', 'dd.MM.yyyy');
  const iki = (x) => ('0' + x).slice(-2);
  let m = s.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?$/);
  if (!m) { m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/); if (m) m = [m[0], m[3], m[2], m[1], m[4], m[5]]; }
  return m ? iki(m[1]) + '.' + iki(m[2]) + '.' + m[3] + (m[4] ? ' ' + iki(m[4]) + ':' + m[5] : '') : s;
}
/** Sheet'e elle metin olarak girilmiş tutar ("1.250,50 TL") → kuruş; anlaşılamazsa 0. */
function paraCoz_(v) {
  let s = String(v).replace(/^'/, '').replace(/[^\d.,-]/g, '');
  if (/,\d{1,2}$/.test(s) || /\.\d{3}(\D|$)/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return s && isFinite(n) ? Math.round(n * 100) : 0;
}

// ===================================================================================
// 6. Girdi doğrulama
// ===================================================================================

function gecersiz_(alan, mesaj) { throw new ApiHata_('VALIDATION', mesaj, { alan: alan }); }

const varMi_ = (d, ad) => Object.prototype.hasOwnProperty.call(d, ad) && d[ad] !== undefined;
const hamDeger_ = (d, ad) => (varMi_(d, ad) ? d[ad] : null);

function metinDegeri_(d, ad, isim) {
  const v = hamDeger_(d, ad);
  if (v == null) return '';
  if (typeof v !== 'string' && typeof v !== 'number') gecersiz_(ad, isim + ' metin olmalı.');
  return String(v);
}
/** Hücreden geri okununca aynı kalacak biçime getirir; kimlik özeti bu sayede tutar. */
function metinTemizle_(s, cokSatir) {
  let t = s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  if (!cokSatir) t = t.replace(/\s*[\n\u2028\u2029]\s*/g, ' ');
  for (let u = null; u !== t;) { u = t; t = hucreMetin(t); } // art arda kesme işaretleri
  return t;
}
function metinAl_(d, ad, isim, o) {
  const s = metinTemizle_(metinDegeri_(d, ad, isim), o.cokSatir);
  if (!s) { if (o.zorunlu) gecersiz_(ad, isim + ' zorunlu.'); return ''; }
  if (o.enAz && s.length < o.enAz) gecersiz_(ad, isim + ' en az ' + o.enAz + ' karakter olmalı.');
  if (s.length > o.enCok) gecersiz_(ad, isim + ' en fazla ' + o.enCok + ' karakter olabilir.');
  return s;
}
function secimAl_(d, ad, isim, liste, o) {
  const s = metinAl_(d, ad, isim, { enCok: 200 });
  if (!s) {
    if (o && o.varsayilan) return o.varsayilan;
    if (!o || !o.bosOlur) gecersiz_(ad, isim + ' zorunlu.');
    return '';
  }
  if (liste.indexOf(s) < 0) gecersiz_(ad, isim + ' için geçerli bir seçenek seç.');
  return s;
}
function urlAl_(d, ad, isim, enCok) {
  let s = metinAl_(d, ad, isim, { enCok: enCok });
  if (!s) return '';
  if (/^[^\s:\/?#@]+\.[^\s:\/?#.]{2,}([\/?#:]|$)/.test(s)) s = 'https://' + s;
  if (!/^https?:\/\/[^\s\/?#<>"\\]+\.[^\s<>"\\]+$/i.test(s)) gecersiz_(ad, isim + ' geçerli bir bağlantı olmalı.');
  if (s.length > enCok) gecersiz_(ad, isim + ' en fazla ' + enCok + ' karakter olabilir.');
  return s;
}
function epostaAl_(d, ad) {
  const s = metinAl_(d, ad, 'E-posta', { enCok: 160 });
  if (s && !/^[^\s@<>,;:"()\\]+@[^\s@<>,;:"()\\]+\.[^\s@<>,;:"()\\.]{2,}$/.test(s)) gecersiz_(ad, 'Geçerli bir e-posta yaz.');
  return s;
}
function tarihAl_(d, ad, isim, o) {
  const s = metinAl_(d, ad, isim, { zorunlu: o && o.zorunlu, enCok: 40 });
  if (!s) return '';
  const g = /^\d{2}\.\d{2}\.\d{4}$/.test(s) ? gunNo_(s) : null;
  if (g == null) gecersiz_(ad, isim + ' gg.aa.yyyy biçiminde geçerli bir tarih olmalı.');
  if (o && o.ileriYok && g > gunNo_(bugun_())) gecersiz_(ad, isim + ' bugünden ileri olamaz.');
  return s;
}

/** Tanımlı tüm alanları doğrular (oluşturma). `tanimlar`: { alan: (d) => değer } */
function hepsiniAl_(d, tanimlar) {
  const s = {};
  for (const ad of Object.keys(tanimlar)) s[ad] = tanimlar[ad](d);
  return s;
}
/**
 * Yalnızca gönderilen alanları doğrular (güncelleme). Değişmeyen değer denetlenmez; böylece Sheet'e
 * elle girilmiş eski bir değer, formdaki başka bir alanın kaydedilmesini engellemez.
 */
function gonderileniAl_(d, tanimlar, mevcut) {
  const s = {};
  for (const ad of Object.keys(tanimlar)) {
    if (!varMi_(d, ad)) continue;
    if (typeof d[ad] === 'string' && typeof mevcut[ad] === 'string' && metinTemizle_(d[ad], true) === mevcut[ad]) continue;
    s[ad] = tanimlar[ad](d);
  }
  return s;
}

// ===================================================================================
// 7. Fikir havuzu ve atölye ihtiyaçları
// ===================================================================================

const icerikCikti_ = (k) => Object.assign({ id: k.id }, k.veri);
const tariheGore_ = (t) => yenidenEskiye_(t.kayitlar, (k) => zamanSirasi_(k.veri.tarih));

const fikirMateryal_ = (d) => metinAl_(d, 'materyal', 'Materyal', { enCok: 500 });

function fikirListe_() {
  return { items: tariheGore_(tabloOku_('fikir')).map(icerikCikti_) };
}
function fikirEkle_(d, u) {
  const s = secenekOku_('fikir');
  const x = hepsiniAl_(d, {
    baslik: (y) => metinAl_(y, 'baslik', 'Başlık', { zorunlu: true, enAz: 3, enCok: 120 }),
    format: (y) => secimAl_(y, 'format', 'Format', s.format),
    kategori: (y) => secimAl_(y, 'kategori', 'Kategori', s.kategori),
    detay: (y) => metinAl_(y, 'detay', 'Detay', { zorunlu: true, enAz: 3, enCok: 2000, cokSatir: true }),
    link: (y) => urlAl_(y, 'link', 'Link', 500),
    materyal: fikirMateryal_,
  });
  Object.assign(x, { tarih: simdi_(), oneren: u.adSoyad, durum: varsayilanSec_(s.durum, 'Fikir') });
  return { item: icerikCikti_(tabloEkle_(tabloOku_('fikir'), [x])[0]) };
}
function fikirGuncelle_(d) {
  const id = idAl_(d);
  const t = tabloOku_('fikir');
  const k = kayitBul_(t, id);
  const y = gonderileniAl_(d, { durum: (z) => secimAl_(z, 'durum', 'Durum', secenekOku_('fikir').durum), materyal: fikirMateryal_ }, k.veri);
  return { item: icerikCikti_(tabloGuncelle_(t, k, y)) };
}

function ihtiyacListe_() {
  return { items: tariheGore_(tabloOku_('ihtiyac')).map(icerikCikti_) };
}
function ihtiyacEkle_(d, u) {
  const s = secenekOku_('ihtiyac');
  const x = hepsiniAl_(d, {
    ihtiyac: (y) => metinAl_(y, 'ihtiyac', 'İhtiyaç', { zorunlu: true, enAz: 2, enCok: 160 }),
    ekip: (y) => secimAl_(y, 'ekip', 'Ekip', s.ekip),
    onem: (y) => secimAl_(y, 'onem', 'Önem', s.onem),
    aciklama: (y) => metinAl_(y, 'aciklama', 'Açıklama', { zorunlu: true, enAz: 3, enCok: 1000, cokSatir: true }),
    link: (y) => urlAl_(y, 'link', 'Link', 500),
  });
  Object.assign(x, { tarih: bugun_(), kisi: u.adSoyad, durum: varsayilanSec_(s.durum, 'Bekliyor') });
  return { item: icerikCikti_(tabloEkle_(tabloOku_('ihtiyac'), [x])[0]) };
}
function ihtiyacGuncelle_(d) {
  const id = idAl_(d);
  const durum = secimAl_(d, 'durum', 'Durum', secenekOku_('ihtiyac').durum);
  const t = tabloOku_('ihtiyac');
  return { item: icerikCikti_(tabloGuncelle_(t, kayitBul_(t, id), { durum: durum })) };
}

// ===================================================================================
// 8. Sponsorlar, şirket sayfası ve Mail Bulucu
// ===================================================================================

const GIZLI_SPONSOR_ALANLARI = ['kisi', 'unvan', 'eposta', 'telefon', 'iletisimKaynak', 'notlar'];

function sponsorCikti_(k, u, sayilar) {
  const x = Object.assign({ id: k.id, sirketId: k.temelId, kisiSayisi: 0 }, k.veri);
  if (orgYkMi_(u)) {
    const s = (sayilar || kisiSayilari_())['k:' + k.temelId];
    x.kisiSayisi = s ? s.toplam : 0;
    x.mailBekleyen = s ? s.bekleyen : 0;
  } else {
    GIZLI_SPONSOR_ALANLARI.forEach((a) => { x[a] = ''; });
    // Sil düğmesi yalnızca sunucunun kabul edeceği durumda çıksın.
    x.silinebilir = kendiKaydi_(u, k.veri.arastiran) && !kisiSayilari_()['k:' + k.temelId];
  }
  return x;
}
/** Şirket başına kişi sayısı ve e-postası olup henüz mail atılmamış (boş durum dahil) kişi sayısı. */
function kisiSayilari_() {
  const s = {};
  tabloOku_('kisiler').kayitlar.forEach((k) => {
    const x = s['k:' + k.veri.sirketId] || (s['k:' + k.veri.sirketId] = { toplam: 0, bekleyen: 0 });
    x.toplam++;
    if ((!k.veri.durum || k.veri.durum === KISI_DURUMLARI[0]) && k.veri.eposta) x.bekleyen++;
  });
  return s;
}

function sponsorListe_(d, u) {
  const yetkili = orgYkMi_(u);
  const sayilar = yetkili ? kisiSayilari_() : null;
  return { items: tariheGore_(tabloOku_('sponsor')).map((k) => sponsorCikti_(k, u, sayilar)), iletisimGizli: !yetkili };
}

function sponsorAlanlari_() {
  const s = secenekOku_('sponsor');
  const metin = (ad, isim, enCok, ek) => (d) => metinAl_(d, ad, isim, Object.assign({ enCok: enCok }, ek));
  return {
    sektor: (d) => secimAl_(d, 'sektor', 'Sektör', s.sektor),
    web: (d) => urlAl_(d, 'web', 'Web sitesi', 300),
    faaliyet: metin('faaliyet', 'Faaliyet', 300),
    urun: metin('urun', 'Ürün', 300),
    baglanti: metin('baglanti', 'Randıman ile bağlantı', 1000, { zorunlu: true, enAz: 3, cokSatir: true }),
    destek: metin('destek', 'Destek türü', 200),
    kisi: metin('kisi', 'Kişi', 120),
    unvan: metin('unvan', 'Unvan', 120),
    eposta: (d) => epostaAl_(d, 'eposta'),
    telefon: metin('telefon', 'Telefon', 40),
    kaynak: (d) => urlAl_(d, 'kaynak', 'Kaynak', 500),
    iletisimKaynak: metin('iletisimKaynak', 'İletişim kaynağı', 160),
    oncelik: (d) => secimAl_(d, 'oncelik', 'Öncelik', s.oncelik),
    notlar: metin('notlar', 'Notlar', 1000, { cokSatir: true }),
  };
}
const firmaAl_ = (d) => {
  const ad = metinAl_(d, 'firma', 'Firma adı', { zorunlu: true, enAz: 2, enCok: 160 });
  if (!sirketIdUret(ad)) gecersiz_('firma', 'Geçerli bir firma adı yaz.');
  return ad;
};

/** Önce ada, sonra kayıtlı alan adına göre ilk eşleşen satır. */
function firmaEslesme_(ad, web, haric) {
  const l = tabloOku_('sponsor').kayitlar.filter((k) => k !== haric);
  const id = ad ? sirketIdUret(ad) : '';
  const adla = id && l.find((k) => k.temelId === id);
  if (adla) return { kayit: adla, eslesme: 'ad' };
  const alan = alanAdi(web);
  const weble = alan && l.find((k) => alanAdi(k.veri.web) === alan);
  return weble ? { kayit: weble, eslesme: 'web' } : null;
}
function firmaTekrariYok_(e) {
  if (e) throw new ApiHata_('DUPLICATE', e.kayit.veri.firma + ' zaten listede.', { detay: { sirketId: e.kayit.temelId, firma: e.kayit.veri.firma, eslesme: e.eslesme } });
}
function firmaSatiri_(firma, alanlar, u) {
  const v = {};
  SEKMELER.sponsor.alanlar.forEach((a) => { v[a] = ''; });
  Object.assign(v, alanlar, { firma: firma, tarih: bugun_(), arastiran: u.adSoyad, durum: varsayilanSec_(secenekOku_('sponsor').durum, 'İletişime Geçilmedi') });
  return tabloEkle_(tabloOku_('sponsor'), [v])[0];
}

function sponsorEkle_(d, u) {
  const firma = firmaAl_(d);
  const x = hepsiniAl_(d, sponsorAlanlari_());
  firmaTekrariYok_(firmaEslesme_(firma, x.web));
  if (orgYkMi_(u)) tabloOku_('kisiler'); // yanıttaki kişi sayısı; okunamıyorsa firma da yazılmasın
  return { item: sponsorCikti_(firmaSatiri_(firma, x, u), u) };
}
function sponsorGuncelle_(d, u) {
  const id = idAl_(d);
  if (['firma', 'tarih', 'arastiran'].some((a) => varMi_(d, a))) throw new ApiHata_('FORBIDDEN', 'Firma adı, tarih ve araştıran değiştirilemez.');
  const t = tabloOku_('sponsor');
  const k = kayitBul_(t, id);
  const tanimlar = sponsorAlanlari_();
  tanimlar.durum = (z) => secimAl_(z, 'durum', 'Durum', secenekOku_('sponsor').durum);
  const y = gonderileniAl_(d, tanimlar, k.veri);
  if (y.web) firmaTekrariYok_(firmaEslesme_('', y.web, k));
  return { item: sponsorCikti_(tabloGuncelle_(t, k, y), u) };
}

function sirketBul_(d) {
  const id = metinAl_(d, 'sirketId', 'Şirket', { zorunlu: true, enCok: 100 });
  const k = tabloOku_('sponsor').kayitlar.find((x) => x.temelId === id);
  if (!k) throw new ApiHata_('NOT_FOUND', 'Şirket bulunamadı.');
  return k;
}
function kisiCikti_(k) {
  const x = Object.assign({}, k.veri);
  delete x.sirket;
  return x;
}
function sirketKisileri_(sirketId) {
  return tariheGore_({ kayitlar: tabloOku_('kisiler').kayitlar.filter((k) => k.veri.sirketId === sirketId) }).map(kisiCikti_);
}
function sirketGetir_(d, u) {
  const s = sirketBul_(d);
  return { sirket: sponsorCikti_(s, u), kisiler: sirketKisileri_(s.temelId) };
}

const KISI_ALANLARI = {
  adSoyad: (d) => metinAl_(d, 'adSoyad', 'Ad Soyad', { enCok: 120 }),
  eposta: (d) => epostaAl_(d, 'eposta'),
  gorev: (d) => metinAl_(d, 'gorev', 'Görev', { enCok: 160 }),
  telefon: (d) => metinAl_(d, 'telefon', 'Telefon', { enCok: 40 }),
  linkedin: (d) => urlAl_(d, 'linkedin', 'LinkedIn', 300),
};
function kisiYeterli_(x) {
  if (!x.eposta && !(x.adSoyad && (x.telefon || x.linkedin))) gecersiz_('eposta', 'E-posta ya da ad ile birlikte telefon veya LinkedIn gerekli.');
}
/** Bir kişinin hatası "3. kişi: …" ve kisiler[2].alan olarak döner. */
function kisiListesiAl_(d) {
  const l = hamDeger_(d, 'kisiler');
  if (!Array.isArray(l) || !l.length || l.length > 200) gecersiz_('kisiler', '1 ile 200 arasında kişi seç.');
  return l.map((ham, i) => {
    try {
      if (!nesneMi_(ham)) gecersiz_('eposta', 'Kişi bilgisi okunamadı.');
      const x = hepsiniAl_(ham, KISI_ALANLARI);
      x.kaynak = metinAl_(ham, 'kaynak', 'Kaynak', { enCok: 40 }) || 'Diğer';
      kisiYeterli_(x);
      return x;
    } catch (err) {
      if (err instanceof ApiHata_ && err.zarf.alan) gecersiz_('kisiler[' + i + '].' + err.zarf.alan, (i + 1) + '. kişi: ' + err.zarf.message);
      throw err;
    }
  });
}

function kisileriKaydet_(d, u) {
  const adaylar = kisiListesiAl_(d);
  const t = tabloOku_('kisiler'); // yeni firma yazılmadan önce: okunamıyorsa hiçbir şey yazılmaz
  let sirket;
  let yeniSirket = false;
  if (hamDeger_(d, 'sirketId')) sirket = sirketBul_(d);
  else {
    const firma = firmaAl_(d);
    const web = urlAl_(d, 'web', 'Web sitesi', 300);
    const s = secenekOku_('sponsor');
    const sektor = secimAl_(d, 'sektor', 'Sektör', s.sektor, { varsayilan: varsayilanSec_(s.sektor, 'Genel Sanayi') });
    const e = firmaEslesme_(firma, web);
    if (e) sirket = e.kayit;
    else {
      yeniSirket = true;
      sirket = firmaSatiri_(firma, { web: web, sektor: sektor, oncelik: varsayilanSec_(s.oncelik, 'Orta'), baglanti: 'Mail Bulucu ile eklendi' }, u);
    }
  }

  const epostalar = new Set();
  const adlar = new Set();
  const kaydet = (k) => { if (k.eposta) epostalar.add(k.eposta.toLowerCase()); if (k.adSoyad) adlar.add(normMetin(k.adSoyad)); };
  t.kayitlar.forEach((k) => { if (k.veri.sirketId === sirket.temelId) kaydet(k.veri); });

  const atlanan = [];
  const eklenecek = [];
  const bugun = bugun_();
  const simdi = simdi_();
  adaylar.forEach((x) => {
    if (x.eposta ? epostalar.has(x.eposta.toLowerCase()) : adlar.has(normMetin(x.adSoyad))) {
      atlanan.push({ eposta: x.eposta, adSoyad: x.adSoyad, sebep: 'mukerrer' });
      return;
    }
    kaydet(x);
    eklenecek.push(Object.assign({
      id: 'K-' + Utilities.getUuid().slice(0, 8), sirketId: sirket.temelId, sirket: sirket.veri.firma,
      durum: KISI_DURUMLARI[0], not: '', ekleyen: u.adSoyad, tarih: bugun, sonGuncelleme: simdi,
    }, x));
  });
  if (eklenecek.length) tabloEkle_(t, eklenecek);
  return { sirket: sponsorCikti_(sirket, u), yeniSirket: yeniSirket, eklenen: eklenecek.length, atlanan: atlanan, kisiler: sirketKisileri_(sirket.temelId) };
}

function kisiGuncelle_(d) {
  const id = idAl_(d);
  const t = tabloOku_('kisiler');
  const k = kayitBul_(t, id);
  const y = gonderileniAl_(d, Object.assign({}, KISI_ALANLARI, {
    durum: (z) => secimAl_(z, 'durum', 'Durum', KISI_DURUMLARI),
    not: (z) => metinAl_(z, 'not', 'Not', { enCok: 1000, cokSatir: true }),
  }), k.veri);
  if (Object.keys(y).some((a) => a !== 'durum' && a !== 'not' && a !== 'gorev')) kisiYeterli_(Object.assign({}, k.veri, y));
  if (y.eposta && t.kayitlar.some((x) => x !== k && x.veri.sirketId === k.veri.sirketId && x.veri.eposta.toLowerCase() === y.eposta.toLowerCase())) {
    throw new ApiHata_('DUPLICATE', 'Bu e-posta bu şirkette zaten kayıtlı.');
  }
  y.sonGuncelleme = simdi_();
  return { item: kisiCikti_(tabloGuncelle_(t, k, y)) };
}

/** Ya hep ya hiç: önce bütün kimlikler bulunur. Yalnızca durum ve son güncelleme hücreleri, sütun başına tek çağrıyla yazılır. */
function kisiTopluDurum_(d) {
  const ham = hamDeger_(d, 'ids');
  if (!Array.isArray(ham) || !ham.length || ham.length > 200 || !ham.every((x) => typeof x === 'string' && x)) gecersiz_('ids', '1 ile 200 arasında kişi seç.');
  const durum = secimAl_(d, 'durum', 'Durum', KISI_DURUMLARI);
  const t = tabloOku_('kisiler');
  const kayitlar = Array.from(new Set(ham)).map((id) => kayitBul_(t, id));
  const degisen = kayitlar.filter((k) => k.veri.durum !== durum);
  if (degisen.length) {
    const y = { durum: durum, sonGuncelleme: simdi_() };
    Object.keys(y).forEach((ad) => {
      const sutun = String.fromCharCode(65 + t.tanim.alanlar.indexOf(ad));
      t.sekme.getRangeList(degisen.map((k) => sutun + k.satir)).setValue(hucreYaz_(y[ad], ad, t.tanim));
    });
    degisen.forEach((k) => { Object.assign(k.veri, y); });
  }
  return { items: kayitlar.map(kisiCikti_), degisen: degisen.length };
}

// ===================================================================================
// 9. Görevler
// ===================================================================================

const UYE_GOREV_ALANLARI = ['durum', 'not', 'bitisTarihi'];

function sorumlularAl_(d) {
  const l = hamDeger_(d, 'sorumlular');
  if (l == null || l === '') return '';
  if (!Array.isArray(l) || l.length > 20) gecersiz_('sorumlular', 'En fazla 20 sorumlu seçebilirsin.');
  const adlar = [];
  const gorulen = new Set();
  l.forEach((ham) => {
    if (typeof ham !== 'string') gecersiz_('sorumlular', 'Sorumlu adları metin olmalı.');
    const ad = metinTemizle_(ham);
    if (!ad) return;
    if (ad.length < 2 || ad.length > 80 || ad.indexOf(',') >= 0) gecersiz_('sorumlular', 'Sorumlu adları 2-80 karakter olmalı ve virgül içermemeli.');
    if (gorulen.has(normMetin(ad))) return;
    gorulen.add(normMetin(ad));
    adlar.push(ad);
  });
  return adlar.join(', ');
}
const sorumluListesi_ = (hucre) => hucre.split(',').map((x) => x.trim()).filter(Boolean);


/** Değerler hücreye yazılacak biçimdedir (sorumlular birleşik metin). */
const GOREV_ALANLARI = {
  ekip: (d) => secimAl_(d, 'ekip', 'Ekip', EKIP_ADLARI),
  gorev: (d) => metinAl_(d, 'gorev', 'Görev', { zorunlu: true, enAz: 3, enCok: 200 }),
  aciklama: (d) => metinAl_(d, 'aciklama', 'Açıklama', { enCok: 2000, cokSatir: true }),
  sorumlular: sorumlularAl_,
  baslangic: (d) => tarihAl_(d, 'baslangic', 'Başlangıç'),
  sonTarih: (d) => tarihAl_(d, 'sonTarih', 'Son tarih'),
  durum: (d) => secimAl_(d, 'durum', 'Durum', GOREV_DURUMLARI),
  oncelik: (d) => secimAl_(d, 'oncelik', 'Öncelik', ONCELIKLER),
  not: (d) => metinAl_(d, 'not', 'Not', { enCok: 1000, cokSatir: true }),
  bitisTarihi: (d) => tarihAl_(d, 'bitisTarihi', 'Bitiş tarihi', { ileriYok: true }),
  denetleyen: (d) => metinAl_(d, 'denetleyen', 'Denetleyen', { enCok: 120 }),
  geriBildirim: (d) => metinAl_(d, 'geriBildirim', 'Geri bildirim', { enCok: 1000, cokSatir: true }),
};

/** Elle ya da eski Excel'den taşınan "TÜM TAKIM", "Yönetim kurulu" yazımları kabul edilir. */
const gorevEkibi_ = (k) => EKIP_ADLARI.find((e) => normMetin(e) === normMetin(k.veri.ekip)) || k.veri.ekip;

function gorevCikti_(k) {
  const v = Object.assign({}, k.veri);
  delete v.puanlama; // kullanılmıyor; sütun Sheet'te yer tutar, sonrakiler kaymasın
  return Object.assign(v, {
    ekip: gorevEkibi_(k), durum: v.durum || 'Beklemede',
    sorumlular: sorumluListesi_(v.sorumlular),
  });
}

function gorevListe_(d, u) {
  const ekipler = gorunurEkipler_(u);
  const l = tabloOku_('isler').kayitlar.filter((k) => ekipler.indexOf(gorevEkibi_(k)) >= 0);
  return { items: yenidenEskiye_(l, (k) => numara_(k.id)).map(gorevCikti_), bugun: bugun_() };
}

function gorevEkle_(d, u) {
  const ekip = GOREV_ALANLARI.ekip(d);
  if (gorevKapsami_(u).indexOf(ekip) < 0) throw new ApiHata_('FORBIDDEN', 'Bu ekibe görev açma yetkin yok.');
  const x = { ekip: ekip };
  ['gorev', 'aciklama', 'sorumlular', 'baslangic', 'sonTarih', 'not', 'denetleyen'].forEach((a) => { x[a] = GOREV_ALANLARI[a](d); });
  if (!x.baslangic) x.baslangic = x.sonTarih && gunNo_(x.sonTarih) < gunNo_(bugun_()) ? x.sonTarih : bugun_();
  tarihSirasi_(x);
  x.durum = secimAl_(d, 'durum', 'Durum', GOREV_DURUMLARI, { varsayilan: 'Beklemede' });
  x.oncelik = secimAl_(d, 'oncelik', 'Öncelik', ONCELIKLER, { varsayilan: 'Orta' });

  const t = tabloOku_('isler');
  Object.assign(x, {
    id: noYaz_('G-', sonrakiNo_(t, 'G-')), atayan: u.adSoyad, bitisTarihi: x.durum === 'Tamamlandı' ? bugun_() : '',
    puanlama: '', geriBildirim: '', sonGuncelleme: simdi_(),
  });
  tabloOku_('bildirimler'); // okunamıyorsa görev de yazılmasın; tekrar deneme mükerrer açardı
  const k = tabloEkle_(t, [x])[0];

  const hedef = gorevHedefi_(k);
  const b = {
    tur: 'gorev', baslik: 'Yeni görev: ' + x.gorev, mesaj: x.sonTarih ? 'Son tarih ' + x.sonTarih : 'Son tarih yok',
    baglanti: '#/isler?gorev=' + x.id, olusturan: u.adSoyad,
  };
  bildirimYaz_(hedef.satirlar.map((h) => Object.assign({}, b, h)));
  // Yavaş ya da hatalı bir push, kilidi tutmasın ve kaydı engellemesin.
  ISTEK.sonra = (yanit) => { yanit.bildirim = gorevPush_(b, hedef); };
  return { item: gorevCikti_(k), bildirim: pushAyari_() ? (hedef.kisiler.length ? 'kisi' : 'ekip') : 'kapali' };
}

function tarihSirasi_(x) {
  if (x.baslangic && x.sonTarih && gunNo_(x.baslangic) > gunNo_(x.sonTarih)) gecersiz_('baslangic', 'Başlangıç son tarihten sonra olamaz.');
}

function gorevGuncelle_(d, u) {
  const id = idAl_(d);
  const t = tabloOku_('isler');
  const k = kayitBul_(t, id);
  const ekip = gorevEkibi_(k);
  const kapsam = gorevKapsami_(u);
  if (gorunurEkipler_(u).indexOf(ekip) < 0) throw new ApiHata_('FORBIDDEN', 'Bu ekibin görevini güncelleme yetkin yok.');
  if (kapsam.indexOf(ekip) < 0 && Object.keys(GOREV_ALANLARI).some((a) => varMi_(d, a) && UYE_GOREV_ALANLARI.indexOf(a) < 0)) {
    throw new ApiHata_('FORBIDDEN', 'Bu görevde yalnızca durum, not ve bitiş tarihini değiştirebilirsin.');
  }

  const eski = Object.assign({}, k.veri, { durum: k.veri.durum || 'Beklemede', ekip: ekip });
  const y = gonderileniAl_(d, GOREV_ALANLARI, eski);
  if (y.ekip && kapsam.indexOf(y.ekip) < 0) throw new ApiHata_('FORBIDDEN', 'Görevi bu ekibe taşıma yetkin yok.');

  if (y.baslangic !== undefined || y.sonTarih !== undefined) tarihSirasi_(Object.assign({}, eski, y));

  const durum = y.durum || eski.durum;
  if (durum !== 'Tamamlandı') {
    if (metinDegeri_(d, 'bitisTarihi', 'Bitiş tarihi').trim()) gecersiz_('bitisTarihi', 'Bitiş tarihi yalnızca tamamlanan görevde girilir.');
    y.bitisTarihi = '';
  } else if (eski.durum !== 'Tamamlandı' && !y.bitisTarihi && (y.bitisTarihi === '' || !eski.bitisTarihi)) {
    y.bitisTarihi = bugun_();
  }
  y.sonGuncelleme = simdi_();
  // Bildirimler sekmesi gerekiyorsa görev yazılmadan önce okunur; okunamazsa geçiş kaybolmasın.
  const olaylar = gorevOlaylari_(eski, { id: k.id, veri: Object.assign({}, eski, y) }, u);
  tabloGuncelle_(t, k, y);
  if (olaylar.length) {
    bildirimYaz_(olaylar.reduce((l, o) => l.concat(o.kisiler.map((x) => Object.assign({}, o.bildirim, { hedefTur: 'kisi', hedef: x.nickname }))), []));
    const telefona = olaylar.filter((o) => o.pushMesaji);
    if (telefona.length) ISTEK.sonra = () => { pushGonder_(telefona.map((o) => ({ bildirim: Object.assign({}, o.bildirim, { mesaj: o.pushMesaji }), alicilar: kisiKimlikleri_(o.kisiler) }))); };
  }
  return { item: gorevCikti_(k) };
}

// ===================================================================================
// 10. Finans (yalnızca YK)
// ===================================================================================

const KASA_ALANI = { 'Nakit': 'nakit', 'Maden Vakfı': 'madenVakfi' };
/** 0: boş olmalı, 1: zorunlu, 2: isteğe bağlı */
const HAREKET_KURALI = {
  'Gelir': { kaynakKasa: 0, hedefKasa: 1, fisDurumu: 0, kategori: 2, yapan: 2, fisLinki: 0 },
  'Harcama': { kaynakKasa: 1, hedefKasa: 0, fisDurumu: 1, kategori: 1, yapan: 1, fisLinki: 2 },
  'Transfer': { kaynakKasa: 1, hedefKasa: 1, fisDurumu: 0, kategori: 0, yapan: 2, fisLinki: 0 },
};

/** Kuruş tam sayılarıyla (SOZLESME 3.8). Türü ya da kasası tanınmayan, elle bozulmuş satır toplama girmez. */
function finansOzet_() {
  const o = { toplam: 0, nakit: 0, madenVakfi: 0, gelir: 0, harcama: 0, fisli: 0, fissiz: 0 };
  tabloOku_('finans').kayitlar.forEach((k) => {
    const v = k.veri;
    const giris = icinde_(KASALAR, v.hedefKasa) ? KASA_ALANI[v.hedefKasa] : '';
    const cikis = icinde_(KASALAR, v.kaynakKasa) ? KASA_ALANI[v.kaynakKasa] : '';
    if (v.durum !== 'Geçerli') return;
    if (v.tur === 'Gelir' && giris) { o[giris] += v.tutar; o.gelir += v.tutar; }
    if (v.tur === 'Harcama' && cikis) { o[cikis] -= v.tutar; o.harcama += v.tutar; o[v.fisDurumu === 'Fişli' ? 'fisli' : 'fissiz'] += v.tutar; }
    if (v.tur === 'Transfer' && giris && cikis) { o[giris] += v.tutar; o[cikis] -= v.tutar; }
  });
  o.toplam = o.nakit + o.madenVakfi;
  return o;
}
const finansCikti_ = (k) => Object.assign({}, k.veri);

function finansListe_() {
  return { items: yenidenEskiye_(tabloOku_('finans').kayitlar, (k) => numara_(k.id)).map(finansCikti_), ozet: finansOzet_() };
}

function finansEkle_(d, u) {
  const tur = secimAl_(d, 'tur', 'İşlem türü', HAREKET_TURLERI);
  const kural = HAREKET_KURALI[tur];
  for (const a of Object.keys(kural)) {
    if (!kural[a] && hamDeger_(d, a) != null && String(d[a]).trim() !== '') gecersiz_(a, 'Bu alan ' + tur + ' işleminde boş olmalı.');
  }
  const zorunlu = (a) => kural[a] === 1;
  const x = hepsiniAl_(d, {
    tarih: (y) => tarihAl_(y, 'tarih', 'Tarih', { zorunlu: true, ileriYok: true }),
    kaynakKasa: (y) => secimAl_(y, 'kaynakKasa', 'Kaynak kasa', KASALAR, { bosOlur: !zorunlu('kaynakKasa') }),
    hedefKasa: (y) => secimAl_(y, 'hedefKasa', 'Hedef kasa', KASALAR, { bosOlur: !zorunlu('hedefKasa') }),
    tutar: (y) => {
      const n = hamDeger_(y, 'tutar');
      if (typeof n !== 'number' || Math.floor(n) !== n || n < 1 || n > 100000000000) gecersiz_('tutar', 'Geçerli bir tutar gir.');
      return n;
    },
    fisDurumu: (y) => secimAl_(y, 'fisDurumu', 'Fiş durumu', FIS_DURUMLARI, { bosOlur: !zorunlu('fisDurumu') }),
    kategori: (y) => metinAl_(y, 'kategori', 'Kategori', { zorunlu: zorunlu('kategori'), enCok: 60 }),
    aciklama: (y) => metinAl_(y, 'aciklama', 'Açıklama', { zorunlu: true, enAz: 2, enCok: 500, cokSatir: true }),
    yapan: (y) => metinAl_(y, 'yapan', 'Yapan kişi', { zorunlu: zorunlu('yapan'), enCok: 120 }),
    fisLinki: (y) => urlAl_(y, 'fisLinki', 'Fiş linki', 500),
  });
  if (tur === 'Transfer' && x.kaynakKasa === x.hedefKasa) gecersiz_('hedefKasa', 'Kaynak ve hedef kasa farklı olmalı.');

  const t = tabloOku_('finans');
  Object.assign(x, {
    id: noYaz_('M-', sonrakiNo_(t, 'M-')), tur: tur, ekleyen: u.adSoyad, kayitZamani: simdi_(),
    durum: 'Geçerli', iptalEden: '', iptalZamani: '', iptalNedeni: '',
  });
  const k = tabloEkle_(t, [x])[0];
  const ozet = finansOzet_();
  const eksi = x.kaynakKasa && ozet[KASA_ALANI[x.kaynakKasa]] < 0;
  return { item: finansCikti_(k), ozet: ozet, uyari: eksi ? x.kaynakKasa + ' kasası eksiye düştü.' : '' };
}

function finansIptal_(d, u) {
  const id = idAl_(d);
  const neden = metinAl_(d, 'neden', 'İptal nedeni', { zorunlu: true, enAz: 3, enCok: 300 });
  const t = tabloOku_('finans');
  const k = kayitBul_(t, id);
  if (k.veri.durum === 'İptal') gecersiz_('id', 'Bu kayıt zaten iptal edilmiş.');
  tabloGuncelle_(t, k, { durum: 'İptal', iptalEden: u.adSoyad, iptalZamani: simdi_(), iptalNedeni: neden });
  return { item: finansCikti_(k), ozet: finansOzet_() };
}

// ---------- Silme (SOZLESME 1.12). Geri alma süresi arayüzdedir; buraya gelen istek kalıcıdır. ----------

/** Satırlar aşağıdan yukarı silinir, böylece kalanların numarası kaymaz. */
function tabloSil_(t, kayitlar) {
  silinenNoSakla_(t, kayitlar);
  const satirlar = kayitlar.map((k) => k.satir).sort((a, b) => b - a);
  // Sheets, dondurulmuş başlık dışındaki bütün satırların silinmesine izin vermez.
  if (t.sekme.getMaxRows() - satirlar.length < 2) t.sekme.insertRowsAfter(t.sekme.getMaxRows(), 1);
  for (let i = 0; i < satirlar.length;) { // bitişik satırlar tek çağrıda
    let n = 1;
    while (satirlar[i + n] === satirlar[i] - n) n++;
    t.sekme.deleteRows(satirlar[i] - n + 1, n);
    i += n;
  }
}
/** Kayıtlarda yalnızca ad durur: adsız ya da adı başka bir üyeyle aynı olan kişi, kaydın sahibi sayılmaz. */
function kendiKaydi_(u, ad) {
  const ben = normMetin(u.adSoyad);
  return u.adSoyad !== ADSIZ && normMetin(ad) === ben && uyeler_().filter((x) => normMetin(x.adSoyad) === ben).length === 1;
}
function silmeDenetle_(izinli) { if (!izinli) throw new ApiHata_('FORBIDDEN', 'Bu kaydı silme yetkin yok.'); }

function tekSil_(anahtar, d, izin) {
  const id = idAl_(d);
  const t = tabloOku_(anahtar);
  const k = kayitBul_(t, id);
  if (izin) silmeDenetle_(izin(k));
  tabloSil_(t, [k]);
  return { silinen: id };
}
function fikirSil_(d, u) { return tekSil_('fikir', d, (k) => orgYkMi_(u) || kendiKaydi_(u, k.veri.oneren)); }
function ihtiyacSil_(d, u) { return tekSil_('ihtiyac', d, (k) => u.rol === 'YK' || kendiKaydi_(u, k.veri.kisi)); }
function kisiSil_(d) { return tekSil_('kisiler', d); }
function finansSil_(d) { return tekSil_('finans', d); }

/** Kişileriyle birlikte siler; aynı firma tabloda ikinci kez yazılıysa kişiler kalan satırındır. */
function sponsorSil_(d, u) {
  const t = tabloOku_('sponsor');
  const k = kayitBul_(t, idAl_(d));
  const kt = tabloOku_('kisiler');
  const kisiler = t.kayitlar.some((x) => x !== k && x.temelId === k.temelId) ? [] : kt.kayitlar.filter((x) => x.veri.sirketId === k.temelId);
  silmeDenetle_(orgYkMi_(u) || (kendiKaydi_(u, k.veri.arastiran) && !kisiler.length));
  if (kisiler.length) tabloSil_(kt, kisiler);
  tabloSil_(t, [k]);
  return { silinen: k.id, kisi: kisiler.length };
}
/** Görevin bildirimleri de silinir; zildeki bağlantı boşa çıkmasın. */
function gorevSil_(d, u) {
  const t = tabloOku_('isler');
  const k = kayitBul_(t, idAl_(d));
  silmeDenetle_(gorevKapsami_(u).indexOf(gorevEkibi_(k)) >= 0);
  const bt = tabloOku_('bildirimler');
  const b = bt.kayitlar.filter((x) => x.veri.baglanti === '#/isler?gorev=' + k.id);
  if (b.length) tabloSil_(bt, b);
  tabloSil_(t, [k]);
  return { silinen: k.id };
}

// ===================================================================================
// 11. Bildirimler ve OneSignal
// ===================================================================================

function bildirimListe_(d, u) {
  const ekipler = gorunurEkipler_(u);
  const enEski = gunNo_(bugun_()) - 60;
  const ben = normMetin(u.nickname);
  const bana = (v) => v.hedefTur === 'herkes'
    || (v.hedefTur === 'kisi' && normMetin(v.hedef) === ben)
    || (v.hedefTur === 'ekip' && ekipler.indexOf(v.hedef) >= 0)
    || (v.hedefTur === 'rol' && v.hedef === u.rol);
  const l = tabloOku_('bildirimler').kayitlar.filter((k) => { const g = gunNo_(k.veri.tarih); return g != null && g >= enEski && bana(k.veri); });
  return {
    items: yenidenEskiye_(l, (k) => numara_(k.id)).slice(0, 50).map((k) => ({
      id: k.id, tarih: k.veri.tarih, tur: k.veri.tur, baslik: k.veri.baslik, mesaj: k.veri.mesaj,
      baglanti: k.veri.baglanti.slice(0, 2) === '#/' ? k.veri.baglanti : '',
    })),
  };
}

/** Kilit altında çağrılır. */
function bildirimYaz_(l) {
  if (!l.length) return;
  const t = tabloOku_('bildirimler');
  const n = sonrakiNo_(t, 'B-');
  const simdi = simdi_();
  tabloEkle_(t, l.map((b, i) => Object.assign({ id: noYaz_('B-', n + i), tarih: simdi }, b)));
}

/** Görevi görebilen aktif sorumlular; hiç yoksa ekip. Görme yetkisi olmayana görev başlığı gitmez. */
function gorevHedefi_(k) {
  const adlar = new Set(sorumluListesi_(k.veri.sorumlular).map(normMetin));
  const ekip = gorevEkibi_(k);
  const kisiler = uyeler_().filter((x) => x.aktif && adlar.has(normMetin(x.adSoyad)) && gorunurEkipler_(x).indexOf(ekip) >= 0);
  return {
    kisiler: kisiler, ekip: ekip,
    satirlar: kisiler.length ? kisiler.map((x) => ({ hedefTur: 'kisi', hedef: x.nickname })) : [{ hedefTur: 'ekip', hedef: ekip }],
  };
}

/** Kapsamında bu ekip olan aktif kaptanlar; ortak ekiplerde kaptan yoksa YK. */
function ekipKaptanlari_(ekip) {
  const l = uyeler_().filter((x) => x.aktif && x.rol === 'Kaptan' && gorevKapsami_(x).indexOf(ekip) >= 0);
  return l.length || (ekip !== TUM_TAKIM && ekip !== YONETIM) ? l : uyeler_().filter((x) => x.aktif && x.rol === 'YK');
}

/** Görevi atayan; adı tek bir üyeyi göstermiyorsa, üye pasifse ya da ekibi artık göremiyorsa null. */
function gorevAtayani_(k) {
  const ad = normMetin(k.veri.atayan);
  const l = uyeler_().filter((x) => x.adSoyad !== ADSIZ && normMetin(x.adSoyad) === ad);
  return l.length === 1 && l[0].aktif && gorunurEkipler_(l[0]).indexOf(gorevEkibi_(k)) >= 0 ? l[0] : null;
}

/**
 * Güncellemenin doğurduğu bildirimler: [{ bildirim, pushMesaji, kisiler }]. `eski` önceki değerler, `k` yeni hâldir.
 * Telefona atama (kişiye) ve tamamlanma (kaptana) gider; `pushMesaji` boş olanlar yalnızca zile yazılır.
 * Yalnızca kişiye gider, ekibe düşmez. Kişi başına tek bildirim; aynı görevde aynı tür bildirimi bugün alan yeniden almaz (sorunda süre SORUN_SUSTURMA_DK).
 */
function gorevOlaylari_(eski, k, u) {
  const v = k.veri;
  const gecti = (durum) => v.durum === durum && eski.durum !== durum;
  const adaylar = []; // öncelik sırasıyla
  if (gecti('Sorun Yaşandı')) {
    const harfler = Array.from(v.not.replace(/\s+/g, ' ').trim());
    const not = harfler.length > 140 ? harfler.slice(0, 139).join('').trim() + '…' : harfler.join('');
    adaylar.push({
      tur: 'sorun', baslik: 'Sorun yaşandı: ', mesaj: 'Bildiren: ' + u.adSoyad + (not ? '. Not: ' + not : ''),
      kisiler: ekipKaptanlari_(gorevEkibi_(k)).concat(gorevAtayani_(k) || []),
    });
  }
  if (gecti('Tamamlandı')) {
    const b = { tur: 'tamamlandi', baslik: 'Görev tamamlandı: ', mesaj: 'Tamamlayan: ' + u.adSoyad };
    adaylar.push(
      Object.assign({ pushMesaji: b.mesaj, kisiler: ekipKaptanlari_(gorevEkibi_(k)) }, b),
      Object.assign({ kisiler: [].concat(gorevAtayani_(k) || []) }, b), // kaptan değilse yalnızca zilde
    );
  }
  const onceki = new Set(sorumluListesi_(eski.sorumlular).map(normMetin));
  const eklenen = new Set(sorumluListesi_(v.sorumlular).map(normMetin).filter((ad) => !onceki.has(ad)));
  if (eklenen.size) {
    const mesaj = v.sonTarih ? 'Son tarih ' + v.sonTarih : 'Son tarih yok';
    adaylar.unshift({ // kişi başına tek bildirim; telefona giden atama öne geçer
      tur: 'gorev', baslik: 'Sana görev atandı: ', mesaj: mesaj, pushMesaji: mesaj,
      kisiler: gorevHedefi_(k).kisiler.filter((x) => x.adSoyad !== ADSIZ && eklenen.has(normMetin(x.adSoyad))),
    });
  }

  const kisi = (x) => normMetin(x.nickname);
  const alan = new Set([kisi(u)]);
  if (!adaylar.some((a) => a.kisiler.some((x) => !alan.has(kisi(x))))) return [];
  const baglanti = '#/isler?gorev=' + k.id;
  const bugun = bugun_();
  const sorunMesaji = (adaylar.find((a) => a.tur === 'sorun') || { mesaj: '' }).mesaj; // notu değişen sorun yeni sorundur
  const yazilmis = new Set(tabloOku_('bildirimler').kayitlar.map((b) => b.veri)
    .filter((b) => b.baglanti === baglanti && b.hedefTur === 'kisi' && b.tarih.slice(0, 10) === bugun
      // Aynı gün yeniden çıkan sorun kaçmasın; yalnızca kısa süreli ileri geri oynatma susturulur.
      && (b.tur !== 'sorun' || (b.mesaj === sorunMesaji && zamanSirasi_(simdi_()) - zamanSirasi_(b.tarih) < SORUN_SUSTURMA_DK)))
    .map((b) => b.tur + '|' + normMetin(b.hedef)));
  return adaylar.map((a) => ({
    bildirim: { tur: a.tur, baslik: a.baslik + v.gorev, mesaj: a.mesaj, baglanti: baglanti, olusturan: u.adSoyad },
    pushMesaji: a.pushMesaji,
    kisiler: a.kisiler.filter((x) => {
      if (alan.has(kisi(x)) || yazilmis.has(a.tur + '|' + kisi(x))) return false;
      alan.add(kisi(x));
      return true;
    }),
  })).filter((o) => o.kisiler.length);
}

/** Alıcılar OneSignal kişi kimliğiyle (`external_id`) seçilir. Etiketler kişinin bütün cihazlarında ortaktır; biri silinince hepsi susardı. */
const kisiKimlikleri_ = (kisiler) => Array.from(new Set(kisiler.map((x) => normMetin(x.nickname)).filter(Boolean)));
/**
 * Ekip bildirimi, o an aktif olan üyelere tek tek gider; pasif yapılan üyenin telefonu hemen susar.
 * Boş dizi "alıcı yok" demektir ve gönderilmez (alıcısız istek hata verir).
 */
function ekipKimlikleri_(ekip) {
  const l = uyeler_().filter((x) => {
    if (!x.aktif) return false;
    const e = asilEkip_(x);
    if (ekip === TUM_TAKIM) return true;
    if (ekip === YONETIM) return e === YONETIM || x.rol === 'YK';
    return e === ekip || (e === 'Mekanik' && MEKANIK_EKIPLER.indexOf(ekip) >= 0);
  });
  return kisiKimlikleri_(l);
}

function pushAyari_() {
  const appId = ozellik_('ONESIGNAL_APP_ID');
  const anahtar = ozellik_('ONESIGNAL_REST_KEY');
  return appId && anahtar ? { appId: appId, anahtar: anahtar, adres: ozellik_('APP_URL').replace(/\/*$/, '/') } : null;
}

/** Görev birine atanmışsa push yalnızca ona gider; bildirimi kapalıysa ekibe düşmez, görevi zilde görür. Kimseye atanmamışsa ekibe gider. */
function gorevPush_(b, hedef) {
  if (!pushAyari_()) return 'kapali';
  const kisiye = hedef.kisiler.length > 0;
  const s = pushGonder_([{ bildirim: b, alicilar: kisiye ? kisiKimlikleri_(hedef.kisiler) : ekipKimlikleri_(hedef.ekip) }])[0];
  return s === 'hata' ? 'hata' : kisiye ? 'kisi' : 'ekip';
}

/**
 * Her mesaj için 'gitti' | 'alici-yok' | 'hata' döndürür, hata fırlatmaz.
 * OneSignal alıcı bulamadığında da 200 verir; mesajın oluştuğunu yalnızca dolu `id` gösterir.
 */
function pushGonder_(hepsi) {
  const ayar = pushAyari_();
  if (!ayar || !hepsi.length) return hepsi.map(() => 'hata');
  const l = hepsi.filter((x) => x.alicilar.length);
  if (l.length < hepsi.length) {
    const s = l.length ? pushGonder_(l) : [];
    return hepsi.map((x) => (x.alicilar.length ? s.shift() : 'alici-yok'));
  }
  const istekler = l.map((x) => {
    const govde = {
      app_id: ayar.appId, target_channel: 'push', include_aliases: { external_id: x.alicilar },
      headings: { en: x.bildirim.baslik, tr: x.bildirim.baslik },
      contents: { en: x.bildirim.mesaj, tr: x.bildirim.mesaj },
    };
    if (/^https?:\/\//.test(ayar.adres)) govde.url = ayar.adres + x.bildirim.baglanti;
    return {
      url: ONESIGNAL_UCU, method: 'post', contentType: 'application/json', headers: { Authorization: 'Key ' + ayar.anahtar },
      payload: JSON.stringify(govde), muteHttpExceptions: true,
    };
  });
  let yanitlar;
  try { yanitlar = UrlFetchApp.fetchAll(istekler); } catch (err) {
    console.error('[push] OneSignal\'a ulaşılamadı.');
    return l.map(() => 'hata');
  }
  return yanitlar.map((y) => {
    const kod = y.getResponseCode();
    let g = null;
    try { g = JSON.parse(y.getContentText()); } catch (err) { g = null; }
    if (kod >= 200 && kod < 300 && nesneMi_(g)) return typeof g.id === 'string' && g.id ? 'gitti' : 'alici-yok';
    console.error('[push] OneSignal yanıtı ' + kod + ': ' + String(y.getContentText()).slice(0, 300));
    return 'hata';
  });
}

/** Günlük tetikleyici: teslimine 1 gün kalan açık görev sorumlusuna (yoksa ekibe), 1 gün geciken ekibin kaptanına. */
function gunlukHatirlatma() {
  istekBaslat_();
  const yeni = kilitle_(() => {
    const bugun = bugun_();
    const bugunNo = gunNo_(bugun);
    const anahtar = (b) => [b.hedefTur, normMetin(b.hedef), b.baglanti, b.baslik].join('|');
    const yazilmis = new Set(tabloOku_('bildirimler').kayitlar.map((k) => k.veri)
      .filter((v) => v.tur === 'hatirlatma' && v.tarih.slice(0, 10) === bugun).map(anahtar));
    const mesajlar = [];
    const satirlar = [];
    tabloOku_('isler').kayitlar.forEach((k) => {
      const son = gunNo_(k.veri.sonTarih);
      if (EKIP_ADLARI.indexOf(gorevEkibi_(k)) < 0) return; // portalda görünmeyen ekip
      if (son == null || k.veri.durum === 'Tamamlandı' || k.veri.durum === 'İptal') return;
      const fark = son - bugunNo;
      if (HATIRLATMA_FARKLARI.indexOf(fark) < 0) return;
      const b = {
        tur: 'hatirlatma', baslik: (fark < 0 ? 'Görev tarihi geçti: ' : '') + k.veri.gorev, olusturan: 'Portal',
        mesaj: fark < 0 ? 'Görev bitmedi. Son tarih ' + k.veri.sonTarih : '1 gün kaldı',
        baglanti: k.id ? '#/isler?gorev=' + k.id : '#/isler',
      };
      const kaptanlar = fark < 0 ? ekipKaptanlari_(gorevEkibi_(k)) : [];
      const hedef = fark < 0 ? { kisiler: kaptanlar, satirlar: kaptanlar.map((x) => ({ hedefTur: 'kisi', hedef: x.nickname })) } : gorevHedefi_(k);
      const eklenen = hedef.satirlar.map((h) => Object.assign({}, b, h)).filter((x) => !yazilmis.has(anahtar(x)));
      if (!eklenen.length) return;
      eklenen.forEach((x) => { yazilmis.add(anahtar(x)); satirlar.push(x); });
      const kisiler = hedef.kisiler.filter((x) => eklenen.some((e) => e.hedef === x.nickname));
      mesajlar.push({ bildirim: b, alicilar: kisiler.length ? kisiKimlikleri_(kisiler) : ekipKimlikleri_(hedef.ekip) });
    });
    bildirimYaz_(satirlar);
    SpreadsheetApp.flush();
    return { mesajlar: mesajlar, satir: satirlar.length };
  });
  if (yeni.mesajlar.length && pushAyari_()) pushGonder_(yeni.mesajlar);
  Logger.log('Günlük hatırlatma: ' + yeni.mesajlar.length + ' görev, ' + yeni.satir + ' bildirim.');
}

// ===================================================================================
// 13. Atölye katılımı (SOZLESME 1.13)
// ===================================================================================

/** Sezon 1 Eylül'de başlar, 31 Ağustos'ta biter. */
function sezonBasi_(gun) {
  const t = new Date(gun * 86400000);
  return Date.UTC(t.getUTCFullYear() - (t.getUTCMonth() < 8 ? 1 : 0), 8, 1) / 86400000;
}
/** Haftanın pazartesisi; 1970-01-01 perşembedir. */
const haftaBasi_ = (gun) => gun - (gun + 3) % 7;
const gunYaz_ = (gun) => tarihYaz_(new Date(gun * 86400000));

/** Nickname'in geri çevrilemeyen, kararlı karşılığı; istemci kişiyi bununla gösterir. */
const katilimKodu_ = (nick, gizli) => hex_(Utilities.computeHmacSha256Signature('\nkatilim\n' + nick, gizli, Utilities.Charset.UTF_8)).slice(0, 24);

/**
 * Yönetenin katılımını girip gördüğü üyeler (pasifler dahil): [{ uye, nick, kod }]. YK herkesi, kaptan kendi ekibini ve kendisini.
 * Mekanikte alt departmanı boş kaptan bütün Mekaniği, alt departmanı boş üyeyi her Mekanik kaptanı görür. Görev kapsamından bağımsızdır.
 */
function katilimKapsami_(u) {
  const ben = normMetin(u.nickname);
  const gizli = tokenAnahtari_();
  const gorulen = new Set();
  return uyeler_().map((x) => ({ uye: x, nick: normMetin(x.nickname) })).filter((k) => {
    if (gorulen.has(k.nick)) return false; // aynı nickname iki satırdaysa ilki geçerlidir
    gorulen.add(k.nick);
    const x = k.uye;
    return u.rol === 'YK' || k.nick === ben || (!!u.anaDepartman && x.anaDepartman === u.anaDepartman
      && (u.anaDepartman !== 'Mekanik' || !u.altDepartman || !x.altDepartman || x.altDepartman === u.altDepartman));
  }).map((k) => Object.assign(k, { kod: katilimKodu_(k.nick, gizli) }));
}

/**
 * Liste ve toplamların ortak satır kümesi: nickname → (gün → { gun, kayit, fazla }). Nickname'i boş, tarihi okunamayan
 * ya da gelecekte olan satır hiçbir yerde sayılmaz. Aynı kişi ve güne elle ikinci satır yazılmışsa üstteki geçerlidir.
 */
function katilimTablosu_() {
  const bugun = gunNo_(bugun_());
  const kisiler = new Map();
  tabloOku_('katilim').kayitlar.forEach((k) => {
    const nick = normMetin(k.veri.nickname);
    const gun = gunNo_(k.veri.tarih);
    if (!nick || gun == null || gun > bugun) return;
    if (!kisiler.has(nick)) kisiler.set(nick, new Map());
    const g = kisiler.get(nick);
    if (g.has(gun)) g.get(gun).fazla.push(k); else g.set(gun, { gun: gun, kayit: k, fazla: [] });
  });
  return kisiler;
}

/** Dakika; saatlerden biri yoksa, okunamıyorsa ya da süre 16 saati aşıyorsa 0 (saatsiz gün). Çıkış girişten büyük değilse ertesi gündür. */
function katilimSuresi_(giris, cikis) {
  const a = dakika_(giris);
  const b = dakika_(cikis);
  if (a == null || b == null) return 0;
  const dk = b > a ? b - a : b + 1440 - a;
  return dk <= KATILIM_EN_COK_DK ? dk : 0;
}

/** Hücredeki değerlerin kullanılabilir hâli; okunamayan saat boştur. */
function katilimDegeri_(v) {
  const giris = dakika_(v.giris) == null ? '' : v.giris;
  return { giris: giris, cikis: giris && dakika_(v.cikis) != null ? v.cikis : '', not: v.not };
}

const katilimMetni_ = (y) => (y.giris ? 'giriş ' + y.giris + (y.cikis ? ', çıkış ' + y.cikis : ', çıkış yok') : 'saat yok') + (y.not ? ', not var' : '');

/** Süre, girişin yazıldığı güne aittir; gece yarısını, haftayı ya da sezonu aşsa da bölünmez. */
function katilimOzeti_(gunler, bugun) {
  const s = { hafta: { gun: 0, dk: 0, saatsiz: 0 }, sezon: { gun: 0, dk: 0, saatsiz: 0 } };
  const bas = { hafta: haftaBasi_(bugun), sezon: sezonBasi_(bugun) };
  gunler.forEach((x) => {
    const dk = katilimSuresi_(x.kayit.veri.giris, x.kayit.veri.cikis);
    Object.keys(bas).forEach((a) => {
      if (x.gun < bas[a]) return;
      s[a].gun++;
      s[a].dk += dk;
      if (!dk) s[a].saatsiz++;
    });
  });
  return s;
}

/** Bir kişinin bu sezonki günleri (yeniden eskiye) ve özeti. */
function katilimDokumu_(nick) {
  const bugun = gunNo_(bugun_());
  const gunler = katilimTablosu_().get(nick) || new Map();
  const l = Array.from(gunler.values()).filter((x) => x.gun >= sezonBasi_(bugun)).sort((a, b) => b.gun - a.gun);
  return {
    items: l.map((x) => {
      const v = x.kayit.veri;
      return Object.assign({ tarih: gunYaz_(x.gun) }, katilimDegeri_(v), { dk: katilimSuresi_(v.giris, v.cikis), ekleyen: v.ekleyen });
    }),
    ozet: katilimOzeti_(gunler, bugun), bugun: gunYaz_(bugun),
  };
}
function katilimBenim_(d, u) { return katilimDokumu_(normMetin(u.nickname)); }

const kisiBilgisi_ = (k) => ({ kod: k.kod, adSoyad: k.uye.adSoyad, ekip: asilEkip_(k.uye), pasif: !k.uye.aktif });

function katilimKisi_(d, u) {
  const kod = metinAl_(d, 'kod', 'Kişi', { zorunlu: true, enCok: 64 });
  const k = katilimKapsami_(u).find((x) => x.kod === kod);
  if (!k) throw new ApiHata_('NOT_FOUND', 'Kişi bulunamadı. Listeyi yenileyip tekrar dene.');
  return Object.assign({ kisi: kisiBilgisi_(k) }, katilimDokumu_(k.nick));
}

/** Aktif üyeler ve bu sezon kaydı olan pasif üyeler. */
function katilimToplam_(d, u) {
  const bugun = gunNo_(bugun_());
  const tablo = katilimTablosu_();
  const items = katilimKapsami_(u).map((k) => {
    const gunler = tablo.get(k.nick) || new Map();
    const ozet = katilimOzeti_(gunler, bugun);
    return Object.assign(kisiBilgisi_(k), ozet, { sonGelis: ozet.sezon.gun ? gunYaz_(Math.max.apply(null, Array.from(gunler.keys()))) : '' });
  });
  return { items: items.filter((x) => !x.pasif || x.sezon.gun), bugun: gunYaz_(bugun) };
}

function katilimTarihi_(d, zorunlu) {
  const s = tarihAl_(d, 'tarih', 'Tarih', { zorunlu: zorunlu });
  const bugun = gunNo_(bugun_());
  const gun = s ? gunNo_(s) : bugun;
  if (gun > bugun) gecersiz_('tarih', 'İleri bir tarihe katılım girilemez.');
  if (gun < sezonBasi_(bugun)) gecersiz_('tarih', 'Yalnızca bu sezonun günleri girilebilir (' + gunYaz_(sezonBasi_(bugun)) + ' ve sonrası).');
  return gun;
}

/** Kapsamdaki aktif üyeler ve o günkü kayıtları; tarih verilmezse bugün. */
function katilimGunu_(d, u) { return gunCikti_(u, katilimTarihi_(d, false)); }
function gunCikti_(u, gun) {
  const tablo = katilimTablosu_();
  const bugun = gunNo_(bugun_());
  return {
    tarih: gunYaz_(gun), bugun: gunYaz_(bugun), sezonBasi: gunYaz_(sezonBasi_(bugun)),
    items: katilimKapsami_(u).filter((k) => k.uye.aktif).map((k) => {
      const x = tablo.has(k.nick) ? tablo.get(k.nick).get(gun) : null;
      return Object.assign({ kod: k.kod, adSoyad: k.uye.adSoyad, ekip: asilEkip_(k.uye), ben: k.nick === normMetin(u.nickname), geldi: !!x },
        x ? katilimDegeri_(x.kayit.veri) : { giris: '', cikis: '', not: '' }, { ekleyen: x ? x.kayit.veri.ekleyen : '' });
    }),
  };
}

function katilimSaati_(d, ad, isim, eski) {
  if (!varMi_(d, ad)) return eski;
  const s = metinAl_(d, ad, isim, { enCok: 20 });
  if (s && dakika_(s) == null) gecersiz_(ad, isim + ' SS:DD biçiminde bir saat olmalı.');
  return s;
}

/**
 * Bir günün katılımını topluca yazar. Ya hep ya hiç: bütün kişiler doğrulanmadan tabloya dokunulmaz. Yalnızca gönderilen ve
 * değişen kişilerin satırı yazılır; kilit altında güncel tablo okunduğu için iki kaptan farklı kişileri girerken birbirini ezmez.
 */
function katilimKaydet_(d, u) {
  const gun = katilimTarihi_(d, true);
  const l = hamDeger_(d, 'kisiler');
  if (!Array.isArray(l) || !l.length || l.length > KATILIM_EN_COK_KISI) gecersiz_('kisiler', '1 ile ' + KATILIM_EN_COK_KISI + ' arasında kişi gönder.');
  const kapsam = new Map(katilimKapsami_(u).filter((k) => k.uye.aktif).map((k) => [k.kod, k]));
  const tablo = katilimTablosu_();
  const t = tabloOku_('katilim');
  const gorulen = new Set();
  const ortak = { ekleyen: u.adSoyad, kayitZamani: simdi_() };
  const eklenen = [];
  const degisen = [];
  let silinen = [];

  l.forEach((ham, i) => {
    const k = nesneMi_(ham) ? kapsam.get(ham.kod) : null;
    if (!k) throw new ApiHata_('NOT_FOUND', (i + 1) + '. kişi bulunamadı. Listeyi yenileyip tekrar dene.', { detay: { sira: i } });
    const x = tablo.has(k.nick) ? tablo.get(k.nick).get(gun) : null;
    try {
      if (gorulen.has(k.kod)) gecersiz_('kod', 'aynı kişi iki kez gönderildi.');
      gorulen.add(k.kod);
      if (typeof ham.geldi !== 'boolean') gecersiz_('geldi', 'geldi bilgisi eksik.');
      const eski = x ? katilimDegeri_(x.kayit.veri) : { giris: '', cikis: '', not: '' };
      const ekrandaki = hamDeger_(ham, 'gorulen'); // istemcinin üstünde çalıştığı kayıt
      if (ekrandaki != null && !nesneMi_(ekrandaki)) gecersiz_('gorulen', 'görülen kayıt okunamadı.');
      if (ekrandaki && ham.geldi && !x) throw new ApiHata_('CONFLICT', 'kayıt bu arada silinmiş.', { alan: 'geldi' });
      if (!ham.geldi) {
        if (ekrandaki && x && Object.keys(eski).some((a) => eski[a] !== String(ekrandaki[a] == null ? '' : ekrandaki[a]))) {
          throw new ApiHata_('CONFLICT', 'kayıt bu arada değişmiş (' + katilimMetni_(eski) + '), silinmedi.', { alan: 'geldi' });
        }
        if (x) silinen = silinen.concat(x.kayit, x.fazla);
        return;
      }
      const y = {
        giris: katilimSaati_(ham, 'giris', 'Giriş', eski.giris), cikis: katilimSaati_(ham, 'cikis', 'Çıkış', eski.cikis),
        not: varMi_(ham, 'not') ? metinAl_(ham, 'not', 'Not', { enCok: 200 }) : eski.not,
      };
      const fark = Object.keys(y).filter((a) => y[a] !== eski[a]);
      if (x && !fark.length) return;
      if (y.giris !== eski.giris || y.cikis !== eski.cikis) {
        // Gönderilmeyen saat başkasının girdiği olabilir; ikili bozuluyorsa sessizce silinmez, kayıttaki hâl söylenir.
        const kayitli = x ? ' Kayıtlı olan: ' + katilimMetni_(eski) + '.' : '';
        if (y.cikis && !y.giris) gecersiz_('giris', 'çıkış için giriş saati de gerekli.' + kayitli);
        if (y.cikis && !katilimSuresi_(y.giris, y.cikis)) gecersiz_('cikis', 'süre en fazla ' + KATILIM_EN_COK_DK / 60 + ' saat olabilir. Girişten küçük çıkış ertesi gün sayılır.' + kayitli);
      }
      if (x) {
        const veri = {}; // okunamayan hücre, o alan değişmedikçe olduğu gibi kalır
        fark.forEach((a) => { veri[a] = y[a]; });
        degisen.push({ kayit: x.kayit, veri: Object.assign(veri, ortak) });
      } else eklenen.push(Object.assign({ nickname: k.uye.nickname, kisi: k.uye.adSoyad, ekip: asilEkip_(k.uye), tarih: gunYaz_(gun) }, y, ortak));
    } catch (err) {
      if (!(err instanceof ApiHata_) || !err.zarf.alan) throw err;
      throw new ApiHata_(err.zarf.code, k.uye.adSoyad + ': ' + err.zarf.message, { alan: 'kisiler[' + i + '].' + err.zarf.alan, detay: { sira: i, kod: k.kod } });
    }
  });

  degisen.forEach((x) => { Object.assign(x.kayit.veri, x.veri); });
  katilimSatirlariYaz_(t, degisen.map((x) => x.kayit));
  if (eklenen.length) {
    const no = sonrakiNo_(t, 'V-');
    tabloEkle_(t, eklenen.map((x, i) => Object.assign({ id: noYaz_('V-', no + i) }, x)));
  }
  if (silinen.length) {
    tabloSil_(t, silinen);
    t.kayitlar = t.kayitlar.filter((k) => silinen.indexOf(k) < 0);
  }
  return gunCikti_(u, gun);
}

/** Giriş … Kayıt zamanı sütunlarını, bitişik satırları tek çağrıda yazar. */
function katilimSatirlariYaz_(t, kayitlar) {
  const alanlar = t.tanim.alanlar.slice(t.tanim.alanlar.indexOf('giris'));
  const l = kayitlar.slice().sort((a, b) => a.satir - b.satir);
  for (let i = 0; i < l.length;) {
    let n = 1;
    while (i + n < l.length && l[i + n].satir === l[i].satir + n) n++;
    t.sekme.getRange(l[i].satir, t.tanim.alanlar.length - alanlar.length + 1, n, alanlar.length)
      .setValues(l.slice(i, i + n).map((k) => alanlar.map((ad) => hucreYaz_(k.veri[ad], ad, t.tanim))));
    i += n;
  }
}

// ===================================================================================
// 12. Kurulum (Apps Script düzenleyicisinden elle çalıştırılır)
// ===================================================================================

/** Eksik dosya ve sekmeleri açar, var olana dokunmaz. Tekrar çalıştırılabilir. Sonuç yürütme günlüğündedir. */
function setup() {
  istekBaslat_();
  const rapor = [];
  let sorun = 0;
  const yaz = (iyi, metin) => { if (!iyi) sorun++; rapor.push((iyi ? '  [TAMAM] ' : '  [SORUN] ') + metin); };

  kilitle_(() => {
    const p = PropertiesService.getScriptProperties();

    rapor.push('1) Mevcut takım dosyaları');
    ['fikir', 'ihtiyac', 'sponsor'].forEach((a) => mevcutSekmeDenetle_(a, yaz));

    rapor.push('2) Portalın kendi dosyaları');
    ['uyeler', 'portal', 'finans'].forEach((a) => {
      const t = DOSYALAR[a];
      let id = String(p.getProperty(t.ozellik) || '').trim();
      let dosya;
      try {
        if (id) {
          dosya = SpreadsheetApp.openById(id);
          yaz(true, t.ad + ' zaten var, dokunulmadı: ' + dosya.getUrl());
        } else {
          dosya = SpreadsheetApp.create(t.yeniAd);
          id = dosya.getId();
          p.setProperty(t.ozellik, id); // hemen kaydedilir; kurulum yarıda kalırsa ikinci dosya açılmaz
          dosya.setSpreadsheetLocale('tr_TR');
          dosya.setSpreadsheetTimeZone(SAAT_DILIMI);
          yaz(true, t.ad + ' oluşturuldu, kimseyle paylaşılmadı: ' + dosya.getUrl());
        }
        ISTEK.dosya[a] = dosya;
      } catch (err) {
        yaz(false, id ? t.ad + ' açılamadı. Silinmiş ya da erişimin kaldırılmış olabilir. Yeni dosya açılmadı; gerekirse ' + t.ozellik + ' özelliğini düzelt.'
          : t.ad + ' oluşturulamadı: ' + err.message);
      }
    });
    ['uyeler', 'isler', 'bildirimler', 'katilim', 'finans', 'kisiler'].forEach((a) => sekmeHazirla_(a, yaz));

    rapor.push('3) Script Properties');
    if (String(p.getProperty('TOKEN_SECRET') || '').length < 32) {
      p.setProperty('TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());
      yaz(true, 'TOKEN_SECRET üretildi.');
    } else yaz(true, 'TOKEN_SECRET var.');
    ['APP_URL', 'ONESIGNAL_APP_ID', 'ONESIGNAL_REST_KEY'].forEach((a) => {
      rapor.push(p.getProperty(a) ? '  [TAMAM] ' + a + ' var.' : '  [BOŞ]   ' + a + ' girilmemiş (yalnızca push bildirimi için gerekir).');
    });
    SpreadsheetApp.flush();
  });

  rapor.push(sorun ? 'SONUÇ: ' + sorun + ' sorun var. [SORUN] satırlarını düzeltip setup() fonksiyonunu yeniden çalıştır.' : 'SONUÇ: Kurulum hazır.');
  Logger.log('Randıman Portalı kurulum raporu\n' + rapor.join('\n'));
}

/** Takımın var olan sekmesini değiştirmeden okuma ve düzenleme yetkisini sınar. */
function mevcutSekmeDenetle_(anahtar, yaz) {
  const t = SEKMELER[anahtar];
  const d = DOSYALAR[t.dosya];
  let dosya;
  try { dosya = SpreadsheetApp.openById(d.id); } catch (err) {
    yaz(false, d.ad + ' açılamadı. Dosyanın sahibinden bu hesabı Düzenleyici olarak eklemesini iste.');
    return;
  }
  ISTEK.dosya[t.dosya] = dosya;
  const sekme = dosya.getSheetByName(t.ad);
  if (!sekme) {
    yaz(false, d.ad + ' içinde "' + t.ad + '" adlı sekme yok. Var olan sekmeler: ' + dosya.getSheets().map((s) => s.getName()).join(', '));
    return;
  }
  try {
    sekme.setFrozenRows(sekme.getFrozenRows()); // aynı değeri yazar: görünüm değişmez, düzenleme yetkisi yoksa hata verir
    SpreadsheetApp.flush();
  } catch (err) {
    yaz(false, d.ad + ' yalnızca görüntülenebiliyor. Dosyanın sahibinden bu hesabı Düzenleyici yapmasını iste.');
    return;
  }
  if (sekme.getMaxColumns() < t.alanlar.length) {
    yaz(false, d.ad + ' / ' + t.ad + ': ' + t.alanlar.length + ' sütun bekleniyordu, ' + sekme.getMaxColumns() + ' var.');
    return;
  }
  const basliklar = sekme.getRange(1, 1, 1, t.alanlar.length).getValues()[0];
  yaz(true, d.ad + ' / ' + t.ad + ': açılıyor ve düzenlenebiliyor. Sütunlar: ' + basliklar.join(' | '));
}

/** Sekme yoksa ya da tamamen boşsa başlık ve biçimiyle kurar; doluysa yalnızca başlığını denetler. */
function sekmeHazirla_(anahtar, yaz) {
  const t = SEKMELER[anahtar];
  const dosya = ISTEK.dosya[t.dosya];
  const ad = DOSYALAR[t.dosya].ad + ' / ' + t.ad;
  if (!dosya) { yaz(false, ad + ' sekmesi hazırlanamadı: dosyaya erişilemiyor.'); return; }
  try {
    let sekme = dosya.getSheetByName(t.ad);
    const n = t.basliklar.length;
    if (sekme && sekme.getLastRow() > 0) {
      const eski = sekme.getMaxColumns() >= n ? sekme.getRange(1, 1, 1, n).getValues()[0].map(String) : [];
      // Yeni sürümle sona eklenen sütunların yalnızca boş başlıkları tamamlanır; dolu hücreye dokunulmaz.
      let ilkBos = eski.length;
      while (ilkBos > 0 && !eski[ilkBos - 1]) ilkBos--;
      if (ilkBos > 0 && ilkBos < n && t.basliklar.slice(0, ilkBos).every((b, i) => eski[i] === b)) {
        sekme.getRange(1, ilkBos + 1, 1, n - ilkBos).setValues([t.basliklar.slice(ilkBos)]).setFontWeight('bold');
        for (let i = ilkBos; i < n; i++) eski[i] = t.basliklar[i];
      }
      const farkli = t.basliklar.filter((b, i) => eski[i] !== b);
      yaz(!farkli.length, ad + (farkli.length ? ': başlık satırı beklenenden farklı (' + farkli.join(', ') + '). Otomatik düzeltilmedi.' : ' zaten var, dokunulmadı.'));
      if (!farkli.length && t.acilir) acilirListeKur_(sekme, t);
      return;
    }
    if (!sekme) {
      const ilk = dosya.getSheets()[0];
      // Yeni açılan dosyadaki boş "Sayfa1" yeniden adlandırılır; takım dosyasındaki boş sekmelere dokunulmaz.
      sekme = !DOSYALAR[t.dosya].id && dosya.getSheets().length === 1 && ilk.getLastRow() === 0 ? ilk.setName(t.ad) : dosya.insertSheet(t.ad);
    }
    sekme.getRange(1, 1, 1, n).setValues([t.basliklar]).setFontWeight('bold');
    sekme.setFrozenRows(1);
    const satir = sekme.getMaxRows() - 1;
    sekme.getRange(2, 1, satir, n).setNumberFormat('@');
    (t.para || []).forEach((a) => sekme.getRange(2, t.alanlar.indexOf(a) + 1, satir, 1).setNumberFormat('#,##0.00'));
    if (t.acilir) acilirListeKur_(sekme, t);
    SpreadsheetApp.flush();
    yaz(true, ad + ' sekmesi kuruldu.');
  } catch (err) {
    yaz(false, ad + ' sekmesi hazırlanamadı: ' + err.message);
  }
}

/** Yalnızca listesi olmayan sütuna eklenir; elle değiştirilmiş liste korunur. */
function acilirListeKur_(sekme, t) {
  for (const a of Object.keys(t.acilir)) {
    const sutun = t.alanlar.indexOf(a) + 1;
    if (sekme.getRange(2, sutun).getDataValidation()) continue;
    sekme.getRange(2, sutun, sekme.getMaxRows() - 1, 1)
      .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(t.acilir[a], true).setAllowInvalid(false).build());
  }
}

/** Günlük hatırlatmayı her gün 09:00-10:00 arasına kurar; kuruluysa yenisini açmaz, fazlasını siler. */
function tetikleyiciKur() {
  const l = ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'gunlukHatirlatma');
  l.slice(1).forEach((t) => ScriptApp.deleteTrigger(t));
  if (!l.length) ScriptApp.newTrigger('gunlukHatirlatma').timeBased().everyDays(1).atHour(9).inTimezone(SAAT_DILIMI).create();
  Logger.log(l.length ? 'Günlük hatırlatma zaten kuruluydu.' : 'Günlük hatırlatma kuruldu: her gün 09:00-10:00 arasında çalışır.');
}
