#!/usr/bin/env node
// Draait de attestatie als een x402-endpoint. PRICE_USDC is het ENE getal dat dit van gratis naar
// betaald zet: 0 slaat de x402-uitdaging helemaal over, een positief bedrag vraagt een
// PAYMENT-SIGNATURE-header voor het verzoek zelfs gelezen wordt. Er is nog geen afrekening
// aangesloten (dat komt pas als PRICE_USDC boven nul gaat), dus een positief bedrag zou nu alleen
// 402 teruggeven en nooit iemands geld aanraken.
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { attesteer } from '../src/policy-attestation.mjs'

export const PRICE_USDC = 0 // koning beslist: dit ene getal omhoog zetten schakelt betaling in
export const PAY_TO = process.env.POLICY_ATTESTATION_PAY_TO || '0x0000000000000000000000000000000000000000' // plaatshouder tot een echt adres is gekozen

export function x402Challenge(price) {
  return {
    x402Version: 1,
    accepts: [{
      scheme: 'exact',
      network: 'base',
      maxAmountRequired: String(Math.round(price * 1e6)),
      asset: 'USDC',
      payTo: PAY_TO,
      resource: '/attesteer',
      description: 'onafhankelijke attestatie of een beleidsversie levend was op het besluitmoment',
    }],
  }
}

export function handle(req, res, body, { price = PRICE_USDC } = {}) {
  if (req.method !== 'POST') {
    res.writeHead(405, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'alleen POST' }))
    return
  }
  if (price > 0 && !req.headers['payment-signature']) {
    res.writeHead(402, { 'content-type': 'application/json' })
    res.end(JSON.stringify(x402Challenge(price)))
    return
  }
  let geparsed
  try {
    geparsed = JSON.parse(body)
  } catch {
    res.writeHead(400, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'body moet JSON zijn met decision en log' }))
    return
  }
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify(attesteer(geparsed.decision, geparsed.log, { price })))
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => handle(req, res, body))
  })
  const port = process.env.PORT || 8402
  server.listen(port, () => console.log(`policy-attestation-server luistert op ${port}, prijs ${PRICE_USDC} USDC`))
}
