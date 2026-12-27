// Een onafhankelijke verifieerder voor EIP-3009 betaalautorisaties, geschreven tegen
// de vectoren van iamonuwa/kanon en niet tegen zijn code.
//
// WAAROM DIT HIER STAAT, want het is de ANDERE kant van wat deze repo tot nu toe deed.
// Alles hier ging over de VERKOPER: zijn ondertekende aanbod, zijn bonnetje, en de
// vraag of dat bonnetje op precies een afrekening op de keten opent. Een EIP-3009
// autorisatie is de KOPER-kant: de handtekening waarmee een agent zijn geld vrijgeeft,
// voor er iets afgerekend is. Samen zijn dat de twee uiteinden van dezelfde transactie,
// en ze overlappen nergens. Dat is precies waarom een tweede implementatie hier iets
// toevoegt in plaats van iets te verdubbelen.
//
// DE REGEL DIE DEZE HELE REPO DRAAGT, ook hier: geschreven tegen de GEPUBLICEERDE
// vectoren en de specificaties (EIP-3009, EIP-712), nooit tegen de broncode van de
// referentie-implementatie. Twee implementaties die elkaars code niet gezien hebben en
// toch op dezelfde uitslagen komen, dat is interop. Een implementatie die met zichzelf
// instemt bewijst niets.
//
// DE VOLGORDE VAN DE CONTROLES IS ZELF EEN UITSPRAAK, en zij volgt uit zijn eigen
// beschrijvingen bij de vectoren:
//   1. netwerk (platte tekst, voor de handtekening; zijn tekst: "the plaintext mismatch")
//   2. kneedbaarheid van de handtekening (voor het herstellen, anders herstel je een
//      tweede geldige vorm van dezelfde handtekening)
//   3. geldigheidsvenster
//   4. herstellen en de ondertekenaar vergelijken
//   5. ontvanger en bedrag (zijn tekst: "caught only after the signature verifies")
//   6. nonce al verbruikt
// Een andere volgorde geeft bij een vector met twee gebreken een andere redencode. Waar
// wij van hem afwijken hoort dat GEMELD te worden en niet weggepoetst tot het groen is.
//
// WAT HIER NIET WORDT GECONTROLEERD: het saldo van de betaler, de stand van de nonce op de keten en een
// simulatie van de overdracht. VALID zegt dat de controles hierboven zijn gehaald, niet dat de afrekening slaagt.
//
// ethers is optioneel in dit pakket. Zonder dat pakket kan stap 4 niet en komt de
// uitslag terug als ONGEMETEN, nooit als afgekeurd: een gat in onze meter is geen
// gebrek van de betaling.

import { laadEthers } from './x402-conformance-treden.mjs'
import { draaiMetIntegriteit, eersteRegel, lijstVectoren } from './suite-integriteit.mjs'
import { isMain } from './is-main.mjs'
import { leesGeheelGetal, leesTijdstip, leesAdres, isVerbruikt, isNonce } from './invoer-lezen.mjs'

/** De helft van de secp256k1-groepsorde. Daarboven is een handtekening kneedbaar. */
const HALVE_ORDE = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n

export const REDENEN = [
  'VALID',
  'NETWORK_MISMATCH',
  'SIG_MALLEABLE',
  'SIGNER_MISMATCH',
  'NOT_YET_VALID',
  'EXPIRED',
  'NONCE_REPLAY',
  'AMOUNT_INSUFFICIENT',
]

/** De EIP-712-types van EIP-3009, normatief en niet over de lijn verzonden. */
export const TRANSFER_TYPES = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
}

/** `eip155:84532` naar 84532. Geeft null bij een vorm die wij niet kennen. */
export function chainIdUitNetwerk(netwerk) {
  const m = /^eip155:(\d+)$/.exec(String(netwerk ?? ''))
  return m ? Number(m[1]) : null
}

/**
 * Het domein waaronder deze autorisatie hoort te zijn ondertekend.
 *
 * Alle drie de replay-vectoren draaien hierom: wie onder een ander domein tekent
 * (andere keten, ander contract, andere naam) levert een handtekening die op een ANDER
 * adres herstelt. Daarom is er geen aparte controle voor cross-chain of cross-contract
 * nodig: het domein doet dat werk, en de uitslag heet dan terecht SIGNER_MISMATCH.
 */
export function domeinUit(accepted) {
  return {
    name: accepted?.extra?.name,
    version: accepted?.extra?.version,
    chainId: chainIdUitNetwerk(accepted?.network),
    verifyingContract: accepted?.asset,
  }
}

const ERC6492_MAGIC = '6492649264926492649264926492649264926492649264926492649264926492'

/**
 * Leest een ERC-6492-omhulling (abi.encode(address factory, bytes calldata, bytes handtekening) gevolgd door de magic suffix).
 * Geeft null als de handtekening geen omhulling is. Anders { factory, heeftCalldata, geenPad } waarbij geenPad betekent dat er
 * geen deployment-pad te maken valt: een nul-factory, lege calldata of een omhulling die niet te lezen is.
 */
export function leesErc6492(signature) {
  const h = String(signature ?? '').replace(/^0x/i, '').toLowerCase()
  if (!h.endsWith(ERC6492_MAGIC)) return null
  const lijf = h.slice(0, h.length - ERC6492_MAGIC.length)
  const onleesbaar = { factory: null, heeftCalldata: false, geenPad: true, onleesbaar: true }
  try {
    if (lijf.length < 64 * 3 || lijf.length % 2 !== 0) return onleesbaar
    const woord = (i) => BigInt('0x' + lijf.slice(i * 2, i * 2 + 64))
    const factoryWoord = lijf.slice(0, 64)
    if (/^0{24}/.test(factoryWoord) === false) return onleesbaar
    const factory = '0x' + factoryWoord.slice(24)
    const off1 = Number(woord(32)), off2 = Number(woord(64))
    if (!Number.isSafeInteger(off1) || !Number.isSafeInteger(off2) || off1 + 32 > lijf.length / 2 || off2 + 32 > lijf.length / 2) return onleesbaar
    const lenCalldata = Number(woord(off1))
    const lenInner = Number(woord(off2))
    if (!Number.isSafeInteger(lenCalldata) || !Number.isSafeInteger(lenInner) || off1 + 32 + lenCalldata > lijf.length / 2 || off2 + 32 + lenInner > lijf.length / 2) return onleesbaar
    const nul = /^0x0{40}$/.test(factory)
    return { factory, heeftCalldata: lenCalldata > 0, geenPad: nul || lenCalldata === 0, onleesbaar: false }
  } catch {
    return onleesbaar
  }
}

/** Is de s-waarde van deze handtekening boven de halve groepsorde. */
export function isKneedbaar(signature) {
  const h = String(signature ?? '').replace(/^0x/i, '')
  if (h.length < 130) return false
  const s = BigInt('0x' + h.slice(64, 128))
  return s > HALVE_ORDE
}

/**
 * Beoordeelt een enkele autorisatie.
 *
 * DE EIS. Zonder meer is dat `input.accepted`, zoals in de vectoren. In x402 v2 is dat de kopie die de KLANT
 * meestuurt, dus een server geeft zijn eigen eis mee als `context.requirements`; anders controleert hij de
 * ontvanger, het bedrag en het token van de klant tegen de klant. De uitslag zegt in `requirementsFrom` welke het was.
 *
 * Geeft { valid, reason_code } terug in exact de vorm die kanon se vectoren in hun
 * `expected` gebruiken, plus `ongemeten` met een reden als de controle niet KON
 * draaien. Die derde mogelijkheid staat niet in zijn schema, en dat is precies het
 * punt dat wij in x402#3396 open hebben gelegd: een gat in de verifieerder is iets
 * anders dan een afgekeurde betaling.
 */
export async function beoordeelAutorisatie(input, context = {}) {
  const uitslag = await beoordeelBinnen(input, context)
  const payerScope = context.payerHasCode === true ? 'code' : context.payerHasCode === false ? 'no-code' : 'unknown'
  return { ...uitslag, payerScope, requirementsFrom: 'requirements' in context ? 'caller' : 'payment' }
}

async function beoordeelBinnen(input, context = {}) {
  // Een server die een eis opzoekt en niets vindt mag nooit ongemerkt op de kopie van de klant terugvallen.
  if ('requirements' in context && (context.requirements === null || typeof context.requirements !== 'object')) {
    return { valid: false, reason_code: 'invalid_payment_requirements', detail: 'context.requirements was given but holds nothing' }
  }
  const accepted = context.requirements ?? input?.accepted ?? {}
  const geclaimd = input?.accepted?.network ?? accepted.network
  const doelNetwerk = context.doelNetwerk ?? accepted.network
  const auth = input?.payload?.authorization ?? {}
  const signature = input?.payload?.signature
  // WELKE BETALER. true: heeft code, false: heeft geen code, niet opgegeven: onbekend (dan gedragen wij ons als voor een
  // betaler zonder code en zeggen dat in de uitslag). Zie het commentaar bij stap 2 en 4, en x402#2725 en x402#3925.
  const payerScope = context.payerHasCode === true ? 'code' : context.payerHasCode === false ? 'no-code' : 'unknown'

  // 1. Netwerk, in platte tekst, voor er iets met de handtekening gebeurt.
  if (typeof accepted.network !== 'string' || geclaimd !== accepted.network || String(doelNetwerk) !== accepted.network) {
    return { valid: false, reason_code: 'NETWORK_MISMATCH' }
  }
  // De handtekening komt van de klant en wordt hieronder als tekst gelezen; iets anders laat de functie omvallen.
  if (typeof signature !== 'string' || !/^0x[0-9a-f]*$/i.test(signature)) {
    return { valid: false, reason_code: 'invalid_exact_evm_payload_signature', detail: 'the signature is not a 0x hex string' }
  }

  // 1b. Een ERC-6492-omhulling om de handtekening, van een betaler zonder code. Sinds x402#3925 (tekst op 52556d1b, nog niet
  // gemerged): een verifier mag zo'n handtekening ALLEEN accepteren via het deployment-pad (de factory staat op de lijst en een
  // simulatie doet de deployment en de overdracht samen) en mag de omhulling NOOIT weghalen om de handtekening erin met ecrecover
  // te controleren, ook niet als er geen deployment-gegevens in zitten. Dus: geen pad is een afwijzing, een factory die niet op
  // de lijst staat is een afwijzing, en een volledige omhulling met een toegestane factory kunnen wij zonder simulatie niet beoordelen.
  // Wat wij hier eerder deden (de omhulling niet herkennen) gaf SIGNER_MISMATCH, een afwijzing om een verkeerde reden.
  // Een volledige omhulling met een toegestane factory blokkeert de rest niet: het venster, het bedrag en de nonce worden gewoon
  // nog gecontroleerd (een betaling die we zeker kunnen weigeren blijft geweigerd), alleen de stappen die de handtekening zelf
  // lezen (kneedbaarheid en herstellen) slaan we over, en aan het eind is de uitslag NIET TE BEOORDELEN.
  let ingepaktMetToegestaneFactory = false
  if (payerScope !== 'code') {
    const omhulling = leesErc6492(signature)
    if (omhulling) {
      // De tekst van 3925 geeft invalid_exact_evm_payload_undeployed_smart_wallet voor een nul-factory of lege calldata (52556d1b).
      // Een omhulling die niet te lezen is staat sinds 72608ea1 ook in de tekst: MUST reject without simulating, met deze code.
      if (omhulling.onleesbaar) return { valid: false, reason_code: 'invalid_exact_evm_payload_malformed_erc6492_wrapper' }
      if (omhulling.geenPad) return { valid: false, reason_code: 'invalid_exact_evm_payload_undeployed_smart_wallet' }
      const lijst = (Array.isArray(context.erc6492Factories) ? context.erc6492Factories : []).map((a) => String(a).toLowerCase())
      if (!lijst.includes(omhulling.factory)) return { valid: false, reason_code: 'ERC6492_FACTORY_NOT_ALLOWED' }
      ingepaktMetToegestaneFactory = true
    }
  }

  // 2. Kneedbaarheid, voor het herstellen. Een hoge s is een tweede geldige vorm van
  // dezelfde handtekening, en wie eerst herstelt accepteert die vorm stilletjes.
  // De regel geldt voor een betaler ZONDER code. USDC kiest de controle naar de code van de betaler en niet naar de vorm
  // van de handtekening: zonder code ecrecover (en dan weigert het een hoge s), met code ERC-1271. Een slimme portemonnee
  // met een handtekening die niet naar zichzelf terug te herstellen is, hoort dus NIET afgekeurd te worden. Aangewezen
  // door robertolocatelli81-dev op x402#3925 en daarmee ook een gebrek van onze eerste versie.
  if (payerScope !== 'code' && !ingepaktMetToegestaneFactory && isKneedbaar(signature)) {
    return { valid: false, reason_code: 'SIG_MALLEABLE' }
  }

  // 3. Het geldigheidsvenster. Het token eist now > validAfter en now < validBefore (FiatTokenV2
  // _requireValidAuthorization; EIP-3009 zegt "after" en "before"), dus op de grens zelf is een betaling niet geldig.
  const nu = leesTijdstip(context.verification_time)
  if (nu === null) return ongemeten('context.verification_time is not a unix time in seconds, so the validity window was not checked')
  const vanaf = leesGeheelGetal(auth.validAfter), tot = leesGeheelGetal(auth.validBefore)
  if (vanaf === null || tot === null) return { valid: false, reason_code: 'invalid_payload', detail: 'validAfter and validBefore must be whole numbers of seconds' }
  if (nu <= vanaf) return { valid: false, reason_code: 'NOT_YET_VALID' }
  if (nu >= tot) return { valid: false, reason_code: 'EXPIRED' }

  // 4. Herstellen en de ondertekenaar vergelijken, ALLEEN voor een betaler zonder code. Heeft de
  // betaler code (een slimme portemonnee, of een gewoon adres met een EIP-7702-delegatie), dan
  // vraagt het token zelf isValidSignature (ERC-1271) aan dat contract. Herstellen geeft dan een
  // ander adres dan de betaler en dat is geen gebrek van de betaling. Zonder ethers kan stap 4 niet
  // en is de eerlijke uitslag ONGEMETEN.
  let hersteld = null
  if (payerScope !== 'code' && !ingepaktMetToegestaneFactory) {
    const g = await controleerOndertekenaar({ auth, accepted, signature })
    if (g.uitslag) return g.uitslag
    hersteld = g.hersteld
  }

  // 5. Ontvanger en bedrag, pas NA de handtekening: een authentiek ondertekende afwijking.
  const eis = controleerEis({ auth, accepted, context })
  if (eis.uitslag) return eis.uitslag
  const beleid = eis.beleid

  // 6. Is deze nonce al verbruikt, PER BETALER en niet over iedereen heen.
  //
  // EIP-3009 houdt dit zelf per adres bij: `mapping(address => mapping(bytes32 =>
  // bool))`, en de leesfunctie heet `authorizationState(address authorizer, bytes32
  // nonce)`. De spec zegt er bovendien bij dat nonces willekeurige 32 bytes zijn,
  // uniek per adres, en juist geen volgnummers. Een verifieerder die EEN lijst
  // bijhoudt zonder onderscheid naar betaler is dus STRENGER dan de keten zelf: hij
  // zou een geldige betaling van een andere partij weigeren die toevallig dezelfde
  // 32 bytes koos. Onze eerste versie deed precies dat.
  //
  // Twee vormen worden aanvaard. Een lijst of Set hoort bij DEZE betaler, want zo
  // gebruiken de gepubliceerde vectoren hem. Een object of Map met het adres als sleutel is
  // de nauwkeurige vorm en komt overeen met wat het token-contract doet.
  const gebruikt = isVerbruikt(context.seen_nonces, auth.from, auth.nonce)
  if (gebruikt === null) return ongemeten('context.seen_nonces is not a list, Set, Map or object of lists of nonce strings, so replay was not checked')
  if (gebruikt) return { valid: false, reason_code: 'NONCE_REPLAY' }

  if (ingepaktMetToegestaneFactory) {
    return ongemeten('the signature is an ERC-6492 wrapper with an allowlisted factory; every other rule passed here, but it can only be accepted through a simulation that deploys the account and makes the transfer together, which this offline check does not run')
  }
  if (payerScope === 'code') {
    return ongemeten('the payer has code, so the token checks the signature with ERC-1271 on chain; every other rule passed here but the signature itself was not checked')
  }
  return { valid: true, reason_code: 'VALID', ondertekenaar: hersteld, amountPolicy: beleid }
}

/** Niet te beoordelen: een gat in de controle of in de opgegeven context, geen oordeel over de betaling. */
function ongemeten(reden) {
  return { valid: false, reason_code: null, ongemeten: true, reden }
}

// Stap 5. DE STANDAARD NEEMT OVER TE VEEL BETALEN GEEN POSITIE IN, DUS WIJ MAKEN DE KEUZE ZICHTBAAR. Twee
// referentie-implementaties eisen GELIJKHEID en wijzen dus ook te veel betalen af:
// go/mechanisms/evm/exact/facilitator/eip3009.go regel 65 (`Cmp(requiredValue) != 0`,
// fout ErrAuthorizationValueMismatch) en python/x402/mechanisms/evm/exact/
// facilitator.py regel 235 (`!=`), met op regel 168 de eigen zin "Amount exactly
// matches requirements.amount". Onze eerste versie liet te veel betalen toe en zou
// dus op dat ene geval van hen afwijken, terwijl geen enkele gepubliceerde vector
// het dekt. Daarom staat 'exact' nu als standaard, is 'at-least' een bewuste keuze,
// en draagt de uitslag ALTIJD welke van de twee gebruikt is.
//
// De ontvanger stond hier eerst niet: een geldig ondertekende betaling aan iemand anders dan payTo kreeg VALID.
// De tien vectoren hebben dat geval niet, dus zij bleven groen. De code is die van de x402-specificatie, hoofdstuk 9.
function controleerEis({ auth, accepted, context }) {
  const beleid = context.amountPolicy === 'at-least' ? 'at-least' : 'exact'
  const stop = (reason_code, detail) => ({ uitslag: { valid: false, reason_code, detail, amountPolicy: beleid } })
  if (accepted.scheme !== undefined && accepted.scheme !== 'exact') return stop('invalid_scheme', 'this verifier judges the exact scheme only')
  const methode = accepted.extra?.assetTransferMethod
  if (methode !== undefined && methode !== 'eip3009') return stop('invalid_payment_requirements', 'extra.assetTransferMethod must be eip3009 when it is present')
  const payTo = leesAdres(accepted.payTo), gevraagd = leesGeheelGetal(accepted.amount)
  if (payTo === null) return stop('invalid_payment_requirements', 'accepted.payTo is not an address')
  if (gevraagd === null) return stop('invalid_payment_requirements', 'accepted.amount is not a whole number of atomic units')
  const naar = leesAdres(auth.to), betaald = leesGeheelGetal(auth.value)
  if (naar === null) return stop('invalid_payload', 'authorization.to is not an address')
  if (betaald === null) return stop('invalid_payload', 'authorization.value is not a whole number of atomic units')
  if (leesAdres(auth.from) === null) return stop('invalid_payload', 'authorization.from is not an address')
  if (!isNonce(auth.nonce)) return stop('invalid_payload', 'authorization.nonce is not 32 bytes of hex')
  if (naar !== payTo) return stop('invalid_exact_evm_payload_recipient_mismatch', 'the authorization pays another address than accepted.payTo')
  if (beleid === 'exact' ? betaald !== gevraagd : betaald < gevraagd) return stop('AMOUNT_INSUFFICIENT')
  return { beleid }
}

/** Stap 4: herstel de ondertekenaar en vergelijk. Geeft { hersteld } of { uitslag } als de beoordeling hier stopt. */
async function controleerOndertekenaar({ auth, accepted, signature }) {
  // ethers laat een ontbrekend domeinveld gewoon weg. Een handtekening over dat KLEINERE domein herstelt dan goed,
  // terwijl het token haar weigert. Dus eerst: staan alle vier de velden er.
  const domein = domeinUit(accepted)
  const tekst = (x) => typeof x === 'string' && x.length > 0
  if (!tekst(domein.name) || !tekst(domein.version) || domein.chainId === null || leesAdres(domein.verifyingContract) === null) {
    return { uitslag: { valid: false, reason_code: 'invalid_payment_requirements', detail: 'the requirement needs network eip155:N, asset, extra.name and extra.version' } }
  }
  const ethers = await laadEthers()
  if (!ethers) {
    return { uitslag: { valid: false, reason_code: null, ongemeten: true, reden: 'ethers ontbreekt, dus de handtekening is niet te herstellen' } }
  }
  let hersteld
  try {
    hersteld = ethers.verifyTypedData(domein, TRANSFER_TYPES, {
      from: auth.from, to: auth.to, value: auth.value,
      validAfter: auth.validAfter, validBefore: auth.validBefore, nonce: auth.nonce,
    }, signature)
  } catch (e) {
    // Een handtekening die niet eens te herstellen is, is geen geldige ondertekenaar.
    return { uitslag: { valid: false, reason_code: 'SIGNER_MISMATCH', detail: String(e?.message ?? e).slice(0, 120) } }
  }
  if (String(hersteld).toLowerCase() !== String(auth.from).toLowerCase()) {
    return { uitslag: { valid: false, reason_code: 'SIGNER_MISMATCH', hersteld } }
  }
  // Herstellen lukt ook met vormen die het token zelf weigert: 64 bytes (EIP-2098), of v als 0 of 1.
  // FiatTokenV2 ECRecover eist 65 bytes en v 27 of 28, dus zoals aangeboden weigert het token deze handtekening.
  // Een facilitator die v eerst herschrijft zou haar nog kunnen afrekenen; wij beoordelen haar zoals ze is.
  if (!/^0x[0-9a-f]{128}(1b|1c)$/i.test(String(signature))) {
    return { uitslag: { valid: false, reason_code: 'invalid_exact_evm_payload_signature', detail: 'the token only accepts a 65 byte signature with v 27 or 28' } }
  }
  return { hersteld }
}

/** Een hele vector beoordelen, met zijn eigen context en doelnetwerk. */
export async function beoordeelVector(vector) {
  return beoordeelAutorisatie(vector.input, { ...(vector.context ?? {}), doelNetwerk: vector.network })
}

// Een commandoregel, zodat een vreemde de kruiscontrole in EEN regel kan narekenen in
// plaats van ons op ons woord te geloven. Dat is het hele punt van deze repo.
if (isMain(import.meta.url)) {
  const fs = await import('node:fs')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const map = path.join(fileURLToPath(new URL('..', import.meta.url)), 'vectors', 'kanon')
  await draaiMetIntegriteit(map, async () => {
    const bestanden = lijstVectoren(map)
    let eens = 0, oneens = 0, ongemeten = 0
    console.log('Cross-check against iamonuwa/kanon, EIP-3009 payment authorizations')
    console.log('Vectors pinned at commit 0d5a7461e996, Apache-2.0, redistributed unmodified.')
    console.log('This implementation was written against those vectors and against EIP-3009')
    console.log('and EIP-712, never against that project\'s source.')
    console.log('')
    for (const f of bestanden) {
      let v, u
      try {
        v = JSON.parse(fs.readFileSync(path.join(map, f), 'utf8'))
        if (!v || !v.input || !v.expected) throw new Error('the vector has no input or no expected outcome')
        u = await beoordeelVector(v)
      } catch (e) { throw new Error(f + ': ' + eersteRegel(e)) }
      if (u.ongemeten) { ongemeten++; console.log('  not measured  ' + v.id + '  ' + u.reden); continue }
      const zelfde = u.valid === v.expected.valid && u.reason_code === v.expected.reason_code
      if (zelfde) { eens++; console.log('  agree         ' + v.id.padEnd(42) + ' ' + u.reason_code) }
      else { oneens++; console.log('  DISAGREE      ' + v.id.padEnd(42) + ' ours ' + u.reason_code + ', theirs ' + v.expected.reason_code) }
    }
    console.log('')
    console.log('agree on ' + eens + ' of ' + bestanden.length + ', disagree ' + oneens + ', not measured ' + ongemeten)
    if (ongemeten) console.log('Install the optional ethers dependency to run the signature recovery.')
    return oneens > 0
  })
}
