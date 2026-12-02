import { eq } from 'drizzle-orm';
import { Directory, File, Paths } from 'expo-file-system';

import { db } from '@/db/client';
import { type Book, books } from '@/db/schema';

/** Copias de trabajo que se conservan (las de los libros abiertos más recientemente). */
const MAX_COPIES = 6;

function copiesDir(): Directory {
  const dir = new Directory(Paths.cache, 'reader-books');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function isInsideSandbox(uri: string): boolean {
  return uri.startsWith(Paths.document.uri) || uri.startsWith(Paths.cache.uri);
}

/**
 * Devuelve una URI file:// legible por los motores nativos/WebView.
 *
 * - Android SAF (content://): react-native-pdf decodifica la URI y rompe las de SAF, y
 *   epub.js necesita file:///. Se copia el archivo a la caché.
 * - iOS fuera del sandbox: el acceso "security-scoped" lo gestiona expo-file-system en
 *   cada operación, pero no los visores nativos. También se copia.
 * Las copias se nombran por huella: si el libro no cambia, solo se copia una vez.
 */
export async function ensureReadableUri(book: Book, onCopying?: () => void): Promise<string> {
  if (book.fileUri.startsWith('file://') && isInsideSandbox(book.fileUri)) return book.fileUri;

  const ext = book.fileName.split('.').pop()?.toLowerCase() ?? book.format;
  const dest = new File(copiesDir(), `${book.fingerprint.replace(/[^a-z0-9]/gi, '_')}.${ext}`);

  if (!(dest.exists && dest.size === book.fileSize)) {
    onCopying?.();
    if (dest.exists) dest.delete();
    await new File(book.fileUri).copy(dest);
  }

  if (book.localCachePath !== dest.uri) {
    await db.update(books).set({ localCachePath: dest.uri }).where(eq(books.id, book.id));
  }
  touch(dest);
  pruneCopies();
  return dest.uri;
}

const lastUsed = new Map<string, number>();

function touch(file: File) {
  lastUsed.set(file.uri, Date.now());
}

function pruneCopies() {
  const files = copiesDir()
    .list()
    .filter((f): f is File => f instanceof File)
    .map((f) => ({ f, t: lastUsed.get(f.uri) ?? f.modificationTime ?? 0 }))
    .sort((a, b) => b.t - a.t);
  for (const { f } of files.slice(MAX_COPIES)) {
    try {
      f.delete();
    } catch {
      // ignorado
    }
  }
}
