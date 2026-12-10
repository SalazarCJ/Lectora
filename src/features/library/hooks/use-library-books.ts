import { and, eq, isNull } from 'drizzle-orm';
import { useIsFocused } from 'expo-router';

import { db } from '@/db/client';
import { books, readingProgress } from '@/db/schema';
import { useLiveSelect } from '@/db/use-live-select';

import { cleanDisplayText, displayTextOr } from '../parsers/display-text.ts';
import { type LibraryItem } from '../selectors/library-selectors.ts';

const EMPTY: LibraryItem[] = [];

async function loadLibrary(): Promise<LibraryItem[]> {
  const rows = await db
    .select({
      id: books.id,
      title: books.title,
      author: books.author,
      fileName: books.fileName,
      format: books.format,
      status: books.status,
      isFavorite: books.isFavorite,
      isMissing: books.isMissing,
      rootId: books.rootId,
      relativePath: books.relativePath,
      totalPages: books.totalPages,
      addedAt: books.addedAt,
      coverPath: books.coverPath,
      coverKind: books.coverKind,
      pCurrentPage: readingProgress.currentPage,
      pTotalPages: readingProgress.totalPages,
      pPercentage: readingProgress.percentage,
      pLastReadAt: readingProgress.lastReadAt,
      pDeletedAt: readingProgress.deletedAt,
    })
    .from(books)
    .leftJoin(readingProgress, eq(readingProgress.bookId, books.id))
    // Los ocultos por el usuario no salen en la estantería (se gestionan en Carpetas escaneadas)
    .where(and(isNull(books.deletedAt), eq(books.isHidden, false)))
    .all();

  return rows.map(({ pCurrentPage, pTotalPages, pPercentage, pLastReadAt, pDeletedAt, ...b }) => ({
    ...b,
    // Títulos guardados antes de la limpieza (o con caracteres que salen como recuadro)
    title: displayTextOr(b.title, b.fileName),
    author: cleanDisplayText(b.author) || null,
    progress:
      pPercentage != null && pDeletedAt == null
        ? {
            currentPage: pCurrentPage ?? 0,
            totalPages: pTotalPages,
            percentage: pPercentage,
            lastReadAt: pLastReadAt,
          }
        : null,
  }));
}

/**
 * Todos los libros con su progreso; se refresca solo al cambiar `books` o `reading_progress`,
 * y solo mientras la biblioteca está en pantalla (al volver del lector se recarga una vez).
 */
export function useLibraryBooks() {
  const focused = useIsFocused();
  return useLiveSelect(loadLibrary, ['books', 'reading_progress'], EMPTY, { paused: !focused });
}
