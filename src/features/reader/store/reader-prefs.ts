import { useMemo } from 'react';
import { useMMKVNumber, useMMKVString } from 'react-native-mmkv';

import { prefs } from '@/lib/storage';

import { type ComicView, DEFAULT_COMIC_VIEW, sanitizeComicView } from '../services/comic-layout.ts';
import { TAP_ZONE_MODES, type TapZoneMode } from '../services/ergonomics.ts';
import { READER_THEMES, type ReaderTheme, type ReaderThemeId } from '../theme/reader-themes.ts';

const THEME_KEY = 'reader.theme';

/** Tema del lector, persistido en MMKV y compartido por todos los libros. */
export function useReaderTheme(): [ReaderTheme, (id: ReaderThemeId) => void] {
  const [id, setId] = useMMKVString(THEME_KEY, prefs);
  const theme = READER_THEMES[(id as ReaderThemeId) ?? 'light'] ?? READER_THEMES.light;
  return [theme, (next) => setId(next)];
}

// --- Tipografía -------------------------------------------------------------------

export type ReaderFontFamily = 'original' | 'serif' | 'sans' | 'dyslexic';

export const FONT_FAMILIES: { id: ReaderFontFamily; label: string }[] = [
  { id: 'original', label: 'Original' },
  { id: 'serif', label: 'Serif' },
  { id: 'sans', label: 'Sans' },
  { id: 'dyslexic', label: 'OpenDyslexic' },
];

export type Typography = {
  /** Porcentaje del tamaño base: 70–200 */
  fontSize: number;
  /** Interlineado: 1.2–2.2 */
  lineHeight: number;
  /** Margen lateral en px: 0–48 */
  margin: number;
  fontFamily: ReaderFontFamily;
};

export const TYPOGRAPHY_LIMITS = {
  fontSize: { min: 70, max: 200, step: 10 },
  lineHeight: { min: 1.2, max: 2.2, step: 0.1 },
  margin: { min: 0, max: 48, step: 4 },
} as const;

const DEFAULTS: Typography = { fontSize: 100, lineHeight: 1.6, margin: 16, fontFamily: 'original' };

export function useTypography(): [Typography, (patch: Partial<Typography>) => void] {
  const [fontSize, setFontSize] = useMMKVNumber('reader.fontSize', prefs);
  const [lineHeight, setLineHeight] = useMMKVNumber('reader.lineHeight', prefs);
  const [margin, setMargin] = useMMKVNumber('reader.margin', prefs);
  const [fontFamily, setFontFamily] = useMMKVString('reader.fontFamily', prefs);

  // Memo: el objeto solo cambia si cambia algún valor (los motores reaccionan a él)
  const value = useMemo<Typography>(
    () => ({
      fontSize: fontSize ?? DEFAULTS.fontSize,
      lineHeight: lineHeight ?? DEFAULTS.lineHeight,
      margin: margin ?? DEFAULTS.margin,
      fontFamily: (FONT_FAMILIES.some((f) => f.id === fontFamily) ? fontFamily : DEFAULTS.fontFamily) as ReaderFontFamily,
    }),
    [fontSize, lineHeight, margin, fontFamily],
  );

  const update = (patch: Partial<Typography>) => {
    const clamp = (v: number, { min, max }: { min: number; max: number }) =>
      Math.round(Math.min(max, Math.max(min, v)) * 10) / 10;
    if (patch.fontSize != null) setFontSize(clamp(patch.fontSize, TYPOGRAPHY_LIMITS.fontSize));
    if (patch.lineHeight != null) setLineHeight(clamp(patch.lineHeight, TYPOGRAPHY_LIMITS.lineHeight));
    if (patch.margin != null) setMargin(clamp(patch.margin, TYPOGRAPHY_LIMITS.margin));
    if (patch.fontFamily != null) setFontFamily(patch.fontFamily);
  };

  return [value, update];
}

// --- Brillo y TTS -------------------------------------------------------------------

/** Brillo propio del lector (0.05–1) o undefined = usar el del sistema. */
export function useReaderBrightnessPref() {
  return useMMKVNumber('reader.brightness', prefs);
}

// --- Zonas táctiles ---------------------------------------------------------------------

/** Cómo se pasa página al tocar los lados (por defecto: izquierda atrás, derecha adelante). */
export function useTapZoneMode(): [TapZoneMode, (m: TapZoneMode) => void] {
  const [mode, setMode] = useMMKVString('reader.tapZones', prefs);
  const valid = TAP_ZONE_MODES.some((m) => m.id === mode) ? (mode as TapZoneMode) : 'sides';
  return [valid, (m) => setMode(m)];
}

export const SPEECH_RATES = [0.75, 1, 1.25, 1.5, 2] as const;

export function useSpeechRate(): [number, (r: number) => void] {
  const [rate, setRate] = useMMKVNumber('reader.speechRate', prefs);
  return [rate ?? 1, (r) => setRate(r)];
}

// --- Vista de páginas (cómics / PDF) -----------------------------------------------------

const LAST_VIEW_KEY = 'reader.view';

function parseView(raw: string | undefined): ComicView | null {
  if (!raw) return null;
  try {
    return sanitizeComicView(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Vista de páginas de ESTE libro (un manga puede ir de derecha a izquierda y un cómic
 * europeo no). Un libro nuevo hereda la última vista que el usuario eligió.
 */
export function useComicView(bookId: string): [ComicView, (patch: Partial<ComicView>) => void] {
  const [own, setOwn] = useMMKVString(`reader.view.${bookId}`, prefs);
  const [last, setLast] = useMMKVString(LAST_VIEW_KEY, prefs);
  const view = useMemo(() => parseView(own) ?? parseView(last) ?? DEFAULT_COMIC_VIEW, [own, last]);
  const update = (patch: Partial<ComicView>) => {
    const next = JSON.stringify(sanitizeComicView({ ...view, ...patch }));
    setOwn(next);
    setLast(next);
  };
  return [view, update];
}

// --- Orientación de la pantalla ----------------------------------------------------------

export type OrientationLockPref = 'auto' | 'portrait' | 'landscape';

export const ORIENTATION_LOCKS: { id: OrientationLockPref; label: string }[] = [
  { id: 'auto', label: 'Automática' },
  { id: 'portrait', label: 'Vertical' },
  { id: 'landscape', label: 'Horizontal' },
];

export function useOrientationLockPref(): [OrientationLockPref, (o: OrientationLockPref) => void] {
  const [value, setValue] = useMMKVString('reader.orientation', prefs);
  const valid = ORIENTATION_LOCKS.some((o) => o.id === value) ? (value as OrientationLockPref) : 'auto';
  return [valid, (o) => setValue(o)];
}
