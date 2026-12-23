/**
 * Güvenli DOM üretimi. HTML metni kabul eden hiçbir yol yoktur: metinler her zaman
 * text node olur, bağlantılar safeUrl'den geçer.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';
const YASAK_ETIKET = new Set(['script', 'iframe', 'object', 'embed', 'style', 'link', 'meta', 'base', 'frame', 'template', 'noscript', 'svg', 'math']);
const YASAK_OZELLIK = new Set(['innerhtml', 'outerhtml', 'srcdoc', 'textcontent', 'insertadjacenthtml', 'srcset', 'formaction', 'xlink:href']);
const SVG_ETIKET = new Set(['svg', 'g', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'text', 'tspan', 'title', 'defs', 'clipPath', 'linearGradient', 'stop']);
// Kullanıcı etkileşimiyle değişen, nitelik değil özellik olarak atanması gerekenler
const DOGRUDAN = new Set(['value', 'checked', 'selected', 'disabled', 'readOnly', 'indeterminate', 'muted']);

/** Güvenli adresi döndürür, değilse ''. */
export function safeUrl(deger) {
  // Tarayıcı adresin içindeki denetim karakterlerini atar ("java\nscript:"), biz de önce atarız.
  const s = String(deger == null ? '' : deger).replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!s) return '';
  if (/^#(\/|$)/.test(s) || /^(\.\/|assets\/)[^\\]*$/.test(s)) return s;
  if (/^mailto:[^\s]+$/i.test(s)) return s;
  const aday = /^https?:\/\//i.test(s) ? s
    : /^[\p{L}\d-]+(\.[\p{L}\d-]+)*\.\p{L}{2,}(:\d+)?([/?#]|$)/u.test(s) ? `https://${s}` : '';
  if (!aday) return '';
  try {
    const u = new URL(aday);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch { return ''; }
}

function ekleCocuk(node, cocuk) {
  if (cocuk == null || cocuk === false || cocuk === true) return;
  if (Array.isArray(cocuk)) { cocuk.forEach((c) => ekleCocuk(node, c)); return; }
  node.append(cocuk instanceof Node ? cocuk : document.createTextNode(String(cocuk)));
}

function ozellik(node, ad, deger) {
  const kucuk = ad.toLowerCase();
  if (YASAK_OZELLIK.has(kucuk) || (kucuk.startsWith('on') && ad !== 'on')) throw new Error(`Yasak özellik: ${ad}`);
  if (ad === 'on') {
    for (const [olay, fn] of Object.entries(deger || {})) if (fn) node.addEventListener(olay, fn);
    return;
  }
  if (ad === 'ref') { deger(node); return; }
  if (deger == null || deger === false) {
    if (DOGRUDAN.has(ad) && ad !== 'value') node[ad] = false;
    return;
  }
  if (ad === 'class') {
    const sinif = (Array.isArray(deger) ? deger.flat().filter(Boolean).join(' ') : String(deger)).trim();
    if (sinif) node.setAttribute('class', sinif);
  } else if (ad === 'dataset') {
    for (const [k, v] of Object.entries(deger)) if (v != null) node.dataset[k] = v;
  } else if (ad === 'style') {
    if (typeof deger !== 'object') throw new Error('style bir nesne olmalı');
    for (const [k, v] of Object.entries(deger)) {
      if (v == null) continue;
      if (k.startsWith('--')) node.style.setProperty(k, v);
      else node.style[k] = v;
    }
  } else if (kucuk === 'href' || kucuk === 'src' || kucuk === 'action') {
    // canvas/blob görselleri için blob: yalnızca <img src> içinde
    const url = kucuk === 'src' && /^blob:/.test(deger) && node.localName === 'img' ? deger : safeUrl(deger);
    if (url) node.setAttribute(ad, url);
  } else if (DOGRUDAN.has(ad)) {
    node[ad] = deger;
  } else {
    node.setAttribute(ad, deger === true ? '' : String(deger));
  }
}

function doldur(node, props, cocuklar) {
  let gecikmeli;
  for (const [ad, deger] of Object.entries(props || {})) {
    if (ad === 'value') gecikmeli = deger; // <select> değeri option'lardan sonra atanmalı
    else ozellik(node, ad, deger);
  }
  ekleCocuk(node, cocuklar);
  if (gecikmeli !== undefined) node.value = gecikmeli == null ? '' : gecikmeli;
  if (node.getAttribute('target') === '_blank') node.setAttribute('rel', 'noopener noreferrer');
  return node;
}

export function el(etiket, props, ...cocuklar) {
  if (YASAK_ETIKET.has(String(etiket).toLowerCase())) throw new Error(`Yasak etiket: ${etiket}`);
  return doldur(document.createElement(etiket), props, cocuklar);
}

export function svg(etiket, props, ...cocuklar) {
  if (!SVG_ETIKET.has(etiket)) throw new Error(`Yasak SVG etiketi: ${etiket}`);
  return doldur(document.createElementNS(SVG_NS, etiket), props, cocuklar);
}

export function clear(node) { node.replaceChildren(); return node; }
export function mount(node, ...cocuklar) { clear(node); ekleCocuk(node, cocuklar); return node; }

let sayac = 0;
export const uid = (onek = 'rp') => `${onek}-${++sayac}`;

// ---------- İkonlar: 24×24, 2 px çizgi. Dolgulu olanlar DOLGU içinde. ----------

const CIZGI = {
  ana: 'M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5',
  departman: 'M4 20V9l6 4V9l6 4V4h4v16zM8 16.5h1M12 16.5h1M16 16.5h1',
  arti: 'M12 5v14M5 12h14',
  takvim: 'M4 6h16v14H4zM4 10.5h16M8 3v5M16 3v5M8 14.5h2M14 14.5h2',
  finans: 'M3 7h16v13H3zM3 7l12-4v4M14 13.5h7M16.5 13.5h.01',
  profil: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.5-6.5 8-6.5s8 2.5 8 6.5',
  zil: 'M6 17V11a6 6 0 1112 0v6l2 2H4zM10 21h4',
  fikir: 'M9 18h6M10 21h4M8.5 15A6.5 6.5 0 1115.5 15L15 18H9z',
  anahtar: 'M20.5 6.5l-4 4-3-3 4-4a5.5 5.5 0 00-7 7L3.5 17.5l3 3 7-7a5.5 5.5 0 007-7z',
  sponsor: 'M3 8l4-3 5 2 5-2 4 3-3 8-6 4-6-4zM12 7l-4 5 3 1.5 3-2 4.5 4',
  isler: 'M9 5h11M9 12h11M9 19h11M3.5 5l1 1 2-2M3.5 12l1 1 2-2M3.5 19l1 1 2-2',
  cizelge: 'M3 6h9M7 12h11M12 18h9',
  haftalik: 'M3 5h18v14H3zM3 10h18M9 5v14M15 5v14',
  mail: 'M3 6h18v13H3zM3 7l9 7 9-7',
  sirket: 'M4 21V4h10v17M14 9h6v12M2 21h20M7.5 8h3M7.5 12h3M7.5 16h3M17 13h.01M17 17h.01',
  geri: 'M15 5l-7 7 7 7',
  ileri: 'M9 5l7 7-7 7',
  asagi: 'M5 9l7 7 7-7',
  yukari: 'M5 15l7-7 7 7',
  kapat: 'M6 6l12 12M18 6L6 18',
  tamam: 'M4 12.5l5.5 5.5L20 6.5',
  tamamDaire: 'M12 21a9 9 0 100-18 9 9 0 000 18zM8 12.5l3 3 5-6',
  uyari: 'M12 3.5L22 20H2zM12 10v4.5M12 17.2h.01',
  hata: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7.5v5.5M12 16.2h.01',
  bilgi: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v5.5M12 7.8h.01',
  ara: 'M10.5 17a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM15.5 15.5L21 21',
  filtre: 'M3 5h18l-7 8v6l-4 2v-8z',
  duzenle: 'M4 20l1-4.5L16.5 4 20 7.5 8.5 19zM14 6.5L17.5 10',
  sil: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  kopyala: 'M9 9h11v12H9zM15 9V3H4v12h5',
  disari: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  indir: 'M12 3v12M7 10.5l5 5 5-5M4 20h16',
  yukle: 'M12 16V4M7 8.5l5-5 5 5M4 20h16',
  yenile: 'M20 5v5h-5M4 19v-5h5M19 10a7.5 7.5 0 00-13-3M5 14a7.5 7.5 0 0013 3',
  klasor: 'M3 6h6l2 2.5h10V19H3z',
  tablo: 'M4 4h16v16H4zM4 9.5h16M4 15h16M10 4v16',
  baglanti: 'M10 14a4 4 0 005.7 0l3.5-3.5a4 4 0 00-5.7-5.7L12 6.3M14 10a4 4 0 00-5.7 0l-3.5 3.5a4 4 0 005.7 5.7l1.5-1.5',
  telefon: 'M5 3.5h4l2 5-2.5 2a12 12 0 005 5l2-2.5 5 2v4a2 2 0 01-2 2A17 17 0 013 5.5a2 2 0 012-2z',
  kisi: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-4 3.5-6.5 8-6.5s8 2.5 8 6.5',
  kisiler: 'M9 11.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 4.8a3.5 3.5 0 010 6.4M18 15c2.2.7 3.5 2.4 3.5 5',
  saat: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5.5l3.5 2',
  bayrak: 'M5 21V4M5 5h13l-3 4 3 4H5',
  yildiz: 'M12 3.5l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.9l-5.3 3 1.2-6-4.5-4.1 6-.7z',
  kilit: 'M5 11h14v10H5zM8 11V8a4 4 0 018 0v3M12 15v2.5',
  cikis: 'M10 4H4v16h6M9 12h12M16.5 7.5L21 12l-4.5 4.5',
  goz: 'M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  gozKapali: 'M3 3l18 18M10 5.8c.6-.2 1.3-.3 2-.3 6.500 0 10 6.500 10 6.500a18 18 0 01-3 3.700M6.500 7.300A17 17 0 002 12s3.500 6.500 10 6.500a10 10 0 004-.8M9.900 9.900a3 3 0 004.200 4.200',
  paylas: 'M12 15V3M8 6.5L12 3l4 3.500M7 10H5v11h14V10h-2',
  anaEkran: 'M6 2.500h12v19H6zM12 8v6M9 11h6',
  cevrimdisi: 'M3 3l18 18M8.500 12.800a5 5 0 017 0M5 9.300a10 10 0 014-2.400M12.500 6.500A10 10 0 0119 9.300M12 17.500h.01',
  ayar: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM9 19.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5z',
  daha: 'M5 12h.01M12 12h.01M19 12h.01',
  gelir: 'M12 4v14M6 12l6 6 6-6M4 21h16',
  gider: 'M12 20V6M6 12l6-6 6 6M4 3h16',
  transfer: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4',
  fis: 'M5 3h14v18l-2.300-1.500L14.300 21 12 19.500 9.700 21l-2.400-1.500L5 21zM9 8h6M9 12h6',
  kasa: 'M3 4h18v14H3zM6 18v3M18 18v3M12 14.500a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM12 11h.01',
  yapay: 'M11 3l1.800 5.200L18 10l-5.200 1.800L11 17l-1.800-5.200L4 10l5.200-1.800zM18.500 15l.8 2.200 2.200.8-2.200.8-.8 2.200-.8-2.200-2.200-.8 2.200-.8z',
  kod: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.500 4l-3 16',
  yapistir: 'M8 5H5v16h14V5h-3M8 3h8v4H8zM8.500 12h7M8.500 16h5',
  kural: 'M5 3h11l3 3v15H5zM9 9h6M9 13h6M9 17h4',
  form: 'M5 3h14v18H5zM8.500 8h.01M12 8h4M8.500 12h.01M12 12h4M8.500 16h.01M12 16h4',
  instagram: 'M7 3h10a4 4 0 014 4v10a4 4 0 01-4 4H7a4 4 0 01-4-4V7a4 4 0 014-4zM12 16a4 4 0 100-8 4 4 0 000 8zM17.200 6.800h.01',
  disli: 'M12 15.500a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M18.700 5.300l-2.100 2.100M7.400 16.600l-2.100 2.100',
};
const DOLGU = {
  // Resmi WhatsApp ve LinkedIn simgeleri
  whatsapp: 'M17.472 14.382c-.297-.149-1.758-.867-2.030-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.390-1.475-.883-.788-1.480-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.040 1.016-1.040 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.200 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.360.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.870 9.870 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.860 9.860 0 01-1.510-5.260c.001-5.450 4.436-9.884 9.888-9.884 2.640 0 5.122 1.030 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.450-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.050 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.890-5.335 11.893-11.893a11.821 11.821 0 00-3.480-8.413z',
  linkedin: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.850 3.370-1.850 3.601 0 4.267 2.370 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.200 24 24 23.227 24 22.271V1.729C24 .774 23.200 0 22.222 0h.003z',
};
export const IKONLAR = [...Object.keys(CIZGI), ...Object.keys(DOLGU)];

export function icon(ad, { size, label } = {}) {
  const d = CIZGI[ad] || DOLGU[ad];
  if (!d) throw new Error(`Bilinmeyen ikon: ${ad}`);
  const cizgi = !!CIZGI[ad];
  return svg('svg', {
    class: 'ikon', viewBox: '0 0 24 24', focusable: 'false',
    fill: cizgi ? 'none' : 'currentColor',
    stroke: cizgi ? 'currentColor' : 'none',
    'stroke-width': cizgi ? '2' : null,
    'stroke-linecap': cizgi ? 'square' : null,
    'stroke-linejoin': cizgi ? 'miter' : null,
    role: label ? 'img' : null,
    'aria-label': label || null,
    'aria-hidden': label ? null : 'true',
    style: size ? { width: `${size}px`, height: `${size}px` } : null,
  }, svg('path', { d }));
}
