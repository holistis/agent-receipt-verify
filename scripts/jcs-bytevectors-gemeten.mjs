// Meet de functie onder velddigest (sorteerStabiel gevolgd door JSON.stringify) tegen jcs-byte-vectors/cases.json, de bytes die
// agent-evidence-vectors (probityai) voor canonieke JSON vastlegt. Alleen hun GEGEVENS worden gelezen, hun code draait niet.
// Gebruik: node scripts/jcs-bytevectors-gemeten.mjs <pad naar cases.json>
// Uitgang: 0 alle bytegevallen gelijk, 1 minstens een bytegeval verschilt, 2 niets (of niet het verwachte formaat) gemeten.
// De weigerlijst is informatie, geen fout: velddigest krijgt een al ingelezen object, dus wat een tekstlaag moet weigeren
// (dubbele namen, losse surrogaten, getallen buiten bereik) is hier niet meer te zien. Zie vectors/attempt-identity/README.md.
import fs from 'node:fs'
import { sorteerStabiel } from '../src/attempt-identity.mjs'

const pad = process.argv[2]
let c
try {
  c = JSON.parse(fs.readFileSync(pad, 'utf8'))
} catch (e) {
  console.error('niet te lezen: ' + (pad || '(geen pad)') + ' (' + String(e.message).slice(0, 80) + ')')
  process.exit(2)
}
if (!c || c.format !== 'jcs-byte-vectors/v1') {
  console.error('onverwacht formaat, verwacht jcs-byte-vectors/v1')
  process.exit(2)
}

const lijst = (naam) => (Array.isArray(c[naam]) ? c[naam] : [])
const onze = (input) => Buffer.from(JSON.stringify(sorteerStabiel(JSON.parse(input))), 'utf8').toString('hex')

const bytegevallen = [
  ...lijst('canonicalCases'),
  ...lijst('noncharacterCases').filter((k) => k.canonicalHex),
  ...lijst('driftCases').filter((k) => k.canonicalHex),
].filter((k) => typeof k.input === 'string')

let gelijk = 0
const verschillen = []
for (const k of bytegevallen) {
  let hex = null
  try {
    hex = onze(k.input)
  } catch {
    hex = null
  }
  if (hex === k.canonicalHex) gelijk++
  else verschillen.push(k.id)
}

let parserWeigert = 0
let nietGeweigerd = 0
let overgeslagen = 0
const nietGeweigerdIds = []
for (const k of [...lijst('rejectCases'), ...lijst('refusalCases')]) {
  if (typeof k.input !== 'string') {
    overgeslagen++
    continue
  }
  try {
    onze(k.input)
    nietGeweigerd++
    nietGeweigerdIds.push(k.id)
  } catch {
    parserWeigert++
  }
}

console.log(`bytes: ${gelijk} van ${bytegevallen.length} gelijk`)
if (verschillen.length) console.log('verschillen: ' + verschillen.join(', '))
console.log(`weigeren: geweigerd door de parser: ${parserWeigert}, niet geweigerd door ons: ${nietGeweigerd}, overgeslagen (geen tekstinvoer): ${overgeslagen}`)
if (nietGeweigerdIds.length) console.log('niet geweigerd: ' + nietGeweigerdIds.join(', '))
process.exit(bytegevallen.length === 0 ? 2 : verschillen.length ? 1 : 0)
