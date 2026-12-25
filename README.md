# Bortamatchen 🏑

Ett bilspel för ett helt innebandylag på väg från Umeå till Uppsala och hem
igen. Bilarna spelar ihop: 14 etapper, 14 motståndare, gemensamma mål.

## Så går det till

1. En person skapar resan och delar länken i lagets chatt.
2. Varje bil öppnar länken **hemma, med nät**, i Safari eller Chrome. Sedan
   fungerar sidan även utan täckning.
3. Lägg till alla i bilen, föräldrar också, med tre oväntade saker om var och en.
4. Kör! En passagerare läser högt. Föraren rör aldrig mobilen.

Kort som bilen har spelat kommer inte tillbaka. Nya sorter dyker upp under
resan, och två av dem (*Minns du?* och *Pepp*) först på hemvägen.

## Teknik

En fristående sida (`docs/index.html`) och en liten service worker
(`docs/sw.js`) som gör att den kan laddas om utan täckning. Ingen egen server.

- **Ingen värd.** Allt som händer är händelser som bara läggs till. Varje mobil
  sparar alla den känner till och skickar vidare det som andra saknar.
- **Två mobiler måste vara uppkopplade samtidigt** för att utbyta nyheter.
  Meddelandeservrarna sparar ingenting.
- **Krypterat.** Mobilerna pratar via publika MQTT-mäklare, och innehållet är
  krypterat med en nyckel i länkens #-del. Den som har länken kan läsa allt.

| Fil | Innehåll |
|---|---|
| `js/engine.js` | Regler, mål och val av nästa kort |
| `js/plan.js` | Fördelar korten över etapperna |
| `js/sync.js` | Händelselogg och synkning |
| `js/crypt.js`, `js/net.js`, `js/mqtt.js` | Länk, kryptering, anslutningar |
| `js/data/` | Allt innehåll |
| `js/app.js`, `js/uilogic.js`, `src/` | Gränssnittet |

Ändra inte innehållet i `js/data/` under en pågående resa: kortens nummer och
fördelning används i spelet.

## Utveckla

```sh
npm install
npm test        # enhetstester
npm run build   # bygger docs/
npm run e2e     # två bilar i riktig Chrome, även utan täckning
```

Höj `version` i `package.json` vid varje ändring. QR-koden ritas med
[qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT).

`publish.mjs` laddar upp det som är incheckat till GitHub, se kommentaren i filen.
