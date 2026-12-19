// De dedup-sleutel-tabel uit x402-foundation/x402#2833, als draaiende proef.
//
// WAAROM DEZE TEST MEER DOET DAN DE LOPER. De loper in src/order-dedup.mjs toont alleen
// of de AANBEVOLEN sleutel (order-id) de vectoren haalt. Dat bewijst niet dat de andere
// drie sleutels écht fout zijn — een tabel die nooit laat zien HOE iets faalt, is een
// bewering met extra stappen. Deze test draait daarom alle vier de sleutels tegen alle
// drie de vectoren, en toetst de VOLLEDIGE tabel uit het GitHub-gesprek: niet alleen dat
// order-id wint, maar ook precies waar elke andere sleutel struikelt.

import { telEffecten, SLEUTELS, AANBEVOLEN_SLEUTEL, VECTORMAP, beoordeelVector } from '../src/order-dedup.mjs'
import fs from 'node:fs'
import path from 'node:path'

let goed = 0, fout = 0
const t = (naam, ok, extra = '') => {
  if (ok) { goed++; console.log('  pass  ' + naam) }
  else { fout++; console.log('  FAIL  ' + naam + (extra ? '  <- ' + extra : '')) }
}

const vectoren = JSON.parse(fs.readFileSync(path.join(VECTORMAP, 'vectors.json'), 'utf8'))
const bijId = (id) => vectoren.find((v) => v.id === id)

// 1. Het corpus zelf: precies de drie gevallen uit de waarheidstabel, niet meer en niet minder.
t('het corpus heeft de drie scenario\'s uit de waarheidstabel', vectoren.length === 3, String(vectoren.length))
t('scenario A (twee echte orders) staat erin', Boolean(bijId('two-real-orders-identical-payload')))
t('scenario B (dezelfde autorisatie herverstuurd) staat erin', Boolean(bijId('same-authorization-resent')))
t('scenario C (order herondertekend met nieuwe nonce) staat erin', Boolean(bijId('same-order-resigned-new-nonce')))

// 2. De aanbevolen sleutel (order-id) haalt alle drie, want dat is het hele punt van deze tabel.
for (const v of vectoren) {
  const r = beoordeelVector(v, AANBEVOLEN_SLEUTEL)
  t(`order-id geeft ${v.expected_effects} effect(en) op "${v.id}"`, r.geslaagd, `kreeg ${r.effecten}`)
}

// 3. De volledige tabel: elke sleutel tegen elk scenario, exact zoals in het gesprek.
//    true = hoort te slagen (effecten === expected_effects), false = hoort te falen.
const TABEL = {
  content: { 'two-real-orders-identical-payload': false, 'same-authorization-resent': true, 'same-order-resigned-new-nonce': true },
  nonce: { 'two-real-orders-identical-payload': true, 'same-authorization-resent': true, 'same-order-resigned-new-nonce': false },
  'order-id+nonce': { 'two-real-orders-identical-payload': true, 'same-authorization-resent': true, 'same-order-resigned-new-nonce': false },
  'order-id': { 'two-real-orders-identical-payload': true, 'same-authorization-resent': true, 'same-order-resigned-new-nonce': true },
}

for (const [sleutel, verwachtingen] of Object.entries(TABEL)) {
  t(`"${sleutel}" staat in SLEUTELS`, Boolean(SLEUTELS[sleutel]))
  for (const [vectorId, hoortTeSlagen] of Object.entries(verwachtingen)) {
    const v = bijId(vectorId)
    const r = beoordeelVector(v, sleutel)
    t(`sleutel "${sleutel}" op "${vectorId}" ${hoortTeSlagen ? 'slaagt' : 'faalt'} zoals de tabel zegt`, r.geslaagd === hoortTeSlagen, `${r.effecten} effect(en), verwacht ${r.verwacht}`)
  }
}

// 4. Een onbekende sleutel gooit, ratelt niet stilletjes door met undefined als sleutelwaarde.
try {
  telEffecten([{ order_id: 'x', nonce: 'y', payload_hash: 'z' }], 'geen-bestaande-sleutel')
  t('een onbekende sleutel gooit', false, 'gaf geen error')
} catch (e) {
  t('een onbekende sleutel gooit', /onbekende sleutel/.test(String(e?.message)))
}

console.log('order-dedup vectoren: ' + goed + ' pass, ' + fout + ' fail')
process.exitCode = fout === 0 ? 0 : 1
