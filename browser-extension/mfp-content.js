(() => {
  const url = new URL(window.location.href);

  // An expired MyFitnessPal session redirects the diary to the login page.
  // Report that right away instead of letting the import time out silently.
  if (/\/account\/login\/?$/i.test(url.pathname) || /\/login\/?$/i.test(url.pathname)) {
    chrome.runtime.sendMessage({ type: "MFP_TOTALS_ERROR", date: null, reason: "signed_out" });
    return;
  }

  // MyFitnessPal redirects the diary to a localized path such as /de/food/diary.
  if (!/\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?food\/diary\/?$/i.test(url.pathname)) return;

  // MyFitnessPal omits the date query parameter for today's diary, but keeps
  // it for earlier days. Use the device's local date when the parameter is absent.
  const queryDate = url.searchParams.get("date");
  const date = queryDate || localDate(0);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;

  let sent = false;
  const startedAt = Date.now();

  function parseLocaleNumber(text) {
    const value = text.trim().replace(/[\s\u00a0]/g, "");
    if (/^\d{1,3}(\.\d{3})+$/.test(value)) return Number(value.replace(/\./g, ""));
    if (/^\d{1,3}(,\d{3})+$/.test(value)) return Number(value.replace(/,/g, ""));
    return Number(value.replace(",", "."));
  }

  function findTotals() {
    // Older MFP diary layouts render the totals as a table row.
    for (const row of document.querySelectorAll("tr")) {
      const cells = [...row.querySelectorAll("th, td")];
      if (/^(gesamt|totals?)\b/i.test(cells[0]?.innerText.trim() ?? "")) {
        const values = cells.slice(1, 5).map((cell) => parseLocaleNumber(cell.innerText));
        if (values.length === 4 && values.every((value) => Number.isFinite(value) && value >= 0)) return values;
      }
    }

    // Newer layouts may use divs instead of table rows. Find the exact Totals
    // label, then inspect its nearest compact row for the four numeric cells.
    const labels = [...document.querySelectorAll("body *")].filter((element) =>
      element.children.length === 0 && /^(gesamt|totals?)$/i.test(element.textContent.trim()),
    );
    for (const label of labels) {
      let row = label.parentElement;
      for (let depth = 0; row && depth < 5; depth += 1, row = row.parentElement) {
        const parts = [...row.children].map((child) => child.innerText?.trim() ?? "");
        const labelIndex = parts.findIndex((part) => /^(gesamt|totals?)$/i.test(part));
        if (labelIndex < 0) continue;
        const numbers = parts.slice(labelIndex + 1).map(parseLocaleNumber);
        const values = numbers.slice(0, 4);
        if (values.length === 4 && values.every((value) => Number.isFinite(value) && value >= 0)) return values;
      }
    }
    return null;
  }

  // Preferred path: the same JSON endpoints the MyFitnessPal web app uses.
  // The page origin provides the logged-in session for the short-lived token;
  // the service worker then reads the diary totals for this date. This does
  // not depend on the diary's HTML layout, which MyFitnessPal keeps changing.
  async function readViaApi() {
    try {
      const response = await fetch("/user/auth_token?refresh=true", {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!response.ok || !(response.headers.get("content-type") ?? "").includes("application/json")) return false;
      const auth = await response.json();
      if (!auth?.access_token || !auth?.user_id) return false;
      const result = await chrome.runtime.sendMessage({
        type: "MFP_API_TOTALS",
        date,
        accessToken: auth.access_token,
        userId: String(auth.user_id),
      });
      if (sent) return true;
      if (!result?.ok) return false;
      sent = true;
      stopWatching();
      chrome.runtime.sendMessage({ type: "MFP_TOTALS", date, source: "api", ...result.totals });
      return true;
    } catch {
      return false;
    }
  }

  function stopWatching() {
    observer?.disconnect();
    if (intervalId !== undefined) window.clearInterval(intervalId);
  }

  function inspectDiary() {
    if (sent) return true;
    const values = findTotals();
    if (!values) return false;

    sent = true;
    chrome.runtime.sendMessage({
      type: "MFP_TOTALS",
      date,
      kcal: values[0],
      carbs: values[1],
      fat: values[2],
      protein: values[3],
      source: "page",
    });
    stopWatching();
    return true;
  }

  // Fallback: read the visible Totals row, as before.
  let observer;
  let intervalId;
  function watchPage() {
    if (sent) return;
    observer = new MutationObserver(inspectDiary);
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    intervalId = window.setInterval(() => {
      if (inspectDiary()) return;
      if (Date.now() - startedAt > 45_000) {
        chrome.runtime.sendMessage({ type: "MFP_TOTALS_ERROR", date, reason: "not_found" });
        stopWatching();
      }
    }, 750);
    inspectDiary();
  }

  void readViaApi().then((done) => { if (!done) watchPage(); });
})();
