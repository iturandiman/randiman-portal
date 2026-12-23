/** Atölye İhtiyaç: Deniz widget'ı, ihtiyaç listesi, oluşturma ve YK durum güncelleme (docs/SOZLESME.md 1.6). */
import { CONFIG } from '../config.js';
import { api } from '../core/api.js';
import { getUser } from '../core/auth.js';
import { el, icon, mount, safeUrl } from '../core/dom.js';
import { invalidate, mutate } from '../core/store.js';
import { sil } from '../core/sil.js';
import { durumTonu, ihtiyacEkibi, isYK, kendiKaydi, normMetin, oncelikTonu, VARSAYILAN_SECENEKLER } from '../core/teams.js';
import { badge, bindQuery, busy, button, emptyState, extLink, formSheet, infoList, openSheet, pageHead, searchBox, silBolumu, toast } from '../core/ui.js';
import { mountDeniz } from './deniz-widget.js';

async function secenekleriAl(ctx) {
  try {
    const b = await ctx.bootstrap();
    const s = b && b.secenekler && b.secenekler.ihtiyac;
    if (s) {
      return {
        ekip: (s.ekip && s.ekip.length) ? s.ekip : VARSAYILAN_SECENEKLER.ihtiyac.ekip,
        onem: (s.onem && s.onem.length) ? s.onem : VARSAYILAN_SECENEKLER.ihtiyac.onem,
        durum: (s.durum && s.durum.length) ? s.durum : VARSAYILAN_SECENEKLER.ihtiyac.durum,
      };
    }
  } catch { /* varsayılan seçeneklere dön */ }
  return VARSAYILAN_SECENEKLER.ihtiyac;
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
  const varsayilanEkip = baslangic.ekip || ihtiyacEkibi(user);
  const ekipDeger = sec.ekip.includes(varsayilanEkip) ? varsayilanEkip : sec.ekip[0];
  const onemDeger = baslangic.onem && sec.onem.includes(baslangic.onem)
    ? baslangic.onem
    : (sec.onem.includes('Orta') ? 'Orta' : sec.onem[0]);

  const sonuc = await formSheet({
    title: 'Yeni ihtiyaç',
    subtitle: user ? `İsteyen olarak ${user.adSoyad} otomatik yazılır.` : 'İsteyen olarak oturumdaki adın otomatik yazılır.',
    submitText: 'İhtiyacı ekle',
    basari: 'İhtiyaç listeye eklendi',
    alanlar: [
      { ad: 'ihtiyac', etiket: 'İhtiyaç ne?', zorunlu: true, enAz: 2, enCok: 160, yerTutucu: 'Örn: 125 mm kesme diski, M8 lokma takımı', deger: baslangic.ihtiyac },
      { ad: 'ekip', etiket: 'İsteyen ekip', tur: 'select', zorunlu: true, secenekler: sec.ekip, deger: ekipDeger },
      { ad: 'onem', etiket: 'Önemi', tur: 'chips', zorunlu: true, secenekler: sec.onem, deger: onemDeger },
      { ad: 'aciklama', etiket: 'Açıklama', tur: 'textarea', zorunlu: true, enAz: 3, enCok: 1000, yerTutucu: 'Adet, ölçü, nerede kullanılacak?', deger: baslangic.aciklama },
      { ad: 'link', etiket: 'Örnek ürün linki', tur: 'url', enCok: 500, yerTutucu: 'https://...', deger: baslangic.link },
    ],
    submit: (degerler, istekId) => api('needs.create', { ...degerler, istekId }),
  });
  if (!sonuc) return null;
  if (sonuc.item) {
    mutate('needs.list', {}, (v) => ({ ...v, items: [sonuc.item, ...(v.items || []).filter((x) => x.id !== sonuc.item.id)] }));
  }
  invalidate('needs.list');
  return sonuc.item || null;
}

async function openDetail(ctx, item) {
  const user = ctx.user || getUser();
  const yk = isYK(user);
  const silici = (adim) => { if (adim === 'sil') sil('ihtiyac', item.id, { ad: item.ihtiyac }); };

  const ozet = el('div', { class: 'sira' },
    badge(item.onem, oncelikTonu(item.onem), item.onem === 'Acil' ? 'uyari' : 'bayrak'),
    badge(item.durum, durumTonu(item.durum)),
    badge(item.ekip));

  const bilgiler = infoList([
    { etiket: 'İsteyen', deger: item.kisi },
    { etiket: 'Tarih', deger: item.tarih },
    { etiket: 'Açıklama', deger: item.aciklama, tam: true },
    item.link && { etiket: 'Ürün linki', deger: extLink(item.link, item.link, { class: 'kir' }), tam: true },
  ]);

  if (!yk) {
    openSheet({
      title: item.ihtiyac,
      subtitle: `${item.ekip} · ${item.onem}`,
      body: (s) => el('div', { class: 'yigin' }, ozet, bilgiler, kendiKaydi(user, item.kisi) && silBolumu(s, silici)),
    });
    return null;
  }

  const sec = await secenekleriAl(ctx);
  if (ctx.signal && ctx.signal.aborted) return null;
  const durumSecenekleri = sec.durum.includes(item.durum) ? sec.durum : [item.durum, ...sec.durum];
  const sonuc = await formSheet({
    title: item.ihtiyac,
    subtitle: `${item.ekip} · ${item.onem}`,
    submitText: 'Durumu güncelle',
    sil: silici,
    ust: el('div', { class: 'yigin' }, ozet, bilgiler),
    alanlar: [
      { ad: 'durum', etiket: 'Durum', tur: 'chips', zorunlu: true, secenekler: durumSecenekleri, deger: item.durum },
    ],
    submit: async (d) => {
      if (d.durum === item.durum) return { degismedi: true };
      return api('needs.update', { id: item.id, durum: d.durum });
    },
  });
  if (!sonuc) return null;
  if (sonuc.degismedi) {
    toast('Değişiklik yapılmadı.', { tur: 'info' });
    return null;
  }
  if (sonuc.item) {
    mutate('needs.list', {}, (v) => ({
      ...v, items: (v.items || []).map((x) => (x.id === item.id ? sonuc.item : x)),
    }));
  }
  invalidate('needs.list');
  toast('İhtiyaç durumu güncellendi');
  return sonuc.item || null;
}

export default {
  title: 'Atölye İhtiyaç',
  render(root, ctx) {
    const denizKutu = el('div', { class: 'gn-atolye-ust__widget' });
    const temizleDeniz = mountDeniz(denizKutu);

    const durum = { ara: '', ekip: '', onem: '', durum: '' };
    const suz = (alan, deger) => { durum[alan] = deger; bag.ciz(); };

    const arama = searchBox({ yerTutucu: 'İhtiyaç, açıklama veya kişi ara', onInput: (v) => suz('ara', v) });
    const secim = (alan, etiket, hepsi, degerler) => {
      const s = el('select', { class: 'girdi', 'aria-label': etiket, on: { change: (e) => suz(alan, e.target.value) } });
      secenekleriDoldur(s, hepsi, degerler);
      return s;
    };
    const ekipSec = secim('ekip', 'Ekip filtresi', 'Tüm ekipler', VARSAYILAN_SECENEKLER.ihtiyac.ekip);
    const onemSec = secim('onem', 'Önem filtresi', 'Her önem', VARSAYILAN_SECENEKLER.ihtiyac.onem);
    const durumSec = secim('durum', 'Durum filtresi', 'Her durum', VARSAYILAN_SECENEKLER.ihtiyac.durum);

    const suzgecler = el('div', { class: 'gn-suzgec' }, arama.el, ekipSec, onemSec, durumSec);
    const kutu = el('div');

    const temizle = () => {
      Object.assign(durum, { ara: '', ekip: '', onem: '', durum: '' });
      arama.input.value = '';
      ekipSec.value = '';
      onemSec.value = '';
      durumSec.value = '';
      bag.ciz();
    };

    const sheetUrl = safeUrl(CONFIG.SHEETS.atolye);

    root.append(
      el('div', { class: 'gn-atolye-ust' },
        denizKutu,
        pageHead({
          baslik: 'Atölye İhtiyaç',
          aciklama: 'Eksik malzeme ve ekipman talepleri.',
          eylemler: [button({ metin: 'İhtiyaç ekle', ikon: 'arti', tur: 'ana', onClick: (e) => busy(e.currentTarget, () => openCreate(ctx)) })],
        })),
      suzgecler,
      kutu,
      sheetUrl && el('div', { class: 'gn-alt-eylem' },
        button({ metin: "Excel / Sheet'i aç", ikon: 'tablo', href: sheetUrl })),
    );

    secenekleriAl(ctx).then((sec) => {
      if (ctx.signal.aborted) return;
      secenekleriDoldur(ekipSec, 'Tüm ekipler', sec.ekip);
      secenekleriDoldur(onemSec, 'Her önem', sec.onem);
      secenekleriDoldur(durumSec, 'Her durum', sec.durum);
    });

    const bag = bindQuery(kutu, {
      action: 'needs.list',
      signal: ctx.signal,
      render({ items = [] }) {
        if (!items.length) {
          return emptyState({
            ikon: 'anahtar',
            baslik: 'Henüz ihtiyaç yok',
            metin: 'İlk atölye ihtiyacını sen ekle.',
            eylem: button({ metin: 'İhtiyaç ekle', ikon: 'arti', tur: 'ana', onClick: (e) => busy(e.currentTarget, () => openCreate(ctx)) }),
          });
        }
        const ara = normMetin(durum.ara);
        const suzulmus = items.filter((x) =>
          (!durum.ekip || x.ekip === durum.ekip)
          && (!durum.onem || x.onem === durum.onem)
          && (!durum.durum || x.durum === durum.durum)
          && (!ara || normMetin([x.ihtiyac, x.aciklama, x.kisi, x.ekip].join(' ')).includes(ara)));
        const suzgecli = !!(durum.ara || durum.ekip || durum.onem || durum.durum);

        if (!suzulmus.length) {
          return emptyState({
            ikon: 'filtre',
            baslik: 'Uyan ihtiyaç yok',
            metin: 'Arama ya da filtreleri değiştirip tekrar bak.',
            eylem: button({ metin: 'Filtreleri temizle', onClick: temizle }),
          });
        }

        const acilSayi = suzulmus.filter((x) => x.onem === 'Acil' && x.durum !== 'Alındı' && x.durum !== 'Reddedildi').length;

        return [
          el('div', { class: 'gn-ozet' },
            el('p', { class: 'soluk kucuk sayi', role: 'status' },
              `${suzulmus.length} ihtiyaç${acilSayi ? ` · ${acilSayi} acil` : ''}`),
            suzgecli && button({ metin: 'Filtreleri temizle', tur: 'sade', onClick: temizle })),
          el('div', { class: 'liste' }, suzulmus.map((item) => {
            const acil = item.onem === 'Acil';
            return el('button', {
              type: 'button',
              class: ['satir', 'gn-satir', acil && 'gn-satir--acil'], dataset: { odak: `ihtiyac-${item.id}` },
              on: { click: () => openDetail(ctx, item) },
            },
            el('span', { class: 'satir__govde' },
              el('span', { class: 'satir__baslik' }, item.ihtiyac),
              el('span', { class: 'gn-satir__rozet' },
                badge(item.onem, oncelikTonu(item.onem), acil ? 'uyari' : 'bayrak'),
                badge(item.durum, durumTonu(item.durum)),
                badge(item.ekip)),
              el('span', { class: 'satir__alt' },
                item.kisi && el('span', null, item.kisi),
                item.tarih && el('span', { class: 'sayi' }, item.tarih))),
            el('span', { class: 'satir__ok' }, icon('ileri')));
          })),
        ];
      },
    });

    return temizleDeniz;
  },
};
