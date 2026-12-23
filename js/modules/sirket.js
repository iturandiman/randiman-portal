/** Şirket sayfası: firma bilgileri ve kayıtlı kişiler (docs/SOZLESME.md 1.7, 1.9). */
import { el, icon, mount } from '../core/dom.js';
import { ApiError, api, hataMesaji, yeniIstekId } from '../core/api.js';
import { invalidate, mutate, query } from '../core/store.js';
import { sil } from '../core/sil.js';
import { KISI_DURUMLARI, durumTonu, normMetin, oncelikTonu } from '../core/teams.js';
import {
  badge, bindQuery, button, chips, emptyState, errorState, extLink, formSheet, infoList, openSheet, pageHead, searchBox, section,
  segment, skeleton, toast,
} from '../core/ui.js';
import { epostaMetni, kisiAlanlari, kisiDegerleri, kisileriTazele, kopyala } from './mail-bulucu/index.js';
import { sirketSilinsinMi } from './sponsor.js';
import { epostaDuzelt, epostaSorunu } from './mail-bulucu/parser.js';

const SAYFA = 60;
const DURUM_IKON = {
  'Mail Atılmadı': 'mail', 'Mail Atıldı': 'tamam', 'Yanıt Bekleniyor': 'saat', 'Olumlu': 'tamamDaire', 'Olumsuz': 'kapat',
  'İletişime Geçilmedi': 'mail', 'İletişime Geçildi': 'tamam',
};
const durumIkonu = (d) => DURUM_IKON[d] || 'bilgi';
const AYRACLAR = [{ deger: '; ', metin: 'Outlook ( ; )' }, { deger: ', ', metin: 'Gmail ( , )' }];

/** Yalnızca geçerli adres bağlantı olur; adresteki özel karakterler konu ya da alıcı ekleyemez. */
function mailtoUrl(eposta) {
  const e = epostaDuzelt(eposta);
  if (!e || epostaSorunu(e)) return '';
  const i = e.lastIndexOf('@');
  return `mailto:${encodeURIComponent(e.slice(0, i))}@${encodeURIComponent(e.slice(i + 1))}`;
}

/** Tek dokunuşluk seçim penceresi. */
function secimPenceresi({ title, subtitle, secenekler, deger, ikon, ton }) {
  return openSheet({
    title, subtitle, size: 'sm',
    body: (s) => el('div', { class: 'liste' }, secenekler.map((d) => el('button', {
      type: 'button', class: 'satir', 'aria-current': d === deger ? 'true' : null, on: { click: () => s.close(d) },
    },
    el('span', { class: ['sk-ikon', ton(d) && `sk-ikon--${ton(d)}`] }, icon(ikon(d))),
    el('span', { class: 'satir__govde' }, el('span', { class: 'satir__baslik' }, d)),
    d === deger && el('span', { class: 'kum kucuk' }, 'Şu an')))),
  }).closed;
}

let bekleyen = 0; // süren hızlı güncellemeler; bitmeden tazelemek iyimser değeri geri alır
const tazele = () => { if (bekleyen === 0) { invalidate('mailFinder.company'); invalidate('sponsors.list'); } };

function kur(root, ctx, sirketId) {
  const VERI = { sirketId };
  const durum = { ara: '', suz: '', secili: new Set(), sinir: SAYFA, ayrac: AYRACLAR[0].deger };
  let sirket = null;
  let kisiler = [];

  const kisiYaz = (id, alanlar) => mutate('mailFinder.company', VERI, (v) => ({ ...v, kisiler: v.kisiler.map((k) => (k.id === id ? { ...k, ...alanlar } : k)) }));
  const sirketYaz = (alanlar) => mutate('mailFinder.company', VERI, (v) => ({ ...v, sirket: { ...v.sirket, ...alanlar } }));
  const odakli = (dugum, ad) => { dugum.dataset.odak = ad; return dugum; };

  // ---------- Şirket ----------

  const ustKutu = el('div');
  const ozetKutu = el('div', { class: 'sk-ozet' });
  const bilgiKutu = el('div');

  async function sirketGuncelle(alanlar, mesaj) {
    const eski = Object.fromEntries(Object.keys(alanlar).map((a) => [a, sirket[a]]));
    sirketYaz(alanlar);
    bekleyen++;
    try {
      const { item } = await api('sponsors.update', { id: sirket.id, ...alanlar });
      sirketYaz(item);
      toast(mesaj);
    } catch (err) {
      sirketYaz(eski);
      if (err.code !== 'AUTH_REQUIRED') toast(`Değiştirilemedi, eski hâline döndü. ${hataMesaji(err)}`, { tur: 'danger' });
    } finally { bekleyen--; tazele(); }
  }

  const sponsorSecenek = async (ad) => {
    const l = (await ctx.bootstrap()).secenekler.sponsor[ad];
    return sirket[ad] && !l.includes(sirket[ad]) ? [sirket[ad], ...l] : l; // Sheet'teki eski değer kaybolmasın
  };

  async function hizliSec(ad, title, ikon, ton) {
    let secenekler;
    try { secenekler = await sponsorSecenek(ad); } catch (err) { toast(hataMesaji(err), { tur: 'danger' }); return; }
    if (ctx.signal.aborted) return;
    const v = await secimPenceresi({ title, subtitle: sirket.firma, secenekler, deger: sirket[ad], ikon, ton });
    if (v && v !== sirket[ad]) sirketGuncelle({ [ad]: v }, `${title}: ${v}`);
  }

  async function sirketDuzenle() {
    let secenek;
    try { secenek = { durum: await sponsorSecenek('durum'), oncelik: await sponsorSecenek('oncelik'), sektor: await sponsorSecenek('sektor') }; } catch (err) { toast(hataMesaji(err), { tur: 'danger' }); return; }
    if (ctx.signal.aborted) return;
    const ilk = Object.fromEntries(['durum', 'oncelik', 'notlar', 'sektor', 'web', 'destek', 'baglanti', 'faaliyet', 'urun', 'kisi', 'unvan', 'eposta', 'telefon', 'iletisimKaynak', 'kaynak']
      .map((a) => [a, sirket[a] || '']));
    const sonuc = await formSheet({
      title: 'Firma bilgilerini düzenle', subtitle: sirket.firma, size: 'lg', submitText: 'Kaydet',
      alanlar: [
        { ad: 'durum', etiket: 'Durum', tur: 'chips', zorunlu: true, deger: ilk.durum, secenekler: secenek.durum },
        { ad: 'oncelik', etiket: 'Öncelik', tur: 'chips', zorunlu: true, deger: ilk.oncelik, secenekler: secenek.oncelik },
        { ad: 'notlar', etiket: 'Notlar', tur: 'textarea', enCok: 1000, deger: ilk.notlar, yerTutucu: 'Görüşme özeti, sonraki adım' },
        [
          { ad: 'sektor', etiket: 'Sektör', tur: 'select', zorunlu: true, deger: ilk.sektor, secenekler: secenek.sektor },
          { ad: 'web', etiket: 'Web sitesi', tur: 'url', enCok: 300, deger: ilk.web, yerTutucu: 'https://...' },
        ],
        // Sheet'e elle girilmiş satırda boş olabilir; o zaman diğer alanların kaydını engellemesin.
        { ad: 'baglanti', etiket: 'Randıman ile bağlantı', tur: 'textarea', zorunlu: !!ilk.baglanti, enAz: 3, enCok: 1000, deger: ilk.baglanti },
        { ad: 'destek', etiket: 'Destek türü', enCok: 200, deger: ilk.destek, yerTutucu: 'Ayni, nakdi, malzeme...' },
        [
          { ad: 'faaliyet', etiket: 'Faaliyet alanı', enCok: 300, deger: ilk.faaliyet },
          { ad: 'urun', etiket: 'Ürün / hizmet', enCok: 300, deger: ilk.urun },
        ],
        [
          { ad: 'kisi', etiket: 'İlgili kişi', enCok: 120, deger: ilk.kisi },
          { ad: 'unvan', etiket: 'Unvan', enCok: 120, deger: ilk.unvan },
        ],
        [
          { ad: 'eposta', etiket: 'E-posta', tur: 'email', enCok: 160, deger: ilk.eposta },
          { ad: 'telefon', etiket: 'Telefon', tur: 'tel', enCok: 40, deger: ilk.telefon },
        ],
        { ad: 'iletisimKaynak', etiket: 'İletişim kaynağı', enCok: 160, deger: ilk.iletisimKaynak },
        { ad: 'kaynak', etiket: 'Kaynak linki', tur: 'url', enCok: 500, deger: ilk.kaynak, yerTutucu: 'https://...' },
      ],
      submit: async (d) => {
        const govde = Object.fromEntries(Object.entries(d).filter(([a, v]) => v !== ilk[a]));
        return Object.keys(govde).length ? api('sponsors.update', { id: sirket.id, ...govde }) : { degismedi: true };
      },
    });
    if (!sonuc) return;
    if (sonuc.degismedi) { toast('Değişiklik yapılmadı.', { tur: 'info' }); return; }
    sirketYaz(sonuc.item);
    tazele();
    toast('Şirket güncellendi');
  }

  function sirketCiz() {
    const s = sirket;
    document.title = `${s.firma} · İTÜ Randıman`;
    mount(ustKutu, pageHead({
      baslik: s.firma, aciklama: s.sektor,
      eylemler: [
        button({ metin: 'Bu şirket için mail bul', ikon: 'mail', tur: 'ana', href: `#/mail-bulucu?sirket=${encodeURIComponent(sirketId)}` }),
        odakli(button({ metin: 'Kişi ekle', ikon: 'arti', onClick: kisiEkle }), 'kisi-ekle'),
      ],
    }));
    const secici = (ad, etiket, deger, ton, ikon) => odakli(el('button', {
      type: 'button', class: 'sk-secici', 'aria-haspopup': 'dialog', 'aria-label': `${etiket}: ${deger || 'seçilmedi'}. Değiştir`,
      on: { click: () => hizliSec(ad, etiket, ad === 'durum' ? durumIkonu : () => 'bayrak', ad === 'durum' ? durumTonu : oncelikTonu) },
    }, el('span', { class: 'sk-secici__etiket' }, etiket), badge(deger || 'Seçilmedi', ton, ikon), icon('asagi')), `secici-${ad}`);
    mount(ozetKutu,
      secici('durum', 'Sponsor durumu', s.durum, durumTonu(s.durum), durumIkonu(s.durum)),
      secici('oncelik', 'Öncelik', s.oncelik, oncelikTonu(s.oncelik), 'bayrak'));

    const posta = mailtoUrl(s.eposta);
    mount(bilgiKutu, section({ baslik: 'Firma bilgileri', eylem: odakli(button({ metin: 'Düzenle', ikon: 'duzenle', tur: 'sade', onClick: sirketDuzenle }), 'sirket-duzenle') },
      el('div', { class: 'kart sk-bilgi' }, infoList([
        { etiket: 'Notlar', deger: s.notlar, tam: true },
        { etiket: 'Web sitesi', deger: s.web && extLink(s.web, s.web.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/$/, ''), { class: 'sk-bag' }), tam: true },
        { etiket: 'Randıman ile bağlantı', deger: s.baglanti, tam: true },
        { etiket: 'Destek türü', deger: s.destek, tam: true },
        { etiket: 'Faaliyet alanı', deger: s.faaliyet, tam: true },
        { etiket: 'Ürün / hizmet', deger: s.urun, tam: true },
        { etiket: 'İlgili kişi', deger: [s.kisi, s.unvan].filter(Boolean).join(', '), tam: true },
        { etiket: 'E-posta', deger: s.eposta && (posta ? el('a', { href: posta, class: 'sk-bag' }, s.eposta) : s.eposta), tam: true },
        { etiket: 'Telefon', deger: s.telefon },
        { etiket: 'İletişim kaynağı', deger: s.iletisimKaynak },
        { etiket: 'Kaynak', deger: s.kaynak && extLink(s.kaynak, s.kaynak, { class: 'sk-bag' }), tam: true },
        { etiket: 'Araştıran', deger: s.arastiran },
        { etiket: 'Eklenme tarihi', deger: s.tarih },
      ])),
      el('div', { class: 'sheet__sil' }, button({ metin: 'Şirketi sil', ikon: 'sil', tur: 'tehlike', onClick: async () => {
        if (await sirketSilinsinMi(s, kisiler.length) === false) return;
        sil('sirket', s.id, { ad: s.firma, geriAlininca: () => ctx.navigate(`sirket/${sirketId}`) });
        ctx.navigate('sirketler', { replace: true });
      } }))));
  }

  // ---------- Kişi işlemleri ----------

  async function kisiEkle() {
    let istekId = yeniIstekId();
    let sonIcerik = '';
    const sonuc = await formSheet({
      title: 'Kişi ekle', subtitle: sirket.firma, submitText: 'Kaydet', alanlar: kisiAlanlari({ kaynak: 'Diğer' }),
      submit: async (d) => {
        const kisi = kisiDegerleri(d);
        const icerik = JSON.stringify(kisi);
        if (icerik !== sonIcerik) { sonIcerik = icerik; istekId = yeniIstekId(); }
        let yanit;
        try {
          yanit = await api('mailFinder.save', { sirketId, kisiler: [kisi], istekId });
        } catch (err) {
          const m = /^kisiler\[0\]\.(\w+)$/.exec(err.alan || '');
          throw m ? new ApiError(err.code, err.message.replace(/^1\.\s*kişi:\s*/i, ''), { alan: m[1] }) : err;
        }
        if (!yanit.eklenen) {
          throw new ApiError('VALIDATION', kisi.eposta ? 'Bu e-posta bu şirkette zaten kayıtlı.' : 'Bu kişi bu şirkette zaten kayıtlı.', { alan: kisi.eposta ? 'eposta' : 'adSoyad' });
        }
        return yanit;
      },
      basari: 'Kişi kaydedildi',
    });
    if (sonuc) kisileriTazele(sonuc);
  }

  async function kisiDuzenle(k) {
    const alanlar = kisiAlanlari(k, { kaynak: false });
    const ilk = Object.fromEntries(['adSoyad', 'eposta', 'gorev', 'telefon', 'linkedin', 'durum', 'not'].map((a) => [a, k[a] || '']));
    const sonuc = await formSheet({
      title: 'Kişiyi düzenle', subtitle: `${k.kaynak || 'Kaynak yok'} · ${k.ekleyen} · ${k.tarih}`,
      sil: (adim) => { if (adim === 'sil') sil('kisi', k.id, { ad: k.adSoyad || k.eposta }); },
      alanlar: [
        { ad: 'durum', etiket: 'İletişim durumu', tur: 'chips', zorunlu: true, deger: k.durum, secenekler: KISI_DURUMLARI },
        { ad: 'not', etiket: 'Not', tur: 'textarea', enCok: 1000, deger: k.not, yerTutucu: 'Görüşme notu, sonraki adım' },
        ...alanlar,
      ],
      submit: async (d) => {
        const temiz = kisiDegerleri(d, k);
        const govde = Object.fromEntries(Object.entries(temiz).filter(([a, v]) => a in ilk && v !== ilk[a]));
        if (!Object.keys(govde).length) return { degismedi: true };
        try {
          return await api('mailFinder.updateContact', { id: k.id, ...govde });
        } catch (err) {
          throw err.code === 'DUPLICATE' ? new ApiError('DUPLICATE', err.message, { alan: 'eposta' }) : err;
        }
      },
    });
    if (!sonuc) return;
    if (sonuc.degismedi) { toast('Değişiklik yapılmadı.', { tur: 'info' }); return; }
    kisiYaz(k.id, sonuc.item);
    tazele();
    toast('Kişi güncellendi');
  }

  async function durumYaz(k, yeni) {
    const eski = k.durum;
    kisiYaz(k.id, { durum: yeni });
    bekleyen++;
    try {
      const { item } = await api('mailFinder.updateContact', { id: k.id, durum: yeni });
      kisiYaz(k.id, item);
      return true;
    } catch (err) {
      kisiYaz(k.id, { durum: eski });
      if (err.code !== 'AUTH_REQUIRED') toast(`Durum değiştirilemedi, eski hâline döndü. ${hataMesaji(err)}`, { tur: 'danger' });
      return false;
    } finally { bekleyen--; tazele(); }
  }

  async function durumSec(k) {
    const yeni = await secimPenceresi({ title: 'İletişim durumu', subtitle: k.adSoyad || k.eposta, secenekler: KISI_DURUMLARI, deger: k.durum, ikon: durumIkonu, ton: durumTonu });
    if (!yeni || yeni === k.durum) return;
    const eski = k.durum;
    if (await durumYaz(k, yeni)) {
      toast(`${k.adSoyad || k.eposta}: ${yeni}`, KISI_DURUMLARI.includes(eski) ? { sure: 6000, eylem: { metin: 'Geri al', fn: () => durumYaz({ ...k, durum: yeni }, eski) } } : {});
    }
  }

  // ---------- Toplu durum ----------

  const kisilerYaz = (degerler) => mutate('mailFinder.company', VERI, (v) => ({ ...v, kisiler: v.kisiler.map((k) => (degerler.has(k.id) ? { ...k, ...degerler.get(k.id) } : k)) }));

  /** İyimser yazar; hata olursa herkes kendi önceki durumuna döner. `hedefler`: [{ id, durum }] (şimdiki hâlleri). */
  async function durumGonder(hedefler, yeni) {
    kisilerYaz(new Map(hedefler.map((k) => [k.id, { durum: yeni }])));
    bekleyen++;
    try {
      const yanit = await api('mailFinder.bulkStatus', { ids: hedefler.map((k) => k.id), durum: yeni });
      kisilerYaz(new Map(yanit.items.map((k) => [k.id, k])));
      return yanit;
    } catch (err) {
      kisilerYaz(new Map(hedefler.map((k) => [k.id, { durum: k.durum }])));
      throw err;
    } finally { bekleyen--; tazele(); }
  }

  const topluHata = (err, bas) => { if (err.code !== 'AUTH_REQUIRED') toast(`${bas}, eski hâline döndü. ${hataMesaji(err)}`, { tur: 'danger' }); };

  async function topluDurum(hedefler, yeni) {
    if (hedefler.length > 200) { toast('Tek seferde en çok 200 kişi değiştirilebilir.', { tur: 'warn' }); return; }
    const eskiler = hedefler.filter((k) => k.durum !== yeni).map((k) => ({ id: k.id, durum: k.durum }));
    let yanit;
    try { yanit = await durumGonder(hedefler, yeni); } catch (err) { topluHata(err, 'Durum değiştirilemedi'); return; }
    if (!yanit.degisen) { toast(`Seçilen kişiler zaten: ${yeni}`, { tur: 'info' }); return; }
    // Sheet'e elle yazılmış, listede olmayan bir eski durum geri yazılamaz.
    const donulur = eskiler.filter((k) => KISI_DURUMLARI.includes(k.durum));
    toast(`${yanit.degisen} kişi: ${yeni}`, donulur.length ? { sure: 10000, sayac: true, eylem: { metin: 'Geri al', fn: () => geriAl(donulur, yeni) } } : {});
  }

  async function geriAl(eskiler, yeni) {
    // Bu arada silinen ya da başka bir duruma alınan kişiye dokunulmaz.
    const duran = eskiler.filter((e) => kisiler.some((k) => k.id === e.id && k.durum === yeni));
    const gruplar = KISI_DURUMLARI.map((d) => [d, duran.filter((e) => e.durum === d).map((e) => ({ id: e.id, durum: yeni }))]).filter(([, l]) => l.length);
    const sonuclar = await Promise.allSettled(gruplar.map(([d, l]) => durumGonder(l, d)));
    const hatali = sonuclar.find((s) => s.status === 'rejected');
    const oldu = sonuclar.some((x) => x.status === 'fulfilled');
    if (!duran.length) { toast('Bu kişilerin durumu sonradan değişmiş, geri alınacak bir şey yok.', { tur: 'info' }); return; }
    if (hatali && oldu) { if (hatali.reason.code !== 'AUTH_REQUIRED') toast(`Bazı kişiler geri alınamadı, durumlarını kontrol et. ${hataMesaji(hatali.reason)}`, { tur: 'danger' }); } else if (hatali) topluHata(hatali.reason, 'Geri alınamadı');
    else if (duran.length) toast('Eski durumlar geri getirildi');
  }

  async function topluDurumSec() {
    const secili = kisiler.filter((k) => durum.secili.has(k.id));
    const ortak = secili.every((k) => k.durum === secili[0].durum) ? secili[0].durum : null;
    const yeni = await secimPenceresi({ title: 'Durumu değiştir', subtitle: `${secili.length} kişi seçili`, secenekler: KISI_DURUMLARI, deger: ortak, ikon: durumIkonu, ton: durumTonu });
    if (yeni && !ctx.signal.aborted) topluDurum(secili, yeni);
  }

  function mailAcildi(k) {
    if (k.durum !== 'Mail Atılmadı') return;
    toast(`${k.adSoyad || k.eposta} için maili gönderdin mi?`, { tur: 'info', sure: 12000, eylem: { metin: 'Mail Atıldı yap', fn: () => durumYaz(k, 'Mail Atıldı') } });
  }

  // ---------- Liste ----------

  const suzulen = () => {
    const a = normMetin(durum.ara);
    return kisiler.filter((k) => (!durum.suz || k.durum === durum.suz)
      && (!a || normMetin([k.adSoyad, k.eposta, k.gorev, k.kaynak, k.not, k.ekleyen].join(' ')).includes(a)));
  };

  async function topluKopyala() {
    const secili = kisiler.filter((k) => durum.secili.has(k.id));
    const hedef = secili.length ? secili : suzulen();
    const adresler = [...new Set(hedef.map((k) => epostaDuzelt(k.eposta)).filter((e) => e && !epostaSorunu(e)))];
    if (!adresler.length) { toast('Bu kişilerde kopyalanacak e-posta yok.', { tur: 'warn' }); return; }
    const gecerli = hedef.filter((k) => { const e = epostaDuzelt(k.eposta); return e && !epostaSorunu(e); });
    const eksik = hedef.length - gecerli.length;
    if (!await kopyala(adresler.join(durum.ayrac), '')) return;
    const atilmamis = gecerli.filter((k) => k.durum === KISI_DURUMLARI[0]);
    toast(`${adresler.length} adres kopyalandı${eksik ? `, ${eksik} kişinin geçerli e-postası yok` : ''}.`, atilmamis.length
      ? { sure: 12000, eylem: { metin: 'Mail Atıldı yap', fn: () => topluDurum(kisiler.filter((k) => atilmamis.some((a) => a.id === k.id)), 'Mail Atıldı') } } : {});
  }

  function kisiSatiri(k) {
    const ad = k.adSoyad || k.eposta || 'Adsız kişi';
    const posta = mailtoUrl(k.eposta);
    return el('li', { class: 'sk-kisi' },
      el('label', { class: 'sk-kisi__sec' }, el('input', {
        type: 'checkbox', checked: durum.secili.has(k.id), 'aria-label': `${ad} seç`, dataset: { odak: `sec-${k.id}` },
        on: { change: (e) => { if (e.target.checked) durum.secili.add(k.id); else durum.secili.delete(k.id); aracCiz(); } },
      })),
      el('div', { class: 'sk-kisi__kim' },
        el('b', null, k.adSoyad || el('span', { class: 'soluk' }, 'Ad yok')),
        el('span', { class: 'kum kucuk' }, k.gorev || 'Görev yok')),
      el('div', { class: 'sk-kisi__posta' },
        k.eposta ? [
          odakli(el('button', { type: 'button', class: 'sk-kopya', 'aria-label': `${k.eposta} adresini kopyala`, title: 'Kopyala', on: { click: () => kopyala(k.eposta, 'E-posta kopyalandı') } },
            el('span', null, epostaMetni(k.eposta)), icon('kopyala')), `kopya-${k.id}`),
          posta && el('a', { class: 'btn btn--ikon', href: posta, 'aria-label': `${ad} kişisine mail yaz`, title: 'Mail yaz', on: { click: () => mailAcildi(k) } }, icon('mail')),
        ] : el('span', { class: 'soluk kucuk' }, 'E-posta yok')),
      el('div', { class: 'sk-kisi__durum' }, odakli(el('button', {
        type: 'button', class: 'sk-durum', 'aria-haspopup': 'dialog', 'aria-label': `İletişim durumu: ${k.durum}. Değiştir: ${ad}`, on: { click: () => durumSec(k) },
      }, badge(k.durum, durumTonu(k.durum), durumIkonu(k.durum)), icon('asagi')), `durum-${k.id}`)),
      el('div', { class: 'sk-kisi__kayit' },
        el('span', null, k.kaynak || 'Kaynak yok'), el('span', null, k.ekleyen), el('span', { class: 'sayi' }, k.tarih)),
      (k.telefon || k.linkedin || k.not) && el('div', { class: 'sk-kisi__ek' },
        k.telefon && el('span', { class: 'sk-kisi__tel sayi' }, icon('telefon', { size: 16 }), k.telefon),
        k.linkedin && extLink(k.linkedin, 'LinkedIn profili', { class: 'sk-bag' }),
        k.not && el('p', { class: 'sk-kisi__not' }, k.not)),
      el('div', { class: 'sk-kisi__duzenle' }, odakli(button({ tur: 'ikon', ikon: 'duzenle', etiket: `${ad} düzenle`, onClick: () => kisiDuzenle(k) }), `duzenle-${k.id}`)));
  }

  const arama = searchBox({ yerTutucu: 'Kişi, görev ya da not ara', onInput: (v) => { durum.ara = v; durum.sinir = SAYFA; bag.ciz(); } });
  const suzKutu = el('div', { class: 'sk-suz' });
  const suzgecler = el('div', { class: 'sk-suzgec' }, arama.el, suzKutu);
  const kopyaBtn = button({ metin: '', ikon: 'kopyala', onClick: topluKopyala });
  const hepsi = el('input', { type: 'checkbox', on: { change: (e) => {
    for (const k of suzulen()) if (e.target.checked) durum.secili.add(k.id); else durum.secili.delete(k.id);
    bag.ciz();
  } } });
  const hepsiMetin = el('span', { class: 'sayi' });
  const durumBtn = button({ metin: 'Durumu değiştir', ikon: 'duzenle', onClick: topluDurumSec });
  const birakBtn = button({ metin: 'Seçimi bırak', tur: 'sade', onClick: () => { durum.secili.clear(); bag.ciz(); } });
  const ayracSec = segment({ etiket: 'Adresler arasındaki ayraç', deger: durum.ayrac, secenekler: AYRACLAR, onChange: (v) => { durum.ayrac = v; } });
  const araclar = el('div', { class: 'sk-arac' },
    el('div', { class: 'sira sira--arasi' }, el('label', { class: 'onay' }, hepsi, hepsiMetin), birakBtn),
    el('div', { class: 'sk-arac__kopya' }, ayracSec.el, kopyaBtn, durumBtn));

  function aracCiz() {
    const gorunen = suzulen();
    const n = durum.secili.size;
    const gorunenSecili = gorunen.filter((k) => durum.secili.has(k.id)).length;
    hepsi.checked = gorunen.length > 0 && gorunenSecili === gorunen.length;
    hepsi.indeterminate = gorunenSecili > 0 && !hepsi.checked;
    hepsi.disabled = !gorunen.length;
    hepsiMetin.textContent = n ? `${n} kişi seçili` : `Tümünü seç (${gorunen.length})`;
    birakBtn.hidden = durumBtn.hidden = !n;
    const kaynak = n ? kisiler.filter((k) => durum.secili.has(k.id)) : gorunen;
    const adet = new Set(kaynak.map((k) => epostaDuzelt(k.eposta)).filter((e) => e && !epostaSorunu(e))).size;
    kopyaBtn.lastElementChild.textContent = `${n ? 'Seçilen' : 'Görünen'} ${adet} adresi kopyala`;
    kopyaBtn.disabled = !adet;
  }

  function suzCiz() {
    const adet = (d) => kisiler.filter((k) => k.durum === d).length;
    const odakta = suzKutu.contains(document.activeElement);
    const c = chips({
      etiket: 'İletişim durumuna göre süz', kaydir: true, deger: durum.suz,
      secenekler: [{ deger: '', metin: 'Hepsi', sayi: kisiler.length }, ...KISI_DURUMLARI.map((d) => ({ deger: d, metin: d, sayi: adet(d) }))],
      onChange: (v) => { durum.suz = v; durum.sinir = SAYFA; bag.ciz(); },
    });
    const kayma = suzKutu.firstElementChild ? suzKutu.firstElementChild.scrollLeft : 0;
    mount(suzKutu, c.el);
    c.el.scrollLeft = kayma;
    if (odakta) c.el.querySelector('[tabindex="0"]').focus({ preventScroll: true });
  }

  function kisiListesi() {
    const l = suzulen();
    if (!kisiler.length) {
      return emptyState({ ikon: 'kisiler', baslik: 'Bu şirkette kayıtlı kişi yok', metin: 'Mail Bulucu ile doğru kişileri bul ya da tanıdığın kişiyi elle ekle.',
        eylem: button({ metin: 'Mail Bulucu’yu aç', ikon: 'mail', href: `#/mail-bulucu?sirket=${encodeURIComponent(sirketId)}` }) });
    }
    if (!l.length) {
      return emptyState({ ikon: 'filtre', baslik: 'Uyan kişi yok', metin: 'Aramayı ya da durum filtresini değiştir.',
        eylem: button({ metin: 'Filtreleri temizle', onClick: () => { durum.ara = ''; durum.suz = ''; arama.input.value = ''; bag.ciz(); } }) });
    }
    return [
      el('div', { class: 'sk-tablo' },
        el('div', { class: 'sk-tablo__bas', 'aria-hidden': 'true' }, ['', 'Kişi', 'E-posta', 'Durum', ''].map((b) => el('span', null, b))),
        el('ul', { 'aria-label': 'Kayıtlı kişiler' }, l.slice(0, durum.sinir).map(kisiSatiri))),
      l.length > durum.sinir && button({ metin: `${l.length - durum.sinir} kişi daha göster`, blok: true, sinif: 'mb-daha', onClick: () => { durum.sinir += SAYFA; bag.ciz(); } }),
    ];
  }

  // ---------- Yerleşim ----------

  const kisiKutu = el('div');
  root.append(ustKutu, ozetKutu, el('div', { class: 'sk-duzen' },
    el('div', { class: 'sk-ana' }, section({ baslik: 'Kişiler' }, suzgecler, araclar, kisiKutu)), bilgiKutu));

  const bag = bindQuery(kisiKutu, {
    action: 'mailFinder.company', data: VERI, signal: ctx.signal,
    render(v) {
      const etkin = document.activeElement;
      const odak = root.contains(etkin) ? etkin.dataset.odak : '';
      kisiler = v.kisiler.map((k) => (k.durum ? k : { ...k, durum: KISI_DURUMLARI[0] })); // Sheet'e elle eklenen satırda boş olabilir
      for (const id of [...durum.secili]) if (!kisiler.some((k) => k.id === id)) durum.secili.delete(id);
      if (JSON.stringify(v.sirket) !== JSON.stringify(sirket)) { sirket = v.sirket; sirketCiz(); }
      suzgecler.hidden = araclar.hidden = !kisiler.length;
      suzCiz();
      aracCiz();
      queueMicrotask(() => {
        if (!odak || document.querySelector('.katman')) return;
        const h = root.querySelector(`[data-odak="${CSS.escape(odak)}"]`);
        if (h && h !== document.activeElement) h.focus({ preventScroll: true });
      });
      return kisiListesi();
    },
  });
}

export default {
  title: 'Şirket',
  async render(root, ctx) {
    const sirketId = ctx.params.id;
    const bulunamadi = () => mount(root, pageHead({ baslik: 'Şirket' }), emptyState({
      ikon: 'sirket', baslik: 'Şirket bulunamadı', metin: 'Bağlantı eski olabilir ya da firma listeden silinmiş. Şirketi listeden seçerek sayfasını açabilirsin.',
      eylem: button({ metin: 'Şirket listesini aç', ikon: 'sirket', tur: 'ana', href: '#/sirketler' }),
    }));
    async function yukle() {
      mount(root, pageHead({ baslik: 'Şirket' }), skeleton('kpi', 2), el('div', { class: 'sk-bekle' }, skeleton('liste', 4)));
      try {
        await query('mailFinder.company', { sirketId });
      } catch (err) {
        if (ctx.signal.aborted || err.code === 'AUTH_REQUIRED') return;
        if (err.code === 'NOT_FOUND') bulunamadi();
        else mount(root, pageHead({ baslik: 'Şirket' }), errorState(err, yukle));
        return;
      }
      if (ctx.signal.aborted) return;
      mount(root);
      kur(root, ctx, sirketId);
    }
    if (!sirketId) { bulunamadi(); return; }
    await yukle();
  },
};
