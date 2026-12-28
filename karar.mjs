// Gün sıraları sıfırdan başlar. Aynı günün son fiyatı geçerlidir.
export function karar(kayitlar, eksik = [], gunler) {
  if (!kayitlar.length) return { durum: 'veri-az' }
  const gecmis = kayitlar.filter(([i], s) => i !== kayitlar[s + 1]?.[0])
  const [, normal, fiyat] = gecmis.at(-1)
  if (fiyat === normal) return { durum: 'indirim-yok' }

  // İndirim oranı değişse de arada normal fiyat görülmediyse kampanya sürer.
  let ilk = gecmis.length - 1
  let zam = false
  while (ilk > 0 && gecmis[ilk - 1][2] < gecmis[ilk - 1][1]) {
    if (gecmis[ilk][1] > gecmis[ilk - 1][1]) zam = true
    ilk--
  }
  if (ilk === 0) return { durum: 'veri-az' }

  const baslangic = gecmis[ilk][0]
  const sinir = new Date(Date.parse(gunler[baslangic]) - 90 * 86400000).toISOString().slice(0, 10)
  const atlanan = new Set(eksik)
  let sayi = 0
  let satir = ilk - 1
  let onceki = Infinity
  for (let i = baslangic - 1; i >= gecmis[0][0] && gunler[i] >= sinir; i--) {
    if (atlanan.has(i)) continue
    while (gecmis[satir][0] > i) satir--
    onceki = Math.min(onceki, gecmis[satir][1])
    sayi++
  }
  if (sayi < 14) return { durum: 'veri-az' }
  if (!zam && onceki * 100 > normal * 98) return { durum: 'gercek' }
  return { durum: 'once-zam', onceki, asilIndirim: (onceki - fiyat) * 100 / onceki }
}
