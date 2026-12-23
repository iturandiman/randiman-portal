'use strict';
/**
 * Google Apps Script taklidi: backend/apps_script.gs'yi Node vm içinde, bellekteki Sheets üzerinde çalıştırır.
 *
 * Bilinçli olarak kötümserdir: gerçek Sheets'in sessizce yaptığı dönüşümler (formül, sayı, tarih) burada da olur,
 * desteklenmeyen her metod "gas-mock: … desteklenmiyor" hatası verir. Gerçek davranışı belgeden kesinleşmeyen
 * noktalarda zor olan seçenek uygulanır (ör. '@' biçimli hücrede de '=' formüldür).
 *
 *   const gas = createGas({ simdi: '2026-12-23T09:00:00+03:00' });
 *   seed.kur(gas); gas.yukle(kaynak); gas.post('auth.login', { nickname, sifre });
 */
const vm = require('node:vm');
const crypto = require('node:crypto');

const hata = (m) => new Error(m);

/** Tanımlanmamış üyeye erişimi açık hataya çevirir. */
function kati(ad, uyeler) {
  return new Proxy(uyeler, {
    get(t, k) {
      if (k in t || typeof k === 'symbol' || ['then', 'toJSON', 'inspect', 'constructor'].includes(k)) return t[k];
      throw hata(`gas-mock: ${ad}.${String(k)} desteklenmiyor`);
    },
  });
}

// ---------- Saat dilimi ----------

const bicimler = new Map();
function duvar(ms, tz) {
  if (!bicimler.has(tz)) {
    bicimler.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  }
  const p = {};
  for (const { type, value } of bicimler.get(tz).formatToParts(new Date(ms))) p[type] = Number(value);
  return p;
}
function duvardanMs(y, a, g, s, dk, sn, tz) {
  const utc = Date.UTC(y, a - 1, g, s, dk, sn);
  const fark = (ms) => { const p = duvar(ms, tz); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms; };
  return utc - fark(utc - fark(utc));
}
function formatDate(tarih, tz, bicim) {
  if (Object.prototype.toString.call(tarih) !== '[object Date]' || Number.isNaN(tarih.getTime())) throw hata('formatDate: geçerli bir Date bekleniyor');
  if (typeof tz !== 'string' || typeof bicim !== 'string') throw hata('formatDate(date, timeZone, format) parametreleri eksik');
  const p = duvar(tarih.getTime(), tz);
  const n = (v, u) => String(v).padStart(u, '0');
  const gun = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return bicim.replace(/'([^']*)'|([A-Za-z])\2*/g, (m, sabit) => {
    if (sabit !== undefined) return sabit || "'";
    switch (m) {
      case 'yyyy': case 'y': return String(p.year);
      case 'yy': return n(p.year % 100, 2);
      case 'M': return String(p.month);
      case 'MM': return n(p.month, 2);
      case 'd': return String(p.day);
      case 'dd': return n(p.day, 2);
      case 'H': return String(p.hour);
      case 'HH': return n(p.hour, 2);
      case 'mm': return n(p.minute, 2);
      case 'ss': return n(p.second, 2);
      case 'SSS': return n(tarih.getMilliseconds(), 3);
      case 'u': return String(gun || 7);
      default: throw hata(`gas-mock: formatDate deseni "${m}" desteklenmiyor`);
    }
  });
}

const kolonNo = (h) => [...h.toUpperCase()].reduce((t, c) => t * 26 + c.charCodeAt(0) - 64, 0);
const kolonAdi = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

function createGas({ simdi = null, secenek = {} } = {}) {
  const ayar = { apostrofKalir: false, kilitMesgul: false, ...secenek };
  const dosyalar = new Map();
  const ozellik = new Map();
  const onbellek = new Map();
  let tetikleyiciler = [];
  const cagrilar = []; // UrlFetchApp
  const gunluk = [];
  const kilit = { tutuluyor: false, alma: 0 };
  let fetchYaniti = () => ({ kod: 200, govde: { id: 'mock-bildirim', recipients: 1 } });
  let baglam = null;
  let saat = simdi == null ? null : new Date(simdi).getTime();
  const simdiMs = () => (saat == null ? Date.now() : saat);
  // Betikteki `instanceof Date` çalışsın diye tarih, betiğin kendi Date sınıfıyla üretilir.
  const tarihUret = (ms) => (baglam ? new (vm.runInContext('Date', baglam))(ms) : new Date(ms));

  // ---------- Hücre yazma ----------

  function cevir(ham, bicim, dosya) {
    if (ham === undefined || ham === null || ham === '') return { v: '' };
    if (Object.prototype.toString.call(ham) === '[object Date]') return { ms: ham.getTime() };
    if (typeof ham === 'number') return bicim === '@' ? { v: String(ham) } : { v: ham };
    if (typeof ham === 'boolean') return { v: ham };
    if (typeof ham === 'object') return { v: String(ham) };
    const s = String(ham);
    if (s.length > 50000) throw hata('Hücre 50000 karakter sınırını aşıyor');
    if (s[0] === "'") return { v: ayar.apostrofKalir && bicim === '@' ? s : s.slice(1) };
    if (s[0] === '=' && s.length > 1) return { v: '#NAME?', f: s };
    if (bicim === '@') return { v: s };
    const t = s.trim();
    if (/^[+-]/.test(t) && !/^[+-]?[\d.,]+%?$/.test(t)) return { v: '#ERROR!', f: `=${t}` };
    if (/^(true|doğru)$/i.test(t)) return { v: true };
    if (/^(false|yanl[ıi]ş)$/i.test(t)) return { v: false };
    let m = t.match(/^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 1 && +m[1] <= 31) {
      const yil = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : duvar(simdiMs(), dosya.tz).year;
      return { ms: duvardanMs(yil, +m[2], +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), dosya.tz) };
    }
    m = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/); // yalnızca saat: 30.12.1899 tarihli hücre
    if (m && +m[1] < 24 && +m[2] < 60) return { ms: duvardanMs(1899, 12, 30, +m[1], +m[2], +(m[3] || 0), dosya.tz) };
    const ay = t.match(/^(ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık) (\d{1,4})$/i);
    if (ay) return { ms: duvardanMs(+ay[2] > 31 ? +ay[2] : duvar(simdiMs(), dosya.tz).year, ['oca', 'şub', 'mar', 'nis', 'may', 'haz', 'tem', 'ağu', 'eyl', 'eki', 'kas', 'ara'].indexOf(ay[1].toLocaleLowerCase('tr').slice(0, 3)) + 1, +ay[2] > 31 ? 1 : +ay[2], 0, 0, 0, dosya.tz) };
    if (/^\(\d+\)$/.test(t)) return { v: -Number(t.slice(1, -1)) };
    if (/^[₺$€£]\d+$/.test(t)) return { v: Number(t.slice(1)) };
    m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return { ms: duvardanMs(+m[1], +m[2], +m[3], 0, 0, 0, dosya.tz) };
    // tr_TR: binlik nokta, ondalık virgül. Baştaki sıfırlar ve "+" kaybolur.
    if (/^[+-]?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?%?$/.test(t)) {
      const sayi = Number(t.replace('%', '').replace(/\./g, '').replace(',', '.'));
      return { v: t.endsWith('%') ? sayi / 100 : sayi };
    }
    return { v: s };
  }

  // ---------- Dosya / sekme / aralık ----------

  function dosyaOlustur({ id, ad, tz = 'Europe/Istanbul', locale = 'tr_TR', erisim = 'duzenle' }) {
    const d = { id, ad, tz, locale, erisim, sekmeler: [], sayac: 0 };
    d.api = kati('Spreadsheet', {
      getId: () => d.id,
      getName: () => d.ad,
      getUrl: () => `https://docs.google.com/spreadsheets/d/${d.id}/edit`,
      rename: (x) => { yazilabilir(d); d.ad = String(x); },
      getSheets: () => d.sekmeler.map((s) => s.api),
      getSheetByName: (x) => { const s = d.sekmeler.find((y) => y.ad === x); return s ? s.api : null; },
      getActiveSheet: () => d.sekmeler[0].api,
      setActiveSheet: (s) => s,
      insertSheet: (x) => {
        yazilabilir(d);
        const isim = x === undefined ? `Sayfa${d.sekmeler.length + 1}` : String(x);
        if (d.sekmeler.some((s) => s.ad === isim)) throw hata(`"${isim}" adlı bir sayfa zaten var.`);
        return sekmeOlustur(d, isim).api;
      },
      deleteSheet: (s) => {
        yazilabilir(d);
        if (d.sekmeler.length === 1) throw hata('Dokümandaki tüm sayfaları silemezsiniz.');
        d.sekmeler = d.sekmeler.filter((y) => y.api !== s);
      },
      getSpreadsheetTimeZone: () => d.tz,
      setSpreadsheetTimeZone: (x) => { yazilabilir(d); d.tz = x; return d.api; },
      getSpreadsheetLocale: () => d.locale,
      setSpreadsheetLocale: (x) => { yazilabilir(d); d.locale = x; return d.api; },
      toast: () => {},
      getRange: (a1) => { const [s, a] = a1.includes('!') ? a1.split('!') : [null, a1]; return (s ? d.sekmeler.find((y) => y.ad === s.replace(/'/g, '')) : d.sekmeler[0]).api.getRange(a); },
    });
    dosyalar.set(id, d);
    return d;
  }
  const yazilabilir = (d) => { if (d.erisim !== 'duzenle') throw hata('Bu işlemi gerçekleştirmek için gerekli izne sahip değilsiniz.'); };

  function sekmeOlustur(d, ad) {
    const s = { ad, dosya: d, hucre: new Map(), satir: 1000, sutun: 26, bicim: [], dogrulama: [], donuk: 0, kalin: new Set(), id: ++d.sayac };
    const al = (r, c) => s.hucre.get(`${r},${c}`);
    const bicimi = (r, c) => { for (let i = s.bicim.length - 1; i >= 0; i--) { const b = s.bicim[i]; if (r >= b.r1 && r <= b.r2 && c >= b.c1 && c <= b.c2) return b.v; } return 'General'; };
    const kurali = (r, c) => { for (let i = s.dogrulama.length - 1; i >= 0; i--) { const b = s.dogrulama[i]; if (r >= b.r1 && r <= b.r2 && c >= b.c1 && c <= b.c2) return b.v; } return null; };
    const oku = (r, c) => { const h = al(r, c); if (!h) return ''; return h.ms !== undefined ? tarihUret(h.ms) : h.v; };
    const goster = (r, c) => {
      const h = al(r, c);
      if (!h) return '';
      if (h.ms !== undefined) { const p = duvar(h.ms, d.tz); return formatDate(new Date(h.ms), d.tz, p.hour || p.minute ? 'dd.MM.yyyy HH:mm' : 'dd.MM.yyyy'); }
      return typeof h.v === 'number' ? String(h.v).replace('.', ',') : typeof h.v === 'boolean' ? (h.v ? 'DOĞRU' : 'YANLIŞ') : h.v;
    };
    const yaz = (r, c, ham) => {
      yazilabilir(d);
      const h = cevir(ham, bicimi(r, c), d);
      const kural = kurali(r, c);
      if (kural && !kural.serbest && kural.tur === 'VALUE_IN_LIST' && h.v !== '' && !kural.degerler[0].includes(String(h.v))) {
        throw hata(`${kolonAdi(c)}${r} hücresine girdiğiniz veriler, bu hücrede ayarlanmış veri doğrulama kurallarını ihlal ediyor.`);
      }
      if (h.v === '') s.hucre.delete(`${r},${c}`); else s.hucre.set(`${r},${c}`, h);
    };
    const son = (i) => { let m = 0; for (const k of s.hucre.keys()) m = Math.max(m, Number(k.split(',')[i])); return m; };
    s.oku = oku; s.yaz = yaz; s.al = al; s.son = son;

    function aralik(r, c, nr, nc) {
      for (const x of [r, c, nr, nc]) if (!Number.isInteger(x)) throw hata('getRange: parametreler tam sayı olmalı');
      if (nr < 1) throw hata('Aralıktaki satır sayısı en az 1 olmalıdır.');
      if (nc < 1) throw hata('Aralıktaki sütun sayısı en az 1 olmalıdır.');
      if (r < 1 || c < 1 || r + nr - 1 > s.satir || c + nc - 1 > s.sutun) throw hata('Aralığın koordinatları sayfa boyutlarının dışında.');
      const her = (fn) => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => fn(r + i, c + j)));
      // Son satıra kadar uzanan biçim, sonradan eklenen satırlara da geçer.
      const alan = (v) => ({ r1: r, r2: r + nr - 1 === s.satir ? Infinity : r + nr - 1, c1: c, c2: c + nc - 1, v });
      const zincir = () => a;
      const a = kati('Range', {
        getRow: () => r, getColumn: () => c, getNumRows: () => nr, getNumColumns: () => nc,
        getLastRow: () => r + nr - 1, getLastColumn: () => c + nc - 1, getSheet: () => s.api,
        getA1Notation: () => `${kolonAdi(c)}${r}${nr * nc > 1 ? `:${kolonAdi(c + nc - 1)}${r + nr - 1}` : ''}`,
        getValue: () => oku(r, c), getValues: () => her(oku),
        getDisplayValue: () => goster(r, c), getDisplayValues: () => her(goster),
        getFormula: () => (al(r, c) || {}).f || '', getFormulas: () => her((i, j) => (al(i, j) || {}).f || ''),
        setValue: (v) => { yazilabilir(d); her((i, j) => yaz(i, j, v)); return a; },
        setValues: (m) => {
          yazilabilir(d);
          if (!Array.isArray(m) || m.length !== nr) throw hata(`Verilerdeki satır sayısı aralıktaki satır sayısıyla eşleşmiyor (${m && m.length} / ${nr}).`);
          m.forEach((x) => { if (!Array.isArray(x) || x.length !== nc) throw hata(`Verilerdeki sütun sayısı aralıktaki sütun sayısıyla eşleşmiyor (${x && x.length} / ${nc}).`); });
          her((i, j) => yaz(i, j, m[i - r][j - c]));
          return a;
        },
        clearContent: () => { yazilabilir(d); her((i, j) => s.hucre.delete(`${i},${j}`)); return a; },
        setNumberFormat: (v) => { yazilabilir(d); s.bicim.push(alan(String(v))); return a; },
        getNumberFormat: () => bicimi(r, c),
        setDataValidation: (k) => { yazilabilir(d); s.dogrulama.push(alan(k ? k.__kural : null)); return a; },
        getDataValidation: () => { const k = kurali(r, c); return k ? kuralApi(k) : null; },
        getDataValidations: () => her((i, j) => { const k = kurali(i, j); return k ? kuralApi(k) : null; }),
        setFontWeight: (v) => { yazilabilir(d); her((i, j) => (v === 'bold' ? s.kalin.add(`${i},${j}`) : s.kalin.delete(`${i},${j}`))); return a; },
        getFontWeight: () => (s.kalin.has(`${r},${c}`) ? 'bold' : 'normal'),
        setBackground: zincir, setFontColor: zincir, setHorizontalAlignment: zincir, setVerticalAlignment: zincir,
        setWrap: zincir, setWrapStrategy: zincir, setFontFamily: zincir, setFontSize: zincir, setNote: zincir,
      });
      return a;
    }
    function a1Coz(a1) {
      const m = String(a1).match(/^([A-Za-z]+)(\d*)(?::([A-Za-z]+)(\d*))?$/);
      if (!m) throw hata(`gas-mock: getRange("${a1}") çözülemedi`);
      const c1 = kolonNo(m[1]);
      const r1 = m[2] ? +m[2] : 1;
      const c2 = m[3] ? kolonNo(m[3]) : c1;
      const r2 = m[3] ? (m[4] ? +m[4] : s.satir) : r1;
      return aralik(r1, c1, r2 - r1 + 1, c2 - c1 + 1);
    }

    s.api = kati('Sheet', {
      getName: () => s.ad, setName: (x) => { yazilabilir(d); s.ad = String(x); return s.api; },
      getSheetId: () => s.id, getIndex: () => d.sekmeler.indexOf(s) + 1, getParent: () => d.api,
      getLastRow: () => son(0), getLastColumn: () => son(1), getMaxRows: () => s.satir, getMaxColumns: () => s.sutun,
      getRange: (r, c, nr = 1, nc = 1) => (typeof r === 'string' ? a1Coz(r) : aralik(r, c, nr, nc)),
      getRangeList: (l) => {
        if (!Array.isArray(l) || !l.length) throw hata('getRangeList boş olmayan bir A1 listesi bekler');
        const araliklar = l.map(a1Coz);
        const r = kati('RangeList', { getRanges: () => araliklar, setValue: (v) => { araliklar.forEach((x) => x.setValue(v)); return r; } });
        return r;
      },
      getDataRange: () => aralik(1, 1, Math.max(1, son(0)), Math.max(1, son(1))),
      appendRow: (satir) => {
        yazilabilir(d);
        if (!Array.isArray(satir)) throw hata('appendRow bir dizi bekler');
        const r = son(0) + 1;
        if (r > s.satir) s.satir = r;
        if (satir.length > s.sutun) s.sutun = satir.length;
        satir.forEach((v, j) => yaz(r, j + 1, v));
        return s.api;
      },
      insertRowsAfter: (r, n) => { yazilabilir(d); if (r >= son(0)) s.satir += n; else kaydir(r + 1, n); return s.api; },
      insertRowAfter: (r) => s.api.insertRowsAfter(r, 1),
      insertColumnsAfter: (c, n) => { yazilabilir(d); if (c < son(1)) throw hata('gas-mock: dolu sütunların arasına sütun eklemek desteklenmiyor'); s.sutun += n; return s.api; },
      deleteRow: (r) => { yazilabilir(d); kaydir(r + 1, -1); return s.api; },
      deleteRows: (r, n) => { yazilabilir(d); for (let i = 0; i < n; i++) kaydir(r + 1, -1); return s.api; },
      setFrozenRows: (n) => { yazilabilir(d); s.donuk = n; }, getFrozenRows: () => s.donuk,
      autoResizeColumns: () => s.api, autoResizeColumn: () => s.api, setColumnWidth: () => s.api, setColumnWidths: () => s.api,
      setTabColor: () => s.api, hideSheet: () => s.api, clear: () => { yazilabilir(d); s.hucre.clear(); return s.api; },
      clearContents: () => { yazilabilir(d); s.hucre.clear(); return s.api; },
    });
    function kaydir(bas, n) {
      const yeni = new Map();
      for (const [k, v] of s.hucre) {
        const [r, c] = k.split(',').map(Number);
        if (n < 0 && r === bas - 1) continue;
        yeni.set(`${r >= bas ? r + n : r},${c}`, v);
      }
      s.hucre = yeni;
      s.satir += n;
    }
    d.sekmeler.push(s);
    return s;
  }

  const kuralApi = (k) => kati('DataValidation', {
    __kural: k, getCriteriaType: () => k.tur, getCriteriaValues: () => k.degerler, getAllowInvalid: () => k.serbest, getHelpText: () => '',
  });
  function kuralKurucu() {
    const k = { tur: null, degerler: [], serbest: true };
    const b = kati('DataValidationBuilder', {
      requireValueInList: (l, acilir = true) => { k.tur = 'VALUE_IN_LIST'; k.degerler = [Array.from(l, String), acilir]; return b; },
      requireValueInRange: (a, acilir = true) => { k.tur = 'VALUE_IN_RANGE'; k.degerler = [a, acilir]; return b; },
      requireCheckbox: () => { k.tur = 'CHECKBOX'; return b; },
      setAllowInvalid: (v) => { k.serbest = !!v; return b; }, setHelpText: () => b, build: () => kuralApi({ ...k }),
    });
    return b;
  }

  // ---------- Hizmetler ----------

  const isaretli = (buf) => Array.from(buf, (x) => (x > 127 ? x - 256 : x));
  const tampon = (v, set) => (Array.isArray(v) || ArrayBuffer.isView(v) ? Buffer.from(Array.from(v, (x) => x & 255))
    // Karakter kümesi verilmezse Apps Script ASCII varsayar, Türkçe harfler '?' olur.
    : Buffer.from(set === 'UTF_8' ? String(v) : String(v).replace(/[^\x00-\x7f]/g, '?'), 'utf8'));
  const ALG = { MD5: 'md5', SHA_1: 'sha1', SHA_256: 'sha256', SHA_512: 'sha512' };
  const coz64 = (s, webGuvenli) => {
    if (String(s).length % 4) throw hata('Dize kodu çözülemedi.');
    return isaretli(Buffer.from(String(s), webGuvenli ? 'base64url' : 'base64'));
  };
  const blob = (veri, tur = 'application/octet-stream', ad = null) => {
    const b = tampon(veri, 'UTF_8');
    return kati('Blob', { getBytes: () => isaretli(b), getDataAsString: (cs) => b.toString(cs && /ascii/i.test(cs) ? 'ascii' : 'utf8'), getContentType: () => tur, getName: () => ad });
  };

  const cache = kati('Cache', {
    get: (k) => { const e = onbellek.get(String(k)); if (!e || e.bitis <= simdiMs()) { onbellek.delete(String(k)); return null; } return e.v; },
    put: (k, v, sn = 600) => {
      if (String(k).length > 250) throw hata('Önbellek anahtarı 250 karakteri aşıyor');
      if (typeof v !== 'string') throw hata('Önbellek değeri metin olmalı');
      if (Buffer.byteLength(v) > 100 * 1024) throw hata('Bağımsız değişken çok büyük: value');
      if (!(sn >= 1 && sn <= 21600)) throw hata('Önbellek süresi 1–21600 sn olmalı');
      onbellek.set(String(k), { v, bitis: simdiMs() + sn * 1000 });
    },
    remove: (k) => { onbellek.delete(String(k)); },
    removeAll: (l) => l.forEach((k) => onbellek.delete(String(k))),
    getAll: (l) => Object.fromEntries(l.map((k) => [k, cache.get(k)]).filter(([, v]) => v !== null)),
    putAll: (o, sn) => Object.entries(o).forEach(([k, v]) => cache.put(k, v, sn)),
  });
  const props = kati('Properties', {
    getProperty: (k) => (ozellik.has(k) ? ozellik.get(k) : null),
    setProperty: (k, v) => { if (String(v).length > 9216) throw hata('Özellik değeri çok büyük'); ozellik.set(String(k), String(v)); return props; },
    setProperties: (o, sil) => { if (sil) ozellik.clear(); Object.entries(o).forEach(([k, v]) => props.setProperty(k, v)); return props; },
    deleteProperty: (k) => { ozellik.delete(k); return props; },
    getProperties: () => Object.fromEntries(ozellik), getKeys: () => [...ozellik.keys()],
  });
  const kilitYap = () => {
    let bende = false;
    const dene = () => { if (ayar.kilitMesgul || (kilit.tutuluyor && !bende)) return false; bende = kilit.tutuluyor = true; kilit.alma++; return true; };
    return kati('Lock', {
      tryLock: (ms) => { if (!Number.isFinite(ms)) throw hata('tryLock milisaniye bekler'); return dene(); },
      waitLock: () => { if (!dene()) throw hata('Kilit zaman aşımı: başka bir işlem kilidi çok uzun süre tuttu.'); },
      releaseLock: () => { if (bende) { bende = false; kilit.tutuluyor = false; } }, hasLock: () => bende,
    });
  };
  const metinCikti = (s) => {
    const o = { icerik: String(s), tur: 'text/plain' };
    const api = kati('TextOutput', { setMimeType: (t) => { o.tur = t; return api; }, getContent: () => o.icerik, getMimeType: () => o.tur, setContent: (x) => { o.icerik = String(x); return api; }, append: (x) => { o.icerik += x; return api; } });
    return api;
  };
  const fetchYap = (url, opt = {}) => {
    if (typeof url !== 'string' || !/^https?:/.test(url)) throw hata(`Geçersiz adres: ${url}`);
    const c = { url, ...opt };
    cagrilar.push(c);
    const y = fetchYaniti(c);
    if (y instanceof Error) throw y;
    if (y.kod >= 400 && !opt.muteHttpExceptions) throw hata(`${url} için istek başarısız oldu, döndürülen kod: ${y.kod}`);
    const g = typeof y.govde === 'string' ? y.govde : JSON.stringify(y.govde);
    return kati('HTTPResponse', { getResponseCode: () => y.kod, getContentText: () => g, getHeaders: () => ({}), getAllHeaders: () => ({}), getBlob: () => blob(g) });
  };
  const tetikApi = (t) => kati('Trigger', { getHandlerFunction: () => t.fn, getUniqueId: () => t.id, getEventType: () => 'CLOCK', getTriggerSource: () => 'CLOCK', __t: t });
  const dosyaAc = (id) => {
    const d = dosyalar.get(String(id));
    if (!d || d.erisim === 'yok') throw hata('Belirtilen dokümana erişim izniniz yok.');
    return d;
  };
  const yaz = (...a) => { gunluk.push(a.map((x) => (typeof x === 'string' ? x : x && x.stack ? x.stack : JSON.stringify(x))).join(' ')); };

  const kuresel = {
    SpreadsheetApp: kati('SpreadsheetApp', {
      openById: (id) => dosyaAc(id).api,
      openByUrl: (u) => dosyaAc((String(u).match(/\/d\/([^/]+)/) || [])[1]).api,
      create: (ad) => { const d = dosyaOlustur({ id: `mock-${dosyalar.size + 1}-${crypto.randomBytes(6).toString('hex')}`, ad: String(ad) }); sekmeOlustur(d, 'Sayfa1'); return d.api; },
      flush: () => {}, getActiveSpreadsheet: () => null, newDataValidation: kuralKurucu,
      DataValidationCriteria: kati('DataValidationCriteria', { VALUE_IN_LIST: 'VALUE_IN_LIST', VALUE_IN_RANGE: 'VALUE_IN_RANGE', CHECKBOX: 'CHECKBOX' }),
      WrapStrategy: { WRAP: 'WRAP', CLIP: 'CLIP', OVERFLOW: 'OVERFLOW' },
    }),
    DriveApp: kati('DriveApp', {
      getFileById: (id) => { const d = dosyaAc(id); return kati('File', { getId: () => d.id, getName: () => d.ad, getUrl: () => d.api.getUrl(), setSharing: () => {}, moveTo: () => {}, getEditors: () => [], getViewers: () => [] }); },
      Access: { PRIVATE: 'PRIVATE', ANYONE: 'ANYONE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { VIEW: 'VIEW', EDIT: 'EDIT', NONE: 'NONE' },
    }),
    PropertiesService: kati('PropertiesService', { getScriptProperties: () => props }),
    CacheService: kati('CacheService', { getScriptCache: () => cache }),
    LockService: kati('LockService', { getScriptLock: kilitYap }),
    Utilities: kati('Utilities', {
      formatDate, getUuid: () => crypto.randomUUID(), sleep: () => {}, newBlob: blob,
      Charset: { UTF_8: 'UTF_8', US_ASCII: 'US_ASCII' }, DigestAlgorithm: { MD5: 'MD5', SHA_1: 'SHA_1', SHA_256: 'SHA_256', SHA_512: 'SHA_512' }, MacAlgorithm: { HMAC_SHA_256: 'HMAC_SHA_256' },
      computeDigest: (alg, v, set) => { if (!ALG[alg]) throw hata(`Bilinmeyen özet: ${alg}`); return isaretli(crypto.createHash(ALG[alg]).update(tampon(v, set)).digest()); },
      computeHmacSha256Signature: (v, k, set) => {
        if (Array.isArray(v) !== Array.isArray(k)) throw hata('computeHmacSha256Signature: değer ve anahtar aynı türde (metin/metin ya da bayt/bayt) olmalı');
        if (!k || !k.length) throw hata('computeHmacSha256Signature: anahtar boş olamaz');
        return isaretli(crypto.createHmac('sha256', tampon(k, set)).update(tampon(v, set)).digest());
      },
      base64Encode: (v, set) => tampon(v, set).toString('base64'),
      base64EncodeWebSafe: (v, set) => tampon(v, set).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'), // dolgu "=" kalır
      base64Decode: (s) => coz64(s, false), base64DecodeWebSafe: (s) => coz64(s, true),
    }),
    ContentService: kati('ContentService', { createTextOutput: metinCikti, MimeType: { JSON: 'application/json', TEXT: 'text/plain' } }),
    UrlFetchApp: kati('UrlFetchApp', { fetch: fetchYap, fetchAll: (l) => l.map((x) => (typeof x === 'string' ? fetchYap(x) : fetchYap(x.url, x))) }),
    ScriptApp: kati('ScriptApp', {
      getProjectTriggers: () => tetikleyiciler.map(tetikApi),
      deleteTrigger: (t) => { tetikleyiciler = tetikleyiciler.filter((x) => x !== t.__t); },
      newTrigger: (fn) => {
        const t = { fn, id: String(tetikleyiciler.length + 1), ayar: {} };
        const z = kati('ClockTriggerBuilder', { everyDays: (n) => { t.ayar.gun = n; return z; }, everyHours: (n) => { t.ayar.saatte = n; return z; }, everyMinutes: (n) => { t.ayar.dakikada = n; return z; }, atHour: (n) => { t.ayar.saat = n; return z; }, nearMinute: (n) => { t.ayar.dakika = n; return z; }, inTimezone: (x) => { t.ayar.tz = x; return z; }, create: () => { tetikleyiciler.push(t); return tetikApi(t); } });
        return kati('TriggerBuilder', { timeBased: () => z });
      },
      getService: () => kati('Service', { getUrl: () => 'https://script.google.com/macros/s/MOCK/exec', isEnabled: () => true }),
    }),
    Session: kati('Session', { getScriptTimeZone: () => 'Europe/Istanbul', getEffectiveUser: () => ({ getEmail: () => 'sahip@example.com' }), getActiveUser: () => ({ getEmail: () => '' }) }),
    Logger: kati('Logger', { log: yaz, getLog: () => gunluk.join('\n'), clear: () => { gunluk.length = 0; } }),
    console: { log: yaz, info: yaz, warn: yaz, error: yaz },
  };

  // ---------- Dışa açılan denetim ----------

  const gas = {
    dosyalar, cagrilar, gunluk, onbellek, kilit, ayar,
    get tetikleyiciler() { return tetikleyiciler; },
    ozellikler(o) { if (o) Object.entries(o).forEach(([k, v]) => ozellik.set(k, String(v))); return Object.fromEntries(ozellik); },
    ozellikSil: (k) => ozellik.delete(k),
    saatAyarla(t) { saat = t == null ? null : new Date(t).getTime(); },
    saatIlerlet(sn) { saat = simdiMs() + sn * 1000; },
    fetchYanitla(fn) { fetchYaniti = fn; },

    /** { id, ad, erisim, tz, sekmeler: [{ ad, baslik, satirlar, metin, sayiSutunlari, dogrulama: { sutunNo: [değerler] } }] } */
    dosyaEkle({ sekmeler = [], ...bilgi }) {
      const d = dosyaOlustur({ ...bilgi, erisim: 'duzenle' });
      for (const t of sekmeler) {
        const s = sekmeOlustur(d, t.ad);
        s.api.getRange(1, 1, 1, t.baslik.length).setValues([t.baslik]);
        if (t.metin) {
          for (let c = 1; c <= t.baslik.length; c++) s.api.getRange(2, c, s.satir - 1, 1).setNumberFormat((t.sayiSutunlari || []).includes(c) ? '#,##0.00' : '@');
        }
        // Tarih dışındaki örnek metinler dönüşmeden girsin
        (t.satirlar || []).forEach((r, i) => r.forEach((v, j) => s.yaz(i + 2, j + 1, typeof v === 'string' && v && !/^\d{2}\.\d{2}\.\d{4}( \d{2}:\d{2})?$/.test(v) && !t.metin ? `'${v}` : v)));
        for (const [c, l] of Object.entries(t.dogrulama || {})) s.api.getRange(2, Number(c), s.satir - 1, 1).setDataValidation(kuralKurucu().requireValueInList(l).setAllowInvalid(false).build());
      }
      d.erisim = bilgi.erisim || 'duzenle';
      return d.api;
    },
    sekme(dosyaId, ad) { return dosyaAc(dosyaId).sekmeler.find((s) => s.ad === ad).api; },
    /** Tüm hücreler; tarih hücreleri `{ tarih: ISO }`, formüller `{ formul }` olarak. */
    dokum() {
      const c = {};
      for (const d of dosyalar.values()) {
        c[d.id] = { ad: d.ad, sekmeler: {} };
        for (const s of d.sekmeler) {
          c[d.id].sekmeler[s.ad] = Array.from({ length: s.son(0) }, (_, i) => Array.from({ length: s.son(1) }, (_, j) => {
            const h = s.al(i + 1, j + 1);
            return !h ? '' : h.f ? { formul: h.f } : h.ms !== undefined ? { tarih: new Date(h.ms).toISOString() } : h.v;
          }));
        }
      }
      return c;
    },
    formuller() {
      const l = [];
      for (const d of dosyalar.values()) for (const s of d.sekmeler) for (const [k, h] of s.hucre) if (h.f) l.push({ dosya: d.id, sekme: s.ad, hucre: k, formul: h.f });
      return l;
    },

    /** Betiği yeni bir bağlamda yükler; tablolar, özellikler ve önbellek korunur. */
    yukle(kaynak, dosyaAdi = 'apps_script.gs') {
      const b = vm.createContext({ ...kuresel, __saat: () => saat });
      vm.runInContext(`(() => { const G = Date; const S = __saat; delete globalThis.__saat;
        globalThis.Date = class Date extends G { constructor(...a) { if (a.length) super(...a); else super(Date.now()); } static now() { const s = S(); return s == null ? G.now() : s; } }; })()`, b);
      vm.runInContext(kaynak, b, { filename: dosyaAdi });
      baglam = b;
      return gas;
    },
    cagir(fn, ...args) {
      if (!baglam) throw hata('Önce yukle() çağrılmalı');
      if (vm.runInContext(`typeof ${fn}`, baglam) !== 'function') throw hata(`apps_script.gs içinde ${fn}() yok`);
      baglam.__a = args;
      try { return vm.runInContext(`${fn}(...__a)`, baglam, { timeout: 30000 }); } finally { delete baglam.__a; kilit.tutuluyor = false; }
    },
    ham(govde) {
      const metin = typeof govde === 'string' ? govde : JSON.stringify(govde);
      const c = gas.cagir('doPost', { postData: { contents: metin, type: 'text/plain', length: metin.length }, parameter: {}, parameters: {}, queryString: '' });
      if (!c || typeof c.getContent !== 'function') throw hata('doPost bir ContentService çıktısı döndürmedi');
      return JSON.parse(c.getContent());
    },
    post: (action, data = {}, token = '') => gas.ham({ action, token, data }),
  };
  return gas;
}

module.exports = { createGas, formatDate };
