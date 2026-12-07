// Test voor policy-attestation.mjs en bin/policy-attestation-server.mjs: of de laag eromheen
// niets aan de uitkomst van checkBeleidWasLevend verandert, of een ontvanger het antwoord zelf
// kan narekenen zonder ons te vertrouwen, en of de x402-prijsknop (price) echt het enige is dat
// bepaalt of een PAYMENT-SIGNATURE-header vereist is.
import { berekenEntryHash, checkBeleidWasLevend } from '../src/policy-version-binding.mjs'
import { attesteer, ONGELDIGE_INVOER } from '../src/policy-attestation.mjs'
import { handle, x402Challenge } from '../bin/policy-attestation-server.mjs'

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

console.log('de server-laag: alleen POST, en de prijsknop beslist 200 of 402')
{
  const res = nepRespons()
  handle({ method: 'GET', headers: {} }, res, '', { price: 0 })
  t('een GET wordt afgewezen met 405', res.statusCode === 405)
}
{
  const res = nepRespons()
  handle({ method: 'POST', headers: {} }, res, JSON.stringify({ decision: geldigBesluit, log }), { price: 0 })
  t('prijs 0: een POST zonder betaalheader komt gewoon door, 200', res.statusCode === 200)
  t('de body van de 200 is precies attesteer()s eigen uitkomst', JSON.stringify(JSON.parse(res.body)) === JSON.stringify(attesteer(geldigBesluit, log, { price: 0 })))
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

console.log('')
console.log(goed + ' groen, ' + fout + ' rood')
process.exitCode = fout === 0 ? 0 : 1
