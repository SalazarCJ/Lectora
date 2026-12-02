/** Lógica pura de progreso (probada en Node). */

export type ReaderPosition = {
  /** Página 1-based (en EPUB, "página" = location de epub.js). */
  page: number;
  totalPages: number | null;
  /** 0–100 */
  percentage: number;
  cfi?: string | null;
  chapterHref?: string | null;
  /** El motor indica que se llegó al final (última página / atEnd de epub.js). */
  atEnd?: boolean;
};

export type BookStatus = 'unread' | 'reading' | 'finished';

/** Umbral para dar un libro por terminado sin necesidad de pasar la última página. */
export const FINISHED_THRESHOLD = 99.5;

/**
 * Estado del libro tras una nueva posición. Un libro terminado sigue terminado aunque
 * se relea desde el principio (solo el usuario lo vuelve a "No leído").
 */
export function nextStatus(current: BookStatus, pos: ReaderPosition): BookStatus {
  if (current === 'finished') return 'finished';
  if (pos.atEnd || pos.percentage >= FINISHED_THRESHOLD) return 'finished';
  if (pos.percentage > 0 || pos.page > 1) return 'reading';
  return current;
}

export function clampPercentage(p: number): number {
  if (!Number.isFinite(p)) return 0;
  return Math.min(100, Math.max(0, p));
}

/** Porcentaje a partir de página/total cuando el motor no lo da (PDF, CBZ, TXT). */
export function percentageFromPage(page: number, total: number | null): number {
  if (!total || total <= 0) return 0;
  if (total === 1) return page >= 1 ? 100 : 0;
  // Página 1 = 0 %, última página = 100 %
  return clampPercentage(((page - 1) / (total - 1)) * 100);
}

/** Elige entre la copia "caliente" (MMKV) y la de SQLite: gana la más reciente. */
export function pickNewest<T extends { savedAt: number }>(a: T | null, b: T | null): T | null {
  if (!a) return b;
  if (!b) return a;
  return a.savedAt >= b.savedAt ? a : b;
}

/** Sesión de lectura válida para estadísticas: al menos 15 s y nunca negativa. */
export const MIN_SESSION_MS = 15_000;

export function sessionPagesRead(startPage: number, maxPage: number): number {
  return Math.max(0, maxPage - startPage);
}

/**
 * Divide un texto plano en "páginas" de ~`size` caracteres, cortando en saltos de
 * párrafo o, si no hay, en espacios. Así "Pág. X de Y" es estable entre dispositivos.
 */
export function paginateText(text: string, size = 1800): string[] {
  const pages: string[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + size);
    if (end < text.length) {
      const window = text.slice(i + Math.floor(size * 0.6), end);
      const para = window.lastIndexOf('\n\n');
      const line = window.lastIndexOf('\n');
      const space = window.lastIndexOf(' ');
      const cut = para >= 0 ? para + 2 : line >= 0 ? line + 1 : space >= 0 ? space + 1 : -1;
      if (cut >= 0) end = i + Math.floor(size * 0.6) + cut;
    }
    pages.push(text.slice(i, end).replace(/^\n+/, ''));
    i = end;
  }
  return pages.length ? pages : [''];
}
