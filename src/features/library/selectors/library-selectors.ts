/**
 * Lógica pura de la estantería: estado de lectura, etiquetas de progreso, filtros,
 * búsqueda y orden. Sin React ni SQLite, para poder probarla en Node.
 */
import { type BookFormat, isImageBook } from '../parsers/formats.ts';

export type ReadingState = 'unread' | 'reading' | 'finished';
export type LibraryFilter = 'all' | 'reading' | 'unread' | 'finished' | 'favorites' | 'comics';

export const LIBRARY_FILTERS: { key: LibraryFilter; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'reading', label: 'Leyendo' },
  { key: 'unread', label: 'No leídos' },
  { key: 'finished', label: 'Completados' },
  { key: 'favorites', label: 'Favoritos' },
  { key: 'comics', label: 'Cómics e imágenes' },
];

export type LibraryItem = {
  id: string;
  title: string;
  author: string | null;
  fileName: string;
  format: BookFormat;
  status: 'unread' | 'reading' | 'finished';
  isFavorite: boolean;
  isMissing: boolean;
  /** Carpeta escaneada y ruta dentro de ella (para "Ver carpeta" en el menú del libro). */
  rootId?: string | null;
  relativePath?: string;
  totalPages: number | null;
  addedAt: number;
  coverPath: string | null;
  coverKind: 'pending' | 'extracted' | 'generated';
  progress: {
    currentPage: number;
    totalPages: number | null;
    percentage: number;
    lastReadAt: number | null;
  } | null;
};

/**
 * "Terminado" lo decide el usuario o el lector (status). Si no, cualquier avance > 0
 * cuenta como "Leyendo", aunque el status aún diga "unread".
 */
export function readingStateOf(item: LibraryItem): ReadingState {
  if (item.status === 'finished') return 'finished';
  if ((item.progress?.percentage ?? 0) > 0) return 'reading';
  return item.status === 'reading' ? 'reading' : 'unread';
}

/** Porcentaje entero para mostrar: nunca "0%" si ya empezó, ni "100%" si no terminó. */
export function percentOf(item: LibraryItem): number {
  const state = readingStateOf(item);
  if (state === 'finished') return 100;
  const p = item.progress?.percentage ?? 0;
  if (p <= 0) return 0;
  return Math.min(99, Math.max(1, Math.round(p)));
}

export function totalPagesOf(item: LibraryItem): number | null {
  return item.progress?.totalPages ?? item.totalPages ?? null;
}

/** "Pág. 128 de 304", "304 págs." o null si aún no se conoce la longitud. */
export function pageLabelOf(item: LibraryItem): string | null {
  const total = totalPagesOf(item);
  const state = readingStateOf(item);
  if (state === 'reading' && item.progress) {
    const current = Math.max(1, item.progress.currentPage);
    return total ? `Pág. ${Math.min(current, total)} de ${total}` : `Pág. ${current}`;
  }
  return total ? `${total} págs.` : null;
}

/** Página donde se quedó el lector (null si aún no lo empezó o lo terminó). */
export function resumePageOf(item: LibraryItem): { page: number; total: number | null } | null {
  if (readingStateOf(item) !== 'reading' || !item.progress) return null;
  const total = totalPagesOf(item);
  const page = Math.max(1, item.progress.currentPage);
  return { page: total ? Math.min(page, total) : page, total };
}

const DAY_MS = 86_400_000;

/** "Hoy", "Ayer", "Hace 3 días" o la fecha; null si nunca se ha leído. */
export function lastReadLabelOf(item: LibraryItem, now = Date.now()): string | null {
  const at = item.progress?.lastReadAt;
  if (!at) return null;
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const days = Math.ceil((startOfToday.getTime() - at) / DAY_MS);
  if (days <= 0) return 'Hoy';
  if (days === 1) return 'Ayer';
  if (days < 7) return `Hace ${days} días`;
  const d = new Date(at);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

/** Minúsculas y sin tildes: "García" encuentra "garcia". */
export function normalizeForSearch(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function matchesFilter(item: LibraryItem, filter: LibraryFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'favorites':
      return item.isFavorite;
    case 'comics':
      return isImageBook(item.format);
    default:
      return readingStateOf(item) === filter;
  }
}

/** Todas las palabras de la búsqueda deben aparecer en título, autor o nombre de archivo. */
export function matchesQuery(item: LibraryItem, query: string): boolean {
  const terms = normalizeForSearch(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const haystack = normalizeForSearch(`${item.title} ${item.author ?? ''} ${item.fileName}`);
  return terms.every((t) => haystack.includes(t));
}

/**
 * Orden: primero lo leído más recientemente, luego lo añadido más recientemente,
 * y los no disponibles (archivo desaparecido) al final.
 */
export function compareItems(a: LibraryItem, b: LibraryItem): number {
  if (a.isMissing !== b.isMissing) return a.isMissing ? 1 : -1;
  const ra = a.progress?.lastReadAt ?? 0;
  const rb = b.progress?.lastReadAt ?? 0;
  if (ra !== rb) return rb - ra;
  if (a.addedAt !== b.addedAt) return b.addedAt - a.addedAt;
  return a.title.localeCompare(b.title, 'es', { sensitivity: 'base' });
}

export function selectLibrary(items: LibraryItem[], filter: LibraryFilter, query: string): LibraryItem[] {
  return items.filter((i) => matchesFilter(i, filter) && matchesQuery(i, query)).sort(compareItems);
}

export function countByFilter(items: LibraryItem[]): Record<LibraryFilter, number> {
  const counts: Record<LibraryFilter, number> = {
    all: 0,
    reading: 0,
    unread: 0,
    finished: 0,
    favorites: 0,
    comics: 0,
  };
  for (const i of items) {
    counts.all++;
    counts[readingStateOf(i)]++;
    if (i.isFavorite) counts.favorites++;
    if (isImageBook(i.format)) counts.comics++;
  }
  return counts;
}
