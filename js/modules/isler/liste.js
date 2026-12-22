/** Liste görünümü ve üç görünümün paylaştığı görev parçaları. */
import { el, icon } from '../../core/dom.js';
import { bugun, format, parse, teslimDurumu } from '../../core/dates.js';
import { durumTonu, gorevGuncelleyebilir, normMetin, oncelikTonu, ONCELIKLER } from '../../core/teams.js';
import { badge, button, emptyState, teslimRozeti } from '../../core/ui.js';

const SAYFA = 100;
const DURUM_IKON = {
  'Beklemede': 'saat', 'Yapılıyor': 'yenile', 'Sorun Yaşandı': 'uyari', 'Tamamlandı': 'tamam', 'İptal': 'kapat',
};
export const durumIkonu = (durum) => DURUM_IKON[durum] || 'bilgi';

/** KPI ve teslim filtresi anahtarları. İptal hiçbirine girmez. */
export const TESLIM_SUZGEC = {
  acik: { ad: 'Açık', uyar: (g) => g.durum !== 'Tamamlandı' && g.durum !== 'İptal' },
  gecikti: { ad: 'Geciken', ton: 'danger', uyar: (g, b) => teslimDurumu(g, b).kod === 'gecikti' },
  bugun: { ad: 'Bugün teslim', ton: 'warn', uyar: (g, b) => teslimDurumu(g, b).kod === 'bugun' },
  yaklasti: { ad: 'Yaklaşan', ton: 'warn', uyar: (g, b) => teslimDurumu(g, b).kod === 'yaklasti' },
  tamamlandi: { ad: 'Tamamlanan', ton: 'ok', uyar: (g) => g.durum === 'Tamamlandı' },
  tarihsiz: { ad: 'Tarihsiz', gizli: true, uyar: (g, b) => teslimDurumu(g, b).kod === 'tarihsiz' },
};

const GRUP = { gecikti: 0, bugun: 1, yaklasti: 2, normal: 3, tarihsiz: 4, tamamlandi: 5, iptal: 6 };
const oncelikSirasi = (g) => {
  const i = ONCELIKLER.indexOf(g.oncelik);
  return i < 0 ? ONCELIKLER.length : i;
};

/** Geciken, bugün, yaklaşan, diğer açıklar, tarihsiz, tamamlanan, iptal. */
export function sirala(items, bugunNo = bugun()) {
  return items
    .map((g, i) => {
      const grup = GRUP[teslimDurumu(g, bugunNo).kod];
      // Açık görevlerde yakın tarih önce, kapananlarda en son kapanan önce.
      const tarih = grup === 5 ? -(parse(g.bitisTarihi) || 0) : (parse(g.sonTarih) || 0);
      return { g, i, grup, tarih };
    })
    .sort((a, b) => a.grup - b.grup || a.tarih - b.tarih || oncelikSirasi(a.g) - oncelikSirasi(b.g) || a.i - b.i)
    .map((x) => x.g);
}

export const sorumluMetni = (g, sinir = 3) => {
  const s = g.sorumlular || [];
  if (!s.length) return 'Sorumlu atanmadı';
  return s.length > sinir ? `${s.slice(0, sinir).join(', ')} +${s.length - sinir}` : s.join(', ');
};

const banaAtanan = (g, user) => {
  const ben = normMetin(user.adSoyad);
  return (g.sorumlular || []).some((ad) => normMetin(ad) === ben);
};

/** Durum rozeti; yetki varsa dokununca hızlı durum seçimi açar. */
export function durumDugmesi(g, o, onek) {
  const ic = badge(g.durum, durumTonu(g.durum), durumIkonu(g.durum));
  if (!gorevGuncelleyebilir(o.user, g)) return el('span', { class: 'tk-durum' }, ic);
  return el('button', {
    type: 'button', class: 'tk-durum tk-durum--dugme', dataset: { odak: `${onek}-durum-${g.id}` },
    'aria-label': `Durum: ${g.durum}. Değiştir: ${g.gorev}`, 'aria-haspopup': 'dialog',
    on: { click: () => o.durumSec(g) },
  }, ic, icon('asagi'));
}

export function gorevSatiri(g, o, onek = 'liste') {
  const kapali = g.durum === 'Tamamlandı' || g.durum === 'İptal';
  const teslim = teslimDurumu(g);
  return el('li', { class: ['tk-satir', `tk-satir--${teslim.kod}`, kapali && 'tk-satir--kapali'] },
    el('div', { class: 'tk-satir__ana' },
      el('button', { type: 'button', class: 'tk-satir__ac', dataset: { odak: `${onek}-ac-${g.id}` }, on: { click: () => o.detay(g) } }, g.gorev)),
    el('span', { class: 'tk-satir__ekip' }, g.ekip),
    el('span', { class: 'tk-satir__kisi' }, sorumluMetni(g)),
    el('span', { class: ['tk-satir__oncelik', !oncelikTonu(g.oncelik) && 'tk-satir__oncelik--olagan'] }, badge(g.oncelik, oncelikTonu(g.oncelik), 'bayrak')),
    el('span', { class: 'tk-satir__tarih sayi' }, parse(g.sonTarih) == null ? '' : format(parse(g.sonTarih))),
    el('span', { class: 'tk-satir__teslim' }, teslim.kod === 'tamamlandi' || teslim.kod === 'iptal' ? null : teslimRozeti(g)),
    el('span', { class: 'tk-satir__durum' }, durumDugmesi(g, o, onek)));
}

export function gorevListesi(items, o, { onek = 'liste', baslikli = true, etiket = 'Görevler' } = {}) {
  return el('div', { class: 'tk-liste' },
    baslikli && el('div', { class: 'tk-liste__bas', 'aria-hidden': 'true' },
      ['Görev', 'Ekip', 'Sorumlular', 'Öncelik', 'Son tarih', 'Teslim', 'Durum'].map((b) => el('span', null, b))),
    el('ul', { 'aria-label': etiket }, items.map((g) => gorevSatiri(g, o, onek))));
}

/** items: ekip filtresinden geçmiş görevler. */
export function listeGorunumu(items, o) {
  const s = o.durum;
  const bugunNo = bugun();
  const ara = normMetin(s.ara);
  const suzulmus = items.filter((g) =>
    (!s.teslim || TESLIM_SUZGEC[s.teslim].uyar(g, bugunNo))
    && (!s.gorevDurumu || g.durum === s.gorevDurumu)
    && (!s.oncelik || g.oncelik === s.oncelik)
    && (!s.bana || banaAtanan(g, o.user))
    && (!ara || normMetin([g.gorev, g.aciklama, g.not, g.atayan, ...(g.sorumlular || [])].join(' ')).includes(ara)));
  const suzgecli = !!(s.teslim || s.gorevDurumu || s.oncelik || s.bana || ara);

  if (!suzulmus.length) {
    return emptyState({
      ikon: 'filtre', baslik: 'Uyan görev yok',
      metin: suzgecli ? 'Arama ya da filtreleri değiştirip tekrar bak.' : 'Bu ekipte henüz görev yok.',
      eylem: suzgecli || s.ekip ? button({ metin: 'Filtreleri temizle', onClick: o.temizle }) : null,
    });
  }
  const sirali = sirala(suzulmus, bugunNo);
  return [
    el('div', { class: 'tk-ozet' },
      el('p', { class: 'soluk kucuk sayi', role: 'status' },
        `${suzulmus.length} görev${s.teslim ? ` · ${TESLIM_SUZGEC[s.teslim].ad}` : ''}`),
      suzgecli && button({ metin: 'Filtreleri temizle', tur: 'sade', onClick: o.temizle })),
    gorevListesi(sirali.slice(0, s.sinir), o),
    sirali.length > s.sinir && button({
      metin: `${sirali.length - s.sinir} görev daha göster`, blok: true, sinif: 'tk-daha',
      onClick: () => { s.sinir += SAYFA; o.ciz(); },
    }),
  ];
}
