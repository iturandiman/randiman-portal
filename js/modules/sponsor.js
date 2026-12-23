/** Olası Sponsorlar: liste, arama/filtre, detay, mükerrer uyarılı oluşturma ve Org+YK takip (docs/SOZLESME.md 1.7). */
import { CONFIG } from '../config.js';
import { api, ApiError, hataMesaji } from '../core/api.js';
import { getUser } from '../core/auth.js';
import { el, icon, mount, safeUrl } from '../core/dom.js';
import { hrefFor } from '../core/router.js';
import { invalidate, mutate, peek, query } from '../core/store.js';
import { sil } from '../core/sil.js';
import { alanAdi, durumTonu, isOrgYetkili, normMetin, oncelikTonu, sirketIdUret, VARSAYILAN_SECENEKLER } from '../core/teams.js';
import { badge, bindQuery, busy, button, confirm, emptyState, extLink, field, formSheet, infoList, notice, openSheet, pageHead, searchBox, silBolumu, toast } from '../core/ui.js';

async function secenekleriAl(ctx) {
  try {
    const b = await ctx.bootstrap();
    const s = b && b.secenekler && b.secenekler.sponsor;
    if (s) {
      return {
        sektor: (s.sektor && s.sektor.length) ? s.sektor : VARSAYILAN_SECENEKLER.sponsor.sektor,
        durum: (s.durum && s.durum.length) ? s.durum : VARSAYILAN_SECENEKLER.sponsor.durum,
        oncelik: (s.oncelik && s.oncelik.length) ? s.oncelik : VARSAYILAN_SECENEKLER.sponsor.oncelik,
      };
    }
  } catch { /* varsayılan seçeneklere dön */ }
  return VARSAYILAN_SECENEKLER.sponsor;
}

function secenekleriDoldur(selectEl, hepsiMetni, degerler) {
  const secili = selectEl.value;
  const liste = [...degerler];
  if (secili && !liste.includes(secili)) liste.unshift(secili);
  mount(selectEl,
    el('option', { value: '' }, hepsiMetni),
    liste.map((d) => el('option', { value: d }, d)));
  selectEl.value = secili;
}

function mukerrerBul(liste, firmaAd, webAd) {
  const id = sirketIdUret(firmaAd);
  if (id) {
    const adEslesme = liste.find((x) => (x.sirketId || sirketIdUret(x.firma)) === id);
    if (adEslesme) return { item: adEslesme, eslesme: 'ad' };
  }
  const alan = alanAdi(webAd);
  if (alan) {
    const webEslesme = liste.find((x) => alanAdi(x.web) === alan);
    if (webEslesme) return { item: webEslesme, eslesme: 'web' };
  }
  return null;
}

function mukerrerNotu(eslesme, yetkili) {
  if (!eslesme) return null;
  const { item, eslesme: tur } = eslesme;
  const metin = `Bu firma zaten listede: ${item.firma}${tur === 'web' ? ' (aynı web sitesi).' : item.firma.endsWith('.') ? '' : '.'}`;
  const icerik = el('div', { class: 'yigin yigin--dar' },
    el('span', null, metin),
    yetkili && item.sirketId && el('a', { href: hrefFor(`sirket/${item.sirketId}`) }, 'Şirket sayfasını aç'));
  return notice(icerik, 'warn');
}

export async function openCreate(ctx, baslangic = {}) {
  const user = ctx.user || getUser();
  const yetkili = isOrgYetkili(user);
  const sec = await secenekleriAl(ctx);
  if (ctx.signal && ctx.signal.aborted) return null;

  let mevcutListe = (peek('sponsors.list') || {}).items || [];
  let guncelFirma = baslangic.firma || '';
  let guncelWeb = baslangic.web || '';
  const adUyariKutu = el('div', { class: 'gn-uyari', role: 'status', 'aria-live': 'polite' });
  const webUyariKutu = el('div', { class: 'gn-uyari', role: 'status', 'aria-live': 'polite' });

  const eslesmeGuncelle = () => {
    const bulunan = mukerrerBul(mevcutListe, guncelFirma, guncelWeb);
    mount(adUyariKutu, bulunan ? mukerrerNotu(bulunan, yetkili) : null);
    mount(webUyariKutu, bulunan && bulunan.eslesme === 'web' ? mukerrerNotu(bulunan, yetkili) : null);
  };

  if (!peek('sponsors.list')) {
    query('sponsors.list').then((v) => {
      mevcutListe = (v && v.items) || [];
      eslesmeGuncelle();
    }).catch(() => {});
  }

  // Sözleşme 1.7 ek alanları açılır "Ek bilgiler" bölümünde tutulur.
  const ekTanimlar = [
    { ad: 'web', etiket: 'Web sitesi', tur: 'url', enCok: 300, yerTutucu: 'https://...', deger: baslangic.web, onChange: (v) => { guncelWeb = v; eslesmeGuncelle(); } },
    { ad: 'destek', etiket: 'Destek türü', enCok: 200, yerTutucu: 'Ayni, nakdi, malzeme...', deger: baslangic.destek },
    { ad: 'faaliyet', etiket: 'Faaliyet alanı', enCok: 300, deger: baslangic.faaliyet },
    { ad: 'urun', etiket: 'Ürün / hizmet', enCok: 300, deger: baslangic.urun },
    { ad: 'kisi', etiket: 'İlgili kişi', enCok: 120, deger: baslangic.kisi },
    { ad: 'unvan', etiket: 'Unvan', enCok: 120, deger: baslangic.unvan },
    { ad: 'eposta', etiket: 'E-posta', tur: 'email', enCok: 160, yerTutucu: 'ad@firma.com', deger: baslangic.eposta },
    { ad: 'telefon', etiket: 'Telefon', tur: 'tel', enCok: 40, deger: baslangic.telefon },
    { ad: 'kaynak', etiket: 'Kaynak linki', tur: 'url', enCok: 500, yerTutucu: 'https://...', deger: baslangic.kaynak },
    { ad: 'iletisimKaynak', etiket: 'İletişim kaynağı', enCok: 160, yerTutucu: 'Web sitesi, LinkedIn, fuar...', deger: baslangic.iletisimKaynak },
    { ad: 'notlar', etiket: 'Notlar', tur: 'textarea', enCok: 1000, deger: baslangic.notlar },
  ];
  const ekAlanlar = {};
  for (const t of ekTanimlar) ekAlanlar[t.ad] = field(t);

  const ekDetay = el('details', { class: 'gn-ek' },
    el('summary', { class: 'gn-ek__ozet' },
      el('span', null, 'Ek bilgiler (web, iletişim, notlar)'),
      icon('asagi')),
    el('div', { class: 'gn-ek__govde' },
      ekAlanlar.web.el,
      webUyariKutu,
      el('div', { class: 'gn-ek__cift' }, ekAlanlar.destek.el, ekAlanlar.faaliyet.el),
      ekAlanlar.urun.el,
      el('div', { class: 'gn-ek__cift' }, ekAlanlar.kisi.el, ekAlanlar.unvan.el),
      el('div', { class: 'gn-ek__cift' }, ekAlanlar.eposta.el, ekAlanlar.telefon.el),
      el('div', { class: 'gn-ek__cift' }, ekAlanlar.kaynak.el, ekAlanlar.iletisimKaynak.el),
      ekAlanlar.notlar.el));

  const oncelikDeger = baslangic.oncelik && sec.oncelik.includes(baslangic.oncelik)
    ? baslangic.oncelik
    : (sec.oncelik.includes('Orta') ? 'Orta' : sec.oncelik[0]);

  eslesmeGuncelle();

  const sonuc = await formSheet({
    title: 'Olası sponsor öner',
    subtitle: user ? `Araştıran olarak ${user.adSoyad} otomatik yazılır.` : 'Araştıran olarak oturumdaki adın otomatik yazılır.',
    size: 'lg',
    submitText: 'Firmayı ekle',
    basari: 'Firma sponsor listesine eklendi',
    alanlar: [
      {
        ad: 'firma', etiket: 'Firma adı', zorunlu: true, enAz: 2, enCok: 160,
        yerTutucu: 'Örn: Anka Çelik A.Ş.', deger: baslangic.firma,
        onChange: (v) => { guncelFirma = v; eslesmeGuncelle(); },
      },
      adUyariKutu,
      { ad: 'sektor', etiket: 'Sektör', tur: 'select', zorunlu: true, secenekler: sec.sektor, deger: baslangic.sektor || '' },
      { ad: 'baglanti', etiket: 'Bağlantı / Neden bu firma?', tur: 'textarea', zorunlu: true, enAz: 3, enCok: 1000, yerTutucu: 'Hangi parça, malzeme veya destek için uygun?', deger: baslangic.baglanti },
      { ad: 'oncelik', etiket: 'Öncelik', tur: 'chips', zorunlu: true, secenekler: sec.oncelik, deger: oncelikDeger },
      ekDetay,
    ],
    submit: async (degerler, istekId) => {
      const ekDegerler = Object.fromEntries(Object.values(ekAlanlar).map((f) => [f.ad, f.get()]));
      const hepsi = { ...degerler, ...ekDegerler };
      const hataliEk = Object.values(ekAlanlar).filter((f) => !f.validate(hepsi));
      if (hataliEk.length) {
        ekDetay.open = true;
        hataliEk[0].input.focus({ preventScroll: true });
        hataliEk[0].el.scrollIntoView({ block: 'center' });
        throw new ApiError('VALIDATION', 'Ek bilgilerdeki hatalı alanları düzelt.');
      }
      try {
        return await api('sponsors.create', { ...hepsi, istekId });
      } catch (err) {
        if (err instanceof ApiError && err.code === 'DUPLICATE') {
          const firmaAd = err.detay && err.detay.firma;
          const eslesme = err.detay && err.detay.eslesme;
          const mesaj = firmaAd
            ? `Bu firma zaten listede: ${firmaAd}${eslesme === 'web' ? ' (aynı web sitesi)' : ''}.`
            : hataMesaji(err);
          throw new ApiError('DUPLICATE', mesaj, { detay: err.detay });
        }
        if (err instanceof ApiError && err.alan && ekAlanlar[err.alan]) {
          ekDetay.open = true;
          ekAlanlar[err.alan].setError(err.message);
          ekAlanlar[err.alan].input.focus({ preventScroll: true });
          ekAlanlar[err.alan].el.scrollIntoView({ block: 'center' });
        }
        throw err;
      }
    },
  });

  if (!sonuc) return null;
  if (sonuc.item) {
    mutate('sponsors.list', {}, (v) => ({
      ...v, items: [sonuc.item, ...(v.items || []).filter((x) => x.id !== sonuc.item.id)],
    }));
  }
  invalidate('sponsors.list');
  invalidate('mailFinder.company');
  return sonuc.item || null;
}

/** Kişisi olan şirket silinirken kişiler de gider; yalnızca o zaman sorulur. */
export const sirketSilinsinMi = (s, kisi) => (kisi > 0
  ? confirm({ title: 'Şirket silinsin mi?', message: `${s.firma} ile birlikte kayıtlı ${kisi} kişi de silinir.`, ok: 'Evet, sil', danger: true })
  : true);

async function openDetail(ctx, item, iletisimGizli) {
  const user = ctx.user || getUser();
  const yetkili = isOrgYetkili(user);

  const ozet = el('div', { class: 'sira' },
    badge(item.durum, durumTonu(item.durum)),
    badge(`${item.oncelik} öncelik`, oncelikTonu(item.oncelik), 'bayrak'),
    !iletisimGizli && item.kisiSayisi > 0 && badge(`${item.kisiSayisi} kişi`, '', 'kisiler'));

  const sirketBaglanti = yetkili && item.sirketId
    ? el('div', { class: 'sira' },
      button({ metin: 'Şirket sayfasına git', ikon: 'sirket', href: hrefFor(`sirket/${item.sirketId}`) }))
    : null;

  const gizliNot = iletisimGizli
    ? notice('İletişim bilgileri ve notlar yalnızca Organizasyon ve Yönetim Kurulu üyelerine açıktır.', 'info')
    : null;

  const bilgiler = infoList([
    { etiket: 'Sektör', deger: item.sektor },
    { etiket: 'Destek türü', deger: item.destek },
    item.web && { etiket: 'Web sitesi', deger: extLink(item.web, item.web, { class: 'kir' }), tam: true },
    { etiket: 'Faaliyet alanı', deger: item.faaliyet, tam: true },
    { etiket: 'Ürün / hizmet', deger: item.urun, tam: true },
    { etiket: 'Bağlantı', deger: item.baglanti, tam: true },
    item.kaynak && { etiket: 'Kaynak', deger: extLink(item.kaynak, item.kaynak, { class: 'kir' }), tam: true },
    !iletisimGizli && { etiket: 'İlgili kişi', deger: item.kisi },
    !iletisimGizli && { etiket: 'Unvan', deger: item.unvan },
    !iletisimGizli && { etiket: 'E-posta', deger: item.eposta },
    !iletisimGizli && { etiket: 'Telefon', deger: item.telefon },
    !iletisimGizli && { etiket: 'İletişim kaynağı', deger: item.iletisimKaynak },
    !iletisimGizli && { etiket: 'Notlar', deger: item.notlar, tam: true },
    { etiket: 'Araştıran', deger: item.arastiran },
    { etiket: 'Tarih', deger: item.tarih },
  ]);

  const silici = (adim) => (adim === 'sil' ? sil('sirket', item.id, { ad: item.firma }) : sirketSilinsinMi(item, item.kisiSayisi));
  const ustIcerik = el('div', { class: 'yigin' }, ozet, sirketBaglanti, gizliNot, bilgiler);

  if (!yetkili) {
    openSheet({
      title: item.firma,
      subtitle: item.sektor,
      size: 'lg',
      body: (s) => el('div', { class: 'yigin' }, ustIcerik, item.silinebilir && silBolumu(s, silici)),
    });
    return null;
  }

  const sec = await secenekleriAl(ctx);
  if (ctx.signal && ctx.signal.aborted) return null;
  const durumSec = sec.durum.includes(item.durum) ? sec.durum : [item.durum, ...sec.durum];
  const oncelikSec = sec.oncelik.includes(item.oncelik) ? sec.oncelik : [item.oncelik, ...sec.oncelik];

  const sonuc = await formSheet({
    title: item.firma,
    subtitle: item.sektor,
    size: 'lg',
    submitText: 'Güncelle',
    sil: silici,
    ust: ustIcerik,
    alanlar: [
      { ad: 'durum', etiket: 'Durum', tur: 'select', zorunlu: true, secenekler: durumSec, deger: item.durum },
      { ad: 'oncelik', etiket: 'Öncelik', tur: 'chips', zorunlu: true, secenekler: oncelikSec, deger: item.oncelik },
    ],
    submit: async (d) => {
      const govde = {};
      if (d.durum !== item.durum) govde.durum = d.durum;
      if (d.oncelik !== item.oncelik) govde.oncelik = d.oncelik;
      if (!Object.keys(govde).length) return { degismedi: true };
      return api('sponsors.update', { id: item.id, ...govde });
    },
  });

  if (!sonuc) return null;
  if (sonuc.degismedi) {
    toast('Değişiklik yapılmadı.', { tur: 'info' });
    return null;
  }
  if (sonuc.item) {
    mutate('sponsors.list', {}, (v) => ({
      ...v, items: (v.items || []).map((x) => (x.id === item.id ? sonuc.item : x)),
    }));
  }
  invalidate('sponsors.list');
  invalidate('mailFinder.company');
  toast('Sponsor güncellendi');
  return sonuc.item || null;
}

export default {
  title: 'Sponsor Öner',
  render(root, ctx) {
    const durum = { ara: '', sektor: '', durum: '', oncelik: '' };
    const suz = (alan, deger) => { durum[alan] = deger; bag.ciz(); };

    const arama = searchBox({ yerTutucu: 'Firma veya sektör ara', onInput: (v) => suz('ara', v) });
    const secim = (alan, etiket, hepsi, degerler) => {
      const s = el('select', { class: 'girdi', 'aria-label': etiket, on: { change: (e) => suz(alan, e.target.value) } });
      secenekleriDoldur(s, hepsi, degerler);
      return s;
    };
    const sektorSec = secim('sektor', 'Sektör filtresi', 'Tüm sektörler', VARSAYILAN_SECENEKLER.sponsor.sektor);
    const durumSec = secim('durum', 'Durum filtresi', 'Her durum', VARSAYILAN_SECENEKLER.sponsor.durum);
    const oncelikSec = secim('oncelik', 'Öncelik filtresi', 'Her öncelik', VARSAYILAN_SECENEKLER.sponsor.oncelik);

    const suzgecler = el('div', { class: 'gn-suzgec' }, arama.el, sektorSec, durumSec, oncelikSec);
    const kutu = el('div');

    const temizle = () => {
      Object.assign(durum, { ara: '', sektor: '', durum: '', oncelik: '' });
      arama.input.value = '';
      sektorSec.value = '';
      durumSec.value = '';
      oncelikSec.value = '';
      bag.ciz();
    };

    const sheetUrl = isOrgYetkili(ctx.user) && safeUrl(CONFIG.SHEETS.sponsor); // iletişim bilgisi içerir

    root.append(
      pageHead({
        baslik: 'Sponsor Öner',
        aciklama: 'Takıma uygun firmaları öner; Organizasyon iletişime geçsin.',
        eylemler: [button({ metin: 'Firma öner', ikon: 'arti', tur: 'ana', onClick: (e) => busy(e.currentTarget, () => openCreate(ctx)) })],
      }),
      suzgecler,
      kutu,
      sheetUrl && el('div', { class: 'gn-alt-eylem' },
        button({ metin: "Sponsor Sheet'i aç", ikon: 'tablo', href: sheetUrl })),
    );

    secenekleriAl(ctx).then((sec) => {
      if (ctx.signal.aborted) return;
      secenekleriDoldur(sektorSec, 'Tüm sektörler', sec.sektor);
      secenekleriDoldur(durumSec, 'Her durum', sec.durum);
      secenekleriDoldur(oncelikSec, 'Her öncelik', sec.oncelik);
    });

    const bag = bindQuery(kutu, {
      action: 'sponsors.list',
      signal: ctx.signal,
      render({ items = [], iletisimGizli = false }) {
        if (!items.length) {
          return emptyState({
            ikon: 'sponsor',
            baslik: 'Henüz sponsor yok',
            metin: 'İlk olası sponsor firmayı sen öner.',
            eylem: button({ metin: 'Firma öner', ikon: 'arti', tur: 'ana', onClick: (e) => busy(e.currentTarget, () => openCreate(ctx)) }),
          });
        }

        const ara = normMetin(durum.ara);
        const suzulmus = items.filter((x) =>
          (!durum.sektor || x.sektor === durum.sektor)
          && (!durum.durum || x.durum === durum.durum)
          && (!durum.oncelik || x.oncelik === durum.oncelik)
          && (!ara || normMetin(`${x.firma} ${x.sektor}`).includes(ara)));
        const suzgecli = !!(durum.ara || durum.sektor || durum.durum || durum.oncelik);

        if (!suzulmus.length) {
          return emptyState({
            ikon: 'filtre',
            baslik: 'Uyan firma yok',
            metin: 'Arama ya da filtreleri değiştirip tekrar bak.',
            eylem: button({ metin: 'Filtreleri temizle', onClick: temizle }),
          });
        }

        return [
          el('div', { class: 'gn-ozet' },
            el('p', { class: 'soluk kucuk sayi', role: 'status' }, `${suzulmus.length} firma`),
            suzgecli && button({ metin: 'Filtreleri temizle', tur: 'sade', onClick: temizle })),
          el('div', { class: 'liste' }, suzulmus.map((item) => el('button', {
            type: 'button', class: 'satir gn-satir', dataset: { odak: `sponsor-${item.id}` },
            on: { click: () => openDetail(ctx, item, iletisimGizli) },
          },
          el('span', { class: 'satir__govde' },
            el('span', { class: 'satir__baslik' }, item.firma),
            el('span', { class: 'gn-satir__rozet' },
              badge(item.durum, durumTonu(item.durum)),
              badge(item.oncelik, oncelikTonu(item.oncelik), 'bayrak'),
              !iletisimGizli && item.kisiSayisi > 0 && badge(`${item.kisiSayisi} kişi`, '', 'kisiler')),
            el('span', { class: 'satir__alt' },
              item.sektor && el('span', null, item.sektor),
              item.destek && el('span', null, item.destek),
              item.arastiran && el('span', null, item.arastiran))),
          el('span', { class: 'satir__ok' }, icon('ileri'))))),
        ];
      },
    });
  },
};
