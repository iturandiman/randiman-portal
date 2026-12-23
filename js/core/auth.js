/** Oturum: token ve kullanıcı bilgisi. */
import { api, oturumBagla } from './api.js';
import { clearCache, clearLocal, clearOturumluk, local } from './store.js';

const dinleyenler = new Set();
let oturum = local.get('oturum');
if (!oturum || !oturum.token || !oturum.kullanici) oturum = null;

export const getUser = () => (oturum ? oturum.kullanici : null);
export const isLoggedIn = () => !!oturum;

/** fn(user, { sebep }) */
export function onAuthChange(fn) {
  dinleyenler.add(fn);
  return () => dinleyenler.delete(fn);
}
const duyur = (bilgi = {}) => { for (const fn of [...dinleyenler]) fn(getUser(), bilgi); };

export async function login(nickname, sifre) {
  const { token, kullanici } = await api('auth.login', { nickname, sifre });
  clearCache();
  oturum = { token, kullanici };
  local.set('oturum', oturum);
  duyur({ sebep: 'giris' });
  return kullanici;
}

export async function logout({ sebep = 'cikis' } = {}) {
  if (!oturum) return;
  oturum = null;
  clearCache();
  clearLocal();
  duyur({ sebep });
}

/** bootstrap yanıtındaki güncel rol ve departmanı işler. */
export function kullaniciGuncelle(kullanici) {
  if (!oturum || JSON.stringify(kullanici) === JSON.stringify(oturum.kullanici)) return;
  oturum = { ...oturum, kullanici };
  local.set('oturum', oturum);
  duyur({ sebep: 'guncelleme' });
}

oturumBagla({
  token: () => (oturum ? oturum.token : ''),
  dustu: () => logout({ sebep: 'dustu' }),
});

// Başka sekmede çıkış yapıldıysa ya da kullanıcı değiştiyse bu sekme de uyum sağlar.
addEventListener('storage', (e) => {
  if (e.key !== 'rp:oturum' && e.key !== null) return;
  const yeni = local.get('oturum');
  if ((yeni ? yeni.token : '') === (oturum ? oturum.token : '')) {
    // Aynı oturum; rol ya da ekip başka sekmede tazelenmiş olabilir.
    if (!yeni || JSON.stringify(yeni.kullanici) === JSON.stringify(oturum.kullanici)) return;
    oturum = yeni;
    duyur({ sebep: 'guncelleme' });
    return;
  }
  clearCache();
  clearOturumluk();
  oturum = yeni && yeni.token ? yeni : null;
  duyur({ sebep: oturum ? 'giris' : 'cikis' });
});
