/** Aylık takvim: pazartesiden pazara ızgara, görevler son tarih gününde. */
import { el, icon } from '../../core/dom.js';
import { AYLAR, GUNLER, GUNLER_KISA, ayEkle, ayIzgarasi, bugun, ekle, format, formatUzun, gunNo, haftaBasi, parcala, parse, teslimDurumu } from '../../core/dates.js';
import { button } from '../../core/ui.js';
import { durumIkonu, gorevListesi, sirala } from './liste.js';

const HUCRE_SINIRI = 3;

/** Aydan aya geçerken gün numarasını ayın uzunluğuna sığdırır. */
function ayKaydir(gun, n) {
  const p = parcala(gun);
  const h = ayEkle(p.yil, p.ay, n);
  const s = ayEkle(h.yil, h.ay, 1);
  return gunNo(h.yil, h.ay, Math.min(p.gun, gunNo(s.yil, s.ay, 1) - gunNo(h.yil, h.ay, 1)));
}

export function aylikGorunumu(items, o) {
  const bugunNo = bugun();
  const secili = o.durum.gun == null ? bugunNo : o.durum.gun;
  const { yil, ay } = parcala(secili);
  const gorunen = items.filter((g) => g.durum !== 'İptal');
  const gunler = new Map();
  for (const g of sirala(gorunen, bugunNo)) {
    const t = parse(g.sonTarih);
    if (t == null) continue;
    if (!gunler.has(t)) gunler.set(t, []);
    gunler.get(t).push(g);
  }
  const git = (gun) => { o.durum.gun = gun; o.ciz(); };
  const sec = (gun) => { o.odakla(`gun-${gun}`); git(gun); };
  const tus = (e, gun) => {
    const hedef = {
      ArrowLeft: () => ekle(gun, -1), ArrowRight: () => ekle(gun, 1), ArrowUp: () => ekle(gun, -7), ArrowDown: () => ekle(gun, 7),
      Home: () => haftaBasi(gun), End: () => haftaBasi(gun) + 6, PageUp: () => ayKaydir(gun, -1), PageDown: () => ayKaydir(gun, 1),
    }[e.key];
    if (!hedef) return;
    e.preventDefault();
    sec(hedef());
  };

  const hucre = (gun) => {
    const isler = gunler.get(gun) || [];
    const p = parcala(gun);
    const geciken = isler.filter((g) => teslimDurumu(g, bugunNo).kod === 'gecikti').length;
    const biten = isler.filter((g) => g.durum === 'Tamamlandı').length;
    const ton = geciken ? 'danger' : isler.length && biten === isler.length ? 'ok'
      : isler.length && gun - bugunNo <= 3 && gun >= bugunNo ? 'warn' : 'info';
    const etiket = [formatUzun(gun), isler.length ? `${isler.length} görev` : 'görev yok',
      geciken && `${geciken} geciken`, biten && `${biten} tamamlanan`, gun === bugunNo && 'bugün'].filter(Boolean).join(', ');
    return el('div', {
      role: 'gridcell', 'aria-selected': String(gun === secili),
      class: ['tk-gun', p.ay !== ay && 'tk-gun--dis', gun === bugunNo && 'tk-gun--bugun', gun === secili && 'tk-gun--secili'],
      on: { click: (e) => { if (!e.target.closest('button')) sec(gun); } },
    },
    el('button', {
      type: 'button', class: 'tk-gun__sec', 'aria-label': etiket, 'aria-current': gun === bugunNo ? 'date' : null,
      tabindex: gun === secili ? '0' : '-1', dataset: { odak: `gun-${gun}` },
      on: { click: () => sec(gun), keydown: (e) => tus(e, gun) },
    },
    el('span', { class: 'tk-gun__no sayi' }, p.gun),
    isler.length > 0 && el('span', { class: ['tk-gun__isaret', `tk-ton--${ton}`], 'aria-hidden': 'true' },
      icon(ton === 'danger' ? 'uyari' : ton === 'ok' ? 'tamam' : ton === 'warn' ? 'saat' : 'isler'),
      el('span', { class: 'sayi' }, isler.length))),
    // Klavye kullanıcıları görevlere günü seçince alttaki gündemden ulaşır.
    o.genisTakvim && el('div', { class: 'tk-gun__isler' },
      isler.slice(0, HUCRE_SINIRI).map((g) => {
        const t = teslimDurumu(g, bugunNo);
        return el('button', {
          type: 'button', tabindex: '-1', class: ['tk-gun__is', t.ton && `tk-ton--${t.ton}`], title: `${g.gorev} (${g.durum}, ${t.metin})`,
          on: { click: () => o.detay(g) },
        }, icon(durumIkonu(g.durum)), el('span', null, g.gorev));
      }),
      isler.length > HUCRE_SINIRI && el('button', {
        type: 'button', tabindex: '-1', class: 'tk-gun__fazla', on: { click: () => sec(gun) },
      }, `${isler.length - HUCRE_SINIRI} daha`)));
  };

  const izgara = ayIzgarasi(yil, ay);
  const satirlar = [];
  for (let i = 0; i < izgara.length; i += 7) satirlar.push(el('div', { role: 'row', class: 'tk-takvim__satir' }, izgara.slice(i, i + 7).map(hucre)));

  const seciliIsler = gunler.get(secili) || [];
  const ayGunleri = [...gunler.keys()].filter((g) => { const p = parcala(g); return p.yil === yil && p.ay === ay; }).sort((a, b) => a - b);
  const ayAdedi = ayGunleri.reduce((n, g) => n + gunler.get(g).length, 0);
  const tarihsiz = gorunen.filter((g) => parse(g.sonTarih) == null).length;

  return [
    el('div', { class: 'tk-gezin' },
      el('div', { class: 'tk-gezin__ok' },
        button({ tur: 'ikon', ikon: 'geri', etiket: 'Önceki ay', onClick: () => git(ayKaydir(secili, -1)), sinif: 'tk-onceki', odak: 'ay-onceki' }),
        el('h2', { class: 'tk-gezin__baslik', 'aria-live': 'polite' }, `${AYLAR[ay - 1]} ${yil}`),
        button({ tur: 'ikon', ikon: 'ileri', etiket: 'Sonraki ay', onClick: () => git(ayKaydir(secili, 1)), sinif: 'tk-sonraki', odak: 'ay-sonraki' })),
      button({ metin: 'Bugün', ikon: 'takvim', onClick: () => git(bugunNo), sinif: 'tk-bugun', odak: 'ay-bugun' })),
    el('div', { class: 'tk-takvim', role: 'grid', 'aria-label': `${AYLAR[ay - 1]} ${yil} takvimi` },
      el('div', { role: 'row', class: 'tk-takvim__satir tk-takvim__bas' },
        GUNLER_KISA.map((k, i) => el('span', { role: 'columnheader', 'aria-label': GUNLER[i] }, k))),
      satirlar),
    el('section', { class: 'tk-gundem' },
      el('div', { class: 'tk-gundem__bas' },
        el('h2', { class: 'baslik-2' }, formatUzun(secili)),
        o.acabilir && button({ metin: 'Bu güne görev', ikon: 'arti', onClick: () => o.yeni({ sonTarih: format(secili) }) })),
      seciliIsler.length
        ? gorevListesi(seciliIsler, o, { onek: 'gun', baslikli: false, etiket: 'Seçili günün görevleri' })
        : el('p', { class: 'soluk' }, 'Bu güne teslimli görev yok.')),
    el('section', { class: 'tk-gundem' },
      el('div', { class: 'tk-gundem__bas' },
        el('h2', { class: 'baslik-2' }, `${AYLAR[ay - 1]} gündemi`),
        el('span', { class: 'soluk kucuk sayi' }, `${ayAdedi} görev`)),
      ayGunleri.length
        ? ayGunleri.map((g) => el('div', { class: 'tk-gundem__gun' },
          el('h3', { class: g === bugunNo && 'tk-bugun-metin' }, formatUzun(g), g === bugunNo && ' (bugün)'),
          gorevListesi(gunler.get(g), o, { onek: 'ay', baslikli: false, etiket: formatUzun(g) })))
        : el('p', { class: 'soluk' }, 'Bu ay teslimli görev yok.'),
      tarihsiz > 0 && el('div', { class: 'tk-not' },
        icon('bilgi'),
        el('span', { class: 'esne' }, `${tarihsiz} görevin son tarihi yok; takvimde görünmez.`),
        button({ metin: 'Listede göster', tur: 'sade', onClick: () => o.listede('tarihsiz') }))),
  ];
}
