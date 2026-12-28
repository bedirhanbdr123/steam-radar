import test from 'node:test'
import assert from 'node:assert/strict'
import { karar } from '../karar.mjs'

const gun = i => new Date(Date.UTC(2026, 0, i)).toISOString().slice(0, 10)
const gunler = Array.from({ length: 200 }, (_, i) => gun(i + 1))
function degerlendir(satirlar, eksik = [], tarihler = gunler) {
  const sira = i => tarihler.indexOf(gun(i))
  const gecmis = satirlar.map(([i, n, f = n]) => [sira(i), n, f])
  return karar(gecmis, eksik.map(sira), tarihler)
}

test('Bugün indirim yoksa önceki kampanya etkisiz', () => {
  assert.equal(degerlendir([[1, 1000, 500], [2, 1000]]).durum, 'indirim-yok')
})

test('İlk gözlem indirimdeyse süre ve oran değişse de karar yok', () => {
  assert.equal(degerlendir([[1, 1000, 500], [25, 1200, 400]]).durum, 'veri-az')
})

test('13 kayıt yetmez, fiyatı değişmeyen 14 gün yeter', () => {
  assert.equal(degerlendir([[1, 1000], [14, 1000, 900]]).durum, 'veri-az')
  assert.equal(degerlendir([[1, 1000], [15, 1000, 900]]).durum, 'gercek')
})

test('Atlanan gün, geç eklenen oyun ve çalışılmayan gün sayılmaz', () => {
  const satirlar = [[2, 1000], [16, 1000, 500]]
  assert.equal(degerlendir(satirlar, [12]).durum, 'veri-az')
  assert.equal(degerlendir(satirlar, [], gunler.filter(t => t !== gun(5))).durum, 'veri-az')
})

test('90. gün dahil, 91. gün hariç, önceki fiyat değişmediyse taşınır', () => {
  assert.equal(degerlendir([[1, 800], [11, 1000], [101, 1000, 600]]).durum, 'gercek')
  assert.equal(degerlendir([[1, 800], [12, 1000], [101, 1000, 600]]).durum, 'once-zam')
})

test('Yüzde iki sınırı sent üzerinden dahil', () => {
  assert.equal(degerlendir([[1, 981], [15, 1000, 800]]).durum, 'gercek')
  assert.equal(degerlendir([[1, 980], [15, 1000, 800]]).durum, 'once-zam')
})

test('Önceki indirimli tutar kıyas fiyatı olmaz', () => {
  assert.equal(degerlendir([[1, 2000, 200], [8, 2000], [15, 2000, 500]]).durum, 'gercek')
})

test('İndirim başladıktan sonra pencere kaymaz, asıl oran negatif de olabilir', () => {
  const sonuc = degerlendir([[1, 2000], [15, 3000], [22, 3000, 1800], [150, 3000, 2200]])
  assert.deepEqual(sonuc, { durum: 'once-zam', onceki: 2000, asilIndirim: -10 })
  assert.equal(degerlendir([[1, 2000], [15, 3000, 2000]]).asilIndirim, 0)
})

test('Kampanya içinde normal fiyata küçük zam da saptanır', () => {
  assert.equal(degerlendir([[1, 2000], [15, 2000, 1500], [17, 2001, 1500]]).durum, 'once-zam')
})

test('Kampanyanın 14 gün sürmesi önceki 13 kaydı tamamlamaz', () => {
  const sonuc = degerlendir([[1, 2000], [14, 2000, 900], [29, 3000, 1800]])
  assert.equal(sonuc.durum, 'veri-az')
})

test('Normal fiyat görüldükten sonra yeni kampanya ayrı değerlendirilir', () => {
  const sonuc = degerlendir([[1, 2000, 800], [14, 3000], [15, 3000, 1800]])
  assert.deepEqual(sonuc, { durum: 'once-zam', onceki: 2000, asilIndirim: 10 })
})

test('Doksan gün içindeki on üç kayıt eski kayıtlarla tamamlanmaz', () => {
  const tarihler = gunler.filter(t => t <= gun(10) || t >= gun(88))
  assert.equal(degerlendir([[1, 2000], [101, 2000, 1000]], [], tarihler).durum, 'veri-az')
})

test('Aynı gün son fiyat geçerli, ara zam ve geçici kampanya sayılmaz', () => {
  const kayitlar = [[1, 1000], [15, 1000, 750], [16, 1200, 750], [16, 1000, 700]]
  assert.equal(degerlendir(kayitlar).durum, 'gercek')
  assert.equal(degerlendir([...kayitlar, [16, 1000]]).durum, 'indirim-yok')
  assert.equal(degerlendir([[1, 1000], [14, 1000], [14, 1000, 500]]).durum, 'veri-az')
})

test('Kırpma gününe taşınan en düşük fiyat eksikse kıyasa girmez', () => {
  const kayitlar = [[1, 500], [2, 1000], [16, 1000, 700]]
  assert.equal(degerlendir(kayitlar, [1]).durum, 'gercek')
  assert.equal(degerlendir(kayitlar, [1, 2]).durum, 'veri-az')
})
