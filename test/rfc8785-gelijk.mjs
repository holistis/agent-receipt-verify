// Toets dat de serialisatie van de checker gelijk is aan RFC 8785, gemeten tegen een aparte implementatie.
//
// De checker schrijft wat hij hasht met een eigen, simpele functie (sleutels als tekst gesorteerd, geen witruimte: compacteTekst)
// en schrijft bodies met een eigen canonicalizer (jcs). De README van de vectoren zegt dat de hashes in
// deze vectoren over de RFC 8785-vorm gaan. Deze toets maakt dat blijvend waar in plaats van eenmalig gemeten: hij vergelijkt
// elk opgeslagen object, en een lijst randgevallen, met het pakket canonicalize (een aparte RFC 8785-implementatie, devDependency).
//
// Een verschil was bekend en is hersteld: JavaScript somt eigenschapsnamen die op een geheel getal lijken ("9", "10") in een
// object in getalvolgorde op, RFC 8785 sorteert ze als tekst. De oude functie bouwde een nieuw object en volgde daardoor de
// volgorde van JavaScript. compacteTekst bouwt de tekst zelf op en sorteert de namen als tekst; de toetsen onderaan leggen vast
// dat "10" nu voor "9" komt, ook genest, en dat een terugval naar de objectvolgorde de toets laat zakken.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import canonicalize from 'canonicalize'
import { compacteTekst, velddigest } from '../src/attempt-identity.mjs'
import { jcs } from '../src/canonical-request.mjs'

const hier = path.dirname(fileURLToPath(import.meta.url))
const vectorMap = path.join(hier, '..', 'vectors', 'attempt-identity')

let goed = 0
let fout = 0
const t = (naam, ok, extra = '') => {
  if (ok) {
    goed++
  } else {
    fout++
    console.log('  ROOD   ' + naam + (extra ? '  <- ' + extra : ''))
  }
}

const eigen = (w) => compacteTekst(w)

// 1. Elk opgeslagen object in de vectoren.
let bestanden = 0
let objecten = 0
let getallen = 0
const afwijkend = []
const loop = (w, bestand) => {
  if (Array.isArray(w)) {
    for (const x of w) loop(x, bestand)
    return
  }
  if (w && typeof w === 'object') {
    objecten++
    const referentie = canonicalize(w)
    if (eigen(w) !== referentie) afwijkend.push(bestand + ' (compacteTekst)')
    if (jcs(w) !== referentie) afwijkend.push(bestand + ' (jcs)')
    for (const v of Object.values(w)) loop(v, bestand)
  } else if (typeof w === 'number') {
    getallen++
  }
}
for (const f of fs.readdirSync(vectorMap).filter((x) => x.endsWith('.json'))) {
  bestanden++
  loop(JSON.parse(fs.readFileSync(path.join(vectorMap, f), 'utf8')), f)
}
t('er zijn vectoren om te vergelijken', bestanden > 0 && objecten > 0, `${bestanden} bestanden, ${objecten} objecten`)
t('elk opgeslagen object geeft dezelfde tekst als het aparte RFC 8785-pakket, in beide functies', afwijkend.length === 0, afwijkend.slice(0, 3).join(', '))

// 2. Randgevallen: getallen, tekst en sleutelvolgorde.
const randGetallen = [0, -0, 1, -1, 0.5, 0.1, 0.1 + 0.2, 1e21, 1e-7, 1e-6, 123456789012345680000, 5e-324, 1.7976931348623157e308, 2 ** 53, 2 ** 53 + 2, 4.35, 333333333.33333329, 1e300, 0.000001, 1e22, 1e23, -1e-7, 100, 1.5e-10, 9007199254740993]
const randTekst = ['', 'a', 'a\u0000b', '  ', '😀', 'é', 'tab\there', 'quote"back\\slash', '\u007f', '\u0080', '￿', 'caf%C3%A9&q=a', '</script>']
const randSleutels = [['b', 'a'], ['😀', '￿'], ['é', 'e'], ['', 'a'], ['A', 'a', 'B'], ['10', '9', '1'], ['9', '10'], ['01', '1'], ['4294967296', '9', '10'], ['a', '10', '2', 'B']]
const randWaarden = [
  ...randGetallen.flatMap((g) => [{ v: g }, [g, { z: g, a: [g] }]]),
  ...randTekst.map((s) => ({ s })),
  ...randSleutels.map((k) => Object.fromEntries(k.map((x, i) => [x, i]))),
]
const randAfwijkend = randWaarden.filter((w) => canonicalize(w) !== eigen(w) || canonicalize(w) !== jcs(w))
t(`${randWaarden.length} randgevallen (${randGetallen.length} getallen, tekst, sleutelvolgorde) geven dezelfde tekst in beide functies`, randAfwijkend.length === 0, randAfwijkend.slice(0, 2).map((w) => JSON.stringify(w)).join(' | '))

// 3. Het eerder bekende verschil, nu hersteld en vastgelegd: namen als "9" en "10" gaan als tekst op volgorde.
const gehele = Object.fromEntries([['10', 0], ['9', 1], ['1', 2]])
t('jcs sorteert eigenschapsnamen als tekst, zoals RFC 8785', jcs(gehele) === canonicalize(gehele) && canonicalize(gehele) === '{"1":2,"10":0,"9":1}')
t('compacteTekst sorteert namen als "9" en "10" ook als tekst (voorheen de getalvolgorde van JavaScript)', eigen(gehele) === '{"1":2,"10":0,"9":1}', eigen(gehele))
const genest = { q: gehele, lijst: [gehele, { '9': 'a', '10': 'b' }], '9': 1, '10': 2 }
t('ook genest, in een lijst en naast gewone namen', eigen(genest) === canonicalize(genest) && eigen(genest).startsWith('{"10":2,"9":1,'), eigen(genest))
t('de digest volgt de tekstvolgorde: dezelfde velden in andere invoegvolgorde geven dezelfde digest', velddigest({ '9': 1, '10': 2 }) === velddigest({ '10': 2, '9': 1 }) && velddigest({ '9': 1, '10': 2 }) === createHash('sha256').update('{"10":2,"9":1}').digest('hex'))
// Gedrag van JSON.stringify dat de oude functie had, blijft: undefined en functies vallen in een object weg en worden null in een lijst.
const metGaten = { b: undefined, a: 1, f() {}, l: [undefined, () => 1, 2] }
t('waarden die JSON.stringify weglaat, worden ook hier weggelaten (object) of null (lijst)', eigen(metGaten) === '{"a":1,"l":[null,null,2]}', eigen(metGaten))

// 4. De getallen in de README van de vectoren zijn wat deze toets telt (een telling die een nieuwe vector niet meeneemt, valt hier op).
const leesme = fs.readFileSync(path.join(vectorMap, 'README.md'), 'utf8')
const mA = leesme.match(/on the (\d+) objects stored in these (\d+) vectors/)
const mB = leesme.match(/on (\d+) edge cases that include (\d+) numbers/)
t('README noemt het aantal opgeslagen objecten en vectoren dat deze toets telt', !!mA && Number(mA[1]) === objecten && Number(mA[2]) === bestanden, `README ${mA ? mA[1] + '/' + mA[2] : 'niet gevonden'}, geteld ${objecten}/${bestanden}`)
t('README noemt het aantal randgevallen en getallen dat deze toets telt', !!mB && Number(mB[1]) === randWaarden.length && Number(mB[2]) === randGetallen.length, `README ${mB ? mB[1] + '/' + mB[2] : 'niet gevonden'}, geteld ${randWaarden.length}/${randGetallen.length}`)

console.log(`rfc8785-gelijk: ${objecten} objecten in ${bestanden} vectoren, ${getallen} getallen, ${randWaarden.length} randgevallen`)
console.log(`${goed} pass, ${fout} fail`)
process.exitCode = fout === 0 ? 0 : 1
