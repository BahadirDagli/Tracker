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
