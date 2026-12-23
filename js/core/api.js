/** Apps Script ucu ile tek konuşma noktası. */
import { CONFIG } from '../config.js';

export class ApiError extends Error {
  constructor(code, message, ek = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.alan = ek.alan || '';
    this.detay = ek.detay || null;
  }
}

// auth.js bağlar; böylece iki dosya birbirini içe aktarmaz.
let tokenAl = () => '';
let oturumDustu = () => {};
export function oturumBagla(baglanti) {
  tokenAl = baglanti.token;
  oturumDustu = baglanti.dustu;
}

export function yeniIstekId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hataMesaji(err) {
  return err instanceof ApiError && err.message ? err.message : 'Beklenmeyen bir hata oluştu. Tekrar dene.';
}

export async function api(action, data = {}, { signal, timeout = CONFIG.API_TIMEOUT_MS, keepalive = false } = {}) {
  if (!CONFIG.API_URL) {
    throw new ApiError('NOT_CONFIGURED', 'Portal henüz sunucuya bağlanmadı. Yönetici js/config.js dosyasına Web App adresini eklemeli.');
  }
  const token = tokenAl();
  const denetim = new AbortController();
  let sureDoldu = false;
  const zamanlayici = setTimeout(() => { sureDoldu = true; denetim.abort(); }, timeout);
  const iptal = () => denetim.abort();
  if (signal) {
    if (signal.aborted) iptal();
    signal.addEventListener('abort', iptal, { once: true });
  }

  let govde;
  try {
    const yanit = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token, data }),
      redirect: 'follow',
      credentials: 'omit',
      cache: 'no-store',
      keepalive,
      signal: denetim.signal,
    });
    govde = await yanit.text();
  } catch (err) {
    if (sureDoldu) throw new ApiError('TIMEOUT', 'Sunucu zamanında yanıt vermedi. Tekrar dene.');
    if (signal && signal.aborted) throw err;
    throw new ApiError('NETWORK', 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.');
  } finally {
    clearTimeout(zamanlayici);
    if (signal) signal.removeEventListener('abort', iptal);
  }

  let zarf;
  try { zarf = JSON.parse(govde); } catch { zarf = null; }
  if (zarf && zarf.ok === true) return zarf.data || {};
  if (!zarf || !zarf.error || !zarf.error.code) {
    throw new ApiError('BAD_RESPONSE', 'Sunucudan beklenmeyen bir yanıt geldi. Biraz sonra tekrar dene.');
  }
  const hata = new ApiError(zarf.error.code, zarf.error.message || 'İşlem tamamlanamadı.', zarf.error);
  // Eski bir isteğin yanıtı yeni açılmış oturumu kapatmasın.
  if (hata.code === 'AUTH_REQUIRED' && token && token === tokenAl()) oturumDustu(hata);
  throw hata;
}
