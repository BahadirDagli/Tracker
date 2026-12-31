# Apple-Health-Schlafsync

Nach der Supabase-Migration `supabase/migrations/003_sleep_samples.sql` nimmt `POST /api/health/sleep` ein JSON-Objekt mit lokalem Aufwachdatum und Schlafproben an:

```json
{"date":"2026-12-05","samples":[{"start":"2026-12-04T23:10:00+01:00","end":"2026-12-04T23:38:00+01:00","stage":"Core"},{"start":"2026-12-04T23:38:00+01:00","end":"2026-12-05T00:04:00+01:00","stage":"Tief"}]}
```

Stages accepted: `Wach`, `REM`, `Core`, `Tief`, `Asleep`. The server stores each interval in `sleep_samples` (a new sync for the same date replaces that night’s intervals), and sums all stages except `Wach` into `daily_entries.sleep`. The dashboard displays a phase timeline only when samples exist for the selected date. Manual sleep entry remains available and does not create a phase chart.

## Required Vercel variables
- `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`), server-only
- `HEALTH_SYNC_USER_ID`
- `HEALTH_SYNC_TOKEN`

After adding variables or code, redeploy. The iPhone Shortcut will POST to `https://trackerstats-teal.vercel.app/api/health/sleep` with `Authorization: Bearer <HEALTH_SYNC_TOKEN>`, `Content-Type: application/json`, and the JSON above. Filter out `In Bed`, keep `Awake` for the chart, and send all stage samples for the wake date.

# MyFitnessPal-Werte über Apple Health

MyFitnessPal schreibt Kalorien und Makros nach Apple Health. Ein Kurzbefehl schickt die Tagessummen an `POST /api/health/nutrition`. Es braucht keine Migration (die Spalten `kcal`, `carbs`, `fat`, `protein` in `daily_entries` gibt es schon) und dieselben Vercel-Variablen wie oben.

```json
{"date":"2026-12-12","kcal":2150,"carbs":210.5,"fat":70,"protein":160}
```

Fehlende oder leere Werte zählen als 0. Sind alle vier 0, wird nichts überschrieben.

## Einmal einrichten
1. In MyFitnessPal (iPhone): **Mehr → Apps & Geräte → Apple Health** verbinden und **Ernährung** schreiben erlauben. In der Health-App unter **Teilen → Apps → MyFitnessPal** prüfen, dass Aktivenergie… und vor allem **Nahrungsenergie, Kohlenhydrate, Fett gesamt, Protein** freigegeben sind.
2. Kurzbefehl „Daymark Ernährung“ anlegen:
   - **Datum** → *Aktuelles Datum*; **Zum Datum addieren** → −1 Tage (für gestern). Variable `Tag`.
   - **Datum formatieren** `Tag` → Eigenes Format `yyyy-MM-dd`. Variable `Datum`.
   - Viermal **Health-Proben suchen**: Typ *Nahrungsenergie* / *Kohlenhydrate* / *Fett gesamt* / *Protein*, Filter *Startdatum ist* `Tag` (ganzer Tag), danach **Statistiken berechnen → Summe**. Variablen `kcal`, `carbs`, `fat`, `protein`. Bei Energie die Einheit *kcal* wählen.
   - **Inhalte von URL abrufen**: `https://trackerstats-teal.vercel.app/api/health/nutrition`, Methode POST, Header `Authorization: Bearer <HEALTH_SYNC_TOKEN>`, Body JSON mit `date`=`Datum`, `kcal`, `carbs`, `fat`, `protein` (Typ Zahl).
3. **Automation → Tageszeit** (z. B. 08:00, täglich) → Kurzbefehl ausführen, **Sofort ausführen** aktivieren.

Für den heutigen Zwischenstand den Kurzbefehl ohne „−1 Tage“ duplizieren und bei Bedarf manuell starten; ein neuer Lauf überschreibt die Werte des Tages.

## Fehlersuche
- `https://trackerstats-teal.vercel.app/api/health/nutrition` in Safari öffnen. `"configured":true` heißt: Route und Vercel-Variablen sind da. `false` heißt: Variable fehlt oder es wurde nach dem Ändern nicht neu deployt.
- „Die Netzwerkverbindung wurde unterbrochen“: Der Server hat gar nicht geantwortet, das liegt fast immer am Header-Wert. Den Token neu eintippen bzw. einfügen, ohne Leerzeichen am Ende und ohne Zeilenumbruch; das Wort `Bearer`, ein Leerzeichen, dann der Token. Header-Name genau `Authorization`. Ohne Authorization-Header muss die Antwort „Nicht autorisiert.“ lauten.
- Ein VPN, iCloud Privat-Relay oder ein Werbeblocker-/DNS-Profil kann `vercel.app` ebenfalls blockieren.
- „Datum ist ungültig.“: Im Feld `date` muss die Variable aus **Datum formatieren** (`yyyy-MM-dd`) stehen, nicht das Datum selbst.
