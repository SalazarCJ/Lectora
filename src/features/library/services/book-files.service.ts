import { eq } from 'drizzle-orm';
import { Directory, File } from 'expo-file-system';

import { db } from '@/db/client';
import { type Book, books } from '@/db/schema';

import { LibraryCache } from './library-cache.service.ts';
import { LibraryRootsService } from './library-roots.service.ts';

/** Cuántas comprobaciones seguidas antes de ceder el hilo de JS a la UI. */
const YIELD_EVERY = 25;

export type VerifyResult = {
  checked: number;
  /** Libros que acaban de detectarse como movidos o eliminados. */
  newlyMissing: Pick<Book, 'id' | 'title'>[];
  /** Libros que estaban marcados como eliminados y vuelven a estar en su sitio. */
  restored: number;
};

/** ¿Sigue el archivo original en su URI (content:// de SAF o file://)? */
export function fileExistsAt(uri: string): boolean {
  if (!uri) return false;
  try {
    if (new File(uri).exists) return true;
  } catch {
    // puede ser una carpeta (libro de imágenes)
  }
  try {
    return new Directory(uri).exists;
  } catch {
    return false;
  }
}

async function markMissing(book: Book, now: number) {
  await db.update(books).set({ isMissing: true, missingSince: book.missingSince ?? now }).where(eq(books.id, book.id));
  LibraryCache.dropWorkingCopy(book);
}

async function markPresent(bookId: string) {
  await db.update(books).set({ isMissing: false, missingSince: null }).where(eq(books.id, bookId));
}

let running: Promise<VerifyResult> | null = null;

/**
 * Comprueba en disco los archivos de la biblioteca sin hacer un escaneo completo (no se
 * recorren carpetas ni se calculan huellas: una consulta por archivo).
 *
 * - Si falta → "Archivo eliminado" (`is_missing` + `missing_since`), y no se puede abrir.
 * - Si vuelve a estar → disponible otra vez, con su progreso intacto.
 * - Si se perdió el permiso sobre la carpeta entera no se marca nada: eso no significa que
 *   los archivos se hayan borrado (el aviso de carpeta sin acceso lo da el escaneo).
 *
 * Un libro movido a otra ruta se recupera en el siguiente escaneo, que lo reconoce por su huella.
 */
export const BookFiles = {
  verifyAll(): Promise<VerifyResult> {
    if (running) return running;
    running = verifyAllNow().finally(() => {
      running = null;
    });
    return running;
  },

  /** Comprueba un libro antes de abrirlo. Devuelve true si se puede leer. */
  async verifyOne(bookId: string): Promise<boolean> {
    const book = await db.select().from(books).where(eq(books.id, bookId)).get();
    if (!book || !book.fileUri) return false;
    const exists = fileExistsAt(book.fileUri);
    if (!exists && !book.isMissing) await markMissing(book, Date.now());
    if (exists && book.isMissing) await markPresent(book.id);
    return exists;
  },
};

async function verifyAllNow(): Promise<VerifyResult> {
  const result: VerifyResult = { checked: 0, newlyMissing: [], restored: 0 };
  const roots = await LibraryRootsService.list();
  const reachable = new Set(roots.filter((r) => LibraryRootsService.isAccessible(r)).map((r) => r.id));
  const all = await db.select().from(books).all();
  const now = Date.now();

  for (const book of all) {
    if (book.deletedAt != null || !book.fileUri) continue;
    if (book.rootId && !reachable.has(book.rootId)) continue;

    const exists = fileExistsAt(book.fileUri);
    if (!exists && !book.isMissing) {
      await markMissing(book, now);
      result.newlyMissing.push({ id: book.id, title: book.title });
    } else if (exists && book.isMissing && book.rootId) {
      // Sin carpeta (se quitó) no se "resucita" en la estantería: solo al abrirlo o al re-escanear
      await markPresent(book.id);
      result.restored++;
    }

    if (++result.checked % YIELD_EVERY === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return result;
}
