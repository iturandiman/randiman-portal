'use strict';
/**
 * Bağımlılıksız geliştirme sunucusu. Kullanım: tests/README.md
 *   node tests/dev-server.js [--port 8080] [--stub] [--sw] [--gecikme 150]
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const seed = require('./seed.js');
const { createGas } = require('./gas-mock.js');
const T = require('../js/core/teams.js');
const D = require('../js/core/dates.js');

const KOK = path.resolve(__dirname, '..');
const GS = path.join(KOK, 'backend', 'apps_script.gs');
const ALT = '/randiman-portal/';
const arg = (ad, v) => { const i = process.argv.indexOf(`--${ad}`); return i < 0 ? v : process.argv[i + 1]; };
const bayrak = (ad) => process.argv.includes(`--${ad}`);
const PORT = Number(arg('port', 8080));
let gecikme = Number(arg('gecikme', 150));
const kopyala = (o) => JSON.parse(JSON.stringify(o));

// ================= Sözleşmeye uyan taklit sunucu (apps_script.gs yokken) =================

class Hata extends Error { constructor(code, message, ek) { super(message); this.zarf = { code, message, ...ek }; } }
const gecersiz = (alan, m) => { throw new Hata('VALIDATION', m, { alan }); };
const yasak = (m = 'Bu işlem için yetkin yok.') => { throw new Hata('FORBIDDEN', m); };

function stubOlustur() {
  const v = seed.olustur();
  const denemeler = new Map();
  const istekler = new Map();
  const bugun = () => D.format(D.bugun());
  const simdi = () => `${bugun()} ${new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())}`;
  const sonraki = (onek, l) => `${onek}-${String(Math.max(0, ...l.map((x) => Number(x.id.slice(2)) || 0)) + 1).padStart(4, '0')}`;
  const iz = (u) => crypto.createHash('sha256').update(`${u.nickname}\n${u.sifre}`).digest('hex').slice(0, 16);
  const jeton = (u) => `stub.${Buffer.from(u.nickname).toString('base64url')}.${iz(u)}`;
  const kullanici = (u) => ({ nickname: u.nickname, adSoyad: u.adSoyad, anaDepartman: u.anaDepartman, altDepartman: u.altDepartman, rol: u.rol, ekipler: seed.ekiplerHesapla(u) });
  const bul = (n) => v.uyeler.find((u) => T.normMetin(u.nickname) === T.normMetin(n));
  const S = T.VARSAYILAN_SECENEKLER;

  // Alan denetimleri; `d` istek, dönen değer temizlenmiş metindir.
  const metin = (d, ad, isim, { z = false, min = 0, max = 1000 } = {}) => {
    const s = String(d[ad] == null ? '' : d[ad]).trim();
    if (!s) { if (z) gecersiz(ad, `${isim} zorunlu.`); return ''; }
    if (s.length < min) gecersiz(ad, `${isim} en az ${min} karakter olmalı.`);
    if (s.length > max) gecersiz(ad, `${isim} en fazla ${max} karakter olabilir.`);
    return s;
  };
  const secim = (d, ad, isim, liste, { z = true, vars = '' } = {}) => {
    const s = metin(d, ad, isim, { z: z && !vars }) || vars;
    if (s && !liste.includes(s)) gecersiz(ad, `${isim} için geçerli bir seçenek seç.`);
    return s;
  };
  const url = (d, ad, isim, max) => {
    let s = metin(d, ad, isim, { max });
    if (!s) return '';
    if (/^[^\s:/?#]+\.[^\s:/?#]{2,}([/?#:]|$)/.test(s)) s = `https://${s}`;
    if (!/^https?:\/\/[^\s]+$/i.test(s)) gecersiz(ad, `${isim} geçerli bir bağlantı olmalı.`);
    return s;
  };
  const eposta = (d, ad, max = 160) => { const s = metin(d, ad, 'E-posta', { max }); if (s && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>.]{2,}$/.test(s)) gecersiz(ad, 'Geçerli bir e-posta yaz.'); return s; };
  const tarih = (d, ad, isim, { z = false, ileriYok = false } = {}) => {
    const s = metin(d, ad, isim, { z });
    if (!s) return '';
    const g = /^\d{2}\.\d{2}\.\d{4}$/.test(s) ? D.parse(s) : null;
    if (g == null) gecersiz(ad, `${isim} gg.aa.yyyy biçiminde olmalı.`);
    if (ileriYok && g > D.bugun()) gecersiz(ad, `${isim} bugünden ileri olamaz.`);
    return s;
  };
  const kayitBul = (l, d) => l.find((x) => x.id === String(d.id || '')) || (() => { throw new Hata('NOT_FOUND', 'Kayıt bulunamadı. Listeyi yenileyip tekrar dene.'); })();
  const orgYk = (u) => T.isOrgYetkili(u) || yasak();
  const ykMi = (u) => T.isYK(u) || yasak();

  // ---- Sponsor ----
  const kisiSayisi = (id) => v.kisiler.filter((k) => k.sirketId === id).length;
  const mailBekleyen = (id) => v.kisiler.filter((k) => k.sirketId === id && k.eposta && (!k.durum || k.durum === T.KISI_DURUMLARI[0])).length;
  const sponsorItem = (s, u) => (T.isOrgYetkili(u) ? { ...s, kisiSayisi: kisiSayisi(s.sirketId), mailBekleyen: mailBekleyen(s.sirketId) }
    : { ...s, kisiSayisi: 0, kisi: '', unvan: '', eposta: '', telefon: '', iletisimKaynak: '', notlar: '' });
  const firmaEslesme = (ad, web, haric) => {
    const digerleri = v.sponsorlar.filter((s) => s !== haric);
    const id = T.sirketIdUret(ad);
    const a = ad && digerleri.find((s) => s.sirketId === id);
    if (a) return { s: a, eslesme: 'ad' };
    const w = T.alanAdi(web) && digerleri.find((s) => T.alanAdi(s.web) === T.alanAdi(web));
    return w ? { s: w, eslesme: 'web' } : null;
  };
  const mukerrer = (e) => { if (e) throw new Hata('DUPLICATE', `${e.s.firma} zaten listede.`, { detay: { sirketId: e.s.sirketId, firma: e.s.firma, eslesme: e.eslesme } }); };
  const SP = {
    sektor: (d) => secim(d, 'sektor', 'Sektör', S.sponsor.sektor), web: (d) => url(d, 'web', 'Web sitesi', 300),
    faaliyet: (d) => metin(d, 'faaliyet', 'Faaliyet', { max: 300 }), urun: (d) => metin(d, 'urun', 'Ürün', { max: 300 }),
    baglanti: (d) => metin(d, 'baglanti', 'Randıman ile bağlantı', { z: true, min: 3 }), destek: (d) => metin(d, 'destek', 'Destek türü', { max: 200 }),
    kisi: (d) => metin(d, 'kisi', 'Kişi', { max: 120 }), unvan: (d) => metin(d, 'unvan', 'Unvan', { max: 120 }), eposta: (d) => eposta(d, 'eposta'),
    telefon: (d) => metin(d, 'telefon', 'Telefon', { max: 40 }), kaynak: (d) => url(d, 'kaynak', 'Kaynak', 500),
    iletisimKaynak: (d) => metin(d, 'iletisimKaynak', 'İletişim kaynağı', { max: 160 }), oncelik: (d) => secim(d, 'oncelik', 'Öncelik', S.sponsor.oncelik), notlar: (d) => metin(d, 'notlar', 'Notlar'),
  };
  const sponsorEkle = (ad, alanlar, u) => {
    const s = { ...Object.fromEntries(seed.SPONSOR_ALANLARI.map((a) => [a, ''])), id: T.sirketIdUret(ad), sirketId: T.sirketIdUret(ad), firma: ad, ...alanlar, tarih: bugun(), arastiran: u.adSoyad, durum: S.sponsor.durum[0] };
    v.sponsorlar.unshift(s);
    return s;
  };

  // ---- Görev ----
  const GA = {
    ekip: (d) => secim(d, 'ekip', 'Ekip', T.EKIP_ADLARI), gorev: (d) => metin(d, 'gorev', 'Görev', { z: true, min: 3, max: 200 }),
    aciklama: (d) => metin(d, 'aciklama', 'Açıklama', { max: 2000 }),
    sorumlular: (d) => {
      const l = d.sorumlular == null ? [] : d.sorumlular;
      if (!Array.isArray(l) || l.length > 20) gecersiz('sorumlular', 'En fazla 20 sorumlu seçebilirsin.');
      const t = [...new Set(l.map((x) => String(x).trim()).filter(Boolean))];
      if (t.some((x) => x.length < 2 || x.length > 80 || x.includes(','))) gecersiz('sorumlular', 'Sorumlu adları 2-80 karakter olmalı ve virgül içermemeli.');
      return t;
    },
    baslangic: (d) => tarih(d, 'baslangic', 'Başlangıç'), sonTarih: (d) => tarih(d, 'sonTarih', 'Son tarih'), durum: (d) => secim(d, 'durum', 'Durum', T.GOREV_DURUMLARI, { vars: 'Beklemede' }),
    oncelik: (d) => secim(d, 'oncelik', 'Öncelik', T.ONCELIKLER, { vars: 'Orta' }), not: (d) => metin(d, 'not', 'Not'), denetleyen: (d) => metin(d, 'denetleyen', 'Denetleyen', { max: 120 }),
    bitisTarihi: (d) => tarih(d, 'bitisTarihi', 'Bitiş tarihi', { ileriYok: true }), geriBildirim: (d) => metin(d, 'geriBildirim', 'Geri bildirim'),
  };
  const UYE_ALANLARI = ['durum', 'not', 'bitisTarihi'];
  const TAM_ALANLAR = Object.keys(GA);
  const secili = (d, tanim, adlar) => Object.fromEntries(adlar.filter((a) => a in d).map((a) => [a, tanim[a](d)]));
  const hepsi = (d, tanim, adlar) => Object.fromEntries(adlar.map((a) => [a, tanim[a](d)]));

  // ---- Kişi ----
  const KA = {
    adSoyad: (d) => metin(d, 'adSoyad', 'Ad Soyad', { max: 120 }), eposta: (d) => eposta(d, 'eposta'), gorev: (d) => metin(d, 'gorev', 'Görev', { max: 160 }),
    telefon: (d) => metin(d, 'telefon', 'Telefon', { max: 40 }), linkedin: (d) => url(d, 'linkedin', 'LinkedIn', 300),
  };
  const kisiCikti = ({ sirket, ...k }) => k;
  const sirketKisileri = (id) => v.kisiler.filter((k) => k.sirketId === id).map(kisiCikti);

  // ---- Finans ----
  const ozet = () => {
    const o = { toplam: 0, nakit: 0, madenVakfi: 0, gelir: 0, harcama: 0, fisli: 0, fissiz: 0 };
    const kasa = { Nakit: 'nakit', 'Maden Vakfı': 'madenVakfi' };
    for (const h of v.hareketler.filter((x) => x.durum === 'Geçerli')) {
      if (h.hedefKasa) o[kasa[h.hedefKasa]] += h.tutar;
      if (h.kaynakKasa) o[kasa[h.kaynakKasa]] -= h.tutar;
      if (h.tur === 'Gelir') o.gelir += h.tutar;
      if (h.tur === 'Harcama') { o.harcama += h.tutar; o[h.fisDurumu === 'Fişli' ? 'fisli' : 'fissiz'] += h.tutar; }
    }
    o.toplam = o.nakit + o.madenVakfi;
    return o;
  };

  const AKSIYON = {
    'auth.me': (d, u) => ({ kullanici: kullanici(u) }),
    bootstrap: (d, u) => {
      const kapsam = u.rol === 'Üye' ? [] : seed.ekiplerHesapla(u);
      return {
        kullanici: kullanici(u), bugun: bugun(), secenekler: S,
        kisiler: v.uyeler.filter((x) => x.aktif === 'Evet').map((x) => ({ adSoyad: x.adSoyad, ekip: T.asilEkip(x) }))
          .filter((x) => u.rol === 'YK' || kapsam.includes(x.ekip) || (x.ekip === 'Mekanik' && kapsam.some((e) => T.MEKANIK_EKIPLER.includes(e)))),
      };
    },
    'notifications.list': (d, u) => ({
      items: v.bildirimler.filter((b) => b.hedefTur === 'herkes' || (b.hedefTur === 'kisi' && b.hedef === u.nickname) || (b.hedefTur === 'rol' && b.hedef === u.rol) || (b.hedefTur === 'ekip' && seed.ekiplerHesapla(u).includes(b.hedef)))
        .slice(0, 50).map(({ hedefTur, hedef, olusturan, ...b }) => b),
    }),

    'ideas.list': () => ({ items: v.fikirler }),
    'ideas.create': (d, u) => {
      const x = { tarih: simdi(), oneren: u.adSoyad, baslik: metin(d, 'baslik', 'Başlık', { z: true, min: 3, max: 120 }), format: secim(d, 'format', 'Format', S.fikir.format), kategori: secim(d, 'kategori', 'Kategori', S.fikir.kategori), detay: metin(d, 'detay', 'Detay', { z: true, min: 3, max: 2000 }), link: url(d, 'link', 'Link', 500), materyal: metin(d, 'materyal', 'Materyal', { max: 500 }), durum: S.fikir.durum[0] };
      v.fikirler.unshift({ id: seed.fikirId(x), ...x });
      return { item: v.fikirler[0] };
    },
    'ideas.update': (d, u) => {
      orgYk(u);
      const x = kayitBul(v.fikirler, d);
      return { item: Object.assign(x, secili(d, { durum: () => secim(d, 'durum', 'Durum', S.fikir.durum), materyal: () => metin(d, 'materyal', 'Materyal', { max: 500 }) }, ['durum', 'materyal'])) };
    },
    'needs.list': () => ({ items: v.ihtiyaclar }),
    'needs.create': (d, u) => {
      const x = { tarih: bugun(), ihtiyac: metin(d, 'ihtiyac', 'İhtiyaç', { z: true, min: 2, max: 160 }), ekip: secim(d, 'ekip', 'Ekip', S.ihtiyac.ekip), onem: secim(d, 'onem', 'Önem', S.ihtiyac.onem), aciklama: metin(d, 'aciklama', 'Açıklama', { z: true, min: 3 }), link: url(d, 'link', 'Link', 500), kisi: u.adSoyad, durum: S.ihtiyac.durum[0] };
      v.ihtiyaclar.unshift({ id: seed.ihtiyacId(x), ...x });
      return { item: v.ihtiyaclar[0] };
    },
    'needs.update': (d, u) => { ykMi(u); return { item: Object.assign(kayitBul(v.ihtiyaclar, d), { durum: secim(d, 'durum', 'Durum', S.ihtiyac.durum) }) }; },
    'sponsors.list': (d, u) => ({ items: v.sponsorlar.map((s) => sponsorItem(s, u)), iletisimGizli: !T.isOrgYetkili(u) }),
    'sponsors.create': (d, u) => {
      const ad = metin(d, 'firma', 'Firma adı', { z: true, min: 2, max: 160 });
      const x = hepsi(d, SP, Object.keys(SP));
      mukerrer(firmaEslesme(ad, x.web));
      return { item: sponsorItem(sponsorEkle(ad, x, u), u) };
    },
    'sponsors.update': (d, u) => {
      orgYk(u);
      const x = kayitBul(v.sponsorlar, d);
      if (['firma', 'tarih', 'arastiran'].some((a) => a in d)) yasak('Firma adı, tarih ve araştıran değiştirilemez.');
      const tanim = { ...SP, durum: () => secim(d, 'durum', 'Durum', S.sponsor.durum) };
      const y = secili(d, tanim, Object.keys(tanim));
      if (y.web) mukerrer(firmaEslesme('', y.web, x));
      return { item: sponsorItem(Object.assign(x, y), u) };
    },

    'tasks.list': (d, u) => { const e = seed.ekiplerHesapla(u); return { items: v.gorevler.filter((g) => e.includes(g.ekip)), bugun: bugun() }; },
    'tasks.create': (d, u) => {
      const k = kullanici(u);
      if (!T.gorevAcabilir(k)) yasak('Görev açma yetkin yok.');
      const alan = ['ekip', 'gorev', 'aciklama', 'sorumlular', 'baslangic', 'sonTarih', 'durum', 'oncelik', 'not', 'denetleyen'];
      const x = hepsi(d, GA, alan);
      if (!T.gorevAcilabilirEkipler(k).includes(x.ekip)) yasak('Bu ekibe görev açma yetkin yok.');
      const g = { id: sonraki('G', v.gorevler), ...x, baslangic: x.baslangic || bugun(), atayan: u.adSoyad, bitisTarihi: x.durum === 'Tamamlandı' ? bugun() : '', geriBildirim: '', sonGuncelleme: simdi() };
      v.gorevler.unshift(g);
      const kisiler = v.uyeler.filter((y) => y.aktif === 'Evet' && x.sorumlular.some((s) => T.normMetin(s) === T.normMetin(y.adSoyad)));
      for (const h of kisiler.length ? kisiler.map((y) => ['kisi', y.nickname]) : [['ekip', x.ekip]]) {
        v.bildirimler.unshift({ id: sonraki('B', v.bildirimler), tarih: simdi(), tur: 'gorev', baslik: `Yeni görev: ${x.gorev}`, mesaj: x.sonTarih ? `Son tarih ${x.sonTarih}` : '', hedefTur: h[0], hedef: h[1], baglanti: `#/isler?gorev=${g.id}`, olusturan: u.adSoyad });
      }
      return { item: g, bildirim: 'kapali' };
    },
    'tasks.update': (d, u) => {
      const k = kullanici(u);
      const g = kayitBul(v.gorevler, d);
      if (!T.gorevGuncelleyebilir(k, g)) yasak('Bu ekibin görevini güncelleme yetkin yok.');
      const tam = T.gorevTamYetki(k, g);
      if (!tam && TAM_ALANLAR.some((a) => a in d && !UYE_ALANLARI.includes(a))) yasak('Yalnızca durum, not ve bitiş tarihini değiştirebilirsin.');
      const y = secili(d, GA, TAM_ALANLAR);
      if (y.ekip && y.ekip !== g.ekip && !T.gorevAcilabilirEkipler(k).includes(y.ekip)) yasak('Görevi bu ekibe taşıma yetkin yok.');
      const durum = y.durum || g.durum;
      if (durum !== 'Tamamlandı') { if (y.bitisTarihi) gecersiz('bitisTarihi', 'Bitiş tarihi yalnızca tamamlanan görevde girilir.'); y.bitisTarihi = ''; } else if (!y.bitisTarihi) y.bitisTarihi = ('bitisTarihi' in y ? '' : g.bitisTarihi) || bugun();
      return { item: Object.assign(g, y, { sonGuncelleme: simdi() }) };
    },

    'mailFinder.company': (d, u) => {
      orgYk(u);
      const s = v.sponsorlar.find((x) => x.sirketId === d.sirketId);
      if (!s) throw new Hata('NOT_FOUND', 'Şirket bulunamadı.');
      return { sirket: sponsorItem(s, u), kisiler: sirketKisileri(s.sirketId) };
    },
    'mailFinder.save': (d, u) => {
      orgYk(u);
      if (!Array.isArray(d.kisiler) || !d.kisiler.length || d.kisiler.length > 200) gecersiz('kisiler', '1 ile 200 arasında kişi seç.');
      const yeni = d.kisiler.map((k, i) => {
        try {
          const x = { ...hepsi(k, KA, Object.keys(KA)), kaynak: metin(k, 'kaynak', 'Kaynak', { max: 40 }) || 'Diğer' };
          if (!x.eposta && !(x.adSoyad && (x.telefon || x.linkedin))) gecersiz('eposta', 'E-posta ya da ad ile birlikte telefon/LinkedIn gerekli.');
          return x;
        } catch (e) { if (e.zarf && e.zarf.alan) { e.zarf.alan = `kisiler[${i}].${e.zarf.alan}`; e.zarf.message = `${i + 1}. kişi: ${e.zarf.message}`; } throw e; }
      });
      let s;
      let yeniSirket = false;
      if (d.sirketId) {
        s = v.sponsorlar.find((x) => x.sirketId === d.sirketId);
        if (!s) throw new Hata('NOT_FOUND', 'Şirket bulunamadı.');
      } else {
        const ad = metin(d, 'firma', 'Firma adı', { z: true, min: 2, max: 160 });
        const web = url(d, 'web', 'Web sitesi', 300);
        const e = firmaEslesme(ad, web);
        if (e) s = e.s; else { yeniSirket = true; s = sponsorEkle(ad, { web, sektor: secim(d, 'sektor', 'Sektör', S.sponsor.sektor, { vars: 'Genel Sanayi' }), oncelik: 'Orta', baglanti: 'Mail Bulucu ile eklendi' }, u); }
      }
      const anahtar = (k) => (k.eposta ? k.eposta.toLowerCase() : `ad:${T.normMetin(k.adSoyad)}`);
      const var_ = new Set(v.kisiler.filter((k) => k.sirketId === s.sirketId).map(anahtar));
      const atlanan = [];
      let eklenen = 0;
      for (const k of yeni) {
        if (var_.has(anahtar(k))) { atlanan.push({ eposta: k.eposta, adSoyad: k.adSoyad, sebep: 'mukerrer' }); continue; }
        var_.add(anahtar(k));
        eklenen++;
        v.kisiler.unshift({ id: `K-${crypto.randomBytes(4).toString('hex')}`, sirketId: s.sirketId, sirket: s.firma, ...k, durum: T.KISI_DURUMLARI[0], not: '', ekleyen: u.adSoyad, tarih: bugun(), sonGuncelleme: simdi() });
      }
      return { sirket: sponsorItem(s, u), yeniSirket, eklenen, atlanan, kisiler: sirketKisileri(s.sirketId) };
    },
    'mailFinder.updateContact': (d, u) => {
      orgYk(u);
      const k = kayitBul(v.kisiler, d);
      const tanim = { ...KA, not: () => metin(d, 'not', 'Not'), durum: () => secim(d, 'durum', 'Durum', T.KISI_DURUMLARI) };
      const y = secili(d, tanim, Object.keys(tanim));
      if (y.eposta && v.kisiler.some((x) => x !== k && x.sirketId === k.sirketId && x.eposta.toLowerCase() === y.eposta.toLowerCase())) throw new Hata('DUPLICATE', 'Bu e-posta bu şirkette zaten kayıtlı.');
      return { item: kisiCikti(Object.assign(k, y, { sonGuncelleme: simdi() })) };
    },

    'mailFinder.bulkStatus': (d, u) => {
      orgYk(u);
      if (!Array.isArray(d.ids) || !d.ids.length || d.ids.length > 200 || !d.ids.every((x) => typeof x === 'string' && x)) gecersiz('ids', '1 ile 200 arasında kişi seç.');
      const durum = secim(d, 'durum', 'Durum', T.KISI_DURUMLARI, { z: true });
      const l = [...new Set(d.ids)].map((id) => kayitBul(v.kisiler, { id }));
      const degisen = l.filter((k) => k.durum !== durum);
      for (const k of degisen) Object.assign(k, { durum, sonGuncelleme: simdi() });
      return { items: l.map(kisiCikti), degisen: degisen.length };
    },

    'finance.summary': (d, u) => { ykMi(u); return { ozet: ozet(), sheetUrl: 'https://docs.google.com/spreadsheets/d/TEST-FINANS/edit' }; },
    'finance.list': (d, u) => { ykMi(u); return { items: v.hareketler, ozet: ozet() }; },
    'finance.create': (d, u) => {
      ykMi(u);
      const tur = secim(d, 'tur', 'İşlem türü', T.HAREKET_TURLERI);
      const kural = { Gelir: { kaynakKasa: 0, hedefKasa: 1, fisDurumu: 0, kategori: 2, yapan: 2, fisLinki: 0 }, Harcama: { kaynakKasa: 1, hedefKasa: 0, fisDurumu: 1, kategori: 1, yapan: 1, fisLinki: 2 }, Transfer: { kaynakKasa: 1, hedefKasa: 1, fisDurumu: 0, kategori: 0, yapan: 2, fisLinki: 0 } }[tur];
      for (const [a, k] of Object.entries(kural)) if (!k && String(d[a] || '').trim()) gecersiz(a, `Bu alan ${tur} işleminde boş olmalı.`);
      const x = {
        id: sonraki('M', v.hareketler), tarih: tarih(d, 'tarih', 'Tarih', { z: true, ileriYok: true }), tur,
        kaynakKasa: secim(d, 'kaynakKasa', 'Kaynak kasa', T.KASALAR, { z: kural.kaynakKasa === 1 }), hedefKasa: secim(d, 'hedefKasa', 'Hedef kasa', T.KASALAR, { z: kural.hedefKasa === 1 }),
        tutar: Number.isInteger(d.tutar) && d.tutar >= 1 && d.tutar <= 1e11 ? d.tutar : gecersiz('tutar', 'Geçerli bir tutar gir.'),
        fisDurumu: secim(d, 'fisDurumu', 'Fiş durumu', T.FIS_DURUMLARI, { z: kural.fisDurumu === 1 }), kategori: metin(d, 'kategori', 'Kategori', { z: kural.kategori === 1, max: 60 }),
        aciklama: metin(d, 'aciklama', 'Açıklama', { z: true, min: 2, max: 500 }), yapan: metin(d, 'yapan', 'Yapan kişi', { z: kural.yapan === 1, max: 120 }), fisLinki: url(d, 'fisLinki', 'Fiş linki', 500),
        ekleyen: u.adSoyad, kayitZamani: simdi(), durum: 'Geçerli', iptalEden: '', iptalZamani: '', iptalNedeni: '',
      };
      if (tur === 'Transfer' && x.kaynakKasa === x.hedefKasa) gecersiz('hedefKasa', 'Kaynak ve hedef kasa farklı olmalı.');
      v.hareketler.unshift(x);
      const o = ozet();
      return { item: x, ozet: o, uyari: o.nakit < 0 ? 'Nakit kasası eksiye düştü.' : o.madenVakfi < 0 ? 'Maden Vakfı kasası eksiye düştü.' : '' };
    },
    'finance.void': (d, u) => {
      ykMi(u);
      const neden = metin(d, 'neden', 'İptal nedeni', { z: true, min: 3, max: 300 });
      const x = kayitBul(v.hareketler, d);
      if (x.durum === 'İptal') gecersiz('id', 'Bu kayıt zaten iptal edilmiş.');
      return { item: Object.assign(x, { durum: 'İptal', iptalEden: u.adSoyad, iptalZamani: simdi(), iptalNedeni: neden }), ozet: ozet() };
    },
  };

  function giris(d) {
    const n = metin(d, 'nickname', 'Nickname', { z: true, max: 60 });
    const sifre = String(d.sifre == null ? '' : d.sifre).trim();
    if (!sifre) gecersiz('sifre', 'Şifre zorunlu.');
    const k = T.normMetin(n);
    const s = denemeler.get(k);
    if (s && s.n >= 5 && Date.now() < s.bitis) throw new Hata('RATE_LIMITED', 'Çok fazla hatalı deneme. 15 dakika sonra tekrar dene.', { detay: { bekleSn: Math.ceil((s.bitis - Date.now()) / 1000) } });
    const u = bul(n);
    if (!u || u.sifre !== sifre || u.aktif !== 'Evet') {
      const eski = s && Date.now() < s.bitis ? s.n : 0;
      denemeler.set(k, { n: eski + 1, bitis: Date.now() + 900000 });
      throw new Hata('INVALID_CREDENTIALS', 'Nickname veya şifre hatalı.');
    }
    denemeler.delete(k);
    return { token: jeton(u), gecerlilik: D.format(D.bugun() + 30), kullanici: kullanici(u) };
  }

  return (govde) => {
    try {
      let z;
      try { z = JSON.parse(govde); } catch { throw new Hata('BAD_REQUEST', 'İstek okunamadı.'); }
      if (!z || typeof z !== 'object' || typeof z.action !== 'string') throw new Hata('BAD_REQUEST', 'İstek okunamadı.');
      const d = z.data && typeof z.data === 'object' && !Array.isArray(z.data) ? z.data : {};
      if (z.action === 'auth.login') return { ok: true, data: kopyala(giris(d)) };
      if (!Object.hasOwn(AKSIYON, z.action)) throw new Hata('UNKNOWN_ACTION', 'Bilinmeyen işlem.');
      const [, n, p] = String(z.token || '').split('.');
      const u = n && bul(Buffer.from(n, 'base64url').toString());
      if (!u || p !== iz(u) || u.aktif !== 'Evet') throw new Hata('AUTH_REQUIRED', 'Oturumun geçersiz. Tekrar giriş yap.');
      const tekrar = d.istekId && `${u.nickname}|${z.action}|${d.istekId}`;
      if (tekrar && istekler.has(tekrar)) return kopyala(istekler.get(tekrar));
      const yanit = { ok: true, data: kopyala(AKSIYON[z.action](d, u)) };
      if (tekrar) istekler.set(tekrar, yanit);
      return kopyala(yanit);
    } catch (e) {
      if (e.zarf) return { ok: false, error: e.zarf };
      console.error('[stub]', e);
      return { ok: false, error: { code: 'SERVER', message: 'Beklenmeyen bir hata oluştu.' } };
    }
  };
}

// ================= Arka uç seçimi =================

let stub = stubOlustur();
let gas = null;
let yuklenen = 0;
let yuklendi = false;

function gsHazir() {
  if (bayrak('stub')) return false;
  let zaman;
  try { zaman = fs.statSync(GS).mtimeMs; } catch { yuklendi = false; yuklenen = 0; return false; }
  if (zaman !== yuklenen) {
    yuklenen = zaman;
    try {
      if (!gas) gas = seed.kur(createGas());
      gas.yukle(fs.readFileSync(GS, 'utf8'));
      yuklendi = true;
      console.log('[api] apps_script.gs yüklendi');
    } catch (e) {
      // Yarım kaydedilmiş dosya diğer ajanları durdurmasın: son çalışan sürüm (yoksa stub) sürer.
      console.error(`[api] apps_script.gs yüklenemedi, ${yuklendi ? 'önceki sürüm' : 'stub'} kullanılıyor:`, e.message);
    }
  }
  return yuklendi;
}

function apiYanit(govde) {
  if (!gsHazir()) return stub(govde);
  const onceki = gas.gunluk.length;
  try { return gas.ham(govde); } catch (e) {
    console.error('[api]', e.stack);
    return { ok: false, error: { code: 'SERVER', message: 'Sunucu betiği hata verdi (ayrıntı dev sunucusu konsolunda).' } };
  } finally { gas.gunluk.slice(onceki).forEach((s) => console.log('[gs]', s)); }
}

// ================= HTTP =================

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.md': 'text/plain; charset=utf-8' };
const YAYIN = /^(index\.html|manifest\.json|sw\.js|OneSignalSDKWorker\.js|(yeni-uye|css|js|assets)\/[\w./-]+)$/;
let hatalar = []; // { action, code, kalan }

function yayinOzeti() {
  const h = crypto.createHash('sha1');
  const gez = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) gez(p); else h.update(`${p}${fs.statSync(p).mtimeMs}`); } };
  ['css', 'js', 'assets'].forEach((d) => gez(path.join(KOK, d)));
  for (const f of ['index.html', 'sw.js', 'manifest.json']) h.update(String(fs.statSync(path.join(KOK, f)).mtimeMs));
  return h.digest('hex').slice(0, 8);
}

function donustur(yol, icerik) {
  if (yol === 'js/config.js') {
    let s = icerik.toString('utf8');
    const yaz = (desen, yeni) => { if (!desen.test(s)) throw new Error(`config.js içinde ${desen} bulunamadı`); s = s.replace(desen, yeni); };
    yaz(/API_URL:\s*'[^']*'/, "API_URL: new URL('/api', self.location.href).href");
    if (!bayrak('sw')) yaz(/SERVICE_WORKER:\s*true/, 'SERVICE_WORKER: false');
    const os = arg('onesignal', '');
    if (os) yaz(/ONESIGNAL_APP_ID:\s*'[^']*'/, `ONESIGNAL_APP_ID: '${os.replace(/[^\w-]/g, '')}'`);
    return s;
  }
  // Dosyalar değişince yeni sürüm sayılsın
  if (yol === 'sw.js') return icerik.toString('utf8').replace(/const SURUM = '([^']*)'/, (m, x) => `const SURUM = '${x}-${yayinOzeti()}'`);
  return icerik;
}

const gonder = (res, kod, tur, govde) => { res.writeHead(kod, { 'Content-Type': tur, 'Cache-Control': 'no-store' }); res.end(govde); };
const json = (res, o, kod = 200) => gonder(res, kod, MIME['.json'], JSON.stringify(o));

function testUcu(req, res, url) {
  const q = Object.fromEntries(url.searchParams);
  switch (url.pathname.slice('/__test/'.length)) {
    case 'giris': { // ?n=yk[&rota=finans] → oturumu açıp ilgili ekrana gider
      const y = apiYanit(JSON.stringify({ action: 'auth.login', data: { nickname: q.n || 'uye.sasi', sifre: q.s || seed.SIFRE } }));
      if (!y.ok) return json(res, y, 400);
      const oturum = JSON.stringify(JSON.stringify({ token: y.data.token, kullanici: y.data.kullanici })).replace(/</g, '\\u003c');
      const hedef = JSON.stringify(`${ALT}#/${q.rota || 'genel'}`).replace(/</g, '\\u003c');
      return gonder(res, 200, MIME['.html'], `<!doctype html><meta charset="utf-8"><script>localStorage.setItem('rp:oturum',${oturum});location.replace(${hedef})</script>`);
    }
    case 'sifirla': stub = stubOlustur(); gas = null; yuklenen = 0; yuklendi = false; hatalar = []; return json(res, { ok: true });
    case 'gecikme': gecikme = Math.max(0, Number(q.ms) || 0); return json(res, { ok: true, gecikme });
    case 'hata': // ?action=tasks.list&code=SERVER[&adet=1] | ?temizle=1
      if (q.temizle) hatalar = [];
      else hatalar.push({ action: q.action || '*', code: q.code || 'SERVER', kalan: Number(q.adet) || Infinity });
      return json(res, { ok: true, hatalar: hatalar.length });
    case 'durum': return json(res, { kaynak: gsHazir() ? 'apps_script.gs' : 'stub', ...(gsHazir() ? { tablolar: gas.dokum(), formuller: gas.formuller(), push: gas.cagrilar, gunluk: gas.gunluk } : {}) });
    default: return gonder(res, 404, 'text/plain', 'yok');
  }
}

const sunucu = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/__test/')) { try { testUcu(req, res, url); } catch (e) { console.error(e); gonder(res, 500, 'text/plain', e.message); } return; }
  if (url.pathname === '/api') {
    if (req.method !== 'POST') { json(res, { ok: true, data: { servis: 'randiman-portal' } }); return; }
    const parca = [];
    req.on('data', (c) => parca.push(c));
    req.on('end', () => setTimeout(() => {
      const govde = Buffer.concat(parca).toString('utf8');
      let action = '';
      try { action = JSON.parse(govde).action; } catch { /* BAD_REQUEST'i arka uç üretir */ }
      const i = hatalar.findIndex((h) => h.kalan > 0 && (h.action === '*' || h.action === action));
      if (i >= 0) {
        const h = hatalar[i];
        h.kalan--;
        if (h.code === 'KOPUK') { req.socket.destroy(); return; }
        if (h.code === 'HTML') { gonder(res, 200, MIME['.html'], '<html>Google hata sayfası</html>'); return; }
        json(res, { ok: false, error: { code: h.code, message: `Benzetilmiş hata (${h.code}).` } });
        return;
      }
      json(res, apiYanit(govde));
    }, gecikme));
    return;
  }
  if (url.pathname === '/' || url.pathname === ALT.slice(0, -1)) { res.writeHead(302, { Location: ALT }); res.end(); return; }
  if (!url.pathname.startsWith(ALT)) { gonder(res, 404, 'text/plain', '404'); return; }
  let yol;
  try { yol = decodeURIComponent(url.pathname.slice(ALT.length)) || 'index.html'; if (yol.endsWith('/')) yol += 'index.html'; } catch { yol = ''; }
  const tam = path.join(KOK, yol);
  if (!YAYIN.test(yol) || yol.includes('..') || !tam.startsWith(KOK + path.sep)) { gonder(res, 404, 'text/plain', '404'); return; }
  fs.readFile(tam, (err, icerik) => {
    if (err) { gonder(res, 404, 'text/plain', '404'); return; }
    try { gonder(res, 200, MIME[path.extname(tam)] || 'application/octet-stream', donustur(yol, icerik)); } catch (e) { console.error(e); gonder(res, 500, 'text/plain', e.message); }
  });
});

if (require.main === module) {
  sunucu.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} dolu; --port ile başka port ver.` : e.message); process.exit(1); });
  sunucu.listen(PORT, '127.0.0.1', () => {
    console.log(`Portal : http://127.0.0.1:${PORT}${ALT}`);
    console.log(`Arka uç: ${gsHazir() ? 'backend/apps_script.gs (gas-mock)' : 'stub'}  |  PID ${process.pid}`);
  });
}

module.exports = { stubOlustur };
