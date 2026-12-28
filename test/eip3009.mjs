// Onze onafhankelijke verifieerder tegen de gepubliceerde vectoren van iamonuwa/kanon,
// plus eigen mutaties als tegencontrole.
//
// WAAROM DE MUTATIES ER OOK ZIJN. Instemmen met tien vectoren bewijst dat wij hetzelfde
// zeggen als hij, niet dat onze meter uberhaupt kan afkeuren. Een verifieerder die
// altijd VALID antwoordt is het met zijn baseline ook eens. Daarom wordt dezelfde
// baseline hier twaalf keer bewust stukgemaakt, en elke mutatie moet de redencode
// opleveren die bij dat gebrek hoort. Dat is dezelfde discipline als de
// twaalf-mutatie-benchmark die wij eerder op de INAM-bonnetjes gebruikten.
//
// WAAROM DE VOLGORDE VAN DE CONTROLES EEN VOORSPELLING WAS. De volgorde is vooraf
// afgeleid uit zijn eigen beschrijvingen bij de vectoren ("the plaintext mismatch is
// caught", "caught only after the signature verifies") en pas daarna gedraaid. Dat is
// het verschil tussen een voorspelling en een uitkomst die is bijgeschaafd tot hij
// groen werd, en dat verschil is het halve bewijs.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beoordeelVector, beoordeelAutorisatie, isKneedbaar, chainIdUitNetwerk, domeinUit, REDENEN } from '../src/eip3009-autorisatie.mjs'

const wortel = fileURLToPath(new URL('..', import.meta.url))
const VECTORMAP = path.join(wortel, 'vectors', 'kanon')

let groen = 0, rood = 0
const t = (naam, v) => { if (v) { groen++; console.log('  pass  ' + naam) } else { rood++; console.log('  FAIL  ' + naam) } }

const lees = (naam) => JSON.parse(fs.readFileSync(path.join(VECTORMAP, naam), 'utf8'))

console.log('EIP-3009 autorisaties, hun vectoren')
{
  const bestanden = fs.readdirSync(VECTORMAP).filter((f) => f.endsWith('.json')).sort()
  t('alle tien vectoren staan in de repo', bestanden.length === 10)

  let eens = 0, oneens = [], ongemeten = 0
  for (const f of bestanden) {
    const v = lees(f)
    const u = await beoordeelVector(v)
    if (u.ongemeten) { ongemeten++; continue }
    if (u.valid === v.expected.valid && u.reason_code === v.expected.reason_code) eens++
    else oneens.push(v.id + ' wij ' + u.reason_code + ' zij ' + v.expected.reason_code)
  }
  if (ongemeten) {
    // Zonder ethers kan de ondertekenaar niet hersteld worden. Dat is een gat in onze
    // meter en wordt als zodanig gemeld; het mag deze test niet stil laten slagen.
    t('ethers ontbreekt, dus de kruiscontrole is ONGEMETEN en niet geslaagd', ongemeten === 10)
    console.log('  (installeer ethers om de kruiscontrole echt te draaien)')
  } else {
    t('eens met alle tien, inclusief de redencode' + (oneens.length ? ': ' + oneens.join('; ') : ''), eens === 10)
  }
}

console.log('\nde tegencontrole: dezelfde baseline twaalf keer stukgemaakt')
{
  const basis = lees('valid-baseline-001.json')
  const ethersAanwezig = !(await beoordeelVector(basis)).ongemeten

  const kopie = () => JSON.parse(JSON.stringify(basis))
  const draai = async (muteer) => {
    const v = kopie()
    muteer(v)
    return beoordeelVector(v)
  }

  t('de ongewijzigde baseline is geldig', (await beoordeelVector(basis)).reason_code === (ethersAanwezig ? 'VALID' : null))

  const geval = async (naam, muteer, verwacht) => {
    const u = await draai(muteer)
    if (!ethersAanwezig && u.ongemeten) { console.log('  (overgeslagen, geen ethers) ' + naam); return }
    t(naam + ' geeft ' + verwacht, u.reason_code === verwacht && u.valid === false)
  }

  await geval('een ander doelnetwerk', (v) => { v.network = 'eip155:1' }, 'NETWORK_MISMATCH')
  // LET OP, deze mutatie moest worden gecorrigeerd en de reden is zelf leerzaam. Eerst
  // verlaagde ik het ONDERTEKENDE bedrag, en dat gaf SIGNER_MISMATCH in plaats van
  // AMOUNT_INSUFFICIENT: value zit onder de handtekening, dus dat verlagen maakt een
  // vervalsing en geen onderbetaling. Zijn eigen vector heeft een authentiek
  // ondertekend lager bedrag. De juiste mutatie is dus de GEVRAAGDE prijs verhogen,
  // want die staat buiten de handtekening. De tegencontrole vond deze fout in mijn
  // test, niet in de code.
  await geval('een gevraagde prijs boven het ondertekende bedrag', (v) => { v.input.accepted.amount = '20000' }, 'AMOUNT_INSUFFICIENT')
  await geval('een venster dat nog niet open is', (v) => { v.context.verification_time = 1 }, 'NOT_YET_VALID')
  await geval('een venster dat al dicht is', (v) => { v.context.verification_time = 9999999999 }, 'EXPIRED')
  await geval('een nonce die al verbruikt is', (v) => { v.context.seen_nonces = [v.input.payload.authorization.nonce] }, 'NONCE_REPLAY')
  await geval('een andere betaler in de autorisatie', (v) => { v.input.payload.authorization.from = '0x0000000000000000000000000000000000000001' }, 'SIGNER_MISMATCH')
  await geval('een andere ontvanger', (v) => { v.input.payload.authorization.to = '0x0000000000000000000000000000000000000002' }, 'SIGNER_MISMATCH')
  await geval('een ander token als verifyingContract', (v) => { v.input.accepted.asset = '0x0000000000000000000000000000000000000003' }, 'SIGNER_MISMATCH')
  await geval('een andere domeinnaam', (v) => { v.input.accepted.extra.name = 'NietUSDC' }, 'SIGNER_MISMATCH')
  await geval('een andere domeinversie', (v) => { v.input.accepted.extra.version = '9' }, 'SIGNER_MISMATCH')
  await geval('een omgezet laatste byte van de handtekening', (v) => {
    const s = v.input.payload.signature
    v.input.payload.signature = s.slice(0, -2) + (s.slice(-2) === '1c' ? '1b' : '1c')
  }, 'SIGNER_MISMATCH')
  await geval('een nonce die niet bij de handtekening hoort', (v) => {
    v.input.payload.authorization.nonce = '0x' + '11'.repeat(32)
  }, 'SIGNER_MISMATCH')

  // DEZE CONTROLE IS MEEVERANDERD MET DE CODE, en dat hoort zo. Eerst stond hier dat
  // een bedrag BOVEN het gevraagde geldig blijft. Sinds twee referentie-implementaties
  // bleken gelijkheid te eisen (go eip3009.go:65, python facilitator.py:235) is exact
  // het standaardbeleid, en moet juist AFKEUREN de verwachting zijn. De oorspronkelijke
  // bedoeling, een omgekeerde vergelijking vangen, staat nu onder het at-least-beleid.
  if (ethersAanwezig) {
    const u = await draai((v) => { v.input.accepted.amount = '1' })
    t('een bedrag boven het gevraagde wordt standaard afgekeurd, zoals go en python doen',
      u.valid === false && u.reason_code === 'AMOUNT_INSUFFICIENT')
  }
}

console.log('')
console.log('de twee keuzes die geen enkele vector dekt')
{
  const basis = lees('valid-baseline-001.json')
  const erIsEthers = !(await beoordeelVector(basis)).ongemeten
  const kopie = () => JSON.parse(JSON.stringify(basis))
  const run = async (muteer, ctx = {}) => {
    const v = kopie(); muteer(v)
    return beoordeelAutorisatie(v.input, { ...(v.context ?? {}), doelNetwerk: v.network, ...ctx })
  }
  if (!erIsEthers) {
    console.log('  (overgeslagen, geen ethers)')
  } else {
    const teVeel = await run((v) => { v.input.accepted.amount = '9999' })
    t('standaard wijst TE VEEL betalen af, zoals go en python doen',
      teVeel.valid === false && teVeel.reason_code === 'AMOUNT_INSUFFICIENT')
    t('en de uitslag noemt het gebruikte beleid, want dit is een keuze en geen natuurwet',
      teVeel.amountPolicy === 'exact')
    const soepel = await run((v) => { v.input.accepted.amount = '9999' }, { amountPolicy: 'at-least' })
    t('met at-least is te veel betalen juist geldig', soepel.valid === true && soepel.amountPolicy === 'at-least')
    const teWeinig = await run((v) => { v.input.accepted.amount = '20000' }, { amountPolicy: 'at-least' })
    t('maar te WEINIG blijft ook met at-least afgewezen', teWeinig.reason_code === 'AMOUNT_INSUFFICIENT')
    t('een bedrag dat precies klopt is onder beide beleiden geldig', (await run(() => {})).valid === true)
    const nonce = basis.input.payload.authorization.nonce
    const ander = '0x000000000000000000000000000000000000dEaD'
    t('dezelfde nonce verbruikt door een ANDER adres blokkeert ons niet, net als op de keten',
      (await run(() => {}, { seen_nonces: { [ander]: [nonce] } })).valid === true)
    t('dezelfde nonce verbruikt door DEZE betaler blokkeert wel',
      (await run(() => {}, { seen_nonces: { [basis.input.payload.authorization.from]: [nonce] } })).reason_code === 'NONCE_REPLAY')
    t('een platte lijst telt als de nonces van deze betaler, zoals hun eigen vector hem gebruikt',
      (await run(() => {}, { seen_nonces: [nonce] })).reason_code === 'NONCE_REPLAY')
    t('adressen worden niet op hoofdletters vergeleken',
      (await run(() => {}, { seen_nonces: { [ander.toUpperCase()]: [nonce] } })).valid === true)
    t('een lege boekhouding blokkeert niets', (await run(() => {}, { seen_nonces: {} })).valid === true)
  }
}

console.log('\nde losse stukken')
{
  t('eip155:84532 wordt 84532', chainIdUitNetwerk('eip155:84532') === 84532)
  t('een onbekende netwerkvorm geeft null in plaats van een gok', chainIdUitNetwerk('solana:mainnet') === null)
  t('een lege waarde geeft null', chainIdUitNetwerk(undefined) === null)

  // De grens van de kneedbaarheid, op de halve groepsorde zelf en een stap erboven.
  const halve = '7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0'
  const eenHoger = '7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a1'
  const r = '11'.repeat(32)
  t('precies de halve orde is nog NIET kneedbaar', isKneedbaar('0x' + r + halve + '1b') === false)
  t('een stap erboven is kneedbaar', isKneedbaar('0x' + r + eenHoger + '1b') === true)
  t('een te korte handtekening valt niet om', isKneedbaar('0x1234') === false)

  const d = domeinUit({ extra: { name: 'USDC', version: '2' }, network: 'eip155:84532', asset: '0xabc' })
  t('het domein komt uit accepted, niet uit de autorisatie',
    d.name === 'USDC' && d.version === '2' && d.chainId === 84532 && d.verifyingContract === '0xabc')

  t('de acht redencodes staan vast en in de vorm die zijn schema gebruikt',
    REDENEN.length === 8 && REDENEN[0] === 'VALID' && REDENEN.includes('SIG_MALLEABLE'))

  const leeg = await beoordeelAutorisatie({ accepted: { network: 'eip155:1' }, payload: {} }, { doelNetwerk: 'eip155:2' })
  t('een lege betaling valt niet om maar geeft een redencode', leeg.reason_code === 'NETWORK_MISMATCH')
}

// WIE HEEFT CODE. Aangewezen door robertolocatelli81-dev op x402#3925 en juist: USDC kiest de controle naar de code
// van de betaler. Zonder code ecrecover (en dan weigert het een hoge s), met code ERC-1271. Een slimme portemonnee
// of een gewoon adres met een EIP-7702-delegatie hoort dus niet afgekeurd te worden om de vorm van zijn handtekening,
// en kan zonder ketenaanroep ook niet VALID worden: dan is de uitslag ONGEMETEN.
console.log('\nde scope van de betaler: wie heeft code')
{
  const basis = lees('valid-baseline-001.json')
  const hoog = lees('sig-malleable-high-s-001.json')
  const draai = (v, extra) => beoordeelAutorisatie(v.input, { ...(v.context ?? {}), doelNetwerk: v.network, ...extra })
  const kopie = (v) => JSON.parse(JSON.stringify(v))
  const ethersAanwezig = !(await beoordeelVector(basis)).ongemeten

  const onbekend = await draai(hoog, {})
  t('zonder opgave gedraagt hij zich als voorheen en zegt dat de scope onbekend is', onbekend.reason_code === 'SIG_MALLEABLE' && onbekend.payerScope === 'unknown')

  const zonderCode = await draai(hoog, { payerHasCode: false })
  t('een betaler zonder code met een hoge s wordt afgekeurd', zonderCode.reason_code === 'SIG_MALLEABLE' && zonderCode.payerScope === 'no-code')

  const metCode = await draai(hoog, { payerHasCode: true })
  t('een betaler met code wordt niet afgekeurd om de vorm van de handtekening', metCode.reason_code !== 'SIG_MALLEABLE')
  t('en komt nooit als geldig terug, want de handtekening is niet gecontroleerd', metCode.valid === false && metCode.ongemeten === true && metCode.payerScope === 'code')

  const schoon = await draai(basis, { payerHasCode: true })
  t('ook een verder volledig geldige betaling van een betaler met code is ONGEMETEN en niet VALID', schoon.valid === false && schoon.ongemeten === true && schoon.reason_code === null)

  const verlopen = kopie(basis)
  verlopen.context = { ...(verlopen.context ?? {}), verification_time: 9999999999 }
  const u1 = await draai(verlopen, { payerHasCode: true })
  t('de andere regels gelden gewoon voor een betaler met code: een verlopen venster', u1.reason_code === 'EXPIRED' && u1.valid === false)

  const duur = kopie(basis)
  duur.input.accepted.amount = '20000'
  const u2 = await draai(duur, { payerHasCode: true })
  t('en een bedrag dat niet klopt', u2.reason_code === 'AMOUNT_INSUFFICIENT' && u2.valid === false)

  const herhaald = kopie(basis)
  herhaald.context = { ...(herhaald.context ?? {}), seen_nonces: [herhaald.input.payload.authorization.nonce] }
  const u3 = await draai(herhaald, { payerHasCode: true })
  t('en een nonce die al is gebruikt', u3.reason_code === 'NONCE_REPLAY' && u3.valid === false)

  if (ethersAanwezig) {
    const gewijzigd = kopie(basis)
    gewijzigd.input.payload.authorization.to = '0x0000000000000000000000000000000000000002'
    const u4 = await draai(gewijzigd, { payerHasCode: true })
    t('een betaler met code wordt niet op herstellen beoordeeld, dus een andere ontvanger geeft hier geen SIGNER_MISMATCH', u4.reason_code !== 'SIGNER_MISMATCH')
    const u5 = await draai(gewijzigd, { payerHasCode: false })
    t('terwijl dezelfde wijziging voor een betaler zonder code wel SIGNER_MISMATCH geeft', u5.reason_code === 'SIGNER_MISMATCH')
  }
}

console.log('\nERC-6492: de omhulling gaat via het deployment-pad of nergens (x402#3925)')
{
  const { leesErc6492, beoordeelAutorisatie } = await import('../src/eip3009-autorisatie.mjs')
  const basis = JSON.parse(fs.readFileSync(new URL('../vectors/kanon/valid-baseline-001.json', import.meta.url), 'utf8'))
  const MAGIC = '6492649264926492649264926492649264926492649264926492649264926492'
  const w = (hex) => hex.replace(/^0x/, '').padStart(64, '0')
  const pad = (h) => h + '0'.repeat((64 - (h.length % 64)) % 64)
  const wikkel = (inner, factory, calldata) => {
    const i = inner.replace(/^0x/, ''), c = calldata.replace(/^0x/, '')
    return '0x' + w(factory) + w('60') + w((0x60 + 32 + pad(c).length / 2).toString(16)) + w((c.length / 2).toString(16)) + pad(c) + w((i.length / 2).toString(16)) + pad(i) + MAGIC
  }
  const FACTORY = '0x0000000000000000000000000000000000001234'
  const inner = basis.input.payload.signature
  const geef = async (sig, extra = {}) => { const input = structuredClone(basis.input); input.payload.signature = sig; return beoordeelAutorisatie(input, { ...basis.context, payerHasCode: false, ...extra }) }
  t('een kale handtekening is geen omhulling', leesErc6492(inner) === null)
  t('nul-factory en lege calldata: geen pad, afgewezen', (await geef(wikkel(inner, '0', ''))).reason_code === 'invalid_exact_evm_payload_undeployed_smart_wallet')
  t('echte factory maar lege calldata: geen pad, afgewezen', (await geef(wikkel(inner, FACTORY, ''))).reason_code === 'invalid_exact_evm_payload_undeployed_smart_wallet')
  t('nul-factory met calldata: geen pad, afgewezen', (await geef(wikkel(inner, '0', '0xdeadbeef'))).reason_code === 'invalid_exact_evm_payload_undeployed_smart_wallet')
  t('volledige omhulling, factory niet op de lijst: afgewezen', (await geef(wikkel(inner, FACTORY, '0xdeadbeef'))).reason_code === 'ERC6492_FACTORY_NOT_ALLOWED')
  const toegestaan = await geef(wikkel(inner, FACTORY, '0xdeadbeef'), { erc6492Factories: [FACTORY.toUpperCase().replace('0X', '0x')] })
  t('volledige omhulling, factory op de lijst: niet te beoordelen zonder simulatie, geen afwijzing', toegestaan.ongemeten === true && toegestaan.valid === false && toegestaan.reason_code === null)
  {
    const wikkelToegestaan = wikkel(inner, FACTORY, '0xdeadbeef')
    const lijst = { erc6492Factories: [FACTORY] }
    const verlopen = await geef(wikkelToegestaan, { ...lijst, verification_time: 9999999999 })
    t('toegestane factory, maar het venster is verlopen: nog steeds EXPIRED, niet "niet te beoordelen"', verlopen.reason_code === 'EXPIRED')
    const input = structuredClone(basis.input); input.payload.signature = wikkelToegestaan; input.payload.authorization.value = '1'
    const bedrag = await beoordeelAutorisatie(input, { ...basis.context, payerHasCode: false, ...lijst })
    t('toegestane factory, maar het bedrag klopt niet: nog steeds AMOUNT_INSUFFICIENT', bedrag.reason_code === 'AMOUNT_INSUFFICIENT')
    t('een lijst die geen lijst is wordt behandeld als een lege lijst', (await geef(wikkelToegestaan, { erc6492Factories: FACTORY })).reason_code === 'ERC6492_FACTORY_NOT_ALLOWED')
  }
  t('een omhulling die niet te lezen is: geen pad, afgewezen met de code uit de tekst (72608ea1)', (await geef('0x' + 'ab'.repeat(40) + MAGIC)).reason_code === 'invalid_exact_evm_payload_malformed_erc6492_wrapper')
  t('een betaler MET code: de omhulling-regel geldt niet, de ERC-1271-weg blijft', (await geef(wikkel(inner, '0', ''), { payerHasCode: true })).reason_code !== 'invalid_exact_evm_payload_undeployed_smart_wallet' && (await geef(wikkel(inner, '0', ''), { payerHasCode: true })).reason_code !== 'ERC6492_WRAPPER_UNREADABLE')
  t('de kale handtekening blijft geldig', (await geef(inner)).valid === true)
  for (const f of fs.readdirSync(new URL('../vectors/kanon-voorstel/', import.meta.url)).filter((x) => x.includes('erc6492'))) {
    const v = JSON.parse(fs.readFileSync(new URL('../vectors/kanon-voorstel/' + f, import.meta.url), 'utf8'))
    const u = await beoordeelAutorisatie(v.input, v.context)
    t('het voorstel-vector ' + f + ' wordt zo beoordeeld als ze zegt', u.valid === v.expected.valid && u.reason_code === v.expected.reason_code)
  }
}

// WAT NIET TE LEZEN IS MAG NOOIT VALID WORDEN, en de ontvanger hoort te kloppen. Alle gevallen hieronder gaven eerder
// VALID terwijl de tien vectoren groen bleven. De ondertekende autorisatie blijft heel: alleen de eis-kant, de context
// of de VORM van de handtekening verandert, dus er is geen sleutel nodig.
console.log('\nontvanger, leesbaarheid, tijdgrenzen en handtekeningvorm')
{
  const basis = lees('valid-baseline-001.json')
  const ethersAanwezig = !(await beoordeelVector(basis)).ongemeten
  const draai = async (muteer, extra = {}) => {
    const v = JSON.parse(JSON.stringify(basis))
    muteer(v)
    // Een gegooide fout is een uitslag die niet mag: zij telt als rood en de rest van de gevallen draait door.
    try { return await beoordeelAutorisatie(v.input, { ...(v.context ?? {}), doelNetwerk: v.network, ...extra }) }
    catch (e) { return { reason_code: 'GEGOOID ' + e.constructor.name } }
  }
  const niets = () => {}
  const afgekeurd = async (naam, code, muteer, extra) => {
    const u = await draai(muteer, extra)
    t(naam + ' geeft ' + code, u.valid === false && u.reason_code === code)
  }
  const nietGemeten = async (naam, muteer, extra) => {
    const u = await draai(muteer, extra)
    t(naam + ' is niet te beoordelen, nooit VALID', u.valid === false && u.ongemeten === true && u.reason_code === null)
  }

  if (!ethersAanwezig) console.log('  (ontvanger, bedrag en handtekeningvorm overgeslagen, geen ethers)')
  else {
    await afgekeurd('een eis met een andere ontvanger', 'invalid_exact_evm_payload_recipient_mismatch',
      (v) => { v.input.accepted.payTo = '0x000000000000000000000000000000000000dEaD' })
    t('dezelfde ontvanger in kleine letters blijft geldig',
      (await draai((v) => { v.input.accepted.payTo = v.input.accepted.payTo.toLowerCase() })).reason_code === 'VALID')
    await afgekeurd('een eis zonder payTo', 'invalid_payment_requirements', (v) => { delete v.input.accepted.payTo })
    for (const beleid of ['exact', 'at-least']) {
      for (const bedrag of [undefined, null, '', ' 10000', '-5', '0x1', '1e4', '10000.0', 'veel', -1, 0.5]) {
        await afgekeurd('gevraagd bedrag ' + JSON.stringify(bedrag) + ' (' + beleid + ')', 'invalid_payment_requirements',
          (v) => { v.input.accepted.amount = bedrag }, { amountPolicy: beleid })
      }
    }
    await afgekeurd('een eis in v1-vorm (alleen maxAmountRequired)', 'invalid_payment_requirements',
      (v) => { v.input.accepted.maxAmountRequired = v.input.accepted.amount; delete v.input.accepted.amount }, { amountPolicy: 'at-least' })
    await afgekeurd('een waarde in hex onder een verder geldige handtekening', 'invalid_payload',
      (v) => { v.input.payload.authorization.value = '0x' + BigInt(v.input.payload.authorization.value).toString(16) })

    const sig = basis.input.payload.signature
    const v27 = sig.slice(-2).toLowerCase() === '1b'
    await afgekeurd('v als 0 of 1 in plaats van 27 of 28', 'invalid_exact_evm_payload_signature',
      (v) => { v.input.payload.signature = sig.slice(0, -2) + (v27 ? '00' : '01') })
    const s = BigInt('0x' + sig.slice(66, 130)) | (v27 ? 0n : 1n << 255n)
    await afgekeurd('de compacte vorm van 64 bytes (EIP-2098)', 'invalid_exact_evm_payload_signature',
      (v) => { v.input.payload.signature = sig.slice(0, 66) + s.toString(16).padStart(64, '0') })
  }

  const na = Number(basis.input.payload.authorization.validAfter)
  const voor = Number(basis.input.payload.authorization.validBefore)
  await afgekeurd('precies op validBefore', 'EXPIRED', niets, { verification_time: voor })
  await afgekeurd('precies op validAfter', 'NOT_YET_VALID', niets, { verification_time: na })
  if (ethersAanwezig) {
    t('een seconde binnen beide grenzen is geldig', (await draai(niets, { verification_time: voor - 1 })).valid === true
      && (await draai(niets, { verification_time: na + 1 })).valid === true)
  }
  await afgekeurd('een autorisatie zonder validBefore', 'invalid_payload', (v) => { delete v.input.payload.authorization.validBefore })
  for (const [vorm, tijd] of [['als ISO-tekst', '2030-01-01T00:00:00Z'], ['als lege tekst', ''], ['als NaN', NaN], ['als object', {}]]) {
    await nietGemeten('verification_time ' + vorm, niets, { verification_time: tijd })
  }
  await afgekeurd('een ontvanger die geen adres is, bij een betaler met code', 'invalid_payload',
    (v) => { v.input.payload.authorization.to = 'niemand' }, { payerHasCode: true })

  const nonce = basis.input.payload.authorization.nonce
  const betaler = basis.input.payload.authorization.from
  for (const [vorm, bron] of [['een Set', new Set([nonce])], ['een Map', new Map([[betaler, [nonce]]])],
    ['een object met een Set', { [betaler.toLowerCase()]: new Set([nonce]) }], ['een lijst zonder 0x', [nonce.slice(2)]]]) {
    await afgekeurd('een verbruikte nonce in ' + vorm, 'NONCE_REPLAY', niets, { seen_nonces: bron })
  }
  for (const [vorm, bron] of [['een tekst', nonce], ['een eigen klasse', new (class Opslag {})()], ['een lijst met een getal', [1]], ['een object met een tekst als waarde', { [betaler]: nonce }],
    ['een object met een getal als waarde', { [betaler]: 5 }]]) {
    await nietGemeten('seen_nonces als ' + vorm, niets, { seen_nonces: bron })
  }
}

// De tweede ronde, na een lezer die alleen zocht naar "nog steeds VALID" of "valt om".
console.log('\ndeze eis, onleesbare boekhouding en invoer die niet mag laten omvallen')
{
  const basis = lees('valid-baseline-001.json')
  const ethersAanwezig = !(await beoordeelVector(basis)).ongemeten
  const eis = basis.input.accepted
  const auth = basis.input.payload.authorization
  const draai = async (muteer, extra = {}) => {
    const v = JSON.parse(JSON.stringify(basis))
    muteer(v)
    try { return await beoordeelAutorisatie(v.input, { ...(v.context ?? {}), doelNetwerk: v.network, ...extra }) }
    catch (e) { return { reason_code: 'GEGOOID ' + e.constructor.name } }
  }
  const niets = () => {}
  const afgekeurd = async (naam, code, muteer, extra) => {
    const u = await draai(muteer, extra)
    t(naam + ' geeft ' + code, u.valid === false && u.reason_code === code)
  }

  // De eis van de verkoper zelf, naast de kopie die de klant meestuurt.
  const eigen = { ...eis, payTo: '0x000000000000000000000000000000000000dEaD' }
  await afgekeurd('een eigen eis met een andere ontvanger dan de klant beweert', 'invalid_exact_evm_payload_recipient_mismatch', niets, { requirements: eigen })
  await afgekeurd('een eigen eis die leeg terugkwam (niet gevonden)', 'invalid_payment_requirements', niets, { requirements: undefined })
  await afgekeurd('een eigen eis op een ander netwerk dan de betaling noemt', 'NETWORK_MISMATCH', niets, { requirements: { ...eis, network: 'eip155:1' }, doelNetwerk: 'eip155:1' })
  if (ethersAanwezig) {
    const met = await draai(niets, { requirements: eis }), zonder = await draai(niets)
    t('een passende eigen eis is geldig en de uitslag zegt wiens eis het was', met.reason_code === 'VALID' && met.requirementsFrom === 'caller' && zonder.requirementsFrom === 'payment')
    t('de eigen eis wint: wat de klant als bedrag meestuurt telt niet', (await draai((v) => { v.input.accepted.amount = '1' }, { requirements: eis })).reason_code === 'VALID')
  }

  for (const [vorm, bron] of [['nonce als sleutel', { [auth.nonce]: true }], ['Map van nonce naar tijd', new Map([[auth.nonce, 1]])],
    ['lijst van "betaler:nonce"', [auth.from + ':' + auth.nonce]], ['sleutel met netwerk ervoor', { ['eip155:84532:' + auth.from]: [auth.nonce] }]]) {
    const u = await draai(niets, { seen_nonces: bron })
    t('verbruikte nonces als ' + vorm + ' is niet te beoordelen, nooit VALID', u.valid === false && u.ongemeten === true)
  }

  for (const [naam, muteer, extra] of [['netwerk "base" in plaats van eip155', (v) => { v.input.accepted.network = 'base' }, { doelNetwerk: 'base' }],
    ['geen asset', (v) => { delete v.input.accepted.asset }], ['geen extra.name', (v) => { delete v.input.accepted.extra.name }],
    ['geen extra.version', (v) => { delete v.input.accepted.extra.version }]]) {
    await afgekeurd('een eis met ' + naam, 'invalid_payment_requirements', muteer, extra)
  }

  await afgekeurd('een handtekening die geen hex is', 'invalid_exact_evm_payload_signature', (v) => { v.input.payload.signature = '0x' + 'zz'.repeat(65) })
  await afgekeurd('een handtekening die een object is', 'invalid_exact_evm_payload_signature', (v) => { v.input.payload.signature = { toString: 1, valueOf: 1 } })
  await afgekeurd('een netwerk dat een object is', 'NETWORK_MISMATCH', (v) => { v.input.accepted.network = { toString: 1, valueOf: 1 } })
  await afgekeurd('een betaler die een object is (betaler met code)', 'invalid_payload', (v) => { v.input.payload.authorization.from = { toString: 1, valueOf: 1 } }, { payerHasCode: true })
  await afgekeurd('een nonce die een object is (betaler met code)', 'invalid_payload', (v) => { v.input.payload.authorization.nonce = { toString: 1, valueOf: 1 } }, { payerHasCode: true })
  await afgekeurd('een waarde groter dan een uint256', 'invalid_payload', (v) => { v.input.payload.authorization.value = (1n << 256n).toString() }, { payerHasCode: true })
  const begin = Date.now()
  await afgekeurd('een validBefore van tien miljoen cijfers', 'invalid_payload', (v) => { v.input.payload.authorization.validBefore = '9'.repeat(10_000_000) })
  t('en dat kost geen tientallen seconden', Date.now() - begin < 5000)

  await afgekeurd('het schema upto', 'invalid_scheme', (v) => { v.input.accepted.scheme = 'upto' }, { payerHasCode: true })
  await afgekeurd('de methode permit2', 'invalid_payment_requirements', (v) => { v.input.accepted.extra.assetTransferMethod = 'permit2' }, { payerHasCode: true })
}

console.log('\neip3009: ' + groen + ' pass, ' + rood + ' fail')
process.exitCode = rood === 0 ? 0 : 1
