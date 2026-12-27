// Test voor policy-attestation.mjs en bin/policy-attestation-server.mjs: of de laag eromheen
// niets aan de uitkomst van checkBeleidWasLevend verandert, of een ontvanger het antwoord zelf
// kan narekenen zonder ons te vertrouwen, en of de x402-prijsknop (price) echt het enige is dat
// bepaalt of een PAYMENT-SIGNATURE-header vereist is.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { generateKeyPairSync } from 'node:crypto'
import { berekenEntryHash, checkBeleidWasLevend } from '../src/policy-version-binding.mjs'
import { attesteer, ONGELDIGE_INVOER } from '../src/policy-attestation.mjs'
import { handtekeningKlopt } from '../src/policy-attestation-sign.mjs'
import { logKlopt } from '../src/policy-attestation-log.mjs'
import { handle, x402Challenge, laadLog, LOG_KAPOT, MAX_BODY_BYTES, RATE_LIMIET_MAX, _resetRateLimietVoorTests } from '../bin/policy-attestation-server.mjs'

_resetRateLimietVoorTests() // elk ander testbestand dat handle() ook aanroept, mag deze teller niet laten doorlopen

let goed = 0, fout = 0
const t = (naam, ok, extra = '') => {
  if (ok) { goed++; console.log('  pass  ' + naam) }
  else { fout++; console.log('  FAIL  ' + naam + (extra ? '  <- ' + extra : '')) }
}

function bouwLog() {
  const v1 = { policy_hash: 'sha256:aaa1', valid_from: '2026-01-01T00:00:00Z', valid_until: '2026-06-01T00:00:00Z' }
  const h1 = berekenEntryHash(v1, null)
  return {
    entries: [{ ...v1, entry_hash: h1 }],
    anchor: { signed_time_promise: 'sha256:echte-handtekening-van-een-apart-mechanisme' },
  }
}
const log = bouwLog()
const geldigBesluit = { policy_hash: 'sha256:aaa1', issued_at: '2026-03-01T00:00:00Z' }

console.log('positieve controle: attesteer() geeft precies wat checkBeleidWasLevend zelf geeft')
{
  const a = attesteer(geldigBesluit, log, { price: 0 })
  t('prijs 0 betekent geen betaling vereist', a.betalingVereist === false)
  t('het verdict is hetzelfde object als een rechtstreekse aanroep zou geven', JSON.stringify(a.verdict) === JSON.stringify(checkBeleidWasLevend(geldigBesluit, log)))
  t('besluit en logboek worden teruggegeven, niet samengevat', JSON.stringify(a.decision) === JSON.stringify(geldigBesluit) && JSON.stringify(a.log) === JSON.stringify(log))
}

console.log('de kern-belofte: een ontvanger rekent het antwoord zelf na, zonder ons te vertrouwen')
{
  const a = attesteer(geldigBesluit, log, { price: 0 })
  const eigenHerberekening = checkBeleidWasLevend(a.decision, a.log)
  t('het zelf opnieuw berekende verdict komt exact overeen met wat wij teruggaven', JSON.stringify(eigenHerberekening) === JSON.stringify(a.verdict))
}

console.log('prijs > 0: betalingVereist volgt alleen dat getal, verandert het verdict niet')
{
  const a = attesteer(geldigBesluit, log, { price: 0.005 })
  t('betalingVereist is nu waar', a.betalingVereist === true)
  t('het verdict blijft identiek aan de gratis aanroep', JSON.stringify(a.verdict) === JSON.stringify(checkBeleidWasLevend(geldigBesluit, log)))
}

console.log('kapotte invoer geeft een benoemde uitkomst, nooit een crash')
{
  const a = attesteer({ policy_hash: 'sha256:aaa1' }, log, { price: 0 }) // issued_at ontbreekt
  t('ontbrekend issued_at geeft ongeldige_invoer, geen gegooide fout', a.verdict.uitkomst === ONGELDIGE_INVOER, JSON.stringify(a.verdict))
  t('de reden van de afwijzing wordt meegegeven', typeof a.verdict.reden === 'string' && a.verdict.reden.length > 0)
}

// Een klein, nep-achtig HTTP-paar: handle() roept alleen writeHead/end aan, dus die twee volstaan.
function nepRespons() {
  const r = { statusCode: null, headers: null, body: null }
  r.writeHead = (code, headers) => { r.statusCode = code; r.headers = headers }
  r.end = (body) => { r.body = body }
  return r
}

console.log('de server-laag: alleen POST (of GET /logboek), en de prijsknop beslist 200 of 402')
{
  const res = nepRespons()
  handle({ method: 'GET', headers: {}, url: '/iets-anders' }, res, '', { price: 0 })
  t('een GET op een ander pad wordt afgewezen met 405', res.statusCode === 405)
}
{
  const res = nepRespons()
  const vasteTijd = '2026-12-07T21:30:00Z'
  handle({ method: 'POST', headers: {} }, res, JSON.stringify({ decision: geldigBesluit, log }), { price: 0, nu: () => vasteTijd })
  t('prijs 0: een POST zonder betaalheader komt gewoon door, 200', res.statusCode === 200)
  const antwoord = JSON.parse(res.body)
  const kern = attesteer(geldigBesluit, log, { price: 0 })
  t('het verdict, besluit en logboek in de 200 zijn precies attesteer()s eigen uitkomst', JSON.stringify(antwoord.verdict) === JSON.stringify(kern.verdict) && JSON.stringify(antwoord.decision) === JSON.stringify(kern.decision))
  t('het tijdstip dat is meegegeven staat erin', antwoord.uitgegevenOp === vasteTijd)
  t('zonder sleutel is handtekening null', antwoord.handtekening === null)
  t('er is een logEntryHash bijgevoegd', typeof antwoord.logEntryHash === 'string' && antwoord.logEntryHash.length > 0)
}

console.log('ondertekenen: met een sleutel kan een derde de handtekening controleren')
{
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' })
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' })
  const res = nepRespons()
  handle({ method: 'POST', headers: {} }, res, JSON.stringify({ decision: geldigBesluit, log }), { price: 0, privateKeyPem })
  const antwoord = JSON.parse(res.body)
  t('er is nu wel een handtekening', typeof antwoord.handtekening === 'string' && antwoord.handtekening.length > 0)
  t('de publieke sleutel keurt hem goed', handtekeningKlopt(antwoord, antwoord.handtekening, publicKeyPem) === true)
  t('een aangepast verdict met dezelfde handtekening wordt afgewezen', handtekeningKlopt({ ...antwoord, verdict: { uitkomst: 'vervalst' } }, antwoord.handtekening, publicKeyPem) === false)
  // De twee geplante fouten die de vorige versie miste (muraqib-al-khasm, 7 dec): de handtekening
  // moet OOK het tijdstip en de kettingpositie dekken, anders kan een geldig ondertekend antwoord
  // met een ander tijdstip of een andere logEntryHash worden herserveerd en nog goedgekeurd worden.
  t('een aangepast tijdstip met dezelfde handtekening wordt afgewezen', handtekeningKlopt({ ...antwoord, uitgegevenOp: '2099-01-01T00:00:00Z' }, antwoord.handtekening, publicKeyPem) === false)
  t('een aangepaste logEntryHash met dezelfde handtekening wordt afgewezen', handtekeningKlopt({ ...antwoord, logEntryHash: 'niet-de-echte-hash' }, antwoord.handtekening, publicKeyPem) === false)
}

console.log('het logboek: herhaalde verzoeken bouwen een ketting die klopt, ook op schijf')
{
  const tijdelijkBestand = path.join(os.tmpdir(), 'policy-attestation-log-test-' + Date.now() + '.json')
  try {
    for (let i = 0; i < 3; i++) {
      const res = nepRespons()
      handle({ method: 'POST', headers: {} }, res, JSON.stringify({ decision: geldigBesluit, log }), { price: 0, logPad: tijdelijkBestand, nu: () => '2026-12-07T21:3' + i + ':00Z' })
      const antwoord = JSON.parse(res.body)
      const opSchijf = laadLog(tijdelijkBestand)
      t('na verzoek ' + (i + 1) + ' heeft het logboek op schijf ' + (i + 1) + ' item(s)', opSchijf.entries.length === i + 1)
      t('verzoek ' + (i + 1) + ': de teruggegeven logEntryHash is echt het laatste item op schijf', antwoord.logEntryHash === opSchijf.entries[opSchijf.entries.length - 1].entryHash)
    }
    t('de volledige ketting van 3 items klopt', logKlopt(laadLog(tijdelijkBestand)))

    console.log('GET /logboek: een derde kan het logboek echt opvragen en zelf narekenen')
    const resLog = nepRespons()
    handle({ method: 'GET', headers: {}, url: '/logboek' }, resLog, '', { logPad: tijdelijkBestand })
    t('GET /logboek geeft 200', resLog.statusCode === 200)
    const opgehaald = JSON.parse(resLog.body)
    t('het opgehaalde logboek heeft dezelfde 3 items als op schijf', JSON.stringify(opgehaald.entries) === JSON.stringify(laadLog(tijdelijkBestand).entries))
    t('het antwoord zegt zelf of de keting klopt', opgehaald.klopt === true)
  } finally {
    fs.rmSync(tijdelijkBestand, { force: true })
  }
}

console.log('een kapot logboek-bestand wordt NOOIT stilzwijgend als leeg behandeld')
{
  const tijdelijkBestand = path.join(os.tmpdir(), 'policy-attestation-kapot-test-' + Date.now() + '.json')
  try {
    fs.writeFileSync(tijdelijkBestand, 'dit is geen geldige JSON {{{')
    const res = nepRespons()
    handle({ method: 'POST', headers: {} }, res, JSON.stringify({ decision: geldigBesluit, log }), { price: 0, logPad: tijdelijkBestand })
    t('een POST tegen een kapot logboek geeft 500, geen crash van het proces', res.statusCode === 500)
    t('de fout noemt het logboek, niet een generieke 500', JSON.parse(res.body).error === LOG_KAPOT)
    t('het kapotte bestand is niet overschreven: de inhoud staat er nog precies zo', fs.readFileSync(tijdelijkBestand, 'utf8') === 'dit is geen geldige JSON {{{')

    const resLog = nepRespons()
    handle({ method: 'GET', headers: {}, url: '/logboek' }, resLog, '', { logPad: tijdelijkBestand })
    t('ook GET /logboek geeft 500 op een kapot bestand, nooit een leeg logboek', resLog.statusCode === 500)
  } finally {
    fs.rmSync(tijdelijkBestand, { force: true })
  }
}

console.log('een te grote body wordt geweigerd voor hij wordt verwerkt')
{
  const res = nepRespons()
  const teGroteBody = JSON.stringify({ decision: geldigBesluit, log, vulling: 'x'.repeat(MAX_BODY_BYTES) })
  handle({ method: 'POST', headers: {} }, res, teGroteBody, { price: 0 })
  t('een body boven MAX_BODY_BYTES geeft 413, niet 200', res.statusCode === 413)
}
{
  const res = nepRespons()
  handle({ method: 'POST', headers: {} }, res, JSON.stringify({ decision: geldigBesluit, log }), { price: 0.005 })
  t('prijs boven 0, geen PAYMENT-SIGNATURE: 402, nooit 200', res.statusCode === 402)
  const uitdaging = JSON.parse(res.body)
  t('de 402-body is een geldige x402-uitdaging met bedrag en payTo', uitdaging.x402Version === 1 && uitdaging.accepts[0].maxAmountRequired === '5000' && typeof uitdaging.accepts[0].payTo === 'string')
  t('x402Challenge() los aangeroepen geeft hetzelfde bedrag', x402Challenge(0.005).accepts[0].maxAmountRequired === '5000')
}
{
  const res = nepRespons()
  handle({ method: 'POST', headers: { 'payment-signature': 'iets' } }, res, JSON.stringify({ decision: geldigBesluit, log }), { price: 0.005 })
  t('prijs boven 0, MET een betaalheader (afrekenen zelf is nog niet aangesloten): komt door naar 200', res.statusCode === 200)
}
{
  const res = nepRespons()
  handle({ method: 'POST', headers: {} }, res, 'dit is geen JSON', { price: 0 })
  t('onleesbare body geeft 400, geen crash van de server', res.statusCode === 400)
}

console.log('geplante fouten gevonden door een gebruikers-controle op de echte, draaiende server (7 dec)')
{
  const res = nepRespons()
  handle({ method: 'POST', headers: {}, socket: { remoteAddress: 'fuzz-null' } }, res, 'null', { price: 0 })
  t('een letterlijke JSON-waarde null geeft 400, crasht niet het hele proces', res.statusCode === 400)
}
{
  const res = nepRespons()
  // 65000 tekens "世" (elk 3 bytes in UTF-8): tekenlengte ruim onder MAX_BODY_BYTES, werkelijke
  // bytegrootte (195000) ruim erboven. Zonder de bytelength-fix zou dit ten onrechte door 200 gaan.
  const grofBody = JSON.stringify({ decision: geldigBesluit, log, vulling: '世'.repeat(65000) })
  handle({ method: 'POST', headers: {}, socket: { remoteAddress: 'fuzz-multibyte' } }, res, grofBody, { price: 0 })
  t('multibyte-tekens tellen op werkelijke bytes, niet tekens, voor de bodygrens', res.statusCode === 413)
}
{
  const tijdelijkBestand = path.join(os.tmpdir(), 'policy-attestation-geen-array-test-' + Date.now() + '.json')
  try {
    fs.writeFileSync(tijdelijkBestand, JSON.stringify({ entries: 'oeps-geen-array', iets_anders: 123 }))
    const res = nepRespons()
    handle({ method: 'POST', headers: {}, socket: { remoteAddress: 'fuzz-entries' } }, res, JSON.stringify({ decision: geldigBesluit, log }), { price: 0, logPad: tijdelijkBestand })
    t('een entries-veld dat geen array is wordt als kapot behandeld, nooit stilzwijgend als leeg overschreven', res.statusCode === 500 && JSON.parse(res.body).error === LOG_KAPOT)
    t('het bestand met de vreemde vorm staat er nog precies zo, niet overschreven', fs.readFileSync(tijdelijkBestand, 'utf8') === JSON.stringify({ entries: 'oeps-geen-array', iets_anders: 123 }))
  } finally {
    fs.rmSync(tijdelijkBestand, { force: true })
  }
}
{
  t('een prijs net boven 0 rondt nooit af naar het bedrag "0"', x402Challenge(0.0000001).accepts[0].maxAmountRequired === '1')
}
{
  const res1 = nepRespons()
  handle({ method: 'GET', headers: {}, url: '/logboek?sinds=0', socket: { remoteAddress: 'fuzz-url-1' } }, res1, '', {})
  t('een vraagteken-staart op /logboek breekt de route niet', res1.statusCode === 200)
  const res2 = nepRespons()
  handle({ method: 'GET', headers: {}, url: '/logboek/', socket: { remoteAddress: 'fuzz-url-2' } }, res2, '', {})
  t('een schuine streep op het einde breekt de route niet', res2.statusCode === 200)
}

console.log('rate-limiet: elk IP krijgt een grens per venster, op elk endpoint hier')
{
  const eigenIp = { socket: { remoteAddress: '9.9.9.9-' + Date.now() } } // een eigen, unieke IP zodat dit niet meetelt bij andere tests
  let laatsteCode = null
  for (let i = 0; i < RATE_LIMIET_MAX + 1; i++) {
    const res = nepRespons()
    handle({ method: 'GET', headers: {}, url: '/logboek', ...eigenIp }, res, '', {})
    laatsteCode = res.statusCode
  }
  t('het ' + (RATE_LIMIET_MAX + 1) + 'e verzoek binnen één venster wordt afgewezen met 429', laatsteCode === 429)
}
{
  const eigenIp = { socket: { remoteAddress: '9.9.9.8-' + Date.now() } }
  const res1 = nepRespons()
  handle({ method: 'GET', headers: {}, url: '/logboek', ...eigenIp }, res1, '', {})
  t('een nieuw, nog ongebruikt IP mag gewoon door', res1.statusCode === 200)
  let laatsteCode = null
  for (let i = 0; i < RATE_LIMIET_MAX; i++) {
    const res = nepRespons()
    handle({ method: 'GET', headers: {}, url: '/logboek', ...eigenIp }, res, '', {})
    laatsteCode = res.statusCode
  }
  t('hetzelfde IP raakt daarna wel de limiet, ongeacht het pad (GET of POST)', laatsteCode === 429)
  const resAndereIp = nepRespons()
  handle({ method: 'GET', headers: {}, url: '/logboek', socket: { remoteAddress: '9.9.9.7-' + Date.now() } }, resAndereIp, '', {})
  t('een ANDER IP wordt niet geraakt door de limiet van het vorige IP', resAndereIp.statusCode === 200)
}

console.log('het logboek op schijf groeit mee met het verzoek, niet met het kwadraat van de nesting')
{
  const bestand = path.join(os.tmpdir(), 'policy-attestation-groei-' + Date.now() + '.json')
  try {
    const diep = '{"decision":' + '['.repeat(2000) + ']'.repeat(2000) + ',"log":[]}'
    const res = nepRespons()
    handle({ method: 'POST', headers: {}, socket: { remoteAddress: 'groei-' + Date.now() } }, res, diep, { price: 0, logPad: bestand })
    t('diep geneste invoer wordt gewoon beantwoord', res.statusCode === 200, String(res.statusCode))
    const grootte = fs.statSync(bestand).size
    t('een verzoek van ' + diep.length + ' bytes kost hooguit een paar keer zoveel op schijf', grootte < 3 * diep.length + 4096, grootte + ' bytes')
    t('en het logboek is daarna nog te lezen en klopt', logKlopt(laadLog(bestand)))
  } finally {
    fs.rmSync(bestand, { force: true })
  }
}

console.log('')
console.log(goed + ' groen, ' + fout + ' rood')
process.exitCode = fout === 0 ? 0 : 1
