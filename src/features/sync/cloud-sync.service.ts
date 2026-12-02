import { type SupabaseClient } from '@supabase/supabase-js';
import { and, eq } from 'drizzle-orm';
import { type SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { randomUUID } from 'expo-crypto';

import { db } from '@/db/client';
import {
  type Book,
  bookmarks,
  books,
  highlights,
  readingProgress,
  readingSessions,
  syncState,
} from '@/db/schema';

import {
  type CloudBook,
  type CloudBookmark,
  type CloudHighlight,
  type CloudProgress,
  type CloudSession,
  maxServerTime,
  num,
  PULL_PAGE_SIZE,
  pullSince,
  shouldApplyRemote,
} from './sync-rules.ts';

const PUSH_CHUNK = 200;
const USER_KEY = 'sync.user_id';
const watermarkKey = (table: string) => `last_pulled_at:${table}`;

export type SyncSummary = { pushed: number; pulled: number };

/**
 * CloudSyncService: sincronización bidireccional SQLite ⇄ Supabase.
 *
 * 1. PUSH: sube las filas `dirty` (libros → progreso → marcadores → subrayados → sesiones,
 *    en ese orden por las claves foráneas). Al confirmar, limpia `dirty` solo si la fila no
 *    cambió mientras tanto (se compara `updated_at`), para no perder ediciones concurrentes.
 * 2. PULL: pide a cada tabla lo cambiado desde la última marca (`server_updated_at`) y lo
 *    aplica con last-write-wins. Los libros que existen en la nube pero no en este
 *    dispositivo se crean como "no disponibles" (con su progreso y notas); si tienen copia
 *    en Storage se pueden descargar.
 *
 * La identidad entre dispositivos es la huella del archivo, no el id local.
 */
export const CloudSyncService = {
  async sync(client: SupabaseClient, userId: string): Promise<SyncSummary> {
    prepareForUser(userId);
    const pushed = await push(client, userId);
    const pulled = await pull(client);
    return { pushed, pulled };
  },

  /** Aplica un cambio de progreso recibido por Realtime. */
  applyRemoteProgress(row: CloudProgress) {
    db.transaction((tx) => applyProgress(tx, [row], fingerprintIndex(tx)));
  },

  /** ¿Hay algo pendiente de subir? (consulta barata para decidir si sincronizar). */
  hasPendingChanges(): boolean {
    const tables = [books, readingProgress, bookmarks, highlights, readingSessions] as const;
    return tables.some((t) => !!db.select({ d: t.dirty }).from(t).where(eq(t.dirty, true)).limit(1).get());
  },
};

// --- Cambio de cuenta -------------------------------------------------------------

/** Si la cuenta cambia, todo lo local debe subirse a la nueva y la marca de pull se reinicia. */
function prepareForUser(userId: string) {
  const previous = db.select().from(syncState).where(eq(syncState.key, USER_KEY)).get()?.value ?? null;
  if (previous === userId) return;
  db.transaction((tx) => {
    if (previous) {
      for (const t of [books, readingProgress, bookmarks, highlights, readingSessions]) {
        tx.update(t).set({ dirty: true }).run();
      }
    }
    tx.delete(syncState).run();
    tx.insert(syncState).values({ key: USER_KEY, value: userId }).run();
  });
}

// --- PUSH -------------------------------------------------------------------------

async function push(client: SupabaseClient, userId: string): Promise<number> {
  let count = 0;

  // Libros
  const dirtyBooks = db.select().from(books).where(eq(books.dirty, true)).all();
  count += await upsertChunks(
    client,
    'books',
    'user_id,fingerprint',
    dirtyBooks.map((b) => bookToCloud(b, userId)),
  );
  markClean(books, dirtyBooks.map((b) => ({ key: b.id, updatedAt: b.updatedAt })), books.id);

  const fpById = new Map(
    db
      .select({ id: books.id, fp: books.fingerprint })
      .from(books)
      .all()
      .map((b) => [b.id, b.fp]),
  );

  // Progreso
  const dirtyProgress = db.select().from(readingProgress).where(eq(readingProgress.dirty, true)).all();
  const progressRows: CloudProgress[] = [];
  for (const p of dirtyProgress) {
    const fp = fpById.get(p.bookId);
    if (!fp) continue;
    progressRows.push({
      user_id: userId,
      book_fingerprint: fp,
      current_page: p.currentPage,
      total_pages: p.totalPages,
      percentage: p.percentage,
      epub_cfi: p.epubCfi,
      chapter_href: p.chapterHref,
      last_read_at: p.lastReadAt,
      device_id: p.deviceId,
      updated_at: p.updatedAt,
      deleted_at: p.deletedAt,
    });
  }
  count += await upsertChunks(client, 'reading_progress', 'user_id,book_fingerprint', progressRows);
  markClean(
    readingProgress,
    dirtyProgress.map((p) => ({ key: p.bookId, updatedAt: p.updatedAt })),
    readingProgress.bookId,
  );

  // Marcadores
  const dirtyBookmarks = db.select().from(bookmarks).where(eq(bookmarks.dirty, true)).all();
  count += await upsertChunks(
    client,
    'bookmarks',
    'id',
    dirtyBookmarks.flatMap((b): CloudBookmark[] => {
      const fp = fpById.get(b.bookId);
      return fp
        ? [
            {
              id: b.id,
              user_id: userId,
              book_fingerprint: fp,
              page: b.page,
              epub_cfi: b.epubCfi,
              label: b.label,
              created_at: b.createdAt,
              updated_at: b.updatedAt,
              deleted_at: b.deletedAt,
            },
          ]
        : [];
    }),
  );
  markClean(bookmarks, dirtyBookmarks.map((b) => ({ key: b.id, updatedAt: b.updatedAt })), bookmarks.id);

  // Subrayados y notas
  const dirtyHighlights = db.select().from(highlights).where(eq(highlights.dirty, true)).all();
  count += await upsertChunks(
    client,
    'highlights',
    'id',
    dirtyHighlights.flatMap((h): CloudHighlight[] => {
      const fp = fpById.get(h.bookId);
      return fp
        ? [
            {
              id: h.id,
              user_id: userId,
              book_fingerprint: fp,
              epub_cfi_range: h.epubCfiRange,
              page: h.page,
              text: h.text,
              color: h.color,
              note: h.note,
              created_at: h.createdAt,
              updated_at: h.updatedAt,
              deleted_at: h.deletedAt,
            },
          ]
        : [];
    }),
  );
  markClean(highlights, dirtyHighlights.map((h) => ({ key: h.id, updatedAt: h.updatedAt })), highlights.id);

  // Sesiones (solo inserción)
  const dirtySessions = db.select().from(readingSessions).where(eq(readingSessions.dirty, true)).all();
  count += await upsertChunks(
    client,
    'reading_sessions',
    'id',
    dirtySessions.flatMap((s): CloudSession[] => {
      const fp = fpById.get(s.bookId);
      return fp
        ? [
            {
              id: s.id,
              user_id: userId,
              book_fingerprint: fp,
              started_at: s.startedAt,
              ended_at: s.endedAt,
              duration_ms: s.durationMs,
              start_page: s.startPage,
              end_page: s.endPage,
              pages_read: s.pagesRead,
              device_id: s.deviceId,
            },
          ]
        : [];
    }),
    true,
  );
  for (const s of dirtySessions) {
    db.update(readingSessions).set({ dirty: false }).where(eq(readingSessions.id, s.id)).run();
  }

  return count;
}

function bookToCloud(b: Book, userId: string): CloudBook {
  return {
    user_id: userId,
    fingerprint: b.fingerprint,
    format: b.format,
    title: b.title,
    author: b.author,
    language: b.language,
    total_pages: b.totalPages,
    file_size: b.fileSize,
    file_name: b.fileName,
    status: b.status,
    is_favorite: b.isFavorite,
    storage_path: b.storagePath,
    added_at: b.addedAt,
    updated_at: b.updatedAt,
    deleted_at: b.deletedAt,
  };
}

async function upsertChunks(
  client: SupabaseClient,
  table: string,
  onConflict: string,
  rows: object[],
  ignoreDuplicates = false,
): Promise<number> {
  for (let i = 0; i < rows.length; i += PUSH_CHUNK) {
    const { error } = await client
      .from(table)
      .upsert(rows.slice(i, i + PUSH_CHUNK), { onConflict, ignoreDuplicates });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  return rows.length;
}

type SyncTable = typeof books | typeof readingProgress | typeof bookmarks | typeof highlights;

/** Limpia `dirty` solo en las filas que no se han vuelto a modificar desde que se leyeron. */
function markClean(
  table: SyncTable,
  rows: { key: string; updatedAt: number }[],
  keyColumn: SQLiteColumn,
) {
  if (!rows.length) return;
  db.transaction((tx) => {
    for (const r of rows) {
      tx.update(table)
        .set({ dirty: false })
        .where(and(eq(keyColumn, r.key), eq(table.updatedAt, r.updatedAt)))
        .run();
    }
  });
}

// --- PULL -------------------------------------------------------------------------

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function pull(client: SupabaseClient): Promise<number> {
  let count = 0;
  count += await pullTable<CloudBook>(client, 'books', (tx, rows) => applyBooks(tx, rows));
  count += await pullTable<CloudProgress>(client, 'reading_progress', (tx, rows) =>
    applyProgress(tx, rows, fingerprintIndex(tx)),
  );
  count += await pullTable<CloudBookmark>(client, 'bookmarks', (tx, rows) =>
    applyBookmarks(tx, rows, fingerprintIndex(tx)),
  );
  count += await pullTable<CloudHighlight>(client, 'highlights', (tx, rows) =>
    applyHighlights(tx, rows, fingerprintIndex(tx)),
  );
  count += await pullTable<CloudSession>(client, 'reading_sessions', (tx, rows) =>
    applySessions(tx, rows, fingerprintIndex(tx)),
  );
  return count;
}

async function pullTable<T extends { server_updated_at?: string }>(
  client: SupabaseClient,
  table: string,
  apply: (tx: Tx, rows: T[]) => void,
): Promise<number> {
  const key = watermarkKey(table);
  let watermark = db.select().from(syncState).where(eq(syncState.key, key)).get()?.value ?? null;
  const since = pullSince(watermark);
  let total = 0;

  for (let offset = 0; ; offset += PULL_PAGE_SIZE) {
    let query = client.from(table).select('*');
    if (since) query = query.gte('server_updated_at', since);
    const { data, error } = await query
      .order('server_updated_at', { ascending: true })
      .range(offset, offset + PULL_PAGE_SIZE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = (data ?? []) as T[];
    if (rows.length) {
      db.transaction((tx) => apply(tx, rows));
      watermark = maxServerTime(rows as { server_updated_at: string }[], watermark);
      total += rows.length;
    }
    if (rows.length < PULL_PAGE_SIZE) break;
  }

  if (watermark) {
    db.insert(syncState)
      .values({ key, value: watermark })
      .onConflictDoUpdate({ target: syncState.key, set: { value: watermark } })
      .run();
  }
  return total;
}

function fingerprintIndex(tx: Tx): Map<string, string> {
  return new Map(
    tx
      .select({ id: books.id, fp: books.fingerprint })
      .from(books)
      .all()
      .map((b) => [b.fp, b.id]),
  );
}

function applyBooks(tx: Tx, rows: CloudBook[]) {
  for (const r of rows) {
    const updatedAt = num(r.updated_at) ?? 0;
    const local = tx.select().from(books).where(eq(books.fingerprint, r.fingerprint)).get();
    const cloud = {
      status: r.status,
      isFavorite: r.is_favorite,
      storagePath: r.storage_path,
      cloudBackup: r.storage_path ? ('synced' as const) : ('none' as const),
    };

    if (local) {
      if (!shouldApplyRemote(local, updatedAt)) continue;
      // Solo los datos del usuario; título, autor y portada salen del archivo local
      tx.update(books)
        .set({
          ...cloud,
          totalPages: local.totalPages ?? r.total_pages,
          deletedAt: num(r.deleted_at),
          updatedAt,
          dirty: false,
        })
        .where(eq(books.id, local.id))
        .run();
    } else if (r.deleted_at == null) {
      // Libro de otro dispositivo: aparece en la estantería como "no disponible"
      tx.insert(books)
        .values({
          id: randomUUID(),
          fingerprint: r.fingerprint,
          rootId: null,
          fileUri: '',
          relativePath: r.file_name,
          fileName: r.file_name,
          format: r.format as Book['format'],
          fileSize: num(r.file_size) ?? 0,
          title: r.title,
          author: r.author,
          language: r.language,
          totalPages: r.total_pages,
          coverKind: 'generated',
          isMissing: true,
          ...cloud,
          addedAt: num(r.added_at) ?? Date.now(),
          updatedAt,
          dirty: false,
        })
        .run();
    }
  }
}

function applyProgress(tx: Tx, rows: CloudProgress[], idByFp: Map<string, string>) {
  for (const r of rows) {
    const bookId = idByFp.get(r.book_fingerprint);
    if (!bookId) continue;
    const updatedAt = num(r.updated_at) ?? 0;
    const local = tx.select().from(readingProgress).where(eq(readingProgress.bookId, bookId)).get();
    if (!shouldApplyRemote(local, updatedAt)) continue;
    const values = {
      currentPage: r.current_page,
      totalPages: r.total_pages,
      percentage: r.percentage,
      epubCfi: r.epub_cfi,
      chapterHref: r.chapter_href,
      lastReadAt: num(r.last_read_at),
      deviceId: r.device_id,
      updatedAt,
      deletedAt: num(r.deleted_at),
      dirty: false,
    };
    tx.insert(readingProgress)
      .values({ bookId, ...values })
      .onConflictDoUpdate({ target: readingProgress.bookId, set: values })
      .run();
  }
}

function applyBookmarks(tx: Tx, rows: CloudBookmark[], idByFp: Map<string, string>) {
  for (const r of rows) {
    const bookId = idByFp.get(r.book_fingerprint);
    if (!bookId) continue;
    const updatedAt = num(r.updated_at) ?? 0;
    const local = tx.select().from(bookmarks).where(eq(bookmarks.id, r.id)).get();
    if (!shouldApplyRemote(local, updatedAt)) continue;
    if (!local && r.deleted_at != null) continue;
    const values = {
      bookId,
      page: r.page,
      epubCfi: r.epub_cfi,
      label: r.label,
      createdAt: num(r.created_at) ?? updatedAt,
      updatedAt,
      deletedAt: num(r.deleted_at),
      dirty: false,
    };
    tx.insert(bookmarks)
      .values({ id: r.id, ...values })
      .onConflictDoUpdate({ target: bookmarks.id, set: values })
      .run();
  }
}

function applyHighlights(tx: Tx, rows: CloudHighlight[], idByFp: Map<string, string>) {
  for (const r of rows) {
    const bookId = idByFp.get(r.book_fingerprint);
    if (!bookId) continue;
    const updatedAt = num(r.updated_at) ?? 0;
    const local = tx.select().from(highlights).where(eq(highlights.id, r.id)).get();
    if (!shouldApplyRemote(local, updatedAt)) continue;
    if (!local && r.deleted_at != null) continue;
    const values = {
      bookId,
      epubCfiRange: r.epub_cfi_range,
      page: r.page,
      text: r.text,
      color: r.color,
      note: r.note,
      createdAt: num(r.created_at) ?? updatedAt,
      updatedAt,
      deletedAt: num(r.deleted_at),
      dirty: false,
    };
    tx.insert(highlights)
      .values({ id: r.id, ...values })
      .onConflictDoUpdate({ target: highlights.id, set: values })
      .run();
  }
}

function applySessions(tx: Tx, rows: CloudSession[], idByFp: Map<string, string>) {
  for (const r of rows) {
    const bookId = idByFp.get(r.book_fingerprint);
    if (!bookId) continue;
    tx.insert(readingSessions)
      .values({
        id: r.id,
        bookId,
        startedAt: num(r.started_at) ?? 0,
        endedAt: num(r.ended_at) ?? 0,
        durationMs: r.duration_ms,
        startPage: r.start_page,
        endPage: r.end_page,
        pagesRead: r.pages_read,
        deviceId: r.device_id,
        dirty: false,
      })
      .onConflictDoNothing()
      .run();
  }
}
