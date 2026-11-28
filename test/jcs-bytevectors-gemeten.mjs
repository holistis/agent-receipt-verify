// Test de tester voor scripts/jcs-bytevectors-gemeten.mjs: een meetscript is pas af als een geplante fout het laat falen,
// ook een weggelaten gegeven. Eigen kleine bestanden, geen gegevens van een ander, geen netwerk.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const hier = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(hier, '..', 'scripts', 'jcs-bytevectors-gemeten.mjs')
const map = fs.mkdtempSync(path.join(os.tmpdir(), 'jcs-gemeten-'))
let goed = 0
let fout = 0
const t = (naam, ok, extra = '') => {
  if (ok) goed++
  else {
    fout++
    console.log('  ROOD   ' + naam + (extra ? '  <- ' + extra : ''))
  }
}
const hex = (s) => Buffer.from(s, 'utf8').toString('hex')
const basis = () => ({
  format: 'jcs-byte-vectors/v1',
  canonicalCases: [{ id: 'sorteer-en-unicode', input: '{"b":1,"a":"\u00e9"}', canonicalHex: hex('{"a":"é","b":1}') }],
  noncharacterCases: [],
  driftCases: [],
  rejectCases: [{ id: 'dup', input: '{"a":1,"a":2}', jcsError: 'duplicate-member' }],
  refusalCases: [
    { id: 'syntax', input: '[1,]', error: 'syntax' },
    { id: 'te-groot', input: '{"a":1e999}', error: 'non-finite-number' },
    { id: 'bytes', inputHex: '5b' },
  ],
})
const draai = (obj, naam) => {
  const p = path.join(map, naam + '.json')
  fs.writeFileSync(p, typeof obj === 'string' ? obj : JSON.stringify(obj))
  const r = spawnSync(process.execPath, [script, p], { encoding: 'utf8' })
  return { code: r.status, uit: (r.stdout || '') + (r.stderr || '') }
}

// 1. Controle: het goede bestand geeft exit 0 en de verwachte tellingen.
const goedRun = draai(basis(), 'goed')
t('goed bestand: exit 0', goedRun.code === 0, goedRun.uit)
t('goed bestand: bytes 1 van 1 gelijk', /bytes: 1 van 1 gelijk/.test(goedRun.uit), goedRun.uit)
t('goed bestand: een door de parser geweigerd, twee niet door ons geweigerd, een overgeslagen', /geweigerd door de parser: 1, niet geweigerd door ons: 2, overgeslagen \(geen tekstinvoer\): 1/.test(goedRun.uit), goedRun.uit)
t('goed bestand: noemt wat niet geweigerd is', /niet geweigerd: dup, te-groot/.test(goedRun.uit), goedRun.uit)

// 2. Geplante fouten (mutatie-matrix): wijzigen, weghalen, leegmaken, afkappen, ander formaat, ontbrekend bestand.
const gewijzigd = basis()
gewijzigd.canonicalCases[0].canonicalHex = hex('{"b":1,"a":"é"}')
const w = draai(gewijzigd, 'gewijzigd')
t('een ander verwacht byte-antwoord: exit 1 en de naam van het geval', w.code === 1 && /verschillen: sorteer-en-unicode/.test(w.uit), w.uit)

const weg = basis()
delete weg.canonicalCases
const wg = draai(weg, 'weg')
t('de hele bytelijst weggelaten: exit 2, groen mag niet', wg.code === 2, wg.uit)

const leeg = basis()
leeg.canonicalCases = []
const l = draai(leeg, 'leeg')
t('lege bytelijst: exit 2 (niets gemeten is niet groen)', l.code === 2 && /bytes: 0 van 0/.test(l.uit), l.uit)

const zonderTekst = basis()
delete zonderTekst.canonicalCases[0].input
const zt = draai(zonderTekst, 'zonder-tekst')
t('het enige bytegeval zonder tekstinvoer: telt niet mee, dus exit 2', zt.code === 2, zt.uit)

const hexFout = basis()
hexFout.canonicalCases[0].canonicalHex = hexFout.canonicalCases[0].canonicalHex.slice(0, -2)
const hf = draai(hexFout, 'afgekapt')
t('afgekapt verwacht antwoord: exit 1', hf.code === 1, hf.uit)

const anderFormaat = basis()
anderFormaat.format = 'iets-anders/v2'
const af = draai(anderFormaat, 'formaat')
t('ander formaat: exit 2', af.code === 2, af.uit)

const kapot = draai('{"format": "jcs-byte-vectors/v1", ', 'kapot')
t('afgekapt JSON-bestand: exit 2', kapot.code === 2, kapot.uit)

const bestaatNiet = spawnSync(process.execPath, [script, path.join(map, 'bestaat-niet.json')], { encoding: 'utf8' })
t('ontbrekend bestand: exit 2', bestaatNiet.status === 2, bestaatNiet.stderr)
const geenPad = spawnSync(process.execPath, [script], { encoding: 'utf8' })
t('geen pad: exit 2', geenPad.status === 2, geenPad.stderr)

// 3. Een weigering die wij WEL doen, en een byte-verschil dat de weigerlijst niet verstopt.
const extra = basis()
extra.refusalCases.push({ id: 'syntax-2', input: '{"a":}', error: 'syntax' })
const e = draai(extra, 'extra')
t('een extra parserweigering wordt meegeteld', /geweigerd door de parser: 2,/.test(e.uit), e.uit)

fs.rmSync(map, { recursive: true, force: true })
console.log(`jcs-bytevectors-gemeten: ${goed} pass, ${fout} fail`)
process.exitCode = fout === 0 ? 0 : 1
