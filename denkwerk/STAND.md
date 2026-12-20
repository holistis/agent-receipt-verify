# Stand: agent-receipt-verify
Bijgewerkt: 2026-12-20

## Nu live
20 dec: vectors/erc8004-step4-payee-check toegevoegd en gemerged (PR #153), een echte Base-
mainnet settlement met een goed en een fout payee-voorbeeld, gevraagd door predge-ai in
erc-8004/erc-8004-contracts#99 (hij biedt aan ons te linken in zijn mapping-document zodra hij
dit zag). vectors/settlement-pending aangeboden aan giorgioroth in google-agentic-commerce/AP2
issue #308, als werkvoorbeeld voor zijn open vraag over idempotentie en wacht-toestand. Daarbij
een echte fout gemaakt (313 ipv 284 situaties genoemd, hij ving het zelf) en dezelfde dag
publiek rechtgezet, zie tokenizen's track-record.json en memory feedback-getal-grep-vlak-voor-
posten-2026-12-20 voor de volledige les. Kopersladder (ideeen/001-kopersladder.md) en
vitrine-idee (ideeen/002, na Septagos). policy-attestation-service draait ECHT, lokaal op deze
machine (D:\Code\_attestatie-dienst, poort 8402, autostart bij inloggen via start-dienst.ps1),
ondertekent en logt, alleen nog niet publiek bereikbaar. x402-receipt-matrix issue #2 gefixt en
gemerged. Prokura-issue #16 gemeld (serverKeyAt-grensgeval ongetest + stale decide()-verwijzing)
plus een "verified by us"-aanbod gestuurd. Glama: ingelogd, dit project had meteen Admin-
toegang zonder aparte claim-stap (GitHub-login is het bewijs van eigenaarschap).

## Loopt
Septagos/Mehdi: eigen mail gestuurd (4 van 5 voorgestelde testgevallen bevestigd, 1 niet terug te vinden, gevraagd om uitleg) -- wacht op antwoord. Luisgf/openvc #455: wacht nog. W3C issue #53: vraag 1 beantwoord en opgelost, vraag 2 (issuer vs verificationMethod) nog open. Takeshi/vet402: zelf een concreet re-measure-voorstel gestuurd, wacht op antwoord. Welke aankoop "het voorbeeld" precies is, bleek achteraf geen vaststaand ding: antwoord aan takeshi VERSTUURD (koning, 11 dec) -- gezegd dat we GEEN specifieke aankoop bedoelden, alleen in het algemeen vroegen of een echt uitgewerkt voorbeeld mogelijk is, zijn privacyregel is prima, en maandag-stuk gaat met alleen de beschrijving. Wacht nu op zijn antwoord. OWASP issue #34: Jon Odalen schrijft het eindstuk.

Ronald/Inntris: akkoord op twee weken + drie-uitkomsten-aanpak, wacht nu op ONS "klaar"-signaal voordat hij het receipt-set (BLOCK/REQUIRE_APPROVAL) stuurt. Vervolgmail VERSTUURD (koning, 11 dec): vraagt alleen om het manifest.json-voorbeeld/een minimale testpack voordat hij het echte receipt-set bouwt -- wacht op zijn antwoord, nog niet "klaar" gemeld. research/inntris-pack-2026-12-11/primitives.mjs + primitives.selftest.mjs: JCS (RFC 8785, alle 24 Appendix B-getallen + het officiele voorbeeld + sorteervoorbeeld, letterlijk uit de RFC-tekst), Ed25519 vanaf de rauwe hex-sleutel uit KEYS.md, keccak-256 (Node's eigen crypto-module, gecontroleerd tegen go-ethereum's eigen testvector), Merkle-boom met de dubbel-laatste-node-regel, en de AnchorRegistry.getBatch(bytes32)-aanroep live getest tegen het echte contract op Base -- alle 12 proeven groen, elke proef tegen een bestaande bron, niets verzonnen. NOG NIET gedaan: manifest.json/receipt-json exact inlezen (vorm niet publiek gegeven, wacht op het echte receipt-set van Ronald), en de planted-fault-zelftest (zoals vet402's selftest.mjs) voor de volledige pakket-controle.

## Wacht op de koning
Cloudflare-tunnel: token/commando nog nodig om de lokale dienst publiek bereikbaar te maken (YAD liep twee keer tegen zijn eigen stopregel aan).

## Les deze sessie
Een getal dat je eerder in dezelfde sessie al goed las (in dit geval in tokenizen's eigen
README) kan later toch fout opgeschreven worden uit het hoofd bij het posten. Vaste nieuwe
regel: een los getal vlak voor het posten altijd opnieuw grep-en tegen de bron.

## Volgende stap
Zodra een van de bovenstaande iets oplevert: daarop reageren. Geen nieuwe actie zelf te starten zolang alles op antwoord van anderen wacht.
