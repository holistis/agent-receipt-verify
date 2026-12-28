#!/usr/bin/env node
// Draait de attestatie als een x402-endpoint. PRICE_USDC is het ENE getal dat dit van gratis naar
// betaald zet: 0 slaat de x402-uitdaging helemaal over, een positief bedrag vraagt een
// PAYMENT-SIGNATURE-header voor het verzoek zelfs gelezen wordt. Er is nog geen afrekening
// aangesloten (dat komt pas als PRICE_USDC boven nul gaat), dus een positief bedrag zou nu alleen
// 402 teruggeven en nooit iemands geld aanraken.
//
// Elk antwoord wordt, als er een sleutel is geconfigureerd, ondertekend over het VOLLEDIGE
// antwoord (inclusief uitgegevenOp en logEntryHash, zie policy-attestation-sign.mjs) en
// toegevoegd aan een alleen-toevoegen, hash-gekettend logboek (policy-attestation-log.mjs). Of
// dat logboek ook ons zelf tegenhoudt om de geschiedenis stilletjes te wissen hangt AF van
// LOG_PAD: zonder pad leeft het logboek alleen in het geheugen van dit ene proces en is bij de
// volgende herstart gewoon weer leeg, wat dan GEEN bescherming meer is maar alleen een
// handtekening dat deze ene draai echt gebeurde. Een GET op /logboek geeft de huidige keting
// terug, zodat een derde dat ook echt kan narekenen -- zonder dat leespad was "publiek logboek"
// alleen een naam, geen werkende belofte.
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { attesteer } from '../src/policy-attestation.mjs'
import { onderteken } from '../src/policy-attestation-sign.mjs'
import { voegToe, logKlopt, LEEG_LOG } from '../src/policy-attestation-log.mjs'

export const PRICE_USDC = 0 // koning beslist: dit ene getal omhoog zetten schakelt betaling in
export const PAY_TO = process.env.POLICY_ATTESTATION_PAY_TO || '0x0000000000000000000000000000000000000000' // plaatshouder tot een echt adres is gekozen
export const LOG_PAD = process.env.POLICY_ATTESTATION_LOG_PAD || null // zonder pad: logboek leeft alleen in het geheugen van dit proces
export const SLEUTEL_PAD = process.env.POLICY_ATTESTATION_SLEUTEL_PAD || null // zonder pad: niet ondertekenen
export const MAX_BODY_BYTES = 65536 // een decision+log van meer dan 64 KB is geen redelijk verzoek; begrenst zowel geheugengroei als blokkeertijd per verzoek
export const RATE_LIMIET_VENSTER_MS = 60_000
export const RATE_LIMIET_MAX = 30 // per IP per venster, op elk endpoint hier -- de koning se eigen regel: elke dure endpoint krijgt een limiet per gebruiker

export function x402Challenge(price) {
  return {
    x402Version: 1,
    accepts: [{
      scheme: 'exact',
      network: 'base',
      maxAmountRequired: String(Math.ceil(price * 1e6)), // ceil, niet round: een prijs net boven 0 mag nooit afronden naar het bedrag "0"
      asset: 'USDC',
      payTo: PAY_TO,
      resource: '/attesteer',
      description: 'onafhankelijke attestatie of een beleidsversie levend was op het besluitmoment',
    }],
  }
}

export const LOG_KAPOT = 'log_kapot' // het bestand bestaat maar is geen geldige JSON: NOOIT stilzwijgend als leeg behandelen

/** Gooit LOG_KAPOT als het bestand bestaat maar niet leesbaar OF niet van de juiste vorm is: een
 * kapot bestand stilzwijgend als "leeg" behandelen zou zelf precies het stille geschiedenis-
 * verlies zijn dat dit moet voorkomen. Geldige JSON met een entries-veld dat geen array is, is
 * even kapot als onleesbare JSON: voegToe() zou het anders stilzwijgend als een vers, leeg
 * logboek behandelen en alles wat er al in stond overschrijven. */
export function laadLog(pad) {
  if (!pad || !existsSync(pad)) return LEEG_LOG
  let geparsed
  try {
    geparsed = JSON.parse(readFileSync(pad, 'utf8'))
  } catch {
    throw new Error(LOG_KAPOT)
  }
  if (!Array.isArray(geparsed?.entries)) throw new Error(LOG_KAPOT)
  return geparsed
}

/** Schrijft atomisch: eerst naar een tijdelijk bestand, dan pas hernoemen naar het echte pad.
 * Een onderbroken write (stroomuitval, volle schijf) laat zo het BESTAANDE bestand intact in
 * plaats van een half geschreven, kapot JSON-bestand achter te laten. */
function schrijfAtomisch(pad, inhoud) {
  const tijdelijk = pad + '.tmp-' + process.pid
  writeFileSync(tijdelijk, inhoud)
  renameSync(tijdelijk, pad)
}

// Een geheugen-logboek voor als er geen LOG_PAD is (lokaal draaien, tests): leeft alleen zolang
// dit proces leeft. Met een echte LOG_PAD wordt elke toevoeging ook atomisch op schijf gezet.
let geheugenLog = LEEG_LOG

/**
 * Eén gedeeld notebook, één schrijver per keer: lezen, toevoegen en wegschrijven gebeuren hier
 * helemaal SYNCHROON, zonder enige await ertussen. Node voert maar één stuk synchrone code
 * gelijktijdig uit, dus twee verzoeken kunnen hier niet doorheen elkaar heen schrijven -- precies
 * de "geen gedeelde claim, geen handtekening"-les van vandaag (het gesprek over een signer die
 * tijdens een overstap dubbel kan tekenen), hier toegepast op dit eigen logboek.
 *
 * EERLIJKE GRENS: dit geldt alleen BINNEN dit ene Node-proces. Twee processen die dezelfde
 * LOG_PAD delen (bijvoorbeeld bij schalen naar meerdere workers) kunnen elk hetzelfde "huidige"
 * logboek lezen en er allebei een entry overheen schrijven; de laatste renameSync wint en de
 * andere entry -- waarvoor de aanroeper al een 200 met geldige handtekening kreeg -- verdwijnt
 * stilletjes. Zolang dit op één proces draait (de huidige, bedoelde opzet) houdt de garantie
 * stand; bij meerdere processen is een echt gedeeld, extern slot nodig, niet deze functie alleen.
 */
export function voegSynchroonToe(pad, attestatie, uitgegevenOp) {
  const huidig = pad ? laadLog(pad) : geheugenLog
  const nieuw = voegToe(huidig, attestatie, uitgegevenOp)
  // Zonder inspringen. Met inspringen groeide het bestand kwadratisch met de nesting van de invoer: een verzoek
  // van 6 KB werd 17 MB op schijf, dat daarna bij elk volgend verzoek weer gelezen en herschreven wordt.
  if (pad) schrijfAtomisch(pad, JSON.stringify(nieuw))
  else geheugenLog = nieuw
  return nieuw
}

function stuurJson(res, code, payload) {
  res.writeHead(code, { 'content-type': 'application/json' })
  res.end(JSON.stringify(payload))
}

// Per-IP venster, geldt voor elk endpoint hier (GET /logboek en de POST): een handtekening en een
// hervertelling van het hele logboek zijn allebei "dure" bewerkingen, en de koning se eigen regel
// kent geen uitzondering voor "nog gratis" of "nog geen verkeer" -- dat is precies het moment om
// de limiet al aan te zetten, niet pas als het nodig blijkt.
let verzoekenPerIp = new Map()
export function _resetRateLimietVoorTests() {
  verzoekenPerIp = new Map()
}
export function binnenRateLimiet(ip, { venster = RATE_LIMIET_VENSTER_MS, max = RATE_LIMIET_MAX, nuMs = () => Date.now() } = {}) {
  const t = nuMs()
  const lijst = (verzoekenPerIp.get(ip) || []).filter((eerder) => t - eerder < venster)
  if (lijst.length >= max) {
    verzoekenPerIp.set(ip, lijst)
    return false
  }
  lijst.push(t)
  verzoekenPerIp.set(ip, lijst)
  return true
}

export function handle(req, res, body, { price = PRICE_USDC, logPad = LOG_PAD, privateKeyPem = null, nu = () => new Date().toISOString(), nuMs = () => Date.now() } = {}) {
  const ip = req.socket?.remoteAddress || req.headers?.['x-forwarded-for'] || 'onbekend'
  if (!binnenRateLimiet(ip, { nuMs })) {
    stuurJson(res, 429, { error: `meer dan ${RATE_LIMIET_MAX} verzoeken per minuut vanaf dit adres` })
    return
  }
  const pad = (req.url || '').split('?')[0].replace(/\/+$/, '') || '/'
  if (req.method === 'GET' && pad === '/logboek') {
    let log
    try {
      log = logPad ? laadLog(logPad) : geheugenLog
    } catch {
      stuurJson(res, 500, { error: LOG_KAPOT })
      return
    }
    // Het narekenen van de hele keting wordt duurder naarmate het logboek groeit; bij echt
    // verkeer (buiten de huidige, gratis fase) hoort hier ook een manier om in stukken op te
    // halen (bijvoorbeeld vanaf een index), zodat één aanroep niet de hele geschiedenis
    // opnieuw moet hashen. De limiet hierboven dekt alleen hoe VAAK, niet hoe DUUR één aanroep is.
    stuurJson(res, 200, { ...log, klopt: logKlopt(log) })
    return
  }
  if (req.method !== 'POST') {
    stuurJson(res, 405, { error: 'alleen POST, of GET /logboek' })
    return
  }
  // body.length (tekenlengte) is NIET hetzelfde als de werkelijke byte-grootte: multibyte UTF-8
  // (bijvoorbeeld Chinese tekens, 3 bytes elk) telt met .length maar als 1 teken per stuk, dus
  // een string onder de tekengrens kan ver over de bedoelde 64 KB aan echte bytes zitten.
  if (Buffer.byteLength(body, 'utf8') > MAX_BODY_BYTES) {
    stuurJson(res, 413, { error: `body groter dan ${MAX_BODY_BYTES} bytes` })
    return
  }
  if (price > 0 && !req.headers['payment-signature']) {
    stuurJson(res, 402, x402Challenge(price))
    return
  }
  let geparsed
  try {
    geparsed = JSON.parse(body)
  } catch {
    geparsed = undefined
  }
  // JSON.parse("null") slaagt (geeft null terug): zonder deze check crasht geparsed.decision
  // hieronder het hele proces op elk verzoek met een top-level null-body, voor alle gebruikers.
  if (geparsed === null || typeof geparsed !== 'object' || Array.isArray(geparsed)) {
    stuurJson(res, 400, { error: 'body moet JSON zijn met decision en log' })
    return
  }
  const attestatie = attesteer(geparsed.decision, geparsed.log, { price })
  const uitgegevenOp = nu()
  let nieuwLog
  try {
    nieuwLog = voegSynchroonToe(logPad, attestatie, uitgegevenOp)
  } catch (fout) {
    stuurJson(res, 500, { error: fout.message === LOG_KAPOT ? LOG_KAPOT : 'kon logboek niet bijwerken' })
    return
  }
  const laatsteEntry = nieuwLog.entries[nieuwLog.entries.length - 1]
  const antwoordZonderHandtekening = { ...attestatie, uitgegevenOp, logEntryHash: laatsteEntry.entryHash }
  const handtekening = privateKeyPem ? onderteken(antwoordZonderHandtekening, privateKeyPem) : null
  stuurJson(res, 200, { ...antwoordZonderHandtekening, handtekening })
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const privateKeyPem = SLEUTEL_PAD ? readFileSync(SLEUTEL_PAD, 'utf8') : null
  if (!privateKeyPem) console.warn('geen POLICY_ATTESTATION_SLEUTEL_PAD: antwoorden worden NIET ondertekend')
  if (privateKeyPem && !LOG_PAD) console.warn('LET OP: sleutel aanwezig maar geen POLICY_ATTESTATION_LOG_PAD -- het logboek leeft alleen in het geheugen en verdwijnt bij de volgende herstart. Dat is dan GEEN bescherming tegen onszelf, alleen een handtekening dat deze draai echt gebeurde.')
  const server = createServer((req, res) => {
    // Chunks blijven Buffers tot het einde: een multibyte UTF-8-teken dat precies op een
    // TCP-chunkgrens valt, naar tekst omzetten VOOR alle bytes binnen zijn, corrumpeert dat
    // teken stilzwijgend (het wordt twee losse vervangingstekens, zonder fout of 400) --
    // Buffer.concat() pas aan het einde voorkomt dat.
    const chunks = []
    let totaalBytes = 0
    let teGroot = false
    req.on('data', (chunk) => {
      if (teGroot) return
      totaalBytes += chunk.length // chunk is hier een Buffer: .length is al byte-grootte, geen tekenlengte
      if (totaalBytes > MAX_BODY_BYTES) {
        teGroot = true
        stuurJson(res, 413, { error: `body groter dan ${MAX_BODY_BYTES} bytes` })
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (teGroot) return
      handle(req, res, Buffer.concat(chunks).toString('utf8'), { privateKeyPem })
    })
  })
  const port = process.env.PORT || 8402
  server.listen(port, () => console.log(`policy-attestation-server luistert op ${port}, prijs ${PRICE_USDC} USDC`))
}
