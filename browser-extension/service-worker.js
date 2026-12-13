importScripts("shared.js");

const DAILY_ALARM = "daymark-mfp-daily";
const COLLECTION_ALARM = "daymark-mfp-collection-timeout";
const DEFAULT_SETTINGS = { trackerUrl: "http://localhost:3000", enabled: false, hour: 8, minute: 0 };

async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
}

async function setStatus(status, detail = "") {
  await chrome.storage.local.set({ status: { status, detail, updatedAt: new Date().toISOString() } });
}

function nextAlarmTime(settings) {
  const next = new Date();
  next.setHours(settings.hour, settings.minute, 0, 0);
  if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
  return next.getTime();
}

async function scheduleDaily() {
  const settings = await getSettings();
  await chrome.alarms.clear(DAILY_ALARM);
  if (settings.enabled) {
    await chrome.alarms.create(DAILY_ALARM, { when: nextAlarmTime(settings) });
  }
}

async function startCollection(date = localDate(-1)) {
  await setStatus("reading_mfp", `Lese MyFitnessPal für ${date} …`);
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  await chrome.storage.local.set({ collecting: { date, tabId: tab.id } });
  await chrome.alarms.create(COLLECTION_ALARM, { delayInMinutes: 1 });
  await chrome.tabs.update(tab.id, { url: `https://www.myfitnesspal.com/food/diary?date=${date}` });
}

async function findOrOpenTracker(trackerUrl) {
  const origin = new URL(trackerUrl).origin;
  const allTabs = await chrome.tabs.query({});
  const matching = allTabs.filter((tab) => {
    try { return new URL(tab.url).origin === origin; } catch { return false; }
  });
  if (matching[0]?.id !== undefined) return matching[0].id;
  const tab = await chrome.tabs.create({ url: trackerUrl, active: false });
  await new Promise((resolve) => {
    if (tab.status === "complete") return resolve();
    const timeout = setTimeout(finish, 30_000);
    function onUpdated(id, changeInfo) {
      if (id === tab.id && changeInfo.status === "complete") finish();
    }
    function finish() {
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
  return tab.id;
}

function dispatchImport(payload) {
  return new Promise((resolve) => {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const timer = setTimeout(() => resolve({ status: "no_receiver" }), 4_000);
    function onResult(event) {
      if (event.detail?.requestId !== requestId) return;
      clearTimeout(timer);
      window.removeEventListener("daymark:mfp-import-result", onResult);
      resolve(event.detail);
    }
    window.addEventListener("daymark:mfp-import-result", onResult);
    window.dispatchEvent(new CustomEvent("daymark:mfp-import", {
      detail: { ...payload, requestId },
    }));
  });
}

async function deliverPending() {
  const { pendingImport } = await chrome.storage.local.get("pendingImport");
  if (!pendingImport) throw new Error("Es gibt keine zwischengespeicherten MyFitnessPal-Werte.");
  const settings = await getSettings();
  const tabId = await findOrOpenTracker(settings.trackerUrl);
  if (tabId === undefined) throw new Error("Daymark-Tab konnte nicht geöffnet werden.");

  await setStatus("sending", `Übertrage Werte für ${pendingImport.date} …`);
  let result = { status: "no_receiver" };
  // Daymark may still be loading its cloud history after login. Keep retrying
  // while its React page finishes initialization instead of failing after 6s.
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const [execution] = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      func: dispatchImport,
      args: [pendingImport],
    });
    result = execution?.result ?? { status: "no_receiver" };
    if (result.status === "ok") {
      await chrome.storage.local.set({ lastImportedDate: pendingImport.date });
      await chrome.storage.local.remove("pendingImport");
      await setStatus("done", `Vier Werte für ${pendingImport.date} wurden in Daymark gespeichert.`);
      return result;
    }
    if (result.status === "signed_out") throw new Error("Melde dich zuerst in Daymark an und klicke dann auf „Ausstehende Werte senden“.");
    if (result.status === "invalid_date") throw new Error("Daymark akzeptiert diesen Tag nicht. Aktualisiere Daymark auf die aktuelle Version.");
    if (result.status === "not_ready" || result.status === "no_receiver") {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
  }
  throw new Error("Daymark antwortet nicht auf den Import. Prüfe, ob die aktuelle Daymark-Version mit dem Import-Code online veröffentlicht wurde. Danach Daymark neu laden und die ausstehenden Werte erneut senden.");
}

async function runSync(force = false, date = localDate(-1)) {
  const settings = await getSettings();
  if (!settings.trackerUrl) throw new Error("Trage zuerst deine Daymark-Adresse ein.");
  const { pendingImport, collecting, lastImportedDate } = await chrome.storage.local.get(["pendingImport", "collecting", "lastImportedDate"]);
  if (!force && !pendingImport && lastImportedDate === date) {
    await setStatus("done", `Werte für ${date} sind bereits importiert.`);
    return;
  }
  try {
    if (pendingImport) {
      await deliverPending();
      if (date === localDate(-1)) return;
    }
    if (collecting?.date === date) {
      await setStatus("reading_mfp", `MyFitnessPal für ${date} wird bereits geladen …`);
      return;
    }
    if (collecting) {
      await chrome.storage.local.remove("collecting");
      await chrome.alarms.clear(COLLECTION_ALARM);
      await chrome.tabs.remove(collecting.tabId).catch(() => undefined);
    }
    await startCollection(date);
  } catch (error) {
    await setStatus("error", error instanceof Error ? error.message : "Import fehlgeschlagen.");
    throw error;
  }
}

chrome.runtime.onInstalled.addListener(() => { void scheduleDaily(); });
chrome.runtime.onStartup.addListener(() => {
  void scheduleDaily();
  void (async () => {
    const { collecting } = await chrome.storage.local.get("collecting");
    if (collecting) {
      await chrome.storage.local.remove("collecting");
      await chrome.alarms.clear(COLLECTION_ALARM);
      await chrome.tabs.remove(collecting.tabId).catch(() => undefined);
    }
    const settings = await getSettings();
    const now = new Date();
    const afterScheduledTime = now.getHours() > settings.hour || (now.getHours() === settings.hour && now.getMinutes() >= settings.minute);
    const { lastImportedDate } = await chrome.storage.local.get("lastImportedDate");
    if (settings.enabled && afterScheduledTime && lastImportedDate !== localDate(-1)) {
      await runSync().catch(() => undefined);
    }
  })();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === DAILY_ALARM) {
    void runSync().catch(() => undefined).finally(() => scheduleDaily());
    return;
  }
  if (alarm.name === COLLECTION_ALARM) {
    void (async () => {
      const { collecting } = await chrome.storage.local.get("collecting");
      if (!collecting) return;
      await chrome.storage.local.remove("collecting");
      await chrome.tabs.remove(collecting.tabId).catch(() => undefined);
      await setStatus("error", "MyFitnessPal hat nicht rechtzeitig geantwortet. Prüfe, ob die Sitzung noch angemeldet ist.");
    })();
  }
});

function toNumber(value) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
}

function nutrientValue(contents, key) {
  const entry = contents?.[key];
  if (entry && typeof entry === "object") return toNumber(entry.value);
  return toNumber(entry);
}

function energyKcal(contents) {
  const energy = contents?.energy;
  if (energy && typeof energy === "object") {
    const value = toNumber(energy.value);
    return /kilojoule|kj/i.test(String(energy.unit ?? "")) ? value / 4.184 : value;
  }
  return toNumber(contents?.calories ?? energy);
}

// Reads the day's totals from MyFitnessPal's own web endpoints. The token is
// short-lived, comes from the logged-in MyFitnessPal tab and is never stored.
async function fetchApiTotals(date, accessToken, userId) {
  const params = new URLSearchParams({ entry_date: date, types: "diary_meal" });
  params.append("fields[]", "nutritional_contents");
  const response = await fetch(`https://api.myfitnesspal.com/v2/diary?${params}`, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
      "mfp-client-id": "mfp-main-js",
      "mfp-user-id": userId,
    },
  });
  if (!response.ok) throw new Error(`MyFitnessPal-Tagebuch antwortet mit ${response.status}`);
  const data = await response.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  const meals = items.filter((item) => item?.nutritional_contents && (!item.type || item.type === "diary_meal"));
  // No meal summaries usually means the response shape changed; let the
  // content script fall back to the visible Totals row instead of saving zeros.
  if (meals.length === 0) throw new Error("MyFitnessPal-Tagebuch enthält keine Mahlzeiten-Summen");
  const totals = { kcal: 0, carbs: 0, fat: 0, protein: 0 };
  for (const meal of meals) {
    const contents = meal.nutritional_contents;
    totals.kcal += energyKcal(contents);
    totals.carbs += nutrientValue(contents, "carbohydrates");
    totals.fat += nutrientValue(contents, "fat");
    totals.protein += nutrientValue(contents, "protein");
  }
  return {
    kcal: Math.round(totals.kcal),
    carbs: Math.round(totals.carbs * 10) / 10,
    fat: Math.round(totals.fat * 10) / 10,
    protein: Math.round(totals.protein * 10) / 10,
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "MFP_API_TOTALS") {
    void (async () => {
      const { collecting } = await chrome.storage.local.get("collecting");
      if (!collecting || _sender.tab?.id !== collecting.tabId || message.date !== collecting.date) {
        sendResponse({ ok: false });
        return;
      }
      try {
        const totals = await fetchApiTotals(message.date, message.accessToken, message.userId);
        sendResponse({ ok: true, totals });
      } catch (error) {
        console.warn("MyFitnessPal JSON read failed, falling back to the page", error);
        sendResponse({ ok: false });
      }
    })();
    return true;
  }
  if (message.type === "MFP_TOTALS" || message.type === "MFP_TOTALS_ERROR") {
    void (async () => {
      const { collecting } = await chrome.storage.local.get("collecting");
      if (!collecting || _sender.tab?.id !== collecting.tabId) return;
      const signedOut = message.type === "MFP_TOTALS_ERROR" && message.reason === "signed_out";
      if (!signedOut && message.date !== collecting.date) return;
      await chrome.storage.local.remove("collecting");
      await chrome.alarms.clear(COLLECTION_ALARM);
      await chrome.tabs.remove(collecting.tabId).catch(() => undefined);
      if (signedOut) {
        await setStatus("error", "Du bist bei MyFitnessPal nicht mehr angemeldet. Melde dich in diesem Browser unter myfitnesspal.com an und klicke dann „Jetzt abrufen“.");
        return;
      }
      if (message.type === "MFP_TOTALS_ERROR") {
        await setStatus("error", "Die Summen in der MyFitnessPal-Seite wurden nicht erkannt.");
        return;
      }
      const values = [message.kcal, message.carbs, message.fat, message.protein];
      if (values.some((value) => typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
        await setStatus("error", "MyFitnessPal hat ungültige Tageswerte geliefert.");
        return;
      }
      const pendingImport = {
        date: message.date,
        kcal: message.kcal,
        carbs: message.carbs,
        fat: message.fat,
        protein: message.protein,
      };
      await chrome.storage.local.set({ pendingImport });
      await setStatus("ready", `Werte für ${pendingImport.date} gelesen. Übertrage sie zu Daymark …`);
      await deliverPending().catch(async (error) => {
        await setStatus("error", error instanceof Error ? error.message : "Daymark-Übertragung fehlgeschlagen.");
      });
    })();
    sendResponse({ received: true });
    return false;
  }
  if (message.type === "SAVE_SETTINGS") {
    void chrome.storage.local.set({ settings: message.settings })
      .then(scheduleDaily)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => sendResponse({ error: error.message }));
    return true;
  }
  if (message.type === "SYNC_NOW") {
    void runSync(true).then(() => sendResponse({ ok: true })).catch((error) => sendResponse({ error: error.message }));
    return true;
  }
  if (message.type === "SYNC_TODAY") {
    void runSync(true, localDate(0)).then(() => sendResponse({ ok: true })).catch((error) => sendResponse({ error: error.message }));
    return true;
  }
  if (message.type === "DELIVER_PENDING") {
    void deliverPending().then(() => sendResponse({ ok: true })).catch((error) => {
      void setStatus("error", error.message);
      sendResponse({ error: error.message });
    });
    return true;
  }
  return false;
});
