# Supabase-Schema

Alle Dateien in `migrations/` im Supabase **SQL Editor** in aufsteigender Reihenfolge ausführen. Jede Datei ist idempotent und kann gefahrlos erneut ausgeführt werden.

| Datei | Inhalt |
| --- | --- |
| `001_daily_entries.sql` | Habits und Tageswerte (`daily_entries`) |
| `002_todos.sql` | Aufgabenliste (`todos`) |
| `003_sleep_samples.sql` | Apple-Health-Schlafphasen (`sleep_samples`) |

Neue Änderungen bekommen eine neue Datei mit der nächsten Nummer, statt eine bestehende Datei zu kopieren.
