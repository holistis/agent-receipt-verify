#!/usr/bin/env node
// Welke sleutel voorkomt dat twee verzoeken voor dezelfde order worden verward met
// twee ECHTE, verschillende orders — en dus of een koper dubbel betaalt voor een
// levering, of een levering voor twee orders doorgaat.
//
// HERKOMST. x402-foundation/x402#2833 (14-19 dec 2026): viftode4 en alexar76 bouwden
// samen een waarheidstabel van vier dedup-sleutels tegen drie koper-gedragingen. Alleen
// "order id" alleen slaagt op alle drie; de andere drie falen elk op minstens een. Dit
// bestand herhaalt die tabel als een draaiende controle, niet als een document.
//
// DE DRIE GEDRAGINGEN.
//   A. Twee ECHTE, verschillende orders met byte-identieke inhoud (zelfde payload-hash,
//      verschillende nonce). Hoort TWEE effecten te geven: de koper betaalde twee keer
//      voor dezelfde inhoud, en moet ook twee keer geleverd krijgen.
//   B. Dezelfde ondertekende autorisatie opnieuw verstuurd (zelfde order, zelfde nonce).
//      Hoort EEN effect te geven: een herhaalde netwerkoproep mag nooit dubbel afrekenen.
//   C. Dezelfde order opnieuw ondertekend met een NIEUWE nonce (de koper probeert
//      opnieuw nadat de eerste poging vastliep). Hoort OOK EEN effect te geven: dit is
//      dezelfde order, niet een nieuwe.
//
// DE VIER SLEUTELS EN WAAROM DRIE ERVAN FALEN.
//   content         faalt op A: twee echte orders met dezelfde inhoud worden ten
//                   onrechte samengevoegd (de koper betaalt twee keer, krijgt een keer
//                   geleverd).
//   nonce           faalt op C: een nieuwe nonce bij dezelfde order ziet eruit als een
//                   gloednieuwe order (de koper wordt dubbel afgerekend voor een retry
//                   die niet zijn schuld was).
//   order-id+nonce  faalt op C, om dezelfde reden als nonce alleen: de nonce zit nog in
//                   de sleutel, dus een nieuwe nonce verandert de sleutel.
//   order-id        de enige sleutel die op alle drie slaagt.
//
// WAT DIT NIET IS. Dit is geen implementatie van een echte verkoper en geen vervanging
// van settlement-pending (dat de binding van EEN al-bekende betaling aan EEN order
// controleert). Dit bestand gaat over de stap ervoor: welke sleutel een verkoper
// gebruikt om te beslissen of een binnenkomend verzoek een NIEUWE order is of een
// herhaling van een order die al gezien is. settlement-pending/README.md noemt dat
// gat expliciet: "Simultaneous requests on the same hash are outside the scope of this
// set" — dit bestand vult precies dat gat, voor de dedup-sleutel, niet voor de hash-race.
//
// Gebruik:
//   node src/order-dedup.mjs            draait de aanbevolen sleutel tegen de vectoren
//   npx agent-receipt-verify order-dedup   hetzelfde, als commando

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isMain } from './is-main.mjs'

const WORTEL = fileURLToPath(new URL('..', import.meta.url))
export const VECTORMAP = path.join(WORTEL, 'vectors', 'order-dedup')

/** De vier sleutel-strategieen uit de waarheidstabel, elk een functie van verzoek naar sleutel. */
export const SLEUTELS = {
  content: (v) => v.payload_hash,
  nonce: (v) => v.nonce,
  'order-id': (v) => v.order_id,
  'order-id+nonce': (v) => `${v.order_id}|${v.nonce}`,
}

export const AANBEVOLEN_SLEUTEL = 'order-id'

/**
 * Hoeveel losse effecten (afrekeningen/leveringen) geeft deze sleutel voor dit scenario?
 *
 * Een "effect" is hier: een unieke sleutelwaarde. Verzoeken met dezelfde sleutel tellen
 * als een herhaling van hetzelfde verzoek (een effect); verzoeken met een andere sleutel
 * als een nieuw, apart verzoek (een extra effect). Dit is een rekenkundig model van
 * idempotentie, geen implementatie van een echte verkoper — zie "wat dit niet is" hierboven.
 */
export function telEffecten(verzoeken, sleutelNaam) {
  const sleutelFn = SLEUTELS[sleutelNaam]
  if (!sleutelFn) throw new Error(`onbekende sleutel: ${sleutelNaam}`)
  return new Set(verzoeken.map(sleutelFn)).size
}

function laadVectoren() {
  const file = path.join(VECTORMAP, 'vectors.json')
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

/** Beoordeelt een vector met een gegeven sleutel: aantal effecten, verwacht aantal, of dat gelijk is. */
export function beoordeelVector(v, sleutelNaam) {
  const effecten = telEffecten(v.requests, sleutelNaam)
  return { effecten, verwacht: v.expected_effects, geslaagd: effecten === v.expected_effects }
}

function main() {
  const vectoren = laadVectoren()
  let fail = 0
  for (const v of vectoren) {
    const r = beoordeelVector(v, AANBEVOLEN_SLEUTEL)
    if (!r.geslaagd) fail++
    console.log(`${r.geslaagd ? 'OK  ' : 'FOUT'} ${v.id}: ${r.effecten} effect(en), verwacht ${r.verwacht}`)
  }
  console.log(fail === 0
    ? `alle ${vectoren.length} vectoren geslaagd met sleutel "${AANBEVOLEN_SLEUTEL}"`
    : `${fail} van ${vectoren.length} vectoren gefaald`)
  process.exitCode = fail === 0 ? 0 : 1
}

if (isMain(import.meta.url)) main()
