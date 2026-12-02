import { eq } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import { books, readingProgress, readingSessions } from '@/db/schema';
import { getDeviceId } from '@/lib/device';
import { prefs } from '@/lib/storage';

import { clampPercentage, nextStatus, pickNewest, type ReaderPosition } from './progress-math.ts';

type StoredPosition = ReaderPosition & { savedAt: number };

const hotKey = (bookId: string) => `progress.${bookId}`;

/**
 * Persistencia del progreso en dos niveles:
 *  - "Caliente": MMKV, en cada cambio de página (escritura síncrona de microsegundos).
 *    Si la app muere sin llegar a SQLite, al reabrir se recupera de aquí.
 *  - "Fría": SQLite con debounce (y al pasar a segundo plano). Es la que se sincroniza.
 */
export const ProgressStore = {
  writeHot(bookId: string, pos: ReaderPosition) {
    const stored: StoredPosition = { ...pos, savedAt: Date.now() };
    prefs.set(hotKey(bookId), JSON.stringify(stored));
  },

  /** Posición inicial al abrir un libro: la más reciente entre MMKV y SQLite. */
  loadInitial(bookId: string): StoredPosition | null {
    let hot: StoredPosition | null = null;
    try {
      const raw = prefs.getString(hotKey(bookId));
      hot = raw ? (JSON.parse(raw) as StoredPosition) : null;
    } catch {
      hot = null;
    }

    const row = db.select().from(readingProgress).where(eq(readingProgress.bookId, bookId)).get();
    const cold: StoredPosition | null =
      row && row.deletedAt == null
        ? {
            page: Math.max(1, row.currentPage),
            totalPages: row.totalPages,
            percentage: row.percentage,
            cfi: row.epubCfi,
            chapterHref: row.chapterHref,
            savedAt: row.updatedAt,
          }
        : null;

    return pickNewest(hot, cold);
  },

  /** Escribe en SQLite: progreso + estado del libro (+ total de páginas si se acaba de conocer). */
  async persist(bookId: string, pos: ReaderPosition) {
    const now = Date.now();
    const percentage = clampPercentage(pos.percentage);
    const values = {
      currentPage: Math.max(0, Math.round(pos.page)),
      totalPages: pos.totalPages,
      percentage,
      epubCfi: pos.cfi ?? null,
      chapterHref: pos.chapterHref ?? null,
      lastReadAt: now,
      deviceId: getDeviceId(),
      updatedAt: now,
      deletedAt: null,
      dirty: true,
    };
    await db
      .insert(readingProgress)
      .values({ bookId, ...values })
      .onConflictDoUpdate({ target: readingProgress.bookId, set: values });

    const book = db
      .select({ status: books.status, totalPages: books.totalPages })
      .from(books)
      .where(eq(books.id, bookId))
      .get();
    if (!book) return;
    const status = nextStatus(book.status, { ...pos, percentage });
    const totalChanged = pos.totalPages != null && pos.totalPages !== book.totalPages;
    if (status !== book.status || totalChanged) {
      await db
        .update(books)
        .set({
          status,
          ...(totalChanged ? { totalPages: pos.totalPages } : {}),
          updatedAt: now,
          dirty: true,
        })
        .where(eq(books.id, bookId));
    }
  },

  async recordSession(session: {
    bookId: string;
    startedAt: number;
    endedAt: number;
    startPage: number;
    endPage: number;
    pagesRead: number;
  }) {
    await db.insert(readingSessions).values({
      id: randomUUID(),
      ...session,
      durationMs: session.endedAt - session.startedAt,
      deviceId: getDeviceId(),
      dirty: true,
    });
  },
};
