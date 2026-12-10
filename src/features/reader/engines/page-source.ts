import { Directory, File, Paths } from 'expo-file-system';

import { type Book } from '@/db/schema';
import { listComicPages, openImageArchive } from '@/features/library/parsers/comic-archive';
import { RarUnsupportedError } from '@/features/library/parsers/rar';
import { openFileSource } from '@/features/library/services/file-source';
import { listFolderImages } from '@/features/library/services/image-folder';

/**
 * Páginas de un libro de imágenes, vengan de un archivo comprimido (CBZ/ZIP/CBR/RAR) o de
 * una carpeta. El lector solo pide URIs de página; aquí se decide si hay que extraerla.
 */
export interface PageSource {
  /** Rutas internas en orden de lectura (dan los capítulos). */
  readonly pages: string[];
  /** URI file:// o content:// lista para `expo-image`. */
  uriFor(index: number): Promise<string>;
  /** Ya no hace falta tener estas páginas en disco (se borran las extraídas). */
  release(indices: number[]): void;
  /**
   * Al cerrar el libro: se conserva en caché solo lo que rodea a la página actual (para
   * reabrir al instante) y se cierra el archivo.
   */
  close(keepAround: number): void;
}

/** Libros cuyas páginas extraídas se conservan en caché (el resto se borra al abrir otro). */
const KEEP_COMICS = 3;
/** Páginas que se dejan extraídas alrededor de la última leída al cerrar. */
const KEEP_ON_CLOSE = 4;

export async function openPageSource(book: Book, uri: string): Promise<PageSource> {
  if (book.format === 'images') {
    const images = await listFolderImages(uri);
    if (!images.length) throw new Error('la carpeta ya no contiene imágenes');
    return {
      pages: images.map((i) => i.path),
      uriFor: async (index) => images[index].uri,
      release: () => undefined,
      close: () => undefined,
    };
  }

  const opened = await openFileSource(new File(uri));
  try {
    const archive = await openImageArchive(opened.source);
    const pages = listComicPages(archive.names);
    if (!pages.length) throw new Error('el archivo no contiene imágenes');
    if (!archive.readable) throw new RarUnsupportedError('compressed');

    const dir = pageCacheDir(book.fingerprint);
    const fileFor = (index: number) => {
      const ext = pages[index].split('.').pop()?.toLowerCase() ?? 'jpg';
      return new File(dir, `${index}.${ext}`);
    };
    let closed = false;

    return {
      pages,
      async uriFor(index) {
        const file = fileFor(index);
        if (!file.exists) {
          if (closed) throw new Error('Archivo cerrado');
          await file.write(await archive.read(pages[index]));
        }
        return file.uri;
      },
      release(indices) {
        for (const i of indices) {
          try {
            const f = fileFor(i);
            if (f.exists) f.delete();
          } catch {
            // ignorado
          }
        }
      },
      close(keepAround) {
        closed = true;
        opened.close();
        // Limpieza responsable: solo quedan unas pocas páginas para reabrir rápido
        try {
          for (const entry of dir.list()) {
            if (!(entry instanceof File)) continue;
            const index = Number(entry.name.split('.')[0]);
            if (!Number.isFinite(index) || Math.abs(index - keepAround) > KEEP_ON_CLOSE) entry.delete();
          }
        } catch {
          // limpieza best-effort
        }
      },
    };
  } catch (e) {
    await opened.close();
    throw e;
  }
}

/** Mensaje claro para el usuario según el motivo del fallo. */
export function describeOpenError(e: unknown): string {
  if (e instanceof RarUnsupportedError) {
    if (e.reason === 'compressed') {
      return 'Este CBR/RAR está comprimido con el formato RAR, que Lectora no puede descomprimir en el teléfono. Conviértelo a CBZ (por ejemplo con 7-Zip, Calibre o una app de archivos: extraer y volver a comprimir en ZIP) o créalo «sin compresión», y vuelve a escanear la carpeta.';
    }
    if (e.reason === 'split') return 'Este RAR está dividido en varias partes. Únelas en un solo archivo para leerlo.';
    return 'Este archivo está protegido con contraseña y no se puede abrir.';
  }
  return `No se pudo abrir: ${e instanceof Error ? e.message : String(e)}`;
}

function pageCacheDir(fingerprint: string): Directory {
  const root = new Directory(Paths.cache, 'cbz-pages');
  const dir = new Directory(root, fingerprint.replace(/[^a-z0-9]/gi, '_'));
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  try {
    const others = root
      .list()
      .filter((d): d is Directory => d instanceof Directory && d.uri !== dir.uri)
      .map((d) => ({ d, t: d.info().modificationTime ?? 0 }))
      .sort((a, b) => b.t - a.t);
    for (const { d } of others.slice(KEEP_COMICS - 1)) d.delete();
  } catch {
    // limpieza best-effort
  }
  return dir;
}
