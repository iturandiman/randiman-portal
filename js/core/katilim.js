/** Atölye katılımı metinleri; katılım ekranı ve genel ekran ortak kullanır. */
import { bugun, formatKisa, haftaBasi, parse } from './dates.js';

/** 390 → '6 sa 30 dk' */
export function sureMetni(dk) {
  const sa = Math.floor(dk / 60);
  const k = dk % 60;
  return [sa || !k ? `${sa} sa` : '', k ? `${k} dk` : ''].filter(Boolean).join(' ');
}

/** Cihazda saklanan eski özet başka haftanınsa "Bu hafta" denmez. */
export function haftaAdi(ozetTarihi) {
  const bas = haftaBasi(parse(ozetTarihi));
  return bas === haftaBasi(bugun()) ? 'Bu hafta' : `${formatKisa(bas)} haftası`;
}

export const ozetMetni = ({ gun, dk }) => (dk ? sureMetni(dk) : gun ? `${gun} gün` : 'kayıt yok');
