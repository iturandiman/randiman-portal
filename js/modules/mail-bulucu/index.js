/** Mail Bulucu: Şirket → İstem → Yapıştır ve kontrol et (docs/SOZLESME.md 1.9). */
import { el, icon, mount, uid } from '../../core/dom.js';
import { ApiError, api, hataMesaji, yeniIstekId } from '../../core/api.js';
import { onAuthChange } from '../../core/auth.js';
import { invalidate, peek, query, setData, subscribe } from '../../core/store.js';
import { VARSAYILAN_SECENEKLER, alanAdi, normMetin, sirketIdUret } from '../../core/teams.js';
import {
  badge, bindQuery, busy, button, confirm, copyText, createForm, emptyState, field, formSheet, notice, openSheet, pageHead,
  searchBox, segment, toast,
} from '../../core/ui.js';
import { EN_COK_KISI, KAYNAKLAR, SINIR, ayristir, epostaDuzelt, epostaSorunu, kisiSorunu, linkedinDuzelt } from './parser.js';
import { istemOlustur } from './prompt.js';

const HAZIR_ROLLER = ['Sponsorluk', 'Kurumsal iletişim', 'Pazarlama', 'İnsan kaynakları', 'Satın alma', 'Ar-Ge ve mühendislik', 'Üretim', 'Genel müdür ve üst yönetim'];
const LISTE_SINIRI = 20;
const ADIMLAR = [
  { no: 1, baslik: 'Şirket' },
  { no: 2, baslik: 'İstem' },
  { no: 3, baslik: 'Yapıştır ve kontrol et' },
];

// Kaydedilmemiş liste ekran değişince kaybolmasın diye yalnızca bellekte tutulur; cihaza yazılmaz.
let taslak = null; // { nickname, durum }
onAuthChange((user) => { if (taslak && (!user || user.nickname !== taslak.nickname)) taslak = null; });

let ekran = null; // ekrandaki örnek; onQuery buraya iletir

// ================= Şirket sayfasıyla paylaşılan parçalar =================

/** Kopyalar; tarayıcı izin vermezse metni seçilebilir biçimde açar. */
export async function kopyala(metin, bildirim) {
  if (await copyText(metin, bildirim)) return true;
  const alan = el('textarea', { class: 'girdi mb-elle', readOnly: true, rows: '8', 'aria-label': 'Kopyalanacak metin', value: metin });
  openSheet({
    title: 'Metni elle kopyala',
    subtitle: 'Tarayıcı kopyalamaya izin vermedi. Metin seçili; basılı tutup Kopyala de.',
    body: alan, initialFocus: alan,
  });
  alan.select();
  alan.scrollTop = 0;
  return false;
}

/** Uzun adres dar alanda önce @ işaretinden bölünsün. */
export const epostaMetni = (e) => {
  const i = e.lastIndexOf('@');
  return i > 0 ? [e.slice(0, i), el('wbr'), e.slice(i)] : e;
};

/** Kişi formu alanları (önizleme satırı, elle ekleme ve kişi düzenleme). */
export function kisiAlanlari(k = {}, { kaynak = true } = {}) {
  return [
    { ad: 'adSoyad', etiket: 'Ad Soyad', deger: k.adSoyad, enCok: SINIR.adSoyad },
    { ad: 'eposta', etiket: 'E-posta', tur: 'email', deger: k.eposta, enCok: SINIR.eposta, dogrula: (v) => epostaSorunu(epostaDuzelt(v)) },
    { ad: 'gorev', etiket: 'Görev / Ünvan', deger: k.gorev, enCok: SINIR.gorev },
    kaynak && { ad: 'kaynak', etiket: 'Kaynak', tur: 'select', deger: k.kaynak, secenekler: [...KAYNAKLAR, 'Diğer'] },
    { ad: 'telefon', etiket: 'Telefon', tur: 'tel', deger: k.telefon, enCok: SINIR.telefon },
    {
      ad: 'linkedin', etiket: 'LinkedIn', tur: 'url', deger: k.linkedin, enCok: SINIR.linkedin,
      dogrula: (v) => (v === k.linkedin || linkedinDuzelt(v) ? '' : 'linkedin.com adresi gir.'),
    },
  ].filter(Boolean);
}

/** Form değerlerini düzeltir; kayıt kuralına uymuyorsa hatayı ilgili alana yazdırır. */
export function kisiDegerleri(d, eski = {}) {
  const k = { ...d, eposta: epostaDuzelt(d.eposta), linkedin: d.linkedin ? linkedinDuzelt(d.linkedin) || eski.linkedin || '' : '' };
  const sorun = kisiSorunu(k);
  if (sorun) throw new ApiError('VALIDATION', sorun, { alan: !k.eposta && !k.adSoyad ? 'adSoyad' : 'eposta' });
  return k;
}

export function kisileriTazele(sonuc) {
  if (sonuc && sonuc.sirket) setData('mailFinder.company', { sirketId: sonuc.sirket.sirketId }, { sirket: sonuc.sirket, kisiler: sonuc.kisiler });
  invalidate('mailFinder.company');
  invalidate('sponsors.list');
}

export const sirketYolu = (sirketId) => `sirket/${encodeURIComponent(sirketId)}`;

// ================= Ekran =================

const yeniDurum = () => ({
  adim: 1, sirket: null, roller: new Set(), serbest: '', istem: '', kopyalandi: false,
  satirlar: [], uyarilar: [], sayac: 0,
});

const tekilSirketler = (items) => {
  const gorulen = new Set();
  return items.filter((x) => !gorulen.has(x.sirketId) && gorulen.add(x.sirketId));
};

function kur(root, ctx, baslangic) {
  const durum = baslangic || yeniDurum();
  let kayitli = null; // seçili şirketin kayıtlı kişileri; null: henüz okunmadı
  let kayitHatasi = null;
  let izlemeyiBirak = null;
  let kaydediliyor = false;

  // ---------- Adım kabuğu ----------

  const adimlar = ADIMLAR.map(({ no, baslik }) => {
    const govdeId = uid('adim');
    const ozet = el('span', { class: 'mb-adim__ozet' });
    const dugme = el('button', {
      type: 'button', class: 'mb-adim__bas', 'aria-controls': govdeId, on: { click: () => adimAc(no) },
    }, el('span', { class: 'mb-adim__no', 'aria-hidden': 'true' }, String(no)),
    el('span', { class: 'mb-adim__metin' }, el('span', { class: 'mb-adim__baslik' }, baslik), ozet),
    icon('asagi'));
    const govde = el('div', { class: 'mb-adim__govde', id: govdeId });
    const kok = el('section', { class: 'mb-adim', 'aria-label': `${no}. adım: ${baslik}` }, el('h2', null, dugme), govde);
    return { no, dugme, ozet, govde, kok };
  });

  function kabukCiz() {
    const s = durum.sirket;
    const ozetler = [
      s ? `${s.firma}${s.yeni ? ' (yeni)' : ''}` : 'Listeden seç ya da yeni şirket gir',
      durum.kopyalandi ? 'Kopyalandı' : s ? 'Yapay zekana verilecek metin' : 'Önce şirketi seç',
      durum.satirlar.length ? `${durum.satirlar.length} kişi listede` : s ? 'Yapay zekanın yanıtını kişilere dönüştür' : 'Önce şirketi seç',
    ];
    for (const a of adimlar) {
      const acik = a.no === durum.adim;
      const tamam = (a.no === 1 && !!s) || (a.no === 2 && durum.kopyalandi);
      a.kok.classList.toggle('mb-adim--acik', acik);
      a.kok.classList.toggle('mb-adim--tamam', tamam);
      a.dugme.disabled = a.no > 1 && !s;
      a.dugme.setAttribute('aria-expanded', String(acik));
      a.ozet.textContent = ozetler[a.no - 1];
      a.govde.hidden = !acik;
    }
  }

  function adimAc(no, { odak = false } = {}) {
    if (no > 1 && !durum.sirket) return;
    durum.adim = no;
    kabukCiz();
    if (!odak) return;
    const a = adimlar[no - 1];
    a.dugme.focus({ preventScroll: true });
    a.kok.scrollIntoView({ block: 'start' });
  }

  // ---------- 1. Şirket ----------

  let aranan = '';
  let sinir = LISTE_SINIRI;
  let yeniForm = null;
  const listeKutu = el('div');
  const arama = searchBox({ yerTutucu: 'Şirket ara', onInput: (v) => { aranan = v; sinir = LISTE_SINIRI; bag.ciz(); } });
  const listeAlani = el('div', { class: 'yigin' }, arama.el, listeKutu);
  const yeniAlani = el('div', { class: 'mb-dar', hidden: true });
  const sekme = segment({
    etiket: 'Şirketi nasıl seçeceksin?', deger: 'liste',
    secenekler: [{ deger: 'liste', metin: 'Listeden seç' }, { deger: 'yeni', metin: 'Yeni şirket' }],
    onChange: (v) => sekmeAc(v),
  });

  function sirketSatiri(x) {
    const secili = durum.sirket && durum.sirket.sirketId === x.sirketId;
    return el('li', { class: ['mb-sirket', secili && 'mb-sirket--secili'] },
      el('button', { type: 'button', class: 'mb-sirket__sec', 'aria-current': secili ? 'true' : null, on: { click: () => sirketSec(x) } },
        el('span', { class: 'satir__baslik' }, x.firma),
        el('span', { class: 'satir__alt' }, [x.sektor, alanAdi(x.web)].filter(Boolean).join(' · '))),
      el('a', { class: 'mb-sirket__sayfa', href: `#/${sirketYolu(x.sirketId)}`, 'aria-label': `${x.firma} şirket sayfası, ${x.kisiSayisi || 0} kişi` },
        icon('kisiler'), el('span', { class: 'sayi' }, `${x.kisiSayisi || 0} kişi`), icon('ileri')));
  }

  const bag = bindQuery(listeKutu, {
    action: 'sponsors.list', signal: ctx.signal,
    render: ({ items }) => {
      queueMicrotask(sorguIsle); // ?sirket=<id> ilk veri gelince seçilir
      const tekil = tekilSirketler(items);
      if (!tekil.length) {
        return emptyState({ ikon: 'sirket', baslik: 'Henüz kayıtlı şirket yok', metin: 'İlk şirketi adı ve web sitesiyle ekle.',
          eylem: button({ metin: 'Yeni şirket gir', ikon: 'arti', onClick: () => sekmeAc('yeni') }) });
      }
      const a = normMetin(aranan);
      const uyan = a ? tekil.filter((x) => normMetin(`${x.firma} ${x.sektor} ${x.web}`).includes(a)) : tekil;
      if (!uyan.length) {
        return emptyState({ ikon: 'ara', baslik: 'Bu adla kayıtlı şirket yok', metin: `"${aranan}" için yeni şirket girebilirsin.`,
          eylem: button({ metin: 'Yeni şirket gir', ikon: 'arti', onClick: () => sekmeAc('yeni', aranan) }) });
      }
      return [
        el('ul', { class: 'liste', 'aria-label': 'Kayıtlı şirketler' }, uyan.slice(0, sinir).map(sirketSatiri)),
        uyan.length > sinir && button({
          metin: `${uyan.length - sinir} şirket daha göster`, blok: true, sinif: 'mb-daha', onClick: () => { sinir += 50; bag.ciz(); },
        }),
      ];
    },
  });

  const sirketler = () => tekilSirketler((peek('sponsors.list') || { items: [] }).items);
  /** Sunucuyla aynı mükerrer kuralı (SOZLESME 3.4): önce ad, sonra alan adı. */
  function eslesen(ad, web) {
    const id = sirketIdUret(ad);
    const w = alanAdi(web);
    const l = sirketler();
    return (id && l.find((x) => x.sirketId === id)) || (w && l.find((x) => alanAdi(x.web) === w)) || null;
  }

  async function yeniFormKur(ad) {
    if (yeniForm) { if (ad) { yeniForm.setValues({ firma: ad }); oneri(); } return; }
    let sektorler = VARSAYILAN_SECENEKLER.sponsor.sektor;
    try { sektorler = (await ctx.bootstrap()).secenekler.sponsor.sektor; } catch { /* varsayılan liste yeterli */ }
    if (yeniForm || ctx.signal.aborted) return;
    const eski = durum.sirket && durum.sirket.yeni ? durum.sirket : {};
    const oneriKutu = el('div', { role: 'status' });
    yeniForm = createForm([
      { ad: 'firma', etiket: 'Şirket adı', zorunlu: true, enAz: 2, enCok: 160, deger: ad || eski.firma, yerTutucu: 'Anka Çelik A.Ş.', onChange: () => oneri() },
      { ad: 'web', etiket: 'Web sitesi', tur: 'url', enCok: 300, deger: eski.web, yerTutucu: 'https://firma.com', onChange: () => oneri(),
        ipucu: 'Yapay zekanın doğru şirketi bulmasını kolaylaştırır.' },
      { ad: 'sektor', etiket: 'Sektör', tur: 'select', deger: eski.sektor, secenekler: sektorler },
      oneriKutu,
    ], {
      onSubmit: () => {
        if (!yeniForm.validate()) return;
        const d = yeniForm.values();
        if (oneri()) { oneriKutu.querySelector('button').focus(); return; }
        sirketSec({ yeni: true, sirketId: '', firma: d.firma, web: d.web, sektor: d.sektor });
      },
    });
    oneri = () => {
      const d = yeniForm.values();
      const x = eslesen(d.firma, d.web);
      mount(oneriKutu, x && notice(el('div', { class: 'yigin yigin--dar' },
        el('p', null, el('b', null, x.firma), ' zaten kayıtlı; ikinci kez eklenmez.'),
        button({ metin: 'Kayıtlı şirketi kullan', ikon: 'tamam', onClick: () => sirketSec(x) })), 'warn'));
      return x;
    };
    mount(yeniAlani, el('div', { class: 'yigin' }, yeniForm.el,
      el('div', { class: 'sira' }, button({ metin: 'Devam et', tur: 'ana', type: 'submit', form: yeniForm.el.id }))));
    oneri();
  }
  let oneri = () => null;

  function sekmeAc(v, ad = '') {
    sekme.set(v);
    listeAlani.hidden = v !== 'liste';
    yeniAlani.hidden = v !== 'yeni';
    if (v === 'yeni') yeniFormKur(ad);
  }

  function adresiEsitle() {
    const id = durum.sirket && !durum.sirket.yeni ? durum.sirket.sirketId : '';
    if ((ctx.query.sirket || '') !== id) ctx.navigate('mail-bulucu', { replace: true, query: id ? { sirket: id } : {} });
  }

  async function sirketSec(x, { sor = true } = {}) {
    const onceki = durum.sirket;
    const ayni = onceki && onceki.sirketId === x.sirketId && onceki.firma === x.firma;
    if (!ayni && sor && durum.satirlar.length) {
      const tamam = await confirm({
        title: 'Şirket değişsin mi?',
        message: `Listedeki ${durum.satirlar.length} kişi ${x.firma} şirketine kaydedilecek. Kişiler başka şirkete aitse önce listeyi temizle.`,
        ok: 'Şirketi değiştir',
      });
      if (ctx.signal.aborted) return;
      if (!tamam) { adresiEsitle(); return; }
    }
    durum.sirket = { sirketId: x.sirketId, firma: x.firma, web: x.web || '', sektor: x.sektor || '', yeni: !!x.yeni };
    if (!ayni) { durum.istem = ''; durum.kopyalandi = false; }
    adresiEsitle();
    kayitlilariIzle();
    bag.ciz();
    istemCiz();
    listeCiz();
    adimAc(durum.satirlar.length ? 3 : 2, { odak: true });
  }

  function kayitlilariIzle() {
    if (izlemeyiBirak) izlemeyiBirak();
    izlemeyiBirak = null;
    kayitHatasi = null;
    const s = durum.sirket;
    kayitli = !s || s.yeni ? [] : null;
    if (!s || s.yeni) return;
    const veri = { sirketId: s.sirketId };
    const hazir = peek('mailFinder.company', veri);
    if (hazir) kayitli = hazir.kisiler;
    izlemeyiBirak = subscribe('mailFinder.company', veri,
      (v) => { kayitli = v.kisiler; kayitHatasi = null; listeCiz(); },
      (err) => { if (!kayitli) { kayitHatasi = err; listeCiz(); } });
    query('mailFinder.company', veri).catch(() => {});
  }

  // ---------- 2. İstem ----------

  const rolDugmeleri = HAZIR_ROLLER.map((r) => el('button', {
    type: 'button', class: 'chip', 'aria-pressed': String(durum.roller.has(r)),
    on: { click: (e) => {
      if (!durum.roller.delete(r)) durum.roller.add(r);
      e.currentTarget.setAttribute('aria-pressed', String(durum.roller.has(r)));
      istemEskidi();
    } },
  }, r));
  const serbestAlan = field({
    ad: 'serbest', etiket: 'Başka roller', deger: durum.serbest, enCok: 300, yerTutucu: 'Ör. İhracat müdürü, Kalite sorumlusu',
    ipucu: 'Virgülle ayır.', onChange: (v) => { durum.serbest = v; istemEskidi(); },
  });
  const istemAlani = el('textarea', { class: 'girdi mb-istem', readOnly: true, rows: '10', 'aria-label': 'Yapay zeka istemi' });
  const istemKutu = el('details', { class: 'mb-ayrinti' }, el('summary', null, 'İstemi göster'), istemAlani);
  const istemUyari = el('div', { role: 'status' });
  const kopyalaBtn = button({ metin: 'AI İstemini Oluştur ve Kopyala', ikon: 'yapay', tur: 'ana', buyuk: true, sinif: 'mb-anadugme', onClick: () => busy(kopyalaBtn, istemKopyala) });

  const istemYap = () => istemOlustur({
    sirket: durum.sirket.firma, web: durum.sirket.web, roller: [...durum.roller, ...durum.serbest.split(/[,;\n]/)],
  });
  function istemCiz() {
    if (!durum.sirket) return;
    durum.istem = istemYap();
    istemAlani.value = durum.istem;
  }
  function istemEskidi() {
    durum.kopyalandi = false;
    mount(istemUyari);
    istemCiz();
    kabukCiz();
  }

  async function istemKopyala() {
    istemCiz();
    const tamam = await copyText(durum.istem, 'İstem kopyalandı. Yapay zekana yapıştır.');
    if (ctx.signal.aborted) return;
    durum.kopyalandi = tamam;
    if (tamam) {
      mount(istemUyari);
      adimAc(3, { odak: true });
      return;
    }
    kabukCiz();
    istemKutu.open = true;
    mount(istemUyari, notice('Tarayıcı kopyalamaya izin vermedi. Aşağıdaki metin seçili; basılı tutup Kopyala de.', 'warn'));
    istemAlani.focus();
    istemAlani.select();
    istemAlani.scrollTop = 0;
  }

  // ---------- 3. Yapıştır ----------

  let panoHtml = '';
  const yapistirId = uid('yapistir');
  const yapistirAlan = el('textarea', {
    id: yapistirId, class: 'girdi mb-yapistir__alan', rows: '7', spellcheck: 'false', autocomplete: 'off', placeholder: '<table> … </table>',
    on: {
      paste: (e) => {
        panoHtml = e.clipboardData ? e.clipboardData.getData('text/html') : '';
        setTimeout(() => cikar(), 0); // önce metin alana yerleşsin
      },
      input: () => mount(sonucKutu),
    },
  });
  const sonucKutu = el('div', { role: 'status' });
  const panoBtn = navigator.clipboard && navigator.clipboard.readText && button({
    metin: 'Panodan yapıştır', ikon: 'yapistir', tur: 'ana', onClick: () => busy(panoBtn, panodan),
  });
  const cikarBtn = button({ metin: 'Kişileri çıkar', ikon: 'kisiler', tur: panoBtn ? undefined : 'ana', onClick: () => { panoHtml = ''; cikar(); } });
  const kapatBtn = button({ metin: 'Vazgeç', tur: 'sade', onClick: () => yapistirGoster(false) });
  const yapistirKutu = el('div', { class: 'yigin' },
    el('p', { class: 'kum' }, 'İstemi Clay, Lusha ve Apollo bağlı yapay zekana gönder. Verdiği yanıtın tamamını buraya yapıştır; tablo, liste ya da düz metin olabilir.'),
    el('div', { class: 'alan' }, el('label', { class: 'alan__etiket', for: yapistirId }, 'Yapay zekanın yanıtı'), yapistirAlan),
    sonucKutu,
    el('div', { class: 'sira mb-dugmeler' }, panoBtn, cikarBtn, kapatBtn));
  const listeKok = el('div', { class: 'yigin mb-onizleme' });

  function yapistirGoster(acik) {
    yapistirKutu.hidden = !acik && durum.satirlar.length > 0;
    kapatBtn.hidden = !durum.satirlar.length;
    if (acik) yapistirAlan.focus();
    listeCiz();
  }

  async function panodan() {
    try {
      const metin = await navigator.clipboard.readText();
      if (!metin.trim()) { toast('Pano boş. Önce yapay zekanın yanıtını kopyala.', { tur: 'warn' }); return; }
      panoHtml = '';
      yapistirAlan.value = metin;
      cikar();
    } catch {
      yapistirAlan.focus();
      toast('Tarayıcı panoyu okumaya izin vermedi. Kutuya basılı tutup Yapıştır de.', { tur: 'warn' });
    }
  }

  const ayni = (a, b) => (a.eposta || b.eposta ? a.eposta === b.eposta : !!a.adSoyad && normMetin(a.adSoyad) === normMetin(b.adSoyad));

  function cikar() {
    const ham = yapistirAlan.value;
    if (!ham.trim()) { mount(sonucKutu, notice('Önce yapay zekanın yanıtını kutuya yapıştır.', 'warn')); yapistirAlan.focus(); return; }
    let sonuc = ayristir(ham);
    // Ekrandaki tablodan kopyalanan metinde gizli bağlantılar kaybolur; panodaki HTML'i de dene.
    if (panoHtml) {
      const h = ayristir(panoHtml);
      const posta = (x) => x.kisiler.filter((k) => k.eposta).length;
      if (h.kisiler.length && h.kisiler.length >= sonuc.kisiler.length && posta(h) >= posta(sonuc)) sonuc = h;
    }
    panoHtml = '';
    if (!sonuc.kisiler.length) {
      const istemMi = durum.istem && ham.includes(durum.istem.slice(0, 80));
      mount(sonucKutu, notice(el('div', { class: 'yigin yigin--dar' },
        el('p', null, el('b', null, istemMi ? 'Bu, kopyaladığın istem.' : 'Kişi bulunamadı.')),
        istemMi ? el('p', null, 'İstemi yapay zekana gönder, onun verdiği yanıtı buraya yapıştır.')
          : sonuc.uyarilar.length ? sonuc.uyarilar.map((u) => el('p', null, u))
            : el('p', null, 'Metinde e-posta ya da kişi tablosu yok. Yanıtın tamamını kopyaladığından emin ol.')), 'warn'));
      return;
    }
    const eklenen = sonuc.kisiler.filter((k) => !durum.satirlar.some((s) => ayni(s.k, k)));
    const zatenVar = sonuc.kisiler.length - eklenen.length;
    const ilk = !durum.satirlar.length;
    for (const { neden, supheli, ...k } of eklenen) durum.satirlar.push({ no: ++durum.sayac, k, supheli, secim: null, sunucu: '' });
    durum.uyarilar = sonuc.uyarilar;
    yapistirAlan.value = '';
    mount(sonucKutu);
    kabukCiz();
    yapistirGoster(false);
    toast(`${eklenen.length} kişi ${ilk ? 'bulundu' : 'listeye eklendi'}${zatenVar ? `, ${zatenVar} kişi zaten listedeydi` : ''}.`, { tur: eklenen.length ? 'ok' : 'info' });
  }

  // ---------- Önizleme ----------

  function denetle() {
    const epostalar = new Set((kayitli || []).map((k) => k.eposta.toLowerCase()).filter(Boolean));
    const adlar = new Set((kayitli || []).map((k) => normMetin(k.adSoyad)).filter(Boolean));
    const gorulenE = new Set();
    const gorulenA = new Set();
    return durum.satirlar.map((s) => {
      const e = s.k.eposta;
      const a = normMetin(s.k.adSoyad);
      const neden = s.sunucu || kisiSorunu(s.k);
      const zaten = e ? epostalar.has(e) : adlar.has(a);
      const yinelenen = e ? gorulenE.has(e) : !!a && gorulenA.has(a);
      if (e) gorulenE.add(e);
      if (a) gorulenA.add(a);
      const yeni = !neden && !zaten && !yinelenen;
      return { s, neden, zaten, yinelenen, yeni, secili: !neden && (s.secim === null ? yeni && !s.supheli : s.secim) };
    });
  }

  function onizlemeSatiri(r) {
    const { s } = r;
    const ad = s.k.adSoyad || s.k.eposta || 'Adsız satır';
    const kutu = el('input', {
      type: 'checkbox', checked: r.secili, disabled: !!r.neden, 'aria-label': `${ad} seç`, dataset: { odak: `sec-${s.no}` },
      on: { change: (e) => { s.secim = e.target.checked; listeCiz(); } },
    });
    return el('li', { class: ['mb-satir', r.neden && 'mb-satir--hatali', !r.secili && 'mb-satir--disarida'] },
      el('label', { class: 'mb-satir__sec' }, kutu),
      el('div', { class: 'mb-satir__ad' },
        el('b', null, s.k.adSoyad || el('span', { class: 'soluk' }, 'Ad yok')),
        r.neden ? badge('Düzeltilmeli', 'danger', 'hata') : null,
        r.zaten && badge('Zaten kayıtlı', 'warn', 'kisi'),
        r.yinelenen && badge('Yinelenen', 'warn', 'kopyala'),
        s.supheli && !r.neden && badge('Tahmini olabilir', 'warn', 'uyari')),
      el('div', { class: 'mb-satir__eposta' }, s.k.eposta ? epostaMetni(s.k.eposta) : el('span', { class: 'soluk' }, 'E-posta yok')),
      el('div', { class: 'mb-satir__gorev' }, s.k.gorev || el('span', { class: 'soluk' }, 'Görev yok')),
      el('div', { class: 'mb-satir__kaynak' }, s.k.kaynak || el('span', { class: 'soluk' }, 'Kaynak yok')),
      r.neden && el('p', { class: 'mb-satir__neden' }, r.neden),
      el('div', { class: 'mb-satir__islem' },
        odakli(button({ tur: 'ikon', ikon: 'duzenle', etiket: `${ad} düzenle`, onClick: () => satirDuzenle(s, r.neden) }), `duzenle-${s.no}`),
        odakli(button({ tur: 'ikon', ikon: 'sil', etiket: `${ad} listeden çıkar`, onClick: () => satirSil(s) }), `sil-${s.no}`)));
  }
  const odakli = (dugum, ad) => { dugum.dataset.odak = ad; return dugum; };

  const kayitUyari = el('div', { role: 'alert' });
  const kaydetBtn = button({ metin: '', ikon: 'yukle', tur: 'ana', sinif: 'mb-kaydet__dugme', onClick: () => busy(kaydetBtn, kaydet) });
  const kaydetOzet = el('p', { class: 'mb-kaydet__ozet', role: 'status' });
  const kaydetCubugu = el('div', { class: 'mb-kaydet' }, kaydetOzet, kaydetBtn);

  function listeCiz() {
    if (!durum.satirlar.length) {
      mount(listeKok);
      yapistirKutu.hidden = false;
      kapatBtn.hidden = true;
      return;
    }
    const etkin = document.activeElement;
    const odak = listeKok.contains(etkin) ? etkin.dataset.odak : '';
    const r = denetle();
    const yeniler = r.filter((x) => x.yeni && !x.s.supheli);
    const secili = r.filter((x) => x.secili);
    const hepsi = el('input', {
      type: 'checkbox', checked: yeniler.length > 0 && yeniler.every((x) => x.secili), disabled: !yeniler.length, dataset: { odak: 'hepsi' },
      on: { change: (e) => { for (const x of yeniler) x.s.secim = e.target.checked; if (!e.target.checked) r.forEach((x) => { x.s.secim = false; }); listeCiz(); } },
    });
    hepsi.indeterminate = !hepsi.checked && secili.length > 0;

    const say = (f) => r.filter(f).length;
    const hatali = say((x) => x.neden);
    const zaten = say((x) => !x.neden && (x.zaten || x.yinelenen));
    const supheli = say((x) => x.yeni && x.s.supheli);
    mount(listeKok,
      durum.uyarilar.length > 0 && notice(durum.uyarilar.length === 1 ? durum.uyarilar[0] : el('ul', { class: 'yigin yigin--dar' }, durum.uyarilar.map((u) => el('li', null, u))), 'info'),
      kayitHatasi && notice(el('div', { class: 'yigin yigin--dar' },
        el('p', null, `Kayıtlı kişiler okunamadı, bu yüzden "Zaten kayıtlı" işareti eksik olabilir. ${hataMesaji(kayitHatasi)}`),
        button({ metin: 'Tekrar dene', ikon: 'yenile', onClick: () => { kayitlilariIzle(); listeCiz(); } })), 'warn'),
      el('div', { class: 'mb-araclar' },
        el('label', { class: 'onay' }, hepsi, el('span', null, 'Hepsini seç ', el('span', { class: 'soluk sayi' }, `(${yeniler.length} yeni)`))),
        el('div', { class: 'mb-araclar__dugme' },
          button({ metin: 'Yanıt ekle', ikon: 'yapistir', tur: 'sade', onClick: () => yapistirGoster(true) }),
          button({ metin: 'Elle ekle', ikon: 'arti', tur: 'sade', onClick: elleEkle }),
          button({ metin: 'Temizle', ikon: 'sil', tur: 'sade', onClick: temizle }))),
      el('div', { class: 'mb-tablo' },
        el('div', { class: 'mb-tablo__bas', 'aria-hidden': 'true' }, ['', 'Ad Soyad', 'E-posta', 'Görev / Ünvan', 'Kaynak', ''].map((b) => el('span', null, b))),
        el('ul', { 'aria-label': 'Bulunan kişiler' }, r.map(onizlemeSatiri))),
      kayitUyari, kaydetCubugu);

    kaydetBtn.lastElementChild.textContent = `Şirket Sayfasına Kaydet (${secili.length})`;
    kaydetBtn.disabled = !secili.length || secili.length > EN_COK_KISI;
    kaydetOzet.textContent = [
      `${secili.length} kişi seçili`,
      hatali && `${hatali} satır düzeltilmeli, kaydedilmez`,
      zaten && `${zaten} kişi zaten var`,
      supheli && `${supheli} adres tahmini olabilir, kontrol edip seç`,
      secili.length > EN_COK_KISI && `Tek seferde en çok ${EN_COK_KISI} kişi kaydedilir`,
      !kayitli && !kayitHatasi && 'kayıtlı kişiler denetleniyor',
    ].filter(Boolean).join(' · ');
    if (odak && !document.querySelector('.katman')) {
      const h = listeKok.querySelector(`[data-odak="${odak}"]`);
      if (h) h.focus({ preventScroll: true });
    }
  }

  async function satirDuzenle(s, neden) {
    const d = await formSheet({
      title: 'Kişiyi düzenle', subtitle: neden || durum.sirket.firma, submitText: 'Tamam', alanlar: kisiAlanlari(s.k),
      submit: async (v) => kisiDegerleri(v, s.k),
    });
    if (!d || ctx.signal.aborted) return;
    const epostaDegisti = d.eposta !== s.k.eposta;
    Object.assign(s, { k: d, sunucu: '', supheli: s.supheli && !epostaDegisti, secim: neden || epostaDegisti ? null : s.secim });
    listeCiz();
  }

  async function elleEkle() {
    const d = await formSheet({
      title: 'Listeye kişi ekle', subtitle: durum.sirket.firma, submitText: 'Listeye ekle', alanlar: kisiAlanlari(),
      submit: async (v) => {
        const k = kisiDegerleri(v);
        if (durum.satirlar.some((s) => ayni(s.k, k))) throw new ApiError('VALIDATION', 'Bu kişi zaten listede.', { alan: k.eposta ? 'eposta' : 'adSoyad' });
        return k;
      },
    });
    if (!d || ctx.signal.aborted) return;
    durum.satirlar.push({ no: ++durum.sayac, k: d, supheli: false, secim: null, sunucu: '' });
    kabukCiz();
    listeCiz();
  }

  function satirSil(s) {
    const i = durum.satirlar.indexOf(s);
    if (i < 0) return;
    durum.satirlar.splice(i, 1);
    kabukCiz();
    listeCiz();
    toast(`${s.k.adSoyad || s.k.eposta || 'Satır'} listeden çıkarıldı.`, {
      tur: 'info', eylem: { metin: 'Geri al', fn: () => { durum.satirlar.splice(Math.min(i, durum.satirlar.length), 0, s); kabukCiz(); yapistirGoster(false); } },
    });
  }

  async function temizle() {
    const n = durum.satirlar.length;
    if (!await confirm({ title: 'Liste temizlensin mi?', message: `${n} kişi listeden çıkarılacak. Şirket sayfasında kayıtlı kişiler etkilenmez.`, ok: 'Temizle', danger: true })) return;
    if (ctx.signal.aborted) return;
    durum.satirlar.length = 0;
    durum.uyarilar = [];
    kabukCiz();
    listeCiz();
    yapistirAlan.focus();
  }

  // ---------- Kaydet ----------

  let istek = { icerik: '', id: '' };

  async function kaydet() {
    if (kaydediliyor) return;
    const secili = denetle().filter((r) => r.secili).map((r) => r.s);
    if (!secili.length) return;
    const s = durum.sirket;
    const govde = {
      ...(s.yeni ? { firma: s.firma, web: s.web, ...(s.sektor ? { sektor: s.sektor } : {}) } : { sirketId: s.sirketId }),
      kisiler: secili.map((x) => ({ ...x.k })),
    };
    // Aynı içerik yeniden gönderilirse sunucu ikinci kez kaydetmez.
    const icerik = JSON.stringify(govde);
    if (icerik !== istek.icerik) istek = { icerik, id: yeniIstekId() };
    mount(kayitUyari);
    kaydediliyor = true;
    try {
      const sonuc = await api('mailFinder.save', { ...govde, istekId: istek.id });
      kaydedildi(sonuc, secili);
    } catch (err) {
      if (err.code === 'AUTH_REQUIRED') return;
      kayitHata(err, secili);
    } finally { kaydediliyor = false; }
  }

  function kaydedildi(sonuc, gonderilen) {
    const atlanan = sonuc.atlanan || [];
    const parca = [
      sonuc.eklenen ? `${sonuc.eklenen} kişi kaydedildi` : 'Yeni kişi eklenmedi',
      atlanan.length && `${atlanan.length} kişi zaten kayıtlıydı${atlanan.length <= 2 ? ` (${atlanan.map((a) => a.eposta || a.adSoyad).join(', ')})` : ''}`,
    ];
    // Gönderilmeyenlerden kayıtlı ve yinelenenler düşer; düzeltilecek ve seçilmemiş satırlar listede kalır.
    const kalan = denetle().filter((r) => !gonderilen.includes(r.s) && !r.zaten && !r.yinelenen).map((r) => r.s);
    durum.satirlar.splice(0, durum.satirlar.length, ...kalan);
    durum.uyarilar = [];
    if (kalan.length) parca.push(`${kalan.length} satır Mail Bulucu listesinde bekliyor`);
    const { sirketId, firma } = sonuc.sirket;
    durum.sirket = { ...durum.sirket, sirketId, firma, yeni: false };
    if (!kalan.length) taslak = null;
    kisileriTazele(sonuc);
    toast(`${parca.filter(Boolean).join(', ')}.${sonuc.yeniSirket ? ` ${firma} sponsor listesine eklendi.` : ''}`, {
      tur: sonuc.eklenen ? 'ok' : 'warn', sure: atlanan.length || kalan.length || sonuc.yeniSirket ? 8000 : undefined,
    });
    if (!ctx.signal.aborted) ctx.navigate(sirketYolu(sirketId));
  }

  function kayitHata(err, gonderilen) {
    if (ctx.signal.aborted) { toast(`Kişiler kaydedilemedi, liste Mail Bulucu'da duruyor. ${hataMesaji(err)}`, { tur: 'danger' }); return; }
    // Sunucudaki sıra yalnızca gönderilenlere göredir: kisiler[3] = seçili dördüncü satır.
    const m = /^kisiler\[(\d+)\]/.exec(err.alan || '');
    const satir = m && gonderilen[Number(m[1])];
    if (satir && durum.satirlar.includes(satir)) {
      satir.sunucu = err.message.replace(/^\d+\.\s*(?:kişi|satır):\s*/i, '');
      listeCiz();
      const dugme = listeKok.querySelector(`[data-odak="duzenle-${satir.no}"]`);
      mount(kayitUyari, notice(`Hiçbir kişi kaydedilmedi. ${satir.k.adSoyad || satir.k.eposta} satırını düzelt ya da onsuz yeniden kaydet: ${satir.sunucu}`, 'danger'));
      dugme.closest('li').scrollIntoView({ block: 'center' });
      dugme.focus({ preventScroll: true });
      return;
    }
    mount(kayitUyari, notice(`Kaydedilemedi, listen duruyor. ${hataMesaji(err)}`, 'danger'));
    kayitUyari.scrollIntoView({ block: 'nearest' });
  }

  // ---------- Kurulum ----------

  let islenenSorgu = null;
  function sorguIsle() {
    const id = ctx.query.sirket || '';
    if (id === islenenSorgu || ctx.signal.aborted) return;
    if (!id || (durum.sirket && durum.sirket.sirketId === id)) { islenenSorgu = id; return; }
    if (!peek('sponsors.list')) return; // liste gelince yeniden denenir
    islenenSorgu = id;
    const x = sirketler().find((s) => s.sirketId === id);
    if (x) sirketSec(x);
    else {
      toast('Bağlantıdaki şirket listede yok. Listeden seç ya da yeni gir.', { tur: 'warn' });
      adresiEsitle();
    }
  }

  mount(adimlar[0].govde, el('div', { class: 'yigin' }, el('div', { class: 'mb-sekme' }, sekme.el), listeAlani, yeniAlani));
  mount(adimlar[1].govde, el('div', { class: 'yigin mb-dar' },
    el('div', { class: 'alan' },
      el('span', { class: 'alan__etiket' }, 'Aranacak roller', el('small', null, ' (isteğe bağlı)')),
      el('div', { class: 'chipler', role: 'group', 'aria-label': 'Aranacak roller' }, rolDugmeleri)),
    serbestAlan.el, kopyalaBtn, istemUyari, istemKutu,
    el('div', null, button({ metin: 'Yanıtım hazır, yapıştırmaya geç', tur: 'sade', onClick: () => adimAc(3, { odak: true }) }))));
  mount(adimlar[2].govde, el('div', { class: 'yigin' }, yapistirKutu, listeKok));

  root.append(
    pageHead({ baslik: 'Mail Bulucu', aciklama: 'Sponsor adayı şirketlerde doğru kişileri kendi yapay zekanla bul, şirket sayfasına kaydet.' }),
    el('div', { class: 'mb' }, adimlar.map((a) => a.kok)));

  if (durum.sirket) kayitlilariIzle();
  istemCiz();
  kabukCiz();
  yapistirKutu.hidden = durum.satirlar.length > 0;
  listeCiz();
  // Bekleyen listeye dönüldüyse adres listenin şirketine çekilir, adresteki şirket seçilmez.
  if (durum.sirket) { islenenSorgu = ctx.query.sirket || ''; adresiEsitle(); } else sorguIsle();

  return {
    durum,
    sorguIsle: () => { islenenSorgu = null; sorguIsle(); },
    birak() { if (izlemeyiBirak) izlemeyiBirak(); },
  };
}

export default {
  title: 'Mail Bulucu',
  async render(root, ctx) {
    let baslangic = taslak && taslak.nickname === ctx.user.nickname ? taslak.durum : null;
    const istenen = ctx.query.sirket;
    if (baslangic && istenen && istenen !== baslangic.sirket.sirketId) {
      const yeni = await confirm({
        title: 'Kaydedilmemiş liste var',
        message: `${baslangic.sirket.firma} için kaydedilmemiş ${baslangic.satirlar.length} kişi duruyor. Yeni listeye başlarsan silinir.`,
        ok: 'Yeni liste başlat', cancel: 'Listeye dön', danger: true,
      });
      if (ctx.signal.aborted) return undefined;
      if (yeni) baslangic = taslak = null;
    }
    const bu = ekran = kur(root, ctx, baslangic);
    return () => {
      bu.birak();
      taslak = bu.durum.satirlar.length ? { nickname: ctx.user.nickname, durum: bu.durum } : null;
      if (ekran === bu) ekran = null;
    };
  },
  onQuery() {
    if (ekran) ekran.sorguIsle();
  },
};
