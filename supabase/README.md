# Supabase-Schema

Alle Dateien in `migrations/` im Supabase **SQL Editor** in aufsteigender Reihenfolge ausführen. Jede Datei ist idempotent und kann gefahrlos erneut ausgeführt werden.

| Datei | Inhalt |
| --- | --- |
| `001_daily_entries.sql` | Habits und Tageswerte (`daily_entries`) |
| `002_todos.sql` | Aufgabenliste (`todos`) |
| `003_sleep_samples.sql` | Apple-Health-Schlafphasen (`sleep_samples`) |
| `004_custom_habits_mood_calendar.sql` | Eigene Habits (`habits`), Stimmung + Notiz pro Tag, eigene Termine (`calendar_events`) und iCal-Abos (`calendar_feeds`) |
| `005_gym.sql` | Gym-Trainings mit Übungen und Sätzen (`gym_workouts`) und eigene Übungen (`gym_exercises`) |
| `006_gym_categories_routines.sql` | Kategorie pro Training (Push, Pull, Legs …), Vorlagen (`gym_routines`) und Trainings-Split (`gym_settings`) |
| `007_finger_training.sql` | Fingerboard-Einheiten (`finger_sessions`) |
| `008_todo_tickets.sql` | Aufgaben als Tickets: Status, Priorität, Beschreibung, Labels, Ticket-Nummer und Aufgaben ohne Datum (Backlog) |
| `009_sleep_quality.sql` | Schlafbewertung pro Tag (`sleep_quality`, 1–5) |
| `010_finance.sql` | Finanzen: Buchungen (`finance_transactions`) und Konten, Kategorien, Regeln (`finance_items`) |
| `011_finance_budget_month.sql` | Buchungen einem anderen Monat zuordnen |
| `012_bouldering.sql` | Boulder-Einheiten (`boulder_sessions`) |
| `013_mobility.sql` | Mobility-Einheiten (`mobility_sessions`) |
| `014_weight_cut.sql` | Abnehmen fürs Bouldern: Ziele, Wochen-Checks, Kalorienprüfungen, Pausen (`cut_entries`) |
| `015_meals.sql` | Einzelne Mahlzeiten mit Tageszeit (`cut_entries`, Art `meal`) |

Neue Änderungen bekommen eine neue Datei mit der nächsten Nummer, statt eine bestehende Datei zu kopieren.
