# Stand: agent-receipt-verify
Bijgewerkt: 2026-12-11

## Nu live
Kopersladder (ideeen/001-kopersladder.md) en vitrine-idee (ideeen/002, na Septagos). policy-attestation-service draait ECHT, lokaal op deze machine (D:\Code\_attestatie-dienst, poort 8402, autostart bij inloggen via start-dienst.ps1), ondertekent en logt, alleen nog niet publiek bereikbaar. x402-receipt-matrix issue #2 gefixt en gemerged. Prokura-issue #16 gemeld (serverKeyAt-grensgeval ongetest + stale decide()-verwijzing) plus een "verified by us"-aanbod gestuurd.

## Loopt
Septagos/Mehdi: eigen mail gestuurd (4 van 5 voorgestelde testgevallen bevestigd, 1 niet terug te vinden, gevraagd om uitleg) -- wacht op antwoord. Luisgf/openvc #455: wacht nog. W3C issue #53: vraag 1 beantwoord en opgelost, vraag 2 (issuer vs verificationMethod) nog open. Takeshi/vet402: zelf een concreet re-measure-voorstel gestuurd, wacht op antwoord. Welke aankoop "het voorbeeld" precies is, bleek achteraf geen vaststaand ding: antwoord aan takeshi VERSTUURD (koning, 11 dec) -- gezegd dat we GEEN specifieke aankoop bedoelden, alleen in het algemeen vroegen of een echt uitgewerkt voorbeeld mogelijk is, zijn privacyregel is prima, en maandag-stuk gaat met alleen de beschrijving. Wacht nu op zijn antwoord. OWASP issue #34: Jon Odalen schrijft het eindstuk.

Ronald/Inntris: akkoord op twee weken + drie-uitkomsten-aanpak, wacht nu op ONS "klaar"-signaal voordat hij het receipt-set (BLOCK/REQUIRE_APPROVAL) stuurt. Vervolgmail VERSTUURD (koning, 11 dec): vraagt alleen om het manifest.json-voorbeeld/een minimale testpack voordat hij het echte receipt-set bouwt -- wacht op zijn antwoord, nog niet "klaar" gemeld. research/inntris-pack-2026-12-11/primitives.mjs + primitives.selftest.mjs: JCS (RFC 8785, alle 24 Appendix B-getallen + het officiele voorbeeld + sorteervoorbeeld, letterlijk uit de RFC-tekst), Ed25519 vanaf de rauwe hex-sleutel uit KEYS.md, keccak-256 (Node's eigen crypto-module, gecontroleerd tegen go-ethereum's eigen testvector), Merkle-boom met de dubbel-laatste-node-regel, en de AnchorRegistry.getBatch(bytes32)-aanroep live getest tegen het echte contract op Base -- alle 12 proeven groen, elke proef tegen een bestaande bron, niets verzonnen. NOG NIET gedaan: manifest.json/receipt-json exact inlezen (vorm niet publiek gegeven, wacht op het echte receipt-set van Ronald), en de planted-fault-zelftest (zoals vet402's selftest.mjs) voor de volledige pakket-controle.

## Wacht op de koning
Cloudflare-tunnel: token/commando nog nodig om de lokale dienst publiek bereikbaar te maken (YAD liep twee keer tegen zijn eigen stopregel aan).

## Volgende stap
Zodra een van de bovenstaande iets oplevert: daarop reageren. Geen nieuwe actie zelf te starten zolang alles op antwoord van anderen wacht.
