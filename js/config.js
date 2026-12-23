/**
 * Tek nokta yapılandırma. Bu dosya herkese açıktır: şifre, API anahtarı,
 * üye tablosu ya da finans dosyası kimliği buraya yazılmaz.
 */
export const CONFIG = {
  // Apps Script "Web App URL" (https://script.google.com/macros/s/…/exec)
  API_URL: 'https://script.google.com/macros/s/AKfycbz7STBtcyq3FHOeAIEK16KR3fzn80wQt43XK6ZjbLj6BZJZyM5LGuXZfVcFmomJ7hlQHg/exec',
  API_TIMEOUT_MS: 30000,

  // OneSignal App ID. Boşsa push kapalıdır ve SDK hiç yüklenmez.
  ONESIGNAL_APP_ID: 'dade39bb-a318-465b-936b-cbe48333d7ff',

  // Kontrol: TR numarası ülke koduyla tam 12 hanedir (90 + 5XX XXX XX XX), "+" ve boşluk olmaz.
  WHATSAPP_PHONE: '905060641207',

  SERVICE_WORKER: true,

  // Boş bırakılan bağlantının kartı gizlenir.
  DRIVE: {
    genel: 'https://drive.google.com/drive/folders/1-YovjE---K-53BPQep8W2cCTD2UMNTKd',
    mekanik: '',
    elektronik: '',
    organizasyon: '',
  },

  SHEETS: {
    fikir: 'https://docs.google.com/spreadsheets/d/1kyseBEuLI3OXshclKqT-wZ5Xcb-_0IIcP86AC2T8MJA/edit',
    atolye: 'https://docs.google.com/spreadsheets/d/1a_8D3wXsIZ1qp4dDSxPFtJMCNTY5N6Mq3ID2ZRj1cng/edit',
    sponsor: 'https://docs.google.com/spreadsheets/d/19iSR-H1-pmBy93JZtO6AytGsCfd40bIhh3Hg5nJTslw/edit',
  },

  LINKS: {
    atolyeEnvanteri: 'https://iturandiman.github.io/ATOLYE-ENVANTER/',
    basvuruFormu: 'https://docs.google.com/forms/d/e/1FAIpQLScXjAxfFl4bkLLYtLzCFENuR39rLQCtVaGqf1f4cak0nBbApw/viewform',
    uyeBilgiFormu: 'https://docs.google.com/forms/d/e/1FAIpQLSceblJ6-XFV92-CBJHKbFG-LMW-Jpm-1gmwZ3eGRBzqo6e1xA/viewform',
    instagram: 'https://www.instagram.com/iturandiman/',
    linkedin: 'https://www.linkedin.com/company/iturandiman',
    bajasae: 'https://www.bajasae.net/',
    kuralKitapcigi: 'https://www.bajasae.net/cdsweb/gen/DocumentResources.aspx',
  },
};
