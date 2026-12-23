# Randıman Portalı: Ortak Sözleşme

Arayüz modülleri, `backend/apps_script.gs` ve test altyapısı bu dosyaya göre yazılır. Kod ile bu dosya çelişirse hata sayılır. Ortak dosyada (`js/core/*`, `js/app.js`, `js/config.js`, `index.html`, `sw.js`, `css/tokens|shell|components.css`) değişiklik gerekiyorsa modül sahibi dosyayı değiştirmez, koordinatöre bildirir.

İçindekiler: [1. API](#1-api) · [2. Sheet şemaları](#2-sheet-şemaları) · [3. İş kuralları](#3-iş-kuralları) · [4. Arayüz](#4-arayüz-çekirdeği) · [5. Dosya sahipliği](#5-dosya-sahipliği) · [6. Test](#6-test-ortamı)

---

## 1. API

### 1.1 Zarf

Tek uç, yalnızca `POST`, `Content-Type: text/plain;charset=utf-8`. Apps Script HTTP durum kodu döndüremez, sonuç her zaman gövdededir.

```jsonc
// istek                                   // başarılı                   // hatalı
{ "action": "tasks.list",                  { "ok": true,                 { "ok": false,
  "token": "…",   // login dışında zorunlu   "data": { … } }               "error": { "code": "VALIDATION",
  "data": { … } }                                                                     "message": "Başlık en az 3 karakter olmalı.",
                                                                                      "alan": "baslik",      // yalnızca VALIDATION
                                                                                      "detay": { … } } }     // yalnızca belirtilen yerlerde
```

`message` kullanıcıya olduğu gibi gösterilir: Türkçe, kısa, iç ayrıntı (yığın izi, dosya ID'si) içermez. `GET` yalnızca `{"ok":true,"data":{"servis":"randiman-portal"}}` döner.

**Ortak kurallar**
- Tüm alan adları camelCase ve Türkçe karaktersizdir. Metinler sunucuda `trim` edilir. Boş değer `""` olarak döner, `null` ya da eksik alan dönmez (istisna: `puanlama`, bkz. tasks).
- Tarih `gg.aa.yyyy`, zaman damgası `gg.aa.yyyy HH:mm` metnidir (Europe/Istanbul). ISO ya da `Date` metni hiçbir yönde kullanılmaz.
- Para **kuruş** cinsinden tam sayıdır (`125050` = 1.250,50 TL).
- Liste yanıtı `{ "items": [...] }`, tek kayıt yanıtı `{ "item": {...} }` biçimindedir. Ek alanlar ilgili aksiyonda yazılıdır.
- Listeler sayfalanmaz ve **en yeni kayıt önce** gelir; arama, filtre ve başka sıralama istemcidedir. Tamamen boş satırlar atlanır.
- Güncelleme kısmidir: yalnızca gönderilen alanlar değişir. `""` göndermek alanı temizler.
- Tanınmayan alan yok sayılır. Tanınan ama role kapalı alan gönderilirse istek tümüyle `FORBIDDEN` olur, hiçbir şey yazılmaz.
- Öneren, isteyen, araştıran, atayan ve ekleyen her zaman oturumdaki `adSoyad` değeridir; istemciden gelen değer yok sayılır.
- Oluşturan her aksiyon isteğe bağlı `istekId` (8–64 karakter, `[A-Za-z0-9-]`) kabul eder. Aynı kullanıcı + aksiyon + `istekId` 10 dakika içinde yinelenirse sunucu yeni kayıt açmadan ilk yanıtı döndürür. `formSheet` bunu kendisi ekler.

### 1.2 Hata kodları

| Kod | Kaynak | Anlamı |
|---|---|---|
| `AUTH_REQUIRED` | sunucu | Token yok, bozuk, süresi dolmuş, şifre değişmiş ya da üye pasif. `api.js` oturumu kapatıp girişe döner |
| `INVALID_CREDENTIALS` | `auth.login` | Nickname ya da şifre hatalı ya da üye pasif. Üçü de aynı mesajı verir |
| `RATE_LIMITED` | `auth.login` | Çok fazla hatalı deneme. `detay.bekleSn` |
| `FORBIDDEN` | sunucu | Rol, ekip ya da alan yetkisi yok |
| `VALIDATION` | sunucu | Alan hatası; `alan` doludur |
| `NOT_FOUND` | sunucu | Kayıt yok ya da kullanıcı görmeye yetkili olmadığı için yok sayılıyor |
| `DUPLICATE` | sunucu | Mükerrer firma ya da kişi; `detay` ilgili aksiyonda |
| `CONFLICT` | sunucu | `attendance.save`: kayıt, kullanıcının gördüğü hâlinden farklı |
| `BUSY` | sunucu | Kilit 20 sn içinde alınamadı; tekrar denenebilir |
| `UNKNOWN_ACTION`, `BAD_REQUEST` | sunucu | Tanımsız aksiyon; ayrıştırılamayan gövde |
| `CONFIG` | sunucu | Script Properties ya da dosya erişimi eksik |
| `SERVER` | sunucu | Beklenmeyen hata |
| `NOT_CONFIGURED` | istemci | `CONFIG.API_URL` boş |
| `NETWORK`, `TIMEOUT`, `BAD_RESPONSE` | istemci | Bağlantı yok; süre doldu; yanıt zarfa uymuyor |

Her aksiyon `BAD_REQUEST`, `CONFIG`, `SERVER` ve (giriş hariç) `AUTH_REQUIRED`; yazan her aksiyon ayrıca `BUSY` dönebilir. Aşağıda yalnızca bunlara ek olan kodlar yazılıdır.

### 1.3 Yetki özeti

`Org+YK` = `anaDepartman === "Organizasyon"` **veya** `rol === "YK"`.

| Aksiyon | Üye | Kaptan | YK |
|---|---|---|---|
| `auth.login` | herkese açık | | |
| `auth.me`, `bootstrap`, `notifications.list` | evet | evet | evet |
| `ideas.list`, `ideas.create`, `needs.list`, `needs.create`, `sponsors.list`, `sponsors.create` | evet | evet | evet |
| `ideas.update`, `sponsors.update` | Organizasyon | Organizasyon | evet |
| `needs.update` | hayır | hayır | evet |
| `tasks.list` | kendi kapsamı | kendi kapsamı | tümü |
| `tasks.create` | hayır | kapsamı, `Tüm Takım` hariç | tümü |
| `tasks.update` | kapsamında durum, not, bitiş | kapsamında tam; `Tüm Takım` görevinde üye gibi | tam |
| `attendance.mine` | yalnızca kendisi | yalnızca kendisi | yalnızca kendisi |
| `attendance.day`, `.save`, `.summary`, `.person` | hayır | kendi ekibi ve kendisi (1.13) | tümü |
| `mailFinder.*` | Organizasyon | Organizasyon | evet |
| `finance.*` | hayır | hayır | evet |
| `ideas.delete`, `sponsors.delete` | kendi kaydı ya da Organizasyon | kendi kaydı ya da Organizasyon | evet |
| `needs.delete` | kendi kaydı | kendi kaydı | evet |
| `tasks.delete` | hayır | kapsamı, `Tüm Takım` hariç | tümü |
| `mailFinder.deleteContact` | Organizasyon | Organizasyon | evet |

Silme: istek `{ id }`, yanıt `{ silinen }`; satır Sheet'ten kalıcı silinir. 10 saniyelik "Geri al" arayüzdedir (`js/core/sil.js`), süre dolmadan istek gitmez. "Kendi kaydı" ad eşleşmesidir; `Ad_Soyad` boşsa ya da iki üyede aynıysa geçerli değildir. Şirket kişileriyle, görev bildirimleriyle birlikte silinir. Kişisi olan şirketi yalnızca Org+YK siler.

### 1.4 Oturum

#### `auth.login`
İstek: `nickname` (zorunlu, 1–60), `sifre` (zorunlu, 1–100). Token gerekmez.
```json
{ "token": "eyJ…", "gecerlilik": "22.01.2027", "kullanici": {
  "nickname": "uye.sasi", "adSoyad": "Aylin Taşkın", "anaDepartman": "Mekanik",
  "altDepartman": "Şasi ve Kompozit", "rol": "Üye", "ekipler": ["Şasi ve Kompozit", "Tüm Takım"] } }
```
`ekipler`: görülebilen ekipler, 3.1'deki sırayla. Hatalar: `INVALID_CREDENTIALS`, `RATE_LIMITED`, `VALIDATION`.

#### `auth.me`
İstek boş. Yanıt `{ "kullanici": {…} }`. Çıkış yalnızca istemcidedir (`auth.logout()`), sunucu aksiyonu yoktur.

#### `bootstrap`
Girişten sonra bir kez çağrılır. İstek boş.
```json
{ "kullanici": { "…": "auth.login ile aynı" },
  "bugun": "23.12.2026",
  "kisiler": [ { "adSoyad": "Aylin Taşkın", "ekip": "Şasi ve Kompozit" } ],
  "secenekler": {
    "fikir":   { "format": ["Reels"], "kategori": ["Atölye"], "durum": ["Fikir"] },
    "ihtiyac": { "ekip": ["Şasi"], "onem": ["Acil"], "durum": ["Bekliyor"] },
    "sponsor": { "sektor": ["Genel Sanayi"], "durum": ["İletişime Geçilmedi"], "oncelik": ["Yüksek"] } } }
```
- `kisiler`: görev atama önerileri; aktif üyeler. Kaptan yalnızca kendi kapsamındaki ekipleri, YK herkesi görür, Üye için `[]`. Asıl ekibi `Mekanik` olan kişi (alt departmanı boş) her mekanik kaptana görünür. `ekip` kişinin asıl ekibidir (`asilEkip`, 3.1). Nickname dönmez.
- `secenekler`: sütunda veri doğrulama listesi varsa Sheet'teki değerler, yoksa 2.2'deki varsayılanlar. Bir dosya okunamazsa o dosya için varsayılan döner, `bootstrap` hata vermez. Sunucu 10 dakika önbelleğe alabilir.

### 1.5 Fikir Havuzu

`item`:
```json
{ "id": "F-3fa91c02bd", "tarih": "20.12.2026 14:35", "oneren": "Aylin Taşkın", "baslik": "Kaynak geçişli Reels",
  "format": "Reels", "kategori": "Atölye", "detay": "Kaynak kıvılcımından araca geçiş", "link": "https://…",
  "materyal": "", "durum": "Fikir" }
```
- **`ideas.list`**: istek boş → `{ items }`.
- **`ideas.create`** → `{ item }`. `baslik` zorunlu 3–120 · `format`, `kategori` zorunlu, `secenekler.fikir` içinden · `detay` zorunlu 3–2000 · `link` URL ≤500 · `materyal` ≤500 · `istekId`. `durum` her zaman `Fikir`. Hata: `VALIDATION`.
- **`ideas.update`** (Org+YK) → `{ item }`. `id` zorunlu · `durum` (`secenekler.fikir.durum`) · `materyal` ≤500. Hatalar: `FORBIDDEN`, `NOT_FOUND`, `VALIDATION`.

### 1.6 Atölye İhtiyaç

`item`:
```json
{ "id": "I-9b02d1e7aa", "tarih": "21.12.2026", "ihtiyac": "125 mm kesme diski", "ekip": "Şasi", "onem": "Acil",
  "aciklama": "25 adet, paslanmaz", "link": "", "kisi": "Kerem Ulusoy", "durum": "Bekliyor" }
```
- **`needs.list`** → `{ items }`.
- **`needs.create`** → `{ item }`. `ihtiyac` zorunlu 2–160 · `ekip`, `onem` zorunlu, `secenekler.ihtiyac` içinden · `aciklama` zorunlu 3–1000 · `link` URL ≤500 · `istekId`. `durum` her zaman `Bekliyor`. Hata: `VALIDATION`.
- **`needs.update`** (YK) → `{ item }`. `id` zorunlu · `durum` zorunlu (`secenekler.ihtiyac.durum`). Hatalar: `FORBIDDEN`, `NOT_FOUND`, `VALIDATION`.

### 1.7 Sponsor listesi

`item` (18 sütun + üç türetilmiş alan; Org+YK yanıtlarında ayrıca `mailBekleyen`):
```json
{ "id": "anka-celik", "sirketId": "anka-celik", "kisiSayisi": 3, "mailBekleyen": 1,
  "firma": "Anka Çelik A.Ş.", "sektor": "Makine ve İmalat", "web": "https://www.ankacelik.example",
  "faaliyet": "", "urun": "", "baglanti": "Roll cage borusu", "destek": "Ayni", "kisi": "", "unvan": "",
  "eposta": "", "telefon": "", "kaynak": "", "iletisimKaynak": "", "tarih": "12.12.2026",
  "arastiran": "Ece Toprak", "durum": "İletişime Geçilmedi", "oncelik": "Yüksek", "notlar": "" }
```
- `sirketId` firma adından türetilir (3.4). `id` satır kimliğidir: aynı `sirketId`'ye sahip ikinci satırda `sirketId + "--2"`, üçüncüde `--3`. Bağlantılarda `sirketId`, `sponsors.update` isteğinde `id` kullanılır.
- **`mailBekleyen`** (yalnızca Org+YK; `sponsors.list/create/update` ve `mailFinder.company/save` içindeki sponsor item): şirketin e-postası olan ve durumu boş ya da `Mail Atılmadı` olan kişi sayısı. Diğer üyelere alan hiç gönderilmez.
- **`sponsors.list`** → `{ items, "iletisimGizli": false }`. Org+YK dışındakilere `kisi`, `unvan`, `eposta`, `telefon`, `iletisimKaynak`, `notlar` alanları `""`, `kisiSayisi` `0` döner ve `iletisimGizli` `true` olur; onlara ayrıca `silinebilir` gelir (kendi önerisi ve kayıtlı kişisi yoksa `true`).
- **`sponsors.create`** → `{ item }`. `firma` zorunlu 2–160 · `sektor`, `oncelik` zorunlu, `secenekler.sponsor` içinden · `baglanti` zorunlu 3–1000 · `web` URL ≤300 · `destek` ≤200 · `faaliyet`, `urun` ≤300 · `kisi`, `unvan` ≤120 · `eposta` e-posta ≤160 · `telefon` ≤40 · `kaynak` URL ≤500 · `iletisimKaynak` ≤160 · `notlar` ≤1000 · `istekId`. `durum` her zaman `İletişime Geçilmedi`. Hatalar: `VALIDATION`; `DUPLICATE` + `detay: { "sirketId": "anka-celik", "firma": "Anka Çelik A.Ş.", "eslesme": "ad" | "web" }`.
- **`sponsors.update`** (Org+YK) → `{ item }`. `id` zorunlu; `firma`, `tarih`, `arastiran` dışındaki tüm alanlar yukarıdaki sınırlarla; bu üçü gönderilirse `FORBIDDEN`. Değişmeyen değer yeniden doğrulanmaz (eski kayıtta kural dışı değer kalabilir). `web` değişince başka satırla çakışırsa `DUPLICATE`. Hatalar: `FORBIDDEN`, `NOT_FOUND`, `VALIDATION`, `DUPLICATE`.

Arayüz: `#/sponsor` (Sponsor Öner) herkese, `#/sirketler` ve `#/sirket/<id>` Org+YK'ye açıktır. `İletişime Geçilmedi` durumunda, kişisi olmayan ve Mail Bulucu ile eklenmemiş firma listede **Öneri** etiketiyle görünür; Sheet'e ayrı değer yazılmaz.

#### Toplu okuma
`toplu`: `{ istekler: [{ action, data? }] }` (1–8, yalnızca okuma) → `{ sonuclar: [{ ok, data | error }] }`, sıra korunur; her parça kendi yetkisinden geçer. `bootstrap` yanıtında `ykDrive` alanı yalnızca `YK` ve `Kaptan` rollerine gelir.

### 1.8 Görevler

`item`:
```json
{ "id": "G-0012", "ekip": "Şasi ve Kompozit", "gorev": "Ön kule bağlantı braketi", "aciklama": "3 mm S355",
  "sorumlular": ["Aylin Taşkın", "Kerem Ulusoy"], "atayan": "Kerem Ulusoy", "sonTarih": "26.12.2026",
  "durum": "Yapılıyor", "bitisTarihi": "", "oncelik": "Yüksek", "not": "",
  "denetleyen": "", "geriBildirim": "", "sonGuncelleme": "22.12.2026 18:04", "baslangic": "20.12.2026" }
```
`baslangic` boş gönderilirse oluşturma günüdür (son tarih geçmişteyse son tarih); son tarihten sonra olamaz. Eski kayıtlarda boş olabilir. `sonTarih` boş olabilir (`Tarih yok`).

- **`tasks.list`** → `{ items, "bugun": "23.12.2026" }`. Yalnızca `kullanici.ekipler` içindeki görevler. İptaller de döner; gizlemek görünümün işidir.
- **`tasks.create`** → `{ item, "bildirim": "kisi" | "ekip" | "kapali" | "hata" }`. `ekip` zorunlu, oluşturma kapsamında · `gorev` zorunlu 3–200 · `aciklama` ≤2000 · `sorumlular` dizi, ≤20 öğe, her biri 2–80 ve virgülsüz, yinelenen atılır · `sonTarih` geçerli tarih ya da `""` · `durum` (varsayılan `Beklemede`) · `oncelik` (varsayılan `Orta`) · `not` ≤1000 · `denetleyen` ≤120 · `istekId`. Push hatası kaydı engellemez, `bildirim: "hata"` döner. Hatalar: `FORBIDDEN`, `VALIDATION`.
- **`tasks.update`** → `{ item }`. `id` zorunlu.
  - Üye alanları: `durum`, `not`, `bitisTarihi`.
  - Tam yetki alanları: ek olarak `ekip`, `gorev`, `aciklama`, `sorumlular`, `baslangic`, `sonTarih`, `oncelik`, `denetleyen`, `geriBildirim` (≤1000). Yeni `ekip` de oluşturma kapsamında olmalıdır.
  - Durum ve bitiş tarihi kuralı 3.3'te. Hatalar: `FORBIDDEN`, `NOT_FOUND`, `VALIDATION`.
  - Kapsam dışı var olan görev `FORBIDDEN`, olmayan görev `NOT_FOUND` döner.
  - Sorumlu eklenmesi, "Sorun Yaşandı" ve "Tamamlandı" geçişleri bildirim üretir (3.9). Yanıt bunu taşımaz; push hatası kaydı etkilemez.

### 1.9 Mail Bulucu ve şirket sayfası (Org+YK)

`kisi`:
```json
{ "id": "K-7c21e0f4", "sirketId": "anka-celik", "adSoyad": "Derya Akın", "eposta": "derya.akin@ankacelik.example",
  "gorev": "Kurumsal İletişim Müdürü", "kaynak": "Apollo", "telefon": "", "linkedin": "", "durum": "Mail Atılmadı",
  "not": "", "ekleyen": "Ece Toprak", "tarih": "22.12.2026", "sonGuncelleme": "22.12.2026 18:04" }
```
- **`mailFinder.company`**: `sirketId` zorunlu → `{ "sirket": {sponsor item}, "kisiler": [kisi] }`. Hata: `NOT_FOUND`.
- **`mailFinder.save`** → `{ "sirket": {sponsor item}, "yeniSirket": false, "eklenen": 2, "atlanan": [ { "eposta": "x@y.example", "adSoyad": "…", "sebep": "mukerrer" } ], "kisiler": [kisi] }`. `kisiler` yanıtta şirketin **tüm** kişileridir.
  - İstek: `sirketId` **ya da** `firma` (2–160) + isteğe bağlı `web`, `sektor`. `firma` verilip ad ya da web var olan kayıtla eşleşirse o şirket kullanılır, hata verilmez. Eşleşme yoksa `Firma Listesi`'ne satır eklenir (`sektor` varsayılanı `Genel Sanayi`, `oncelik` `Orta`, `baglanti` `Mail Bulucu ile eklendi`).
  - `kisiler`: 1–200 öğe; `adSoyad` ≤120, `eposta` e-posta ≤160, `gorev` ≤160, `kaynak` ≤40 (varsayılan `Diğer`), `telefon` ≤40, `linkedin` URL ≤300. E-posta ya da (`adSoyad` + `telefon`/`linkedin`) zorunlu.
  - Aynı şirkette aynı e-posta (küçük harf karşılaştırması), e-posta yoksa aynı normalize ad atlanır. Herhangi bir satır geçersizse tümü reddedilir: `VALIDATION`, `alan: "kisiler[3].eposta"`. Hepsi mükerrerse `eklenen: 0` ile başarılı döner.
  - Hatalar: `VALIDATION`, `NOT_FOUND` (verilen `sirketId` yoksa).
- **`mailFinder.updateContact`** → `{ "item": kisi }`. `id` zorunlu · `durum` (`KISI_DURUMLARI`) · `not` ≤1000 · `adSoyad`, `eposta`, `gorev`, `telefon`, `linkedin`. Hatalar: `NOT_FOUND`, `VALIDATION`, `DUPLICATE` (e-posta o şirkette var).
- **`mailFinder.bulkStatus`** → `{ "items": [kisi], "degisen": 2 }`. `ids` 1–200 kimlik (yinelenenler teklenir), `durum` zorunlu (`KISI_DURUMLARI`). Tek kilitte çalışır; bir kimlik bile bulunamazsa hiçbiri yazılmaz (`NOT_FOUND`). Yalnızca durumu değişen satırların `Iletisim_Durumu` ve `Son_Guncelleme` hücreleri yazılır (`getRangeList`, sütun başına tek çağrı). `items` istenen bütün kişiler, `degisen` yazılan satır sayısıdır. Hatalar: `NOT_FOUND`, `VALIDATION` (`ids`, `durum`).

### 1.10 Finans (yalnızca YK)

`item`:
```json
{ "id": "M-0007", "tarih": "18.12.2026", "tur": "Harcama", "kaynakKasa": "Nakit", "hedefKasa": "", "tutar": 125050,
  "fisDurumu": "Fişli", "kategori": "Malzeme", "aciklama": "Rulman seti", "yapan": "Kerem Ulusoy", "fisLinki": "",
  "ekleyen": "Cem Alkan", "kayitZamani": "18.12.2026 19:20", "durum": "Geçerli",
  "iptalEden": "", "iptalZamani": "", "iptalNedeni": "" }
```
Türe göre alanlar:

| `tur` | `kaynakKasa` | `hedefKasa` | `fisDurumu` | `kategori` | `yapan` |
|---|---|---|---|---|---|
| `Gelir` | `""` | paranın girdiği kasa, zorunlu | `""` | isteğe bağlı | isteğe bağlı |
| `Harcama` | paranın çıktığı kasa, zorunlu | `""` | `Fişli` / `Fişsiz`, zorunlu | zorunlu | zorunlu |
| `Transfer` | zorunlu | zorunlu, kaynaktan farklı | `""` | `""` | isteğe bağlı |

Kasalar: `Nakit`, `Maden Vakfı`. Boş olması gereken alana değer gönderilirse `VALIDATION`.

`ozet`:
```json
{ "toplam": 4500000, "nakit": 1500000, "madenVakfi": 3000000, "gelir": 5000000, "harcama": 500000,
  "fisli": 400000, "fissiz": 100000 }
```
- **`finance.summary`** → `{ ozet, "sheetUrl": "https://docs.google.com/spreadsheets/d/…/edit" }`. Finans dosyasının adresi yalnızca bu yanıtta bulunur.
- **`finance.list`** → `{ items, ozet }`. İptal edilenler de döner (`durum: "İptal"`).
- **`finance.create`** → `{ item, ozet, "uyari": "" }`. `tur`, `tarih` (bugünden ileri olamaz), `tutar` (tam sayı 1–100000000000) zorunlu; `aciklama` zorunlu 2–500; `kategori` ≤60; `yapan` ≤120; `fisLinki` URL ≤500, yalnızca `Harcama`; `istekId`. Bakiye eksiye düşerse kayıt yine yapılır, `uyari` dolar.
- **`finance.void`** → `{ item, ozet }`. `id`, `neden` (3–300) zorunlu. Zaten iptalse `VALIDATION`. Satır silinmez.
- Hatalar: `FORBIDDEN`, `VALIDATION`, `NOT_FOUND`.

### 1.11 Bildirimler

**`notifications.list`** → `{ items }`, en fazla 50 kayıt, son 60 gün.
```json
{ "id": "B-0031", "tarih": "22.12.2026 18:04", "tur": "gorev", "baslik": "Yeni görev: Ön kule braketi",
  "mesaj": "Son tarih 26.12.2026", "baglanti": "#/isler?gorev=G-0012" }
```
`tur`: `gorev`, `sorun`, `tamamlandi`, `hatirlatma`, `duyuru`. `baglanti` `#/` ile başlar ya da `""`. Okundu bilgisi sunucuda değil, cihazda `rp:bildirim-okunan` anahtarındadır.

### 1.13 Atölye katılımı

Üye yalnızca kendi katılımını görür. YK ve kaptan o gün gelenleri, isteğe bağlı giriş ve çıkış saatini girer; toplamlar kişi bazlı birikir. **Bildirim ve push üretmez.**

**Kapsam** (`katilimKapsami_`, görev kapsamından bağımsız): `YK` bütün üyeler. `Kaptan` kendi departmanı ve kendisi; Mekanikte kendi alt departmanı ile alt departmanı boş üyeler, alt departmanı boş Mekanik kaptanı bütün Mekanik. Elektronik & Yazılım, Organizasyon ve YK departmanı kaptanları kendi departmanlarını görür. `Üye` → `FORBIDDEN`.

**Kimlik:** Kayıt kişiye nickname ile bağlanır, ad eşleşmesi kullanılmaz. **Nickname hiçbir yanıtta yoktur**; yerine `kod` döner: nickname'in `TOKEN_SECRET` ile HMAC özeti (24 hex, geri çevrilemez, `TOKEN_SECRET` değişmedikçe sabit). Kapsam dışı ve uydurma kod aynı `NOT_FOUND` yanıtını alır.

**Hesap**
- Kişi başına günde tek kayıt. `giris` ve `cikis` `HH:mm`; ikisi de boş ya da yalnızca `giris` dolu olabilir, yalnızca `cikis` olamaz. Çıkış girişten büyük değilse ertesi gündür. Süre en çok 16 saat.
- Süre, girişin yazıldığı tarihin haftasına ve sezonuna yazılır; gece yarısını, pazarı ya da 31 Ağustos'u aşsa da bölünmez.
- Hafta pazartesi-pazar, sezon 1 Eylül - 31 Ağustos (`haftaBasi_`, `sezonBasi_`), İstanbul. 1 Eylül'ü içeren haftada ağustos günleri haftaya sayılır, yeni sezona sayılmaz.
- `saatsiz`: süresi bilinmeyen gün sayısı (saat yok, eksik, okunamıyor ya da 16 saati aşıyor). Bu günler `gun`e sayılır, `dk`ya eklenmez.
- Listeler ve toplamlar aynı satır kümesini kullanır (`katilimTablosu_`). Nickname'i boş, tarihi okunamayan ya da gelecekte olan satır hiçbirinde yoktur ve "günde tek kayıt" kuralını etkilemez. `ID`si boş ya da bozuk satır hepsinde vardır. Aynı kişi ve güne elle ikinci satır yazılmışsa gün bir kez, **üstteki satırla** sayılır; portalda düzenleme üstteki satırı değiştirir, "gelmedi" yapmak hepsini siler.

**Aksiyonlar**
- **`attendance.mine`** → `{ items, ozet, bugun }`. Bu sezon, yeniden eskiye. `item`: `{ tarih, giris, cikis, not, dk, ekleyen }`; `dk: 0` süresi bilinmiyor demektir, `ekleyen` son kaydedenin adıdır. `ozet`: `{ hafta: { gun, dk, saatsiz }, sezon: { gun, dk, saatsiz } }`.
- **`attendance.day`** → `{ tarih, bugun, sezonBasi, items }`. `tarih` verilmezse bugün; ileri ya da bu sezondan eski olamaz. `item`: `{ kod, adSoyad, ekip, ben, geldi, giris, cikis, not, ekleyen }`, yalnızca aktif üyeler.
- **`attendance.save`** → `attendance.day` yanıtı. `tarih` zorunlu · `kisiler` 1-100: `{ kod, geldi, giris?, cikis?, not?, gorulen? }`. `geldi: false` o günkü kaydı siler. `gorulen: { giris, cikis, not }` istemcinin ekranında gördüğü kayıttır: silinecek kayıt bundan farklıysa ya da güncellenecek kayıt artık yoksa `CONFLICT` döner. İstemci yalnızca değiştirdiği alanları gönderir; gönderilen saat kayıttaki öbür saatle kuralı bozuyorsa hata kayıttaki hâli de söyler. Gönderilmeyen kişi ve alan değişmez; `not` ≤200. **Ya hep ya hiç:** biri geçersizse hiçbiri yazılmaz; hata `alan: "kisiler[2].cikis"`, `detay: { sira, kod }` ve kişinin adıyla gelir. Aynı istek yinelenirse sonuç değişmez, bu yüzden `istekId` almaz.
- **`attendance.summary`** → `{ items, bugun }`. `item`: `{ kod, adSoyad, ekip, pasif, hafta, sezon, sonGelis }`. Aktif üyeler ile bu sezon kaydı olan pasif üyeler (`pasif: true`). Sıralama istemcidedir.
- **`attendance.person`** `{ kod }` → `{ kisi: { kod, adSoyad, ekip, pasif }, items, ozet, bugun }`.
- `Katilim` sekmesi yoksa beşi de `CONFIG` döner; `toplu` içindeki diğer parçalar etkilenmez.

---

## 2. Sheet şemaları

### 2.1 Dosyalar ve gizli değerler

| Dosya | ID nerede | Sekmeler |
|---|---|---|
| Fikir Havuzu | `apps_script.gs` sabiti (CLAUDE.md 4) | `Fikir Havuzu` |
| Atölye İhtiyaç | `apps_script.gs` sabiti | `İhtiyaçlar` |
| Sponsor listesi | `apps_script.gs` sabiti | `Firma Listesi`, `Sirket_Kisileri` |
| Üyeler (özel) | Script Property `UYELER_SHEET_ID` | `Uyeler` |
| Portal | Script Property `PORTAL_SHEET_ID` | `Isler`, `Bildirimler`, `Katilim` |
| Finans | Script Property `FINANS_SHEET_ID` | `Finans` |

Diğer Script Properties: `TOKEN_SECRET` (`setup()` rastgele üretir, ≥32 bayt), `ONESIGNAL_APP_ID`, `ONESIGNAL_REST_KEY`, `APP_URL` (push bağlantıları için portal adresi, `/` ile biter). Bunların ve üç özel dosya ID'sinin hiçbiri repodaki bir dosyaya yazılmaz.

Sütunlar **başlık adıyla değil konumla** okunur ve yazılır. Var olan üç sekmenin başlığına, sütun sırasına, biçimine ve doğrulamasına dokunulmaz.

### 2.2 Var olan sekmeler

**`Fikir Havuzu`** (9): Tarih (`gg.aa.yyyy HH:mm`) · Öneren · Başlık · Format · Kategori · Detay · Link · Materyal · Durum
- Varsayılan seçenekler. Format: `Reels, Post, Carousel, Story, LinkedIn`. Kategori: `Atölye, Trend / Akım, Teknik / Ar-Ge, Ekip Kültürü, Yarışma, Sponsorluk`. Durum: `Fikir, Planlandı, Çekildi, Paylaşıldı, İptal`.

**`İhtiyaçlar`** (8): Tarih (`gg.aa.yyyy`) · İhtiyaç · Ekip · Önem · Açıklama · Link · Kişi · Durum
- Ekip: `Şasi, Taşıt Dinamiği, Güç Aktarım, Elektronik & Yazılım, Organizasyon, Genel Atölye` (buradaki `Şasi` eski sayfadan gelir, görev ekibi adı değildir). Önem: `Acil, Yüksek, Orta, Düşük`. Durum: `Bekliyor, Onaylandı, Sipariş Verildi, Alındı, Reddedildi`.

**`Firma Listesi`** (18): Firma · Sektör · Web · Faaliyet · Ürün · Bağlantı · Destek · Kişi · Unvan · E-posta · Telefon · Kaynak · İletişim Kaynağı · Tarih · Araştıran · Durum · Öncelik · Notlar
- Sektör: `Otomotiv ve Otomotiv Yan Sanayi, Elektronik ve Yarı İletken, Makine ve İmalat, Havacılık ve Savunma, Yazılım ve Teknoloji, Enerji ve Batarya, Lojistik ve Hizmet, Genel Sanayi`. Durum: `İletişime Geçilmedi, İletişime Geçildi, Yanıt Bekleniyor, Olumlu, Olumsuz`. Öncelik: `Yüksek, Orta, Düşük`.

Yukarıdaki Durum listelerinin ilk değerleri eski koddan, kalanları varsayımdır. Sütunda doğrulama listesi varsa o geçerlidir. `durum` hücresi boşsa ilk varsayılan döner.

### 2.3 `setup()` ile açılan sekmeler

Başlık satırı kalın ve dondurulmuş, veri sütunları `setNumberFormat('@')`; istisna `Finans.Tutar` (`#,##0.00`). `setup()` var olan sekmeyi ezmez, tekrar çalıştırılabilir ve erişemediği ya da düzenleyemediği dosyayı adıyla bildirir.

- **`Uyeler`** (7): `Nickname | Sifre | Ad_Soyad | Ana_Departman | Alt_Departman | Rol | Aktif`. `Aktif`: `Evet`/`Hayır`; okurken `true, evet, e, 1, x, aktif` (büyük/küçük harf duyarsız) aktiftir, gerisi ve boş hücre pasiftir.
- **`Isler`** (16): `ID | Ekip | Görev | Açıklama | Sorumlular | Atayan | Son_Tarih | Durum | Bitiş_Tarihi | Öncelik | Not | Puanlama | Denetleyen | Geri_Bildirim | Son_Güncelleme | Başlangıç_Tarihi`. `Puanlama` kullanılmaz, yer tutar. Sorumlular hücrede `, ` ile birleştirilir.
- **`Bildirimler`** (9): `ID | Tarih | Tur | Baslik | Mesaj | Hedef_Tur | Hedef | Baglanti | Olusturan`. `Hedef_Tur`: `kisi` (Hedef = nickname), `ekip` (ekip adı), `rol` (rol adı), `herkes` (Hedef boş).
- **`Katilim`** (10): `ID | Nickname | Kisi | Ekip | Tarih | Giris | Cikis | Not | Ekleyen | Kayit_Zamani`. `Kisi` ve `Ekip` kayıt anındaki değerdir, yalnızca Sheet'i okuyan içindir. Saatler `HH:mm` metnidir; elle girilmiş saat hücresi (`Date`, gün kesri, `9:05`, `9.05`, `2:30 PM`) okurken çevrilir, okunamayan saat boş sayılır. Var olan kurulumda `setup()` yeniden çalıştırılınca eklenir.
- **`Sirket_Kisileri`** (14): `ID | Sirket_ID | Sirket | Ad_Soyad | E_posta | Gorev | Kaynak | Telefon | LinkedIn | Iletisim_Durumu | Not | Ekleyen | Tarih | Son_Guncelleme`.
- **`Finans`** (17): `ID | Tarih | Tur | Kaynak_Kasa | Hedef_Kasa | Tutar | Fis_Durumu | Kategori | Aciklama | Yapan | Fis_Linki | Ekleyen | Kayit_Zamani | Durum | Iptal_Eden | Iptal_Zamani | Iptal_Nedeni`. `Tutar` hücrede TL cinsinden sayıdır (`1250.5`); API'ye `Math.round(x * 100)` ile kuruş döner.

Kayıt numaraları (`G-`, `B-`, `M-`) kilit altında "en büyük numara + 1", en az dört hanedir; satır sayısından üretilmez. `K-` + `Utilities.getUuid()` ilk 8 karakteridir.

---

## 3. İş kuralları

### 3.1 Ekip ve kapsam

Ekip adları ve sırası: `Şasi ve Kompozit`, `Taşıt Dinamiği`, `Güç Aktarım`, `Organizasyon`, `Yönetim Kurulu`, `Tüm Takım`. Elektronik & Yazılım yalnızca departmandır; o üyeler görevlerden yalnızca `Tüm Takım`ı görür, kaptanı görev açamaz. `Uyeler.Ana_Departman` değeri `YK` ekip adı olarak `Yönetim Kurulu`dur.

| Kullanıcı | `ekipler` (görme) | Görev açma ve tam düzenleme |
|---|---|---|
| Rol `YK` (departmanı ne olursa olsun) | yedi ekibin tümü | yedi ekibin tümü |
| Kaptan, Mekanik, alt departman dolu | alt ekip + `Tüm Takım` | alt ekip |
| Kaptan, Mekanik, alt departman boş | üç mekanik ekip + `Tüm Takım` | üç mekanik ekip |
| Kaptan, diğer departman | kendi ekibi + `Tüm Takım` | kendi ekibi |
| Üye | kendi ekibi + `Tüm Takım` | yok |
| Üye, Mekanik, alt departman boş | yalnızca `Tüm Takım` | yok |

- Ana departmanı `YK` ama rolü `YK` olmayan kişi `Yönetim Kurulu` + `Tüm Takım` görür, finans ve diğer YK yetkilerini **almaz**. Yetki yalnızca `Rol`den gelir.
- `asilEkip`: Mekanik'te alt departman, o da boşsa `Mekanik`; `YK`'da `Yönetim Kurulu`; diğerlerinde ana departman.
- Tanınmayan rol `Üye` sayılır. Tanınmayan departman yalnızca `Tüm Takım` verir.

### 3.2 Teslim durumu

`fark = sonTarih − bugün` (takvim günü, Europe/Istanbul). İlk uyan satır geçerlidir:

| Koşul | `kod` | Metin | `ton` |
|---|---|---|---|
| durum `İptal` | `iptal` | `İptal` | `""` |
| durum `Tamamlandı` | `tamamlandi` | `Tamamlandı` | `ok` |
| `sonTarih` boş ya da bozuk | `tarihsiz` | `Tarih yok` | `""` |
| `fark < 0` | `gecikti` | `X gün gecikti` | `danger` |
| `fark = 0` | `bugun` | `Bugün teslim` | `warn` |
| `fark ≤ 3` | `yaklasti` | `X gün kaldı` | `warn` |
| diğer | `normal` | `X gün kaldı` | `info` |

Geciken, bugün teslim ve yaklaşan sayımları yalnızca bu fonksiyondan yapılır. Hafta pazartesi başlar.

### 3.3 Görev durumu ve bitiş tarihi

Durumlar: `Beklemede, Yapılıyor, Sorun Yaşandı, Tamamlandı, İptal`. Öncelikler: `Acil, Yüksek, Orta, Düşük`.
- `Tamamlandı`ya geçerken `bitisTarihi` gönderilmemiş ve hücre boşsa sunucu bugünü yazar.
- `Tamamlandı`dan başka duruma geçilirse `bitisTarihi` temizlenir.
- `bitisTarihi` yalnızca sonuç durumu `Tamamlandı` iken dolu olabilir ve bugünden ileri olamaz; aksi `VALIDATION`.
- Her yazma `Son_Güncelleme`yi yeniler.

### 3.4 Şirket kimliği ve mükerrer firma

İstemcide `js/core/teams.js`, sunucuda aynı kodun birebir karşılığı bulunur. `tests/seed.js` içindeki `VEKTORLER` ikisi için de beklenen sonuçları verir.

```js
const FIRMA_EKLERI = ['as','anonim','sirketi','sirket','sti','ltd','limited','san','sanayi','tic','ticaret','ve','inc','corp','co','llc','gmbh','plc','ag'];

function normMetin(s) {                       // kişi adı ve arama karşılaştırması
  return String(s == null ? '' : s)
    .replace(/[İIı]/g, 'i').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ').trim();
}
function fnv1a(s) {                           // 32 bit, UTF-16 kod birimleri, 8 hane hex
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return ('0000000' + (h >>> 0).toString(16)).slice(-8);
}
function sirketIdUret(ad) {
  const t = normMetin(ad).replace(/&/g, ' ve ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  while (t.length > 1) {
    if (t.length > 2 && t[t.length - 1] === 's' && t[t.length - 2] === 'a') {
      t.pop(); t.pop();
      if (t.length > 1 && t[t.length - 1] === 't') t.pop(); // T.A.Ş.
    } else if (t.length > 3 && t.slice(-3).join(' ') === 'ic ve dis') t.splice(-3); // İç ve Dış Tic.
    else if (FIRMA_EKLERI.indexOf(t[t.length - 1]) >= 0) t.pop();
    else break;
  }
  const slug = t.join('-');
  if (!slug) return normMetin(ad) ? 'f-' + fnv1a(normMetin(ad)) : '';
  return slug.length <= 60 ? slug : slug.slice(0, 51).replace(/-+$/, '') + '-' + fnv1a(slug);
}
const ORTAK_ALANLAR = ['linkedin.com','instagram.com','facebook.com','twitter.com','x.com','youtube.com','google.com','wixsite.com','blogspot.com','wordpress.com','github.io','linktr.ee'];
function alanAdi(web) {                       // kayıtlı alan adı, bulunamazsa ''
  const m = String(web == null ? '' : web).trim().toLowerCase().match(/^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^\/?#@]*@)?([^\/?#:]+)/);
  const p = (m ? m[1] : '').replace(/\.+$/, '').split('.');
  if (p.length < 2 || p.some(x => !x) || /^\d+$/.test(p[p.length - 1])) return '';
  const ikinci = ['com','net','org','edu','gov','co','gen','web','info','biz','bel','pol','k12','av','dr','ac'];
  const n = p.length > 2 && p[p.length - 1].length === 2 && ikinci.indexOf(p[p.length - 2]) >= 0 ? 3 : 2;
  const alan = p.slice(-n).join('.');
  return ORTAK_ALANLAR.indexOf(alan) >= 0 ? '' : alan;
}
```

| Girdi | `sirketIdUret` | | Girdi | `alanAdi` |
|---|---|---|---|---|
| `Anka Çelik A.Ş.` | `anka-celik` | | `https://www.ankacelik.com.tr/iletisim` | `ankacelik.com.tr` |
| `ANKA ÇELİK SAN. VE TİC. LTD. ŞTİ.` | `anka-celik` | | `tr.firma.com` | `firma.com` |
| `Işık & Oğulları` | `isik-ve-ogullari` | | `linkedin.com/company/x` | (boş) |
| `Anka Çelik İç ve Dış Tic. T.A.Ş.` | `anka-celik` | | | |
| `Sanayi A.Ş.` | `sanayi` | | `firma` | (boş) |

Yeni firma, var olan herhangi bir satırla `sirketIdUret` **ya da** boş olmayan `alanAdi` eşitse mükerrerdir. Ad eşleşmesi önceliklidir. Var olan mükerrer satırlara dokunulmaz; şirket sayfası ilk satırı kullanır.

### 3.5 Satır kimliği (ID sütunu olmayan sekmeler)

Fikir ve İhtiyaç satırları satır numarasıyla değil içerikle tanınır; Sheet sıralansa da doğru satır güncellenir. Kimlik: önek + SHA-256(UTF-8) onaltılık özetinin ilk 10 hanesi. Fikir: `F-` + özet(`tarih|oneren|baslik`). İhtiyaç: `I-` + özet(`tarih|kisi|ihtiyac`). Değerler API'ye dönen metinlerdir. Aynı özet yinelenirse yukarıdan aşağı ikinciye `-2`, üçüncüye `-3` eklenir. Güncellemede kimlik kilit altında yeniden hesaplanır; bulunamazsa `NOT_FOUND`. İstemci kimliği çözümlemez.

### 3.6 Hücreye yazma ve hücreden okuma

Kullanıcıdan gelen **her** serbest metin hücreye `metinHucre()` ile yazılır:
```js
const cevrilebilir = (s) => /^[^\p{L}]|\d/u.test(s) || /^(true|false|doğru|yanl[ıi]ş)$/i.test(s);
function metinHucre(v) {
  const s = String(v == null ? '' : v).replace(/\u0000/g, '');
  return s && cevrilebilir(s) ? "'" + s : s;
}
function hucreMetin(v, tz, zamanli) {         // tz = dosyanın kendi saat dilimi
  if (v instanceof Date) return Utilities.formatDate(v, tz, zamanli ? 'dd.MM.yyyy HH:mm' : 'dd.MM.yyyy');
  const s = String(v == null ? '' : v);
  return (s[0] === "'" && cevrilebilir(s.slice(1)) ? s.slice(1) : s).trim();
}
```
Baştaki `'` işaretini Sheets metin belirteci sayar ve değere katmaz; böylece `=IMPORTXML(...)` formül, `+90 5…` toplama, `1-2` ve `Ocak 2026` tarih olmaz. CSV dışa aktarımda da `= + - @` ile başlayan metin hücreleri `'` ile korunur (`csvDownload` yapar). Hücre `Date` dönerse dosyanın saat dilimiyle biçimlenir.

### 3.7 Oturum

- Token: `base64url(JSON{ n: nickname, p: şifre izi, t: verilme (sn), e: bitiş (sn) }) + "." + base64url(HMAC-SHA256(gövde, TOKEN_SECRET))`. Süre 30 gün. Şifre izi: `HMAC-SHA256(nickname + "\n" + şifre, TOKEN_SECRET)` ilk 16 hex. Şifrenin kendisi token'a, yanıta ya da günlüğe girmez.
- İmza sabit süreli karşılaştırılır. Her istekte üye satırı `Uyeler`den okunur; rol, departman, `Aktif` ve şifre izi oradan doğrulanır.
- Nickname karşılaştırması `normMetin` ile, şifre `trim` sonrası birebirdir. Aynı nickname iki satırdaysa ilk satır geçerlidir.
- Nickname başına 15 dakikada 5 hatalı deneme → 15 dakika `RATE_LIMITED`, bu sürede doğru şifre de kabul edilmez. Başarılı giriş sayacı sıfırlar. Bilinmeyen nickname de sayılır. Gerçek üyenin sayacı Script Properties'te (`giris:<özet>`, başarılı girişte silinir), bilinmeyeninki `CacheService`te durur; rastgele adlarla önbellek doldurularak kilit düşürülemez. Kabul edilen sınır: önbellek doldurulursa yalnızca bilinmeyen adın kilidi düşer, yani bir adın var olduğu anlaşılabilir. Sunucu meşgulse `auth.login` de `BUSY` dönebilir.

### 3.8 Finans eşitlikleri

Yalnızca `durum = "Geçerli"` satırlar, kuruş tam sayılarıyla:
```
bakiye(k)  = Σ Gelir(hedef=k) + Σ Transfer(hedef=k) − Σ Harcama(kaynak=k) − Σ Transfer(kaynak=k)
toplam     = nakit + madenVakfi = gelir − harcama
harcama    = fisli + fissiz
```
Transfer `toplam`, `gelir` ve `harcama`yı değiştirmez.

### 3.9 Push ve bildirim

- Alıcı, OneSignal kişi kimliğidir (`external_id` = `normMetin(nickname)`; istemci `OneSignal.login`, sunucu `include_aliases`). Çıkış yalnızca o cihazı kişiden ayırır. `user`, `dept`, `role` etiketleri de yazılır ama gönderimde kullanılmaz ve çıkışta silinmez: etiketler kişinin bütün cihazlarında ortaktır.
- Aç/kapa (Profil): tercih cihazda, kişi bazında durur (`rp:push-kapali`, kişi özeti) ve çıkışta silinmez. Kapatmak yalnızca o cihazı susturur; her açılışta cihaz kaydı sıfırlanır (kapat, kişiyi doğrula, aç).
- Görev oluşturulunca: `sorumlular` adları `normMetin(Ad_Soyad)` ile `Uyeler`de aranır. Eşleşen, aktif ve görevin ekibini görebilen her kişiye `kisi` bildirimi ve kişi kimliğiyle push gider. Hiç eşleşme yoksa ekibe tek `ekip` bildirimi yazılır. Kişilerin hiçbirinde push açık değilse push gitmez, ekibe düşmez; görev kişinin zilinde görünür.
- Görev güncellenince (`tasks.update`), yalnızca `kisi` bildirimi; ekibe hiçbir durumda düşmez. Telefona (push) sorumlu ekleme ve kaptana `tamamlandi` gider; `sorun` ve atayana yazılan `tamamlandi` yalnızca zilde görünür:
  - Durum "Sorun Yaşandı"ya geçerse (`tur: "sorun"`): ekibin kaptanlarına ve atayana. Zil mesajında notun ilk 140 karakteri bulunur.
  - Durum "Tamamlandı"ya geçerse (`tur: "tamamlandi"`): ekibin kaptanlarına push ve zil; kaptan olmayan atayana yalnızca zil.
  - Sorumlu eklenirse (`tur: "gorev"`): yalnızca yeni eklenen, eşleşen, aktif ve ekibi görebilen kişilere.
  - Kaptan: rolü `Kaptan` olan ve oluşturma kapsamı ekibi içeren aktif üye. `Tüm Takım` ve `Yönetim Kurulu`nda kaptan yoksa rolü `YK` olanlar. Atayan, adı tek bir üyeyle eşleşen, aktif ve ekibi görebilen kişidir.
  - İşlemi yapan bildirim almaz. Kişi bir güncellemeden en çok bir bildirim alır (önce atama, sonra sorun, sonra tamamlandı). Aynı görev, `tur` ve kişi için aynı gün ikinci kayıt üretilmez; `sorun` yalnızca aynı notla 30 dakika içinde yinelenirse susar.
- Ekip push'u, o an aktif olan ekip üyelerine kişi kişi gider (mekanik ekiplerde `Mekanik` kaptanı, `Yönetim Kurulu`nda rolü `YK` olanlar da; `Tüm Takım`da herkes).
- Kişi kimliğini istemci yazdığı için push gizli kanal değildir: finans verisi, kişi e-postası ve şifre asla push ya da `Bildirimler` içeriğine girmez.
- `gunlukHatirlatma()` (her gün 09:00 tetikleyicisi): durumu `Tamamlandı`/`İptal` olmayan görevlerde `fark` 1 iken sorumlulara (yoksa ekibe), −1 iken yalnızca ekibin kaptanlarına `hatirlatma` ve push üretir. Aynı gün ikinci çalışma yeni kayıt açmaz.
- `ONESIGNAL_*` boşsa push atlanır, `Bildirimler` satırı yine yazılır, `bildirim: "kapali"` döner.

### 3.10 Backend giriş noktaları

`doPost(e)`, `doGet()`, `setup()`, `tetikleyiciKur()`, `gunlukHatirlatma()`. Bu adlar test altyapısı ve README tarafından kullanılır. Yazma aksiyonları `LockService.getScriptLock()` altında çalışır.

---

## 4. Arayüz çekirdeği

### 4.1 Modül sözleşmesi

Her rota modülü şunu dışa verir:
```js
export default {
  title: 'Fikir Havuzu',                 // metin ya da (ctx) => metin
  render(root, ctx) { … return cleanup } // eşzamanlı ya da async; cleanup isteğe bağlı fonksiyon
  onQuery(ctx) { … }                     // isteğe bağlı: yalnızca ?sorgu değişince, yeniden render yerine
};
```
- `root` boş bir `div`'dir; modül yalnızca bunun içine yazar. `document.body`'ye düğüm eklenmez.
- `cleanup` rota değişince **her zaman** çağrılır; async `render` o sırada sürüyorsa bittiğinde çağrılır. Zamanlayıcı, gözlemci, abonelik ve animasyon burada durur. `ctx.signal` da o anda iptal olur; dinleyiciler `{ signal: ctx.signal }` ile eklenebilir.
- `render` hata fırlatırsa kabuk ayakta kalır ve "Bu ekran açılamadı" durumu gösterilir.
- Sayfada tek `h1` olur; `pageHead` üretir.

`ctx`:

| Alan | Açıklama |
|---|---|
| `user` | Kullanıcı nesnesi (1.4); girişsiz rotalarda `null` olabilir |
| `route` | Rota adı, ör. `isler` |
| `params` | `#/sirket/<id>` için `{ id }` |
| `query` | Düz nesne: `{ gorunum: 'aylik' }` |
| `signal` | `AbortSignal` |
| `navigate(yol, { replace, query })` | `navigate('isler', { query: { gorunum: 'liste' } })`, `navigate('sirket/anka-celik')` |
| `refresh()` | Ekranı baştan kurar |
| `bootstrap()` | `Promise<bootstrap yanıtı>`, önbellekli |

**`openCreate(ctx, baslangic = {})`**: Hızlı Ekle (`+`) ve modülün kendi "ekle" butonu aynı fonksiyonu çağırır. Modül ekranda değilken de çalışmalıdır; `ctx` burada `user`, `navigate`, `bootstrap` ve hiç iptal olmayan bir `signal` taşır. Formu açar, kaydeder, toast gösterir, ilgili önbelleği geçersiz kılar. `Promise<kayıt | null>` döner (vazgeçilirse `null`).

| Dosya | Hızlı Ekle satırı | Görünür |
|---|---|---|
| `modules/fikir.js` | Post / Reels fikri | herkes |
| `modules/atolye.js` | Atölye ihtiyacı | herkes |
| `modules/katilim.js` | Atölye katılımı gir (form açmaz, `#/katilim`e götürür) | Kaptan, YK |
| `modules/sponsor.js` | Olası sponsor | herkes |
| `modules/isler/index.js` | Görev | Kaptan, YK |
| `modules/finans.js` | Finans hareketi (`baslangic.tur` isteğe bağlı) | YK |

**Pencere açmadan düzenlenen ekran** `ekranTaslagiBagla({ kirliMi, birak, kayit }, signal)` (`ui.js`; `kayit()` sürmekte olan kaydın `Promise<boolean>`ı ya da `null`, çıkış onu bekler ve `false` ise ekranda kalır) ile kaydedilmemiş değişikliğini bildirir. Router adres değişmeden önce sorar, sayfa kapanırken tarayıcı uyarır, `kaydedilmemisVar()` bunu da sayar.

**Açık form korunur:** Ekranı yeniden çizen işler (`online`, rol değişimi, yeni sürüm bildirimi) `ui.js`'teki `pencereYokken(ad, fn)` ile pencere kapanana kadar bekler. Form doluyken oturum düşerse aynı kişi pencere içinden yeniden girer. Yeniden çizilen satır ve butonlara `data-odak` anahtarı verilir; klavye odağı bununla geri bulunur.

### 4.2 Rotalar

| Rota | Modül | Erişim | Üst ekran |
|---|---|---|---|
| `#/giris` | `giris` | girişsiz, kabuksuz | |
| `#/yeni-uye` | `yeni-uye` | herkese açık, kabuksuz | |
| `#/genel` | `genel` | üye | |
| `#/fikir`, `#/atolye`, `#/sponsor` | aynı adlı | üye | `genel` |
| `#/katilim?gorunum=gun\|toplam\|benim&tarih=<gg.aa.yyyy>` | `katilim` | üye; sekmeler ve `tarih` yalnızca Kaptan, YK | `genel` |
| `#/departman` | `departman` | üye | |
| `#/isler?gorunum=liste\|haftalik\|aylik&gorev=<id>` | `isler/index` | üye | `departman` |
| `#/mail-bulucu?sirket=<sirketId>` | `mail-bulucu/index` | Org+YK | `departman` |
| `#/sirket/<sirketId>` | `sirket` | Org+YK | `mail-bulucu` |
| `#/finans` | `finans` | YK | |
| `#/profil` | `profil` | üye | |

Girişsiz kullanıcı `#/giris`e yönlenir ve girişten sonra istediği adrese döner. Yetkisiz rota "Bu ekrana erişimin yok" gösterir. `gorev` sorgusu görev detayını açar; `isler` bunu tüketince `navigate(..., { replace: true })` ile temizler.

### 4.3 `js/config.js`

```js
CONFIG = { API_URL, API_TIMEOUT_MS, ONESIGNAL_APP_ID, WHATSAPP_PHONE, SERVICE_WORKER,
           DRIVE: { genel, mekanik, elektronik, organizasyon, yk },             // boş olanın kartı gizlenir
           SHEETS: { fikir, atolye, sponsor },
           LINKS: { basvuruFormu, uyeBilgiFormu, instagram, linkedin, bajasae, kuralKitapcigi } }
```

### 4.4 `core/dom.js`

- `el(tag, props?, ...children) → HTMLElement`. Çocuk: metin, sayı, Node, dizi, `null/false` (atlanır). Metin her zaman text node olur. `props`: `class` (metin ya da dizi), `dataset`, `style` (nesne; `--degisken` olur), `on: { click: fn }`, `ref: fn`, boolean ve diğer nitelikler. `href`/`src` `safeUrl`den geçer, geçersizse nitelik eklenmez. `target="_blank"` için `rel="noopener noreferrer"` eklenir. `innerHTML`, `outerHTML`, `srcdoc`, `on…` metin nitelikleri ve `script, iframe, object, embed, style, link, meta, base` etiketleri hata fırlatır.
- `svg(tag, props?, ...children) → SVGElement`; izinli etiketler: `svg g path circle rect line polyline polygon ellipse text tspan title defs clipPath linearGradient stop`.
- `icon(ad, { size, label } = {}) → SVGElement`. `label` yoksa `aria-hidden`. Bilinmeyen ad hata fırlatır. Adlar: `IKONLAR`.
- `safeUrl(v) → string`: yalnızca `http:`, `https:`, `mailto:`, ayrıca `#/…` ve göreli `./…`, `assets/…`. Şemasız alan adını (`www.firma.com`) `https://` ile tamamlar. Geçersizse `''`.
- `clear(node)`, `mount(node, ...children)` (temizleyip ekler), `uid(onek) → string`.

İkonlar: `ana`, `departman`, `arti`, `takvim`, `finans`, `profil`, `zil`, `fikir`, `anahtar`, `sponsor`, `isler`, `haftalik`, `mail`, `sirket`, `geri`, `ileri`, `asagi`, `yukari`, `kapat`, `tamam`, `tamamDaire`, `uyari`, `hata`, `bilgi`, `ara`, `filtre`, `duzenle`, `sil`, `kopyala`, `disari`, `indir`, `yukle`, `yenile`, `klasor`, `tablo`, `baglanti`, `telefon`, `kisi`, `kisiler`, `saat`, `bayrak`, `yildiz`, `kilit`, `cikis`, `goz`, `gozKapali`, `paylas`, `anaEkran`, `cevrimdisi`, `ayar`, `daha`, `gelir`, `gider`, `transfer`, `fis`, `kasa`, `yapay`, `kod`, `yapistir`, `kural`, `form`, `instagram`, `disli`, `whatsapp`, `linkedin`.

### 4.5 `core/api.js`

- `api(action, data = {}, { signal, timeout } = {}) → Promise<data>`; hata halinde `ApiError { code, message, alan, detay }` fırlatır.
- `ApiError`, `yeniIstekId()`, `hataMesaji(err) → string` (her tür hatadan Türkçe metin).

### 4.6 `core/auth.js`

`getUser()`, `isLoggedIn()`, `login(nickname, sifre) → Promise<user>`, `logout({ sebep } = {}) → Promise`, `onAuthChange(fn) → unsubscribe`. `login` başarılıysa kabuk yönlendirmeyi kendisi yapar; `giris.js` yalnızca hatayı gösterir.

### 4.7 `core/store.js`

Bellek önbelleği (varsayılan tazelik 60 sn, bayat veri hemen döner ve arkada yenilenir):
- `query(action, data = {}, { ttl, force } = {}) → Promise<data>`
- `subscribe(action, data, fn, onError) → unsubscribe`: yeni veri gelince `fn(data)`.
- `peek(action, data)`, `setData(action, data, value)`, `mutate(action, data, fn)`: iyimser güncelleme için; `mutate` geri alma fonksiyonu döndürür.
- `invalidate(action)`: o aksiyonun tüm kayıtlarını bayatlatır; abonesi olan hemen yenilenir. Sonu `.` ise önek sayılır (`invalidate('finance.')`).
- `clearCache()`.

Cihaz deposu: `local.get(ad, varsayilan)`, `local.set(ad, deger)`, `local.remove(ad)`. `oturumluk` aynı arayüzle `sessionStorage` kullanır (yalnızca `katilim-taslak`: kişi kodu ve kullanıcının yazdıkları), çıkışta silinir. `rp:` öneki kendiliğinden eklenir, değer JSON'dur. Çıkışta `yeni-uye` dışındaki tüm `rp:` anahtarları silinir. **Finans, kişi ve görev verisi `local`e yazılmaz.** Kullanılan adlar: `oturum`, `bildirim-okunan`, `yeni-uye`, `kurulum-gizle`, `isler-gorunum`.

Yazma sonrası geçersiz kılınacaklar: fikir → `ideas.list`; ihtiyaç → `needs.list`; katılım → `attendance.summary`, `.mine`, `.person`; sponsor → `sponsors.list`, `mailFinder.company`; kişi → `mailFinder.company`, `sponsors.list`; görev → `tasks.list`, `notifications.list`; finans → `finance.`.

### 4.8 `core/dates.js`

Tarihler **gün numarası** (1970-01-01'den bu yana tam sayı) ile işlenir; `Date` yalnızca bu dosyada kullanılır.

`bugun()`, `parse(metin) → gün | null` (`gg.aa.yyyy`, isteğe bağlı `HH:mm`; geçersiz takvim günü `null`), `format(gün) → 'gg.aa.yyyy'`, `formatKisa(gün) → 'gg.aa'`, `formatUzun(gün) → '26 Aralık 2026 Cumartesi'`, `ekle(gün, n)`, `gunFarki(a, b) → a − b`, `haftaBasi(gün)`, `haftaGunu(gün) → 1 (Pzt)…7 (Paz)`, `parcala(gün) → { yil, ay, gun }` (ay 1–12), `gunNo(yil, ay, gun)`, `ayEkle(yil, ay, n) → { yil, ay }`, `ayIzgarasi(yil, ay) → gün[]` (pazartesiden başlar, 28/35/42), `toInput(metin) → 'yyyy-aa-gg'`, `fromInput(iso) → 'gg.aa.yyyy'`, `zamanDegeri('gg.aa.yyyy HH:mm') → sıralanabilir sayı`, `teslimDurumu(gorev, bugunNo?) → { kod, metin, ton, fark }`, `UYARI_GUN`, `AYLAR`, `GUNLER`, `GUNLER_KISA`.

### 4.9 `core/teams.js`

Sabitler: `EKIPLER` (`{ ad, kisa, kod }`), `EKIP_ADLARI`, `MEKANIK_EKIPLER`, `TUM_TAKIM`, `DEPARTMANLAR`, `ROLLER`, `GOREV_DURUMLARI`, `ONCELIKLER`, `KISI_DURUMLARI` (`Mail Atılmadı, Mail Atıldı, Yanıt Bekleniyor, Olumlu, Olumsuz`), `KASALAR`, `HAREKET_TURLERI`, `FIS_DURUMLARI`, `FINANS_KATEGORILERI`, `VARSAYILAN_SECENEKLER`.

Fonksiyonlar: `isYK(user)`, `isKaptan(user)`, `isOrgYetkili(user)`, `gorunurEkipler(user) → string[]`, `gorevAcilabilirEkipler(user) → string[]`, `gorevAcabilir(user)`, `gorevTamYetki(user, gorev)`, `gorevGuncelleyebilir(user, gorev)`, `asilEkip(user)`, `ihtiyacEkibi(user)`, `durumTonu(durum) → ton`, `oncelikTonu(oncelik) → ton`, `normMetin`, `sirketIdUret`, `alanAdi`, `whatsappUrl(mesaj)`. Arayüz kontrolleri yalnızca görünürlük içindir; güvenlik sunucudadır.

### 4.10 `core/ui.js`

**Katman**
- `openSheet({ title, subtitle, body, footer, size, dirty, onClose, initialFocus }) → sheet`. `body`/`footer`: Node ya da `(sheet) => Node | Node[]`. `size`: `sm|md|lg|xl`. `dirty: true` form değişince kapatmadan önce sorar; `() => boolean` da olur. `sheet`: `{ el, body, footer, close(sonuc, { force }), setTitle, setBody, setFooter, setBusy(bool), setClean(), closed: Promise<sonuc> }`. Esc, geri tuşu, perde, aşağı çekme, odak tuzağı ve odağı geri verme içeridedir. `setBusy(true)` iken kapanmaz.
- `confirm({ title, message, ok = 'Onayla', cancel = 'Vazgeç', danger }) → Promise<boolean>`
- `closeAllSheets() → Promise`
- `toast(mesaj, { tur: 'ok'|'info'|'warn'|'danger', sure, eylem: { metin, fn } } = {})`

**Form**
- `field(tanim) → { el, input, get(), set(v), setError(msg), validate() }`. `tanim`: `{ ad, etiket, tur, deger, zorunlu, enAz, enCok, secenekler, yerTutucu, ipucu, dogrula(v, hepsi), autocomplete, enBuyuk, onChange }`. `tur`: `text email url tel password search number textarea select chips date para check`. `date` değeri `gg.aa.yyyy`, `para` değeri kuruş (`null` boş), `check` boolean, diğerleri metin. `secenekler`: metin ya da `{ deger, metin }` dizisi. `date` için `enBuyuk` `gg.aa.yyyy`.
- `createForm(tanimlar, { onSubmit }) → { el, alanlar, values(), validate(), setErrors({ ad: msg }), setValues(obj) }`. `tanimlar` içinde dizi iki sütunlu satır, Node olduğu gibi eklenir.
- `formSheet({ title, subtitle, alanlar, ust, submitText, submit, size, basari }) → Promise<sonuc | null>`. `submit(values, istekId)` bir Promise döndürür; `VALIDATION.alan` ilgili alana yazılır, diğer hatalar formun üstünde görünür ve form açık kalır. `basari` toast metnidir.

**Parçalar**
- `button({ metin, ikon, tur, onClick, href, blok, buyuk, etiket, type, disabled })`, `tur`: `ana|sade|tehlike|whatsapp|ikon` (varsayılan çerçeveli). `ikon` türünde `etiket` zorunludur.
- `busy(btn, fn) → Promise`: meşgul durumunu yönetir, çift tıklamayı engeller.
- `badge(metin, ton, ikon?)`, `teslimRozeti(gorev)`, `personMark(adSoyad)`
- `kpi({ etiket, deger, alt, ton, onClick, href, secili })`, `kpiStrip(ogeler)`
- `chips({ secenekler, deger, onChange, etiket, kaydir }) → { el, get, set }` (tek seçim)
- `segment({ secenekler, deger, onChange, etiket }) → { el, get, set }`
- `searchBox({ yerTutucu, onInput, deger }) → { el, input }`
- `pageHead({ baslik, aciklama, eylemler })`, `section({ baslik, eylem }, ...children)`, `infoList([{ etiket, deger, tam }])` (boş değerleri atlar), `notice(metin | Node, ton)`
- `skeleton('liste'|'kpi'|'metin'|'form', adet)`, `emptyState({ ikon, baslik, metin, eylem })`, `errorState(err, onRetry)`
- `extLink(url, metin, { class } = {})`: geçersiz URL'de düz metin döndürür.

**Veri**
- `bindQuery(kutu, { action, data, render, iskelet, signal })`: `kutu` içinde yükleniyor, hata (tekrar dene) ve veri durumlarını yönetir, önbellek yenilenince `render(data)`yı yeniden çağırır. `render` Node ya da Node dizisi döndürür. `signal` iptal olunca abonelik biter. Dönüşü `{ ciz(), yenile() }`: `ciz()` eldeki veriyi yeniden çizer (filtre değişince), `yenile()` sunucudan ister. Arama kutusu ve filtreler `kutu` dışında durmalıdır, yoksa yeniden çizimde odak kaybolur.
- `copyText(metin, bildirim = 'Kopyalandı') → Promise<boolean>`
- `formatTL(kurus) → '1.250,50 ₺'`, `parseTL(metin) → kuruş | null` (`1.250,50`, `1250.5`, `1250`)
- `csvDownload(dosyaAdi, basliklar, satirlar)`: `;` ayraç, UTF-8 BOM, formül koruması.

### 4.11 `core/router.js`, `core/push.js`

- Router: `navigate(yol, secenek)`, `currentRoute()`, `hrefFor(yol, query) → '#/…'`, `accessibleRoutes(user)`, `canAccess(ad, user)`.
- Push: `pushDurumu() → 'kapali'|'desteklenmiyor'|'kurulum-gerekli'|'sorulmadi'|'acik'|'engelli'` (`kapali` = App ID boş, `kurulum-gerekli` = iOS'ta ana ekrana eklenmemiş), `pushIzniIste() → Promise<durum>` (yalnızca dokunuş içinde çağrılır), `onPushChange(fn)`.
- Kurulum (`app.js` yönetir): `core/push.js` ayrıca `kurulumDurumu() → 'kurulu'|'hazir'|'ios'|'yok'`, `kurulumIste() → Promise<boolean>` ve `onKurulumChange(fn)` verir. `beforeinstallprompt` burada yakalanır.

`oturumBagla`, `kullaniciGuncelle`, `clearLocal`, `startRouter`, `oturumDegisti`, `pushBaslat` ve `pushCikis` yalnızca kabuğun iç kullanımıdır; modüller çağırmaz.

### 4.12 CSS

Renk, boşluk ve ölçü yalnızca `tokens.css` değişkenlerinden gelir. Modül sınıfları önekli: giris `gr-`, yeni-uye `yu-`, profil `pf-`, genel (fikir, atölye, deniz, sponsor dahil) `gn-`, departman `dp-`, isler `tk-`, mail-bulucu `mb-`, sirket `sk-`, finans `fn-`, katılım `kt-`. Ana kırılım `min-width: 768px`: gezinme ve pencere biçimi yalnızca burada değişir. Modüller içerik sığmadığında ek kırılım kullanabilir (ör. aylık takvim 1024px). Yazı tipleri `assets/fonts/` içindedir; dış sunucudan yüklenmez.

| Grup | Sınıflar |
|---|---|
| Düzen | `yigin` (`--dar --genis`), `sira` (`--arasi`), `esne`, `izgara` (`--2 --3`), `bolum`, `arac` |
| Metin | `baslik-1`, `baslik-2`, `sayi`, `soluk`, `kum`, `kucuk`, `metin`, `kir`, `tek-satir`, `gizli-metin` |
| Yüzey | `kart` (`--vurgu`), `pahli`, `liste` > `satir` (`satir__ikon __govde __baslik __alt __ok`) |
| Buton | `btn` (`--ana --sade --tehlike --whatsapp --ikon --blok --buyuk`) |
| Veri | `kpi-serit` > `kpi` (`--ok --warn --danger --info`), `rozet` (`--ok --warn --danger --info --orange`), `tablo-sar` > `tablo` (`sag`), `bilgi`, `simge` |
| Form | `form`, `form__cift`, `alan`, `girdi`, `girdi-sar`, `onay`, `chipler` (`--kaydir`), `chip`, `segment` |
| Durum | `durum` (`--hata`), `iskelet`, `not` (`--ok --warn --danger --info`), `toast` |

Turuncu yalnızca ana eylem, seçili durum ve vurgu içindir. Durum hiçbir yerde yalnızca renkle anlatılmaz. Kayıt listeleri için ayrı kart yığını yerine `liste > satir` tercih edilir. Emoji kullanılmaz, ikon `icon()` ile gelir. Anton yalnızca sayfa başlığı ve KPI değerindedir.

### 4.13 Örnek modül

```js
import { el } from '../core/dom.js';
import { api } from '../core/api.js';
import { invalidate } from '../core/store.js';
import { bindQuery, button, emptyState, formSheet, pageHead } from '../core/ui.js';

export async function openCreate(ctx) {
  const { secenekler } = await ctx.bootstrap();
  const sonuc = await formSheet({
    title: 'Yeni ihtiyaç',
    submitText: 'Gönder',
    basari: 'İhtiyaç listeye eklendi',
    alanlar: [
      { ad: 'ihtiyac', etiket: 'Ne lazım?', tur: 'text', zorunlu: true, enAz: 2, enCok: 160 },
      { ad: 'onem', etiket: 'Önemi', tur: 'chips', zorunlu: true, deger: 'Orta', secenekler: secenekler.ihtiyac.onem },
    ],
    submit: (degerler, istekId) => api('needs.create', { ...degerler, istekId }),
  });
  if (sonuc) invalidate('needs.list');
  return sonuc ? sonuc.item : null;
}

export default {
  title: 'Atölye İhtiyaç',
  render(root, ctx) {
    const kutu = el('div');
    root.append(
      pageHead({ baslik: 'Atölye İhtiyaç', eylemler: [button({ metin: 'İhtiyaç ekle', ikon: 'arti', tur: 'ana', onClick: () => openCreate(ctx) })] }),
      kutu,
    );
    bindQuery(kutu, {
      action: 'needs.list', signal: ctx.signal,
      render: ({ items }) => items.length
        ? el('div', { class: 'liste' }, items.map((x) => el('div', { class: 'satir' }, x.ihtiyac)))
        : emptyState({ ikon: 'anahtar', baslik: 'Henüz ihtiyaç yok', metin: 'İlk ihtiyacı sen ekle.' }),
    });
  },
};
```

---

## 5. Dosya sahipliği

| Sahip | Dosyalar |
|---|---|
| Temel (koordinatör) | `index.html`, `manifest.json`, `sw.js`, `OneSignalSDKWorker.js`, `css/{tokens,shell,components}.css`, `js/config.js`, `js/app.js`, `js/core/*`, `docs/SOZLESME.md`, `tests/*` |
| A | `js/modules/{giris,yeni-uye,profil}.js`, `css/{giris,profil}.css` (yeni üye sayfası kendi başına: `yeni-uye/index.html`) |
| B | `js/modules/{genel,fikir,atolye,katilim,deniz-widget,sponsor,departman}.js`, `js/core/katilim.js`, `css/{genel,departman,katilim}.css` |
| C | `js/modules/isler/{index,liste,haftalik,aylik,form}.js`, `css/isler.css` |
| D | `js/modules/mail-bulucu/{index,prompt,parser}.js`, `js/modules/sirket.js`, `css/mail-bulucu.css` (şirket sayfası stilleri dahil) |
| E | `js/modules/finans.js`, `css/finans.css` |
| F | `backend/apps_script.gs`, `README.md` |

- Yeni dosya gerekirse koordinatöre bildirilir: `sw.js` önbellek listesine ve gerekiyorsa `index.html`'e eklenmelidir.
- Bir modül başka sahibin modülünü yalnızca yukarıdaki dışa aktarımlarla kullanır. `deniz-widget.js`: `mountDeniz(kutu) → cleanup`. `departman.js` görev listesi çizmez, `#/isler`e bağlar.
- Her yayında `sw.js` içindeki `SURUM` artırılır; artırılmazsa kurulu cihazlar eski dosyalarda kalır.

## 6. Test ortamı

`node tests/dev-server.js --port 8080` → `http://127.0.0.1:8080/randiman-portal/`. Ayrıntılar, test kullanıcıları ve hata benzetimi `tests/README.md`'dedir. `backend/apps_script.gs` yoksa sunucu bu sözleşmeye uyan, rol duyarlı bir taklitle yanıt verir; dosya oluşunca gerçek kod bellekteki Sheets üzerinde çalışır.
