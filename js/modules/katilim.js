/** Atölye Katılımı: üye kendi günlerini görür; YK ve kaptan günü girer, kişi bazlı toplamlara bakar (docs/SOZLESME.md 1.13). */
import { api, hataMesaji } from '../core/api.js';
import { onAuthChange } from '../core/auth.js';
import { AYLAR, bugun, format, formatKisa, fromInput, GUNLER, haftaGunu, parcala, parse, toInput } from '../core/dates.js';
import { el, icon, mount } from '../core/dom.js';
import { haftaAdi, sureMetni } from '../core/katilim.js';
import { invalidate, oturumluk, query, setData } from '../core/store.js';
import { ADSIZ, fnv1a, isKaptan, katilimYoneten, normMetin } from '../core/teams.js';
import {
  badge, bindQuery, busy, button, confirm, csvDownload, ekranTaslagiBagla, emptyState, formSheet, kpi, kpiStrip, openSheet, pageHead, personMark, searchBox, segment, skeleton, toast,
} from '../core/ui.js';

const EN_COK_DK = 16 * 60;
const EN_COK_KISI = 100;
const ARAMA_ESIGI = 12;
const EKIP_SIRASI = ['Şasi ve Kompozit', 'Taşıt Dinamiği', 'Güç Aktarım', 'Mekanik', 'Elektronik & Yazılım', 'Organizasyon', 'Yönetim Kurulu'];

const ekipSirasi = (ad) => { const i = EKIP_SIRASI.indexOf(ad); return i < 0 ? EKIP_SIRASI.length : i; };
const adaGore = (a, b) => a.adSoyad.localeCompare(b.adSoyad, 'tr');
const gunAdi = (gun) => GUNLER[haftaGunu(gun) - 1];
const gunAy = (gun) => { const p = parcala(gun); return `${p.gun} ${AYLAR[p.ay - 1]}`; };
const saatsizMetni = (n) => (n ? `${n} günün saati girilmemiş` : '');

const dakika = (s) => { const [sa, dk] = s.split(':').map(Number); return sa * 60 + dk; };
/** Çıkış girişten büyük değilse ertesi gündür; saatlerden biri boşsa 0. */
function sure(giris, cikis) {
  if (!giris || !cikis) return 0;
  const fark = dakika(cikis) - dakika(giris);
  return fark > 0 ? fark : fark + 1440;
}

// ---------- Bir kişinin dökümü (Benim, kişi penceresi) ----------

function gunSatiri(x) {
  const gun = parse(x.tarih);
  const saat = x.cikis ? `${x.giris} - ${x.cikis}` : x.giris ? `Giriş ${x.giris}` : '';
  return el('div', { class: 'satir kt-gunum' },
    el('span', { class: 'satir__govde' },
      el('span', { class: 'satir__baslik' }, `${gunAy(gun)} ${gunAdi(gun)}`),
      el('span', { class: 'satir__alt sayi' }, saat && el('span', null, saat), x.ekleyen && el('span', null, `Giren: ${x.ekleyen}`)),
      x.not && el('span', { class: 'kt-not' }, x.not)),
    x.dk ? el('b', { class: 'kt-sure sayi' }, sureMetni(x.dk)) : el('span', { class: 'kt-sure soluk kucuk' }, 'Saat yok'));
}

function dokum({ items, ozet, bugun: tarih }, bos) {
  const kutu = (etiket, o) => kpi({
    etiket, deger: sureMetni(o.dk),
    alt: [`${o.gun} gün`, saatsizMetni(o.saatsiz)].filter(Boolean).join(' · '),
  });
  return el('div', { class: 'yigin' },
    el('div', { class: 'kt-ozet' }, kpiStrip([kutu(haftaAdi(tarih), ozet.hafta), kutu('Bu sezon', ozet.sezon)])),
    items.length ? el('div', { class: 'liste' }, items.map(gunSatiri))
      : emptyState({ ikon: 'saat', baslik: 'Bu sezon kayıt yok', metin: bos }));
}

function benimGorunumu(kutu, ctx, signal) {
  bindQuery(kutu, {
    action: 'attendance.mine', signal,
    iskelet: el('div', { class: 'yigin' }, skeleton('kpi', 2), skeleton('liste', 4)),
    render: (v) => dokum(v, katilimYoneten(ctx.user) ? 'Kendi katılımını da Gün sekmesinden girebilirsin.' : 'Katılımını kaptanın girer.'),
  });
}

function kisiAc(x) {
  const denetim = new AbortController();
  const kutu = el('div');
  openSheet({ title: x.adSoyad, subtitle: [x.ekip, x.pasif && 'Pasif üye'].filter(Boolean).join(' · '), body: kutu, onClose: () => denetim.abort() });
  bindQuery(kutu, { action: 'attendance.person', data: { kod: x.kod }, signal: denetim.signal, render: (v) => dokum(v, 'Gün sekmesinden girilen günler burada birikir.') });
}

// ---------- Gün: kim geldi ----------

const ALANLAR = ['giris', 'cikis', 'not'];
const TASLAK = 'katilim-taslak';
const degeri = ({ geldi, giris, cikis, not }) => ({ geldi, giris, cikis, not });
const kayitDegeri = ({ giris, cikis, not }) => ({ giris, cikis, not });
const kayitIzi = (x) => fnv1a(ALANLAR.map((a) => x[a]).join('\n'));

/**
 * Kaydedilmemiş girişler: kod → yalnızca kullanıcının değiştirdiği alanlar. Kayıt silinecekse `iz`, kullanıcının gördüğü kaydın özetidir.
 * Oturum yenilense, sayfa yeniden yüklense de durur. Depoda kişi adı ya da var olan kayıt bulunmaz.
 */
const taslak = {
  sahip: '', tarih: '', bugundu: false, kisiler: new Map(), okundu: false,
  yaz() {
    if (this.kisiler.size) oturumluk.set(TASLAK, { sahip: this.sahip, tarih: this.tarih, bugundu: this.bugundu, kisiler: [...this.kisiler] });
    else oturumluk.remove(TASLAK);
  },
  temizle() { this.kisiler.clear(); this.tarih = ''; this.bugundu = false; this.yaz(); },
  /** Sayfa yeniden yüklendikten sonra bir kez; geri yüklenen bir şey varsa true. */
  oku(sahip) {
    if (this.okundu) return false;
    this.okundu = true;
    const d = oturumluk.get(TASLAK);
    if (!d || d.sahip !== sahip || parse(d.tarih) == null || !Array.isArray(d.kisiler) || !d.kisiler.length) { oturumluk.remove(TASLAK); return false; }
    Object.assign(this, { sahip, tarih: d.tarih, bugundu: !!d.bugundu, kisiler: new Map(d.kisiler) });
    return true;
  },
};
onAuthChange((user, { sebep }) => { if (sebep === 'cikis') taslak.temizle(); });

/** Bir üyenin satırı; yeni veri gelince baştan kurulmaz, yazılan saat ve odak kaybolmaz. */
function kisiSatiri(ilk, degisti) {
  let temel = ilk;
  const { kod, adSoyad } = ilk;
  const adsiz = adSoyad === ADSIZ;
  const simdiki = () => ({ ...degeri(temel), ...taslak.kisiler.get(kod) });
  /** Yalnızca var olan kayıttan farklı alanlar tutulur ve gönderilir; öbürlerini başkası değiştirmiş olabilir. */
  const tut = (fark) => {
    const y = {};
    if ((fark.geldi ?? temel.geldi) !== temel.geldi) y.geldi = fark.geldi;
    if (temel.geldi || y.geldi) ALANLAR.forEach((a) => { if (a in fark && fark[a] !== (temel.geldi ? temel[a] : '')) y[a] = fark[a]; });
    if (y.geldi === false) y.iz = fark.iz || kayitIzi(temel);
    if (Object.keys(y).length) taslak.kisiler.set(kod, y); else taslak.kisiler.delete(kod);
  };
  const yaz = (fark) => {
    const { iz, ...eski } = taslak.kisiler.get(kod) || {};
    tut({ ...eski, ...fark });
    ciz();
    degisti();
  };
  const alan = (ad, props) => el('input', {
    class: 'girdi', 'aria-label': `${adSoyad}, ${props.etiket}`, type: props.type, maxlength: props.maxlength, placeholder: props.placeholder, autocomplete: 'off',
    on: { input: (e) => { hata(''); yaz({ [ad]: ad === 'not' ? e.target.value.trim() : e.target.value }); } },
  });
  const girdiler = {
    giris: alan('giris', { type: 'time', etiket: 'giriş saati' }),
    cikis: alan('cikis', { type: 'time', etiket: 'çıkış saati' }),
    not: alan('not', { type: 'text', etiket: 'not', maxlength: '200', placeholder: 'Not (üye de görür)' }),
  };
  const anahtar = el('button', { type: 'button', role: 'switch', class: 'kt-anahtar', 'aria-label': `${adSoyad} geldi`, dataset: { odak: `katilim-${kod}` }, on: { click: () => { hata(''); yaz({ geldi: !simdiki().geldi }); } } },
    icon('tamam'), 'Geldi');
  // Boş satırda her yer açar; açık satırı yalnızca "Geldi" düğmesi kapatır, yanlış dokunuş kaydı silmesin.
  const ust = el('div', { class: 'kt-ust', on: { click: (e) => { if (!anahtar.contains(e.target) && !simdiki().geldi) anahtar.click(); } } },
    personMark(adSoyad),
    el('span', { class: 'kt-ad' }, el('b', { class: 'kir' }, adSoyad), temel.ben && badge('Sen', 'orange'),
      adsiz && el('small', { class: 'kt-ad__ek' }, [ilk.ekip, 'Ad_Soyad boş'].filter(Boolean).join(' · '))),
    anahtar);
  const sureYazi = el('p', { class: 'kt-detay__sure sayi' });
  const notDugme = button({ metin: 'Not', ikon: 'arti', tur: 'sade', etiket: `${adSoyad}, not ekle`, onClick: () => { notDugme.hidden = true; girdiler.not.hidden = false; girdiler.not.focus(); } });
  const hataYazi = el('p', { class: 'alan__hata kt-hata', role: 'alert', hidden: true });
  const detay = el('div', { class: 'kt-detay' },
    el('label', { class: 'kt-saat' }, el('span', { class: 'kucuk soluk' }, 'Giriş'), girdiler.giris),
    el('label', { class: 'kt-saat' }, el('span', { class: 'kucuk soluk' }, 'Çıkış'), girdiler.cikis),
    sureYazi, notDugme, girdiler.not);
  const kok = el('div', { class: 'kt-kisi' }, ust, detay, hataYazi);

  function hata(mesaj, ad) {
    hataYazi.hidden = !mesaj;
    mount(hataYazi, mesaj && [icon('hata'), el('span', null, mesaj)]);
    ALANLAR.forEach((a) => { if (mesaj && a === ad) girdiler[a].setAttribute('aria-invalid', 'true'); else girdiler[a].removeAttribute('aria-invalid'); });
  }
  function ciz() {
    const d = simdiki();
    anahtar.setAttribute('aria-checked', String(d.geldi));
    detay.hidden = !d.geldi;
    kok.classList.toggle('kt-kisi--acik', d.geldi);
    kok.classList.toggle('kt-kisi--degisti', taslak.kisiler.has(kod));
    ALANLAR.forEach((ad) => { if (girdiler[ad] !== document.activeElement && girdiler[ad].value !== d[ad]) girdiler[ad].value = d[ad]; });
    if (d.not) girdiler.not.hidden = false; else if (girdiler.not !== document.activeElement) girdiler.not.hidden = true;
    notDugme.hidden = !girdiler.not.hidden;
    const dk = sure(d.giris, d.cikis);
    mount(sureYazi, dk > 0 && dk <= EN_COK_DK && [sureMetni(dk), d.cikis <= d.giris && ' (ertesi gün)']);
  }
  ciz();
  return {
    kod, kok, ekip: ilk.ekip, adSoyad, yaz, hata, ciz, geldi: () => simdiki().geldi,
    kayit: () => (temel.geldi ? kayitDegeri(temel) : null),
    /** Sunucuya giden hâl; `gorulen` kullanıcının üstünde çalıştığı kayıttır. */
    gonderilecek() {
      const { geldi, iz, ...fark } = taslak.kisiler.get(kod);
      const gorulen = temel.geldi ? { gorulen: kayitDegeri(temel) } : {};
      return simdiki().geldi ? { kod, geldi: true, ...fark, ...gorulen } : { kod, geldi: false, ...gorulen };
    },
    /** Sunucudaki yeni hâl. Yazılanlar üstünde kalır; silinmek istenen kayıt değişmişse silmekten vazgeçilir. */
    temelle(x) {
      const eski = temel;
      // Odaktaki alan ancak dokunulmamışsa yenilenir; yarım yazılan saat bozulmasın.
      const onceki = simdiki();
      const dokunulmamis = ALANLAR.filter((a) => girdiler[a].value === onceki[a] && !girdiler[a].validity.badInput);
      temel = x;
      const fark = taslak.kisiler.get(kod);
      if (fark) {
        if (fark.geldi === false && x.geldi && fark.iz !== kayitIzi(x)) {
          taslak.kisiler.delete(kod);
          hata('Kayıt bu arada değişti, silinmedi. Yine de silmek için "Geldi"yi yeniden kapat.');
        } else if (eski.geldi && !x.geldi && fark.geldi !== false) {
          tut({ ...fark, geldi: true });
          hata('Bu kayıt bu arada silindi. Kaydedersen yeniden açılır.');
        } else tut(fark);
      }
      const yeni = simdiki();
      dokunulmamis.forEach((a) => { if (girdiler[a].value !== yeni[a]) girdiler[a].value = yeni[a]; });
      ciz();
    },
    odakla(ad) { (simdiki().geldi && girdiler[ad] ? girdiler[ad] : anahtar).focus({ preventScroll: true }); kok.scrollIntoView({ block: 'center' }); },
    /** Hatalı alanın adı; sorun yoksa ''. */
    denetle() {
      const d = simdiki();
      if (!d.geldi) return '';
      const sorun = girdiler.giris.validity.badInput ? ['giris', 'Giriş saatini tamamla ya da boş bırak.']
        : girdiler.cikis.validity.badInput ? ['cikis', 'Çıkış saatini tamamla ya da boş bırak.']
          : d.cikis && !d.giris ? ['giris', 'Çıkış için giriş saati de gerekli.']
            : sure(d.giris, d.cikis) > EN_COK_DK ? ['cikis', `Süre en fazla ${EN_COK_DK / 60} saat olabilir. Girişten küçük çıkış ertesi gün sayılır.`] : null;
      hata(sorun ? sorun[1] : '', sorun && sorun[0]);
      return sorun ? sorun[0] : '';
    },
  };
}

/** Bugünün listesi tarihsiz anahtarda durur; böylece gün değişince sunucunun yeni günü gelir. */
const gunAnahtari = (tarih, bugunMetni) => (tarih === bugunMetni ? {} : { tarih });
const katilimTazele = () => ['attendance.summary', 'attendance.mine', 'attendance.person'].forEach(invalidate);

async function silineniGeriAl(tarih, kayitlar) {
  try {
    const y = await api('attendance.save', { tarih, kisiler: kayitlar });
    setData('attendance.day', gunAnahtari(y.tarih, y.bugun), y);
    setData('attendance.day', { tarih: y.tarih }, y);
    katilimTazele();
    toast(`${kayitlar.length} kayıt geri alındı`);
  } catch (err) {
    toast(`Geri alınamadı. ${hataMesaji(err)}`, { tur: 'danger', sure: 0, eylem: { metin: 'Tekrar dene', fn: () => silineniGeriAl(tarih, kayitlar) } });
  }
}

function gunGorunumu(kutu, ctx, signal) {
  const istenen = ctx.query.tarih || '';
  const geriYuklendi = taslak.oku(ctx.user.nickname);
  const taslakGunu = parse(taslak.tarih);
  if (geriYuklendi && taslak.tarih !== (istenen || format(bugun())) && taslakGunu != null) {
    toast(`Kaydedilmemiş giriş geri yüklendi: ${gunAy(taslakGunu)}`, { tur: 'info' });
    ctx.navigate('katilim', { replace: true, query: { tarih: taslak.tarih } });
    return;
  }
  if (geriYuklendi) toast('Kaydedilmemiş giriş geri yüklendi', { tur: 'info' });
  if (taslak.sahip !== ctx.user.nickname || (istenen && taslak.tarih && taslak.tarih !== istenen)) taslak.temizle();
  taslak.sahip = ctx.user.nickname;

  let gosterilen = null;
  let kayitSozu = null; // sürmekte olan kaydın sonucu: Promise<boolean>
  let imza = '';
  let satirlar = new Map();
  let gruplar = [];
  let ara = '';
  let saatFarki = 0; // cihazın günü sunucununkinden farklıysa
  const kirli = () => taslak.kisiler.size > 0;
  ekranTaslagiBagla({ kirliMi: () => !!kayitSozu || kirli(), birak: () => taslak.temizle(), kayit: () => kayitSozu }, signal);

  const bugunku = () => bugun() + saatFarki;
  const gun = () => parse(gosterilen ? gosterilen.tarih : istenen) ?? bugunku();
  const git = (g) => ctx.navigate('katilim', { query: { tarih: g === bugunku() ? '' : format(g) } });

  const onceki = button({ tur: 'ikon', ikon: 'geri', etiket: 'Önceki gün', odak: 'katilim-onceki', onClick: () => git(gun() - 1) });
  const sonraki = button({ tur: 'ikon', ikon: 'ileri', etiket: 'Sonraki gün', odak: 'katilim-sonraki', onClick: () => git(gun() + 1) });
  const tarihSec = el('input', { type: 'date', class: 'girdi', 'aria-label': 'Katılım günü', dataset: { odak: 'katilim-tarih' }, on: { change: (e) => {
    const g = parse(fromInput(e.target.value));
    if (g == null || g > bugunku() || (gosterilen && g < parse(gosterilen.sezonBasi))) { ustCiz(); toast('Bu sezonun bugüne kadarki bir gününü seç.', { tur: 'warn' }); return; }
    if (g !== gun()) git(g);
  } } });
  const baslik = el('h2', { class: 'baslik-2' });
  const sayac = el('p', { class: 'kt-sayac sayi', role: 'status' });
  const saatUygula = button({ metin: 'Herkese aynı saati uygula', ikon: 'saat', onClick: topluSaat });
  const arama = searchBox({ yerTutucu: 'Kişi ara', onInput: (v) => { ara = v; suz(); } });
  const bulunamadi = el('p', { class: 'soluk', role: 'status', hidden: true }, 'Bu adda kimse yok.');
  const icerik = el('div', { class: 'yigin' });
  const degisiklik = el('span', { class: 'esne kucuk', role: 'status' });
  const kaydetDugme = button({ metin: 'Kaydet', tur: 'ana', buyuk: true, onClick: () => busy(kaydetDugme, kaydet) });
  const cubuk = el('div', { class: 'kt-kaydet' }, degisiklik, kaydetDugme);

  const gunMetni = (g) => `${g === bugunku() ? 'Bugün' : g === bugunku() - 1 ? 'Dün' : gunAdi(g)}, ${gunAy(g)}`;
  function ustCiz() {
    const g = gun();
    const b = bugunku();
    tarihSec.value = toInput(format(g));
    tarihSec.max = toInput(format(b));
    if (gosterilen) tarihSec.min = toInput(gosterilen.sezonBasi);
    onceki.disabled = !!gosterilen && g <= parse(gosterilen.sezonBasi);
    sonraki.disabled = g >= b;
    mount(baslik, gunMetni(g));
  }
  function suz() {
    const aranan = normMetin(ara);
    gruplar.forEach((g) => {
      g.satirlar.forEach((s) => { s.kok.hidden = !!aranan && !normMetin(s.adSoyad).includes(aranan); });
      g.kok.hidden = g.satirlar.every((s) => s.kok.hidden);
    });
    bulunamadi.hidden = !gruplar.length || gruplar.some((g) => !g.kok.hidden);
  }
  function sayilariCiz() {
    const l = [...satirlar.values()];
    const gelen = l.filter((s) => s.geldi()).length;
    const n = taslak.kisiler.size;
    const silinecek = [...taslak.kisiler.values()].filter((f) => f.geldi === false).length;
    mount(sayac, el('b', null, `${gelen}/${l.length}`), ' geldi');
    gruplar.forEach((g) => mount(g.sayi, `${g.satirlar.filter((s) => s.geldi()).length}/${g.satirlar.length}`));
    saatUygula.disabled = !gelen;
    mount(degisiklik, !n ? 'Değişiklik yok' : silinecek ? [`${n} değişiklik, `, el('b', null, `${silinecek} kayıt silinecek`)] : `${n} kişide değişiklik var`);
    kaydetDugme.disabled = !n;
    cubuk.classList.toggle('kt-kaydet--acik', n > 0);
  }
  function degisti() {
    if (!kirli()) taslak.bugundu = false;
    else if (gosterilen && taslak.kisiler.size === 1 && !taslak.bugundu) taslak.bugundu = gun() === bugunku();
    taslak.yaz();
    sayilariCiz();
  }

  async function topluSaat() {
    const gelenler = [...satirlar.values()].filter((s) => s.geldi());
    const d = await formSheet({
      title: 'Herkese aynı saati uygula', subtitle: `Geldi işaretli ${gelenler.length} kişinin saatleri değişir.`, size: 'sm', submitText: 'Uygula',
      alanlar: [[
        { ad: 'giris', etiket: 'Giriş', tur: 'time', zorunlu: true },
        { ad: 'cikis', etiket: 'Çıkış', tur: 'time', ipucu: 'Boşsa çıkışlar değişmez.', dogrula: (c, x) => (sure(x.giris, c) > EN_COK_DK ? 'Süre en fazla 16 saat olabilir.' : '') },
      ]],
      submit: async (x) => x,
    });
    if (!d || signal.aborted) return;
    gelenler.forEach((s) => { s.hata(''); s.yaz(d.cikis ? d : { giris: d.giris }); });
  }

  const goster = (s, ad) => { if (s.kok.hidden) { arama.input.value = ''; ara = ''; suz(); } s.odakla(ad); };

  async function kaydet() {
    const hatali = [...satirlar.values()].map((s) => [s, taslak.kisiler.has(s.kod) ? s.denetle() : '']).filter(([, ad]) => ad);
    if (hatali.length) { goster(...hatali[0]); return; }
    const g = gun();
    if (taslak.bugundu && g !== bugunku()) {
      const tamam = await confirm({
        title: `${gunAy(g)} gününe kaydedilsin mi?`, message: `Sen girerken gün değişti. Bu girişler bugüne değil, ${gunAy(g)} ${gunAdi(g)} gününe yazılacak.`,
        ok: `${gunAy(g)} gününe kaydet`,
      });
      if (!tamam || signal.aborted) return;
    }
    kayitSozu = gonder();
    try { await kayitSozu; } finally { kayitSozu = null; }
    if (signal.aborted || kirli()) return;
    // Gün değiştiyse kaydedilen gün kendi adresinde açık kalır; "bugün" yeni gündür.
    if (!istenen && gun() !== bugunku()) ctx.navigate('katilim', { replace: true, query: { tarih: gosterilen.tarih } });
  }

  async function gonder() {
    const { tarih } = gosterilen;
    const l = [...taslak.kisiler.keys()].map((kod) => satirlar.get(kod));
    const silinen = [];
    icerik.inert = true;
    try {
      for (let i = 0; i < l.length; i += EN_COK_KISI) {
        const parca = l.slice(i, i + EN_COK_KISI).map((s) => ({ veri: s.gonderilecek(), kayit: s.kayit() }));
        const y = await api('attendance.save', { tarih, kisiler: parca.map((x) => x.veri) });
        parca.forEach(({ veri, kayit }) => {
          if (taslak.tarih === tarih) taslak.kisiler.delete(veri.kod);
          if (!veri.geldi && kayit) silinen.push({ kod: veri.kod, geldi: true, ...kayit });
        });
        taslak.yaz();
        setData('attendance.day', gunAnahtari(y.tarih, y.bugun), y);
        setData('attendance.day', { tarih: y.tarih }, y);
        if (!signal.aborted) veriGeldi(y);
      }
      if (silinen.length) {
        toast(`Kaydedildi: ${l.length} kişi, ${silinen.length} kayıt silindi`, { sure: 10000, sayac: true, eylem: { metin: 'Geri al', fn: () => silineniGeriAl(tarih, silinen) } });
      } else toast(`Kaydedildi: ${l.length} kişi`);
      return true;
    } catch (err) {
      const s = err.detay && satirlar.get(err.detay.kod);
      if (s) {
        const ad = err.alan.split('.').pop();
        s.hata(err.message, ad);
        setTimeout(() => goster(s, ad));
      } else toast(`Katılım kaydedilemedi. ${hataMesaji(err)}`, { tur: 'danger' });
      if (['VALIDATION', 'CONFLICT', 'NOT_FOUND'].includes(err.code)) yenile(); // başkasının girdiği hâl görünsün
      return false;
    } finally {
      icerik.inert = false;
      katilimTazele();
      if (!signal.aborted) sayilariCiz();
    }
  }

  function kur(items) {
    satirlar = new Map(items.map((x) => [x.kod, kisiSatiri(x, degisti)]));
    const ekipler = [...new Set(items.map((x) => x.ekip))].sort((a, b) => ekipSirasi(a) - ekipSirasi(b) || a.localeCompare(b, 'tr'));
    gruplar = ekipler.map((ekip) => {
      const g = { sayi: el('span', { class: 'soluk sayi' }), satirlar: items.filter((x) => x.ekip === ekip).sort(adaGore).map((x) => satirlar.get(x.kod)) };
      g.kok = el('section', null, el('h3', { class: 'kt-grup' }, el('span', null, ekip || 'Departmanı yok'), g.sayi), el('div', { class: 'liste' }, g.satirlar.map((s) => s.kok)));
      return g;
    });
    arama.el.hidden = items.length <= ARAMA_ESIGI;
    if (arama.el.hidden) ara = '';
    mount(icerik, gruplar.map((g) => g.kok));
    suz();
  }

  /** Ekrandaki günün yeni verisi; taslak üstünde kalır. */
  function veriGeldi(v) {
    if (taslak.tarih !== v.tarih) { const { sahip } = taslak; taslak.temizle(); Object.assign(taslak, { sahip, tarih: v.tarih }); }
    saatFarki = parse(v.bugun) - bugun();
    gosterilen = v;
    const kodlar = new Set(v.items.map((x) => x.kod));
    [...taslak.kisiler.keys()].forEach((k) => { if (!kodlar.has(k)) taslak.kisiler.delete(k); });
    const yeni = JSON.stringify(v.items.map((x) => [x.kod, x.adSoyad, x.ekip]));
    if (yeni !== imza) { imza = yeni; kur(v.items); }
    v.items.forEach((x) => satirlar.get(x.kod).temelle(x));
    taslak.yaz();
    ustCiz();
    sayilariCiz();
  }
  const eskiGunuGetir = () => query('attendance.day', { tarih: gosterilen.tarih }, { force: true }).then((v) => { if (!signal.aborted && gosterilen.tarih === v.tarih) veriGeldi(v); }, () => {});
  function yenile() {
    invalidate('attendance.day');
    if (!istenen && gosterilen && gun() !== bugunku() && kirli()) eskiGunuGetir();
  }

  const gorunum = el('div', { class: 'kt-gun' },
    el('div', { class: 'kt-arac' }, el('div', { class: 'kt-bas' }, baslik, sayac), saatUygula), arama.el, bulunamadi, icerik, cubuk);
  ustCiz();
  const govde = el('div');
  kutu.append(el('div', { class: 'kt-gezin' }, onceki, tarihSec, sonraki), govde);
  bindQuery(govde, {
    action: 'attendance.day', data: istenen ? { tarih: istenen } : {}, signal, iskelet: skeleton('liste', 6),
    render(v) {
      // Sunucuda gün değişti ama eski güne yazılmakta: o gün ekranda kalır, yalnızca adı düzelir.
      if (gosterilen && v.tarih !== gosterilen.tarih && (kayitSozu || kirli())) {
        saatFarki = parse(v.bugun) - bugun();
        ustCiz();
      } else veriGeldi(v);
      return gorunum;
    },
  });

  // Ekran günlerce açık kalabilir: gün değişince ve uygulamaya dönünce tazelenir.
  let sonBugun = bugunku();
  const denetle = (donus) => {
    const degistiMi = bugunku() !== sonBugun;
    sonBugun = bugunku();
    if (degistiMi) ustCiz();
    if ((degistiMi || donus) && !kayitSozu) yenile();
  };
  const zaman = setInterval(() => denetle(false), 30000);
  signal.addEventListener('abort', () => clearInterval(zaman), { once: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') denetle(true); }, { signal });
}

// ---------- Toplam: kişi bazlı ----------

const suzgec = { donem: 'hafta', ekip: '', ara: '' };

function toplamGorunumu(kutu, ctx, signal) {
  Object.assign(suzgec, { ekip: '', ara: '' });
  let veri = null;
  const donemAdi = () => (suzgec.donem === 'sezon' ? 'Bu sezon' : haftaAdi(veri.bugun));
  const gorunen = () => veri.items
    .filter((x) => (!suzgec.ekip || x.ekip === suzgec.ekip) && normMetin(x.adSoyad).includes(normMetin(suzgec.ara)))
    .sort((a, b) => b[suzgec.donem].dk - a[suzgec.donem].dk || b[suzgec.donem].gun - a[suzgec.donem].gun || adaGore(a, b));

  const ekipSec = el('select', { class: 'girdi', 'aria-label': 'Ekip', on: { change: (e) => { suzgec.ekip = e.target.value; bag.ciz(); } } });
  const donemSec = segment({ etiket: 'Dönem', deger: suzgec.donem, secenekler: [{ deger: 'hafta', metin: 'Bu hafta' }, { deger: 'sezon', metin: 'Bu sezon' }], onChange: (v) => { suzgec.donem = v; bag.ciz(); } });
  const csv = button({ metin: 'CSV indir', ikon: 'indir', disabled: true, onClick: () => {
    const saat = (dk) => (dk / 60).toFixed(2).replace('.', ',');
    csvDownload(`atolye-katilim-${veri.bugun}.csv`,
      ['Ad Soyad', 'Ekip', 'Aktif', 'Hafta gün', 'Hafta saat', 'Hafta saatsiz gün', 'Sezon gün', 'Sezon saat', 'Sezon saatsiz gün', 'Son geliş'],
      gorunen().map((x) => [x.adSoyad, x.ekip, x.pasif ? 'Hayır' : 'Evet', ...['hafta', 'sezon'].flatMap((d) => [x[d].gun, saat(x[d].dk), x[d].saatsiz]), x.sonGelis]));
  } });
  const liste = el('div');
  kutu.append(donemSec.el,
    el('div', { class: 'kt-suzgec' }, searchBox({ yerTutucu: 'Kişi ara', onInput: (v) => { suzgec.ara = v; bag.ciz(); } }).el, ekipSec, csv), liste);

  const satir = (x, enCok) => {
    const o = x[suzgec.donem];
    return el('button', { type: 'button', class: 'satir kt-toplam', dataset: { odak: `toplam-${x.kod}` }, on: { click: () => kisiAc(x) } },
      el('span', { class: 'satir__govde' },
        el('span', { class: 'kt-toplam__ust' },
          el('span', { class: 'kt-ad' }, el('b', { class: 'kir' }, x.adSoyad), x.pasif && badge('Pasif')),
          el('b', { class: 'kt-sure sayi' }, sureMetni(o.dk))),
        el('span', { class: 'kt-cubuk', 'aria-hidden': 'true' }, el('i', { style: { width: `${enCok ? (o.dk / enCok) * 100 : 0}%` } })),
        el('span', { class: 'satir__alt sayi' }, el('span', null, x.ekip), x.adSoyad === ADSIZ && el('span', null, 'Ad_Soyad boş'), el('span', null, `${o.gun} gün`),
          o.saatsiz > 0 && el('span', null, saatsizMetni(o.saatsiz)), x.sonGelis && el('span', null, `Son: ${formatKisa(parse(x.sonGelis))}`))),
      el('span', { class: 'satir__ok' }, icon('ileri')));
  };

  const bag = bindQuery(liste, {
    action: 'attendance.summary', signal, iskelet: skeleton('liste', 6),
    render(v) {
      veri = v;
      csv.disabled = false;
      const ekipler = [...new Set(v.items.map((x) => x.ekip))].filter(Boolean).sort((a, b) => ekipSirasi(a) - ekipSirasi(b));
      mount(ekipSec, el('option', { value: '' }, 'Tüm ekipler'), ekipler.map((e) => el('option', { value: e }, e)));
      if (!ekipler.includes(suzgec.ekip)) suzgec.ekip = '';
      ekipSec.value = suzgec.ekip;
      ekipSec.hidden = ekipler.length < 2;
      const l = gorunen();
      if (!l.length) return emptyState({ ikon: 'filtre', baslik: 'Uyan kişi yok', metin: 'Aramayı ya da ekibi değiştir.' });
      const t = l.reduce((s, x) => ({ dk: s.dk + x[suzgec.donem].dk, gelen: s.gelen + (x[suzgec.donem].gun > 0) }), { dk: 0, gelen: 0 });
      const enCok = l[0][suzgec.donem].dk;
      return [
        el('p', { class: 'soluk kucuk sayi kt-ozetsatir', role: 'status' }, `${donemAdi()}: ${l.length} kişiden ${t.gelen} kişi geldi, toplam ${sureMetni(t.dk)}`),
        el('div', { class: 'liste' }, l.map((x) => satir(x, enCok))),
      ];
    },
  });
}

// ---------- Ekran ----------

const GORUNUMLER = [
  { ad: 'gun', metin: 'Gün', kur: gunGorunumu },
  { ad: 'toplam', metin: 'Toplam', kur: toplamGorunumu },
  { ad: 'benim', metin: 'Benim', kur: benimGorunumu },
];

let yenidenCiz = () => {};

/** Hızlı Ekle: giriş ayrı bir formda değil, ekranın Gün sekmesindedir. */
export const openCreate = (ctx) => ctx.navigate('katilim');

export default {
  title: 'Atölye Katılımı',
  onQuery: () => yenidenCiz(),
  render(root, ctx) {
    const yoneten = katilimYoneten(ctx.user);
    const kutu = el('div', { class: 'kt-kok' });
    let denetim = new AbortController();
    ctx.signal.addEventListener('abort', () => denetim.abort(), { once: true });
    root.append(pageHead({
      baslik: 'Atölye Katılımı',
      aciklama: !yoneten ? 'Atölyede geçirdiğin gün ve saatler. Yalnızca sen, kaptanın ve YK görür.'
        : isKaptan(ctx.user) ? 'Ekibinden kim geldi, ne kadar çalıştı.' : 'Kim geldi, ne kadar çalıştı.',
    }), kutu);
    yenidenCiz = () => {
      if (ctx.signal.aborted) return;
      denetim.abort();
      denetim = new AbortController();
      const secili = !yoneten ? GORUNUMLER[2] : GORUNUMLER.find((g) => g.ad === ctx.query.gorunum) || GORUNUMLER[0];
      const govde = el('div', { class: 'kt-govde' });
      mount(kutu, yoneten && el('nav', { class: 'segment', 'aria-label': 'Görünüm' }, GORUNUMLER.map((g) =>
        el('a', { href: g === GORUNUMLER[0] ? '#/katilim' : `#/katilim?gorunum=${g.ad}`, 'aria-current': g === secili ? 'true' : null }, g.metin))), govde);
      secili.kur(govde, ctx, denetim.signal);
    };
    yenidenCiz();
  },
};
