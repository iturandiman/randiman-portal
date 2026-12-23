/** Şirketler: Org+YK için aranabilir tam liste; satır şirket sayfasını açar. Üye önerileri "Öneri" etiketiyle gelir. */
import { el, icon, mount } from '../core/dom.js';
import { hrefFor } from '../core/router.js';
import { alanAdi, durumTonu, normMetin, oncelikTonu } from '../core/teams.js';
import { badge, bindQuery, busy, button, chips, emptyState, pageHead, searchBox } from '../core/ui.js';
import { openCreate } from './sponsor.js';

const SAYFA = 60;
const MAIL_BULUCU_NOTU = 'Mail Bulucu ile eklendi'; // sunucunun yazdığı bağlantı metni

/** Üyenin önerdiği, henüz iletişime geçilmemiş ve kişisi bulunmamış firma. */
export const oneriMi = (x) => x.durum === 'İletişime Geçilmedi' && !x.kisiSayisi && x.baglanti !== MAIL_BULUCU_NOTU;

const SUZGEC = {
  '': { ad: 'Hepsi', uyar: () => true },
  oneri: { ad: 'Öneri', uyar: oneriMi },
  bekliyor: { ad: 'Mail bekliyor', uyar: (x) => x.mailBekleyen > 0 },
  kisisiz: { ad: 'Kişisi yok', uyar: (x) => !x.kisiSayisi },
  surec: { ad: 'Görüşülüyor', uyar: (x) => ['İletişime Geçildi', 'Yanıt Bekleniyor'].includes(x.durum) },
  olumlu: { ad: 'Olumlu', uyar: (x) => x.durum === 'Olumlu' },
  olumsuz: { ad: 'Olumsuz', uyar: (x) => x.durum === 'Olumsuz' },
};

function satir(x) {
  const oneri = oneriMi(x);
  return el('a', { class: 'satir gn-satir', href: hrefFor(`sirket/${x.sirketId}`), dataset: { odak: `sirket-${x.id}` } },
    el('span', { class: 'satir__govde' },
      el('span', { class: 'satir__baslik' }, x.firma),
      el('span', { class: 'gn-satir__rozet' },
        oneri ? badge('Öneri', 'info', 'fikir') : badge(x.durum, durumTonu(x.durum)),
        badge(x.oncelik, oncelikTonu(x.oncelik), 'bayrak'),
        x.kisiSayisi > 0 && badge(`${x.kisiSayisi} kişi`, '', 'kisiler'),
        x.mailBekleyen > 0 && badge(`${x.mailBekleyen} mail bekliyor`, 'warn', 'mail')),
      el('span', { class: 'satir__alt' },
        x.sektor && el('span', null, x.sektor),
        alanAdi(x.web) && el('span', null, alanAdi(x.web)),
        x.arastiran && el('span', null, oneri ? `Öneren: ${x.arastiran}` : x.arastiran))),
    el('span', { class: 'satir__ok' }, icon('ileri')));
}

let son = null;

export default {
  title: 'Şirketler',
  render(root, ctx) {
    // Şirket sayfasından dönünce süzgeç yerinde durur.
    if (!son || son.nickname !== ctx.user.nickname) son = { nickname: ctx.user.nickname, durum: { ara: '', suz: '', sektor: '', sinir: SAYFA } };
    const { durum } = son;
    const suz = (alan, deger) => { durum[alan] = deger; durum.sinir = SAYFA; bag.ciz(); };
    const ekle = (e) => busy(e.currentTarget, () => openCreate(ctx));

    const arama = searchBox({ yerTutucu: 'Şirket, sektör, web sitesi ya da kişi ara', onInput: (v) => suz('ara', v) });
    arama.input.value = durum.ara;
    const sektorSec = el('select', { class: 'girdi', 'aria-label': 'Sektör filtresi', on: { change: (e) => suz('sektor', e.target.value) } });
    const cipKutu = el('div', { class: 'sr-cipler' });
    const kutu = el('div');
    let cip = null;
    let cipSayilari = '';

    const temizle = () => {
      Object.assign(durum, { ara: '', suz: '', sektor: '', sinir: SAYFA });
      arama.input.value = '';
      sektorSec.value = '';
      cip.set('');
      bag.ciz();
    };

    function suzgecCiz(items) {
      const sektorler = [...new Set(items.map((x) => x.sektor).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'tr'));
      const sayilar = JSON.stringify([sektorler, Object.values(SUZGEC).map((s) => items.filter(s.uyar).length)]);
      if (sayilar === cipSayilari) return;
      cipSayilari = sayilar;
      mount(sektorSec, el('option', { value: '' }, 'Tüm sektörler'), sektorler.map((s) => el('option', { value: s }, s)));
      sektorSec.value = durum.sektor;
      cip = chips({
        etiket: 'Durum', kaydir: true, deger: durum.suz, onChange: (v) => suz('suz', v),
        secenekler: Object.entries(SUZGEC).map(([deger, s]) => ({ deger, metin: s.ad, sayi: items.filter(s.uyar).length })),
      });
      mount(cipKutu, cip.el);
    }

    const suzgecler = el('div', { class: 'gn-suzgec sr-suzgec' }, arama.el, sektorSec);
    suzgecler.hidden = true;
    root.append(
      pageHead({
        baslik: 'Şirketler', aciklama: 'Önerilen ve görüşülen bütün firmalar. Bilgi girmek ya da kişi bulmak için şirketi aç.',
        eylemler: [button({ metin: 'Şirket ekle', ikon: 'arti', tur: 'ana', onClick: ekle })],
      }),
      suzgecler, cipKutu, kutu);

    const bag = bindQuery(kutu, {
      action: 'sponsors.list', signal: ctx.signal,
      render({ items = [] }) {
        suzgecler.hidden = cipKutu.hidden = !items.length;
        if (!items.length) {
          return emptyState({ ikon: 'sirket', baslik: 'Henüz şirket yok', metin: 'Üyelerin önerdiği firmalar burada görünür.',
            eylem: button({ metin: 'Şirket ekle', ikon: 'arti', tur: 'ana', onClick: ekle }) });
        }
        suzgecCiz(items);
        const ara = normMetin(durum.ara);
        const l = items.filter((x) => SUZGEC[durum.suz].uyar(x) && (!durum.sektor || x.sektor === durum.sektor)
          && (!ara || normMetin([x.firma, x.sektor, x.web, x.kisi, x.arastiran, x.urun, x.faaliyet].join(' ')).includes(ara)));
        if (durum.suz === 'bekliyor') l.sort((a, b) => b.mailBekleyen - a.mailBekleyen);
        const suzgecli = !!(durum.ara || durum.suz || durum.sektor);
        if (!l.length) {
          return emptyState({ ikon: 'filtre', baslik: 'Uyan şirket yok', metin: 'Aramayı değiştir ya da şirketi listeye ekle.',
            eylem: button({ metin: 'Filtreleri temizle', onClick: temizle }) });
        }
        return [
          el('div', { class: 'gn-ozet' },
            el('p', { class: 'soluk kucuk sayi', role: 'status' }, `${l.length} şirket`),
            suzgecli && button({ metin: 'Filtreleri temizle', tur: 'sade', onClick: temizle })),
          el('div', { class: 'liste' }, l.slice(0, durum.sinir).map(satir)),
          l.length > durum.sinir && button({ metin: `Daha fazla göster (${l.length - durum.sinir})`, blok: true, sinif: 'sr-daha', onClick: () => { durum.sinir += SAYFA; bag.ciz(); } }),
        ];
      },
    });
  },
};
