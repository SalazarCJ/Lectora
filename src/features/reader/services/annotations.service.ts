import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { db } from '@/db/client';
import { type Bookmark, bookmarks, books, type Highlight, type HighlightColor, highlights } from '@/db/schema';

import { annotationsToMarkdown, exportFileName } from './reader-tools.ts';

/**
 * Subrayados, notas y marcadores. Todo cambio marca `dirty` + `updated_at` (sync LWW) y
 * los borrados son lógicos (`deleted_at`) para que se propaguen a otros dispositivos.
 */
export const AnnotationsService = {
  listHighlights(bookId: string): Highlight[] {
    return db
      .select()
      .from(highlights)
      .where(and(eq(highlights.bookId, bookId), isNull(highlights.deletedAt)))
      .all();
  },

  listBookmarks(bookId: string): Bookmark[] {
    return db
      .select()
      .from(bookmarks)
      .where(and(eq(bookmarks.bookId, bookId), isNull(bookmarks.deletedAt)))
      .all();
  },

  async addHighlight(input: {
    bookId: string;
    text: string | null;
    color: HighlightColor;
    page: number | null;
    epubCfiRange?: string | null;
    note?: string | null;
  }): Promise<Highlight> {
    const now = Date.now();
    const row: Highlight = {
      id: randomUUID(),
      bookId: input.bookId,
      epubCfiRange: input.epubCfiRange ?? null,
      page: input.page,
      text: input.text,
      color: input.color,
      note: input.note ?? null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      dirty: true,
    };
    await db.insert(highlights).values(row);
    return row;
  },

  async updateHighlight(id: string, patch: { note?: string | null; color?: HighlightColor }) {
    await db
      .update(highlights)
      .set({ ...patch, updatedAt: Date.now(), dirty: true })
      .where(eq(highlights.id, id));
  },

  async deleteHighlight(id: string) {
    const now = Date.now();
    await db.update(highlights).set({ deletedAt: now, updatedAt: now, dirty: true }).where(eq(highlights.id, id));
  },

  /** Marcador en la página actual: si ya existe se quita, si no se crea. Devuelve el nuevo estado. */
  async toggleBookmark(bookId: string, page: number, cfi: string | null, label: string | null): Promise<boolean> {
    const existing = this.listBookmarks(bookId).find((b) => b.page === page);
    const now = Date.now();
    if (existing) {
      await db
        .update(bookmarks)
        .set({ deletedAt: now, updatedAt: now, dirty: true })
        .where(eq(bookmarks.id, existing.id));
      return false;
    }
    await db.insert(bookmarks).values({
      id: randomUUID(),
      bookId,
      page,
      epubCfi: cfi,
      label,
      createdAt: now,
      updatedAt: now,
      dirty: true,
    });
    return true;
  },

  async deleteBookmark(id: string) {
    const now = Date.now();
    await db.update(bookmarks).set({ deletedAt: now, updatedAt: now, dirty: true }).where(eq(bookmarks.id, id));
  },

  /** Genera el Markdown y abre la hoja de compartir del sistema (guardar en Archivos, email…). */
  async exportMarkdown(bookId: string): Promise<void> {
    const book = db.select({ title: books.title, author: books.author }).from(books).where(eq(books.id, bookId)).get();
    if (!book) return;
    const md = annotationsToMarkdown(book, this.listHighlights(bookId), this.listBookmarks(bookId));
    const file = new File(Paths.cache, exportFileName(book.title));
    if (file.exists) file.delete();
    await file.write(md);
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, {
        mimeType: 'text/markdown',
        UTI: 'net.daringfireball.markdown',
        dialogTitle: `Notas de ${book.title}`,
      });
    }
  },
};
