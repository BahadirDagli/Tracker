// Shared helpers for the service worker (via importScripts) and the
// MyFitnessPal content script (listed before mfp-content.js in manifest.json).

/** Today's date in Europe/Berlin as YYYY-MM-DD, shifted by `offsetDays`. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- used by service-worker.js and mfp-content.js
function berlinDate(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day) + offsetDays))
    .toISOString().slice(0, 10);
}
