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

Das Spiel kann zwei Bild-KIs benutzen:

- **Cloudflare Workers AI mit FLUX.1 schnell (empfohlen):** gute Bilder, die wirklich zum Prompt passen. Der kostenlose Plan reicht für etwa **170 Bilder pro Tag**, ohne Kreditkarte. Deutsche Prompts werden vorher automatisch ins Englische übersetzt, weil Bild-KIs Englisch viel besser verstehen.
- **Pollinations:** komplett ohne Anmeldung, aber die Bilder passen oft kaum zum Prompt. Wird automatisch genommen, solange keine Cloudflare-Daten eingetragen sind, und springt ein, falls Cloudflare einmal nicht antwortet.

Klappt gar keine Bild-KI, zeigt das Spiel statt des Bildes den Prompt als Text, damit es weitergeht.

### Cloudflare einrichten (einmalig, ca. 5 Minuten, geht am iPad)

1. Auf [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up) ein kostenloses Konto erstellen und die E-Mail bestätigen.
2. Im Cloudflare-Dashboard links **Workers AI** öffnen (ggf. über die Suche) und auf **Use REST API** tippen.
3. **Create a Workers AI API Token** antippen, dann **Create API Token** und den Schlüssel mit **Copy API Token** kopieren.
4. Auf derselben Seite unter **Get Account ID** die **Account ID** kopieren.
5. Bei [Render](https://dashboard.render.com) dein Spiel öffnen, links **Environment** wählen und zwei Einträge hinzufügen:
   - `CLOUDFLARE_ACCOUNT_ID` = die Account ID
   - `CLOUDFLARE_API_TOKEN` = der kopierte Schlüssel
6. Speichern (**Save, rebuild, and deploy**). Nach 2 bis 3 Minuten malt das Spiel mit FLUX. 🎨

Den Schlüssel bitte niemandem schicken und nirgends in den Code schreiben.

Alles rund um die Bilder steckt in **einer Datei**: [`src/images.js`](src/images.js).

Weitere Einstellungen (bei Render unter **Environment**):

| Name | Bedeutung | Standard |
|---|---|---|
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Zugangsdaten für gute Bilder (siehe oben) | leer |
| `IMAGE_STEPS` | Qualität bei FLUX, 1 bis 8. Mehr = schöner, aber weniger Gratis-Bilder pro Tag | `4` |
| `TRANSLATE_PROMPTS` | `false` schaltet das Übersetzen ins Englische aus | an |
| `IMAGE_PROVIDER` | `placeholder` für bunte Testbilder ohne Internet | leer |
| `IMAGE_DAILY_LIMIT` | Höchstens so viele Bilder pro Tag | `300` |
| `POLLINATIONS_TOKEN` | Optionaler Schlüssel von [enter.pollinations.ai](https://enter.pollinations.ai) | leer |

## Begriffe ändern

Die Wortlisten stehen in [`src/words.js`](src/words.js). Du kannst dort einfach Begriffe ergänzen.
Im Spiel kann der Host außerdem eigene Begriffe eintippen (mit Komma getrennt).
Echte Personen lieber weglassen: Viele Bild-KIs blockieren die.

## Auf dem eigenen Computer starten (für später)

Du brauchst [Node.js](https://nodejs.org) (Version 18 oder neuer). Dann im Projektordner:

```bash
npm install
npm start          # mit echten KI-Bildern (Cloudflare-Daten vorher als Umgebungsvariablen setzen)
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
