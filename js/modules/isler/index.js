/** İş Takip: Liste / Haftalık / Aylık / Çizelge görünümleri (docs/SOZLESME.md 1.8, 3.1-3.3). */
import { el, mount } from '../../core/dom.js';
import { bugun } from '../../core/dates.js';
import { query, local } from '../../core/store.js';
import { GOREV_DURUMLARI, ONCELIKLER, gorevAcabilir, gorunurEkipler } from '../../core/teams.js';
import { bindQuery, button, chips, emptyState, kpi, kpiStrip, pageHead, searchBox, segment, skeleton, toast } from '../../core/ui.js';
import { TESLIM_SUZGEC, listeGorunumu } from './liste.js';
import { haftalikGorunumu } from './haftalik.js';
import { aylikGorunumu } from './aylik.js';
import { cizelgeGorunumu } from './cizelge.js';
import { openCreate, openDetail, openDurum } from './form.js';

export { openCreate };

const GORUNUMLER = {
  liste: { metin: 'Liste', ikon: 'isler', ciz: listeGorunumu },
  haftalik: { metin: 'Haftalık', ikon: 'haftalik', ciz: haftalikGorunumu },
  aylik: { metin: 'Aylık', ikon: 'takvim', ciz: aylikGorunumu },
  cizelge: { metin: 'Çizelge', ikon: 'cizelge', ciz: cizelgeGorunumu },
};
const gecerli = (ad) => Object.prototype.hasOwnProperty.call(GORUNUMLER, ad);

let ekran = null; // ekrandaki örnek; onQuery buraya iletir

function kur(root, ctx) {
  const { user } = ctx;
  const ekipler = gorunurEkipler(user);
  const acabilir = gorevAcabilir(user);
  const genisEkran = matchMedia('(min-width: 768px)');
  const genisTakvim = matchMedia('(min-width: 1024px)'); // daha darda gün hücresine görev adı sığmaz
  const durum = {
    gorunum: '', ekip: '', teslim: '', gorevDurumu: '', oncelik: '', bana: false, ara: '', sinir: 100,
    hafta: null, gun: null, cizelge: null, acikHucreler: new Set(),
  };
  durum.gorunum = gecerli(ctx.query.gorunum) ? ctx.query.gorunum : local.get('isler-gorunum', 'liste');
  if (!gecerli(durum.gorunum)) durum.gorunum = 'liste';

  const kpiKutu = el('div', { class: 'tk-kpi' });
  const icerik = el('div', { class: 'tk-icerik' });
  let odakIstegi = '';
  let veri = null;

  const gorunumSec = segment({
    etiket: 'Görünüm', deger: durum.gorunum,
    secenekler: Object.entries(GORUNUMLER).map(([deger, g]) => ({ deger, metin: g.metin, ikon: g.ikon })),
    onChange: (v) => { local.set('isler-gorunum', v); gorunumAc(v); adresiEsitle(); },
  });

  const ekipSec = ekipler.length > 1 && chips({
    etiket: 'Ekip', kaydir: true, deger: '',
    secenekler: [{ deger: '', metin: 'Tüm ekipler' }, ...ekipler.map((e) => ({ deger: e, metin: e }))],
    onChange: (v) => { durum.ekip = v; durum.sinir = 100; ciz(); },
  });

  const suz = (alan, deger) => { durum[alan] = deger; durum.sinir = 100; ciz(); };
  const arama = searchBox({ yerTutucu: 'Görev ya da kişi ara', onInput: (v) => suz('ara', v) });
  const secim = (alan, etiket, hepsi, degerler) => el('select', {
    class: 'girdi', 'aria-label': etiket, on: { change: (e) => suz(alan, e.target.value) },
  }, el('option', { value: '' }, hepsi), degerler.map((d) => el('option', { value: d }, d)));
  const durumSecimi = secim('gorevDurumu', 'Durum filtresi', 'Her durum', GOREV_DURUMLARI);
  const oncelikSecimi = secim('oncelik', 'Öncelik filtresi', 'Her öncelik', ONCELIKLER);
  const banaDugmesi = el('button', {
    type: 'button', class: 'chip', 'aria-pressed': 'false',
    on: { click: () => { banaDugmesi.setAttribute('aria-pressed', String(!durum.bana)); suz('bana', !durum.bana); } },
  }, 'Bana atanan');
  // Telefonda yalnızca arama görünür; diğer süzgeçler bu düğmeyle açılır, ilk görev ekranda kalır.
  const suzgecDugmesi = button({
    metin: 'Filtreler', ikon: 'filtre', sinif: 'tk-suzgec__ac',
    onClick: () => suzgecDugmesi.setAttribute('aria-expanded', String(suzgecler.classList.toggle('tk-suzgec--acik'))),
  });
  suzgecDugmesi.setAttribute('aria-expanded', 'false');
  const suzgecler = el('div', { class: 'tk-suzgec' }, arama.el, suzgecDugmesi, durumSecimi, oncelikSecimi, banaDugmesi);
  function suzgecSayisi() {
    const n = [durum.gorevDurumu, durum.oncelik, durum.bana].filter(Boolean).length;
    suzgecDugmesi.querySelector('span').textContent = n ? `Filtreler (${n})` : 'Filtreler';
  }

  function suzgecleriEsitle() {
    durumSecimi.value = durum.gorevDurumu;
    oncelikSecimi.value = durum.oncelik;
    banaDugmesi.setAttribute('aria-pressed', String(durum.bana));
    arama.input.value = durum.ara;
  }
  function temizle() {
    Object.assign(durum, { ekip: '', teslim: '', gorevDurumu: '', oncelik: '', bana: false, ara: '', sinir: 100 });
    if (ekipSec) ekipSec.set('');
    suzgecleriEsitle();
    ciz();
  }

  /** KPI'ya ya da "listede göster"e dokunma: diğer filtreler sıfırlanır, böylece sayı listeyle tutar. */
  function listede(teslim) {
    Object.assign(durum, { teslim, gorevDurumu: '', oncelik: '', bana: false, ara: '', sinir: 100 });
    suzgecleriEsitle();
    if (durum.gorunum === 'liste') ciz();
    else { gorunumAc('liste'); adresiEsitle(); }
  }

  const o = {
    user, durum, acabilir, temizle, listede,
    get genis() { return genisEkran.matches; },
    get genisTakvim() { return genisTakvim.matches; },
    get ekipler() { return durum.ekip ? [durum.ekip] : ekipler; },
    ciz: () => ciz(),
    odakla: (anahtar) => { odakIstegi = anahtar; },
    detay: (g) => openDetail(ctx, g),
    durumSec: (g) => openDurum(g),
    yeni: (baslangic = {}) => openCreate(ctx, { ekip: durum.ekip, ...baslangic })
      .catch((err) => { console.error(err); toast('Form açılamadı. Tekrar dene.', { tur: 'danger' }); }),
  };

  function kpiCiz(items) {
    const bugunNo = bugun();
    mount(kpiKutu, kpiStrip(Object.entries(TESLIM_SUZGEC).filter(([, s]) => !s.gizli).map(([kod, s]) => {
      const adet = items.filter((g) => s.uyar(g, bugunNo)).length;
      const secili = durum.gorunum === 'liste' && durum.teslim === kod;
      const k = kpi({
        etiket: s.ad, deger: String(adet), ton: adet ? s.ton : '', secili,
        onClick: () => (secili ? (durum.teslim = '', ciz()) : listede(kod)),
      });
      k.dataset.odak = `kpi-${kod}`;
      return k;
    })));
  }

  function govde(yanit) {
    veri = yanit;
    const items = yanit.items.filter((g) => !durum.ekip || g.ekip === durum.ekip);
    kpiCiz(items);
    suzgecler.hidden = durum.gorunum !== 'liste' || !yanit.items.length;
    suzgecSayisi();
    kpiKutu.hidden = !yanit.items.length;
    if (!yanit.items.length) {
      return emptyState({
        ikon: 'isler', baslik: 'Henüz görev yok',
        metin: acabilir ? 'Ekibine ilk görevi oluştur; son tarih verirsen haftalık plana ve takvime de düşer.'
          : 'Sana ya da ekibine görev atanınca burada görünür. Görevleri kaptanın ya da yönetim kurulu açar.',
        eylem: acabilir ? button({ metin: 'Görev oluştur', ikon: 'arti', tur: 'ana', onClick: () => o.yeni() }) : null,
      });
    }
    return GORUNUMLER[durum.gorunum].ciz(items, o);
  }

  /** Yeniden çizimde odağı ve haftalık tablonun kaydırma yerini korur. */
  function korumayla(yanit) {
    const etkin = document.activeElement;
    const odak = root.contains(etkin) ? etkin.dataset.odak : '';
    const plan = icerik.querySelector('[data-kaydir]');
    const yer = plan && [plan.scrollLeft, plan.scrollTop];
    const sonuc = govde(yanit);
    queueMicrotask(() => {
      const anahtar = odakIstegi || odak;
      odakIstegi = '';
      const yeniPlan = icerik.querySelector('[data-kaydir]');
      if (yeniPlan && yer) [yeniPlan.scrollLeft, yeniPlan.scrollTop] = yer;
      if (!anahtar || document.querySelector('.katman')) return;
      const hedef = root.querySelector(`[data-odak="${CSS.escape(anahtar)}"]`);
      if (hedef && hedef !== document.activeElement) hedef.focus({ preventScroll: true });
    });
    return sonuc;
  }

  root.classList.add('tk');
  root.append(
    pageHead({
      baslik: 'İş Takip',
      eylemler: acabilir ? [button({ metin: 'Görev ekle', ikon: 'arti', tur: 'ana', onClick: () => o.yeni() })] : null,
    }),
    el('div', { class: 'tk-gorunum' }, gorunumSec.el),
    ekipSec ? el('div', { class: 'tk-ekipler' }, ekipSec.el) : '',
    kpiKutu,
    suzgecler,
    icerik,
  );
  suzgecler.hidden = true;

  const bag = bindQuery(icerik, {
    action: 'tasks.list', signal: ctx.signal, render: korumayla,
    iskelet: el('div', { class: 'yigin' }, skeleton('kpi'), skeleton('liste', 4)),
  });
  function ciz() { bag.ciz(); }

  function gorunumAc(v) {
    if (v === durum.gorunum) return;
    durum.gorunum = v;
    gorunumSec.set(v);
    ciz();
  }
  function adresiEsitle() {
    ctx.navigate('isler', { replace: true, query: { gorunum: durum.gorunum } });
  }

  /** ?gorev=<id>: önce adres temizlenir (navigate açık pencereleri kapatır), sonra detay açılır. */
  async function gorevAc(id) {
    await ctx.navigate('isler', { replace: true, query: { gorunum: durum.gorunum } });
    try {
      const bul = (v) => v.items.find((g) => g.id === id);
      let g = bul(await query('tasks.list'));
      // Bildirimden gelen yeni görev önbellekte henüz olmayabilir.
      if (!g) g = bul(await query('tasks.list', {}, { force: true }));
      if (ctx.signal.aborted) return;
      if (g) openDetail(ctx, g);
      else toast('Görev bulunamadı ya da görme yetkin yok.', { tur: 'warn' });
    } catch (err) {
      if (!ctx.signal.aborted && err.code !== 'AUTH_REQUIRED') toast('Görev açılamadı. Tekrar dene.', { tur: 'danger' });
    }
  }

  function sorguIsle(sorgu) {
    if (gecerli(sorgu.gorunum)) gorunumAc(sorgu.gorunum);
    if (ekipSec && ekipler.includes(sorgu.ekip)) { // departman sayfasındaki ekip satırından gelir
      Object.assign(durum, { ekip: sorgu.ekip, sinir: 100 });
      ekipSec.set(sorgu.ekip);
      ciz();
    }
    if (sorgu.gorev) gorevAc(sorgu.gorev);
    else if (sorgu.ekip || sorgu.gorunum !== durum.gorunum) adresiEsitle();
  }

  for (const m of [genisEkran, genisTakvim]) m.addEventListener('change', () => { if (veri) ciz(); }, { signal: ctx.signal });
  sorguIsle(ctx.query);

  return { sorguIsle };
}

export default {
  title: 'İş Takip',
  render(root, ctx) {
    const bu = ekran = kur(root, ctx);
    return () => { if (ekran === bu) ekran = null; };
  },
  onQuery(ctx) {
    if (ekran) ekran.sorguIsle(ctx.query);
  },
};
