/**
 * Ergonomía de lectura: zonas táctiles para pasar página y temporizador de sueño.
 * Lógica pura (sin React), probada en Node.
 */

// --- Zonas táctiles -----------------------------------------------------------------

/**
 * - sides: izquierda = anterior, derecha = siguiente.
 * - inverted: al revés (cómodo con la mano izquierda).
 * - forward: los dos lados avanzan (lectura con una mano, sin tener que cruzar la pantalla).
 * - off: tocar solo muestra u oculta el menú.
 */
export type TapZoneMode = 'sides' | 'inverted' | 'forward' | 'off';
export type TapAction = 'prev' | 'next' | 'menu';

export const TAP_ZONE_MODES: { id: TapZoneMode; label: string }[] = [
  { id: 'sides', label: 'Lados' },
  { id: 'inverted', label: 'Invertido' },
  { id: 'forward', label: 'Ambos avanzan' },
  { id: 'off', label: 'No' },
];

/** Ancho de cada zona lateral (el centro, el resto, abre el menú). */
export const SIDE_ZONE = 0.3;

export function tapAction(x: number | null, width: number, mode: TapZoneMode): TapAction {
  if (mode === 'off' || x == null || !(width > 0)) return 'menu';
  const f = x / width;
  const side = f < SIDE_ZONE ? 'left' : f > 1 - SIDE_ZONE ? 'right' : null;
  if (!side) return 'menu';
  if (mode === 'forward') return 'next';
  if (mode === 'inverted') return side === 'left' ? 'next' : 'prev';
  return side === 'left' ? 'prev' : 'next';
}

/**
 * En lectura de derecha a izquierda (manga) "siguiente" está a la izquierda: se invierten
 * las zonas para que tocar el lado hacia el que se avanza pase de página.
 */
export function applyReadingDirection(action: TapAction, rtl: boolean): TapAction {
  if (!rtl || action === 'menu') return action;
  return action === 'next' ? 'prev' : 'next';
}

// --- Temporizador de sueño ----------------------------------------------------------

export type SleepOption = 15 | 30 | 45 | 60 | 'chapter';

export const SLEEP_OPTIONS: { id: SleepOption; label: string }[] = [
  { id: 15, label: '15 min' },
  { id: 30, label: '30 min' },
  { id: 45, label: '45 min' },
  { id: 60, label: '1 h' },
  { id: 'chapter', label: 'Fin del capítulo' },
];

export type SleepTimer =
  | { kind: 'time'; minutes: number; endsAt: number }
  | { kind: 'chapter'; chapter: string };

export function startSleepTimer(option: SleepOption, now: number, chapter: string | null): SleepTimer | null {
  if (option === 'chapter') return chapter ? { kind: 'chapter', chapter } : null;
  return { kind: 'time', minutes: option, endsAt: now + option * 60_000 };
}

export function sleepTimerExpired(timer: SleepTimer, now: number, chapter: string | null): boolean {
  if (timer.kind === 'time') return now >= timer.endsAt;
  return chapter != null && chapter !== timer.chapter;
}

/** "12:05" para mostrar el tiempo restante. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Clave del capítulo actual: el href en EPUB; en PDF/TXT, la última entrada del índice
 * cuya página ya se alcanzó. null si no se puede saber (sin índice).
 */
export function chapterKeyAt(
  pos: { page: number; chapterHref?: string | null } | null,
  toc: { page?: number }[],
): string | null {
  if (!pos) return null;
  if (pos.chapterHref) return pos.chapterHref;
  let key: string | null = null;
  toc.forEach((t, i) => {
    if (t.page != null && t.page <= pos.page) key = `toc:${i}`;
  });
  if (key == null && toc.some((t) => t.page != null)) key = 'toc:start';
  return key;
}

// --- Encuadre del PDF ---------------------------------------------------------------

/** Por debajo de este ancho (móvil en vertical) la página ocupa todo el ancho. */
export const PDF_INSET_MIN_WIDTH = 600;

/**
 * Margen lateral (en dp, a cada lado) alrededor de la página PDF ajustada al ancho.
 * En móvil es 0: los PDF ya traen su propio margen blanco y cada punto de ancho cuenta
 * para leer. En tablet o en horizontal se deja un margen moderado para que la página se
 * vea como una hoja centrada y no pegada a los bordes.
 */
export function pdfSideInset(containerWidth: number): number {
  if (!(containerWidth >= PDF_INSET_MIN_WIDTH)) return 0;
  return Math.min(48, Math.max(16, Math.round(containerWidth * 0.04)));
}
