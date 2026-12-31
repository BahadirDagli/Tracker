-- Single meals ("Gegessen" under Klettern > Abnehmen) as a further kind of cut entry. Safe to rerun.
-- data: { "slot": "morning" | "noon" | "evening" | "snack", "name": "2 Eier", "kcal": 157, "protein": 13,
--         "carbs": 1, "fat": 11, "slotGuessed": false, "addedAt": "2026-12-31T08:00:00.000Z" }
-- The day total stays in daily_entries and has to be changed together with a meal.

alter table public.cut_entries drop constraint if exists cut_entries_kind_check;
alter table public.cut_entries add constraint cut_entries_kind_check
  check (kind in ('settings', 'checkin', 'review', 'pause', 'training', 'meal'));
