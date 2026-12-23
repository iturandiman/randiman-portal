/**
 * Geri alınabilir silme. Kayıt ekrandan hemen kalkar, sunucuya SURE dolunca gider; "Geri al" bu yüzden veri kaybettirmez.
 * Süre dolmadan sayfa kapanırsa istek kapanırken gönderilir, gönderilemezse kayıt silinmemiş olarak kalır.
 */
import { api, hataMesaji } from './api.js';
import { onAuthChange } from './auth.js';
import { diskeYaz, invalidate, mutateHepsi, suzgecBagla, yenidenYayinla } from './store.js';
import { toast } from './ui.js';

export const SURE = 10000;
const TURLER = {
  fikir: { ad: 'Fikir', action: 'ideas.delete', liste: 'ideas.list', alan: 'items', tazele: ['ideas.list'] },
  ihtiyac: { ad: 'İhtiyaç', action: 'needs.delete', liste: 'needs.list', alan: 'items', tazele: ['needs.list'] },
  sirket: { ad: 'Şirket', action: 'sponsors.delete', liste: 'sponsors.list', alan: 'items', tazele: ['sponsors.list', 'mailFinder.company'] },
  kisi: { ad: 'Kişi', action: 'mailFinder.deleteContact', liste: 'mailFinder.company', alan: 'kisiler', tazele: ['mailFinder.company', 'sponsors.list'] },
  gorev: { ad: 'Görev', action: 'tasks.delete', liste: 'tasks.list', alan: 'items', tazele: ['tasks.list', 'notifications.list'] },
  finans: { ad: 'Finans kaydı', action: 'finance.delete', liste: 'finance.list', alan: 'items', tazele: ['finance.'] },
};

const bekleyen = new Map(); // 'tur|id' → { t, id, zaman, toastKapat, gidiyor }

const ayikla = (value, alan, ids) => (value && Array.isArray(value[alan]) && value[alan].some((x) => ids.has(x.id))
  ? { ...value, [alan]: value[alan].filter((x) => !ids.has(x.id)) } : value);

suzgecBagla((action, value) => {
  let v = value;
  for (const b of bekleyen.values()) {
    if (b.t.liste === action) v = ayikla(v, b.t.alan, new Set([b.id]));
    if (b.t === TURLER.gorev && action === 'notifications.list' && v && v.items) v = { ...v, items: v.items.filter((x) => x.baglanti !== `#/isler?gorev=${b.id}`) };
  }
  return v;
});

function birak(anahtar) {
  const b = bekleyen.get(anahtar);
  if (!b) return null;
  clearTimeout(b.zaman);
  b.toastKapat();
  bekleyen.delete(anahtar);
  return b;
}

async function gonder(anahtar, secenek) {
  const b = bekleyen.get(anahtar);
  if (!b || b.gidiyor) return;
  b.gidiyor = true;
  clearTimeout(b.zaman);
  b.toastKapat();
  try {
    await api(b.t.action, { id: b.id }, secenek);
  } catch (err) {
    if (err.code !== 'NOT_FOUND') { // başkası silmişse sonuç aynıdır
      bekleyen.delete(anahtar);
      yenidenYayinla();
      if (err.code !== 'AUTH_REQUIRED') toast(`${b.t.ad} silinemedi, geri geldi. ${hataMesaji(err)}`, { tur: 'danger' });
      return;
    }
  }
  mutateHepsi(b.t.liste, (v) => ayikla(v, b.t.alan, new Set([b.id])));
  bekleyen.delete(anahtar);
  b.t.tazele.forEach(invalidate);
}

/** Kaydı gizler ve geri alma süresini başlatır. */
export function sil(tur, id, { ad = '', geriAlininca } = {}) {
  const t = TURLER[tur];
  const anahtar = `${tur}|${id}`;
  if (bekleyen.has(anahtar)) return;
  const b = { t, id, gidiyor: false, toastKapat: () => {}, zaman: setTimeout(() => gonder(anahtar), SURE) };
  bekleyen.set(anahtar, b);
  yenidenYayinla();
  // Art arda silmede hangisinin geri alınacağı belli olsun.
  const kisa = ad.length > 36 ? `${ad.slice(0, 35).trim()}…` : ad;
  b.toastKapat = toast(`${t.ad} silindi${kisa ? `: ${kisa}` : ''}`, {
    tur: 'info', sure: SURE, sayac: true,
    eylem: { metin: 'Geri al', fn: () => {
      if (b.gidiyor || !birak(anahtar)) { toast('Süre doldu, kayıt silindi.', { tur: 'warn' }); return; }
      yenidenYayinla();
      toast(`${t.ad} geri alındı`);
      if (geriAlininca) geriAlininca();
    } },
  });
}

/** Çıkıştan önce: bekleyen silmeler oturum kapanmadan tamamlanır. */
export const silmeleriBitir = () => Promise.all([...bekleyen.keys()].map((a) => gonder(a)));

addEventListener('pagehide', () => {
  for (const [a, b] of [...bekleyen]) {
    gonder(a, { keepalive: true });
    mutateHepsi(b.t.liste, (v) => ayikla(v, b.t.alan, new Set([b.id]))); // yeniden açılışta son görülen veride çıkmasın
  }
  diskeYaz();
});
onAuthChange((user) => { if (!user) for (const a of [...bekleyen.keys()]) birak(a); });
