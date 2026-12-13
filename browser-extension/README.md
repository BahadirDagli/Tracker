# Daymark MyFitnessPal Browser-Erweiterung

Die Erweiterung läuft in Chrome oder Edge in deinem normalen Browserprofil. Sie öffnet morgens das MyFitnessPal-Tagebuch für gestern, liest die Tagessummen (kcal, Kohlenhydrate, Fett, Eiweiß) und übergibt die Werte an Daymark. Dein MyFitnessPal-Passwort oder deine Cookies werden weder gelesen noch gespeichert. Ein CAPTCHA wird nicht automatisiert.

## Einrichten

Nach einem Update: in `chrome://extensions` bei der Erweiterung auf **Neu laden** klicken.


1. Stelle sicher, dass Daymark mit Supabase verbunden ist. Melde dich dort im Browser an und lass das Projekt bei lokaler Nutzung mit `npm run dev` laufen.
2. Öffne `chrome://extensions` (in Edge: `edge://extensions`) und aktiviere **Entwicklermodus**.
3. Klicke **Entpackte Erweiterung laden** und wähle den Ordner `browser-extension` aus diesem Projekt.
4. Öffne die Erweiterung über das Puzzle-Symbol und trage deine Daymark-Adresse ein, zum Beispiel `http://localhost:3000` oder deine HTTPS-Vercel-Adresse. Erlaube den Zugriff auf diese Adresse.
5. Wähle die tägliche Uhrzeit und aktiviere den täglichen Abruf. MyFitnessPal muss im selben Browserprofil angemeldet sein.
6. **Jetzt abrufen** liest den Vortag. **Heutigen Zwischenstand abrufen** übernimmt die bis jetzt eingetragenen Werte von heute; ein erneuter Abruf aktualisiert diese Tageswerte.

## Laufzeit und Datenschutz

- Die Erweiterung speichert lokal nur die Daymark-Adresse, den Zeitplan, den letzten Importstatus und eventuell noch nicht übertragene Tageswerte.
- Der automatische Tageslauf liest den Vortag nach der Ortszeit des Geräts (wie Daymark) und läuft höchstens einmal pro Datum. Manuelle Abrufe können die Werte für heute oder gestern erneut aktualisieren. Die Summen kommen zuerst aus denselben JSON-Abfragen, die die MyFitnessPal-Webseite selbst nutzt (kurzlebiges Token aus deiner angemeldeten Sitzung, wird nicht gespeichert). Klappt das nicht, liest sie wie bisher die sichtbare Zeile **Gesamt**. Das ist keine offizielle Schnittstelle und kann sich ändern.
- Der Tageslauf benötigt einen laufenden Browser. Ein Alarm weckt den Computer nicht. Wenn Chrome/Edge geschlossen war oder der Computer schlief, wird der Lauf beim nächsten Browserstart nachgeholt.
- Läuft die MyFitnessPal-Sitzung ab, zeigt die Erweiterung das sofort an; melde dich dann im normalen Browser selbst an. Wenn das Layout der Tagesübersicht geändert wird, kann die Erkennung angepasst werden.
- Die Erweiterung schreibt über Daymarks angemeldete Supabase-Sitzung und die vorhandene Row-Level-Security. Sie speichert keine Supabase- oder MyFitnessPal-Zugangsdaten.
