/** Ortak arayüz parçaları. İmzalar docs/SOZLESME.md bölüm 4.10'dadır. */
import { clear, el, icon, mount, safeUrl, uid } from './dom.js';
import { ApiError, hataMesaji, yeniIstekId } from './api.js';
import { fromInput, toInput, teslimDurumu } from './dates.js';
import { invalidate, peek, query, subscribe } from './store.js';

// ================= Butonlar =================

export function button({ metin, ikon, tur, onClick, href, blok, buyuk, etiket, type = 'button', disabled, form, sinif, odak }) {
  if (tur === 'ikon' && !etiket) throw new Error('İkon butonunda etiket zorunlu');
  const url = href ? safeUrl(href) : '';
  const dis = url && !url.startsWith('#');
  const props = {
    class: ['btn', tur && `btn--${tur}`, blok && 'btn--blok', buyuk && 'btn--buyuk', sinif],
    'aria-label': etiket, title: tur === 'ikon' ? etiket : null,
    on: { click: onClick }, dataset: odak ? { odak } : null,
  };
  const icerik = [ikon && icon(ikon), tur !== 'ikon' && metin != null && el('span', null, metin)];
  return href
    ? el('a', { ...props, href: url, target: dis ? '_blank' : null }, icerik)
    : el('button', { ...props, type, disabled: !!disabled, form }, icerik);
}

/** fn sürerken butonu meşgul gösterir; ikinci dokunuşu yok sayar. */
export async function busy(btn, fn) {
  if (btn.getAttribute('aria-busy') === 'true') return undefined;
  btn.setAttribute('aria-busy', 'true');
  try { return await fn(); } finally { btn.removeAttribute('aria-busy'); }
}

export function extLink(url, metin, { class: sinif } = {}) {
  const guvenli = safeUrl(url);
  if (!guvenli) return document.createTextNode(String(metin == null ? '' : metin));
  return el('a', { href: guvenli, target: '_blank', class: sinif }, metin);
}

// ================= Toast =================

const TOAST_IKON = { ok: 'tamamDaire', info: 'bilgi', warn: 'uyari', danger: 'hata' };

const toastKapat = new WeakMap(); // yer açmak için kaldırılan bildirim de odağı ve sayacını bırakır

export function toast(mesaj, { tur = 'ok', sure, eylem, sayac = false } = {}) {
  const alan = document.getElementById('toastlar');
  // Geri alma süresi sayan bildirim, yenisi geldi diye kapanmaz.
  while (alan.children.length >= 3) {
    const eski = [...alan.children].find((t) => !t.classList.contains('toast--sayac'));
    if (!eski) break;
    toastKapat.get(eski)();
  }
  const kapat = () => {
    clearTimeout(zaman);
    const odakta = kutu.contains(document.activeElement);
    kutu.remove();
    if (odakta && yigin.length) yigin[yigin.length - 1].sheet.el.focus({ preventScroll: true });
  };
  const kutu = el('div', { class: ['toast', `toast--${tur}`, sayac && 'toast--sayac'], style: sayac ? { '--sure': `${sure}ms` } : null, role: tur === 'danger' ? 'alert' : 'status' },
    icon(TOAST_IKON[tur] || 'bilgi'),
    el('span', { class: 'esne' }, mesaj),
    eylem && button({ metin: eylem.metin, tur: 'sade', onClick: () => { kapat(); eylem.fn(); } }),
    button({ tur: 'ikon', ikon: 'kapat', etiket: 'Bildirimi kapat', onClick: kapat }));
  const bekle = sure === undefined ? (tur === 'danger' || eylem ? 8000 : 4000) : sure;
  const zaman = bekle ? setTimeout(kapat, bekle) : 0;
  // Pencere açıkken sayfanın kalanı kapalıdır: Tab bildirimden pencereye geri döner.
  kutu.addEventListener('keydown', (e) => {
    const ust = yigin[yigin.length - 1];
    if (!ust) return;
    if (e.key === 'Escape') { e.preventDefault(); ust.sheet.close(); return; }
    const dugmeler = [...kutu.querySelectorAll('button')];
    if (e.key !== 'Tab' || document.activeElement !== dugmeler[e.shiftKey ? 0 : dugmeler.length - 1]) return;
    e.preventDefault();
    ust.sheet.el.focus({ preventScroll: true });
  });
  toastKapat.set(kutu, kapat);
  alan.append(kutu);
  return kapat;
}

// ================= Bottom Sheet / Modal =================

const yigin = [];
let gecmis = Promise.resolve(); // geçmiş işlemleri sırayla yapılır, yarışmaz
let beklenenPop = null;

const sirala = (is) => { gecmis = gecmis.then(is, is); return gecmis; };
const geriGit = (adim) => new Promise((bitti) => {
  const son = () => { clearTimeout(zaman); beklenenPop = null; bitti(); };
  const zaman = setTimeout(son, 600);
  beklenenPop = son;
  history.go(-adim);
});
const derinlik = () => (history.state && history.state.rpSheet) || 0;

function erisimiGuncelle() {
  const kabuk = document.getElementById('kabuk');
  kabuk.inert = yigin.length > 0;
  yigin.forEach((s, i) => { s.katman.inert = i < yigin.length - 1; });
  document.documentElement.classList.toggle('kilitli', yigin.length > 0);
}

/** Pencere açmadan düzenlenen ekranın kaydedilmemiş değişikliği: { kirliMi(), birak(), kayit() → sürmekte olan kayıt (Promise<boolean>) ya da null }. */
let ekranTaslagi = null;
export function ekranTaslagiBagla(t, signal) {
  ekranTaslagi = t;
  signal.addEventListener('abort', () => { if (ekranTaslagi === t) ekranTaslagi = null; }, { once: true });
}
export const ekranKirli = () => !!ekranTaslagi && ekranTaslagi.kirliMi();
export const ekranTaslagiBirak = () => { if (ekranTaslagi) ekranTaslagi.birak(); };
/** Router ekrandan çıkmadan önce sorar. Kayıt sürüyorsa bitmesi beklenir; başarısız olursa çıkılmaz, yazılanlar durur. */
export async function ekrandanCikilsinMi() {
  const kayit = ekranTaslagi && ekranTaslagi.kayit();
  const cik = await confirm(kayit
    ? { title: 'Kayıt sürüyor', message: 'Çıkarsan kayıt bitince ekrandan ayrılırsın. Kayıt başarısız olursa burada kalırsın, yazdıkların durur.', ok: 'Çık', cancel: 'Geri dön' }
    : { title: 'Değişiklikler silinsin mi?', message: 'Yazdıkların kaydedilmedi. Çıkarsan kaybolur.', ok: 'Çık', cancel: 'Geri dön', danger: true });
  return cik && (!kayit || await kayit);
}
addEventListener('beforeunload', (e) => { if (ekranKirli()) e.preventDefault(); });

/** Kaydedilmemiş ya da gönderilmekte olan bir form açık mı? */
export const kaydedilmemisVar = () => ekranKirli() || yigin.some((s) => s.mesgul || s.kirliMi());

const kapaninca = new Map();
/** fn'i açık pencere yokken çalıştırır; ekranı yenileyen işler doldurulan formu silmesin. Aynı adla son verilen geçerlidir. */
export function pencereYokken(ad, fn) {
  kapaninca.set(ad, fn);
  if (!yigin.length) kapanincaCalistir();
}
function kapanincaCalistir() {
  setTimeout(() => sirala(() => {
    if (yigin.length) return; // yerine hemen başka pencere açıldı; o kapanınca denenir
    for (const [ad, fn] of [...kapaninca]) {
      if (yigin.length) return; // iş yeni pencere açtıysa kalanlar o kapanınca
      kapaninca.delete(ad);
      try { fn(); } catch (err) { console.error('Ertelenen iş çalışmadı:', ad, err); }
    }
  }));
}

/** Yeniden çizilen satırın yeni hâlini data-odak ile bulur; yoksa ekran başlığı. */
function odagiGeriVer(anahtar) {
  const hedef = (anahtar && document.querySelector(`#icerik [data-odak="${CSS.escape(anahtar)}"]`)) || document.querySelector('#icerik h1[tabindex]');
  if (hedef) hedef.focus({ preventScroll: true });
}

function kaldir(s, sonuc) {
  const i = yigin.indexOf(s);
  if (i < 0) return false;
  yigin.splice(i, 1);
  s.katman.remove();
  erisimiGuncelle();
  if (s.onceki && s.onceki.isConnected) s.onceki.focus({ preventScroll: true });
  else if (yigin.length) yigin[yigin.length - 1].sheet.el.focus({ preventScroll: true });
  else odagiGeriVer(s.onceki && s.onceki.dataset.odak);
  if (!yigin.length && kapaninca.size) kapanincaCalistir();
  s.bitir(sonuc);
  return true;
}

addEventListener('popstate', () => {
  if (beklenenPop) { beklenenPop(); return; }
  if (!yigin.length) {
    // Kapanmış bir pencerenin "ileri" kaydına gelindi: görünmez adımı atla.
    if (derinlik()) sirala(() => geriGit(derinlik()));
    return;
  }
  if (location.hash !== yigin[0].hash) { // başka rotaya geçildi
    while (yigin.length) kaldir(yigin[yigin.length - 1]);
    return;
  }
  const hedef = derinlik();
  while (yigin.length > hedef) {
    const ust = yigin[yigin.length - 1];
    if (ust.mesgul || ust.kirliMi()) {
      const d = yigin.length;
      sirala(() => { for (let k = hedef + 1; k <= d; k++) history.pushState({ ...history.state, rpSheet: k }, ''); });
      if (!ust.mesgul) ust.sheet.close();
      return;
    }
    kaldir(ust);
  }
});

export function closeAllSheets() {
  const adet = yigin.length;
  while (yigin.length) kaldir(yigin[yigin.length - 1]);
  return adet ? sirala(() => (derinlik() ? geriGit(derinlik()) : undefined)) : gecmis;
}

function icerikKoy(kutu, icerik, sheet) {
  mount(kutu, typeof icerik === 'function' ? icerik(sheet) : icerik);
}

export function openSheet({ title, subtitle, body, footer, size = 'md', dirty = false, onClose, initialFocus } = {}) {
  let bitir;
  const closed = new Promise((r) => { bitir = r; });
  const baslikId = uid('sheet');
  const h2 = el('h2', { id: baslikId }, title);
  const altBaslik = el('p', { hidden: !subtitle }, subtitle);
  const kapatBtn = button({ tur: 'ikon', ikon: 'kapat', etiket: 'Kapat', onClick: () => sheet.close() });
  const bas = el('header', { class: 'sheet__bas' }, el('div', { class: 'sheet__baslik' }, h2, altBaslik), kapatBtn);
  const govde = el('div', { class: 'sheet__govde' });
  const alt = el('footer', { class: 'sheet__alt' });
  const pencere = el('div', { class: ['sheet', `sheet--${size}`], role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': baslikId, tabindex: '-1' }, bas, govde, alt);
  const katman = el('div', { class: 'katman', style: { zIndex: String(100 + yigin.length * 10) } },
    el('div', { class: 'katman__perde', on: { click: () => sheet.close() } }), pencere);

  let degisti = false;
  let soruyor = false;
  const s = {
    katman, bitir, mesgul: false, hash: location.hash, onceki: document.activeElement,
    kirliMi: () => (typeof dirty === 'function' ? !!dirty() : dirty && degisti),
  };

  const sheet = s.sheet = {
    el: pencere, body: govde, footer: alt, closed,
    setTitle(t) { h2.textContent = t; },
    setBody(b) { icerikKoy(govde, b, sheet); },
    setFooter(f) { icerikKoy(alt, f, sheet); },
    setBusy(v) { s.mesgul = !!v; kapatBtn.disabled = !!v; },
    setClean() { degisti = false; },
    async close(sonuc, { force = false } = {}) {
      if (!yigin.includes(s)) return true;
      if (!force) {
        if (s.mesgul || soruyor) return false;
        if (s.kirliMi() && sonuc === undefined) {
          soruyor = true;
          const cik = await confirm({
            title: 'Değişiklikler silinsin mi?', message: 'Yazdıkların kaydedilmedi. Çıkarsan kaybolur.',
            ok: 'Çık', cancel: 'Forma dön', danger: true,
          });
          soruyor = false;
          if (!cik) return false;
        }
      }
      // Üstte başka pencere kaldıysa önce o kapanır.
      const kapanan = [];
      while (yigin.length && yigin[yigin.length - 1] !== s) { kapanan.push(yigin[yigin.length - 1]); kaldir(yigin[yigin.length - 1]); }
      if (kaldir(s, sonuc)) kapanan.push(s);
      // Geçmişe hiç yazılamadan kapanan pencere adım saymaz.
      sirala(() => { const n = Math.min(kapanan.filter((x) => x.kayitli).length, derinlik()); return n ? geriGit(n) : undefined; });
      return true;
    },
  };

  if (dirty === true) for (const olay of ['input', 'change']) govde.addEventListener(olay, () => { degisti = true; });
  sheet.setBody(body);
  if (footer) sheet.setFooter(footer);
  if (onClose) closed.then(onClose);

  katman.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); sheet.close(); return; }
    if (e.key !== 'Tab') return;
    const odak = [...pencere.querySelectorAll('a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')]
      .filter((x) => x.getClientRects().length && x.tabIndex >= 0);
    if (!odak.length) { e.preventDefault(); return; }
    const ilk = odak[0];
    const son = odak[odak.length - 1];
    if (e.shiftKey && (document.activeElement === ilk || document.activeElement === pencere)) { e.preventDefault(); son.focus(); }
    else if (!e.shiftKey && document.activeElement === son) {
      // Görünen bildirimin düğmelerine de klavyeyle ulaşılsın.
      const bildirim = document.querySelector('#toastlar .toast:last-child button');
      e.preventDefault();
      (bildirim || ilk).focus();
    }
  });
  surukle(bas, pencere, sheet);

  document.getElementById('katmanlar').append(katman);
  yigin.push(s);
  erisimiGuncelle();
  const d = yigin.length;
  sirala(() => { if (yigin.includes(s)) { history.pushState({ ...history.state, rpSheet: d }, ''); s.kayitli = true; } });

  // Dokunmatikte ilk alana odaklanmak klavyeyi aniden açar; yalnızca istenirse yapılır.
  const hedef = typeof initialFocus === 'string' ? pencere.querySelector(initialFocus) : initialFocus;
  const ilkAlan = matchMedia('(hover: hover) and (min-width: 768px)').matches ? [...govde.querySelectorAll('.girdi')].find((x) => x.getClientRects().length) : null;
  (hedef || ilkAlan || pencere).focus({ preventScroll: true });
  return sheet;
}

/** Mobilde başlıktan tutup aşağı çekerek kapatma. */
function surukle(tutamac, pencere, sheet) {
  let y0 = null;
  let dy = 0;
  tutamac.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('button') || matchMedia('(min-width: 768px)').matches) return;
    y0 = e.clientY;
    dy = 0;
    tutamac.setPointerCapture(e.pointerId);
  });
  tutamac.addEventListener('pointermove', (e) => {
    if (y0 === null) return;
    dy = Math.max(0, e.clientY - y0);
    pencere.style.transform = `translateY(${dy}px)`;
  });
  const birak = () => {
    if (y0 === null) return;
    y0 = null;
    pencere.style.transform = '';
    if (dy > 90) sheet.close();
  };
  tutamac.addEventListener('pointerup', birak);
  tutamac.addEventListener('pointercancel', () => { dy = 0; birak(); });
}

// iOS klavyesi sabit konumlu pencereyi örter; görünür alana göre yukarı al.
if (window.visualViewport) {
  const olc = () => {
    const vv = window.visualViewport;
    const h = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    document.documentElement.style.setProperty('--klavye', `${h > 60 ? h : 0}px`);
  };
  window.visualViewport.addEventListener('resize', olc);
  window.visualViewport.addEventListener('scroll', olc);
}

export function confirm({ title, message, ok = 'Onayla', cancel = 'Vazgeç', danger = false }) {
  const s = openSheet({
    title, size: 'sm',
    body: message instanceof Node ? message : el('p', { class: 'metin' }, message),
    footer: (sheet) => [
      button({ metin: cancel, onClick: () => sheet.close(false) }),
      button({ metin: ok, tur: danger ? 'tehlike' : 'ana', onClick: () => sheet.close(true) }),
    ],
  });
  return s.closed.then((sonuc) => sonuc === true);
}

// ================= Seçim grupları =================

function secimGrubu(sinif, ogeSinif, { secenekler, deger, onChange, etiket }) {
  const liste = secenekler.map((s) => (typeof s === 'object' ? s : { deger: s, metin: s }));
  let secili = deger;
  const dugmeler = liste.map((s, i) => el('button', {
    type: 'button', role: 'radio', class: ogeSinif, dataset: { deger: s.deger },
    on: { click: () => sec(i, true), keydown: (e) => ok(e, i) },
  }, s.ikon && icon(s.ikon), el('span', null, s.metin), s.sayi != null && el('span', { class: 'chip__sayi' }, s.sayi)));
  const kutu = el('div', { class: sinif, role: 'radiogroup', 'aria-label': etiket }, dugmeler);
  function ciz() {
    const i = liste.findIndex((s) => s.deger === secili);
    dugmeler.forEach((b, j) => { b.setAttribute('aria-checked', String(j === i)); b.tabIndex = j === (i < 0 ? 0 : i) ? 0 : -1; });
  }
  function sec(i, bildir) {
    if (liste[i].deger === secili) return;
    secili = liste[i].deger;
    ciz();
    if (!bildir) return;
    dugmeler[i].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    kutu.dispatchEvent(new Event('change', { bubbles: true }));
    if (onChange) onChange(secili);
  }
  function ok(e, i) {
    const yon = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!yon) return;
    e.preventDefault();
    const j = (i + yon + liste.length) % liste.length;
    dugmeler[j].focus();
    sec(j, true);
  }
  ciz();
  return { el: kutu, get: () => secili, set(v) { secili = v; ciz(); } };
}

export const chips = (o) => secimGrubu(o.kaydir ? 'chipler chipler--kaydir' : 'chipler', 'chip', o);
export const segment = (o) => secimGrubu('segment', '', o);

export function searchBox({ yerTutucu = 'Ara', onInput, deger = '' } = {}) {
  let zaman;
  const input = el('input', {
    type: 'search', class: 'girdi', placeholder: yerTutucu, 'aria-label': yerTutucu, value: deger, enterkeyhint: 'search',
    on: { input: () => { clearTimeout(zaman); zaman = setTimeout(() => onInput && onInput(input.value.trim()), 150); } },
  });
  return { el: el('div', { class: 'girdi-sar' }, icon('ara'), input), input };
}

// ================= Form =================

const EPOSTA = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".]{2,}$/;

export function field(t) {
  const id = uid('alan');
  const hata = el('p', { class: 'alan__hata', id: `${id}-hata`, hidden: true });
  const tur = t.tur || 'text';
  const etiketIc = [t.etiket, !t.zorunlu && tur !== 'check' && el('small', null, ' (isteğe bağlı)')];
  const ipucu = t.ipucu && el('p', { class: 'alan__ipucu', id: `${id}-ipucu` }, t.ipucu);
  const ortak = {
    id, name: t.ad, class: 'girdi', required: !!t.zorunlu, placeholder: t.yerTutucu, autocomplete: t.autocomplete || 'off',
    'aria-describedby': [ipucu && `${id}-ipucu`, `${id}-hata`].filter(Boolean).join(' '),
  };
  let input;
  let govde;
  let kok;
  let get;
  let set;

  if (tur === 'chips') {
    const grup = chips({ secenekler: t.secenekler, deger: t.deger, etiket: t.etiket });
    input = grup.el;
    input.setAttribute('aria-describedby', ortak['aria-describedby']);
    get = () => grup.get() || '';
    set = grup.set;
    govde = grup.el;
    kok = el('div', { class: 'alan' }, el('span', { class: 'alan__etiket' }, etiketIc), ipucu, govde, hata);
  } else if (tur === 'check') {
    input = el('input', { ...ortak, class: null, type: 'checkbox', checked: !!t.deger });
    get = () => input.checked;
    set = (v) => { input.checked = !!v; };
    kok = el('div', { class: 'alan' }, el('label', { class: 'onay' }, input, el('span', null, t.etiket)), ipucu, hata);
  } else {
    get = () => input.value.trim();
    set = (v) => { input.value = v == null ? '' : v; };
    if (tur === 'textarea') {
      input = el('textarea', { ...ortak, rows: '4', maxlength: t.enCok });
    } else if (tur === 'select') {
      const sec = (t.secenekler || []).map((s) => (typeof s === 'object' ? s : { deger: s, metin: s }));
      // Sheet'te listede olmayan eski bir değer varsa kaybolmasın.
      if (t.deger && !sec.some((s) => s.deger === t.deger)) sec.unshift({ deger: t.deger, metin: t.deger });
      input = el('select', ortak,
        (!t.zorunlu || !t.deger) && el('option', { value: '' }, t.yerTutucu || 'Seç'),
        sec.map((s) => el('option', { value: s.deger }, s.metin)));
    } else if (tur === 'date') {
      input = el('input', { ...ortak, type: 'date', min: '1900-01-01', max: toInput(t.enBuyuk) || '2200-12-31' });
      get = () => fromInput(input.value);
      set = (v) => { input.value = toInput(v); };
    } else if (tur === 'para') {
      input = el('input', { ...ortak, type: 'text', inputmode: 'decimal', placeholder: t.yerTutucu || '0,00' });
      get = () => parseTL(input.value);
      set = (v) => { input.value = v == null || v === '' ? '' : formatTL(v).replace(' ₺', ''); };
    } else {
      input = el('input', { ...ortak, type: tur === 'url' ? 'text' : tur, inputmode: tur === 'url' ? 'url' : null, maxlength: t.enCok,
        autocapitalize: ['email', 'url', 'password'].includes(tur) || t.ad === 'nickname' ? 'none' : null,
        spellcheck: ['email', 'url', 'password'].includes(tur) ? 'false' : null });
    }
    govde = input;
    if (tur === 'password') {
      const goz = button({ tur: 'ikon', ikon: 'goz', etiket: 'Şifreyi göster', onClick: () => {
        const ac = input.type === 'password';
        input.type = ac ? 'text' : 'password';
        goz.setAttribute('aria-label', ac ? 'Şifreyi gizle' : 'Şifreyi göster');
        goz.title = ac ? 'Şifreyi gizle' : 'Şifreyi göster';
        mount(goz, icon(ac ? 'gozKapali' : 'goz'));
      } });
      govde = el('div', { class: 'girdi-sar' }, input, goz);
      get = () => input.value;
    }
    set(t.deger);
    kok = el('div', { class: 'alan' }, el('label', { class: 'alan__etiket', for: id }, etiketIc), govde, ipucu, hata);
  }

  if (t.gizli) kok.hidden = true;

  function setError(mesaj) {
    hata.hidden = !mesaj;
    mount(hata, mesaj && [icon('hata'), mesaj]);
    if (mesaj) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
  }
  function denetle(hepsi) {
    const v = get();
    const ham = tur === 'para' || tur === 'date' ? input.value : v;
    if (tur === 'date' && input.validity.badInput) return 'Geçerli bir tarih gir.';
    if (ham === '' || ham === false || ham == null) {
      if (!t.zorunlu) return '';
      return ['select', 'chips'].includes(tur) ? 'Bir seçenek seç.' : 'Bu alan zorunlu.';
    }
    if (tur === 'para' && (v === null || v < 1)) return 'Geçerli bir tutar gir. Örnek: 1.250,50';
    if (tur === 'date' && !v) return 'Geçerli bir tarih gir.';
    if (tur === 'date' && input.validity.rangeOverflow) return t.enBuyuk ? `En geç ${t.enBuyuk} seçebilirsin.` : 'Geçerli bir tarih gir.';
    if (tur === 'email' && !EPOSTA.test(v)) return 'Geçerli bir e-posta gir. Örnek: ad@firma.com';
    if (tur === 'url' && !/^https?:/.test(safeUrl(v))) return 'Geçerli bir bağlantı gir. Örnek: https://firma.com';
    if (tur === 'number' && !Number.isFinite(Number(v))) return 'Sayı gir.';
    if (typeof v === 'string' && t.enAz && v.length < t.enAz) return `En az ${t.enAz} karakter yaz.`;
    if (typeof v === 'string' && t.enCok && v.length > t.enCok) return `En fazla ${t.enCok} karakter yazabilirsin.`;
    return (t.dogrula && t.dogrula(v, hepsi || {})) || '';
  }
  for (const olay of ['input', 'change']) {
    input.addEventListener(olay, () => {
      if (!hata.hidden) setError('');
      if (t.onChange && (olay === 'change') === ['chips', 'select', 'check', 'date'].includes(tur)) t.onChange(get());
    });
  }
  return {
    ad: t.ad, el: kok, input, set, setError,
    get: () => (tur === 'url' && get() ? safeUrl(get()) || get() : get()),
    validate(hepsi) { const m = denetle(hepsi); setError(m); return !m; },
  };
}

export function createForm(tanimlar, { onSubmit } = {}) {
  const alanlar = {};
  const kur = (t) => { const f = field(t); alanlar[t.ad] = f; return f.el; };
  const form = el('form', { class: 'form', id: uid('form'), novalidate: true, on: { submit: (e) => { e.preventDefault(); if (onSubmit) onSubmit(e); } } },
    tanimlar.filter(Boolean).map((t) => (t instanceof Node ? t
      : Array.isArray(t) ? el('div', { class: 'form__cift' }, t.filter(Boolean).map(kur)) : kur(t))));
  const odakla = (f) => {
    const h = f.input.matches('.chipler') ? f.input.querySelector('[tabindex="0"]') : f.input;
    if (h) h.focus({ preventScroll: true });
    f.el.scrollIntoView({ block: 'center' });
  };
  const values = () => Object.fromEntries(Object.values(alanlar).map((f) => [f.ad, f.get()]));
  return {
    el: form, alanlar, values,
    validate() {
      const hepsi = values();
      const hatali = Object.values(alanlar).filter((f) => !f.el.hidden && !f.validate(hepsi));
      if (hatali.length) odakla(hatali[0]);
      return !hatali.length;
    },
    setErrors(hatalar) {
      const ilk = Object.keys(hatalar).filter((ad) => alanlar[ad]);
      ilk.forEach((ad) => alanlar[ad].setError(hatalar[ad]));
      if (ilk.length) odakla(alanlar[ilk[0]]);
      return ilk.length > 0;
    },
    setValues(o) { for (const [ad, v] of Object.entries(o)) if (alanlar[ad]) alanlar[ad].set(v); },
  };
}

/** Ayrıntı penceresinin sonundaki Sil düğmesi. `fn` false döndürürse (vazgeçildi) pencere açık kalır. */
export const silBolumu = (sheet, fn) => el('div', { class: 'sheet__sil' },
  button({ metin: 'Sil', ikon: 'sil', tur: 'tehlike', onClick: async () => {
    if (await fn('sor') === false) return;
    await sheet.close(null, { force: true });
    fn('sil');
  } }));

export function formSheet({ title, subtitle, alanlar, ust, submitText = 'Kaydet', submit, size, basari, sil }) {
  let istekId = yeniIstekId();
  let sonDeneme = '';
  const uyari = el('div', { role: 'alert' });
  const gonder = button({ metin: submitText, tur: 'ana', type: 'submit' });
  const form = createForm(alanlar, {
    onSubmit: () => busy(gonder, async () => {
      clear(uyari);
      if (!form.validate()) return;
      const degerler = form.values();
      // Aynı içerik yeniden gönderilirse sunucu mükerrer kayıt açmaz; içerik değiştiyse yeni istektir.
      const icerik = JSON.stringify(degerler);
      if (sonDeneme && sonDeneme !== icerik) istekId = yeniIstekId();
      sonDeneme = icerik;
      sheet.setBusy(true);
      try {
        const sonuc = await submit(degerler, istekId);
        sheet.setBusy(false);
        sheet.close(sonuc === undefined ? true : sonuc, { force: true });
        if (basari) toast(basari);
      } catch (err) {
        sheet.setBusy(false);
        if (err instanceof ApiError && err.alan && form.setErrors({ [err.alan]: err.message })) return;
        mount(uyari, notice(hataMesaji(err), 'danger'));
        // Odak zaten hatalı alandaysa ekran oradan uzaklaşmasın.
        if (!document.activeElement.matches('[aria-invalid="true"]')) uyari.scrollIntoView({ block: 'nearest' });
      }
    }),
  });
  gonder.setAttribute('form', form.el.id);
  const sheet = openSheet({
    title, subtitle, size, dirty: true,
    body: (s) => el('div', { class: 'yigin' }, uyari, ust, form.el, sil && silBolumu(s, sil)),
    footer: (s) => [button({ metin: 'Vazgeç', onClick: () => s.close() }), gonder],
  });
  return sheet.closed.then((sonuc) => (sonuc === undefined ? null : sonuc));
}

// ================= Gösterim parçaları =================

export const badge = (metin, ton, ikon) =>
  el('span', { class: ['rozet', ton && `rozet--${ton}`] }, ikon && icon(ikon), el('span', null, metin));

const TESLIM_IKON = { gecikti: 'uyari', bugun: 'saat', yaklasti: 'saat', normal: 'saat', tamamlandi: 'tamam', iptal: 'kapat', tarihsiz: null };
export function teslimRozeti(gorev) {
  const d = teslimDurumu(gorev);
  return badge(d.metin, d.ton, TESLIM_IKON[d.kod]);
}

export function personMark(adSoyad) {
  const p = String(adSoyad || '').trim().split(/\s+/).filter(Boolean);
  const harf = (s) => (s ? Array.from(s)[0].toLocaleUpperCase('tr-TR') : '');
  return el('span', { class: 'simge', 'aria-hidden': 'true' }, harf(p[0]) + (p.length > 1 ? harf(p[p.length - 1]) : '') || '?');
}

export function kpi({ etiket, deger, alt, ton, onClick, href, secili }) {
  const tag = href ? 'a' : onClick ? 'button' : 'div';
  return el(tag, {
    class: ['kpi', ton && `kpi--${ton}`], href, type: onClick ? 'button' : null,
    'aria-pressed': onClick && secili !== undefined ? String(!!secili) : null, on: { click: onClick },
  }, el('span', { class: 'kpi__etiket' }, etiket), el('span', { class: 'kpi__deger' }, deger), alt && el('span', { class: 'kpi__alt' }, alt));
}
export const kpiStrip = (ogeler) => el('div', { class: 'kpi-serit' }, ogeler);

export const pageHead = ({ baslik, aciklama, eylemler }) =>
  el('header', { class: 'sayfa-bas' },
    el('div', { class: 'sayfa-bas__metin' }, el('h1', { tabindex: '-1' }, baslik), aciklama && el('p', null, aciklama)),
    eylemler && el('div', { class: 'sira' }, eylemler));

export const section = ({ baslik, eylem }, ...cocuklar) =>
  el('section', { class: 'bolum' }, el('div', { class: 'bolum__bas' }, el('h2', null, baslik), eylem), cocuklar);

export const infoList = (ogeler) => el('dl', { class: 'bilgi' },
  ogeler.filter((o) => o && o.deger != null && o.deger !== '' && !(Array.isArray(o.deger) && !o.deger.length))
    .map((o) => el('div', { class: o.tam && 'tam' }, el('dt', null, o.etiket), el('dd', null, o.deger))));

export const notice = (icerik, ton = '') =>
  el('div', { class: ['not', ton && `not--${ton}`] }, icon(TOAST_IKON[ton] || 'bilgi'), el('div', { class: 'esne' }, icerik));

export function skeleton(tur = 'liste', adet = tur === 'liste' || tur === 'metin' ? 3 : 4) {
  return el('div', { class: ['iskelet', `iskelet--${tur}`], role: 'status', 'aria-label': 'Yükleniyor' }, Array.from({ length: adet }, () => el('i')));
}

export const emptyState = ({ ikon = 'bilgi', baslik, metin, eylem }) =>
  el('div', { class: 'durum' }, icon(ikon), el('h3', null, baslik), metin && el('p', null, metin), eylem);

export const errorState = (err, onRetry) =>
  el('div', { class: 'durum durum--hata', role: 'alert' }, icon(err && ['NETWORK', 'TIMEOUT'].includes(err.code) ? 'cevrimdisi' : 'uyari'),
    el('h3', null, 'Yüklenemedi'), el('p', null, hataMesaji(err)),
    onRetry && button({ metin: 'Tekrar dene', ikon: 'yenile', onClick: onRetry }));

// ================= Veri =================

export function bindQuery(kutu, { action, data = {}, render, iskelet, signal }) {
  let gosterilen; // JSON; aynı veri gelirse ekran yeniden çizilmez
  let hatada = false;
  const yerlestir = (v) => {
    const icerik = render(v);
    if (icerik instanceof Node && icerik.parentNode === kutu) return; // ekran kendini yerinde güncelledi
    const odakta = kutu.contains(document.activeElement) ? document.activeElement.dataset.odak : '';
    mount(kutu, icerik);
    if (odakta) odagiGeriVer(odakta);
  };
  const ciz = () => {
    const v = peek(action, data);
    if (v !== undefined) yerlestir(v);
  };
  const geldi = (v) => {
    const j = JSON.stringify(v);
    if (j === gosterilen) return;
    gosterilen = j;
    hatada = false;
    yerlestir(v);
  };
  const hata = (err) => {
    if (err && err.code === 'AUTH_REQUIRED') return;
    if (gosterilen === undefined) { hatada = true; mount(kutu, errorState(err, yukle)); }
    else toast(`Liste yenilenemedi. ${hataMesaji(err)}`, { tur: 'warn' });
  };
  function yukle() {
    hatada = false;
    mount(kutu, iskelet || skeleton('liste'));
    query(action, data).then((v) => { if (gosterilen === undefined && !(signal && signal.aborted)) geldi(v); }, () => {});
  }
  if (signal && signal.aborted) return { ciz, yenile: () => {} };
  const birak = subscribe(action, data, geldi, hata);
  if (signal) {
    signal.addEventListener('abort', birak, { once: true });
    addEventListener('online', () => { if (hatada) yukle(); }, { signal });
  }
  const hazir = peek(action, data);
  if (hazir !== undefined) { geldi(hazir); query(action, data).catch(() => {}); } else yukle();
  return { ciz, yenile: () => invalidate(action) };
}

export async function copyText(metin, bildirim = 'Kopyalandı') {
  let tamam = false;
  try {
    await navigator.clipboard.writeText(metin);
    tamam = true;
  } catch {
    // Pano izni yoksa ya da http üzerindeyse eski yöntem
    const alan = el('textarea', { readOnly: true, class: 'gizli-metin', value: metin });
    const kap = document.querySelector('.katman:last-child .sheet') || document.body;
    const onceki = document.activeElement;
    kap.append(alan);
    alan.select();
    try { tamam = document.execCommand('copy'); } catch { tamam = false; }
    alan.remove();
    if (onceki) onceki.focus({ preventScroll: true });
  }
  if (tamam) { if (bildirim) toast(bildirim); } else toast('Kopyalanamadı. Metni elle seçip kopyala.', { tur: 'danger' });
  return tamam;
}

const binlik = new Intl.NumberFormat('tr-TR');
export function formatTL(kurus) {
  const n = Math.round(Number(kurus) || 0);
  const m = Math.abs(n);
  return `${n < 0 ? '-' : ''}${binlik.format(Math.floor(m / 100))},${String(m % 100).padStart(2, '0')} ₺`;
}

export function parseTL(metin) {
  const s = String(metin == null ? '' : metin).replace(/\s|₺|TL/gi, '');
  let m;
  if ((m = s.match(/^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/))) return kurusla(m[1].replace(/\./g, ''), m[2]);
  if ((m = s.match(/^(\d{1,3}(?:,\d{3})+|\d+)\.(\d{1,2})$/))) return kurusla(m[1].replace(/,/g, ''), m[2]);
  return null;
}
function kurusla(lira, kurus = '') {
  const n = Number(lira) * 100 + Number(kurus.padEnd(2, '0'));
  return Number.isSafeInteger(n) ? n : null;
}

export function csvDownload(dosyaAdi, basliklar, satirlar) {
  const hucre = (v) => {
    let s = String(v == null ? '' : v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const govde = [basliklar, ...satirlar].map((r) => r.map(hucre).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff', govde], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = dosyaAdi;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
