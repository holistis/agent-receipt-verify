// Een dunne laag over policy-version-binding.mjs die er een vraag-en-antwoord van maakt: geef een
// besluit en een beleidslogboek, krijg een attestatie terug. De attestatie is geen geheim resultaat
// om op te vertrouwen -- ze echoot het besluit en het logboek mee, en checkBeleidWasLevend is zelf
// open source, dus elke ontvanger rekent het antwoord zonder ons na te kunnen rekenen.
//
// price is in USDC, als een gewoon getal, en PRICE_USDC in bin/policy-attestation-server.mjs is de
// ENE plek die bepaalt of dit gratis is. Deze module zelf rekent niets af en vraagt niets aan: puur,
// geen klok, geen netwerk, zodat hij blijft werken als straks een bedrag wordt ingevuld.
import { checkBeleidWasLevend } from './policy-version-binding.mjs'

export const ONGELDIGE_INVOER = 'ongeldige_invoer'

export function attesteer(decision, log, { price = 0 } = {}) {
  let verdict
  try {
    verdict = checkBeleidWasLevend(decision, log)
  } catch (fout) {
    verdict = { uitkomst: ONGELDIGE_INVOER, reden: fout.message }
  }
  return {
    price,
    betalingVereist: price > 0,
    verdict,
    decision,
    log,
  }
}
