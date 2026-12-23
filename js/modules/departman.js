/** Departman ekranı: ekip KPI özeti, İş Takip görünümleri, rol bazlı araçlar ve Drive bağlantıları. */
import { CONFIG } from '../config.js';
import { bugun, teslimDurumu } from '../core/dates.js';
import { el, icon, mount, safeUrl } from '../core/dom.js';
import { hrefFor } from '../core/router.js';
import { asilEkip, EKIP_ADLARI, isOrgYetkili, isYK } from '../core/teams.js';
import { badge, bindQuery, button, kpi, kpiStrip, pageHead, section, skeleton } from '../core/ui.js';

function baglantiSatiri({ baslik, alt, ikon, href, dis = false }) {
  return el('a', { class: 'satir', href, target: dis ? '_blank' : null },
    el('span', { class: 'satir__ikon' }, icon(ikon, { size: 22 })),
    el('span', { class: 'satir__govde' },
      el('span', { class: 'satir__baslik' }, baslik),
      alt && el('span', { class: 'satir__alt' }, alt)),
    el('span', { class: 'satir__ok' }, icon(dis ? 'disari' : 'ileri')));
}

function driveSatirlari(user, ykDrive) {
  const yk = isYK(user);
  const adaylar = yk ? [
    { baslik: 'Genel Drive', alt: 'Ortak takım klasörü', url: CONFIG.DRIVE.genel },
    { baslik: 'Mekanik Drive', alt: 'Şasi, taşıt dinamiği ve güç aktarım', url: CONFIG.DRIVE.mekanik },
    { baslik: 'Elektronik & Yazılım Drive', alt: 'Devre, yazılım ve telemetri', url: CONFIG.DRIVE.elektronik },
    { baslik: 'PR / Etkinlik Drive', alt: 'Organizasyon, içerik ve etkinlik', url: CONFIG.DRIVE.organizasyon },
  ] : user.anaDepartman === 'Mekanik' ? [
    { baslik: 'Mekanik Drive', alt: 'Departman çizim ve klasörleri', url: CONFIG.DRIVE.mekanik },
  ] : user.anaDepartman === 'Elektronik & Yazılım' ? [
    { baslik: 'Elektronik & Yazılım Drive', alt: 'Departman dosya ve klasörleri', url: CONFIG.DRIVE.elektronik },
  ] : user.anaDepartman === 'Organizasyon' ? [
    { baslik: 'PR / Etkinlik Drive', alt: 'Organizasyon, içerik ve etkinlik dosyaları', url: CONFIG.DRIVE.organizasyon },
  ] : [];

  // Adresi yalnızca YK ve kaptana sunucu gönderir.
  if (ykDrive) adaylar.push({ baslik: 'Yönetim Kurulu Drive', alt: 'YK toplantı ve yönetim belgeleri', url: ykDrive });

  return adaylar
    .filter((d) => safeUrl(d.url))
    .map((d) => baglantiSatiri({ baslik: d.baslik, alt: d.alt, ikon: 'klasor', href: d.url, dis: true }));
}

function aracSatirlari(user) {
  const yk = isYK(user);
  const org = isOrgYetkili(user);
  if (!org) return [];

  const liste = [];
  if (yk) {
    liste.push(baglantiSatiri({ baslik: 'Finans', alt: 'Kasalar, gelir, harcama ve transferler', ikon: 'finans', href: '#/finans' }));
  }
  liste.push(
    baglantiSatiri({ baslik: 'Şirketler', alt: 'Bütün firmalar, üye önerileri ve şirket sayfaları', ikon: 'sirket', href: '#/sirketler' }),
    baglantiSatiri({ baslik: 'Mail Bulucu', alt: 'Şirket iletişim kişilerini topla ve yönet', ikon: 'mail', href: '#/mail-bulucu' }),
    baglantiSatiri({ baslik: 'Fikir Havuzu yönetimi', alt: 'İçerik fikirlerinin durumunu ve materyallerini düzenle', ikon: 'fikir', href: '#/fikir' }),
  );
  if (yk) {
    liste.push(baglantiSatiri({ baslik: 'Atölye İhtiyaç', alt: 'Malzeme taleplerini onayla ve takip et', ikon: 'anahtar', href: '#/atolye' }));
  }
  return liste;
}

function ekipOzeti(items, bugunNo) {
  const satirlar = EKIP_ADLARI.map((ekipAdi) => {
    const ekipIsleri = items.filter((g) => g.ekip === ekipAdi);
    let acik = 0;
    let geciken = 0;
    for (const g of ekipIsleri) {
      if (g.durum === 'Tamamlandı' || g.durum === 'İptal') continue;
      acik++;
      if (teslimDurumu(g, bugunNo).kod === 'gecikti') geciken++;
    }
    return el('a', { class: 'satir dp-ekip-satir', href: hrefFor('isler', { gorunum: 'liste', ekip: ekipAdi }) },
      el('span', { class: 'satir__govde' },
        el('span', { class: 'satir__baslik' }, ekipAdi)),
      el('span', { class: 'dp-ekip-rozet' },
        badge(`${acik} açık`, acik ? 'info' : ''),
        geciken > 0 && badge(`${geciken} geciken`, 'danger', 'uyari')),
      el('span', { class: 'satir__ok' }, icon('ileri')));
  });
  return section({
    baslik: 'Ekip bazında görev özeti',
    eylem: button({ metin: "İş Takip'i aç", tur: 'sade', href: hrefFor('isler', { gorunum: 'liste' }) }),
  }, el('div', { class: 'liste' }, satirlar));
}

export default {
  title: (ctx) => asilEkip(ctx.user) || 'Departman',
  render(root, ctx) {
    const { user } = ctx;
    const yk = isYK(user);
    const baslik = asilEkip(user) || 'Departman';
    const aciklama = yk
      ? (baslik === 'Yönetim Kurulu' ? 'Tüm ekipler, araçlar ve yönetim özeti.' : 'Yönetim Kurulu yetkisi · Tüm ekipler ve araçlar.')
      : `${user.rol} · Ekip kısayolları ve görev özeti.`;

    const gorevAlani = el('div', { class: 'yigin' });

    const isTakipBolumu = section({ baslik: 'İş Takip' },
      el('div', { class: 'liste' }, [
        baglantiSatiri({ baslik: 'Liste görünümü', alt: 'Filtrele, ara ve durum güncelle', ikon: 'isler', href: hrefFor('isler', { gorunum: 'liste' }) }),
        baglantiSatiri({ baslik: 'Haftalık plan', alt: 'Ekiplerin haftalık iş dağılımı', ikon: 'haftalik', href: hrefFor('isler', { gorunum: 'haftalik' }) }),
        baglantiSatiri({ baslik: 'Aylık takvim', alt: 'Teslim tarihlerini takvimde gör', ikon: 'takvim', href: hrefFor('isler', { gorunum: 'aylik' }) }),
        baglantiSatiri({ baslik: 'Çizelge', alt: 'Kim, ne zamandan ne zamana', ikon: 'cizelge', href: hrefFor('isler', { gorunum: 'cizelge' }) }),
      ]));

    const araclar = aracSatirlari(user);
    const aracBolumu = araclar.length
      ? section({ baslik: yk ? 'Yönetim ve takım araçları' : 'Organizasyon araçları' }, el('div', { class: 'liste' }, araclar))
      : null;

    const altKutu = el('div');
    const altCiz = (ykDrive) => {
      const drivelar = driveSatirlari(user, ykDrive);
      const driveBolumu = drivelar.length
        ? section({ baslik: yk ? 'Departman Drive klasörleri' : 'Drive' }, el('div', { class: 'liste' }, drivelar))
        : null;
      const altBolumler = [isTakipBolumu, aracBolumu, driveBolumu].filter(Boolean);
      altKutu.className = altBolumler.length > 1 ? 'dp-izgara' : 'dp-tek';
      mount(altKutu, altBolumler);
    };
    altCiz('');
    ctx.bootstrap().then((b) => { if (b.ykDrive && !ctx.signal.aborted) altCiz(b.ykDrive); }).catch(() => {});

    root.append(
      pageHead({ baslik, aciklama }),
      gorevAlani,
      altKutu,
    );

    bindQuery(gorevAlani, {
      action: 'tasks.list',
      signal: ctx.signal,
      iskelet: yk
        ? el('div', { class: 'yigin' }, skeleton('kpi', 4), skeleton('liste', 4))
        : skeleton('kpi', 4),
      render({ items = [] }) {
        const bugunNo = bugun();
        let acik = 0;
        let geciken = 0;
        let bugunTeslim = 0;
        let yaklasan = 0;
        let tamamlanan = 0;

        for (const g of items) {
          if (g.durum === 'İptal') continue;
          if (g.durum === 'Tamamlandı') { tamamlanan++; continue; }
          acik++;
          const { kod } = teslimDurumu(g, bugunNo);
          if (kod === 'gecikti') geciken++;
          else if (kod === 'bugun') bugunTeslim++;
          else if (kod === 'yaklasti') yaklasan++;
        }

        const hedef = hrefFor('isler', { gorunum: 'liste' });
        const ozet = kpiStrip([
          kpi({ etiket: 'Açık görev', deger: String(acik), href: hedef }),
          kpi({ etiket: 'Geciken', deger: String(geciken), ton: geciken ? 'danger' : '', href: hedef }),
          kpi({
            etiket: 'Yaklaşan', deger: String(yaklasan),
            alt: bugunTeslim ? `Ayrıca ${bugunTeslim} bugün teslim` : '3 gün içinde',
            ton: yaklasan ? 'warn' : '', href: hedef,
          }),
          kpi({ etiket: 'Tamamlanan', deger: String(tamamlanan), ton: tamamlanan ? 'ok' : '', href: hedef }),
        ]);

        return yk ? [ozet, ekipOzeti(items, bugunNo)] : ozet;
      },
    });
  },
};
