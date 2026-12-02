import { eq } from 'drizzle-orm';
import { Directory, File, Paths, UploadType } from 'expo-file-system';

import { db } from '@/db/client';
import { type Book, books } from '@/db/schema';
import { extractBook } from '@/features/library/services/library-scan.service';
import { supabase } from '@/lib/supabase';

import { getSyncStatus, requestSync } from './sync-engine.ts';
import { storagePathFor } from './sync-rules.ts';

const BUCKET = 'books';

const MIME: Record<Book['format'], string> = {
  pdf: 'application/pdf',
  epub: 'application/epub+zip',
  txt: 'text/plain',
  cbz: 'application/vnd.comicbook+zip',
  mobi: 'application/x-mobipocket-ebook',
};

/**
 * Respaldo opcional del archivo del libro en Supabase Storage (bucket privado, ruta
 * `{user_id}/{huella}.{ext}`). Sirve para tener el libro en otro dispositivo sin copiarlo
 * a mano: allí aparece como "no disponible" y se descarga con un toque.
 */
export const BookBackupService = {
  async upload(bookId: string): Promise<void> {
    const { client, userId } = requireCloud();
    const book = getBook(bookId);
    if (book.isMissing || !book.fileUri) throw new Error('El archivo no está en este dispositivo.');

    const path = storagePathFor(userId, book.fingerprint, book.fileName, book.format);
    await db.update(books).set({ cloudBackup: 'uploading' }).where(eq(books.id, bookId));

    let temp: File | null = null;
    try {
      // La subida nativa necesita un file:// (las URIs de SAF content:// se copian antes)
      let source = new File(book.fileUri);
      if (!book.fileUri.startsWith('file://')) {
        temp = new File(workDir(), `${Date.now()}-${book.fingerprint.replace(/[^a-z0-9]/gi, '_')}`);
        await source.copy(temp);
        source = temp;
      }

      const { data, error } = await client.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true });
      if (error || !data) throw new Error(error?.message ?? 'No se pudo preparar la subida.');

      const result = await source.upload(data.signedUrl, {
        httpMethod: 'PUT',
        uploadType: UploadType.BINARY_CONTENT,
        headers: { 'content-type': MIME[book.format], 'x-upsert': 'true' },
      });
      if (result.status < 200 || result.status >= 300) {
        throw new Error(uploadError(result.status, result.body));
      }

      await db
        .update(books)
        .set({ cloudBackup: 'synced', storagePath: path, updatedAt: Date.now(), dirty: true })
        .where(eq(books.id, bookId));
      requestSync(0);
    } catch (e) {
      await db.update(books).set({ cloudBackup: book.storagePath ? 'synced' : 'none' }).where(eq(books.id, bookId));
      throw e;
    } finally {
      if (temp?.exists) temp.delete();
    }
  },

  async remove(bookId: string): Promise<void> {
    const { client } = requireCloud();
    const book = getBook(bookId);
    if (book.storagePath) {
      const { error } = await client.storage.from(BUCKET).remove([book.storagePath]);
      if (error) throw new Error(error.message);
    }
    await db
      .update(books)
      .set({ cloudBackup: 'none', storagePath: null, updatedAt: Date.now(), dirty: true })
      .where(eq(books.id, bookId));
    requestSync(0);
  },

  /** Descarga la copia de la nube a este dispositivo y deja el libro listo para leer. */
  async download(bookId: string): Promise<void> {
    const { client } = requireCloud();
    const book = getBook(bookId);
    if (!book.storagePath) throw new Error('Este libro no tiene copia en la nube.');

    const { data, error } = await client.storage.from(BUCKET).createSignedUrl(book.storagePath, 600);
    if (error || !data) throw new Error(error?.message ?? 'No se pudo obtener el enlace de descarga.');

    const ext = book.storagePath.split('.').pop() ?? book.format;
    const dest = new File(downloadsDir(), `${book.fingerprint.replace(/[^a-z0-9]/gi, '_')}.${ext}`);
    if (dest.exists) dest.delete();
    await File.downloadFileAsync(data.signedUrl, dest);

    await db
      .update(books)
      .set({ fileUri: dest.uri, rootId: null, isMissing: false, fileSize: dest.size, coverKind: 'pending' })
      .where(eq(books.id, bookId));
    // Portada y metadatos reales del archivo (en segundo plano)
    extractBook(getBook(bookId)).catch((e) => console.warn('[backup] extracción', e));
  },
};

function requireCloud() {
  const { userId } = getSyncStatus();
  if (!supabase || !userId) throw new Error('Inicia sesión para usar la copia en la nube.');
  return { client: supabase, userId };
}

function getBook(bookId: string): Book {
  const book = db.select().from(books).where(eq(books.id, bookId)).get();
  if (!book) throw new Error('El libro ya no existe.');
  return book;
}

function workDir(): Directory {
  const dir = new Directory(Paths.cache, 'uploads');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Libros descargados de la nube: en documentos (el sistema no los borra como la caché). */
function downloadsDir(): Directory {
  const dir = new Directory(Paths.document, '.lectora', 'books');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function uploadError(status: number, body: string): string {
  if (status === 413 || /maximum allowed size|too large/i.test(body)) {
    return 'El archivo supera el tamaño máximo permitido por tu proyecto de Supabase (50 MB en el plan gratuito).';
  }
  if (status === 404 || /bucket not found/i.test(body)) {
    return 'No existe el bucket "books" en Supabase (aplica la migración).';
  }
  return `Error ${status} al subir: ${body.slice(0, 200)}`;
}
