import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as bekle } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { karar } from './karar.mjs'

const takvim = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul' })
const pozitif = x => Number.isSafeInteger(x) && x > 0
const dogal = x => Number.isSafeInteger(x) && x >= 0
const gunGecerli = x => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x)
  && Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x

function gecikme(baslik) {
  if (!baslik) return 0
  if (/^\d+$/.test(baslik)) return Number(baslik) * 1000
  return Math.max(0, Date.parse(baslik) - Date.now()) || 0
}

export async function sayfa(start, sort, indirim, istek = fetch, bekleme = bekle) {
  const filters = { released_only: true, type_filters: { include_games: true } }
  if (indirim) filters.price_filters = { min_discount_percent: 1 }
  const url = new URL('https://api.steampowered.com/IStoreQueryService/Query/v1/')
  url.searchParams.set('input_json', JSON.stringify({
    query: { start, count: 1000, sort, filters },
    context: { language: 'turkish', country_code: 'TR' },
    data_request: sort === 10 ? {} : {
      include_tag_count: 20, ...(indirim && { include_reviews: true, include_assets: true })
    }
  }))

  for (let d = 1; ; d++) {
    let sure = 1500 * 2 ** (d - 1)
    try {
      const cevap = await istek(url, { signal: AbortSignal.timeout(30000) })
      if (!cevap.ok) {
        sure = Math.max(sure, gecikme(cevap.headers?.get('Retry-After')))
        await cevap.body?.cancel()
        throw Error('Steam HTTP ' + cevap.status)
      }
      const veri = (await cevap.json())?.response
      const toplam = veri?.metadata?.total_matching_records
      const oyunlar = veri?.store_items ?? (toplam <= start ? [] : undefined)
      if (!Array.isArray(oyunlar) || (sort === 2 && !start &&
          (!dogal(toplam) || toplam < oyunlar.length))) {
        throw Error('Steam yanıtı bozuk.')
      }
      return { toplam, oyunlar }
    } catch (hata) {
      if (d === 4) throw hata
      await bekleme(sure)
    }
  }
}

function sent(x) {
  if (typeof x === 'string' && /^\d+$/.test(x)) x = Number(x)
  return pozitif(x) && x <= 0xffffffff ? x : null
}

function resim(yol) {
  if (yol === 'capsule_231x87.jpg') return 0
  if (typeof yol !== 'string' || !/^[0-9a-f]{40}\/[\w.-]+\.(jpg|png)$/.test(yol)) return 1
  return yol.endsWith('/capsule_231x87.jpg') ? yol.slice(0, 40) : yol
}

function yetiskin({ content_descriptorids: tanimlar, tagids: etiketler }) {
  return (Array.isArray(tanimlar) && (tanimlar.includes(3) || tanimlar.includes(4))) ||
    (Array.isArray(etiketler) && etiketler.includes(9130))
}

export function oku(x, indirim) {
  const o = x.best_purchase_option
  if (!o || x.is_free || x.visible === false || (x.success !== undefined && x.success !== 1)) return
  const fiyat = sent(o.final_price_in_cents)
  const normal = o.original_price_in_cents === undefined && !o.discount_pct
    ? fiyat : sent(o.original_price_in_cents)
  if (!normal || !fiyat || fiyat > normal || (o.discount_pct && normal === fiyat)) return
  if (!indirim) return pozitif(o.packageid) ? [o.packageid, normal, fiyat] : undefined

  if (fiyat === normal || typeof x.name !== 'string' ||
      o.hide_discount_pct_for_compliance || o.price_cannot_be_displayed_as_discount ||
      x.hide_discount_pct_for_compliance || x.price_cannot_be_displayed_as_discount) return
  const ad = Array.from(x.name.replace(/\p{Cc}/gu, '').trim()).slice(0, 180).join('').trimEnd()
  if (!ad) return
  const saniye = o.active_discounts?.[0]?.discount_end_date
  const bitis = pozitif(saniye) && saniye < 253402300800 ? Math.floor(saniye / 3600) : 0
  const r = x.reviews?.summary_filtered
  const olumlu = dogal(r?.percent_positive) && r.percent_positive <= 100 ? r.percent_positive : 0
  return [x.appid, ad, normal, fiyat, bitis, olumlu, dogal(r?.review_count) ? r.review_count : 0,
    resim(x.assets?.small_capsule), 0]
}

// Tekil sayıyı süzmeden önce ölç. Ham Steam sayfalarını bellekte biriktirme.
async function tara(indirim, yetiskinler, istek, bekleme) {
  const gelen = new Map()
  function isle(oyunlar) {
    for (const x of oyunlar) {
      if (!pozitif(x?.appid)) continue
      if (yetiskin(x)) yetiskinler.add(x.appid)
      if (!gelen.get(x.appid)) gelen.set(x.appid, oku(x, indirim))
    }
  }
  const ilk = await sayfa(0, 2, indirim, istek, bekleme)
  isle(ilk.oyunlar)
  let start = 1000
  async function taraSiradaki() {
    while (start < ilk.toplam) {
      const sira = start
      start += 1000
      isle((await sayfa(sira, 2, indirim, istek, bekleme)).oyunlar)
    }
  }
  try {
    await Promise.all(Array.from({ length: 5 }, taraSiradaki))
  } finally {
    // Kalıcı hata varsa diğer işçiler yeni sayfa istemesin.
    start = ilk.toplam
  }
  if (gelen.size * 100 < ilk.toplam * 98) {
    throw Error((indirim ? 'İndirimli' : 'Tüm') + ' oyun taraması %98 altında: ' + gelen.size + '/' + ilk.toplam)
  }
  return gelen
}

async function populer(istek, bekleme) {
  const sayfalar = await Promise.all([0, 1000].map(i => sayfa(i, 10, true, istek, bekleme)))
  const sira = new Map()
  for (const { oyunlar } of sayfalar) {
    for (const x of oyunlar) if (pozitif(x?.appid) && !sira.has(x.appid)) sira.set(x.appid, sira.size)
  }
  return sira
}

async function json(klasor, ad) {
  return JSON.parse(await readFile(join(klasor, ad + '.json'), 'utf8'))
}

function satirGecerli(x) {
  return Array.isArray(x) && (x.length === 9 || (x.length === 10 && x[9] === 1)) && pozitif(x[0]) && typeof x[1] === 'string'
    && x[1].trim() && pozitif(x[2]) && pozitif(x[3]) && x[2] > x[3]
    && dogal(x[4]) && dogal(x[5]) && x[5] <= 100 && dogal(x[6])
    && ([0, 1, 2].includes(x[7]) || typeof x[7] === 'string') && [0, 1, 2].includes(x[8])
}

const kurGecerli = k => typeof k?.deger === 'number' && k.deger > 1 && k.deger < 100000 && gunGecerli(k.tarih)

// Merkez Bankası'nın günlük dolar satış kuru. Alınamazsa önceki kur kalır, tarama durmaz.
export async function dolarKuru(istek = fetch) {
  try {
    const cevap = await istek('https://www.tcmb.gov.tr/kurlar/today.xml', { signal: AbortSignal.timeout(15000) })
    if (!cevap.ok) throw Error('HTTP ' + cevap.status)
    const xml = await cevap.text()
    const usd = xml.match(/<Currency[^>]*\bKod="USD"[\s\S]*?<\/Currency>/)?.[0]
    const [, gun, ay, yil] = xml.match(/<Tarih_Date[^>]*\bTarih="(\d\d)\.(\d\d)\.(\d{4})"/)
    const kur = { deger: Number(usd.match(/<ForexSelling>([\d.]+)</)[1]), tarih: yil + '-' + ay + '-' + gun }
    if (!kurGecerli(kur)) throw Error('Kur bozuk.')
    return kur
  } catch (hata) {
    console.warn('Dolar kuru alınamadı: ' + hata.message)
    return null
  }
}

async function eskiListe(klasor, bugun) {
  const ilk = await json(klasor, 'ilk')
  if (ilk?.surum !== 1 || ilk.ulke !== 'TR' || ilk.para !== 'USD' ||
      !pozitif(ilk.toplam) || ilk.dilim !== Math.ceil(ilk.toplam / 10000) ||
      !gunGecerli(ilk.baslangic) || typeof ilk.guncel !== 'string' ||
      !gunGecerli(ilk.guncel.slice(0, 10)) || !ilk.guncel.includes('T') || !Number.isFinite(Date.parse(ilk.guncel))) {
    throw Error('Eski ilk.json bozuk.')
  }
  const son = takvim.format(new Date(ilk.guncel))
  if (son > bugun || ilk.baslangic > son) throw Error('Eski kayıt tarihi geriye gidemez.')
  const kimlikler = new Set()
  for (let i = 0; i < ilk.dilim; i++) {
    const { guncel, oyunlar } = await json(klasor, 'liste-' + i)
    if (guncel !== ilk.guncel || !Array.isArray(oyunlar) ||
        oyunlar.length !== Math.min(10000, ilk.toplam - i * 10000) || !oyunlar.every(satirGecerli) ||
        (!i && JSON.stringify(ilk.oyunlar) !== JSON.stringify(oyunlar.slice(0, 120)))) {
      throw Error('Eski liste bozuk: ' + i)
    }
    for (const [id] of oyunlar) kimlikler.add(id)
  }
  if (kimlikler.size !== ilk.toplam) throw Error('Eski listede yinelenen oyun var.')
  return { baslangic: ilk.baslangic, son, kur: kurGecerli(ilk.kur) ? ilk.kur : null }
}

function kayitGecerli(oyun, uzunluk) {
  if (!Array.isArray(oyun) || ![2, 3].includes(oyun.length)) return false
  const [paket, kayitlar, eksik = []] = oyun
  if (!pozitif(paket) || !Array.isArray(kayitlar) || !kayitlar.length || !Array.isArray(eksik)) return false
  let son = -1
  for (const x of kayitlar) {
    if (!Array.isArray(x) || x.length !== 3 || !dogal(x[0]) || x[0] <= son || x[0] >= uzunluk ||
        !pozitif(x[1]) || !pozitif(x[2]) || x[1] < x[2]) return false
    son = x[0]
  }
  // Kırpılan pencerenin ilk fiyatı eksik güne taşınabilir.
  son = kayitlar[0][0] === 0 ? -1 : kayitlar[0][0]
  for (const i of eksik) {
    if (!dogal(i) || i <= son || i >= uzunluk || (i && kayitlar.some(k => k[0] === i))) return false
    son = i
  }
  return true
}

function denetle({ gunler, oyunlar }, n, eski, oncekiGunler) {
  if (!Array.isArray(gunler) || !gunler.length || gunler.at(-1) !== eski.son ||
      gunler[0] < eski.baslangic || !gunler.every((g, i) => gunGecerli(g) && (!i || gunler[i - 1] < g)) ||
      (oncekiGunler && gunler.join() !== oncekiGunler.join()) ||
      !oyunlar || typeof oyunlar !== 'object' || Array.isArray(oyunlar)) {
    throw Error('Eski geçmiş parçası bozuk: ' + n)
  }
  for (const id of Object.keys(oyunlar)) {
    if (!pozitif(+id) || String(+id) !== id || +id % 100 !== n || !kayitGecerli(oyunlar[id], gunler.length)) {
      throw Error('Eski oyun geçmişi bozuk: ' + id)
    }
  }
}

// İlk kalan günde yürürlükte olan fiyatı koru. İlk gün eksik de olabilir.
function kirp(oyun, kes) {
  const [paket, kayitlar, eksik = []] = oyun
  let ilk = 0
  while (ilk + 1 < kayitlar.length && kayitlar[ilk + 1][0] <= kes) ilk++
  const yeni = kayitlar.slice(ilk).map(([i, n, f]) => [Math.max(0, i - kes), n, f])
  const kalan = eksik.filter(i => i >= kes).map(i => i - kes)
  return kalan.length ? [paket, yeni, kalan] : [paket, yeni]
}

export function guncelle({ gunler, oyunlar }, gelen, bugun) {
  const ayniGun = gunler.at(-1) === bugun
  if (!ayniGun) gunler.push(bugun)
  const sinir = new Date(Date.parse(bugun) - 399 * 86400000).toISOString().slice(0, 10)
  const kes = gunler.findIndex(g => g >= sinir)
  if (kes) gunler.splice(0, kes)
  const i = gunler.length - 1

  for (const anahtar of Object.keys(oyunlar)) {
    const id = Number(anahtar)
    if (kes && !i) {
      delete oyunlar[id]
      continue
    }
    if (kes) oyunlar[id] = kirp(oyunlar[id], kes)
    if (gelen.has(id) || ayniGun) continue
    const eksik = oyunlar[id][2] ??= []
    eksik.push(i)
    if (eksik.at(-30) === i - 29) delete oyunlar[id]
  }

  for (const [id, [paket, normal, fiyat]] of gelen) {
    if (oyunlar[id]?.[0] !== paket) oyunlar[id] = [paket, []]
    const [, kayitlar, eksik] = oyunlar[id]
    if (eksik?.at(-1) === i) {
      eksik.pop()
      if (!eksik.length) oyunlar[id].pop()
    }
    if (kayitlar.at(-1)?.[0] === i) kayitlar.pop()
    const son = kayitlar.at(-1)
    if (!son || son[1] !== normal || son[2] !== fiyat) kayitlar.push([i, normal, fiyat])
  }
  return { gunler, oyunlar }
}

export async function topla(eskiKlasor, yeniKlasor, { istek, bekleme, tarih = new Date(), dolar = null } = {}) {
  if (!eskiKlasor || !yeniKlasor || yeniKlasor === '-') {
    throw Error('Kullanım: node topla.mjs <eskiVeriKlasoru|-> <yeniVeriKlasoru>')
  }
  try {
    if ((await readdir(yeniKlasor)).length) throw Error('Yeni veri klasörü boş olmalı.')
  } catch (hata) {
    if (hata.code !== 'ENOENT') throw hata
  }
  const guncel = tarih.toISOString()
  const bugun = takvim.format(tarih)
  const eski = eskiKlasor === '-' ? null : await eskiListe(eskiKlasor, bugun)
  const yetiskinler = new Set()
  const indirim = await tara(true, yetiskinler, istek, bekleme)
  const tumu = await tara(false, yetiskinler, istek, bekleme)
  const parcalar = Array.from({ length: 100 }, () => new Map())
  let ucretli = 0
  for (const [id, fiyat] of tumu) {
    if (!fiyat) continue
    parcalar[id % 100].set(id, fiyat)
    ucretli++
  }
  if (!ucretli) throw Error('Ücretli oyun bulunamadı.')
  const liste = [...indirim.values()].filter(Boolean)
  // Yetişkin oyunun sonuna 1 ekle, sayfa kapağın köşesinde 18+ göstersin.
  for (const x of liste) if (yetiskinler.has(x[0])) x[9] = 1
  if (!liste.length) throw Error('İndirimli oyun bulunamadı.')
  const sira = await populer(istek, bekleme)
  liste.sort((a, b) => (sira.get(a[0]) ?? 1e6) - (sira.get(b[0]) ?? 1e6) || b[6] - a[6] || a[0] - b[0])

  const dosyalar = new Map()
  let oncekiGunler
  let oncekiSayi = 0
  let gecmisSayisi = 0
  for (const [n, gelen] of parcalar.entries()) {
    const ad = 'gecmis/' + n
    const parca = eski ? await json(eskiKlasor, ad) : { gunler: [], oyunlar: {} }
    if (eski) {
      denetle(parca, n, eski, oncekiGunler)
      oncekiGunler ??= parca.gunler.slice()
      oncekiSayi += Object.keys(parca.oyunlar).length
    }
    const yeni = guncelle(parca, gelen, bugun)
    gecmisSayisi += Object.keys(yeni.oyunlar).length
    for (const [id, [, normal, fiyat]] of gelen) {
      const satir = indirim.get(id)
      if (!satir || satir[2] !== normal || satir[3] !== fiyat) continue
      const [, kayitlar, eksik] = yeni.oyunlar[id]
      const { durum } = karar(kayitlar, eksik, yeni.gunler)
      satir[8] = durum === 'gercek' ? 1 : durum === 'once-zam' ? 2 : 0
    }
    dosyalar.set(ad, JSON.stringify(yeni))
  }
  // Eksik günle taşınan oyunlar, bozuk bir fiyat taramasını gizlemesin.
  if (eski && !oncekiSayi) throw Error('Eski geçmiş boş.')
  if (ucretli * 10 < oncekiSayi * 9) {
    throw Error('Oyun geçmişi %10’dan fazla küçüldü.')
  }

  const kur = dolar ?? eski?.kur
  const toplam = liste.length
  const dilim = Math.ceil(toplam / 10000)
  for (let i = 0; i < dilim; i++) {
    dosyalar.set('liste-' + i, JSON.stringify({ guncel, oyunlar: liste.slice(i * 10000, (i + 1) * 10000) }))
  }
  dosyalar.set('ilk', JSON.stringify({
    surum: 1, guncel, para: 'USD', ulke: 'TR', baslangic: eski?.baslangic ?? bugun,
    toplam, dilim, ...(kur && { kur }), oyunlar: liste.slice(0, 120)
  }))

  // Tüm denetimler tamamlanana kadar diske dokunma.
  await mkdir(join(yeniKlasor, 'gecmis'), { recursive: true })
  for (const [ad, metin] of dosyalar) {
    await writeFile(join(yeniKlasor, ad + '.json'), metin, { flag: 'wx' })
  }
  return { toplam, dilim, gecmisSayisi }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argumanlar = process.argv.slice(2)
  const [eski, yeni] = argumanlar.length === 2 ? argumanlar : []
  dolarKuru().then(dolar => topla(eski, yeni, { dolar })).then(console.log).catch(hata => {
    console.error(hata.message)
    process.exitCode = 1
  })
}
