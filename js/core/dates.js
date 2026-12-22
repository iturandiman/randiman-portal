/**
 * Takvim günü hesapları. Bir gün, 1970-01-01'den bu yana geçen gün sayısıdır; böylece
 * yaz saati ve cihazın saat dilimi hesapları etkilemez. `Date` yalnızca bu dosyada kullanılır.
 */
export const UYARI_GUN = 3;
export const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export const GUNLER = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
export const GUNLER_KISA = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

const MS = 86400000;
const iki = (n) => String(n).padStart(2, '0');
const istanbul = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });

export const gunNo = (yil, ay, gun) => Math.round(Date.UTC(yil, ay - 1, gun) / MS);

export function bugun() {
  const p = {};
  for (const { type, value } of istanbul.formatToParts(new Date())) p[type] = Number(value);
  return gunNo(p.year, p.month, p.day);
}

export function parcala(gun) {
  const d = new Date(gun * MS);
  return { yil: d.getUTCFullYear(), ay: d.getUTCMonth() + 1, gun: d.getUTCDate() };
}

function gecerli(yil, ay, gun) {
  if (yil < 1900 || yil > 2200) return null;
  const no = gunNo(yil, ay, gun);
  const p = parcala(no);
  return p.yil === yil && p.ay === ay && p.gun === gun ? no : null;
}

export function parse(metin) {
  const m = String(metin == null ? '' : metin).trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+\d{1,2}:\d{2})?$/);
  return m ? gecerli(+m[3], +m[2], +m[1]) : null;
}

export function format(gun) {
  if (gun == null) return '';
  const p = parcala(gun);
  return `${iki(p.gun)}.${iki(p.ay)}.${p.yil}`;
}
export const formatKisa = (gun) => format(gun).slice(0, 5);
export function formatUzun(gun) {
  if (gun == null) return '';
  const p = parcala(gun);
  return `${p.gun} ${AYLAR[p.ay - 1]} ${p.yil} ${GUNLER[haftaGunu(gun) - 1]}`;
}

export const ekle = (gun, n) => gun + n;
export const gunFarki = (a, b) => a - b;
/** 1 = pazartesi … 7 = pazar (1970-01-01 perşembedir) */
export const haftaGunu = (gun) => ((((gun + 3) % 7) + 7) % 7) + 1;
export const haftaBasi = (gun) => gun - haftaGunu(gun) + 1;

export function ayEkle(yil, ay, n) {
  const t = yil * 12 + (ay - 1) + n;
  return { yil: Math.floor(t / 12), ay: (((t % 12) + 12) % 12) + 1 };
}

/** Ayı kapsayan tam haftalar; pazartesiden başlar. */
export function ayIzgarasi(yil, ay) {
  const s = ayEkle(yil, ay, 1);
  const son = gunNo(s.yil, s.ay, 1) - 1;
  const gunler = [];
  for (let g = haftaBasi(gunNo(yil, ay, 1)); g <= haftaBasi(son) + 6; g++) gunler.push(g);
  return gunler;
}

/** 'gg.aa.yyyy' → <input type="date"> değeri */
export function toInput(metin) {
  const gun = parse(metin);
  if (gun == null) return '';
  const p = parcala(gun);
  return `${p.yil}-${iki(p.ay)}-${iki(p.gun)}`;
}
export function fromInput(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? format(gecerli(+m[1], +m[2], +m[3])) : '';
}

/** Zaman damgasını sıralanabilir sayıya çevirir; geçersizse 0. */
export function zamanDegeri(metin) {
  const gun = parse(metin);
  if (gun == null) return 0;
  const s = String(metin).match(/(\d{1,2}):(\d{2})\s*$/);
  return gun * 1440 + (s ? +s[1] * 60 + +s[2] : 0);
}

/** Teslim takibi rozeti (SOZLESME 3.2). */
export function teslimDurumu(gorev, bugunNo = bugun()) {
  const son = parse(gorev.sonTarih);
  const fark = son == null ? null : son - bugunNo;
  const sonuc = (kod, metin, ton) => ({ kod, metin, ton, fark });
  if (gorev.durum === 'İptal') return sonuc('iptal', 'İptal', '');
  if (gorev.durum === 'Tamamlandı') return sonuc('tamamlandi', 'Tamamlandı', 'ok');
  if (fark == null) return sonuc('tarihsiz', 'Tarih yok', '');
  if (fark < 0) return sonuc('gecikti', `${-fark} gün gecikti`, 'danger');
  if (fark === 0) return sonuc('bugun', 'Bugün teslim', 'warn');
  return fark <= UYARI_GUN ? sonuc('yaklasti', `${fark} gün kaldı`, 'warn') : sonuc('normal', `${fark} gün kaldı`, 'info');
}
