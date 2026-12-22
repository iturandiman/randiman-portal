/** Haftalık Plan: satırlar haftalar (pazartesi), sütunlar ekipler. */
import { el, icon } from '../../core/dom.js';
import { bugun, ekle, format, formatKisa, fromInput, haftaBasi, parse, teslimDurumu, toInput } from '../../core/dates.js';
import { button } from '../../core/ui.js';
import { durumIkonu, sirala, sorumluMetni } from './liste.js';

const HAFTA_SAYISI = 8;
const HUCRE_SINIRI = 4;

const sonTariheGore = (a, b) => parse(a.sonTarih) - parse(b.sonTarih);

function kartcik(g, o) {
  const t = teslimDurumu(g);
  const gun = formatKisa(parse(g.sonTarih));
  return el('li', null, el('button', {
    type: 'button', class: ['tk-is', t.ton && `tk-ton--${t.ton}`], dataset: { odak: `hafta-${g.id}` }, on: { click: () => o.detay(g) },
  },
  el('span', { class: 'tk-is__ad' }, g.gorev),
  el('span', { class: 'tk-is__alt' },
    el('span', { class: ['rozet', t.ton && `rozet--${t.ton}`] }, icon(durumIkonu(g.durum)), el('span', null, gun)),
    el('span', { class: 'gizli-metin' }, `${g.durum}, ${t.metin}.`),
    el('span', { class: 'tk-is__kisi' }, sorumluMetni(g, 2)))));
}

function hucre(isler, o, anahtar, etiket) {
  if (!isler.length) return el('span', { class: 'tk-bos' }, el('span', { 'aria-hidden': 'true' }, '-'), el('span', { class: 'gizli-metin' }, 'Görev yok'));
  const acik = o.durum.acikHucreler.has(anahtar);
  const fazla = isler.length - HUCRE_SINIRI;
  return [
    el('ul', { class: 'tk-isler', 'aria-label': etiket }, (acik ? isler : isler.slice(0, HUCRE_SINIRI)).map((g) => kartcik(g, o))),
    fazla > 0 && el('button', {
      type: 'button', class: 'tk-fazla', 'aria-expanded': String(acik), dataset: { odak: `fazla-${anahtar}` },
      on: { click: () => { if (acik) o.durum.acikHucreler.delete(anahtar); else o.durum.acikHucreler.add(anahtar); o.ciz(); } },
    }, acik ? 'Daha az göster' : `${fazla} görev daha`),
  ];
}

function gezinme(o, ilk, buHafta) {
  const git = (hafta) => { o.durum.hafta = hafta; o.ciz(); };
  const son = ekle(ilk, HAFTA_SAYISI * 7 - 1);
  return el('div', { class: 'tk-gezin' },
    el('div', { class: 'tk-gezin__ok' },
      button({ tur: 'ikon', ikon: 'geri', etiket: 'Önceki hafta', onClick: () => git(ekle(ilk, -7)), sinif: 'tk-onceki', odak: 'hafta-onceki' }),
      el('p', { class: 'tk-gezin__baslik sayi', role: 'status' }, `${format(ilk)} - ${format(son)}`),
      button({ tur: 'ikon', ikon: 'ileri', etiket: 'Sonraki hafta', onClick: () => git(ekle(ilk, 7)), sinif: 'tk-sonraki', odak: 'hafta-sonraki' })),
    el('label', { class: 'tk-gezin__tarih' },
      el('span', { class: 'kucuk soluk' }, 'Başlangıç'),
      el('input', {
        type: 'date', class: 'girdi', value: toInput(format(ilk)), min: '1900-01-01', max: '2200-12-31', dataset: { odak: 'hafta-tarih' },
        on: { change: (e) => { const gun = parse(fromInput(e.target.value)); if (gun != null) git(haftaBasi(gun)); } },
      })),
    button({ metin: 'Bu hafta', ikon: 'takvim', disabled: ilk === buHafta, onClick: () => { o.odakla('hafta-tarih'); git(buHafta); } }));
}

export function haftalikGorunumu(items, o) {
  const bugunNo = bugun();
  const buHafta = haftaBasi(bugunNo);
  const ilk = o.durum.hafta == null ? buHafta : o.durum.hafta;
  const ekipler = o.ekipler;
  const gorunen = items.filter((g) => g.durum !== 'İptal');
  const tarihsiz = gorunen.filter((g) => parse(g.sonTarih) == null).length;
  const eskiGeciken = gorunen.filter((g) => teslimDurumu(g, bugunNo).kod === 'gecikti' && parse(g.sonTarih) < ilk);

  const haftalar = Array.from({ length: HAFTA_SAYISI }, (_, i) => {
    const bas = ekle(ilk, i * 7);
    const isler = gorunen.filter((g) => { const t = parse(g.sonTarih); return t != null && t >= bas && t <= bas + 6; }).sort(sonTariheGore);
    return { bas, isler, simdi: bas === buHafta, aralik: `${formatKisa(bas)} - ${formatKisa(bas + 6)}` };
  });
  const ekipIsleri = (h, ekip) => sirala(h.isler.filter((g) => g.ekip === ekip), bugunNo).sort(sonTariheGore);

  const haftaBasligi = (h) => [
    el('span', { class: 'tk-hafta__aralik sayi' }, h.aralik),
    el('span', { class: 'tk-hafta__adet sayi' }, `${h.isler.length} görev`),
    h.simdi && el('span', { class: 'rozet rozet--orange' }, 'Bu hafta'),
  ];

  const tablo = () => el('div', { class: 'tk-plan', tabindex: '0', role: 'region', 'aria-label': 'Haftalık plan tablosu', dataset: { kaydir: 'plan' } },
    el('table', { style: { '--tk-sutun': String(ekipler.length) } },
      el('thead', null, el('tr', null,
        el('th', { scope: 'col' }, 'Hafta'),
        ekipler.map((e) => el('th', { scope: 'col' }, e)))),
      el('tbody', null, haftalar.map((h) => el('tr', { class: h.simdi && 'tk-buhafta', 'aria-current': h.simdi ? 'date' : null },
        el('th', { scope: 'row' }, haftaBasligi(h)),
        ekipler.map((e) => el('td', null, hucre(ekipIsleri(h, e), o, `${h.bas}|${e}`, `${e}, ${h.aralik}`))))))));

  const kartlar = () => el('div', { class: 'yigin' }, haftalar.map((h) =>
    el('section', { class: ['tk-hafta', h.simdi && 'tk-buhafta'], 'aria-current': h.simdi ? 'date' : null },
      el('h2', { class: 'tk-hafta__bas' }, haftaBasligi(h)),
      h.isler.length
        ? ekipler.map((e) => {
          const isler = ekipIsleri(h, e);
          return isler.length > 0 && el('div', { class: 'tk-hafta__ekip' },
            el('h3', null, e, el('span', { class: 'soluk sayi' }, ` · ${isler.length}`)),
            hucre(isler, o, `${h.bas}|${e}`, `${e}, ${h.aralik}`));
        })
        : el('p', { class: 'tk-hafta__bos' }, 'Bu haftaya teslimli görev yok.'))));

  return [
    gezinme(o, ilk, buHafta),
    eskiGeciken.length > 0 && el('div', { class: 'tk-not' },
      icon('uyari'),
      el('span', { class: 'esne' }, `Bu aralıktan önce ${eskiGeciken.length} geciken görev var.`),
      button({ metin: 'Listede göster', tur: 'sade', onClick: () => o.listede('gecikti') })),
    o.genis ? tablo() : kartlar(),
    tarihsiz > 0 && el('div', { class: 'tk-not' },
      icon('bilgi'),
      el('span', { class: 'esne' }, `${tarihsiz} görevin son tarihi yok; haftalık planda görünmez.`),
      button({ metin: 'Listede göster', tur: 'sade', onClick: () => o.listede('tarihsiz') })),
  ];
}
