// Shared helpers for the service worker (via importScripts) and the
// MyFitnessPal content script (listed before mfp-content.js in manifest.json).

/**
 * Today's date in this device's time zone as YYYY-MM-DD, shifted by
 * `offsetDays`. Daymark uses the same local date for its days.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- used by service-worker.js and mfp-content.js
function localDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}
