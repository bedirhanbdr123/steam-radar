# Steam Radar

Steam Türkiye mağazasındaki yayınlanmış oyunları günde dört kez tarar. İndirimleri listeler ve ücretli oyunların USD fiyat geçmişini tutar. Tutarlar senttir. Sayfadaki TL karşılığı için Merkez Bankası'nın günlük dolar satış kurunu da kaydeder. Steam'in yetişkin içerik tanımlayıcısı 3 veya 4 olan ya da 9130 etiketini taşıyan oyunlar listede 18+ olarak işaretlenir, görselleri verilmez. Gizlenmesi gereken indirimleri listede göstermez.

## Çalıştırma

Node.js 22 yeterlidir. Bağımlılık veya API anahtarı gerekmez. İlk komut testleri ağsız çalıştırır. Yalnız ilk taramada eski klasör yerine `-` kullanılır. Çıktı klasörü boş olmalı veya henüz bulunmamalıdır.

```sh
node --test
node topla.mjs - ilk-gun
node topla.mjs ilk-gun ikinci-gun
```

GitHub Actions günde dört kez (03.17, 09.17, 15.17 ve 18.17 UTC) veya elle başlatıldığında testleri çalıştırır ve sonucu yalnız `veri` dalında tek commit olarak tutar. GitHub, 60 gün hareketsiz kalan herkese açık depolarda zamanlamayı kapatır. Actions sekmesinden yeniden etkinleştirebilirsiniz.

## Veri biçimi

- `ilk.json` sürüm, güncelleme zamanı, ülke, para birimi, başlangıç günü, toplam, dilim sayısı ve ilk 120 oyunu içerir.
- `liste-0.json` ile başlayan dilimlerde en çok 10.000 oyun bulunur. Satır düzeni `[id, ad, normalSent, fiyatSent, bitisSaati, olumluYuzde, yorumSayisi, resim, karar]` şeklindedir. Bitiş, Unix başlangıcından itibaren tam saattir. Bilinmiyorsa 0 yazılır. Resim alanında 0 standart kapsül, 1 eksik resim, 2 yetişkin içerik (18+), metin ise klasör veya dosya yoludur.
- `gecmis/<id % 100>.json` dosyalarında `gunler` ve `oyunlar` bulunur. Her kimlik için `[paketId, [[gunSirasi, normalSent, fiyatSent], …], eksikGunler]` tutulur. Gün sıraları sıfırdan başlar. Eksik gün yoksa son alan yazılmaz.

Son 400 takvim gününde yalnız fiyat değişiklikleri saklanır. İstanbul gününün son başarılı fiyatı geçerlidir. Paket değişince takip yeniden başlar. Üst üste 30 gün görülmeyen oyun geçmişten çıkar.

Karar için kampanyadan önceki 90 günde en az 14 geçerli gözlem gerekir. Önceki en düşük normal fiyat bugünkü normal fiyattan en az %2 düşükse veya kampanya sırasında normal fiyat artmışsa kod 2 (önce zam), diğer yeterli kayıtlarda 1 (gerçek indirim), karar verilemiyorsa 0 yazılır.

Steam ya da Valve ile bağlantılı değildir. Veri olduğu gibi sunulur. Gün içindeki değişiklikler gözden kaçabilir.
