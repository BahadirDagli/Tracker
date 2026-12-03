(() => {
  const url = new URL(window.location.href);
  // MyFitnessPal redirects the diary to a localized path such as /de/food/diary.
  if (!/\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?food\/diary\/?$/i.test(url.pathname)) return;

  // MyFitnessPal omits the date query parameter for today's diary, but keeps
  // it for earlier days. Use Berlin's current date when the parameter is absent.
  const queryDate = url.searchParams.get("date");
  const berlinParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const berlinValues = Object.fromEntries(berlinParts.map(({ type, value }) => [type, value]));
  const date = queryDate || `${berlinValues.year}-${berlinValues.month}-${berlinValues.day}`;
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
    });
    observer.disconnect();
    window.clearInterval(intervalId);
    return true;
  }

  const observer = new MutationObserver(inspectDiary);
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  const intervalId = window.setInterval(() => {
    if (inspectDiary()) return;
    if (Date.now() - startedAt > 45_000) {
      chrome.runtime.sendMessage({ type: "MFP_TOTALS_ERROR", date, reason: "Tagebuch-Summen nicht gefunden" });
      observer.disconnect();
      window.clearInterval(intervalId);
    }
  }, 750);
  inspectDiary();
})();
