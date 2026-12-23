/** Look and feel. The default is GoodCash's own Purple sand style; every colour can be changed. */
export interface GoodCashTheme {
  /** Page/panel background */
  background?: string;
  /** Cards and inputs */
  surface?: string;
  /** Text */
  ink?: string;
  /** Borders and dividers */
  line?: string;
  /** Main buttons */
  accent?: string;
  /** Text on main buttons */
  accentInk?: string;
  /** Highlights (amount chips) */
  highlight?: string;
  /** Success */
  success?: string;
  /** Cards that need a look (money that came back) */
  warn?: string;
  warnLine?: string;
  /** Corner radius in px */
  radius?: number;
  /** CSS font-family. Defaults to the app's system font stack (no web fonts are loaded for you). */
  font?: string;
  /** 'auto' follows the device setting */
  mode?: 'light' | 'dark' | 'auto';
}

export const LIGHT: Required<Omit<GoodCashTheme, 'mode'>> = {
  background: '#f5f4fd',
  surface: '#ffffff',
  ink: '#1c1434',
  line: '#d8d1fd',
  accent: '#7145d2',
  accentInk: '#ffffff',
  highlight: '#ebe8fe',
  success: '#d9f9e8',
  warn: '#fff1bf',
  warnLine: '#f0d98a',
  radius: 20,
  font: 'Manrope, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Inter, Arial, sans-serif',
};

export const DARK: Partial<GoodCashTheme> = {
  background: '#161127',
  surface: '#231c3d',
  ink: '#f1eefb',
  line: '#3a3058',
  accent: '#7145d2',
  accentInk: '#ffffff',
  highlight: '#2f2650',
  success: '#1d4636',
  warn: '#4a3b12',
  warnLine: '#6b561c',
};

export function themeVars(t: GoodCashTheme = {}, dark = false): Record<string, string> {
  const base = { ...LIGHT, ...(dark ? DARK : {}), ...stripUndefined(t) };
  return {
    '--gcw-bg': base.background,
    '--gcw-surface': base.surface,
    '--gcw-ink': base.ink,
    '--gcw-line': base.line,
    '--gcw-accent': base.accent,
    '--gcw-accent-ink': base.accentInk,
    '--gcw-highlight': base.highlight,
    '--gcw-success': base.success,
    '--gcw-warn': base.warn,
    '--gcw-warn-line': base.warnLine,
    '--gcw-radius': `${base.radius}px`,
    '--gcw-font': base.font,
  };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== undefined && k !== 'mode')) as Partial<T>;
}
