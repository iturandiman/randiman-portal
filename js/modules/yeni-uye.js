/** Yeni üye başlangıç listesi: sıralı dört adım, sonunda WhatsApp ile hesap isteme. */
import { CONFIG } from '../config.js';
import { el, icon, mount, svg } from '../core/dom.js';
import { local } from '../core/store.js';
import { whatsappUrl } from '../core/teams.js';
import { button, confirm, notice, pageHead, toast } from '../core/ui.js';

const ADIMLAR = [
  { baslik: 'BAJA SAE sitesine kayıt ol', metin: 'bajasae.net\'te hesap oluştur ve İTÜ Randıman takımına katılma isteği gönder.', link: 'bajasae', buton: 'bajasae.net' },
  { baslik: 'Instagram\'dan takip et ve postları beğen', metin: '@iturandiman hesabını takip et, son paylaşımları beğen.', link: 'instagram', buton: 'Instagram' },
  { baslik: 'LinkedIn\'den takip et ve postları beğen', metin: 'İTÜ Randıman sayfasını takip et, son paylaşımları beğen.', link: 'linkedin', buton: 'LinkedIn' },
  { baslik: 'Üye bilgi formunu doldur', metin: 'Bilgilerini eksiksiz doldurup formu gönder.', link: 'uyeBilgiFormu', buton: 'Formu aç' },
];
const MESAJ = 'Merhaba, Randıman\'a yeni katıldım. 4 adımı tamamladım, portal için kullanıcı adı ve şifre alabilir miyim? Adım Soyadım: ';

/** Cihazdaki kayıt bozuk ya da eski biçimde olabilir. */
function oku() {
  const k = local.get('yeni-uye') || {};
  const biten = Math.min(ADIMLAR.length, Math.max(0, Math.trunc(Number(k.biten)) || 0));
  return { biten, acilan: Array.isArray(k.acilan) ? k.acilan.filter((i) => Number.isInteger(i) && i >= 0 && i < ADIMLAR.length) : [] };
}

// ---------- İlerleme pisti ----------

const DURAKLAR = [34, 108, 182, 256, 326];
const TUMSEKLER = [[64, 7, 6], [78, 10, 6], [145, 15, 11], [211, 6, 4], [221, 6, 4], [231, 6, 4], [291, 11, 8]];
const zemin = (x) => 56 - TUMSEKLER.reduce((t, [m, h, g]) => t + h * Math.exp(-(((x - m) / g) ** 2)), 0);
function yol(son) {
  let d = `M0 ${zemin(0).toFixed(1)}`;
  for (let x = 3; x < son; x += 3) d += `L${x} ${zemin(x).toFixed(1)}`;
  return `${d}L${son.toFixed(1)} ${zemin(son).toFixed(1)}`;
}

function arac() {
  const teker = (cx) => [svg('circle', { class: 'yu-teker', cx, cy: '31', r: '9' }), svg('circle', { class: 'yu-jant', cx, cy: '31', r: '3' })];
  return svg('g', null,
    svg('path', { class: 'yu-sasi', d: 'M6 25L58 23M8 25L5 16L19 15M19 25L24 6H38L45 22M24 6L21 15M38 6L33 15M45 22L60 19L58 23M19 15H45' }),
    svg('circle', { class: 'yu-kask', cx: '30', cy: '11', r: '3.8' }),
    teker('14'), teker('50'));
}

/** git(adim, animasyonlu): aracı ilgili durağa sürer. */
function pist() {
  const giden = svg('path', { class: 'yu-giden' });
  const arabaKonum = svg('g', null, arac());
  const noktalar = DURAKLAR.slice(1).map((x) => svg('circle', { class: 'yu-durak', cx: String(x), cy: String(zemin(x).toFixed(1)), r: '3.5' }));
  const kok = svg('svg', { class: 'yu-pist', viewBox: '0 0 360 70', 'aria-hidden': 'true', focusable: 'false' },
    svg('path', { class: 'yu-zemin', d: yol(360) }), giden,
    svg('path', { class: 'yu-direk', d: `M346 ${zemin(346).toFixed(1)}V20` }),
    svg('path', { class: 'yu-bayrak', d: 'M346 20h13v10h-13z' }),
    noktalar, arabaKonum);
  let x = DURAKLAR[0];
  let kare = 0;
  function ciz() {
    const egim = Math.atan2(zemin(x + 10) - zemin(x - 10), 20) * 180 / Math.PI;
    arabaKonum.setAttribute('transform', `translate(${x.toFixed(1)} ${zemin(x).toFixed(1)}) rotate(${egim.toFixed(1)}) scale(.78) translate(-32 -40)`);
    giden.setAttribute('d', yol(x));
  }
  return {
    el: kok,
    git(adim, animasyonlu) {
      cancelAnimationFrame(kare);
      noktalar.forEach((n, i) => n.classList.toggle('yu-durak--gecildi', i < adim));
      const hedef = DURAKLAR[adim];
      if (!animasyonlu || matchMedia('(prefers-reduced-motion: reduce)').matches) { x = hedef; ciz(); return; }
      const bas = x;
      const sure = 500 + Math.abs(hedef - bas) * 6;
      let t0 = 0;
      const ilerle = (an) => {
        t0 = t0 || an;
        const t = Math.min(1, (an - t0) / sure);
        x = bas + (hedef - bas) * (t < .5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2);
        ciz();
        if (t < 1) kare = requestAnimationFrame(ilerle);
      };
      kare = requestAnimationFrame(ilerle);
    },
    dur: () => cancelAnimationFrame(kare),
  };
}

// ---------- Ekran ----------

function sonKart(user) {
  const don = button({ metin: user ? 'Portala dön' : 'Üye Girişi\'ne dön', ikon: 'geri', href: user ? '#/genel' : '#/giris', blok: true });
  const bas = el('div', null,
    el('h2', { class: 'baslik-2' }, 'Tüm adımları tamamladın, teşekkürler!'),
    el('p', { class: 'kum' }, 'Takımla ilgili duyurular grup üzerinden yapılacak. Atölyede görüşürüz.'));
  if (user) return el('section', { class: 'kart kart--vurgu yu-son' }, bas, don);
  // Ülke kodlu TR numarası: 90 + 10 hane
  const numaraGecerli = /^90\d{10}$/.test(CONFIG.WHATSAPP_PHONE);
  return el('section', { class: 'kart kart--vurgu yu-son' }, bas,
    el('p', null, 'Portala girebilmek için WhatsApp\'tan bize ulaşıp nickname ve şifreni alman gerekiyor.'),
    numaraGecerli
      ? button({ metin: 'WhatsApp\'tan yaz', ikon: 'whatsapp', tur: 'whatsapp', href: whatsappUrl(MESAJ), blok: true, buyuk: true })
      : notice('WhatsApp numarası şu an ayarlı değil. Nickname ve şifre için takım yöneticilerinden birine ulaş.', 'warn'),
    don);
}

export default {
  title: 'Yeni üye',
  render(root, ctx) {
    let durum = oku();
    const kaydet = () => local.set('yeni-uye', durum);
    const yolPisti = pist();
    const sayac = el('p', { class: 'rozet rozet--orange yu-sayac', role: 'status' });
    const liste = el('ol', { class: 'yu-adimlar' });
    const son = el('div');
    const sifirlaBtn = button({ metin: 'İlerlemeyi sıfırla', ikon: 'yenile', tur: 'sade', onClick: sifirla });

    function adimOgesi(a, i) {
      const bitti = i < durum.biten;
      const simdi = i === durum.biten;
      const kilitli = i > durum.biten;
      const url = CONFIG.LINKS[a.link];
      let tamamla = null;
      let ipucu = null;
      // Bağlantı açılınca öğe yeniden kurulmaz; aksi halde tarayıcı tıklanan bağlantıyı izlemez.
      const acildi = (e) => {
        if (e.type === 'auxclick' && e.button !== 1) return;
        if (!durum.acilan.includes(i)) { durum.acilan.push(i); kaydet(); }
        if (tamamla) { tamamla.disabled = false; ipucu.hidden = true; }
      };
      const git = kilitli
        ? button({ metin: a.buton, ikon: 'kilit', disabled: true })
        : button({ metin: a.buton, ikon: 'disari', tur: simdi ? 'ana' : undefined, href: url, onClick: acildi });
      if (!kilitli) git.addEventListener('auxclick', acildi);
      if (simdi) {
        const acik = durum.acilan.includes(i);
        tamamla = button({ metin: 'Tamamladım', ikon: 'tamam', disabled: !acik, onClick: () => ilerle(i) });
        ipucu = el('p', { class: 'yu-ipucu', hidden: acik }, 'Önce linke tıklaman lazım');
      }
      return el('li', { class: ['yu-adim', bitti && 'yu-adim--bitti', simdi && 'yu-adim--simdi', kilitli && 'yu-adim--kilitli'], 'aria-current': simdi ? 'step' : null },
        el('span', { class: 'yu-no', 'aria-hidden': 'true' }, bitti ? icon('tamam') : i + 1),
        el('div', { class: 'yu-govde' },
          el('h2', { class: 'yu-baslik' }, a.baslik),
          el('p', { class: 'yu-metin' }, a.metin),
          el('div', { class: 'sira' }, git, tamamla,
            bitti && el('span', { class: 'rozet rozet--ok' }, icon('tamam'), 'Tamamlandı')),
          ipucu,
          kilitli && el('p', { class: 'yu-ipucu' }, 'Önceki adımı bitirince açılacak')));
    }

    function ciz(animasyonlu) {
      sayac.textContent = `${durum.biten}/${ADIMLAR.length} tamam`;
      mount(liste, ADIMLAR.map(adimOgesi));
      mount(son, durum.biten >= ADIMLAR.length && sonKart(ctx.user));
      sifirlaBtn.hidden = !durum.biten && !durum.acilan.length;
      yolPisti.git(durum.biten, animasyonlu);
    }

    function ilerle(i) {
      if (i !== durum.biten || !durum.acilan.includes(i)) return;
      durum.biten++;
      kaydet();
      ciz(true);
      const hedef = liste.querySelector('.yu-adim--simdi .btn') || son.querySelector('.btn');
      if (!hedef) return;
      hedef.focus({ preventScroll: true });
      (hedef.closest('.yu-adim') || son).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    async function sifirla() {
      const evet = await confirm({
        title: 'İlerleme sıfırlansın mı?', message: 'Tamamladığın adımlar silinir ve listeye baştan başlarsın.',
        ok: 'Sıfırla', danger: true,
      });
      if (!evet || ctx.signal.aborted) return;
      durum = { biten: 0, acilan: [] };
      local.remove('yeni-uye');
      ciz(true);
      toast('İlerleme sıfırlandı', { tur: 'info' });
    }

    root.append(el('div', { class: 'yu-duzen' },
      el('div', { class: 'yu-ust' },
        el('img', { class: 'yu-logo', src: 'assets/logo-beyaz.svg', alt: 'İTÜ Randıman', width: '69', height: '40' }),
        button({ metin: ctx.user ? 'Portala dön' : 'Üye Girişi', ikon: 'geri', tur: 'sade', href: ctx.user ? '#/genel' : '#/giris' })),
      el('div', { class: 'yu-bas' },
        pageHead({ baslik: 'Teşekkürler!', aciklama: 'Seni aramızda görmek bizi gerçekten mutlu ediyor. Her adımda önce linke tıkla, işini bitir, sonra "Tamamladım"a bas. Araç da her adımda bir sonraki durağa ilerleyecek.' }),
        sayac, yolPisti.el),
      el('div', { class: 'yu-akis' }, liste, son),
      el('div', { class: 'yu-alt' }, sifirlaBtn, el('p', { class: 'soluk kucuk' }, 'İTÜ Randıman Proje Takımı'))));
    ciz(false);

    return () => yolPisti.dur();
  },
};
