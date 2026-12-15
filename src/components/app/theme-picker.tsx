"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Check, Monitor, Moon, MoonStar, Sun } from "lucide-react";
import { Sheet } from "@/components/ui/card";
import {
  applyTheme,
  getServerTheme,
  getTheme,
  setTheme,
  subscribeToTheme,
  themeModes,
  themePalettes,
  type ThemeMode,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

const modeIcons: Record<ThemeMode, typeof Sun> = { system: Monitor, light: Sun, dark: Moon, black: MoonStar };

export function useTheme() {
  return useSyncExternalStore(subscribeToTheme, getTheme, getServerTheme);
}

/** Keeps <html> in step with the saved design: OS dark-mode switches and changes from other tabs. */
export function ThemeWatcher() {
  useEffect(() => {
    applyTheme();
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const reapply = () => applyTheme();
    media.addEventListener("change", reapply);
    const unsubscribe = subscribeToTheme(reapply);
    return () => {
      media.removeEventListener("change", reapply);
      unsubscribe();
    };
  }, []);
  return null;
}

export function ThemeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const theme = useTheme();
  // Previews show the variant the user will actually see.
  const systemDark = useSyncExternalStore(subscribeToSystemDark, getSystemDark, () => false);
  const showDark = theme.mode === "dark" || theme.mode === "black" || (theme.mode === "system" && systemDark);

  return (
    <Sheet open={open} onClose={onClose} title="Design">
      <section aria-labelledby="theme-mode-heading">
        <h3 id="theme-mode-heading" className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Helligkeit</h3>
        <div role="radiogroup" aria-labelledby="theme-mode-heading" className="mt-2 grid grid-cols-4 gap-1 rounded-2xl bg-surface-2 p-1">
          {themeModes.map(({ id, label }) => {
            const Icon = modeIcons[id];
            const active = theme.mode === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setTheme({ mode: id })}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest",
                  active ? "bg-surface text-forest shadow-card" : "text-muted hover:text-ink",
                )}
              >
                <Icon size={18} />
                {label}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-muted">
          {theme.mode === "system" ? "Folgt der Einstellung deines Geräts." : theme.mode === "black" ? "Tiefschwarz, spart Akku auf OLED-Displays." : "Gilt auf diesem Gerät, unabhängig von der Systemeinstellung."}
        </p>
      </section>

      <section aria-labelledby="theme-palette-heading" className="mt-6">
        <h3 id="theme-palette-heading" className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">Farbe</h3>
        <div role="radiogroup" aria-labelledby="theme-palette-heading" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {themePalettes.map(({ id, label, light, dark }) => {
            const [background, soft, accent] = showDark ? dark : light;
            const active = theme.palette === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setTheme({ palette: id })}
                className={cn(
                  "relative overflow-hidden rounded-2xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest",
                  active ? "border-forest ring-1 ring-forest" : "border-line hover:border-muted",
                )}
              >
                <span aria-hidden className="flex h-16 items-end gap-1.5 p-2.5" style={{ background: theme.mode === "black" && showDark ? "#000000" : background }}>
                  <span className="h-full w-5 rounded-md" style={{ background: accent }} />
                  <span className="grid flex-1 gap-1">
                    <span className="h-2 w-3/4 rounded-full" style={{ background: soft }} />
                    <span className="h-2 w-1/2 rounded-full" style={{ background: soft }} />
                    <span className="h-2 w-2/3 rounded-full" style={{ background: accent, opacity: 0.55 }} />
                  </span>
                </span>
                <span className="flex items-center justify-between gap-2 bg-surface px-3 py-2 text-sm font-medium text-ink">
                  {label}
                  {active && <Check size={15} className="text-forest" />}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-muted">Das Design wird auf diesem Gerät gespeichert.</p>
      </section>
    </Sheet>
  );
}

function subscribeToSystemDark(callback: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}

function getSystemDark() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}
