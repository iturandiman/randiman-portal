'use strict';
/**
 * Uydurma test verisi. Tarihler çalıştırıldığı güne göre üretilir.
 *   olustur()      → API biçiminde nesneler (stub sunucu kullanır)
 *   kur(gas)       → aynı veriyi gas-mock tablolarına ve Script Properties'e yazar
 *   VEKTORLER      → sirketIdUret / alanAdi / normMetin için beklenen sonuçlar
 */
const crypto = require('node:crypto');
const T = require('../js/core/teams.js');
const D = require('../js/core/dates.js');

const SIFRE = 'deneme-123';
const uye = (nickname, adSoyad, anaDepartman, altDepartman, rol, aktif = 'Evet') => ({ nickname, sifre: SIFRE, adSoyad, anaDepartman, altDepartman, rol, aktif });
const UYELER = [
  uye('uye.sasi', 'Aylin Taşkın', 'Mekanik', 'Şasi ve Kompozit', 'Üye'),
  uye('kaptan.sasi', 'Kerem Ulusoy', 'Mekanik', 'Şasi ve Kompozit', 'Kaptan'),
  uye('uye.tasit', 'Tuna Erbil', 'Mekanik', 'Taşıt Dinamiği', 'Üye'),
  uye('uye.guc', 'Onur Yazgan', 'Mekanik', 'Güç Aktarım', 'Üye'),
  uye('kaptan.mekanik', 'Selin Karaca', 'Mekanik', '', 'Kaptan'), // alt departman boş: üç mekanik ekip
  uye('uye.elektronik', 'Bora Şimşek', 'Elektronik & Yazılım', '', 'Üye'),
  uye('kaptan.elektronik', 'Naz Gündoğdu', 'Elektronik & Yazılım', '', 'Kaptan'),
  uye('uye.org', 'Ece Toprak', 'Organizasyon', '', 'Üye'),
  uye('kaptan.org', 'İpek Işıldak', 'Organizasyon', '', 'Kaptan'),
  uye('yk', 'Cem Alkan', 'YK', '', 'YK'),
  uye('yk.uye', 'Lara Özbek', 'YK', '', 'Üye'), // YK departmanı yetki vermez, rol verir
  uye('pasif', 'Pelin Duru', 'Organizasyon', '', 'Üye', 'Hayır'),
];

function ekiplerHesapla(u) {
  if (u.rol === 'YK') return T.EKIP_ADLARI.slice();
  const e = [];
  if (u.anaDepartman === 'Mekanik') {
    if (T.MEKANIK_EKIPLER.includes(u.altDepartman)) e.push(u.altDepartman);
    else if (!u.altDepartman && u.rol === 'Kaptan') e.push(...T.MEKANIK_EKIPLER);
  } else if (u.anaDepartman === 'YK') e.push('Yönetim Kurulu');
  else if (T.EKIP_ADLARI.includes(u.anaDepartman)) e.push(u.anaDepartman);
  return [...e, T.TUM_TAKIM];
}

const ozet = (onek, s) => onek + crypto.createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 10);
const fikirId = (x) => ozet('F-', [x.tarih, x.oneren, x.baslik].join('|'));
const ihtiyacId = (x) => ozet('I-', [x.tarih, x.kisi, x.ihtiyac].join('|'));
const no = (onek, n) => `${onek}-${String(n).padStart(4, '0')}`;
const SPONSOR_ALANLARI = ['firma', 'sektor', 'web', 'faaliyet', 'urun', 'baglanti', 'destek', 'kisi', 'unvan', 'eposta', 'telefon', 'kaynak', 'iletisimKaynak', 'tarih', 'arastiran', 'durum', 'oncelik', 'notlar'];

function olustur() {
  const b = D.bugun();
  const g = (n) => D.format(b + n);
  const pzt = D.haftaBasi(b);

  let gn = 0;
  const gorev = (ekip, ad, son, durum, ek = {}) => ({
    id: no('G', ++gn), ekip, gorev: ad, aciklama: '', sorumlular: [], atayan: 'Cem Alkan', sonTarih: son === null ? '' : D.format(son),
    durum, bitisTarihi: '', oncelik: 'Orta', not: '', denetleyen: '', geriBildirim: '', sonGuncelleme: `${g(-2)} 18:04`, baslangic: son === null ? g(-4) : D.format(son - 3 - (gn * 5) % 13), ...ek,
  });
  const [SASI, TASIT, GUC, ORG, YK, TUM] = T.EKIP_ADLARI;
  const ELK = 'Elektronik & Yazılım'; // İş Takip'ten kaldırılan ekip: satırları kalır, kimseye görünmez
  const gorevler = [
    gorev(SASI, 'Ön kule bağlantı braketi', b + 3, 'Yapılıyor', { aciklama: '3 mm S355 sac.\nDelik toleransı H8.', sorumlular: ['Aylin Taşkın', 'Kerem Ulusoy'], atayan: 'Kerem Ulusoy', oncelik: 'Yüksek' }),
    gorev(SASI, 'Karbon ön panel kalıbı', b + 4, 'Beklemede', { sorumlular: ['Aylin Taşkın'] }),
    gorev(SASI, 'Roll cage kaynak kontrol listesi', b, 'Yapılıyor', { sorumlular: ['Kerem Ulusoy'], oncelik: 'Acil' }),
    gorev(SASI, 'Alt tabla sacı lazer kesim dosyası', b - 1, 'Sorun Yaşandı', { sorumlular: ['Aylin Taşkın'], not: 'Kesimci DXF sürümünü açamadı.' }),
    gorev(SASI, 'Koltuk bağlantı ayakları', b - 12, 'Beklemede', { sorumlular: ['Kerem Ulusoy'] }),
    gorev(SASI, 'Pedal kutusu ölçü alma', b - 6, 'Tamamlandı', { bitisTarihi: g(-7), denetleyen: 'Selin Karaca', geriBildirim: 'Ölçüler net, teşekkürler.' }),
    gorev(SASI, 'Eski kaporta sökümü', b + 2, 'İptal'),
    gorev(SASI, 'Boya firması araştırması', null, 'Beklemede'),
    // Aynı haftada dörtten fazla görev: "N görev daha"
    ...['Salıncak burcu ölçüleri', 'Amortisör üst bağlantısı', 'Rot başı seçimi', 'Fren hattı şeması', 'Direksiyon kutusu montajı', 'Bijon saplaması siparişi']
      .map((ad, i) => gorev(TASIT, ad, pzt + i, i < 2 ? 'Tamamlandı' : 'Yapılıyor', { sorumlular: ['Tuna Erbil'], bitisTarihi: i < 2 ? D.format(Math.min(b, pzt + i + 1)) : '' })),
    gorev(GUC, 'CVT kasnak ağırlık denemesi', b + 1, 'Yapılıyor', { sorumlular: ['Onur Yazgan'], oncelik: 'Yüksek' }),
    gorev(GUC, 'Redüktör gövdesi analiz raporunun gözden geçirilip danışman hocaya gönderilecek son hâlinin hazırlanması', b + 40, 'Beklemede', { sorumlular: ['Onur Yazgan', 'Dışarıdan Destek'] }),
    gorev(ELK, 'Telemetri kartı lehimleme', b + 6, 'Yapılıyor', { sorumlular: ['Bora Şimşek'] }),
    gorev(ELK, 'Kill switch kablolaması <b>test</b> & "kontrol"', b - 3, 'Yapılıyor', { sorumlular: ['Bora Şimşek', 'Naz Gündoğdu'], oncelik: 'Acil' }),
    gorev(ORG, 'Sponsor sunumu güncellemesi', b + 2, 'Yapılıyor', { sorumlular: ['Ece Toprak'], atayan: 'İpek Işıldak' }),
    gorev(ORG, 'Yılbaşı paylaşımı', b + 8, 'Beklemede', { sorumlular: ['İpek Işıldak'] }),
    gorev(YK, 'Yarışma kayıt ücreti onayı', b + 5, 'Beklemede', { sorumlular: ['Cem Alkan'], oncelik: 'Acil' }),
    gorev(TUM, 'Atölye genel temizliği', b + 1, 'Beklemede', { aciklama: 'Herkes kendi tezgâhından sorumlu.' }),
    gorev(TUM, 'Kural kitapçığı sınavı', b + 21, 'Beklemede'),
  ].reverse();

  const fikirler = [
    { tarih: `${g(-1)} 21:15`, oneren: 'Ece Toprak', baslik: 'Gece atölyesinden kareler', format: 'Carousel', kategori: 'Ekip Kültürü', detay: 'Geç saatte çalışan ekiplerin fotoğrafları.', link: '', materyal: '', durum: 'Fikir' },
    { tarih: `${g(-3)} 14:35`, oneren: 'Aylin Taşkın', baslik: 'Kaynak geçişli Reels', format: 'Reels', kategori: 'Atölye', detay: 'Kaynak kıvılcımından araca geçiş.', link: 'https://www.instagram.com/iturandiman/', materyal: '', durum: 'Planlandı' },
    { tarih: `${g(-9)} 09:02`, oneren: 'Bora Şimşek', baslik: 'CVT nasıl çalışır?', format: 'Post', kategori: 'Teknik / Ar-Ge', detay: 'Üç görselde sade anlatım.', link: '', materyal: 'Çizimler Drive\'da', durum: 'Paylaşıldı' },
    { tarih: `${g(-20)} 17:40`, oneren: '<img src=x onerror=alert(1)>', baslik: '<script>alert("xss")</script>', format: 'Story', kategori: 'Yarışma', detay: '"><svg onload=alert(1)>', link: 'javascript:alert(1)', materyal: '', durum: 'Fikir' },
  ].map((x) => ({ id: fikirId(x), ...x }));

  const ihtiyaclar = [
    { tarih: g(-1), ihtiyac: '125 mm kesme diski', ekip: 'Şasi', onem: 'Acil', aciklama: '25 adet, paslanmaz için.', link: 'https://www.example.com/disk', kisi: 'Kerem Ulusoy', durum: 'Bekliyor' },
    { tarih: g(-4), ihtiyac: 'M8 lokma takımı', ekip: 'Taşıt Dinamiği', onem: 'Yüksek', aciklama: '1/4 tahrik, 6 köşe.', link: '', kisi: 'Tuna Erbil', durum: 'Sipariş Verildi' },
    { tarih: g(-15), ihtiyac: 'Lehim teli', ekip: 'Elektronik & Yazılım', onem: 'Orta', aciklama: '0,8 mm, 250 g.', link: '', kisi: 'Bora Şimşek', durum: 'Alındı' },
  ].map((x) => ({ id: ihtiyacId(x), ...x }));

  const firma = (ad, ek) => ({ ...Object.fromEntries(SPONSOR_ALANLARI.map((a) => [a, ''])), firma: ad, sektor: 'Genel Sanayi', tarih: g(-10), arastiran: 'Ece Toprak', durum: 'İletişime Geçilmedi', oncelik: 'Orta', ...ek });
  const sponsorlar = [
    firma('Anka Çelik A.Ş.', { sektor: 'Makine ve İmalat', web: 'https://www.ankacelik.example', baglanti: 'Roll cage borusu verebilir.', destek: 'Ayni', kisi: 'Derya Akın', unvan: 'Kurumsal İletişim', eposta: 'derya.akin@ankacelik.example', telefon: '+90 212 000 00 00', oncelik: 'Yüksek', durum: 'Yanıt Bekleniyor' }),
    firma('Volta Batarya Teknolojileri Ltd. Şti.', { sektor: 'Enerji ve Batarya', web: 'voltabatarya.example', baglanti: 'Telemetri bataryası.', destek: 'Ayni, teknik destek', tarih: g(-14) }),
    firma('Işık & Oğulları San. ve Tic.', { baglanti: 'CNC işleme desteği.', tarih: g(-30), arastiran: 'İpek Işıldak', durum: 'Olumlu' }),
  ].map((x) => ({ id: T.sirketIdUret(x.firma), sirketId: T.sirketIdUret(x.firma), ...x }));

  const kisi = (id, firmaAdi, adSoyad, eposta, gorevi, kaynak, durum) => ({
    id, sirketId: T.sirketIdUret(firmaAdi), sirket: firmaAdi, adSoyad, eposta, gorev: gorevi, kaynak, telefon: '', linkedin: '', durum, not: '',
    ekleyen: 'Ece Toprak', tarih: g(-5), sonGuncelleme: `${g(-5)} 12:10`,
  });
  const kisiler = [
    kisi('K-7c21e0f4', 'Anka Çelik A.Ş.', 'Derya Akın', 'derya.akin@ankacelik.example', 'Kurumsal İletişim Müdürü', 'Apollo', 'Mail Atıldı'),
    kisi('K-1a90bb3c', 'Anka Çelik A.Ş.', 'Levent Soylu', 'levent.soylu@ankacelik.example', 'Satın Alma Uzmanı', 'Clay', 'Mail Atılmadı'),
    kisi('K-55d0e7a2', 'Volta Batarya Teknolojileri Ltd. Şti.', 'Melis Yalın', 'melis@voltabatarya.example', 'İnsan Kaynakları', 'Lusha', 'Olumlu'),
  ];

  let mn = 0;
  const hareket = (gun, tur, kaynakKasa, hedefKasa, tutar, ek = {}) => ({
    id: no('M', ++mn), tarih: g(gun), tur, kaynakKasa, hedefKasa, tutar, fisDurumu: '', kategori: '', aciklama: '', yapan: '', fisLinki: '',
    ekleyen: 'Cem Alkan', kayitZamani: `${g(gun)} 19:20`, durum: 'Geçerli', iptalEden: '', iptalZamani: '', iptalNedeni: '', ...ek,
  });
  const hareketler = [
    hareket(-60, 'Gelir', '', 'Maden Vakfı', 5000000, { aciklama: 'Dönem başı bütçesi' }),
    hareket(-45, 'Gelir', '', 'Nakit', 750050, { aciklama: 'Üye aidatları' }),
    hareket(-30, 'Transfer', 'Maden Vakfı', 'Nakit', 1000000, { aciklama: 'Atölye harcamaları için' }),
    hareket(-20, 'Harcama', 'Nakit', '', 125075, { fisDurumu: 'Fişli', kategori: 'Malzeme', aciklama: 'Rulman seti', yapan: 'Kerem Ulusoy', fisLinki: 'https://drive.google.com/file/d/ornek' }),
    hareket(-8, 'Harcama', 'Nakit', '', 40000, { fisDurumu: 'Fişsiz', kategori: 'Ulaşım', aciklama: 'Malzeme nakliyesi', yapan: 'Tuna Erbil' }),
    hareket(-5, 'Harcama', 'Maden Vakfı', '', 899999, { fisDurumu: 'Fişli', kategori: 'Yarışma ve Kayıt', aciklama: 'Kayıt ön ödemesi', yapan: 'Cem Alkan' }),
    hareket(-4, 'Harcama', 'Nakit', '', 500000, { fisDurumu: 'Fişsiz', kategori: 'Diğer', aciklama: 'Yanlış girilen kayıt', yapan: 'Cem Alkan', durum: 'İptal', iptalEden: 'Cem Alkan', iptalZamani: `${g(-3)} 10:00`, iptalNedeni: 'İki kez girilmiş' }),
  ].reverse();

  let bn = 0;
  const bildirim = (gun, tur, baslik, mesaj, hedefTur, hedef, baglanti) => ({ id: no('B', ++bn), tarih: `${g(gun)} 18:04`, tur, baslik, mesaj, hedefTur, hedef, baglanti, olusturan: 'Cem Alkan' });
  const bildirimler = [
    bildirim(-6, 'duyuru', 'Portal açıldı', 'Tüm takım araçları artık tek yerde.', 'herkes', '', '#/genel'),
    bildirim(-2, 'gorev', 'Yeni görev: Ön kule bağlantı braketi', `Son tarih ${g(3)}`, 'kisi', 'uye.sasi', '#/isler?gorev=G-0001'),
    bildirim(-2, 'gorev', 'Yeni görev: Atölye genel temizliği', `Son tarih ${g(1)}`, 'ekip', TUM, '#/isler'),
    bildirim(-1, 'hatirlatma', 'Yarışma kayıt ücreti onayı', '5 gün kaldı', 'rol', 'YK', '#/isler'),
  ].reverse();

  // Katılım: son 25 gün, bugün hariç. uye.guc ve yk.uye'nin kaydı yoktur.
  let vn = 0;
  const katilim = [];
  const katil = (nickname, gun, giris = '', cikis = '', not = '', ekleyen = 'Cem Alkan') => {
    const u = UYELER.find((x) => x.nickname === nickname);
    katilim.push({ id: no('V', ++vn), nickname, kisi: u.adSoyad, ekip: T.asilEkip(u), tarih: g(gun), giris, cikis, not, ekleyen, kayitZamani: `${g(gun)} 23:10` });
  };
  katil('uye.sasi', -1, '18:00', '22:30', 'Ön kule kaynağı', 'Kerem Ulusoy');
  katil('kaptan.sasi', -1, '18:00', '', '<b>Kalıp</b> & "döküm"');
  ['uye.sasi', 'kaptan.sasi', 'uye.tasit', 'kaptan.mekanik', 'uye.elektronik', 'kaptan.elektronik', 'uye.org', 'kaptan.org', 'yk', 'pasif'].forEach((n, i) => {
    for (let gun = -25; gun < 0; gun++) {
      const t = (gun + 25) * 7 + i * 3;
      if (t % (3 + (i % 3)) || (n === 'pasif' && gun > -12)) continue;
      if (t % 4 === 1) katil(n, gun); // saati girilmemiş
      else katil(n, gun, `${13 + (t % 6)}:${t % 2 ? '30' : '00'}`, t % 5 ? `${20 + (t % 3)}:15` : '01:30');
    }
  });

  return { katilim: katilim.filter((x, i) => katilim.findIndex((y) => y.nickname === x.nickname && y.tarih === x.tarih) === i), uyeler: UYELER.map((u) => ({ ...u })), gorevler, fikirler, ihtiyaclar, sponsorlar, kisiler, hareketler, bildirimler };
}

// ---------- gas-mock tabloları ----------

const DOSYA = {
  fikir: '1kyseBEuLI3OXshclKqT-wZ5Xcb-_0IIcP86AC2T8MJA',
  atolye: '1a_8D3wXsIZ1qp4dDSxPFtJMCNTY5N6Mq3ID2ZRj1cng',
  sponsor: '19iSR-H1-pmBy93JZtO6AytGsCfd40bIhh3Hg5nJTslw',
  uyeler: 'TEST-UYELER', portal: 'TEST-PORTAL', finans: 'TEST-FINANS',
};
const BASLIKLAR = {
  'Fikir Havuzu': ['Tarih', 'Öneren', 'Başlık', 'Format', 'Kategori', 'Detay', 'Link', 'Materyal', 'Durum'],
  'İhtiyaçlar': ['Tarih', 'İhtiyaç', 'Ekip', 'Önem', 'Açıklama', 'Link', 'Kişi', 'Durum'],
  'Firma Listesi': ['Firma', 'Sektör', 'Web', 'Faaliyet', 'Ürün', 'Bağlantı', 'Destek', 'Kişi', 'Unvan', 'E-posta', 'Telefon', 'Kaynak', 'İletişim Kaynağı', 'Tarih', 'Araştıran', 'Durum', 'Öncelik', 'Notlar'],
  Sirket_Kisileri: ['ID', 'Sirket_ID', 'Sirket', 'Ad_Soyad', 'E_posta', 'Gorev', 'Kaynak', 'Telefon', 'LinkedIn', 'Iletisim_Durumu', 'Not', 'Ekleyen', 'Tarih', 'Son_Guncelleme'],
  Uyeler: ['Nickname', 'Sifre', 'Ad_Soyad', 'Ana_Departman', 'Alt_Departman', 'Rol', 'Aktif'],
  Isler: ['ID', 'Ekip', 'Görev', 'Açıklama', 'Sorumlular', 'Atayan', 'Son_Tarih', 'Durum', 'Bitiş_Tarihi', 'Öncelik', 'Not', 'Puanlama', 'Denetleyen', 'Geri_Bildirim', 'Son_Güncelleme', 'Başlangıç_Tarihi'],
  Bildirimler: ['ID', 'Tarih', 'Tur', 'Baslik', 'Mesaj', 'Hedef_Tur', 'Hedef', 'Baglanti', 'Olusturan'],
  Katilim: ['ID', 'Nickname', 'Kisi', 'Ekip', 'Tarih', 'Giris', 'Cikis', 'Not', 'Ekleyen', 'Kayit_Zamani'],
  Finans: ['ID', 'Tarih', 'Tur', 'Kaynak_Kasa', 'Hedef_Kasa', 'Tutar', 'Fis_Durumu', 'Kategori', 'Aciklama', 'Yapan', 'Fis_Linki', 'Ekleyen', 'Kayit_Zamani', 'Durum', 'Iptal_Eden', 'Iptal_Zamani', 'Iptal_Nedeni'],
};

function tablolar(v = olustur()) {
  const ters = (l, f) => l.slice().reverse().map(f); // API en yeni önce, Sheet eskiden yeniye
  return {
    'Fikir Havuzu': ters(v.fikirler, (x) => [x.tarih, x.oneren, x.baslik, x.format, x.kategori, x.detay, x.link, x.materyal, x.durum]),
    'İhtiyaçlar': ters(v.ihtiyaclar, (x) => [x.tarih, x.ihtiyac, x.ekip, x.onem, x.aciklama, x.link, x.kisi, x.durum]),
    'Firma Listesi': ters(v.sponsorlar, (x) => SPONSOR_ALANLARI.map((a) => x[a])),
    Sirket_Kisileri: ters(v.kisiler, (x) => [x.id, x.sirketId, x.sirket, x.adSoyad, x.eposta, x.gorev, x.kaynak, x.telefon, x.linkedin, x.durum, x.not, x.ekleyen, x.tarih, x.sonGuncelleme]),
    Uyeler: v.uyeler.map((x) => [x.nickname, x.sifre, x.adSoyad, x.anaDepartman, x.altDepartman, x.rol, x.aktif]),
    Isler: ters(v.gorevler, (x) => [x.id, x.ekip, x.gorev, x.aciklama, x.sorumlular.join(', '), x.atayan, x.sonTarih, x.durum, x.bitisTarihi, x.oncelik, x.not, '', x.denetleyen, x.geriBildirim, x.sonGuncelleme, x.baslangic]),
    Bildirimler: ters(v.bildirimler, (x) => [x.id, x.tarih, x.tur, x.baslik, x.mesaj, x.hedefTur, x.hedef, x.baglanti, x.olusturan]),
    Katilim: v.katilim.map((x) => [x.id, x.nickname, x.kisi, x.ekip, x.tarih, x.giris, x.cikis, x.not, x.ekleyen, x.kayitZamani]),
    Finans: ters(v.hareketler, (x) => [x.id, x.tarih, x.tur, x.kaynakKasa, x.hedefKasa, x.tutar / 100, x.fisDurumu, x.kategori, x.aciklama, x.yapan, x.fisLinki, x.ekleyen, x.kayitZamani, x.durum, x.iptalEden, x.iptalZamani, x.iptalNedeni]),
  };
}

/**
 * Tabloları gas-mock'a kurar. Var olan üç sekmede tarihler gerçek tarih hücresidir,
 * portalın açtığı sekmelerde metindir. `hazir: false` yalnızca var olan üç dosyayı
 * açar; setup() akışını sınamak için kullanılır.
 */
function kur(gas, { hazir = true } = {}) {
  const t = tablolar();
  const dosya = (id, ad, sekmeler) => gas.dosyaEkle({ id, ad, sekmeler: sekmeler.map((s) => ({
    ad: s, baslik: BASLIKLAR[s], satirlar: t[s],
    metin: !['Fikir Havuzu', 'İhtiyaçlar', 'Firma Listesi'].includes(s), // '@' biçimli sütunlar
    sayiSutunlari: s === 'Finans' ? [6] : [],
  })) });
  dosya(DOSYA.fikir, 'Post ve Reels Fikir Havuzu (26-27)', ['Fikir Havuzu']);
  dosya(DOSYA.atolye, 'Atölye İhtiyaç Listesi (26-27)', ['İhtiyaçlar']);
  dosya(DOSYA.sponsor, 'Olası Sponsor Listesi', hazir ? ['Firma Listesi', 'Sirket_Kisileri'] : ['Firma Listesi']);
  if (!hazir) return gas;
  dosya(DOSYA.uyeler, 'Uyeler (özel)', ['Uyeler']);
  dosya(DOSYA.portal, 'Randıman Portal', ['Isler', 'Bildirimler', 'Katilim']);
  dosya(DOSYA.finans, 'Randıman Finans', ['Finans']);
  gas.ozellikler({
    YK_DRIVE_URL: 'https://drive.google.com/drive/folders/deneme-yk', UYELER_SHEET_ID: DOSYA.uyeler, PORTAL_SHEET_ID: DOSYA.portal, FINANS_SHEET_ID: DOSYA.finans,
    TOKEN_SECRET: 'test-imza-anahtari-0123456789-0123456789', APP_URL: 'http://127.0.0.1/randiman-portal/',
  });
  return gas;
}

const VEKTORLER = {
  sirketIdUret: [
    ['Anka Çelik A.Ş.', 'anka-celik'], ['ANKA ÇELİK SAN. VE TİC. LTD. ŞTİ.', 'anka-celik'], ['  anka   çelik  ', 'anka-celik'],
    ['Işık & Oğulları', 'isik-ve-ogullari'], ['IŞIK VE OĞULLARI A.Ş.', 'isik-ve-ogullari'], ['Sanayi A.Ş.', 'sanayi'], ['3M', '3m'], ['', ''],
  ],
  alanAdi: [
    ['https://www.ankacelik.com.tr/iletisim', 'ankacelik.com.tr'], ['tr.firma.com', 'firma.com'], ['HTTP://WWW.Firma.COM:8080/a?b#c', 'firma.com'],
    ['linkedin.com/company/x', ''], ['firma', ''], ['192.168.1.1', ''], ['', ''], ['firma.com.', 'firma.com'],
  ],
  normMetin: [['İPEK  Işıldak', 'ipek isildak'], ['ŞEVVAL ÇAĞ', 'sevval cag'], ['Ülkü Öz', 'ulku oz'], [null, '']],
};

module.exports = { SIFRE, UYELER, DOSYA, BASLIKLAR, SPONSOR_ALANLARI, VEKTORLER, ekiplerHesapla, fikirId, ihtiyacId, olustur, tablolar, kur };
