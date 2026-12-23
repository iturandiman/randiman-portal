/**
 * YK Finans: bütçe özeti, gelir / harcama / transfer, hareket listesi, CSV.
 * Kurallar docs/SOZLESME.md 1.10 ve 3.8. Para her yerde kuruş tam sayısıdır.
 * Finans verisi cihaza yazılmaz; yalnızca bellek önbelleğinde durur.
 */
import { api, ApiError, hataMesaji, yeniIstekId } from '../core/api.js';
import { AYLAR, bugun, format, parcala, parse, toInput, zamanDegeri } from '../core/dates.js';
import { clear, el, icon, mount, safeUrl, uid } from '../core/dom.js';
import { invalidate, peek } from '../core/store.js';
import { sil } from '../core/sil.js';
import { FINANS_KATEGORILERI, FIS_DURUMLARI, HAREKET_TURLERI, KASALAR, isYK, normMetin } from '../core/teams.js';
import {
  badge, bindQuery, busy, button, confirm, createForm, csvDownload, emptyState, extLink, formatTL,
  infoList, kpi, notice, openSheet, pageHead, searchBox, section, segment, silBolumu, skeleton, toast,
} from '../core/ui.js';

const TUTAR_EN_COK = 100000000000; // kuruş (SOZLESME 1.10)
const TUR_IKON = { Gelir: 'gelir', Harcama: 'gider', Transfer: 'transfer' };
const GEREKLI = { Gelir: ['hedefKasa'], Harcama: ['kaynakKasa', 'fisDurumu', 'kategori', 'yapan'], Transfer: ['kaynakKasa', 'hedefKasa'] };
const ISTEGE_BAGLI = { Gelir: ['kategori', 'yapan'], Harcama: ['fisLinki'], Transfer: ['yapan'] };
const TURE_OZEL = ['kaynakKasa', 'hedefKasa', 'fisDurumu', 'kategori', 'yapan', 'fisLinki'];

const digerKasa = (k) => KASALAR.find((x) => x !== k) || '';
const iptalMi = (h) => h.durum === 'İptal';
/** Ekranda ₺ işareti tutardan ayrı satıra düşmesin. */
const tl = (kurus) => formatTL(kurus).replace(' ', '\u00a0');
/** Büyük başlık rakamları: yazı boyu karakter sayısına ve kutu genişliğine göre küçülür (finans.css). */
const sigan = (etiket, sinif, kurus) => el(etiket, { class: sinif, style: { '--n': String(tl(kurus).length) } }, tl(kurus));

// ================= Ortak form penceresi =================

/** formSheet'ten farkı: alanlar pencere açıkken değişebilir ve gönderim adımlarını çağıran yönetir. */
function formPenceresi({ title, subtitle, ust, form, gonderMetni, gonderTuru = 'ana', gonder, onClose }) {
  const uyari = el('div', { role: 'alert' });
  let degisti = false;
  const dugme = button({ metin: gonderMetni, tur: gonderTuru, type: 'submit', form: form.el.id });
  form.el.addEventListener('input', () => { degisti = true; });
  form.el.addEventListener('change', () => { degisti = true; });
  const sheet = openSheet({
    title, subtitle, dirty: () => degisti, onClose,
    body: el('div', { class: 'yigin' }, uyari, ust, form.el),
    footer: (s) => [button({ metin: 'Vazgeç', onClick: () => s.close() }), dugme],
  });
  form.el.addEventListener('submit', () => busy(dugme, async () => {
    clear(uyari);
    if (!form.validate()) return;
    try {
      await gonder(form.values(), sheet);
    } catch (err) {
      sheet.setBusy(false);
      if (err instanceof ApiError && err.alan && form.alanlar[err.alan] && !form.alanlar[err.alan].el.hidden) {
        form.setErrors({ [err.alan]: err.message });
        if (!err.ek) return;
      }
      mount(uyari, notice(err.ek ? `${err.ek} ${hataMesaji(err)}` : hataMesaji(err), 'danger'));
      uyari.scrollIntoView({ block: 'nearest' });
    }
  }));
  return sheet;
}

// ================= Yeni hareket =================

/**
 * @param {object} baslangic  { tur, duzelt }: duzelt verilirse form o kaydın bilgileriyle açılır;
 *   gönderilirken önce eski kayıt iptal edilir, sonra yenisi oluşturulur.
 * @returns {Promise<object|null>}
 */
export async function openCreate(ctx, baslangic = {}) {
  if (!isYK(ctx.user)) {
    toast('Finans yalnızca yönetim kuruluna açık.', { tur: 'danger' });
    return null;
  }
  const eski = baslangic.duzelt || null;
  const ilk = eski || {};
  let tur = HAREKET_TURLERI.includes(ilk.tur || baslangic.tur) ? (ilk.tur || baslangic.tur) : 'Harcama';
  const bugunNo = bugun();
  const kisiListesi = el('datalist', { id: uid('fn-kisi') });
  let form;

  const kasaDegisti = (diger) => (v) => { if (tur === 'Transfer' && v) form.alanlar[diger].set(digerKasa(v)); };

  form = createForm([
    eski && { ad: 'neden', etiket: 'Eski kaydın iptal nedeni', tur: 'text', zorunlu: true, enAz: 3, enCok: 300, deger: 'Bilgiler düzeltildi' },
    [
      { ad: 'tutar', etiket: 'Tutar (TL)', tur: 'para', zorunlu: true, deger: ilk.tutar, dogrula: (v) => (v > TUTAR_EN_COK ? 'En fazla 1.000.000.000,00 ₺ girebilirsin.' : '') },
      { ad: 'tarih', etiket: 'Tarih', tur: 'date', zorunlu: true, deger: ilk.tarih || format(bugunNo), enBuyuk: format(bugunNo) },
    ],
    { ad: 'kaynakKasa', etiket: 'Kaynak kasa', tur: 'chips', zorunlu: true, deger: ilk.kaynakKasa, secenekler: KASALAR, onChange: kasaDegisti('hedefKasa') },
    {
      ad: 'hedefKasa', etiket: 'Hedef kasa', tur: 'chips', zorunlu: true, deger: ilk.hedefKasa, secenekler: KASALAR, onChange: kasaDegisti('kaynakKasa'),
      dogrula: (v, hepsi) => (tur === 'Transfer' && v === hepsi.kaynakKasa ? 'Kaynak ve hedef kasa farklı olmalı.' : ''),
    },
    { ad: 'fisDurumu', etiket: 'Fiş durumu', tur: 'chips', zorunlu: true, deger: ilk.fisDurumu, secenekler: FIS_DURUMLARI },
    { ad: 'kategori', etiket: 'Kategori / ekip', tur: 'select', deger: ilk.kategori, secenekler: FINANS_KATEGORILERI },
    { ad: 'aciklama', etiket: 'Açıklama', tur: 'textarea', zorunlu: true, enAz: 2, enCok: 500, deger: ilk.aciklama },
    { ad: 'yapan', etiket: 'Yapan kişi', tur: 'text', enCok: 120, deger: ilk.yapan },
    { ad: 'fisLinki', etiket: 'Fiş linki (Drive)', tur: 'url', enCok: 500, deger: ilk.fisLinki, yerTutucu: 'https://drive.google.com/…' },
    kisiListesi,
  ]);
  form.alanlar.yapan.input.setAttribute('list', kisiListesi.id);

  function turuUygula() {
    const gerekli = GEREKLI[tur];
    for (const ad of TURE_OZEL) {
      const f = form.alanlar[ad];
      f.el.hidden = !gerekli.includes(ad) && !ISTEGE_BAGLI[tur].includes(ad);
      f.setError('');
    }
    for (const ad of ['kategori', 'yapan']) {
      const f = form.alanlar[ad];
      const zorunlu = gerekli.includes(ad);
      // field() zorunluluğu tanımdan okur; burada türe göre denetleyiciyle tamamlanır.
      f.input.required = zorunlu;
      f.el.querySelector('.alan__etiket small').hidden = zorunlu;
    }
    for (const [ad, metin] of [['hedefKasa', tur === 'Gelir' ? 'Paranın girdiği kasa' : 'Hedef kasa'], ['kaynakKasa', tur === 'Harcama' ? 'Paranın çıktığı kasa' : 'Kaynak kasa']]) {
      form.alanlar[ad].el.querySelector('.alan__etiket').firstChild.textContent = metin;
      form.alanlar[ad].input.setAttribute('aria-label', metin);
    }
    if (tur === 'Transfer') {
      const k = form.alanlar.kaynakKasa;
      const h = form.alanlar.hedefKasa;
      if (k.get()) h.set(digerKasa(k.get()));
      else if (h.get()) k.set(digerKasa(h.get()));
    }
  }

  // Türe bağlı zorunlu metin alanları (kategori, yapan) için ek denetim.
  const temelDenetim = form.validate;
  form.validate = () => {
    const temel = temelDenetim();
    let tamam = true;
    for (const ad of ['kategori', 'yapan']) {
      const f = form.alanlar[ad];
      if (GEREKLI[tur].includes(ad) && !f.get()) {
        f.setError(ad === 'kategori' ? 'Bir seçenek seç.' : 'Bu alan zorunlu.');
        if (temel && tamam) { f.input.focus({ preventScroll: true }); f.el.scrollIntoView({ block: 'center' }); }
        tamam = false;
      }
    }
    return temel && tamam;
  };

  const turSecimi = segment({
    etiket: 'İşlem türü', deger: tur,
    secenekler: HAREKET_TURLERI.map((t) => ({ deger: t, metin: t, ikon: TUR_IKON[t] })),
    onChange: (v) => { tur = v; turuUygula(); },
  });
  turuUygula();

  Promise.resolve(ctx.bootstrap()).then((b) => {
    mount(kisiListesi, ((b && b.kisiler) || []).map((k) => el('option', { value: k.adSoyad })));
  }).catch(() => {}); // Öneri listesi olmadan da ad elle yazılabilir.

  let istekId = yeniIstekId();
  let sonDeneme = '';
  let iptalDenendi = false;
  let iptalEdildi = false;
  let sonuc = null;
  let uyariMetni = '';

  const sheet = formPenceresi({
    title: eski ? 'Kaydı düzelt' : 'Finans hareketi',
    subtitle: eski ? `${eski.id} iptal edilip yerine yeni kayıt açılır.` : undefined,
    ust: turSecimi.el, form, gonderMetni: 'Kaydet',
    async gonder(d, pencere) {
      const veri = { tur, tarih: d.tarih, tutar: d.tutar, aciklama: d.aciklama };
      for (const ad of GEREKLI[tur]) veri[ad] = d[ad];
      for (const ad of ISTEGE_BAGLI[tur]) if (d[ad]) veri[ad] = d[ad];
      const icerik = JSON.stringify(veri);
      if (sonDeneme && sonDeneme !== icerik) istekId = yeniIstekId();
      sonDeneme = icerik;
      pencere.setBusy(true);
      turSecimi.el.inert = true;
      try {
        if (eski && !iptalEdildi) {
          try {
            await api('finance.void', { id: eski.id, neden: d.neden });
          } catch (err) {
            // Yanıtı kaybolan bir önceki deneme kaydı iptal etmiş olabilir.
            if (!(iptalDenendi && err.code === 'VALIDATION' && err.alan === 'id')) { iptalDenendi = true; throw err; }
          }
          iptalEdildi = true;
          invalidate('finance.');
          form.alanlar.neden.input.disabled = true;
        }
        let yanit;
        try {
          yanit = await api('finance.create', { ...veri, istekId });
        } catch (err) {
          if (iptalEdildi) err.ek = `${eski.id} iptal edildi ama yeni kayıt henüz açılmadı. Formu kapatmadan tekrar dene.`;
          throw err;
        }
        sonuc = yanit.item;
        uyariMetni = yanit.uyari || '';
        invalidate('finance.');
        pencere.setBusy(false);
        pencere.close(true, { force: true });
        toast(`${tur} kaydedildi: ${formatTL(d.tutar)}`);
      } finally {
        turSecimi.el.inert = false;
      }
    },
  });

  await sheet.closed;
  if (!sonuc && iptalEdildi) toast(`${eski.id} iptal edildi, yerine yeni kayıt açılmadı.`, { tur: 'warn', sure: 12000 });
  if (uyariMetni) {
    openSheet({
      title: 'Kasa uyarısı', size: 'sm',
      body: el('div', { class: 'yigin' }, el('p', null, 'Kayıt yapıldı, ancak dikkat:'), notice(uyariMetni, 'warn')),
      footer: (s) => button({ metin: 'Anladım', tur: 'ana', onClick: () => s.close() }),
    });
  }
  return sonuc;
}

// ================= İptal =================

function iptalFormu(h) {
  const form = createForm([
    { ad: 'neden', etiket: 'İptal nedeni', tur: 'textarea', zorunlu: true, enAz: 3, enCok: 300 },
  ]);
  let tamam = false;
  const sheet = formPenceresi({
    title: 'Kaydı iptal et', subtitle: `${h.id} · ${h.tur} · ${formatTL(h.tutar)}`,
    ust: notice('Kayıt silinmez; iptal olarak işaretlenir ve hiçbir toplama girmez. Geri alınamaz.', 'warn'),
    form, gonderMetni: 'İptal et', gonderTuru: 'tehlike',
    async gonder(d, pencere) {
      const onay = await confirm({ title: 'Kayıt iptal edilsin mi?', message: `${h.aciklama} (${formatTL(h.tutar)})`, ok: 'Evet, iptal et', danger: true });
      if (!onay) return;
      pencere.setBusy(true);
      await api('finance.void', { id: h.id, neden: d.neden });
      tamam = true;
      invalidate('finance.');
      pencere.setBusy(false);
      pencere.close(true, { force: true });
      toast('Kayıt iptal edildi');
    },
  });
  return sheet.closed.then(() => tamam);
}

// ================= Gösterim =================

/** Giren / Çıkan bilgisi hem işaretle hem metinle verilir. Kasa filtresi varsa transferin yönü de belli olur. */
function yon(h, kasa) {
  if (h.tur === 'Gelir') return { isaret: '+', metin: 'Giren', sinif: 'fn-giren' };
  if (h.tur === 'Harcama') return { isaret: '−', metin: 'Çıkan', sinif: 'fn-cikan' };
  if (kasa && h.hedefKasa === kasa) return { isaret: '+', metin: 'Giren (transfer)', sinif: 'fn-giren' };
  if (kasa && h.kaynakKasa === kasa) return { isaret: '−', metin: 'Çıkan (transfer)', sinif: 'fn-cikan' };
  return { isaret: '', metin: 'Transfer', sinif: 'fn-notr' };
}
const kasaMetni = (h) => (h.tur === 'Transfer' ? `${h.kaynakKasa} → ${h.hedefKasa}` : h.kaynakKasa || h.hedefKasa);

const tutarBlogu = (h, kasa) => {
  const y = yon(h, kasa);
  return el('span', { class: ['fn-tutar', y.sinif] },
    el('b', { class: 'fn-tutar__sayi' }, `${y.isaret}${tl(h.tutar)}`),
    el('small', null, y.metin));
};

function detayAc(ctx, h) {
  const silici = (adim) => (adim === 'sil' ? sil('finans', h.id, { ad: h.aciklama })
    : confirm({ title: 'Kayıt tamamen silinsin mi?', message: `${h.aciklama} (${formatTL(h.tutar)}) tablodan da kalkar. Geçmişte görünsün istiyorsan "İptal et"i kullan.`, ok: 'Evet, sil', danger: true }));
  const iptal = iptalMi(h);
  const link = h.fisLinki && (safeUrl(h.fisLinki) ? extLink(h.fisLinki, 'Fişi aç', { class: 'fn-link' }) : h.fisLinki);
  openSheet({
    title: h.tur, subtitle: `${h.id} · ${h.tarih}`,
    body: (s) => el('div', { class: 'yigin' },
      el('div', { class: ['fn-detay-tutar', iptal && 'fn-ustu-cizili'] }, tutarBlogu(h)),
      iptal && notice('Bu kayıt iptal edildi; hiçbir toplama girmez.', 'danger'),
      infoList([
        { etiket: 'Tarih', deger: h.tarih },
        { etiket: 'Tür', deger: h.tur },
        { etiket: 'Kaynak kasa', deger: h.kaynakKasa },
        { etiket: 'Hedef kasa', deger: h.hedefKasa },
        { etiket: 'Tutar', deger: formatTL(h.tutar) },
        { etiket: 'Fiş durumu', deger: h.fisDurumu },
        { etiket: 'Kategori / ekip', deger: h.kategori },
        { etiket: 'Yapan kişi', deger: h.yapan },
        { etiket: 'Açıklama', deger: h.aciklama, tam: true },
        { etiket: 'Fiş linki', deger: link, tam: true },
        { etiket: 'Ekleyen', deger: h.ekleyen },
        { etiket: 'Kayıt zamanı', deger: h.kayitZamani },
        { etiket: 'Durum', deger: h.durum },
        { etiket: 'İptal eden', deger: h.iptalEden },
        { etiket: 'İptal zamanı', deger: h.iptalZamani },
        { etiket: 'İptal nedeni', deger: h.iptalNedeni, tam: true },
      ]),
      silBolumu(s, silici)),
    footer: iptal ? undefined : (s) => [
      button({ metin: 'İptal et', ikon: 'kapat', tur: 'tehlike', onClick: async () => { if (await iptalFormu(h)) s.close(); } }),
      button({
        metin: 'Düzelt', ikon: 'duzenle',
        onClick: async () => { await s.close(undefined, { force: true }); openCreate(ctx, { duzelt: h }); },
      }),
    ],
  });
}

function dagilim(o) {
  const eksi = [['Nakit', o.nakit], ['Maden Vakfı', o.madenVakfi]].filter(([, v]) => v < 0);
  let sorun = '';
  if (o.toplam < 0) sorun = `Toplam bütçe ${formatTL(-o.toplam)} eksi: harcamalar gelirleri aşıyor. Dağılım oranı hesaplanmaz.`;
  else if (eksi.length) sorun = `${eksi.map(([ad, v]) => `${ad} kasası ${formatTL(-v)} eksi`).join(', ')}. Dağılım oranı hesaplanmaz.`;
  else if (o.toplam === 0) sorun = 'Kasalarda para yok, gösterilecek bir dağılım yok.';

  // Binde bir hassasiyet; ikinci pay birinciden tamamlanır ki toplam %100 etsin.
  const binde = sorun ? 0 : Math.round((o.nakit * 1000) / o.toplam);
  const yuzde = (b) => `%${String(b / 10).replace('.', ',')}`;
  const kasa = (ad, tutar, b, sinif) => el('div', { class: ['fn-kasa', tutar < 0 && 'fn-kasa--eksi'] },
    el('span', { class: 'fn-kasa__ad' }, el('i', { class: ['fn-ornek', sinif], 'aria-hidden': 'true' }), ad),
    sigan('b', 'fn-kasa__tutar', tutar),
    el('span', { class: 'fn-kasa__yuzde' }, sorun ? (tutar < 0 ? 'Eksi bakiye' : 'Oran yok') : yuzde(b)));

  return [
    el('div', { class: 'fn-kasalar' }, kasa('Nakit', o.nakit, binde, 'fn-nakit'), kasa('Maden Vakfı', o.madenVakfi, 1000 - binde, 'fn-vakif')),
    sorun
      ? notice(sorun, o.toplam === 0 && !eksi.length ? 'info' : 'warn')
      : el('div', { class: 'fn-cubuk', role: 'img', 'aria-label': `Nakit ${yuzde(binde)}, Maden Vakfı ${yuzde(1000 - binde)}` },
        binde > 0 && el('i', { class: 'fn-nakit', style: { flexGrow: String(binde) } }),
        binde < 1000 && el('i', { class: 'fn-vakif', style: { flexGrow: String(1000 - binde) } })),
  ];
}

function ozetCiz({ ozet: o }) {
  return [
    el('div', { class: 'kart kart--vurgu fn-ozet' },
      el('p', { class: 'fn-ozet__etiket' }, 'Toplam güncel bütçe'),
      sigan('p', ['fn-ozet__toplam', o.toplam < 0 && 'fn-eksi'], o.toplam),
      dagilim(o)),
    el('div', { class: 'kpi-serit fn-harcama' },
      kpi({ etiket: 'Toplam harcama', deger: sigan('span', 'fn-sigan', o.harcama), alt: `Toplam gelir ${tl(o.gelir)}` }),
      kpi({ etiket: 'Fişli harcama', deger: sigan('span', 'fn-sigan', o.fisli) }),
      kpi({ etiket: 'Fişsiz harcama', deger: sigan('span', 'fn-sigan', o.fissiz) })),
  ];
}

// ================= CSV =================

const csvTutar = (kurus) => `${Math.floor(kurus / 100)},${String(kurus % 100).padStart(2, '0')}`;

function csvIndir(satirlar) {
  const basliklar = ['ID', 'Tarih', 'Tür', 'Kaynak Kasa', 'Hedef Kasa', 'Tutar (TL)', 'Fiş Durumu', 'Kategori', 'Açıklama', 'Yapan',
    'Fiş Linki', 'Ekleyen', 'Kayıt Zamanı', 'Durum', 'İptal Eden', 'İptal Zamanı', 'İptal Nedeni'];
  csvDownload(`randiman-finans-${toInput(format(bugun()))}.csv`, basliklar, satirlar.map((h) => [
    h.id, h.tarih, h.tur, h.kaynakKasa, h.hedefKasa, csvTutar(h.tutar), h.fisDurumu, h.kategori, h.aciklama, h.yapan,
    h.fisLinki, h.ekleyen, h.kayitZamani, h.durum, h.iptalEden, h.iptalZamani, h.iptalNedeni,
  ]));
}

// ================= Ekran =================

const ayAnahtari = (h) => {
  const gun = parse(h.tarih);
  if (gun == null) return '';
  const p = parcala(gun);
  return `${p.yil}-${String(p.ay).padStart(2, '0')}`;
};
const ayMetni = (a) => `${AYLAR[Number(a.slice(5)) - 1]} ${a.slice(0, 4)}`;

function ekran(root, ctx) {
  const filtre = { kasa: '', fis: '', tur: '', ay: '', ara: '', iptaller: false };
  const genis = matchMedia('(min-width: 768px)');
  let gorunen = [];

  const sheetBag = el('span', { class: 'sira' });
  const ozetKutu = el('div', { class: 'yigin' });
  const listeKutu = el('div', { class: 'yigin' });
  const sayac = el('p', { class: 'fn-sayac soluk kucuk', 'aria-live': 'polite' });
  const csvDugme = button({ metin: 'CSV indir', ikon: 'indir', disabled: true, onClick: () => csvIndir(gorunen) });

  const secim = (ad, etiket, hepsi, secenekler) => el('select', {
    class: 'girdi', 'aria-label': etiket, on: { change: (e) => { filtre[ad] = e.target.value; liste.ciz(); } },
  }, el('option', { value: '' }, hepsi), secenekler.map((s) => el('option', { value: s }, s)));
  const kasaSec = secim('kasa', 'Kasa filtresi', 'Tüm kasalar', KASALAR);
  const turSec = secim('tur', 'İşlem türü filtresi', 'Tüm türler', HAREKET_TURLERI);
  const fisSec = secim('fis', 'Fiş durumu filtresi', 'Fiş: tümü', FIS_DURUMLARI);
  const aySec = secim('ay', 'Ay filtresi', 'Tüm aylar', []);
  const arama = searchBox({ yerTutucu: 'Açıklama, kategori, kişi ara', onInput: (v) => { filtre.ara = v; liste.ciz(); } });
  const iptalKutu = el('input', { type: 'checkbox', on: { change: (e) => { filtre.iptaller = e.target.checked; liste.ciz(); } } });
  const temizleDugme = button({ metin: 'Filtreleri temizle', ikon: 'kapat', tur: 'sade', onClick: temizle });
  temizleDugme.hidden = true;

  function temizle() {
    Object.assign(filtre, { kasa: '', fis: '', tur: '', ay: '', ara: '' });
    for (const n of [kasaSec, turSec, fisSec, aySec, arama.input]) n.value = '';
    liste.ciz();
  }

  function aylariDoldur(items) {
    const aylar = [...new Set(items.map(ayAnahtari).filter(Boolean))];
    if (filtre.ay && !aylar.includes(filtre.ay)) aylar.push(filtre.ay);
    aylar.sort().reverse();
    mount(aySec, el('option', { value: '' }, 'Tüm aylar'), aylar.map((a) => el('option', { value: a }, ayMetni(a))));
    aySec.value = filtre.ay;
  }

  function suz(items) {
    const ara = normMetin(filtre.ara);
    return items.filter((h) => (filtre.iptaller || !iptalMi(h))
      && (!filtre.kasa || h.kaynakKasa === filtre.kasa || h.hedefKasa === filtre.kasa)
      && (!filtre.tur || h.tur === filtre.tur)
      && (!filtre.fis || h.fisDurumu === filtre.fis)
      && (!filtre.ay || ayAnahtari(h) === filtre.ay)
      && (!ara || normMetin([h.id, h.aciklama, h.kategori, h.yapan, h.ekleyen, h.tur, h.tarih, formatTL(h.tutar)].join(' ')).includes(ara)))
      .sort((a, b) => (parse(b.tarih) || 0) - (parse(a.tarih) || 0) || zamanDegeri(b.kayitZamani) - zamanDegeri(a.kayitZamani));
  }

  const rozetler = (h) => [iptalMi(h) && badge('İptal', 'danger', 'kapat'), h.fisDurumu && badge(h.fisDurumu, h.fisDurumu === 'Fişli' ? 'ok' : 'warn', 'fis')];

  function mobilListe(items) {
    return el('div', { class: 'liste' }, items.map((h) => el('button', {
      type: 'button', class: ['satir', 'fn-satir', iptalMi(h) && 'fn-iptal'], dataset: { id: h.id, odak: `fn-${h.id}` }, on: { click: () => detayAc(ctx, h) },
    },
    el('span', { class: 'satir__ikon' }, icon(TUR_IKON[h.tur] || 'finans')),
    el('span', { class: 'satir__govde' },
      el('span', { class: 'satir__baslik fn-cizilir' }, h.aciklama),
      el('span', { class: 'satir__alt' }, el('span', { class: 'sayi' }, h.tarih), el('span', null, kasaMetni(h)), h.kategori && el('span', null, h.kategori)),
      (iptalMi(h) || h.fisDurumu) && el('span', { class: 'sira fn-rozetler' }, rozetler(h))),
    tutarBlogu(h, filtre.kasa))));
  }

  function tablo(items) {
    const bas = [['Tarih'], ['Tür', 'fn-gizlenir'], ['Açıklama'], ['Kasa'], ['Fiş'], ['Kategori', 'fn-gizlenir'], ['Tutar', 'sag']];
    return el('div', { class: 'tablo-sar' }, el('table', { class: 'tablo fn-tablo' },
      el('thead', null, el('tr', null, bas.map(([m, s]) => el('th', { scope: 'col', class: s }, m)))),
      el('tbody', null, items.map((h) => el('tr', {
        class: iptalMi(h) && 'fn-iptal', dataset: { id: h.id },
        on: { click: () => detayAc(ctx, h) },
      },
      el('td', { class: 'sayi fn-cizilir' }, h.tarih),
      el('td', { class: 'fn-gizlenir fn-cizilir' }, h.tur),
      el('td', null,
        // Satırın her yeri tıklanır; klavye için açıklama bir buton.
        el('button', { type: 'button', class: 'fn-ac fn-cizilir', dataset: { odak: `fn-${h.id}` } }, h.aciklama),
        iptalMi(h) && badge('İptal', 'danger', 'kapat')),
      el('td', { class: 'fn-cizilir' }, kasaMetni(h)),
      el('td', null, h.fisDurumu && badge(h.fisDurumu, h.fisDurumu === 'Fişli' ? 'ok' : 'warn')),
      el('td', { class: 'fn-gizlenir fn-cizilir' }, h.kategori),
      el('td', { class: 'sag' }, tutarBlogu(h, filtre.kasa)))))));
  }

  function listeCiz({ items }) {
    aylariDoldur(items);
    gorunen = suz(items);
    const aktif = ['kasa', 'fis', 'tur', 'ay', 'ara'].filter((a) => filtre[a]).length;
    temizleDugme.hidden = !aktif;
    csvDugme.disabled = !gorunen.length;
    sayac.textContent = `${gorunen.length} kayıt${aktif ? ` · ${aktif} filtre etkin` : ''}`;

    if (!items.length) {
      return emptyState({
        ikon: 'finans', baslik: 'Henüz hareket yok', metin: 'İlk gelir kaydıyla bütçeyi başlat.',
        eylem: button({ metin: 'Gelir ekle', ikon: 'gelir', tur: 'ana', onClick: () => openCreate(ctx, { tur: 'Gelir' }) }),
      });
    }
    if (!gorunen.length) {
      return emptyState({
        ikon: 'filtre', baslik: aktif ? 'Filtreye uyan kayıt yok' : 'Geçerli kayıt yok',
        metin: aktif ? 'Filtreleri değiştir ya da temizle.' : 'İptal edilen kayıtları görmek için anahtarı aç.',
        eylem: aktif ? button({ metin: 'Filtreleri temizle', onClick: temizle }) : null,
      });
    }
    const gecerli = gorunen.filter((h) => !iptalMi(h));
    const topla = (tur) => gecerli.reduce((t, h) => (h.tur === tur ? t + h.tutar : t), 0);
    return [
      el('dl', { class: 'fn-toplamlar', 'aria-label': 'Listelenen kayıtların toplamı' },
        el('div', null, el('dt', null, 'Listede gelir'), el('dd', null, tl(topla('Gelir')))),
        el('div', null, el('dt', null, 'Listede harcama'), el('dd', null, tl(topla('Harcama'))))),
      genis.matches ? tablo(gorunen) : mobilListe(gorunen),
    ];
  }

  root.append(
    pageHead({ baslik: 'Finans', aciklama: 'Takım bütçesi ve kasa hareketleri.', eylemler: [sheetBag] }),
    el('div', { class: 'fn-eylemler' }, HAREKET_TURLERI.map((t) => button({
      metin: t, ikon: TUR_IKON[t], tur: t === 'Harcama' ? 'ana' : undefined, onClick: () => openCreate(ctx, { tur: t }),
    }))),
    ozetKutu,
    section({ baslik: 'Hareketler', eylem: csvDugme },
      el('div', { class: 'yigin' },
        el('div', { class: 'fn-filtreler' }, arama.el, kasaSec, turSec, fisSec, aySec),
        el('div', { class: 'sira sira--arasi' },
          el('label', { class: 'onay' }, iptalKutu, el('span', null, 'İptal edilenleri göster')),
          temizleDugme),
        sayac,
        listeKutu)),
  );

  bindQuery(ozetKutu, {
    action: 'finance.summary', signal: ctx.signal, iskelet: skeleton('kpi', 4),
    render: (v) => {
      mount(sheetBag, v.sheetUrl && safeUrl(v.sheetUrl) && button({ metin: "Finans Sheet'ini aç", ikon: 'tablo', href: v.sheetUrl }));
      return ozetCiz(v);
    },
  });
  const liste = bindQuery(listeKutu, { action: 'finance.list', signal: ctx.signal, render: listeCiz });

  genis.addEventListener('change', () => { if (peek('finance.list')) liste.ciz(); }, { signal: ctx.signal });
}

export default {
  title: 'Finans',
  render(root, ctx) {
    if (!isYK(ctx.user)) {
      root.append(pageHead({ baslik: 'Finans' }), emptyState({ ikon: 'kilit', baslik: 'Bu ekrana erişimin yok', metin: 'Finans yalnızca yönetim kuruluna açık.' }));
      return;
    }
    ekran(root, ctx);
  },
};
