import { useEffect, useState } from "react";

export type Theme = "dark" | "light";
/** "system" follows the browser; an explicit choice overrides it. */
export type ThemePreference = Theme | "system";

const STORAGE_KEY = "rcic.theme";

/**
 * Theme resolution, in priority order:
 *   1. the person's saved preference (survives reloads, per browser),
 *   2. otherwise the browser's `prefers-color-scheme`.
 *
 * The canvas workspace opts out entirely and pins itself dark while it is
 * mounted (see `lockTheme`): on an infinite canvas the artwork should be the
 * brightest thing on screen, and a light chrome around a light board removes
 * the boundary between the two.
 *
 * `data-theme` on <html> is the single source of truth everything else reads —
 * CSS tokens key off it, and so do the logo variants.
 */
export function getThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "dark" || stored === "light" || stored === "system") {
      return stored;
    }
  } catch {
    // Storage can be unavailable (private mode, blocked cookies).
  }
  return "system";
}

export function systemTheme(): Theme {
  return typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

export function resolvePreference(pref: ThemePreference): Theme {
  return pref === "system" ? systemTheme() : pref;
}

/** The theme currently applied to the document. */
export function currentTheme(): Theme {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

let locked = false;

/**
 * Pins the document to one theme regardless of preference, and returns the
 * undo. Used by the canvas.
 */
export function lockTheme(theme: Theme): () => void {
  locked = true;
  applyTheme(theme);
  return () => {
    locked = false;
    applyTheme(resolvePreference(getThemePreference()));
  };
}

export function setThemePreference(pref: ThemePreference) {
  try {
    if (pref === "system") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    // Preference just won't persist; the current session still applies it.
  }
  if (!locked) applyTheme(resolvePreference(pref));
  for (const fn of listeners) fn(pref);
}

const listeners = new Set<(pref: ThemePreference) => void>();

/** Applies the saved preference and keeps following the OS while it's "system". */
export function startThemeSync(): () => void {
  if (!locked) applyTheme(resolvePreference(getThemePreference()));
  const media = window.matchMedia("(prefers-color-scheme: light)");
  const onChange = () => {
    if (getThemePreference() === "system" && !locked) {
      applyTheme(systemTheme());
      for (const fn of listeners) fn("system");
    }
  };
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** Current preference plus the theme it resolves to, kept in sync. */
export function useTheme(): {
  preference: ThemePreference;
  theme: Theme;
  setPreference: (pref: ThemePreference) => void;
} {
  const [preference, setPref] = useState<ThemePreference>(getThemePreference);
  const [theme, setTheme] = useState<Theme>(currentTheme);

  useEffect(() => {
    const sync = () => {
      setPref(getThemePreference());
      setTheme(currentTheme());
    };
    listeners.add(sync);
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    sync();
    return () => {
      listeners.delete(sync);
      observer.disconnect();
    };
  }, []);

  return { preference, theme, setPreference: setThemePreference };
}
