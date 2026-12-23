# Test altyapısı

Yalnızca Node (20.19 / 22.12 veya üstü) gerekir, paket kurulmaz. Repoya ya da üst klasörlerine `"type": "commonjs"` içeren bir `package.json` konursa testler `js/core` dosyalarını okuyamaz. Hiçbir betik canlı Google dosyalarına ya da başka bir adrese bağlanmaz. Bu klasör yayına zarar vermez; portal `tests/` içinden hiçbir şey yüklemez.

## Sunucu

```
node tests/dev-server.js --port 8080
```

Adres: `http://127.0.0.1:8080/randiman-portal/` (GitHub Pages'teki gibi alt yolda). `js/config.js` diskte değişmez; yalnızca sunulurken `API_URL` doldurulur.

| Bayrak | Etki |
|---|---|
| `--port N` | Varsayılan 8080. Paralel çalışan her ajan kendi portunu kullanır |
| `--stub` | `backend/apps_script.gs` olsa bile sözleşme taklidini kullanır. Arayüz geliştirirken önerilir |
| `--sw` | Service worker'ı açar (varsayılan kapalı, yoksa eski dosya görünür). Her dosya değişikliği yeni sürüm sayılır |
| `--gecikme N` | API yanıt gecikmesi, ms (150) |
| `--onesignal ID` | `ONESIGNAL_APP_ID`'yi doldurur; tarayıcı bu durumda OneSignal'a bağlanır |

Arka uç: `apps_script.gs` yoksa rol duyarlı stub, varsa dosyanın kendisi `gas-mock.js` üzerinde çalışır ve her kaydedişte yeniden yüklenir (tablolar korunur). Dosya yüklenemezse son çalışan sürüm sürer; hata sunucu konsoluna yazılır.

## Test kullanıcıları

Hepsinin şifresi `deneme-123`. Adlar uydurmadır.

| Nickname | Rol | Departman / alt |
|---|---|---|
| `uye.sasi` | Üye | Mekanik / Şasi ve Kompozit |
| `kaptan.sasi` | Kaptan | Mekanik / Şasi ve Kompozit |
| `uye.tasit`, `uye.guc` | Üye | Mekanik / Taşıt Dinamiği, Güç Aktarım |
| `kaptan.mekanik` | Kaptan | Mekanik / boş (üç ekibi de görür) |
| `uye.elektronik`, `kaptan.elektronik` | Üye, Kaptan | Elektronik & Yazılım |
| `uye.org`, `kaptan.org` | Üye, Kaptan | Organizasyon |
| `yk` | YK | YK |
| `yk.uye` | Üye | YK departmanı, YK yetkisi yok |
| `pasif` | Üye | `Aktif = Hayır`, giremez |

Verinin içinde bilinçli XSS metinleri, dörtten fazla görevli hafta, tarihsiz, geciken ve iptal görevler, son 25 güne yayılmış atölye katılımı (saatsiz günler, gece yarısını aşan ve pasif üyenin kayıtları dahil) vardır. `uye.guc` ve `yk.uye`nin katılım kaydı yoktur.

## Yardımcı adresler

- `/__test/giris?n=yk&rota=finans`: formsuz giriş, doğrudan ekrana gider
- `/__test/sifirla`: veriyi başa döndürür
- `/__test/gecikme?ms=2000`: yavaş bağlantı
- `/__test/hata?action=tasks.list&code=SERVER&adet=1`: hata benzetimi. `code=KOPUK` bağlantıyı keser (Chrome kesilen isteği kendisi bir kez yineler; `adet=1` ile hata görünmeyebilir, `adet` vermeden dene), `code=HTML` zarfa uymayan yanıt verir. `action=*` hepsi, `?temizle=1` kaldırır
- `/__test/durum`: gerçek betik çalışıyorsa tabloların dökümü, oluşan formüller ve push istekleri

## Backend'i doğrudan sınamak

```js
const { createGas } = require('./tests/gas-mock.js');
const seed = require('./tests/seed.js');
const gas = seed.kur(createGas({ simdi: '2026-12-23T09:00:00+03:00' }));
gas.yukle(require('fs').readFileSync('backend/apps_script.gs', 'utf8'));
const { data } = gas.post('auth.login', { nickname: 'yk', sifre: seed.SIFRE });
gas.post('finance.summary', {}, data.token);
gas.formuller();          // [] olmalı: formül enjeksiyonu yok
gas.cagir('gunlukHatirlatma'); gas.cagrilar;
```

- `seed.kur(gas, { hazir: false })` yalnızca var olan üç dosyayı açar; `gas.cagir('setup')` sınanır.
- `gas.saatIlerlet(sn)`, `gas.ayar.kilitMesgul = true`, `gas.fetchYanitla(fn)`, `gas.ozellikler({...})`, `gas.dokum()`.
- `createGas({ secenek: { apostrofKalir: true } })`: metin biçimli hücrede baştaki `'` işaretinin değerde kaldığı durumu sınar. Gerçek davranış belgeden kesinleşmediği için iki durumda da test geçmelidir.
- Taklit gerçek Sheets değildir: kota, izin ekranı, yönlendirme ve gerçek eşzamanlılık burada sınanmaz.
