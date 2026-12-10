// De 4 nieuwe paren in vectors/attempt-identity-parse-boundary: raw-text known-answer-vectoren
// voor het parse-grens-gat dat zambodotdev noemde in x402-foundation/wg-identity#61 (9 dec 2026):
// de 73 bestaande vectoren in vectors/attempt-identity/ bevatten al-geparseerde objecten, dus
// een botsing die zich pas in de RUWE bytes voordoet (duplicate-name, lone-surrogate, out-of-
// range-number) kan daar nooit getoond worden. Duplicate-name had al een known-answer-vector
// (known-answer-body-duplicate-keys-hashed-as-bytes in vectors/attempt-identity/); deze map
// voegt lone-surrogate, getal-overflow en twee grote-gehele-getal-paren toe.
//
// Elke waarde is twee keer, onafhankelijk, berekend: eenmaal via dit repository se eigen
// canonicalizer (src/canonical-request.mjs, hergebruikt via interop/run-interop.mjs se
// nodeBerekening) en eenmaal echt met de Python-tegenlezer (npm run interop-parse-boundary,
// interop/python/verify_known_answers.py). Die tegenlezer kreeg op 10 dec 2026 drie
// reparaties: twee crashes (lone surrogate, Infinity/NaN) en een vervangen getallen-
// serialisator die nu echt ECMA-262 Number::toString implementeert (eerst zelf tegen 370
// systematisch gegenereerde getallen geverifieerd tegen echte JavaScript, zie de README).
// Dit testbestand zelf heeft geen Python nodig: het bevriest de 8 bestanden en geeft de
// beoordelaar bewust foute uitvoer om te zien of hij dat ook echt opmerkt, naar hetzelfde
// patroon als attempt-identity-extra.mjs.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beoordeel, leesVectoren, nodeBerekening, tweeling } from '../interop/run-interop.mjs'

const wortel = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const MAP = path.join(wortel, 'vectors', 'attempt-identity-parse-boundary')
const BEVROREN = {
  'known-answer-body-integer-precision-loss-rounds-silently-wrong.json': 'fc6f090ee409233044cd12d9bafba465227ff7687880e5ded587699e7330816e',
  'known-answer-body-integer-precision-loss-rounds-silently.json': '890a670f41c5c9e83ac8db611ece2c801e352cb2484fc7216cc6371b402a844a',
  'known-answer-body-large-integer-reformats-as-shortest-roundtrip-wrong.json': '7ee722988aa3adfb391a21383a09ad5009719ceba6ee831a53de4a3097a44819',
  'known-answer-body-large-integer-reformats-as-shortest-roundtrip.json': '797b40c0ff6fcc3575ef6eb2e80d3ba72299548f9f9a2447ab6fe9091ab7dbc5',
  'known-answer-body-lone-surrogate-escaped-safely-wrong.json': '4481ff5d056461c8a043ebc233169a75fe23acf73d20fccc8b1134c746562a59',
  'known-answer-body-lone-surrogate-escaped-safely.json': '6bf46520a3ca0e7ed6da3285f9174d055d76e064fb847638601825dd7cd6623f',
  'known-answer-body-number-overflow-serializes-as-null-wrong.json': '6b04c92e203afced03f24eb0295bae5349ea3190640ed502bfc74bcc51aa2d89',
  'known-answer-body-number-overflow-serializes-as-null.json': '0ce59c70a3000c20bc58a0d0e793faaaaa820110c01b21eeb5dd035163a24954',
}

let goed = 0
let fout = 0
const t = (naam, ok, extra = '') => {
  if (ok) { goed++; console.log('  pass  ' + naam) } else { fout++; console.log('  FAIL  ' + naam + (extra ? '  <- ' + extra : '')) }
}
const sha = (tekst) => crypto.createHash('sha256').update(tekst.replace(/\r\n/g, '\n')).digest('hex')

console.log('het parse-grens-paar is bevroren')
const namen = fs.readdirSync(MAP).filter((f) => /^known-answer-.*\.json$/.test(f)).sort()
t('de map heeft precies de 8 opgesomde bestanden', JSON.stringify(namen) === JSON.stringify(Object.keys(BEVROREN).sort()), namen.length + ' files')
for (const [naam, verwacht] of Object.entries(BEVROREN)) {
  const p = path.join(MAP, naam)
  if (!fs.existsSync(p)) { t(naam + ': exists', false, 'missing'); continue }
  const echt = sha(fs.readFileSync(p, 'utf8'))
  t(naam + ': unchanged', echt === verwacht, echt.slice(0, 12) + ' against ' + verwacht.slice(0, 12))
}
t('CONTROL: een kopie met een extra spatie heeft een andere hash', sha(fs.readFileSync(path.join(MAP, namen[0]), 'utf8') + ' ') !== BEVROREN[namen[0]])

console.log('')
console.log('de set heeft de vorm die de beoordelaar nodig heeft')
const vectoren = leesVectoren(MAP)
const rechts = [...vectoren].filter(([, { vec }]) => vec.expected.outcome === 'PASS')
t('4 goede en 4 foute bestanden', rechts.length === 4 && vectoren.size === 8)
t('elk fout bestand heeft zijn goede tweeling', [...vectoren.keys()].every((n) => vectoren.has(tweeling(n))))
const node = new Map([...vectoren].map(([n, { vec }]) => [n, nodeBerekening(vec)]))
const alsPython = (f) => new Map([...node].map(([n, v]) => [n, f(n, v).map((x) => ({ ...x, reading: 'test reading' }))]))
const oordeel = (python) => beoordeel({ vectoren, berekeningen: { node, python }, kopieen: null, verwacht: 8 })
const tel = (u, regel) => u.fouten.filter((f) => f.rule === regel).length

console.log('')
console.log('twee onafhankelijke implementaties komen overeen op de echte waarden')
t('twee correcte implementaties: geen schending', oordeel(alsPython((n, v) => v)).fouten.length === 0)

console.log('')
console.log('elk paar vangt precies de fout waarvoor het bestaat')
const FOUTEN = {
  'body-lone-surrogate-escaped-safely': 'a body hashed in arrival key order instead of sorted',
  'body-number-overflow-serializes-as-null': 'a body hashed with the literal overflowing numeral instead of the null it collapses to',
  'body-integer-precision-loss-rounds-silently': 'a body hashed with the literal out-of-range digits instead of the rounded double',
  'body-large-integer-reformats-as-shortest-roundtrip': 'a body hashed with the literal written digits instead of the shortest round-trip form',
}
for (const [naam, uitleg] of Object.entries(FOUTEN)) {
  const rechtsNaam = `known-answer-${naam}.json`
  const verkeerdNaam = `known-answer-${naam}-wrong.json`
  const foutWaarde = vectoren.get(verkeerdNaam).vec.input.known_answers[0].observed.body_sha256
  const u = oordeel(alsPython((n, v) => (n === rechtsNaam || n === verkeerdNaam ? v.map((x) => ({ ...x, computed: foutWaarde })) : v)))
  t(`${uitleg}: R3 fires on the right file`, u.fouten.some((f) => f.rule === 'R3' && f.file === rechtsNaam))
  t(`${uitleg}: the two implementations disagree (R2)`, tel(u, 'R2') >= 1)
}
{
  const u = oordeel(alsPython((n, v) => v.map((x) => ({ ...x, computed: 'constant' }))))
  t('een constante implementatie faalt R3 op alle 4 goede en R4 op alle 4 foute bestanden', tel(u, 'R3') === 4 && tel(u, 'R4') === 4, `R3=${tel(u, 'R3')} R4=${tel(u, 'R4')}`)
}

console.log('')
console.log('attempt-identity-parse-boundary: ' + goed + ' pass, ' + fout + ' fail')
process.exitCode = fout === 0 ? 0 : 1
