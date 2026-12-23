/** Üye girişi ve girişsiz kullanıcının ilk ekranı. */
import { CONFIG } from '../config.js';
import { hataMesaji } from '../core/api.js';
import { login } from '../core/auth.js';
import { el, icon, mount, svg } from '../core/dom.js';
import { normMetin } from '../core/teams.js';
import { busy, button, createForm, notice, pageHead } from '../core/ui.js';
import { kurulumSatiri } from './profil.js';

const BAGLANTILAR = [
  { anahtar: 'basvuruFormu', metin: 'Yeni Üye Başvuru Formu', ikon: 'form' },
  { anahtar: 'instagram', metin: 'Instagram', ikon: 'instagram' },
  { anahtar: 'linkedin', metin: 'LinkedIn', ikon: 'linkedin' },
  { anahtar: 'bajasae', metin: 'bajasae.net', ikon: 'disari' },
  { anahtar: 'kuralKitapcigi', metin: 'Kural Kitapçığı', ikon: 'kural' },
];

// Giriş rotadan çıkıp dönülse de bekleme süresi korunur (nickname → bitiş anı).
const beklemeler = new Map();
const sureMetni = (sn) => `${Math.floor(sn / 60)}:${String(sn % 60).padStart(2, '0')}`;

/** Arazi profili: yalnızca süs. */
const arazi = () => svg('svg', { class: 'gr-arazi', viewBox: '0 0 400 80', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' },
  svg('path', { class: 'gr-arazi__dolgu', d: 'M0 62 L38 60 L60 44 L84 58 L118 56 L150 30 L168 30 L196 61 L232 58 L244 48 L256 58 L268 46 L282 59 L320 56 L352 34 L400 52 V80 H0 Z' }),
  svg('path', { class: 'gr-arazi__cizgi', d: 'M0 62 L38 60 L60 44 L84 58 L118 56 L150 30 L168 30 L196 61 L232 58 L244 48 L256 58 L268 46 L282 59 L320 56 L352 34 L400 52' }));

export default {
  title: 'Üye Girişi',
  render(root) {
    const uyari = el('div', { role: 'alert' });
    const sayac = el('p', { class: 'gr-sayac sayi', hidden: true });
    const gonder = button({ metin: 'Giriş yap', tur: 'ana', type: 'submit', blok: true, buyuk: true });
    const bagli = !!CONFIG.API_URL;
    let zamanlayici = 0;

    const form = createForm([
      { ad: 'nickname', etiket: 'Nickname', tur: 'text', zorunlu: true, enCok: 60, autocomplete: 'username' },
      { ad: 'sifre', etiket: 'Şifre', tur: 'password', zorunlu: true, enCok: 100, autocomplete: 'current-password' },
    ], {
      onSubmit: () => busy(gonder, async () => {
        if (!bagli || kalanSn() > 0) return;
        mount(uyari);
        if (!form.validate()) return;
        const v = form.values();
        try {
          await login(v.nickname, v.sifre);
        } catch (err) {
          if (err.alan && form.setErrors({ [err.alan]: err.message })) return;
          mount(uyari, notice(hataMesaji(err), 'danger'));
          const bekle = err.code === 'RATE_LIMITED' && err.detay ? Number(err.detay.bekleSn) : 0;
          if (bekle > 0) {
            beklemeler.set(normMetin(v.nickname), Date.now() + bekle * 1000);
            say();
          } else if (err.code === 'INVALID_CREDENTIALS') {
            form.alanlar.sifre.input.select();
            form.alanlar.sifre.input.focus();
          }
        }
      }),
    });
    form.el.append(sayac, gonder);

    function kalanSn() {
      const son = beklemeler.get(normMetin(form.alanlar.nickname.get())) || 0;
      return Math.max(0, Math.ceil((son - Date.now()) / 1000));
    }
    /** Bekleme yazılan nickname'e aittir; başka nickname yazılınca buton açılır. */
    function say() {
      clearTimeout(zamanlayici);
      const sn = kalanSn();
      gonder.disabled = !bagli || sn > 0;
      sayac.hidden = !sn;
      sayac.textContent = sn ? `Tekrar denemek için kalan süre: ${sureMetni(sn)}` : '';
      if (sn) zamanlayici = setTimeout(say, 500);
      else if (beklemeler.delete(normMetin(form.alanlar.nickname.get()))) mount(uyari);
    }
    form.alanlar.nickname.input.addEventListener('input', say);
    say();

    const kurulum = kurulumSatiri();
    const baglantilar = BAGLANTILAR.filter((b) => CONFIG.LINKS[b.anahtar]);

    root.append(el('div', { class: 'gr-duzen' },
      el('div', { class: 'gr-marka' },
        el('img', { class: 'gr-logo', src: 'assets/logo-beyaz.svg', alt: 'İTÜ Randıman', width: '208', height: '120' }),
        el('p', { class: 'gr-marka__alt' }, 'Baja SAE takım portalı'),
        arazi()),
      el('div', { class: 'gr-ana' },
        el('section', { class: 'gr-kutu pahli' },
          pageHead({ baslik: 'Üye Girişi' }),
          !bagli && notice('Portal henüz sunucuya bağlanmadı, bu yüzden giriş yapılamıyor. Yönetici js/config.js dosyasına Web App adresini eklemeli.', 'warn'),
          uyari,
          form.el),
        el('a', { class: 'gr-yeni', href: './yeni-uye/' },
          el('span', { class: 'gr-yeni__metin' },
            el('b', null, 'Yeni Üyeyim'),
            el('span', null, 'Başlangıç adımları ve hesap alma')),
          icon('ileri', { size: 24 })),
        kurulum.el),
      el('nav', { class: 'gr-linkler', 'aria-label': 'Dış bağlantılar' },
        el('ul', null, baglantilar.map((b) => el('li', null,
          el('a', { class: 'gr-link', href: CONFIG.LINKS[b.anahtar], target: '_blank' }, icon(b.ikon), el('span', null, b.metin))))))));

    return () => { clearTimeout(zamanlayici); kurulum.birak(); };
  },
};
