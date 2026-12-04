# Apple-Health-Schlafsync

Das Dashboard kann den Schlafwert über `POST /api/health/sleep` entgegennehmen. Ein iPhone-Kurzbefehl liest Schlaf aus Apple Health und sendet:

```json
{
  "date": "2026-12-04",
  "sleepHours": 7.25
}
```

`date` ist der lokale Aufwachtag im Format `YYYY-MM-DD`; `sleepHours` ist die Gesamtdauer als Stunden. Der Endpunkt aktualisiert ausschließlich `daily_entries.sleep` für den konfigurierten Nutzer und Tag.

## Servervariablen

In Vercel unter **Project → Settings → Environment Variables** für Production setzen:

- `SUPABASE_SECRET_KEY`: der serverseitige Secret API Key des Supabase-Projekts. Alternativ wird `SUPABASE_SERVICE_ROLE_KEY` unterstützt. Niemals mit `NEXT_PUBLIC_` benennen oder im Browser verwenden.
- `HEALTH_SYNC_USER_ID`: UUID des eigenen Nutzers aus **Supabase → Authentication → Users**.
- `HEALTH_SYNC_TOKEN`: ein eigenes zufälliges Geheimnis, das auch im iPhone-Kurzbefehl als Bearer-Token hinterlegt wird.

Ein Token kannst du in PowerShell erzeugen:

```powershell
$tokenBytes = New-Object byte[] 32
$tokenGenerator = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$tokenGenerator.GetBytes($tokenBytes)
[BitConverter]::ToString($tokenBytes).Replace('-', '').ToLower()
```

Die Werte gehören in Vercel und gegebenenfalls in die ignorierte lokale `.env.local`, niemals in Git. Nach dem Eintragen in Vercel neu deployen.

## iPhone-Kurzbefehl

Der Kurzbefehl sendet per HTTPS an `https://<deine-vercel-domain>/api/health/sleep`:

- Methode: `POST`
- Header `Authorization`: `Bearer <HEALTH_SYNC_TOKEN>`
- Header `Content-Type`: `application/json`
- JSON-Felder: `date` und `sleepHours` wie oben

Die Automatisierung sollte nach dem Aufwachen laufen, damit die Apple Watch ihre Schlafdaten bereits mit der Health-App synchronisiert hat. Beim ersten Durchlauf muss der Zugriff auf Schlafdaten erlaubt werden. Für die Schlafdauer nur Schlafphasen aufsummieren; `Wach` und `Im Bett` nicht mitzählen. Erst nach erfolgreichem Test den automatischen Zeitplan aktivieren.
