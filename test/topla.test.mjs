import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { dolarKuru, guncelle, oku, sayfa, topla } from '../topla.mjs'

const gun = i => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)
const tarih = new Date('2026-12-27T21:00:00Z')
const yarin = new Date('2026-12-28T21:00:00Z')
const bos = () => ({ gunler: [], oyunlar: {} })
const ekle = (parca, i, ...gelen) => guncelle(parca, new Map(gelen), gun(i))
const fiyat = (f = 500, n = 1000, paket = 44) => [1, [paket, n, f]]
const json = async (klasor, ad) => JSON.parse(await readFile(join(klasor, ad + '.json'), 'utf8'))
const kaydet = (klasor, ad, veri) => writeFile(join(klasor, ad + '.json'), JSON.stringify(veri))
async function klasor(t) {
  const yol = await mkdtemp('./sale-test-')
  t.after(() => rm(yol, { recursive: true, force: true }))
  return ad => join(yol, ad)
}

function oyun(appid) {
  return {
    appid, name: ' Oyun ' + appid + ' ', best_purchase_option: {
      packageid: appid + 100, original_price_in_cents: '1000', final_price_in_cents: '500',
      active_discounts: [{ discount_end_date: 7201 }]
    },
    reviews: { summary_filtered: { review_count: appid, percent_positive: 80 } },
    assets: { small_capsule: 'capsule_231x87.jpg' }
  }
}

const oyunlar = n => Array.from({ length: n }, (_, i) => oyun(i + 1))
const yanit = (store_items, toplam = store_items.length) => Response.json({
  response: { metadata: { total_matching_records: toplam }, store_items }
})
function steam(tumu, indirim = tumu, pop = [], fark = {}) {
  return async url => {
    const { query: { sort, filters, start } } = JSON.parse(url.searchParams.get('input_json'))
    const veri = sort === 10 ? pop : filters.price_filters ? indirim : tumu
    const toplam = sort === 10 ? pop.length : filters.price_filters ? fark.indirim : fark.tumu
    return yanit(veri.slice(start, start + 1000), toplam ?? veri.length)
  }
}

test('İki tam tarama, iki popüler sayfa, en çok beş istek, tekil ve sıralı dilimler', async t => {
  const yol = await klasor(t)
  const veri = oyunlar(10001)
  veri.splice(1000, 0, oyun(1))
  const pop = [...Array(1000).fill(oyun(5)), oyun(2), oyun(5), oyun(99999)]
  const cevap = steam(veri, veri, pop)
  const sorgular = []
  let etkin = 0
  let enCok = 0
  async function istek(url, { signal }) {
    enCok = Math.max(enCok, ++etkin)
    await setImmediate()
    etkin--
    sorgular.push({ url, signal, ...JSON.parse(url.searchParams.get('input_json')) })
    return cevap(url)
  }
  const sonuc = await topla('-', yol('yeni'), { istek, tarih })
  assert.deepEqual(sonuc, { toplam: 10001, dilim: 2, gecmisSayisi: 10001 })
  assert.equal(enCok, 5)
  assert.equal(sorgular.length, 24)
  for (const { url, signal, query, context, data_request } of sorgular) {
    assert.equal(url.origin + url.pathname, 'https://api.steampowered.com/IStoreQueryService/Query/v1/')
    assert.ok(signal instanceof AbortSignal)
    assert.deepEqual(context, { country_code: 'TR', language: 'turkish' })
    assert.equal(query.count, 1000)
    assert.equal(query.filters.type_filters.include_games, true)
    assert.equal(query.filters.released_only, true)
    if (query.sort === 10 || query.filters.price_filters) {
      assert.equal(query.filters.price_filters.min_discount_percent, 1)
    }
    if (query.sort === 2 && query.filters.price_filters) {
      assert.deepEqual(data_request, { include_reviews: true, include_assets: true, include_tag_count: 20 })
    }
  }
  for (const indirim of [true, false]) {
    assert.deepEqual(sorgular.filter(x => x.query.sort === 2 && !!x.query.filters.price_filters === indirim)
      .map(x => x.query.start), Array.from({ length: 11 }, (_, i) => i * 1000))
  }
  assert.deepEqual(sorgular.filter(x => x.query.sort === 10).map(x => x.query.start), [0, 1000])
  const ilk = await json(yol('yeni'), 'ilk')
  const a = await json(yol('yeni'), 'liste-0')
  const b = await json(yol('yeni'), 'liste-1')
  assert.deepEqual(ilk, {
    surum: 1, guncel: tarih.toISOString(), para: 'USD', ulke: 'TR', baslangic: '2026-12-28',
    toplam: 10001, dilim: 2, oyunlar: a.oyunlar.slice(0, 120)
  })
  assert.equal(a.guncel, ilk.guncel)
  assert.equal(b.guncel, ilk.guncel)
  assert.equal(a.oyunlar.length, 10000)
  assert.equal(b.oyunlar.length, 1)
  assert.equal(new Set([...a.oyunlar, ...b.oyunlar].map(x => x[0])).size, 10001)
  assert.deepEqual(ilk.oyunlar.slice(0, 3).map(x => x[0]), [5, 2, 10001])
  assert.deepEqual(ilk.oyunlar[0], [5, 'Oyun 5', 1000, 500, 2, 80, 5, 0, 0])
  assert.equal((await readdir(yol('yeni/gecmis'))).length, 100)
  for (let n = 0; n < 100; n++) {
    const parca = await json(yol('yeni'), 'gecmis/' + n)
    assert.deepEqual(parca.gunler, ['2026-12-28'])
    for (const [id, kayit] of Object.entries(parca.oyunlar)) {
      assert.equal(id % 100, n)
      assert.deepEqual(kayit, [+id + 100, [[0, 1000, 500]]])
    }
  }
})

test('429, 503 ve zaman aşımı sonrası dördüncü deneme, artan bekleme ve Retry-After', async t => {
  const zamanAsimi = t.mock.method(AbortSignal, 'timeout')
  const sureler = []
  let sayi = 0
  const sonuc = await sayfa(0, 10, true, async () => {
    sayi++
    if (sayi === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '2' } })
    if (sayi === 2) return new Response(null, { status: 503 })
    if (sayi === 3) throw new DOMException('Süre doldu', 'TimeoutError')
    return yanit([oyun(1)])
  }, ms => sureler.push(ms))
  assert.equal(sonuc.toplam, 1)
  assert.equal(sayi, 4)
  assert.deepEqual(zamanAsimi.mock.calls.map(x => x.arguments[0]), [30000, 30000, 30000, 30000])
  assert.deepEqual(sureler, [2000, 3000, 6000])
})

test('Bozuk yanıt dört denemeden sonra hata verir, HTTP tarihi beklenir', async () => {
  const sureler = []
  let sayi = 0
  await assert.rejects(sayfa(0, 2, false, async () => {
    if (++sayi === 1) return new Response(null, {
      status: 503, headers: { 'Retry-After': new Date(Date.now() + 60000).toUTCString() }
    })
    return Response.json({})
  }, ms => sureler.push(ms)), /bozuk/)
  assert.equal(sayi, 4)
  assert.equal(sureler.length, 3)
  assert.ok(sureler[0] > 50000 && sureler[0] <= 60000)
})

test('Yetişkin oyun hangi taramada bulunursa bulunsun 18+ olarak listelenir, uyum bayrakları listeye girmez', async t => {
  const yol = await klasor(t)
  const tumu = oyunlar(7)
  const indirim = oyunlar(7)
  indirim[0].content_descriptorids = [3]
  tumu[1].content_descriptorids = [4]
  indirim[2].tagids = [10, 9130]
  indirim[3].best_purchase_option.hide_discount_pct_for_compliance = true
  indirim[4].best_purchase_option.price_cannot_be_displayed_as_discount = true
  indirim[5].hide_discount_pct_for_compliance = true
  const sonuc = await topla('-', yol('yeni'), { istek: steam(tumu, indirim), tarih })
  assert.equal(sonuc.gecmisSayisi, 7)
  assert.deepEqual((await json(yol('yeni'), 'ilk')).oyunlar.map(x => [x[0], x[9] === 1]).sort((a, b) => a[0] - b[0]), [[1, true], [2, true], [3, true], [7, false]])
  assert.ok((await json(yol('yeni'), 'ilk')).oyunlar.every(x => x[7] === 0))
  await topla(yol('yeni'), yol('ertesi'), { istek: steam(tumu, indirim), tarih: yarin })
})

test('Bozuk fiyatlar, gizli veya ücretsiz oyunlar ve eksik alanlar', () => {
  const x = oyun(1)
  for (const deger of [0, '0', -1, ' 2', '1e2', '1.2', 0.5, true, null, undefined, NaN, Infinity, 1e20, 1001]) {
    assert.equal(oku({ ...x, best_purchase_option: { ...x.best_purchase_option, final_price_in_cents: deger } }, true), undefined)
  }
  for (const ek of [{ is_free: true }, { visible: false }, { success: 2 }, { name: '\u0001 ' }, { best_purchase_option: {} }]) {
    assert.equal(oku({ ...x, ...ek }, true), undefined)
  }
  delete x.best_purchase_option.original_price_in_cents
  assert.equal(oku(x, true), undefined)
  assert.deepEqual(oku(x, false), [101, 500, 500])
  x.best_purchase_option.discount_pct = 10
  assert.equal(oku(x, false), undefined)
})

test('Metin ve resim yolları temizlenir, bozuk isteğe bağlı sayılar sıfırlanır', () => {
  const x = oyun(2)
  x.name = ' \nA\t\u007f\u0085' + '🎮'.repeat(181)
  x.reviews.summary_filtered = { review_count: -1, percent_positive: 150 }
  x.best_purchase_option.active_discounts = []
  const kok = 'af'.repeat(20)
  const satir = yol => oku({ ...x, assets: { small_capsule: yol } }, true)
  assert.deepEqual(satir(kok + '/capsule_231x87.jpg'), [2, 'A' + '🎮'.repeat(179), 1000, 500, 0, 0, 0, kok, 0])
  for (const yol of [kok + '/a.b_2-3.png', kok + '/dosya.jpg']) assert.equal(satir(yol)[7], yol)
  for (const yol of [null, false, '../resim.png', kok + '/a/a.jpg', kok + '/a.webp', kok.toUpperCase() + '/a.jpg', kok + '/a.jpg?x']) {
    assert.equal(satir(yol)[7], 1)
  }
})

test('Yalnız fiyat değişimi kaydolur, aynı gün son fiyat geçerli, paket değişince sıfırlanır', () => {
  const a = ekle(bos(), 0, fiyat())
  ekle(a, 1, fiyat())
  ekle(a, 2, fiyat(500, 1100))
  assert.deepEqual(a.oyunlar[1], [44, [[0, 1000, 500], [2, 1100, 500]]])
  ekle(a, 2, fiyat(400))
  assert.deepEqual(a.oyunlar[1][1][1], [2, 1000, 400])
  ekle(a, 2, fiyat())
  assert.deepEqual(a.oyunlar[1], [44, [[0, 1000, 500]]])
  assert.equal(a.gunler.length, 3)
  ekle(a, 3)
  ekle(a, 4, fiyat(500, 1000, 55))
  assert.deepEqual(a.oyunlar[1], [55, [[4, 1000, 500]]])
})

test('Eksik gün tekrarlanmaz, aynı gün gelirse düzelir, art arda 30 gün yoksa çıkar', () => {
  const a = ekle(bos(), 0, fiyat())
  ekle(a, 1)
  ekle(a, 1)
  assert.deepEqual(a.oyunlar[1][2], [1])
  ekle(a, 1, fiyat())
  ekle(a, 1)
  assert.deepEqual(a.oyunlar[1], [44, [[0, 1000, 500]]])
  for (let i = 2; i < 8; i++) ekle(a, i)
  ekle(a, 8, fiyat())
  for (let i = 9; i < 38; i++) ekle(a, i)
  assert.equal(a.oyunlar[1][2].length, 35)
  ekle(a, 38)
  assert.deepEqual(a.oyunlar, {})
})

test('400 takvim günü kalır, ilk geçerli fiyat ve eksikler yeni sıraya taşınır', () => {
  let a = ekle(bos(), 0, fiyat(600))
  a = ekle(a, 1, fiyat(550))
  a = ekle(a, 2)
  a = ekle(a, 3, fiyat(450))
  for (let i = 4; i < 400; i++) a = ekle(a, i, fiyat(450))
  assert.equal(a.gunler.length, 400)
  a = ekle(a, 400, fiyat(450))
  assert.equal(a.gunler.length, 400)
  assert.deepEqual(a.oyunlar[1], [44, [[0, 1000, 550], [2, 1000, 450]], [1]])
  a = ekle(a, 401, fiyat(450))
  assert.deepEqual(a.oyunlar[1], [44, [[0, 1000, 550], [1, 1000, 450]], [0]])
  a = ekle(a, 406, fiyat(400))
  assert.equal(a.gunler[0], gun(7))
  assert.deepEqual(a.oyunlar[1], [44, [[0, 1000, 450], [395, 1000, 400]]])
})

test('İstanbul günü, karar kodları ve aynı gün düzeltmesi dosyalara yansır', async t => {
  const yol = await klasor(t)
  const ilk = oyunlar(3)
  for (const x of ilk) delete x.best_purchase_option.original_price_in_cents
  ilk[0].best_purchase_option.final_price_in_cents = 1000
  await topla('-', yol('eski'), { istek: steam(ilk, [oyun(3)]), tarih })
  const meta = await json(yol('eski'), 'ilk')
  const gunler = Array.from({ length: 14 }, (_, i) =>
    new Date(Date.parse(meta.baslangic) - (13 - i) * 86400000).toISOString().slice(0, 10))
  await kaydet(yol('eski'), 'ilk', { ...meta, baslangic: gunler[0] })
  for (let n = 0; n < 100; n++) {
    const ad = 'gecmis/' + n
    await kaydet(yol('eski'), ad, { ...await json(yol('eski'), ad), gunler })
  }
  const bugun = oyunlar(3)
  bugun[2].best_purchase_option.packageid = 999
  await topla(yol('eski'), yol('yeni'), { istek: steam(bugun), tarih: yarin })
  const yeni = await json(yol('yeni'), 'ilk')
  assert.equal(yeni.baslangic, gunler[0])
  assert.deepEqual(yeni.oyunlar.map(x => [x[0], x[8]]), [[3, 0], [2, 2], [1, 1]])
  bugun[0].best_purchase_option.final_price_in_cents = 700
  const son = new Date('2026-12-29T20:59:59Z')
  await topla(yol('yeni'), yol('son'), { istek: steam(bugun), tarih: son })
  const a = await json(yol('son'), 'gecmis/1')
  assert.equal(a.gunler.length, 15)
  assert.equal(a.gunler.at(-1), '2026-12-29')
  assert.deepEqual(a.oyunlar[1], [101, [[0, 1000, 1000], [14, 1000, 700]]])
})

test('İki taramada da %98 dahil, yinelenen kimlikler açığı kapatmaz, hata yazmaz', async t => {
  const yol = await klasor(t)
  const veri = oyunlar(98)
  const eksik = [...oyunlar(97), oyun(1), oyun(1), oyun(1)]
  const fark = { tumu: 100, indirim: 100 }
  for (const istek of [steam(eksik, veri, [], fark), steam(veri, eksik, [], fark)]) {
    await assert.rejects(topla('-', yol('hata'), { istek, tarih }), /%98/)
  }
  await assert.rejects(topla('-', yol('hata'), { istek: steam(veri, []), tarih }), /İndirimli/)
  await assert.rejects(topla('-', yol('hata'), { istek: steam(veri, [{ ...oyun(1), hide_discount_pct_for_compliance: true }]), tarih }), /İndirimli/)
  await assert.rejects(readdir(yol('hata')), { code: 'ENOENT' })
  await topla('-', yol('iyi'), { istek: steam(veri, veri, [], fark), tarih })
})

test('Geçmiş %10 küçülebilir, daha fazlasında çıktı yok. İndirimli sayı düşebilir', async t => {
  const yol = await klasor(t)
  await topla('-', yol('eski'), { istek: steam(oyunlar(10)), tarih })
  await assert.rejects(topla(yol('eski'), yol('hata'), { istek: steam(oyunlar(8)), tarih: yarin }), /%10/)
  await assert.rejects(readdir(yol('hata')), { code: 'ENOENT' })
  await topla(yol('eski'), yol('iyi'), { istek: steam(oyunlar(9), [oyun(1)]), tarih: yarin })
  assert.deepEqual((await json(yol('iyi'), 'gecmis/10')).oyunlar[10][2], [1])
})

test('Okunamayan, bozuk veya ileri tarihli eski veriyle sıfırdan başlamaz', async t => {
  const yol = await klasor(t)
  const istek = steam(oyunlar(2))
  const calistir = () => topla(yol('eski'), yol('hata'), { istek, tarih })
  await assert.rejects(calistir(), { code: 'ENOENT' })
  await topla('-', yol('eski'), { istek, tarih })
  await assert.rejects(topla(yol('eski'), yol('hata'), { istek, tarih: new Date('2026-12-27') }), /geriye/)
  for (const [ad, bozuk] of [
    ['gecmis/99', { gunler: [], oyunlar: {} }],
    ['gecmis/1', { gunler: ['2026-12-28'], oyunlar: { 1: [1, [[8, 1000, 500]]] } }],
    ['liste-0', { guncel: tarih.toISOString(), oyunlar: [] }], ['ilk', {}]
  ]) {
    const eski = await json(yol('eski'), ad)
    await kaydet(yol('eski'), ad, bozuk)
    await assert.rejects(calistir(), /bozuk/)
    await kaydet(yol('eski'), ad, eski)
  }
  await writeFile(yol('eski/gecmis/99.json'), '{')
  await assert.rejects(calistir(), SyntaxError)
  await assert.rejects(readdir(yol('hata')), { code: 'ENOENT' })
})

test('Popülerlik isteği kalıcı hata verirse çıktı yazılmaz, dolu klasör korunur', async t => {
  const yol = await klasor(t)
  let deneme = 0
  const istek = async url => {
    const { query } = JSON.parse(url.searchParams.get('input_json'))
    if (query.sort === 10 && query.start === 1000) {
      deneme++
      return new Response(null, { status: 503 })
    }
    return yanit([oyun(1)])
  }
  await assert.rejects(topla('-', yol('hata'), { tarih, istek, bekleme: async () => {} }), /HTTP 503/)
  assert.equal(deneme, 4)
  await assert.rejects(readdir(yol('hata')), { code: 'ENOENT' })
  await kaydet(yol('.'), 'ilk', { koru: true })
  await assert.rejects(topla('-', yol('.'), { tarih, istek }), /boş/)
  assert.deepEqual(await json(yol('.'), 'ilk'), { koru: true })
})

test('Dolar kuru okunur, bozuk ya da kapalı kaynakta boş döner, önceki kur korunur', async t => {
  const xml = (kur = '51.6504') => '<Tarih_Date Tarih="28.12.2026" Date="12/28/2026"><Currency Kod="EUR"><ForexSelling>60.1</ForexSelling></Currency>' +
    '<Currency CrossOrder="0" Kod="USD"><ForexBuying>51.5575</ForexBuying><ForexSelling>' + kur + '</ForexSelling></Currency></Tarih_Date>'
  const kur = { deger: 51.6504, tarih: '2026-12-28' }
  assert.deepEqual(await dolarKuru(async () => new Response(xml())), kur)
  t.mock.method(console, 'warn', () => {})
  for (const istek of [async () => new Response(xml('')), async () => new Response('<html>'),
    async () => new Response('', { status: 503 }), async () => { throw Error('ağ') }]) {
    assert.equal(await dolarKuru(istek), null)
  }
  const yol = await klasor(t)
  const istek = steam(oyunlar(2))
  await topla('-', yol('a'), { istek, tarih, dolar: kur })
  await topla(yol('a'), yol('b'), { istek, tarih: yarin })
  await topla('-', yol('c'), { istek, tarih })
  assert.deepEqual((await json(yol('a'), 'ilk')).kur, kur)
  assert.deepEqual((await json(yol('b'), 'ilk')).kur, kur)
  assert.equal((await json(yol('c'), 'ilk')).kur, undefined)
})
