const trackerUrlInput = document.querySelector("#tracker-url");
const syncTimeInput = document.querySelector("#sync-time");
const enabledInput = document.querySelector("#enabled");
const statusElement = document.querySelector("#status");

async function loadPopup() {
  const { settings = {}, status, pendingImport } = await chrome.storage.local.get(["settings", "status", "pendingImport"]);
  trackerUrlInput.value = settings.trackerUrl ?? "http://localhost:3000";
  syncTimeInput.value = `${String(settings.hour ?? 8).padStart(2, "0")}:${String(settings.minute ?? 0).padStart(2, "0")}`;
  enabledInput.checked = settings.enabled === true;
  renderStatus(status, pendingImport);
}

function renderStatus(status, pendingImport) {
  if (pendingImport && status?.status === "error") {
    statusElement.textContent = `${status.detail} Gespeicherte Werte vom ${pendingImport.date} können nach der Anmeldung erneut gesendet werden.`;
    return;
  }
  statusElement.textContent = status?.detail || "Noch kein Import ausgeführt.";
}

document.querySelector("#save").addEventListener("click", async () => {
  statusElement.textContent = "Prüfe Daymark-Adresse …";
  try {
    const url = new URL(trackerUrlInput.value.trim());
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      throw new Error("Für veröffentlichte Tracker bitte eine HTTPS-Adresse verwenden.");
    }
    const permissionPattern = url.hostname === "localhost" || url.hostname === "127.0.0.1"
      ? `${url.protocol}//${url.hostname}/*`
      : `${url.origin}/*`;
    const allowed = await chrome.permissions.request({ origins: [permissionPattern] });
    if (!allowed) throw new Error("Der Browserzugriff auf deine Daymark-Adresse wurde nicht erlaubt.");
    const [hour, minute] = syncTimeInput.value.split(":").map(Number);
    const response = await chrome.runtime.sendMessage({
      type: "SAVE_SETTINGS",
      settings: { trackerUrl: url.href.replace(/\/$/, ""), enabled: enabledInput.checked, hour, minute },
    });
    if (response?.error) throw new Error(response.error);
    statusElement.textContent = enabledInput.checked
      ? `Gespeichert. Täglicher Abruf um ${syncTimeInput.value}.`
      : "Daymark-Adresse gespeichert. Der tägliche Abruf ist ausgeschaltet.";
  } catch (error) {
    statusElement.textContent = error instanceof Error ? error.message : "Einstellungen konnten nicht gespeichert werden.";
  }
});

document.querySelector("#sync-now").addEventListener("click", () => {
  statusElement.textContent = "Öffne das MyFitnessPal-Tagebuch und lese den Vortag …";
  void chrome.runtime.sendMessage({ type: "SYNC_NOW" });
});

document.querySelector("#sync-today").addEventListener("click", () => {
  statusElement.textContent = "Öffne das heutige MyFitnessPal-Tagebuch und lese den Zwischenstand …";
  void chrome.runtime.sendMessage({ type: "SYNC_TODAY" });
});

document.querySelector("#send-pending").addEventListener("click", () => {
  statusElement.textContent = "Sende gespeicherte Werte an Daymark …";
  void chrome.runtime.sendMessage({ type: "DELIVER_PENDING" });
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.status) return;
  void chrome.storage.local.get("pendingImport").then(({ pendingImport }) => {
    renderStatus(changes.status.newValue, pendingImport);
  });
});

void loadPopup();
