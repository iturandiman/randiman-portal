/** Profil: kimlik, bildirim izni, uygulama kurulumu ve çıkış. Kurulum parçaları giriş ekranında da kullanılır. */
import { logout } from '../core/auth.js';
import { el, icon, mount } from '../core/dom.js';
import { kurulumDurumu, kurulumIste, onKurulumChange, onPushChange, pushDurumu, pushIzniIste, pushKapat } from '../core/push.js';
import { local } from '../core/store.js';
import { silmeleriBitir } from '../core/sil.js';
import { asilEkip } from '../core/teams.js';
import { badge, busy, button, confirm, infoList, notice, openSheet, pageHead, personMark, section, segment, toast } from '../core/ui.js';

const IOS_ADIMLARI = [
  { ikon: 'paylas', baslik: 'Paylaş simgesine dokun', alt: 'Safari\'de ekranın altında (iPad\'de üstte) durur.' },
  { ikon: 'anaEkran', baslik: '"Ana Ekrana Ekle"yi seç', alt: 'Görmüyorsan açılan listeyi yukarı kaydır.' },
  { ikon: 'tamam', baslik: '"Ekle"ye dokun', alt: 'Portalı ana ekrandaki Randıman simgesinden aç.' },
];

const iosAdimlari = () => el('ol', { class: 'liste pf-adimlar' }, IOS_ADIMLARI.map((a, i) =>
  el('li', { class: 'satir' },
    el('span', { class: 'pf-adim__no', 'aria-hidden': 'true' }, i + 1),
    el('span', { class: 'satir__govde' }, el('span', { class: 'satir__baslik' }, a.baslik), el('span', { class: 'satir__alt' }, a.alt)),
    el('span', { class: 'pf-adim__ikon' }, icon(a.ikon, { size: 28 })))));

async function kur(btn) {
  await busy(btn, async () => {
    try {
      if (await kurulumIste()) toast('Uygulama kuruluyor');
    } catch {
      toast('Kurulum başlatılamadı. Tarayıcı menüsünden "Uygulamayı yükle"yi dene.', { tur: 'danger' });
    }
  });
}

const kurButonu = (metin) => {
  const b = button({ metin, ikon: 'indir', tur: 'ana', onClick: () => kur(b) });
  return b;
};

export const iosRehberiAc = () => openSheet({ title: 'Ana ekrana ekle', subtitle: 'iPhone ve iPad', body: iosAdimlari() });

/**
 * Kapatılabilir küçük kurulum satırı (giriş ekranı). Kurulamıyorsa ya da kapatıldıysa boş kalır.
 * Dönen `birak` dinleyiciyi kaldırır.
 */
export function kurulumSatiri() {
  const kutu = el('div', { class: 'pf-satir-kutu' });
  function ciz() {
    const d = kurulumDurumu();
    if (local.get('kurulum-gizle') || (d !== 'ios' && d !== 'hazir')) { mount(kutu); return; }
    mount(kutu, el('div', { class: 'pf-satir' },
      icon('anaEkran'),
      el('span', { class: 'pf-satir__metin' }, 'Uygulama olarak ekle'),
      d === 'ios' ? button({ metin: 'Nasıl?', tur: 'sade', onClick: iosRehberiAc }) : kurButonu('Kur'),
      button({ tur: 'ikon', ikon: 'kapat', etiket: 'Kurulum önerisini kapat', onClick: () => { local.set('kurulum-gizle', true); ciz(); } })));
  }
  ciz();
  return { el: kutu, birak: onKurulumChange(ciz) };
}

function kurulumBolumu() {
  const d = kurulumDurumu();
  if (d === 'kurulu') return notice('Portal bu cihazda uygulama olarak kurulu.', 'ok');
  if (d === 'ios') return el('div', { class: 'yigin yigin--dar' }, el('p', { class: 'kum' }, 'iPhone ve iPad\'de kurulum üç adım:'), iosAdimlari());
  if (d === 'hazir') {
    return el('div', { class: 'kart pf-kart' },
      el('p', null, 'Portalı bu cihaza uygulama olarak kurabilirsin. Kendi simgesiyle, tarayıcı çubuğu olmadan açılır.'),
      kurButonu('Uygulamayı kur'));
  }
  return el('div', { class: 'kart pf-kart' },
    el('p', { class: 'kum' }, 'Bu tarayıcı şu an kurulum penceresi sunmuyor. Portal kurulu değilse tarayıcı menüsündeki "Uygulamayı yükle" ya da "Ana ekrana ekle" seçeneğine bak.'));
}

/** Genel sayfasındaki davette de kullanılır. */
export function bildirimAcDugmesi() {
  const ac = button({ metin: 'Bildirimleri aç', ikon: 'zil', tur: 'ana', onClick: () => busy(ac, async () => {
    try {
      const d = await pushIzniIste();
      if (d === 'acik') toast('Bildirimler açıldı');
      if (d === 'aciliyor') toast('Bildirimler açılıyor, yarım dakika sürebilir');
    } catch {
      toast('Bildirim servisine ulaşılamadı. Reklam engelleyiciyi ve bağlantını kontrol et.', { tur: 'danger' });
    }
  }) });
  return ac;
}

function bildirimBolumu() {
  const d = pushDurumu();
  const kart = (rozet, metin, eylem) => el('div', { class: 'kart pf-kart' }, rozet, el('p', null, metin), eylem);
  if (d === 'kapali') {
    return kart(badge('Henüz açılmadı', '', 'bilgi'),
      'Anlık bildirimler portalda henüz kullanıma açılmadı. Senin yapman gereken bir şey yok; yeni görevleri zil simgesinden takip edebilirsin.');
  }
  if (d === 'desteklenmiyor') {
    return kart(badge('Desteklenmiyor', '', 'bilgi'),
      'Bu tarayıcı anlık bildirimi desteklemiyor. Yeni görevleri zil simgesinden takip edebilirsin.');
  }
  if (d === 'kurulum-gerekli') {
    return kart(badge('Önce kurulum', 'warn', 'uyari'),
      'iPhone ve iPad\'de bildirim alabilmek için portalı önce ana ekrana ekle, sonra oradan açıp bu ekrana gel.',
      button({ metin: 'Nasıl eklenir?', ikon: 'anaEkran', onClick: iosRehberiAc }));
  }
  if (d === 'acik') {
    const kapat = button({ metin: 'Bildirimleri kapat', ikon: 'kapat', onClick: () => busy(kapat, async () => {
      try { if (await pushKapat() === 'kapatildi') toast('Bildirimler bu cihazda kapatıldı'); }
      catch { toast('Bildirimler kapatılamadı. Bağlantını kontrol edip tekrar dene.', { tur: 'danger' }); }
    }) });
    return kart(badge('Açık', 'ok', 'tamam'), 'Sana ya da ekibine görev atanınca bu cihaza bildirim gelir. Gelmiyorsa kapatıp yeniden aç, kayıt sıfırlanır.', kapat);
  }
  if (d === 'engelli') {
    return kart(badge('Engelli', 'danger', 'uyari'),
      'Bildirim izni bu tarayıcıda kapalı. Açmak için tarayıcının site ayarlarından bildirimlere izin ver, sonra sayfayı yenile.');
  }
  const ac = bildirimAcDugmesi();
  return kart(badge('Kapalı', '', 'zil'), d === 'kapatildi' ? 'Bu cihazda kapattın. Görevleri zilden görmeye devam edersin.' : 'Görev atanınca ve teslim tarihi yaklaşınca haber almak için izin ver.', ac);
}

async function cikis() {
  const evet = await confirm({
    title: 'Çıkış yapılsın mı?', message: 'Tekrar girmek için nickname ve şifren gerekecek.',
    ok: 'Çıkış yap', danger: true,
  });
  if (evet) { await silmeleriBitir(); await logout(); }
}

const TEMALAR = [{ deger: 'sistem', metin: 'Sistem' }, { deger: 'acik', metin: 'Aydınlık' }, { deger: 'koyu', metin: 'Koyu' }];

export default {
  title: 'Profil',
  render(root, ctx) {
    const u = ctx.user;
    const bildirim = el('div');
    const kurulum = el('div');
    const cizBildirim = () => {
      const odakta = bildirim.contains(document.activeElement);
      mount(bildirim, bildirimBolumu());
      if (odakta) bildirim.querySelector('button')?.focus({ preventScroll: true });
    };
    const cizKurulum = () => { mount(kurulum, kurulumBolumu()); cizBildirim(); };
    cizKurulum();

    root.append(
      pageHead({ baslik: 'Profil' }),
      el('div', { class: 'pf-duzen' },
        el('div', { class: 'pf-sutun' },
          el('div', { class: 'kart pf-kimlik' },
            el('div', { class: 'pf-kimlik__ust' }, personMark(u.adSoyad),
              el('div', { class: 'esne' },
                el('h2', { class: 'baslik-2 kir' }, u.adSoyad),
                el('p', { class: 'soluk kucuk kir' }, u.nickname)),
              badge(u.rol, u.rol === 'Üye' ? '' : 'orange')),
            infoList([
              { etiket: 'Departman', deger: u.anaDepartman === 'YK' ? 'Yönetim Kurulu' : u.anaDepartman },
              { etiket: 'Ekip', deger: asilEkip(u) },
              { etiket: 'Gördüğün ekipler', deger: (u.ekipler || []).join(', '), tam: true },
            ])),
          button({ metin: 'Çıkış yap', ikon: 'cikis', tur: 'tehlike', onClick: cikis, sinif: 'pf-cikis' })),
        el('div', { class: 'pf-sutun' },
          section({ baslik: 'Görünüm' }, el('div', { class: 'kart yigin yigin--dar' },
            segment({ etiket: 'Tema', deger: window.rpTema.secim(), secenekler: TEMALAR, onChange: (v) => window.rpTema.ayarla(v) }).el,
            el('p', { class: 'soluk kucuk' }, 'Sistem, telefonunun ya da bilgisayarının temasını izler.'))),
          section({ baslik: 'Bildirimler' }, bildirim),
          section({ baslik: 'Uygulama' }, kurulum))));

    const birakPush = onPushChange(cizBildirim);
    const birakKurulum = onKurulumChange(cizKurulum);
    return () => { birakPush(); birakKurulum(); };
  },
};
