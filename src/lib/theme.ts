/**
 * Design preferences: brightness mode and colour theme.
 *
 * Stored per device in localStorage and applied as attributes on <html>:
 *   data-theme  palette id (missing = "wald")
 *   data-mode   resolved "light" | "dark"
 *   data-black  "true" when the pure-black (OLED) dark mode is chosen
 * globals.css maps those attributes to colour variables.
 */

export type ThemeMode = "system" | "light" | "dark" | "black";
export type ThemePalette = "wald" | "ozean" | "lavendel" | "koralle" | "beere" | "graphit";
export type ThemePreference = { mode: ThemeMode; palette: ThemePalette };

export const THEME_STORAGE_KEY = "daymark-theme";
export const defaultTheme: ThemePreference = { mode: "system", palette: "wald" };

export const themeModes: { id: ThemeMode; label: string }[] = [
  { id: "system", label: "System" },
  { id: "light", label: "Hell" },
  { id: "dark", label: "Dunkel" },
  { id: "black", label: "Schwarz" },
];

/** Swatch colours for the picker preview. Keep in sync with globals.css. */
export const themePalettes: { id: ThemePalette; label: string; light: [string, string, string]; dark: [string, string, string] }[] = [
  // [background, surface-2, accent]
  { id: "wald", label: "Wald", light: ["#f4f5f0", "#e1ece2", "#2f5d48"], dark: ["#0f1412", "#213a2e", "#7fc39c"] },
  { id: "ozean", label: "Ozean", light: ["#f2f5f8", "#e0ebf6", "#1f5f99"], dark: ["#0d1219", "#1b3048", "#7db6ea"] },
  { id: "lavendel", label: "Lavendel", light: ["#f5f3f8", "#ebe4f6", "#5b3f9e"], dark: ["#121019", "#2e2645", "#b59cf0"] },
  { id: "koralle", label: "Koralle", light: ["#f8f4f0", "#f7e5dc", "#b4532f"], dark: ["#17110e", "#43271b", "#f0956b"] },
  { id: "beere", label: "Beere", light: ["#f8f3f5", "#f6e1ea", "#a3325f"], dark: ["#160f12", "#46202f", "#f08cb4"] },
  { id: "graphit", label: "Graphit", light: ["#f5f5f5", "#ebebeb", "#262626"], dark: ["#0a0a0a", "#2a2a2a", "#f2f2f2"] },
];

const modeIds = new Set<string>(themeModes.map((mode) => mode.id));
const paletteIds = new Set<string>(themePalettes.map((palette) => palette.id));

export function normalizeTheme(value: unknown): ThemePreference {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    mode: typeof raw.mode === "string" && modeIds.has(raw.mode) ? (raw.mode as ThemeMode) : defaultTheme.mode,
    palette: typeof raw.palette === "string" && paletteIds.has(raw.palette) ? (raw.palette as ThemePalette) : defaultTheme.palette,
  };
}

let cachedRaw: string | null | undefined;
let cachedTheme: ThemePreference = defaultTheme;

export function getTheme(): ThemePreference {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    // Storage blocked: fall back to defaults.
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedTheme = normalizeTheme(raw ? JSON.parse(raw) : null);
    } catch {
      cachedTheme = defaultTheme;
    }
  }
  return cachedTheme;
}

export function getServerTheme() {
  return defaultTheme;
}

const listeners = new Set<() => void>();

export function subscribeToTheme(callback: () => void) {
  listeners.add(callback);
  const onStorage = (event: StorageEvent) => { if (event.key === THEME_STORAGE_KEY) callback(); };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

export function setTheme(changes: Partial<ThemePreference>) {
  const next = normalizeTheme({ ...getTheme(), ...changes });
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: still apply for this visit.
    cachedRaw = JSON.stringify(next);
    cachedTheme = next;
  }
  applyTheme(next);
  listeners.forEach((listener) => listener());
}

function systemPrefersDark() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Writes the attributes onto <html> and updates the browser/status bar colour. */
export function applyTheme(theme: ThemePreference = getTheme()) {
  const root = document.documentElement;
  const dark = theme.mode === "dark" || theme.mode === "black" || (theme.mode === "system" && systemPrefersDark());
  root.dataset.mode = dark ? "dark" : "light";
  root.dataset.theme = theme.palette;
  if (theme.mode === "black") root.dataset.black = "true";
  else delete root.dataset.black;
  root.style.colorScheme = dark ? "dark" : "light";

  const background = getComputedStyle(root).getPropertyValue("--background").trim();
  if (!background) return;
  // Next renders one theme-color meta per OS scheme; React owns those nodes, so only their content changes.
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((meta) => { meta.content = background; });
}

/**
 * Runs in <head> before the first paint so the chosen design shows without a flash.
 * Plain ES5 on purpose: it is inlined as a string.
 */
export const themeInitScript = `(function(){try{var t={};try{t=JSON.parse(localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})||"{}")||{}}catch(e){}var m=t.mode,p=t.palette;var d=m==="dark"||m==="black"||((!m||m==="system")&&window.matchMedia("(prefers-color-scheme: dark)").matches);var r=document.documentElement;r.setAttribute("data-mode",d?"dark":"light");r.setAttribute("data-theme",${JSON.stringify([...paletteIds])}.indexOf(p)>=0?p:"wald");if(m==="black")r.setAttribute("data-black","true");r.style.colorScheme=d?"dark":"light"}catch(e){}})();`;
