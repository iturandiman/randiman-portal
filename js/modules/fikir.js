/** Fikir Havuzu: liste, arama/filtre, detay, oluşturma ve Org+YK düzenleme (docs/SOZLESME.md 1.5). */
import { CONFIG } from '../config.js';
import { api } from '../core/api.js';
import { getUser } from '../core/auth.js';
import { el, icon, mount, safeUrl } from '../core/dom.js';
import { invalidate, mutate } from '../core/store.js';
import { sil } from '../core/sil.js';
import { durumTonu, isOrgYetkili, kendiKaydi, normMetin, VARSAYILAN_SECENEKLER } from '../core/teams.js';
import { badge, bindQuery, busy, button, emptyState, extLink, formSheet, infoList, openSheet, pageHead, searchBox, silBolumu, toast } from '../core/ui.js';

async function secenekleriAl(ctx) {
  try {
    const b = await ctx.bootstrap();
    const s = b && b.secenekler && b.secenekler.fikir;
    if (s) {
      return {
        format: (s.format && s.format.length) ? s.format : VARSAYILAN_SECENEKLER.fikir.format,
        kategori: (s.kategori && s.kategori.length) ? s.kategori : VARSAYILAN_SECENEKLER.fikir.kategori,
        durum: (s.durum && s.durum.length) ? s.durum : VARSAYILAN_SECENEKLER.fikir.durum,
      };
    }
  } catch { /* varsayılan seçeneklere dön */ }
  return VARSAYILAN_SECENEKLER.fikir;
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

export async function openCreate(ctx, baslangic = {}) {
  const user = ctx.user || getUser();
  const sec = await secenekleriAl(ctx);
  if (ctx.signal && ctx.signal.aborted) return null;
  const sonuc = await formSheet({
    title: 'Yeni fikir',
    subtitle: user ? `Öneren olarak ${user.adSoyad} otomatik yazılır.` : 'Öneren olarak oturumdaki adın otomatik yazılır.',
    submitText: 'Fikri ekle',
    basari: 'Fikir havuza eklendi',
    alanlar: [
      { ad: 'baslik', etiket: 'Başlık', zorunlu: true, enAz: 3, enCok: 120, yerTutucu: 'Kısa ve net bir başlık', deger: baslangic.baslik },
      { ad: 'format', etiket: 'Format', tur: 'chips', zorunlu: true, secenekler: sec.format, deger: baslangic.format || sec.format[0] },
      { ad: 'kategori', etiket: 'Kategori', tur: 'select', zorunlu: true, secenekler: sec.kategori, deger: baslangic.kategori || '' },
      { ad: 'detay', etiket: 'Detay', tur: 'textarea', zorunlu: true, enAz: 3, enCok: 2000, yerTutucu: 'İçerik fikrini, çekim açısını veya metni anlat', deger: baslangic.detay },
      { ad: 'link', etiket: 'Örnek link', tur: 'url', enCok: 500, yerTutucu: 'https://...', deger: baslangic.link },
      { ad: 'materyal', etiket: 'Materyal notu', enCok: 500, yerTutucu: 'Gereken çekim, görsel veya dosya notu', deger: baslangic.materyal },
    ],
    submit: (degerler, istekId) => api('ideas.create', { ...degerler, istekId }),
  });
  if (!sonuc) return null;
  if (sonuc.item) {
    mutate('ideas.list', {}, (v) => ({ ...v, items: [sonuc.item, ...(v.items || []).filter((x) => x.id !== sonuc.item.id)] }));
  }
  invalidate('ideas.list');
  return sonuc.item || null;
}

async function openDetail(ctx, item) {
  const user = ctx.user || getUser();
  const yetkili = isOrgYetkili(user);
  const silici = (adim) => { if (adim === 'sil') sil('fikir', item.id, { ad: item.baslik }); };

  const ozet = el('div', { class: 'sira' },
    badge(item.durum, durumTonu(item.durum)),
    badge(item.format),
    badge(item.kategori));

  const bilgiler = infoList([
    { etiket: 'Öneren', deger: item.oneren },
    { etiket: 'Tarih', deger: item.tarih },
    { etiket: 'Detay', deger: item.detay, tam: true },
    item.link && { etiket: 'Örnek link', deger: extLink(item.link, item.link, { class: 'kir' }), tam: true },
    !yetkili && { etiket: 'Materyal', deger: item.materyal, tam: true },
  ]);

  if (!yetkili) {
    openSheet({
      title: item.baslik,
      subtitle: `${item.format} · ${item.kategori}`,
      body: (s) => el('div', { class: 'yigin' }, ozet, bilgiler, kendiKaydi(user, item.oneren) && silBolumu(s, silici)),
    });
    return null;
  }

  const sec = await secenekleriAl(ctx);
  if (ctx.signal && ctx.signal.aborted) return null;
  const durumSecenekleri = sec.durum.includes(item.durum) ? sec.durum : [item.durum, ...sec.durum];
  const sonuc = await formSheet({
    title: item.baslik,
    subtitle: `${item.format} · ${item.kategori}`,
    submitText: 'Güncelle',
    sil: silici,
    ust: el('div', { class: 'yigin' }, ozet, bilgiler),
    alanlar: [
      { ad: 'durum', etiket: 'Durum', tur: 'chips', zorunlu: true, secenekler: durumSecenekleri, deger: item.durum },
      { ad: 'materyal', etiket: 'Materyal', tur: 'textarea', enCok: 500, deger: item.materyal || '', yerTutucu: 'Drive linki veya çekim notu' },
    ],
    submit: async (d) => {
      const govde = {};
      if (d.durum !== item.durum) govde.durum = d.durum;
      if (d.materyal !== (item.materyal || '')) govde.materyal = d.materyal;
      if (!Object.keys(govde).length) return { degismedi: true };
      return api('ideas.update', { id: item.id, ...govde });
    },
  });
  if (!sonuc) return null;
  if (sonuc.degismedi) {
    toast('Değişiklik yapılmadı.', { tur: 'info' });
    return null;
  }
  if (sonuc.item) {
    mutate('ideas.list', {}, (v) => ({
      ...v, items: (v.items || []).map((x) => (x.id === item.id ? sonuc.item : x)),
    }));
  }
  invalidate('ideas.list');
  toast('Fikir güncellendi');
  return sonuc.item || null;
}

export default {
  title: 'Fikir Havuzu',
  render(root, ctx) {
    const durum = { ara: '', format: '', kategori: '', durum: '' };
    const suz = (alan, deger) => { durum[alan] = deger; bag.ciz(); };

    const arama = searchBox({ yerTutucu: 'Başlık, detay veya öneren ara', onInput: (v) => suz('ara', v) });
    const secim = (alan, etiket, hepsi, degerler) => {
      const s = el('select', { class: 'girdi', 'aria-label': etiket, on: { change: (e) => suz(alan, e.target.value) } });
      secenekleriDoldur(s, hepsi, degerler);
      return s;
    };
    const formatSec = secim('format', 'Format filtresi', 'Tüm formatlar', VARSAYILAN_SECENEKLER.fikir.format);
    const kategoriSec = secim('kategori', 'Kategori filtresi', 'Tüm kategoriler', VARSAYILAN_SECENEKLER.fikir.kategori);
    const durumSec = secim('durum', 'Durum filtresi', 'Tüm durumlar', VARSAYILAN_SECENEKLER.fikir.durum);

    const suzgecler = el('div', { class: 'gn-suzgec' }, arama.el, formatSec, kategoriSec, durumSec);
    const kutu = el('div');

    const temizle = () => {
      Object.assign(durum, { ara: '', format: '', kategori: '', durum: '' });
      arama.input.value = '';
      formatSec.value = '';
      kategoriSec.value = '';
      durumSec.value = '';
      bag.ciz();
    };

    const sheetUrl = safeUrl(CONFIG.SHEETS.fikir);

    root.append(
      pageHead({
        baslik: 'Fikir Havuzu',
        aciklama: 'Sosyal medya ve içerik önerileri.',
        eylemler: [button({ metin: 'Fikir ekle', ikon: 'arti', tur: 'ana', onClick: (e) => busy(e.currentTarget, () => openCreate(ctx)) })],
      }),
      suzgecler,
      kutu,
      sheetUrl && el('div', { class: 'gn-alt-eylem' },
        button({ metin: "Fikir Sheet'i aç", ikon: 'tablo', href: sheetUrl })),
    );

    secenekleriAl(ctx).then((sec) => {
      if (ctx.signal.aborted) return;
      secenekleriDoldur(formatSec, 'Tüm formatlar', sec.format);
      secenekleriDoldur(kategoriSec, 'Tüm kategoriler', sec.kategori);
      secenekleriDoldur(durumSec, 'Tüm durumlar', sec.durum);
    });

    const bag = bindQuery(kutu, {
      action: 'ideas.list',
      signal: ctx.signal,
      render({ items = [] }) {
        if (!items.length) {
          return emptyState({
            ikon: 'fikir',
            baslik: 'Henüz fikir yok',
            metin: 'İlk içerik fikrini sen ekle.',
            eylem: button({ metin: 'Fikir ekle', ikon: 'arti', tur: 'ana', onClick: (e) => busy(e.currentTarget, () => openCreate(ctx)) }),
          });
        }
        const ara = normMetin(durum.ara);
        const suzulmus = items.filter((x) =>
          (!durum.format || x.format === durum.format)
          && (!durum.kategori || x.kategori === durum.kategori)
          && (!durum.durum || x.durum === durum.durum)
          && (!ara || normMetin([x.baslik, x.detay, x.oneren, x.materyal].join(' ')).includes(ara)));
        const suzgecli = !!(durum.ara || durum.format || durum.kategori || durum.durum);

        if (!suzulmus.length) {
          return emptyState({
            ikon: 'filtre',
            baslik: 'Uyan fikir yok',
            metin: 'Arama ya da filtreleri değiştirip tekrar bak.',
            eylem: button({ metin: 'Filtreleri temizle', onClick: temizle }),
          });
        }

        return [
          el('div', { class: 'gn-ozet' },
            el('p', { class: 'soluk kucuk sayi', role: 'status' }, `${suzulmus.length} fikir`),
            suzgecli && button({ metin: 'Filtreleri temizle', tur: 'sade', onClick: temizle })),
          el('div', { class: 'liste' }, suzulmus.map((item) => el('button', {
            type: 'button', class: 'satir gn-satir', dataset: { odak: `fikir-${item.id}` },
            on: { click: () => openDetail(ctx, item) },
          },
          el('span', { class: 'satir__govde' },
            el('span', { class: 'satir__baslik' }, item.baslik),
            el('span', { class: 'gn-satir__rozet' },
              badge(item.durum, durumTonu(item.durum)),
              badge(item.format),
              badge(item.kategori)),
            el('span', { class: 'satir__alt' },
              item.oneren && el('span', null, item.oneren),
              item.tarih && el('span', { class: 'sayi' }, item.tarih))),
          el('span', { class: 'satir__ok' }, icon('ileri'))))),
        ];
      },
    });
  },
};
