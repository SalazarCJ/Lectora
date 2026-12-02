import { eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { books, readingProgress } from '@/db/schema';

/**
 * Acciones del usuario sobre un libro desde la estantería. Todas marcan `dirty` y
 * `updated_at` para que el CloudSyncService (Paso 4) las suba con last-write-wins.
 */
export const BookActions = {
  async setFavorite(bookId: string, isFavorite: boolean) {
    await db.update(books).set({ isFavorite, updatedAt: Date.now(), dirty: true }).where(eq(books.id, bookId));
  },

  async markFinished(bookId: string) {
    const now = Date.now();
    const book = await db.select({ totalPages: books.totalPages }).from(books).where(eq(books.id, bookId)).get();
    const existing = await db.select().from(readingProgress).where(eq(readingProgress.bookId, bookId)).get();
    const total = existing?.totalPages ?? book?.totalPages ?? null;

    await db.update(books).set({ status: 'finished', updatedAt: now, dirty: true }).where(eq(books.id, bookId));
    await db
      .insert(readingProgress)
      .values({
        bookId,
        currentPage: total ?? existing?.currentPage ?? 0,
        totalPages: total,
        percentage: 100,
        lastReadAt: existing?.lastReadAt ?? now,
        updatedAt: now,
        dirty: true,
      })
      .onConflictDoUpdate({
        target: readingProgress.bookId,
        set: { percentage: 100, currentPage: total ?? existing?.currentPage ?? 0, updatedAt: now, dirty: true },
      });
  },

  /** Vuelve a "No leído" y reinicia el progreso (se conserva la posición de subrayados y notas). */
  async markUnread(bookId: string) {
    const now = Date.now();
    await db.update(books).set({ status: 'unread', updatedAt: now, dirty: true }).where(eq(books.id, bookId));
    await db
      .update(readingProgress)
      .set({ percentage: 0, currentPage: 0, epubCfi: null, chapterHref: null, updatedAt: now, dirty: true })
      .where(eq(readingProgress.bookId, bookId));
  },
};
