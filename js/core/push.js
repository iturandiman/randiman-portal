/** OneSignal web push (v16) ve uygulama kurulumu. App ID boşsa SDK hiç yüklenmez. */
import { CONFIG } from '../config.js';
import { getUser } from './auth.js';
import { local } from './store.js';
import { asilEkip, fnv1a, normMetin } from './teams.js';

const SDK = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
const izleyen = new Set();
const kurulumIzleyen = new Set();
const bildir = (kume) => { for (const fn of [...kume]) fn(); };

const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const kurulu = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let sdk = null; // Promise<OneSignal>
let sonUser = null;
let sira = Promise.resolve(); // eşleme ve çıkış üst üste binmesin
const sirala = (fn) => (sira = sira.then(fn, fn));

function sdkYukle() {
  if (sdk) return sdk;
  sdk = new Promise((tamam, hata) => {
    const taban = new URL('.', document.baseURI).pathname; // '/<repo>/'
    let iptal = false; // yüklenemeyen denemenin geri çağrısı sonraki denemede init'i ikinci kez çalıştırmasın
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      if (iptal) return;
      try {
        await OneSignal.init({
          appId: CONFIG.ONESIGNAL_APP_ID,
          // Site köküne göre, başında "/" olmadan. Ayrı scope, sw.js ile çakışmayı önler.
          serviceWorkerPath: `${taban.slice(1)}OneSignalSDKWorker.js`,
          serviceWorkerParam: { scope: `${taban}push/onesignal/` },
          notifyButton: { enable: false },
          allowLocalhostAsSecureOrigin: ['localhost', '127.0.0.1'].includes(location.hostname),
        });
        OneSignal.Notifications.addEventListener('permissionChange', () => bildir(izleyen));
        OneSignal.User.PushSubscription.addEventListener('change', () => bildir(izleyen));
        tamam(OneSignal);
      } catch (err) { hata(err); }
    });
    const s = document.createElement('script');
    s.src = SDK;
    s.defer = true;
    s.onerror = () => { iptal = true; s.remove(); hata(new Error('OneSignal yüklenemedi')); };
    document.head.append(s);
  });
  sdk.catch(() => { sdk = null; }); // reklam engelleyici ya da ağ sorunu; sonra yeniden denenebilir
  return sdk;
}

const destek = () => 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;

/** Bu cihazda bildirimi kapatan kişiler (özet olarak). Kişi bazındadır ve çıkışta silinmez. */
const KAPALI = 'push-kapali';
const izi = (user) => fnv1a(normMetin(user.nickname));
const kapatmis = (user) => !!user && local.get(KAPALI, []).includes(izi(user));
function kapaliYaz(user, kapali) {
  const l = local.get(KAPALI, []).filter((x) => x !== izi(user));
  local.set(KAPALI, kapali ? [...l, izi(user)] : l);
}

export function pushDurumu() {
  if (!CONFIG.ONESIGNAL_APP_ID) return 'kapali';
  if (ios && !kurulu()) return 'kurulum-gerekli';
  if (!destek()) return 'desteklenmiyor';
  if (Notification.permission === 'granted' && kapatmis(getUser())) return 'kapatildi';
  return { granted: 'acik', denied: 'engelli' }[Notification.permission] || 'sorulmadi';
}

export function onPushChange(fn) { izleyen.add(fn); return () => izleyen.delete(fn); }

const etiketle = (OneSignal, user) => sirala(async () => {
  if (sonUser !== user) return; // bu arada çıkış yapıldı ya da kullanıcı değişti
  await OneSignal.login(normMetin(user.nickname));
  if (!sonUser || sonUser.nickname !== user.nickname) return; // bu arada çıkış yapıldı
  await OneSignal.User.addTags({ user: normMetin(user.nickname), dept: asilEkip(user), role: user.rol });
  if (sonUser === user) local.remove('push-temizle');
  // İzin var ama cihaz kaydı kapalıysa (ör. aynı adresteki eski siteden kalmışsa) yeniden açılır; pencere çıkmaz.
  if (sonUser === user && Notification.permission === 'granted') cihazaUygula(OneSignal, user).catch((err) => console.warn('Push kaydı güncellenemedi:', err.message)); // beklenmez: cihaz sırası da bu sırayı bekleyebilir
});

/** Girişten sonra çağrılır; izin istemez, yalnızca kullanıcıyı eşler. */
export async function pushBaslat(user) {
  sonUser = user;
  if (!['sorulmadi', 'acik', 'kapatildi'].includes(pushDurumu())) return;
  try { await etiketle(await sdkYukle(), user); } catch (err) { console.warn('Push başlatılamadı:', err.message); }
}

let cihazSira = Promise.resolve();
/**
 * Cihazın kaydını kişinin son tercihine getirir. Tercih çalışma anında okunur; üst üste basılırsa sonuncusu geçerlidir.
 * `sifirla`: kayıt kapatılıp doğru kişiye yeniden açılır. OneSignal'dan çıkılıp girilmez; o yol kimlik çakışması (409) üretip geciktiriyor.
 */
function cihazaUygula(OneSignal, user, sifirla = false) {
  const is = async () => {
    const ayniKisi = () => !!sonUser && sonUser.nickname === user.nickname;
    const kimlik = normMetin(user.nickname);
    const abonelik = OneSignal.User.PushSubscription;
    if (!ayniKisi()) return;
    if (abonelik.optedIn && (sifirla || kapatmis(user))) await abonelik.optOut();
    if (kapatmis(user) || !ayniKisi()) return;
    if (OneSignal.User.externalId !== kimlik) await sirala(async () => { if (ayniKisi() && OneSignal.User.externalId !== kimlik) await OneSignal.login(kimlik); });
    if (kapatmis(user) || !ayniKisi() || abonelik.optedIn) return;
    await abonelik.optIn();
    if (!abonelik.optedIn) throw new Error('Bildirim kaydı açılamadı');
  };
  return (cihazSira = cihazSira.then(is, is));
}

const BEKLEME_MS = 6000;
/** İş bu sürede biterse true. Uygulama yeni açıldıysa OneSignal yarım dakika sürebilir; ekran beklemez, iş arkada tamamlanır. */
const kisaBekle = (is) => Promise.race([is.then(() => true), new Promise((r) => { setTimeout(() => r(false), BEKLEME_MS); })]);

/** Tercihi hemen yazar, sonra cihaza uygular; hemen başarısız olursa tercih geri alınır. */
async function tercihet(user, kapali) {
  sonUser = user;
  kapaliYaz(user, kapali);
  bildir(izleyen);
  const is = sdkYukle().then((OneSignal) => cihazaUygula(OneSignal, user, !kapali));
  is.catch(() => {});
  try { return await kisaBekle(is); } catch (err) { kapaliYaz(user, !kapali); bildir(izleyen); throw err; }
}

/** Bildirimi açar; her açılışta kayıt sıfırlanır. Yalnızca kullanıcı dokunuşu içinde çağrılır. 'aciliyor': kayıt arkada tamamlanıyor. */
export async function pushIzniIste() {
  if (['sorulmadi', 'kapatildi'].includes(pushDurumu())) {
    if (Notification.permission !== 'granted') await (await sdkYukle()).Notifications.requestPermission();
    const user = getUser();
    if (user && Notification.permission === 'granted' && !await tercihet(user, false)) return 'aciliyor';
  }
  bildir(izleyen);
  return pushDurumu();
}

/** Bildirimi yalnızca bu cihazda ve bu kişi için kapatır; tarayıcı izni durur. */
export async function pushKapat() {
  const user = getUser();
  if (user && pushDurumu() === 'acik') await tercihet(user, true);
  return pushDurumu();
}

export async function pushCikis() {
  sonUser = null;
  const durum = pushDurumu();
  if (['kapali', 'desteklenmiyor', 'kurulum-gerekli'].includes(durum)) return;
  if (!sdk && !['acik', 'kapatildi'].includes(durum) && !local.get('push-temizle')) return;
  local.set('push-temizle', true); // SDK'ya ulaşılamazsa sonraki açılışta yeniden denenir
  try {
    const OneSignal = await sdkYukle();
    await sirala(async () => {
      if (sonUser) return; // yeni kullanıcı girdi; eşleme ona geçti
      // Etiket silinmez: etiketler kişiye aittir, aynı kişinin öbür cihazları da susardı. Çıkış yalnızca bu cihazı ayırır.
      await OneSignal.logout();
      local.remove('push-temizle');
    });
  } catch (err) { console.warn('Push eşlemesi kaldırılamadı:', err.message); }
}

// ---------- Ana ekrana ekleme ----------

let istem = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); istem = e; bildir(kurulumIzleyen); });
addEventListener('appinstalled', () => { istem = null; bildir(kurulumIzleyen); });

export function kurulumDurumu() {
  if (kurulu()) return 'kurulu';
  if (istem) return 'hazir';
  return ios ? 'ios' : 'yok';
}
export async function kurulumIste() {
  if (!istem) return false;
  const e = istem;
  istem = null;
  e.prompt();
  const { outcome } = await e.userChoice;
  bildir(kurulumIzleyen);
  return outcome === 'accepted';
}
export function onKurulumChange(fn) { kurulumIzleyen.add(fn); return () => kurulumIzleyen.delete(fn); }
