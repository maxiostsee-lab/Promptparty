# 🎨 PromptParty

Ein Partyspiel für den Browser (Handy, iPad, PC):
Wer dran ist, wählt einen von 3 lustigen Begriffen und beschreibt ihn in einem Bild-Prompt, **ohne den Begriff selbst zu nennen**.
Eine KI malt daraus ein Bild, und alle anderen raten im Chat. Wer schneller rät, bekommt mehr Punkte.

## So spielst du mit Freunden

1. Einer öffnet die Seite, gibt seinen Namen ein und tippt auf **Neuen Raum erstellen**.
2. Mit **Link teilen** schickst du den Link (z. B. per WhatsApp) an deine Freunde.
3. Sobald mindestens 2 Leute da sind, tippt der Host auf **Spiel starten**.

Regeln im Spiel:
- Begriff wählen: 15 Sekunden (sonst wird zufällig gewählt).
- Prompt schreiben: einstellbar (Standard 30 Sekunden). Der Begriff und Teile davon sind verboten.
- Raten: einstellbar (Standard 80 Sekunden). Nach der Hälfte und nach drei Vierteln der Zeit wird je ein Buchstabe verraten.
- Punkte: Rater bekommen 100 bis 550 Punkte (je schneller, desto mehr), der Prompter 100 Punkte pro richtigem Rater.

## Online stellen (kostenlos, geht auch am iPad)

Das Spiel braucht einen kleinen Server. Am einfachsten geht das kostenlos mit **Render**:

1. Gehe auf [render.com](https://render.com) und melde dich mit **GitHub** an.
2. Klicke hier: [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/maxiostsee-lab/Promptparty)
3. Gib dem Projekt einen Namen und klicke auf **Deploy Blueprint** bzw. **Apply**.
4. Nach ein paar Minuten bekommst du einen Link wie `https://promptparty-xxxx.onrender.com`. Den kannst du an deine Freunde schicken. 🎉

Gut zu wissen beim kostenlosen Plan:
- Wenn 15 Minuten niemand spielt, schläft der Server ein. Beim nächsten Öffnen dauert es dann etwa 1 Minute, bis die Seite lädt.
- Jede Änderung, die auf GitHub in `main` landet, wird automatisch neu online gestellt.

## Bilder und Kosten

Standardmäßig nutzt das Spiel [Pollinations](https://pollinations.ai), das ist **kostenlos und ohne Anmeldung**.
Ohne Schlüssel erlaubt Pollinations ungefähr ein Bild alle 45 Sekunden, das passt zu einer Spielrunde.
Klappt die Bild-KI einmal nicht, zeigt das Spiel statt des Bildes den Prompt als Text, damit es weitergeht.

Alles rund um die Bilder steckt in **einer Datei**: [`src/images.js`](src/images.js). Dort kannst du später einen anderen Anbieter (z. B. FLUX schnell über eine bezahlte API) einbauen.

Einstellungen (bei Render unter **Environment**):

| Name | Bedeutung | Standard |
|---|---|---|
| `IMAGE_PROVIDER` | `pollinations` (echte KI-Bilder) oder `placeholder` (bunte Testbilder, ohne Internet) | `pollinations` |
| `IMAGE_DAILY_LIMIT` | Höchstens so viele Bilder pro Tag | `300` |
| `POLLINATIONS_TOKEN` | Optionaler Schlüssel von [enter.pollinations.ai](https://enter.pollinations.ai) für weniger Wartezeit | leer |

## Begriffe ändern

Die Wortlisten stehen in [`src/words.js`](src/words.js). Du kannst dort einfach Begriffe ergänzen.
Im Spiel kann der Host außerdem eigene Begriffe eintippen (mit Komma getrennt).
Echte Personen lieber weglassen: Viele Bild-KIs blockieren die.

## Auf dem eigenen Computer starten (für später)

Du brauchst [Node.js](https://nodejs.org) (Version 18 oder neuer). Dann im Projektordner:

```bash
npm install
npm start          # mit echten KI-Bildern
npm run dev        # mit Testbildern, ganz ohne Internet
```

Danach im Browser `http://localhost:3000` öffnen. Zum Ausprobieren kannst du mehrere Tabs öffnen: Jeder Tab ist ein eigener Spieler.

Tests laufen mit `npm test`.

## Aufbau

```
server.js          Startet den Server (Webseite + Echtzeit-Verbindung)
src/game.js        Spielablauf: Räume, Runden, Punkte, Chat
src/text.js        Raten prüfen, verbotene Wörter im Prompt finden
src/words.js       Wortlisten
src/images.js      Bild-KI (hier den Anbieter tauschen)
public/            Was im Browser läuft (HTML, CSS, JavaScript)
test/              Automatische Tests
```
