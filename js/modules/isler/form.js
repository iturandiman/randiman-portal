/** Görev oluşturma, detay/düzenleme ve hızlı durum değiştirme. Tüm yazma işlemleri buradadır. */
import { el, icon, mount, uid } from '../../core/dom.js';
import { ApiError, api, hataMesaji, yeniIstekId } from '../../core/api.js';
import { getUser } from '../../core/auth.js';
import { bugun, format, parse } from '../../core/dates.js';
import { invalidate, mutate } from '../../core/store.js';
import {
  GOREV_DURUMLARI, MEKANIK_EKIPLER, ONCELIKLER, TUM_TAKIM, durumTonu, gorevAcilabilirEkipler, gorevGuncelleyebilir,
  gorevTamYetki, normMetin, oncelikTonu,
} from '../../core/teams.js';
import { sil } from '../../core/sil.js';
import { badge, button, formSheet, infoList, openSheet, teslimRozeti, toast } from '../../core/ui.js';
import { durumIkonu } from './liste.js';

const EN_COK_KISI = 20;
const ONERI_SINIRI = 8;
let bekleyen = 0; // süren hızlı durum yazmaları

function tazele() {
  invalidate('tasks.list');
  invalidate('notifications.list');
}

const onbellegeYaz = (id, alanlar) => mutate('tasks.list', {}, (v) => ({
  ...v, items: v.items.map((x) => (x.id === id ? { ...x, ...alanlar } : x)),
}));

const tarihDuzelt = (metin) => format(parse(metin));

// ---------- Sorumlu seçici ----------

function sorumluSecici({ ilk = [], kisiler, ekip }) {
  let secili = [...ilk];
  let liste = [];
  let ekipAdi = ekip;
  const id = uid('sorumlu');
  const cipler = el('ul', { class: 'tk-kisiler', 'aria-label': 'Seçilen sorumlular' });
  const oneriler = el('div', { class: 'tk-oneri', role: 'group', 'aria-label': 'Kişi önerileri' });
  const hata = el('p', { class: 'alan__hata', id: `${id}-hata`, role: 'alert', hidden: true });
  const input = el('input', {
    id, type: 'text', class: 'girdi', maxlength: '80', autocomplete: 'off', placeholder: 'Ad yaz ya da öneriden seç',
    'aria-describedby': `${id}-hata`, enterkeyhint: 'done',
    on: {
      input: () => { hataGoster(''); oneriCiz(); },
      keydown: (e) => {
        if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); if (input.value.trim()) ekle(input.value); }
      },
    },
  });
  const kok = el('div', { class: 'alan tk-secici' },
    el('label', { class: 'alan__etiket', for: id }, 'Sorumlular', el('small', null, ' (isteğe bağlı)')),
    cipler,
    el('div', { class: 'tk-secici__giris' }, input,
      button({ metin: 'Ekle', ikon: 'arti', onClick: () => { if (input.value.trim()) ekle(input.value); input.focus(); } })),
    hata, oneriler);

  const degisti = () => kok.dispatchEvent(new Event('change', { bubbles: true }));
  function hataGoster(m) {
    hata.hidden = !m;
    if (m) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    mount(hata, m && [icon('hata'), m]);
  }
  const varMi = (ad) => secili.some((x) => normMetin(x) === normMetin(ad));

  function ekle(metin) {
    const adlar = String(metin).split(',').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const yeni = []; // biri geçersizse hiçbiri eklenmez
    for (const ad of adlar) {
      if (varMi(ad) || yeni.some((x) => normMetin(x) === normMetin(ad))) continue;
      if (ad.length < 2 || ad.length > 80) { hataGoster('Her ad 2 ile 80 karakter arasında olmalı.'); return false; }
      if (secili.length + yeni.length >= EN_COK_KISI) { hataGoster(`En fazla ${EN_COK_KISI} sorumlu eklenebilir.`); return false; }
      yeni.push(ad);
    }
    secili.push(...yeni);
    input.value = '';
    hataGoster('');
    ciz();
    degisti();
    return true;
  }

  function oneriCiz() {
    const ara = normMetin(input.value);
    const uygun = liste.filter((k) => !varMi(k.adSoyad) && (!ara || normMetin(k.adSoyad).includes(ara)));
    // Seçilen ekibin üyeleri önce gelir.
    const ayniEkip = (k) => ekipAdi === TUM_TAKIM || k.ekip === ekipAdi || (k.ekip === 'Mekanik' && MEKANIK_EKIPLER.includes(ekipAdi));
    const sirali = [...uygun.filter(ayniEkip), ...(ara ? uygun.filter((k) => !ayniEkip(k)) : [])];
    mount(oneriler, sirali.slice(0, ONERI_SINIRI).map((k) => el('button', {
      type: 'button', class: 'chip', on: { click: () => { ekle(k.adSoyad); input.focus({ preventScroll: true }); } },
    }, icon('arti'), el('span', null, k.adSoyad))));
  }

  function ciz() {
    mount(cipler, secili.map((ad, i) => el('li', null,
      el('span', { class: 'kir' }, ad),
      button({
        tur: 'ikon', ikon: 'kapat', etiket: `${ad} adlı sorumluyu çıkar`,
        onClick: () => { secili.splice(i, 1); ciz(); degisti(); input.focus({ preventScroll: true }); },
      }))));
    cipler.hidden = !secili.length;
    oneriCiz();
  }
  ciz();
  Promise.resolve(kisiler).then((k) => { liste = k; oneriCiz(); });

  return {
    el: kok,
    /** Kutuda eklenmeden kalan adı da alır; geçersizse null. */
    al() {
      if (input.value.trim() && !ekle(input.value)) { input.focus(); return null; }
      return [...secili];
    },
    setEkip(e) { ekipAdi = e; oneriCiz(); },
  };
}

/** Kişi önerileri yardımcıdır: alınamazsa form elle ad girişiyle çalışır. */
const kisiOnerileri = (ctx) => Promise.resolve()
  .then(() => ctx.bootstrap())
  .then((b) => b.kisiler || [], () => []);

const secenekli = (liste) => liste.map((x) => ({ deger: x, metin: x }));
const PUANLAR = ['0', '1', '2', '3', '4', '5'].map((x) => ({ deger: x, metin: `${x} / 5` }));

// ---------- Oluşturma ----------

const BILDIRIM_METNI = {
  kisi: ['Görev oluşturuldu. Sorumlulara bildirim gönderildi.', 'ok'],
  ekip: ['Görev oluşturuldu. Ekibe bildirim gönderildi.', 'ok'],
  kapali: ['Görev kaydedildi. Anlık bildirim kapalı olduğu için push gönderilmedi.', 'info'],
  hata: ['Görev kaydedildi ama anlık bildirim gönderilemedi. Ekibe ayrıca haber ver.', 'warn'],
};

export async function openCreate(ctx, baslangic = {}) {
  const user = ctx.user || getUser();
  const ekipler = gorevAcilabilirEkipler(user);
  if (!ekipler.length) {
    toast('Görev açma yetkin yok.', { tur: 'warn' });
    return null;
  }
  const ekip = ekipler.includes(baslangic.ekip) ? baslangic.ekip : ekipler.length === 1 ? ekipler[0] : '';
  const secici = sorumluSecici({ ilk: baslangic.sorumlular, kisiler: kisiOnerileri(ctx), ekip });
  const bugunMetni = format(bugun());
  // Geçmiş bir güne açılan görevde başlangıç son tarihi aşmasın.
  const ilkGun = baslangic.sonTarih && parse(baslangic.sonTarih) < bugun() ? baslangic.sonTarih : bugunMetni;
  let istekId = '';
  let sonGovde = '';

  const sonuc = await formSheet({
    title: 'Yeni görev',
    size: 'lg',
    submitText: 'Görevi oluştur',
    alanlar: [
      { ad: 'ekip', etiket: 'Ekip', tur: 'select', zorunlu: true, deger: ekip, secenekler: ekipler, onChange: (v) => secici.setEkip(v) },
      { ad: 'gorev', etiket: 'Görev', zorunlu: true, enAz: 3, enCok: 200, deger: baslangic.gorev },
      { ad: 'aciklama', etiket: 'Açıklama', tur: 'textarea', enCok: 2000, deger: baslangic.aciklama },
      secici.el,
      [
        { ad: 'baslangic', etiket: 'Başlangıç', tur: 'date', deger: baslangic.baslangic || ilkGun, dogrula: (v, hepsi) => (v && hepsi.sonTarih && parse(v) > parse(hepsi.sonTarih) ? 'Başlangıç son tarihten sonra olamaz.' : '') },
        { ad: 'sonTarih', etiket: 'Son tarih', tur: 'date', deger: baslangic.sonTarih },
      ],
      [
        { ad: 'oncelik', etiket: 'Öncelik', tur: 'select', zorunlu: true, deger: 'Orta', secenekler: ONCELIKLER },
        { ad: 'durum', etiket: 'Durum', tur: 'select', zorunlu: true, deger: 'Beklemede', secenekler: GOREV_DURUMLARI.slice(0, 3) },
      ],
      { ad: 'denetleyen', etiket: 'Denetleyen', enCok: 120 },
      { ad: 'not', etiket: 'Not', tur: 'textarea', enCok: 1000 },
    ],
    submit: async (degerler) => {
      const sorumlular = secici.al();
      if (!sorumlular) throw new ApiError('VALIDATION', 'Sorumlu adını düzelt.');
      const govde = { ...degerler, sorumlular };
      // Aynı içerik yeniden gönderilirse sunucu mükerrer görev açmaz.
      const icerik = JSON.stringify(govde);
      if (icerik !== sonGovde) { sonGovde = icerik; istekId = yeniIstekId(); }
      return api('tasks.create', { ...govde, istekId });
    },
  });
  if (!sonuc) return null;
  mutate('tasks.list', {}, (v) => ({ ...v, items: [sonuc.item, ...v.items.filter((x) => x.id !== sonuc.item.id)] }));
  tazele();
  const [metin, tur] = BILDIRIM_METNI[sonuc.bildirim] || ['Görev oluşturuldu.', 'ok'];
  toast(metin, { tur, sure: tur === 'ok' ? undefined : 8000 });
  return sonuc.item;
}

// ---------- Detay ve düzenleme ----------

function ozet(g) {
  return el('div', { class: 'sira' },
    teslimRozeti(g),
    badge(g.durum, durumTonu(g.durum), durumIkonu(g.durum)),
    badge(`${g.oncelik} öncelik`, oncelikTonu(g.oncelik), 'bayrak'));
}

function bilgiler(g, tam) {
  const puan = g.puanlama == null || g.puanlama === '' ? '' : `${g.puanlama} / 5`;
  return infoList([
    !tam && { etiket: 'Açıklama', deger: g.aciklama, tam: true },
    !tam && { etiket: 'Sorumlular', deger: (g.sorumlular || []).join(', '), tam: true },
    !tam && { etiket: 'Başlangıç', deger: g.baslangic },
    !tam && { etiket: 'Son tarih', deger: g.sonTarih },
    { etiket: 'Atayan', deger: g.atayan },
    !tam && { etiket: 'Puanlama', deger: puan },
    !tam && { etiket: 'Denetleyen', deger: g.denetleyen },
    !tam && { etiket: 'Geri bildirim', deger: g.geriBildirim, tam: true },
    { etiket: 'Son güncelleme', deger: g.sonGuncelleme },
  ]);
}

export async function openDetail(ctx, g) {
  const user = ctx.user || getUser();
  const tam = gorevTamYetki(user, g);
  if (!gorevGuncelleyebilir(user, g)) {
    openSheet({ title: g.gorev, subtitle: g.ekip, body: el('div', { class: 'yigin' }, ozet(g), bilgiler(g, false)) });
    return null;
  }

  const bugunMetni = format(bugun());
  const ilk = {
    durum: g.durum, not: g.not || '', bitisTarihi: tarihDuzelt(g.bitisTarihi),
    ekip: g.ekip, gorev: g.gorev, aciklama: g.aciklama || '', sonTarih: tarihDuzelt(g.sonTarih), baslangic: tarihDuzelt(g.baslangic), oncelik: g.oncelik,
    puanlama: g.puanlama == null ? '' : String(g.puanlama), denetleyen: g.denetleyen || '', geriBildirim: g.geriBildirim || '',
  };
  const secici = tam ? sorumluSecici({ ilk: g.sorumlular || [], kisiler: kisiOnerileri(ctx), ekip: g.ekip }) : null;
  let bitisAlani;
  const bitisGoster = (durum) => {
    if (!bitisAlani) return;
    bitisAlani.hidden = durum !== 'Tamamlandı';
    const input = bitisAlani.querySelector('input');
    if (!bitisAlani.hidden && !input.value) input.value = input.max;
  };

  const durumAlani = { ad: 'durum', etiket: 'Durum', tur: 'chips', zorunlu: true, deger: g.durum, secenekler: secenekli(GOREV_DURUMLARI), onChange: bitisGoster };
  const bitis = { ad: 'bitisTarihi', etiket: 'Bitiş tarihi', tur: 'date', zorunlu: true, deger: ilk.bitisTarihi || bugunMetni, enBuyuk: bugunMetni, gizli: g.durum !== 'Tamamlandı' };
  const not = { ad: 'not', etiket: 'Not', tur: 'textarea', enCok: 1000, deger: ilk.not };
  const alanlar = tam ? [
    durumAlani, bitis,
    { ad: 'gorev', etiket: 'Görev', zorunlu: true, enAz: 3, enCok: 200, deger: ilk.gorev },
    { ad: 'aciklama', etiket: 'Açıklama', tur: 'textarea', enCok: 2000, deger: ilk.aciklama },
    secici.el,
    [
      { ad: 'ekip', etiket: 'Ekip', tur: 'select', zorunlu: true, deger: g.ekip, secenekler: gorevAcilabilirEkipler(user), onChange: (v) => secici.setEkip(v) },
      { ad: 'oncelik', etiket: 'Öncelik', tur: 'select', zorunlu: true, deger: g.oncelik, secenekler: ONCELIKLER },
    ],
    [
      { ad: 'baslangic', etiket: 'Başlangıç', tur: 'date', deger: ilk.baslangic, dogrula: (v, hepsi) => (v && hepsi.sonTarih && parse(v) > parse(hepsi.sonTarih) ? 'Başlangıç son tarihten sonra olamaz.' : '') },
      { ad: 'sonTarih', etiket: 'Son tarih', tur: 'date', deger: ilk.sonTarih },
    ],
    { ad: 'puanlama', etiket: 'Puanlama', tur: 'select', deger: ilk.puanlama, secenekler: PUANLAR, yerTutucu: 'Puanlanmadı' },
    { ad: 'denetleyen', etiket: 'Denetleyen', enCok: 120, deger: ilk.denetleyen },
    { ad: 'geriBildirim', etiket: 'Geri bildirim', tur: 'textarea', enCok: 1000, deger: ilk.geriBildirim },
    not,
  ] : [durumAlani, bitis, not];

  const soz = formSheet({
    title: tam ? 'Görevi düzenle' : g.gorev,
    subtitle: g.ekip,
    size: 'lg',
    sil: tam ? (adim) => { if (adim === 'sil') sil('gorev', g.id); } : null,
    ust: el('div', { class: 'yigin' }, ozet(g), bilgiler(g, tam)),
    alanlar,
    submit: async (d) => {
      const govde = {};
      for (const [ad, v] of Object.entries(d)) if (ad !== 'bitisTarihi' && v !== ilk[ad]) govde[ad] = v;
      if (d.durum === 'Tamamlandı' && (govde.durum || d.bitisTarihi !== ilk.bitisTarihi)) govde.bitisTarihi = d.bitisTarihi;
      if ('puanlama' in govde && govde.puanlama !== '') govde.puanlama = Number(govde.puanlama);
      if (secici) {
        const sorumlular = secici.al();
        if (!sorumlular) throw new ApiError('VALIDATION', 'Sorumlu adını düzelt.');
        if (JSON.stringify(sorumlular) !== JSON.stringify(g.sorumlular || [])) govde.sorumlular = sorumlular;
      }
      if (!Object.keys(govde).length) return { degismedi: true };
      return api('tasks.update', { id: g.id, ...govde });
    },
  });
  // Bitiş tarihi alanı yalnızca "Tamamlandı" seçiliyken görünür.
  const girdi = [...document.querySelectorAll('#katmanlar input[name="bitisTarihi"]')].pop();
  bitisAlani = girdi && girdi.closest('.alan');
  bitisGoster(g.durum);

  const sonuc = await soz;
  if (!sonuc) return null;
  if (sonuc.degismedi) {
    toast('Değişiklik yapılmadı.', { tur: 'info' });
    return null;
  }
  onbellegeYaz(g.id, sonuc.item);
  tazele();
  toast('Görev güncellendi');
  return sonuc.item;
}

// ---------- Hızlı durum ----------

/** İyimser günceller; sunucu reddederse eski hâline döndürür. */
async function durumYaz(g, durum, bitisTarihi) {
  const yeni = { durum, bitisTarihi: durum === 'Tamamlandı' ? (bitisTarihi || g.bitisTarihi || format(bugun())) : '' };
  onbellegeYaz(g.id, yeni);
  bekleyen++;
  try {
    const { item } = await api('tasks.update', { id: g.id, durum, ...(bitisTarihi ? { bitisTarihi } : {}) });
    onbellegeYaz(g.id, item);
    return item;
  } catch (err) {
    onbellegeYaz(g.id, { durum: g.durum, bitisTarihi: g.bitisTarihi });
    toast(`Durum değiştirilemedi, eski hâline döndü. ${hataMesaji(err)}`, { tur: 'danger' });
    return null;
  } finally {
    // Süren başka yazma varken tazelemek iyimser değeri geri alır.
    if (--bekleyen === 0) tazele();
  }
}

export function openDurum(g) {
  const sheet = openSheet({
    title: 'Durumu değiştir',
    subtitle: g.gorev.length > 90 ? `${g.gorev.slice(0, 89)}…` : g.gorev,
    size: 'sm',
    body: (s) => el('div', { class: 'liste' }, GOREV_DURUMLARI.map((d) => el('button', {
      type: 'button', class: 'satir', 'aria-current': d === g.durum ? 'true' : null, on: { click: () => s.close(d) },
    },
    el('span', { class: ['tk-durum-ikon', durumTonu(d) && `tk-ton--${durumTonu(d)}`] }, icon(durumIkonu(d))),
    el('span', { class: 'satir__govde' }, el('span', { class: 'satir__baslik' }, d)),
    d === g.durum && el('span', { class: 'kum kucuk' }, 'Şu an')))),
  });
  sheet.closed.then(async (durum) => {
    if (!durum || durum === g.durum) return;
    const item = await durumYaz(g, durum);
    if (!item) return;
    toast(`Durum: ${durum}`, {
      sure: 6000,
      eylem: { metin: 'Geri al', fn: () => durumYaz(item, g.durum, g.durum === 'Tamamlandı' ? g.bitisTarihi : '') },
    });
  });
}
