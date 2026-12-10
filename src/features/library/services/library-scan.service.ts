import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';

import { db } from '@/db/client';
import { type Book, books, type LibraryRoot, libraryRoots, type NewBook } from '@/db/schema';

import { cleanDisplayText, displayTextOr } from '../parsers/display-text.ts';
import { parseFileName } from '../parsers/file-name.ts';
import { CoverExtractorService, type ExtractedBook } from './cover-extractor.service.ts';
import { fingerprintImageFolder, fingerprintSource, withFileSource } from './file-source.ts';
import { FileScannerService, RootUnavailableError, ScanAbortedError, type ScannedFile } from './file-scanner.service.ts';
import { LibraryCache } from './library-cache.service.ts';
import { LibraryRootsService } from './library-roots.service.ts';

export type ScanPhase = 'idle' | 'scanning' | 'indexing' | 'extracting' | 'done' | 'error';

export type ScanProgress = {
  phase: ScanPhase;
  /** Archivos de libro encontrados en disco. */
  found: number;
  /** Archivos ya identificados (huella calculada o sin cambios). */
  indexed: number;
  added: number;
  /** Portadas/metadatos procesados de `toExtract`. */
  extracted: number;
  toExtract: number;
  currentFile?: string;
  failedFiles: number;
  /** Carpetas a las que se perdió el acceso (hay que volver a elegirlas). */
  unavailableRoots: LibraryRoot[];
  error?: string;
};

export const INITIAL_PROGRESS: ScanProgress = {
  phase: 'idle',
  found: 0,
  indexed: 0,
  added: 0,
  extracted: 0,
  toExtract: 0,
  failedFiles: 0,
  unavailableRoots: [],
};

const EXTRACT_CONCURRENCY = 2;

/**
 * Orquesta el escaneo completo de la biblioteca:
 *   1. Recorre cada carpeta raíz (FileScannerService).
 *   2. Indexa: salta archivos sin cambios (tamaño + fecha), calcula la huella del resto y
 *      reconoce libros movidos/renombrados por su huella (se conserva el progreso).
 *   3. Marca como "no disponible" lo que ya no está en disco (no se borra nada).
 *   4. Extrae portadas y metadatos de los libros pendientes, en paralelo limitado.
 * La UI se actualiza sola: cada escritura en SQLite dispara `useLiveQuery`.
 */
export const LibraryScanService = {
  async scanAll(onProgress: (p: ScanProgress) => void, signal?: AbortSignal): Promise<ScanProgress> {
    const progress: ScanProgress = { ...INITIAL_PROGRESS, phase: 'scanning', unavailableRoots: [] };
    const emit = (patch: Partial<ScanProgress> = {}) => {
      Object.assign(progress, patch);
      onProgress({ ...progress });
    };

    try {
      await LibraryRootsService.ensurePlatformDefaults();
      const roots = await LibraryRootsService.list();

      // 1–3. Escaneo e indexado por carpeta raíz
      for (const root of roots) {
        let files: ScannedFile[];
        try {
          files = await FileScannerService.scan(root.uri, {
            signal,
            onFile: (f) => emit({ found: progress.found + 1, currentFile: f.relativePath }),
          });
        } catch (e) {
          if (e instanceof RootUnavailableError) {
            progress.unavailableRoots.push(root);
            emit();
            continue;
          }
          throw e;
        }

        emit({ phase: 'indexing' });
        await indexRoot(root, files, progress, emit, signal);
      }

      // 4. Portadas y metadatos
      await requeueLostCovers();
      const pending = await db
        .select()
        .from(books)
        .where(and(eq(books.coverKind, 'pending'), eq(books.isMissing, false), isNull(books.deletedAt)))
        .all();
      emit({ phase: 'extracting', toExtract: pending.length, extracted: 0 });

      await runPool(pending, EXTRACT_CONCURRENCY, async (book) => {
        if (signal?.aborted) throw new ScanAbortedError();
        emit({ currentFile: book.relativePath });
        await extractBook(book);
        emit({ extracted: progress.extracted + 1 });
      });

      const all = await db.select({ coverPath: books.coverPath, fingerprint: books.fingerprint }).from(books).all();
      CoverExtractorService.pruneCovers(new Set(all.map((b) => b.coverPath).filter((p): p is string => !!p)));
      LibraryCache.pruneMeta(new Set(all.map((b) => b.fingerprint)));

      emit({ phase: 'done', currentFile: undefined });
    } catch (e) {
      emit({
        phase: e instanceof ScanAbortedError ? 'idle' : 'error',
        error: e instanceof ScanAbortedError ? undefined : String(e instanceof Error ? e.message : e),
        currentFile: undefined,
      });
    }
    return progress;
  },
};

async function indexRoot(
  root: LibraryRoot,
  files: ScannedFile[],
  progress: ScanProgress,
  emit: (patch?: Partial<ScanProgress>) => void,
  signal?: AbortSignal,
) {
  const existing = await db.select().from(books).where(isNull(books.deletedAt)).all();
  const byUri = new Map(existing.map((b) => [b.fileUri, b]));
  const byFingerprint = new Map(existing.map((b) => [b.fingerprint, b]));
  const seen = new Set<string>();
  const now = Date.now();

  for (const file of files) {
    if (signal?.aborted) throw new ScanAbortedError();

    const known = byUri.get(file.uri);
    if (known && known.fileSize === file.size && known.fileModifiedAt === file.modifiedAt) {
      seen.add(known.id);
      if (known.isMissing || known.rootId !== root.id) {
        await db
          .update(books)
          .set({ isMissing: false, missingSince: null, rootId: root.id })
          .where(eq(books.id, known.id));
      }
      emit({ indexed: progress.indexed + 1 });
      continue;
    }

    let fingerprint: string;
    try {
      fingerprint =
        file.format === 'images'
          ? await fingerprintImageFolder(file.imageSeed ?? file.uri)
          : await withFileSource(new File(file.uri), fingerprintSource);
    } catch (e) {
      console.warn(`[scan] no se pudo leer ${file.relativePath}: ${String(e)}`);
      emit({ failedFiles: progress.failedFiles + 1, indexed: progress.indexed + 1 });
      continue;
    }

    const location = {
      rootId: root.id,
      fileUri: file.uri,
      relativePath: file.relativePath,
      fileName: file.name,
      fileSize: file.size,
      fileModifiedAt: file.modifiedAt,
      isMissing: false,
      missingSince: null,
    } satisfies Partial<NewBook>;

    const sameContent = byFingerprint.get(fingerprint);
    if (sameContent) {
      // Libro movido o renombrado (o una copia duplicada en otra carpeta: se ignora).
      if (!seen.has(sameContent.id)) {
        // Si venía de la nube (sin archivo local), ahora sí se pueden extraer portada y metadatos
        const fromCloud = sameContent.fileUri === '' ? { coverKind: 'pending' as const } : {};
        await db.update(books).set({ ...location, ...fromCloud }).where(eq(books.id, sameContent.id));
        byUri.set(file.uri, { ...sameContent, ...location });
        seen.add(sameContent.id);
      }
    } else if (known) {
      // Mismo archivo, contenido distinto (p. ej. otra edición sobrescrita): re-extraer.
      await db
        .update(books)
        .set({ ...location, fingerprint, coverKind: 'pending', updatedAt: now, dirty: true })
        .where(eq(books.id, known.id));
      byFingerprint.set(fingerprint, { ...known, fingerprint });
      seen.add(known.id);
    } else {
      // Una carpeta de imágenes no tiene extensión: su nombre es el título tal cual
      const parsed = file.format === 'images' ? { title: file.name, author: undefined } : parseFileName(file.name);
      const title = displayTextOr(parsed.title, file.name);
      const author = cleanDisplayText(parsed.author) || undefined;
      const row: NewBook = {
        id: randomUUID(),
        fingerprint,
        ...location,
        format: file.format,
        title,
        author: author ?? null,
        coverKind: 'pending',
        addedAt: now,
        updatedAt: now,
        dirty: true,
      };
      await db.insert(books).values(row).onConflictDoNothing();
      byFingerprint.set(fingerprint, row as Book);
      seen.add(row.id);
      emit({ added: progress.added + 1 });
    }
    emit({ indexed: progress.indexed + 1, currentFile: file.relativePath });
  }

  // Libros de esta carpeta que ya no están en disco: movidos fuera o eliminados
  for (const b of existing) {
    if (b.rootId === root.id && !seen.has(b.id) && !b.isMissing) {
      await db.update(books).set({ isMissing: true, missingSince: now }).where(eq(books.id, b.id));
      LibraryCache.dropWorkingCopy(b);
    }
  }
  await db.update(libraryRoots).set({ lastScanAt: now }).where(eq(libraryRoots.id, root.id));
}

/** Extrae metadatos + portada de un libro y actualiza su fila. */
export async function extractBook(book: Book): Promise<void> {
  // Mismo contenido ya procesado antes (otra carpeta, re-añadido…): sin abrir el archivo
  let meta: ExtractedBook | null = LibraryCache.readMeta(book.fingerprint);
  if (!meta) {
    meta = await CoverExtractorService.extract(book.fileUri, book.format, book.fingerprint);
    // Una extracción fallida (sin nada útil) no se guarda: se reintenta en el próximo escaneo
    if (meta.coverPath || meta.title || meta.pageCount) await LibraryCache.writeMeta(book.fingerprint, meta);
  }
  await db
    .update(books)
    .set({
      title: displayTextOr(meta.title, book.title),
      author: cleanDisplayText(meta.author) || cleanDisplayText(book.author) || null,
      language: meta.language ?? book.language,
      description: meta.description ?? book.description,
      totalPages: meta.pageCount ?? book.totalPages,
      coverPath: meta.coverPath,
      coverKind: meta.coverPath ? 'extracted' : 'generated',
      updatedAt: Date.now(),
      dirty: true,
    })
    .where(eq(books.id, book.id));
}

/** Si una portada extraída desapareció del disco, se vuelve a poner en cola. */
async function requeueLostCovers() {
  const extracted = await db
    .select({ id: books.id, coverPath: books.coverPath })
    .from(books)
    .where(eq(books.coverKind, 'extracted'))
    .all();
  for (const b of extracted) {
    if (!CoverExtractorService.coverExists(b.coverPath)) {
      await db.update(books).set({ coverKind: 'pending', coverPath: null }).where(eq(books.id, b.id));
    }
  }
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>) {
  let next = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        await worker(item);
      } catch (e) {
        if (e instanceof ScanAbortedError) throw e;
        console.warn(`[scan] fallo al extraer: ${String(e)}`);
      }
    }
  });
  await Promise.all(runners);
}
