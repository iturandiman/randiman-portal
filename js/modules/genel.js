/** Genel ekran: karşılama, kişisel görev özeti, yaklaşan görevler ve genel araçlar. */
import { CONFIG } from '../config.js';
import { bugun, formatUzun, parse, teslimDurumu } from '../core/dates.js';
import { el, icon, mount, safeUrl } from '../core/dom.js';
import { haftaAdi, ozetMetni } from '../core/katilim.js';
import { hrefFor } from '../core/router.js';
import { onPushChange, pushDurumu, pushIzniIste } from '../core/push.js';
import { local, peek, query, subscribe } from '../core/store.js';
import { asilEkip, normMetin, ONCELIKLER } from '../core/teams.js';
import { bindQuery, busy, button, emptyState, kpi, kpiStrip, pageHead, section, skeleton, teslimRozeti, toast } from '../core/ui.js';
import { iosRehberiAc } from './profil.js';

const GRUP_SIRASI = { gecikti: 0, bugun: 1, yaklasti: 2, normal: 3, tarihsiz: 4 };

const ilkAd = (adSoyad) => String(adSoyad || '').trim().split(/\s+/)[0] || 'Üye';

const banaAtanan = (gorev, user) => {
  const ben = normMetin(user && user.adSoyad);
  return !!ben && (gorev.sorumlular || []).some((ad) => normMetin(ad) === ben);
};

const oncelikSirasi = (gorev) => {
  const i = ONCELIKLER.indexOf(gorev.oncelik);
  return i < 0 ? ONCELIKLER.length : i;
};

function yaklasanSirala(gorevler, bugunNo) {
  return gorevler
    .map((g, i) => ({
      g,
      i,
      grup: GRUP_SIRASI[teslimDurumu(g, bugunNo).kod] ?? 5,
      tarih: parse(g.sonTarih) ?? Number.MAX_SAFE_INTEGER,
    }))
    .sort((a, b) => a.grup - b.grup || a.tarih - b.tarih || oncelikSirasi(a.g) - oncelikSirasi(b.g) || a.i - b.i)
    .map((x) => x.g);
}

function gorevSatiri(g) {
  const teslim = teslimDurumu(g);
  return el('a', {
    class: ['satir', 'gn-gorev-satir', teslim.kod === 'gecikti' && 'gn-satir--acil'],
    href: hrefFor('isler', { gorev: g.id }),
  },
  el('span', { class: 'satir__govde' },
    el('span', { class: 'satir__baslik' }, g.gorev),
    el('span', { class: 'satir__alt' },
      el('span', null, g.ekip),
      el('span', null, g.sonTarih || 'Tarih yok'),
      el('span', null, g.durum))),
  el('span', { class: 'gn-gorev-satir__sag' }, teslimRozeti(g), el('span', { class: 'satir__ok' }, icon('ileri'))));
}

function aracSatiri({ baslik, alt, ikon, href, dis = false }) {
  return el('a', { class: 'satir', href, target: dis ? '_blank' : null },
    el('span', { class: 'satir__ikon' }, icon(ikon, { size: 22 })),
    el('span', { class: 'satir__govde' },
      el('span', { class: 'satir__baslik' }, baslik),
      el('span', { class: 'satir__alt' }, alt)),
    el('span', { class: 'satir__ok' }, icon(dis ? 'disari' : 'ileri')));
}

/** Kendi haftalık katılımı; veri gelince yazılır, ekranı bekletmez. */
function katilimBilgisi(ctx) {
  const kutu = el('span', null, 'Atölyede geçirdiğin gün ve saatler');
  const ciz = () => { const v = peek('attendance.mine'); if (v) mount(kutu, `${haftaAdi(v.bugun)} ${ozetMetni(v.ozet.hafta)}`); };
  ctx.signal.addEventListener('abort', subscribe('attendance.mine', {}, ciz), { once: true });
  ciz();
  query('attendance.mine').catch(() => {});
  return kutu;
}

function araclarBolumu(ctx) {
  const driveUrl = safeUrl(CONFIG.DRIVE.genel);
  const envanterUrl = safeUrl(CONFIG.LINKS.atolyeEnvanteri);
  const satirlar = [
    aracSatiri({ baslik: 'Fikir Havuzu', alt: 'İçerik önerileri ve paylaşım takibi', ikon: 'fikir', href: '#/fikir' }),
    aracSatiri({ baslik: 'Atölye İhtiyaç', alt: 'Eksik malzeme ve ekipman talepleri', ikon: 'anahtar', href: '#/atolye' }),
    envanterUrl && aracSatiri({ baslik: 'Atölye Envanteri', alt: 'Atölyedeki eşyalar, adetleri ve fotoğrafları', ikon: 'disli', href: envanterUrl, dis: true }),
    aracSatiri({ baslik: 'Atölye Katılımı', alt: katilimBilgisi(ctx), ikon: 'saat', href: '#/katilim' }),
    aracSatiri({ baslik: 'Sponsor Öner', alt: 'Firma öner, önerilerin durumunu gör', ikon: 'sponsor', href: '#/sponsor' }),
    driveUrl && aracSatiri({ baslik: 'Genel Drive', alt: 'Ortak belgeler ve takım klasörü', ikon: 'klasor', href: driveUrl, dis: true }),
  ].filter(Boolean);
  const liste = el('div', { class: 'liste' }, satirlar);
  ctx.bootstrap().then((b) => {
    if (ctx.signal.aborted || !safeUrl(b.ykDrive)) return;
    liste.append(aracSatiri({ baslik: 'Yönetim Kurulu Drive', alt: 'YK toplantı ve yönetim belgeleri', ikon: 'klasor', href: safeUrl(b.ykDrive), dis: true }));
  }).catch(() => {});
  return section({ baslik: 'Araçlar' }, liste);
}

const HATIRLATMA_ARASI = 7 * 864e5;

/** Bu cihazda bildirim kapalıysa açtırır. "Sonra" denirse bir hafta sorulmaz. */
function bildirimDaveti(signal) {
  const kutu = el('div');
  const ciz = () => {
    const d = pushDurumu();
    if (!['sorulmadi', 'kurulum-gerekli'].includes(d) || Date.now() - local.get('bildirim-sonra', 0) < HATIRLATMA_ARASI) { mount(kutu); return; }
    const ac = d === 'kurulum-gerekli'
      ? button({ metin: 'Nasıl eklenir?', ikon: 'anaEkran', tur: 'ana', onClick: iosRehberiAc })
      : button({ metin: 'Bildirimleri aç', ikon: 'zil', tur: 'ana', onClick: () => busy(ac, async () => {
        try { if (await pushIzniIste() === 'acik') toast('Bildirimler açıldı'); }
        catch { toast('Bildirim servisine ulaşılamadı. Reklam engelleyiciyi ve bağlantını kontrol et.', { tur: 'danger' }); }
      }) });
    mount(kutu, el('section', { class: 'kart gn-davet', 'aria-label': 'Bildirim daveti' },
      el('b', null, 'Bu cihazda bildirimler kapalı'),
      el('p', null, d === 'kurulum-gerekli'
        ? 'iPhone ve iPad\'de görev bildirimi almak için portalı ana ekrana ekle, sonra oradan açıp bildirimlere izin ver.'
        : 'Sana görev atanınca telefonuna haber gelsin.'),
      el('div', { class: 'sira' }, ac, button({ metin: 'Sonra', tur: 'sade', onClick: () => { local.set('bildirim-sonra', Date.now()); ciz(); } }))));
  };
  ciz();
  signal.addEventListener('abort', onPushChange(ciz), { once: true });
  return kutu;
}

export default {
  title: 'Genel',
  render(root, ctx) {
    const { user } = ctx;
    const bugunNo = bugun();
    const ekip = asilEkip(user);
    const gorevAlani = el('div', { class: 'yigin' });

    root.append(
      pageHead({
        baslik: `Merhaba, ${ilkAd(user.adSoyad)}`,
        aciklama: [ekip, formatUzun(bugunNo)].filter(Boolean).join(' · '),
      }),
      bildirimDaveti(ctx.signal),
      gorevAlani,
      araclarBolumu(ctx),
    );

    bindQuery(gorevAlani, {
      action: 'tasks.list',
      signal: ctx.signal,
      iskelet: el('div', { class: 'yigin' }, skeleton('kpi', 3), skeleton('liste', 3)),
      render({ items = [] }) {
        const bugunGun = bugun();
        const kendi = items.filter((g) => banaAtanan(g, user));
        const kendiAcik = kendi.filter((g) => g.durum !== 'Tamamlandı' && g.durum !== 'İptal');
        const ekipAcikSayi = items.filter((g) => g.durum !== 'Tamamlandı' && g.durum !== 'İptal').length;

        let geciken = 0;
        let bugunTeslim = 0;
        let yaklasan = 0;
        for (const g of kendiAcik) {
          const { kod } = teslimDurumu(g, bugunGun);
          if (kod === 'gecikti') geciken++;
          else if (kod === 'bugun') bugunTeslim++;
          else if (kod === 'yaklasti') yaklasan++;
        }

        const ozetSerit = kpiStrip([
          kpi({
            etiket: 'Açık görevlerin', deger: String(kendiAcik.length),
            alt: ekipAcikSayi > kendiAcik.length ? `Kapsamda ${ekipAcikSayi} açık` : null,
            href: '#/isler',
          }),
          kpi({
            etiket: 'Geciken', deger: String(geciken),
            ton: geciken ? 'danger' : '', href: '#/isler',
          }),
          kpi({
            etiket: 'Yaklaşan', deger: String(yaklasan),
            alt: bugunTeslim ? `Ayrıca ${bugunTeslim} bugün teslim` : '3 gün içinde',
            ton: yaklasan ? 'warn' : '', href: '#/isler',
          }),
        ]);

        const ilkBes = yaklasanSirala(kendiAcik, bugunGun).slice(0, 5);
        const listeIcerik = ilkBes.length
          ? el('div', { class: 'liste' }, ilkBes.map(gorevSatiri))
          : emptyState({
            ikon: 'isler',
            baslik: 'Sana atanmış açık görev yok',
            metin: ekipAcikSayi
              ? `Kapsamındaki ekiplerde ${ekipAcikSayi} açık görev var. Tümünü İş Takip'te görebilirsin.`
              : 'Yeni bir görev atandığında burada görünür.',
            eylem: button({ metin: "İş Takip'e git", href: '#/isler' }),
          });

        return [
          ozetSerit,
          section({
            baslik: 'Yaklaşan görevlerin',
            eylem: button({ metin: 'Tümü', tur: 'sade', href: '#/isler' }),
          }, listeIcerik),
        ];
      },
    });
  },
};
