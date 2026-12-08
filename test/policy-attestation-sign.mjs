// Test voor policy-attestation-sign.mjs: of een derde, met alleen de publieke sleutel, een echte
// handtekening accepteert en elke aangepaste byte afwijst.
import { generateKeyPairSync } from 'node:crypto'
import { onderteken, handtekeningKlopt, canoniekeBytes } from '../src/policy-attestation-sign.mjs'

let goed = 0, fout = 0
const t = (naam, ok, extra = '') => {
  if (ok) { goed++; console.log('  pass  ' + naam) }
  else { fout++; console.log('  FAIL  ' + naam + (extra ? '  <- ' + extra : '')) }
}

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' })
const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' })

const attestatie = { price: 0, betalingVereist: false, verdict: { uitkomst: 'levend_en_geverifieerd' }, decision: { policy_hash: 'sha256:x' }, log: { entries: [] } }

console.log('positieve controle: een echte handtekening met de echte publieke sleutel klopt')
{
  const handtekening = onderteken(attestatie, privateKeyPem)
  t('de handtekening is een niet-leeg stuk tekst', typeof handtekening === 'string' && handtekening.length > 0)
  t('de publieke sleutel keurt hem goed', handtekeningKlopt(attestatie, handtekening, publicKeyPem) === true)
}

console.log('geplante fouten: elke manier om te vervalsen moet afgewezen worden')
{
  const handtekening = onderteken(attestatie, privateKeyPem)
  t('een ander verdict met dezelfde handtekening wordt afgewezen', handtekeningKlopt({ ...attestatie, verdict: { uitkomst: 'niet_levend_op_dat_moment' } }, handtekening, publicKeyPem) === false)
  t('een ander besluit met dezelfde handtekening wordt afgewezen', handtekeningKlopt({ ...attestatie, decision: { policy_hash: 'sha256:ANDERS' } }, handtekening, publicKeyPem) === false)
  const { publicKey: vreemdeSleutel } = generateKeyPairSync('ed25519')
  t('de handtekening van sleutel A klopt niet met de publieke sleutel B', handtekeningKlopt(attestatie, handtekening, vreemdeSleutel.export({ type: 'spki', format: 'pem' })) === false)
  t('een onleesbare handtekening geeft false, geen gegooide fout', handtekeningKlopt(attestatie, 'dit-is-geen-geldige-base64-handtekening!!', publicKeyPem) === false)
  t('een onleesbare publieke sleutel geeft false, geen gegooide fout', handtekeningKlopt(attestatie, handtekening, 'dit is geen PEM-sleutel') === false)
}

console.log('canoniekeBytes negeert veldvolgorde van de invoer, maar niet de waarden')
{
  const a1 = { price: 0, betalingVereist: false, verdict: { uitkomst: 'x' }, decision: { b: 2, a: 1 }, log: { entries: [] } }
  const a2 = { betalingVereist: false, price: 0, decision: { a: 1, b: 2 }, verdict: { uitkomst: 'x' }, log: { entries: [] } }
  t('dezelfde waarden in een andere volgorde geven dezelfde bytes om te ondertekenen', canoniekeBytes(a1).equals(canoniekeBytes(a2)))
}

console.log('')
console.log(goed + ' groen, ' + fout + ' rood')
process.exitCode = fout === 0 ? 0 : 1
