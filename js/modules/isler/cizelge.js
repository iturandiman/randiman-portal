/** Zaman çizelgesi: ekip başına bir renk, görev başına başlangıçtan bitişe bir çizgi. */
import { el, icon } from '../../core/dom.js';
import { AYLAR, bugun, ekle, haftaBasi, parcala, parse, teslimDurumu } from '../../core/dates.js';
import { EKIPLER } from '../../core/teams.js';
import { button } from '../../core/ui.js';
import { durumIkonu, sorumluMetni } from './liste.js';

const HAFTA = 6;
const GUN = HAFTA * 7;
const kisaTarih = (gun) => { const p = parcala(gun); return `${p.gun} ${AYLAR[p.ay - 1].slice(0, 3)}`; };

/**
 * Çizginin uçları. Bitiş: tamamlananda bitiş tarihi, diğerlerinde son tarih.
 * Son tarihi olmayan süren iş bugüne kadar çizilir; geciken işin bugüne kadarki payı `gecikme`dir.
 */
export function cizgi(g, bugunNo) {
  const bas = parse(g.baslangic);
  const son = parse(g.sonTarih);
  const bitti = g.durum === 'Tamamlandı' ? parse(g.bitisTarihi) : null;
  const uc = bitti ?? son;
  if (bas == null && uc == null) return null;
  const a = bas == null ? uc : uc == null ? bas : Math.min(bas, uc);
  const b = uc ?? Math.max(bas, bugunNo);
  const gecikme = teslimDurumu(g, bugunNo).kod === 'gecikti' ? bugunNo : null;
  return { a, b, gecikme, bassiz: bas == null, ucsuz: uc == null };
}

function aralikMetni(c) {
  if (c.bassiz) return `${kisaTarih(c.b)}, başlangıç yok`;
  if (c.ucsuz) return `${kisaTarih(c.a)}, son tarih yok`;
  return c.a === c.b ? kisaTarih(c.a) : `${kisaTarih(c.a)} – ${kisaTarih(c.b)}`;
}

export function cizelgeGorunumu(items, o) {
  const bugunNo = bugun();
  const ilk = o.durum.cizelge == null ? haftaBasi(bugunNo) - 7 : o.durum.cizelge;
  const sonGun = ilk + GUN - 1;
  const bugunVar = bugunNo >= ilk && bugunNo <= sonGun;
  const yuzde = (gun) => (Math.min(Math.max(gun, ilk), ilk + GUN) - ilk) / GUN * 100;
  const git = (gun) => { o.durum.cizelge = gun; o.ciz(); };

  const gorunen = items.filter((g) => g.durum !== 'İptal').map((g) => ({ g, c: cizgi(g, bugunNo) }));
  const tarihsiz = gorunen.filter((x) => !x.c).length;
  const cizilen = gorunen.filter((x) => x.c && x.c.a <= sonGun && Math.max(x.c.b, x.c.gecikme ?? x.c.b) >= ilk);
  const disarida = gorunen.length - tarihsiz - cizilen.length;

  const parca = (a, b, sinif) => b >= ilk && a <= sonGun && el('span', {
    class: ['tk-cizgi', sinif, a < ilk && 'tk-cizgi--soldan', b > sonGun && 'tk-cizgi--sagdan'],
    style: { left: `${yuzde(a)}%`, width: `${yuzde(b + 1) - yuzde(a)}%` },
  });

  const satir = ({ g, c }) => {
    const t = teslimDurumu(g, bugunNo);
    const aralik = aralikMetni(c);
    return el('li', null, el('button', {
      type: 'button', class: ['tk-serit', g.durum === 'Tamamlandı' && 'tk-serit--bitti'], dataset: { odak: `cizelge-${g.id}` },
      title: `${g.gorev}\n${aralik}\n${g.durum} · ${t.metin}\n${sorumluMetni(g)}`,
      'aria-label': `${g.gorev}, ${g.ekip}, ${aralik}, ${g.durum}, ${t.metin}`,
      on: { click: () => o.detay(g) },
    },
    el('span', { class: 'tk-serit__bilgi' },
      el('span', { class: 'tk-serit__ad' }, icon(durumIkonu(g.durum)), el('span', null, g.gorev)),
      el('span', { class: 'tk-serit__alt sayi' }, aralik, t.kod === 'gecikti' && el('b', { class: 'tk-serit__gec' }, ` · ${t.metin}`))),
    el('span', { class: 'tk-serit__yol' },
      parca(c.a, c.b, c.bassiz ? 'tk-cizgi--nokta' : c.ucsuz ? 'tk-cizgi--acik' : ''),
      c.gecikme != null && parca(c.b + 1, c.gecikme, 'tk-cizgi--gecikme'))));
  };

  const haftalar = Array.from({ length: HAFTA }, (_, i) => ilk + i * 7);
  const gruplar = EKIPLER.map((e) => ({ e, l: cizilen.filter((x) => x.g.ekip === e.ad).sort((x, y) => x.c.a - y.c.a || x.c.b - y.c.b) }))
    .filter((x) => x.l.length);

  return [
    el('div', { class: 'tk-gezin' },
      el('div', { class: 'tk-gezin__ok' },
        button({ tur: 'ikon', ikon: 'geri', etiket: 'Önceki dört hafta', onClick: () => git(ekle(ilk, -28)), odak: 'cizelge-onceki' }),
        el('h2', { class: 'tk-gezin__baslik', 'aria-live': 'polite' }, `${kisaTarih(ilk)} – ${kisaTarih(sonGun)} ${parcala(sonGun).yil}`),
        button({ tur: 'ikon', ikon: 'ileri', etiket: 'Sonraki dört hafta', onClick: () => git(ekle(ilk, 28)), odak: 'cizelge-sonraki' })),
      button({ metin: 'Bugün', ikon: 'takvim', onClick: () => git(null), sinif: 'tk-bugun', odak: 'cizelge-bugun' })),
    el('div', { class: ['tk-cizelge', bugunVar && 'tk-cizelge--bugun'], style: { '--bugun': `${(bugunNo - ilk + 0.5) / GUN * 100}%` } },
      el('div', { class: 'tk-cizelge__bas', 'aria-hidden': 'true' },
        el('span', { class: 'tk-cizelge__bosluk' }),
        el('div', { class: 'tk-cizelge__gunler sayi' }, haftalar.map((h) => el('span', null, kisaTarih(h))))),
      gruplar.map(({ e, l }) => el('section', { class: ['tk-cizelge__ekip', `tk-renk--${e.kod}`], 'aria-label': e.ad },
        el('h3', null, el('i', { class: 'tk-cizelge__renk', 'aria-hidden': 'true' }), e.ad, el('span', { class: 'soluk sayi' }, `${l.length} görev`)),
        el('ul', null, l.map(satir)))),
      !gruplar.length && el('p', { class: 'tk-cizelge__bos soluk' }, 'Bu tarihlerde görev yok.'),
      bugunVar && el('div', { class: 'tk-cizelge__katman', 'aria-hidden': 'true' },
        el('span', { class: 'tk-cizelge__bugun' }, el('b', null, 'Bugün')))),
    (disarida > 0 || tarihsiz > 0) && el('div', { class: 'tk-not' },
      icon('bilgi'),
      el('span', { class: 'esne' }, [disarida > 0 && `${disarida} görev bu tarihlerin dışında.`, tarihsiz > 0 && `${tarihsiz} görevin tarihi yok, çizelgede görünmez.`].filter(Boolean).join(' ')),
      button({ metin: 'Listede göster', tur: 'sade', onClick: () => o.listede('') })),
  ];
}
