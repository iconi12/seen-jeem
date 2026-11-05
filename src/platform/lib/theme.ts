import { useSyncExternalStore } from 'react';

/**
 * Dark or light.
 *
 * The theme is one attribute on <html> — `data-theme="light"` — and every
 * colour on the site follows from it through tokens.css. Dark is the
 * default (the site is designed dark); the visitor's choice is remembered
 * in localStorage.
 *
 * index.html applies the saved choice with a tiny inline script BEFORE the
 * app loads, so a light-theme visitor never sees a dark flash. The key and
 * the logic there must stay in step with this file.
 */

export type Theme = 'dark' | 'light';

export const THEME_KEY = 'fitna:theme';

const THEME_COLOR: Record<Theme, string> = {
  dark: '#050607',
  light: '#f6f7f9',
};

function read(): Theme {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

const listeners = new Set<() => void>();

export function setTheme(theme: Theme): void {
  const root = document.documentElement;
  // Animate the change only while switching, never on page load.
  root.classList.add('theme-switching');
  root.dataset.theme = theme;
  window.setTimeout(() => root.classList.remove('theme-switching'), 300);

  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Private mode or storage blocked: the switch still works for this visit.
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The current theme, re-rendering when it changes. */
export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, read, () => 'dark' as Theme);
  return [theme, setTheme];
}
