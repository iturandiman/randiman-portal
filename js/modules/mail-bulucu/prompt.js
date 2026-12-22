/** Üyenin kendi yapay zekasına vereceği istem. Saf fonksiyon; projenin başka dosyasına bağlı değildir. */

/** Tek satıra indirir; istemin yapısını bozabilecek tırnak, kod bloğu ve etiket işaretlerini atar. */
export function istemMetni(v, enCok = 160) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
    .replace(/[`"“”„«»<>{}[\]\\|]+/g, ' ')
    .replace(/['‘’]+/g, '’')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, enCok)
    .trim();
}

/** { sirket, web, roller: string[] } → istem metni */
export function istemOlustur({ sirket, web = '', roller = [] }) {
  const ad = istemMetni(sirket);
  const adres = istemMetni(web, 200).split(' ')[0];
  const gorulen = new Set();
  const hedef = roller.map((r) => istemMetni(r, 80)).filter((r) => {
    const a = r.toLocaleLowerCase('tr-TR');
    return r && !gorulen.has(a) && gorulen.add(a);
  }).slice(0, 20);

  return [
    'Bir üniversite öğrenci takımının (İTÜ Randıman, Baja SAE) sponsorluk görüşmesi için aşağıdaki şirkette doğru kişileri bulmanı istiyorum.',
    '',
    `Şirket: ${ad}`,
    adres ? `Web sitesi: ${adres}` : 'Web sitesi: bilinmiyor, önce doğru şirketi doğrula',
    hedef.length
      ? `Öncelikli roller: ${hedef.join('; ')}`
      : 'Öncelikli roller: sponsorluk, kurumsal iletişim, pazarlama, insan kaynakları, satın alma ve üst yönetim',
    '',
    'Bağlı araçların olan Clay, Lusha ve Apollo ile ara. Şirket adını ve alan adını eşleştir; aynı adlı başka şirketin çalışanlarını alma.',
    '',
    'Kurallar:',
    '1. Yalnızca bu üç araçtan birinin gerçekten döndürdüğü bilgiyi yaz. Kişi, e-posta ya da telefon uydurma. E-postayı ad.soyad gibi bir kalıptan türetme, tahmin etme.',
    '2. Doğrulayamadığın alanı boş bırak. Yıldızlı ya da gizlenmiş e-postayı yazma.',
    '3. Yalnızca kurumsal iletişim bilgisi topla. Kişisel e-posta (gmail, hotmail gibi), kişisel cep telefonu, ev adresi, yaş gibi özel bilgileri alma.',
    '4. Her kişide kaynağı Clay, Lusha ya da Apollo olarak yaz. Aynı kişiyi bir kez yaz.',
    '5. En çok 50 kişi yaz; öncelikli rollere en yakın olanlardan başla.',
    '',
    'Çıktı:',
    'Yalnızca aşağıdaki yapıda tek bir HTML tablosu ver. Tablonun öncesine ya da sonrasına açıklama, stil, betik veya ikinci bir tablo ekleme. Her kişi bir <tr> olsun; değerler hem data- niteliklerinde hem hücrelerde aynı yazılsın. Değerlerin içindeki çift tırnağı &quot;, & işaretini &amp; olarak yaz. LinkedIn adresi https://www.linkedin.com/ ile başlasın.',
    'Hiç kişi bulamazsan başlık satırı olan, kişi satırı olmayan boş tabloyu ver.',
    '',
    '<table>',
    '  <tr><th>Ad Soyad</th><th>E-posta</th><th>Görev</th><th>Kaynak</th><th>Telefon</th><th>LinkedIn</th></tr>',
    '  <tr data-name="Ad Soyad" data-email="E-posta" data-role="Görev" data-source="Kaynak" data-phone="Telefon" data-linkedin="LinkedIn"><td>Ad Soyad</td><td>E-posta</td><td>Görev</td><td>Kaynak</td><td>Telefon</td><td>LinkedIn</td></tr>',
    '</table>',
  ].join('\n');
}
