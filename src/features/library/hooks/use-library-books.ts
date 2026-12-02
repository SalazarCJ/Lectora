import { eq, isNull } from 'drizzle-orm';

import { db } from '@/db/client';
import { books, readingProgress } from '@/db/schema';
import { useLiveSelect } from '@/db/use-live-select';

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
      totalPages: books.totalPages,
      addedAt: books.addedAt,
      coverPath: books.coverPath,
      coverKind: books.coverKind,
      cloudBackup: books.cloudBackup,
      dirty: books.dirty,
      pCurrentPage: readingProgress.currentPage,
      pTotalPages: readingProgress.totalPages,
      pPercentage: readingProgress.percentage,
      pLastReadAt: readingProgress.lastReadAt,
      pDeletedAt: readingProgress.deletedAt,
    })
    .from(books)
    .leftJoin(readingProgress, eq(readingProgress.bookId, books.id))
    .where(isNull(books.deletedAt))
    .all();

  return rows.map(({ pCurrentPage, pTotalPages, pPercentage, pLastReadAt, pDeletedAt, ...b }) => ({
    ...b,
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

/** Todos los libros con su progreso; se refresca solo al cambiar `books` o `reading_progress`. */
export function useLibraryBooks() {
  return useLiveSelect(loadLibrary, ['books', 'reading_progress'], EMPTY);
}
