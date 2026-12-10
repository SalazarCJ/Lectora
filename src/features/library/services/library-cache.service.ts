import { Directory, File, Paths } from 'expo-file-system';

import { type Book } from '@/db/schema';
import { prefs } from '@/lib/storage';

import { type ExtractedBook } from './cover-extractor.service.ts';

/**
 * Caché local de lo que cuesta calcular de un libro: metadatos (JSON) y miniatura de la
 * portada / primera página (en `.lectora/covers`, ver CoverExtractorService).
 *
 * Todo va por huella (`fingerprint`), no por id ni URI: si el usuario quita una carpeta y
 * la vuelve a añadir, o mueve un libro, no hay que volver a renderizar páginas de PDF ni a
 * abrir ZIPs. Vive en Documents (no en Paths.cache) para que el sistema no la vacíe y la
 * biblioteca cargue al instante y sin conexión.
 */
const META_VERSION = 1;

type StoredMeta = { v: number; meta: ExtractedBook };

function metaDirectory(): Directory {
  const dir = new Directory(Paths.document, '.lectora', 'meta');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function metaFile(fingerprint: string): File {
  return new File(metaDirectory(), `${fingerprint.replace(/[^a-z0-9]/gi, '_')}.json`);
}

function safeDelete(uri: string | null | undefined) {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // ignorado: ya no existe o no es nuestro
  }
}

function fileExists(uri: string | null): boolean {
  if (!uri) return false;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

export const LibraryCache = {
  /** Metadatos ya extraídos de este contenido, si siguen completos (portada incluida). */
  readMeta(fingerprint: string): ExtractedBook | null {
    try {
      const file = metaFile(fingerprint);
      if (!file.exists) return null;
      const stored = JSON.parse(file.textSync()) as StoredMeta;
      if (stored.v !== META_VERSION) return null;
      // Si la miniatura se perdió hay que regenerarla: la caché no sirve
      if (stored.meta.coverPath && !fileExists(stored.meta.coverPath)) return null;
      return stored.meta;
    } catch {
      return null;
    }
  },

  async writeMeta(fingerprint: string, meta: ExtractedBook): Promise<void> {
    try {
      const stored: StoredMeta = { v: META_VERSION, meta };
      await metaFile(fingerprint).write(JSON.stringify(stored));
    } catch (e) {
      console.warn(`[cache] no se pudieron guardar los metadatos: ${String(e)}`);
    }
  },

  /**
   * El archivo original ya no está: se borra la copia de trabajo del lector (puede pesar
   * decenas de MB). La miniatura y los metadatos se conservan para seguir mostrando la
   * tarjeta con su portada mientras el libro figure como "Archivo eliminado".
   */
  dropWorkingCopy(book: Pick<Book, 'localCachePath'>) {
    safeDelete(book.localCachePath);
  },

  /** El libro sale de la app: se borra todo lo que guardábamos de él. */
  purgeBook(book: Pick<Book, 'id' | 'fingerprint' | 'coverPath' | 'localCachePath'>) {
    safeDelete(book.localCachePath);
    safeDelete(book.coverPath);
    try {
      const meta = metaFile(book.fingerprint);
      if (meta.exists) meta.delete();
    } catch {
      // ignorado
    }
    prefs.remove(`progress.${book.id}`);
    // Páginas de cómic extraídas para el lector
    try {
      const pages = new Directory(Paths.cache, 'cbz-pages', book.fingerprint.replace(/[^a-z0-9]/gi, '_'));
      if (pages.exists) pages.delete();
    } catch {
      // ignorado
    }
  },

  /** Borra metadatos en caché de libros que ya no existen en la base de datos. */
  pruneMeta(keepFingerprints: Set<string>) {
    const keep = new Set([...keepFingerprints].map((f) => `${f.replace(/[^a-z0-9]/gi, '_')}.json`));
    for (const entry of metaDirectory().list()) {
      if (entry instanceof File && !keep.has(entry.name)) {
        try {
          entry.delete();
        } catch {
          // ignorado
        }
      }
    }
  },
};
