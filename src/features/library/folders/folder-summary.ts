/**
 * Agrupa los libros por carpeta escaneada para la pantalla "Carpetas escaneadas".
 * Lógica pura, probada en Node.
 */
import { type BookFormat } from '../parsers/formats.ts';

export type FolderRootInfo = { id: string; uri: string; label: string; lastScanAt: number | null };

export type FolderBook = {
  id: string;
  title: string;
  author: string | null;
  fileName: string;
  relativePath: string;
  format: BookFormat;
  rootId: string | null;
  isMissing: boolean;
  isHidden: boolean;
  missingSince: number | null;
};

export type FolderSection = {
  /** id de la carpeta, o `orphans` para libros que ya no tienen carpeta. */
  key: string;
  root: FolderRootInfo | null;
  label: string;
  books: FolderBook[];
  total: number;
  hidden: number;
  missing: number;
};

export const ORPHANS_KEY = 'orphans';

export function summarizeFolders(roots: FolderRootInfo[], books: FolderBook[]): FolderSection[] {
  const byRoot = new Map<string, FolderBook[]>();
  const known = new Set(roots.map((r) => r.id));
  for (const b of books) {
    const key = b.rootId && known.has(b.rootId) ? b.rootId : ORPHANS_KEY;
    const list = byRoot.get(key);
    if (list) list.push(b);
    else byRoot.set(key, [b]);
  }

  const section = (key: string, root: FolderRootInfo | null, label: string): FolderSection => {
    const list = (byRoot.get(key) ?? []).sort((a, b) =>
      a.relativePath.localeCompare(b.relativePath, 'es', { numeric: true, sensitivity: 'base' }),
    );
    return {
      key,
      root,
      label,
      books: list,
      total: list.length,
      hidden: list.filter((b) => b.isHidden).length,
      missing: list.filter((b) => b.isMissing).length,
    };
  };

  const sections = [...roots]
    .sort((a, b) => a.label.localeCompare(b.label, 'es', { sensitivity: 'base' }))
    .map((r) => section(r.id, r, r.label));
  if (byRoot.has(ORPHANS_KEY)) sections.push(section(ORPHANS_KEY, null, 'Sin carpeta'));
  return sections;
}

/** Libros movidos o eliminados del almacenamiento, los más recientes primero. */
export function missingBooks(books: FolderBook[]): FolderBook[] {
  return books.filter((b) => b.isMissing).sort((a, b) => (b.missingSince ?? 0) - (a.missingSince ?? 0));
}

/** "Carpeta › Subcarpeta" del libro dentro de su carpeta escaneada ('' si está en la raíz). */
export function parentPathOf(relativePath: string): string {
  const i = relativePath.lastIndexOf('/');
  return i < 0 ? '' : relativePath.slice(0, i).split('/').join(' › ');
}
