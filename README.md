# İTÜ Randıman Ana Takım Portalı

Takımın tüm araçlarını tek yerde toplayan, telefona kurulabilen web uygulaması: fikir havuzu, atölye ihtiyaçları, atölye katılımı, sponsor listesi, görev takibi, Mail Bulucu, şirket sayfaları, finans ve bildirimler.

Üç parçadan oluşur:

| Parça | Nerede | Ne yapar |
|---|---|---|
| Arayüz | GitHub Pages (bu repo) | Üyelerin gördüğü ekranlar |
| Sunucu | Google Apps Script (`backend/apps_script.gs`) | Girişi ve yetkiyi denetler, tabloları okur ve yazar |
| Veri | Google Sheets | Tüm kayıtlar |

Kurulumu baştan sona bir kez yaparsın. Bölümleri sırayla izle; her bölümün sonunda ne görmen gerektiği yazar.

**İçindekiler:** [1. Başlamadan önce](#1-başlamadan-önce) · [2. Sunucuyu kur](#2-sunucuyu-kur) · [3. Üyeler dosyası](#3-üyeler-dosyası) · [4. Finans dosyası](#4-finans-dosyası) · [5. Sunucuyu yayınla](#5-sunucuyu-yayınla) · [6. Siteyi yayınla](#6-siteyi-yayınla) · [7. Bildirimler](#7-bildirimler-onesignal) · [8. Eski verileri taşı](#8-eski-exceldeki-görevleri-taşı) · [9. Kontrol listesi](#9-kontrol-listesi) · [10. Eski sistemi kapat](#10-eski-sistemi-kapat) · [11. Güncelleme](#11-sonradan-güncelleme) · [12. Sık sorunlar](#12-sık-sorunlar) · [13. Yerel test](#13-yerel-test)

---

## 1. Başlamadan önce

**Hangi Google hesabı?** Portalın sunucusu tek bir hesap adına çalışır. Portalı yöneten kişinin **kişisel Google hesabını** kullan ve bütün adımları o hesapla yap. Okul ya da kurum hesaplarında 5. bölümdeki "Herkes" seçeneği kapalı olabilir.

**Üç mevcut dosyada düzenleme yetkisi.** Bu dosyaların sahipleri farklı kişiler olabilir. Kullanacağın hesapla her birini aç:

1. [Post ve Reels Fikir Havuzu](https://docs.google.com/spreadsheets/d/1kyseBEuLI3OXshclKqT-wZ5Xcb-_0IIcP86AC2T8MJA/edit)
2. [Atölye İhtiyaç Listesi](https://docs.google.com/spreadsheets/d/1a_8D3wXsIZ1qp4dDSxPFtJMCNTY5N6Mq3ID2ZRj1cng/edit)
3. [Olası Sponsor Listesi](https://docs.google.com/spreadsheets/d/19iSR-H1-pmBy93JZtO6AytGsCfd40bIhh3Hg5nJTslw/edit)

Bir hücreye tıklayınca yazı yazabiliyorsan tamam. Üstte "Yalnızca görüntüleme" yazıyorsa dosyanın sahibinden seni **Paylaş** penceresinden **Düzenleyici** olarak eklemesini iste.

**Sponsor dosyasının paylaşımına da bak.** Şirketlerde çalışan kişilerin adı, e-postası ve telefonu bu dosyaya yazılacak. Paylaş penceresinde "Genel erişim" **Kısıtlanmış** olmalı. "Bağlantıya sahip olan herkes" açıksa portalın gizlediği bilgileri bağlantıyı bilen herkes görebilir; bağlantı bu repoda yazılıdır. Aynı pencerede "Erişimi olan kişiler" listesine de bak: burada adı olan herkes, portal gizlese bile iletişim bilgilerini dosyadan okuyabilir. Yalnızca YK ve Organizasyon kalmalı.

---

## 2. Sunucuyu kur

### 2.1 Kodu yapıştır

1. [script.google.com](https://script.google.com) adresini aç, **Yeni proje**'ye tıkla.
2. Sol üstteki "Adsız proje" yazısına tıkla, adını `Randıman Portal Sunucusu` yap.
3. Açılan `Kod.gs` dosyasındaki her şeyi sil.
4. Bu repodaki `backend/apps_script.gs` dosyasının **tamamını** kopyalayıp yapıştır.
5. Disket simgesiyle (Ctrl+S) kaydet.

> Bu Apps Script projesini kimseyle paylaşma. Projeyi düzenleyebilen kişi şifrelere ve finans dosyasına da ulaşabilir.

### 2.2 `setup()` çalıştır

1. Üst çubuktaki fonksiyon listesinden `setup` seç, **Çalıştır**'a tıkla.
2. "Yetkilendirme gerekli" penceresinde **İzinleri incele** de ve hesabını seç.
3. "Google bu uygulamayı doğrulamadı" uyarısı çıkarsa **Gelişmiş**'e, sonra **Randıman Portal Sunucusu adlı projeye git**'e tıkla. Uyarı, kodu kendin yazıp kendin çalıştırdığın için çıkar.
4. İstenen izinlerin hepsini onayla: tablolar (kayıtlar için), dış hizmete bağlanma (bildirimler için), tetikleyici (günlük hatırlatma için).
5. Alttaki **Yürütme günlüğü**'nü oku.

Günlükte şunlar görünür:

- Üç mevcut dosyanın açılıp düzenlenebildiği ve sütun başlıkları. Başlıkların sırası dosyadakiyle aynı olmalıdır; portal sütunları sırasına göre okur.
- Yeni açılan üç dosyanın adresleri: **Randıman Üyeler**, **Randıman Portal** ve **Randıman Finans**. Dosyalar Drive'ında durur ve kimseyle paylaşılmaz.
- En altta `SONUÇ: Kurulum hazır.`

`[SORUN]` ile başlayan satır varsa cümlede yazanı düzelt ve `setup`'ı yeniden çalıştır. `setup` istediğin kadar çalıştırılabilir; var olan dosyaya ve kayda dokunmaz.

### 2.3 Gizli ayarlar (Script Properties)

Sol menüdeki dişli simgesi **Proje Ayarları** > en altta **Komut dosyası özellikleri**. `setup()` dört değeri kendisi yazar:

| Özellik | Kim yazar | Açıklama |
|---|---|---|
| `UYELER_SHEET_ID`, `PORTAL_SHEET_ID`, `FINANS_SHEET_ID` | `setup()` | Yeni dosyaların kimlikleri |
| `TOKEN_SECRET` | `setup()` | Oturumları imzalayan rastgele anahtar |
| `APP_URL` | sen | Portalın adresi, 6. bölümden sonra |
| `YK_DRIVE_URL` | sen | Yönetim Kurulu Drive klasörü; yalnızca `Rol` değeri `YK` ya da `Kaptan` olanlara görünür |
| `ONESIGNAL_APP_ID`, `ONESIGNAL_REST_KEY` | sen | Bildirimler, 7. bölümde |

Yeni özellik eklemek için **Komut dosyası özelliklerini düzenle** > **Komut dosyası özelliği ekle** > ad ve değeri yaz > **Kaydet**. Bu değerleri GitHub'a, WhatsApp'a ya da bir dosyaya yazma.

---

## 3. Üyeler dosyası

Takımın nickname ve şifreleri **Randıman Üyeler (ÖZEL - paylaşma)** dosyasındadır. Bu dosyayı yalnızca portal yöneticisi açabilmelidir.

### 3.1 Dosyayı yalnızca kendine kapat

Drive'da bir klasöre konan dosya, klasörün paylaşımını da devralır. `Randıman YK` klasörü başkalarıyla paylaşılmışsa dosyayı doğrudan içine koyma. Google tek bir dosyada devralınan erişimi kapatmaya izin vermez; bu ayar yalnızca **klasörde** vardır.

**Yol A: `Randıman YK` klasörünün sahibi sensen**

1. Bilgisayarda Drive'ı aç, `Randıman YK` klasörüne gir, içinde `Üyeler (özel)` adlı yeni bir klasör aç.
2. Klasöre sağ tıkla > **Paylaş** > **Paylaş**. Açılan pencerede dişli simgesine (**Ayarlar**) tıkla.
3. **Erişimi sınırla** (Limit access) ayarını aç, **Geri**'ye bas.
4. "Erişimi olan kişiler" listesinde senden başka biri varsa kaldır. "Genel erişim" **Kısıtlanmış** olsun.
5. **Randıman Üyeler** dosyasını bu klasöre taşı.
6. Dosyaya sağ tıkla > **Paylaş**. Listede yalnızca sen olmalısın.

**Yol B: klasörün sahibi başkasıysa, ayar görünmüyorsa ya da emin değilsen**

Dosyayı `Randıman YK` klasörünün **dışında**, kendi Drive'ında (Drive'ım) bırak. `setup()` onu zaten oraya koyar. Portal dosyayı klasörden değil kimliğinden bulur, bu yüzden yeri fark etmez.

**Kontrol:** Dosyanın adresini gizli pencerede ya da takımdan birinin hesabıyla aç. "Erişim izni gerekiyor" ekranı çıkmalı.

### 3.2 Üye ekle

`Uyeler` sekmesinde her satır bir kişidir:

| Sütun | Ne yazılır |
|---|---|
| `Nickname` | Giriş adı. Herkeste farklı olmalı. Büyük/küçük harf fark etmez |
| `Sifre` | Kişiye vereceğin şifre. Tahmin edilmesi zor, kişiye özel bir şifre seç |
| `Ad_Soyad` | Görevlerde ve kayıtlarda görünecek ad |
| `Ana_Departman` | `Mekanik`, `Elektronik & Yazılım`, `Organizasyon` ya da `YK` |
| `Alt_Departman` | Yalnızca Mekanik: `Şasi ve Kompozit`, `Taşıt Dinamiği`, `Güç Aktarım`. Diğerlerinde boş |
| `Rol` | `Üye`, `Kaptan` ya da `YK` |
| `Aktif` | `Evet` ya da `Hayır`. Boş hücre `Hayır` sayılır |

İlk satıra kendini `Rol = YK`, `Aktif = Evet` olarak ekle.

- **Yetkiyi `Rol` verir, departman vermez.** `Ana_Departman = YK` ama `Rol = Üye` olan kişi finansı göremez.
- Alt departmanı boş bir Mekanik **Kaptan** üç mekanik ekibi de yönetir. Alt departmanı boş bir Mekanik **Üye** yalnızca `Tüm Takım` görevlerini görür.
- Değişiklikler hemen geçerlidir, kaydetmek ya da yeniden yayınlamak gerekmez.

**Üye çıkar:** `Aktif` değerini `Hayır` yap. Açık oturumu bir sonraki işleminde kapanır. Satırı silmek yerine pasif yapmak geçmişi takip etmeyi kolaylaştırır.

**Nickname değiştir:** `Uyeler`deki değeri değiştirince **Randıman Portal** dosyasının `Katilim` sekmesindeki `Nickname` sütununda da eski adı yenisiyle değiştir (Ctrl+H); yoksa kişinin eski katılımı kopar.

**Şifre değiştir:** `Sifre` hücresini değiştir. Kişinin bütün cihazlardaki oturumu kapanır, yeni şifreyle girer.

**Çok fazla hatalı deneme:** 15 dakikada 5 yanlış denemeden sonra o nickname 15 dakika kilitlenir. Beklemek yeterlidir.

**Herkesi çıkışa zorla:** Komut dosyası özelliklerinden `TOKEN_SECRET` satırını sil, `setup()` çalıştır.

---

## 4. Finans dosyası

1. **Randıman Finans** dosyasını aç, **Paylaş**'a tıkla.
2. Yalnızca YK üyelerini tek tek ekle. **Görüntüleyici** yetkisi yeterlidir; kayıtlar portaldan girilir.
3. "Genel erişim" **Kısıtlanmış** kalsın.

Portal içinde finansı `Rol = YK` olan herkes görür ve kullanır; dosya paylaşımı yalnızca "Sheet'i aç" bağlantısının çalışması içindir. Dosyayı, YK dışından birinin görebildiği bir klasöre taşıma.

Tablodan satır silme ve tutar değiştirme. Yanlış kaydı portaldan **iptal et**; kayıt silinmez, toplama girmez ve kimin iptal ettiği görünür.

---

## 5. Sunucuyu yayınla

1. Apps Script düzenleyicisinde sağ üstten **Dağıt** > **Yeni dağıtım**.
2. "Tür seçin" yanındaki dişliden **Web uygulaması** seç.
3. Ayarlar:
   - **Şu kullanıcı olarak yürüt** (Execute as): **Ben**
   - **Erişimi olanlar** (Who has access): **Herkes** (Anyone). "Google hesabı olan herkes" **değil**.
4. **Dağıt**'a tıkla, `/exec` ile biten **Web uygulaması URL'si**ni kopyala.
5. URL'yi tarayıcıda aç. Şu satırı görmelisin: `{"ok":true,"data":{"servis":"randiman-portal"}}`

"Herkes" seçeneği verileri açmaz. Adres herkese yanıt verir ama her istekte nickname, şifre ve rol sunucuda denetlenir.

Sonra repodaki `js/config.js` dosyasını aç, URL'yi tırnakların arasına yapıştır:

```js
API_URL: 'https://script.google.com/macros/s/…/exec',
```

Aynı dosyada `WHATSAPP_PHONE` numarasının doğru olduğunu (90 ile başlayan 12 hane) ve varsa departman Drive bağlantılarını kontrol et. Bu dosya herkese açıktır; şifre ya da gizli dosya adresi yazma.

---

## 6. Siteyi yayınla

1. Dosyaları GitHub'daki repoya gönder. `index.html` en üst klasörde olmalı.
2. GitHub'da repo > **Settings** > soldan **Pages**.
3. "Build and deployment" altında **Source**: **Deploy from a branch**, **Branch**: `main`, klasör: `/ (root)` > **Save**.
4. Birkaç dakika sonra aynı sayfada sitenin adresi çıkar: `https://<hesap>.github.io/<repo>/`
5. Apps Script'te `APP_URL` özelliğine bu adresi yaz; sonu `/` ile bitsin.

**Her değişiklikte:** `sw.js` dosyasının başındaki sürümü artır, yoksa telefonlar eski sürümde kalır:

```js
const SURUM = '1.0.1';   // 1.0.0 → 1.0.1 → 1.0.2 …
```

---

## 7. Bildirimler (OneSignal)

İsteğe bağlıdır. Atlarsan portal çalışır ve üst çubuktaki zil dolar; yalnızca telefona bildirim gitmez.

### 7.1 OneSignal ayarı

1. [onesignal.com](https://onesignal.com) üzerinde hesap aç, yeni bir uygulama oluştur.
2. **Settings** > **Push & in-app** > **Web** bölümünü aç, entegrasyon türü olarak **Custom Code** seç.
3. **Site Name:** `Randıman Portal`. **Site URL:** yalnızca ana adres, repo adı olmadan: `https://<hesap>.github.io`
4. Kaydet. Sana gösterilen kodu bir yere eklemen gerekmez. Worker dosyası (`OneSignalSDKWorker.js`), yolu ve kapsamı (`/<repo>/push/onesignal/`) portalın içinde hazırdır; panelde yol ya da kapsam alanı görürsen boş bırak.
5. **Settings** > **Keys & IDs** sayfasını aç:
   - **App ID**'yi kopyala. Hem `js/config.js` içindeki `ONESIGNAL_APP_ID` alanına hem Apps Script'teki `ONESIGNAL_APP_ID` özelliğine yaz.
   - **Add Key** ile yeni bir API anahtarı oluştur. Anahtar yalnızca bir kez gösterilir. Apps Script'teki `ONESIGNAL_REST_KEY` özelliğine yapıştır; **`js/config.js`'e yazma**. IP kısıtlaması ekleme, Google'ın adresleri değişkendir.
6. `sw.js` içindeki `SURUM`'u artırıp siteyi yayınla.

### 7.2 Telefonda açma

- **Android:** Portalı Chrome'da aç, giriş yap, Profil ekranından bildirimleri aç.
- **iPhone (iOS 16.4 ve üstü):** Portalı Safari'de aç > **Paylaş** > **Ana Ekrana Ekle**. Portalı **ana ekrandaki simgeden** aç, giriş yap, Profil'den bildirimleri aç. Safari sekmesinde açıkken iPhone bildirime izin vermez.

Görev atanınca bildirim adı yazılan üyelere gider. Bildirimi kapalı olan görevi zilde görür, ekibe gitmez. Kimse atanmamışsa ya da yazılan ad hiçbir üyeyle eşleşmiyorsa ekibe gider. Göreve sonradan eklenen sorumluya da bildirim gider. Görev tamamlanınca ekibin kaptanına bildirim gider. "Sorun yaşandı" telefona gitmez, yalnızca kaptanın ve atayanın zilinde görünür. Bildirim metinleri gizli değildir; görev başlığına şifre, para ya da kişisel bilgi yazma.

Alt departmanı boş bırakılmış Mekanik üyeler, üç mekanik ekibin de ekip bildirimini alır. Kişi tek ekipteyse Üyeler dosyasında alt departmanını doldur.

### 7.3 Günlük hatırlatma

Apps Script'te fonksiyon listesinden `tetikleyiciKur` seç, bir kez **Çalıştır**. Her gün 09:00-10:00 arasında teslimine 1 gün kalan görev sorumlusuna, teslim tarihi 1 gün geçmiş ve bitmemiş görev ekibin kaptanına hatırlatılır. Yeniden çalıştırmak ikinci bir tetikleyici açmaz. Hemen denemek için `gunlukHatirlatma` fonksiyonunu çalıştır; aynı gün ikinci kez çalışırsa aynı hatırlatma tekrarlanmaz.

---

## 8. Eski Excel'deki görevleri taşı

Eski dosya: `Randiman_Gorev_Takibi.xlsm`, `Görevler` sayfası (başlıklar 7. satırda). Yeni yer: **Randıman Portal** dosyası, `Isler` sekmesi. Az sayıda görev varsa portaldan elle açmak daha kolaydır.

| `Isler` sütunu | Eski Excel | Not |
|---|---|---|
| A `ID` | yok | `G-0001`, `G-0002`… Zorunlu; ilk hücreleri yazıp aşağı sürükle |
| B `Ekip` | `Ekip` | `Şasi ve Kompozit`, `Taşıt Dinamiği`, `Güç Aktarım`, `Organizasyon`, `Yönetim Kurulu`, `Tüm Takım`. Listede olmayan ad portalda görünmez |
| C `Görev` | `Görev` | |
| D `Açıklama` | yok | Boş bırak |
| E `Sorumlular` | `Sorumlular` | Birden fazlaysa virgülle ayır. Bildirim için `Uyeler`deki adla aynı olmalı |
| F `Atayan` | yok | Boş kalabilir |
| G `Son_Tarih` | `Son tarih` | `26.12.2026` biçiminde |
| H `Durum` | `Durum` | `Beklemede`, `Yapılıyor`, `Sorun Yaşandı`, `Tamamlandı`, `İptal` |
| I `Bitiş_Tarihi` | `Bitiş tarihi` | Yalnızca tamamlananlarda |
| J `Öncelik` | yok | `Acil`, `Yüksek`, `Orta` ya da `Düşük`; bilmiyorsan `Orta` |
| K `Not` | `Not` | |
| L `Puanlama` | yok | Kullanılmıyor, boş bırak ama sütunu silme |
| M `Denetleyen` | `Denetleyen kişi` | |
| N `Geri_Bildirim` | `Geri bildirim` | |
| O `Son_Güncelleme` | yok | Boş bırak |
| P `Başlangıç_Tarihi` | yok | `20.12.2026` biçiminde; boşsa Çizelge yalnızca son tarihi nokta olarak gösterir |

1. Sütunları tek tek kopyala, **Ctrl+Shift+V** (yalnızca değerleri yapıştır) ile yapıştır. Böylece sütunların metin biçimi bozulmaz.
2. `Teslim takibi`, `Hafta başı`, `Sıra anahtarı` ve `Plan metni` sütunlarını taşıma; portal bunları kendisi hesaplar.
3. "Bu Excel'in kullanımı için örnek" satırını atla.
4. Portalda Liste görünümünden birkaç görevin tarihini kontrol et.

---

## 9. Kontrol listesi

Siteyi yayınladıktan sonra telefondan dene:

- [ ] Yanlış şifreyle giriş "Nickname veya şifre hatalı." diyor.
- [ ] Kendi hesabınla giriş yapılıyor, Finans ekranı açılıyor.
- [ ] `Rol = Üye` olan bir hesapla girince Finans görünmüyor, yalnızca kendi ekibinin ve `Tüm Takım`ın görevleri görünüyor.
- [ ] Bir fikir, bir ihtiyaç ve bir sponsor ekle; üç mevcut Sheet'te doğru sütunlara düştüğünü gör. Deneme satırlarını sonra Sheet'ten sil.
- [ ] Aynı firmayı ikinci kez eklemeye çalışınca "zaten listede" uyarısı çıkıyor.
- [ ] Bir görev oluştur, durumunu `Tamamlandı` yap; bitiş tarihi kendiliğinden geliyor.
- [ ] Küçük bir finans kaydı gir, sonra iptal et; toplam eski hâline dönüyor.
- [ ] Bir üyenin `Aktif` değerini `Hayır` yapınca o kişi bir sonraki işleminde çıkışa düşüyor.
- [ ] Yeni Üye akışındaki WhatsApp butonu doğru kişiyi açıyor.
- [ ] Telefonda "Ana ekrana ekle" ile kuruluyor, uygulama gibi açılıyor.
- [ ] (Bildirim kurulduysa) Kendine görev atayınca telefona bildirim geliyor.
- [ ] Üyeler dosyası başka bir hesapla açılmıyor.

---

## 10. Eski sistemi kapat

Portal birkaç gün sorunsuz çalıştıktan sonra yap. Eski sunucular şifresiz kayıt kabul ettiği için açık bırakılmamalıdır.

Fikir havuzu, atölye ihtiyaç, sponsor öneri ve iş takip araçlarının, varsa takımın diğer eski araçlarının Apps Script projeleri için:

1. İlgili Google Sheet'i aç > **Uzantılar** > **Apps Script**. Bunu dağıtımı yapan hesapla yap.
2. **Dağıt** > **Dağıtımları yönet** > etkin dağıtımı seç > **Dağıtımı arşivle**.
3. İş takip projesinde eski günlük tetikleyici varsa soldaki saat simgesinden (**Tetikleyiciler**) sil.
4. Eski GitHub sayfalarına yeni portalın bağlantısını koy ya da Pages yayınını kapat.

Sheet dosyalarını **silme**; portal fikir, atölye ve sponsor dosyalarını kullanmaya devam eder. İş takip dosyasındaki eski departman şifrelerini başka yerde kullanma.

---

## 11. Sonradan güncelleme

**Arayüz değiştiyse** (`js/`, `css/`, `index.html`): `sw.js` içindeki `SURUM`'u artır, GitHub'a gönder.

**Sunucu kodu değiştiyse** (`backend/apps_script.gs`): yalnızca kaydetmek yetmez, **aynı dağıtıma** yeni sürüm ver.

1. Yeni kodu Apps Script'e yapıştır, kaydet.
2. **Dağıt** > **Dağıtımları yönet**.
3. Etkin dağıtımı seç, kalem simgesine (**Düzenle**) tıkla.
4. **Sürüm** listesinden **Yeni sürüm** seç, **Dağıt**.

URL değişmez, `js/config.js`'e dokunman gerekmez. **Yeni dağıtım** açarsan adres değişir ve portal eski kodu kullanmaya devam eder.

**Yeni sekme geldiyse** (ör. atölye katılımı için `Katilim`): yeni kodu yapıştırdıktan sonra, dağıtmadan önce düzenleyicide `setup()`'ı bir kez yeniden çalıştır. Günlükte `Portal dosyası / Katilim sekmesi kuruldu.` yazmalı; var olan sekmelere ve kayıtlara dokunulmaz. Çalıştırılmazsa yalnızca o ekran "sunucu ayarları eksik" der, portalın kalanı çalışır.

Yeni kod ek izin istiyorsa yayınlamadan önce düzenleyicide `setup()` çalıştırıp izni onayla.

---

## 12. Sık sorunlar

| Belirti | Neden ve çözüm |
|---|---|
| "Portal henüz sunucuya bağlanmadı" | `js/config.js` içinde `API_URL` boş. 5. bölüm |
| "Portalın sunucu ayarları eksik ya da bir dosyaya erişilemiyor" | `setup()` çalıştır, `[SORUN]` satırına bak. Çoğu zaman bir dosyanın paylaşımı kaldırılmış ya da sekmesinin adı değişmiştir |
| "Sunucudan beklenmeyen bir yanıt geldi" | Dağıtımda erişim **Herkes** değil ya da izinler onaylanmamış. URL'yi gizli pencerede aç; Google giriş ekranı çıkıyorsa 5. bölümdeki ayarı düzelt |
| "Beklenmeyen bir hata oluştu" | Apps Script'te soldan **Yürütmeler**'i aç, hatalı satıra tıkla. Kayıt eklerken çıkıyorsa Sheet'te korunan sayfa ya da aralık olabilir (**Veri** > **Sayfaları ve aralıkları koru**) |
| "Sunucu şu anda yoğun" | Aynı anda çok kişi kaydediyor. Birkaç saniye sonra yeniden dene |
| Kod değişti ama etkisi yok | Sunucu: aynı dağıtıma yeni sürüm verilmemiş. Arayüz: `SURUM` artırılmamış. 11. bölüm |
| Açılır listeye eklediğin seçenek portalda yok | Seçenekler 10 dakika bellekte tutulur, sonra gelir |
| Kişinin eski atölye katılımı kayboldu | Nickname'i değişmiş. `Katilim` sekmesindeki eski nickname'leri de yenisiyle değiştir |
| Elle girilen katılım görünmüyor | `Katilim` sekmesinde `Nickname` boş ya da farklı, `Tarih` okunamıyor ya da ileri bir gün. Saatleri `18:30` biçiminde yaz; okunamayan saat o günü "saatsiz" yapar |
| Elle girilen görev görünmüyor | `Ekip` adı 8. bölümdeki listeyle aynı değil ya da `ID` boş |
| Şifre doğru ama giriş olmuyor | `Aktif` sütunu `Evet` mi? Aynı nickname iki satırda mı? İki satır varsa üstteki geçerlidir |
| Şifrenin başındaki sıfır kayboldu | Hücre biçimi sayı olmuş. **Biçim** > **Sayı** > **Düz metin** seç, şifreyi yeniden yaz |
| Şirketin kişileri kayboldu | `Firma Listesi`nde firma adı elle değiştirilmiş. Kişiler firma adından üretilen kimliğe bağlıdır; adı eski hâline getir |
| Bildirim gelmiyor | iPhone'da portal ana ekrandan açılmalı. Profil ekranında bildirim durumu "açık" mı? İki OneSignal özelliği de girili mi? |
| Hatırlatma gelmiyor | Apps Script'te **Tetikleyiciler** sayfasında `gunlukHatirlatma` görünmeli. Yoksa `tetikleyiciKur` çalıştır |

**Sheet'lerde elle çalışırken:** satırları sıralayabilir, filtreleyebilir ve düzenleyebilirsin. Sütun ekleme, silme ya da yer değiştirme; sekme adını değiştirme; `ID` sütunlarına dokunma.

---

## 13. Yerel test

Yalnızca [Node.js](https://nodejs.org) (22.12 ya da üstü) gerekir. Canlı dosyalara bağlanmaz; uydurma veriyle çalışır.

```
node tests/dev-server.js --port 8080
```

Adres: `http://127.0.0.1:8080/randiman-portal/`. Test kullanıcıları (`uye.sasi`, `kaptan.sasi`, `uye.org`, `yk`…) ve şifreleri [tests/README.md](tests/README.md) dosyasındadır. Sunucu, `backend/apps_script.gs` dosyasının kendisini bellekteki tablolar üzerinde çalıştırır.

Geliştirenler için: kurallar, veri şemaları ve API tanımı [docs/SOZLESME.md](docs/SOZLESME.md) dosyasındadır.
