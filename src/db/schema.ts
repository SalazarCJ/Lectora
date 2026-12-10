import { sql } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * Esquema local (offline-first).
 *
 * Convenciones:
 * - Todas las fechas son epoch en milisegundos (INTEGER).
 * - Las tablas que se sincronizan llevan `updated_at`, `deleted_at` (borrado lógico) y `dirty`
 *   (1 = cambio local pendiente de subir a Supabase).
 * - La identidad de un libro entre dispositivos es `fingerprint`, no `id` ni la URI.
 */

import { BOOK_FORMATS, type BookFormat } from '../features/library/parsers/formats.ts';

export { BOOK_FORMATS, type BookFormat };

export const BOOK_STATUSES = ['unread', 'reading', 'finished'] as const;
export type BookStatus = (typeof BOOK_STATUSES)[number];

export const COVER_KINDS = ['pending', 'extracted', 'generated'] as const;
export type CoverKind = (typeof COVER_KINDS)[number];

export const CLOUD_BACKUP_STATES = ['none', 'uploading', 'synced'] as const;
export type CloudBackupState = (typeof CLOUD_BACKUP_STATES)[number];

const now = sql`(cast(unixepoch('subsec') * 1000 as integer))`;

const syncColumns = {
  updatedAt: integer('updated_at').notNull().default(now),
  deletedAt: integer('deleted_at'),
  dirty: integer('dirty', { mode: 'boolean' }).notNull().default(true),
};

export const libraryRoots = sqliteTable('library_roots', {
  id: text('id').primaryKey(),
  /** URI SAF (content://…) en Android o file:// en iOS. */
  uri: text('uri').notNull().unique(),
  label: text('label').notNull(),
  lastScanAt: integer('last_scan_at'),
  createdAt: integer('created_at').notNull().default(now),
});

export const books = sqliteTable(
  'books',
  {
    id: text('id').primaryKey(),
    /** `v1:<sha256 de (tamaño + primeros 64 KB + últimos 64 KB)>`; igual en todos los dispositivos. */
    fingerprint: text('fingerprint').notNull(),
    rootId: text('root_id').references(() => libraryRoots.id, { onDelete: 'set null' }),
    fileUri: text('file_uri').notNull(),
    /** Ruta relativa dentro de la carpeta raíz, útil para mostrar y para depurar. */
    relativePath: text('relative_path').notNull(),
    fileName: text('file_name').notNull(),
    format: text('format', { enum: BOOK_FORMATS }).notNull(),
    fileSize: integer('file_size').notNull(),
    fileModifiedAt: integer('file_modified_at'),
    /** Copia en el sandbox de la app (para motores que no aceptan content://). */
    localCachePath: text('local_cache_path'),

    title: text('title').notNull(),
    author: text('author'),
    language: text('language'),
    description: text('description'),
    totalPages: integer('total_pages'),

    coverPath: text('cover_path'),
    coverKind: text('cover_kind', { enum: COVER_KINDS }).notNull().default('pending'),

    status: text('status', { enum: BOOK_STATUSES }).notNull().default('unread'),
    isFavorite: integer('is_favorite', { mode: 'boolean' }).notNull().default(false),
    /** El archivo no apareció en el último escaneo (se conserva el progreso). */
    isMissing: integer('is_missing', { mode: 'boolean' }).notNull().default(false),
    /** Desde cuándo falta el archivo (para avisar de movidos/eliminados). null si está. */
    missingSince: integer('missing_since'),
    /** Oculto por el usuario: no sale en la biblioteca, pero el archivo y el progreso siguen. */
    isHidden: integer('is_hidden', { mode: 'boolean' }).notNull().default(false),

    cloudBackup: text('cloud_backup', { enum: CLOUD_BACKUP_STATES }).notNull().default('none'),
    storagePath: text('storage_path'),

    addedAt: integer('added_at').notNull().default(now),
    ...syncColumns,
  },
  (t) => [
    uniqueIndex('books_fingerprint_idx').on(t.fingerprint),
    index('books_file_uri_idx').on(t.fileUri),
    index('books_status_idx').on(t.status),
  ],
);

export const readingProgress = sqliteTable('reading_progress', {
  bookId: text('book_id')
    .primaryKey()
    .references(() => books.id, { onDelete: 'cascade' }),
  currentPage: integer('current_page').notNull().default(0),
  totalPages: integer('total_pages'),
  /** 0–100 */
  percentage: real('percentage').notNull().default(0),
  epubCfi: text('epub_cfi'),
  chapterHref: text('chapter_href'),
  lastReadAt: integer('last_read_at'),
  deviceId: text('device_id'),
  ...syncColumns,
});

export const bookmarks = sqliteTable(
  'bookmarks',
  {
    id: text('id').primaryKey(),
    bookId: text('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    page: integer('page'),
    epubCfi: text('epub_cfi'),
    label: text('label'),
    createdAt: integer('created_at').notNull().default(now),
    ...syncColumns,
  },
  (t) => [index('bookmarks_book_idx').on(t.bookId)],
);

export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink'] as const;
export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export const highlights = sqliteTable(
  'highlights',
  {
    id: text('id').primaryKey(),
    bookId: text('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    /** EPUB: rango CFI. PDF/CBZ/TXT: se usa `page`. */
    epubCfiRange: text('epub_cfi_range'),
    page: integer('page'),
    text: text('text'),
    color: text('color', { enum: HIGHLIGHT_COLORS }).notNull().default('yellow'),
    note: text('note'),
    createdAt: integer('created_at').notNull().default(now),
    ...syncColumns,
  },
  (t) => [index('highlights_book_idx').on(t.bookId)],
);

/** Solo inserción: alimenta las estadísticas (racha, tiempo total, páginas/hora). */
export const readingSessions = sqliteTable(
  'reading_sessions',
  {
    id: text('id').primaryKey(),
    bookId: text('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    startedAt: integer('started_at').notNull(),
    endedAt: integer('ended_at').notNull(),
    durationMs: integer('duration_ms').notNull(),
    startPage: integer('start_page'),
    endPage: integer('end_page'),
    pagesRead: integer('pages_read').notNull().default(0),
    deviceId: text('device_id'),
    dirty: integer('dirty', { mode: 'boolean' }).notNull().default(true),
  },
  (t) => [index('sessions_started_idx').on(t.startedAt)],
);

/** Marcas de agua de sincronización: `last_pulled_at:<tabla>` → epoch ms. */
export const syncState = sqliteTable('sync_state', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export type LibraryRoot = typeof libraryRoots.$inferSelect;
export type Book = typeof books.$inferSelect;
export type NewBook = typeof books.$inferInsert;
export type ReadingProgress = typeof readingProgress.$inferSelect;
export type Bookmark = typeof bookmarks.$inferSelect;
export type Highlight = typeof highlights.$inferSelect;
export type ReadingSession = typeof readingSessions.$inferSelect;
